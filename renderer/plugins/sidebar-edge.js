const EDGE_WIDTH = 6;
const EXIT_HOLD_MS = 1000;
const REENTRY_GRACE_MS = 50;
const OPEN_SIDEBAR_MENU = [
  "[data-session-id][data-menu-open]",
  '[data-slot="dropdown-menu-trigger"][aria-expanded="true"]'
].join(", ");

export function mountSidebarEdge(nav, { opened, peek, holdMenu, clearPeek }) {
  const api = window.multitoolMod;
  const root = document.documentElement;
  const layout = nav.closest('[data-component="app-layout"]');
  const listeners = new AbortController();
  const { signal } = listeners;
  let enabled = !api?.getConfig;
  let configReceived = false;
  let atEdge = false;
  let holding = false;
  let showing = false;
  let timer;

  function updatePeek() {
    const active = atEdge || holding;
    if (active === showing) return;
    showing = active;
    peek(active);
  }

  function releaseAfter(delay) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      holding = false;
      updatePeek();
    }, delay);
  }

  function clear() {
    clearTimeout(timer);
    atEdge = false;
    holding = false;
    updatePeek();
  }

  function applyConfig(config) {
    configReceived = true;
    enabled = config?.behavior?.sidebarAutoPeek !== false;
    if (!enabled) clear();
  }

  const unsubscribe = api?.onConfigChanged?.(applyConfig);
  api?.getConfig?.().catch((err) => {
    console.warn("[MultiToolMod] Failed to load sidebar behavior:", err);
  }).then((config) => {
    if (!configReceived && !signal.aborted) applyConfig(config);
  });

  function withinSidebarHeight(y) {
    const { top, bottom } = nav.getBoundingClientRect();
    const header = layout?.querySelector('[data-component="window-strip"], [data-component="window-controls"]');
    const headerBottom = header?.getBoundingClientRect().bottom ?? top;
    return y >= Math.max(top, headerBottom) && y < Math.min(bottom, root.clientHeight);
  }

  function onPointerMove(event) {
    if (!enabled || event.pointerType !== "mouse" || opened() || !document.hasFocus()) return;
    const { clientX: x, clientY: y, buttons } = event;
    atEdge = buttons === 0 && x >= 0 && x < EDGE_WIDTH && withinSidebarHeight(y);
    updatePeek();
  }

  function onPointerLeave(event) {
    if (!enabled || event.pointerType !== "mouse" || opened()) return;
    atEdge = false;
    if (event.buttons === 0 && document.hasFocus() && event.clientX <= 0 && withinSidebarHeight(event.clientY)) {
      holding = true;
      releaseAfter(EXIT_HOLD_MS);
    }
    updatePeek();
  }

  function onPointerEnter(event) {
    if (event.pointerType === "mouse" && holding) releaseAfter(REENTRY_GRACE_MS);
  }

  function onBlur() {
    clear();
    clearPeek();
  }

  const menuObserver = new MutationObserver(() => {
    holdMenu(Boolean(nav.querySelector(OPEN_SIDEBAR_MENU)));
  });
  menuObserver.observe(nav, {
    subtree: true,
    childList: true,
    attributeFilter: ["data-menu-open", "aria-expanded"]
  });

  document.addEventListener("pointermove", onPointerMove, { capture: true, passive: true, signal });
  root.addEventListener("pointerleave", onPointerLeave, { signal });
  root.addEventListener("pointerenter", onPointerEnter, { signal });
  window.addEventListener("blur", onBlur, { signal });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) onBlur();
  }, { signal });

  return {
    clear,
    dispose() {
      unsubscribe?.();
      menuObserver.disconnect();
      listeners.abort();
      clear();
    }
  };
}
