const FALLBACK_VIEWBOX = "0 0 19.963 8.75";
const FALLBACK_VB_WIDTH = 19.963;
const FALLBACK_VB_HEIGHT = 8.75;
const FALLBACK_WIDTH_RATIO = 14.26 / 20;
// Matches the original MultiTool.exe icon (resources/icons/icon.ico: 256x256 full-bleed, r ≈ 68px)
const EXE_ICON_RADIUS_RATIO = 68 / 256;
const FALLBACK_INNER_XML =
  '<path fill="currentColor" fill-rule="evenodd" d="M9.97674 0C9.98653 1.04702 9.97809 2.11763 9.97809 3.1665V4.54529L11.347 1.98133C11.9982 0.761541 13.2669 0 14.6476 0H19.9582C19.968 1.04702 19.9596 2.11763 19.9596 3.1665L19.9597 8.74573C19.4662 8.75424 19.7252 8.74738 19.2303 8.74745L15.2372 8.74635C15.2309 8.28696 15.2366 7.68101 15.2366 7.21986L15.2374 1.92261C15.2374 1.7869 15.0518 1.74838 14.9981 1.87293L12.0306 8.74573H9.9782L9.72562 8.74952C9.56706 8.75118 9.61998 8.74741 9.24884 8.74745L7.75113 8.74635V8.74573H7.73566L7.75077 8.71729C7.74498 8.26163 7.75052 7.67137 7.75052 7.21986L7.75125 1.92261C7.75127 1.7869 7.56574 1.74838 7.51195 1.87293L4.54444 8.74573H0L3.61134 1.98133C4.26257 0.761541 5.53124 0 6.91198 0H9.97674Z"/>';

const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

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
  }
};

function simpleHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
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
      (el) => !el.classList.contains("mtm-wordmark-svg") && !el.closest("button")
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

