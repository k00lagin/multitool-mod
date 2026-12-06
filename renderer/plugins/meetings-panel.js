/**
 * "Meetings in side panel" behavior mode:
 * - Syncs `behavior.meetingsInSidePanel` config to `html[data-mtm-meetings-panel="true"]`
 *   (used to hide the Meetings button from the left sidebar while preserving active recording capsules).
 * - Exposes a live subscription helper consumed by the patched renderer chunks so the
 *   header "Meetings" button and right side panel mode update reactively without reload.
 */

let enabled = true;
let initialized = false;
const listeners = new Set();

function applyEnabled(next) {
  const val = next !== false;
  if (val) {
    document.documentElement.setAttribute("data-mtm-meetings-panel", "true");
  } else {
    document.documentElement.removeAttribute("data-mtm-meetings-panel");
  }
  if (enabled === val) return;
  enabled = val;
  for (const fn of listeners) {
    try {
      fn(enabled);
    } catch (err) {
      console.warn("[MultiToolMod] Meetings panel listener error:", err);
    }
  }
}

export function initMeetingsPanel() {
  if (initialized) return;
  initialized = true;

  applyEnabled(enabled);

  const api = window.multitoolMod;
  if (!api) return;

  let configReceived = false;
  api.onConfigChanged?.((cfg) => {
    configReceived = true;
    applyEnabled(cfg?.behavior?.meetingsInSidePanel !== false);
  });

  api.getConfig?.()
    .then((cfg) => {
      if (!configReceived) {
        applyEnabled(cfg?.behavior?.meetingsInSidePanel !== false);
      }
    })
    .catch((err) => {
      console.warn("[MultiToolMod] Failed to load meetings panel config:", err);
    });
}

export function isMeetingsPanelEnabled() {
  return enabled;
}

export function subscribeMeetingsPanelEnabled(listener) {
  initMeetingsPanel();
  listeners.add(listener);
  try {
    listener(enabled);
  } catch (err) {
    console.warn("[MultiToolMod] Meetings panel listener error:", err);
  }
  return () => listeners.delete(listener);
}
