import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { execFile } from "node:child_process";

const NSIS_SIG = Buffer.from("efbeadde4e756c6c736f6674496e7374", "hex");
const SEVEN_Z_SIG = Buffer.from("377abcaf271c", "hex");

const INITIAL_PROBE_BYTES = 256 * 1024;
const EXTRA_SCAN_CHUNK_BYTES = 256 * 1024;
const MAX_NSIS_SCAN_BYTES = 4 * 1024 * 1024;
const MAX_PACKED_HEADER_BYTES = 16 * 1024 * 1024;
const MAX_ASAR_BLOCK_BYTES = 64 * 1024 * 1024;
const MIN_EMBEDDED_7Z_BYTES = 1 * 1024 * 1024;

const SMALL_RANGE_TIMEOUT_MS = 20_000;
const BLOCK_RANGE_TIMEOUT_MS = 90_000;
const SEVEN_Z_TIMEOUT_MS = 60_000;

let cachedSevenZipBin = undefined;

// Pure-JS IEEE 802.3 CRC32 fallback for Node builds without zlib.crc32
let crc32Table = null;
function computeCrc32(buf) {
  if (typeof zlib.crc32 === "function") {
    return zlib.crc32(buf) >>> 0;
  }
  if (!crc32Table) {
    crc32Table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crc32Table[i] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = crc32Table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function execFileAsync(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        windowsHide: true,
        maxBuffer: 64 * 1024 * 1024,
        ...options
      },
      (err, stdout, stderr) => {
        if (err) {
          err.stdout = stdout;
          err.stderr = stderr;
          reject(err);
          return;
        }
        resolve({ stdout, stderr });
      }
    );
  });
}

export async function findSevenZipBinary() {
  if (cachedSevenZipBin !== undefined) return cachedSevenZipBin;

  const candidates = [];
  if (process.platform === "win32") {
    candidates.push("7z", "7za", "7zr", "NanaZipC");
    if (process.env.ProgramFiles) {
      candidates.push(path.join(process.env.ProgramFiles, "7-Zip", "7z.exe"));
    }
    if (process.env["ProgramFiles(x86)"]) {
      candidates.push(path.join(process.env["ProgramFiles(x86)"], "7-Zip", "7z.exe"));
    }
    if (process.env.LOCALAPPDATA) {
      candidates.push(path.join(process.env.LOCALAPPDATA, "Microsoft", "WindowsApps", "7z.exe"));
      candidates.push(path.join(process.env.LOCALAPPDATA, "Microsoft", "WindowsApps", "NanaZipC.exe"));
    }
  } else {
    candidates.push("7z", "7zz", "7za", "7zr");
  }

  for (const candidate of candidates) {
    if (path.isAbsolute(candidate) && !fs.existsSync(candidate)) continue;
    try {
      await execFileAsync(candidate, ["i"], { timeout: 5000 });
      cachedSevenZipBin = candidate;
      return candidate;
    } catch {
    }
  }

  cachedSevenZipBin = null;
  return null;
}

function parseContentRange(headerValue) {
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(String(headerValue || "").trim());
  if (!match) return null;
  return {
    start: Number(match[1]),
    end: Number(match[2]),
    total: match[3] === "*" ? null : Number(match[3])
  };
}

async function fetchRange(url, start, end, { etag = null, expectedTotal = null, timeoutMs = SMALL_RANGE_TIMEOUT_MS, signal = null } = {}) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) {
    throw new Error(`Invalid HTTP range: ${start}-${end}`);
  }
  const expectedLen = end - start + 1;
  const headers = {
    Range: `bytes=${start}-${end}`
  };
  if (etag) {
    headers["If-Match"] = etag;
  }

  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  const res = await fetch(url, {
    method: "GET",
    headers,
    cache: "no-store",
    signal: combinedSignal
  });

  if (res.status !== 206) {
    try {
      await res.body?.cancel();
    } catch {
    }
    throw new Error(`Expected HTTP 206 Partial Content for range ${start}-${end}, got ${res.status}`);
  }

  const cr = parseContentRange(res.headers.get("content-range"));
  if (!cr || cr.start !== start || cr.end !== end) {
    try {
      await res.body?.cancel();
    } catch {
    }
    throw new Error(`Unexpected Content-Range "${res.headers.get("content-range")}" for ${start}-${end}`);
  }
  if (expectedTotal !== null && cr.total !== null && cr.total !== expectedTotal) {
    try {
      await res.body?.cancel();
    } catch {
    }
    throw new Error(`Installer size changed mid-fetch (${expectedTotal} -> ${cr.total})`);
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length !== expectedLen) {
    throw new Error(`Truncated range ${start}-${end}: expected ${expectedLen} bytes, got ${buffer.length}`);
  }

  return {
    buffer,
    etag: res.headers.get("etag") || etag,
    totalSize: cr.total ?? expectedTotal
  };
}

