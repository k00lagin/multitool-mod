import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { BrowserWindow, dialog } from "electron";

export const MAX_ICON_BYTES = 16 << 20; // 16 MiB
const MAX_SOURCE_SCAN_BYTES = 128 << 10; // 128 KiB
const MAX_WALK_DEPTH = 6;
const MAX_WALK_FILES = 600;
const TARGET_ICNS_MIN_SIZE = 40;

export const ICON_EXTENSIONS = ["svg", "ico", "icns", "png", "jpg", "jpeg", "gif", "webp", "bmp"];

const MIME_BY_EXT = Object.freeze({
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".icns": "image/png",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp"
});

export const KNOWN_REPOSITORY_ICONS = [
  "favicon.svg",
  "favicon.ico",
  "favicon.png",
  "public/favicon.svg",
  "public/favicon.ico",
  "public/favicon.png",
  "app/favicon.ico",
  "app/favicon.png",
  "app/icon.svg",
  "app/icon.png",
  "app/icon.ico",
  "src/favicon.ico",
  "src/favicon.svg",
  "src/app/favicon.ico",
  "src/app/icon.svg",
  "src/app/icon.png",
  "assets/icon.svg",
  "assets/icon.png",
  "assets/logo.svg",
  "assets/logo.png",
  ".idea/icon.svg",
  "Resources/AppIcon.icns",
  "AppIcon.icns"
];

export const ICON_SOURCES = [
  "index.html",
  "public/index.html",
  "app/routes/__root.tsx",
  "src/routes/__root.tsx",
  "app/root.tsx",
  "src/root.tsx",
  "src/index.html"
];

const IGNORED_WALK_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  "target",
  "vendor",
  ".venv",
  "venv",
  "__pycache__",
  ".cache"
]);

const ICON_LINK_RE = /<link\b[^<>]*>/gi;
const ICON_REL_RE = /\brel\s*[=:]\s*["'](?:shortcut\s+)?icon["']/i;
const ICON_HREF_RE = /\bhref\s*[=:]\s*["']([^"']+)["']/i;

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function normalizeProjectIconKey(worktree) {
  if (typeof worktree !== "string") return "";
  let s = worktree.trim();
  if (!s) return "";
  const isWin = process.platform === "win32" || /^[a-zA-Z]:/.test(s) || s.includes("\\");
  s = s.replace(/\\/g, "/");
  if (s.length > 1 && !/^[a-zA-Z]:\/$/.test(s)) {
    s = s.replace(/\/+$/, "");
  }
  return isWin ? s.toLowerCase() : s;
}

export function iconSupported(filePath) {
  if (typeof filePath !== "string" || !filePath) return false;
  const ext = path.extname(filePath).toLowerCase().replace(/^\./, "");
  return ICON_EXTENSIONS.includes(ext);
}

function isLocalRelativePath(relPath) {
  if (typeof relPath !== "string" || !relPath.trim()) return false;
  if (path.isAbsolute(relPath) || /^[a-zA-Z]:/.test(relPath) || relPath.startsWith("\\\\")) return false;
  const normalized = path.posix.normalize(relPath.replace(/\\/g, "/"));
  if (!normalized || normalized === "." || normalized === ".." || normalized.startsWith("../")) return false;
  return true;
}

function resolveFileInsideRoot(rootDir, relPath) {
  if (!rootDir || !isLocalRelativePath(relPath)) return null;
  let realRoot;
  try {
    realRoot = fs.realpathSync(rootDir);
  } catch {
    return null;
  }
  const candidate = path.resolve(realRoot, relPath.replace(/\//g, path.sep));
  let realCandidate;
  try {
    realCandidate = fs.realpathSync(candidate);
  } catch {
    return null;
  }
  const rel = path.relative(realRoot, realCandidate);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return realCandidate;
}

function readRegularFileBytes(filePath, limit, prefixOnly = false) {
  let fd;
  try {
    fd = fs.openSync(filePath, "r");
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return null;
    if (!prefixOnly && stat.size > limit) return null;
    const toRead = prefixOnly ? Math.min(stat.size, limit) : stat.size;
    if (toRead <= 0) return null;
    const buf = Buffer.allocUnsafe(toRead);
    let offset = 0;
    while (offset < toRead) {
      const n = fs.readSync(fd, buf, offset, toRead - offset, offset);
      if (n <= 0) break;
      offset += n;
    }
    return offset === toRead ? buf : buf.subarray(0, offset);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
      }
    }
  }
}

function readPngDimensions(buf) {
  if (!buf || buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIG)) return null;
  if (buf.subarray(12, 16).toString("ascii") !== "IHDR") return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width <= 0 || height <= 0 || width * height > MAX_ICON_BYTES) return null;
  return { width, height };
}

