/**
 * In-memory protocol patch for `index-*.js` powering Sidebar Meta:
 * - Exposes reactive per-session status (waiting_question / waiting_permission /
 *   working / error / unread-ready / idle), last-activity timestamp, turn messages,
 *   provider sprite URL, and a lightweight message fetcher on
 *   `window.__multitoolModSidebarMetaHost`.
 * - Tags the stock `SessionStatus` node with `data-mtm-stock-status="true"` so
 *   CSS can cleanly replace it with the rich top-right status badge without
 *   duplicating indicators or shifting row padding.
 */

import { findProviderSprite } from "./model-picker.mjs";

const SESSION_STATUS_RE =
  /(const\s+SessionStatus\s*=\s*\(props\)\s*=>\s*createComponent\(Show,\s*\{[\s\S]{0,360}?get\s+children\(\)\s*\{\s*var\s+(_el\$[\w$]+)\s*=\s*_tmpl\$[\w$]+\(\);)/;

const SESSION_ITEM_HEAD_RE =
  /(const\s+SessionItem\s*=\s*\(props\)\s*=>\s*\{\s*[\s\S]{0,280}?const\s+globalSync\s*=\s*useGlobalSync\(\);)/;

const SESSION_ITEM_WORKING_RE =
  /(const\s+isWorking\s*=\s*createMemo\(\(\)\s*=>\s*\{\s*return\s+isSidebarSessionWorking\(\{[\s\S]{0,220}?\}\);\s*\}\);)/;

const SESSION_ITEM_ACTIONS_RE =
  /(get\s+when\(\)\s*\{\s*return\s+memo\$1\(\(\)\s*=>\s*!!\(!props\.level\s*&&\s*!shortcut\(\)\)\)\(\)\s*&&\s*!renaming\(\);\s*\},\s*get\s+children\(\)\s*\{\s*var\s+(_el\$[\w$]+)\s*=\s*_tmpl\$[\w$]+\(\);)/;

const SESSION_ITEM_ROW_PAD_RE =
  /(\{\s*)"pr-7":\s*statusVisible\(\)\s*&&\s*!renaming\(\),(\s*"!pr-11":\s*!!shortcut\(\)\s*&&\s*!renaming\(\),)\s*"!pr-\[60px\]":\s*\(!!props\.mobile\s*\|\|\s*menu\(\)\)\s*&&\s*!props\.level\s*&&\s*!shortcut\(\)\s*&&\s*!renaming\(\),\s*"group-hover\/session:!pr-\[60px\]\s+group-focus-within\/session:!pr-\[60px\]":\s*!props\.mobile\s*&&\s*!props\.level\s*&&\s*!shortcut\(\)\s*&&\s*!renaming\(\)(\s*\})/;

export function transformSidebarMetaChunk(code, { sprite } = {}) {
  if (!code.includes("const SessionItem =") || !code.includes("const SessionStatus =")) {
    return { applied: false, skipped: true, code, note: "Not main app bundle" };
  }

  let patched = code;
  const notes = [];

  if (!SESSION_STATUS_RE.test(patched)) {
    return { applied: false, code, note: "SessionStatus anchor not found" };
  }
  patched = patched.replace(
    SESSION_STATUS_RE,
    (_m, head, elVar) => `${head}\n    ${elVar}.setAttribute("data-mtm-stock-status", "true");`
  );
  notes.push("SessionStatus marker");

  if (!SESSION_ITEM_HEAD_RE.test(patched) || !SESSION_ITEM_WORKING_RE.test(patched)) {
    return { applied: false, code, note: "SessionItem anchors not found" };
  }
  if (!SESSION_ITEM_ACTIONS_RE.test(patched) || !SESSION_ITEM_ROW_PAD_RE.test(patched)) {
    return { applied: false, code, note: "SessionItem actions/padding anchors not found" };
  }

  patched = patched.replace(
    SESSION_ITEM_ACTIONS_RE,
    (_m, head, elVar) => `${head}\n        ${elVar}.setAttribute("data-mtm-row-actions", "true");`
  );
  patched = patched.replace(
    SESSION_ITEM_ROW_PAD_RE,
    (stockPadding, open, shortcutEntry, close) =>
      `(__mtmRowInboxEnabled() ? ${open}${shortcutEntry.trimStart()}${close} : ${stockPadding})`
  );
  notes.push("SessionItem overlay actions (no shift)");

  const spriteExpr = sprite ? `new URL(${JSON.stringify(sprite)}, import.meta.url).href` : "null";

  patched = patched.replace(
    SESSION_ITEM_HEAD_RE,
    (_m, head) =>
      `const [__mtmRowInboxEnabled, __mtmSetRowInboxEnabled] = createSignal(false);\n` +
      `if (typeof window !== "undefined") {\n` +
      `  const syncRowInbox = () => __mtmSetRowInboxEnabled(Boolean(window.__multitoolModInboxEnabled?.()));\n` +
      `  window.addEventListener("mtm-inbox-state-changed", syncRowInbox);\n` +
      `  syncRowInbox();\n` +
      `}\n` +
      `${head}\n  const __mtmGlobalSDK = useGlobalSDK();`
  );

  patched = patched.replace(
    SESSION_ITEM_WORKING_RE,
    (_m, workingBlock) =>
      `${workingBlock}\n` +
      `  const __mtmSpriteUrl = ${spriteExpr};\n` +
      `  createEffect(() => {\n` +
      `    if (typeof window === "undefined") return;\n` +
      `    const sid = props.session.id;\n` +
      `    const dir = props.session.directory;\n` +
      `    const task = globalSync.data.session_task[sid];\n` +
      `    const store2 = sessionStore();\n` +
      `    const hasQuestion =\n` +
      `      task?.status === "waiting_question" ||\n` +
      `      Boolean(sessionQuestionRequest(store2?.session ?? [], store2?.question ?? {}, sid));\n` +
      `    const hasApproval =\n` +
      `      !hasQuestion && (\n` +
      `        task?.status === "waiting_permission" ||\n` +
      `        Boolean(sessionPermissionRequest(store2?.session ?? [], store2?.permission ?? {}, sid, (item22) => {\n` +
      `          return !permission.autoResponds(item22, dir);\n` +
      `        }))\n` +
      `      );\n` +
      `    const working = isWorking();\n` +
      `    const error = hasError();\n` +
      `    const unseen = unseenCount();\n` +
      `    const ownUpdated = props.session.time?.updated ?? props.session.time?.created ?? 0;\n` +
      `    const acted = typeof actedAt === "function" ? actedAt(sid, ownUpdated) : void 0;\n` +
      `    const updatedAt = acted ?? ownUpdated;\n` +
      `    const titleText =\n` +
      `      typeof sessionTitleLabel === "function"\n` +
      `        ? sessionTitleLabel(props.session.title, language.t)\n` +
      `        : (props.session.title || "");\n` +
      `    const branch = typeof store2?.vcs?.branch === "string" && store2.vcs.branch ? store2.vcs.branch : null;\n` +
      `    const rawMessages = store2?.message?.[sid];\n` +
      `    const messages = Array.isArray(rawMessages)\n` +
      `      ? rawMessages.map((m) => ({\n` +
      `          role: m?.role ?? null,\n` +
      `          providerID: m?.role === "assistant" ? (m?.providerID ?? null) : (m?.model?.providerID ?? null),\n` +
      `          modelID: m?.role === "assistant" ? (m?.modelID ?? null) : (m?.model?.modelID ?? null),\n` +
      `          created: typeof m?.time?.created === "number" ? m.time.created : null,\n` +
      `          completed: typeof m?.time?.completed === "number" ? m.time.completed : null,\n` +
      `          finish: m?.finish ?? null,\n` +
      `          hasError: Boolean(m?.error)\n` +
      `        }))\n` +
      `      : null;\n` +
      `    const statusObj = store2?.session_status?.[sid] ?? null;\n` +
      `    const host = (window.__multitoolModSidebarMetaHost = window.__multitoolModSidebarMetaHost || {});\n` +
      `    if (!host.spriteUrl && __mtmSpriteUrl) host.spriteUrl = __mtmSpriteUrl;\n` +
      `    host.fetchSessionMessages = async (directory, sessionID, limit = 50) => {\n` +
      `      const res = await __mtmGlobalSDK.client.session.messages(\n` +
      `        { directory, sessionID, limit },\n` +
      `        { signal: AbortSignal.timeout(6000) }\n` +
      `      );\n` +
      `      const list = (res?.data ?? []).filter((x) => !!x?.info?.id).map((x) => {\n` +
      `        const m = x.info;\n` +
      `        return {\n` +
      `          role: m?.role ?? null,\n` +
      `          providerID: m?.role === "assistant" ? (m?.providerID ?? null) : (m?.model?.providerID ?? null),\n` +
      `          modelID: m?.role === "assistant" ? (m?.modelID ?? null) : (m?.model?.modelID ?? null),\n` +
      `          created: typeof m?.time?.created === "number" ? m.time.created : null,\n` +
      `          completed: typeof m?.time?.completed === "number" ? m.time.completed : null,\n` +
      `          finish: m?.finish ?? null,\n` +
      `          hasError: Boolean(m?.error)\n` +
      `        };\n` +
      `      });\n` +
      `      const hasMore = Boolean(res?.response?.headers?.get?.("x-next-cursor"));\n` +
      `      return { messages: list, hasMore };\n` +
      `    };\n` +
      `    host.resolveModelName = (providerID, modelID) => {\n` +
      `      const all = store2?.provider?.all ?? globalSync.data.provider?.all ?? [];\n` +
      `      const prov = all.find((p) => p?.id === providerID);\n` +
      `      const modelName = modelID ? prov?.models?.[modelID]?.name : null;\n` +
      `      return modelName || modelID || prov?.name || providerID || "";\n` +
      `    };\n` +
      `    if (!host.sessions) host.sessions = new Map();\n` +
      `    host.sessions.set(sid, {\n` +
      `      id: sid,\n` +
      `      directory: dir,\n` +
      `      title: titleText,\n` +
      `      branch,\n` +
      `      hasQuestion,\n` +
      `      hasApproval,\n` +
      `      isWorking: working,\n` +
      `      hasError: error,\n` +
      `      unseenCount: unseen,\n` +
      `      updatedAt,\n` +
      `      createdAt: props.session.time?.created ?? 0,\n` +
      `      task: task\n` +
      `        ? {\n` +
      `            status: task.status ?? null,\n` +
      `            updated: typeof task.updated === "number" ? task.updated : null,\n` +
      `            started:\n` +
      `              typeof task.started === "number"\n` +
      `                ? task.started\n` +
      `                : typeof task.startedAt === "number"\n` +
      `                  ? task.startedAt\n` +
      `                  : typeof task.created === "number"\n` +
      `                    ? task.created\n` +
      `                    : null\n` +
      `          }\n` +
      `        : null,\n` +
      `      statusType: statusObj?.type ?? null,\n` +
      `      messages\n` +
      `    });\n` +
      `    if (typeof host.onSessionUpdate === "function") {\n` +
      `      host.onSessionUpdate(sid);\n` +
      `    }\n` +
      `  });`
  );
  notes.push("SessionItem live metadata bridge");

  return {
    applied: true,
    code: patched,
    note: `Enabled sidebar session status, elapsed time, activity & models bridge (${notes.join(", ")})`
  };
}

export function createSidebarMetaPlugin() {
  return {
    id: "sidebar-meta",
    name: "Sidebar Session Metadata",
    version: "0.1.0",
    description:
      "Exposes live per-session status, working duration, last activity time, and used models for sidebar chat rows.",

    setup({ protocol, asarPath }) {
      const sprite = findProviderSprite(asarPath);
      protocol.addChunkPatch({
        id: "desktop-sidebar-meta",
        match: /^\/assets\/index-[^/]+\.js$/,
        transform: (code) => transformSidebarMetaChunk(code, { sprite })
      });
    }
  };
}
