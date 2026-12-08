const NO_PROJECT_SVG = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><rect x="2.25" y="2.25" width="11.5" height="11.5" rx="2.5" stroke="currentColor" stroke-width="1.3" stroke-dasharray="2.4 2.1"/></svg>`;

const GOGIGRAV_COLORS = [
  "#B65B43",
  "#986C15",
  "#66813D",
  "#337D73",
  "#487BB4",
  "#6658B7",
  "#A05282"
];

const WORD_RE = /[\p{L}\p{N}]+/gu;
const DIGIT_RE = /^\p{N}$/u;
const LOWER_RE = /^\p{Ll}$/u;
const UPPER_RE = /^\p{Lu}$/u;
const VIRTUAL_DIR_PREFIX = "mtm-peer://";

const iconCache = new Map(); // key -> { status, found, mode, override, resolvedPath, url, revision }
const inFlight = new Map(); // key -> Promise
const mountedSlots = new Set(); // { host, getProject, size, lastSig }
let ipcSubscribed = false;
let windowListenersBound = false;

export function normalizeProjectIconKey(worktree) {
  if (typeof worktree !== "string") return "";
  let s = worktree.trim();
  if (!s) return "";
  const isWin =
    (typeof navigator !== "undefined" && /Win/i.test(navigator.platform || navigator.userAgent || "")) ||
    /^[a-zA-Z]:/.test(s) ||
    s.includes("\\");
  s = s.replace(/\\/g, "/");
  if (s.length > 1 && !/^[a-zA-Z]:\/$/.test(s)) {
    s = s.replace(/\/+$/, "");
  }
  return isWin ? s.toLowerCase() : s;
}

function fnv1a32Utf8(str) {
  const bytes =
    typeof TextEncoder === "function"
      ? new TextEncoder().encode(str)
      : Array.from(str, (c) => c.charCodeAt(0) & 0xff);
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function projectMonogram(name) {
  const normalized = String(name || "").normalize("NFKC");
  const words = normalized.match(WORD_RE) || [];
  if (words.length === 0) return "PR";
  const first = Array.from(words[0]);
  const letters = [first[0].toUpperCase()];
  if (words.length > 1) {
    letters.push(Array.from(words[1])[0].toUpperCase());
  } else {
    for (let i = 1; i < first.length; i++) {
      if (DIGIT_RE.test(first[i]) || (LOWER_RE.test(first[i - 1]) && UPPER_RE.test(first[i]))) {
        letters.push(first[i]);
        break;
      }
    }
  }
  return letters.join("");
}

export function projectColor(name) {
  const seed = String(name || "").trim() || "project";
  return GOGIGRAV_COLORS[fnv1a32Utf8(seed) % GOGIGRAV_COLORS.length];
}

function projectBaseName(project) {
  if (project?.name && String(project.name).trim()) return String(project.name).trim();
  const worktree = String(project?.worktree || "").replace(/\\/g, "/").replace(/\/+$/, "");
  const idx = worktree.lastIndexOf("/");
  return idx >= 0 ? worktree.slice(idx + 1) : worktree;
}

function dispatchIconEvents(detail) {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent("mtm-project-icons-changed", { detail }));
  } catch {
  }
  try {
    window.dispatchEvent(new CustomEvent("mtm-inbox-projects-changed", { detail }));
  } catch {
  }
}

function applyIconPayload(payload) {
  if (!payload || !payload.key) return;
  const prev = iconCache.get(payload.key);
  const next = {
    status: "ready",
    found: Boolean(payload.found && payload.url),
    mode: payload.mode === "custom" ? "custom" : "auto",
    override: typeof payload.override === "string" ? payload.override : "",
    resolvedPath: typeof payload.resolvedPath === "string" ? payload.resolvedPath : null,
    url: payload.found && typeof payload.url === "string" ? payload.url : null,
    revision: typeof payload.revision === "number" ? payload.revision : (prev?.revision || 0) + 1
  };
  const changed =
    !prev ||
    prev.status !== next.status ||
    prev.found !== next.found ||
    prev.url !== next.url ||
    prev.override !== next.override ||
    prev.resolvedPath !== next.resolvedPath ||
    prev.revision !== next.revision;
  iconCache.set(payload.key, next);
  if (changed) {
    refreshMountedSlots();
    dispatchIconEvents(payload);
  }
}

function ensureSubscriptions() {
  if (typeof window === "undefined") return;
  if (!ipcSubscribed && typeof window.multitoolMod?.onProjectIconsChanged === "function") {
    ipcSubscribed = true;
    try {
      window.multitoolMod.onProjectIconsChanged((payload) => {
        applyIconPayload(payload);
      });
    } catch {
    }
  }
  if (!windowListenersBound) {
    windowListenersBound = true;
    const onRefresh = () => refreshMountedSlots();
    window.addEventListener("mtm-project-icons-changed", onRefresh);
    window.addEventListener("mtm-inbox-projects-changed", onRefresh);
  }
}

export function ensureProjectIcon(worktree) {
  ensureSubscriptions();
  if (typeof worktree !== "string" || !worktree.trim() || worktree.startsWith(VIRTUAL_DIR_PREFIX)) {
    return null;
  }
  const key = normalizeProjectIconKey(worktree);
  if (!key) return null;

  const cached = iconCache.get(key);
  if (cached && cached.status === "ready") return cached;

  const resolver = typeof window !== "undefined" ? window.multitoolMod?.resolveProjectIcon : null;
  if (typeof resolver !== "function") return cached || null;

  if (!inFlight.has(key)) {
    if (!cached) {
      iconCache.set(key, {
        status: "pending",
        found: false,
        mode: "auto",
        override: "",
        resolvedPath: null,
        url: null,
        revision: 0
      });
    }
    const req = Promise.resolve()
      .then(() => resolver(worktree))
      .then((res) => {
        inFlight.delete(key);
        if (res && typeof res === "object") {
          applyIconPayload({ ...res, key: res.key || key });
        } else {
          applyIconPayload({ key, found: false, mode: "auto", override: "", resolvedPath: null, url: null, revision: 1 });
        }
      })
      .catch(() => {
        inFlight.delete(key);
        iconCache.delete(key);
      });
    inFlight.set(key, req);
  }

  return iconCache.get(key) || null;
}

export function getProjectIconState(worktree) {
  return ensureProjectIcon(worktree);
}

export function getProjectIconRevision(worktree) {
  if (typeof worktree !== "string" || !worktree.trim()) return 0;
  const state = ensureProjectIcon(worktree);
  return state ? `${state.revision}:${state.url || ""}` : "0:";
}

export function createMonogramBadgeEl(name, size = 14) {
  const badge = document.createElement("span");
  badge.className = "mtm-proj-icon-mono";
  badge.style.width = `${size}px`;
  badge.style.height = `${size}px`;
  badge.style.background = projectColor(name);
  badge.style.color = "#ffffff";
  badge.style.fontSize =
    size >= 22 ? "10.5px" : size >= 18 ? "9.5px" : size >= 15 ? "8.5px" : "7.5px";
  badge.textContent = projectMonogram(name);
  return badge;
}

export function createProjectIconEl(project, size = 14, { urlOverride = undefined } = {}) {
  if (!project) {
    const span = document.createElement("span");
    span.className = "mtm-proj-icon-none";
    span.style.width = `${size}px`;
    span.style.height = `${size}px`;
    span.innerHTML = NO_PROJECT_SVG;
    return span;
  }

  const labelName = projectBaseName(project);
  let imgUrl = null;
  if (urlOverride !== undefined) {
    imgUrl = urlOverride || null;
  } else {
    const state = project.worktree ? ensureProjectIcon(project.worktree) : null;
    if (state?.found && state.url) {
      imgUrl = state.url;
    } else if (project.icon?.url) {
      imgUrl = project.icon.url;
    }
  }

  if (imgUrl) {
    const img = document.createElement("img");
    img.className = "mtm-proj-icon-img";
    img.src = imgUrl;
    img.alt = "";
    img.width = size;
    img.height = size;
    img.style.width = `${size}px`;
    img.style.height = `${size}px`;
    img.decoding = "async";
    img.addEventListener("error", () => {
      if (img.parentNode) {
        img.replaceWith(createMonogramBadgeEl(labelName, size));
      }
    }, { once: true });
    return img;
  }

  return createMonogramBadgeEl(labelName, size);
}

function renderMountedSlot(entry) {
  let project = null;
  try {
    project = typeof entry.getProject === "function" ? entry.getProject() : entry.getProject;
  } catch {
    project = null;
  }
  const worktree = project?.worktree || "";
  const name = projectBaseName(project);
  const rev = worktree ? getProjectIconRevision(worktree) : "";
  const sig = project ? `${worktree}|${name}|${project.icon?.url || ""}|${rev}` : "__none__";
  if (entry.lastSig === sig && entry.host.firstChild) return;
  entry.lastSig = sig;
  entry.host.replaceChildren(createProjectIconEl(project, entry.size));
}

function refreshMountedSlots() {
  for (const entry of [...mountedSlots]) {
    if (!entry.host.isConnected) {
      mountedSlots.delete(entry);
      continue;
    }
    renderMountedSlot(entry);
  }
}

export function mountReactiveProjectIcon(getProject, size = 16, { className = "" } = {}) {
  ensureSubscriptions();
  const host = document.createElement("span");
  host.className = className ? `mtm-proj-icon-slot ${className}` : "mtm-proj-icon-slot";
  host.setAttribute("data-mtm-proj-icon-slot", "true");
  host.style.width = `${size}px`;
  host.style.height = `${size}px`;

  const entry = { host, getProject, size, lastSig: null };
  renderMountedSlot(entry);
  mountedSlots.add(entry);
  return host;
}

export function resetProjectIconCacheForTests() {
  iconCache.clear();
  inFlight.clear();
  mountedSlots.clear();
}
