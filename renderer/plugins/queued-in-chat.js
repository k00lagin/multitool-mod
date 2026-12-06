/**
 * "Place queued messages in chat" ("Помещать запланированные сообщения в чат") behavior mode:
 * - Syncs `behavior.queuedMessagesInChat` config to `html[data-mtm-queued-in-chat="true"]`.
 * - Exposes a reactive subscription helper consumed by the patched session chunk so toggling
 *   between the in-chat dashed message cards and the stock composer dock updates immediately.
 */

let enabled = true;
let initialized = false;
const listeners = new Set();

function applyEnabled(next) {
  const val = next !== false;
  if (val) {
    document.documentElement.setAttribute("data-mtm-queued-in-chat", "true");
  } else {
    document.documentElement.removeAttribute("data-mtm-queued-in-chat");
  }
  if (enabled === val) return;
  enabled = val;
  for (const fn of listeners) {
    try {
      fn(enabled);
    } catch (err) {
      console.warn("[MultiToolMod] Queued-in-chat listener error:", err);
    }
  }
}

export function initQueuedInChat() {
  if (initialized) return;
  initialized = true;

  applyEnabled(enabled);

  const api = window.multitoolMod;
  if (!api) return;

  let configReceived = false;
  api.onConfigChanged?.((cfg) => {
    configReceived = true;
    applyEnabled(cfg?.behavior?.queuedMessagesInChat !== false);
  });

  api.getConfig?.()
    .then((cfg) => {
      if (!configReceived) {
        applyEnabled(cfg?.behavior?.queuedMessagesInChat !== false);
      }
    })
    .catch((err) => {
      console.warn("[MultiToolMod] Failed to load queued-in-chat config:", err);
    });
}

export function isQueuedInChatEnabled() {
  return enabled;
}

export function subscribeQueuedInChatEnabled(listener) {
  initQueuedInChat();
  listeners.add(listener);
  try {
    listener(enabled);
  } catch (err) {
    console.warn("[MultiToolMod] Queued-in-chat listener error:", err);
  }
  return () => listeners.delete(listener);
}
