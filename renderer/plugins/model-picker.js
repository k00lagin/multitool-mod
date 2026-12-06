const PREFS_KEY = "mtm.modelPicker.v1";
const ENABLED_CACHE_KEY = "mtm.modelPicker.enabled";
const FAV_TAB = "fav";
const SHORTCUT_ROWS = 10;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const STRINGS = {
  ru: {
    choose: "Выбрать модель",
    search: "Поиск моделей…",
    favorites: "Избранное",
    providers: "Провайдеры",
    everywhere: "Во всех провайдерах",
    found: (n) => `Найдено: ${n}`,
    count: (n) => `${n} ${plural(n, "модель", "модели", "моделей")}`,
    noMatches: (q) => `Ничего не найдено по запросу «${q}»`,
    favEmpty: "Отмечайте модели звёздочкой, чтобы собрать их здесь",
    reasoning: "Рассуждение",
    unsupported: "Не поддерживается",
    addFav: "В избранное",
    removeFav: "Убрать из избранного",
    current: "Текущая модель",
    slider: "Уровень рассуждения",
    list: "Модели",
    dialog: "Выбор модели"
  },
  en: {
    choose: "Choose model",
    search: "Search models…",
    favorites: "Favorites",
    providers: "Providers",
    everywhere: "Across all providers",
    found: (n) => `Found: ${n}`,
    count: (n) => `${n} ${n === 1 ? "model" : "models"}`,
    noMatches: (q) => `No models match “${q}”`,
    favEmpty: "Star models to collect them here",
    reasoning: "Reasoning",
    unsupported: "Not supported",
    addFav: "Add to favorites",
    removeFav: "Remove from favorites",
    current: "Current model",
    slider: "Reasoning level",
    list: "Models",
    dialog: "Model picker"
  }
};

const VARIANT_NAMES = {
  ru: { none: "Без рассуждения", minimal: "Минимальная", low: "Низкая", medium: "Средняя", high: "Высокая", xhigh: "Очень высокая", max: "Максимальная" },
  en: { none: "None", minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Maximum" }
};
const VARIANT_SHORT = {
  ru: { none: "Выкл.", minimal: "Мин.", low: "Низко", medium: "Средне", high: "Высоко", xhigh: "Оч. высоко", max: "Макс" },
  en: { none: "Off", minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "XHigh", max: "Max" }
};
const VARIANT_RANK = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];

const PROVIDER_ALIASES = {
  gigachat: "гигачат гига giga сбер sber",
  "giga4-opd": "гигачат гига giga",
  gigatool: "мультитул multitool",
  deepseek: "дипсик",
  "deepseek-personal": "дипсик",
  anthropic: "claude клод антропик",
  openai: "gpt гпт chatgpt опенаи",
  google: "gemini джемини гугл",
  "google-vertex": "gemini джемини гугл",
  xai: "grok грок",
  zai: "glm zhipu жипу",
  "zai-coding-plan": "glm zhipu жипу",
  zhipuai: "glm жипу",
  "zhipuai-coding-plan": "glm жипу",
  moonshotai: "kimi кими",
  "kimi-for-coding": "kimi кими",
  mistral: "мистраль",
  openrouter: "опенроутер",
  "github-copilot": "copilot копилот",
  qwen: "квен",
  alibaba: "qwen квен"
};

// Providers MultiTool ships without a sprite symbol, plus the aliases the stock ProviderIcon applies.
const ICON_ALIAS = { "deepseek-personal": "deepseek", "giga4-opd": "gigachat", gigatool: "multitool" };
const MOD_ICONS = {
  gigachat: `<svg viewBox="0 0 1000 1000" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M500 0c276.12 0 500 223.84 500 500 0 276.16-223.88 500-500 500C223.88 1000 0 776.12 0 500 0 223.88 223.88 0 500 0zm411.7 378.83c-12.63 87.63-57.18 159.94-94.34 207-57.36 70.66-134.2 131.83-222.39 177.03-87.22 44.72-181.57 71.89-272.84 78.56-15.44.89-29.79 1.33-43.24 1.33-16 0-30.75-.64-44.76-1.9 73.18 57.32 165.39 91.5 265.55 91.5l-.06-.06c238.07 0 431.1-193 431.1-431.07 0-41.31-5.83-81.25-16.68-119.08-.48-1.15-1.26-2.27-2.04-3.31zM561.33 45.6c-147.28 0-281.16 60.74-358.12 162.41l-.49.6c-33.27 40.53-55.39 85-63.91 128.6-4.86 26.54-3.96 50.9 2.71 72.14v-.06c15.82 47.5 54.31 85.6 97.96 96.79 18.15 4.52 35.6 6.41 51.84 5.67l4.28-.38c110.35-9.3 208.75-78.84 290.45-145.72 51.13-42.8 100.04-99.42 103.19-135.99-71.29 34.57-144.89 79.55-229.74 140.35-9.41 6.71-22.24 4.83-29.24-4.28-42.13-54.54-78.81-98.83-115.53-139.3-4-4.44-5.99-10.4-5.4-16.32.56-5.93 3.63-11.42 8.41-14.98C430.23 111.16 542.13 63.36 650.69 53.28c-29.12-5.11-58.98-7.68-89.36-7.68z"/></svg>`,
  // MultiTool window icon tile (LogoSign inside rounded square; light tile in dark theme, dark tile in light theme).
  multitool: `<svg class="mtm-mp-mt-icon" viewBox="0 0 256 256" fill="none" aria-hidden="true"><rect x="0" y="0" width="256" height="256" rx="68" ry="68" fill="var(--mtm-mp-mt-bg)"/><rect x="2" y="2" width="252" height="252" rx="66" ry="66" fill="none" stroke="var(--mtm-mp-mt-border)" stroke-width="4"/><svg x="36.74" y="88" width="182.53" height="80" viewBox="0 0 19.963 8.75" fill="none"><path fill="var(--mtm-mp-mt-fg)" fill-rule="evenodd" d="M9.97674 0C9.98653 1.04702 9.97809 2.11763 9.97809 3.1665V4.54529L11.347 1.98133C11.9982 0.761541 13.2669 0 14.6476 0H19.9582C19.968 1.04702 19.9596 2.11763 19.9596 3.1665L19.9597 8.74573C19.4662 8.75424 19.7252 8.74738 19.2303 8.74745L15.2372 8.74635C15.2309 8.28696 15.2366 7.68101 15.2366 7.21986L15.2374 1.92261C15.2374 1.7869 15.0518 1.74838 14.9981 1.87293L12.0306 8.74573H9.9782L9.72562 8.74952C9.56706 8.75118 9.61998 8.74741 9.24884 8.74745L7.75113 8.74635V8.74573H7.73566L7.75077 8.71729C7.74498 8.26163 7.75052 7.67137 7.75052 7.21986L7.75125 1.92261C7.75127 1.7869 7.56574 1.74838 7.51195 1.87293L4.54444 8.74573H0L3.61134 1.98133C4.26257 0.761541 5.53124 0 6.91198 0H9.97674Z"/></svg></svg>`
};

