/**
 * In-memory protocol patcher for `index-*.js` that unlocks MultiTool's 38
 * already-bundled themes in `ThemeProvider` (which are otherwise hardcoded to
 * `DEFAULT_THEME_ID = "gigatool"` by `normalize(_id) { return DEFAULT_THEME_ID; }`)
 * and exposes the live ThemeProvider context on `window.__multitoolModTheme`.
 */

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function transformThemeBundle(code) {
  if (!code.includes("DEFAULT_THEME_ID")) {
    return { applied: false, skipped: true, code, note: "Not main theme bundle" };
  }

  let patched = code;
  const missing = [];

  // 1) Unlock `normalize$X(_id) { return DEFAULT_THEME_ID; }`
  const normRe = /function\s+(normalize(?:\$\d+)?)\s*\(\s*([A-Za-z_$][\w$]*)\s*\)\s*\{\s*return\s+DEFAULT_THEME_ID;\s*\}/;
  const normMatch = patched.match(normRe);
  if (!normMatch) {
    missing.push("normalize");
    return { applied: false, code, note: `Anchors not matched: ${missing.join(", ")}` };
  }
  const normFn = normMatch[1];
  const normEsc = escapeRegExp(normFn);

  patched = patched.replace(
    normRe,
    () =>
      `function ${normFn}(id) {\n` +
      `  if (!id || typeof id !== "string") return DEFAULT_THEME_ID;\n` +
      `  if (id === "oc-1") return "oc-2";\n` +
      `  if (id === "plasma-giga") return DEFAULT_THEME_ID;\n` +
      `  if (knownThemes().has(id)) return id;\n` +
      `  return DEFAULT_THEME_ID;\n` +
      `}`
  );

  // 2) Restore argument forwarding in `migrateDefaultTheme(rawTheme)`
  const migrateRe = new RegExp(
    `(function\\s+migrateDefaultTheme\\s*\\(\\s*([A-Za-z_$][\\w$]*)\\s*\\)\\s*\\{\\s*` +
      `if\\s*\\([^)]*GIGATOOL_DEFAULT_MIGRATED\\)\\)\\s*return\\s+)${normEsc}\\(\\)` +
      `(;\\s*if\\s*\\([^)]*\\)\\s*return\\s+)${normEsc}\\(\\)`
  );
  if (migrateRe.test(patched)) {
    patched = patched.replace(migrateRe, (_full, p1, argName, p3) => `${p1}${normFn}(${argName})${p3}${normFn}(${argName})`);
  } else {
    missing.push("migrateDefaultTheme");
  }

  // 3) Bridge deslop surface tokens for non-gigatool themes in `applyThemeCss` & `cacheThemeVariants`
  //    so dialogs, cards, sidebar, and base backgrounds reflect the selected theme cleanly.
  const bridgeHelper =
    `function __mtmBridgeThemeCss(tokens, themeId) {\n` +
    `  let css = themeToCss(tokens);\n` +
    `  if (themeId && themeId !== DEFAULT_THEME_ID) {\n` +
    `    const bg = tokens["background-base"];\n` +
    `    const surf = tokens["background-weak"] || tokens["surface-base"] || bg;\n` +
    `    const el1 = tokens["surface-raised-base"] || tokens["surface-base"] || bg;\n` +
    `    const el2 = tokens["surface-raised-stronger-non-alpha"] || el1;\n` +
    `    const ink = tokens["text-strong"] || tokens["text-base"];\n` +
    `    const extra = [];\n` +
    `    if (bg) extra.push("--deslop-background: " + bg + ";");\n` +
    `    if (surf) extra.push("--deslop-surface: " + surf + ";");\n` +
    `    if (el1) {\n` +
    `      extra.push("--deslop-elevation-1: " + el1 + ";");\n` +
    `      extra.push("--surface-card-base: " + el1 + ";");\n` +
    `    }\n` +
    `    if (el2) {\n` +
    `      extra.push("--deslop-elevation-2: " + el2 + ";");\n` +
    `      extra.push("--surface-card-stronger: " + el2 + ";");\n` +
    `    }\n` +
    `    if (ink) extra.push("--deslop-primary: " + ink + ";");\n` +
    `    if (extra.length) css += "\\n  " + extra.join("\\n  ");\n` +
    `  }\n` +
    `  return css;\n` +
    `}\n`;

  const applyCssRe = /(function\s+applyThemeCss\s*\(\s*theme\s*,\s*themeId\s*,\s*mode\s*\)\s*\{[\s\S]*?const\s+css\s*=\s*)themeToCss\(tokens\)/;
  if (applyCssRe.test(patched)) {
    patched = patched.replace(applyCssRe, (_full, p1) => `${bridgeHelper}${p1}__mtmBridgeThemeCss(tokens, themeId)`);
  } else {
    missing.push("applyThemeCss");
  }

  const cacheCssRe = /(function\s+cacheThemeVariants\s*\(\s*theme\s*,\s*themeId\s*\)\s*\{[\s\S]*?const\s+css\s*=\s*)themeToCss\(tokens\)/;
  if (cacheCssRe.test(patched)) {
    patched = patched.replace(cacheCssRe, (_full, p1) => `${p1}__mtmBridgeThemeCss(tokens, themeId)`);
  } else {
    missing.push("cacheThemeVariants");
  }

  // 4) Restore dropped arguments inside ThemeProvider's `load`, `onStorage`, `onMount`, `setTheme`, `previewTheme`, `previewColorScheme`
  const loadDefRe = new RegExp(
    `(const\\s+(load(?:\\$\\d+|\\d*))\\s*=\\s*\\(\\s*([A-Za-z_$][\\w$]*)\\s*\\)\\s*=>\\s*\\{\\s*const\\s+next\\s*=\\s*)${normEsc}\\(\\)`
  );
  const loadMatch = patched.match(loadDefRe);
  if (loadMatch) {
    const loadFn = loadMatch[2];
    const loadParam = loadMatch[3];
    const loadEsc = escapeRegExp(loadFn);

    patched = patched.replace(loadDefRe, (_full, p1) => `${p1}${normFn}(${loadParam})`);

    const onStorageRe = new RegExp(
      `(setStore\\d*\\("themeId",\\s*next\\);\\s*void\\s+)${loadEsc}\\(\\)(\\.then\\(\\(theme\\)\\s*=>\\s*\\{\\s*if\\s*\\(!theme\\s*\\|\\|\\s*store\\d*\\.themeId\\s*!==\\s*next\\))`
    );
    if (onStorageRe.test(patched)) {
      patched = patched.replace(onStorageRe, (_full, p1, p2) => `${p1}${loadFn}(next)${p2}`);
    } else {
      missing.push("onStorage");
    }

    const onMountRe = new RegExp(
      `(setStore\\d*\\("mode",\\s*savedScheme\\);\\s*void\\s+)${loadEsc}\\(\\)(\\.then\\(\\(theme\\)\\s*=>\\s*\\{\\s*if\\s*\\(!theme\\s*\\|\\|\\s*store\\d*\\.themeId\\s*!==\\s*savedTheme\\))`
    );
    if (onMountRe.test(patched)) {
      patched = patched.replace(onMountRe, (_full, p1, p2) => `${p1}${loadFn}(savedTheme)${p2}`);
    } else {
      missing.push("onMount");
    }

    const setThemeRe = new RegExp(
      `(const\\s+setTheme\\s*=\\s*\\(\\s*([A-Za-z_$][\\w$]*)\\s*\\)\\s*=>\\s*\\{\\s*const\\s+next\\s*=\\s*)${normEsc}\\(\\)([\\s\\S]*?void\\s+)${loadEsc}\\(\\)(\\.then\\(\\(theme\\)\\s*=>\\s*\\{\\s*if\\s*\\(!theme\\s*\\|\\|\\s*store\\d*\\.themeId\\s*!==\\s*next\\))`
    );
    if (setThemeRe.test(patched)) {
      patched = patched.replace(setThemeRe, (_full, p1, argName, p3, p4) => `${p1}${normFn}(${argName})${p3}${loadFn}(next)${p4}`);
    } else {
      missing.push("setTheme");
    }

    const previewThemeRe = new RegExp(
      `(previewTheme:\\s*\\(\\s*([A-Za-z_$][\\w$]*)\\s*\\)\\s*=>\\s*\\{\\s*const\\s+next\\s*=\\s*)${normEsc}\\(\\)([\\s\\S]*?void\\s+)${loadEsc}\\(\\)(\\.then\\(\\(theme\\)\\s*=>\\s*\\{\\s*if\\s*\\(!theme\\s*\\|\\|\\s*store\\d*\\.previewThemeId\\s*!==\\s*next\\))`
    );
    if (previewThemeRe.test(patched)) {
      patched = patched.replace(previewThemeRe, (_full, p1, argName, p3, p4) => `${p1}${normFn}(${argName})${p3}${loadFn}(next)${p4}`);
    } else {
      missing.push("previewTheme");
    }

    const previewSchemeRe = new RegExp(
      `(const\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*store\\d*\\.previewThemeId\\s*\\?\\?\\s*store\\d*\\.themeId;\\s*void\\s+)${loadEsc}\\(\\)(\\.then\\()`
    );
    if (previewSchemeRe.test(patched)) {
      patched = patched.replace(previewSchemeRe, (_full, p1, idVar, p3) => `${p1}${loadFn}(${idVar})${p3}`);
    } else {
      missing.push("previewColorScheme");
    }
  } else {
    missing.push("load");
  }

  // 5) Expose ThemeProvider API on `window.__multitoolModTheme`
  const returnRe = /(return\s*\{\s*themeId:\s*\(\)\s*=>\s*store\d*\.themeId,\s*colorScheme:\s*\(\)\s*=>\s*store\d*\.colorScheme,[\s\S]*?cancelPreview:\s*\(\)\s*=>\s*\{[\s\S]*?\}\s*\};)/;
  if (returnRe.test(patched)) {
    patched = patched.replace(returnRe, (block) => {
      const objExpr = block.replace(/^return\s*/, "").replace(/;\s*$/, "");
      return `const __mtmThemeApi = ${objExpr};\n      if (typeof window !== "undefined") window.__multitoolModTheme = __mtmThemeApi;\n      return __mtmThemeApi;`;
    });
  } else {
    missing.push("ThemeProvider.return");
  }

  if (missing.length > 0) {
    return {
      applied: false,
      code,
      note: `Anchors not matched: ${missing.join(", ")}`
    };
  }

  return {
    applied: true,
    code: patched,
    note: "Unlocked all bundled themes and exposed window.__multitoolModTheme"
  };
}

export function createThemeSwitcherPlugin() {
  return {
    id: "theme-switcher",
    name: "Theme Switcher",
    version: "0.1.0",
    description: "Unlocks all bundled MultiTool themes and enables switching them from Settings.",

    setup({ protocol }) {
      protocol.addChunkPatch({
        id: "index-theme-switcher",
        match: /^\/assets\/index-[^/]+\.js$/,
        transform: transformThemeBundle
      });
    }
  };
}
