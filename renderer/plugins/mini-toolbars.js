/**
 * "Mini toolbars" appearance mode:
 * - Converts the sidebar footer's "Settings" and "Limits" rows into compact
 *   icon-only buttons arranged horizontally with hover/focus tooltips.
 * - Moves the desktop ThemeToggle button into the window titlebar strip,
 *   immediately to the left of the native Windows window controls.
 *
 * Uses CSS `display: contents` on the Settings row wrapper so SolidJS `<Show>`
 * markers inside the sidebar footer stay in their original parent intact.
 */

export function initMiniToolbars() {
  if (window.__multitoolModMiniToolbarsInit) return;
  window.__multitoolModMiniToolbarsInit = true;

  const api = window.multitoolMod;
  let enabled = true;
  let scheduled = false;

  // Track the reparented ThemeToggle wrapper so we can cleanly restore it when disabled
  let movedThemeWrap = null;
  let originalThemeParent = null;
  let titlebarSlot = null;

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

  function ensureTooltipEl() {
    if (!tooltipEl) {
      tooltipEl = document.createElement("div");
      tooltipEl.className = "mtm-tooltip";
      tooltipEl.setAttribute("data-placement", "top");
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
    const above = rect.top - tipH - gap >= 8;
    const top = above ? rect.top - tipH - gap : rect.bottom + gap;
    return {
      left: Math.round(left),
      top: Math.round(top),
      placement: above ? "top" : "bottom"
    };
  }

  function getButtonLabel(btn) {
    const aria = btn.getAttribute("aria-label")?.trim();
    if (aria) return aria;
    const spanText = btn.querySelector("span.truncate")?.textContent?.trim();
    return spanText || "";
  }

  function openTooltipNow(btn, shouldRoll) {
    if (!enabled || !btn || !btn.isConnected) return;
    const text = getButtonLabel(btn);
    if (!text) return;

    const el = ensureTooltipEl();
    const prevRect =
      shouldRoll && (tooltipOpen ? el.getBoundingClientRect() : lastRect && performance.now() - lastClosedAt <= ROLL_WINDOW_MS ? lastRect : null);

    clearTimeout(closeTimer);
    closeTimer = null;

    el.removeAttribute("data-closed");
    if (prevRect) {
      el.setAttribute("data-roll", "");
    } else {
      el.removeAttribute("data-roll");
    }

    el.textContent = text;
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

    // If pointer moved toward another mini-toolbar button in the same footer, linger briefly so it rolls seamlessly
    const footer = btn.closest("[data-mtm-mini-footer]");
    const movingInsideFooter =
      tooltipOpen && footer && relatedTarget instanceof Node && footer.contains(relatedTarget);

    if (movingInsideFooter) {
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

  function findSidebarFooters() {
    const results = [];
    for (const settingsBtn of document.querySelectorAll('[data-component="sidebar"] button[data-telemetry-action="settings.open"]')) {
      const settingsWrap = settingsBtn.parentElement;
      const footer = settingsWrap?.closest("[data-sidebar-section]");
      if (!settingsWrap || !footer) continue;
      results.push({ footer, settingsWrap, settingsBtn });
    }
    return results;
  }

  function restoreThemeToggle() {
    if (movedThemeWrap && originalThemeParent && originalThemeParent.isConnected) {
      movedThemeWrap.removeAttribute("data-mtm-slot-item");
      if (movedThemeWrap.parentElement !== originalThemeParent) {
        originalThemeParent.appendChild(movedThemeWrap);
      }
    }
    movedThemeWrap = null;
    originalThemeParent = null;
    if (titlebarSlot) {
      if (titlebarSlot.childElementCount === 0) {
        titlebarSlot.remove();
      }
      titlebarSlot = null;
    }
  }

  function moveThemeToggleToTitlebar(desktopSettingsWrap) {
    const strip = document.querySelector('[data-component="window-strip"]');
    if (!strip) return;

    // Ensure slot exists inside window-strip
    if (!titlebarSlot || !titlebarSlot.isConnected || titlebarSlot.parentElement !== strip) {
      titlebarSlot = strip.querySelector(".mtm-titlebar-slot");
      if (!titlebarSlot) {
        titlebarSlot = document.createElement("div");
        titlebarSlot.className = "mtm-titlebar-slot";
        titlebarSlot.setAttribute("data-titlebar-no-drag", "");
        strip.appendChild(titlebarSlot);
      }
    }

    // Check if our previously moved theme toggle is still alive inside the slot
    if (movedThemeWrap && movedThemeWrap.parentElement === titlebarSlot && originalThemeParent?.isConnected) {
      return;
    }

    // If sidebar re-rendered a fresh ThemeToggle, remove any orphaned copy in the slot
    if (movedThemeWrap && (!originalThemeParent || !originalThemeParent.isConnected)) {
      movedThemeWrap.remove();
      movedThemeWrap = null;
      originalThemeParent = null;
    }

    const themeBtn = desktopSettingsWrap.querySelector('button[data-telemetry-action="settings.theme.toggle"]');
    if (!themeBtn) return;
    const themeWrap = themeBtn.parentElement === desktopSettingsWrap ? themeBtn : themeBtn.parentElement;
    if (!themeWrap || themeWrap === desktopSettingsWrap) return;

    originalThemeParent = desktopSettingsWrap;
    movedThemeWrap = themeWrap;
    themeWrap.setAttribute("data-mtm-slot-item", "theme");
    titlebarSlot.appendChild(themeWrap);
  }

  function syncDom() {
    scheduled = false;

    if (enabled) {
      document.documentElement.setAttribute("data-mtm-mini-toolbars", "true");
    } else {
      document.documentElement.removeAttribute("data-mtm-mini-toolbars");
      hideTooltip(true);
      restoreThemeToggle();
    }

    const footers = findSidebarFooters();
    for (const { footer, settingsWrap, settingsBtn } of footers) {
      if (enabled) {
        footer.setAttribute("data-mtm-mini-footer", "true");
        settingsWrap.setAttribute("data-mtm-mini-settings-wrap", "true");
        settingsBtn.setAttribute("data-mtm-mini-btn", "settings");
        bindTooltip(settingsBtn);

        // Identify the Limits button (direct child hover-row button in the footer)
        for (const child of footer.children) {
          if (child instanceof HTMLButtonElement && child.hasAttribute("data-sidebar-hover-row") && child !== settingsBtn) {
            child.setAttribute("data-mtm-mini-btn", "limits");
            bindTooltip(child);
          }
        }

        // Move desktop sidebar's ThemeToggle into the window titlebar
        const isDesktop = Boolean(footer.closest('[data-component="sidebar-nav-desktop"]'));
        if (isDesktop) {
          moveThemeToggleToTitlebar(settingsWrap);
        }
      } else {
        footer.removeAttribute("data-mtm-mini-footer");
        settingsWrap.removeAttribute("data-mtm-mini-settings-wrap");
        settingsBtn.removeAttribute("data-mtm-mini-btn");
        for (const child of footer.children) {
          if (child instanceof HTMLElement && child.hasAttribute("data-mtm-mini-btn")) {
            child.removeAttribute("data-mtm-mini-btn");
          }
        }
      }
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
    syncDom();
  }

  // Apply default immediately, then reconcile with saved config
  syncDom();

  const observer = new MutationObserver(() => scheduleSync());
  observer.observe(document.documentElement, { childList: true, subtree: true });

  if (api) {
    api.getConfig?.()
      .then((cfg) => {
        setEnabled(cfg?.appearance?.miniToolbars !== false);
      })
      .catch(() => {
      });

    api.onConfigChanged?.((next) => {
      setEnabled(next?.appearance?.miniToolbars !== false);
    });
  }
}
