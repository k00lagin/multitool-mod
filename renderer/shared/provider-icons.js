// Shared provider icon resolver used by Model Picker and Sidebar Meta.
// Keeps sprite loading, MultiTool custom SVGs, and provider aliases in one place.

export const PROVIDER_ICON_ALIAS = {
  "deepseek-personal": "deepseek",
  "giga4-opd": "gigachat",
  gigatool: "multitool"
};

export const PROVIDER_MOD_ICONS = {
  gigachat: `<svg viewBox="0 0 1000 1000" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M500 0c276.12 0 500 223.84 500 500 0 276.16-223.88 500-500 500C223.88 1000 0 776.12 0 500 0 223.88 223.88 0 500 0zm411.7 378.83c-12.63 87.63-57.18 159.94-94.34 207-57.36 70.66-134.2 131.83-222.39 177.03-87.22 44.72-181.57 71.89-272.84 78.56-15.44.89-29.79 1.33-43.24 1.33-16 0-30.75-.64-44.76-1.9 73.18 57.32 165.39 91.5 265.55 91.5l-.06-.06c238.07 0 431.1-193 431.1-431.07 0-41.31-5.83-81.25-16.68-119.08-.48-1.15-1.26-2.27-2.04-3.31zM561.33 45.6c-147.28 0-281.16 60.74-358.12 162.41l-.49.6c-33.27 40.53-55.39 85-63.91 128.6-4.86 26.54-3.96 50.9 2.71 72.14v-.06c15.82 47.5 54.31 85.6 97.96 96.79 18.15 4.52 35.6 6.41 51.84 5.67l4.28-.38c110.35-9.3 208.75-78.84 290.45-145.72 51.13-42.8 100.04-99.42 103.19-135.99-71.29 34.57-144.89 79.55-229.74 140.35-9.41 6.71-22.24 4.83-29.24-4.28-42.13-54.54-78.81-98.83-115.53-139.3-4-4.44-5.99-10.4-5.4-16.32.56-5.93 3.63-11.42 8.41-14.98C430.23 111.16 542.13 63.36 650.69 53.28c-29.12-5.11-58.98-7.68-89.36-7.68z"/></svg>`,
  // MultiTool window icon tile (LogoSign inside rounded square; light tile in dark theme, dark tile in light theme).
  multitool: `<svg class="mtm-mp-mt-icon" viewBox="0 0 256 256" fill="none" aria-hidden="true"><rect x="0" y="0" width="256" height="256" rx="68" ry="68" fill="var(--mtm-mp-mt-bg)"/><rect x="2" y="2" width="252" height="252" rx="66" ry="66" fill="none" stroke="var(--mtm-mp-mt-border)" stroke-width="4"/><svg x="36.74" y="88" width="182.53" height="80" viewBox="0 0 19.963 8.75" fill="none"><path fill="var(--mtm-mp-mt-fg)" fill-rule="evenodd" d="M9.97674 0C9.98653 1.04702 9.97809 2.11763 9.97809 3.1665V4.54529L11.347 1.98133C11.9982 0.761541 13.2669 0 14.6476 0H19.9582C19.968 1.04702 19.9596 2.11763 19.9596 3.1665L19.9597 8.74573C19.4662 8.75424 19.7252 8.74738 19.2303 8.74745L15.2372 8.74635C15.2309 8.28696 15.2366 7.68101 15.2366 7.21986L15.2374 1.92261C15.2374 1.7869 15.0518 1.74838 14.9981 1.87293L12.0306 8.74573H9.9782L9.72562 8.74952C9.56706 8.75118 9.61998 8.74741 9.24884 8.74745L7.75113 8.74635V8.74573H7.73566L7.75077 8.71729C7.74498 8.26163 7.75052 7.67137 7.75052 7.21986L7.75125 1.92261C7.75127 1.7869 7.56574 1.74838 7.51195 1.87293L4.54444 8.74573H0L3.61134 1.98133C4.26257 0.761541 5.53124 0 6.91198 0H9.97674Z"/></svg></svg>`
};

function escAttr(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

let spriteState = { url: null, ids: null, loading: null };
const spriteListeners = new Set();

export function resolveProviderIconKey(id) {
  const raw = typeof id === "string" ? id.trim() : "";
  if (!raw) return "";
  return PROVIDER_ICON_ALIAS[raw] ?? raw;
}

export function ensureProviderSprite(url) {
  if (!url || spriteState.url === url) return;
  spriteState = { url, ids: null, loading: null };
  if (typeof fetch !== "function") {
    spriteState.ids = new Set();
    return;
  }
  spriteState.loading = fetch(url)
    .then((r) => (r.ok ? r.text() : ""))
    .then((svg) => {
      spriteState.ids = new Set([...svg.matchAll(/<symbol\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]));
    })
    .catch(() => {
      spriteState.ids = new Set();
    })
    .finally(() => {
      for (const fn of spriteListeners) {
        try {
          fn();
        } catch {
        }
      }
    });
}

export function onProviderSpriteReady(fn) {
  if (typeof fn !== "function") return () => {};
  spriteListeners.add(fn);
  return () => spriteListeners.delete(fn);
}

export function isProviderSpriteLoaded() {
  return Boolean(spriteState.url && spriteState.ids);
}

export function renderProviderIconHtml(id, letterClass = "mtm-mp-picon-letter") {
  const resolved = resolveProviderIconKey(id);
  if (PROVIDER_MOD_ICONS[resolved]) return PROVIDER_MOD_ICONS[resolved];
  const { url, ids } = spriteState;
  if (url && ids) {
    const symbol = ids.has(resolved) ? resolved : ids.has("synthetic") ? "synthetic" : null;
    if (symbol) return `<svg aria-hidden="true"><use href="${escAttr(url)}#${escAttr(symbol)}"></use></svg>`;
  }
  const letter = escAttr((id || "?").replace(/[^a-z0-9]/gi, "").slice(0, 1).toUpperCase() || "?");
  return `<span class="${escAttr(letterClass)}" aria-hidden="true">${letter}</span>`;
}
