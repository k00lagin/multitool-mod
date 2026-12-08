/**
 * Sidebar Session Metadata renderer plugin:
 * - Top-right corner of each sidebar chat row:
 *     1) Needs input (question / permission): squircle "?" icon + "Ввод" / "Input"
 *     2) Working: squircle spinning indicator (same base geometry as stock
 *        .sidebar-working-indicator) + live elapsed time ("Работает 51 с")
 *     3) Unseen error: squircle "!" icon + "Ошибка" / "Error"
 *     4) Completed & unread: squircle checkmark icon + "Готово" / "Ready"
 *     5) Idle & read: muted relative last-activity time ("9 мин", "7 ч")
 * - Bottom-right corner of each sidebar chat row:
 *     Horizontally stacked provider icons for models used in the chat, with the
 *     most recently used model on top (rightmost) and earlier models offset to
 *     the left and softly dimmed.
 */

import {
  ensureProviderSprite,
  isProviderSpriteLoaded,
  onProviderSpriteReady,
  renderProviderIconHtml,
  resolveProviderIconKey
} from "../shared/provider-icons.js";
import { decodeDirectorySlug, parseSessionRoute } from "../shared/virtual-directory.js";
import { createProjectIconEl } from "./sidebar-inbox.js";

const SIDEBAR_ROW_SELECTOR = '[data-component="sidebar"] [data-session-id]';
const MODELS_CACHE_KEY = "mtm:sidebar-session-models:v1";
const MAX_CACHED_SESSIONS = 500;
const MAX_STACK_ICONS = 4;
const FETCH_CONCURRENCY = 2;
const FETCH_LIMIT = 50;
const FETCH_RETRY_COOLDOWN_MS = 60_000;
const STALE_FALLBACK_WINDOW_MS = 30 * 60 * 1000;

// All status icons share the exact 16x16 squircle base of stock `.sidebar-working-indicator`:
// <rect x="0.75" y="0.75" width="14.5" height="14.5" rx="4.25" fill="none" stroke="currentColor" stroke-width="1.5"/>
const READY_ICON_SVG = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="0.75" y="0.75" width="14.5" height="14.5" rx="4.25" stroke="currentColor" stroke-width="1.5"/><path d="M4.65 8.2 6.95 10.5 11.4 5.65" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const INPUT_ICON_SVG = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="0.75" y="0.75" width="14.5" height="14.5" rx="4.25" stroke="currentColor" stroke-width="1.5"/><path d="M6.1 6.15a1.9 1.9 0 0 1 3.74.55c0 1.15-1.84 1.45-1.84 2.5" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8" cy="11.65" r="0.9" fill="currentColor"/></svg>`;

const ERROR_ICON_SVG = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="0.75" y="0.75" width="14.5" height="14.5" rx="4.25" stroke="currentColor" stroke-width="1.5"/><path d="M8 4.55v4.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="11.6" r="0.9" fill="currentColor"/></svg>`;

const TIP_DESKTOP_SVG = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="1.75" y="2.5" width="12.5" height="8.5" rx="1.5" stroke="currentColor" stroke-width="1.35"/><path d="M5.5 13.5h5M8 11v2.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`;
const TIP_SERVER_SVG = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2.25" y="2.25" width="11.5" height="4.75" rx="1.25" stroke="currentColor" stroke-width="1.35"/><rect x="2.25" y="9" width="11.5" height="4.75" rx="1.25" stroke="currentColor" stroke-width="1.35"/><circle cx="4.75" cy="4.6" r="0.7" fill="currentColor"/><circle cx="4.75" cy="11.4" r="0.7" fill="currentColor"/></svg>`;
const TIP_BRANCH_SVG = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="4.5" cy="3.5" r="1.7" stroke="currentColor" stroke-width="1.35"/><circle cx="4.5" cy="12.5" r="1.7" stroke="currentColor" stroke-width="1.35"/><circle cx="11.5" cy="5.5" r="1.7" stroke="currentColor" stroke-width="1.35"/><path d="M4.5 5.2v5.6M11.5 7.2c0 2.1-1.55 3.45-5.3 3.45" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`;
const TIP_SWITCH_SVG = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 5.5h10m0 0-2.5-2.5M13 5.5 10.5 8M13 10.5H3m0 0 2.5-2.5M3 10.5 5.5 13" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const TIP_CLOCK_SVG = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="5.6" stroke="currentColor" stroke-width="1.35"/><path d="M8 4.9V8l2.2 1.45" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const TIP_DRAFT_SVG = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M11.2 2.4a1.65 1.65 0 0 1 2.33 2.33L6.1 12.16l-3.15.82.82-3.15 7.43-7.43Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/></svg>`;

const TIP_SHOW_DELAY_MS = 260;
const TIP_WARM_WINDOW_MS = 180;
const TIP_HIDE_GRACE_MS = 70;

