/**
 * "Unified right panel" ("Объединённая правая панель") behavior mode:
 * - Syncs `behavior.unifiedRightPanel` config to `html[data-mtm-unified-right-panel="true"]`.
 * - Exposes reactive subscription helpers consumed by patched renderer chunks so switching
 *   between unified and separate right panels takes effect immediately without reload.
 * - Manages the `.mtm-right-panel-toggle-host` mount inside `.mtm-titlebar-slot` (immediately
 *   left of native Windows window controls) when unified titlebar is active and not in Split View.
 */

let enabled = true;
let initialized = false;
const enabledListeners = new Set();
const mountListeners = new Set();

let currentMount = null;
let mountHost = null;
let syncScheduled = false;

function notifyEnabled() {
  for (const fn of enabledListeners) {
    try {
      fn(enabled);
    } catch (err) {
      console.warn("[MultiToolMod] Unified right panel listener error:", err);
    }
  }
}

function notifyMount() {
  for (const fn of mountListeners) {
    try {
      fn(currentMount);
    } catch (err) {
      console.warn("[MultiToolMod] Unified right panel mount listener error:", err);
    }
  }
}

function cleanupEmptySlot(slot) {
  if (!slot || !slot.isConnected) return;
  if (slot.childElementCount === 0) {
    slot.remove();
  }
}

function teardownMountHost() {
  if (mountHost) {
    const parent = mountHost.parentElement;
    if (mountHost.isConnected) {
      mountHost.remove();
    }
    mountHost = null;
    if (parent?.classList?.contains("mtm-titlebar-slot")) {
      cleanupEmptySlot(parent);
    }
  }
}

function syncToggleMount() {
  syncScheduled = false;

  const strip = document.querySelector('[data-component="window-strip"]');
  const unifiedTitlebar = document.documentElement.getAttribute("data-mtm-unified-titlebar") === "true";
  const splitOpen = Boolean(document.querySelector('[data-component="split-pane"]'));
  const shouldUseTitlebar = Boolean(enabled && strip && unifiedTitlebar && !splitOpen);

  if (!shouldUseTitlebar) {
    const changed = currentMount !== null;
    currentMount = null;
    if (changed) notifyMount();
    teardownMountHost();
    return;
  }

  let slot = strip.querySelector(".mtm-titlebar-slot");
  if (!slot) {
    slot = document.createElement("div");
    slot.className = "mtm-titlebar-slot";
    slot.setAttribute("data-titlebar-no-drag", "");
    strip.appendChild(slot);
  }

  if (!mountHost || !mountHost.isConnected || mountHost.parentElement !== slot) {
    if (mountHost && mountHost.isConnected) {
      mountHost.remove();
    }
    mountHost = document.createElement("div");
    mountHost.className = "mtm-right-panel-toggle-host";
    mountHost.setAttribute("data-mtm-slot-item", "right-panel");
    mountHost.setAttribute("data-titlebar-no-drag", "");
    slot.appendChild(mountHost);
  }

  if (currentMount !== mountHost) {
    currentMount = mountHost;
    notifyMount();
  }
}

function scheduleSyncMount() {
  if (syncScheduled) return;
  syncScheduled = true;
  requestAnimationFrame(syncToggleMount);
}

function applyEnabled(next) {
  const val = next !== false;
  if (val) {
    document.documentElement.setAttribute("data-mtm-unified-right-panel", "true");
  } else {
    document.documentElement.removeAttribute("data-mtm-unified-right-panel");
  }
  const changed = enabled !== val;
  enabled = val;
  if (changed) {
    notifyEnabled();
  }
  syncToggleMount();
}

export function initUnifiedRightPanel() {
  if (initialized) return;
  initialized = true;

  applyEnabled(enabled);

  const rootObserver = new MutationObserver(() => scheduleSyncMount());
  rootObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-mtm-unified-titlebar", "data-mtm-mini-toolbars"]
  });

  const bodyObserver = new MutationObserver(() => scheduleSyncMount());
  if (document.body) {
    bodyObserver.observe(document.body, { childList: true, subtree: true });
  } else {
    document.addEventListener(
      "DOMContentLoaded",
      () => {
        if (document.body) {
          bodyObserver.observe(document.body, { childList: true, subtree: true });
        }
        scheduleSyncMount();
      },
      { once: true }
    );
  }

  const api = window.multitoolMod;
  if (!api) return;

  let configReceived = false;
  api.onConfigChanged?.((cfg) => {
    configReceived = true;
    applyEnabled(cfg?.behavior?.unifiedRightPanel !== false);
  });

  api.getConfig?.()
    .then((cfg) => {
      if (!configReceived) {
        applyEnabled(cfg?.behavior?.unifiedRightPanel !== false);
      }
    })
    .catch((err) => {
      console.warn("[MultiToolMod] Failed to load unified right panel config:", err);
    });
}

const BLOCKING_DIALOG_SELECTOR = [
  "dialog[open]",
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[aria-modal="true"]',
  '[data-component="dialog"]',
  '[data-component="lightbox"]'
].join(", ");

export function isUnifiedRightPanelToggleShortcut(event, isMac = false) {
  if (!event || event.repeat) return false;
  if (event.code !== "KeyB") return false;
  const mod = isMac ? Boolean(event.metaKey && !event.ctrlKey) : Boolean(event.ctrlKey && !event.metaKey);
  return mod && Boolean(event.altKey) && !event.shiftKey;
}

export function hasOpenBlockingDialog(doc = typeof document !== "undefined" ? document : null) {
  if (!doc || typeof doc.querySelectorAll !== "function") return false;
  for (const el of doc.querySelectorAll(BLOCKING_DIALOG_SELECTOR)) {
    if (!el || el.isConnected === false) continue;
    if (el.hidden || el.hasAttribute?.("hidden") || el.hasAttribute?.("data-closed")) continue;
    if (el.getAttribute?.("aria-hidden") === "true") continue;
    if (el.closest?.('[hidden], [aria-hidden="true"]')) continue;
    if (typeof getComputedStyle === "function") {
      try {
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
      } catch {
      }
    }
    return true;
  }
  return false;
}

export function isUnifiedRightPanelEnabled() {
  return enabled;
}

export function subscribeUnifiedRightPanelEnabled(listener) {
  initUnifiedRightPanel();
  enabledListeners.add(listener);
  try {
    listener(enabled);
  } catch (err) {
    console.warn("[MultiToolMod] Unified right panel listener error:", err);
  }
  return () => enabledListeners.delete(listener);
}

export function subscribeRightPanelToggleMount(listener) {
  initUnifiedRightPanel();
  syncToggleMount();
  mountListeners.add(listener);
  try {
    listener(currentMount);
  } catch (err) {
    console.warn("[MultiToolMod] Unified right panel mount listener error:", err);
  }
  return () => mountListeners.delete(listener);
}
