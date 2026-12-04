import fs from "node:fs";
import path from "node:path";
import { app, BrowserWindow, nativeImage, shell } from "electron";
import { getAppUserDataDir } from "../config.mjs";

const VALID_VARIANTS = new Set(["dark", "light", "theme"]);
const ICONS_DIR_NAME = "multitool-mod-icons";
const META_FILENAME = "meta.json";

/**
 * Packs an array of `{ size: number, data: Buffer }` PNG frames into a valid
 * multi-resolution Windows ICO buffer (PNG-in-ICO, supported on Windows Vista+).
 */
export function buildIcoBuffer(frames) {
  const sorted = [...frames]
    .filter((f) => f && Number.isFinite(f.size) && f.size > 0 && Buffer.isBuffer(f.data) && f.data.length > 0)
    .sort((a, b) => a.size - b.size);

  if (sorted.length === 0) {
    throw new Error("No valid PNG frames provided to build ICO");
  }

  const headerSize = 6;
  const entrySize = 16;
  const dirSize = headerSize + entrySize * sorted.length;
  const totalDataSize = sorted.reduce((sum, f) => sum + f.data.length, 0);
  const out = Buffer.alloc(dirSize + totalDataSize);

  // ICONDIR header
  out.writeUInt16LE(0, 0); // reserved
  out.writeUInt16LE(1, 2); // type = 1 (ICO)
  out.writeUInt16LE(sorted.length, 4); // count

  let dataOffset = dirSize;
  for (let i = 0; i < sorted.length; i++) {
    const frame = sorted[i];
    const entryOffset = headerSize + i * entrySize;
    const dim = frame.size >= 256 ? 0 : frame.size;

    out.writeUInt8(dim, entryOffset + 0); // width
    out.writeUInt8(dim, entryOffset + 1); // height
    out.writeUInt8(0, entryOffset + 2); // color palette count
    out.writeUInt8(0, entryOffset + 3); // reserved
    out.writeUInt16LE(1, entryOffset + 4); // color planes
    out.writeUInt16LE(32, entryOffset + 6); // bits per pixel
    out.writeUInt32LE(frame.data.length, entryOffset + 8); // bytes in resource
    out.writeUInt32LE(dataOffset, entryOffset + 12); // offset

    frame.data.copy(out, dataOffset);
    dataOffset += frame.data.length;
  }

  return out;
}

function writeFileAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, filePath);
}

function isInteractiveWindow(win) {
  if (!win || win.isDestroyed()) return false;
  try {
    if (win.webContents && typeof win.webContents.isOffscreen === "function" && win.webContents.isOffscreen()) {
      return false;
    }
  } catch {
  }
  return true;
}

