/**
 * "Sidebar inbox" ("Сайдбар-инбокс") behavior mode — Phase 1:
 * - Merges the top sidebar actions (Search, Meetings, and New Chat) into a single
 *   horizontal row: `[🔍 Search]  [📅] [+]`.
 * - Uses CSS `display: contents` on Memento row wrappers so SolidJS reactive nodes
 *   remain in their original DOM parents intact.
 * - Provides native-matching rolling hover/focus tooltips for the icon-only
 *   Meetings and New Chat buttons.
 */

export function initSidebarInbox() {
  if (window.__multitoolModSidebarInboxInit) return;
  window.__multitoolModSidebarInboxInit = true;

  const api = window.multitoolMod;
  let enabled = true;
  let scheduled = false;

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
      Boolean(relatedTarget.closest('[data-mtm-inbox-btn="meetings"], [data-mtm-inbox-btn="new-chat"]'));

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

  function syncDom() {
    scheduled = false;

    if (enabled) {
      document.documentElement.setAttribute("data-mtm-sidebar-inbox", "true");
    } else {
      document.documentElement.removeAttribute("data-mtm-sidebar-inbox");
      hideTooltip(true);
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
      } else {
        topSection.removeAttribute("data-mtm-inbox-bar");
        searchBtn.removeAttribute("data-mtm-inbox-btn");
        newChatBtn?.removeAttribute("data-mtm-inbox-btn");
        meetingsBtn?.removeAttribute("data-mtm-inbox-btn");
        meetingsHoverRow?.removeAttribute("data-mtm-inbox-memento-row");
        meetingsRoot?.removeAttribute("data-mtm-inbox-memento-root");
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

  syncDom();

  const observer = new MutationObserver(() => scheduleSync());
  observer.observe(document.documentElement, { childList: true, subtree: true });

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
