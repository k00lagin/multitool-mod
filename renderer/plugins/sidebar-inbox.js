/**
 * "Sidebar inbox" ("Сайдбар-инбокс") behavior mode:
 * - Compact single-row top bar: Search + Meetings + Project Filter + New Chat (`+`).
 * - Clicking `+` or pressing `Ctrl+N` opens the New Chat Command Palette with project
 *   selection (`Ctrl+1..9`, `Ctrl+Alt+N` without project) and an integrated filesystem
 *   path browser (`C:\...`, `~/...`, `/...`) that can open any folder as a new project
 *   while simultaneously starting a new chat in it.
 * - Global shortcuts: `Ctrl+Shift+N` (new chat in current project), `Ctrl+Alt+N`
 *   (new chat without project), and `Ctrl+1..9,0` (hold `Ctrl` to show hints in the
 *   sidebar card actions slot and press to switch to the corresponding visible chat),
 *   layout-independent via `KeyboardEvent.code`.
 * - Displays all saved unsent drafts (both new-chat drafts at the top of the sidebar
 *   and draft indicators on existing chat rows) with hover "Удалить черновик" (`×`).
 * - Unifies sidebar chats with project labels above each topic and displays the active
 *   chat's project breadcrumb next to the title in the header.
 */

import { createProjectIconEl, getProjectIconRevision } from "../shared/project-icons.js";

export { createProjectIconEl };

const FILTER_STORAGE_KEY = "mtm.sidebarInbox.projectFilter";
const ROUTE_STORAGE_KEY = "gigatool.desktop.route";

const FOLDER_SVG = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><path d="M2 4.25A1.25 1.25 0 0 1 3.25 3h2.88c.36 0 .7.16.94.44l.66.77c.24.28.58.44.94.44h4.08A1.25 1.25 0 0 1 14 5.9v5.85A1.25 1.25 0 0 1 12.75 13h-9.5A1.25 1.25 0 0 1 2 11.75v-7.5Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/></svg>`;
const FOLDER_PLUS_SVG = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><path d="M2 4.25A1.25 1.25 0 0 1 3.25 3h2.88c.36 0 .7.16.94.44l.66.77c.24.28.58.44.94.44h4.08A1.25 1.25 0 0 1 14 5.9v5.85A1.25 1.25 0 0 1 12.75 13h-9.5A1.25 1.25 0 0 1 2 11.75v-7.5Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M8 7v3.5M6.25 8.75h3.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`;
const SEARCH_MINI_SVG = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><circle cx="7.25" cy="7.25" r="4.5" stroke="currentColor" stroke-width="1.4"/><path d="m10.75 10.75 2.75 2.75" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
const CHECK_MINI_SVG = `<svg viewBox="0 0 12 12" width="9" height="9" fill="none" aria-hidden="true"><path d="M2.5 6.2 4.9 8.5 9.5 3.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ARROW_LEFT_SVG = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><path d="M10.25 3.75 6 8l4.25 4.25M6.25 8H13" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const PARENT_UP_SVG = `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true"><path d="M5.5 4 3 6.5 5.5 9" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.25 6.5h6.25a3 3 0 0 1 3 3v2.25" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`;
const DRAFT_PENCIL_SVG = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true"><path d="M8.5 3H4.25A1.75 1.75 0 0 0 2.5 4.75v7A1.75 1.75 0 0 0 4.25 13.5h7A1.75 1.75 0 0 0 13 11.75V7.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.65 2.6a1.2 1.2 0 0 1 1.7 1.7L8.2 9.45 6 10l.55-2.2 5.1-5.2Z" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const EDIT_PENCIL_SVG = `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true"><path d="M11.35 2.65a1.5 1.5 0 0 1 2.12 2.12L6.2 12.04 3 13l.96-3.2 7.39-7.15Z" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const COPY_PATH_SVG = `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true"><rect x="5.25" y="5.25" width="8" height="8" rx="1.6" stroke="currentColor" stroke-width="1.35"/><path d="M10.75 5.25V4a1.25 1.25 0 0 0-1.25-1.25h-5.5A1.25 1.25 0 0 0 2.75 4v5.5A1.25 1.25 0 0 0 4 10.75h1.25" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`;
const CLOSE_X_SVG = `<svg data-slot="icon-svg" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4.25 4.25 11.75 11.75M11.75 4.25 4.25 11.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;

const IS_MAC = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform || navigator.userAgent || "");
const MOD_LABEL = IS_MAC ? "⌘" : "Ctrl+";

function getLang() {
  return document.documentElement.lang === "en" ? "en" : "ru";
}

