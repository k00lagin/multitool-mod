import { initSettingsHost, registerSettingsSection, selectSettingsTab } from "./ui/settings-host.js";
import { createTelemetrySettingsSection } from "./plugins/telemetry-settings.js";
import { createUpdateSettingsSection } from "./plugins/update-settings.js";
import { createWindowIconSettingsSection, initWindowIconSync } from "./plugins/window-icon-settings.js";
import { initUpdateToast } from "./plugins/update-toast.js";

function bootstrapRenderer() {
  if (window.__multitoolModRendererBooted) return;
  window.__multitoolModRendererBooted = true;

  // Public extension API for future UI plugins/scripts
  window.multitoolModUI = {
    registerSettingsSection,
    selectSettingsTab
  };

  registerSettingsSection(createTelemetrySettingsSection());
  registerSettingsSection(createUpdateSettingsSection());
  registerSettingsSection(createWindowIconSettingsSection());
  initSettingsHost();
  initUpdateToast();
  initWindowIconSync();

  console.log("[MultiToolMod] Renderer initialized");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootstrapRenderer, { once: true });
} else {
  bootstrapRenderer();
}
