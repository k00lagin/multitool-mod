/**
 * In-memory protocol patch for `index-*.js` supporting "Sidebar inbox" ("Сайдбар-инбокс"):
 * - Exposes live open projects, project resolution for any session/directory, and `openProject()`
 *   on `window.__multitoolModInbox`.
 * - When Sidebar Inbox mode is enabled, merges HomeChats and all open projects' chats into a single
 *   chronologically sorted inbox list (auto-loading collapsed projects' sessions too), applies the
 *   active project filter from `window.__multitoolModInboxFilter()`, hides the separate collapsible
 *   Projects section, and keeps the unified list always expanded.
 * - When disabled, restores 100% stock MultiTool sidebar behavior reactively without restart.
 */

export function transformSidebarInboxChunk(code) {
  if (!code.includes("SidebarContent") || !code.includes("homeChatSessions")) {
    return { applied: false, skipped: true, code, note: "Not main app bundle" };
  }

  let patched = code;
  const notes = [];

  // 1) SidebarBody: omit "projects" section and keep "chats" Fold open while Sidebar Inbox is active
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

  // 2) Layout: build reactive unified inbox list + project resolver + bridge API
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
    `    if (!list.length) return null;\n` +
    `    if (sessionID) {\n` +
    `      const mapped = homeChatProjects().get(sessionID);\n` +
    `      if (mapped) {\n` +
    `        const hit = list.find((p) => pathKey(p.worktree) === pathKey(mapped));\n` +
    `        if (hit) return hit;\n` +
    `      }\n` +
    `    }\n` +
    `    if (!directory) return null;\n` +
    `    const dirKey = pathKey(directory);\n` +
    `    for (const p of list) {\n` +
    `      if (pathKey(p.worktree) === dirKey) return p;\n` +
    `      if (Array.isArray(p.sandboxes) && p.sandboxes.some((sb) => pathKey(sb) === dirKey)) return p;\n` +
    `    }\n` +
    `    const parent = chatFolderParent(directory);\n` +
    `    if (parent) {\n` +
    `      const parentKey = foldedPathKey(parent);\n` +
    `      const hit = list.find((p) => foldedPathKey(p.worktree) === parentKey);\n` +
    `      if (hit) return hit;\n` +
    `    }\n` +
    `    return null;\n` +
    `  };\n` +
    `  const __mtmMatchesInboxFilter = (session) => {\n` +
    `    const filter = __mtmInboxFilter();\n` +
    `    if (!filter) return true;\n` +
    `    const proj = __mtmResolveProject(session.directory, session.id);\n` +
    `    if (filter === "__none__") return !proj;\n` +
    `    return Boolean(proj && pathKey(proj.worktree) === pathKey(filter));\n` +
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
    `  if (typeof window !== "undefined") {\n` +
    `    const __mtmInboxApi = {\n` +
    `      getProjects: () => projects().map((p) => ({\n` +
    `        worktree: p.worktree,\n` +
    `        name: displayName(p),\n` +
    `        icon: p.icon || null\n` +
    `      })),\n` +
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
    `      }\n` +
    `    };\n` +
    `    window.__multitoolModInbox = __mtmInboxApi;\n` +
    `    createEffect(() => {\n` +
    `      projects();\n` +
    `      homeChatRows();\n` +
    `      window.dispatchEvent(new CustomEvent("mtm-inbox-projects-changed"));\n` +
    `    });\n` +
    `    onCleanup(() => {\n` +
    `      if (window.__multitoolModInbox === __mtmInboxApi) delete window.__multitoolModInbox;\n` +
    `    });\n` +
    `  }\n` +
    `  const sidebarContent = (mobile) => createComponent(SidebarContent, {`;

  patched = patched.replace(sidebarContentAnchorRe, layoutInboxBridge);
  notes.push("Layout inbox bridge");

  // 3) Wire SidebarContent props to use __mtmVisiblePinnedSessions & __mtmInboxSessions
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

  return {
    applied: true,
    code: patched,
    note: `Enabled Sidebar Inbox unified chat list & project bridge (${notes.join(", ")})`
  };
}

export function createSidebarInboxPlugin() {
  return {
    id: "sidebar-inbox",
    name: "Sidebar Inbox",
    version: "0.1.0",
    description:
      "Unifies sidebar chats across all projects with project filter popover, per-row project labels, and chat header project breadcrumb.",

    setup({ protocol }) {
      protocol.addChunkPatch({
        id: "desktop-sidebar-inbox",
        match: /^\/assets\/index-[^/]+\.js$/,
        transform: transformSidebarInboxChunk
      });
    }
  };
}