export function createWindowIconPlugin() {
  return {
    id: "window-icon",
    name: "Window Icon Customizer",
    version: "0.1.0",
    description: "Replaces the runtime window/taskbar icon using MultiTool's titlebar SVG mark (dark & light styles).",

    setup({ config, ipc, resourcesDir }) {
      const iconsDir = path.join(getAppUserDataDir(), ICONS_DIR_NAME);
      const metaPath = path.join(iconsDir, META_FILENAME);
      let lastError = null;
      let appliedVariant = null;

      function getVariantPaths(variant) {
        return {
          icoPath: path.join(iconsDir, `titlebar-${variant}.ico`),
          pngPath: path.join(iconsDir, `titlebar-${variant}.png`)
        };
      }

      function readMeta() {
        try {
          if (fs.existsSync(metaPath)) {
            const parsed = JSON.parse(fs.readFileSync(metaPath, "utf8"));
            if (parsed && typeof parsed === "object") return parsed;
          }
        } catch {
        }
        return { variants: {} };
      }

      function writeMeta(meta) {
        try {
          writeFileAtomic(metaPath, JSON.stringify(meta, null, 2) + "\n");
        } catch (err) {
          console.warn("[MultiToolMod][window-icon] Failed to write icon metadata:", err?.message || err);
        }
      }

      function resolveStockIconPath() {
        const candidates = [
          path.join(resourcesDir, "icons", "icon.ico"),
          path.join(resourcesDir, "icons", "256x256.png"),
          path.join(process.resourcesPath || resourcesDir, "icons", "icon.ico"),
          path.join(process.resourcesPath || resourcesDir, "icons", "256x256.png")
        ];
        for (const p of candidates) {
          if (p && fs.existsSync(p)) return p;
        }
        return null;
      }

      function loadNativeIconForVariant(variant) {
        const { icoPath, pngPath } = getVariantPaths(variant);
        if (process.platform === "win32" && fs.existsSync(icoPath)) {
          const icoImg = nativeImage.createFromPath(icoPath);
          if (!icoImg.isEmpty()) return { image: icoImg, path: icoPath };
        }
        if (fs.existsSync(pngPath)) {
          const pngImg = nativeImage.createFromPath(pngPath);
          if (!pngImg.isEmpty()) return { image: pngImg, path: pngPath };
        }
        if (fs.existsSync(icoPath)) {
          const icoImg = nativeImage.createFromPath(icoPath);
          if (!icoImg.isEmpty()) return { image: icoImg, path: icoPath };
        }
        return null;
      }

      function loadStockIcon() {
        const stockPath = resolveStockIconPath();
        if (!stockPath) return null;
        const img = nativeImage.createFromPath(stockPath);
        return img.isEmpty() ? null : { image: img, path: stockPath };
      }

      function applyToWindow(win) {
        if (!isInteractiveWindow(win)) return false;
        const cfg = config.get().windowIcon || { enabled: false, variant: "dark" };

        if (!cfg.enabled) {
          const stock = loadStockIcon();
          if (stock && typeof win.setIcon === "function") {
            try {
              win.setIcon(stock.image);
            } catch (err) {
              console.warn("[MultiToolMod][window-icon] Failed to restore stock icon:", err?.message || err);
            }
          }
          return false;
        }

        const variant = VALID_VARIANTS.has(cfg.variant) ? cfg.variant : "dark";
        const loaded = loadNativeIconForVariant(variant);
        if (!loaded) return false;

        try {
          if (typeof win.setIcon === "function") {
            win.setIcon(loaded.image);
          }
          return true;
        } catch (err) {
          lastError = err?.message || String(err);
          console.warn("[MultiToolMod][window-icon] Failed to apply custom icon:", lastError);
          return false;
        }
      }

      function applyToAllWindows() {
        const cfg = config.get().windowIcon || { enabled: false, variant: "dark" };
        const variant = VALID_VARIANTS.has(cfg.variant) ? cfg.variant : "dark";
        lastError = null;

        let anyApplied = false;
        for (const win of BrowserWindow.getAllWindows()) {
          if (applyToWindow(win)) {
            anyApplied = true;
          }
        }

        if (cfg.enabled) {
          const loaded = loadNativeIconForVariant(variant);
          if (loaded) {
            appliedVariant = variant;
            if (process.platform === "darwin" && app.dock?.setIcon) {
              const { pngPath } = getVariantPaths(variant);
              if (fs.existsSync(pngPath)) {
                const dockImg = nativeImage.createFromPath(pngPath);
                if (!dockImg.isEmpty()) app.dock.setIcon(dockImg);
              }
            }
          } else {
            appliedVariant = null;
          }
        } else {
          appliedVariant = null;
          if (process.platform === "darwin" && app.dock?.setIcon) {
            const stock = loadStockIcon();
            if (stock) app.dock.setIcon(stock.image);
          }
        }

        return anyApplied;
      }

      function getState() {
        const cfg = config.get().windowIcon || { enabled: false, variant: "dark" };
        const variant = VALID_VARIANTS.has(cfg.variant) ? cfg.variant : "dark";
        const meta = readMeta();

        const cachedVariants = {};
        for (const v of VALID_VARIANTS) {
          const { icoPath, pngPath } = getVariantPaths(v);
          cachedVariants[v] = {
            exists: fs.existsSync(icoPath) && fs.existsSync(pngPath),
            icoPath,
            pngPath,
            sourceHash: meta.variants?.[v]?.sourceHash || null,
            updatedAt: meta.variants?.[v]?.updatedAt || null
          };
        }

        const activeCache = cachedVariants[variant];
        return {
          enabled: Boolean(cfg.enabled),
          variant,
          applied: Boolean(cfg.enabled && appliedVariant === variant && activeCache?.exists),
          activeIconPath: activeCache?.exists ? activeCache.icoPath : null,
          iconsDir,
          cachedVariants,
          lastError
        };
      }

      function broadcastState() {
        ipc.broadcast("mod:window-icon-state", getState());
      }

      app.on("browser-window-created", (_event, win) => {
        if (!isInteractiveWindow(win)) return;
        const cfg = config.get().windowIcon;
        if (!cfg?.enabled) return;

        applyToWindow(win);
        win.once("ready-to-show", () => {
          if (config.get().windowIcon?.enabled) {
            applyToWindow(win);
          }
        });
      });

      config.onChange((next, prev) => {
        const prevW = prev?.windowIcon || {};
        const nextW = next?.windowIcon || {};
        if (prevW.enabled !== nextW.enabled || prevW.variant !== nextW.variant) {
          applyToAllWindows();
          broadcastState();
        }
      });

      ipc.handleMod("mod:window-icon:get-state", () => getState());

      ipc.handleMod("mod:window-icon:apply-rendered", (_event, payload) => {
        const variant = VALID_VARIANTS.has(payload?.variant) ? payload.variant : null;
        if (!variant) {
          throw new Error(`Invalid window icon variant: ${payload?.variant}`);
        }

        const rawFrames = Array.isArray(payload?.frames) ? payload.frames : [];
        const decoded = [];
        for (const f of rawFrames) {
          if (!f || typeof f.pngBase64 !== "string" || !Number.isFinite(f.size)) continue;
          const data = Buffer.from(f.pngBase64, "base64");
          if (data.length > 0) {
            decoded.push({ size: Math.round(f.size), data });
          }
        }
        if (decoded.length === 0) {
          throw new Error("No PNG frames received for window icon");
        }

        const icoBuffer = buildIcoBuffer(decoded);
        const largest = [...decoded].sort((a, b) => b.size - a.size)[0];
        const { icoPath, pngPath } = getVariantPaths(variant);

        writeFileAtomic(icoPath, icoBuffer);
        writeFileAtomic(pngPath, largest.data);

        const meta = readMeta();
        if (!meta.variants || typeof meta.variants !== "object") meta.variants = {};
        meta.variants[variant] = {
          sourceHash: typeof payload?.sourceHash === "string" ? payload.sourceHash : null,
          updatedAt: Date.now()
        };
        writeMeta(meta);

        lastError = null;
        applyToAllWindows();
        const state = getState();
        broadcastState();
        return state;
      });

      ipc.handleMod("mod:window-icon:open-folder", async () => {
        fs.mkdirSync(iconsDir, { recursive: true });
        await shell.openPath(iconsDir);
        return { ok: true, iconsDir };
      });
    }
  };
}