const STAR_PATH = "M12 3.6l2.6 5.3 5.8.85-4.2 4.1 1 5.8L12 16.9l-5.2 2.75 1-5.8-4.2-4.1 5.8-.85L12 3.6z";
const ICON = {
  star: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="${STAR_PATH}" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`,
  starFilled: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}" fill="currentColor" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`,
  search: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><circle cx="7.2" cy="7.2" r="4.7" stroke="currentColor" stroke-width="1.4"/><path d="m10.6 10.6 3.1 3.1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  check: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><path d="m3.5 8.4 2.9 2.9 6-6.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  chevron: `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true"><path d="M4.5 6.5 8 10l3.5-3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`
};

// ---------- helpers ----------
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const $ = (sel, root) => root.querySelector(sel);

function h(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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

function isLightScheme() {
  const attr = document.documentElement.getAttribute("data-color-scheme") || document.body?.getAttribute("data-color-scheme");
  if (attr === "light" || attr === "dark") return attr === "light";
  return !window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function shortName(name, provider) {
  const prefixes = [provider?.name, provider?.id === "anthropic" ? "Claude" : null].filter(Boolean);
  for (const prefix of prefixes) {
    const re = new RegExp(`^${escapeRe(prefix)}[\\s\\-_:]+(?=[A-Za-zА-Яа-яЁё])`, "i");
    if (re.test(name)) return name.replace(re, "");
  }
  return name;
}

function orderVariants(keys) {
  if (keys.length > 1 && keys.every((k) => VARIANT_RANK.includes(k))) {
    return [...keys].sort((a, b) => VARIANT_RANK.indexOf(a) - VARIANT_RANK.indexOf(b));
  }
  return keys;
}

// ---------- shared prefs ----------
let prefs = null;
function getPrefs() {
  if (prefs) return prefs;
  prefs = { favorites: [], tab: null, variants: {} };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
    if (raw && typeof raw === "object") {
      if (Array.isArray(raw.favorites)) prefs.favorites = raw.favorites.filter((k) => typeof k === "string");
      if (typeof raw.tab === "string") prefs.tab = raw.tab;
      if (raw.variants && typeof raw.variants === "object") prefs.variants = { ...raw.variants };
    }
  } catch {
  }
  return prefs;
}

function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(getPrefs()));
  } catch {
  }
}

// ---------- provider icons ----------
let spriteState = { url: null, ids: null, loading: null };
const spriteListeners = new Set();

function ensureSprite(url) {
  if (!url || spriteState.url === url) return;
  spriteState = { url, ids: null, loading: null };
  spriteState.loading = fetch(url)
    .then((r) => (r.ok ? r.text() : ""))
    .then((svg) => {
      spriteState.ids = new Set([...svg.matchAll(/<symbol\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]));
    })
    .catch(() => {
      spriteState.ids = new Set();
    })
    .finally(() => {
      for (const fn of spriteListeners) fn();
    });
}

function providerIcon(id) {
  const resolved = ICON_ALIAS[id] ?? id;
  if (MOD_ICONS[resolved]) return MOD_ICONS[resolved];
  const { url, ids } = spriteState;
  if (url && ids) {
    const symbol = ids.has(resolved) ? resolved : ids.has("synthetic") ? "synthetic" : null;
    if (symbol) return `<svg aria-hidden="true"><use href="${esc(url)}#${esc(symbol)}"></use></svg>`;
  }
  const letter = esc((id || "?").replace(/[^a-z0-9]/gi, "").slice(0, 1).toUpperCase() || "?");
  return `<span class="mtm-mp-picon-letter" aria-hidden="true">${letter}</span>`;
}

// ---------- enabled flag ----------
let enabledSignal = null;
function enabledAccessor(solid) {
  if (enabledSignal) return enabledSignal[0];
  let initial = true;
  try {
    initial = localStorage.getItem(ENABLED_CACHE_KEY) !== "0";
  } catch {
  }
  enabledSignal = solid.createSignal(initial);
  const [, setEnabled] = enabledSignal;
  const apply = (config) => {
    const next = config?.behavior?.modelPicker !== false;
    setEnabled(next);
    try {
      localStorage.setItem(ENABLED_CACHE_KEY, next ? "1" : "0");
    } catch {
    }
  };
  const api = window.multitoolMod;
  api?.onConfigChanged?.(apply);
  api?.getConfig?.().then(apply).catch((err) => console.warn("[MultiToolMod] Failed to load model picker setting:", err));
  return enabledSignal[0];
}

// ---------- shared tooltip ----------
let tipApi = null;
function getTip() {
  if (tipApi && tipApi.el.isConnected) return tipApi;
  const el = h(`<div class="mtm-mp-tip" role="tooltip"><span class="mtm-mp-tip-text"></span><kbd class="mtm-mp-kbd mtm-mp-tip-kbd"></kbd></div>`);
  document.body.append(el);
  const textEl = $(".mtm-mp-tip-text", el);
  const kbdEl = $(".mtm-mp-tip-kbd", el);
  let timer = 0;
  let anchor = null;
  function place(text, kbd, x, top, bottom) {
    textEl.textContent = text;
    kbdEl.textContent = kbd || "";
    kbdEl.hidden = !kbd;
    el.classList.toggle("has-kbd", !!kbd);
    el.classList.add("is-on");
    const w = el.offsetWidth;
    const ht = el.offsetHeight;
    let y = top - ht - 7;
    if (y < 6) y = bottom + 7;
    el.style.left = `${clamp(x - w / 2, 6, window.innerWidth - w - 6)}px`;
    el.style.top = `${y}px`;
  }
  tipApi = {
    el,
    schedule(target, text, kbd) {
      if (target === anchor) return;
      clearTimeout(timer);
      anchor = target;
      const warm = el.classList.contains("is-on");
      timer = setTimeout(() => {
        if (anchor !== target || !target.isConnected) return;
        const r = target.getBoundingClientRect();
        place(text, kbd, r.left + r.width / 2, r.top, r.bottom);
      }, warm ? 0 : 450);
    },
    showAt(x, top, text) {
      clearTimeout(timer);
      anchor = null;
      place(text, "", x, top, top + 30);
    },
    leave(target) {
      if (target === anchor) tipApi.hide();
    },
    hide() {
      clearTimeout(timer);
      anchor = null;
      el.classList.remove("is-on");
    }
  };
  return tipApi;
}