function parsePeEndOffset(buf) {
  if (buf.length < 0x40 || buf[0] !== 0x4d || buf[1] !== 0x5a) {
    throw new Error("Installer is not a valid PE executable (missing MZ header)");
  }
  const peOff = buf.readUInt32LE(0x3c);
  if (peOff + 24 > buf.length || buf.readUInt32LE(peOff) !== 0x00004550) {
    throw new Error("Invalid PE signature offset in installer");
  }
  const numSections = buf.readUInt16LE(peOff + 6);
  const optHeaderSize = buf.readUInt16LE(peOff + 20);
  const sectionsStart = peOff + 24 + optHeaderSize;
  if (sectionsStart + numSections * 40 > buf.length) {
    throw new Error("PE section table extends past initial probe chunk");
  }

  let peEnd = 0;
  for (let i = 0; i < numSections; i++) {
    const off = sectionsStart + i * 40;
    const sizeOfRawData = buf.readUInt32LE(off + 16);
    const pointerToRawData = buf.readUInt32LE(off + 20);
    const end = pointerToRawData + sizeOfRawData;
    if (end > peEnd) peEnd = end;
  }
  if (peEnd <= 0) {
    throw new Error("Could not determine PE image end offset");
  }
  return peEnd;
}

function parseSevenZipStartHeader(buf, offset) {
  if (offset + 32 > buf.length) return null;
  if (!buf.subarray(offset, offset + 6).equals(SEVEN_Z_SIG)) return null;
  const startHeaderCrc = buf.readUInt32LE(offset + 8);
  const actualCrc = computeCrc32(buf.subarray(offset + 12, offset + 32));
  if (actualCrc !== startHeaderCrc) return null;

  const nextHeaderOffset = Number(buf.readBigUInt64LE(offset + 12));
  const nextHeaderSize = Number(buf.readBigUInt64LE(offset + 20));
  const nextHeaderCrc = buf.readUInt32LE(offset + 28);
  if (
    !Number.isSafeInteger(nextHeaderOffset) ||
    !Number.isSafeInteger(nextHeaderSize) ||
    nextHeaderOffset < 0 ||
    nextHeaderSize <= 0
  ) {
    return null;
  }
  return {
    sigHeader: Buffer.from(buf.subarray(offset, offset + 32)),
    nextHeaderOffset,
    nextHeaderSize,
    nextHeaderCrc
  };
}

function read7zUint64(buf, state) {
  if (state.pos >= buf.length) throw new Error("Unexpected EOF while reading 7z uint64");
  const first = buf[state.pos++];
  let mask = 0x80;
  let value = 0n;
  for (let i = 0; i < 8; i++) {
    if ((first & mask) === 0) {
      value += BigInt(first & (mask - 1)) << BigInt(8 * i);
      return Number(value);
    }
    if (state.pos >= buf.length) throw new Error("Unexpected EOF while reading 7z uint64 continuation");
    value |= BigInt(buf[state.pos++]) << BigInt(8 * i);
    mask >>= 1;
  }
  return Number(value);
}