export function extractIcnsPng(buf) {
  if (!buf || buf.length < 8 || buf.subarray(0, 4).toString("ascii") !== "icns") {
    return null;
  }
  let best = null;
  let bestDim = 0;
  let offset = 8;
  while (offset + 8 <= buf.length) {
    const chunkLen = buf.readUInt32BE(offset + 4);
    if (chunkLen < 8 || offset + chunkLen > buf.length) break;
    const payload = buf.subarray(offset + 8, offset + chunkLen);
    if (payload.length >= 24 && payload.subarray(0, 8).equals(PNG_SIG)) {
      const dims = readPngDimensions(payload);
      if (dims) {
        const dim = Math.max(dims.width, dims.height);
        const better =
          !best ||
          (bestDim < TARGET_ICNS_MIN_SIZE && dim > bestDim) ||
          (dim >= TARGET_ICNS_MIN_SIZE && bestDim >= TARGET_ICNS_MIN_SIZE && dim < bestDim);
        if (better) {
          best = Buffer.from(payload);
          bestDim = dim;
        }
      } else if (!best) {
        best = Buffer.from(payload);
      }
    }
    offset += chunkLen;
  }
  return best;
}

export function validateImageBuffer(buf, ext) {
  if (!buf || buf.length === 0 || buf.length > MAX_ICON_BYTES) return null;
  const lower = String(ext || "").toLowerCase();

  if (lower === ".svg") {
    const text = buf.toString("utf8").replace(/^\uFEFF/, "").trim();
    if (!/<svg\b/i.test(text)) return null;
    if (!/<\/svg\s*>|\/>/.test(text)) return null;
    return { bytes: buf, mimeType: "image/svg+xml" };
  }

  if (lower === ".icns") {
    const png = extractIcnsPng(buf);
    if (!png) return null;
    return { bytes: png, mimeType: "image/png" };
  }

  if (lower === ".png") {
    if (!readPngDimensions(buf)) return null;
    return { bytes: buf, mimeType: "image/png" };
  }

  if (lower === ".jpg" || lower === ".jpeg") {
    if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return null;
    return { bytes: buf, mimeType: "image/jpeg" };
  }

  if (lower === ".gif") {
    if (buf.length < 10) return null;
    const hdr = buf.subarray(0, 6).toString("ascii");
    if (hdr !== "GIF87a" && hdr !== "GIF89a") return null;
    return { bytes: buf, mimeType: "image/gif" };
  }

  if (lower === ".webp") {
    if (
      buf.length < 12 ||
      buf.subarray(0, 4).toString("ascii") !== "RIFF" ||
      buf.subarray(8, 12).toString("ascii") !== "WEBP"
    ) {
      return null;
    }
    return { bytes: buf, mimeType: "image/webp" };
  }

  if (lower === ".bmp") {
    if (buf.length < 26 || buf.subarray(0, 2).toString("ascii") !== "BM") return null;
    return { bytes: buf, mimeType: "image/bmp" };
  }

  if (lower === ".ico") {
    if (buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIG)) {
      if (!readPngDimensions(buf)) return null;
      return { bytes: buf, mimeType: "image/png" };
    }
    if (buf.length < 22) return null;
    const reserved = buf.readUInt16LE(0);
    const type = buf.readUInt16LE(2);
    const count = buf.readUInt16LE(4);
    if (reserved !== 0 || (type !== 1 && type !== 2) || count === 0) return null;
    return { bytes: buf, mimeType: "image/x-icon" };
  }

  return null;
}

