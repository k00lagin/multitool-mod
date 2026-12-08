import fs from "node:fs";
import path from "node:path";
import { createConfigStore } from "./config.mjs";
import { installProtocolHooks } from "./hooks/protocol.mjs";
import { installPreloadHook } from "./hooks/preload.mjs";
import { installIpcHooks } from "./hooks/ipc.mjs";
import { createPluginManager } from "./plugin-manager.mjs";
import { createTelemetryControlPlugin } from "./plugins/telemetry-control.mjs";
import { createUpdateControlPlugin } from "./plugins/update-control.mjs";
import { createWindowIconPlugin } from "./plugins/window-icon.mjs";
import { createDevtoolsControlPlugin } from "./plugins/devtools-control.mjs";
import { createThemeSwitcherPlugin } from "./plugins/theme-switcher.mjs";
import { createNetworkSharingPlugin } from "./plugins/network-sharing.mjs";
import { createSettingsTabPlugin } from "./plugins/settings-tab.mjs";
import { createSidebarEdgePlugin } from "./plugins/sidebar-edge.mjs";
import { createSidebarInboxPlugin } from "./plugins/sidebar-inbox.mjs";
import { createSidebarMetaPlugin } from "./plugins/sidebar-meta.mjs";
import { createContextTooltipPlugin } from "./plugins/context-tooltip.mjs";
import { createMeetingsPanelPlugin } from "./plugins/meetings-panel.mjs";
import { createUnifiedRightPanelPlugin } from "./plugins/unified-right-panel.mjs";
import { createQueuedInChatPlugin } from "./plugins/queued-in-chat.mjs";
import { createModelPickerPlugin } from "./plugins/model-picker.mjs";
import { createModelsCatalogPlugin } from "./plugins/models-catalog.mjs";
import { createTurnTimelinePlugin } from "./plugins/turn-timeline.mjs";
import { createProjectIconsPlugin } from "./plugins/project-icons.mjs";

let initialized = false;

export async function bootstrap(env) {
  if (initialized) return;
  initialized = true;

  let modVersion = "0.1.0";
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(env.modRoot, "package.json"), "utf8"));
    if (pkg.version) modVersion = pkg.version;
  } catch {
  }

  console.log(`[MultiToolMod] Bootstrapping v${modVersion} from ${env.modRoot}`);

  const config = createConfigStore();
  const protocolHooks = installProtocolHooks({ modRoot: env.modRoot });
  const ipcHooks = installIpcHooks();
  installPreloadHook({ modRoot: env.modRoot });

  const context = {
    modVersion,
    modRoot: env.modRoot,
    resourcesDir: env.resourcesDir,
    asarPath: env.asarPath,
    config,
    protocol: protocolHooks,
    ipc: ipcHooks
  };

  const plugins = createPluginManager(context);
  plugins.register(createTelemetryControlPlugin());
  plugins.register(createUpdateControlPlugin());
  plugins.register(createWindowIconPlugin());
  plugins.register(createDevtoolsControlPlugin());
  plugins.register(createThemeSwitcherPlugin());
  plugins.register(createNetworkSharingPlugin());
  plugins.register(createSettingsTabPlugin());
  plugins.register(createSidebarEdgePlugin());
  plugins.register(createSidebarInboxPlugin());
  plugins.register(createSidebarMetaPlugin());
  plugins.register(createContextTooltipPlugin());
  plugins.register(createMeetingsPanelPlugin());
  plugins.register(createUnifiedRightPanelPlugin());
  plugins.register(createQueuedInChatPlugin());
  plugins.register(createModelPickerPlugin());
  plugins.register(createModelsCatalogPlugin());
  plugins.register(createTurnTimelinePlugin());
  plugins.register(createProjectIconsPlugin());
  await plugins.initAll();

  // Core mod IPC endpoints
  ipcHooks.handleMod("mod:get-info", () => ({
    version: modVersion,
    modRoot: env.modRoot,
    configPath: config.path,
    plugins: plugins.list(),
    patches: protocolHooks.getPatchStatuses()
  }));

  ipcHooks.handleMod("mod:get-config", () => config.get());

  ipcHooks.handleMod("mod:set-config", (_event, patch) => {
    const next = config.update(patch);
    ipcHooks.broadcast("mod:config-changed", next);
    return next;
  });
}
