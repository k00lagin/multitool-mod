/**
 * Manages the dedicated "Mod" Settings tab.
 * - Primary path: mounted cleanly inside the native Kobalte Tabs.Content
 *   injected by `main/plugins/settings-tab.mjs`.
 * - Fallback path: if an app update changes `dialog-settings-*.js`, a
 *   MutationObserver appends a fallback tab button + panel so the UI still works.
 */

const registeredSections = [];

export function registerSettingsSection(section) {
  registeredSections.push(section);
}

function getLang() {
  return document.documentElement.lang === "en" ? "en" : "ru";
}

function renderModSettings(container) {
  if (!container || container.dataset.mtmMounted === "true") return;
  container.dataset.mtmMounted = "true";

  const lang = getLang();
  const root = document.createElement("div");
  root.className = "mtm-root no-scrollbar";

  const header = document.createElement("div");
  header.className = "mtm-header";
  header.innerHTML = `
    <div class="mtm-header-inner">
      <div class="mtm-title-row">
        <h2 class="mtm-title">${lang === "en" ? "Mod" : "Мод"}</h2>
        <span class="mtm-badge" data-mtm-version>MultiToolMod</span>
      </div>
    </div>
  `;

  const content = document.createElement("div");
  content.className = "mtm-content";

  root.appendChild(header);
  root.appendChild(content);

  root.addEventListener("scroll", () => {
    header.classList.toggle("mtm-separated", root.scrollTop > 0);
  });

  container.textContent = "";
  container.appendChild(root);

  const cleanups = [];

  for (const section of registeredSections) {
    try {
      const cleanup = section.mount(content, { lang });
      if (typeof cleanup === "function") cleanups.push(cleanup);
    } catch (err) {
      console.error(`[MultiToolMod] Failed to mount settings section "${section.id}":`, err);
    }
  }

  // Append Mod Status / Plugins section at bottom
  const statusSection = createModStatusSection(lang, header);
  content.appendChild(statusSection);

  // Clean up subscriptions when dialog closes and container is removed
  const observer = new MutationObserver(() => {
    if (!container.isConnected) {
      observer.disconnect();
      for (const fn of cleanups) {
        try {
          fn();
        } catch {
        }
      }
      container.dataset.mtmMounted = "";
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

function createModStatusSection(lang, header) {
  const section = document.createElement("div");
  section.className = "mtm-section";

  const heading = document.createElement("h3");
  heading.className = "mtm-section-heading";
  heading.textContent = lang === "en" ? "Installed plugins & status" : "Установленные плагины и статус";
  section.appendChild(heading);

  const card = document.createElement("div");
  card.className = "mtm-card";
  card.setAttribute("data-slot", "field-group");
  card.setAttribute("data-variant", "outline");
  section.appendChild(card);

  const renderInfo = (info) => {
    card.textContent = "";
    if (info?.version) {
      const badge = header.querySelector("[data-mtm-version]");
      if (badge) badge.textContent = `MultiToolMod v${info.version}`;
    }

    const plugins = info?.plugins || [];
    for (const plugin of plugins) {
      const row = document.createElement("div");
      row.className = "mtm-row";
      row.setAttribute("data-slot", "field");
      row.setAttribute("data-orientation", "horizontal");

      row.innerHTML = `
        <div class="mtm-row-main" data-slot="field-content">
          <div class="mtm-row-title" data-slot="field-title">
            <span></span>
            <span class="mtm-badge mtm-badge-ok">${lang === "en" ? "Active" : "Активен"}</span>
          </div>
          <p class="mtm-row-desc" data-slot="field-description"></p>
        </div>
      `;
      row.querySelector("[data-slot='field-title'] span").textContent = `${plugin.name} (${plugin.id})`;
      row.querySelector("[data-slot='field-description']").textContent = plugin.description || "";
      card.appendChild(row);
    }

    if (info?.configPath) {
      const cfgRow = document.createElement("div");
      cfgRow.className = "mtm-row";
      cfgRow.setAttribute("data-slot", "field");
      cfgRow.setAttribute("data-orientation", "horizontal");
      cfgRow.innerHTML = `
        <div class="mtm-row-main" data-slot="field-content">
          <div class="mtm-row-title" data-slot="field-title">
            <span>${lang === "en" ? "Mod configuration file" : "Файл конфигурации мода"}</span>
          </div>
          <p class="mtm-row-desc mtm-meta-path" data-slot="field-description"></p>
        </div>
      `;
      cfgRow.querySelector(".mtm-meta-path").textContent = info.configPath;
      card.appendChild(cfgRow);
    }
  };

  if (window.multitoolMod?.getInfo) {
    window.multitoolMod.getInfo().then(renderInfo).catch((err) => {
      console.warn("[MultiToolMod] Failed to load mod info:", err);
    });
  } else {
    const row = document.createElement("div");
    row.className = "mtm-row";
    row.textContent =
      lang === "en"
        ? "Preload bridge window.multitoolMod is unavailable."
        : "Preload-мост window.multitoolMod недоступен.";
    card.appendChild(row);
  }

  return section;
}

function tryInstallDomFallback(dialogEl) {
  if (!dialogEl || dialogEl.dataset.mtmFallbackChecked === "true") return;
  // Wait briefly to let SolidJS render the native patched trigger first
  setTimeout(() => {
    if (!dialogEl.isConnected) return;
    if (dialogEl.querySelector("[data-mod-tab-trigger], [data-mod-settings-root]")) {
      dialogEl.dataset.mtmFallbackChecked = "true";
      return;
    }

    const tabList = dialogEl.querySelector('[role="tablist"]');
    const diagnosticsTrigger = tabList?.querySelector('[role="tab"]:last-of-type');
    if (!tabList || !diagnosticsTrigger) return;

    dialogEl.dataset.mtmFallbackChecked = "true";
    const lang = getLang();

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = diagnosticsTrigger.className;
    trigger.setAttribute("role", "tab");
    trigger.setAttribute("data-sidebar-hover-row", "true");
    trigger.setAttribute("data-mod-tab-trigger", "fallback");
    trigger.textContent = lang === "en" ? "Mod" : "Мод";

    const panel = document.createElement("div");
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("data-settings-tab", "mod");
    panel.setAttribute("data-mod-settings-root", "true");
    panel.className = "no-scrollbar h-full";
    panel.hidden = true;

    diagnosticsTrigger.parentElement?.appendChild(trigger);
    dialogEl.appendChild(panel);
    renderModSettings(panel);

    trigger.addEventListener("click", () => {
      for (const tab of tabList.querySelectorAll('[role="tab"]')) {
        tab.setAttribute("aria-selected", tab === trigger ? "true" : "false");
        tab.removeAttribute("data-selected");
      }
      trigger.setAttribute("data-selected", "");
      for (const p of dialogEl.querySelectorAll("[data-settings-tab]")) {
        p.hidden = p !== panel;
      }
    });

    tabList.addEventListener("click", (ev) => {
      const clicked = ev.target?.closest?.('[role="tab"]');
      if (clicked && clicked !== trigger) {
        trigger.setAttribute("aria-selected", "false");
        trigger.removeAttribute("data-selected");
        panel.hidden = true;
      }
    });
  }, 80);
}

export function initSettingsHost() {
  window.__multitoolModMountSettings = (el) => {
    renderModSettings(el);
  };

  // Mount any already-present container + watch for dialogs (fallback safety net)
  const scan = () => {
    for (const root of document.querySelectorAll("[data-mod-settings-root]")) {
      renderModSettings(root);
    }
    for (const dlg of document.querySelectorAll(".settings-dialog")) {
      tryInstallDomFallback(dlg);
    }
  };

  scan();

  const observer = new MutationObserver(() => scan());
  observer.observe(document.documentElement, { childList: true, subtree: true });
}