// ---------- global shortcuts ----------
const instances = new Set();
let globalKeysInstalled = false;

function inForeignDialog(el) {
  const dialog = el?.closest?.('[role="dialog"], [role="alertdialog"]');
  return !!dialog && !dialog.classList.contains("mtm-mp-pop");
}

function pickInstance() {
  const open = [...instances].find((i) => i.isOpen());
  if (open) return open;
  const live = [...instances].filter((i) => i.isAvailable());
  if (!live.length) return null;
  const active = document.activeElement;
  return live.find((i) => i.scopeContains(active)) ?? live[live.length - 1];
}

function installGlobalKeys() {
  if (globalKeysInstalled) return;
  globalKeysInstalled = true;
  window.addEventListener(
    "keydown",
    (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.code !== "KeyM" && e.code !== "KeyT") return;
      if (e.code === "KeyM" && e.shiftKey) return;
      const target = pickInstance();
      if (!target) return;
      if (!target.isOpen() && inForeignDialog(document.activeElement)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "KeyM") target.toggle();
      else target.stepLevel(e.shiftKey ? -1 : 1, { wrap: true });
    },
    true
  );
}

// ---------- entry point ----------
export function renderModModelPicker(props, deps) {
  const { solid } = deps;
  const enabled = enabledAccessor(solid);
  return solid.createComponent(solid.Show, {
    get when() {
      return enabled();
    },
    get fallback() {
      return solid.createComponent(deps.stock, props);
    },
    get children() {
      return solid.createComponent((p) => {
        try {
          return createModelPicker(p, deps);
        } catch (err) {
          console.error("[MultiToolMod] Model picker failed, using stock selector:", err);
          return solid.createComponent(deps.stock, p);
        }
      }, props);
    }
  });
}

