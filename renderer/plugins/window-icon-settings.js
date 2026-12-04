const FALLBACK_VIEWBOX = "0 0 19.963 8.75";
const FALLBACK_VB_WIDTH = 19.963;
const FALLBACK_VB_HEIGHT = 8.75;
const FALLBACK_WIDTH_RATIO = 14.26 / 20;
// Matches the original MultiTool.exe icon (resources/icons/icon.ico: 256x256 full-bleed, r ≈ 68px)
const EXE_ICON_RADIUS_RATIO = 68 / 256;
const FALLBACK_INNER_XML =
  '<path fill="currentColor" fill-rule="evenodd" d="M9.97674 0C9.98653 1.04702 9.97809 2.11763 9.97809 3.1665V4.54529L11.347 1.98133C11.9982 0.761541 13.2669 0 14.6476 0H19.9582C19.968 1.04702 19.9596 2.11763 19.9596 3.1665L19.9597 8.74573C19.4662 8.75424 19.7252 8.74738 19.2303 8.74745L15.2372 8.74635C15.2309 8.28696 15.2366 7.68101 15.2366 7.21986L15.2374 1.92261C15.2374 1.7869 15.0518 1.74838 14.9981 1.87293L12.0306 8.74573H9.9782L9.72562 8.74952C9.56706 8.75118 9.61998 8.74741 9.24884 8.74745L7.75113 8.74635V8.74573H7.73566L7.75077 8.71729C7.74498 8.26163 7.75052 7.67137 7.75052 7.21986L7.75125 1.92261C7.75127 1.7869 7.56574 1.74838 7.51195 1.87293L4.54444 8.74573H0L3.61134 1.98133C4.26257 0.761541 5.53124 0 6.91198 0H9.97674Z"/>';

const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const VARIANT_KEYS = ["dark", "light", "theme"];

const ICON_VARIANTS = {
  dark: {
    id: "dark",
    tileBg: "#2c2c2c",
    tileBorder: "rgba(255, 255, 255, 0.11)",
    glyphColor: "#ffffff",
    title: {
      ru: "Тёмная",
      en: "Dark"
    }
  },
  light: {
    id: "light",
    tileBg: "#e7e7e7",
    tileBorder: "rgba(17, 17, 17, 0.10)",
    glyphColor: "#111111",
    title: {
      ru: "Светлая",
      en: "Light"
    }
  },
  theme: {
    id: "theme",
    title: {
      ru: "По текущей теме",
      en: "Match current theme"
    }
  }
};

const SCHEME_OPTIONS = [
  {
    id: "system",
    title: { ru: "Системная", en: "System" },
    svg: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><rect x="1.75" y="2.5" width="12.5" height="8.5" rx="1.5" stroke="currentColor" stroke-width="1.35"/><path d="M5.5 13.5h5M8 11v2.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`
  },
  {
    id: "light",
    title: { ru: "Светлая", en: "Light" },
    svg: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="3" stroke="currentColor" stroke-width="1.35"/><path d="M8 1.75v1.4M8 12.85v1.4M1.75 8h1.4M12.85 8h1.4M3.58 3.58l.99.99M11.43 11.43l.99.99M12.42 3.58l-.99.99M4.57 11.43l-.99.99" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`
  },
  {
    id: "dark",
    title: { ru: "Тёмная", en: "Dark" },
    svg: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><path d="M13.25 9.85A5.5 5.5 0 0 1 6.15 2.75a5.5 5.5 0 1 0 7.1 7.1Z" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>`
  }
];

const CHEVRON_DOWN_SVG = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true"><path d="M4.25 6.25 8 10l3.75-3.75" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const SUN_MINI_SVG = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="2.75" stroke="currentColor" stroke-width="1.35"/><path d="M8 2v1.3M8 12.7V14M2 8h1.3M12.7 8H14M3.76 3.76l.92.92M11.32 11.32l.92.92M12.24 3.76l-.92.92M4.68 11.32l-.92.92" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`;
const MOON_MINI_SVG = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true"><path d="M13 9.75A5.25 5.25 0 0 1 6.25 3a5.25 5.25 0 1 0 6.75 6.75Z" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function simpleHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function parseColorRgb(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;

  if (s.startsWith("#")) {
    const hex = s.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16)
      };
    }
    if (hex.length === 6 || hex.length === 8) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16)
      };
    }
    return null;
  }

  const rgbMatch = s.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgbMatch) {
    return {
      r: Math.max(0, Math.min(255, Math.round(Number(rgbMatch[1])))),
      g: Math.max(0, Math.min(255, Math.round(Number(rgbMatch[2])))),
      b: Math.max(0, Math.min(255, Math.round(Number(rgbMatch[3]))))
    };
  }
  return null;
}

function relativeLuminance(rgb) {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b);
}