export function loadProjectIconFile(rootDir, filePath, { allowExternal = false } = {}) {
  if (!iconSupported(filePath)) return null;
  let absPath = null;
  let normalizedLabel = filePath;

  if (allowExternal && path.isAbsolute(filePath)) {
    try {
      absPath = fs.realpathSync(filePath);
    } catch {
      return null;
    }
  } else {
    absPath = resolveFileInsideRoot(rootDir, filePath);
    normalizedLabel = filePath.replace(/\\/g, "/");
  }
  if (!absPath) return null;

  const raw = readRegularFileBytes(absPath, MAX_ICON_BYTES, false);
  if (!raw) return null;

  const ext = path.extname(absPath).toLowerCase();
  const validated = validateImageBuffer(raw, ext);
  if (!validated) return null;

  return {
    path: normalizedLabel,
    absolutePath: absPath,
    ext,
    mimeType: validated.mimeType || MIME_BY_EXT[ext] || "application/octet-stream",
    bytes: validated.bytes
  };
}

function readLocalText(rootDir, relPath, limit, prefixOnly) {
  const abs = resolveFileInsideRoot(rootDir, relPath);
  if (!abs) return null;
  const buf = readRegularFileBytes(abs, limit, prefixOnly);
  return buf ? buf.toString("utf8") : null;
}

export function resolveProjectIcon(worktree, override = "") {
  if (typeof worktree !== "string" || !worktree.trim()) {
    return { found: false, path: null, source: null };
  }
  try {
    if (!fs.statSync(worktree).isDirectory()) {
      return { found: false, path: null, source: null };
    }
  } catch {
    return { found: false, path: null, source: null };
  }

  const cleanOverride = typeof override === "string" ? override.trim() : "";
  if (cleanOverride) {
    const loaded = loadProjectIconFile(worktree, cleanOverride, { allowExternal: true });
    if (loaded) {
      return { found: true, source: "override", ...loaded };
    }
  }

  const t3Raw = readLocalText(worktree, "t3.json", MAX_SOURCE_SCAN_BYTES, false);
  if (t3Raw) {
    try {
      const parsed = JSON.parse(t3Raw);
      if (typeof parsed?.iconPath === "string" && parsed.iconPath.trim()) {
        const loaded = loadProjectIconFile(worktree, parsed.iconPath.trim(), { allowExternal: false });
        if (loaded) {
          return { found: true, source: "t3.json", ...loaded };
        }
      }
    } catch {
    }
  }

  for (const candidate of KNOWN_REPOSITORY_ICONS) {
    const loaded = loadProjectIconFile(worktree, candidate, { allowExternal: false });
    if (loaded) {
      return { found: true, source: "known", ...loaded };
    }
  }

  for (const source of ICON_SOURCES) {
    const text = readLocalText(worktree, source, MAX_SOURCE_SCAN_BYTES, true);
    if (!text) continue;
    const links = text.match(ICON_LINK_RE) || [];
    if (source.endsWith(".tsx")) {
      links.push(...text.split("}"));
    }
    for (const link of links) {
      if (!ICON_REL_RE.test(link)) continue;
      const hrefMatch = ICON_HREF_RE.exec(link);
      if (!hrefMatch || !hrefMatch[1]) continue;
      const href = hrefMatch[1].trim();
      if (!href || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href) || href.startsWith("//")) continue;
      const withoutQuery = href.split(/[?#]/)[0];
      const rel = withoutQuery.replace(/^\/+/, "");
      if (!isLocalRelativePath(rel)) continue;
      for (const candidate of [`public/${rel}`, rel]) {
        const loaded = loadProjectIconFile(worktree, candidate, { allowExternal: false });
        if (loaded) {
          return { found: true, source, ...loaded };
        }
      }
    }
  }

  return { found: false, path: null, source: null };
}

function walkProjectImagesFallback(rootDir) {
  const results = [];
  let realRoot;
  try {
    realRoot = fs.realpathSync(rootDir);
  } catch {
    return results;
  }

  function walk(dir, relPrefix, depth) {
    if (depth > MAX_WALK_DEPTH || results.length >= MAX_WALK_FILES) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= MAX_WALK_FILES) return;
      const name = entry.name;
      if (entry.isDirectory()) {
        if (IGNORED_WALK_DIRS.has(name)) continue;
        walk(path.join(dir, name), relPrefix ? `${relPrefix}/${name}` : name, depth + 1);
      } else if (entry.isFile() && iconSupported(name)) {
        results.push(relPrefix ? `${relPrefix}/${name}` : name);
      }
    }
  }

  walk(realRoot, "", 0);
  results.sort();
  return [...new Set(results)];
}

