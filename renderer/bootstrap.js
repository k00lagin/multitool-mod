import { initSettingsHost, registerSettingsSection, selectSettingsTab } from "./ui/settings-host.js";
import { createTelemetrySettingsSection } from "./plugins/telemetry-settings.js";
import { createWindowIconSettingsSection, initWindowIconSync } from "./plugins/window-icon-settings.js";
import {
  createContextTooltipBehaviorSettingsSection,
  createDevtoolsSettingsSection,
  createMeetingsBehaviorSettingsSection,
  createModelPickerBehaviorSettingsSection,
  createQueuedMessagesBehaviorSettingsSection,
  createRightPanelBehaviorSettingsSection,
  createSidebarBehaviorSettingsSection
} from "./plugins/behavior-settings.js";
import { createUpdateSettingsSection } from "./plugins/update-settings.js";
import { createSharingSettingsSection } from "./plugins/sharing-settings.js";
import { initMultishefPicker } from "./plugins/multishef-picker.js";
import { initUpdateToast } from "./plugins/update-toast.js";
import { initMiniToolbars } from "./plugins/mini-toolbars.js";
import { initSidebarInbox } from "./plugins/sidebar-inbox.js";
import { initSidebarMeta } from "./plugins/sidebar-meta.js";
import { initHeaderWordmark } from "./plugins/header-wordmark.js";
import { initUnifiedTitlebar } from "./plugins/unified-titlebar.js";
import { initMeetingsPanel } from "./plugins/meetings-panel.js";
import { initUnifiedRightPanel } from "./plugins/unified-right-panel.js";
import { initQueuedInChat } from "./plugins/queued-in-chat.js";

function bootstrapRenderer() {
  if (window.__multitoolModRendererBooted) return;
  window.__multitoolModRendererBooted = true;

  // Public extension API for future UI plugins/scripts
  window.multitoolModUI = {
    registerSettingsSection,
    selectSettingsTab
  };

  registerSettingsSection(createTelemetrySettingsSection());
  registerSettingsSection(createWindowIconSettingsSection());
  registerSettingsSection(createSharingSettingsSection());
  registerSettingsSection(createUpdateSettingsSection());
  registerSettingsSection(createSidebarBehaviorSettingsSection());
  registerSettingsSection(createRightPanelBehaviorSettingsSection());
  registerSettingsSection(createMeetingsBehaviorSettingsSection());
  registerSettingsSection(createQueuedMessagesBehaviorSettingsSection());
  registerSettingsSection(createContextTooltipBehaviorSettingsSection());
  registerSettingsSection(createModelPickerBehaviorSettingsSection());
  registerSettingsSection(createDevtoolsSettingsSection());
  initSettingsHost();
  initUpdateToast();
  initWindowIconSync();
  initMiniToolbars();
  initSidebarInbox();
  initHeaderWordmark();
  initUnifiedTitlebar();
  initMeetingsPanel();
  initUnifiedRightPanel();
  initQueuedInChat();
  initMultishefPicker();
  initSidebarMeta();

  console.log("[MultiToolMod] Renderer initialized");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootstrapRenderer, { once: true });
} else {
  bootstrapRenderer();
}
