import fs from "node:fs";
import path from "node:path";
import { app } from "electron";

const APP_ID = "ai.gigatool.desktop";
const CONFIG_FILENAME = "multitool-mod.json";

export const DEFAULT_CONFIG = Object.freeze({
  schemaVersion: 1,
  telemetry: {
    // Master toggle: OFF by default as requested.
    enabled: false,
    // Granular sub-toggles (effective when master toggle is ON; all OFF by default).
    productAnalytics: false,
    performanceMetrics: false,
    crossProductIdentity: false,
    gatewayReceipts: false,
    mementoAnalytics: false
  },
  updates: {
    // Block stock automatic & forced updates by default so the user stays in control.
    blockAutoUpdates: true,
    // Show a non-invasive dismissible notification when a newer version is found.
    showNotifications: true,
    // Perform a lightweight read-only check of latest.yml + release-notes.json at startup.
    checkOnStartup: true,
    // Update channel: "prod" or "greenfield"
    channel: "prod",
    // Versions the user chose to ignore in the floating notification
    ignoredVersions: []
  },
  windowIcon: {
    // Replace window/taskbar icon at runtime using the titlebar SVG mark
    enabled: false,
    // Style preset matching MultiTool's titlebar in dark or light theme ("dark" | "light")
    variant: "dark"
  },
  devtools: {
    // Toggle Electron DevTools via Ctrl+Shift+I
    ctrlShiftI: false
  },
  appearance: {
    // Compact icon-only sidebar footer (Settings + Limits) and Theme toggle in window titlebar
    miniToolbars: true,
    // Replace titlebar text with stylized SVG wordmark and move sidebar toggle into icon logo spot
    headerWordmark: true
  }
});

function cloneDefaults() {
  return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
}

function normalizeConfig(raw) {
  const base = cloneDefaults();
  if (!raw || typeof raw !== "object") return base;
  const t = raw.telemetry && typeof raw.telemetry === "object" ? raw.telemetry : {};
  base.telemetry.enabled = t.enabled === true;
  base.telemetry.productAnalytics = t.productAnalytics === true;
  base.telemetry.performanceMetrics = t.performanceMetrics === true;
  base.telemetry.crossProductIdentity = t.crossProductIdentity === true;
  base.telemetry.gatewayReceipts = t.gatewayReceipts === true;
  base.telemetry.mementoAnalytics = t.mementoAnalytics === true;

  const u = raw.updates && typeof raw.updates === "object" ? raw.updates : {};
  if (typeof u.blockAutoUpdates === "boolean") base.updates.blockAutoUpdates = u.blockAutoUpdates;
  if (typeof u.showNotifications === "boolean") base.updates.showNotifications = u.showNotifications;
  if (typeof u.checkOnStartup === "boolean") base.updates.checkOnStartup = u.checkOnStartup;
  if (u.channel === "prod" || u.channel === "greenfield") base.updates.channel = u.channel;
  if (Array.isArray(u.ignoredVersions)) {
    base.updates.ignoredVersions = [
      ...new Set(
        u.ignoredVersions
          .filter((v) => typeof v === "string" && v.trim().length > 0)
          .map((v) => v.trim())
      )
    ].slice(-50);
  }

  const w = raw.windowIcon && typeof raw.windowIcon === "object" ? raw.windowIcon : {};
  base.windowIcon.enabled = w.enabled === true;
  if (w.variant === "dark" || w.variant === "light") {
    base.windowIcon.variant = w.variant;
  }

  const d = raw.devtools && typeof raw.devtools === "object" ? raw.devtools : {};
  base.devtools.ctrlShiftI = d.ctrlShiftI === true;

  const a = raw.appearance && typeof raw.appearance === "object" ? raw.appearance : {};
  if (typeof a.miniToolbars === "boolean") {
    base.appearance.miniToolbars = a.miniToolbars;
  }
  if (typeof a.headerWordmark === "boolean") {
    base.appearance.headerWordmark = a.headerWordmark;
  }
  return base;
}

export function getAppUserDataDir() {
  if (process.env.MULTITOOL_E2E_PROFILE_DIR) {
    return process.env.MULTITOOL_E2E_PROFILE_DIR;
  }
  return path.join(app.getPath("appData"), APP_ID);
}

export function getConfigPath() {
  if (process.env.MULTITOOL_MOD_CONFIG) {
    return path.resolve(process.env.MULTITOOL_MOD_CONFIG);
  }
  return path.join(getAppUserDataDir(), CONFIG_FILENAME);
}

export function createConfigStore() {
  const configPath = getConfigPath();
  let state = cloneDefaults();
  const listeners = new Set();

  function load() {
    try {
      if (fs.existsSync(configPath)) {
        const raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
        state = normalizeConfig(raw);
      } else {
        state = cloneDefaults();
        save();
      }
    } catch (err) {
      console.warn("[MultiToolMod] Failed to read config, using defaults:", err?.message || err);
      state = cloneDefaults();
    }
    return get();
  }

  function save() {
    try {
      fs.mkdirSync(path.dirname(configPath), { recursive: true });
      const tmp = `${configPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n", "utf8");
      fs.renameSync(tmp, configPath);
    } catch (err) {
      console.warn("[MultiToolMod] Failed to write config:", err?.message || err);
    }
  }

  function get() {
    return JSON.parse(JSON.stringify(state));
  }

  function update(patch) {
    const prev = get();
    const next = normalizeConfig({
      ...state,
      ...patch,
      telemetry: {
        ...state.telemetry,
        ...(patch?.telemetry && typeof patch.telemetry === "object" ? patch.telemetry : {})
      },
      updates: {
        ...state.updates,
        ...(patch?.updates && typeof patch.updates === "object" ? patch.updates : {})
      },
      windowIcon: {
        ...state.windowIcon,
        ...(patch?.windowIcon && typeof patch.windowIcon === "object" ? patch.windowIcon : {})
      },
      devtools: {
        ...state.devtools,
        ...(patch?.devtools && typeof patch.devtools === "object" ? patch.devtools : {})
      },
      appearance: {
        ...state.appearance,
        ...(patch?.appearance && typeof patch.appearance === "object" ? patch.appearance : {})
      }
    });
    state = next;
    save();
    const snapshot = get();
    for (const listener of listeners) {
      try {
        listener(snapshot, prev);
      } catch (err) {
        console.error("[MultiToolMod] Config listener error:", err);
      }
    }
    return snapshot;
  }

  function onChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  load();

  return {
    path: configPath,
    get,
    update,
    onChange
  };
}
