/**
 * In-memory protocol patcher for `index-*.js` that enables opening the
 * SessionContextUsage ("Контекст") popover on mouse hover like a tooltip,
 * without stealing focus from the composer and while suppressing the
 * redundant small percentage tooltip when hover mode is active.
 */

export function patchContextTooltip(code) {
  if (!code.includes("function SessionContextUsage(")) {
    return { applied: false, skipped: true, code, note: "Not main app bundle" };
  }

  const edits = [
    [
      "Popover splitProps",
      /(function Popover\(props\) \{[\s\S]{0,200}?splitProps\(props, \[[^\]]*"focusPanel")(\]\);)/,
      `$1, "suppressAutoFocus", "onContentPointerEnter", "onContentPointerLeave"$2`
    ],
    [
      "Popover content focus & hover hooks",
      /(onOpenAutoFocus: \(event\) => \{\r?\n\s*if \(!local\.focusPanel\) return;\r?\n\s*event\.preventDefault\(\);\r?\n\s*state2\.contentRef\?\.focus\(\{\r?\n\s*preventScroll: true\r?\n\s*\}\);\r?\n\s*\},\r?\n\s*onCloseAutoFocus: \(event\) => \{\r?\n\s*if \(state2\.dismiss === "outside"\) event\.preventDefault\(\);\r?\n\s*setState\("dismiss", null\);\r?\n\s*\},)/,
      `onPointerEnter: (event) => local.onContentPointerEnter?.(event),
    onPointerLeave: (event) => local.onContentPointerLeave?.(event),
    onOpenAutoFocus: (event) => {
      if (local.suppressAutoFocus) {
        event.preventDefault();
        return;
      }
      if (!local.focusPanel) return;
      event.preventDefault();
      state2.contentRef?.focus({
        preventScroll: true
      });
    },
    onCloseAutoFocus: (event) => {
      if (state2.dismiss === "outside" || local.suppressAutoFocus) event.preventDefault();
      setState("dismiss", null);
    },`
    ],
    [
      "SessionContextUsage signal hook",
      /(function SessionContextUsage\(props\) \{[\s\S]{0,350}?const \[(\w+), (\w+)\] = createSignal\(false\);)/,
      `$1
  const __mtmContextHover = createModContextTooltip({
    open: $2,
    setOpen: $3,
    createSignal,
    createEffect,
    onCleanup
  });`
    ],
    [
      "SessionContextUsage Tooltip inactive",
      /(createComponent\(Tooltip, \{\r?\n\s*get value\(\) \{\r?\n\s*return label\(\);\r?\n\s*\},\r?\n\s*get placement\(\) \{\r?\n\s*return props\.placement \?\? "top";\r?\n\s*\},)/,
      `$1
        get inactive() {
          return __mtmContextHover.enabled();
        },`
    ],
    [
      "SessionContextUsage Popover props",
      /(createComponent\(Popover, \{\r?\n\s*get open\(\) \{\r?\n\s*return \w+\(\);\r?\n\s*\},\r?\n\s*)onOpenChange: \w+,(\r?\n\s*placement: "top-end",\r?\n\s*gutter: 8,\r?\n\s*"class": "menu-panel",\r?\n\s*focusPanel: true,)/,
      `$1onOpenChange: __mtmContextHover.onOpenChange,
            get suppressAutoFocus() {
              return __mtmContextHover.suppressAutoFocus();
            },
            onContentPointerEnter: __mtmContextHover.onContentPointerEnter,
            onContentPointerLeave: __mtmContextHover.onContentPointerLeave,$2`
    ],
    [
      "SessionContextUsage triggerProps hover handlers",
      /("data-slot": "prompt-context-usage",\r?\n\s*\.\.\.actionAttributes\("chat\.context_usage\.open", "composer"\),\r?\n\s*"aria-label": label\(\))/,
      `$1,
                onPointerDown: __mtmContextHover.onTriggerPointerDown,
                onPointerEnter: __mtmContextHover.onTriggerPointerEnter,
                onPointerLeave: __mtmContextHover.onTriggerPointerLeave`
    ]
  ];

  for (const [label, anchor] of edits) {
    const matches = [...code.matchAll(new RegExp(anchor.source, `${anchor.flags}g`))];
    if (matches.length !== 1) {
      return {
        applied: false,
        code,
        note: `Expected one ${label} anchor, found ${matches.length}`
      };
    }
  }

  let patched = code;
  for (const [, anchor, replacement] of edits) {
    patched = patched.replace(anchor, replacement);
  }

  return {
    applied: true,
    code: `import { createModContextTooltip } from "/__mod__/plugins/context-tooltip.js";\n${patched}`,
    note: "Enabled hover-tooltip behavior on SessionContextUsage popover"
  };
}

export function createContextTooltipPlugin() {
  return {
    id: "context-tooltip",
    name: "Context Hover Tooltip",
    version: "0.1.0",
    description: "Opens the Context usage popover on mouse hover like a tooltip.",

    setup({ protocol }) {
      protocol.addChunkPatch({
        id: "session-context-hover-tooltip",
        match: /^\/assets\/index-[^/]+\.js$/,
        transform: patchContextTooltip
      });
    }
  };
}