function escAttr(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function getLang() {
  if (typeof document === "undefined") return "ru";
  return document.documentElement?.lang === "en" ? "en" : "ru";
}

function t(ru, en, lang = getLang()) {
  return lang === "en" ? en : ru;
}

export function resolveSessionState(session) {
  if (!session) return "idle";
  if (session.hasQuestion || session.hasApproval) return "input";
  if (session.isWorking) return "working";
  if (session.hasError) return "error";
  if ((session.unseenCount ?? 0) > 0) return "ready";
  return "idle";
}

export function formatWorkingElapsed(elapsedMs, lang = "ru") {
  const totalSec = Math.max(0, Math.floor((Number(elapsedMs) || 0) / 1000));
  if (totalSec < 60) {
    return lang === "en" ? `Working ${totalSec}s` : `Работает ${totalSec} с`;
  }
  if (totalSec < 3600) {
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    if (lang === "en") {
      return sec > 0 ? `Working ${min}m ${sec}s` : `Working ${min}m`;
    }
    return sec > 0 ? `Работает ${min} м ${sec} с` : `Работает ${min} мин`;
  }
  const hr = Math.floor(totalSec / 3600);
  const min = Math.floor((totalSec % 3600) / 60);
  if (lang === "en") {
    return min > 0 ? `Working ${hr}h ${min}m` : `Working ${hr}h`;
  }
  return min > 0 ? `Работает ${hr} ч ${min} м` : `Работает ${hr} ч`;
}

export function formatRelativeActivity(timestampMs, nowMs = Date.now(), lang = "ru") {
  const ts = Number(timestampMs);
  if (!Number.isFinite(ts) || ts <= 0) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) {
    return lang === "en" ? "now" : "сейчас";
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return lang === "en" ? `${diffMin}m` : `${diffMin} мин`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return lang === "en" ? `${diffHr}h` : `${diffHr} ч`;
  }
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) {
    return lang === "en" ? `${diffDay}d` : `${diffDay} д`;
  }
  const diffMo = Math.floor(diffDay / 30);
  if (diffMo < 12) {
    return lang === "en" ? `${diffMo}mo` : `${diffMo} мес`;
  }
  const diffYr = Math.floor(diffDay / 365);
  return lang === "en" ? `${diffYr}y` : `${diffYr} г`;
}

function formatExactDateTime(timestampMs, lang) {
  const ts = Number(timestampMs);
  if (!Number.isFinite(ts) || ts <= 0) return "";
  try {
    return new Intl.DateTimeFormat(lang === "en" ? "en-US" : "ru-RU", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(new Date(ts));
  } catch {
    return "";
  }
}

function sortMessagesChronological(messages) {
  return messages
    .map((m, idx) => ({ m, idx }))
    .sort((a, b) => {
      const ca = typeof a.m?.created === "number" ? a.m.created : 0;
      const cb = typeof b.m?.created === "number" ? b.m.created : 0;
      return ca - cb || a.idx - b.idx;
    })
    .map((x) => x.m);
}

/**
 * Extracts distinct models used in a session in recency order (oldest first,
 * most recently used last).
 */
export function extractSessionModels(messages, resolveModelName) {
  if (!Array.isArray(messages) || messages.length === 0) return [];
  const ordered = sortMessagesChronological(messages);
  const byKey = new Map();
  for (const m of ordered) {
    if (!m || typeof m !== "object") continue;
    const providerID = typeof m.providerID === "string" ? m.providerID.trim() : "";
    const modelID = typeof m.modelID === "string" ? m.modelID.trim() : "";
    if (!providerID) continue;
    const key = `${providerID}/${modelID}`;
    const name =
      (typeof resolveModelName === "function" ? resolveModelName(providerID, modelID) : "") ||
      modelID ||
      providerID;
    if (byKey.has(key)) byKey.delete(key);
    byKey.set(key, { providerID, modelID, name });
  }
  return [...byKey.values()];
}

/**
 * Merges cached and live model lists preserving recency (most recently used last).
 */
export function mergeSessionModels(cached, live, { replace = false } = {}) {
  const byKey = new Map();
  const push = (list) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || typeof item.providerID !== "string" || !item.providerID) continue;
      const modelID = typeof item.modelID === "string" ? item.modelID : "";
      const key = `${item.providerID}/${modelID}`;
      if (byKey.has(key)) byKey.delete(key);
      byKey.set(key, {
        providerID: item.providerID,
        modelID,
        name: typeof item.name === "string" && item.name ? item.name : modelID || item.providerID
      });
    }
  };
  if (!replace) push(cached);
  push(live);
  return [...byKey.values()];
}

/**
 * Collapses used models into a visual provider-icon stack (deduplicated by resolved
 * icon key so identical logos don't double-stack), ordered oldest -> most recent
 * (rightmost / topmost).
 */
export function buildProviderIconStack(models, maxIcons = MAX_STACK_ICONS) {
  if (!Array.isArray(models) || models.length === 0) return [];
  const byIcon = new Map();
  for (const item of models) {
    if (!item || typeof item.providerID !== "string" || !item.providerID) continue;
    const iconKey = resolveProviderIconKey(item.providerID);
    if (!iconKey) continue;
    if (byIcon.has(iconKey)) byIcon.delete(iconKey);
    byIcon.set(iconKey, {
      iconKey,
      providerID: item.providerID,
      modelID: item.modelID || "",
      name: item.name || item.modelID || item.providerID
    });
  }
  const stack = [...byIcon.values()];
  return stack.length > maxIcons ? stack.slice(-maxIcons) : stack;
}

/**
 * Determines the most accurate start timestamp (ms) for an active working turn.
 */
export function extractWorkingStartMs(messages, session, fallbackSince, now = Date.now()) {
  if (Array.isArray(messages) && messages.length > 0) {
    const ordered = sortMessagesChronological(messages);
    let lastUserIdx = -1;
    for (let i = ordered.length - 1; i >= 0; i--) {
      if (ordered[i]?.role === "user") {
        lastUserIdx = i;
        break;
      }
    }

    if (lastUserIdx >= 0) {
      const lastUser = ordered[lastUserIdx];
      const afterUser = ordered.slice(lastUserIdx + 1).filter((m) => m?.role === "assistant");
      const lastAssistant = afterUser.at(-1) ?? null;
      const turnLooksActive =
        afterUser.length === 0 ||
        (lastAssistant && (typeof lastAssistant.completed !== "number" || lastAssistant.finish === "tool-calls"));

      if (turnLooksActive) {
        if (typeof lastUser.created === "number" && lastUser.created > 0) {
          return Math.min(lastUser.created, now);
        }
        const firstAssistant = afterUser.find((m) => typeof m.created === "number" && m.created > 0);
        if (firstAssistant) return Math.min(firstAssistant.created, now);
      }
    } else {
      // Autonomous / scheduled session without a user message: find earliest assistant
      // message in the active unfinished tail.
      let tailStart = null;
      for (let i = ordered.length - 1; i >= 0; i--) {
        const m = ordered[i];
        if (m?.role !== "assistant") break;
        const active = typeof m.completed !== "number" || m.finish === "tool-calls";
        if (!active && tailStart !== null) break;
        if (active && typeof m.created === "number" && m.created > 0) {
          tailStart = m.created;
        }
      }
      if (tailStart !== null) return Math.min(tailStart, now);
    }
  }

  const taskStarted = session?.task?.started;
  if (typeof taskStarted === "number" && taskStarted > 0 && taskStarted <= now + 60_000) {
    return Math.min(taskStarted, now);
  }

  if (typeof fallbackSince === "number" && fallbackSince > 0) {
    return Math.min(fallbackSince, now);
  }

  const updated = session?.updatedAt;
  if (typeof updated === "number" && updated > 0 && now - updated >= 0 && now - updated < STALE_FALLBACK_WINDOW_MS) {
    return updated;
  }

  return now;
}

