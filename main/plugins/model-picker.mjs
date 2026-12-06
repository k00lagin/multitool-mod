/**
 * In-memory protocol patcher for `index-*.js` that routes every
 * ModelSelectorPopover through the mod's model picker. The stock popover is
 * kept intact under another name and rendered whenever the picker is turned
 * off in "Mod settings → Behavior".
 */

import fs from "node:fs";
import path from "node:path";

const IMPORT_LINE = `import { renderModModelPicker as __mtmRenderModelPicker } from "/__mod__/plugins/model-picker.js";\n`;
const ANCHOR = /function ModelSelectorPopover\(props\) \{\r?\n/g;

// Bindings the wrapper hands to the renderer; missing ones mean the bundle changed shape.
const REQUIRED_BINDINGS = [
  ["createComponent", /function createComponent\(/],
  ["createSignal", /function createSignal\(/],
  ["createEffect", /function createEffect\(/],
  ["createMemo", /function createMemo\(/],
  ["onCleanup", /function onCleanup\(/],
  ["untrack", /function untrack\(/],
  ["Show", /function Show\(/],
  ["mergeProps$1", /function mergeProps\$1\(/],
  ["useLocal", /use: useLocal\b/],
  ["useLanguage", /use: useLanguage\b/],
  ["useGlobalSync", /function useGlobalSync\(/]
];

const OPTIONAL_BINDINGS = ["modelMenuOptions", "isBuiltin", "isFree", "popularProviders", "trackAction"];

export function findProviderSprite(asarPath) {
  if (!asarPath) return null;
  try {
    const dir = path.join(asarPath, "out", "renderer", "assets");
    return fs.readdirSync(dir).find((name) => /^sprite-[\w-]+\.svg$/.test(name)) ?? null;
  } catch {
    return null;
  }
}

export function patchModelPicker(code, { sprite } = {}) {
  if (!code.includes("function ModelSelectorPopover(")) {
    return { applied: false, skipped: true, code, note: "Not main app bundle" };
  }

  const anchors = code.match(ANCHOR) ?? [];
  if (anchors.length !== 1) {
    return { applied: false, code, note: `Expected one ModelSelectorPopover anchor, found ${anchors.length}` };
  }

  const missing = REQUIRED_BINDINGS.filter(([, re]) => !re.test(code)).map(([name]) => name);
  if (missing.length) {
    return { applied: false, code, note: `Missing bundle bindings: ${missing.join(", ")}` };
  }

  const optional = OPTIONAL_BINDINGS.map((name) => `${name}: typeof ${name} !== "undefined" ? ${name} : void 0`).join(",\n      ");
  const spriteUrl = sprite ? `new URL(${JSON.stringify(sprite)}, import.meta.url).href` : "null";

  const wrapper = `function ModelSelectorPopover(props) {
  return __mtmRenderModelPicker(props, {
    stock: __mtmStockModelSelectorPopover,
    solid: { createComponent, createSignal, createEffect, createMemo, onCleanup, untrack, Show, mergeProps: mergeProps$1 },
    useLocal,
    useLanguage,
    useGlobalSync,
    spriteUrl: ${spriteUrl},
    app: {
      ${optional}
    }
  });
}
function __mtmStockModelSelectorPopover(props) {
`;

  return {
    applied: true,
    code: IMPORT_LINE + code.replace(ANCHOR, wrapper),
    note: sprite ? `Model picker wrapper installed (provider sprite ${sprite})` : "Model picker wrapper installed (provider sprite not found)"
  };
}

export function createModelPickerPlugin() {
  return {
    id: "model-picker",
    name: "Model Picker",
    version: "0.1.0",
    description: "Replaces the composer model selector with a provider-tabbed picker and reasoning slider.",

    setup({ protocol, asarPath }) {
      const sprite = findProviderSprite(asarPath);
      if (!sprite) {
        console.warn("[MultiToolMod] Provider icon sprite not found in app.asar; model picker will use fallback icons");
      }
      protocol.addChunkPatch({
        id: "model-picker",
        match: /^\/assets\/index-[^/]+\.js$/,
        transform: (code) => patchModelPicker(code, { sprite })
      });
    }
  };
}
