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
  }
};

try {
  contextBridge.exposeInMainWorld("multitoolMod", modApi);
} catch (err) {
  console.error("[MultiToolMod] Failed to expose window.multitoolMod:", err);
}
