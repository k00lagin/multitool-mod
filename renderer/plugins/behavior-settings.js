function createBehaviorToggle({ id, group, key, heading, title, description, defaultEnabled }) {
  return {
    id,
    tabId: "behavior",
    tabTitle: { ru: "Поведение", en: "Behavior" },

    mount(parent, { lang }) {
      const api = window.multitoolMod;
      const section = document.createElement("section");
      section.className = "mtm-section";
      section.innerHTML = `
        <h3 class="mtm-section-heading">${heading[lang]}</h3>
        <div class="mtm-card" data-slot="field-group" data-variant="outline">
          <div class="mtm-row" data-slot="field" data-orientation="horizontal">
            <div class="mtm-row-main" data-slot="field-content">
              <div class="mtm-row-title" data-slot="field-title"><span>${title[lang]}</span></div>
              <p class="mtm-row-desc" data-slot="field-description">${description[lang]}</p>
            </div>
            <div class="mtm-row-actions" data-slot="field-actions">
              <button type="button" class="mtm-switch" role="switch" data-component="switch" disabled>
                <span data-slot="switch-control"><span data-slot="switch-thumb"></span></span>
              </button>
            </div>
          </div>
        </div>`;
      const toggle = section.querySelector("button");
      toggle.setAttribute("aria-label", title[lang]);
      parent.appendChild(section);

      let configReceived = false;
      let disposed = false;
      let saving = false;
      let enabled;

      function render(config) {
        enabled = config?.[group]?.[key] ?? defaultEnabled;
        toggle.setAttribute("aria-checked", String(enabled));
        toggle.toggleAttribute("data-checked", enabled);
        toggle.disabled = !configReceived || !api?.setConfig;
      }

      function applyConfig(config) {
        if (disposed) return;
        configReceived = true;
        render(config);
      }

      render();
      const unsubscribe = api?.onConfigChanged?.(applyConfig);
      api?.getConfig?.().then((config) => {
        if (!configReceived) applyConfig(config);
      }).catch((err) => console.warn("[MultiToolMod] Failed to load behavior settings:", err));

      toggle.addEventListener("click", async () => {
        if (saving || toggle.disabled) return;
        saving = true;
        try {
          applyConfig(await api.setConfig({ [group]: { [key]: !enabled } }));
        } catch (err) {
          console.warn("[MultiToolMod] Failed to save behavior setting:", err);
        } finally {
          saving = false;
        }
      });

      return () => {
        disposed = true;
        unsubscribe?.();
      };
    }
  };
}

export function createSidebarBehaviorSettingsSection() {
  return createBehaviorToggle({
    id: "sidebar-behavior",
    group: "behavior",
    key: "sidebarAutoPeek",
    defaultEnabled: true,
    heading: { ru: "Боковая панель", en: "Sidebar" },
    title: { ru: "Автопоказ сайдбара", en: "Auto-show sidebar" },
    description: {
      ru: "Показывает скрытую панель при наведении на левый край окна или при выходе курсора через этот край.",
      en: "Shows the hidden sidebar when you hover at or move the pointer past the left edge of the window."
    }
  });
}

export function createContextTooltipBehaviorSettingsSection() {
  return createBehaviorToggle({
    id: "context-tooltip-behavior",
    group: "behavior",
    key: "contextHoverTooltip",
    defaultEnabled: true,
    heading: { ru: "Контекст чата", en: "Chat context" },
    title: { ru: "Открывать «Контекст» при наведении", en: "Open Context on hover" },
    description: {
      ru: "Показывает попап заполнения контекста как тултип при наведении мыши на индикатор и удерживает его при переводе курсора внутрь.",
      en: "Shows the context usage popover like a tooltip on mouse hover and keeps it open while moving the pointer inside."
    }
  });
}

export function createDevtoolsSettingsSection() {
  return createBehaviorToggle({
    id: "devtools-settings",
    group: "devtools",
    key: "ctrlShiftI",
    defaultEnabled: false,
    heading: { ru: "Инструменты разработчика", en: "Developer Tools" },
    title: { ru: "Открывать DevTools по Ctrl+Shift+I", en: "Toggle DevTools with Ctrl+Shift+I" },
    description: {
      ru: "Включает реакцию на сочетание клавиш <code>Ctrl+Shift+I</code> для открытия и закрытия DevTools.",
      en: "Enables the <code>Ctrl+Shift+I</code> shortcut to open and close DevTools."
    }
  });
}