function createModelPicker(props, deps) {
  const { solid, app } = deps;
  const language = deps.useLanguage();
  const model = props.model ?? deps.useLocal().model;
  const globalSync = deps.useGlobalSync();
  const ultra = () => props.ultra;

  ensureSprite(deps.spriteUrl);
  installGlobalKeys();

  const lang = () => (String(language.locale?.() ?? "en").startsWith("ru") ? "ru" : "en");
  const S = () => STRINGS[lang()];
  const t = (key) => {
    try {
      const value = language.t(key);
      return value && value !== key ? value : null;
    } catch {
      return null;
    }
  };

  const isBuiltin = (id) => (app.isBuiltin ? app.isBuiltin(id) : id === "deepseek" || id === "gigachat");
  // Builtin providers (DeepSeek, GigaChat, …) all ship through MultiTool itself, so they share one rail tab.
  const BUILTIN_TAB = "multitool";
  const tabIdOf = (id) => (isBuiltin(id) ? BUILTIN_TAB : id);
  const popular = app.popularProviders ?? [];
  const menuFor = (item, teamAvailable) =>
    app.modelMenuOptions
      ? app.modelMenuOptions({ providerID: item.provider.id, variants: item.variants, teamAvailable })
      : { team: false, options: Object.keys(item.variants ?? {}) };
  const teamCapable = (item) => menuFor(item, ultra()?.available?.(item) ?? false).team;

  function levelsFor(item) {
    if (!item) return null;
    const menu = menuFor(item, ultra()?.available?.(item) ?? false);
    if (menu.team) return { kind: "team", options: menu.options };
    const options = orderVariants(menu.options);
    return options.length ? { kind: "variant", options } : null;
  }

  function levelValue(item, levels) {
    if (!levels) return null;
    if (levels.kind === "team") return ultra()?.enabled?.() ? "team" : "normal";
    const value = model.variant.current();
    return levels.options.includes(value) ? value : levels.options[0];
  }

  function levelLabel(levels, value, short = false) {
    if (!levels || !value) return "";
    if (levels.kind === "team") return t(value === "team" ? "model.mode.team" : "model.mode.normal") ?? value;
    const word = t(short ? `model.variant.short.${value}` : `model.variant.${value}`);
    if (word) return word;
    const table = short ? VARIANT_SHORT : VARIANT_NAMES;
    return table[lang()][value] ?? VARIANT_NAMES[lang()][value] ?? value[0].toUpperCase() + value.slice(1);
  }

  const keyOf = (item) => `${item.provider.id}/${item.id}`;

  const catalog = solid.createMemo(() => {
    const all = model
      .list()
      .filter((m) => model.visible({ modelID: m.id, providerID: m.provider.id }))
      .filter((m) => !props.provider || m.provider.id === props.provider);
    const rank = (id) => (popular.includes(id) ? popular.indexOf(id) : popular.length);
    const byTab = new Map();
    for (const m of all) {
      const tid = tabIdOf(m.provider.id);
      const rows = byTab.get(tid);
      if (rows) rows.push(m);
      else byTab.set(tid, [m]);
    }
    const ids = [...byTab.keys()].sort((a, b) =>
      a === b ? 0 : a === BUILTIN_TAB ? -1 : b === BUILTIN_TAB ? 1 : rank(a) - rank(b)
    );
    const providers = ids.map((id) => {
      const rows = byTab.get(id).sort((a, b) => a.name.localeCompare(b.name));
      const name = id === BUILTIN_TAB ? "MultiTool" : rows[0].provider.name || id;
      return {
        id,
        name,
        models: rows.map((raw) => {
          const short = shortName(raw.name, raw.provider);
          return {
            key: keyOf(raw),
            raw,
            providerId: raw.provider.id,
            name: raw.name,
            short,
            free: app.isFree ? app.isFree(id, raw.cost) : false,
            latest: !!raw.latest,
            haystack: `${raw.name} ${short} ${raw.id} ${name} ${id} ${PROVIDER_ALIASES[id] ?? ""}`.toLowerCase()
          };
        })
      };
    });
    const byKey = new Map();
    for (const p of providers) for (const m of p.models) byKey.set(m.key, m);
    return { providers, byKey, models: providers.flatMap((p) => p.models) };
  });

  const currentItem = () => model.current();
  const currentKey = () => {
    const item = currentItem();
    return item ? keyOf(item) : null;
  };

  const [isOpen, setOpen] = solid.createSignal(false);

  const state = {
    query: "",
    tab: null,
    highlight: 0,
    visible: [],
    favSnapshot: null,
    returnFocus: null
  };

  let trigger = null;
  let pop = null;
  let dom = null;
  let fx = null;
  let disposed = false;

  // ---------- trigger content ----------
  const content = h(`
    <span class="mtm-mp-trig">
      <span class="mtm-mp-trig-icon"></span>
      <span class="mtm-mp-trig-name"></span>
      <span class="mtm-mp-trig-level"></span>
      <span class="mtm-mp-trig-note"></span>
    </span>`);
  const tIcon = $(".mtm-mp-trig-icon", content);
  const tName = $(".mtm-mp-trig-name", content);
  const tLevel = $(".mtm-mp-trig-level", content);
  const tNote = $(".mtm-mp-trig-note", content);

  let lastSnap = null;

  function snapshot() {
    const item = currentItem();
    const levels = levelsFor(item);
    const value = levelValue(item, levels);
    const n = levels?.options.length ?? 0;
    const idx = levels ? levels.options.indexOf(value) : -1;
    return {
      item,
      key: item ? keyOf(item) : null,
      levels,
      value,
      idx,
      isMax: levels?.kind === "variant" && n > 1 && idx === n - 1,
      unavailable: !!ultra()?.unavailable?.()
    };
  }

  function renderTrigger(snap, prev) {
    const item = snap.item;
    tIcon.innerHTML = item ? providerIcon(item.provider.id) : "";
    tIcon.hidden = !item;
    tName.textContent = item ? shortName(item.name, item.provider) : t("dialog.model.select.title") ?? S().choose;
    const level = levelLabel(snap.levels, snap.value, true);
    tLevel.textContent = level;
    tLevel.hidden = !level;
    tLevel.toggleAttribute("data-max", snap.isMax);
    const note = snap.unavailable ? t("model.mode.team.unavailable") : null;
    tNote.textContent = note ? `· ${note}` : "";
    tNote.hidden = !note;
    if (prev && level && (prev.key !== snap.key || prev.value !== snap.value)) restartClass(tLevel, "is-tick", 300);
    if (prev && snap.isMax && !prev.isMax && prev.key === snap.key && !isOpen() && !reduceMotion.matches) {
      restartClass(content, "is-surge", 950);
    }
    const full = levelLabel(snap.levels, snap.value);
    trigger?.setAttribute("aria-label", item ? `${item.name}${full ? `, ${full}` : ""}` : S().choose);
  }

  solid.createEffect(() => {
    const snap = snapshot();
    const cat = catalog();
    const disabled = !!props.triggerProps?.disabled;
    void cat;
    solid.untrack(() => {
      const prev = lastSnap;
      lastSnap = snap;
      if (snap.key && snap.value && snap.levels?.kind === "variant") {
        const p = getPrefs();
        if (p.variants[snap.key] !== snap.value) {
          p.variants[snap.key] = snap.value;
          savePrefs();
        }
      }
      renderTrigger(snap, prev);
      if (isOpen()) {
        if (disabled) {
          closePicker();
          return;
        }
        computeVisible();
        renderList({ keepScroll: true });
        updateRail();
        renderReason({ initial: !prev || prev.key !== snap.key });
      }
    });
  });

  spriteListeners.add(onSpriteLoaded);
  function onSpriteLoaded() {
    if (disposed || !lastSnap) return;
    renderTrigger(lastSnap, null);
    if (dom) {
      buildRail();
      if (isOpen()) {
        renderList({ keepScroll: true });
        updateRail({ instant: true });
      }
    }
  }

  // ---------- popover ----------
  function ensurePop() {
    if (pop) return;
    pop = h(`
      <div class="mtm-mp-pop" role="dialog" data-prevent-autofocus hidden>
        <div class="mtm-mp-rail" role="tablist">
          <span class="mtm-mp-rail-ind" aria-hidden="true"></span>
        </div>
        <div class="mtm-mp-search">
          <span class="mtm-mp-search-icon">${ICON.search}</span>
          <input class="mtm-mp-search-input" type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" spellcheck="false" autocomplete="off">
          <kbd class="mtm-mp-kbd mtm-mp-search-esc" hidden>Esc</kbd>
        </div>
        <div class="mtm-mp-caption"><span class="mtm-mp-caption-title"></span><span class="mtm-mp-caption-count"></span></div>
        <div class="mtm-mp-list" role="listbox"></div>
        <div class="mtm-mp-reason">
          <div class="mtm-mp-reason-head">
            <span class="mtm-mp-reason-label"></span>
            <span class="mtm-mp-reason-value"></span>
            <span class="mtm-mp-reason-model"></span>
            <kbd class="mtm-mp-kbd">Ctrl+T</kbd>
          </div>
          <div class="mtm-mp-slider" role="slider" tabindex="-1">
            <div class="mtm-mp-track"><div class="mtm-mp-fill"></div><div class="mtm-mp-stops"></div></div>
            <canvas class="mtm-mp-fx" aria-hidden="true"></canvas>
            <div class="mtm-mp-knob"></div>
          </div>
        </div>
      </div>`);
    document.body.append(pop);
    dom = {
      rail: $(".mtm-mp-rail", pop),
      railInd: $(".mtm-mp-rail-ind", pop),
      input: $(".mtm-mp-search-input", pop),
      escHint: $(".mtm-mp-search-esc", pop),
      captionTitle: $(".mtm-mp-caption-title", pop),
      captionCount: $(".mtm-mp-caption-count", pop),
      list: $(".mtm-mp-list", pop),
      reason: $(".mtm-mp-reason", pop),
      reasonLabel: $(".mtm-mp-reason-label", pop),
      reasonValue: $(".mtm-mp-reason-value", pop),
      reasonModel: $(".mtm-mp-reason-model", pop),
      slider: $(".mtm-mp-slider", pop),
      stops: $(".mtm-mp-stops", pop),
      knob: $(".mtm-mp-knob", pop),
      track: $(".mtm-mp-track", pop),
      canvas: $(".mtm-mp-fx", pop),
      tabs: new Map()
    };
    fx = createFx(dom);
    wirePopover();
  }

  function applyStrings() {
    const s = S();
    pop.setAttribute("aria-label", s.dialog);
    dom.rail.setAttribute("aria-label", s.providers);
    dom.input.placeholder = s.search;
    dom.list.setAttribute("aria-label", s.list);
    dom.slider.setAttribute("aria-label", s.slider);
  }

  function tabIds() {
    return [FAV_TAB, ...catalog().providers.map((p) => p.id)];
  }

  function tabName(id) {
    if (id === FAV_TAB) return S().favorites;
    return catalog().providers.find((p) => p.id === id)?.name ?? id;
  }

  let railKey = "";
  function buildRail() {
    const ids = tabIds();
    const key = `${ids.join("|")}::${spriteState.ids ? "s" : "-"}::${lang()}`;
    if (key === railKey) return;
    railKey = key;
    for (const btn of dom.tabs.values()) btn.remove();
    dom.rail.querySelector(".mtm-mp-rail-sep")?.remove();
    dom.tabs.clear();
    for (const id of ids) {
      const name = tabName(id);
      const icon = id === FAV_TAB ? `<span class="mtm-mp-fav-icon">${ICON.star}${ICON.starFilled}</span>` : providerIcon(id);
      const btn = h(
        `<button type="button" class="mtm-mp-rail-tab" role="tab" data-tab="${esc(id)}" aria-selected="false" aria-label="${esc(name)}" tabindex="-1">${icon}<span class="mtm-mp-rail-dot" hidden></span></button>`
      );
      btn.dataset.tip = name;
      dom.rail.append(btn);
      dom.tabs.set(id, btn);
      if (id === FAV_TAB) dom.rail.append(h(`<span class="mtm-mp-rail-sep" aria-hidden="true"></span>`));
    }
  }

  const isSearching = () => state.query.trim().length > 0;

  function validTab(id) {
    return id === FAV_TAB || catalog().providers.some((p) => p.id === id);
  }

  function initialTab() {
    const saved = getPrefs().tab;
    const favCount = favoriteKeys().length;
    if (saved && validTab(saved) && !(saved === FAV_TAB && favCount === 0)) return saved;
    if (favCount > 0) return FAV_TAB;
    const cur = currentItem();
    const curTab = cur ? tabIdOf(cur.provider.id) : null;
    return curTab && validTab(curTab) ? curTab : catalog().providers[0]?.id ?? FAV_TAB;
  }

  function favoriteKeys() {
    const byKey = catalog().byKey;
    return getPrefs().favorites.filter((k) => byKey.has(k));
  }

  function computeVisible() {
    const cat = catalog();
    const q = state.query.trim().toLowerCase();
    if (q) {
      const tokens = q.split(/\s+/);
      state.visible = cat.models
        .filter((m) => tokens.every((tk) => m.haystack.includes(tk)))
        .sort((a, b) => Number(!a.name.toLowerCase().startsWith(tokens[0])) - Number(!b.name.toLowerCase().startsWith(tokens[0])));
      return;
    }
    if (!validTab(state.tab)) state.tab = initialTab();
    if (state.tab === FAV_TAB) {
      // Snapshot keeps un-starred rows in place so the Ctrl+N mapping doesn't shift under the user.
      if (!state.favSnapshot) state.favSnapshot = favoriteKeys();
      state.visible = state.favSnapshot.map((k) => cat.byKey.get(k)).filter(Boolean);
      return;
    }
    state.visible = cat.providers.find((p) => p.id === state.tab)?.models ?? [];
  }

  function highlightName(name) {
    const q = state.query.trim().toLowerCase();
    if (!q) return esc(name);
    const token = q.split(/\s+/).find((tk) => name.toLowerCase().includes(tk));
    if (!token) return esc(name);
    const at = name.toLowerCase().indexOf(token);
    return `${esc(name.slice(0, at))}<mark>${esc(name.slice(at, at + token.length))}</mark>${esc(name.slice(at + token.length))}`;
  }

  function rowHtml(entry, i) {
    const s = S();
    const selected = entry.key === currentKey();
    const fav = getPrefs().favorites.includes(entry.key);
    const kbd = i < SHORTCUT_ROWS ? `Ctrl+${(i + 1) % 10}` : "";
    const tags = [entry.free ? t("model.tag.free") : null, entry.latest ? t("model.tag.latest") : null].filter(Boolean);
    return `
      <div class="mtm-mp-row" role="option" data-index="${i}" aria-selected="${selected}"${selected ? " data-selected" : ""}>
        <span class="mtm-mp-row-icon">${providerIcon(entry.providerId)}</span>
        <span class="mtm-mp-row-name">${highlightName(entry.name)}</span>
        ${selected ? `<span class="mtm-mp-row-check" title="${esc(s.current)}">${ICON.check}</span>` : ""}
        ${tags.map((tag) => `<span class="mtm-mp-row-tag">${esc(tag)}</span>`).join("")}
        <span class="mtm-mp-row-gap"></span>
        <button type="button" class="mtm-mp-row-star" data-star aria-pressed="${fav}" aria-label="${esc(fav ? s.removeFav : s.addFav)}" tabindex="-1">${fav ? ICON.starFilled : ICON.star}</button>
        ${kbd ? `<kbd class="mtm-mp-kbd">${kbd}</kbd>` : `<span class="mtm-mp-kbd mtm-mp-kbd-empty"></span>`}
      </div>`;
  }

  function renderCaption() {
    const s = S();
    const n = state.visible.length;
    if (isSearching()) {
      dom.captionTitle.textContent = s.everywhere;
      dom.captionCount.textContent = n ? s.found(n) : "";
    } else {
      dom.captionTitle.textContent = tabName(state.tab);
      dom.captionCount.textContent = n ? s.count(n) : "";
    }
  }

  function renderEmpty() {
    const s = S();
    if (isSearching()) return `<div class="mtm-mp-empty">${esc(s.noMatches(state.query.trim()))}</div>`;
    if (!catalog().providers.length) {
      if (globalSync.data?.provider_failed) {
        return `<div class="mtm-mp-empty"><span>${esc(t("dialog.model.loadFailed") ?? "")}</span><button type="button" class="mtm-mp-retry" data-retry>${esc(t("dialog.model.loadFailed.retry") ?? "Retry")}</button></div>`;
      }
      return `<div class="mtm-mp-empty">${esc(t("dialog.model.empty") ?? "")}</div>`;
    }
    return `<div class="mtm-mp-empty">${ICON.starFilled}<span>${esc(s.favEmpty)}</span></div>`;
  }

  function renderList({ keepScroll = false, swapDir = 0 } = {}) {
    const list = dom.list;
    const scrollTop = list.scrollTop;
    list.innerHTML = state.visible.length ? state.visible.map(rowHtml).join("") : renderEmpty();
    if (keepScroll) list.scrollTop = scrollTop;
    state.highlight = clamp(state.highlight, 0, Math.max(0, state.visible.length - 1));
    applyHighlight();
    renderCaption();
    if (swapDir) restartClass(list, swapDir > 0 ? "is-swap-next" : "is-swap-prev", 220);
  }

  const rowAt = (i) => dom.list.querySelector(`.mtm-mp-row[data-index="${i}"]`);

  function ensureRowVisible(row) {
    if (!row) return;
    const list = dom.list;
    const pad = 4;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < list.scrollTop + pad) list.scrollTop = top - pad;
    else if (bottom > list.scrollTop + list.clientHeight - pad) list.scrollTop = bottom - list.clientHeight + pad;
  }

  function applyHighlight({ scroll = false } = {}) {
    for (const row of dom.list.querySelectorAll(".mtm-mp-row[data-hl]")) row.removeAttribute("data-hl");
    const row = rowAt(state.highlight);
    if (row) {
      row.setAttribute("data-hl", "");
      if (scroll) ensureRowVisible(row);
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
    buildRail();
    const searching = isSearching();
    const matchProviders = new Set(state.visible.map((m) => tabIdOf(m.providerId)));
    const favs = new Set(getPrefs().favorites);
    const favMatch = state.visible.some((m) => favs.has(m.key));
    const cur = currentItem();
    const currentTab = cur ? tabIdOf(cur.provider.id) : null;
    for (const [id, btn] of dom.tabs) {
      btn.setAttribute("aria-selected", String(!searching && id === state.tab));
      $(".mtm-mp-rail-dot", btn).hidden = id !== currentTab;
      btn.toggleAttribute("data-dim", searching && !(id === FAV_TAB ? favMatch : matchProviders.has(id)));
    }
    const active = dom.tabs.get(state.tab);
    const ind = dom.railInd;
    if (!active) {
      ind.style.opacity = "0";
      return;
    }
    ind.classList.toggle("is-instant", instant);
    ind.style.width = `${active.offsetWidth}px`;
    ind.style.transform = `translate(${active.offsetLeft}px, -50%)`;
    ind.style.opacity = searching ? "0" : "1";
    if (instant) {
      void ind.offsetWidth;
      ind.classList.remove("is-instant");
    }
    if (!searching) {
      const rail = dom.rail;
      const left = active.offsetLeft - 8;
      const right = active.offsetLeft + active.offsetWidth + 8;
      if (left < rail.scrollLeft) rail.scrollLeft = left;
      else if (right > rail.scrollLeft + rail.clientWidth) rail.scrollLeft = right - rail.clientWidth;
    }
  }

  function setTab(id, dir = 0) {
    const searching = isSearching();
    if (id === state.tab && !searching) return;
    const ids = tabIds();
    const from = ids.indexOf(state.tab);
    const to = ids.indexOf(id);
    state.tab = id;
    getPrefs().tab = id;
    savePrefs();
    if (searching) {
      state.query = "";
      dom.input.value = "";
      dom.escHint.hidden = true;
    }
    state.favSnapshot = null;
    computeVisible();
    const sel = state.visible.findIndex((m) => m.key === currentKey());
    state.highlight = sel >= 0 ? sel : 0;
    dom.list.scrollTop = 0;
    renderList({ swapDir: dir || Math.sign(to - from) });
    ensureRowVisible(rowAt(state.highlight));
    updateRail();
  }

  function cycleTab(dir) {
    const ids = tabIds();
    const n = ids.length;
    const i = Math.max(0, ids.indexOf(state.tab));
    setTab(ids[(i + dir + n) % n], dir);
  }

  function positionPopover() {
    if (!trigger?.isConnected) return;
    const r = trigger.getBoundingClientRect();
    const w = pop.offsetWidth;
    pop.style.left = `${clamp(r.right - w, 8, window.innerWidth - w - 8)}px`;
    const above = r.top - 16;
    const below = window.innerHeight - r.bottom - 16;
    if (above >= 380 || above >= below) {
      pop.dataset.side = "top";
      pop.style.top = "";
      pop.style.bottom = `${window.innerHeight - r.top + 6}px`;
      pop.style.maxHeight = `${Math.max(220, above)}px`;
    } else {
      pop.dataset.side = "bottom";
      pop.style.bottom = "";
      pop.style.top = `${r.bottom + 6}px`;
      pop.style.maxHeight = `${Math.max(220, below)}px`;
    }
  }

  let hideTimer = 0;

  function openPicker() {
    if (isOpen() || disposed || !trigger?.isConnected) return;
    if (props.triggerProps?.disabled) return;
    ensurePop();
    applyStrings();
    clearTimeout(hideTimer);
    setOpen(true);
    state.returnFocus = document.activeElement;
    state.query = "";
    dom.input.value = "";
    dom.escHint.hidden = true;
    state.favSnapshot = null;
    state.tab = state.tab && validTab(state.tab) ? state.tab : initialTab();
    pop.hidden = false;
    pop.classList.remove("is-open");
    buildRail();
    computeVisible();
    const sel = state.visible.findIndex((m) => m.key === currentKey());
    state.highlight = sel >= 0 ? sel : 0;
    dom.list.scrollTop = 0;
    renderList();
    ensureRowVisible(rowAt(state.highlight));
    renderReason({ initial: true });
    positionPopover();
    updateRail({ instant: true });
    requestAnimationFrame(() => pop?.classList.add("is-open"));
    dom.input.focus({ preventScroll: true });
    getTip().hide();
    fx.start();
    document.addEventListener("pointerdown", onOutsidePointer, true);
    window.addEventListener("resize", onResize);
  }

  function closePicker(reason) {
    if (!isOpen()) return;
    setOpen(false);
    fx.stop();
    getTip().hide();
    pop.classList.remove("is-open");
    document.removeEventListener("pointerdown", onOutsidePointer, true);
    window.removeEventListener("resize", onResize);
    hideTimer = setTimeout(() => {
      if (pop && !isOpen()) pop.hidden = true;
    }, 170);
    if (reason === "escape" || reason === "select") {
      if (props.onClose) {
        queueMicrotask(() => props.onClose?.(reason));
      } else {
        const target = state.returnFocus;
        (target && target !== document.body && target.isConnected ? target : trigger)?.focus?.({ preventScroll: true });
      }
    }
  }

  function toggle() {
    if (isOpen()) closePicker("escape");
    else openPicker();
  }

  function onOutsidePointer(e) {
    if (pop.contains(e.target) || trigger?.contains(e.target)) return;
    closePicker("outside");
  }

  function onResize() {
    positionPopover();
    updateRail({ instant: true });
  }

  function selectModel(entry, { close = false, flashIndex = -1 } = {}) {
    if (!entry) return;
    const raw = entry.raw;
    const levels = levelsFor(raw);
    const remembered = getPrefs().variants[entry.key];
    const kept = model.variant.selected?.();
    app.trackAction?.("model.select", "composer");
    model.set({ modelID: raw.id, providerID: raw.provider.id }, { recent: true });
    if (!teamCapable(raw)) ultra()?.set?.(false);
    if (levels?.kind === "variant") {
      const next = levels.options.includes(remembered)
        ? remembered
        : levels.options.includes(kept)
          ? kept
          : Object.hasOwn(raw.variants ?? {}, "medium")
            ? "medium"
            : void 0;
      if (next !== model.variant.selected?.()) model.variant.set(next);
    }
    if (close) {
      closePicker("select");
      return;
    }
    if (flashIndex >= 0) restartClass(rowAt(flashIndex), "is-flash", 560);
  }

  function pickByIndex(i) {
    const entry = state.visible[i];
    if (!entry) {
      restartClass(dom.list, "is-swap-next", 220);
      return;
    }
    setHighlight(i);
    selectModel(entry, { flashIndex: i });
  }

  function toggleFavorite(entry) {
    if (!entry) return;
    const p = getPrefs();
    const at = p.favorites.indexOf(entry.key);
    const adding = at < 0;
    if (adding) p.favorites.push(entry.key);
    else p.favorites.splice(at, 1);
    savePrefs();
    const i = state.visible.indexOf(entry);
    renderList({ keepScroll: true });
    updateRail();
    if (adding && i >= 0) restartClass($(".mtm-mp-row-star", rowAt(i)), "is-pop", 480);
  }

  // ---------- reasoning ----------
  let stopsKey = "";
  let lastMax = false;

  function renderReason({ initial = false, fromDrag = false } = {}) {
    const s = S();
    const snap = lastSnap ?? snapshot();
    const item = snap.item;
    const levels = snap.levels;
    dom.reasonModel.textContent = item ? shortName(item.name, item.provider) : "";
    dom.reasonLabel.textContent = levels?.kind === "team" ? t("model.mode.title") ?? s.reasoning : s.reasoning;
    const { reason, slider, stops, reasonValue } = dom;
    if (!levels || levels.options.length < 2) {
      reason.toggleAttribute("data-disabled", !levels);
      reason.toggleAttribute("data-single", !!levels);
      slider.setAttribute("aria-disabled", "true");
      slider.removeAttribute("aria-valuenow");
      slider.removeAttribute("aria-valuetext");
      reasonValue.textContent = levels ? levelLabel(levels, snap.value) : s.unsupported;
      reasonValue.removeAttribute("data-max");
      slider.removeAttribute("data-max");
      slider.style.setProperty("--f", levels ? "1" : "0");
      stops.innerHTML = "";
      stopsKey = "";
      lastMax = false;
      fx.setMax(false);
      return;
    }
    reason.removeAttribute("data-disabled");
    reason.removeAttribute("data-single");
    slider.removeAttribute("aria-disabled");
    const n = levels.options.length;
    const idx = Math.max(0, snap.idx);
    const key = levels.options.join(",");
    if (key !== stopsKey) {
      stops.innerHTML = levels.options.map((_, i) => `<span class="mtm-mp-stop" style="--k:${i / (n - 1)}"></span>`).join("");
      stopsKey = key;
    }
    stops.querySelectorAll(".mtm-mp-stop").forEach((el, i) => el.classList.toggle("is-on", i <= idx));
    if (!fromDrag && !drag) slider.style.setProperty("--f", String(idx / (n - 1)));
    const prevText = reasonValue.textContent;
    const label = levelLabel(levels, snap.value);
    reasonValue.textContent = label;
    if (!initial && prevText !== label) restartClass(reasonValue, "is-tick", 300);
    reasonValue.toggleAttribute("data-max", snap.isMax);
    slider.toggleAttribute("data-max", snap.isMax);
    slider.setAttribute("aria-valuemin", "0");
    slider.setAttribute("aria-valuemax", String(n - 1));
    slider.setAttribute("aria-valuenow", String(idx));
    slider.setAttribute("aria-valuetext", label);
    fx.setMax(snap.isMax);
    if (snap.isMax && !lastMax && !initial) fx.burst();
    lastMax = snap.isMax;
  }

  function setLevel(idx) {
    const item = currentItem();
    const levels = levelsFor(item);
    if (!levels || levels.options.length < 2) return false;
    idx = clamp(idx, 0, levels.options.length - 1);
    const value = levels.options[idx];
    if (value === levelValue(item, levels)) return false;
    if (levels.kind === "team") ultra()?.set?.(value === "team");
    else model.variant.set(value);
    return true;
  }

  function stepLevel(dir, { wrap = false } = {}) {
    const item = currentItem();
    const levels = levelsFor(item);
    if (!levels || levels.options.length < 2) {
      restartClass(isOpen() ? dom.slider : content, "is-bump", 340);
      return;
    }
    const n = levels.options.length;
    let idx = levels.options.indexOf(levelValue(item, levels)) + dir;
    if (wrap) idx = (idx + n) % n;
    if (!setLevel(idx) && isOpen()) restartClass(dom.slider, "is-bump", 340);
  }

  function sliderGeometry() {
    const r = dom.slider.getBoundingClientRect();
    const scale = r.width / (dom.slider.offsetWidth || r.width);
    return { r, rad: 13 * scale };
  }

  function fractionAt(clientX) {
    const { r, rad } = sliderGeometry();
    return clamp((clientX - r.left - rad) / (r.width - 2 * rad), 0, 1);
  }

  let drag = null;

  // ---------- popover wiring ----------
  function wirePopover() {
    const { slider, rail, input, list } = dom;
    const tip = getTip();

    // Keep focus in the search field so typing always filters, whatever was clicked.
    pop.addEventListener("mousedown", (e) => {
      if (e.target !== input) e.preventDefault();
    });

    pop.addEventListener("pointerover", (e) => {
      const el = e.target.closest?.("[data-tip]");
      if (el && pop.contains(el)) tip.schedule(el, el.dataset.tip);
    });
    pop.addEventListener("pointerout", (e) => {
      const el = e.target.closest?.("[data-tip]");
      if (el && !el.contains(e.relatedTarget)) tip.leave(el);
    });

    rail.addEventListener("click", (e) => {
      const btn = e.target.closest(".mtm-mp-rail-tab");
      if (btn) setTab(btn.dataset.tab);
    });

    input.addEventListener("input", () => {
      state.query = input.value;
      dom.escHint.hidden = !isSearching();
      if (!isSearching()) state.favSnapshot = null;
      computeVisible();
      state.highlight = 0;
      list.scrollTop = 0;
      renderList();
      updateRail();
    });

    list.addEventListener("pointermove", (e) => {
      const row = e.target.closest(".mtm-mp-row");
      if (!row) return;
      const i = Number(row.dataset.index);
      if (i !== state.highlight) setHighlight(i, { scroll: false });
    });

    list.addEventListener("click", (e) => {
      if (e.target.closest("[data-retry]")) {
        void globalSync.recoverProviders?.();
        return;
      }
      const row = e.target.closest(".mtm-mp-row");
      if (!row) return;
      const entry = state.visible[Number(row.dataset.index)];
      if (!entry) return;
      if (e.target.closest("[data-star]")) toggleFavorite(entry);
      else selectModel(entry, { close: true });
    });

    slider.addEventListener("pointerdown", (e) => {
      const levels = levelsFor(currentItem());
      if (!levels || levels.options.length < 2 || e.button !== 0) return;
      e.preventDefault();
      tip.hide();
      slider.setPointerCapture(e.pointerId);
      drag = { startX: e.clientX, moved: false };
      setLevel(Math.round(fractionAt(e.clientX) * (levels.options.length - 1)));
    });
    slider.addEventListener("pointermove", (e) => {
      const item = currentItem();
      const levels = levelsFor(item);
      if (!levels || levels.options.length < 2) return;
      const n = levels.options.length;
      const f = fractionAt(e.clientX);
      if (drag) {
        if (!drag.moved && Math.abs(e.clientX - drag.startX) < 3) return;
        drag.moved = true;
        slider.classList.add("is-dragging");
        slider.style.setProperty("--f", String(f));
        setLevel(Math.round(f * (n - 1)));
        return;
      }
      const idx = Math.round(f * (n - 1));
      const { r, rad } = sliderGeometry();
      tip.showAt(r.left + rad + (r.width - 2 * rad) * (idx / (n - 1)), r.top + 2, levelLabel(levels, levels.options[idx]));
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

    pop.addEventListener("keydown", onPopKeydown);
  }

  function onPopKeydown(e) {
    const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
    if (ctrl && digit && !e.shiftKey) {
      handled();
      const d = Number(digit[1]);
      pickByIndex(d === 0 ? 9 : d - 1);
      return;
    }
    if (ctrl && e.code === "KeyD" && !e.shiftKey) {
      handled();
      toggleFavorite(state.visible[state.highlight]);
      return;
    }
    switch (e.key) {
      case "Escape":
        handled();
        if (isSearching()) {
          dom.input.value = "";
          dom.input.dispatchEvent(new Event("input"));
        } else {
          closePicker("escape");
        }
        return;
      case "ArrowDown":
        handled();
        moveHighlight(1);
        return;
      case "ArrowUp":
        handled();
        moveHighlight(-1);
        return;
      case "PageDown":
        handled();
        setHighlight(state.highlight + 8);
        return;
      case "PageUp":
        handled();
        setHighlight(state.highlight - 8);
        return;
      case "Enter": {
        handled();
        const entry = state.visible[state.highlight];
        if (entry) selectModel(entry, { close: true });
        return;
      }
      case "Tab":
        handled();
        cycleTab(e.shiftKey ? -1 : 1);
        return;
      case "ArrowLeft":
      case "ArrowRight":
        if (!dom.input.value) {
          handled();
          stepLevel(e.key === "ArrowLeft" ? -1 : 1);
        }
        return;
      default:
        // Typing stays inside the picker so app-level shortcuts don't react to it.
        e.stopPropagation();
    }
  }

  // ---------- trigger ----------
  const instance = {
    isOpen,
    toggle,
    stepLevel,
    isAvailable() {
      return !!trigger?.isConnected && trigger.getClientRects().length > 0 && !trigger.disabled && !props.triggerProps?.disabled;
    },
    scopeContains(el) {
      if (!el || !trigger) return false;
      const scope = trigger.closest('[data-component="prompt-input"], form, [data-chat-shell]');
      return !!scope && scope.contains(el);
    }
  };
  instances.add(instance);

  function setTrigger(el) {
    trigger = el;
    el.setAttribute("aria-haspopup", "dialog");
    el.setAttribute("data-mtm-model-picker", "");
    el.addEventListener("pointerenter", () => {
      if (!isOpen()) getTip().schedule(el, S().choose, "Ctrl+M");
    });
    el.addEventListener("pointerleave", () => getTip().leave(el));
    el.addEventListener("pointerdown", () => getTip().hide());
    if (lastSnap) renderTrigger(lastSnap, null);
  }

  solid.createEffect(() => {
    const open = isOpen();
    trigger?.setAttribute("aria-expanded", String(open));
    trigger?.toggleAttribute("data-expanded", open);
  });

  solid.onCleanup(() => {
    disposed = true;
    instances.delete(instance);
    spriteListeners.delete(onSpriteLoaded);
    if (isOpen()) {
      fx?.stop();
      document.removeEventListener("pointerdown", onOutsidePointer, true);
      window.removeEventListener("resize", onResize);
    }
    clearTimeout(hideTimer);
    fx?.dispose();
    pop?.remove();
    pop = null;
    getTip().hide();
  });

  const onClick = () => toggle();

  if (props.triggerAs) {
    const triggerProps = () => {
      const p = { ...(props.triggerProps ?? {}) };
      delete p.leadingIcon;
      return p;
    };
    return solid.createComponent(
      props.triggerAs,
      solid.mergeProps(triggerProps, {
        ref: setTrigger,
        onClick,
        children: content
      })
    );
  }

  const plain = h(`<button type="button" class="mtm-mp-plain-trigger"></button>`);
  plain.append(content);
  plain.addEventListener("click", onClick);
  setTrigger(plain);
  return plain;
}

// ---------- maximum reasoning effects ----------
function createFx(dom) {
  const { canvas, track, knob, slider } = dom;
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
    const palette = isLightScheme() ? LIGHT_SPARKS : DARK_SPARKS;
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
    const light = isLightScheme();
    ctx.save();
    ctx.globalCompositeOperation = light ? "source-over" : "lighter";
    ctx.lineCap = "round";
    for (const s of sparks) {
      s.life -= dt;
      const damp = Math.exp(-3.4 * dt);
      s.vx *= damp;
      s.vy = s.vy * damp + 80 * dt;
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
    const color = isLightScheme() ? "59, 130, 246" : "125, 211, 252";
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

  const observer = new ResizeObserver(() => {
    if (visible) resize();
  });
  observer.observe(slider);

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
    },
    dispose() {
      observer.disconnect();
      cancelAnimationFrame(raf);
    }
  };
}