/**
 * Builds structured metadata for the rich sidebar chat hover tooltip.
 */
export function buildChatTooltipData({
  session,
  title = "",
  project = null,
  hostName = "",
  hostKind = "local",
  models = [],
  state = "idle",
  statusText = "",
  statusDetail = "",
  draftText = "",
  lang = "ru"
} = {}) {
  const noProjLabel = t("Без проекта", "No project", lang);
  const fullTitle = String(title || session?.title || "").trim();
  const cleanModels = Array.isArray(models) ? models.filter((m) => m && m.providerID) : [];
  const currentModel = cleanModels.length > 0 ? cleanModels.at(-1) : null;
  const earlierModels = cleanModels.length > 1 ? cleanModels.slice(0, -1).reverse() : [];
  const earlierNames = [...new Set(earlierModels.map((m) => m.name || m.modelID || m.providerID).filter(Boolean))];

  return {
    title: fullTitle,
    project: project
      ? { name: project.name || noProjLabel, isNone: false, worktree: project.worktree || "" }
      : { name: noProjLabel, isNone: true, worktree: "" },
    host: hostName ? { name: hostName, kind: hostKind === "remote" ? "remote" : "local" } : null,
    branch: typeof session?.branch === "string" && session.branch ? session.branch : null,
    currentModel,
    earlierLabel:
      earlierNames.length > 0
        ? `${t("Ранее", "Earlier", lang)}: ${earlierNames.join(", ")}`
        : null,
    status: {
      state,
      text: statusText || "",
      detail: statusDetail || ""
    },
    draftLabel: draftText ? `${t("Черновик", "Draft", lang)}: ${draftText}` : null
  };
}

