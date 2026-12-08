import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { shell } from "electron";
import { transformSidebarArchiveChunk } from "./sidebar-archive.mjs";

const MAX_BROWSE_ENTRIES = 120;

function isWindowsPathStyle(p) {
  return process.platform === "win32" || /^[a-zA-Z]:/.test(p) || p.includes("\\");
}

function separatorForPath(p) {
  return isWindowsPathStyle(p) ? "\\" : "/";
}

function stripSurroundingQuotes(raw) {
  const trimmed = String(raw || "").trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function resolveCanonicalPath(p) {
  try {
    return fs.realpathSync.native(p);
  } catch {
    try {
      return fs.realpathSync(p);
    } catch {
      const resolved = path.resolve(p);
      return /^[a-z]:/.test(resolved) ? `${resolved[0].toUpperCase()}${resolved.slice(1)}` : resolved;
    }
  }
}

function expandHomeDir(raw) {
  const trimmed = stripSurroundingQuotes(raw);
  if (trimmed === "~") return os.homedir() + separatorForPath(os.homedir());
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(os.homedir(), trimmed.slice(2)) + (/[\\/]$/.test(trimmed) ? separatorForPath(os.homedir()) : "");
  }
  return trimmed;
}

function hasTrailingSep(p) {
  return /[\\/]$/.test(p);
}

function lastSepIdx(p) {
  return Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
}

function computeParentPath(dirPath) {
  const sep = separatorForPath(dirPath);
  let trimmed = String(dirPath || "").trim();
  while (trimmed.length > 1 && /[\\/]$/.test(trimmed) && !/^[a-zA-Z]:[\\/]$/.test(trimmed)) {
    trimmed = trimmed.slice(0, -1);
  }
  if (trimmed === "/" || /^[a-zA-Z]:[\\/]?$/.test(trimmed)) return null;
  const idx = lastSepIdx(trimmed);
  if (idx < 0) return null;
  if (idx === 0) return "/";
  if (idx === 2 && /^[a-zA-Z]:/.test(trimmed)) return `${trimmed.slice(0, 2)}${sep}`;
  return `${trimmed.slice(0, idx)}${sep}`;
}

export function browseDirectoryPath(rawInput) {
  const expanded = expandHomeDir(rawInput);
  if (!expanded) {
    const home = os.homedir();
    return browseDirectoryPath(home + separatorForPath(home));
  }

  const sep = separatorForPath(expanded);
  let normalized = expanded;
  if (/^[a-zA-Z]:$/.test(normalized)) {
    normalized = `${normalized}${sep}`;
  }

  const trailing = hasTrailingSep(normalized);
  let listDir;
  let prefix = "";
  if (trailing) {
    listDir = normalized;
  } else {
    const idx = lastSepIdx(normalized);
    if (idx < 0) {
      listDir = os.homedir();
      prefix = normalized;
    } else if (idx === 0) {
      listDir = "/";
      prefix = normalized.slice(1);
    } else if (idx === 2 && /^[a-zA-Z]:/.test(normalized)) {
      listDir = `${normalized.slice(0, 2)}${sep}`;
      prefix = normalized.slice(3);
    } else {
      listDir = normalized.slice(0, idx + 1);
      prefix = normalized.slice(idx + 1);
    }
  }

  let exactIsDir = false;
  let resolvedPath = normalized;
  try {
    const st = fs.statSync(normalized);
    if (st.isDirectory()) {
      exactIsDir = true;
      resolvedPath = resolveCanonicalPath(normalized);
    }
  } catch {
  }

  let listDirExists = false;
  try {
    listDirExists = fs.statSync(listDir).isDirectory();
  } catch {
  }

  const listDirResolved = listDirExists ? resolveCanonicalPath(listDir) : listDir;

  const entries = [];
  if (listDirExists) {
    const lowerPrefix = prefix.toLowerCase();
    const showHidden = lowerPrefix.startsWith(".");
    try {
      const dirents = fs.readdirSync(listDir, { withFileTypes: true });
      const prefixMatches = [];
      const subMatches = [];
      for (const entry of dirents) {
        if (!entry.isDirectory()) continue;
        if (!showHidden && entry.name.startsWith(".")) continue;
        const lowerName = entry.name.toLowerCase();
        if (lowerPrefix) {
          if (lowerName.startsWith(lowerPrefix)) {
            prefixMatches.push(entry.name);
          } else if (lowerName.includes(lowerPrefix)) {
            subMatches.push(entry.name);
          }
        } else {
          prefixMatches.push(entry.name);
        }
      }
      const cmp = (a, b) => a.localeCompare(b, undefined, { sensitivity: "base" });
      prefixMatches.sort(cmp);
      subMatches.sort(cmp);

      for (const name of [...prefixMatches, ...subMatches].slice(0, MAX_BROWSE_ENTRIES)) {
        const fullPath = path.join(listDirResolved, name);
        let isGitRepo = false;
        try {
          isGitRepo = fs.existsSync(path.join(fullPath, ".git"));
        } catch {
        }
        entries.push({ name, path: fullPath, isGitRepo });
      }
    } catch {
    }
  }

  const parent = computeParentPath(listDir);

  return {
    ok: listDirExists || exactIsDir,
    input: expanded,
    directory: listDir,
    listDirResolved,
    resolvedPath,
    exactIsDir,
    prefix,
    parent,
    entries
  };
}

/**
 * In-memory protocol patch for `index-*.js` supporting "Sidebar inbox" ("Сайдбар-инбокс"):
 * - Exposes live open projects, project resolution, navigation & project-creation helpers
 *   on `window.__multitoolModInbox`.
 * - Tracks live and persisted prompt drafts via `window.__multitoolModDrafts` with instant
 *   real-time updates and clean deletion (clearing both live composer cache & disk store).
 * - Intercepts `chat.new` (`Ctrl+N`) and sidebar `+` in inbox mode to open the New Chat
 *   Command Palette, and adds `Ctrl+Shift+N` (new chat in current project) and `Ctrl+Alt+N`
 *   (new chat without project) commands.
 * - Unifies HomeChats and all open projects' chats into a single chronological inbox list
 *   with live project filtering.
 */
