/**
 * "Unified window titlebar" appearance mode:
 * - Moves the chat title and right-side header buttons (Files/Browser panel
 *   toggles, partner/Telegram badges, meeting actions) into the desktop window
 *   titlebar strip.
 * - Removes the rounded top-left corner and paints the client-side section of
 *   the window titlebar with the same background as the main client area.
 * - Preserves SolidJS reactivity, portals (`chatMount`), window dragging,
 *   docked right side panel tabs, and Split View compatibility.
 */

export function initUnifiedTitlebar() {
  if (window.__multitoolModUnifiedTitlebarInit) return;
  window.__multitoolModUnifiedTitlebarInit = true;

  const api = window.multitoolMod;
  let enabled = true;
  let scheduled = false;

  let unifiedBar = null;
  let unifiedContent = null;
  let unifiedSpacer = null;

  let originalHeader = null;
  let movedLeftCol = null;
  let movedCenterCol = null;
  let movedRightCol = null;

  let observedWindowArea = null;
  let observedMainShell = null;
  let observedResizeTargets = new Set();

  const areaObserver = new MutationObserver(() => syncGeometry());
  const shellObserver = new MutationObserver(() => syncGeometry());
  const resizeObserver =
    typeof ResizeObserver === "function" ? new ResizeObserver(() => syncGeometry()) : null;

  function setObservedTarget(observer, current, next, options) {
    if (current === next) return next;
    observer.disconnect();
    if (next) observer.observe(next, options);
    return next;
  }

  function syncResizeTargets(targets) {
    if (!resizeObserver) return;
    const nextSet = new Set(targets.filter(Boolean));
    for (const el of observedResizeTargets) {
      if (!nextSet.has(el)) resizeObserver.unobserve(el);
    }
    for (const el of nextSet) {
      if (!observedResizeTargets.has(el)) resizeObserver.observe(el);
    }
    observedResizeTargets = nextSet;
  }

  function findDomParts() {
    const strip = document.querySelector('[data-component="window-strip"]');
    if (!strip) return null;

    const mainShell = document.querySelector("[data-split-main]");
    const header = mainShell?.querySelector(":scope > header") || null;
    const windowArea = document.querySelector('[data-slot="window-area"]');
    const splitOpen = Boolean(document.querySelector('[data-component="split-pane"]'));
    const brandBlock = strip.firstElementChild?.firstElementChild || null;
    const controls = strip.querySelector('[data-component="window-controls"]');
    const titlebarSlot = strip.querySelector(".mtm-titlebar-slot");

    return {
      strip,
      mainShell,
      header,
      windowArea,
      splitOpen,
      brandBlock,
      controls,
      titlebarSlot
    };
  }

  function locateHeaderColumns(header) {
    if (!header) return null;

    const findCol = (selector) => {
      const target = header.querySelector(selector);
      let node = target;
      while (node && node.parentElement && node.parentElement !== header) {
        node = node.parentElement;
      }
      return node && node.parentElement === header ? node : null;
    };

    const leftCol = findCol("#opencode-titlebar-left");
    const centerCol = findCol("#opencode-titlebar-session");
    const rightCol = findCol("#opencode-titlebar-right");
    if (!centerCol || !rightCol) return null;

    return { leftCol, centerCol, rightCol };
  }

  function restoreMovedColumns() {
    const header = originalHeader && originalHeader.isConnected ? originalHeader : null;
    const cols = [movedLeftCol, movedCenterCol, movedRightCol];

    for (const col of cols) {
      if (!col) continue;
      col.removeAttribute("data-mtm-unified-part");
      if (header && col.parentElement !== header) {
        header.appendChild(col);
      }
    }

    if (originalHeader) {
      originalHeader.removeAttribute("data-mtm-unified-collapsed");
      originalHeader.removeAttribute("data-mtm-side-panel-docked");
    }

    originalHeader = null;
    movedLeftCol = null;
    movedCenterCol = null;
    movedRightCol = null;
  }

  function clearSidePanelState() {
    for (const el of document.querySelectorAll("[data-mtm-side-panel-docked]")) {
      el.removeAttribute("data-mtm-side-panel-docked");
    }
    for (const el of document.querySelectorAll("[data-mtm-unified-collapsed]")) {
      el.removeAttribute("data-mtm-unified-collapsed");
    }
  }

  function teardownAll() {
    restoreMovedColumns();
    clearSidePanelState();

    if (unifiedBar) {
      unifiedBar.remove();
      unifiedBar = null;
      unifiedContent = null;
      unifiedSpacer = null;
    }

    for (const el of document.querySelectorAll('[data-mtm-unified-brand="true"]')) {
      el.removeAttribute("data-mtm-unified-brand");
    }

    observedWindowArea = setObservedTarget(areaObserver, observedWindowArea, null);
    observedMainShell = setObservedTarget(shellObserver, observedMainShell, null);
    syncResizeTargets([]);
  }

  function ensureUnifiedBar(strip) {
    if (unifiedBar && unifiedBar.isConnected && unifiedBar.parentElement === strip) {
      return unifiedBar;
    }

    if (unifiedBar && unifiedBar.isConnected) {
      unifiedBar.remove();
    }

    unifiedBar = document.createElement("div");
    unifiedBar.className = "mtm-unified-bar";
    unifiedBar.setAttribute("data-mtm-unified-bar", "true");

    unifiedContent = document.createElement("div");
    unifiedContent.className = "mtm-unified-content";

    unifiedSpacer = document.createElement("div");
    unifiedSpacer.className = "mtm-unified-spacer";
    unifiedSpacer.setAttribute("aria-hidden", "true");

    unifiedContent.appendChild(unifiedSpacer);
    unifiedBar.appendChild(unifiedContent);
    strip.appendChild(unifiedBar);
    return unifiedBar;
  }

  function mountHeaderColumns(header) {
    if (!header || !unifiedContent || !unifiedSpacer) return;

    // Already mounted for this exact header
    if (
      originalHeader === header &&
      movedCenterCol?.parentElement === unifiedContent &&
      movedRightCol?.parentElement === unifiedContent
    ) {
      header.setAttribute("data-mtm-unified-collapsed", "true");
      return;
    }

    // Header changed or remounted — restore previous first
    if (originalHeader && originalHeader !== header) {
      restoreMovedColumns();
    }

    const cols = locateHeaderColumns(header);
    if (!cols) return;

    originalHeader = header;
    movedLeftCol = cols.leftCol;
    movedCenterCol = cols.centerCol;
    movedRightCol = cols.rightCol;

    if (movedLeftCol) {
      movedLeftCol.setAttribute("data-mtm-unified-part", "left");
      unifiedContent.insertBefore(movedLeftCol, unifiedSpacer);
    }

    movedCenterCol.setAttribute("data-mtm-unified-part", "center");
    unifiedContent.insertBefore(movedCenterCol, unifiedSpacer);

    movedRightCol.setAttribute("data-mtm-unified-part", "right");
    unifiedContent.appendChild(movedRightCol);

    header.setAttribute("data-mtm-unified-collapsed", "true");
  }

  function syncGeometry() {
    if (!enabled || !unifiedBar || !unifiedBar.isConnected) return;

    const parts = findDomParts();
    if (!parts) return;

    const { strip, mainShell, header, windowArea, splitOpen, brandBlock, controls, titlebarSlot } = parts;
    const stripRect = strip.getBoundingClientRect();

    // 1) Sync sidebar open/closed position & resize state with window-area
    const sidebarOpen = Boolean(windowArea?.hasAttribute("data-sidebar"));
    const sizing = Boolean(windowArea?.hasAttribute("data-sizing"));
    const areaLeft = sidebarOpen ? windowArea?.style.left || "0px" : "0px";

    unifiedBar.toggleAttribute("data-sidebar", sidebarOpen);
    unifiedBar.toggleAttribute("data-sizing", sizing);
    unifiedBar.style.setProperty("--mtm-unified-left", areaLeft);

    if (sidebarOpen) {
      unifiedBar.style.setProperty("--mtm-unified-inset-left", "0px");
    } else {
      let insetLeft = 0;
      if (controls && controls.offsetWidth > 0) {
        const rect = controls.getBoundingClientRect();
        insetLeft = Math.max(0, Math.ceil(rect.right - stripRect.left));
      } else if (brandBlock && brandBlock.offsetWidth > 0) {
        const rect = brandBlock.getBoundingClientRect();
        insetLeft = Math.max(0, Math.ceil(rect.right - stripRect.left) + 4);
      }
      unifiedBar.style.setProperty("--mtm-unified-inset-left", `${insetLeft}px`);
    }

    // 2) Reserve exact space for mini-toolbars ThemeToggle slot (if active & visible)
    const extraRight =
      titlebarSlot && titlebarSlot.childElementCount > 0 && titlebarSlot.offsetWidth > 0
        ? Math.ceil(titlebarSlot.offsetWidth)
        : 0;
    unifiedBar.style.setProperty("--mtm-unified-right-extra", `${extraRight}px`);

    // 3) Sync docked right side panel top bar visibility & files-panel offset
    if (mainShell && header) {
      const sidePanelTop = header.querySelector("#opencode-side-panel-top");
      const sidePanelWidth =
        Number.parseFloat(mainShell.style.getPropertyValue("--session-side-panel") || "0") || 0;
      const sidePanelExpanded = mainShell.hasAttribute("data-side-panel-expanded");
      const sidePanelDocked = Boolean(
        !splitOpen &&
          sidePanelTop &&
          sidePanelTop.childElementCount > 0 &&
          (sidePanelWidth > 0 || sidePanelExpanded)
      );
      mainShell.toggleAttribute("data-mtm-side-panel-docked", sidePanelDocked);
      header.toggleAttribute("data-mtm-side-panel-docked", sidePanelDocked);
    }
  }

  function syncDom() {
    scheduled = false;

    if (!enabled) {
      document.documentElement.removeAttribute("data-mtm-unified-titlebar");
      teardownAll();
      return;
    }

    const parts = findDomParts();
    if (!parts) {
      document.documentElement.removeAttribute("data-mtm-unified-titlebar");
      teardownAll();
      return;
    }

    document.documentElement.setAttribute("data-mtm-unified-titlebar", "true");

    const { strip, mainShell, header, windowArea, splitOpen, brandBlock, controls, titlebarSlot } = parts;

    if (brandBlock) {
      brandBlock.setAttribute("data-mtm-unified-brand", "true");
    }

    ensureUnifiedBar(strip);

    // Keep both headers inside their panes during Split View so neither chat loses its header
    if (splitOpen) {
      restoreMovedColumns();
      if (mainShell) mainShell.removeAttribute("data-mtm-side-panel-docked");
    } else if (header) {
      mountHeaderColumns(header);
    }

    observedWindowArea = setObservedTarget(areaObserver, observedWindowArea, windowArea, {
      attributes: true,
      attributeFilter: ["style", "data-sidebar", "data-sizing"]
    });
    observedMainShell = setObservedTarget(shellObserver, observedMainShell, mainShell, {
      attributes: true,
      attributeFilter: ["style", "data-side-panel-expanded"]
    });
    syncResizeTargets([strip, controls, brandBlock, titlebarSlot]);

    syncGeometry();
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
    syncDom();
  }

  syncDom();

  const bodyObserver = new MutationObserver(() => scheduleSync());
  if (document.body) {
    bodyObserver.observe(document.body, { childList: true, subtree: true });
  }

  const rootAttrObserver = new MutationObserver(() => scheduleSync());
  rootAttrObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-mtm-header-wordmark", "data-mtm-mini-toolbars"]
  });

  window.addEventListener("resize", scheduleSync);

  if (api) {
    api.getConfig?.()
      .then((cfg) => {
        setEnabled(cfg?.appearance?.unifiedTitlebar !== false);
      })
      .catch(() => {
      });

    api.onConfigChanged?.((next) => {
      setEnabled(next?.appearance?.unifiedTitlebar !== false);
    });
  }
}