function contrastRatio(c1, c2) {
  const r1 = parseColorRgb(c1);
  const r2 = parseColorRgb(c2);
  if (!r1 || !r2) return 0;
  const l1 = relativeLuminance(r1);
  const l2 = relativeLuminance(r2);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function toRgba(color, alpha, fallback) {
  const rgb = parseColorRgb(color);
  if (!rgb) return fallback;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

function readRootCssVar(name) {
  try {
    const val = getComputedStyle(document.documentElement).getPropertyValue(name)?.trim();
    return val || null;
  } catch {
    return null;
  }
}

function normalizeVariant(raw) {
  return raw === "light" || raw === "theme" ? raw : "dark";
}

function getThemeModeNow() {
  const themeApi = window.__multitoolModTheme;
  const mode = themeApi?.mode?.() || document.documentElement.dataset.colorScheme;
  return mode === "light" ? "light" : "dark";
}

function getThemeIdNow() {
  const themeApi = window.__multitoolModTheme;
  return themeApi?.themeId?.() || document.documentElement.dataset.theme || "gigatool";
}

export function resolveActiveThemeIconColors() {
  const themeApi = window.__multitoolModTheme;
  const themeId = getThemeIdNow();
  const mode = getThemeModeNow();
  const isDark = mode === "dark";

  if (themeId === "gigatool") {
    const base = isDark ? ICON_VARIANTS.dark : ICON_VARIANTS.light;
    return {
      tileBg: base.tileBg,
      tileBorder: base.tileBorder,
      glyphColor: base.glyphColor,
      signature: `gigatool|${mode}|${base.tileBg}|${base.glyphColor}`
    };
  }

  const themeObj = themeApi?.themes?.()?.[themeId] || null;
  const variant = themeObj ? (isDark ? themeObj.dark : themeObj.light) : null;
  const palette = variant?.palette || {};
  const overrides = variant?.overrides || {};
  const tokens = themeObj && themeApi?.resolveVariantTokens ? themeApi.resolveVariantTokens(themeObj, isDark) : null;

  const tileBg =
    tokens?.["surface-raised-stronger-non-alpha"] ||
    tokens?.["surface-raised-base"] ||
    tokens?.["background-base"] ||
    overrides["background-base"] ||
    palette.neutral ||
    readRootCssVar("--deslop-elevation-2") ||
    readRootCssVar("--background-base") ||
    (isDark ? ICON_VARIANTS.dark.tileBg : ICON_VARIANTS.light.tileBg);

  const primaryCandidate = palette.primary || tokens?.["text-interactive-base"] || null;
  const strongCandidate =
    tokens?.["text-strong"] ||
    overrides["text-strong"] ||
    palette.ink ||
    readRootCssVar("--deslop-primary") ||
    (isDark ? "#ffffff" : "#111111");

  const glyphColor =
    primaryCandidate && contrastRatio(tileBg, primaryCandidate) >= 2.8
      ? primaryCandidate
      : strongCandidate;

  const tileBorder = toRgba(
    glyphColor,
    isDark ? 0.24 : 0.22,
    isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(17, 17, 17, 0.12)"
  );

  return {
    tileBg,
    tileBorder,
    glyphColor,
    signature: `${themeId}|${mode}|${tileBg}|${glyphColor}`
  };
}

function getSwatchColors(themeObj, isDark, themeApi) {
  if (!themeObj) {
    return isDark
      ? ["#18181b", "#3f3f46", "#52525b", "#e4e4e7"]
      : ["#f4f4f5", "#d4d4d8", "#a1a1aa", "#18181b"];
  }
  const variant = isDark ? themeObj.dark : themeObj.light;
  const palette = variant?.palette || {};
  const overrides = variant?.overrides || {};
  const tokens = themeApi?.resolveVariantTokens ? themeApi.resolveVariantTokens(themeObj, isDark) : null;

  const bg =
    overrides["background-base"] ||
    tokens?.["background-base"] ||
    palette.neutral ||
    (isDark ? "#1a1a1a" : "#f5f5f5");
  const primary =
    palette.primary ||
    tokens?.["text-interactive-base"] ||
    (isDark ? "#60a5fa" : "#2563eb");
  const accent =
    palette.accent ||
    palette.interactive ||
    palette.success ||
    palette.info ||
    palette.warning ||
    primary;
  const ink =
    overrides["text-strong"] ||
    tokens?.["text-strong"] ||
    palette.ink ||
    (isDark ? "#f4f4f5" : "#18181b");

  return [bg, primary, accent, ink];
}

function parseViewBox(raw) {
  if (typeof raw !== "string") return null;
  const nums = raw
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (nums.length !== 4 || nums.some((n) => !Number.isFinite(n)) || nums[2] <= 0 || nums[3] <= 0) {
    return null;
  }
  return {
    viewBox: nums.join(" "),
    vbWidth: nums[2],
    vbHeight: nums[3]
  };
}

function serializeSvgChildren(svgEl) {
  const serializer = new XMLSerializer();
  let xml = "";
  for (const child of svgEl.childNodes) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      let chunk = serializer.serializeToString(child);
      // Strip redundant xmlns attributes added by XMLSerializer when nested inside <svg>
      chunk = chunk.replace(/\s+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, "");
      xml += chunk;
    }
  }
  return xml.trim();
}

export function extractTitlebarSvgSpec() {
  const svgEl =
    document.querySelector('[data-component="window-strip"] [data-mtm-brand-icon="true"] svg') ||
    [...document.querySelectorAll('[data-component="window-strip"] svg')].find(
      (el) => !el.classList.contains("mtm-wordmark-svg") && !el.closest("button") && !el.closest(".mtm-unified-bar")
    );
  let viewBox = FALLBACK_VIEWBOX;
  let vbWidth = FALLBACK_VB_WIDTH;
  let vbHeight = FALLBACK_VB_HEIGHT;
  let innerXml = FALLBACK_INNER_XML;
  let widthRatio = FALLBACK_WIDTH_RATIO;
  const radiusRatio = EXE_ICON_RADIUS_RATIO;
  let fromDom = false;

  if (svgEl) {
    const parsedVb = parseViewBox(svgEl.getAttribute("viewBox"));
    const serialized = serializeSvgChildren(svgEl);
    if (parsedVb && serialized) {
      viewBox = parsedVb.viewBox;
      vbWidth = parsedVb.vbWidth;
      vbHeight = parsedVb.vbHeight;
      innerXml = serialized;
      fromDom = true;

      const tileEl = svgEl.parentElement;
      if (tileEl) {
        const tileRect = tileEl.getBoundingClientRect();
        const svgRect = svgEl.getBoundingClientRect();
        if (tileRect.width > 8 && svgRect.width > 4) {
          const measuredWidthRatio = svgRect.width / tileRect.width;
          if (measuredWidthRatio >= 0.45 && measuredWidthRatio <= 0.85) {
            widthRatio = measuredWidthRatio;
          }
        }
      }
    }
  }

  const hash = simpleHash(`${viewBox}|${innerXml}|${widthRatio.toFixed(3)}|${radiusRatio.toFixed(4)}|v2`);
  return {
    viewBox,
    vbWidth,
    vbHeight,
    innerXml,
    widthRatio,
    radiusRatio,
    fromDom,
    hash
  };
}

function resolveVariantPalette(variantId) {
  if (variantId === "theme") {
    return resolveActiveThemeIconColors();
  }
  const preset = ICON_VARIANTS[variantId] || ICON_VARIANTS.dark;
  return {
    tileBg: preset.tileBg,
    tileBorder: preset.tileBorder,
    glyphColor: preset.glyphColor,
    signature: `${preset.id}|${preset.tileBg}|${preset.glyphColor}`
  };
}

export function computeVariantSourceHash(variantId, spec = extractTitlebarSvgSpec()) {
  if (variantId !== "theme") return spec.hash;
  const colors = resolveActiveThemeIconColors();
  return simpleHash(`${spec.hash}|theme|${colors.signature}`);
}

