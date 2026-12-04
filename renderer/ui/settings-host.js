/**
 * Manages the dedicated "Mod Settings" page.
 * - Primary path: mounted cleanly inside the native Kobalte Tabs.Content
 *   injected by `main/plugins/settings-tab.mjs`.
 * - Fallback path: if an app update changes `dialog-settings-*.js`, a
 *   MutationObserver appends a fallback tab button + panel so the UI still works.
 */

const registeredSections = [];
const MOD_SETTINGS_TITLE = { ru: "Настройки мода", en: "Mod Settings" };
let lastActiveTabId = null;
let activeController = null;

export function registerSettingsSection(section) {
  registeredSections.push(section);
}

export function selectSettingsTab(tabId) {
  if (!tabId) return false;
  lastActiveTabId = tabId;
  if (activeController) {
    return activeController.selectTab(tabId);
  }
  return false;
}

function getLang() {
  return document.documentElement.lang === "en" ? "en" : "ru";
}

function resolveSectionTitle(section, lang, panel) {
  if (typeof section.title === "string" && section.title.trim()) {
    return section.title.trim();
  }
  if (section.title && typeof section.title === "object") {
    const localized = section.title[lang] || section.title.ru || section.title.en;
    if (typeof localized === "string" && localized.trim()) {
      return localized.trim();
    }
  }
  const headingText = panel?.querySelector?.(".mtm-section-heading, h3")?.textContent?.trim();
  return headingText || section.id;
}

function sanitizeDomId(id) {
  return String(id || "section").replace(/[^a-zA-Z0-9_-]+/g, "-");
}

