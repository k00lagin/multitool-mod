/**
 * "Sidebar inbox" ("Сайдбар-инбокс") behavior mode:
 * - Merges Search, Meetings, Project Filter (folder icon), and New Chat into a
 *   single compact top row in the sidebar.
 * - Opens a searchable Project Filter popover ("Все чаты", "Без проекта",
 *   open projects, and "Открыть проект").
 * - Removes collapsible Chats/Projects headers and displays a unified inbox list
 *   with each chat's project name above its topic (compatible with MultiShef's
 *   remote host sub-row underneath).
 * - Displays the active chat's project badge & "/" separator next to the chat
 *   title in the header (compatible with both unified and stock titlebars).
 */

const FILTER_STORAGE_KEY = "mtm.sidebarInbox.projectFilter";
const ROUTE_STORAGE_KEY = "gigatool.desktop.route";

const FOLDER_SVG = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><path d="M2 4.25A1.25 1.25 0 0 1 3.25 3h2.88c.36 0 .7.16.94.44l.66.77c.24.28.58.44.94.44h4.08A1.25 1.25 0 0 1 14 5.9v5.85A1.25 1.25 0 0 1 12.75 13h-9.5A1.25 1.25 0 0 1 2 11.75v-7.5Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/></svg>`;
const FOLDER_PLUS_SVG = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><path d="M2 4.25A1.25 1.25 0 0 1 3.25 3h2.88c.36 0 .7.16.94.44l.66.77c.24.28.58.44.94.44h4.08A1.25 1.25 0 0 1 14 5.9v5.85A1.25 1.25 0 0 1 12.75 13h-9.5A1.25 1.25 0 0 1 2 11.75v-7.5Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M8 7v3.5M6.25 8.75h3.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`;
const NO_PROJECT_SVG = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><rect x="2.25" y="2.25" width="11.5" height="11.5" rx="2.5" stroke="currentColor" stroke-width="1.3" stroke-dasharray="2.4 2.1"/></svg>`;
const SEARCH_MINI_SVG = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><circle cx="7.25" cy="7.25" r="4.5" stroke="currentColor" stroke-width="1.4"/><path d="m10.75 10.75 2.75 2.75" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
const CHECK_MINI_SVG = `<svg viewBox="0 0 12 12" width="9" height="9" fill="none" aria-hidden="true"><path d="M2.5 6.2 4.9 8.5 9.5 3.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const BADGE_PALETTE = [
  { bg: "rgba(99, 102, 241, 0.22)", fg: "#a5b4fc" },
  { bg: "rgba(14, 165, 233, 0.22)", fg: "#7dd3fc" },
  { bg: "rgba(16, 185, 129, 0.22)", fg: "#6ee7b7" },
  { bg: "rgba(245, 158, 11, 0.22)", fg: "#fcd34d" },
  { bg: "rgba(236, 72, 153, 0.22)", fg: "#f9a8d4" },
  { bg: "rgba(168, 85, 247, 0.22)", fg: "#d8b4fe" },
  { bg: "rgba(20, 184, 166, 0.22)", fg: "#5eead4" }
];

function getLang() {
  return document.documentElement.lang === "en" ? "en" : "ru";
}

