function createBehaviorToggleGroup({ id, heading, items }) {
  return {
    id,
    tabId: "behavior",
    tabTitle: { ru: "Поведение", en: "Behavior" },

    mount(parent, { lang }) {
      const api = window.multitoolMod;
      const section = document.createElement("section");
      section.className = "mtm-section";
      const rowsHtml = items
        .map((item, index) => {
          const descText = item.description?.[lang];
          const descHtml = descText ? `<p class="mtm-row-desc" data-slot="field-description">${descText}</p>` : "";
          return `
          <div class="mtm-row" data-slot="field" data-orientation="horizontal">
            <div class="mtm-row-main" data-slot="field-content">
              <div class="mtm-row-title" data-slot="field-title"><span>${item.title[lang]}</span></div>
              ${descHtml}
            </div>
            <div class="mtm-row-actions" data-slot="field-actions">
              <button type="button" class="mtm-switch" role="switch" data-component="switch" data-mtm-toggle-index="${index}" disabled>
                <span data-slot="switch-control"><span data-slot="switch-thumb"></span></span>
              </button>
            </div>
          </div>`;
        })
        .join("");

      section.innerHTML = `
        <h3 class="mtm-section-heading">${heading[lang]}</h3>
        <div class="mtm-card" data-slot="field-group" data-variant="outline">${rowsHtml}</div>`;
      parent.appendChild(section);

      let configReceived = false;
      let disposed = false;

      const controllers = items.map((item, index) => {
        const toggle = section.querySelector(`button[data-mtm-toggle-index="${index}"]`);
        toggle.setAttribute("aria-label", item.title[lang]);
        const state = { enabled: item.defaultEnabled, saving: false };

        function render(config) {
          state.enabled = config?.[item.group]?.[item.key] ?? item.defaultEnabled;
          toggle.setAttribute("aria-checked", String(state.enabled));
          toggle.toggleAttribute("data-checked", state.enabled);
          toggle.disabled = !configReceived || !api?.setConfig;
        }

        toggle.addEventListener("click", async () => {
          if (state.saving || toggle.disabled) return;
          state.saving = true;
          try {
            applyConfig(await api.setConfig({ [item.group]: { [item.key]: !state.enabled } }));
          } catch (err) {
            console.warn("[MultiToolMod] Failed to save behavior setting:", err);
          } finally {
            state.saving = false;
          }
        });

        return { render };
      });

      function applyConfig(config) {
        if (disposed) return;
        configReceived = true;
        for (const ctrl of controllers) ctrl.render(config);
      }

      for (const ctrl of controllers) ctrl.render();
      const unsubscribe = api?.onConfigChanged?.(applyConfig);
      api?.getConfig?.().then((config) => {
        if (!configReceived) applyConfig(config);
      }).catch((err) => console.warn("[MultiToolMod] Failed to load behavior settings:", err));

      return () => {
        disposed = true;
        unsubscribe?.();
      };
    }
  };
}

function createBehaviorToggle({ id, group, key, heading, title, description, defaultEnabled }) {
  return createBehaviorToggleGroup({
    id,
    heading,
    items: [{ group, key, title, description, defaultEnabled }]
  });
}

export function createSidebarBehaviorSettingsSection() {
  return createBehaviorToggleGroup({
    id: "sidebar-behavior",
    heading: { ru: "Боковая панель", en: "Sidebar" },
    items: [
      {
        group: "behavior",
        key: "sidebarAutoPeek",
        defaultEnabled: true,
        title: { ru: "Автопоказ сайдбара", en: "Auto-show sidebar" },
        description: {
          ru: "Показывает скрытую панель при наведении на левый край окна или при выходе курсора через этот край.",
          en: "Shows the hidden sidebar when you hover at or move the pointer past the left edge of the window."
        }
      },
      {
        group: "behavior",
        key: "sidebarInbox",
        defaultEnabled: true,
        title: { ru: "Сайдбар-инбокс", en: "Sidebar inbox" }
      },
      {
        group: "behavior",
        key: "richChatTooltips",
        defaultEnabled: true,
        title: { ru: "Богатые тултипы чатов", en: "Rich chat tooltips" }
      }
    ]
  });
}

export function createQueuedMessagesBehaviorSettingsSection() {
  return createBehaviorToggle({
    id: "queued-messages-behavior",
    group: "behavior",
    key: "queuedMessagesInChat",
    defaultEnabled: true,
    heading: { ru: "Очередь сообщений", en: "Message queue" },
    title: { ru: "Помещать запланированные сообщения в чат", en: "Place queued messages in chat" },
    description: {
      ru: "Показывает сообщения в очереди и запланированные сообщения прямо в ленте чата под ответом агента в стиле сообщений пользователя вместо панели над полем ввода.",
      en: "Shows queued and scheduled messages directly inside the chat feed below the agent's response styled like user messages instead of the dock above the composer."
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

export function createRightPanelBehaviorSettingsSection() {
  return createBehaviorToggle({
    id: "right-panel-behavior",
    group: "behavior",
    key: "unifiedRightPanel",
    defaultEnabled: true,
    heading: { ru: "Правая панель", en: "Right panel" },
    title: { ru: "Объединённая правая панель", en: "Unified right panel" },
    description: {
      ru: "Позволяет открывать вкладки всех типов (Браузер, Файлы, Терминал, Встречи и др.) одновременно в одной правой панели с единой кнопкой открытия возле кнопок окна. <code>Ctrl+Alt+B</code> сворачивает и разворачивает панель.",
      en: "Allows tabs of all types (Browser, Files, Terminal, Meetings, etc.) to stay open together in one right side panel with a single toggle button next to the window controls. <code>Ctrl+Alt+B</code> toggles the panel."
    }
  });
}

export function createMeetingsBehaviorSettingsSection() {
  return createBehaviorToggle({
    id: "meetings-behavior",
    group: "behavior",
    key: "meetingsInSidePanel",
    defaultEnabled: true,
    heading: { ru: "Встречи", en: "Meetings" },
    title: { ru: "Перенести «Встречи» в боковую панель", en: "Move Meetings to side panel" },
    description: {
      ru: "Добавляет кнопку «Встречи» рядом с «Файлами» и «Браузером», открывает встречи в правой боковой панели и скрывает кнопку из левой боковой панели.",
      en: "Adds a Meetings button next to Files and Browser, opens Meetings inside the right side panel, and removes the button from the left sidebar."
    }
  });
}

export function createModelPickerBehaviorSettingsSection() {
  return createBehaviorToggle({
    id: "model-picker-behavior",
    group: "behavior",
    key: "modelPicker",
    defaultEnabled: true,
    heading: { ru: "Выбор модели", en: "Model picker" },
    title: { ru: "Новый пикер моделей", en: "New model picker" },
    description: {
      ru: "Заменяет выбор модели в поле ввода: вкладки провайдеров и «Избранное», поиск, ползунок уровня рассуждения. <code>Ctrl+M</code> открывает пикер, <code>Ctrl+1…9, 0</code> выбирают модель из списка, <code>Ctrl+T</code> меняет уровень рассуждения.",
      en: "Replaces the composer model selector with provider and Favorites tabs, search, and a reasoning level slider. <code>Ctrl+M</code> opens the picker, <code>Ctrl+1…9, 0</code> pick a model from the list, <code>Ctrl+T</code> changes the reasoning level."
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