function parseEncodedHeaderPackRange(nextHeaderBuf) {
  if (nextHeaderBuf.length < 1) {
    throw new Error("Empty 7z NextHeader");
  }
  const typeId = nextHeaderBuf[0];
  if (typeId === 0x01) {
    // Plain uncompressed kHeader
    return null;
  }
  if (typeId !== 0x17) {
    throw new Error(`Unsupported 7z NextHeader type 0x${typeId.toString(16)}`);
  }

  const st = { pos: 1 };
  const propId = nextHeaderBuf[st.pos++];
  if (propId !== 0x06) {
    throw new Error(`Expected 7z kPackInfo (0x06), got 0x${String(propId)}`);
  }
  const packPos = read7zUint64(nextHeaderBuf, st);
  const numPackStreams = read7zUint64(nextHeaderBuf, st);
  if (numPackStreams <= 0 || numPackStreams > 64) {
    throw new Error(`Unexpected 7z header pack stream count: ${numPackStreams}`);
  }
  const sizeProp = nextHeaderBuf[st.pos++];
  if (sizeProp !== 0x09) {
    throw new Error(`Expected 7z kSize (0x09) in EncodedHeader, got 0x${String(sizeProp)}`);
  }
  let packSize = 0;
  for (let i = 0; i < numPackStreams; i++) {
    packSize += read7zUint64(nextHeaderBuf, st);
  }
  if (packSize <= 0 || packSize > MAX_PACKED_HEADER_BYTES) {
    throw new Error(`7z packed header size out of bounds: ${packSize}`);
  }
  return { packPos, packSize };
}

function parseAppAsarBlockFromListing(listingText) {
  const paragraphs = String(listingText || "").split(/\r?\n\r?\n/);
  const blockMap = new Map();
  let runningPacked = 0;
  let targetEntry = null;

  for (const para of paragraphs) {
    const kv = {};
    for (const line of para.split(/\r?\n/)) {
      const idx = line.indexOf(" = ");
      if (idx > 0) {
        kv[line.slice(0, idx).trim()] = line.slice(idx + 3).trim();
      }
    }
    const entryPath = kv.Path || "";
    const blockRaw = kv.Block;
    const packedRaw = kv["Packed Size"];

    if (blockRaw !== undefined && blockRaw !== "" && packedRaw !== undefined && packedRaw !== "") {
      const blockIdx = Number(blockRaw);
      const packedSize = Number(packedRaw);
      if (Number.isInteger(blockIdx) && Number.isFinite(packedSize) && packedSize > 0) {
        if (!blockMap.has(blockIdx)) {
          blockMap.set(blockIdx, {
            packedOffset: 32 + runningPacked,
            packedSize
          });
        }
        runningPacked += packedSize;
      }
    }

    const normalizedPath = entryPath.replace(/\\/g, "/");
    if (normalizedPath === "resources/app.asar") {
      targetEntry = kv;
    }
  }

  if (!targetEntry) {
    throw new Error("resources/app.asar not found in installer 7z archive");
  }
  const blockIdx = Number(targetEntry.Block);
  const block = blockMap.get(blockIdx);
  if (!block) {
    throw new Error(`Could not resolve packed byte range for resources/app.asar (Block=${targetEntry.Block})`);
  }
  return {
    blockIdx,
    packedOffset: block.packedOffset,
    packedSize: block.packedSize,
    unpackedSize: Number(targetEntry.Size) || 0,
    crc: targetEntry.CRC || null,
    method: targetEntry.Method || null
  };
}

/**
 * Reads and parses out/renderer/release-notes.json from any Electron ASAR archive.
 */