export function buildTitlebarIconSvg(variantId, spec = extractTitlebarSvgSpec()) {
  const palette = resolveVariantPalette(variantId);
  const canvasSize = 256;
  const pad = 0;
  const tileSize = canvasSize - pad * 2; // 256 (matches stock icon.ico full-bleed bounds)
  const tileRx = Number((tileSize * spec.radiusRatio).toFixed(2)); // 68
  const strokeWidth = 4;
  const borderInset = pad + strokeWidth / 2;
  const borderSize = tileSize - strokeWidth;
  const borderRx = Number(Math.max(0, tileRx - strokeWidth / 2).toFixed(2));

  const maxGlyphW = tileSize * spec.widthRatio;
  const maxGlyphH = tileSize * 0.72;
  const aspect = spec.vbWidth / spec.vbHeight;
  let glyphW = maxGlyphW;
  let glyphH = glyphW / aspect;
  if (glyphH > maxGlyphH) {
    glyphH = maxGlyphH;
    glyphW = glyphH * aspect;
  }

  const gx = Number(((canvasSize - glyphW) / 2).toFixed(2));
  const gy = Number(((canvasSize - glyphH) / 2).toFixed(2));
  const gw = Number(glyphW.toFixed(2));
  const gh = Number(glyphH.toFixed(2));

  const coloredInner = spec.innerXml.replace(/currentColor/gi, palette.glyphColor);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasSize}" height="${canvasSize}" viewBox="0 0 ${canvasSize} ${canvasSize}" fill="none">`,
    `<rect x="${pad}" y="${pad}" width="${tileSize}" height="${tileSize}" rx="${tileRx}" ry="${tileRx}" fill="${palette.tileBg}"/>`,
    `<rect x="${borderInset}" y="${borderInset}" width="${borderSize}" height="${borderSize}" rx="${borderRx}" ry="${borderRx}" fill="none" stroke="${palette.tileBorder}" stroke-width="${strokeWidth}"/>`,
    `<svg x="${gx}" y="${gy}" width="${gw}" height="${gh}" viewBox="${spec.viewBox}" fill="none" color="${palette.glyphColor}">`,
    coloredInner,
    `</svg>`,
    `</svg>`
  ].join("");
}

function loadSvgImage(svgMarkup) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to decode generated titlebar SVG"));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
  });
}

async function rasterizeSvgToPngFrames(svgMarkup) {
  const img = await loadSvgImage(svgMarkup);
  const frames = [];

  for (const size of ICO_SIZES) {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas context unavailable");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);

    const dataUrl = canvas.toDataURL("image/png");
    const prefix = "data:image/png;base64,";
    if (!dataUrl.startsWith(prefix)) {
      throw new Error(`Failed to encode ${size}px PNG frame`);
    }
    frames.push({
      size,
      pngBase64: dataUrl.slice(prefix.length)
    });
  }

  return frames;
}

async function generateAndUploadVariant(variantId, spec = extractTitlebarSvgSpec()) {
  const api = window.multitoolMod;
  if (!api?.applyRenderedWindowIcon) return null;
  const svgMarkup = buildTitlebarIconSvg(variantId, spec);
  const sourceHash = computeVariantSourceHash(variantId, spec);
  const frames = await rasterizeSvgToPngFrames(svgMarkup);
  return api.applyRenderedWindowIcon({
    variant: variantId,
    sourceHash,
    frames
  });
}

function waitForTitlebarSvg(timeoutMs = 2000) {
  if (document.querySelector('[data-component="window-strip"] svg')) {
    return Promise.resolve(extractTitlebarSvgSpec());
  }
  return new Promise((resolve) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (document.querySelector('[data-component="window-strip"] svg') || Date.now() - start >= timeoutMs) {
        clearInterval(timer);
        resolve(extractTitlebarSvgSpec());
      }
    }, 100);
  });
}

export function initWindowIconSync() {
  if (window.__multitoolModWindowIconSyncInit) return;
  window.__multitoolModWindowIconSyncInit = true;

  const api = window.multitoolMod;
  if (!api?.getWindowIconState || !api?.applyRenderedWindowIcon) return;

  let currentIconCfg = { enabled: false, variant: "dark" };
  let lastThemeHash = null;
  let syncTimer = null;
  let syncingTheme = false;
  let resyncQueued = false;

  async function syncThemeVariantNow(force = false) {
    if (!currentIconCfg.enabled || currentIconCfg.variant !== "theme") return;
    if (syncingTheme) {
      resyncQueued = true;
      return;
    }
    syncingTheme = true;
    try {
      const spec = extractTitlebarSvgSpec();
      const nextHash = computeVariantSourceHash("theme", spec);
      if (!force && nextHash === lastThemeHash) return;
      await generateAndUploadVariant("theme", spec);
      lastThemeHash = nextHash;
    } catch (err) {
      console.warn("[MultiToolMod] Theme window icon sync failed:", err);
    } finally {
      syncingTheme = false;
      if (resyncQueued) {
        resyncQueued = false;
        scheduleThemeSync(false);
      }
    }
  }

  function scheduleThemeSync(force = false) {
    if (!currentIconCfg.enabled || currentIconCfg.variant !== "theme") return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      void syncThemeVariantNow(force);
    }, 120);
  }

  // React live whenever active theme or dark/light color scheme changes
  window.addEventListener("mtm-theme-changed", () => scheduleThemeSync(false));

  const rootObserver = new MutationObserver(() => scheduleThemeSync(false));
  rootObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-color-scheme"]
  });

  api.onConfigChanged?.((cfg) => {
    const prev = currentIconCfg;
    currentIconCfg = {
      enabled: Boolean(cfg?.windowIcon?.enabled),
      variant: normalizeVariant(cfg?.windowIcon?.variant)
    };
    if (currentIconCfg.enabled && currentIconCfg.variant === "theme" && (!prev.enabled || prev.variant !== "theme")) {
      scheduleThemeSync(true);
    }
  });

  void (async () => {
    try {
      const [spec, state] = await Promise.all([
        waitForTitlebarSvg(2000),
        api.getWindowIconState()
      ]);
      currentIconCfg = {
        enabled: Boolean(state?.enabled),
        variant: normalizeVariant(state?.variant)
      };
      if (!state?.enabled) return;
      const variant = currentIconCfg.variant;
      const expectedHash = computeVariantSourceHash(variant, spec);
      const cached = state.cachedVariants?.[variant];
      if (!cached?.exists || cached.sourceHash !== expectedHash || !state.applied) {
        await generateAndUploadVariant(variant, spec);
      }
      if (variant === "theme") {
        lastThemeHash = expectedHash;
      }
    } catch (err) {
      console.warn("[MultiToolMod] Startup window icon sync failed:", err);
    }
  })();
}

function createSwitchButton({ checked, ariaLabel, onToggle }) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.role = "switch";
  btn.className = "mtm-switch";
  btn.setAttribute("data-component", "switch");
  btn.setAttribute("aria-label", ariaLabel);
  btn.innerHTML = `
    <span data-slot="switch-control">
      <span data-slot="switch-thumb"></span>
    </span>
  `;

  function setChecked(val) {
    const isOn = Boolean(val);
    btn.setAttribute("aria-checked", isOn ? "true" : "false");
    if (isOn) btn.setAttribute("data-checked", "");
    else btn.removeAttribute("data-checked");
  }

  setChecked(checked);
  btn.addEventListener("click", () => {
    const current = btn.getAttribute("aria-checked") === "true";
    onToggle(!current);
  });

  return { el: btn, setChecked };
}