export function transformSidebarInboxChunk(code) {
  if (!code.includes("SidebarContent") || !code.includes("homeChatSessions")) {
    return { applied: false, skipped: true, code, note: "Not main app bundle" };
  }

  let patched = code;
  const notes = [];

  // 1) PromptProvider / createPromptSession: live draft registry + scanner + cleaner
  const promptSessionAnchorRe =
    /(const\s+actions2\s*=\s*createPromptActions\(setStore2,\s*\([^)]*\)\s*=>\s*\{[\s\S]{0,180}?written\s*=\s*true;\s*(drafts(?:\$\d+)?)\?\.postMessage\(cacheKey\(dir,\s*id2\)\);)(\s*\}\);)/;
  if (promptSessionAnchorRe.test(patched)) {
    patched = patched.replace(
      promptSessionAnchorRe,
      (_m, head, _draftsVar, tail) =>
        `const __mtmSyncDraftNow = (parts) => {\n` +
        `    if (typeof window === "undefined") return;\n` +
        `    window.__multitoolModDrafts?._report?.(dir, id2 || null, parts ?? store2.prompt);\n` +
        `  };\n` +
        `  ${head}\n` +
        `    queueMicrotask(() => __mtmSyncDraftNow(store2.prompt));${tail}`
    );

    const decodeRestoredRe =
      /(if\s*\(Array\.isArray\(decoded\?\.prompt\)\)\s*restored\s*=\s*decoded\.prompt;)/;
    if (decodeRestoredRe.test(patched)) {
      patched = patched.replace(
        decodeRestoredRe,
        (m) =>
          `${m}\n        if (Array.isArray(decoded?.prompt) && typeof window !== "undefined") window.__multitoolModDrafts?._report?.(dir, id2 || null, decoded.prompt);`
      );
    }

    const draftsBroadcastRe =
      /(drafts(?:\$\d+)?\?\.addEventListener\("message",\s*\(event\)\s*=>\s*\{[\s\S]*?\}\);)/;
    if (draftsBroadcastRe.test(patched)) {
      patched = patched.replace(
        draftsBroadcastRe,
        (m) => {
          const cacheVar = m.match(/(\bcache(?:\$\d+)?)\.get\(/)?.[1] || "cache$2";
          const draftsVar = m.match(/\b(drafts(?:\$\d+)?)\?\.addEventListener/)?.[1] || "drafts$1";
          return `${m}\n` +
          `if (typeof window !== "undefined") {\n` +
          `  const __mtmDraftPrefix = "__mtm_draft_";\n` +
          `  const __mtmHomeDraftSlug = "__mtm_home__";\n` +
          `  const __mtmDraftMap = new Map();\n` +
          `  const __mtmParkedDrafts = new Set();\n` +
          `  const __mtmSuppressParkKeys = new Set();\n` +
          `  const __mtmParseRawSid = (rawSid) => {\n` +
          `    if (!rawSid || typeof rawSid !== "string") return { rawSessionId: null, sessionId: null, draftId: null, isUnsent: true };\n` +
          `    if (rawSid.startsWith(__mtmDraftPrefix)) {\n` +
          `      return { rawSessionId: rawSid, sessionId: null, draftId: rawSid.slice(__mtmDraftPrefix.length) || null, isUnsent: true };\n` +
          `    }\n` +
          `    return { rawSessionId: rawSid, sessionId: rawSid, draftId: null, isUnsent: false };\n` +
          `  };\n` +
          `  const __mtmExtractPromptText = (parts) => {\n` +
          `    if (!Array.isArray(parts)) return "";\n` +
          `    let text = "";\n` +
          `    let hasNonText = false;\n` +
          `    for (const part of parts) {\n` +
          `      if (!part || typeof part !== "object") continue;\n` +
          `      if (typeof part.content === "string") text += part.content;\n` +
          `      else if (part.type === "image" || part.type === "attachment" || part.type === "file") hasNonText = true;\n` +
          `    }\n` +
          `    const trimmed = text.replace(/\\s+/g, " ").trim();\n` +
          `    if (trimmed) return trimmed;\n` +
          `    return hasNonText ? "[Вложение]" : "";\n` +
          `  };\n` +
          `  const __mtmEmitDrafts = () => {\n` +
          `    try { window.dispatchEvent(new CustomEvent("mtm-drafts-changed")); } catch {}\n` +
          `  };\n` +
          `  const __mtmReportDraft = (dirSlug, rawSid, parts, updatedAt) => {\n` +
          `    if (!dirSlug || dirSlug === WORKSPACE_KEY$2) return;\n` +
          `    const meta = __mtmParseRawSid(rawSid);\n` +
          `    const key = cacheKey(dirSlug, meta.rawSessionId || void 0);\n` +
          `    const text = __mtmExtractPromptText(parts);\n` +
          `    const prev = __mtmDraftMap.get(key);\n` +
          `    if (!text) {\n` +
          `      const hadParked = __mtmParkedDrafts.delete(key);\n` +
          `      __mtmSuppressParkKeys.delete(key);\n` +
          `      if (prev || hadParked) {\n` +
          `        __mtmDraftMap.delete(key);\n` +
          `        __mtmEmitDrafts();\n` +
          `      }\n` +
          `      return;\n` +
          `    }\n` +
          `    let parkedChanged = false;\n` +
          `    if (meta.isUnsent && !shown.has(key) && !__mtmSuppressParkKeys.has(key) && !__mtmParkedDrafts.has(key)) {\n` +
          `      __mtmParkedDrafts.add(key);\n` +
          `      parkedChanged = true;\n` +
          `    }\n` +
          `    if (prev && prev.text === text && !parkedChanged) return;\n` +
          `    __mtmDraftMap.set(key, {\n` +
          `      key,\n` +
          `      dirSlug,\n` +
          `      rawSessionId: meta.rawSessionId,\n` +
          `      sessionId: meta.sessionId,\n` +
          `      draftId: meta.draftId,\n` +
          `      isHomeDraft: dirSlug === __mtmHomeDraftSlug,\n` +
          `      text,\n` +
          `      updatedAt: updatedAt || Date.now()\n` +
          `    });\n` +
          `    __mtmEmitDrafts();\n` +
          `  };\n` +
          `  const __mtmReadRawPrompt = (raw) => {\n` +
          `    if (!raw || typeof raw !== "string") return null;\n` +
          `    try {\n` +
          `      const parsed = JSON.parse(raw);\n` +
          `      return Array.isArray(parsed?.prompt) ? parsed.prompt : null;\n` +
          `    } catch { return null; }\n` +
          `  };\n` +
          `  window.__multitoolModDrafts = {\n` +
          `    _report: __mtmReportDraft,\n` +
          `    _onLeaveKey: (key) => {\n` +
          `      if (!key) return;\n` +
          `      if (__mtmSuppressParkKeys.has(key)) return;\n` +
          `      const entry = __mtmDraftMap.get(key);\n` +
          `      if (!entry || entry.sessionId || !entry.text) return;\n` +
          `      if (!__mtmParkedDrafts.has(key)) {\n` +
          `        __mtmParkedDrafts.add(key);\n` +
          `        __mtmEmitDrafts();\n` +
          `      }\n` +
          `    },\n` +
          `    _captureNewChatScope: (projectDirectory, paramsDir) => {\n` +
          `      const route = window.__multitoolModRouter?.get?.() || "";\n` +
          `      const qIdx = route.indexOf("?");\n` +
          `      const pathname = qIdx >= 0 ? route.slice(0, qIdx) : route;\n` +
          `      const search = qIdx >= 0 ? route.slice(qIdx) : "";\n` +
          `      const m = search.match(/[?&]draft=([^&]+)/);\n` +
          `      let tok = null;\n` +
          `      if (m && m[1]) {\n` +
          `        try { tok = decodeURIComponent(m[1]) || null; } catch { tok = m[1] || null; }\n` +
          `      }\n` +
          `      if (tok && window.__multitoolModInboxEnabled?.()) {\n` +
          `        const dirSlug = !paramsDir && pathname === "/" ? __mtmHomeDraftSlug : (paramsDir || (projectDirectory ? base64Encode(projectDirectory) : null));\n` +
          `        if (dirSlug) return { dirSlug, rawSessionId: __mtmDraftPrefix + tok };\n` +
          `      }\n` +
          `      const fallbackDir = paramsDir || (projectDirectory ? base64Encode(projectDirectory) : null);\n` +
          `      return fallbackDir ? { dirSlug: fallbackDir, rawSessionId: null } : null;\n` +
          `    },\n` +
          `    _markSubmitting: (scope) => {\n` +
          `      if (!scope?.dirSlug) return;\n` +
          `      const k = cacheKey(scope.dirSlug, scope.rawSessionId || void 0);\n` +
          `      __mtmSuppressParkKeys.add(k);\n` +
          `      setTimeout(() => __mtmSuppressParkKeys.delete(k), 2000);\n` +
          `    },\n` +
          `    _unmarkSubmitting: (scope) => {\n` +
          `      if (!scope?.dirSlug) return;\n` +
          `      __mtmSuppressParkKeys.delete(cacheKey(scope.dirSlug, scope.rawSessionId || void 0));\n` +
          `    },\n` +
          `    listDrafts: () =>\n` +
          `      [...__mtmDraftMap.values()]\n` +
          `        .map((entry) => ({\n` +
          `          ...entry,\n` +
          `          parked: entry.sessionId ? true : __mtmParkedDrafts.has(entry.key)\n` +
          `        }))\n` +
          `        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),\n` +
          `    getDraftForSession: (sid) => {\n` +
          `      if (!sid) return null;\n` +
          `      for (const entry of __mtmDraftMap.values()) {\n` +
          `        if (entry.sessionId === sid && entry.text) return entry;\n` +
          `      }\n` +
          `      return null;\n` +
          `    },\n` +
          `    scanDirSlugs: async (dirSlugs) => {\n` +
          `      if (!Array.isArray(dirSlugs) || !window.api?.storeKeys || !window.api?.storeGet) return;\n` +
          `      const seenStores = new Set();\n` +
          `      let changed = false;\n` +
          `      await Promise.all(dirSlugs.map(async (dirSlug) => {\n` +
          `        if (!dirSlug || dirSlug === WORKSPACE_KEY$2) return;\n` +
          `        const target = Persist.workspace(dirSlug, "prompt");\n` +
          `        const storeName = target.storage;\n` +
          `        if (!storeName || seenStores.has(storeName)) return;\n` +
          `        seenStores.add(storeName);\n` +
          `        try {\n` +
          `          const keys = await window.api.storeKeys(storeName);\n` +
          `          if (!Array.isArray(keys)) return;\n` +
          `          for (const k of keys) {\n` +
          `            let rawSid = null;\n` +
          `            if (k === "workspace:prompt") {\n` +
          `              rawSid = null;\n` +
          `            } else if (k.startsWith("session:") && k.endsWith(":prompt")) {\n` +
          `              rawSid = k.slice("session:".length, -":prompt".length);\n` +
          `              if (!rawSid) continue;\n` +
          `            } else {\n` +
          `              continue;\n` +
          `            }\n` +
          `            const meta = __mtmParseRawSid(rawSid);\n` +
          `            const raw = await window.api.storeGet(storeName, k).catch(() => null);\n` +
          `            const parts = __mtmReadRawPrompt(raw);\n` +
          `            const text = __mtmExtractPromptText(parts);\n` +
          `            const cKey = cacheKey(dirSlug, meta.rawSessionId || void 0);\n` +
          `            const prev = __mtmDraftMap.get(cKey);\n` +
          `            if (text) {\n` +
          `              let parkedNow = false;\n` +
          `              if (meta.isUnsent && !shown.has(cKey) && !__mtmSuppressParkKeys.has(cKey) && !__mtmParkedDrafts.has(cKey)) {\n` +
          `                __mtmParkedDrafts.add(cKey);\n` +
          `                parkedNow = true;\n` +
          `              }\n` +
          `              if (!prev || prev.text !== text || parkedNow) {\n` +
          `                __mtmDraftMap.set(cKey, {\n` +
          `                  key: cKey,\n` +
          `                  dirSlug,\n` +
          `                  rawSessionId: meta.rawSessionId,\n` +
          `                  sessionId: meta.sessionId,\n` +
          `                  draftId: meta.draftId,\n` +
          `                  isHomeDraft: dirSlug === __mtmHomeDraftSlug,\n` +
          `                  text,\n` +
          `                  updatedAt: prev?.updatedAt || Date.now()\n` +
          `                });\n` +
          `                changed = true;\n` +
          `              }\n` +
          `            } else if (prev) {\n` +
          `              __mtmDraftMap.delete(cKey);\n` +
          `              __mtmParkedDrafts.delete(cKey);\n` +
          `              changed = true;\n` +
          `            }\n` +
          `          }\n` +
          `        } catch {}\n` +
          `      }));\n` +
          `      if (changed) __mtmEmitDrafts();\n` +
          `    },\n` +
          `    clearDraft: async (dirSlug, rawSessionId) => {\n` +
          `      if (!dirSlug) return;\n` +
          `      const sid = rawSessionId || void 0;\n` +
          `      const cKey = cacheKey(dirSlug, sid);\n` +
          `      __mtmSuppressParkKeys.delete(cKey);\n` +
          `      const cached = ${cacheVar}.get(cKey);\n` +
          `      if (cached?.value?.reset) {\n` +
          `        try { cached.value.reset(); } catch {}\n` +
          `      }\n` +
          `      const target = Persist.scoped(dirSlug, sid, "prompt");\n` +
          `      try {\n` +
          `        if (window.api?.storeDelete && target.storage) {\n` +
          `          await window.api.storeDelete(target.storage, target.key);\n` +
          `          for (const leg of target.legacyStorageNames ?? []) {\n` +
          `            await window.api.storeDelete(leg, target.key).catch(() => {});\n` +
          `          }\n` +
          `        }\n` +
          `      } catch {}\n` +
          `      __mtmDraftMap.delete(cKey);\n` +
          `      __mtmParkedDrafts.delete(cKey);\n` +
          `      ${draftsVar}?.postMessage(cKey);\n` +
          `      __mtmEmitDrafts();\n` +
          `    }\n` +
          `  };\n` +
          `}`;
        }
      );
      notes.push("PromptProvider drafts bridge");
    }

    // 1b) PromptProvider: isolate each new chat via `?draft=<token>` and park unsent drafts on leave
    const promptKeyRe =
      /const\s+key2\s*=\s*createMemo\(\(\)\s*=>\s*cacheKey\(props\.directory\s*\?\?\s*params\.dir\s*\?\?\s*WORKSPACE_KEY\$2,\s*params\.id\)\);[\s\S]*?const\s+session\s*=\s*createMemo\(\(\)\s*=>\s*load2\(props\.directory\s*\?\?\s*params\.dir\s*\?\?\s*WORKSPACE_KEY\$2,\s*params\.id\)\);/;
    if (promptKeyRe.test(patched)) {
      patched = patched.replace(
        promptKeyRe,
        () =>
          `const __mtmLoc = useLocation();\n` +
          `    const __mtmDraftToken = createMemo(() => {\n` +
          `      if (params.id) return void 0;\n` +
          `      if (typeof window === "undefined" || !window.__multitoolModInboxEnabled?.()) return void 0;\n` +
          `      const m = (__mtmLoc.search || "").match(/[?&]draft=([^&]+)/);\n` +
          `      if (!m || !m[1]) return void 0;\n` +
          `      try { return decodeURIComponent(m[1]) || void 0; } catch { return m[1] || void 0; }\n` +
          `    });\n` +
          `    const __mtmResolvedDir = createMemo(() => {\n` +
          `      const tok = __mtmDraftToken();\n` +
          `      if (tok && !params.dir && __mtmLoc.pathname === "/") return "__mtm_home__";\n` +
          `      return props.directory ?? params.dir ?? WORKSPACE_KEY$2;\n` +
          `    });\n` +
          `    const __mtmResolvedId = createMemo(() => {\n` +
          `      if (params.id) return params.id;\n` +
          `      const tok = __mtmDraftToken();\n` +
          `      return tok ? \`__mtm_draft_\${tok}\` : void 0;\n` +
          `    });\n` +
          `    const key2 = createMemo(() => cacheKey(__mtmResolvedDir(), __mtmResolvedId()));\n` +
          `    const [commenting, setCommenting] = createSignal();\n` +
          `    createComputed(() => {\n` +
          `      const current2 = key2();\n` +
          `      if (untrack(commenting) !== current2) setCommenting(void 0);\n` +
          `    });\n` +
          `    createComputed(() => {\n` +
          `      const current2 = key2();\n` +
          `      shown.set(current2, (shown.get(current2) ?? 0) + 1);\n` +
          `      onCleanup(() => {\n` +
          `        const left2 = (shown.get(current2) ?? 1) - 1;\n` +
          `        if (left2) shown.set(current2, left2);\n` +
          `        else {\n` +
          `          shown.delete(current2);\n` +
          `          if (typeof window !== "undefined") window.__multitoolModDrafts?._onLeaveKey?.(current2);\n` +
          `        }\n` +
          `      });\n` +
          `    });\n` +
          `    const session = createMemo(() => load2(__mtmResolvedDir(), __mtmResolvedId()));`
      );
      notes.push("PromptProvider per-draft slots & leave-to-park");
    }

    // 1c) PromptInput submit: capture & cleanly delete the originating new-chat draft upon send
    const submitNewSessionRe = /const\s+isNewSession\s*=\s*!params\.id;/;
    const submitNavRe = /navigate\(`\/\$\{base64Encode\(sessionDirectory\)\}\/session\/\$\{session\.id\}`\);/;
    const submitClearRe = /(const\s+clearInput\s*=\s*\(\)\s*=>\s*\{[\s\S]{0,240}?prompt\.reset\(\);)/;
    if (submitNewSessionRe.test(patched) && submitNavRe.test(patched) && submitClearRe.test(patched)) {
      patched = patched.replace(
        submitNewSessionRe,
        () =>
          `const isNewSession = !params.id;\n` +
          `    const __mtmSubmitDraftScope = isNewSession && typeof window !== "undefined" ? window.__multitoolModDrafts?._captureNewChatScope?.(projectDirectory, params.dir) ?? null : null;`
      );
      patched = patched.replace(
        submitNavRe,
        (m) =>
          `if (__mtmSubmitDraftScope && typeof window !== "undefined") window.__multitoolModDrafts?._markSubmitting?.(__mtmSubmitDraftScope);\n` +
          `        ${m}`
      );
      patched = patched.replace(
        submitClearRe,
        (_m, prefix) =>
          `${prefix}\n` +
          `      if (__mtmSubmitDraftScope && typeof window !== "undefined") void window.__multitoolModDrafts?.clearDraft?.(__mtmSubmitDraftScope.dirSlug, __mtmSubmitDraftScope.rawSessionId);`
      );
      notes.push("PromptInput submit draft cleanup");
    }
  }

  // 2) SidebarBody: omit "projects" section and keep "chats" Fold open while Sidebar Inbox is active
  const bodySectionsRe =
    /const\s+sections\s*=\s*createMemo\(\(\)\s*=>\s*layout\.sidebar\.sections\(\)\.filter\(\((id\d*)\)\s*=>\s*\1\s*!==\s*"pinned"\s*\|\|\s*props\.pinnedSessions\(\)\.length\s*>\s*0\s*\|\|\s*pinnable\(drag\.item\(\)\?\.kind\)\)\);/;
  if (!bodySectionsRe.test(patched)) {
    return { applied: false, code, note: "SidebarBody sections anchor not found" };
  }
  patched = patched.replace(
    bodySectionsRe,
    `const [__mtmBodyInboxRev, __mtmSetBodyInboxRev] = createSignal(0);\n` +
      `  if (typeof window !== "undefined") {\n` +
      `    const __mtmOnBodyInbox = () => __mtmSetBodyInboxRev((v) => v + 1);\n` +
      `    window.addEventListener("mtm-inbox-state-changed", __mtmOnBodyInbox);\n` +
      `    onCleanup(() => window.removeEventListener("mtm-inbox-state-changed", __mtmOnBodyInbox));\n` +
      `  }\n` +
      `  const sections = createMemo(() => {\n` +
      `    __mtmBodyInboxRev();\n` +
      `    const __mtmInboxOn = typeof window !== "undefined" && Boolean(window.__multitoolModInboxEnabled?.());\n` +
      `    return layout.sidebar.sections().filter(($1) => {\n` +
      `      if (__mtmInboxOn && $1 === "projects") return false;\n` +
      `      return $1 !== "pinned" || props.pinnedSessions().length > 0 || pinnable(drag.item()?.kind);\n` +
      `    });\n` +
      `  });`
  );
  notes.push("SidebarBody sections filter");

  const foldOpenRe =
    /(createComponent\(Fold,\s*\{\s*get\s+open\(\)\s*\{\s*)return\s+!layout\.sidebar\.collapsed\(section\.id\);/;
  if (foldOpenRe.test(patched)) {
    patched = patched.replace(
      foldOpenRe,
      `$1__mtmBodyInboxRev();\n` +
        `              if (section.id === "chats" && typeof window !== "undefined" && window.__multitoolModInboxEnabled?.()) return true;\n` +
        `              return !layout.sidebar.collapsed(section.id);`
    );
    notes.push("SidebarBody chats Fold open");
  }

  // 2b) SidebarBody: pin top search/actions SidebarSection above `sidebar-scroll` so it never scrolls with chats
  const pinTopBarRe =
    /(var\s+(_el\$[\w$]+)\s*=\s*_tmpl\$[\w$]+\(\),\s*(_el\$[\w$]+)\s*=\s*\2\.firstChild,\s*(_el\$[\w$]+)\s*=\s*\3\.nextSibling,\s*(_el\$[\w$]+)\s*=\s*\4\.firstChild;[\s\S]{0,420}?use\(\(el\)\s*=>\s*scroller\s*=\s*el,\s*\5\);\s*)insert\(\5,\s*(createComponent\(SidebarSection,\s*\{[\s\S]{0,2800}?createComponent\(SchedulesSidebarRow,\s*\{\}\)[\s\S]{0,120}?\}\)),\s*null\);/;
  if (pinTopBarRe.test(patched)) {
    patched = patched.replace(
      pinTopBarRe,
      (_m, prefix, _el16, _el17, el18, el19, sectionComp) => `${prefix}insert(${el18}, ${sectionComp}, ${el19});`
    );
    notes.push("SidebarBody pinned top search bar");
  }

  // 3) Intercept `chat.new` (`mod+n`) + register `mod+shift+n` (current project) & `mod+alt+n` (no project)
  const chatNewCmdRe =
    /(\{\s*id:\s*"chat\.new",\s*telemetry:\s*"chat\.new",\s*title:\s*language\.t\("sidebar\.chat\.new"\),\s*category:\s*language\.t\("command\.category\.session"\),\s*keybind:\s*"mod\+n",\s*onSelect:\s*\(\)\s*=>\s*navigateWithSidebarReset\("\/"\)\s*\})/;
  if (chatNewCmdRe.test(patched)) {
    patched = patched.replace(
      chatNewCmdRe,
      `{\n` +
        `        id: "chat.new",\n` +
        `        telemetry: "chat.new",\n` +
        `        title: language.t("sidebar.chat.new"),\n` +
        `        category: language.t("command.category.session"),\n` +
        `        keybind: "mod+n",\n` +
        `        onSelect: () => {\n` +
        `          if (typeof window !== "undefined" && window.__multitoolModInboxEnabled?.() && typeof window.__multitoolModOpenNewChatPalette === "function") {\n` +
        `            window.__multitoolModOpenNewChatPalette();\n` +
        `            return;\n` +
        `          }\n` +
        `          navigateWithSidebarReset("/");\n` +
        `        }\n` +
        `      },\n` +
        `      {\n` +
        `        id: "chat.new.in",\n` +
        `        title: language.locale?.() === "en" ? "New chat in..." : "Новый чат в...",\n` +
        `        category: language.t("command.category.session"),\n` +
        `        keywords: "new chat project новый чат проект",\n` +
        `        onSelect: () => {\n` +
        `          if (typeof window !== "undefined" && typeof window.__multitoolModOpenNewChatPalette === "function") {\n` +
        `            window.__multitoolModOpenNewChatPalette();\n` +
        `            return;\n` +
        `          }\n` +
        `          navigateWithSidebarReset("/");\n` +
        `        }\n` +
        `      },\n` +
        `      {\n` +
        `        id: "chat.new.currentProject",\n` +
        `        title: language.locale?.() === "en" ? "New chat in current project" : "Новый чат в текущем проекте",\n` +
        `        category: language.t("command.category.session"),\n` +
        `        keybind: "mod+shift+n",\n` +
        `        onSelect: () => {\n` +
        `          if (typeof window !== "undefined" && window.__multitoolModInbox?.openNewChatInCurrentProject) {\n` +
        `            window.__multitoolModInbox.openNewChatInCurrentProject();\n` +
        `            return;\n` +
        `          }\n` +
        `          navigateWithSidebarReset("/");\n` +
        `        }\n` +
        `      },\n` +
        `      {\n` +
        `        id: "chat.new.noProject",\n` +
        `        title: language.locale?.() === "en" ? "New chat without project" : "Новый чат без проекта",\n` +
        `        category: language.t("command.category.session"),\n` +
        `        keybind: "mod+alt+n",\n` +
        `        onSelect: () => {\n` +
        `          if (typeof window !== "undefined" && window.__multitoolModInbox?.openNewChatNoProject) {\n` +
        `            window.__multitoolModInbox.openNewChatNoProject();\n` +
        `            return;\n` +
        `          }\n` +
        `          navigateWithSidebarReset("/");\n` +
        `        }\n` +
        `      }`
    );
    notes.push("chat.new shortcuts & palette hook");
  }

  // 3b) Make stock `listedInSidebar` case-insensitive on Windows so newly opened projects
  // with different drive/folder casing are never misclassified into `layout.homeChats` ("No project").
  const listedInSidebarRe =
    /function\s+listedInSidebar\((chat\w*),\s*(homeChats\w*),\s*(projects\w*)\)\s*\{\s*if\s*\(\2\.some\(\((\w+)\)\s*=>\s*\4\.sessionID\s*===\s*\1\.sessionID\)\)\s*return\s*true;\s*const\s+(\w+)\s*=\s*pathKey\(\1\.directory\);\s*return\s+\3\.some\(\s*\((\w+)\)\s*=>\s*pathKey\(\6\.worktree\)\s*===\s*\5\s*\|\|\s*!!\6\.sandboxes\?\.some\(\((\w+)\)\s*=>\s*pathKey\(\7\)\s*===\s*\5\)\s*\);\s*\}/;
  if (listedInSidebarRe.test(patched)) {
    patched = patched.replace(
      listedInSidebarRe,
      (_m, chatVar, homeChatsVar, projectsVar, itemVar, keyVar, projVar, sbVar) =>
        `function listedInSidebar(${chatVar}, ${homeChatsVar}, ${projectsVar}) {\n` +
        `  if (${homeChatsVar}.some((${itemVar}) => ${itemVar}.sessionID === ${chatVar}.sessionID)) return true;\n` +
        `  const ${keyVar} = foldedPathKey(${chatVar}.directory);\n` +
        `  return ${projectsVar}.some(\n` +
        `    (${projVar}) => foldedPathKey(${projVar}.worktree) === ${keyVar} || !!${projVar}.sandboxes?.some((${sbVar}) => foldedPathKey(${sbVar}) === ${keyVar})\n` +
        `  );\n` +
        `}`
    );
    notes.push("listedInSidebar foldedPathKey");
  }

  // 4) Layout: build reactive unified inbox list + project resolver + draft scanner + bridge API
  const sidebarContentAnchorRe = /const\s+sidebarContent\s*=\s*\(mobile\)\s*=>\s*createComponent\(SidebarContent,\s*\{/;
  if (!sidebarContentAnchorRe.test(patched)) {
    return { applied: false, code, note: "sidebarContent anchor not found" };
  }

  const layoutInboxBridge =
    `const [__mtmInboxRev, __mtmSetInboxRev] = createSignal(0);\n` +
    `  if (typeof window !== "undefined") {\n` +
    `    const __mtmOnInbox = () => __mtmSetInboxRev((v) => v + 1);\n` +
    `    window.addEventListener("mtm-inbox-state-changed", __mtmOnInbox);\n` +
    `    window.addEventListener("mtm-session-visibility-changed", __mtmOnInbox);\n` +
    `    onCleanup(() => {\n` +
    `      window.removeEventListener("mtm-inbox-state-changed", __mtmOnInbox);\n` +
    `      window.removeEventListener("mtm-session-visibility-changed", __mtmOnInbox);\n` +
    `    });\n` +
    `  }\n` +
    `  const __mtmInboxEnabled = createMemo(() => {\n` +
    `    __mtmInboxRev();\n` +
    `    return typeof window !== "undefined" && Boolean(window.__multitoolModInboxEnabled?.());\n` +
    `  });\n` +
    `  const __mtmInboxFilter = createMemo(() => {\n` +
    `    __mtmInboxRev();\n` +
    `    return typeof window !== "undefined" ? (window.__multitoolModInboxFilter?.() ?? null) : null;\n` +
    `  });\n` +
    `  const __mtmInboxLoadedDirs = new Set();\n` +
    `  createEffect(() => {\n` +
    `    if (!__mtmInboxEnabled()) return;\n` +
    `    for (const p of projects()) {\n` +
    `      if (!p?.worktree) continue;\n` +
    `      onCleanup(globalSync.retain(p.worktree));\n` +
    `      const st = globalSync.readChild(p.worktree)?.[0];\n` +
    `      if (!__mtmInboxLoadedDirs.has(p.worktree) && st?.status !== "complete") {\n` +
    `        __mtmInboxLoadedDirs.add(p.worktree);\n` +
    `        globalSync.child(p.worktree, { bootstrap: true });\n` +
    `        void globalSync.project.loadSessions(p.worktree);\n` +
    `      }\n` +
    `    }\n` +
    `  });\n` +
    `  const __mtmResolveProject = (directory, sessionID) => {\n` +
    `    const list = projects();\n` +
    `    if (sessionID && list.length) {\n` +
    `      const mapped = homeChatProjects().get(sessionID);\n` +
    `      if (mapped) {\n` +
    `        const mappedKey = foldedPathKey(mapped);\n` +
    `        const hit = list.find((p) => foldedPathKey(p.worktree) === mappedKey);\n` +
    `        if (hit) return hit;\n` +
    `      }\n` +
    `    }\n` +
    `    if (!directory) return null;\n` +
    `    const dirKey = foldedPathKey(directory);\n` +
    `    for (const p of list) {\n` +
    `      if (foldedPathKey(p.worktree) === dirKey) return p;\n` +
    `      if (Array.isArray(p.sandboxes) && p.sandboxes.some((sb) => foldedPathKey(sb) === dirKey)) return p;\n` +
    `    }\n` +
    `    const childStore = globalSync.readChild(directory)?.[0];\n` +
    `    const childProjId = childStore?.project;\n` +
    `    if (childProjId && childProjId !== "global") {\n` +
    `      const meta = globalSync.data.project.find((item) => item.id === childProjId);\n` +
    `      if (meta?.worktree) {\n` +
    `        const metaKey = foldedPathKey(meta.worktree);\n` +
    `        const hit = list.find((p) => foldedPathKey(p.worktree) === metaKey);\n` +
    `        if (hit) return hit;\n` +
    `      }\n` +
    `    }\n` +
    `    const parent = chatFolderParent(directory);\n` +
    `    if (parent) {\n` +
    `      const parentKey = foldedPathKey(parent);\n` +
    `      const hit = list.find((p) => foldedPathKey(p.worktree) === parentKey);\n` +
    `      if (hit) return hit;\n` +
    `    }\n` +
    `    if (!levelKeptByApp(directory)) {\n` +
    `      const pending = server.projects.list().find((p) => p?.worktree && foldedPathKey(p.worktree) === dirKey);\n` +
    `      if (pending) return pending;\n` +
    `    }\n` +
    `    return null;\n` +
    `  };\n` +
    `  const __mtmMatchesInboxFilter = (session) => {\n` +
    `    const filter = __mtmInboxFilter();\n` +
    `    if (!filter) return true;\n` +
    `    const proj = __mtmResolveProject(session.directory, session.id);\n` +
    `    if (filter === "__none__") return !proj;\n` +
    `    return Boolean(proj && foldedPathKey(proj.worktree) === foldedPathKey(filter));\n` +
    `  };\n` +
    `  const __mtmInboxSessions = createMemo(() => {\n` +
    `    if (!__mtmInboxEnabled()) return homeChatSessions();\n` +
    `    __mtmInboxRev();\n` +
    `    const collected = [...homeChatRows()];\n` +
    `    const seen = new Set(collected.map((s) => s.id));\n` +
    `    for (const p of projects()) {\n` +
    `      const st = globalSync.readChild(p.worktree)?.[0];\n` +
    `      if (!st) continue;\n` +
    `      for (const s of sortedRootSessions(st, sortNow())) {\n` +
    `        if (seen.has(s.id)) continue;\n` +
    `        if (layout.pinnedSessions.isPinned(s.directory, s.id)) continue;\n` +
    `        if (typeof window !== "undefined" && window.__multitoolModIsSessionVisible?.(s.id) === false) continue;\n` +
    `        seen.add(s.id);\n` +
    `        collected.push(s);\n` +
    `      }\n` +
    `    }\n` +
    `    return sortedSidebarSessions(uniqueSidebarSessions(collected).filter(__mtmMatchesInboxFilter), sortNow());\n` +
    `  });\n` +
    `  const __mtmVisiblePinnedSessions = createMemo(() => {\n` +
    `    const base = pinnedSessions();\n` +
    `    if (!__mtmInboxEnabled()) return base;\n` +
    `    return base.filter(__mtmMatchesInboxFilter);\n` +
    `  });\n` +
    `  const __mtmScanKnownDrafts = () => {\n` +
    `    if (typeof window === "undefined" || !window.__multitoolModDrafts?.scanDirSlugs) return;\n` +
    `    const slugs = new Set(["__mtm_home__"]);\n` +
    `    const pendingHome = homeChatFolders.pending?.();\n` +
    `    if (pendingHome) slugs.add(base64Encode(pendingHome));\n` +
    `    for (const p of projects()) {\n` +
    `      if (p?.worktree) slugs.add(base64Encode(p.worktree));\n` +
    `      for (const sb of p?.sandboxes ?? []) if (sb) slugs.add(base64Encode(sb));\n` +
    `    }\n` +
    `    for (const c of layout.homeChats.list()) {\n` +
    `      if (c?.directory) slugs.add(base64Encode(c.directory));\n` +
    `    }\n` +
    `    for (const pin of layout.pinnedSessions.list()) {\n` +
    `      if (pin?.directory) slugs.add(base64Encode(pin.directory));\n` +
    `    }\n` +
    `    if (slugs.size > 0) void window.__multitoolModDrafts.scanDirSlugs([...slugs]);\n` +
    `  };\n` +
    `  const __mtmNewDraftQuery = () => (__mtmInboxEnabled() ? \`?draft=\${Date.now().toString(36)}\${Math.random().toString(36).slice(2, 6)}\` : "");\n` +
    `  const __mtmFocusComposerSoon = () => {\n` +
    `    if (typeof document === "undefined" || typeof requestAnimationFrame !== "function") return;\n` +
    `    requestAnimationFrame(() => {\n` +
    `      const ed = document.querySelector('[data-component="prompt-input"] [contenteditable="true"], [contenteditable="true"][role="textbox"]');\n` +
    `      if (ed && typeof ed.focus === "function") ed.focus();\n` +
    `    });\n` +
    `  };\n` +
    `  if (typeof window !== "undefined") {\n` +
    `    const __mtmInboxApi = {\n` +
    `      getProjects: () => projects().map((p) => ({\n` +
    `        worktree: p.worktree,\n` +
    `        name: displayName(p),\n` +
    `        icon: p.icon || null\n` +
    `      })),\n` +
    `      getCurrentProjectWorktree: () => currentProject()?.worktree || null,\n` +
    `      getPendingHomeDir: () => homeChatFolders.pending?.() || null,\n` +
    `      isHomeChatDirectory: (directory) => {\n` +
    `        if (!directory) return false;\n` +
    `        const key = pathKey(directory);\n` +
    `        const pending = homeChatFolders.pending?.();\n` +
    `        if (pending && pathKey(pending) === key) return true;\n` +
    `        return layout.homeChats.list().some((c) => pathKey(c.directory) === key);\n` +
    `      },\n` +
    `      getProjectForSession: (sessionID, directory) => {\n` +
    `        const p = __mtmResolveProject(directory, sessionID);\n` +
    `        return p ? { worktree: p.worktree, name: displayName(p), icon: p.icon || null } : null;\n` +
    `      },\n` +
    `      getProjectForDirectory: (directory) => {\n` +
    `        const p = __mtmResolveProject(directory, null);\n` +
    `        return p ? { worktree: p.worktree, name: displayName(p), icon: p.icon || null } : null;\n` +
    `      },\n` +
    `      hasNoProjectChats: () => {\n` +
    `        for (const s of homeChatRows()) {\n` +
    `          if (!__mtmResolveProject(s.directory, s.id)) return true;\n` +
    `        }\n` +
    `        return false;\n` +
    `      },\n` +
    `      openProject: () => {\n` +
    `        command2.trigger("project.open");\n` +
    `      },\n` +
    `      editProject: (directory) => {\n` +
    `        if (!directory) return false;\n` +
    `        const dirKey = foldedPathKey(directory);\n` +
    `        const target =\n` +
    `          __mtmResolveProject(directory, null) ||\n` +
    `          projects().find((p) => foldedPathKey(p.worktree) === dirKey) ||\n` +
    `          layout.projects.list().find((p) => foldedPathKey(p.worktree) === dirKey);\n` +
    `        if (!target) return false;\n` +
    `        trackAction("project.edit.open", "sidebar");\n` +
    `        showEditProjectDialog(target);\n` +
    `        return true;\n` +
    `      },\n` +
    `      openGlobalSearch: () => {\n` +
    `        command2.trigger("file.open");\n` +
    `      },\n` +
    `      openNewChatByDirSlug: (dirSlug) => {\n` +
    `        const q = __mtmNewDraftQuery();\n` +
    `        if (!dirSlug) navigateWithSidebarReset(\`/\${q}\`);\n` +
    `        else navigateWithSidebarReset(\`/\${dirSlug}/session\${q}\`);\n` +
    `        __mtmFocusComposerSoon();\n` +
    `      },\n` +
    `      openNewChatInProject: (directory) => {\n` +
    `        const q = __mtmNewDraftQuery();\n` +
    `        if (!directory) {\n` +
    `          navigateWithSidebarReset(\`/\${q}\`);\n` +
    `          __mtmFocusComposerSoon();\n` +
    `          return;\n` +
    `        }\n` +
    `        const dirKey = foldedPathKey(directory);\n` +
    `        const existing =\n` +
    `          layout.projects.list().find((p) => foldedPathKey(p.worktree) === dirKey) ||\n` +
    `          server.projects.list().find((p) => p?.worktree && foldedPathKey(p.worktree) === dirKey);\n` +
    `        const target = existing?.worktree || projectRoot(directory) || directory;\n` +
    `        const targetKey = foldedPathKey(target);\n` +
    `        if (!levelKeptByApp(target)) {\n` +
    `          for (const chat of layout.homeChats.list()) {\n` +
    `            if (chat?.sessionID && chat.directory && foldedPathKey(chat.directory) === targetKey) {\n` +
    `              layout.homeChats.remove(chat.sessionID);\n` +
    `            }\n` +
    `          }\n` +
    `        }\n` +
    `        void openProject(target, false);\n` +
    `        globalSync.child(target, { bootstrap: true });\n` +
    `        server.projects.touch(target);\n` +
    `        navigateWithSidebarReset(\`/\${base64Encode(target)}/session\${q}\`);\n` +
    `        __mtmFocusComposerSoon();\n` +
    `      },\n` +
    `      openNewChatNoProject: () => {\n` +
    `        navigateWithSidebarReset(\`/\${__mtmNewDraftQuery()}\`);\n` +
    `        __mtmFocusComposerSoon();\n` +
    `      },\n` +
    `      openNewChatInCurrentProject: () => {\n` +
    `        const q = __mtmNewDraftQuery();\n` +
    `        const cur = currentProject()?.worktree;\n` +
    `        if (cur) {\n` +
    `          server.projects.touch(cur);\n` +
    `          navigateWithSidebarReset(\`/\${base64Encode(cur)}/session\${q}\`);\n` +
    `          __mtmFocusComposerSoon();\n` +
    `          return;\n` +
    `        }\n` +
    `        const filter = __mtmInboxFilter();\n` +
    `        if (filter && filter !== "__none__") {\n` +
    `          const filterKey = foldedPathKey(filter);\n` +
    `          const hit = projects().find((p) => foldedPathKey(p.worktree) === filterKey);\n` +
    `          if (hit) {\n` +
    `            server.projects.touch(hit.worktree);\n` +
    `            navigateWithSidebarReset(\`/\${base64Encode(hit.worktree)}/session\${q}\`);\n` +
    `            __mtmFocusComposerSoon();\n` +
    `            return;\n` +
    `          }\n` +
    `        }\n` +
    `        navigateWithSidebarReset(\`/\${q}\`);\n` +
    `        __mtmFocusComposerSoon();\n` +
    `      },\n` +
    `      navigateToRoute: (route) => {\n` +
    `        if (typeof route === "string" && route.startsWith("/")) navigateWithSidebarReset(route);\n` +
    `      },\n` +
    `      scanDrafts: __mtmScanKnownDrafts\n` +
    `    };\n` +
    `    window.__multitoolModInbox = __mtmInboxApi;\n` +
    `    createEffect(() => {\n` +
    `      projects();\n` +
    `      homeChatRows();\n` +
    `      pinnedSessions();\n` +
    `      homeChatFolders.generation?.();\n` +
    `      window.dispatchEvent(new CustomEvent("mtm-inbox-projects-changed"));\n` +
    `      if (__mtmInboxEnabled()) __mtmScanKnownDrafts();\n` +
    `    });\n` +
    `    onCleanup(() => {\n` +
    `      if (window.__multitoolModInbox === __mtmInboxApi) delete window.__multitoolModInbox;\n` +
    `    });\n` +
    `  }\n` +
    `  const sidebarContent = (mobile) => createComponent(SidebarContent, {`;

  patched = patched.replace(sidebarContentAnchorRe, layoutInboxBridge);
  notes.push("Layout inbox bridge");

  // 5) Wire SidebarContent props to use __mtmVisiblePinnedSessions, __mtmInboxSessions & New Chat palette
  const pinnedPropRe = /(\n\s+)pinnedSessions,(\n\s+pinnedLabel:)/;
  if (pinnedPropRe.test(patched)) {
    patched = patched.replace(pinnedPropRe, `$1pinnedSessions: __mtmVisiblePinnedSessions,$2`);
    notes.push("SidebarContent pinnedSessions");
  }

  const renderPinnedListRe = /(renderPinnedSession:[\s\S]*?get list\(\)\s*\{\s*)return pinnedSessions\(\);/;
  if (renderPinnedListRe.test(patched)) {
    patched = patched.replace(renderPinnedListRe, `$1return __mtmVisiblePinnedSessions();`);
  }

  const homeChatsPropRe = /(\n\s+)homeChats:\s*homeChatSessions,(\n\s+)homeChatLimit,/;
  if (homeChatsPropRe.test(patched)) {
    patched = patched.replace(
      homeChatsPropRe,
      `$1homeChats: __mtmInboxSessions,$2homeChatLimit: () => __mtmInboxEnabled() ? Number.MAX_SAFE_INTEGER : homeChatLimit(),`
    );
    notes.push("SidebarContent homeChats/limit");
  }

  const homeExpandedPropRe = /(\n\s+)homeChatsExpanded,(\n\s+onLoadMoreHomeChats:)/;
  if (homeExpandedPropRe.test(patched)) {
    patched = patched.replace(
      homeExpandedPropRe,
      `$1homeChatsExpanded: () => __mtmInboxEnabled() ? false : homeChatsExpanded(),$2`
    );
  }

  const renderHomeListRe = /(renderHomeChat:[\s\S]*?get list\(\)\s*\{\s*)return homeChatSessions\(\);/;
  if (renderHomeListRe.test(patched)) {
    patched = patched.replace(renderHomeListRe, `$1return __mtmInboxSessions();`);
  }

  const onOpenHomeRe = /onOpenHome:\s*\(\)\s*=>\s*\{\s*navigateWithSidebarReset\("\/"\);\s*\},/;
  if (onOpenHomeRe.test(patched)) {
    patched = patched.replace(
      onOpenHomeRe,
      `onOpenHome: () => {\n` +
        `      if (typeof window !== "undefined" && window.__multitoolModInboxEnabled?.() && typeof window.__multitoolModOpenNewChatPalette === "function") {\n` +
        `        window.__multitoolModOpenNewChatPalette();\n` +
        `        return;\n` +
        `      }\n` +
        `      navigateWithSidebarReset("/");\n` +
        `    },`
    );
    notes.push("SidebarContent onOpenHome palette");
  }

  const archive = transformSidebarArchiveChunk(patched);
  notes.push(archive.applied ? "Sidebar archive section and actions" : "Sidebar archive anchors not found");
  patched = archive.code;

  // 6) Sidebar Inbox chat card context menu: add "Copy path" ("Копировать путь")
  const copyRowPropsRe = /(get showDelete\(\)\s*\{\s*return !props\.level;\s*\},)/;
  const copyMenuSlotRe = /(\}\), )(createComponent\(Show,\s*\{\s*get when\(\)\s*\{\s*return props\.showDelete;)/;
  const copyContextSlotRe = /(sessionProps:\s*\{\s*navList:\s*currentSessions,)/;
  if (copyRowPropsRe.test(patched) && copyMenuSlotRe.test(patched) && copyContextSlotRe.test(patched)) {
    patched = patched
      .replace(
        copyRowPropsRe,
        `$1\n    get copyPath() {\n      return props.copyPath;\n    },`
      )
      .replace(
        copyMenuSlotRe,
        `$1createComponent(Show, {\n      get when() { return props.copyPath && props.session?.directory; },\n      get children() {\n        return createComponent(CopyMenuItem, {\n          icon: "folder-copy",\n          get label() { return language.t("session.header.open.copyPath"); },\n          action: "chat.path.copy",\n          surface: "sidebar",\n          copy: () => props.copyPath(props.session),\n          onError: (error) => showToast({\n            variant: "error",\n            title: language.t("common.requestFailed"),\n            description: String(error)\n          })\n        });\n      }\n    }), $2`
      )
      .replace(
        copyContextSlotRe,
        `$1\n      get copyPath() {\n        if (__mtmInboxEnabled()) return (session) => {\n          const raw = typeof session?.directory === "string" ? session.directory : "";\n          const slash = raw.startsWith("mtm-peer://") ? raw.indexOf("/", 11) : -1;\n          const dir = slash > 11 ? raw.slice(slash + 1) : raw;\n          return navigator.clipboard.writeText(dir);\n        };\n      },`
      );
    notes.push("Sidebar chat context menu Copy path");
  }

  return {
    applied: true,
    code: patched,
    note: `Enabled Sidebar Inbox unified chat list, drafts & project palette (${notes.join(", ")})`
  };
}

/**
 * In-memory protocol patch for `dialog-global-search-*.js` (`Ctrl+K` panel):
 * - When Sidebar Inbox is active, surfaces "Новый чат в..." (`chat.new.in`) right in
 *   default suggestions and command search (replacing duplicate stock `chat.new`).
 */
export function transformGlobalSearchChunk(code) {
  if (!code.includes("DialogGlobalSearch") || !code.includes("createCommandEntries")) {
    return { applied: false, skipped: true, code, note: "Not global search chunk" };
  }

  let patched = code;
  const notes = [];

  const allowedRe =
    /const\s+allowed\s*=\s*createMemo\(\(\)\s*=>\s*input\.command\.options\.filter\(\(option\)\s*=>\s*!option\.disabled\s*&&\s*!option\.id\.startsWith\("suggested\."\)\s*&&\s*option\.id\s*!==\s*"file\.open"\s*&&\s*option\.id\s*!==\s*"session\.previous"\s*&&\s*option\.id\s*!==\s*"session\.next"\)\);/;
  if (allowedRe.test(patched)) {
    patched = patched.replace(
      allowedRe,
      () =>
        `const allowed = createMemo(() => {\n` +
        `    const __mtmInboxOn = typeof window !== "undefined" && Boolean(window.__multitoolModInboxEnabled?.());\n` +
        `    return input.command.options.filter((option) => {\n` +
        `      if (option.disabled || option.id.startsWith("suggested.") || option.id === "file.open" || option.id === "session.previous" || option.id === "session.next") return false;\n` +
        `      if (__mtmInboxOn && option.id === "chat.new") return false;\n` +
        `      if (!__mtmInboxOn && option.id === "chat.new.in") return false;\n` +
        `      return true;\n` +
        `    }).map((option) => (__mtmInboxOn && option.id === "chat.new.in" && !option.keybind ? { ...option, keybind: "mod+n" } : option));\n` +
        `  });`
    );
    notes.push("commandEntries chat.new.in");
  }

  const suggestionsRe =
    /const\s+suggestions\s*=\s*createMemo\(\(\)\s*=>\s*localSessions\(\)\.slice\(0,\s*3\)\);/;
  if (suggestionsRe.test(patched)) {
    patched = patched.replace(
      suggestionsRe,
      () =>
        `const suggestions = createMemo(() => {\n` +
        `    const base = localSessions().slice(0, 3);\n` +
        `    if (typeof window !== "undefined" && window.__multitoolModInboxEnabled?.()) {\n` +
        `      const newChatIn = commandEntries.list().find((entry) => entry.option?.id === "chat.new.in");\n` +
        `      if (newChatIn) return [newChatIn, ...base];\n` +
        `    }\n` +
        `    return base;\n` +
        `  });`
    );
    notes.push("suggestions chat.new.in");
  }

  if (notes.length === 0) {
    return { applied: false, code, note: "DialogGlobalSearch anchors not found" };
  }

  return {
    applied: true,
    code: patched,
    note: `Added "New chat in..." command to Ctrl+K global search (${notes.join(", ")})`
  };
}

/**
 * In-memory protocol patch for `session-*.js`:
 * - Ensures the `/new` (`session.new`) command opens a fresh independent draft slot
 *   rather than jumping back into an existing unsent draft.
 */
export function transformSessionNewChunk(code) {
  const sessionNewRe =
    /(id:\s*"session\.new",[\s\S]{0,220}?onSelect:\s*\(\)\s*=>\s*)navigate\(`\/\$\{params\.dir\}\/session`\)/;
  if (!sessionNewRe.test(code)) {
    return { applied: false, skipped: true, code, note: "session.new anchor not found" };
  }
  const patched = code.replace(
    sessionNewRe,
    (_m, prefix) =>
      `${prefix}(typeof window !== "undefined" && window.__multitoolModInboxEnabled?.() && window.__multitoolModInbox?.openNewChatByDirSlug ? window.__multitoolModInbox.openNewChatByDirSlug(params.dir) : navigate(\`/\${params.dir}/session\`))`
  );
  return {
    applied: true,
    code: patched,
    note: "Routed /new (session.new) to fresh independent draft slot"
  };
}

export function createSidebarInboxPlugin() {
  return {
    id: "sidebar-inbox",
    name: "Sidebar Inbox",
    version: "0.2.0",
    description:
      "Unifies sidebar chats across all projects with project filter popover, New Chat command palette + path browser, saved drafts in sidebar, per-row project labels, and chat header project breadcrumb.",

    setup({ protocol, ipc }) {
      protocol.addChunkPatch({
        id: "desktop-sidebar-inbox",
        match: /^\/assets\/index-[^/]+\.js$/,
        transform: transformSidebarInboxChunk
      });

      protocol.addChunkPatch({
        id: "desktop-global-search-new-chat-in",
        match: /^\/assets\/dialog-global-search-[^/]+\.js$/,
        transform: transformGlobalSearchChunk
      });

      protocol.addChunkPatch({
        id: "desktop-session-new-fresh-draft",
        match: /^\/assets\/session-[^/]+\.js$/,
        transform: transformSessionNewChunk
      });

      ipc.handleMod("mod:inbox:browse-path", (_event, inputPath) => {
        return browseDirectoryPath(inputPath);
      });

      ipc.handleMod("mod:inbox:open-in-explorer", async (_event, dirPath) => {
        const target = typeof dirPath === "string" && dirPath.trim() ? expandHomeDir(dirPath) : os.homedir();
        try {
          if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
            await shell.openPath(target);
            return { ok: true };
          }
          const parent = computeParentPath(target);
          if (parent && fs.existsSync(parent)) {
            await shell.openPath(parent);
            return { ok: true };
          }
        } catch {
        }
        await shell.openPath(os.homedir());
        return { ok: true };
      });
    }
  };
}
