function patchSidebarEdge(code) {
  if (!code.includes('data-component=sidebar-nav-desktop')) return { skipped: true };

  const edits = [
    [
      "peek state",
      /^  const peekSidebar = \(peek\) => \{\r?\n    clearTimeout\(peekTimer\);/m,
      `  const sidebarPeekSources = new Map();
  const clearSidebarPeek = (keepOverlays = false) => {
    clearTimeout(peekTimer);
    for (const [source, overlay] of sidebarPeekSources) {
      if (!keepOverlays || !overlay) sidebarPeekSources.delete(source);
    }
    if (sidebarPeekSources.size) return;
    setSidebarPeek(false);
    setState("peekSnap", false);
  };
  const peekSidebar = (active, source = "toggle", overlay = false) => {
    if (layout.sidebar.opened()) return;
    if (active) {
      if (sidebarPeekSources.has(source)) return;
      sidebarPeekSources.set(source, overlay);
    } else if (!sidebarPeekSources.delete(source)) return;
    const peek = sidebarPeekSources.size > 0;
    clearTimeout(peekTimer);`
    ],
    [
      "peek animation",
      /requestAnimationFrame\(\(\) => requestAnimationFrame\(\(\) => setState\("peekSnap", false\)\)\);/,
      `requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!sidebarPeek()) setState("peekSnap", false);
      }));`
    ],
    [
      "manual toggle",
      /    setSidebarPeek\(false\);\r?\n    setState\("peekSnap", false\);(?=\r?\n  \}, \{\r?\n    defer: true\r?\n  \}\)\);\r?\n  const sidebarShown)/,
      "    clearSidebarPeek();"
    ],
    [
      "dialog hold",
      /^(  const sidebarShown = createMemo\(\(\) => layout\.sidebar\.opened\(\) \|\| sidebarPeek\(\)\);)$/m,
      `$1
  const withSidebarDialogPeek = async (load, openDialog) => {
    const hold = sidebarPeek() ? Symbol("sidebar dialog") : null;
    const release = () => {
      if (hold) peekSidebar(false, hold);
    };
    if (hold) peekSidebar(true, hold, true);
    let shown = false;
    try {
      openDialog(await load(), (content, onClose) => {
        dialog.show(() => {
          if (hold) onCleanup(release);
          return content();
        }, onClose);
        shown = true;
      });
    } finally {
      if (!shown) release();
    }
  };`
    ],
    ...["settings", "usage"].map((kind) => [
      `${kind} dialog launcher`,
      new RegExp(
        `^    void (__vitePreload\\(\\(\\) => import\\("\\./dialog-${kind}-[^"]+\\.js"\\), [^\\r\\n]+?\\))\\.then\\(\\((\\w+)\\) => (\\{\\r?\\n      if [^\\r\\n]+\\r?\\n)      dialog\\.show\\(`,
        "m"
      ),
      "    void withSidebarDialogPeek(() => $1, ($2, show) => $3      show("
    ]),
    [
      "desktop sidebar listeners",
      /^( +)([\w$]+)\.addEventListener\("pointerleave", \(\) => peekSidebar\(false\)\);\r?\n +\2\.addEventListener\("pointerenter", \(\) => \{\r?\n +if \(sidebarPeek\(\)\) peekSidebar\(true\);\r?\n +\}\);/m,
      `$1$2.addEventListener("pointerleave", () => peekSidebar(false, "panel"));
$1$2.addEventListener("pointerenter", () => {
$1  if (sidebarPeek()) peekSidebar(true, "panel");
$1});
$1$2.addEventListener("focusin", (event) => {
$1  if (sidebarPeek()) peekSidebar(event.target.matches(":focus-visible"), "focus");
$1});
$1$2.addEventListener("focusout", (event) => {
$1  if (!$2.contains(event.relatedTarget)) peekSidebar(false, "focus");
$1});
$1const sidebarEdge = mountModSidebarEdge($2, {
$1  opened: layout.sidebar.opened,
$1  peek: (active) => peekSidebar(active, "edge"),
$1  holdMenu: (active) => {
$1    if (!active || sidebarPeek()) peekSidebar(active, "menu", true);
$1  },
$1  clearPeek: () => clearSidebarPeek(true)
$1});
$1createRenderEffect(() => {
$1  $2.inert = !sidebarShown();
$1  if (layout.sidebar.opened()) sidebarEdge.clear();
$1});
$1onCleanup(() => {
$1  sidebarEdge.dispose();
$1  clearSidebarPeek();
$1});`
    ]
  ];

  for (const [label, anchor] of edits) {
    const matches = [...code.matchAll(new RegExp(anchor.source, `${anchor.flags}g`))];
    if (matches.length !== 1) {
      return { applied: false, code, note: `Expected one ${label} anchor, found ${matches.length}` };
    }
  }

  let patched = code;
  for (const [, anchor, replacement] of edits) {
    patched = patched.replace(anchor, replacement);
  }
  return {
    applied: true,
    code: `import { mountSidebarEdge as mountModSidebarEdge } from "/__mod__/plugins/sidebar-edge.js";\n${patched}`,
    note: "Connected the window edge to the native desktop sidebar peek"
  };
}

export function createSidebarEdgePlugin() {
  return {
    id: "sidebar-edge",
    name: "Sidebar Edge Peek",
    version: "0.1.0",
    description: "Temporarily shows the hidden sidebar at the left edge of the window.",

    setup({ protocol }) {
      protocol.addChunkPatch({
        id: "desktop-sidebar-edge",
        match: /^\/assets\/index-[^/]+\.js$/,
        transform: patchSidebarEdge
      });
    }
  };
}