function buildStripedGradient(colors) {
  const [c0, c1, c2, c3] = colors;
  return `linear-gradient(115deg, ${c0} 0% 34%, ${c1} 34% 58%, ${c2} 58% 79%, ${c3} 79% 100%)`;
}

export function createWindowIconSettingsSection() {
  return {
    id: "window-icon-settings",
    title: {
      ru: "Оформление",
      en: "Appearance"
    },

    mount(parent, { lang }) {
      const api = window.multitoolMod;
      const t = (ru, en) => (lang === "en" ? en : ru);

      let config = {
        windowIcon: {
          enabled: false,
          variant: "dark"
        },
        appearance: {
          miniToolbars: true,
          headerWordmark: true,
          unifiedTitlebar: true
        }
      };

      let iconState = {
        enabled: false,
        variant: "dark",
        applied: false,
        activeIconPath: null,
        iconsDir: "",
        cachedVariants: {},
        lastError: null
      };

      let busy = false;
      let localError = null;
      let menuOpen = false;
      let themeMenuOpen = false;
      let themesLoaded = false;
      let spec = extractTitlebarSvgSpec();
      const swatchCache = new Map();

      const section = document.createElement("div");
      section.className = "mtm-section";

      const heading = document.createElement("h3");
      heading.className = "mtm-section-heading";
      heading.textContent = t("Оформление", "Appearance");
      section.appendChild(heading);

      const card = document.createElement("div");
      card.className = "mtm-card";
      card.setAttribute("data-slot", "field-group");
      card.setAttribute("data-variant", "outline");
      section.appendChild(card);

      // =======================================================================
      // 1) Theme Row: 3-way Color Scheme Switcher (System/Light/Dark) + Custom Split Theme Select
      // =======================================================================
      const themeRow = document.createElement("div");
      themeRow.className = "mtm-row mtm-icon-row";
      themeRow.setAttribute("data-slot", "field");
      themeRow.setAttribute("data-orientation", "horizontal");

      const themeMain = document.createElement("div");
      themeMain.className = "mtm-row-main";
      themeMain.setAttribute("data-slot", "field-content");

      const themeTitle = document.createElement("div");
      themeTitle.className = "mtm-row-title";
      themeTitle.setAttribute("data-slot", "field-title");
      const themeTitleSpan = document.createElement("span");
      themeTitleSpan.textContent = t("Тема", "Theme");
      themeTitle.appendChild(themeTitleSpan);
      themeMain.appendChild(themeTitle);

      const themeActions = document.createElement("div");
      themeActions.className = "mtm-row-actions mtm-theme-actions";
      themeActions.setAttribute("data-slot", "field-actions");

      // 3-position icon-only color scheme switcher (System / Light / Dark)
      const schemeSegment = document.createElement("div");
      schemeSegment.className = "mtm-icon-segment mtm-icon-segment-only";
      schemeSegment.setAttribute("role", "radiogroup");
      schemeSegment.setAttribute("aria-label", t("Цветовая схема", "Color scheme"));

      const schemeButtons = new Map();
      for (const opt of SCHEME_OPTIONS) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mtm-icon-seg-btn mtm-icon-seg-btn-icon";
        btn.setAttribute("role", "radio");
        btn.setAttribute("aria-checked", "false");
        btn.setAttribute("aria-label", opt.title[lang]);
        btn.title = opt.title[lang];
        btn.innerHTML = opt.svg;
        btn.addEventListener("click", () => {
          const themeApi = window.__multitoolModTheme;
          if (themeApi?.setColorSchemeSetting) {
            themeApi.setColorSchemeSetting(opt.id);
          } else if (themeApi?.setColorScheme && opt.id !== "system") {
            themeApi.setColorScheme(opt.id);
          }
          renderThemeControls();
        });
        schemeSegment.appendChild(btn);
        schemeButtons.set(opt.id, btn);
      }

      // Custom theme select trigger button
      const themeTrigger = document.createElement("button");
      themeTrigger.type = "button";
      themeTrigger.className = "mtm-theme-trigger";
      themeTrigger.setAttribute("aria-haspopup", "listbox");
      themeTrigger.setAttribute("aria-expanded", "false");
      themeTrigger.setAttribute("aria-label", t("Тема", "Theme"));

      const themeTriggerLabel = document.createElement("span");
      themeTriggerLabel.className = "mtm-theme-trigger-label";

      const themeTriggerSwatches = document.createElement("span");
      themeTriggerSwatches.className = "mtm-theme-trigger-swatches";
      const triggerLightChip = document.createElement("span");
      triggerLightChip.className = "mtm-swatch-mini";
      const triggerDarkChip = document.createElement("span");
      triggerDarkChip.className = "mtm-swatch-mini";
      themeTriggerSwatches.appendChild(triggerLightChip);
      themeTriggerSwatches.appendChild(triggerDarkChip);

      const themeTriggerChevron = document.createElement("span");
      themeTriggerChevron.className = "mtm-theme-trigger-chevron";
      themeTriggerChevron.innerHTML = CHEVRON_DOWN_SVG;

      themeTrigger.appendChild(themeTriggerLabel);
      themeTrigger.appendChild(themeTriggerSwatches);
      themeTrigger.appendChild(themeTriggerChevron);

      // Custom theme dropdown popover (mounted in section, outside .mtm-card overflow:hidden)
      const themePopover = document.createElement("div");
      themePopover.className = "mtm-theme-popover";
      themePopover.setAttribute("role", "listbox");
      themePopover.setAttribute("aria-label", t("Выбор темы", "Choose theme"));
      themePopover.hidden = true;

      const themePopoverHead = document.createElement("div");
      themePopoverHead.className = "mtm-theme-popover-head";
      themePopoverHead.innerHTML = `
        <span class="mtm-theme-popover-head-title">${t("Тема", "Theme")}</span>
        <span class="mtm-theme-popover-head-cols">
          <span class="mtm-theme-col-hdr" title="${t("Светлый вариант", "Light variant")}">${SUN_MINI_SVG}</span>
          <span class="mtm-theme-col-hdr" title="${t("Тёмный вариант", "Dark variant")}">${MOON_MINI_SVG}</span>
        </span>
      `;
      const themePopoverList = document.createElement("div");
      themePopoverList.className = "mtm-theme-popover-list";
      themePopover.appendChild(themePopoverHead);
      themePopover.appendChild(themePopoverList);

      function getCurrentThemeSelection() {
        const themeApi = window.__multitoolModTheme;
        const activeId = themeApi?.themeId?.() || document.documentElement.dataset.theme || "gigatool";
        const lightId = themeApi?.lightThemeId?.() || activeId;
        const darkId = themeApi?.darkThemeId?.() || activeId;
        const schemeSetting =
          themeApi?.colorSchemeSetting?.() ||
          themeApi?.colorScheme?.() ||
          document.documentElement.dataset.colorScheme ||
          "dark";
        const mode = themeApi?.mode?.() || document.documentElement.dataset.colorScheme || "dark";
        return { activeId, lightId, darkId, schemeSetting, mode };
      }

      function getSortedThemeIds() {
        const themeApi = window.__multitoolModTheme;
        if (!themeApi?.ids) return ["gigatool"];
        const allIds = [...themeApi.ids()];
        allIds.sort((a, b) => {
          if (a === "gigatool") return -1;
          if (b === "gigatool") return 1;
          const na = themeApi.name?.(a) || a;
          const nb = themeApi.name?.(b) || b;
          return na.localeCompare(nb);
        });
        return allIds;
      }

      function getThemeDisplayName(id) {
        const themeApi = window.__multitoolModTheme;
        if (themeApi?.name) return themeApi.name(id);
        return id === "gigatool" ? "MultiTool" : id;
      }

      function getCachedSwatchColors(id, isDark) {
        const key = `${id}:${isDark ? "dark" : "light"}`;
        const hit = swatchCache.get(key);
        if (hit) return hit;
        const themeApi = window.__multitoolModTheme;
        const themeObj = themeApi?.themes?.()?.[id];
        if (!themeObj) {
          return getSwatchColors(null, isDark, themeApi);
        }
        const colors = getSwatchColors(themeObj, isDark, themeApi);
        swatchCache.set(key, colors);
        return colors;
      }

      function ensureAllThemesLoaded() {
        if (themesLoaded) return;
        const themeApi = window.__multitoolModTheme;
        if (!themeApi?.loadThemes) return;
        themesLoaded = true;
        void themeApi
          .loadThemes()
          .then(() => {
            swatchCache.clear();
            renderThemeControls();
            if (themeMenuOpen) renderThemePopoverList();
            refreshPreviews();
          })
          .catch(() => {
            themesLoaded = false;
          });
      }

      function renderThemePopoverList() {
        const themeApi = window.__multitoolModTheme;
        const { lightId, darkId } = getCurrentThemeSelection();
        const allIds = getSortedThemeIds();

        themePopoverList.textContent = "";

        for (const id of allIds) {
          const name = getThemeDisplayName(id);
          const isLightSelected = lightId === id;
          const isDarkSelected = darkId === id;
          const isBothSelected = isLightSelected && isDarkSelected;

          const rowEl = document.createElement("div");
          rowEl.className = "mtm-theme-option";
          if (isBothSelected) rowEl.classList.add("mtm-theme-option-both");
          else if (isLightSelected || isDarkSelected) rowEl.classList.add("mtm-theme-option-partial");
          rowEl.setAttribute("role", "option");
          rowEl.setAttribute("aria-selected", isBothSelected ? "true" : "false");
          rowEl.tabIndex = 0;

          const nameSpan = document.createElement("span");
          nameSpan.className = "mtm-theme-option-name";
          nameSpan.textContent = name;

          const swatchesWrap = document.createElement("span");
          swatchesWrap.className = "mtm-theme-option-swatches";

          const makeSwatchBtn = (variantMode) => {
            const isDark = variantMode === "dark";
            const isSelected = isDark ? isDarkSelected : isLightSelected;
            const colors = getCachedSwatchColors(id, isDark);

            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "mtm-swatch-btn";
            if (isSelected) btn.classList.add("mtm-swatch-btn-active");
            btn.setAttribute("data-swatch-mode", variantMode);
            btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
            btn.setAttribute(
              "aria-label",
              isDark
                ? t(`Тёмная тема: ${name}`, `Dark theme: ${name}`)
                : t(`Светлая тема: ${name}`, `Light theme: ${name}`)
            );
            btn.title = isDark
              ? t(`Выбрать тёмную: ${name}`, `Use for dark mode: ${name}`)
              : t(`Выбрать светлую: ${name}`, `Use for light mode: ${name}`);

            const stripe = document.createElement("span");
            stripe.className = "mtm-swatch-stripe";
            stripe.style.background = buildStripedGradient(colors);
            btn.appendChild(stripe);

            btn.addEventListener("click", (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              if (themeApi?.setVariantTheme) {
                themeApi.setVariantTheme(variantMode, id);
              } else if (themeApi?.setTheme) {
                themeApi.setTheme(id);
              }
              renderThemeControls();
              renderThemePopoverList();
            });

            return btn;
          };

          swatchesWrap.appendChild(makeSwatchBtn("light"));
          swatchesWrap.appendChild(makeSwatchBtn("dark"));

          rowEl.appendChild(nameSpan);
          rowEl.appendChild(swatchesWrap);

          const selectBoth = () => {
            if (themeApi?.setBothThemes) {
              themeApi.setBothThemes(id);
            } else if (themeApi?.setTheme) {
              themeApi.setTheme(id);
            }
            renderThemeControls();
            closeThemePopover();
          };

          rowEl.addEventListener("click", selectBoth);
          rowEl.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter" || ev.key === " ") {
              ev.preventDefault();
              selectBoth();
            }
          });

          themePopoverList.appendChild(rowEl);
        }
      }

      function renderThemeControls() {
        const themeApi = window.__multitoolModTheme;
        const { lightId, darkId, schemeSetting } = getCurrentThemeSelection();

        // Update 3-way color scheme switcher
        for (const [schemeId, btn] of schemeButtons) {
          const active = schemeSetting === schemeId;
          btn.setAttribute("aria-checked", active ? "true" : "false");
          btn.classList.toggle("mtm-icon-seg-btn-active", active);
          btn.disabled = !themeApi;
        }

        // Update custom trigger button label & dual mini swatches
        const lightName = getThemeDisplayName(lightId);
        const darkName = getThemeDisplayName(darkId);
        if (lightId === darkId) {
          themeTriggerLabel.textContent = lightName;
          themeTrigger.title = lightName;
        } else {
          themeTriggerLabel.textContent = `${lightName} / ${darkName}`;
          themeTrigger.title = t(
            `Светлая: ${lightName} · Тёмная: ${darkName}`,
            `Light: ${lightName} · Dark: ${darkName}`
          );
        }

        const lightColors = getCachedSwatchColors(lightId, false);
        const darkColors = getCachedSwatchColors(darkId, true);
        triggerLightChip.style.background = buildStripedGradient(lightColors);
        triggerLightChip.title = t(`Светлая: ${lightName}`, `Light: ${lightName}`);
        triggerDarkChip.style.background = buildStripedGradient(darkColors);
        triggerDarkChip.title = t(`Тёмная: ${darkName}`, `Dark: ${darkName}`);
        themeTrigger.disabled = !themeApi?.ids;
      }

      function positionThemePopover() {
        const trigRect = themeTrigger.getBoundingClientRect();
        const secRect = section.getBoundingClientRect();
        const popW = Math.max(themePopover.offsetWidth || 292, trigRect.width);
        const gap = 6;
        const spaceBelow = window.innerHeight - trigRect.bottom - gap - 16;
        const spaceAbove = trigRect.top - gap - 16;
        const openBelow = spaceBelow >= 200 || spaceBelow >= spaceAbove;
        const availH = Math.max(150, Math.min(360, openBelow ? spaceBelow : spaceAbove));

        themePopover.style.maxHeight = `${Math.round(availH)}px`;
        const popH = Math.min(themePopover.offsetHeight || availH, availH);
        const maxLeft = Math.max(0, secRect.width - popW);
        const left = Math.max(0, Math.min(trigRect.right - secRect.left - popW, maxLeft));
        const top = openBelow
          ? trigRect.bottom - secRect.top + gap
          : Math.max(0, trigRect.top - secRect.top - popH - gap);

        themePopover.style.left = `${Math.round(left)}px`;
        themePopover.style.top = `${Math.round(top)}px`;
      }

      function onThemeDocPointerDown(ev) {
        if (!themeMenuOpen) return;
        if (themePopover.contains(ev.target) || themeTrigger.contains(ev.target)) return;
        closeThemePopover();
      }

      function onThemeDocKeyDown(ev) {
        if (!themeMenuOpen) return;
        if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          closeThemePopover();
          themeTrigger.focus();
        }
      }

      function onThemeWindowResize() {
        if (themeMenuOpen) positionThemePopover();
      }

      function openThemePopover() {
        if (themeMenuOpen) return;
        closeMenu();
        ensureAllThemesLoaded();
        themeMenuOpen = true;
        themeTrigger.setAttribute("aria-expanded", "true");
        themeTrigger.classList.add("mtm-theme-trigger-open");
        renderThemePopoverList();
        themePopover.hidden = false;
        positionThemePopover();
        // Scroll first selected option into view smoothly
        const activeOpt = themePopoverList.querySelector(".mtm-theme-option-both, .mtm-theme-option-partial");
        activeOpt?.scrollIntoView?.({ block: "nearest" });
        document.addEventListener("pointerdown", onThemeDocPointerDown, true);
        document.addEventListener("keydown", onThemeDocKeyDown, true);
        window.addEventListener("resize", onThemeWindowResize);
      }

      function closeThemePopover() {
        if (!themeMenuOpen) return;
        themeMenuOpen = false;
        themeTrigger.setAttribute("aria-expanded", "false");
        themeTrigger.classList.remove("mtm-theme-trigger-open");
        themePopover.hidden = true;
        document.removeEventListener("pointerdown", onThemeDocPointerDown, true);
        document.removeEventListener("keydown", onThemeDocKeyDown, true);
        window.removeEventListener("resize", onThemeWindowResize);
      }

      themeTrigger.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (themeMenuOpen) closeThemePopover();
        else openThemePopover();
      });

      const handleExternalThemeChange = () => {
        renderThemeControls();
        if (themeMenuOpen) renderThemePopoverList();
        refreshPreviews();
      };
      window.addEventListener("mtm-theme-changed", handleExternalThemeChange);

      const themeAttrObserver = new MutationObserver(() => {
        handleExternalThemeChange();
      });
      themeAttrObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme", "data-color-scheme"]
      });

      themeActions.appendChild(schemeSegment);
      themeActions.appendChild(themeTrigger);
      themeRow.appendChild(themeMain);
      themeRow.appendChild(themeActions);
      card.appendChild(themeRow);

      // =======================================================================
      // 2) Window Icon Row: Icon-only 3-way Switcher (Dark / Light / Auto Theme) + Toggle + Menu
      // =======================================================================
      const row = document.createElement("div");
      row.className = "mtm-row mtm-icon-row";
      row.setAttribute("data-slot", "field");
      row.setAttribute("data-orientation", "horizontal");

      const rowMain = document.createElement("div");
      rowMain.className = "mtm-row-main";
      rowMain.setAttribute("data-slot", "field-content");

      const rowTitle = document.createElement("div");
      rowTitle.className = "mtm-row-title";
      rowTitle.setAttribute("data-slot", "field-title");
      const rowTitleSpan = document.createElement("span");
      rowTitleSpan.textContent = t("Иконка окна", "Window icon");
      rowTitle.appendChild(rowTitleSpan);

      const errorDesc = document.createElement("p");
      errorDesc.className = "mtm-row-desc mtm-error-text";
      errorDesc.hidden = true;

      rowMain.appendChild(rowTitle);
      rowMain.appendChild(errorDesc);

      const rowActions = document.createElement("div");
      rowActions.className = "mtm-row-actions mtm-icon-actions";
      rowActions.setAttribute("data-slot", "field-actions");

      // Icon-only segmented variant switcher (Dark / Light / Auto from current theme)
      const segment = document.createElement("div");
      segment.className = "mtm-icon-segment mtm-icon-segment-only";
      segment.setAttribute("role", "radiogroup");
      segment.setAttribute("aria-label", t("Стиль иконки", "Icon style"));

      const variantButtons = new Map();

      for (const variantKey of VARIANT_KEYS) {
        const preset = ICON_VARIANTS[variantKey];
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mtm-icon-seg-btn mtm-icon-seg-btn-icon";
        if (variantKey === "theme") btn.classList.add("mtm-icon-seg-btn-theme");
        btn.setAttribute("role", "radio");
        btn.setAttribute("aria-checked", "false");
        btn.setAttribute("aria-label", preset.title[lang]);
        btn.setAttribute("data-variant-id", variantKey);
        btn.title = preset.title[lang];

        const img = document.createElement("img");
        img.className = "mtm-icon-seg-img";
        img.alt = "";
        img.width = 18;
        img.height = 18;
        btn.appendChild(img);

        if (variantKey === "theme") {
          const autoDot = document.createElement("span");
          autoDot.className = "mtm-icon-theme-dot";
          autoDot.setAttribute("aria-hidden", "true");
          btn.appendChild(autoDot);
        }

        btn.addEventListener("click", () => {
          void handleSelectVariant(variantKey);
        });

        segment.appendChild(btn);
        variantButtons.set(variantKey, { btn, img });
      }

      const masterSwitch = createSwitchButton({
        checked: false,
        ariaLabel: t("Иконка окна", "Window icon"),
        onToggle: (nextEnabled) => {
          void handleToggle(nextEnabled);
        }
      });

      // Three-dots menu trigger
      const menuBtn = document.createElement("button");
      menuBtn.type = "button";
      menuBtn.className = "mtm-icon-menu-btn";
      menuBtn.setAttribute("aria-label", t("Дополнительные действия", "More actions"));
      menuBtn.setAttribute("aria-haspopup", "menu");
      menuBtn.setAttribute("aria-expanded", "false");
      menuBtn.innerHTML = `
        <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
          <circle cx="3.5" cy="8" r="1.25"/>
          <circle cx="8" cy="8" r="1.25"/>
          <circle cx="12.5" cy="8" r="1.25"/>
        </svg>
      `;

      const menuEl = document.createElement("div");
      menuEl.className = "mtm-menu";
      menuEl.setAttribute("role", "menu");
      menuEl.hidden = true;

      const regenItem = document.createElement("button");
      regenItem.type = "button";
      regenItem.className = "mtm-menu-item";
      regenItem.setAttribute("role", "menuitem");
      regenItem.innerHTML = `
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
          <path d="M13.25 8a5.25 5.25 0 1 1-1.3-3.45M13.25 2.75v2.75H10.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>${t("Перегенерировать", "Regenerate")}</span>
      `;
      regenItem.addEventListener("click", () => {
        closeMenu();
        void handleRegenerateAll();
      });

      const openDirItem = document.createElement("button");
      openDirItem.type = "button";
      openDirItem.className = "mtm-menu-item";
      openDirItem.setAttribute("role", "menuitem");
      openDirItem.innerHTML = `
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true">
          <path d="M2.25 4.25A1.25 1.25 0 0 1 3.5 3h2.6a1.25 1.25 0 0 1 .93.42l.72.83h4.75a1.25 1.25 0 0 1 1.25 1.25v6.25A1.25 1.25 0 0 1 12.5 13h-9a1.25 1.25 0 0 1-1.25-1.25V4.25Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>
        </svg>
        <span>${t("Открыть папку", "Open folder")}</span>
      `;
      openDirItem.addEventListener("click", () => {
        closeMenu();
        void api?.openWindowIconFolder?.();
      });

      menuEl.appendChild(regenItem);
      menuEl.appendChild(openDirItem);

      function positionMenu() {
        const btnRect = menuBtn.getBoundingClientRect();
        const secRect = section.getBoundingClientRect();
        const menuW = menuEl.offsetWidth || 184;
        const menuH = menuEl.offsetHeight || 76;
        const gap = 6;
        const maxLeft = Math.max(0, secRect.width - menuW);
        const left = Math.max(0, Math.min(btnRect.right - secRect.left - menuW, maxLeft));
        const spaceBelow = window.innerHeight - btnRect.bottom - gap;
        const top = spaceBelow >= menuH + 8
          ? btnRect.bottom - secRect.top + gap
          : Math.max(0, btnRect.top - secRect.top - menuH - gap);
        menuEl.style.left = `${Math.round(left)}px`;
        menuEl.style.top = `${Math.round(top)}px`;
      }

      function onDocPointerDown(ev) {
        if (!menuOpen) return;
        if (menuEl.contains(ev.target) || menuBtn.contains(ev.target)) return;
        closeMenu();
      }

      function onDocKeyDown(ev) {
        if (!menuOpen) return;
        if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          closeMenu();
          menuBtn.focus();
        }
      }

      function onWindowResize() {
        if (menuOpen) positionMenu();
      }

      function openMenu() {
        if (menuOpen) return;
        closeThemePopover();
        menuOpen = true;
        menuBtn.setAttribute("aria-expanded", "true");
        menuBtn.classList.add("mtm-icon-menu-btn-open");
        menuEl.hidden = false;
        positionMenu();
        document.addEventListener("pointerdown", onDocPointerDown, true);
        document.addEventListener("keydown", onDocKeyDown, true);
        window.addEventListener("resize", onWindowResize);
      }

      function closeMenu() {
        if (!menuOpen) return;
        menuOpen = false;
        menuBtn.setAttribute("aria-expanded", "false");
        menuBtn.classList.remove("mtm-icon-menu-btn-open");
        menuEl.hidden = true;
        document.removeEventListener("pointerdown", onDocPointerDown, true);
        document.removeEventListener("keydown", onDocKeyDown, true);
        window.removeEventListener("resize", onWindowResize);
      }

      menuBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (menuOpen) closeMenu();
        else openMenu();
      });

      rowActions.appendChild(segment);
      rowActions.appendChild(masterSwitch.el);
      rowActions.appendChild(menuBtn);

      row.appendChild(rowMain);
      row.appendChild(rowActions);
      card.appendChild(row);

      // =======================================================================
      // 3) Mini-toolbars toggle row (enabled by default)
      // =======================================================================
      const miniRow = document.createElement("div");
      miniRow.className = "mtm-row";
      miniRow.setAttribute("data-slot", "field");
      miniRow.setAttribute("data-orientation", "horizontal");

      const miniMain = document.createElement("div");
      miniMain.className = "mtm-row-main";
      miniMain.setAttribute("data-slot", "field-content");

      const miniTitle = document.createElement("div");
      miniTitle.className = "mtm-row-title";
      miniTitle.setAttribute("data-slot", "field-title");
      const miniTitleSpan = document.createElement("span");
      miniTitleSpan.textContent = t("Мини-тулбары", "Mini toolbars");
      miniTitle.appendChild(miniTitleSpan);
      miniMain.appendChild(miniTitle);

      const miniActions = document.createElement("div");
      miniActions.className = "mtm-row-actions";
      miniActions.setAttribute("data-slot", "field-actions");

      const miniSwitch = createSwitchButton({
        checked: true,
        ariaLabel: t("Мини-тулбары", "Mini toolbars"),
        onToggle: (nextEnabled) => {
          void handleAppearanceToggle("miniToolbars", nextEnabled);
        }
      });

      miniActions.appendChild(miniSwitch.el);
      miniRow.appendChild(miniMain);
      miniRow.appendChild(miniActions);
      card.appendChild(miniRow);

      // =======================================================================
      // 4) Header wordmark toggle row (enabled by default)
      // =======================================================================
      const wordmarkRow = document.createElement("div");
      wordmarkRow.className = "mtm-row";
      wordmarkRow.setAttribute("data-slot", "field");
      wordmarkRow.setAttribute("data-orientation", "horizontal");

      const wordmarkMain = document.createElement("div");
      wordmarkMain.className = "mtm-row-main";
      wordmarkMain.setAttribute("data-slot", "field-content");

      const wordmarkTitle = document.createElement("div");
      wordmarkTitle.className = "mtm-row-title";
      wordmarkTitle.setAttribute("data-slot", "field-title");
      const wordmarkTitleSpan = document.createElement("span");
      wordmarkTitleSpan.textContent = t("Текстовый логотип в шапке", "Header wordmark");
      wordmarkTitle.appendChild(wordmarkTitleSpan);
      wordmarkMain.appendChild(wordmarkTitle);

      const wordmarkActions = document.createElement("div");
      wordmarkActions.className = "mtm-row-actions";
      wordmarkActions.setAttribute("data-slot", "field-actions");

      const wordmarkSwitch = createSwitchButton({
        checked: true,
        ariaLabel: t("Текстовый логотип в шапке", "Header wordmark"),
        onToggle: (nextEnabled) => {
          void handleAppearanceToggle("headerWordmark", nextEnabled);
        }
      });

      wordmarkActions.appendChild(wordmarkSwitch.el);
      wordmarkRow.appendChild(wordmarkMain);
      wordmarkRow.appendChild(wordmarkActions);
      card.appendChild(wordmarkRow);

      // =======================================================================
      // 5) Unified window titlebar toggle row (enabled by default)
      // =======================================================================
      const unifiedRow = document.createElement("div");
      unifiedRow.className = "mtm-row";
      unifiedRow.setAttribute("data-slot", "field");
      unifiedRow.setAttribute("data-orientation", "horizontal");

      const unifiedMain = document.createElement("div");
      unifiedMain.className = "mtm-row-main";
      unifiedMain.setAttribute("data-slot", "field-content");

      const unifiedTitle = document.createElement("div");
      unifiedTitle.className = "mtm-row-title";
      unifiedTitle.setAttribute("data-slot", "field-title");
      const unifiedTitleSpan = document.createElement("span");
      unifiedTitleSpan.textContent = t("Объединённый заголовок окна", "Unified window titlebar");
      unifiedTitle.appendChild(unifiedTitleSpan);
      unifiedMain.appendChild(unifiedTitle);

      const unifiedActions = document.createElement("div");
      unifiedActions.className = "mtm-row-actions";
      unifiedActions.setAttribute("data-slot", "field-actions");

      const unifiedSwitch = createSwitchButton({
        checked: true,
        ariaLabel: t("Объединённый заголовок окна", "Unified window titlebar"),
        onToggle: (nextEnabled) => {
          void handleAppearanceToggle("unifiedTitlebar", nextEnabled);
        }
      });

      unifiedActions.appendChild(unifiedSwitch.el);
      unifiedRow.appendChild(unifiedMain);
      unifiedRow.appendChild(unifiedActions);
      card.appendChild(unifiedRow);

      section.appendChild(themePopover);
      section.appendChild(menuEl);
      parent.appendChild(section);

      function refreshPreviews() {
        spec = extractTitlebarSvgSpec();
        for (const variantKey of VARIANT_KEYS) {
          const entry = variantButtons.get(variantKey);
          if (!entry) continue;
          const svg = buildTitlebarIconSvg(variantKey, spec);
          entry.img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
        }
      }

      function render() {
        const w = config.windowIcon || {};
        const enabled = Boolean(w.enabled);
        const variant = normalizeVariant(w.variant);

        masterSwitch.setChecked(enabled);
        masterSwitch.el.disabled = busy;
        regenItem.disabled = busy;
        miniSwitch.setChecked(config.appearance?.miniToolbars !== false);
        wordmarkSwitch.setChecked(config.appearance?.headerWordmark !== false);
        unifiedSwitch.setChecked(config.appearance?.unifiedTitlebar !== false);

        segment.classList.toggle("mtm-master-off", !enabled);

        for (const variantKey of VARIANT_KEYS) {
          const entry = variantButtons.get(variantKey);
          if (!entry) continue;
          const selected = variantKey === variant;
          entry.btn.setAttribute("aria-checked", selected ? "true" : "false");
          entry.btn.classList.toggle("mtm-icon-seg-btn-active", selected);
          entry.btn.disabled = busy;
        }

        const errText = localError || iconState.lastError;
        if (errText) {
          errorDesc.hidden = false;
          errorDesc.textContent = errText;
        } else {
          errorDesc.hidden = true;
          errorDesc.textContent = "";
        }
      }

      async function handleAppearanceToggle(key, nextEnabled) {
        if (!api?.setConfig) return;
        config = await api.setConfig({ appearance: { [key]: nextEnabled } });
        render();
      }

      async function ensureVariantGenerated(variantKey, { force = false } = {}) {
        spec = extractTitlebarSvgSpec();
        const expectedHash = computeVariantSourceHash(variantKey, spec);
        const cached = iconState.cachedVariants?.[variantKey];
        if (!force && cached?.exists && cached.sourceHash === expectedHash) {
          return;
        }
        const nextState = await generateAndUploadVariant(variantKey, spec);
        if (nextState) iconState = nextState;
      }

      async function handleToggle(nextEnabled) {
        if (!api?.setConfig || busy) return;
        busy = true;
        localError = null;
        render();
        try {
          const variant = normalizeVariant(config.windowIcon?.variant);
          if (nextEnabled) {
            await ensureVariantGenerated(variant);
          }
          config = await api.setConfig({ windowIcon: { enabled: nextEnabled } });
          if (api.getWindowIconState) {
            iconState = await api.getWindowIconState();
          }
        } catch (err) {
          localError = err?.message || String(err);
        } finally {
          busy = false;
          render();
        }
      }

      async function handleSelectVariant(variantKey) {
        if (!api?.setConfig || busy) return;
        busy = true;
        localError = null;
        render();
        try {
          await ensureVariantGenerated(variantKey);
          config = await api.setConfig({ windowIcon: { variant: variantKey } });
          if (api.getWindowIconState) {
            iconState = await api.getWindowIconState();
          }
        } catch (err) {
          localError = err?.message || String(err);
        } finally {
          busy = false;
          render();
        }
      }

      async function handleRegenerateAll() {
        if (busy) return;
        busy = true;
        localError = null;
        refreshPreviews();
        render();
        try {
          const currentSpec = extractTitlebarSvgSpec();
          for (const v of VARIANT_KEYS) {
            const nextState = await generateAndUploadVariant(v, currentSpec);
            if (nextState) iconState = nextState;
          }
        } catch (err) {
          localError = err?.message || String(err);
        } finally {
          busy = false;
          render();
        }
      }

      ensureAllThemesLoaded();
      renderThemeControls();
      refreshPreviews();
      render();

      const unsubs = [];
      if (api) {
        Promise.all([api.getConfig?.(), api.getWindowIconState?.()])
          .then(([cfg, st]) => {
            if (cfg) config = cfg;
            if (st) iconState = st;
            refreshPreviews();
            render();
          })
          .catch((err) => console.warn("[MultiToolMod] Failed to load window icon state:", err));

        if (api.onConfigChanged) {
          unsubs.push(
            api.onConfigChanged((next) => {
              config = next;
              render();
            })
          );
        }
        if (api.onWindowIconState) {
          unsubs.push(
            api.onWindowIconState((next) => {
              iconState = next;
              render();
            })
          );
        }
      }

      return () => {
        window.removeEventListener("mtm-theme-changed", handleExternalThemeChange);
        themeAttrObserver.disconnect();
        closeThemePopover();
        closeMenu();
        themePopover.remove();
        menuEl.remove();
        for (const fn of unsubs) fn();
      };
    }
  };
}