export function readReleaseNotesFromAsar(asarFilePath) {
  const fd = fs.openSync(asarFilePath, "r");
  try {
    const pickle = Buffer.alloc(16);
    const hdrBytesRead = fs.readSync(fd, pickle, 0, 16, 0);
    if (hdrBytesRead < 16) {
      throw new Error("ASAR header is truncated");
    }
    const headerSize = pickle.readUInt32LE(4);
    const jsonSize = pickle.readUInt32LE(12);
    if (jsonSize <= 0 || jsonSize > 64 * 1024 * 1024) {
      throw new Error(`Unexpected ASAR header JSON size: ${jsonSize}`);
    }

    const jsonBuf = Buffer.alloc(jsonSize);
    const jsonBytesRead = fs.readSync(fd, jsonBuf, 0, jsonSize, 16);
    if (jsonBytesRead < jsonSize) {
      throw new Error("ASAR header JSON is truncated");
    }

    const tree = JSON.parse(jsonBuf.toString("utf8"));
    let node = tree;
    for (const part of ["out", "renderer", "release-notes.json"]) {
      node = node?.files?.[part];
      if (!node) return null;
    }
    if (typeof node.size !== "number" || node.offset === undefined) {
      return null;
    }

    const fileOffset = 8 + headerSize + Number(node.offset);
    const data = Buffer.alloc(node.size);
    const dataRead = fs.readSync(fd, data, 0, node.size, fileOffset);
    if (dataRead < node.size) {
      throw new Error("release-notes.json inside ASAR is truncated");
    }

    if (node.integrity?.algorithm === "SHA256" && typeof node.integrity.hash === "string") {
      const digest = crypto.createHash("sha256").update(data).digest("hex");
      if (digest.toLowerCase() !== node.integrity.hash.toLowerCase()) {
        throw new Error("SHA-256 integrity mismatch for release-notes.json inside ASAR");
      }
    }

    return JSON.parse(data.toString("utf8"));
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Extracts out/renderer/release-notes.json from a remote electron-builder NSIS
 * Windows installer using HTTP Range requests (~6-8% of total installer size).
 */
export async function extractChangelogFromInstaller(installerUrl, { signal = null } = {}) {
  const startedAt = Date.now();
  const sevenZipBin = await findSevenZipBinary();
  if (!sevenZipBin) {
    throw new Error("7z binary not found on system (required to extract installer changelog)");
  }

  let requests = 0;
  let downloadedBytes = 0;

  async function getRange(start, end, opts) {
    const res = await fetchRange(installerUrl, start, end, { ...opts, signal });
    requests += 1;
    downloadedBytes += res.buffer.length;
    return res;
  }

  // 1) Fetch initial 256 KiB chunk: PE header + NSIS header + initial NSIS entries + 7z start header
  const first = await getRange(0, INITIAL_PROBE_BYTES - 1);
  const etag = first.etag;
  const totalSize = first.totalSize;

  let headBuf = first.buffer;
  async function ensureHeadBytes(requiredLength) {
    while (headBuf.length < requiredLength) {
      if (headBuf.length >= MAX_NSIS_SCAN_BYTES) {
        throw new Error("Exceeded maximum NSIS scan window while locating app-64.7z");
      }
      const nextStart = headBuf.length;
      const maxEnd = totalSize ? Math.min(totalSize - 1, nextStart + EXTRA_SCAN_CHUNK_BYTES - 1) : nextStart + EXTRA_SCAN_CHUNK_BYTES - 1;
      if (nextStart > maxEnd) break;
      const chunk = await getRange(nextStart, maxEnd, { etag, expectedTotal: totalSize });
      headBuf = Buffer.concat([headBuf, chunk.buffer]);
    }
  }

  const peEnd = parsePeEndOffset(headBuf);
  await ensureHeadBytes(peEnd + 64);

  const sigPos = headBuf.indexOf(NSIS_SIG, peEnd);
  if (sigPos < 4) {
    throw new Error("NSIS NullsoftInst signature not found after PE sections");
  }
  const nsisStart = sigPos - 4;
  await ensureHeadBytes(nsisStart + 36);

  const firstBlockRaw = headBuf.readUInt32LE(nsisStart + 28);
  const nsisHdrSize = firstBlockRaw & 0x7fffffff;
  let pos = nsisStart + 32 + nsisHdrSize;

  // Walk non-solid NSIS entries until we reach the uncompressed app-64.7z payload
  let sevenZStart = -1;
  let sevenZLength = 0;
  let sevenZHeader = null;

  for (let i = 0; i < 128; i++) {
    await ensureHeadBytes(pos + 36);
    if (pos + 36 > headBuf.length) break;
    const raw = headBuf.readUInt32LE(pos);
    const compressed = (raw & 0x80000000) !== 0;
    const payloadLen = raw & 0x7fffffff;
    if (!compressed && payloadLen >= MIN_EMBEDDED_7Z_BYTES) {
      const parsed7z = parseSevenZipStartHeader(headBuf, pos + 4);
      if (parsed7z && 32 + parsed7z.nextHeaderOffset + parsed7z.nextHeaderSize <= payloadLen) {
        sevenZStart = pos + 4;
        sevenZLength = payloadLen;
        sevenZHeader = parsed7z;
        break;
      }
    }
    const nextPos = pos + 4 + payloadLen;
    if (nextPos <= pos || nextPos > MAX_NSIS_SCAN_BYTES) break;
    pos = nextPos;
  }

  if (sevenZStart < 0 || !sevenZHeader) {
    throw new Error("Could not locate embedded 7z archive inside NSIS installer");
  }

  // 2) Fetch 7z NextHeader (~40 bytes)
  const nextHdrFileStart = sevenZStart + 32 + sevenZHeader.nextHeaderOffset;
  const nextHdrFileEnd = nextHdrFileStart + sevenZHeader.nextHeaderSize - 1;
  const nextHdrRes = await getRange(nextHdrFileStart, nextHdrFileEnd, { etag, expectedTotal: totalSize });
  const nextHdrBuf = nextHdrRes.buffer;

  if (computeCrc32(nextHdrBuf) !== sevenZHeader.nextHeaderCrc) {
    throw new Error("7z NextHeader CRC32 verification failed");
  }

  // 3) If NextHeader is an EncodedHeader, fetch the packed index block (~20-180 KiB)
  const encodedPack = parseEncodedHeaderPackRange(nextHdrBuf);
  let packedHdrBuf = null;
  if (encodedPack) {
    const packFileStart = sevenZStart + 32 + encodedPack.packPos;
    const packFileEnd = packFileStart + encodedPack.packSize - 1;
    const packedHdrRes = await getRange(packFileStart, packFileEnd, { etag, expectedTotal: totalSize });
    packedHdrBuf = packedHdrRes.buffer;
  }

  // 4) Assemble sparse partial .7z in temp dir, list blocks, fetch ONLY resources/app.asar block
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mtm-changelog-"));
  try {
    const partialArchivePath = path.join(tmpDir, "partial-app.7z");
    fs.writeFileSync(partialArchivePath, Buffer.alloc(0));

    if (process.platform === "win32") {
      try {
        await execFileAsync("fsutil", ["sparse", "setflag", partialArchivePath], { timeout: 5000 });
      } catch {
      }
    }

    const writeChunkAt = (offset, data) => {
      const fd = fs.openSync(partialArchivePath, "r+");
      try {
        fs.writeSync(fd, data, 0, data.length, offset);
      } finally {
        fs.closeSync(fd);
      }
    };

    writeChunkAt(0, sevenZHeader.sigHeader);
    if (encodedPack && packedHdrBuf) {
      writeChunkAt(32 + encodedPack.packPos, packedHdrBuf);
    }
    writeChunkAt(32 + sevenZHeader.nextHeaderOffset, nextHdrBuf);

    const { stdout: listingText } = await execFileAsync(
      sevenZipBin,
      ["l", "-slt", "-t7z", partialArchivePath],
      { timeout: SEVEN_Z_TIMEOUT_MS }
    );

    const asarBlock = parseAppAsarBlockFromListing(listingText);
    if (asarBlock.packedSize > MAX_ASAR_BLOCK_BYTES) {
      throw new Error(
        `resources/app.asar packed block (${asarBlock.packedSize} bytes) exceeds safety cap (${MAX_ASAR_BLOCK_BYTES} bytes)`
      );
    }
    if (asarBlock.packedOffset + asarBlock.packedSize > sevenZLength) {
      throw new Error("resources/app.asar packed block extends beyond embedded 7z archive");
    }

    // 5) Fetch ONLY the packed block containing resources/app.asar (~18-20 MiB)
    const asarFileStart = sevenZStart + asarBlock.packedOffset;
    const asarFileEnd = asarFileStart + asarBlock.packedSize - 1;
    const asarBlockRes = await getRange(asarFileStart, asarFileEnd, {
      etag,
      expectedTotal: totalSize,
      timeoutMs: BLOCK_RANGE_TIMEOUT_MS
    });

    writeChunkAt(asarBlock.packedOffset, asarBlockRes.buffer);

    const extractDir = path.join(tmpDir, "extracted");
    await execFileAsync(
      sevenZipBin,
      ["x", "-t7z", "-y", `-o${extractDir}`, partialArchivePath, "resources/app.asar"],
      { timeout: SEVEN_Z_TIMEOUT_MS }
    );

    const extractedAsarPath = path.join(extractDir, "resources", "app.asar");
    if (!fs.existsSync(extractedAsarPath)) {
      throw new Error("7z did not extract resources/app.asar");
    }

    const doc = readReleaseNotesFromAsar(extractedAsarPath);
    return {
      doc,
      etag,
      stats: {
        requests,
        downloadedBytes,
        totalBytes: totalSize,
        elapsedMs: Date.now() - startedAt
      }
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
    }
  }
}
