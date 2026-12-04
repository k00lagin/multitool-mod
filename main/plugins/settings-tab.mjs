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
    description: "Adds the Mod Settings page to MultiTool's Settings dialog.",

    setup({ protocol }) {
      protocol.addChunkPatch({
        id: "dialog-settings-mod-tab",
        match: /^\/assets\/dialog-settings-[^/]+\.js$/,
        transform(code) {
          let patched = code;
          const missing = [];
          const modTitle = 'language.locale?.() === "en" ? "Mod Settings" : "Настройки мода"';

          // 1) Register tab display name for built-in Settings search results & panel header
          const tabNameRe = /(diagnostics:\s*language\.t\("settings\.tab\.diagnostics"\))/;
          if (tabNameRe.test(patched)) {
            patched = patched.replace(
              tabNameRe,
              `$1,\n    mod: ${modTitle}`
            );
          } else {
            missing.push("tabName");
          }

          // 1b) Register tab icon for the Settings panel top bar (introduced in v1.0.20261202)
          const tabIconRe = /(const\s+tabIcon\s*=\s*\([^)]*\)\s*=>\s*\(\{[\s\S]*?diagnostics:\s*"status")/;
          if (tabIconRe.test(patched)) {
            patched = patched.replace(tabIconRe, `$1,\n    mod: "wrench"`);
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
                  }), memo(() => ${modTitle})];
                }
              }), null);`;
            patched = patched.replace(triggerRe, (full) => `${full}${modTrigger}`);
          } else {
            missing.push("Tabs.Trigger");
          }

          // 3) Add native Tabs.Content right after the "diagnostics" Tabs.Content.
          //    Supports both the v1.0.20261202 settings-panel insert(_el$XX, Tabs.Content, null)
          //    layout and the legacy direct array layout.
          const modContentExpr = `createComponent(Tabs.Content, {
            value: "mod",
            "data-settings-tab": "mod",
            "class": "no-scrollbar",
            get forceMount() {
              return searched();
            },
            get children() {
              const container = document.createElement("div");
              container.setAttribute("data-mod-settings-root", "true");
              container.className = "mtm-root no-scrollbar";
              queueMicrotask(() => window.__multitoolModMountSettings?.(container));
              return container;
            }
          })`;

          const panelInsertRe =
            /(insert\((_el\$\d+),\s*createComponent\(Tabs\.Content,\s*\{\s*value:\s*"diagnostics",\s*"data-settings-tab":\s*"diagnostics",[\s\S]*?createComponent\(SettingsDiagnostics,\s*\{\}\);[\s\S]*?\}\),\s*null\);)/;
          const legacyArrayRe =
            /(createComponent\(Tabs\.Content,\s*\{\s*value:\s*"diagnostics",\s*"data-settings-tab":\s*"diagnostics",[\s\S]*?createComponent\(SettingsDiagnostics,\s*\{\}\);[\s\S]*?\}\)\s*\])/;

          const panelInsertMatch = patched.match(panelInsertRe);
          if (panelInsertMatch) {
            const panelVar = panelInsertMatch[2];
            patched = patched.replace(panelInsertRe, (full) => `${full}\n            insert(${panelVar}, ${modContentExpr}, null);`);
          } else if (legacyArrayRe.test(patched)) {
            patched = patched.replace(legacyArrayRe, (full) => `${full.slice(0, -1)}, ${modContentExpr}]`);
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
            note: "Injected the native Mod Settings page"
          };
        }
      });
    }
  };
}
