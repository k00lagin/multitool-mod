const OPEN_DELAY_MS = 160;
const CLOSE_DELAY_MS = 220;
const REOPEN_COOLDOWN_MS = 300;

export function createModContextTooltip({ open, setOpen, createSignal, createEffect, onCleanup }) {
  const api = window.multitoolMod;
  const [enabled, setEnabled] = createSignal(true);
  const [suppressAutoFocus, setSuppressAutoFocus] = createSignal(false);

  let configReceived = false;
  let disposed = false;
  let hoverTrigger = false;
  let hoverContent = false;
  let hoverOpened = false;
  let pinned = false;
  let clickWhileHoverOpen = false;
  let suppressReopenUntil = 0;
  let openTimer = null;
  let closeTimer = null;

  function clearTimers() {
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    openTimer = null;
    closeTimer = null;
  }

  function resetHoverState() {
    clearTimers();
    hoverOpened = false;
    pinned = false;
    clickWhileHoverOpen = false;
    setSuppressAutoFocus(false);
  }

  function closeFromHover() {
    clearTimers();
    if (!hoverOpened || pinned) return;
    setSuppressAutoFocus(true);
    hoverOpened = false;
    setOpen(false);
  }

  function scheduleClose() {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      closeTimer = null;
      if (!hoverTrigger && !hoverContent && hoverOpened && !pinned) {
        closeFromHover();
      }
    }, CLOSE_DELAY_MS);
  }

  function scheduleOpen() {
    if (!enabled() || disposed || open() || pinned) return;
    if (performance.now() < suppressReopenUntil) return;
    clearTimeout(closeTimer);
    closeTimer = null;
    if (openTimer) return;
    openTimer = setTimeout(() => {
      openTimer = null;
      if (!enabled() || disposed || !hoverTrigger || open() || pinned) return;
      hoverOpened = true;
      pinned = false;
      setSuppressAutoFocus(true);
      setOpen(true);
    }, OPEN_DELAY_MS);
  }

  function applyConfig(config) {
    if (disposed) return;
    configReceived = true;
    const next = config?.behavior?.contextHoverTooltip !== false;
    setEnabled(next);
    if (!next) {
      hoverTrigger = false;
      hoverContent = false;
      if (hoverOpened && !pinned) {
        closeFromHover();
      } else {
        resetHoverState();
      }
    }
  }

  const unsubscribe = api?.onConfigChanged?.(applyConfig);
  api?.getConfig?.()
    .then((config) => {
      if (!configReceived && !disposed) applyConfig(config);
    })
    .catch((err) => console.warn("[MultiToolMod] Failed to load context tooltip behavior:", err));

  // Keep internal state synced whenever the popover closes from any source
  // (e.g., clicking "Compact chat", pressing Escape, or clicking outside).
  createEffect(() => {
    if (!open()) {
      const wasOpen = hoverOpened || pinned;
      resetHoverState();
      if (wasOpen && (hoverTrigger || hoverContent)) {
        suppressReopenUntil = performance.now() + REOPEN_COOLDOWN_MS;
      }
    }
  });

  const onWindowBlur = () => {
    hoverTrigger = false;
    hoverContent = false;
    if (hoverOpened && !pinned) {
      closeFromHover();
    } else {
      clearTimers();
    }
  };

  const onVisibilityChange = () => {
    if (document.hidden) onWindowBlur();
  };

  window.addEventListener("blur", onWindowBlur);
  document.addEventListener("visibilitychange", onVisibilityChange);

  onCleanup(() => {
    disposed = true;
    unsubscribe?.();
    window.removeEventListener("blur", onWindowBlur);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    resetHoverState();
  });

  return {
    enabled,
    suppressAutoFocus,

    onOpenChange(next) {
      if (!enabled()) {
        setSuppressAutoFocus(false);
        setOpen(next);
        return;
      }

      if (next) {
        clearTimers();
        if (!hoverOpened) {
          // Opened via explicit click or keyboard
          pinned = true;
          setSuppressAutoFocus(false);
        }
        setOpen(true);
        return;
      }

      // If the user clicked the trigger while it was already open on hover,
      // pin the popover open instead of immediately collapsing it.
      if (clickWhileHoverOpen && hoverOpened && !pinned) {
        clickWhileHoverOpen = false;
        pinned = true;
        hoverOpened = false;
        clearTimers();
        setSuppressAutoFocus(false);
        return;
      }

      clickWhileHoverOpen = false;
      const closingHover = hoverOpened && !pinned;
      setSuppressAutoFocus(closingHover);
      hoverOpened = false;
      pinned = false;
      clearTimers();
      setOpen(false);
    },

    onTriggerPointerDown(event) {
      if (!enabled() || event.button !== 0) return;
      clearTimeout(openTimer);
      openTimer = null;
      if (open() && hoverOpened && !pinned) {
        clickWhileHoverOpen = true;
      }
    },

    onTriggerPointerEnter(event) {
      if (!enabled() || event.pointerType !== "mouse") return;
      hoverTrigger = true;
      clearTimeout(closeTimer);
      closeTimer = null;
      if (!open()) {
        scheduleOpen();
      }
    },

    onTriggerPointerLeave(event) {
      if (event.pointerType !== "mouse") return;
      hoverTrigger = false;
      clearTimeout(openTimer);
      openTimer = null;
      if (enabled() && open() && hoverOpened && !pinned) {
        scheduleClose();
      }
    },

    onContentPointerEnter(event) {
      if (!enabled() || event.pointerType !== "mouse") return;
      hoverContent = true;
      clearTimeout(closeTimer);
      closeTimer = null;
    },

    onContentPointerLeave(event) {
      if (event.pointerType !== "mouse") return;
      hoverContent = false;
      if (enabled() && open() && hoverOpened && !pinned) {
        scheduleClose();
      }
    }
  };
}