function t(ru, en) {
  return getLang() === "en" ? en : ru;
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

function normalizePathCompare(p) {
  return String(p || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

function stripSurroundingPathQuotes(raw) {
  const s = String(raw || "").trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function looksLikeFilesystemPath(raw) {
  const s = stripSurroundingPathQuotes(raw);
  if (!s) return false;
  return /^(?:[a-zA-Z]:[\\/]?|\/|~(?:[\\/]|$)|\\\\)/.test(s);
}

function pathSeparatorFor(p) {
  return /^[a-zA-Z]:/.test(p) || p.includes("\\") ? "\\" : "/";
}

function hasTrailingPathSep(p) {
  return /[\\/]$/.test(p);
}

function directoryPartOf(p) {
  const trimmed = stripSurroundingPathQuotes(p);
  if (hasTrailingPathSep(trimmed)) return trimmed;
  if (/^[a-zA-Z]:$/.test(trimmed)) return `${trimmed}\\`;
  if (trimmed === "~") return `~${pathSeparatorFor(trimmed)}`;
  const idx = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return idx < 0 ? trimmed : trimmed.slice(0, idx + 1);
}

function childPathOf(baseInput, folderName) {
  const trimmed = stripSurroundingPathQuotes(baseInput);
  const sep = pathSeparatorFor(trimmed);
  return `${directoryPartOf(trimmed)}${folderName}${sep}`;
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

const CHAT_SHORTCUT_COUNT = 10;
const SIDEBAR_SCROLL_TOLERANCE_PX = 2;
const BLOCKING_OVERLAY_SELECTOR = [
  "dialog[open]",
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[aria-modal="true"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[data-component="dialog"]',
  '[data-component="lightbox"]',
  '[data-component="popover-content"]',
  '[data-component="dropdown-menu-content"]',
  '[data-component="dropdown-menu-sub-content"]',
  '[data-component="context-menu-content"]',
  '[data-component="context-menu-sub-content"]',
  '[data-component="select-content"]',
  ".mtm-mp-pop",
  ".mtm-cmd-modal",
  ".mtm-inbox-popover",
  ".mtm-ms-popover",
  ".mtm-theme-popover"
].join(", ");

export function parseChatShortcutDigit(code) {
  if (typeof code !== "string") return -1;
  const m = /^(?:Digit|Numpad)(\d)$/.exec(code);
  if (!m) return -1;
  const d = Number(m[1]);
  return d === 0 ? 9 : d - 1;
}

export function formatChatShortcutLabel(index, isMac = IS_MAC) {
  if (!Number.isInteger(index) || index < 0 || index >= CHAT_SHORTCUT_COUNT) return "";
  const digit = (index + 1) % 10;
  return `${isMac ? "⌘" : "Ctrl+"}${digit}`;
}

export function isPureChatShortcutMod(ev, isMac = IS_MAC) {
  if (!ev) return false;
  const mod = isMac ? Boolean(ev.metaKey && !ev.ctrlKey) : Boolean(ev.ctrlKey && !ev.metaKey);
  return mod && !ev.altKey && !ev.shiftKey;
}

export function isChatShortcutModKey(code, isMac = IS_MAC) {
  if (isMac) return code === "MetaLeft" || code === "MetaRight";
  return code === "ControlLeft" || code === "ControlRight";
}

function isElementVisiblyOpen(el) {
  if (!el || el.isConnected === false) return false;
  if (el.hidden || el.hasAttribute?.("hidden") || el.hasAttribute?.("data-closed")) return false;
  if (el.getAttribute?.("aria-hidden") === "true") return false;
  if (el.closest?.('[hidden], [aria-hidden="true"]')) return false;
  if (typeof getComputedStyle === "function") {
    try {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
    } catch {
    }
  }
  return true;
}

function isSidebarContainerVisible(el) {
  if (!isElementVisiblyOpen(el)) return false;
  if (typeof el.getBoundingClientRect === "function") {
    const rect = el.getBoundingClientRect();
    if (!rect || rect.width <= 40 || rect.height <= 40) return false;
  }
  return true;
}

function isBlockedFocusTarget(el) {
  if (!el || typeof el.closest !== "function") return false;
  return Boolean(el.closest('[data-component="terminal"], webview'));
}

export function isNormalSidebarShortcutContext({
  target = null,
  activeElement = typeof document !== "undefined" ? document.activeElement : null,
  paletteEl = null,
  popoverEl = null
} = {}) {
  if (paletteEl || popoverEl) return false;
  if (isBlockedFocusTarget(target) || isBlockedFocusTarget(activeElement)) return false;
  if (typeof document === "undefined") return false;

  if (
    document.querySelector?.(
      '[data-component="sidebar"] [data-session-id][data-renaming], [data-component="sidebar"] [data-session-id][data-menu-open]'
    )
  ) {
    return false;
  }

  for (const el of document.querySelectorAll?.(BLOCKING_OVERLAY_SELECTOR) ?? []) {
    if (isElementVisiblyOpen(el)) return false;
  }

  return true;
}

function findVisibleSidebarScroll() {
  if (typeof document === "undefined") return null;
  const scrolls = [...(document.querySelectorAll?.('[data-component="sidebar"] [data-component="sidebar-scroll"]') ?? [])];
  let fallback = null;
  for (const scroll of scrolls) {
    const nav =
      scroll.closest?.('[data-component="sidebar-nav-desktop"]') ||
      scroll.closest?.('[data-component="sidebar-nav-mobile"]') ||
      scroll.closest?.('[data-component="sidebar"]');
    if (!nav || !isSidebarContainerVisible(nav) || !isSidebarContainerVisible(scroll)) continue;
    if (nav.getAttribute?.("data-component") === "sidebar-nav-desktop") return scroll;
    if (!fallback) fallback = scroll;
  }
  return fallback;
}

function isNestedChildSessionRow(row) {
  const prev = row?.parentElement?.previousElementSibling;
  return Boolean(prev && prev.hasAttribute?.("data-session-id"));
}

function collectVisibleSidebarChatCards(getInboxBridge) {
  const scroll = findVisibleSidebarScroll();
  if (!scroll || typeof scroll.getBoundingClientRect !== "function") return [];
  const containerRect = scroll.getBoundingClientRect();
  if (!containerRect || containerRect.width <= 0 || containerRect.height <= 0) return [];

  const nodes = scroll.querySelectorAll?.(".mtm-inbox-draft-card, [data-session-id]") ?? [];
  const targets = [];

  for (const el of nodes) {
    if (targets.length >= CHAT_SHORTCUT_COUNT) break;
    if (!isElementVisiblyOpen(el)) continue;
    if (el.hasAttribute?.("data-renaming")) continue;

    const isSession = Boolean(el.hasAttribute?.("data-session-id"));
    if (isSession && isNestedChildSessionRow(el)) continue;

    if (typeof el.getBoundingClientRect !== "function") continue;
    const rect = el.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) continue;
    if (
      rect.top < containerRect.top - SIDEBAR_SCROLL_TOLERANCE_PX ||
      rect.bottom > containerRect.bottom + SIDEBAR_SCROLL_TOLERANCE_PX
    ) {
      continue;
    }

    if (isSession) {
      const link = el.querySelector?.('a[href*="/session/"]') || el.querySelector?.("a");
      const href = link?.getAttribute?.("href") || "";
      if (!link && !href) continue;
      targets.push({
        el,
        navigate: () => {
          const bridge = getInboxBridge?.();
          if (href && href.startsWith("/") && typeof bridge?.navigateToRoute === "function") {
            bridge.navigateToRoute(href);
          } else {
            link?.click?.();
          }
        }
      });
    } else {
      const route = el.getAttribute?.("data-mtm-draft-route") || "";
      targets.push({
        el,
        navigate: () => {
          const bridge = getInboxBridge?.();
          if (route && route.startsWith("/") && typeof bridge?.navigateToRoute === "function") {
            bridge.navigateToRoute(route);
          } else {
            el.click?.();
          }
        }
      });
    }
  }

  return targets;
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

  function getDraftsBridge() {
    return window.__multitoolModDrafts || null;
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

  // New Chat Command Palette modal state
  let paletteEl = null;

  // Floating context menu state (project Edit & draft Copy path)
  let contextMenuEl = null;

  function closeContextMenu() {
    if (!contextMenuEl) return;
    contextMenuEl.remove();
    contextMenuEl = null;
    document.removeEventListener("pointerdown", onContextMenuDocPointerDown, true);
    document.removeEventListener("keydown", onContextMenuDocKeyDown, true);
    window.removeEventListener("blur", closeContextMenu);
    window.removeEventListener("scroll", closeContextMenu, true);
  }

  function onContextMenuDocPointerDown(ev) {
    if (!contextMenuEl) return;
    if (contextMenuEl.contains(ev.target)) return;
    closeContextMenu();
  }

  function onContextMenuDocKeyDown(ev) {
    if (!contextMenuEl) return;
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      closeContextMenu();
      return;
    }
    const items = [...contextMenuEl.querySelectorAll('[role="menuitem"]')];
    if (items.length === 0) return;
    const cur = items.indexOf(document.activeElement);
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      ev.stopPropagation();
      items[(cur + 1) % items.length].focus();
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      ev.stopPropagation();
      items[cur <= 0 ? items.length - 1 : cur - 1].focus();
    }
  }

  function openContextMenu({ x, y, items }) {
    if (!Array.isArray(items) || items.length === 0) return;
    closeContextMenu();
    hideTooltip(true);
    clearChatShortcutHints();

    const menu = document.createElement("div");
    menu.className = "mtm-context-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("data-mtm-context-menu", "true");

    for (const item of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mtm-context-menu-item";
      btn.setAttribute("role", "menuitem");
      if (item.actionId) btn.setAttribute("data-mtm-context-action", item.actionId);

      if (item.iconSvg) {
        const iconSpan = document.createElement("span");
        iconSpan.className = "mtm-context-menu-icon";
        iconSpan.innerHTML = item.iconSvg;
        btn.appendChild(iconSpan);
      }

      const labelSpan = document.createElement("span");
      labelSpan.className = "mtm-context-menu-label";
      labelSpan.textContent = item.label;
      btn.appendChild(labelSpan);

      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        closeContextMenu();
        item.onSelect?.();
      });
      menu.appendChild(btn);
    }

    document.body.appendChild(menu);
    contextMenuEl = menu;

    const edge = 8;
    const rect = menu.getBoundingClientRect();
    const menuW = rect.width || 180;
    const menuH = rect.height || 40;
    let left = Number(x) || edge;
    let top = Number(y) || edge;
    if (left + menuW > window.innerWidth - edge) {
      left = Math.max(edge, left - menuW);
    }
    if (top + menuH > window.innerHeight - edge) {
      top = top - menuH >= edge ? top - menuH : Math.max(edge, window.innerHeight - edge - menuH);
    }
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;

    document.addEventListener("pointerdown", onContextMenuDocPointerDown, true);
    document.addEventListener("keydown", onContextMenuDocKeyDown, true);
    window.addEventListener("blur", closeContextMenu);
    window.addEventListener("scroll", closeContextMenu, true);
  }

  function openProjectContextMenu(project, { x, y, onBeforeAction } = {}) {
    if (!project?.worktree) return;
    openContextMenu({
      x,
      y,
      items: [
        {
          actionId: "project.edit",
          iconSvg: EDIT_PENCIL_SVG,
          label: t("Редактировать", "Edit"),
          onSelect: () => {
            onBeforeAction?.();
            getInboxBridge()?.editProject?.(project.worktree);
          }
        }
      ]
    });
  }

  function openDraftContextMenu(draft, { x, y } = {}) {
    const rawDir = draft?.project?.worktree || draft?.decodedDir || "";
    if (!rawDir) return;
    const slash = rawDir.startsWith("mtm-peer://") ? rawDir.indexOf("/", 11) : -1;
    const copyDir = slash > 11 ? rawDir.slice(slash + 1) : rawDir;
    if (!copyDir) return;
    openContextMenu({
      x,
      y,
      items: [
        {
          actionId: "chat.copy-path",
          iconSvg: COPY_PATH_SVG,
          label: t("Копировать путь", "Copy path"),
          onSelect: () => {
            void navigator.clipboard?.writeText?.(copyDir)?.catch?.(() => {});
          }
        }
      ]
    });
  }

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

  function computePosition(btn, preferAbove = false) {
    const rect = btn.getBoundingClientRect();
    const tipW = tooltipEl.offsetWidth || 80;
    const tipH = tooltipEl.offsetHeight || 32;
    const gap = 8;
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - tipW / 2, window.innerWidth - tipW - 8));
    if (preferAbove) {
      const above = rect.top - tipH - gap >= 8;
      return {
        left: Math.round(left),
        top: Math.round(above ? rect.top - tipH - gap : rect.bottom + gap),
        placement: above ? "top" : "bottom"
      };
    }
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

  function openTooltipNow(btn, shouldRoll, preferAbove = false) {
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

    const next = computePosition(btn, preferAbove);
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

  function showTooltip(btn, immediate = false, preferAbove = false) {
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
      openTooltipNow(btn, withinRollWindow, preferAbove);
      return;
    }

    openTimer = setTimeout(() => {
      openTimer = null;
      if (tooltipAnchor === btn) {
        openTooltipNow(btn, false, preferAbove);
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

  function bindTooltip(btn, { preferAbove = false } = {}) {
    if (!btn || boundTooltipButtons.has(btn)) return;
    boundTooltipButtons.add(btn);

    btn.addEventListener("pointerenter", () => showTooltip(btn, false, preferAbove));
    btn.addEventListener("pointerleave", (ev) => leaveTooltip(btn, ev.relatedTarget));
    btn.addEventListener("focusin", () => {
      if (btn.matches(":focus-visible")) showTooltip(btn, true, preferAbove);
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
    if (popoverEl.contains(ev.target) || popoverAnchor?.contains(ev.target) || contextMenuEl?.contains(ev.target)) return;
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
    closeNewChatPalette();
    clearChatShortcutHints();
    hideTooltip(true);

    const bridge = getInboxBridge();
    const projects = bridge?.getProjects?.() || [];
    const showNoProject = Boolean(bridge?.hasNoProjectChats?.() || selectedFilter === "__none__");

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

    function createPopoverRow({ iconNode, label, sublabel, title, selected, onSelect, onContextMenu }) {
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
      if (typeof onContextMenu === "function") {
        btn.addEventListener("contextmenu", onContextMenu);
      }
      return btn;
    }

    function renderList() {
      const q = input.value.trim().toLowerCase();
      listEl.replaceChildren();
      currentItems = [];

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
          },
          onContextMenu: (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            openProjectContextMenu(p, {
              x: ev.clientX,
              y: ev.clientY,
              onBeforeAction: closeFilterPopover
            });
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

  // ---- New Chat Command Palette (Project Picker + Path Viewer / Directory Browser) ----

  function closeNewChatPalette() {
    if (!paletteEl) return;
    paletteEl.remove();
    paletteEl = null;
    document.removeEventListener("keydown", onPaletteGlobalKeyDown, true);
  }

  function onPaletteGlobalKeyDown(ev) {
    if (!paletteEl) return;
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      closeNewChatPalette();
    }
  }

  function openNewChatPalette() {
    if (!enabled) {
      getInboxBridge()?.openNewChatNoProject?.();
      return;
    }
    if (paletteEl) {
      closeNewChatPalette();
      return;
    }
    closeFilterPopover();
    clearChatShortcutHints();
    hideTooltip(true);

    const bridge = getInboxBridge();
    const allProjects = bridge?.getProjects?.() || [];
    const currentWorktree = bridge?.getCurrentProjectWorktree?.() || null;

    // Sort so current project appears first (matching screenshot 1)
    const orderedProjects = [...allProjects].sort((a, b) => {
      if (currentWorktree && normalizePathCompare(a.worktree) === normalizePathCompare(currentWorktree)) return -1;
      if (currentWorktree && normalizePathCompare(b.worktree) === normalizePathCompare(currentWorktree)) return 1;
      return 0;
    });

    const backdrop = document.createElement("div");
    backdrop.className = "mtm-cmd-backdrop";
    backdrop.setAttribute("data-mtm-new-chat-palette", "true");

    const modal = document.createElement("div");
    modal.className = "mtm-cmd-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", t("Новый чат в…", "New chat in…"));

    const header = document.createElement("div");
    header.className = "mtm-cmd-header";

    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "mtm-cmd-back-btn";
    backBtn.setAttribute("aria-label", t("Назад к поиску", "Back to search"));
    backBtn.innerHTML = ARROW_LEFT_SVG;

    const input = document.createElement("input");
    input.type = "text";
    input.className = "mtm-cmd-input";
    input.placeholder = t("Поиск или путь к папке…", "Search or type a folder path…");
    input.autocomplete = "off";
    input.spellcheck = false;

    const addPathBtn = document.createElement("button");
    addPathBtn.type = "button";
    addPathBtn.className = "mtm-cmd-add-btn";
    addPathBtn.hidden = true;
    const addPathShortcutLabel = `${MOD_LABEL}Enter`;
    const addPathTooltip = t(
      `Добавить текущий путь как проект и открыть чат (${addPathShortcutLabel})`,
      `Add current path as project and open chat (${addPathShortcutLabel})`
    );
    addPathBtn.title = addPathTooltip;
    addPathBtn.setAttribute("aria-label", addPathTooltip);
    addPathBtn.innerHTML = `<span>${t("Добавить", "Add")}</span><kbd>${addPathShortcutLabel}</kbd>`;

    header.appendChild(backBtn);
    header.appendChild(input);
    header.appendChild(addPathBtn);

    const body = document.createElement("div");
    body.className = "mtm-cmd-body";

    const sectionTitle = document.createElement("div");
    sectionTitle.className = "mtm-cmd-section-title";
    body.appendChild(sectionTitle);

    const listEl = document.createElement("div");
    listEl.className = "mtm-cmd-list";
    listEl.setAttribute("role", "listbox");
    body.appendChild(listEl);

    const footer = document.createElement("div");
    footer.className = "mtm-cmd-footer";

    modal.appendChild(header);
    modal.appendChild(body);
    modal.appendChild(footer);
    backdrop.appendChild(modal);

    let mode = "projects"; // "projects" | "path"
    let activeIdx = 0;
    let currentActions = []; // { el, shortcutNum?, run?(), stepIn?() }
    let pathListing = null;
    let pathListingInput = null;
    let pathPendingInput = null;
    let pathPendingPromise = null;
    let pathSubmitting = false;
    let pathReqSeq = 0;

    function openInProjectAndClose(worktree) {
      closeNewChatPalette();
      bridge?.openNewChatInProject?.(worktree);
    }

    function openNoProjectAndClose() {
      closeNewChatPalette();
      bridge?.openNewChatNoProject?.();
    }

    function updateHighlight() {
      currentActions.forEach((item, idx) => {
        const focused = idx === activeIdx;
        item.el.classList.toggle("mtm-cmd-item-active", focused);
        item.el.setAttribute("aria-selected", focused ? "true" : "false");
      });
      if (activeIdx >= 0 && currentActions[activeIdx]) {
        currentActions[activeIdx].el.scrollIntoView?.({ block: "nearest" });
      }
    }

    function renderFooter() {
      footer.replaceChildren();
      const hints = document.createElement("div");
      hints.className = "mtm-cmd-hints";

      if (mode === "path") {
        hints.innerHTML = `
          <span class="mtm-cmd-hint"><kbd>↑</kbd><kbd>↓</kbd> ${t("Навигация", "Navigate")}</span>
          <span class="mtm-cmd-hint"><kbd>Enter</kbd> ${t("Открыть папку", "Open folder")}</span>
          <span class="mtm-cmd-hint"><kbd>Backspace</kbd> ${t("Назад", "Back")}</span>
          <span class="mtm-cmd-hint"><kbd>Esc</kbd> ${t("Закрыть", "Close")}</span>
        `;
        footer.appendChild(hints);

        const explorerBtn = document.createElement("button");
        explorerBtn.type = "button";
        explorerBtn.className = "mtm-cmd-footer-action";
        explorerBtn.textContent = t("Открыть в Проводнике", "Open in Explorer");
        explorerBtn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const dir = pathListing?.exactIsDir
            ? pathListing.resolvedPath
            : pathListing?.listDirResolved || pathListing?.directory || input.value;
          void api?.openPathInExplorer?.(dir).catch(() => {});
        });
        footer.appendChild(explorerBtn);
      } else {
        hints.innerHTML = `
          <span class="mtm-cmd-hint"><kbd>↑</kbd><kbd>↓</kbd> ${t("Навигация", "Navigate")}</span>
          <span class="mtm-cmd-hint"><kbd>Enter</kbd> ${t("Выбрать", "Select")}</span>
          <span class="mtm-cmd-hint"><kbd>Backspace</kbd> ${t("Назад", "Back")}</span>
          <span class="mtm-cmd-hint"><kbd>Esc</kbd> ${t("Закрыть", "Close")}</span>
        `;
        footer.appendChild(hints);

        const browseBtn = document.createElement("button");
        browseBtn.type = "button";
        browseBtn.className = "mtm-cmd-footer-action";
        browseBtn.textContent = t("Выбрать папку…", "Choose folder…");
        browseBtn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          closeNewChatPalette();
          bridge?.openProject?.();
        });
        footer.appendChild(browseBtn);
      }
    }

    function renderProjectsMode() {
      mode = "projects";
      addPathBtn.hidden = true;
      sectionTitle.textContent = t("Проекты", "Projects");
      listEl.replaceChildren();
      currentActions = [];

      const q = input.value.trim().toLowerCase();
      const rows = [];

      // Build ordered entries: [Current project (if any), No project, other projects...]
      let projShortcutIndex = 1;
      const pushProject = (proj, isCurrent) => {
        if (q && !proj.name.toLowerCase().includes(q) && !proj.worktree.toLowerCase().includes(q)) return;
        const shortcutNum = projShortcutIndex <= 9 ? projShortcutIndex : null;
        projShortcutIndex += 1;
        rows.push({
          kind: "project",
          project: proj,
          isCurrent,
          shortcutNum,
          shortcutText: shortcutNum ? `${MOD_LABEL}${shortcutNum}` : ""
        });
      };

      const firstCurrent =
        currentWorktree && orderedProjects.length > 0 && normalizePathCompare(orderedProjects[0].worktree) === normalizePathCompare(currentWorktree)
          ? orderedProjects[0]
          : null;

      if (firstCurrent) {
        pushProject(firstCurrent, true);
      }

      const noProjLabel = t("Без проекта", "No project");
      if (!q || noProjLabel.toLowerCase().includes(q) || "no project".includes(q) || "home".includes(q)) {
        rows.push({
          kind: "none",
          label: noProjLabel,
          shortcutText: `${MOD_LABEL}Alt+N`
        });
      }

      for (const proj of orderedProjects) {
        if (firstCurrent && proj === firstCurrent) continue;
        pushProject(proj, false);
      }

      for (const row of rows) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "mtm-cmd-item";
        el.setAttribute("role", "option");

        const iconWrap = document.createElement("span");
        iconWrap.className = "mtm-cmd-item-icon";
        iconWrap.appendChild(row.kind === "project" ? createProjectIconEl(row.project, 20) : createProjectIconEl(null, 18));

        const main = document.createElement("span");
        main.className = "mtm-cmd-item-main";
        const titleEl = document.createElement("span");
        titleEl.className = "mtm-cmd-item-title";
        titleEl.textContent = row.kind === "project" ? row.project.name : row.label;
        main.appendChild(titleEl);

        if (row.kind === "project") {
          const sub = document.createElement("span");
          sub.className = "mtm-cmd-item-sub";
          const parts = [];
          if (row.isCurrent) parts.push(t("Текущий", "Current"));
          parts.push(t("Локально", "Local"));
          parts.push(row.project.worktree);
          sub.textContent = parts.join(" · ");
          main.appendChild(sub);
        }

        el.appendChild(iconWrap);
        el.appendChild(main);

        if (row.shortcutText) {
          const kbd = document.createElement("span");
          kbd.className = "mtm-cmd-item-shortcut";
          kbd.textContent = row.shortcutText;
          el.appendChild(kbd);
        }

        const run = () => {
          if (row.kind === "project") openInProjectAndClose(row.project.worktree);
          else openNoProjectAndClose();
        };

        const idx = currentActions.length;
        el.addEventListener("mouseenter", () => {
          activeIdx = idx;
          updateHighlight();
        });
        el.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          run();
        });
        if (row.kind === "project") {
          el.addEventListener("contextmenu", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            openProjectContextMenu(row.project, {
              x: ev.clientX,
              y: ev.clientY,
              onBeforeAction: closeNewChatPalette
            });
          });
        }

        listEl.appendChild(el);
        currentActions.push({ el, shortcutNum: row.shortcutNum || null, run });
      }

      if (currentActions.length === 0) {
        const empty = document.createElement("div");
        empty.className = "mtm-cmd-empty";
        empty.textContent = t(
          "Совпадений нет. Введите путь к папке (например, C:\\…), чтобы открыть её как проект.",
          "No matching projects. Type a folder path (e.g. C:\\… or ~/…) to open it as a project."
        );
        listEl.appendChild(empty);
      }

      activeIdx = currentActions.length > 0 ? 0 : -1;
      updateHighlight();
      renderFooter();
    }

    function renderPathListing(listing, sourceInput = input.value) {
      pathListing = listing;
      pathListingInput = sourceInput;
      mode = "path";
      sectionTitle.textContent = t("Папки", "Folders");
      addPathBtn.hidden = !(listing?.exactIsDir && listing.resolvedPath);
      listEl.replaceChildren();
      currentActions = [];

      if (listing?.parent) {
        const upEl = document.createElement("button");
        upEl.type = "button";
        upEl.className = "mtm-cmd-item mtm-cmd-item-compact";
        upEl.setAttribute("role", "option");
        upEl.innerHTML = `<span class="mtm-cmd-item-icon mtm-cmd-folder-icon">${PARENT_UP_SVG}</span><span class="mtm-cmd-item-main"><span class="mtm-cmd-item-title">..</span></span>`;
        const goUp = () => {
          input.value = listing.parent;
          void refreshInputMode();
          input.focus();
        };
        const idx = currentActions.length;
        upEl.addEventListener("mouseenter", () => {
          activeIdx = idx;
          updateHighlight();
        });
        upEl.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          goUp();
        });
        listEl.appendChild(upEl);
        currentActions.push({ el: upEl, isParent: true, stepIn: goUp });
      }

      const entries = listing?.entries || [];
      for (const entry of entries) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "mtm-cmd-item mtm-cmd-item-compact";
        el.setAttribute("role", "option");

        const iconWrap = document.createElement("span");
        iconWrap.className = "mtm-cmd-item-icon mtm-cmd-folder-icon";
        if (entry.isGitRepo) iconWrap.classList.add("mtm-cmd-folder-git");
        iconWrap.innerHTML = FOLDER_SVG;

        const main = document.createElement("span");
        main.className = "mtm-cmd-item-main";
        const titleEl = document.createElement("span");
        titleEl.className = "mtm-cmd-item-title";
        titleEl.textContent = entry.name;
        main.appendChild(titleEl);

        const openSubBtn = document.createElement("span");
        openSubBtn.className = "mtm-cmd-folder-open-pill";
        openSubBtn.textContent = t("Открыть", "Open");
        openSubBtn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          openInProjectAndClose(entry.path);
        });

        el.appendChild(iconWrap);
        el.appendChild(main);
        el.appendChild(openSubBtn);

        const stepIn = () => {
          input.value = childPathOf(input.value, entry.name);
          void refreshInputMode();
          input.focus();
        };

        const idx = currentActions.length;
        el.addEventListener("mouseenter", () => {
          activeIdx = idx;
          updateHighlight();
        });
        el.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          stepIn();
        });

        listEl.appendChild(el);
        currentActions.push({
          el,
          entry,
          stepIn
        });
      }

      if (currentActions.length === 0) {
        const empty = document.createElement("div");
        empty.className = "mtm-cmd-empty";
        empty.textContent = listing?.ok
          ? t("В этой папке нет подпапок", "No subfolders in this directory")
          : t("Папка не найдена", "Folder not found");
        listEl.appendChild(empty);
      }

      // Default highlight: first matching subfolder if present (skipping ".."), else 0
      const firstFolderIdx = currentActions.findIndex((a) => !a.isParent);
      activeIdx = firstFolderIdx >= 0 ? firstFolderIdx : currentActions.length > 0 ? 0 : -1;
      updateHighlight();
      renderFooter();
    }

    async function refreshInputMode() {
      const val = input.value;
      if (!looksLikeFilesystemPath(val)) {
        pathReqSeq += 1;
        pathListing = null;
        pathListingInput = null;
        pathPendingInput = null;
        pathPendingPromise = null;
        renderProjectsMode();
        return;
      }

      mode = "path";
      const seq = ++pathReqSeq;
      pathPendingInput = val;
      const req = Promise.resolve(api?.browsePath?.(val)).catch(() => null);
      pathPendingPromise = req;
      const res = await req;
      if (pathPendingPromise === req) {
        pathPendingPromise = null;
        pathPendingInput = null;
      }
      if (seq !== pathReqSeq || !paletteEl) return;
      renderPathListing(res || { ok: false, entries: [] }, val);
    }

    async function submitCurrentPathAsProject() {
      if (pathSubmitting || !paletteEl) return;
      const rawVal = input.value;
      if (!looksLikeFilesystemPath(rawVal)) return;

      let listing = pathListingInput === rawVal ? pathListing : null;
      if (!listing) {
        pathSubmitting = true;
        try {
          listing =
            pathPendingPromise && pathPendingInput === rawVal
              ? await pathPendingPromise
              : await Promise.resolve(api?.browsePath?.(rawVal)).catch(() => null);
        } finally {
          pathSubmitting = false;
        }
        if (!paletteEl || input.value !== rawVal) return;
      }

      if (listing?.exactIsDir && listing.resolvedPath) {
        const targetPath = /^[a-z]:(?=[\\/]|$)/.test(listing.resolvedPath)
          ? `${listing.resolvedPath[0].toUpperCase()}${listing.resolvedPath.slice(1)}`
          : listing.resolvedPath;
        openInProjectAndClose(targetPath);
      }
    }

    function returnToGlobalSearch() {
      closeNewChatPalette();
      bridge?.openGlobalSearch?.();
    }

    backBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (mode === "path") {
        input.value = "";
        void refreshInputMode();
        input.focus();
      } else {
        returnToGlobalSearch();
      }
    });

    addPathBtn.addEventListener("mousedown", (ev) => {
      ev.preventDefault();
    });

    addPathBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      void submitCurrentPathAsProject();
    });

    input.addEventListener("input", () => {
      void refreshInputMode();
    });

    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && (ev.isComposing || ev.keyCode === 229)) {
        return;
      }

      const mod = IS_MAC ? ev.metaKey : ev.ctrlKey;

      // Quick shortcuts while palette is open
      if (mod && !ev.shiftKey && !ev.altKey && ev.code >= "Digit1" && ev.code <= "Digit9") {
        const digit = Number(ev.code.slice(5));
        const match = currentActions.find((a) => a.shortcutNum === digit);
        if (match) {
          ev.preventDefault();
          ev.stopPropagation();
          match.run();
          return;
        }
      }
      if (mod && ev.altKey && !ev.shiftKey && ev.code === "KeyN") {
        ev.preventDefault();
        ev.stopPropagation();
        openNoProjectAndClose();
        return;
      }
      if (mod && ev.shiftKey && !ev.altKey && ev.code === "KeyN") {
        ev.preventDefault();
        ev.stopPropagation();
        closeNewChatPalette();
        bridge?.openNewChatInCurrentProject?.();
        return;
      }

      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        if (currentActions.length > 0) {
          activeIdx = (activeIdx + 1) % currentActions.length;
          updateHighlight();
        }
        return;
      }
      if (ev.key === "ArrowUp") {
        ev.preventDefault();
        if (currentActions.length > 0) {
          activeIdx = activeIdx <= 0 ? currentActions.length - 1 : activeIdx - 1;
          updateHighlight();
        }
        return;
      }

      if (mode === "path") {
        const sel = activeIdx >= 0 ? currentActions[activeIdx] : null;
        const isListingFresh = pathListingInput === input.value;
        if (ev.key === "Tab" || (ev.key === "ArrowRight" && input.selectionStart === input.value.length && input.selectionEnd === input.value.length)) {
          if (isListingFresh && sel?.stepIn) {
            ev.preventDefault();
            sel.stepIn();
          }
          return;
        }
        if (
          ev.key === "Backspace" &&
          input.selectionStart === input.value.length &&
          input.selectionEnd === input.value.length &&
          hasTrailingPathSep(input.value) &&
          isListingFresh &&
          pathListing?.parent
        ) {
          ev.preventDefault();
          input.value = pathListing.parent;
          void refreshInputMode();
          return;
        }
        if (ev.key === "Enter") {
          if (mod && !ev.altKey && !ev.shiftKey) {
            ev.preventDefault();
            ev.stopPropagation();
            void submitCurrentPathAsProject();
            return;
          }
          if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.shiftKey) {
            ev.preventDefault();
            ev.stopPropagation();
            if (!isListingFresh) return;
            if (sel?.stepIn) {
              sel.stepIn();
              return;
            }
            const trimmed = input.value.trim();
            if (pathListing?.exactIsDir && trimmed && !hasTrailingPathSep(trimmed)) {
              input.value = `${trimmed}${pathSeparatorFor(trimmed)}`;
              void refreshInputMode();
            }
          }
          return;
        }
      } else {
        if (ev.key === "Backspace" && input.value === "") {
          ev.preventDefault();
          ev.stopPropagation();
          returnToGlobalSearch();
          return;
        }
        if (ev.key === "Enter") {
          ev.preventDefault();
          if (activeIdx >= 0 && currentActions[activeIdx]) {
            currentActions[activeIdx].run();
          }
          return;
        }
      }
    });

    backdrop.addEventListener("pointerdown", (ev) => {
      if (ev.target === backdrop) {
        closeNewChatPalette();
      }
    });

    document.body.appendChild(backdrop);
    paletteEl = backdrop;
    renderProjectsMode();
    requestAnimationFrame(() => input.focus());
    document.addEventListener("keydown", onPaletteGlobalKeyDown, true);
  }

  window.__multitoolModOpenNewChatPalette = openNewChatPalette;

  // ---- Sidebar Chat Hotkey Hints & Quick Switch (Ctrl+1..9, 0) ----

  let chatShortcutsHeld = false;
  let chatShortcutCheckQueued = false;
  const hintedShortcutEls = new Set();

  function clearChatShortcutHints() {
    for (const el of hintedShortcutEls) {
      el.removeAttribute("data-mtm-chat-shortcut");
    }
    hintedShortcutEls.clear();
  }

  function syncChatShortcutHints(eventTarget = null) {
    if (
      !enabled ||
      !chatShortcutsHeld ||
      !isNormalSidebarShortcutContext({
        target: eventTarget,
        activeElement: document.activeElement,
        paletteEl,
        popoverEl
      })
    ) {
      clearChatShortcutHints();
      return [];
    }

    const targets = collectVisibleSidebarChatCards(getInboxBridge);
    if (targets.length === 0) {
      clearChatShortcutHints();
      return [];
    }

    const nextEls = new Set();
    targets.forEach((item, index) => {
      const label = formatChatShortcutLabel(index);
      nextEls.add(item.el);
      if (item.el.getAttribute("data-mtm-chat-shortcut") !== label) {
        item.el.setAttribute("data-mtm-chat-shortcut", label);
      }
      hintedShortcutEls.add(item.el);
    });

    for (const el of [...hintedShortcutEls]) {
      if (!nextEls.has(el)) {
        el.removeAttribute("data-mtm-chat-shortcut");
        hintedShortcutEls.delete(el);
      }
    }

    return targets;
  }

  function scheduleChatShortcutContextCheck() {
    if (chatShortcutCheckQueued) return;
    chatShortcutCheckQueued = true;
    queueMicrotask(() => {
      chatShortcutCheckQueued = false;
      if (chatShortcutsHeld) {
        syncChatShortcutHints();
      }
    });
  }

  function onGlobalNewChatKeyDown(ev) {
    if (!enabled) return;
    const mod = IS_MAC ? ev.metaKey : ev.ctrlKey;
    if (!mod || ev.code !== "KeyN") return;

    // Ctrl+Alt+N -> New chat without project
    if (ev.altKey && !ev.shiftKey) {
      ev.preventDefault();
      ev.stopPropagation();
      closeNewChatPalette();
      closeFilterPopover();
      clearChatShortcutHints();
      getInboxBridge()?.openNewChatNoProject?.();
      return;
    }

    // Ctrl+Shift+N -> New chat in current project
    if (ev.shiftKey && !ev.altKey) {
      ev.preventDefault();
      ev.stopPropagation();
      closeNewChatPalette();
      closeFilterPopover();
      clearChatShortcutHints();
      getInboxBridge()?.openNewChatInCurrentProject?.();
      return;
    }

    // Ctrl+N -> Open New Chat Command Palette
    if (!ev.shiftKey && !ev.altKey) {
      ev.preventDefault();
      ev.stopPropagation();
      openNewChatPalette();
    }
  }

  function onChatShortcutModKeyDown(ev) {
    if (!enabled) {
      if (chatShortcutsHeld || hintedShortcutEls.size > 0) {
        chatShortcutsHeld = false;
        clearChatShortcutHints();
      }
      return;
    }

    if (!isPureChatShortcutMod(ev)) {
      if (chatShortcutsHeld || hintedShortcutEls.size > 0) {
        chatShortcutsHeld = false;
        clearChatShortcutHints();
      }
      return;
    }

    if (isChatShortcutModKey(ev.code) || parseChatShortcutDigit(ev.code) >= 0) {
      if (
        !isNormalSidebarShortcutContext({
          target: ev.target,
          activeElement: document.activeElement,
          paletteEl,
          popoverEl
        })
      ) {
        chatShortcutsHeld = false;
        clearChatShortcutHints();
        return;
      }
      chatShortcutsHeld = true;
      syncChatShortcutHints(ev.target);
      return;
    }

    if (chatShortcutsHeld) {
      scheduleChatShortcutContextCheck();
    }
  }

  function onChatShortcutModKeyUp(ev) {
    if (!chatShortcutsHeld && hintedShortcutEls.size === 0) return;
    if (isChatShortcutModKey(ev.code) || !isPureChatShortcutMod(ev)) {
      chatShortcutsHeld = false;
      clearChatShortcutHints();
    }
  }

  function onChatShortcutActionKeyDown(ev) {
    if (!enabled || ev.defaultPrevented || ev.repeat) return;
    if (!isPureChatShortcutMod(ev)) return;
    const index = parseChatShortcutDigit(ev.code);
    if (index < 0) return;
    if (
      !isNormalSidebarShortcutContext({
        target: ev.target,
        activeElement: document.activeElement,
        paletteEl,
        popoverEl
      })
    ) {
      return;
    }

    const targets = collectVisibleSidebarChatCards(getInboxBridge);
    const target = targets[index];
    if (!target) return;

    ev.preventDefault();
    ev.stopPropagation();
    target.navigate();
    if (chatShortcutsHeld) {
      requestAnimationFrame(() => {
        if (chatShortcutsHeld) syncChatShortcutHints();
      });
    }
  }

  function onChatShortcutCancel() {
    chatShortcutsHeld = false;
    clearChatShortcutHints();
  }

  function onChatShortcutVisibilityChange() {
    if (document.hidden) onChatShortcutCancel();
  }

  function onChatShortcutFocusIn(ev) {
    if (!chatShortcutsHeld) return;
    if (
      !isNormalSidebarShortcutContext({
        target: ev.target,
        activeElement: document.activeElement,
        paletteEl,
        popoverEl
      })
    ) {
      chatShortcutsHeld = false;
      clearChatShortcutHints();
    }
  }

  function onChatShortcutScroll(ev) {
    if (!chatShortcutsHeld) return;
    if (!ev.target?.closest?.('[data-component="sidebar"]')) return;
    syncChatShortcutHints();
  }

  // Global keyboard shortcuts (layout-independent via `ev.code`, works on RU & EN layouts)
  window.addEventListener("keydown", onGlobalNewChatKeyDown, true);
  window.addEventListener("keydown", onChatShortcutModKeyDown, true);
  window.addEventListener("keyup", onChatShortcutModKeyUp, true);
  document.addEventListener("keydown", onChatShortcutActionKeyDown, false);
  window.addEventListener("blur", onChatShortcutCancel);
  document.addEventListener("visibilitychange", onChatShortcutVisibilityChange);
  document.addEventListener("focusin", onChatShortcutFocusIn, true);
  document.addEventListener("scroll", onChatShortcutScroll, true);

  // ---- Sidebar Top Action Bar ----

  function findSidebarTopSections() {
    const results = [];
    for (const searchBtn of document.querySelectorAll(
      '[data-component="sidebar"] button[data-telemetry-owner="command:file.open"]'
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
      filterBtn.addEventListener("contextmenu", (ev) => {
        if (!selectedFilter || selectedFilter === "__none__") return;
        const list = getInboxBridge()?.getProjects?.() || [];
        const matched = list.find((p) => p.worktree === selectedFilter);
        if (!matched) return;
        ev.preventDefault();
        ev.stopPropagation();
        openProjectContextMenu(matched, {
          x: ev.clientX,
          y: ev.clientY,
          onBeforeAction: closeFilterPopover
        });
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
            ? `${activeProject.worktree}|${activeProject.name}|${activeProject.icon?.url || ""}|${getProjectIconRevision(activeProject.worktree)}`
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

  // ---- Saved Unsent New-Chat Drafts Section (Top of Sidebar) ----

  function createNativeDraftDeleteButton(label, onDelete) {
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.setAttribute("data-component", "button");
    delBtn.setAttribute("data-variant", "ghost");
    delBtn.setAttribute("data-size", "icon-compact");
    delBtn.setAttribute("data-mtm-draft-delete", "true");
    delBtn.setAttribute("aria-label", label);
    delBtn.innerHTML = `<span data-component="icon" data-size="small">${CLOSE_X_SVG}</span>`;
    bindTooltip(delBtn, { preferAbove: true });
    delBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      hideTooltip(true);
      onDelete(delBtn);
    });
    return delBtn;
  }

  function draftMatchesFilter(project) {
    if (!selectedFilter) return true;
    if (selectedFilter === "__none__") return !project;
    return Boolean(project && normalizePathCompare(project.worktree) === normalizePathCompare(selectedFilter));
  }

  function ensureSidebarDraftsSection() {
    const scrolls = document.querySelectorAll('[data-component="sidebar"] [data-component="sidebar-scroll"]');
    if (!enabled) {
      for (const el of document.querySelectorAll("[data-mtm-inbox-drafts]")) el.remove();
      return;
    }

    const bridge = getInboxBridge();
    const draftsBridge = getDraftsBridge();
    const allDrafts = draftsBridge?.listDrafts?.() || [];
    const pendingHomeDir = bridge?.getPendingHomeDir?.() || null;
    const curRoute = getCurrentRoute();
    const noProjLabel = t("Без проекта", "No project");
    const deleteDraftLabel = t("Удалить черновик", "Delete draft");

    // Only parked unsent new-chat drafts (`sessionId === null` && `parked !== false`)
    // appear in the dedicated top Drafts section: a fresh draft stays hidden while the
    // user is actively composing in it and appears once they leave for another chat.
    const unsentDrafts = [];
    for (const d of allDrafts) {
      if (d.sessionId) continue;
      if (d.parked === false) continue;
      const isHomeDraft = Boolean(d.isHomeDraft || d.dirSlug === "__mtm_home__");
      const decodedDir = isHomeDraft ? null : decodeBase64UrlSafe(d.dirSlug);
      const project = decodedDir ? bridge?.getProjectForDirectory?.(decodedDir) || null : null;
      if (!draftMatchesFilter(project)) continue;

      const isPendingHome =
        isHomeDraft ||
        (!project &&
          Boolean(
            (pendingHomeDir && decodedDir && normalizePathCompare(decodedDir) === normalizePathCompare(pendingHomeDir)) ||
              !decodedDir
          ));
      const draftQuery = d.draftId ? `?draft=${encodeURIComponent(d.draftId)}` : "";
      const targetRoute = isPendingHome ? `/${draftQuery}` : `/${d.dirSlug}/session${draftQuery}`;
      const isActive = d.draftId
        ? curRoute === targetRoute
        : targetRoute === "/"
          ? curRoute === "/"
          : curRoute === targetRoute || (curRoute.startsWith(`${targetRoute}?`) && !/[?&]draft=/.test(curRoute));

      unsentDrafts.push({
        ...d,
        decodedDir,
        project,
        targetRoute,
        isActive
      });
    }

    for (const scroll of scrolls) {
      const topBarInScroll = scroll.querySelector('[data-mtm-inbox-bar="true"]');
      const hasTopBar = Boolean(topBarInScroll || scroll.parentElement?.querySelector('[data-mtm-inbox-bar="true"]'));
      let section = scroll.querySelector("[data-mtm-inbox-drafts]");

      if (!hasTopBar || unsentDrafts.length === 0) {
        if (section) section.remove();
        continue;
      }

      if (!section) {
        section = document.createElement("div");
        section.className = "mtm-inbox-drafts-section";
        section.setAttribute("data-mtm-inbox-drafts", "true");
        scroll.insertBefore(section, topBarInScroll ? topBarInScroll.nextSibling : scroll.firstChild);
      } else if (topBarInScroll ? section.previousElementSibling !== topBarInScroll : scroll.firstElementChild !== section) {
        scroll.insertBefore(section, topBarInScroll ? topBarInScroll.nextSibling : scroll.firstChild);
      }

      const sig = unsentDrafts
        .map(
          (d) =>
            `${d.dirSlug}|${d.draftId || ""}|${d.text}|${d.project?.worktree || ""}|${d.project?.worktree ? getProjectIconRevision(d.project.worktree) : ""}|${d.isActive ? 1 : 0}`
        )
        .join("\n");
      if (section.getAttribute("data-mtm-drafts-sig") === sig) continue;
      section.setAttribute("data-mtm-drafts-sig", sig);

      const cards = unsentDrafts.map((d) => {
        const card = document.createElement("div");
        card.className = "mtm-inbox-draft-card";
        card.setAttribute("role", "button");
        card.setAttribute("tabindex", "0");
        card.setAttribute("data-mtm-draft-route", d.targetRoute);
        if (d.isActive) card.setAttribute("data-active", "true");

        const topRow = document.createElement("div");
        topRow.className = "mtm-inbox-draft-top";

        const pencil = document.createElement("span");
        pencil.className = "mtm-draft-pencil-icon";
        pencil.innerHTML = DRAFT_PENCIL_SVG;

        const projIcon = createProjectIconEl(d.project, 13);
        const projName = document.createElement("span");
        projName.className = "mtm-inbox-project-name";
        projName.textContent = d.project ? d.project.name : noProjLabel;

        topRow.appendChild(pencil);
        topRow.appendChild(projIcon);
        topRow.appendChild(projName);

        const textRow = document.createElement("div");
        textRow.className = "mtm-inbox-draft-text";
        textRow.textContent = d.text;

        const actionsWrap = document.createElement("div");
        actionsWrap.className = "mtm-inbox-draft-actions";
        actionsWrap.setAttribute("data-mtm-row-actions", "true");
        const delBtn = createNativeDraftDeleteButton(deleteDraftLabel, () => {
          void draftsBridge?.clearDraft?.(d.dirSlug, d.rawSessionId ?? null);
        });
        actionsWrap.appendChild(delBtn);

        card.appendChild(topRow);
        card.appendChild(textRow);
        card.appendChild(actionsWrap);

        const openDraft = () => {
          bridge?.navigateToRoute?.(d.targetRoute);
        };
        card.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          openDraft();
        });
        card.addEventListener("keydown", (ev) => {
          if (ev.target === card && (ev.key === "Enter" || ev.key === " ")) {
            ev.preventDefault();
            openDraft();
          }
        });
        card.addEventListener("contextmenu", (ev) => {
          if (!d.project?.worktree && !d.decodedDir) return;
          ev.preventDefault();
          ev.stopPropagation();
          openDraftContextMenu(d, { x: ev.clientX, y: ev.clientY });
        });

        return card;
      });

      section.replaceChildren(...cards);
    }
  }

  // ---- Per-Chat Sidebar Project Line (above chat title) + Existing-Chat Draft Indicator ----

  function ensureSidebarProjectBadges() {
    const rows = document.querySelectorAll('[data-component="sidebar"] [data-session-id]');
    if (!enabled) {
      for (const row of rows) {
        row.removeAttribute("data-mtm-inbox-row");
        row.removeAttribute("data-mtm-has-draft");
        const link = row.querySelector('a[href*="/session/"]') || row.querySelector("a");
        link?.removeAttribute("data-mtm-inbox-link");
        row.querySelector("[data-mtm-inbox-project]")?.remove();
        row.querySelector('[data-mtm-draft-delete="true"]')?.remove();
      }
      return;
    }

    const bridge = getInboxBridge();
    const draftsBridge = getDraftsBridge();
    const noProjLabel = t("Без проекта", "No project");
    const deleteDraftLabel = t("Удалить черновик", "Delete draft");

    for (const row of rows) {
      const sessionId = row.getAttribute("data-session-id");
      if (!sessionId) continue;
      const link = row.querySelector('a[href*="/session/"]') || row.querySelector("a");
      if (!link) continue;

      const parsed = parseSessionHref(link.getAttribute("href"));
      const project = bridge?.getProjectForSession?.(sessionId, parsed?.directory || null) ?? null;
      const draft = draftsBridge?.getDraftForSession?.(sessionId) ?? null;

      if (row.getAttribute("data-mtm-inbox-row") !== "true") {
        row.setAttribute("data-mtm-inbox-row", "true");
      }
      if (link.getAttribute("data-mtm-inbox-link") !== "true") {
        link.setAttribute("data-mtm-inbox-link", "true");
      }
      if (draft) {
        if (row.getAttribute("data-mtm-has-draft") !== "true") {
          row.setAttribute("data-mtm-has-draft", "true");
        }
      } else if (row.hasAttribute("data-mtm-has-draft")) {
        row.removeAttribute("data-mtm-has-draft");
      }

      const key =
        (project
          ? `${project.worktree}|${project.name}|${project.icon?.url || ""}|${getProjectIconRevision(project.worktree)}`
          : `__none__|${noProjLabel}`) +
        `|draft:${draft ? "1" : "0"}`;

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
        const existingStatus = badge.querySelector("[data-mtm-sidebar-status]");
        badge.setAttribute("data-mtm-proj-key", key);
        const nodes = [];
        if (draft) {
          const pencil = document.createElement("span");
          pencil.className = "mtm-draft-pencil-icon";
          pencil.innerHTML = DRAFT_PENCIL_SVG;
          nodes.push(pencil);
        }
        nodes.push(createProjectIconEl(project, 13));
        const nameEl = document.createElement("span");
        nameEl.className = "mtm-inbox-project-name";
        nameEl.textContent = project ? project.name : noProjLabel;
        nodes.push(nameEl);
        if (existingStatus) nodes.push(existingStatus);

        badge.replaceChildren(...nodes);
        if (badge.hasAttribute("title")) badge.removeAttribute("title");
      }

      // Mount/remove the delete-draft button inside the row's native hover actions container
      // alongside the stock "..." (more options) and pin buttons, with matching native styles.
      const dotsBtn = row.querySelector('button[aria-haspopup="menu"]');
      const actionsRow = dotsBtn?.parentElement && dotsBtn.parentElement !== row ? dotsBtn.parentElement : null;
      const existingDelBtn = row.querySelector('[data-mtm-draft-delete="true"]');
      if (draft && actionsRow) {
        let delBtn = existingDelBtn;
        if (!delBtn) {
          delBtn = createNativeDraftDeleteButton(deleteDraftLabel, (btn) => {
            const dir = btn.getAttribute("data-mtm-draft-dir") || "";
            const sid = btn.getAttribute("data-mtm-draft-sid") || "";
            if (dir && sid) {
              void getDraftsBridge()?.clearDraft?.(dir, sid);
            }
          });
        }
        if (delBtn.getAttribute("aria-label") !== deleteDraftLabel) {
          delBtn.setAttribute("aria-label", deleteDraftLabel);
        }
        if (delBtn.getAttribute("data-mtm-draft-dir") !== draft.dirSlug) {
          delBtn.setAttribute("data-mtm-draft-dir", draft.dirSlug);
        }
        if (delBtn.getAttribute("data-mtm-draft-sid") !== sessionId) {
          delBtn.setAttribute("data-mtm-draft-sid", sessionId);
        }
        if (delBtn.parentElement !== actionsRow || actionsRow.firstElementChild !== delBtn) {
          actionsRow.insertBefore(delBtn, actionsRow.firstChild);
        }
      } else if (existingDelBtn) {
        existingDelBtn.remove();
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
    const noProjLabel = t("Без проекта", "No project");
    const project =
      parsed && bridge
        ? bridge.getProjectForSession?.(parsed.sessionId, parsed.directory) ||
          bridge.getProjectForDirectory?.(parsed.directory) ||
          null
        : null;

    for (const owner of owners) {
      const existing = owner.querySelector("[data-mtm-header-project]");
      const inSplitPane = Boolean(owner.closest('[data-component="split-pane"]'));
      const chrome = owner.querySelector("[data-titlebar-no-drag]");
      const titleEl = owner.querySelector('[data-slot="session-title-child"]');

      if (inSplitPane || !bridge || !parsed?.directory || !chrome || !titleEl) {
        if (existing) existing.remove();
        continue;
      }

      const worktree = project?.worktree;
      const filter = worktree ?? "__none__";
      const name = project?.name ?? noProjLabel;
      const key = `${filter}|${name}|${project?.icon?.url || ""}|${worktree ? getProjectIconRevision(worktree) : ""}`;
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
        badgeBtn.title = worktree ?? noProjLabel;
        badgeBtn.appendChild(createProjectIconEl(project, 15));
        const nameSpan = document.createElement("span");
        nameSpan.className = "mtm-header-project-name";
        nameSpan.textContent = name;
        badgeBtn.appendChild(nameSpan);
        const onBadgeClick = (ev) => {
          const isAuxClick = ev.type === "auxclick";
          if (isAuxClick && ev.button !== 1) return;
          ev.preventDefault();
          ev.stopPropagation();
          if (isAuxClick || (ev.button === 0 && ev.ctrlKey)) {
            const inbox = getInboxBridge();
            if (worktree) {
              inbox?.openNewChatInProject?.(worktree);
            } else {
              inbox?.openNewChatNoProject?.();
            }
            return;
          }
          setSelectedFilter(selectedFilter === filter ? null : filter);
        };
        badgeBtn.addEventListener("click", onBadgeClick);
        badgeBtn.addEventListener("mousedown", (ev) => {
          if (ev.button === 1) ev.preventDefault();
        });
        badgeBtn.addEventListener("auxclick", onBadgeClick);
        if (worktree) {
          badgeBtn.addEventListener("contextmenu", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            openProjectContextMenu(project, { x: ev.clientX, y: ev.clientY });
          });
        }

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
      closeNewChatPalette();
      closeContextMenu();
      chatShortcutsHeld = false;
      clearChatShortcutHints();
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

    ensureSidebarDraftsSection();
    ensureSidebarProjectBadges();
    ensureHeaderProjectBreadcrumb();
    if (enabled && chatShortcutsHeld) {
      syncChatShortcutHints();
    }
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

  const onRouterReady = () => {
    attachRouterListener();
    scheduleSync();
  };
  const onProjectsChanged = () => {
    validateSelectedFilter();
    scheduleSync();
  };
  const onDraftsChanged = () => {
    scheduleSync();
  };

  const onProjectIconsChanged = () => {
    scheduleSync();
  };

  window.addEventListener("mtm-router-ready", onRouterReady);
  window.addEventListener("mtm-inbox-projects-changed", onProjectsChanged);
  window.addEventListener("mtm-drafts-changed", onDraftsChanged);
  window.addEventListener("mtm-project-icons-changed", onProjectIconsChanged);

  let configUnsub = null;
  if (api) {
    api.getConfig?.()
      .then((cfg) => {
        setEnabled(cfg?.behavior?.sidebarInbox !== false);
        if (cfg?.behavior?.sidebarInbox !== false) {
          getInboxBridge()?.scanDrafts?.();
        }
      })
      .catch(() => {
      });

    configUnsub =
      api.onConfigChanged?.((next) => {
        setEnabled(next?.behavior?.sidebarInbox !== false);
      }) || null;
  }

  return () => {
    observer.disconnect?.();
    routerUnsub?.();
    routerUnsub = null;
    configUnsub?.();
    configUnsub = null;
    hideTooltip(true);
    closeFilterPopover();
    closeNewChatPalette();
    closeContextMenu();
    chatShortcutsHeld = false;
    clearChatShortcutHints();
    window.removeEventListener("keydown", onGlobalNewChatKeyDown, true);
    window.removeEventListener("keydown", onChatShortcutModKeyDown, true);
    window.removeEventListener("keyup", onChatShortcutModKeyUp, true);
    document.removeEventListener("keydown", onChatShortcutActionKeyDown, false);
    window.removeEventListener("blur", onChatShortcutCancel);
    document.removeEventListener("visibilitychange", onChatShortcutVisibilityChange);
    document.removeEventListener("focusin", onChatShortcutFocusIn, true);
    document.removeEventListener("scroll", onChatShortcutScroll, true);
    window.removeEventListener("mtm-router-ready", onRouterReady);
    window.removeEventListener("mtm-inbox-projects-changed", onProjectsChanged);
    window.removeEventListener("mtm-drafts-changed", onDraftsChanged);
    window.removeEventListener("mtm-project-icons-changed", onProjectIconsChanged);
    delete window.__multitoolModSidebarInboxInit;
  };
}