function t(ru, en) {
  return getLang() === "en" ? en : ru;
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function projectInitials(name) {
  const clean = String(name || "").trim();
  if (!clean) return "P";
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function createProjectIconEl(project, size = 14) {
  if (!project) {
    const span = document.createElement("span");
    span.className = "mtm-proj-icon-none";
    span.style.width = `${size}px`;
    span.style.height = `${size}px`;
    span.innerHTML = NO_PROJECT_SVG;
    return span;
  }

  if (project.icon?.url) {
    const img = document.createElement("img");
    img.className = "mtm-proj-icon-img";
    img.src = project.icon.url;
    img.alt = "";
    img.width = size;
    img.height = size;
    img.style.width = `${size}px`;
    img.style.height = `${size}px`;
    return img;
  }

  const palette = BADGE_PALETTE[hashString(project.worktree || project.name) % BADGE_PALETTE.length];
  const badge = document.createElement("span");
  badge.className = "mtm-proj-icon-mono";
  badge.style.width = `${size}px`;
  badge.style.height = `${size}px`;
  badge.style.background = palette.bg;
  badge.style.color = palette.fg;
  badge.style.fontSize = size >= 18 ? "9px" : "7.5px";
  badge.textContent = projectInitials(project.name);
  return badge;
}

function decodeBase64UrlSafe(slug) {
  if (typeof slug !== "string" || !slug) return null;
  try {
    const padded = slug.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (padded.length % 4)) % 4;
    const bin = atob(padded + "=".repeat(padLen));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function parseSessionHref(href) {
  if (typeof href !== "string") return null;
  const m = href.match(/^\/([^/]+)\/session(?:\/([^/?#]+))?/);
  if (!m) return null;
  return {
    dirSlug: m[1],
    directory: decodeBase64UrlSafe(m[1]),
    sessionId: m[2] ? decodeURIComponent(m[2]) : null
  };
}

function loadSavedFilter() {
  try {
    const raw = sessionStorage.getItem(FILTER_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function saveFilter(val) {
  try {
    if (val) sessionStorage.setItem(FILTER_STORAGE_KEY, val);
    else sessionStorage.removeItem(FILTER_STORAGE_KEY);
  } catch {
  }
}

function shortParentPath(worktree) {
  if (typeof worktree !== "string") return "";
  const normalized = worktree.replace(/\\/g, "/").replace(/\/+$/, "");
  const idx = normalized.lastIndexOf("/");
  if (idx <= 0) return "";
  const parent = normalized.slice(0, idx);
  return parent.length > 32 ? `…${parent.slice(-31)}` : parent;
}

export function initSidebarInbox() {
  if (window.__multitoolModSidebarInboxInit) return;
  window.__multitoolModSidebarInboxInit = true;

  const api = window.multitoolMod;
  let enabled = true;
  let selectedFilter = loadSavedFilter(); // null | "__none__" | project.worktree
  let scheduled = false;
  let routerUnsub = null;

  // Expose live getters for the `index-*.js` Sidebar Inbox protocol patch
  window.__multitoolModInboxEnabled = () => enabled;
  window.__multitoolModInboxFilter = () => selectedFilter;

  function notifyInboxStateChanged() {
    try {
      window.dispatchEvent(new CustomEvent("mtm-inbox-state-changed"));
    } catch {
    }
  }

  function getInboxBridge() {
    return window.__multitoolModInbox || null;
  }

  function getCurrentRoute() {
    const router = window.__multitoolModRouter;
    if (router && typeof router.get === "function") {
      try {
        const val = router.get();
        if (typeof val === "string" && val.startsWith("/")) return val;
      } catch {
      }
    }
    try {
      const stored = sessionStorage.getItem(ROUTE_STORAGE_KEY);
      if (stored && stored.startsWith("/")) return stored;
    } catch {
    }
    return "/";
  }

  function setSelectedFilter(next) {
    const normalized = typeof next === "string" && next.trim() ? next.trim() : null;
    if (selectedFilter === normalized) return;
    selectedFilter = normalized;
    saveFilter(selectedFilter);
    notifyInboxStateChanged();
    scheduleSync();
  }

  function validateSelectedFilter() {
    if (!selectedFilter || selectedFilter === "__none__") return;
    const bridge = getInboxBridge();
    if (!bridge) return;
    const projects = bridge.getProjects?.() || [];
    if (projects.length === 0) return;
    const exists = projects.some((p) => p.worktree === selectedFilter);
    if (!exists) {
      setSelectedFilter(null);
    }
  }

  // Native-matching floating tooltip with smooth rolling transition between adjacent buttons
  const OPEN_DELAY_MS = 500;
  const ROLL_WINDOW_MS = 500;
  const GAP_LINGER_MS = 160;
  const CLOSE_ANIM_MS = 80;
  const ROLL_ANIM = { duration: 150, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };

  let tooltipEl = null;
  let tooltipAnchor = null;
  let tooltipOpen = false;
  let openTimer = null;
  let lingerTimer = null;
  let closeTimer = null;
  let lastClosedAt = 0;
  let lastRect = null;
  const boundTooltipButtons = new WeakSet();

  // Project Filter Popover state
  let popoverEl = null;
  let popoverAnchor = null;

  function ensureTooltipEl() {
    if (!tooltipEl) {
      tooltipEl = document.createElement("div");
      tooltipEl.className = "mtm-tooltip";
      tooltipEl.setAttribute("data-placement", "bottom");
      tooltipEl.setAttribute("role", "tooltip");
    }
    if (!tooltipEl.isConnected) {
      document.body.appendChild(tooltipEl);
    }
    return tooltipEl;
  }

  function clearTooltipTimers() {
    clearTimeout(openTimer);
    clearTimeout(lingerTimer);
    clearTimeout(closeTimer);
    openTimer = null;
    lingerTimer = null;
    closeTimer = null;
  }

  function unmountTooltip() {
    if (!tooltipEl) return;
    tooltipEl.removeAttribute("data-expanded");
    tooltipEl.removeAttribute("data-closed");
    tooltipEl.removeAttribute("data-roll");
    tooltipEl.style.display = "";
    tooltipEl.style.opacity = "";
    tooltipEl.hidden = true;
    if (tooltipEl.isConnected) {
      tooltipEl.remove();
    }
  }

  function hideTooltip(immediate = false) {
    clearTooltipTimers();
    if (tooltipOpen && tooltipEl && tooltipEl.isConnected && !tooltipEl.hidden) {
      lastRect = tooltipEl.getBoundingClientRect();
      lastClosedAt = performance.now();
    }
    tooltipAnchor = null;
    tooltipOpen = false;
    if (!tooltipEl) return;

    if (immediate || !tooltipEl.isConnected || tooltipEl.hidden) {
      unmountTooltip();
      return;
    }

    tooltipEl.removeAttribute("data-expanded");
    tooltipEl.setAttribute("data-closed", "");
    closeTimer = setTimeout(() => {
      closeTimer = null;
      if (!tooltipOpen) {
        unmountTooltip();
      }
    }, CLOSE_ANIM_MS);
  }

  function computePosition(btn) {
    const rect = btn.getBoundingClientRect();
    const tipW = tooltipEl.offsetWidth || 80;
    const tipH = tooltipEl.offsetHeight || 32;
    const gap = 8;
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - tipW / 2, window.innerWidth - tipW - 8));
    const below = rect.bottom + tipH + gap <= window.innerHeight - 8;
    const top = below ? rect.bottom + gap : Math.max(8, rect.top - tipH - gap);
    return {
      left: Math.round(left),
      top: Math.round(top),
      placement: below ? "bottom" : "top"
    };
  }

  function getButtonLabel(btn) {
    const aria = btn.getAttribute("aria-label")?.trim();
    if (aria) return aria;
    const spanText = btn.querySelector("span.truncate")?.textContent?.trim();
    return spanText || "";
  }

  function getButtonKeybind(btn) {
    return btn.querySelector('[data-component="keybind"]')?.textContent?.trim() || "";
  }

  function renderTooltipContent(el, text, keybind) {
    if (!keybind) {
      el.textContent = text;
      return;
    }
    const wrap = document.createElement("div");
    wrap.setAttribute("data-slot", "tooltip-keybind");
    const labelSpan = document.createElement("span");
    labelSpan.textContent = text;
    const keySpan = document.createElement("span");
    keySpan.setAttribute("data-slot", "tooltip-keybind-key");
    keySpan.textContent = keybind;
    wrap.appendChild(labelSpan);
    wrap.appendChild(keySpan);
    el.replaceChildren(wrap);
  }

  function openTooltipNow(btn, shouldRoll) {
    if (!enabled || !btn || !btn.isConnected) return;
    if (popoverAnchor === btn && popoverEl) return;
    const text = getButtonLabel(btn);
    if (!text) return;
    const keybind = getButtonKeybind(btn);

    const el = ensureTooltipEl();
    const prevRect =
      shouldRoll &&
      (tooltipOpen
        ? el.getBoundingClientRect()
        : lastRect && performance.now() - lastClosedAt <= ROLL_WINDOW_MS
          ? lastRect
          : null);

    clearTimeout(closeTimer);
    closeTimer = null;

    el.removeAttribute("data-closed");
    if (prevRect) {
      el.setAttribute("data-roll", "");
    } else {
      el.removeAttribute("data-roll");
    }

    renderTooltipContent(el, text, keybind);
    el.hidden = false;
    el.setAttribute("data-expanded", "");

    const next = computePosition(btn);
    el.setAttribute("data-placement", next.placement);
    el.style.left = `${next.left}px`;
    el.style.top = `${next.top}px`;

    tooltipOpen = true;
    tooltipAnchor = btn;

    if (
      prevRect &&
      prevRect.width > 0 &&
      !(typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches)
    ) {
      const dx = prevRect.left - next.left;
      const dy = prevRect.top - next.top;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        el.getAnimations().forEach((a) => a.cancel());
        el.animate(
          [
            { transform: `translate(${dx}px, ${dy}px)` },
            { transform: "translate(0, 0)" }
          ],
          ROLL_ANIM
        );
      }
    }
  }

  function showTooltip(btn, immediate = false) {
    if (!enabled || !btn || !btn.isConnected) return;
    if (popoverAnchor === btn && popoverEl) return;
    const text = getButtonLabel(btn);
    if (!text) return;

    clearTimeout(lingerTimer);
    lingerTimer = null;
    clearTimeout(openTimer);
    openTimer = null;

    const withinRollWindow = tooltipOpen || (lastRect && performance.now() - lastClosedAt <= ROLL_WINDOW_MS);
    tooltipAnchor = btn;

    if (immediate || withinRollWindow) {
      openTooltipNow(btn, withinRollWindow);
      return;
    }

    openTimer = setTimeout(() => {
      openTimer = null;
      if (tooltipAnchor === btn) {
        openTooltipNow(btn, false);
      }
    }, OPEN_DELAY_MS);
  }

  function leaveTooltip(btn, relatedTarget) {
    if (tooltipAnchor !== btn) return;
    clearTimeout(openTimer);
    openTimer = null;

    const bar = btn.closest("[data-mtm-inbox-bar]");
    const movingBetweenIcons =
      tooltipOpen &&
      bar &&
      relatedTarget instanceof Element &&
      bar.contains(relatedTarget) &&
      Boolean(
        relatedTarget.closest(
          '[data-mtm-inbox-btn="meetings"], [data-mtm-inbox-btn="filter"], [data-mtm-inbox-btn="new-chat"]'
        )
      );

    if (movingBetweenIcons) {
      clearTimeout(lingerTimer);
      lingerTimer = setTimeout(() => {
        lingerTimer = null;
        if (tooltipAnchor === btn) hideTooltip(false);
      }, GAP_LINGER_MS);
    } else {
      hideTooltip(false);
    }
  }

  function bindTooltip(btn) {
    if (!btn || boundTooltipButtons.has(btn)) return;
    boundTooltipButtons.add(btn);

    btn.addEventListener("pointerenter", () => showTooltip(btn, false));
    btn.addEventListener("pointerleave", (ev) => leaveTooltip(btn, ev.relatedTarget));
    btn.addEventListener("focusin", () => {
      if (btn.matches(":focus-visible")) showTooltip(btn, true);
    });
    btn.addEventListener("focusout", () => {
      if (tooltipAnchor === btn) hideTooltip(false);
    });
    btn.addEventListener("pointerdown", () => {
      if (tooltipAnchor === btn) hideTooltip(true);
    });
  }

  // ---- Project Filter Popover ----

  function closeFilterPopover() {
    if (popoverEl) {
      popoverEl.remove();
      popoverEl = null;
    }
    if (popoverAnchor) {
      popoverAnchor.setAttribute("aria-expanded", "false");
      popoverAnchor.removeAttribute("data-mtm-popover-open");
      popoverAnchor = null;
    }
    document.removeEventListener("pointerdown", onPopoverDocPointerDown, true);
    document.removeEventListener("keydown", onPopoverDocKeyDown, true);
  }

  function onPopoverDocPointerDown(ev) {
    if (!popoverEl) return;
    if (popoverEl.contains(ev.target) || popoverAnchor?.contains(ev.target)) return;
    closeFilterPopover();
  }

  function onPopoverDocKeyDown(ev) {
    if (!popoverEl) return;
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      const anchor = popoverAnchor;
      closeFilterPopover();
      anchor?.focus?.();
    }
  }

  function getFilterTooltipLabel() {
    if (!selectedFilter) return t("Фильтр по проектам", "Filter by project");
    if (selectedFilter === "__none__") return t("Фильтр: Без проекта", "Filter: No project");
    const projects = getInboxBridge()?.getProjects?.() || [];
    const matched = projects.find((p) => p.worktree === selectedFilter);
    return matched ? `${t("Проект", "Project")}: ${matched.name}` : t("Фильтр по проектам", "Filter by project");
  }

  function openFilterPopover(anchorBtn) {
    if (popoverAnchor === anchorBtn && popoverEl) {
      closeFilterPopover();
      return;
    }
    closeFilterPopover();
    hideTooltip(true);

    const bridge = getInboxBridge();
    const projects = bridge?.getProjects?.() || [];
    const showNoProject = Boolean(bridge?.hasNoProjectChats?.() || selectedFilter === "__none__");

    // Detect duplicate project basenames so we can display a subtle parent path hint
    const nameCounts = new Map();
    for (const p of projects) {
      nameCounts.set(p.name, (nameCounts.get(p.name) || 0) + 1);
    }

    const menu = document.createElement("div");
    menu.className = "mtm-inbox-popover";
    menu.setAttribute("role", "menu");

    const searchWrap = document.createElement("div");
    searchWrap.className = "mtm-inbox-popover-search";
    searchWrap.innerHTML = `<span class="mtm-inbox-popover-search-icon">${SEARCH_MINI_SVG}</span>`;
    const input = document.createElement("input");
    input.type = "text";
    input.className = "mtm-inbox-popover-input";
    input.placeholder = t("Поиск проектов…", "Search projects…");
    input.autocomplete = "off";
    input.spellcheck = false;
    searchWrap.appendChild(input);
    menu.appendChild(searchWrap);

    const listEl = document.createElement("div");
    listEl.className = "mtm-inbox-popover-list";
    menu.appendChild(listEl);

    let activeIdx = -1;
    let currentItems = [];

    function updateFocusHighlight() {
      currentItems.forEach((btn, idx) => {
        btn.classList.toggle("mtm-inbox-popover-item-focused", idx === activeIdx);
      });
      if (activeIdx >= 0 && currentItems[activeIdx]) {
        currentItems[activeIdx].scrollIntoView?.({ block: "nearest" });
      }
    }

    function createPopoverRow({ iconNode, label, sublabel, title, selected, onSelect }) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mtm-inbox-popover-item";
      if (selected) btn.classList.add("mtm-inbox-popover-item-active");
      btn.setAttribute("role", "menuitemradio");
      btn.setAttribute("aria-checked", selected ? "true" : "false");
      if (title) btn.title = title;

      const iconWrap = document.createElement("span");
      iconWrap.className = "mtm-inbox-popover-item-icon";
      iconWrap.appendChild(iconNode);
      if (selected) {
        const check = document.createElement("span");
        check.className = "mtm-inbox-popover-check-badge";
        check.innerHTML = CHECK_MINI_SVG;
        iconWrap.appendChild(check);
      }

      const textWrap = document.createElement("span");
      textWrap.className = "mtm-inbox-popover-item-text";
      const labelEl = document.createElement("span");
      labelEl.className = "mtm-inbox-popover-item-label";
      labelEl.textContent = label;
      textWrap.appendChild(labelEl);
      if (sublabel) {
        const subEl = document.createElement("span");
        subEl.className = "mtm-inbox-popover-item-sub";
        subEl.textContent = sublabel;
        textWrap.appendChild(subEl);
      }

      btn.appendChild(iconWrap);
      btn.appendChild(textWrap);
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        onSelect();
      });
      return btn;
    }

    function renderList() {
      const q = input.value.trim().toLowerCase();
      listEl.replaceChildren();
      currentItems = [];

      // 1) Open / Add new project action
      const openLabel = t("Открыть проект", "Open project");
      if (!q || openLabel.toLowerCase().includes(q) || "добавить проект".includes(q)) {
        const iconSpan = document.createElement("span");
        iconSpan.className = "mtm-inbox-popover-svg-icon";
        iconSpan.innerHTML = FOLDER_PLUS_SVG;
        const row = createPopoverRow({
          iconNode: iconSpan,
          label: openLabel,
          selected: false,
          onSelect: () => {
            closeFilterPopover();
            bridge?.openProject?.();
          }
        });
        listEl.appendChild(row);
        currentItems.push(row);
      }

      // 2) "All chats" (no filter)
      const allLabel = t("Все чаты", "All chats");
      if (!q || allLabel.toLowerCase().includes(q) || "все проекты".includes(q)) {
        const iconSpan = document.createElement("span");
        iconSpan.className = "mtm-inbox-popover-svg-icon";
        iconSpan.innerHTML = FOLDER_SVG;
        const row = createPopoverRow({
          iconNode: iconSpan,
          label: allLabel,
          selected: selectedFilter === null,
          onSelect: () => {
            setSelectedFilter(null);
            closeFilterPopover();
          }
        });
        listEl.appendChild(row);
        currentItems.push(row);
      }

      // 3) "No project" (home chats)
      const noProjLabel = t("Без проекта", "No project");
      if (showNoProject && (!q || noProjLabel.toLowerCase().includes(q) || "no project".includes(q))) {
        const row = createPopoverRow({
          iconNode: createProjectIconEl(null, 16),
          label: noProjLabel,
          selected: selectedFilter === "__none__",
          onSelect: () => {
            setSelectedFilter("__none__");
            closeFilterPopover();
          }
        });
        listEl.appendChild(row);
        currentItems.push(row);
      }

      // 4) Open projects
      for (const p of projects) {
        if (q && !p.name.toLowerCase().includes(q) && !p.worktree.toLowerCase().includes(q)) {
          continue;
        }
        const hasDupName = (nameCounts.get(p.name) || 0) > 1;
        const row = createPopoverRow({
          iconNode: createProjectIconEl(p, 18),
          label: p.name,
          sublabel: hasDupName ? shortParentPath(p.worktree) : "",
          title: p.worktree,
          selected: selectedFilter === p.worktree,
          onSelect: () => {
            setSelectedFilter(p.worktree);
            closeFilterPopover();
          }
        });
        listEl.appendChild(row);
        currentItems.push(row);
      }

      if (currentItems.length === 0) {
        const empty = document.createElement("div");
        empty.className = "mtm-inbox-popover-empty";
        empty.textContent = t("Проекты не найдены", "No projects found");
        listEl.appendChild(empty);
      }

      activeIdx = currentItems.length > 0 && q ? 0 : -1;
      updateFocusHighlight();
    }

    input.addEventListener("input", renderList);
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        if (currentItems.length > 0) {
          activeIdx = (activeIdx + 1) % currentItems.length;
          updateFocusHighlight();
        }
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        if (currentItems.length > 0) {
          activeIdx = activeIdx <= 0 ? currentItems.length - 1 : activeIdx - 1;
          updateFocusHighlight();
        }
      } else if (ev.key === "Enter") {
        if (activeIdx >= 0 && currentItems[activeIdx]) {
          ev.preventDefault();
          currentItems[activeIdx].click();
        }
      }
    });

    renderList();

    document.body.appendChild(menu);
    popoverEl = menu;
    popoverAnchor = anchorBtn;
    anchorBtn.setAttribute("aria-expanded", "true");
    anchorBtn.setAttribute("data-mtm-popover-open", "true");

    const rect = anchorBtn.getBoundingClientRect();
    const menuW = Math.max(248, menu.offsetWidth || 260);
    const menuH = Math.min(400, menu.offsetHeight || 220);
    const gap = 6;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuW - 8));
    const top = Math.min(window.innerHeight - menuH - 8, rect.bottom + gap);

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(Math.max(8, top))}px`;

    requestAnimationFrame(() => input.focus());

    document.addEventListener("pointerdown", onPopoverDocPointerDown, true);
    document.addEventListener("keydown", onPopoverDocKeyDown, true);
  }

  // ---- Sidebar Top Action Bar ----

  function findSidebarTopSections() {
    const results = [];
    for (const searchBtn of document.querySelectorAll(
      '[data-component="sidebar"] [data-component="sidebar-scroll"] button[data-telemetry-owner="command:file.open"]'
    )) {
      const topSection = searchBtn.closest("[data-sidebar-section]");
      if (!topSection) continue;

      let newChatBtn = null;
      for (const child of topSection.children) {
        if (child instanceof HTMLButtonElement && child.getAttribute("data-telemetry-action") === "chat.new") {
          newChatBtn = child;
          break;
        }
      }

      const meetingsBtn = topSection.querySelector('button[data-telemetry-action="meeting.list.open"]');
      const meetingsHoverRow = meetingsBtn?.closest("[data-sidebar-hover-row]") || null;
      const meetingsRoot =
        meetingsHoverRow && meetingsHoverRow.parentElement && meetingsHoverRow.parentElement.parentElement === topSection
          ? meetingsHoverRow.parentElement
          : null;

      results.push({ topSection, searchBtn, newChatBtn, meetingsBtn, meetingsHoverRow, meetingsRoot });
    }
    return results;
  }

  function ensureFilterButton(topSection) {
    let filterBtn = topSection.querySelector('button[data-mtm-inbox-btn="filter"]');
    if (!filterBtn) {
      filterBtn = document.createElement("button");
      filterBtn.type = "button";
      filterBtn.className = "mtm-inbox-filter-btn";
      filterBtn.setAttribute("data-mtm-inbox-btn", "filter");
      filterBtn.setAttribute("aria-haspopup", "menu");
      filterBtn.setAttribute("aria-expanded", "false");
      filterBtn.innerHTML = `<span class="mtm-inbox-filter-icon">${FOLDER_SVG}</span>`;
      filterBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        openFilterPopover(filterBtn);
      });
      topSection.appendChild(filterBtn);
      bindTooltip(filterBtn);
    }

    const projects = getInboxBridge()?.getProjects?.() || [];
    const activeProject =
      selectedFilter && selectedFilter !== "__none__"
        ? projects.find((p) => p.worktree === selectedFilter) || null
        : null;

    const iconWrap = filterBtn.querySelector(".mtm-inbox-filter-icon");
    if (iconWrap) {
      const iconKey =
        selectedFilter === "__none__"
          ? "__none__"
          : activeProject
            ? `${activeProject.worktree}|${activeProject.name}|${activeProject.icon?.url || ""}`
            : "__all__";
      if (iconWrap.getAttribute("data-mtm-filter-icon-key") !== iconKey) {
        iconWrap.setAttribute("data-mtm-filter-icon-key", iconKey);
        if (selectedFilter === "__none__") {
          iconWrap.replaceChildren(createProjectIconEl(null, 16));
        } else if (activeProject) {
          iconWrap.replaceChildren(createProjectIconEl(activeProject, 18));
        } else {
          iconWrap.innerHTML = FOLDER_SVG;
        }
      }
    }

    const label = getFilterTooltipLabel();
    if (filterBtn.getAttribute("aria-label") !== label) {
      filterBtn.setAttribute("aria-label", label);
    }
    const isActive = selectedFilter !== null;
    if (isActive) {
      if (filterBtn.getAttribute("data-mtm-filter-active") !== "true") {
        filterBtn.setAttribute("data-mtm-filter-active", "true");
      }
    } else if (filterBtn.hasAttribute("data-mtm-filter-active")) {
      filterBtn.removeAttribute("data-mtm-filter-active");
    }
  }

  // ---- Per-Chat Sidebar Project Line (above chat title) ----

  function ensureSidebarProjectBadges() {
    const rows = document.querySelectorAll('[data-component="sidebar"] [data-session-id]');
    if (!enabled) {
      for (const row of rows) {
        row.removeAttribute("data-mtm-inbox-row");
        const link = row.querySelector('a[href*="/session/"]') || row.querySelector("a");
        link?.removeAttribute("data-mtm-inbox-link");
        row.querySelector("[data-mtm-inbox-project]")?.remove();
      }
      return;
    }

    const bridge = getInboxBridge();
    const noProjLabel = t("Без проекта", "No project");

    for (const row of rows) {
      const sessionId = row.getAttribute("data-session-id");
      if (!sessionId) continue;
      const link = row.querySelector('a[href*="/session/"]') || row.querySelector("a");
      if (!link) continue;

      const parsed = parseSessionHref(link.getAttribute("href"));
      const project = bridge?.getProjectForSession?.(sessionId, parsed?.directory || null) ?? null;

      if (row.getAttribute("data-mtm-inbox-row") !== "true") {
        row.setAttribute("data-mtm-inbox-row", "true");
      }
      if (link.getAttribute("data-mtm-inbox-link") !== "true") {
        link.setAttribute("data-mtm-inbox-link", "true");
      }

      const key = project ? `${project.worktree}|${project.name}|${project.icon?.url || ""}` : `__none__|${noProjLabel}`;
      let badge = link.querySelector("[data-mtm-inbox-project]");
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "mtm-inbox-project-row";
        badge.setAttribute("data-mtm-inbox-project", "true");
        link.insertBefore(badge, link.firstChild);
      } else if (link.firstElementChild !== badge) {
        link.insertBefore(badge, link.firstChild);
      }

      if (badge.getAttribute("data-mtm-proj-key") !== key) {
        badge.setAttribute("data-mtm-proj-key", key);
        const iconEl = createProjectIconEl(project, 13);
        const nameEl = document.createElement("span");
        nameEl.className = "mtm-inbox-project-name";
        nameEl.textContent = project ? project.name : noProjLabel;
        badge.replaceChildren(iconEl, nameEl);
        badge.title = project ? project.worktree : noProjLabel;
      }
    }
  }

  // ---- Chat Header Project Breadcrumb (next to topic) ----

  function ensureHeaderProjectBreadcrumb() {
    const owners = document.querySelectorAll("[data-session-titlebar-owner]");
    if (!enabled) {
      for (const el of document.querySelectorAll("[data-mtm-header-project]")) {
        el.remove();
      }
      return;
    }

    const bridge = getInboxBridge();
    const parsed = parseSessionHref(getCurrentRoute());
    const project =
      parsed && bridge
        ? bridge.getProjectForSession?.(parsed.sessionId, parsed.directory) ||
          bridge.getProjectForDirectory?.(parsed.directory) ||
          null
        : null;

    for (const owner of owners) {
      const existing = owner.querySelector("[data-mtm-header-project]");
      // Only attach to the primary session header (not secondary split panes with different dirs)
      const inSplitPane = Boolean(owner.closest('[data-component="split-pane"]'));
      const chrome = owner.querySelector("[data-titlebar-no-drag]");
      const titleEl = owner.querySelector('[data-slot="session-title-child"]');

      if (inSplitPane || !project || !chrome || !titleEl) {
        if (existing) existing.remove();
        continue;
      }

      const key = `${project.worktree}|${project.name}|${project.icon?.url || ""}`;
      let wrap = existing;
      if (!wrap) {
        wrap = document.createElement("span");
        wrap.className = "mtm-header-project";
        wrap.setAttribute("data-mtm-header-project", "true");
        chrome.insertBefore(wrap, chrome.firstChild);
      } else if (chrome.firstElementChild !== wrap) {
        chrome.insertBefore(wrap, chrome.firstChild);
      }

      if (wrap.getAttribute("data-mtm-proj-key") !== key) {
        wrap.setAttribute("data-mtm-proj-key", key);
        const badgeBtn = document.createElement("button");
        badgeBtn.type = "button";
        badgeBtn.className = "mtm-header-project-badge";
        badgeBtn.title = project.worktree;
        badgeBtn.appendChild(createProjectIconEl(project, 15));
        const nameSpan = document.createElement("span");
        nameSpan.className = "mtm-header-project-name";
        nameSpan.textContent = project.name;
        badgeBtn.appendChild(nameSpan);
        badgeBtn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          setSelectedFilter(selectedFilter === project.worktree ? null : project.worktree);
        });

        const sep = document.createElement("span");
        sep.className = "mtm-header-project-sep";
        sep.setAttribute("aria-hidden", "true");
        sep.textContent = "/";

        wrap.replaceChildren(badgeBtn, sep);
      }
    }
  }

  function attachRouterListener() {
    const router = window.__multitoolModRouter;
    if (!router || typeof router.listen !== "function" || routerUnsub) return;
    routerUnsub = router.listen(() => {
      scheduleSync();
    });
  }

  function syncDom() {
    scheduled = false;
    attachRouterListener();
    validateSelectedFilter();

    if (enabled) {
      document.documentElement.setAttribute("data-mtm-sidebar-inbox", "true");
    } else {
      document.documentElement.removeAttribute("data-mtm-sidebar-inbox");
      hideTooltip(true);
      closeFilterPopover();
    }

    const bars = findSidebarTopSections();
    for (const { topSection, searchBtn, newChatBtn, meetingsBtn, meetingsHoverRow, meetingsRoot } of bars) {
      if (enabled) {
        if (topSection.getAttribute("data-mtm-inbox-bar") !== "true") {
          topSection.setAttribute("data-mtm-inbox-bar", "true");
        }
        if (searchBtn.getAttribute("data-mtm-inbox-btn") !== "search") {
          searchBtn.setAttribute("data-mtm-inbox-btn", "search");
        }
        if (newChatBtn) {
          if (newChatBtn.getAttribute("data-mtm-inbox-btn") !== "new-chat") {
            newChatBtn.setAttribute("data-mtm-inbox-btn", "new-chat");
          }
          bindTooltip(newChatBtn);
        }
        if (meetingsBtn && meetingsHoverRow && meetingsRoot) {
          if (meetingsRoot.getAttribute("data-mtm-inbox-memento-root") !== "true") {
            meetingsRoot.setAttribute("data-mtm-inbox-memento-root", "true");
          }
          if (meetingsHoverRow.getAttribute("data-mtm-inbox-memento-row") !== "true") {
            meetingsHoverRow.setAttribute("data-mtm-inbox-memento-row", "true");
          }
          if (meetingsBtn.getAttribute("data-mtm-inbox-btn") !== "meetings") {
            meetingsBtn.setAttribute("data-mtm-inbox-btn", "meetings");
          }
          bindTooltip(meetingsBtn);
        }
        ensureFilterButton(topSection);
      } else {
        topSection.removeAttribute("data-mtm-inbox-bar");
        searchBtn.removeAttribute("data-mtm-inbox-btn");
        newChatBtn?.removeAttribute("data-mtm-inbox-btn");
        meetingsBtn?.removeAttribute("data-mtm-inbox-btn");
        meetingsHoverRow?.removeAttribute("data-mtm-inbox-memento-row");
        meetingsRoot?.removeAttribute("data-mtm-inbox-memento-root");
        topSection.querySelector('button[data-mtm-inbox-btn="filter"]')?.remove();
      }
    }

    ensureSidebarProjectBadges();
    ensureHeaderProjectBreadcrumb();
  }

  function scheduleSync() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(syncDom);
  }

  function setEnabled(next) {
    const val = next !== false;
    if (enabled === val) {
      scheduleSync();
      return;
    }
    enabled = val;
    notifyInboxStateChanged();
    syncDom();
  }

  notifyInboxStateChanged();
  syncDom();

  const observer = new MutationObserver(() => scheduleSync());
  observer.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener("mtm-router-ready", () => {
    attachRouterListener();
    scheduleSync();
  });
  window.addEventListener("mtm-inbox-projects-changed", () => {
    validateSelectedFilter();
    scheduleSync();
  });

  if (api) {
    api.getConfig?.()
      .then((cfg) => {
        setEnabled(cfg?.behavior?.sidebarInbox !== false);
      })
      .catch(() => {
      });

    api.onConfigChanged?.((next) => {
      setEnabled(next?.behavior?.sidebarInbox !== false);
    });
  }
}
