function createSwitchButton({ checked, ariaLabel, onToggle }) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.role = "switch";
  btn.className = "mtm-switch";
  btn.setAttribute("data-component", "switch");
  btn.setAttribute("aria-label", ariaLabel);
  btn.innerHTML = `
    <span data-slot="switch-control">
      <span data-slot="switch-thumb"></span>
    </span>
  `;

  function setChecked(val) {
    const isOn = Boolean(val);
    btn.setAttribute("aria-checked", isOn ? "true" : "false");
    if (isOn) btn.setAttribute("data-checked", "");
    else btn.removeAttribute("data-checked");
  }

  setChecked(checked);
  btn.addEventListener("click", () => {
    const current = btn.getAttribute("aria-checked") === "true";
    onToggle(!current);
  });

  return { el: btn, setChecked };
}

export function createDevtoolsSettingsSection() {
  return {
    id: "devtools-settings",
    tabId: "mod",
    tabTitle: {
      ru: "Мод",
      en: "Mod"
    },

    mount(parent, { lang }) {
      const api = window.multitoolMod;
      const t = (ru, en) => (lang === "en" ? en : ru);

      let config = {
        devtools: {
          ctrlShiftI: false
        }
      };

      const section = document.createElement("div");
      section.className = "mtm-section";

      const heading = document.createElement("h3");
      heading.className = "mtm-section-heading";
      heading.textContent = t("Инструменты разработчика", "Developer Tools");
      section.appendChild(heading);

      const card = document.createElement("div");
      card.className = "mtm-card";
      card.setAttribute("data-slot", "field-group");
      card.setAttribute("data-variant", "outline");
      section.appendChild(card);

      const row = document.createElement("div");
      row.className = "mtm-row";
      row.setAttribute("data-slot", "field");
      row.setAttribute("data-orientation", "horizontal");

      const rowMain = document.createElement("div");
      rowMain.className = "mtm-row-main";
      rowMain.setAttribute("data-slot", "field-content");

      const rowTitle = document.createElement("div");
      rowTitle.className = "mtm-row-title";
      rowTitle.setAttribute("data-slot", "field-title");
      const titleSpan = document.createElement("span");
      titleSpan.textContent = t("Открывать DevTools по Ctrl+Shift+I", "Toggle DevTools with Ctrl+Shift+I");
      rowTitle.appendChild(titleSpan);

      const rowDesc = document.createElement("p");
      rowDesc.className = "mtm-row-desc";
      rowDesc.setAttribute("data-slot", "field-description");
      rowDesc.innerHTML = t(
        "Включает реакцию на сочетание клавиш <code>Ctrl+Shift+I</code> для открытия и закрытия DevTools.",
        "Enables the <code>Ctrl+Shift+I</code> shortcut to open and close DevTools."
      );

      rowMain.appendChild(rowTitle);
      rowMain.appendChild(rowDesc);

      const rowActions = document.createElement("div");
      rowActions.className = "mtm-row-actions";
      rowActions.setAttribute("data-slot", "field-actions");

      const toggleSwitch = createSwitchButton({
        checked: false,
        ariaLabel: t("Открывать DevTools по Ctrl+Shift+I", "Toggle DevTools with Ctrl+Shift+I"),
        onToggle: (nextEnabled) => {
          void savePatch({ ctrlShiftI: nextEnabled });
        }
      });

      rowActions.appendChild(toggleSwitch.el);
      row.appendChild(rowMain);
      row.appendChild(rowActions);
      card.appendChild(row);
      parent.appendChild(section);

      function render() {
        toggleSwitch.setChecked(Boolean(config.devtools?.ctrlShiftI));
      }

      async function savePatch(devtoolsPatch) {
        if (!api?.setConfig) return;
        config = await api.setConfig({ devtools: devtoolsPatch });
        render();
      }

      render();

      const unsubs = [];
      if (api) {
        api.getConfig?.()
          .then((cfg) => {
            if (cfg) {
              config = cfg;
              render();
            }
          })
          .catch((err) => console.warn("[MultiToolMod] Failed to load devtools config:", err));

        if (api.onConfigChanged) {
          unsubs.push(
            api.onConfigChanged((next) => {
              config = next;
              render();
            })
          );
        }
      }

      return () => {
        for (const fn of unsubs) fn();
      };
    }
  };
}