export function initSidebarMeta() {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (window.__multitoolModSidebarMetaInit) return;
  window.__multitoolModSidebarMetaInit = true;

  const api = window.multitoolMod;
  let inboxEnabled = false;
  let richTooltipsEnabled = true;
  let configReceived = false;
  let disposed = false;

  // Persistent models cache: sessionId -> { updatedAt, models, complete }
  const modelCache = new Map();
  let saveTimer = null;

  function loadModelCache() {
    try {
      const raw = localStorage.getItem(MODELS_CACHE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return;
      for (const [sid, entry] of Object.entries(parsed)) {
        if (!sid || !entry || typeof entry !== "object" || !Array.isArray(entry.models)) continue;
        modelCache.set(sid, {
          updatedAt: typeof entry.updatedAt === "number" ? entry.updatedAt : 0,
          models: entry.models,
          complete: Boolean(entry.complete)
        });
      }
    } catch {
    }
  }

  function scheduleSaveModelCache() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        const entries = [...modelCache.entries()]
          .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
          .slice(0, MAX_CACHED_SESSIONS);
        const obj = Object.fromEntries(entries);
        localStorage.setItem(MODELS_CACHE_KEY, JSON.stringify(obj));
      } catch {
      }
    }, 800);
    if (typeof saveTimer?.unref === "function") saveTimer.unref();
  }

  loadModelCache();

  // Ephemeral state per session
  const workingSinceMap = new Map(); // sessionId -> first observed working timestamp
  const fetchedMessagesMap = new Map(); // sessionId -> { updatedAt, messages }
  const fetchInFlight = new Set();
  const fetchCooldown = new Map(); // sessionId -> failedAt
  const fetchQueue = [];
  const queuedIds = new Set();
  let activeFetches = 0;

  let syncScheduled = false;
  let workingTickTimer = null;
  let idleTickTimer = null;

  function getHost() {
    const host = (window.__multitoolModSidebarMetaHost = window.__multitoolModSidebarMetaHost || {});
    if (!host.sessions) host.sessions = new Map();
    if (host.spriteUrl) ensureProviderSprite(host.spriteUrl);
    return host;
  }

  function ingestLiveMessages(session) {
    if (!session || !Array.isArray(session.messages) || session.messages.length === 0) return;
    const host = getHost();
    const extracted = extractSessionModels(session.messages, host.resolveModelName);
    if (extracted.length === 0) return;
    const prev = modelCache.get(session.id);
    const merged = mergeSessionModels(prev?.models, extracted, { replace: false });
    const nextUpdated = Math.max(prev?.updatedAt || 0, session.updatedAt || 0);
    const prevKey = (prev?.models ?? []).map((m) => `${m.providerID}/${m.modelID}:${m.name}`).join("|");
    const nextKey = merged.map((m) => `${m.providerID}/${m.modelID}:${m.name}`).join("|");
    if (!prev || prevKey !== nextKey || nextUpdated !== prev.updatedAt) {
      modelCache.set(session.id, {
        updatedAt: nextUpdated,
        models: merged,
        complete: prev?.complete ?? false
      });
      scheduleSaveModelCache();
    }
  }

  function enqueueMessageFetch(session, priority = 1) {
    if (!session?.id || !session?.directory) return;
    const sid = session.id;
    if (fetchInFlight.has(sid) || queuedIds.has(sid)) return;
    const failedAt = fetchCooldown.get(sid);
    if (failedAt && Date.now() - failedAt < FETCH_RETRY_COOLDOWN_MS) return;

    queuedIds.add(sid);
    const job = {
      id: sid,
      directory: session.directory,
      updatedAt: session.updatedAt || 0,
      priority
    };
    if (priority === 0) {
      fetchQueue.unshift(job);
    } else {
      fetchQueue.push(job);
    }
    pumpFetchQueue();
  }

  function pumpFetchQueue() {
    const host = getHost();
    if (typeof host.fetchSessionMessages !== "function") return;
    while (activeFetches < FETCH_CONCURRENCY && fetchQueue.length > 0) {
      const job = fetchQueue.shift();
      if (!job) break;
      queuedIds.delete(job.id);
      if (fetchInFlight.has(job.id)) continue;

      // Re-check if live messages already arrived while queued
      const liveSession = host.sessions?.get(job.id);
      if (liveSession && Array.isArray(liveSession.messages) && liveSession.messages.length > 0) {
        ingestLiveMessages(liveSession);
        continue;
      }

      fetchInFlight.add(job.id);
      activeFetches++;
      host
        .fetchSessionMessages(job.directory, job.id, FETCH_LIMIT)
        .then((res) => {
          const list = Array.isArray(res?.messages) ? res.messages : [];
          const hasMore = Boolean(res?.hasMore);
          fetchedMessagesMap.set(job.id, { updatedAt: job.updatedAt, messages: list });
          const extracted = extractSessionModels(list, host.resolveModelName);
          const prev = modelCache.get(job.id);
          const merged = mergeSessionModels(prev?.models, extracted, { replace: !hasMore });
          modelCache.set(job.id, {
            updatedAt: Math.max(prev?.updatedAt || 0, job.updatedAt || 0),
            models: merged,
            complete: !hasMore
          });
          scheduleSaveModelCache();
          scheduleSync();
        })
        .catch(() => {
          fetchCooldown.set(job.id, Date.now());
        })
        .finally(() => {
          fetchInFlight.delete(job.id);
          activeFetches--;
          pumpFetchQueue();
        });
    }
  }

  function getSessionModels(session) {
    if (!session?.id) return [];
    const cached = modelCache.get(session.id);
    if (Array.isArray(session.messages) && session.messages.length > 0) {
      ingestLiveMessages(session);
      return modelCache.get(session.id)?.models ?? [];
    }
    const needsFetch =
      !cached ||
      (session.updatedAt > 0 && session.updatedAt > (cached.updatedAt || 0)) ||
      (session.isWorking && !fetchedMessagesMap.has(session.id));
    if (needsFetch) {
      enqueueMessageFetch(session, session.isWorking ? 0 : 1);
    }
    return cached?.models ?? [];
  }

  function getMessagesForTiming(session) {
    if (!session) return null;
    if (Array.isArray(session.messages) && session.messages.length > 0) {
      return session.messages;
    }
    return fetchedMessagesMap.get(session.id)?.messages ?? null;
  }

  function statusIconMarkup(state) {
    if (state === "working") {
      return `<span class="mtm-sidebar-status-icon mtm-sidebar-status-icon-working" aria-hidden="true"></span>`;
    }
    if (state === "ready") {
      return `<span class="mtm-sidebar-status-icon mtm-sidebar-status-icon-ready" aria-hidden="true">${READY_ICON_SVG}</span>`;
    }
    if (state === "input") {
      return `<span class="mtm-sidebar-status-icon mtm-sidebar-status-icon-input" aria-hidden="true">${INPUT_ICON_SVG}</span>`;
    }
    if (state === "error") {
      return `<span class="mtm-sidebar-status-icon mtm-sidebar-status-icon-error" aria-hidden="true">${ERROR_ICON_SVG}</span>`;
    }
    return "";
  }

  function buildStatusDescriptor(session, state, now, lang) {
    if (state === "input") {
      return {
        text: t("Ввод", "Input", lang),
        title: session.hasQuestion
          ? t("Ожидает ответа на вопрос", "Waiting for your response", lang)
          : t("Ожидает подтверждения", "Waiting for approval", lang)
      };
    }
    if (state === "working") {
      if (!workingSinceMap.has(session.id)) {
        const msgs = getMessagesForTiming(session);
        const start = extractWorkingStartMs(msgs, session, null, now);
        workingSinceMap.set(session.id, start);
      } else {
        // Refine working start if live/fetched messages arrived with exact turn start
        const msgs = getMessagesForTiming(session);
        if (msgs && msgs.length > 0) {
          const refined = extractWorkingStartMs(msgs, session, workingSinceMap.get(session.id), now);
          workingSinceMap.set(session.id, refined);
        }
      }
      const startMs = workingSinceMap.get(session.id) ?? now;
      return {
        text: formatWorkingElapsed(now - startMs, lang),
        title: t("Выполняется", "Working", lang)
      };
    }
    if (state === "error") {
      return {
        text: t("Ошибка", "Error", lang),
        title: t("Завершено с ошибкой", "Finished with error", lang)
      };
    }
    if (state === "ready") {
      return {
        text: t("Готово", "Ready", lang),
        title: t("Ответ готов (не прочитано)", "Response ready (unread)", lang)
      };
    }
    const ts = session.updatedAt || session.createdAt || 0;
    return {
      text: formatRelativeActivity(ts, now, lang),
      title: formatExactDateTime(ts, lang)
    };
  }

  function renderStatusBadge(row, link, session, now, lang) {
    const state = resolveSessionState(session);

    if (row.getAttribute("data-mtm-session-state") !== state) {
      row.setAttribute("data-mtm-session-state", state);
    }

    const descriptor = buildStatusDescriptor(session, state, now, lang);
    const projectRow = link.querySelector("[data-mtm-inbox-project]");
    const mountParent = projectRow || link;

    let statusEl = link.querySelector("[data-mtm-sidebar-status]");
    if (!descriptor.text && state === "idle") {
      if (statusEl) statusEl.remove();
      return state;
    }

    if (!statusEl) {
      statusEl = document.createElement("span");
      statusEl.className = "mtm-sidebar-status";
      statusEl.setAttribute("data-mtm-sidebar-status", "true");
    }

    if (statusEl.parentElement !== mountParent || mountParent.lastElementChild !== statusEl) {
      mountParent.appendChild(statusEl);
    }

    const prevState = statusEl.getAttribute("data-state");
    if (prevState !== state) {
      statusEl.setAttribute("data-state", state);
      statusEl.innerHTML = `${statusIconMarkup(state)}<span class="mtm-sidebar-status-text"></span>`;
    }

    const textEl = statusEl.querySelector(".mtm-sidebar-status-text");
    if (textEl && textEl.textContent !== descriptor.text) {
      textEl.textContent = descriptor.text;
    }
    if (statusEl.hasAttribute("title")) {
      statusEl.removeAttribute("title");
    }

    return state;
  }

  function renderModelsStack(link, session) {
    const hostRow = link.querySelector("[data-mtm-host-badge]");
    const models = getSessionModels(session);
    const stack = buildProviderIconStack(models, MAX_STACK_ICONS);
    const existing = link.querySelector("[data-mtm-sidebar-models]");

    if (!hostRow || stack.length === 0) {
      if (existing) existing.remove();
      return;
    }

    let container = existing;
    if (!container) {
      container = document.createElement("span");
      container.className = "mtm-sidebar-models";
      container.setAttribute("data-mtm-sidebar-models", "true");
    }
    if (container.parentElement !== hostRow || hostRow.lastElementChild !== container) {
      hostRow.appendChild(container);
    }

    const spriteReady = isProviderSpriteLoaded() ? "1" : "0";
    const renderKey = `${spriteReady}|${stack.map((s) => `${s.iconKey}:${s.providerID}`).join(",")}`;
    if (container.getAttribute("data-mtm-models-key") !== renderKey) {
      container.setAttribute("data-mtm-models-key", renderKey);
      const total = stack.length;
      const html = stack
        .map((item, idx) => {
          const depth = total - 1 - idx; // 0 = most recent (top/rightmost), 1+ = earlier (behind/left)
          const z = idx + 1;
          return `<span class="mtm-sidebar-model-icon" data-depth="${depth}" data-provider="${escAttr(item.iconKey)}" style="z-index:${z}">${renderProviderIconHtml(item.providerID, "mtm-sidebar-model-letter")}</span>`;
        })
        .join("");
      container.innerHTML = html;
    }

    if (container.hasAttribute("title")) {
      container.removeAttribute("title");
    }
  }

  function syncWorkingTimer(hasWorking) {
    if (hasWorking && !workingTickTimer) {
      workingTickTimer = setInterval(() => {
        tickTimeLabelsOnly("working");
      }, 1000);
      if (typeof workingTickTimer?.unref === "function") workingTickTimer.unref();
    } else if (!hasWorking && workingTickTimer) {
      clearInterval(workingTickTimer);
      workingTickTimer = null;
    }
  }

  function tickTimeLabelsOnly(filterState) {
    const host = getHost();
    const sessions = host.sessions;
    if (!sessions || sessions.size === 0) return;
    const now = Date.now();
    const lang = getLang();
    const rows = inboxEnabled ? document.querySelectorAll(SIDEBAR_ROW_SELECTOR) : [];
    let anyWorking = false;

    for (const row of rows) {
      const sid = row.getAttribute("data-session-id");
      if (!sid) continue;
      const session = sessions.get(sid);
      if (!session) continue;
      const state = resolveSessionState(session);
      if (state === "working") anyWorking = true;
      if (filterState && state !== filterState) continue;
      const statusEl = row.querySelector("[data-mtm-sidebar-status]");
      if (!statusEl) continue;
      const textEl = statusEl.querySelector(".mtm-sidebar-status-text");
      if (!textEl) continue;
      const descriptor = buildStatusDescriptor(session, state, now, lang);
      if (textEl.textContent !== descriptor.text) {
        textEl.textContent = descriptor.text;
      }
    }

    if (tipVisible && tipRow) {
      updateTooltipStatusTick(now, lang);
    }

    if (filterState === "working") {
      syncWorkingTimer(anyWorking || hasWorkingTooltip());
    }
  }

  // ---- Rich Hover Tooltip for Sidebar Chat Rows ----
  let tipEl = null;
  let tipRow = null;
  let tipVisible = false;
  let tipShowTimer = null;
  let tipHideTimer = null;
  let tipLastHiddenAt = 0;
  let tipRenderKey = "";

  function ensureTipEl() {
    if (tipEl && tipEl.parentElement) return tipEl;
    if (!document.body) return null;
    tipEl = document.createElement("div");
    tipEl.className = "mtm-chat-tooltip";
    tipEl.setAttribute("data-mtm-chat-tooltip", "true");
    tipEl.setAttribute("role", "tooltip");
    document.body.appendChild(tipEl);
    return tipEl;
  }

  function clearTipTimers() {
    if (tipShowTimer) {
      clearTimeout(tipShowTimer);
      tipShowTimer = null;
    }
    if (tipHideTimer) {
      clearTimeout(tipHideTimer);
      tipHideTimer = null;
    }
  }

  function hideTooltip(immediate = false) {
    clearTipTimers();
    if (!tipVisible && !tipRow) return;
    tipRow = null;
    tipVisible = false;
    tipRenderKey = "";
    tipLastHiddenAt = Date.now();
    if (tipEl) {
      tipEl.classList?.remove?.("is-open");
      if (immediate) tipEl.setAttribute("data-open", "false");
      else tipEl.setAttribute("data-open", "false");
    }
  }

  function buildTooltipStatusLine(session, state, now, lang) {
    const desc = buildStatusDescriptor(session, state, now, lang);
    if (state === "working") {
      return { state, text: desc.text };
    }
    if (state === "input") {
      return { state, text: desc.title };
    }
    if (state === "ready") {
      return {
        state,
        text: t("Ответ готов · не прочитано", "Response ready · unread", lang)
      };
    }
    if (state === "error") {
      return { state, text: desc.title };
    }
    const ts = session.updatedAt || session.createdAt || 0;
    const rel = formatRelativeActivity(ts, now, lang);
    const exact = formatExactDateTime(ts, lang);
    if (rel && exact) return { state: "idle", text: `${rel} · ${exact}` };
    return { state: "idle", text: rel || exact || "" };
  }

  function collectRowTooltipContext(row, now, lang) {
    const sid = row?.getAttribute?.("data-session-id");
    if (!sid) return null;
    const host = getHost();
    const session = host.sessions?.get(sid) ?? null;
    const inboxBridge = window.__multitoolModInbox;
    const draftsBridge = window.__multitoolModDrafts;

    const titleFromDom = row.querySelector?.("[data-row-title]")?.textContent?.trim() || "";
    const title = session?.title || titleFromDom;

    const link = row.querySelector('a[href*="/session/"]') || row.querySelector("a");
    const route = parseSessionRoute(link?.getAttribute("href"));
    const directory = (route && decodeDirectorySlug(route.dirSlug)) || session?.directory || null;
    const project = inboxBridge?.getProjectForSession?.(sid, directory) ?? null;
    const device = window.__multitoolModGetSessionHostDisplay?.(sid, directory);

    const models = session ? getSessionModels(session) : [];
    const state = resolveSessionState(session);
    const statusLine = session ? buildTooltipStatusLine(session, state, now, lang) : { state: "idle", text: "" };
    const draft = draftsBridge?.getDraftForSession?.(sid) ?? null;

    const data = buildChatTooltipData({
      session,
      title,
      project,
      hostName: device?.name,
      hostKind: device?.kind,
      models,
      state: statusLine.state,
      statusText: statusLine.text,
      draftText: draft?.text || "",
      lang
    });

    return { sid, project, data };
  }

  function createTooltipRowEl(iconHtmlOrNode, text, extraClass = "") {
    const rowEl = document.createElement("div");
    rowEl.className = extraClass ? `mtm-chat-tip-row ${extraClass}` : "mtm-chat-tip-row";

    const iconWrap = document.createElement("span");
    iconWrap.className = "mtm-chat-tip-icon";
    if (typeof iconHtmlOrNode === "string") {
      iconWrap.innerHTML = iconHtmlOrNode;
    } else if (iconHtmlOrNode) {
      iconWrap.appendChild(iconHtmlOrNode);
    }

    const textWrap = document.createElement("span");
    textWrap.className = "mtm-chat-tip-text";
    textWrap.textContent = text;

    rowEl.appendChild(iconWrap);
    rowEl.appendChild(textWrap);
    return rowEl;
  }

  function positionTooltip(row, tip) {
    if (!row || !tip || typeof row.getBoundingClientRect !== "function") return;
    const rowRect = row.getBoundingClientRect();
    const sidebar = row.closest?.('[data-component="sidebar"]');
    const sidebarRect = sidebar && typeof sidebar.getBoundingClientRect === "function" ? sidebar.getBoundingClientRect() : null;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;

    const anchorRight = Math.max(rowRect.right, sidebarRect ? sidebarRect.right : rowRect.right);
    const tipRect = typeof tip.getBoundingClientRect === "function" ? tip.getBoundingClientRect() : { width: 280, height: 150 };
    const tipW = tipRect.width || 280;
    const tipH = tipRect.height || 150;
    const gap = 8;
    const margin = 8;

    let left = anchorRight + gap;
    if (left + tipW > vw - margin) {
      const altLeft = rowRect.left - tipW - gap;
      left = altLeft >= margin ? altLeft : Math.max(margin, vw - tipW - margin);
    }
    const top = Math.max(margin, Math.min(rowRect.top, vh - tipH - margin));

    if (tip.style) {
      tip.style.left = `${Math.round(left)}px`;
      tip.style.top = `${Math.round(top)}px`;
    }
  }

  function renderTooltipForRow(row, now = Date.now(), lang = getLang()) {
    const ctx = collectRowTooltipContext(row, now, lang);
    if (!ctx || !ctx.data.title) {
      hideTooltip(true);
      return;
    }
    const tip = ensureTipEl();
    if (!tip) return;

    const { data } = ctx;
    const spriteReady = isProviderSpriteLoaded() ? "1" : "0";
    // For working rows, omit the ticking seconds from structural renderKey so the spinner never resets
    const statusKeyPart = data.status.state === "working" ? "working" : `${data.status.state}:${data.status.text}`;
    const renderKey = [
      ctx.sid,
      spriteReady,
      data.title,
      data.project.name,
      data.project.isNone ? "1" : "0",
      data.project.worktree,
      ctx.project?.icon?.url || "",
      data.host?.kind || "",
      data.host?.name || "",
      data.branch || "",
      data.currentModel ? `${data.currentModel.providerID}/${data.currentModel.modelID}:${data.currentModel.name}` : "",
      data.earlierLabel || "",
      statusKeyPart,
      data.draftLabel || ""
    ].join("|");

    if (tipRenderKey !== renderKey) {
      tipRenderKey = renderKey;
      const children = [];

      const titleEl = document.createElement("div");
      titleEl.className = "mtm-chat-tip-title";
      titleEl.textContent = data.title;
      children.push(titleEl);

      const rowsWrap = document.createElement("div");
      rowsWrap.className = "mtm-chat-tip-rows";

      // 1. Project
      const projectIcon = createProjectIconEl(ctx.project, 15);
      rowsWrap.appendChild(
        createTooltipRowEl(projectIcon, data.project.name, data.project.isNone ? "is-muted" : "")
      );

      // 2. Host / Machine
      if (data.host) {
        rowsWrap.appendChild(
          createTooltipRowEl(data.host.kind === "remote" ? TIP_SERVER_SVG : TIP_DESKTOP_SVG, data.host.name)
        );
      }

      // 3. Git Branch
      if (data.branch) {
        rowsWrap.appendChild(createTooltipRowEl(TIP_BRANCH_SVG, data.branch, "is-muted"));
      }

      // 4. Current / Latest Model
      if (data.currentModel) {
        rowsWrap.appendChild(
          createTooltipRowEl(
            renderProviderIconHtml(data.currentModel.providerID, "mtm-sidebar-model-letter"),
            data.currentModel.name,
            "is-model"
          )
        );
      }

      // 5. Earlier Models
      if (data.earlierLabel) {
        rowsWrap.appendChild(createTooltipRowEl(TIP_SWITCH_SVG, data.earlierLabel, "is-muted"));
      }

      // 6. Status / Last Activity
      if (data.status.text) {
        const isIdle = data.status.state === "idle";
        const iconHtml = isIdle ? TIP_CLOCK_SVG : statusIconMarkup(data.status.state);
        const statusRowEl = createTooltipRowEl(
          iconHtml,
          data.status.text,
          isIdle ? "is-muted is-status" : `is-status is-state-${data.status.state}`
        );
        statusRowEl.setAttribute("data-mtm-tip-status-row", data.status.state);
        rowsWrap.appendChild(statusRowEl);
      }

      // 7. Unsent Draft
      if (data.draftLabel) {
        rowsWrap.appendChild(createTooltipRowEl(TIP_DRAFT_SVG, data.draftLabel, "is-draft"));
      }

      children.push(rowsWrap);
      if (typeof tip.replaceChildren === "function") {
        tip.replaceChildren(...children);
      } else {
        tip.children = [];
        for (const c of children) tip.appendChild(c);
      }
    } else if (data.status.state === "working") {
      const statusTextEl = tip.querySelector?.('[data-mtm-tip-status-row="working"] .mtm-chat-tip-text');
      if (statusTextEl && statusTextEl.textContent !== data.status.text) {
        statusTextEl.textContent = data.status.text;
      }
    }

    tip.setAttribute("data-open", "true");
    tip.classList?.add?.("is-open");
    tipVisible = true;
    positionTooltip(row, tip);
    if (data.status.state === "working") syncWorkingTimer(true);
  }

  function hasWorkingTooltip() {
    if (!tipVisible || !tipRow) return false;
    const session = getHost().sessions.get(tipRow.getAttribute("data-session-id"));
    return resolveSessionState(session) === "working";
  }

  function updateTooltipStatusTick(now, lang) {
    if (!tipVisible || !tipRow || !tipEl) return;
    if (tipRow.isConnected === false) {
      hideTooltip(true);
      return;
    }
    const sid = tipRow.getAttribute?.("data-session-id");
    if (!sid) return;
    const session = getHost().sessions?.get(sid);
    if (!session) return;
    const state = resolveSessionState(session);
    const line = buildTooltipStatusLine(session, state, now, lang);
    const rowEl = tipEl.querySelector?.("[data-mtm-tip-status-row]");
    if (rowEl && rowEl.getAttribute("data-mtm-tip-status-row") === state) {
      const textEl = rowEl.querySelector?.(".mtm-chat-tip-text");
      if (textEl && textEl.textContent !== line.text) {
        textEl.textContent = line.text;
      }
    } else {
      renderTooltipForRow(tipRow, now, lang);
    }
  }

  function scheduleShowTooltip(row) {
    clearTipTimers();
    if (!row || row.hasAttribute?.("data-renaming") || row.hasAttribute?.("data-menu-open")) {
      hideTooltip(true);
      return;
    }
    const warm = tipVisible || Date.now() - tipLastHiddenAt < TIP_WARM_WINDOW_MS;
    tipRow = row;
    if (warm) {
      renderTooltipForRow(row);
      return;
    }
    tipShowTimer = setTimeout(() => {
      tipShowTimer = null;
      if (tipRow !== row || row.isConnected === false) return;
      renderTooltipForRow(row);
    }, TIP_SHOW_DELAY_MS);
    if (typeof tipShowTimer?.unref === "function") tipShowTimer.unref();
  }

  function findSidebarRow(target) {
    if (!target || typeof target.closest !== "function") return null;
    if (target.closest('[data-mtm-row-actions="true"]')) return null;
    const row = target.closest(SIDEBAR_ROW_SELECTOR);
    if (!row) return null;
    return row;
  }

  function onPointerOver(ev) {
    if (!richTooltipsEnabled) return;
    const row = findSidebarRow(ev.target);
    if (!row) {
      if (ev.target?.closest?.('[data-mtm-row-actions="true"]')) {
        hideTooltip(true);
      }
      return;
    }
    if (row === tipRow && (tipVisible || tipShowTimer)) {
      if (tipHideTimer) {
        clearTimeout(tipHideTimer);
        tipHideTimer = null;
      }
      return;
    }
    scheduleShowTooltip(row);
  }

  function onPointerOut(ev) {
    if (!tipRow) return;
    const nextRow = findSidebarRow(ev.relatedTarget);
    if (nextRow === tipRow) return;
    if (tipShowTimer) {
      clearTimeout(tipShowTimer);
      tipShowTimer = null;
    }
    if (!tipVisible) {
      tipRow = null;
      return;
    }
    if (tipHideTimer) clearTimeout(tipHideTimer);
    tipHideTimer = setTimeout(() => {
      tipHideTimer = null;
      hideTooltip(false);
    }, TIP_HIDE_GRACE_MS);
    if (typeof tipHideTimer?.unref === "function") tipHideTimer.unref();
  }

  function onImmediateHide() {
    hideTooltip(true);
  }

  function onKeyDown(ev) {
    if (ev.key === "Escape") hideTooltip(true);
  }

  document.addEventListener?.("pointerover", onPointerOver, true);
  document.addEventListener?.("pointerout", onPointerOut, true);
  document.addEventListener?.("pointerdown", onImmediateHide, true);
  document.addEventListener?.("contextmenu", onImmediateHide, true);
  document.addEventListener?.("dragstart", onImmediateHide, true);
  document.addEventListener?.("scroll", onImmediateHide, true);
  document.addEventListener?.("keydown", onKeyDown, true);
  window.addEventListener?.("blur", onImmediateHide);

  function syncDom() {
    syncScheduled = false;
    if (!inboxEnabled && !tipVisible) {
      syncWorkingTimer(false);
      return;
    }
    const host = getHost();
    const sessions = host.sessions;
    if (!sessions) return;

    const rows = inboxEnabled ? document.querySelectorAll(SIDEBAR_ROW_SELECTOR) : [];
    const now = Date.now();
    const lang = getLang();
    let anyWorking = false;

    for (const row of rows) {
      const sid = row.getAttribute("data-session-id");
      if (!sid) continue;
      const session = sessions.get(sid);
      if (!session) continue;
      const link = row.querySelector('a[href*="/session/"]') || row.querySelector("a");
      if (!link) continue;

      const state = renderStatusBadge(row, link, session, now, lang);
      if (state === "working") anyWorking = true;
      renderModelsStack(link, session);
    }

    pumpFetchQueue();

    if (tipVisible && tipRow) {
      if (tipRow.isConnected === false || tipRow.hasAttribute?.("data-renaming") || tipRow.hasAttribute?.("data-menu-open")) {
        hideTooltip(true);
      } else {
        renderTooltipForRow(tipRow, now, lang);
      }
    }
    syncWorkingTimer(anyWorking || hasWorkingTooltip());
  }

  function scheduleSync() {
    if (syncScheduled || disposed) return;
    syncScheduled = true;
    requestAnimationFrame(syncDom);
  }

  function removeRowMetadata() {
    document.documentElement.removeAttribute("data-mtm-sidebar-meta");
    for (const row of document.querySelectorAll(SIDEBAR_ROW_SELECTOR)) {
      row.removeAttribute("data-mtm-session-state");
      row.querySelector("[data-mtm-sidebar-status]")?.remove();
      row.querySelector("[data-mtm-sidebar-models]")?.remove();
    }
  }

  function syncInboxState() {
    const next = Boolean(window.__multitoolModInboxEnabled?.());
    if (next === inboxEnabled) return;
    inboxEnabled = next;
    if (inboxEnabled) {
      document.documentElement.setAttribute("data-mtm-sidebar-meta", "true");
    } else {
      removeRowMetadata();
    }
    scheduleSync();
  }

  function applyConfig(config) {
    configReceived = true;
    richTooltipsEnabled = config?.behavior?.richChatTooltips !== false;
    if (!richTooltipsEnabled) hideTooltip(true);
    scheduleSync();
  }

  // Subscribe to SolidJS session updates from main/plugins/sidebar-meta.mjs
  const host = getHost();
  host.onSessionUpdate = (sid) => {
    const session = host.sessions?.get(sid);
    if (session) {
      if (resolveSessionState(session) !== "working") workingSinceMap.delete(sid);
      ingestLiveMessages(session);
    }
    scheduleSync();
  };

  const unsubSprite = onProviderSpriteReady(() => scheduleSync());

  const observer = new MutationObserver(() => scheduleSync());
  observer.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener?.("mtm-inbox-state-changed", syncInboxState);
  const tooltipDataEvents = ["mtm-inbox-projects-changed", "mtm-session-visibility-changed", "mtm-drafts-changed"];
  for (const event of tooltipDataEvents) window.addEventListener?.(event, scheduleSync);
  const unsubscribeConfig = api?.onConfigChanged?.(applyConfig);
  api?.getConfig?.().then((config) => {
    if (!configReceived && !disposed) applyConfig(config);
  }).catch(() => {});

  // Refresh idle relative times every 30s
  idleTickTimer = setInterval(() => {
    tickTimeLabelsOnly("idle");
  }, 30_000);
  if (typeof idleTickTimer?.unref === "function") idleTickTimer.unref();

  syncInboxState();

  return () => {
    disposed = true;
    inboxEnabled = false;
    removeRowMetadata();
    unsubscribeConfig?.();
    unsubSprite();
    observer.disconnect?.();
    clearTipTimers();
    hideTooltip(true);
    tipEl?.remove?.();
    tipEl = null;
    document.removeEventListener?.("pointerover", onPointerOver, true);
    document.removeEventListener?.("pointerout", onPointerOut, true);
    document.removeEventListener?.("pointerdown", onImmediateHide, true);
    document.removeEventListener?.("contextmenu", onImmediateHide, true);
    document.removeEventListener?.("dragstart", onImmediateHide, true);
    document.removeEventListener?.("scroll", onImmediateHide, true);
    document.removeEventListener?.("keydown", onKeyDown, true);
    window.removeEventListener?.("blur", onImmediateHide);
    window.removeEventListener?.("mtm-inbox-state-changed", syncInboxState);
    for (const event of tooltipDataEvents) window.removeEventListener?.(event, scheduleSync);
    if (workingTickTimer) clearInterval(workingTickTimer);
    if (idleTickTimer) clearInterval(idleTickTimer);
    if (saveTimer) clearTimeout(saveTimer);
    workingTickTimer = null;
    idleTickTimer = null;
    saveTimer = null;
    if (host.onSessionUpdate) host.onSessionUpdate = null;
    delete window.__multitoolModSidebarMetaInit;
  };
}
