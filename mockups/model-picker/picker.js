(() => {
  "use strict";

  const STORAGE_KEY = "mtm.modelPickerMockup.v1";
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const LEVEL_NAMES = {
    off: "Без рассуждения",
    minimal: "Минимальный",
    low: "Низкий",
    medium: "Средний",
    high: "Высокий",
    xhigh: "Очень высокий",
    max: "Максимальный"
  };
  const LEVEL_TRIGGER = { ...LEVEL_NAMES, off: "Выкл." };

  const PROVIDERS = [
    { id: "multitool", name: "MultiTool", accent: "var(--accent)", aliases: "мультитул auto авто" },
    { id: "anthropic", name: "Anthropic", accent: "#d97757", aliases: "claude клод антропик" },
    { id: "openai", name: "OpenAI", accent: "var(--fg-muted)", aliases: "gpt гпт chatgpt опенаи" },
    { id: "google", name: "Google", accent: "#5b8def", aliases: "gemini джемини гугл" },
    { id: "zai", name: "Z.ai", accent: "#3d6bff", aliases: "glm zhipu жипу" },
    { id: "xai", name: "xAI", accent: "var(--fg-muted)", aliases: "grok грок" },
    { id: "deepseek", name: "DeepSeek", accent: "#4d6bfe", aliases: "дипсик" }
  ];
  const FAV_TAB = { id: "fav", name: "Избранное", accent: "var(--star)" };
  const TABS = [FAV_TAB, ...PROVIDERS];
  const providerById = new Map(PROVIDERS.map((p) => [p.id, p]));
  const tabById = new Map(TABS.map((t) => [t.id, t]));

  const R5 = ["low", "medium", "high", "xhigh", "max"];
  const O5 = ["minimal", "low", "medium", "high", "max"];

  // [provider, slug, list name, short trigger name, reasoning levels, default level, extra]
  const MODELS = [
    ["multitool", "auto", "Auto Model", "Auto", null, null, { tag: "Авто" }],
    ["multitool", "default", "Default", "Default", null, null],
    ["anthropic", "opus-5.5", "Opus 5.5", "Opus 5.5", R5, "high", { tag: "Новая" }],
    ["anthropic", "sonnet-5.5", "Sonnet 5.5", "Sonnet 5.5", ["off", "low", "medium", "high", "max"], "medium"],
    ["anthropic", "fable-5.2", "Fable 5.2", "Fable 5.2", R5, "high"],
    ["anthropic", "fable-5.1", "Fable 5.1", "Fable 5.1", R5, "medium"],
    ["anthropic", "haiku-5.5", "Haiku 5.5", "Haiku 5.5", ["off", "low", "medium", "max"], "off"],
    ["openai", "gpt-6.2-sol", "GPT-6.2 Sol", "6.2 Sol", O5, "high", { tag: "Новая" }],
    ["openai", "gpt-6.2-sol-codex", "GPT-6.2 Sol Codex", "6.2 Sol Codex", O5, "medium"],
    ["openai", "gpt-6.2-sol-mini", "GPT-6.2 Sol Mini", "6.2 Sol Mini", ["low", "medium", "max"], "medium"],
    ["openai", "gpt-6.1-terra", "GPT-6.1 Terra", "6.1 Terra", O5, "medium"],
    ["openai", "gpt-6.1-terra-mini", "GPT-6.1 Terra Mini", "6.1 Terra Mini", ["low", "medium", "max"], "low"],
    ["openai", "gpt-6.1-terra-nano", "GPT-6.1 Terra Nano", "6.1 Terra Nano", null, null],
    ["openai", "gpt-6-aurora", "GPT-6 Aurora", "6 Aurora", ["low", "medium", "high", "max"], "medium"],
    ["openai", "o7", "o7", "o7", ["low", "medium", "high", "max"], "high"],
    ["openai", "o7-pro", "o7 Pro", "o7 Pro", ["high", "max"], "high"],
    ["openai", "gpt-oss-3-120b", "gpt-oss-3 120B", "oss-3 120B", ["low", "medium", "max"], "medium", { tag: "Бесплатно" }],
    ["openai", "gpt-oss-3-20b", "gpt-oss-3 20B", "oss-3 20B", ["low", "medium", "max"], "low", { tag: "Бесплатно" }],
    ["google", "gemini-4-hydrogen", "Gemini 4 Hydrogen", "4 Hydrogen", ["low", "medium", "high", "max"], "high", { tag: "Превью" }],
    ["google", "gemini-4-helium-flash", "Gemini 4 Helium Flash", "4 Helium Flash", ["off", "low", "medium", "max"], "low"],
    ["google", "gemini-3.5-pro", "Gemini 3.5 Pro", "3.5 Pro", ["low", "high", "max"], "high"],
    ["google", "gemini-3.5-flash-lite", "Gemini 3.5 Flash Lite", "3.5 Flash Lite", null, null],
    ["zai", "glm-5.4", "GLM-5.4", "GLM-5.4", ["off", "low", "high", "max"], "max"],
    ["zai", "glm-5.4-air", "GLM-5.4 Air", "GLM-5.4 Air", ["off", "max"], "off"],
    ["zai", "glm-5v", "GLM-5V", "GLM-5V", null, null],
    ["xai", "grok-6", "Grok 6", "Grok 6", ["low", "medium", "high", "max"], "high"],
    ["xai", "grok-6-fast", "Grok 6 Fast", "Grok 6 Fast", null, null],
    ["xai", "grok-code-2", "Grok Code 2", "Grok Code 2", ["low", "high", "max"], "low"],
    ["deepseek", "deepseek-v5", "DeepSeek V5", "V5", null, null],
    ["deepseek", "deepseek-v5-reasoner", "DeepSeek V5 Reasoner", "V5 Reasoner", ["low", "medium", "max"], "medium"]
  ].map(([provider, slug, name, short, levels, def, extra]) => {
    const p = providerById.get(provider);
    return {
      id: `${provider}/${slug}`,
      provider,
      name,
      short,
      levels,
      def,
      ...extra,
      haystack: `${name} ${short} ${p.name} ${p.aliases}`.toLowerCase()
    };
  });
  const modelById = new Map(MODELS.map((m) => [m.id, m]));

  const DEFAULTS = {
    enabled: true,
    theme: "dark",
    selectedId: "openai/gpt-6.2-sol",
    levels: {},
    favorites: ["anthropic/opus-5.5", "openai/gpt-6.2-sol", "zai/glm-5.4", "google/gemini-4-hydrogen", "anthropic/fable-5.2"],
    tab: "fav"
  };

  // ---------- icons ----------
  const STAR_PATH = "M12 3.6l2.6 5.3 5.8.85-4.2 4.1 1 5.8L12 16.9l-5.2 2.75 1-5.8-4.2-4.1 5.8-.85L12 3.6z";
  const ICON = {
    star: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="${STAR_PATH}" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`,
    starFilled: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}" fill="currentColor" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`,
    search: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><circle cx="7.2" cy="7.2" r="4.7" stroke="currentColor" stroke-width="1.4"/><path d="m10.6 10.6 3.1 3.1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
    check: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><path d="m3.5 8.4 2.9 2.9 6-6.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    chevron: `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true"><path d="M4.5 6.5 8 10l3.5-3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`
  };

  const round2 = (n) => Math.round(n * 100) / 100;

  const CLAUDE_PATH = (() => {
    const lens = [10.3, 8.1, 10.6, 7.6, 9.7, 8.6, 10.4, 7.9, 9.9, 8.3, 10.5, 7.7];
    return lens
      .map((len, i) => {
        const a = (i / lens.length) * Math.PI * 2 - Math.PI / 2 + 0.13;
        const r0 = 2.1;
        return `M${round2(12 + r0 * Math.cos(a))} ${round2(12 + r0 * Math.sin(a))}L${round2(12 + len * Math.cos(a))} ${round2(12 + len * Math.sin(a))}`;
      })
      .join("");
  })();

  const APERTURE_PATH = (() => {
    let d = "";
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 2;
      const b = a + 2.05;
      d += `M${round2(12 + 8.6 * Math.cos(a))} ${round2(12 + 8.6 * Math.sin(a))}L${round2(12 + 3.5 * Math.cos(b))} ${round2(12 + 3.5 * Math.sin(b))}`;
    }
    return d;
  })();

  const OPENAI_PATH =
    "M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z";

  function providerIcon(id) {
    switch (id) {
      case "multitool":
        return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.6" stroke="currentColor" stroke-width="1.6"/><path d="${APERTURE_PATH}" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
      case "anthropic":
        return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="${CLAUDE_PATH}" stroke="#d97757" stroke-width="2.3" stroke-linecap="round"/></svg>`;
      case "openai":
        return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${OPENAI_PATH}" fill="currentColor"/></svg>`;
      case "google":
        return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5c.62 5.55 4.95 9.88 10.5 10.5-5.55.62-9.88 4.95-10.5 10.5-.62-5.55-4.95-9.88-10.5-10.5C7.05 11.38 11.38 7.05 12 1.5Z" fill="url(#mp-g-gemini)"/></svg>`;
      case "zai":
        return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="#3d6bff"/><path d="M8 8.2h8.2L8 15.8h8.2" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      case "xai":
        return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 4.5 19 19.5M19.2 4.5l-5.7 6.2M10.4 13.6 4.8 19.5" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/></svg>`;
      case "deepseek":
        return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12.7c0-4 3.7-7.1 8.3-7.1 3.4 0 6.3 1.7 7.5 4.2l2.4-1.9c.4-.3.95.1.8.6l-1.1 3.6c-.1 4.3-4 7.6-8.9 7.6-5 0-9-3-9-7Z" fill="#4d6bfe"/><circle cx="14.6" cy="10.9" r="1.05" fill="#fff"/></svg>`;
      default:
        return "";
    }
  }

  // ---------- helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  function h(html) {
    const t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }
  function plural(n, one, few, many) {
    const m10 = n % 10;
    const m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }
  const classTimers = new WeakMap();
  function restartClass(el, cls, ms) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    const timers = classTimers.get(el) || {};
    clearTimeout(timers[cls]);
    timers[cls] = setTimeout(() => el.classList.remove(cls), ms);
    classTimers.set(el, timers);
  }

  // ---------- state ----------
  function loadSaved() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (!raw || typeof raw !== "object") return structuredClone(DEFAULTS);
      const merged = { ...structuredClone(DEFAULTS), ...raw };
      if (!modelById.has(merged.selectedId)) merged.selectedId = DEFAULTS.selectedId;
      if (!tabById.has(merged.tab)) merged.tab = DEFAULTS.tab;
      if (!Array.isArray(merged.favorites)) merged.favorites = [...DEFAULTS.favorites];
      if (!merged.levels || typeof merged.levels !== "object") merged.levels = {};
      return merged;
    } catch {
      return structuredClone(DEFAULTS);
    }
  }

  const state = {
    ...loadSaved(),
    open: false,
    query: "",
    highlight: 0,
    visible: [],
    favSnapshot: null
  };

  function persist() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          enabled: state.enabled,
          theme: state.theme,
          selectedId: state.selectedId,
          levels: state.levels,
          favorites: state.favorites,
          tab: state.tab
        })
      );
    } catch {
    }
  }

  const selectedModel = () => modelById.get(state.selectedId) || MODELS[0];
  function levelIndex(model) {
    if (!model.levels) return -1;
    const idx = model.levels.indexOf(state.levels[model.id] ?? model.def);
    return idx >= 0 ? idx : Math.max(0, model.levels.indexOf(model.def));
  }
  const isMaxLevel = (model) => !!model.levels && levelIndex(model) === model.levels.length - 1;

  // ---------- tooltip ----------
  const tipEl = h(`<div class="tip" role="tooltip"><span class="tip-text"></span><kbd class="mp-kbd tip-kbd"></kbd></div>`);
  document.body.append(tipEl);
  const tipText = $(".tip-text", tipEl);
  const tipKbd = $(".tip-kbd", tipEl);
  let tipTimer = 0;
  let tipAnchor = null;

  function placeTip(text, kbd, x, top, bottom) {
    tipText.textContent = text;
    tipKbd.textContent = kbd || "";
    tipKbd.hidden = !kbd;
    tipEl.classList.toggle("has-kbd", !!kbd);
    tipEl.classList.add("is-on");
    const w = tipEl.offsetWidth;
    const ht = tipEl.offsetHeight;
    let y = top - ht - 7;
    if (y < 6) y = bottom + 7;
    tipEl.style.left = `${clamp(x - w / 2, 6, window.innerWidth - w - 6)}px`;
    tipEl.style.top = `${y}px`;
  }
  const tip = {
    showFor(el) {
      const r = el.getBoundingClientRect();
      placeTip(el.dataset.tip, el.dataset.tipKbd, r.left + r.width / 2, r.top, r.bottom);
    },
    showAt(x, top, text) {
      clearTimeout(tipTimer);
      tipAnchor = null;
      placeTip(text, "", x, top, top + 30);
    },
    hide() {
      clearTimeout(tipTimer);
      tipAnchor = null;
      tipEl.classList.remove("is-on");
    }
  };

  document.addEventListener("pointerover", (e) => {
    const el = e.target.closest?.("[data-tip]");
    if (!el || el === tipAnchor) return;
    if (el.matches(".mp-trigger, .stock-trigger") && state.open) return;
    clearTimeout(tipTimer);
    tipAnchor = el;
    const warm = tipEl.classList.contains("is-on");
    tipTimer = setTimeout(() => tip.showFor(el), warm ? 0 : 450);
  });
  document.addEventListener("pointerout", (e) => {
    const el = e.target.closest?.("[data-tip]");
    if (!el || el.contains(e.relatedTarget)) return;
    if (el === tipAnchor) tip.hide();
  });
  document.addEventListener("pointerdown", () => tip.hide(), true);

  // ---------- toast ----------
  const toastEl = $("#toast");
  let toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-on"), 2200);
  }

  // ---------- trigger ----------
  const slot = $("#model-trigger-slot");
  const composerInput = $(".composer-input");
  const trigger = h(`
    <button type="button" class="mp-trigger" aria-haspopup="dialog" aria-expanded="false" aria-controls="mp-pop" data-tip="Выбрать модель" data-tip-kbd="Ctrl+M">
      <span class="mp-trigger-icon"></span>
      <span class="mp-trigger-name"></span>
      <span class="mp-trigger-level"></span>
      <span class="mp-trigger-chev">${ICON.chevron}</span>
    </button>`);
  const stockTrigger = h(`
    <button type="button" class="stock-trigger" data-tip="Выбрать модель" data-tip-kbd="Ctrl+M">
      <span class="stock-trigger-name"></span>
      <span class="stock-trigger-level"></span>
      ${ICON.chevron}
    </button>`);
  slot.append(trigger, stockTrigger);
  const tIcon = $(".mp-trigger-icon", trigger);
  const tName = $(".mp-trigger-name", trigger);
  const tLevel = $(".mp-trigger-level", trigger);

  function renderTrigger({ tick = false, surge = false } = {}) {
    const model = selectedModel();
    const idx = levelIndex(model);
    const level = model.levels ? model.levels[idx] : null;
    tIcon.innerHTML = providerIcon(model.provider);
    tName.textContent = model.short;
    tLevel.textContent = level ? LEVEL_TRIGGER[level] : "";
    tLevel.hidden = !level;
    tLevel.toggleAttribute("data-max", isMaxLevel(model));
    trigger.setAttribute("aria-label", `Модель ${model.name}${level ? `, рассуждение: ${LEVEL_NAMES[level]}` : ""}`);
    $(".stock-trigger-name", stockTrigger).textContent = model.name;
    $(".stock-trigger-level", stockTrigger).textContent = level ? LEVEL_NAMES[level] : "";
    trigger.hidden = !state.enabled;
    stockTrigger.hidden = state.enabled;
    if (tick && level) restartClass(tLevel, "is-tick", 300);
    if (surge) restartClass(trigger, "is-surge", 950);
  }

  // ---------- popover ----------
  const pop = h(`
    <div class="mp-pop" id="mp-pop" role="dialog" aria-label="Выбор модели" hidden>
      <div class="mp-rail" role="tablist" aria-label="Провайдеры">
        <span class="mp-rail-ind" aria-hidden="true"></span>
      </div>
      <div class="mp-search">
        <span class="mp-search-icon">${ICON.search}</span>
        <input class="mp-search-input" type="text" role="combobox" aria-expanded="true" aria-controls="mp-list" aria-autocomplete="list" placeholder="Поиск моделей…" spellcheck="false" autocomplete="off">
        <kbd class="mp-kbd mp-search-esc" hidden>Esc</kbd>
      </div>
      <div class="mp-caption"><span class="mp-caption-title"></span><span class="mp-caption-count"></span></div>
      <div class="mp-list" id="mp-list" role="listbox" aria-label="Модели"></div>
      <div class="mp-reason">
        <div class="mp-reason-head">
          <span class="mp-reason-label">Рассуждение</span>
          <span class="mp-reason-value"></span>
          <span class="mp-reason-model"></span>
          <kbd class="mp-kbd">Ctrl+T</kbd>
        </div>
        <div class="mp-slider" role="slider" tabindex="-1" aria-label="Уровень рассуждения">
          <div class="mp-track"><div class="mp-fill"></div><div class="mp-stops"></div></div>
          <canvas class="mp-fx" aria-hidden="true"></canvas>
          <div class="mp-knob"></div>
        </div>
      </div>
    </div>`);
  document.body.append(pop);

  const rail = $(".mp-rail", pop);
  const railInd = $(".mp-rail-ind", pop);
  const input = $(".mp-search-input", pop);
  const escHint = $(".mp-search-esc", pop);
  const captionTitle = $(".mp-caption-title", pop);
  const captionCount = $(".mp-caption-count", pop);
  const list = $(".mp-list", pop);
  const reason = $(".mp-reason", pop);
  const reasonValue = $(".mp-reason-value", pop);
  const reasonModel = $(".mp-reason-model", pop);
  const slider = $(".mp-slider", pop);
  const stopsEl = $(".mp-stops", pop);
  const knob = $(".mp-knob", pop);
  const track = $(".mp-track", pop);
  const canvas = $(".mp-fx", pop);

  const railTabs = new Map();
  for (const t of TABS) {
    const icon = t.id === "fav" ? `<span class="mp-fav-icon">${ICON.star}${ICON.starFilled}</span>` : providerIcon(t.id);
    const btn = h(`<button type="button" class="mp-rail-tab" role="tab" data-tab="${t.id}" aria-selected="false" aria-label="${esc(t.name)}" data-tip="${esc(t.name)}" tabindex="-1">${icon}<span class="mp-rail-dot" hidden></span></button>`);
    rail.append(btn);
    railTabs.set(t.id, btn);
    if (t.id === "fav") rail.append(h(`<span class="mp-rail-sep" aria-hidden="true"></span>`));
  }

  const isSearching = () => state.query.trim().length > 0;

  function computeVisible() {
    const q = state.query.trim().toLowerCase();
    if (q) {
      const tokens = q.split(/\s+/);
      state.visible = MODELS.filter((m) => tokens.every((t) => m.haystack.includes(t))).sort(
        (a, b) => Number(!a.name.toLowerCase().startsWith(tokens[0])) - Number(!b.name.toLowerCase().startsWith(tokens[0]))
      );
      return;
    }
    if (state.tab === "fav") {
      // Snapshot keeps un-starred rows in place so Ctrl+N mapping doesn't shift under the user.
      if (!state.favSnapshot) state.favSnapshot = state.favorites.filter((id) => modelById.has(id));
      state.visible = state.favSnapshot.map((id) => modelById.get(id));
      return;
    }
    state.visible = MODELS.filter((m) => m.provider === state.tab);
  }

  function highlightName(name) {
    const q = state.query.trim().toLowerCase();
    if (!q) return esc(name);
    const token = q.split(/\s+/).find((t) => name.toLowerCase().includes(t));
    if (!token) return esc(name);
    const at = name.toLowerCase().indexOf(token);
    return `${esc(name.slice(0, at))}<mark>${esc(name.slice(at, at + token.length))}</mark>${esc(name.slice(at + token.length))}`;
  }

  function rowHtml(model, i) {
    const selected = model.id === state.selectedId;
    const fav = state.favorites.includes(model.id);
    const key = i < 10 ? `Ctrl+${(i + 1) % 10}` : "";
    return `
      <div class="mp-row" role="option" id="mp-opt-${i}" data-index="${i}" aria-selected="${selected}"${selected ? " data-selected" : ""}>
        <span class="mp-row-icon">${providerIcon(model.provider)}</span>
        <span class="mp-row-name">${highlightName(model.name)}</span>
        ${selected ? `<span class="mp-row-check" title="Текущая модель">${ICON.check}</span>` : ""}
        ${model.tag ? `<span class="mp-row-tag">${esc(model.tag)}</span>` : ""}
        <span class="mp-row-gap"></span>
        <button type="button" class="mp-row-star" data-star aria-pressed="${fav}" aria-label="${fav ? "Убрать из избранного" : "В избранное"}" tabindex="-1">${fav ? ICON.starFilled : ICON.star}</button>
        ${key ? `<kbd class="mp-kbd">${key}</kbd>` : `<span class="mp-kbd mp-kbd-empty"></span>`}
      </div>`;
  }

  function renderCaption() {
    const n = state.visible.length;
    const count = `${n} ${plural(n, "модель", "модели", "моделей")}`;
    if (isSearching()) {
      captionTitle.textContent = "Во всех провайдерах";
      captionCount.textContent = n ? `Найдено: ${n}` : "";
    } else {
      captionTitle.textContent = tabById.get(state.tab).name;
      captionCount.textContent = n ? count : "";
    }
  }

  function renderList({ keepScroll = false, swapDir = 0 } = {}) {
    const scrollTop = list.scrollTop;
    if (state.visible.length) {
      list.innerHTML = state.visible.map(rowHtml).join("");
    } else if (isSearching()) {
      list.innerHTML = `<div class="mp-empty">Ничего не найдено по запросу «${esc(state.query.trim())}»</div>`;
    } else {
      list.innerHTML = `<div class="mp-empty">${ICON.starFilled}<span>Отмечайте модели звёздочкой, чтобы собрать их здесь</span></div>`;
    }
    if (keepScroll) list.scrollTop = scrollTop;
    state.highlight = clamp(state.highlight, 0, Math.max(0, state.visible.length - 1));
    applyHighlight();
    renderCaption();
    if (swapDir) restartClass(list, swapDir > 0 ? "is-swap-next" : "is-swap-prev", 220);
  }

  function rowAt(i) {
    return list.querySelector(`.mp-row[data-index="${i}"]`);
  }

  function ensureRowVisible(row) {
    if (!row) return;
    const pad = 4;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < list.scrollTop + pad) list.scrollTop = top - pad;
    else if (bottom > list.scrollTop + list.clientHeight - pad) list.scrollTop = bottom - list.clientHeight + pad;
  }

  function applyHighlight({ scroll = false } = {}) {
    for (const row of list.querySelectorAll(".mp-row[data-hl]")) row.removeAttribute("data-hl");
    const row = rowAt(state.highlight);
    if (row) {
      row.setAttribute("data-hl", "");
      input.setAttribute("aria-activedescendant", row.id);
      if (scroll) ensureRowVisible(row);
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }

  function setHighlight(i, { scroll = true } = {}) {
    if (!state.visible.length) return;
    state.highlight = clamp(i, 0, state.visible.length - 1);
    applyHighlight({ scroll });
  }

  function moveHighlight(dir) {
    const n = state.visible.length;
    if (!n) return;
    setHighlight((state.highlight + dir + n) % n);
  }

  function updateRail({ instant = false } = {}) {
    const searching = isSearching();
    const matchProviders = new Set(state.visible.map((m) => m.provider));
    const favMatch = state.visible.some((m) => state.favorites.includes(m.id));
    const currentProvider = selectedModel().provider;
    for (const [id, btn] of railTabs) {
      btn.setAttribute("aria-selected", String(!searching && id === state.tab));
      $(".mp-rail-dot", btn).hidden = id !== currentProvider;
      const dim = searching && !(id === "fav" ? favMatch : matchProviders.has(id));
      btn.toggleAttribute("data-dim", dim);
    }
    const active = railTabs.get(state.tab);
    railInd.classList.toggle("is-instant", instant);
    railInd.style.width = `${active.offsetWidth}px`;
    railInd.style.transform = `translate(${active.offsetLeft}px, -50%)`;
    railInd.style.opacity = searching ? "0" : "1";
    if (instant) {
      void railInd.offsetWidth;
      railInd.classList.remove("is-instant");
    }
    pop.style.setProperty("--tab-accent", searching ? "var(--accent)" : tabById.get(state.tab).accent);
  }

  function setTab(id, dir = 0) {
    const searching = isSearching();
    if (id === state.tab && !searching) return;
    const from = TABS.findIndex((t) => t.id === state.tab);
    const to = TABS.findIndex((t) => t.id === id);
    state.tab = id;
    persist();
    if (searching) {
      state.query = "";
      input.value = "";
      escHint.hidden = true;
    }
    state.favSnapshot = null;
    computeVisible();
    const sel = state.visible.findIndex((m) => m.id === state.selectedId);
    state.highlight = sel >= 0 ? sel : 0;
    list.scrollTop = 0;
    renderList({ swapDir: dir || Math.sign(to - from) });
    ensureRowVisible(rowAt(state.highlight));
    updateRail();
  }

  function cycleTab(dir) {
    const n = TABS.length;
    const i = TABS.findIndex((t) => t.id === state.tab);
    setTab(TABS[(i + dir + n) % n].id, dir);
  }

  function positionPopover() {
    const r = trigger.getBoundingClientRect();
    const w = pop.offsetWidth;
    pop.style.left = `${clamp(r.left - 4, 8, window.innerWidth - w - 8)}px`;
    pop.style.bottom = `${window.innerHeight - r.top + 8}px`;
    pop.style.maxHeight = `${Math.max(240, r.top - 16)}px`;
  }

  let closeTimer = 0;
  let returnFocusEl = null;

  function openPicker() {
    if (state.open || !state.enabled) return;
    clearTimeout(closeTimer);
    state.open = true;
    returnFocusEl = document.activeElement;
    state.query = "";
    input.value = "";
    escHint.hidden = true;
    state.favSnapshot = null;
    pop.hidden = false;
    pop.classList.remove("is-open");
    computeVisible();
    const sel = state.visible.findIndex((m) => m.id === state.selectedId);
    state.highlight = sel >= 0 ? sel : 0;
    list.scrollTop = 0;
    renderList();
    ensureRowVisible(rowAt(state.highlight));
    renderReason({ initial: true });
    updateRail({ instant: true });
    positionPopover();
    requestAnimationFrame(() => pop.classList.add("is-open"));
    input.focus({ preventScroll: true });
    trigger.setAttribute("aria-expanded", "true");
    tip.hide();
    fx.start();
  }

  function closePicker({ restoreFocus = false } = {}) {
    if (!state.open) return;
    state.open = false;
    fx.stop();
    tip.hide();
    pop.classList.remove("is-open");
    trigger.setAttribute("aria-expanded", "false");
    closeTimer = setTimeout(() => {
      pop.hidden = true;
    }, 170);
    if (restoreFocus) {
      const target = returnFocusEl && document.contains(returnFocusEl) && returnFocusEl !== document.body ? returnFocusEl : composerInput;
      target.focus({ preventScroll: true });
    }
  }

  function togglePicker() {
    if (state.open) closePicker({ restoreFocus: true });
    else openPicker();
  }

  function selectModel(id, { close = false, flashIndex = -1 } = {}) {
    const changed = id !== state.selectedId;
    state.selectedId = id;
    persist();
    renderTrigger({ tick: changed });
    if (state.open) {
      renderList({ keepScroll: true });
      updateRail();
      renderReason();
      if (flashIndex >= 0) restartClass(rowAt(flashIndex), "is-flash", 560);
    }
    if (close) closePicker({ restoreFocus: true });
  }

  function pickByIndex(i) {
    const model = state.visible[i];
    if (!model) {
      restartClass(list, "is-swap-next", 220);
      return;
    }
    setHighlight(i);
    selectModel(model.id, { flashIndex: i });
  }

  function toggleFavorite(model) {
    if (!model) return;
    const at = state.favorites.indexOf(model.id);
    const adding = at < 0;
    if (adding) state.favorites.push(model.id);
    else state.favorites.splice(at, 1);
    persist();
    const i = state.visible.indexOf(model);
    renderList({ keepScroll: true });
    if (adding && i >= 0) restartClass($(".mp-row-star", rowAt(i)), "is-pop", 480);
  }

  // ---------- reasoning ----------
  let stopsKey = "";
  let lastMax = false;

  function renderReason({ initial = false, fromDrag = false } = {}) {
    const model = selectedModel();
    const levels = model.levels;
    reasonModel.textContent = model.short;
    if (!levels) {
      reason.setAttribute("data-disabled", "");
      slider.setAttribute("aria-disabled", "true");
      slider.removeAttribute("aria-valuenow");
      slider.removeAttribute("aria-valuetext");
      reasonValue.textContent = "Не поддерживается";
      reasonValue.removeAttribute("data-max");
      slider.removeAttribute("data-max");
      slider.style.setProperty("--f", "0");
      stopsEl.innerHTML = "";
      stopsKey = "";
      lastMax = false;
      fx.setMax(false);
      return;
    }
    reason.removeAttribute("data-disabled");
    slider.removeAttribute("aria-disabled");
    const n = levels.length;
    const idx = levelIndex(model);
    const isMax = idx === n - 1;
    const key = levels.join(",");
    if (key !== stopsKey) {
      stopsEl.innerHTML = levels.map((_, i) => `<span class="mp-stop" style="--k:${i / (n - 1)}"></span>`).join("");
      stopsKey = key;
    }
    stopsEl.querySelectorAll(".mp-stop").forEach((s, i) => s.classList.toggle("is-on", i <= idx));
    if (!fromDrag) slider.style.setProperty("--f", String(idx / (n - 1)));
    const prevText = reasonValue.textContent;
    reasonValue.textContent = LEVEL_NAMES[levels[idx]];
    if (!initial && prevText !== reasonValue.textContent) restartClass(reasonValue, "is-tick", 300);
    reasonValue.toggleAttribute("data-max", isMax);
    slider.toggleAttribute("data-max", isMax);
    slider.setAttribute("aria-valuemin", "0");
    slider.setAttribute("aria-valuemax", String(n - 1));
    slider.setAttribute("aria-valuenow", String(idx));
    slider.setAttribute("aria-valuetext", LEVEL_NAMES[levels[idx]]);
    fx.setMax(isMax);
    if (isMax && !lastMax && !initial) fx.burst();
    lastMax = isMax;
  }

  function setLevel(idx, { fromDrag = false } = {}) {
    const model = selectedModel();
    if (!model.levels) return false;
    const n = model.levels.length;
    idx = clamp(idx, 0, n - 1);
    if (idx === levelIndex(model)) return false;
    state.levels[model.id] = model.levels[idx];
    persist();
    const enteringMax = idx === n - 1;
    renderTrigger({ tick: true, surge: enteringMax && !state.open && !reduceMotion.matches });
    if (state.open) renderReason({ fromDrag });
    return true;
  }

  function stepLevel(dir, { wrap = false } = {}) {
    const model = selectedModel();
    if (!model.levels) {
      restartClass(state.open ? slider : trigger, "is-bump", 340);
      return;
    }
    const n = model.levels.length;
    let idx = levelIndex(model) + dir;
    if (wrap) idx = (idx + n) % n;
    if (!setLevel(idx) && state.open) restartClass(slider, "is-bump", 340);
  }

  function sliderGeometry() {
    const r = slider.getBoundingClientRect();
    const scale = r.width / (slider.offsetWidth || r.width);
    const rad = 13 * scale;
    return { r, rad };
  }

  function fractionAt(clientX) {
    const { r, rad } = sliderGeometry();
    return clamp((clientX - r.left - rad) / (r.width - 2 * rad), 0, 1);
  }

  let drag = null;
  slider.addEventListener("pointerdown", (e) => {
    const model = selectedModel();
    if (!model.levels || e.button !== 0) return;
    e.preventDefault();
    tip.hide();
    slider.setPointerCapture(e.pointerId);
    drag = { startX: e.clientX, moved: false };
    setLevel(Math.round(fractionAt(e.clientX) * (model.levels.length - 1)));
  });
  slider.addEventListener("pointermove", (e) => {
    const model = selectedModel();
    if (!model.levels) return;
    const n = model.levels.length;
    const f = fractionAt(e.clientX);
    if (drag) {
      if (!drag.moved && Math.abs(e.clientX - drag.startX) < 3) return;
      drag.moved = true;
      slider.classList.add("is-dragging");
      slider.style.setProperty("--f", String(f));
      setLevel(Math.round(f * (n - 1)), { fromDrag: true });
      return;
    }
    const idx = Math.round(f * (n - 1));
    const { r, rad } = sliderGeometry();
    tip.showAt(r.left + rad + (r.width - 2 * rad) * (idx / (n - 1)), r.top + 2, LEVEL_NAMES[model.levels[idx]]);
  });
  const endDrag = () => {
    if (!drag) return;
    drag = null;
    slider.classList.remove("is-dragging");
    renderReason();
  };
  slider.addEventListener("pointerup", endDrag);
  slider.addEventListener("pointercancel", endDrag);
  slider.addEventListener("lostpointercapture", endDrag);
  slider.addEventListener("pointerleave", () => {
    if (!drag) tip.hide();
  });
  slider.addEventListener("keydown", (e) => {
    const model = selectedModel();
    if (!model.levels) return;
    const map = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };
    if (e.key in map) {
      e.preventDefault();
      e.stopPropagation();
      stepLevel(map[e.key]);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      e.stopPropagation();
      setLevel(e.key === "Home" ? 0 : model.levels.length - 1);
    }
  });

  // ---------- maximum reasoning effects ----------
  const fx = (() => {
    const ctx = canvas.getContext("2d");
    let w = 0;
    let hgt = 0;
    let raf = 0;
    let last = 0;
    let running = false;
    let visible = false;
    let max = false;
    let motes = [];
    let streaks = [];
    let sparks = [];
    let rings = [];
    let surge = null;

    const DARK_SPARKS = [[255, 255, 255], [165, 243, 252], [103, 232, 249], [96, 165, 250], [167, 139, 250], [134, 239, 172]];
    const LIGHT_SPARKS = [[14, 165, 233], [59, 130, 246], [124, 58, 237], [34, 197, 94], [6, 182, 212]];
    const isLight = () => document.documentElement.dataset.theme === "light";

    function resize() {
      const dpr = window.devicePixelRatio || 1;
      w = canvas.offsetWidth;
      hgt = canvas.offsetHeight;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(hgt * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function geometry() {
      const cr = canvas.getBoundingClientRect();
      const tr = track.getBoundingClientRect();
      const kr = knob.getBoundingClientRect();
      const s = cr.width / (w || cr.width) || 1;
      return {
        tx: (tr.left - cr.left) / s,
        ty: (tr.top - cr.top) / s,
        tw: tr.width / s,
        th: tr.height / s,
        kx: (kr.left + kr.width / 2 - cr.left) / s,
        ky: (kr.top + kr.height / 2 - cr.top) / s,
        kr: kr.width / 2 / s
      };
    }

    function seed(g) {
      motes = Array.from({ length: 34 }, () => ({
        x: Math.random() * g.tw,
        y: 3 + Math.random() * (g.th - 6),
        r: 0.5 + Math.random() * 1.2,
        v: 8 + Math.random() * 28,
        a: 0.35 + Math.random() * 0.6,
        ph: Math.random() * Math.PI * 2,
        tw: 1.5 + Math.random() * 3
      }));
      streaks = Array.from({ length: 3 }, (_, i) => ({
        x: -i * 90 - Math.random() * 60,
        y: 5 + Math.random() * (g.th - 10),
        v: 90 + Math.random() * 70,
        len: 16 + Math.random() * 18,
        a: 0.5 + Math.random() * 0.35,
        wd: 1 + Math.random() * 0.8
      }));
    }

    function drawAmbient(g, dt) {
      if (!motes.length) seed(g);
      // Respawn against the max-level fill end, not the knob, which may still be gliding there.
      const fillEnd = g.tw - g.th / 2;
      const visibleEnd = g.kx - g.tx;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(g.tx, g.ty, g.tw, g.th, g.th / 2);
      ctx.clip();
      ctx.globalCompositeOperation = "lighter";
      for (const m of motes) {
        m.x += m.v * dt;
        m.ph += m.tw * dt;
        if (m.x > fillEnd + 2) {
          m.x = -Math.random() * 20;
          m.y = 3 + Math.random() * (g.th - 6);
        }
        if (m.x > visibleEnd) continue;
        const a = m.a * (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(m.ph)));
        const x = g.tx + m.x;
        const y = g.ty + m.y + Math.sin(m.ph * 0.6) * 1.1;
        if (m.r > 1.1) {
          ctx.fillStyle = `rgba(165, 243, 252, ${a * 0.22})`;
          ctx.beginPath();
          ctx.arc(x, y, m.r * 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = `rgba(255, 255, 255, ${a})`;
        ctx.beginPath();
        ctx.arc(x, y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.lineCap = "round";
      for (const s of streaks) {
        s.x += s.v * dt;
        if (s.x - s.len > fillEnd) {
          s.x = -Math.random() * 160;
          s.y = 5 + Math.random() * (g.th - 10);
        }
        const head = Math.min(g.tx + s.x, g.kx);
        const tail = head - s.len;
        if (head <= g.tx) continue;
        const grad = ctx.createLinearGradient(tail, 0, head, 0);
        grad.addColorStop(0, "rgba(255, 255, 255, 0)");
        grad.addColorStop(1, `rgba(255, 255, 255, ${s.a})`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = s.wd;
        ctx.beginPath();
        ctx.moveTo(tail, g.ty + s.y);
        ctx.lineTo(head, g.ty + s.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    function impact(g) {
      const palette = isLight() ? LIGHT_SPARKS : DARK_SPARKS;
      for (let i = 0; i < 44; i++) {
        const ang = Math.random() * Math.PI * 2;
        const sp = 50 + Math.random() * 200;
        const life = 0.45 + Math.random() * 0.65;
        sparks.push({
          x: g.kx + Math.cos(ang) * g.kr * 0.7,
          y: g.ky + Math.sin(ang) * g.kr * 0.7,
          vx: Math.cos(ang) * sp,
          vy: Math.sin(ang) * sp - 25,
          life,
          max: life,
          r: 0.8 + Math.random() * 1.5,
          c: palette[(Math.random() * palette.length) | 0]
        });
      }
      rings.push({ age: 0, dur: 0.7, from: g.kr, to: g.kr + 34, wd: 2.2 }, { age: -0.1, dur: 0.85, from: g.kr, to: g.kr + 52, wd: 1.3 });
      restartClass(slider, "is-surge", 780);
    }

    function drawSurge(g, dt) {
      surge.age += dt;
      const p = clamp(surge.age / surge.dur, 0, 1);
      const e = p * p * (3 - 2 * p);
      const x = g.tx + 8 + (g.kx - g.tx - 8) * e;
      const y = g.ty + g.th / 2;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(g.tx, g.ty, g.tw, g.th, g.th / 2);
      ctx.clip();
      ctx.globalCompositeOperation = "lighter";
      const trail = ctx.createLinearGradient(x - 80, 0, x, 0);
      trail.addColorStop(0, "rgba(255, 255, 255, 0)");
      trail.addColorStop(1, "rgba(255, 255, 255, 0.8)");
      ctx.strokeStyle = trail;
      ctx.lineWidth = g.th * 0.32;
      ctx.lineCap = "round";
      ctx.shadowColor = "rgba(165, 243, 252, 0.9)";
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(x - 80, y);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.shadowBlur = 0;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, 14);
      glow.addColorStop(0, "rgba(255, 255, 255, 0.95)");
      glow.addColorStop(1, "rgba(165, 243, 252, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (p >= 1) {
        surge = null;
        impact(g);
      }
    }

    function drawSparks(dt) {
      const light = isLight();
      ctx.save();
      ctx.globalCompositeOperation = light ? "source-over" : "lighter";
      ctx.lineCap = "round";
      for (const s of sparks) {
        s.life -= dt;
        const drag = Math.exp(-3.4 * dt);
        s.vx *= drag;
        s.vy = s.vy * drag + 80 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        const a = clamp(s.life / s.max, 0, 1);
        const [r, g, b] = s.c;
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${a * 0.55})`;
        ctx.lineWidth = s.r;
        ctx.beginPath();
        ctx.moveTo(s.x - s.vx * 0.035, s.y - s.vy * 0.035);
        ctx.lineTo(s.x, s.y);
        ctx.stroke();
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${a})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * (0.6 + 0.4 * a), 0, Math.PI * 2);
        ctx.fill();
      }
      sparks = sparks.filter((s) => s.life > 0);
      ctx.restore();
    }

    function drawRings(g, dt) {
      const color = isLight() ? "59, 130, 246" : "125, 211, 252";
      for (const ring of rings) {
        ring.age += dt;
        if (ring.age < 0) continue;
        const p = clamp(ring.age / ring.dur, 0, 1);
        const e = 1 - Math.pow(1 - p, 3);
        ctx.strokeStyle = `rgba(${color}, ${(1 - p) * 0.7})`;
        ctx.lineWidth = ring.wd * (1 - p) + 0.3;
        ctx.beginPath();
        ctx.arc(g.kx, g.ky, ring.from + (ring.to - ring.from) * e, 0, Math.PI * 2);
        ctx.stroke();
      }
      rings = rings.filter((r) => r.age < r.dur);
    }

    const needsFrames = () => visible && ((max && !reduceMotion.matches) || surge || sparks.length || rings.length);

    function tick(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, hgt);
      const g = geometry();
      if (max && !reduceMotion.matches) drawAmbient(g, dt);
      if (surge) drawSurge(g, dt);
      if (sparks.length) drawSparks(dt);
      if (rings.length) drawRings(g, dt);
      if (needsFrames()) {
        raf = requestAnimationFrame(tick);
      } else {
        running = false;
        ctx.clearRect(0, 0, w, hgt);
      }
    }

    function ensureLoop() {
      if (running || !needsFrames()) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }

    new ResizeObserver(() => {
      if (visible) resize();
    }).observe(slider);

    return {
      start() {
        visible = true;
        resize();
        motes = [];
        ensureLoop();
      },
      stop() {
        visible = false;
        cancelAnimationFrame(raf);
        running = false;
        sparks = [];
        rings = [];
        surge = null;
        ctx.clearRect(0, 0, w, hgt);
      },
      setMax(on) {
        if (on === max) return;
        max = on;
        if (on) motes = [];
        ensureLoop();
      },
      burst() {
        if (!visible || reduceMotion.matches) return;
        surge = { age: 0, dur: 0.3 };
        ensureLoop();
      }
    };
  })();

  // ---------- popover events ----------
  // Keep focus in the search field so typing always filters, whatever was clicked.
  pop.addEventListener("mousedown", (e) => {
    if (e.target !== input) e.preventDefault();
  });

  rail.addEventListener("click", (e) => {
    const btn = e.target.closest(".mp-rail-tab");
    if (btn) setTab(btn.dataset.tab);
  });

  input.addEventListener("input", () => {
    state.query = input.value;
    escHint.hidden = !isSearching();
    if (!isSearching()) state.favSnapshot = null;
    computeVisible();
    state.highlight = 0;
    list.scrollTop = 0;
    renderList();
    updateRail();
  });

  list.addEventListener("pointermove", (e) => {
    const row = e.target.closest(".mp-row");
    if (!row) return;
    const i = Number(row.dataset.index);
    if (i !== state.highlight) setHighlight(i, { scroll: false });
  });

  list.addEventListener("click", (e) => {
    const row = e.target.closest(".mp-row");
    if (!row) return;
    const model = state.visible[Number(row.dataset.index)];
    if (!model) return;
    if (e.target.closest("[data-star]")) toggleFavorite(model);
    else selectModel(model.id, { close: true });
  });

  trigger.addEventListener("click", () => togglePicker());
  stockTrigger.addEventListener("click", () => toast("Здесь откроется стандартный пикер MultiTool"));

  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!state.open) return;
      if (pop.contains(e.target) || trigger.contains(e.target)) return;
      closePicker();
    },
    true
  );

  window.addEventListener("resize", () => {
    if (state.open) {
      positionPopover();
      updateRail({ instant: true });
    }
  });

  document.addEventListener("keydown", (e) => {
    const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;

    if (ctrl && e.code === "KeyM") {
      e.preventDefault();
      if (!state.enabled) {
        toast("Здесь откроется стандартный пикер MultiTool");
        return;
      }
      togglePicker();
      return;
    }
    if (!state.enabled) return;
    if (ctrl && e.code === "KeyT") {
      e.preventDefault();
      stepLevel(e.shiftKey ? -1 : 1, { wrap: true });
      return;
    }
    if (!state.open) return;

    const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
    if (ctrl && digit && !e.shiftKey) {
      e.preventDefault();
      const d = Number(digit[1]);
      pickByIndex(d === 0 ? 9 : d - 1);
      return;
    }
    if (ctrl && e.code === "KeyD") {
      e.preventDefault();
      toggleFavorite(state.visible[state.highlight]);
      return;
    }

    switch (e.key) {
      case "Escape":
        e.preventDefault();
        if (isSearching()) {
          input.value = "";
          input.dispatchEvent(new Event("input"));
        } else {
          closePicker({ restoreFocus: true });
        }
        break;
      case "ArrowDown":
        e.preventDefault();
        moveHighlight(1);
        break;
      case "ArrowUp":
        e.preventDefault();
        moveHighlight(-1);
        break;
      case "PageDown":
        e.preventDefault();
        setHighlight(state.highlight + 8);
        break;
      case "PageUp":
        e.preventDefault();
        setHighlight(state.highlight - 8);
        break;
      case "Enter": {
        e.preventDefault();
        const model = state.visible[state.highlight];
        if (model) selectModel(model.id, { close: true });
        break;
      }
      case "Tab":
        e.preventDefault();
        cycleTab(e.shiftKey ? -1 : 1);
        break;
      case "ArrowLeft":
      case "ArrowRight":
        if (document.activeElement === input && !input.value) {
          e.preventDefault();
          stepLevel(e.key === "ArrowLeft" ? -1 : 1);
        }
        break;
      default:
        break;
    }
  });

  // ---------- mockup panel ----------
  const enabledSwitch = $("#toggle-enabled");
  const themeButtons = [...document.querySelectorAll("[data-theme-btn]")];

  function renderPanel() {
    document.documentElement.dataset.theme = state.theme;
    enabledSwitch.setAttribute("aria-checked", String(state.enabled));
    for (const btn of themeButtons) btn.setAttribute("aria-pressed", String(btn.dataset.themeBtn === state.theme));
  }

  enabledSwitch.addEventListener("click", () => {
    state.enabled = !state.enabled;
    if (!state.enabled) closePicker();
    persist();
    renderTrigger();
    renderPanel();
    toast(state.enabled ? "Новый пикер включён" : "Вернулся стандартный пикер");
  });

  for (const btn of themeButtons) {
    btn.addEventListener("click", () => {
      state.theme = btn.dataset.themeBtn;
      persist();
      renderPanel();
    });
  }

  $("#reset").addEventListener("click", () => {
    closePicker();
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
    }
    Object.assign(state, structuredClone(DEFAULTS));
    renderTrigger();
    renderPanel();
    toast("Состояние макета сброшено");
  });

  renderPanel();
  renderTrigger();
})();