export function listProjectImageFiles(worktree) {
  return new Promise((resolve) => {
    if (typeof worktree !== "string" || !worktree.trim()) {
      resolve({ ok: false, files: [], error: "Invalid project path" });
      return;
    }
    try {
      if (!fs.statSync(worktree).isDirectory()) {
        resolve({ ok: false, files: [], error: "Directory not found" });
        return;
      }
    } catch {
      resolve({ ok: false, files: [], error: "Directory not found" });
      return;
    }

    execFile(
      "git",
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      {
        cwd: worktree,
        timeout: 8000,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        encoding: "utf8"
      },
      (err, stdout) => {
        if (err || typeof stdout !== "string") {
          resolve({ ok: true, files: walkProjectImagesFallback(worktree), fallback: true });
          return;
        }
        const files = [];
        for (const rawPath of stdout.split("\0")) {
          if (!rawPath || !iconSupported(rawPath)) continue;
          const abs = resolveFileInsideRoot(worktree, rawPath);
          if (!abs) continue;
          try {
            if (fs.statSync(abs).isFile()) {
              files.push(rawPath.replace(/\\/g, "/"));
            }
          } catch {
          }
        }
        files.sort();
        resolve({ ok: true, files: [...new Set(files)] });
      }
    );
  });
}

function buildResolvedIconUrl(worktree, revision) {
  return `/__mod__/project-icon?mode=resolved&root=${encodeURIComponent(worktree)}&v=${revision}`;
}

export function buildFilePreviewIconUrl(worktree, filePath, revision = 0) {
  return `/__mod__/project-icon?mode=file&root=${encodeURIComponent(worktree)}&file=${encodeURIComponent(filePath)}&v=${revision}`;
}

/**
 * Chunk patch for `index-*.js`:
 * Replaces the stock folder icon inside `ProjectIcon` with the project's custom/auto icon.
 */
