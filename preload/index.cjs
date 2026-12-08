"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const modApi = {
  getInfo: () => ipcRenderer.invoke("mod:get-info"),
  getConfig: () => ipcRenderer.invoke("mod:get-config"),
  setConfig: (patch) => ipcRenderer.invoke("mod:set-config", patch),
  onConfigChanged: (cb) => {
    const handler = (_event, next) => cb(next);
    ipcRenderer.on("mod:config-changed", handler);
    return () => ipcRenderer.removeListener("mod:config-changed", handler);
  },
  getTelemetryStats: () => ipcRenderer.invoke("mod:telemetry:stats"),
  clearTelemetryQueue: () => ipcRenderer.invoke("mod:telemetry:clear-queue"),
  onTelemetryStats: (cb) => {
    const handler = (_event, stats) => cb(stats);
    ipcRenderer.on("mod:telemetry-stats", handler);
    return () => ipcRenderer.removeListener("mod:telemetry-stats", handler);
  },
  getUpdateState: () => ipcRenderer.invoke("mod:updates:get-state"),
  checkUpdates: () => ipcRenderer.invoke("mod:updates:check"),
  installUpdate: () => ipcRenderer.invoke("mod:updates:install"),
  ignoreUpdateVersion: (version) => ipcRenderer.invoke("mod:updates:ignore", version),
  unignoreUpdateVersion: (version) => ipcRenderer.invoke("mod:updates:unignore", version),
  openUpdateDownload: (kind) => ipcRenderer.invoke("mod:updates:open-download", kind),
  onUpdateState: (cb) => {
    const handler = (_event, state) => cb(state);
    ipcRenderer.on("mod:update-state", handler);
    return () => ipcRenderer.removeListener("mod:update-state", handler);
  },
  getWindowIconState: () => ipcRenderer.invoke("mod:window-icon:get-state"),
  applyRenderedWindowIcon: (payload) => ipcRenderer.invoke("mod:window-icon:apply-rendered", payload),
  openWindowIconFolder: () => ipcRenderer.invoke("mod:window-icon:open-folder"),
  onWindowIconState: (cb) => {
    const handler = (_event, state) => cb(state);
    ipcRenderer.on("mod:window-icon-state", handler);
    return () => ipcRenderer.removeListener("mod:window-icon-state", handler);
  },
  getSharingState: () => ipcRenderer.invoke("mod:sharing:get-state"),
  refreshSharingEndpoints: () => ipcRenderer.invoke("mod:sharing:refresh-endpoints"),
  setNetworkAccess: (patch) => ipcRenderer.invoke("mod:sharing:set-network-access", patch),
  regenerateSharingToken: () => ipcRenderer.invoke("mod:sharing:regenerate-token"),
  setTailscaleServe: (input) => ipcRenderer.invoke("mod:sharing:tailscale-serve", input),
  setMultishef: (patch) => ipcRenderer.invoke("mod:sharing:set-multishef", patch),
  probeSharingPeer: (input) => ipcRenderer.invoke("mod:sharing:probe-peer", input),
  probeAllSharingPeers: () => ipcRenderer.invoke("mod:sharing:probe-all-peers"),
  addSharingPeer: (input) => ipcRenderer.invoke("mod:sharing:add-peer", input),
  updateSharingPeer: (input) => ipcRenderer.invoke("mod:sharing:update-peer", input),
  removeSharingPeer: (peerId) => ipcRenderer.invoke("mod:sharing:remove-peer", peerId),
  allocRemoteChatDir: (input) => ipcRenderer.invoke("mod:sharing:alloc-remote-chat-dir", input),
  bindSessionHost: (input) => ipcRenderer.invoke("mod:sharing:bind-session", input),
  unbindSessionHost: (sessionId) => ipcRenderer.invoke("mod:sharing:unbind-session", sessionId),
  onSharingState: (cb) => {
    const handler = (_event, state) => cb(state);
    ipcRenderer.on("mod:sharing-state", handler);
    return () => ipcRenderer.removeListener("mod:sharing-state", handler);
  },
  browsePath: (inputPath) => ipcRenderer.invoke("mod:inbox:browse-path", inputPath),
  countArchivedChats: (peerIds) => ipcRenderer.invoke("mod:inbox:archive-count", peerIds),
  openPathInExplorer: (dirPath) => ipcRenderer.invoke("mod:inbox:open-in-explorer", dirPath),
  resolveProjectIcon: (worktree, override) => ipcRenderer.invoke("mod:project-icons:resolve", { worktree, override }),
  listProjectImages: (worktree) => ipcRenderer.invoke("mod:project-icons:list-images", worktree),
  setProjectIcon: (worktree, iconPath) => ipcRenderer.invoke("mod:project-icons:set", { worktree, iconPath }),
  chooseProjectIconFile: (worktree) => ipcRenderer.invoke("mod:project-icons:choose-file", worktree),
  onProjectIconsChanged: (cb) => {
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on("mod:project-icons-changed", handler);
    return () => ipcRenderer.removeListener("mod:project-icons-changed", handler);
  }
};

try {
  contextBridge.exposeInMainWorld("multitoolMod", modApi);
} catch (err) {
  console.error("[MultiToolMod] Failed to expose window.multitoolMod:", err);
}