function renderModSettings(container) {
  if (!container || container.dataset.mtmMounted === "true") return;
  container.dataset.mtmMounted = "true";

  const lang = getLang();
  // Mount directly on container (which is `[data-slot="tabs-content"] > div:first-child`)
  // so DialogSettings's native scroll / `data-stuck` / panel-bar hairline tracking works seamlessly
  // without nested scroll containers or double padding.
  container.classList.add("mtm-root", "no-scrollbar");
  container.classList.remove("h-full");

  const header = document.createElement("div");
  header.className = "mtm-header sticky top-0";
  header.innerHTML = `
    <div class="mtm-header-inner">
      <div class="mtm-title-row">
        <h2 class="mtm-title">${MOD_SETTINGS_TITLE[lang]}</h2>
        <span class="mtm-badge" data-mtm-version>MultiToolMod</span>
      </div>
      <nav
        class="mtm-tabs no-scrollbar"
        role="tablist"
        aria-label="${lang === "en" ? "Mod settings sections" : "Разделы настроек мода"}"
      ></nav>
    </div>
  `;

  const tabStrip = header.querySelector(".mtm-tabs");
  const content = document.createElement("div");
  content.className = "mtm-content";

  container.textContent = "";
  container.appendChild(header);
  container.appendChild(content);

  // In MultiTool v1.0.20261202+, place the version badge directly in the native
  // settings panel title bar while the Mod Settings page is active.
  let panelBarBadge = null;
  const panelBarTitleGroup = container
    .closest('[data-slot="settings-panel"]')
    ?.querySelector('[data-slot="settings-panel-bar"] > div:first-child');
  if (panelBarTitleGroup) {
    panelBarBadge = panelBarTitleGroup.querySelector(".mtm-panel-bar-badge");
    if (!panelBarBadge) {
      panelBarBadge = document.createElement("span");
      panelBarBadge.className = "mtm-badge mtm-panel-bar-badge";
      panelBarBadge.setAttribute("data-mtm-version", "");
      panelBarBadge.textContent = "MultiToolMod";
      panelBarTitleGroup.appendChild(panelBarBadge);
    }
  }

  const onScroll = () => {
    header.classList.toggle("mtm-separated", container.scrollTop > 0);
  };
  container.addEventListener("scroll", onScroll);

  // Match SettingsDocs horizontal wheel scrolling when tabs overflow
  tabStrip.addEventListener(
    "wheel",
    (event) => {
      if (event.deltaX !== 0 || tabStrip.scrollWidth <= tabStrip.clientWidth) return;
      event.preventDefault();
      tabStrip.scrollLeft += event.deltaY;
    },
    { passive: false }
  );

  const cleanups = [
    () => container.removeEventListener("scroll", onScroll),
    () => {
      if (panelBarBadge) {
        panelBarBadge.remove();
        panelBarBadge = null;
      }
    }
  ];
  const allSections = [
    ...registeredSections,
    createModStatusSectionDescriptor(header)
  ];

  const tabs = [];
  const tabById = new Map();
  const sectionToTabId = new Map();

  for (const section of allSections) {
    const tabId = section.tabId || section.id;
    let entry = tabById.get(tabId);

    if (!entry) {
      const safeId = sanitizeDomId(tabId);
      const panel = document.createElement("div");
      panel.className = "mtm-tabpanel";
      panel.setAttribute("role", "tabpanel");
      panel.id = `mtm-panel-${safeId}`;
      panel.setAttribute("aria-labelledby", `mtm-tab-${safeId}`);
      panel.setAttribute("data-mtm-tab-panel", tabId);
      panel.hidden = true;

      const tabBtn = document.createElement("button");
      tabBtn.type = "button";
      tabBtn.className = "mtm-tab shrink-0";
      tabBtn.id = `mtm-tab-${safeId}`;
      tabBtn.setAttribute("role", "tab");
      tabBtn.setAttribute("data-component", "button");
      tabBtn.setAttribute("data-variant", "ghost");
      tabBtn.setAttribute("data-size", "small");
      tabBtn.setAttribute("data-settings-native", "");
      tabBtn.setAttribute("data-mtm-tab-id", tabId);
      tabBtn.setAttribute("aria-controls", panel.id);
      tabBtn.setAttribute("aria-selected", "false");
      tabBtn.tabIndex = -1;

      tabBtn.addEventListener("click", () => {
        selectTab(tabId);
      });

      entry = { id: tabId, button: tabBtn, panel, mountedCount: 0, labelSet: false };
      tabs.push(entry);
      tabById.set(tabId, entry);
      tabStrip.appendChild(tabBtn);
      content.appendChild(panel);
    }

    try {
      const cleanup = section.mount(entry.panel, { lang });
      if (typeof cleanup === "function") cleanups.push(cleanup);
      entry.mountedCount += 1;
      sectionToTabId.set(section.id, tabId);
    } catch (err) {
      console.error(`[MultiToolMod] Failed to mount settings section "${section.id}":`, err);
      continue;
    }

    if (!entry.labelSet) {
      const titleSource = section.tabTitle ? { id: tabId, title: section.tabTitle } : section;
      entry.button.textContent = resolveSectionTitle(titleSource, lang, entry.panel);
      entry.labelSet = true;
    }
  }

  // Remove any empty tab if all its sections failed to mount
  for (let i = tabs.length - 1; i >= 0; i--) {
    if (tabs[i].mountedCount === 0) {
      tabs[i].button.remove();
      tabs[i].panel.remove();
      tabById.delete(tabs[i].id);
      tabs.splice(i, 1);
    }
  }

  function scrollChipIntoView(chip) {
    if (!tabStrip || !chip) return;
    if (tabStrip.scrollWidth <= tabStrip.clientWidth) {
      if (tabStrip.scrollLeft !== 0) tabStrip.scrollLeft = 0;
      return;
    }
    const pad = parseFloat(getComputedStyle(tabStrip).paddingLeft) || 0;
    const left = chip.offsetLeft - pad;
    const right = chip.offsetLeft + chip.offsetWidth + pad;
    if (left < tabStrip.scrollLeft) {
      tabStrip.scrollTo({ left: Math.max(0, left) });
    } else if (right > tabStrip.scrollLeft + tabStrip.clientWidth) {
      tabStrip.scrollTo({ left: right - tabStrip.clientWidth });
    }
  }

  function resolveTabId(id) {
    if (tabById.has(id)) return id;
    const mapped = sectionToTabId.get(id);
    if (mapped && tabById.has(mapped)) return mapped;
    return null;
  }

  function selectTab(id, { focus = false } = {}) {
    const resolvedId = resolveTabId(id);
    const target = resolvedId ? tabById.get(resolvedId) : null;
    if (!target) return false;

    lastActiveTabId = resolvedId;

    for (const entry of tabs) {
      const isSelected = entry.id === resolvedId;
      entry.panel.hidden = !isSelected;
      entry.button.setAttribute("aria-selected", isSelected ? "true" : "false");
      entry.button.tabIndex = isSelected ? 0 : -1;
      if (isSelected) {
        entry.button.setAttribute("data-active", "true");
      } else {
        entry.button.removeAttribute("data-active");
      }
    }

    container.scrollTop = 0;
    header.classList.remove("mtm-separated");
    header.removeAttribute("data-stuck");
    scrollChipIntoView(target.button);
    if (focus) {
      target.button.focus();
    }
    return true;
  }

  // Standard ARIA tablist keyboard navigation
  tabStrip.addEventListener("keydown", (event) => {
    if (tabs.length < 2) return;
    const currentIdx = tabs.findIndex((entry) => entry.button === document.activeElement);
    if (currentIdx === -1) return;

    let nextIdx = -1;
    if (event.key === "ArrowRight") nextIdx = (currentIdx + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIdx = (currentIdx - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = tabs.length - 1;

    if (nextIdx !== -1) {
      event.preventDefault();
      event.stopPropagation();
      selectTab(tabs[nextIdx].id, { focus: true });
    }
  });

  const controller = { selectTab };
  activeController = controller;

  const initialTabId = (lastActiveTabId && resolveTabId(lastActiveTabId)) || tabs[0]?.id;
  if (initialTabId) {
    selectTab(initialTabId);
  }

  // Clean up subscriptions when dialog closes and container is removed
  const observer = new MutationObserver(() => {
    if (!container.isConnected) {
      observer.disconnect();
      if (activeController === controller) {
        activeController = null;
      }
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

function createModStatusSectionDescriptor(header) {
  return {
    id: "mod-status",
    tabId: "mod",
    tabTitle: {
      ru: "Статус",
      en: "Status"
    },
    title: {
      ru: "Плагины и статус",
      en: "Plugins & Status"
    },
    mount(parent, { lang }) {
      const statusSection = createModStatusSection(lang, header);
      parent.appendChild(statusSection);
    }
  };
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
      const dialogRoot = header.closest(".settings-dialog") || header;
      for (const badge of dialogRoot.querySelectorAll("[data-mtm-version]")) {
        badge.textContent = `MultiToolMod v${info.version}`;
      }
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
    trigger.textContent = MOD_SETTINGS_TITLE[lang];

    const panel = document.createElement("div");
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("data-slot", "tabs-content");
    panel.setAttribute("data-settings-tab", "mod");
    panel.className = "no-scrollbar";
    panel.hidden = true;

    const mountRoot = document.createElement("div");
    mountRoot.setAttribute("data-mod-settings-root", "true");
    mountRoot.className = "mtm-root no-scrollbar";
    panel.appendChild(mountRoot);

    const panelHost = dialogEl.querySelector('[data-slot="settings-panel"]') || dialogEl;
    diagnosticsTrigger.parentElement?.appendChild(trigger);
    panelHost.appendChild(panel);
    renderModSettings(mountRoot);

    const panelBarTitle = dialogEl.querySelector('[data-slot="settings-panel-bar"] span.truncate');

    trigger.addEventListener("click", () => {
      for (const tab of tabList.querySelectorAll('[role="tab"]')) {
        tab.setAttribute("aria-selected", tab === trigger ? "true" : "false");
        tab.removeAttribute("data-selected");
      }
      trigger.setAttribute("data-selected", "");
      panel.setAttribute("data-selected", "");
      for (const p of dialogEl.querySelectorAll("[data-settings-tab]")) {
        p.hidden = p !== panel;
      }
      if (panelBarTitle) {
        panelBarTitle.textContent = MOD_SETTINGS_TITLE[lang];
      }
    });

    tabList.addEventListener("click", (ev) => {
      const clicked = ev.target?.closest?.('[role="tab"]');
      if (clicked && clicked !== trigger) {
        trigger.setAttribute("aria-selected", "false");
        trigger.removeAttribute("data-selected");
        panel.removeAttribute("data-selected");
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