export function transformIndexProjectIconChunk(code) {
  if (!code.includes("const ProjectIcon =")) {
    return { applied: false, skipped: true, code, note: "Not main app bundle" };
  }

  const projectIconBodyRe =
    /(const\s+ProjectIcon\s*=\s*\(props\)\s*=>\s*\{[\s\S]{0,1400}?return\s*\(\(\)\s*=>\s*\{\s*var\s+(_el\$[\w$]*)\s*=\s*_tmpl\$[\w$]+\(\),\s*(_el\$[\w$]*)\s*=\s*\2\.firstChild;\s*)insert\(\3,\s*createComponent\(Icon,\s*\{\s*get\s+name\(\)\s*\{\s*return\s+props\.open\s*\?\s*"folder-open"\s*:\s*"folder";\s*\},\s*size:\s*"small"\s*\}\)\);/;

  if (!projectIconBodyRe.test(code)) {
    return { applied: false, code, note: "ProjectIcon anchor not found" };
  }

  const patched =
    'import { mountReactiveProjectIcon as __mtmMountProjectIcon } from "/__mod__/shared/project-icons.js";\n' +
    code.replace(
      projectIconBodyRe,
      (_m, head, _el1, el2) =>
        `${head}insert(${el2}, __mtmMountProjectIcon(() => ({ worktree: props.project?.worktree, name: displayName(props.project), icon: props.project?.icon || null }), 18));`
    );

  return {
    applied: true,
    code: patched,
    note: "Replaced stock ProjectIcon folder glyph with resolved project icon"
  };
}

/**
 * Chunk patch for `session-*.js`:
 * Displays the project's custom/auto icon on workspace/project root folders in the Files side panel.
 */
export function transformSessionFilesRootIconChunk(code) {
  if (!code.includes("function FilesRoot(")) {
    return { applied: false, skipped: true, code, note: "Not session chunk" };
  }

  const filesRootRe =
    /(function\s+FilesRoot\(props\)\s*\{[\s\S]{0,900}?)insert\((\w[\w$]*),\s*createComponent\(Icon,\s*\{\s*get\s+name\(\)\s*\{\s*return\s+props\.open\(\)\s*\?\s*"folder-open"\s*:\s*"folder";\s*\},\s*size:\s*"small"\s*\}\)\);/;

  if (!filesRootRe.test(code)) {
    return { applied: false, code, note: "FilesRoot folder icon anchor not found" };
  }

  const patched =
    'import { mountReactiveProjectIcon as __mtmMountProjectIcon } from "/__mod__/shared/project-icons.js";\n' +
    code.replace(
      filesRootRe,
      (_m, head, slotVar) =>
        `${head}insert(${slotVar}, () => props.root ? __mtmMountProjectIcon(() => { const p = window.__multitoolModInbox?.getProjectForDirectory?.(props.root); return p || { worktree: props.root, name: props.name || props.root, icon: null }; }, 16) : createComponent(Icon, { get name() { return props.open() ? "folder-open" : "folder"; }, size: "small" }));`
    );

  return {
    applied: true,
    code: patched,
    note: "Replaced FilesRoot project folder icon with resolved project icon"
  };
}

/**
 * Chunk patch for `home-*.js`:
 * Displays the project's custom/auto icon on recent project cards on the Home screen.
 */
export function transformHomeProjectIconChunk(code) {
  if (!code.includes("home.recentProjects")) {
    return { applied: false, skipped: true, code, note: "Not home chunk" };
  }

  const homeFolderRe =
    /insert\((\w[\w$]*),\s*createComponent\(PaperIcon,\s*\{\s*name:\s*"folder",\s*"class":\s*"size-6 shrink-0 text-text-secondary"\s*\}\),\s*(\w[\w$]*)\);/;

  if (!homeFolderRe.test(code)) {
    return { applied: false, code, note: "Home recent project folder icon anchor not found" };
  }

  const patched =
    'import { mountReactiveProjectIcon as __mtmMountProjectIcon } from "/__mod__/shared/project-icons.js";\n' +
    code.replace(
      homeFolderRe,
      (_m, parentVar, anchorVar) =>
        `insert(${parentVar}, __mtmMountProjectIcon(() => ({ worktree: project.worktree, name: project.name || getFilename(project.worktree) || project.worktree, icon: project.icon || null }), 22), ${anchorVar});`
    );

  return {
    applied: true,
    code: patched,
    note: "Replaced Home recent project folder icon with resolved project icon"
  };
}

/**
 * Chunk patch for `dialog-edit-project-*.js`:
 * Embeds the gogigrav-style project icon picker inside DialogEditProject and persists on Save.
 */
export function transformDialogEditProjectChunk(code) {
  if (!code.includes("function DialogEditProject(")) {
    return { applied: false, skipped: true, code, note: "Not edit project dialog chunk" };
  }

  const storeAnchorRe = /(const\s+\[store,\s*setStore\]\s*=\s*createStore\(\{[\s\S]{0,200}?\}\);)/;
  const mutationFnRe = /(mutationFn:\s*async\s*\(\)\s*=>\s*\{)/;
  const nameFieldEndRe =
    /(onChange:\s*\(v\)\s*=>\s*setStore\("name",\s*v\)\s*\}\),\s*null\);)/;
  const dialogWidthRe = /"class":\s*"w-full max-w-\[480px\] mx-auto"/;

  if (!storeAnchorRe.test(code) || !mutationFnRe.test(code) || !nameFieldEndRe.test(code)) {
    return { applied: false, code, note: "DialogEditProject anchors not found" };
  }

  let patched =
    'import { mountProjectIconPicker as __mtmMountProjectIconPicker } from "/__mod__/shared/project-icon-picker.js";\n' +
    code;

  patched = patched.replace(storeAnchorRe, `$1\n  let __mtmIconPicker = null;`);
  patched = patched.replace(
    mutationFnRe,
    `$1\n      if (__mtmIconPicker) {\n        const __mtmIconRes = await __mtmIconPicker.save();\n        if (__mtmIconRes && __mtmIconRes.ok === false) return;\n      }`
  );
  patched = patched.replace(
    nameFieldEndRe,
    `$1\n      const __mtmIconHost = document.createElement("div");\n      __mtmIconHost.className = "mtm-edit-proj-icon-host";\n      __mtmIconPicker = __mtmMountProjectIconPicker(__mtmIconHost, {\n        worktree: props.project.worktree,\n        getProjectName: () => store.name.trim() || folderName(),\n        getLang: () => (language.locale?.() === "en" ? "en" : "ru")\n      });\n      insert(_el$2, __mtmIconHost, null);`
  );
  if (dialogWidthRe.test(patched)) {
    patched = patched.replace(dialogWidthRe, `"class": "w-full max-w-[520px] mx-auto"`);
  }

  return {
    applied: true,
    code: patched,
    note: "Added gogigrav-style project icon picker to DialogEditProject"
  };
}

export function createProjectIconsPlugin() {
  return {
    id: "project-icons",
    name: "Project Icons",
    version: "0.1.0",
    description:
      "Auto-discovers and lets users configure custom per-project icons (analogous to gogigrav) displayed wherever project folders appear.",

    setup({ config, protocol, ipc }) {
      let revision = 1;
      const allowedExternalPaths = new Set();

      const getConfiguredOverride = (worktree) => {
        const key = normalizeProjectIconKey(worktree);
        if (!key) return "";
        const map = config.get()?.projectIcons || {};
        return typeof map[key] === "string" ? map[key] : "";
      };

      const isAllowedExternalFile = (absPath) => {
        if (!absPath) return false;
        const norm = normalizeProjectIconKey(absPath);
        if (allowedExternalPaths.has(norm)) return true;
        const map = config.get()?.projectIcons || {};
        for (const val of Object.values(map)) {
          if (typeof val === "string" && path.isAbsolute(val) && normalizeProjectIconKey(val) === norm) {
            return true;
          }
        }
        return false;
      };

      protocol.addChunkPatch({
        id: "desktop-project-icon-index",
        match: /^\/assets\/index-[^/]+\.js$/,
        transform: transformIndexProjectIconChunk
      });

      protocol.addChunkPatch({
        id: "desktop-project-icon-session",
        match: /^\/assets\/session-[^/]+\.js$/,
        transform: transformSessionFilesRootIconChunk
      });

      protocol.addChunkPatch({
        id: "desktop-project-icon-home",
        match: /^\/assets\/home-[^/]+\.js$/,
        transform: transformHomeProjectIconChunk
      });

      protocol.addChunkPatch({
        id: "desktop-project-icon-edit-dialog",
        match: /^\/assets\/dialog-edit-project-[^/]+\.js$/,
        transform: transformDialogEditProjectChunk
      });

      protocol.addModRoute("/__mod__/project-icon", async (_request, url) => {
        const mode = url.searchParams.get("mode") || "resolved";
        const root = url.searchParams.get("root") || "";
        if (!root) {
          return new Response("Missing root", { status: 400 });
        }

        if (mode === "file") {
          const file = url.searchParams.get("file") || "";
          if (!file) return new Response("Missing file", { status: 400 });
          const isExternal = path.isAbsolute(file);
          if (isExternal && !isAllowedExternalFile(file)) {
            return new Response("Forbidden", { status: 403 });
          }
          const loaded = loadProjectIconFile(root, file, { allowExternal: isExternal });
          if (!loaded) return new Response("Not Found", { status: 404 });
          return new Response(loaded.bytes, {
            status: 200,
            headers: {
              "Content-Type": loaded.mimeType,
              "Cache-Control": "no-store"
            }
          });
        }

        const override = getConfiguredOverride(root);
        const resolved = resolveProjectIcon(root, override);
        if (!resolved.found || !resolved.bytes) {
          return new Response("Not Found", { status: 404 });
        }
        return new Response(resolved.bytes, {
          status: 200,
          headers: {
            "Content-Type": resolved.mimeType,
            "Cache-Control": "no-store"
          }
        });
      });

      ipc.handleMod("mod:project-icons:resolve", (_event, payload) => {
        const worktree = typeof payload === "string" ? payload : payload?.worktree;
        const key = normalizeProjectIconKey(worktree);
        if (!key) {
          return { found: false, key: "", mode: "auto", override: "", resolvedPath: null, url: null, revision };
        }
        const configuredOverride = getConfiguredOverride(worktree);
        const hasExplicitOverrideArg =
          payload && typeof payload === "object" && typeof payload.override === "string";
        const effectiveOverride = hasExplicitOverrideArg ? payload.override.trim() : configuredOverride;
        const resolved = resolveProjectIcon(worktree, effectiveOverride);
        const url = resolved.found
          ? hasExplicitOverrideArg
            ? buildFilePreviewIconUrl(worktree, resolved.path, revision)
            : buildResolvedIconUrl(worktree, revision)
          : null;
        return {
          found: resolved.found,
          key,
          worktree,
          mode: effectiveOverride ? "custom" : "auto",
          override: effectiveOverride,
          resolvedPath: resolved.found ? resolved.path : null,
          source: resolved.source || null,
          url,
          revision
        };
      });

      ipc.handleMod("mod:project-icons:list-images", async (_event, worktree) => {
        return listProjectImageFiles(worktree);
      });

      ipc.handleMod("mod:project-icons:set", (_event, payload) => {
        const worktree = payload?.worktree;
        const key = normalizeProjectIconKey(worktree);
        if (!key) {
          return { ok: false, error: "Invalid project path" };
        }
        const rawPath = typeof payload?.iconPath === "string" ? payload.iconPath.trim() : "";
        if (rawPath) {
          const loaded = loadProjectIconFile(worktree, rawPath, { allowExternal: true });
          if (!loaded) {
            return { ok: false, error: `Cannot use "${rawPath}" as an icon` };
          }
          if (path.isAbsolute(rawPath)) {
            allowedExternalPaths.add(normalizeProjectIconKey(rawPath));
          }
        }

        config.update({
          projectIcons: {
            [key]: rawPath || null
          }
        });
        revision += 1;

        const resolved = resolveProjectIcon(worktree, rawPath);
        const result = {
          ok: true,
          found: resolved.found,
          key,
          worktree,
          mode: rawPath ? "custom" : "auto",
          override: rawPath,
          resolvedPath: resolved.found ? resolved.path : null,
          source: resolved.source || null,
          url: resolved.found ? buildResolvedIconUrl(worktree, revision) : null,
          revision
        };
        ipc.broadcast("mod:project-icons-changed", result);
        return result;
      });

      ipc.handleMod("mod:project-icons:choose-file", async (_event, worktree) => {
        const parent = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null;
        const options = {
          title: "Choose project icon",
          defaultPath: typeof worktree === "string" && worktree && fs.existsSync(worktree) ? worktree : undefined,
          properties: ["openFile"],
          filters: [
            { name: "Images", extensions: ICON_EXTENSIONS }
          ]
        };
        const picked = parent
          ? await dialog.showOpenDialog(parent, options)
          : await dialog.showOpenDialog(options);
        if (picked.canceled || !picked.filePaths?.length) {
          return { canceled: true };
        }
        let chosen = picked.filePaths[0];
        if (typeof worktree === "string" && worktree) {
          const rel = path.relative(worktree, chosen);
          if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
            chosen = rel.replace(/\\/g, "/");
          }
        }
        const loaded = loadProjectIconFile(worktree, chosen, { allowExternal: true });
        if (!loaded) {
          return { canceled: false, ok: false, path: chosen, error: `Cannot use "${chosen}" as an icon` };
        }
        if (path.isAbsolute(chosen)) {
          allowedExternalPaths.add(normalizeProjectIconKey(chosen));
        }
        revision += 1;
        return {
          canceled: false,
          ok: true,
          path: chosen,
          previewUrl: buildFilePreviewIconUrl(worktree, chosen, revision)
        };
      });
    }
  };
}
