/**
 * In-memory protocol patcher for `dialog-settings-*.js` that injects a native
 * Kobalte Tabs.Trigger + Tabs.Content ("mod") into DialogSettings.
 *
 * Benefits over pure DOM injection:
 * - Native keyboard navigation, focus management, and sidebar hover indicator
 * - Automatic integration with built-in Settings search (`settingsOnScreen`)
 * - Zero modification to app.asar; resilient to Vite chunk filename hashes
 *
 * If an upstream app update ever changes the anchors, the renderer automatically
 * falls back to DOM-based tab injection.
 */

export function createSettingsTabPlugin() {
  return {
    id: "settings-tab",
    name: "Mod Settings Tab",
    version: "0.1.0",
    description: "Adds a dedicated 'Mod' tab to MultiTool's Settings dialog.",

    setup({ protocol }) {
      protocol.addChunkPatch({
        id: "dialog-settings-mod-tab",
        match: /^\/assets\/dialog-settings-[^/]+\.js$/,
        transform(code) {
          let patched = code;
          const missing = [];

          // 1) Register tab display name for built-in Settings search results
          const tabNameRe = /(diagnostics:\s*language\.t\("settings\.tab\.diagnostics"\))/;
          if (tabNameRe.test(patched)) {
            patched = patched.replace(
              tabNameRe,
              `$1,\n    mod: language.locale?.() === "en" ? "Mod" : "Мод"`
            );
          } else {
            missing.push("tabName");
          }

          // 2) Add native Tabs.Trigger right after the "diagnostics" tab trigger
          const triggerRe =
            /(insert\((_el\$\d+),\s*createComponent\(Tabs\.Trigger,\s*mergeProps\(\(\)\s*=>\s*actionAttributes\("settings\.tab\.diagnostics\.select",\s*"settings"\),[\s\S]*?value:\s*"diagnostics"[\s\S]*?\)\),\s*null\);)/;
          const triggerMatch = patched.match(triggerRe);
          if (triggerMatch) {
            const listVar = triggerMatch[2];
            const modTrigger = `
              insert(${listVar}, createComponent(Tabs.Trigger, {
                "data-sidebar-hover-row": true,
                "data-mod-tab-trigger": "true",
                value: "mod",
                get children() {
                  return [createComponent(Icon, {
                    name: "wrench",
                    size: "small"
                  }), memo(() => language.locale?.() === "en" ? "Mod" : "Мод")];
                }
              }), null);`;
            patched = patched.replace(triggerRe, `$1${modTrigger}`);
          } else {
            missing.push("Tabs.Trigger");
          }

          // 3) Add native Tabs.Content right after the "diagnostics" Tabs.Content
          const contentRe =
            /(createComponent\(Tabs\.Content,\s*\{\s*value:\s*"diagnostics",\s*"data-settings-tab":\s*"diagnostics",[\s\S]*?createComponent\(SettingsDiagnostics,\s*\{\}\);[\s\S]*?\}\)\s*\])/;
          if (contentRe.test(patched)) {
            const modContent = `, createComponent(Tabs.Content, {
            value: "mod",
            "data-settings-tab": "mod",
            "class": "no-scrollbar",
            get forceMount() {
              return searched();
            },
            get children() {
              const container = document.createElement("div");
              container.setAttribute("data-mod-settings-root", "true");
              container.className = "h-full";
              queueMicrotask(() => window.__multitoolModMountSettings?.(container));
              return container;
            }
          })]`;
            patched = patched.replace(contentRe, (full) => full.slice(0, -1) + modContent);
          } else {
            missing.push("Tabs.Content");
          }

          if (missing.length > 0) {
            return {
              applied: false,
              code,
              note: `Anchors not matched: ${missing.join(", ")}`
            };
          }

          return {
            applied: true,
            code: patched,
            note: "Injected native Mod tab (tabName + Tabs.Trigger + Tabs.Content)"
          };
        }
      });
    }
  };
}