export function buildTitlebarIconSvg(variantId, spec = extractTitlebarSvgSpec()) {
  const preset = ICON_VARIANTS[variantId] || ICON_VARIANTS.dark;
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

  const coloredInner = spec.innerXml.replace(/currentColor/gi, preset.glyphColor);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasSize}" height="${canvasSize}" viewBox="0 0 ${canvasSize} ${canvasSize}" fill="none">`,
    `<rect x="${pad}" y="${pad}" width="${tileSize}" height="${tileSize}" rx="${tileRx}" ry="${tileRx}" fill="${preset.tileBg}"/>`,
    `<rect x="${borderInset}" y="${borderInset}" width="${borderSize}" height="${borderSize}" rx="${borderRx}" ry="${borderRx}" fill="none" stroke="${preset.tileBorder}" stroke-width="${strokeWidth}"/>`,
    `<svg x="${gx}" y="${gy}" width="${gw}" height="${gh}" viewBox="${spec.viewBox}" fill="none" color="${preset.glyphColor}">`,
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
  const frames = await rasterizeSvgToPngFrames(svgMarkup);
  return api.applyRenderedWindowIcon({
    variant: variantId,
    sourceHash: spec.hash,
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
  const api = window.multitoolMod;
  if (!api?.getWindowIconState || !api?.applyRenderedWindowIcon) return;

  void (async () => {
    try {
      const [spec, state] = await Promise.all([
        waitForTitlebarSvg(2000),
        api.getWindowIconState()
      ]);
      if (!state?.enabled) return;
      const variant = state.variant === "light" ? "light" : "dark";
      const cached = state.cachedVariants?.[variant];
      if (!cached?.exists || cached.sourceHash !== spec.hash || !state.applied) {
        await generateAndUploadVariant(variant, spec);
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
          headerWordmark: true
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
      let spec = extractTitlebarSvgSpec();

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

      // Theme selector row (bundled themes unlocked by theme-switcher main plugin)
      const themeRow = document.createElement("div");
      themeRow.className = "mtm-row";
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
      themeActions.className = "mtm-row-actions";
      themeActions.setAttribute("data-slot", "field-actions");

      const themeSelect = document.createElement("select");
      themeSelect.className = "mtm-select mtm-theme-select";
      themeSelect.setAttribute("aria-label", t("Тема", "Theme"));

      function populateThemes() {
        const themeApi = window.__multitoolModTheme;
        const currentId =
          themeApi?.themeId?.() ||
          document.documentElement.dataset.theme ||
          "gigatool";

        themeSelect.textContent = "";

        if (!themeApi?.ids) {
          const opt = document.createElement("option");
          opt.value = currentId;
          opt.textContent = currentId === "gigatool" ? "MultiTool" : currentId;
          themeSelect.appendChild(opt);
          themeSelect.value = currentId;
          themeSelect.disabled = true;
          return;
        }

        const allIds = [...themeApi.ids()];
        allIds.sort((a, b) => {
          if (a === "gigatool") return -1;
          if (b === "gigatool") return 1;
          const na = themeApi.name?.(a) || a;
          const nb = themeApi.name?.(b) || b;
          return na.localeCompare(nb);
        });

        for (const id of allIds) {
          const opt = document.createElement("option");
          opt.value = id;
          opt.textContent = themeApi.name?.(id) || id;
          themeSelect.appendChild(opt);
        }
        themeSelect.disabled = false;
        themeSelect.value = allIds.includes(currentId) ? currentId : "gigatool";
      }

      themeSelect.addEventListener("change", () => {
        const themeApi = window.__multitoolModTheme;
        if (themeApi?.setTheme) {
          themeApi.setTheme(themeSelect.value);
        }
      });

      const themeAttrObserver = new MutationObserver(() => {
        const activeId =
          window.__multitoolModTheme?.themeId?.() ||
          document.documentElement.dataset.theme;
        if (activeId && themeSelect.value !== activeId) {
          themeSelect.value = activeId;
        }
      });
      themeAttrObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"]
      });

      populateThemes();

      themeActions.appendChild(themeSelect);
      themeRow.appendChild(themeMain);
      themeRow.appendChild(themeActions);
      card.appendChild(themeRow);

      // Single compact row: label + variant switcher + switch + 3-dots menu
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

      // Compact segmented variant switcher (Dark / Light)
      const segment = document.createElement("div");
      segment.className = "mtm-icon-segment";
      segment.setAttribute("role", "radiogroup");
      segment.setAttribute("aria-label", t("Стиль иконки", "Icon style"));

      const variantButtons = new Map();

      for (const variantKey of ["dark", "light"]) {
        const preset = ICON_VARIANTS[variantKey];
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mtm-icon-seg-btn";
        btn.setAttribute("role", "radio");
        btn.setAttribute("aria-checked", "false");
        btn.setAttribute("data-variant-id", variantKey);
        btn.title = preset.title[lang];

        const img = document.createElement("img");
        img.className = "mtm-icon-seg-img";
        img.alt = "";
        img.width = 18;
        img.height = 18;

        const label = document.createElement("span");
        label.textContent = preset.title[lang];

        btn.appendChild(img);
        btn.appendChild(label);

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

      // Dropdown menu mounted directly in section (outside .mtm-card overflow:hidden,
      // inside [role="dialog"], immune to dialog will-change:transform fixed-position shift)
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

      // Mini-toolbars toggle row (enabled by default)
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
          void handleMiniToolbarsToggle(nextEnabled);
        }
      });

      miniActions.appendChild(miniSwitch.el);
      miniRow.appendChild(miniMain);
      miniRow.appendChild(miniActions);
      card.appendChild(miniRow);

      // Header wordmark toggle row (enabled by default)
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

      section.appendChild(menuEl);
      parent.appendChild(section);

      function refreshPreviews() {
        spec = extractTitlebarSvgSpec();
        for (const variantKey of ["dark", "light"]) {
          const entry = variantButtons.get(variantKey);
          if (!entry) continue;
          const svg = buildTitlebarIconSvg(variantKey, spec);
          entry.img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
        }
      }

      function render() {
        const w = config.windowIcon || {};
        const enabled = Boolean(w.enabled);
        const variant = w.variant === "light" ? "light" : "dark";

        masterSwitch.setChecked(enabled);
        masterSwitch.el.disabled = busy;
        regenItem.disabled = busy;
        miniSwitch.setChecked(config.appearance?.miniToolbars !== false);
        wordmarkSwitch.setChecked(config.appearance?.headerWordmark !== false);

        segment.classList.toggle("mtm-master-off", !enabled);

        for (const variantKey of ["dark", "light"]) {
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

      async function handleMiniToolbarsToggle(nextEnabled) {
        await handleAppearanceToggle("miniToolbars", nextEnabled);
      }

      async function ensureVariantGenerated(variantKey, { force = false } = {}) {
        spec = extractTitlebarSvgSpec();
        const cached = iconState.cachedVariants?.[variantKey];
        if (!force && cached?.exists && cached.sourceHash === spec.hash) {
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
          const variant = config.windowIcon?.variant === "light" ? "light" : "dark";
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
          for (const v of ["dark", "light"]) {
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
        themeAttrObserver.disconnect();
        closeMenu();
        menuEl.remove();
        for (const fn of unsubs) fn();
      };
    }
  };
}
