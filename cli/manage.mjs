import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOD_ROOT = path.resolve(__dirname, "..");
const DEFAULT_APP_DIR = path.resolve(MOD_ROOT, "..", "app");

function parseArgs(argv) {
  const args = argv.slice(2);
  const command = args[0] || "status";
  let appDir = DEFAULT_APP_DIR;
  for (let i = 1; i < args.length; i++) {
    if ((args[i] === "--app" || args[i] === "-a") && args[i + 1]) {
      appDir = path.resolve(args[++i]);
    }
  }
  return { command, appDir };
}

/**
 * Zero-dependency ASAR reader for a single top-level file (e.g. "package.json").
 * ASAR layout: 4x uint32LE Pickle header + UTF-8 JSON index + raw file payload.
 */
function readAsarFile(asarPath, fileName) {
  const fd = fs.openSync(asarPath, "r");
  try {
    const prefix = Buffer.alloc(16);
    fs.readSync(fd, prefix, 0, 16, 0);
    const headerSize = prefix.readUInt32LE(4);
    const jsonSize = prefix.readUInt32LE(12);
    const headerBuf = Buffer.alloc(jsonSize);
    fs.readSync(fd, headerBuf, 0, jsonSize, 16);
    const header = JSON.parse(headerBuf.toString("utf8"));

    const parts = fileName.replace(/\\/g, "/").split("/").filter(Boolean);
    let node = header;
    for (const part of parts) {
      if (!node?.files?.[part]) {
        throw new Error(`File "${fileName}" not found in ${asarPath}`);
      }
      node = node.files[part];
    }

    const payloadStart = 8 + headerSize;
    const offset = payloadStart + Number(node.offset);
    const size = Number(node.size);
    const content = Buffer.alloc(size);
    fs.readSync(fd, content, 0, size, offset);
    return content.toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

function getPaths(appDir) {
  const resourcesDir = path.join(appDir, "resources");
  const asarPath = path.join(resourcesDir, "app.asar");
  const movedAsarPath = path.join(resourcesDir, "_app.asar");
  const unpackedPath = path.join(resourcesDir, "app.asar.unpacked");
  const movedUnpackedPath = path.join(resourcesDir, "_app.asar.unpacked");
  const stubDir = path.join(resourcesDir, "app");
  return { resourcesDir, asarPath, movedAsarPath, unpackedPath, movedUnpackedPath, stubDir };
}

function install(appDir) {
  const { asarPath, movedAsarPath, unpackedPath, movedUnpackedPath, stubDir } = getPaths(appDir);

  // Electron resolves resources/app.asar BEFORE resources/app/.
  // Just like Vencord, rename app.asar -> _app.asar (and app.asar.unpacked -> _app.asar.unpacked)
  // without modifying a single byte inside the archive.
  if (fs.existsSync(asarPath) && fs.existsSync(movedAsarPath)) {
    // An upstream update likely placed a fresh app.asar alongside our old _app.asar: replace _app.asar.
    fs.rmSync(movedAsarPath, { force: true });
    fs.renameSync(asarPath, movedAsarPath);
    if (fs.existsSync(unpackedPath)) {
      if (fs.existsSync(movedUnpackedPath)) fs.rmSync(movedUnpackedPath, { recursive: true, force: true });
      fs.renameSync(unpackedPath, movedUnpackedPath);
    }
  } else if (fs.existsSync(asarPath)) {
    fs.renameSync(asarPath, movedAsarPath);
    if (fs.existsSync(unpackedPath) && !fs.existsSync(movedUnpackedPath)) {
      fs.renameSync(unpackedPath, movedUnpackedPath);
    }
  } else if (!fs.existsSync(movedAsarPath)) {
    throw new Error(`Original app.asar not found at: ${asarPath}`);
  }

  const origPkg = JSON.parse(readAsarFile(movedAsarPath, "package.json"));
  fs.mkdirSync(stubDir, { recursive: true });

  const stubPkg = {
    name: origPkg.name || "@gigatool/desktop",
    private: true,
    version: origPkg.version || "1.0.0",
    type: "module",
    description: "MultiToolMod zero-touch bootstrap stub",
    main: "./loader.mjs"
  };

  fs.writeFileSync(
    path.join(stubDir, "package.json"),
    JSON.stringify(stubPkg, null, 2) + "\n",
    "utf8"
  );

  fs.copyFileSync(
    path.join(MOD_ROOT, "stub", "loader.mjs"),
    path.join(stubDir, "loader.mjs")
  );

  const meta = {
    schemaVersion: 1,
    modRoot: MOD_ROOT,
    installedAt: new Date().toISOString(),
    targetAppVersion: origPkg.version || "unknown"
  };
  fs.writeFileSync(
    path.join(stubDir, "mod-meta.json"),
    JSON.stringify(meta, null, 2) + "\n",
    "utf8"
  );

  console.log(`[MultiToolMod] Installed stub into: ${stubDir}`);
  console.log(`[MultiToolMod] Linked mod root:     ${MOD_ROOT}`);
  console.log(`[MultiToolMod] Synced app version:  ${stubPkg.version}`);
  console.log(`[MultiToolMod] Original archive moved to _app.asar (100% untouched).`);
}

function uninstall(appDir) {
  const { asarPath, movedAsarPath, unpackedPath, movedUnpackedPath, stubDir } = getPaths(appDir);
  if (fs.existsSync(stubDir)) {
    const metaPath = path.join(stubDir, "mod-meta.json");
    if (!fs.existsSync(metaPath)) {
      throw new Error(`Refusing to remove ${stubDir}: mod-meta.json not found (not created by MultiToolMod).`);
    }
    fs.rmSync(stubDir, { recursive: true, force: true });
    console.log(`[MultiToolMod] Removed stub from: ${stubDir}`);
  }
  if (fs.existsSync(movedAsarPath) && !fs.existsSync(asarPath)) {
    fs.renameSync(movedAsarPath, asarPath);
    console.log(`[MultiToolMod] Restored _app.asar -> app.asar`);
  }
  if (fs.existsSync(movedUnpackedPath) && !fs.existsSync(unpackedPath)) {
    fs.renameSync(movedUnpackedPath, unpackedPath);
    console.log(`[MultiToolMod] Restored _app.asar.unpacked -> app.asar.unpacked`);
  }
}

function status(appDir) {
  const { asarPath, movedAsarPath, stubDir } = getPaths(appDir);
  const activeAsar = fs.existsSync(movedAsarPath) ? movedAsarPath : fs.existsSync(asarPath) ? asarPath : null;
  const stubExists = fs.existsSync(path.join(stubDir, "loader.mjs"));
  const metaPath = path.join(stubDir, "mod-meta.json");

  let asarVersion = "missing";
  if (activeAsar) {
    try {
      asarVersion = JSON.parse(readAsarFile(activeAsar, "package.json")).version;
    } catch {
      asarVersion = "unreadable";
    }
  }

  let meta = null;
  if (fs.existsSync(metaPath)) {
    try {
      meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    } catch {
    }
  }

  const isActive = stubExists && fs.existsSync(movedAsarPath) && !fs.existsSync(asarPath);
  console.log(`App directory:   ${appDir}`);
  console.log(`Archive:         ${activeAsar ? `${path.basename(activeAsar)} (v${asarVersion})` : "MISSING"}`);
  console.log(`Mod status:      ${isActive ? "ACTIVE" : stubExists ? "STUB PRESENT BUT app.asar SHADOWS IT (run install-mod)" : "NOT INSTALLED"}`);
  if (meta) {
    console.log(`Mod root:        ${meta.modRoot}`);
    console.log(`Stub version:    ${meta.targetAppVersion}${meta.targetAppVersion !== asarVersion ? " (OUTDATED - run install-mod)" : " (in sync)"}`);
    console.log(`Installed at:    ${meta.installedAt}`);
  }
}

const { command, appDir } = parseArgs(process.argv);
switch (command) {
  case "install":
    install(appDir);
    break;
  case "uninstall":
    uninstall(appDir);
    break;
  case "status":
    status(appDir);
    break;
  default:
    console.error(`Unknown command: ${command}. Use: install | uninstall | status [--app <path>]`);
    process.exit(1);
}
