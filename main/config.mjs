import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { app } from "electron";

const APP_ID = "ai.gigatool.desktop";
const CONFIG_FILENAME = "multitool-mod.json";
const DEFAULT_DIRECT_PORT = 4096;

function generateAccessToken() {
  return crypto.randomBytes(24).toString("base64url");
}

function normalizePort(raw, fallback) {
  const n = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
  if (Number.isInteger(n) && n >= 1024 && n <= 65535) return n;
  return fallback;
}

function normalizeHttpsPort(raw, fallback = 443) {
  const n = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
  if (Number.isInteger(n) && n >= 1 && n <= 65535) return n;
  return fallback;
}

function normalizePeerUrl(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    const u = new URL(withProto);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    u.hash = "";
    u.search = "";
    return u.toString().replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function normalizePeers(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const url = normalizePeerUrl(item.url);
    if (!url) continue;
    const id = typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 64) : `peer_${crypto.randomBytes(6).toString("hex")}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 80) : url.replace(/^https?:\/\//i, "");
    const token = typeof item.token === "string" ? item.token.trim().slice(0, 512) : "";
    const networkKind = typeof item.networkKind === "string" && item.networkKind.trim() ? item.networkKind.trim().slice(0, 32) : null;
    const addedAt = typeof item.addedAt === "number" && Number.isFinite(item.addedAt) ? item.addedAt : Date.now();
    out.push({ id, name, url, token, networkKind, addedAt });
    if (out.length >= 32) break;
  }
  return out;
}

function normalizeSessionHosts(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const entries = [];
  for (const [sessionId, item] of Object.entries(raw)) {
    if (typeof sessionId !== "string" || !sessionId.trim() || !item || typeof item !== "object") continue;
    const url = normalizePeerUrl(item.url);
    if (!url) continue;
    const peerId = typeof item.peerId === "string" && item.peerId.trim() ? item.peerId.trim().slice(0, 64) : null;
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 80) : url.replace(/^https?:\/\//i, "");
    const directory = typeof item.directory === "string" && item.directory.trim() ? item.directory.trim().slice(0, 512) : null;
    const boundAt = typeof item.boundAt === "number" && Number.isFinite(item.boundAt) ? item.boundAt : Date.now();
    entries.push([sessionId.trim().slice(0, 128), { peerId, url, name, directory, boundAt }]);
  }
  entries.sort((a, b) => b[1].boundAt - a[1].boundAt);
  const out = {};
  for (const [id, val] of entries.slice(0, 500)) {
    out[id] = val;
  }
  return out;
}

function normalizeProjectIcons(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof key !== "string" || !key.trim()) continue;
    if (typeof value !== "string" || !value.trim()) continue;
    out[key.trim().slice(0, 1024)] = value.trim().slice(0, 1024);
  }
  return out;
}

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
    // Style preset: "dark" | "light" | "theme" (auto-matches current theme colors)
    variant: "dark"
  },
  devtools: {
    // Toggle Electron DevTools via Ctrl+Shift+I
    ctrlShiftI: false
  },
  behavior: {
    sidebarAutoPeek: true,
    sidebarInbox: true,
    richChatTooltips: true,
    contextHoverTooltip: true,
    meetingsInSidePanel: true,
    unifiedRightPanel: true,
    queuedMessagesInChat: true,
    modelPicker: true
  },
  appearance: {
    // Compact icon-only sidebar footer (Settings + Limits) and Theme toggle in window titlebar
    miniToolbars: true,
    // Replace titlebar text with stylized SVG wordmark and move sidebar toggle into icon logo spot
    headerWordmark: true,
    // Merge chat title and right sidebar controls into the desktop window titlebar
    unifiedTitlebar: true
  },
  sharing: {
    networkAccess: {
      // Direct LAN / Tailscale / NetBird network exposure (bypasses cloud relay server)
      enabled: false,
      port: DEFAULT_DIRECT_PORT,
      defaultEndpointId: null,
      accessToken: "",
      tailscaleServeEnabled: false,
      tailscaleServePort: 443
    },
    multishef: {
      // Connect directly to MultiTool instances on other computers using Shef strategies
      enabled: false,
      defaultTargetId: "local",
      peers: [],
      sessionHosts: {}
    }
  },
  projectIcons: {}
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
  if (w.variant === "dark" || w.variant === "light" || w.variant === "theme") {
    base.windowIcon.variant = w.variant;
  }

  const d = raw.devtools && typeof raw.devtools === "object" ? raw.devtools : {};
  base.devtools.ctrlShiftI = d.ctrlShiftI === true;

  if (typeof raw.behavior?.sidebarAutoPeek === "boolean") {
    base.behavior.sidebarAutoPeek = raw.behavior.sidebarAutoPeek;
  }
  if (typeof raw.behavior?.sidebarInbox === "boolean") {
    base.behavior.sidebarInbox = raw.behavior.sidebarInbox;
  }
  if (typeof raw.behavior?.richChatTooltips === "boolean") {
    base.behavior.richChatTooltips = raw.behavior.richChatTooltips;
  }
  if (typeof raw.behavior?.contextHoverTooltip === "boolean") {
    base.behavior.contextHoverTooltip = raw.behavior.contextHoverTooltip;
  }
  if (typeof raw.behavior?.meetingsInSidePanel === "boolean") {
    base.behavior.meetingsInSidePanel = raw.behavior.meetingsInSidePanel;
  }
  if (typeof raw.behavior?.unifiedRightPanel === "boolean") {
    base.behavior.unifiedRightPanel = raw.behavior.unifiedRightPanel;
  }
  if (typeof raw.behavior?.queuedMessagesInChat === "boolean") {
    base.behavior.queuedMessagesInChat = raw.behavior.queuedMessagesInChat;
  }
  if (typeof raw.behavior?.modelPicker === "boolean") {
    base.behavior.modelPicker = raw.behavior.modelPicker;
  }

  const a = raw.appearance && typeof raw.appearance === "object" ? raw.appearance : {};
  if (typeof a.miniToolbars === "boolean") {
    base.appearance.miniToolbars = a.miniToolbars;
  }
  if (typeof a.headerWordmark === "boolean") {
    base.appearance.headerWordmark = a.headerWordmark;
  }
  if (typeof a.unifiedTitlebar === "boolean") {
    base.appearance.unifiedTitlebar = a.unifiedTitlebar;
  }

  const s = raw.sharing && typeof raw.sharing === "object" ? raw.sharing : {};
  const na = s.networkAccess && typeof s.networkAccess === "object" ? s.networkAccess : {};
  base.sharing.networkAccess.enabled = na.enabled === true;
  base.sharing.networkAccess.port = normalizePort(na.port, DEFAULT_DIRECT_PORT);
  base.sharing.networkAccess.defaultEndpointId =
    typeof na.defaultEndpointId === "string" && na.defaultEndpointId.trim() ? na.defaultEndpointId.trim() : null;
  base.sharing.networkAccess.accessToken =
    typeof na.accessToken === "string" && na.accessToken.trim().length >= 16
      ? na.accessToken.trim().slice(0, 256)
      : generateAccessToken();
  base.sharing.networkAccess.tailscaleServeEnabled = na.tailscaleServeEnabled === true;
  base.sharing.networkAccess.tailscaleServePort = normalizeHttpsPort(na.tailscaleServePort, 443);

  const ms = s.multishef && typeof s.multishef === "object" ? s.multishef : {};
  base.sharing.multishef.enabled = ms.enabled === true;
  base.sharing.multishef.peers = normalizePeers(ms.peers);
  base.sharing.multishef.sessionHosts = normalizeSessionHosts(ms.sessionHosts);
  const targetId = typeof ms.defaultTargetId === "string" && ms.defaultTargetId.trim() ? ms.defaultTargetId.trim() : "local";
  base.sharing.multishef.defaultTargetId =
    targetId === "local" || base.sharing.multishef.peers.some((p) => p.id === targetId) ? targetId : "local";
  base.projectIcons = normalizeProjectIcons(raw.projectIcons);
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
        if (!raw?.sharing?.networkAccess?.accessToken) {
          save();
        }
      } else {
        state = normalizeConfig(cloneDefaults());
        save();
      }
    } catch (err) {
      console.warn("[MultiToolMod] Failed to read config, using defaults:", err?.message || err);
      state = normalizeConfig(cloneDefaults());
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
      behavior: {
        ...state.behavior,
        ...(patch?.behavior && typeof patch.behavior === "object" ? patch.behavior : {})
      },
      appearance: {
        ...state.appearance,
        ...(patch?.appearance && typeof patch.appearance === "object" ? patch.appearance : {})
      },
      sharing: {
        networkAccess: {
          ...state.sharing.networkAccess,
          ...(patch?.sharing?.networkAccess && typeof patch.sharing.networkAccess === "object"
            ? patch.sharing.networkAccess
            : {})
        },
        multishef: {
          ...state.sharing.multishef,
          ...(patch?.sharing?.multishef && typeof patch.sharing.multishef === "object"
            ? patch.sharing.multishef
            : {})
        }
      },
      projectIcons: {
        ...state.projectIcons,
        ...(patch?.projectIcons && typeof patch.projectIcons === "object" && !Array.isArray(patch.projectIcons)
          ? patch.projectIcons
          : {})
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
