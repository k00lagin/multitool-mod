/**
 * "Unified window titlebar" appearance mode:
 * - Moves the chat title, right-side header buttons (Files/Browser panel
 *   toggles, partner/Telegram badges, meeting actions), and docked right side
 *   panel top bar (built-in Browser and Files viewer tabs & actions) into the
 *   desktop window titlebar strip.
 * - Removes the rounded top-left corner and paints the client-side section of
 *   the window titlebar with the same background as the main client area.
 * - Extends the sidebar divider (border, hover/drag highlight, and resize drag
 *   handle) through the window titlebar so it divides the entire window height.
 * - Preserves SolidJS reactivity, portals (`chatMount`), window dragging,
 *   expanded side panel mode, and Split View compatibility.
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
  let sidebarResizeEdge = null;

  let originalHeader = null;
  let movedLeftCol = null;
  let movedCenterCol = null;
  let movedRightCol = null;
  let movedSidePanelTopWrap = null;
  let movedSidePanelEdge = null;

  let observedWindowArea = null;
  let observedMainShell = null;
  let observedSidePanelTop = null;
  let observedTitlebarSlot = null;
  let observedResizeTargets = new Set();

  const areaObserver = new MutationObserver(() => syncGeometry());
  const shellObserver = new MutationObserver(() => syncGeometry());
  const sidePanelTopObserver = new MutationObserver(() => syncGeometry());
  const titlebarSlotObserver = new MutationObserver(() => syncGeometry());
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

  function notifyLayoutResize() {
    requestAnimationFrame(() => {
      window.dispatchEvent(new Event("resize"));
    });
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
    const sidePanelTopWrap = findCol("#opencode-side-panel-top");
    const sidePanelEdge = header.querySelector(':scope > [data-slot="side-panel-edge"]');
    if (!centerCol || !rightCol) return null;

    return { leftCol, centerCol, rightCol, sidePanelTopWrap, sidePanelEdge };
  }

  function restoreMovedColumns() {
    const header = originalHeader && originalHeader.isConnected ? originalHeader : null;
    const cols = [
      movedSidePanelTopWrap,
      movedSidePanelEdge,
      movedLeftCol,
      movedCenterCol,
      movedRightCol
    ];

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

    if (unifiedBar) {
      unifiedBar.style.setProperty("--session-side-panel", "0px");
      unifiedBar.removeAttribute("data-mtm-side-panel-docked");
      unifiedBar.removeAttribute("data-side-panel-expanded");
      unifiedBar.removeAttribute("data-side-panel-resizing");
      unifiedBar.removeAttribute("data-side-panel-edge");
    }

    originalHeader = null;
    movedLeftCol = null;
    movedCenterCol = null;
    movedRightCol = null;
    movedSidePanelTopWrap = null;
    movedSidePanelEdge = null;
    observedSidePanelTop = setObservedTarget(sidePanelTopObserver, observedSidePanelTop, null);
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

    if (sidebarResizeEdge) {
      sidebarResizeEdge.remove();
      sidebarResizeEdge = null;
    }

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
    observedSidePanelTop = setObservedTarget(sidePanelTopObserver, observedSidePanelTop, null);
    observedTitlebarSlot = setObservedTarget(titlebarSlotObserver, observedTitlebarSlot, null);
    syncResizeTargets([]);
  }

  function forwardSidebarResizeMouseDown(ev) {
    if (ev.button !== 0) return;
    const handle = document.querySelector(
      '[data-component="sidebar-resize"] [data-component="resize-handle"]'
    );
    if (!handle) return;

    ev.preventDefault();
    ev.stopPropagation();

    handle.dispatchEvent(
      new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
        view: window,
        button: ev.button,
        buttons: ev.buttons || 1,
        clientX: ev.clientX,
        clientY: ev.clientY,
        screenX: ev.screenX,
        screenY: ev.screenY
      })
    );
  }

  function ensureSidebarResizeEdge(strip) {
    if (sidebarResizeEdge && sidebarResizeEdge.isConnected && sidebarResizeEdge.parentElement === strip) {
      return sidebarResizeEdge;
    }

    if (sidebarResizeEdge && sidebarResizeEdge.isConnected) {
      sidebarResizeEdge.remove();
    }

    sidebarResizeEdge = document.createElement("div");
    sidebarResizeEdge.className = "mtm-sidebar-resize-edge";
    sidebarResizeEdge.setAttribute("data-mtm-sidebar-resize-edge", "true");
    sidebarResizeEdge.setAttribute("data-titlebar-no-drag", "");
    sidebarResizeEdge.setAttribute("aria-hidden", "true");
    sidebarResizeEdge.addEventListener("mousedown", forwardSidebarResizeMouseDown);
    strip.appendChild(sidebarResizeEdge);
    return sidebarResizeEdge;
  }

  function ensureUnifiedBar(strip) {
    if (unifiedBar && unifiedBar.isConnected && unifiedBar.parentElement === strip) {
      ensureSidebarResizeEdge(strip);
      return unifiedBar;
    }

    if (unifiedBar && unifiedBar.isConnected) {
      unifiedBar.remove();
    }

    unifiedBar = document.createElement("div");
    unifiedBar.className = "mtm-unified-bar";
    unifiedBar.setAttribute("data-mtm-unified-bar", "true");
    unifiedBar.setAttribute("data-tooltip-group", "");

    unifiedContent = document.createElement("div");
    unifiedContent.className = "mtm-unified-content";

    unifiedSpacer = document.createElement("div");
    unifiedSpacer.className = "mtm-unified-spacer";
    unifiedSpacer.setAttribute("aria-hidden", "true");

    unifiedContent.appendChild(unifiedSpacer);
    unifiedBar.appendChild(unifiedContent);
    strip.appendChild(unifiedBar);
    ensureSidebarResizeEdge(strip);
    return unifiedBar;
  }

  function mountHeaderColumns(header) {
    if (!header || !unifiedBar || !unifiedContent || !unifiedSpacer) return;

    // Already mounted for this exact header
    if (
      originalHeader === header &&
      movedCenterCol?.parentElement === unifiedContent &&
      movedRightCol?.parentElement === unifiedContent &&
      (!movedSidePanelTopWrap || movedSidePanelTopWrap.parentElement === unifiedBar) &&
      (!movedSidePanelEdge || movedSidePanelEdge.parentElement === unifiedBar)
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
    movedSidePanelTopWrap = cols.sidePanelTopWrap;
    movedSidePanelEdge = cols.sidePanelEdge;

    if (movedLeftCol) {
      movedLeftCol.setAttribute("data-mtm-unified-part", "left");
      unifiedContent.insertBefore(movedLeftCol, unifiedSpacer);
    }

    movedCenterCol.setAttribute("data-mtm-unified-part", "center");
    unifiedContent.insertBefore(movedCenterCol, unifiedSpacer);

    movedRightCol.setAttribute("data-mtm-unified-part", "right");
    unifiedContent.appendChild(movedRightCol);

    if (movedSidePanelTopWrap) {
      movedSidePanelTopWrap.setAttribute("data-mtm-unified-part", "side-panel-top");
      unifiedBar.appendChild(movedSidePanelTopWrap);
    }

    if (movedSidePanelEdge) {
      movedSidePanelEdge.setAttribute("data-mtm-unified-part", "side-panel-edge");
      unifiedBar.appendChild(movedSidePanelEdge);
    }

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

    if (sidebarResizeEdge) {
      sidebarResizeEdge.toggleAttribute("data-sidebar", sidebarOpen);
      sidebarResizeEdge.toggleAttribute("data-sizing", sizing);
      sidebarResizeEdge.style.setProperty("--mtm-unified-left", areaLeft);
    }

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

    // 3) Sync docked right side panel (Browser / Files viewer) state & width into the titlebar
    if (mainShell) {
      const sidePanelTop =
        movedSidePanelTopWrap?.querySelector("#opencode-side-panel-top") ||
        header?.querySelector("#opencode-side-panel-top") ||
        null;
      observedSidePanelTop = setObservedTarget(sidePanelTopObserver, observedSidePanelTop, sidePanelTop, {
        childList: true
      });

      const rawSidePanelWidth = mainShell.style.getPropertyValue("--session-side-panel")?.trim() || "0px";
      const sidePanelWidth = Number.parseFloat(rawSidePanelWidth) || 0;
      const mainWidth = mainShell.clientWidth;
      const snappedSidePanelWidth =
        sidePanelWidth > 0 && mainWidth > 0
          ? Math.max(0, Math.round(mainWidth) - Math.round(mainWidth - sidePanelWidth))
          : Math.round(sidePanelWidth);
      const sidePanelExpanded = mainShell.hasAttribute("data-side-panel-expanded");
      const sidePanelResizing = mainShell.hasAttribute("data-side-panel-resizing");
      const sidePanelEdgeHover = mainShell.hasAttribute("data-side-panel-edge");
      const sidePanelHasContent = Boolean(!splitOpen && sidePanelTop && sidePanelTop.childElementCount > 0);
      const sidePanelDocked = Boolean(sidePanelHasContent && (sidePanelWidth > 0 || sidePanelExpanded));

      unifiedBar.style.setProperty(
        "--session-side-panel",
        sidePanelDocked && snappedSidePanelWidth > 0 ? `${snappedSidePanelWidth}px` : "0px"
      );
      unifiedBar.toggleAttribute("data-mtm-side-panel-docked", sidePanelDocked);
      unifiedBar.toggleAttribute("data-side-panel-expanded", sidePanelHasContent && sidePanelExpanded);
      unifiedBar.toggleAttribute("data-side-panel-resizing", sidePanelResizing);
      unifiedBar.toggleAttribute("data-side-panel-edge", sidePanelDocked && sidePanelEdgeHover);

      mainShell.toggleAttribute("data-mtm-side-panel-docked", sidePanelDocked);
      if (header) header.toggleAttribute("data-mtm-side-panel-docked", sidePanelDocked);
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
      attributeFilter: [
        "style",
        "data-side-panel-expanded",
        "data-side-panel-resizing",
        "data-side-panel-edge"
      ]
    });
    observedTitlebarSlot = setObservedTarget(titlebarSlotObserver, observedTitlebarSlot, titlebarSlot, {
      childList: true,
      subtree: true
    });
    syncResizeTargets([strip, controls, brandBlock, titlebarSlot, mainShell]);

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
    notifyLayoutResize();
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
