/**
 * MultiShef ("Мультишеф") — Per-Chat Host Binding, New Chat Target Picker & Mixed Sidebar Badges.
 *
 * Design:
 * - No global "machine mode" switcher in the titlebar: all local and remote chats live
 *   mixed together in the sidebar.
 * - On the New Chat screen ("/"), shows a compact machine picker under/inside the composer
 *   ("Этот компьютер" / connected peers). Once the chat is started, that session is bound
 *   to the selected computer and the composer picker disappears inside the chat.
 * - Remote chats display a subtle sub-row under their title in the sidebar with a server
 *   icon and the computer's name.
 * - Clicking any chat (or navigating via shortcuts/history) automatically switches the
 *   underlying server connection to that chat's host machine so switching between local
 *   and remote chats is completely seamless.
 */

const LOCAL_HOSTS_STORAGE_KEY = "mtm.multishef.sessionHosts";
const ROUTE_STORAGE_KEY = "gigatool.desktop.route";

function getLang() {
  return document.documentElement.lang === "en" ? "en" : "ru";
}

function normalizeUrl(url) {
  if (typeof url !== "string") return "";
  return url.trim().replace(/\/+$/, "");
}

function parseSessionRoute(route) {
  if (typeof route !== "string") return null;
  const m = route.match(/^\/([^/]+)\/session\/([^/?#]+)/);
  if (!m) return null;
  return {
    dirSlug: m[1],
    sessionId: decodeURIComponent(m[2])
  };
}

function decodeBase64UrlSafe(slug) {
  try {
    const padded = slug.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (padded.length % 4)) % 4;
    const bin = atob(padded + "=".repeat(padLen));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function loadLocalSessionHosts() {
  try {
    const raw = localStorage.getItem(LOCAL_HOSTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function saveLocalSessionHosts(hosts) {
  try {
    localStorage.setItem(LOCAL_HOSTS_STORAGE_KEY, JSON.stringify(hosts));
  } catch {
  }
}

function openSharingSettingsTab() {
  window.multitoolModUI?.selectSettingsTab?.("sharing");

  const selectModTab = () => {
    const trigger = document.querySelector(".settings-dialog [data-mod-tab-trigger]");
    if (trigger) {
      trigger.click();
      window.multitoolModUI?.selectSettingsTab?.("sharing");
      return true;
    }
    return false;
  };

  if (selectModTab()) return;

  const settingsBtn = document.querySelector('[data-telemetry-action="settings.open"]');
  if (settingsBtn instanceof HTMLElement) {
    settingsBtn.click();
  } else {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: ",",
        code: "Comma",
        ctrlKey: navigator.platform.toLowerCase().includes("win") || navigator.platform.toLowerCase().includes("linux"),
        metaKey: navigator.platform.toLowerCase().includes("mac"),
        bubbles: true
      })
    );
  }

  let attempts = 0;
  const timer = setInterval(() => {
    attempts += 1;
    if (selectModTab() || attempts >= 25) {
      clearInterval(timer);
    }
  }, 60);
}

function networkBadgeLabel(kind) {
  switch (kind) {
    case "tailscale":
    case "tailscale-https":
      return "Tailscale";
    case "netbird":
      return "NetBird";
    case "vpn":
      return "VPN";
    case "https":
      return "HTTPS";
    default:
      return "LAN";
  }
}

const DESKTOP_SVG = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true"><rect x="1.75" y="2.5" width="12.5" height="8.5" rx="1.5" stroke="currentColor" stroke-width="1.35"/><path d="M5.5 13.5h5M8 11v2.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`;
const SERVER_SVG = `<svg viewBox="0 0 16 16" width="11" height="11" fill="none" aria-hidden="true"><rect x="2" y="2.25" width="12" height="4.75" rx="1.25" stroke="currentColor" stroke-width="1.35"/><rect x="2" y="9" width="12" height="4.75" rx="1.25" stroke="currentColor" stroke-width="1.35"/><circle cx="4.5" cy="4.6" r="0.7" fill="currentColor"/><circle cx="4.5" cy="11.4" r="0.7" fill="currentColor"/></svg>`;
const REMOTE_SVG = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true"><rect x="2" y="2.25" width="12" height="4.75" rx="1.25" stroke="currentColor" stroke-width="1.3"/><rect x="2" y="9" width="12" height="4.75" rx="1.25" stroke="currentColor" stroke-width="1.3"/><circle cx="4.5" cy="4.6" r="0.7" fill="currentColor"/><circle cx="4.5" cy="11.4" r="0.7" fill="currentColor"/></svg>`;
const CHEVRON_SVG = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true"><path d="M4.5 6.5L8 10l3.5-3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CHECK_SVG = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export function initMultishefPicker() {
  if (window.__multitoolModMultishefInit) return;
  window.__multitoolModMultishefInit = true;

  const api = window.multitoolMod;
  if (!api?.getSharingState) return;

  let sharingState = {
    multishef: {
      enabled: false,
      defaultTargetId: "local",
      peers: [],
      peersProbed: false,
      sessionHosts: {}
    }
  };
  let sharingStateLoaded = false;

  // Synchronous local cache of sessionID -> { peerId, url, name, directory, boundAt }
  let sessionHosts = loadLocalSessionHosts();

  // Cache an allocated (not yet used) remote HomeChat directory per peer URL
  const pendingRemoteDirs = new Map();

  // Tracks whether the user explicitly picked a target while on "/" (New Chat)
  let explicitHomeTarget = null;
  let switchingDepth = 0;
  let routerUnsub = null;
  let startupRouteSynced = false;

  // Startup / unreachable remote chat recovery state
  let recoveryToken = 0;
  let startupRemoteCandidate = null;
  let startupResolveInFlight = false;
  let startupFallbackPending = false;
  let startupFallbackToken = 0;
  let startupFallbackDeadline = 0;
  let startupFallbackTimer = null;

  let popoverEl = null;
  let popoverAnchor = null;
  let syncScheduled = false;

  function getServerApi() {
    return window.__multitoolModServer || null;
  }

  function getRouterApi() {
    return window.__multitoolModRouter || null;
  }

  function getCurrentRoute() {
    const router = getRouterApi();
    if (router && typeof router.get === "function") {
      try {
        const val = router.get();
        if (typeof val === "string" && val.startsWith("/")) return val;
      } catch {
      }
    }
    try {
      const stored = sessionStorage.getItem(ROUTE_STORAGE_KEY);
      if (stored && stored.startsWith("/")) return stored;
    } catch {
    }
    return "/";
  }

  function isNewChatContext() {
    const route = getCurrentRoute();
    if (parseSessionRoute(route)) return false;
    return route === "/" || !route.includes("/session/");
  }

  function findPeerByIdOrUrl(peerId, url) {
    const peers = sharingState?.multishef?.peers || [];
    if (peerId) {
      const byId = peers.find((p) => p.id === peerId);
      if (byId) return byId;
    }
    const norm = normalizeUrl(url);
    if (norm) {
      const byUrl = peers.find((p) => normalizeUrl(p.url) === norm);
      if (byUrl) return byUrl;
    }
    return null;
  }

  function getSessionHost(sessionId) {
    if (!sessionId) return null;
    const binding = sessionHosts[sessionId];
    if (!binding || !binding.url) return null;
    const peer = findPeerByIdOrUrl(binding.peerId, binding.url);
    const url = normalizeUrl(peer?.url || binding.url);
    if (!url) return null;
    return {
      kind: "remote",
      peerId: peer?.id || binding.peerId || null,
      url,
      name: peer?.name || binding.name || url.replace(/^https?:\/\//i, ""),
      token: peer?.token || "",
      directory: binding.directory || null,
      peer
    };
  }

  function isCurrentServerMatching(host) {
    const srv = getServerApi();
    if (!srv) return true;
    if (!host) {
      return Boolean(srv.isLocal?.());
    }
    if (srv.isLocal?.()) return false;
    const curUrl = normalizeUrl(srv.current?.http?.url);
    return curUrl === normalizeUrl(host.url);
  }

  function bumpSessionVisibility() {
    try {
      window.dispatchEvent(new CustomEvent("mtm-session-visibility-changed"));
    } catch {
    }
  }

  function isHostAvailable(host) {
    if (!host) return true;
    if (!sharingStateLoaded) return false;
    if (!sharingState?.multishef?.enabled) return false;
    const peer = host.peer || findPeerByIdOrUrl(host.peerId, host.url);
    if (!peer) return false;
    return peer.live?.status === "online";
  }

  function isSessionAvailable(sessionId) {
    return isHostAvailable(getSessionHost(sessionId));
  }

  function markPeerStatusLocally(peerId, url, status, extra = {}) {
    const peers = sharingState?.multishef?.peers;
    if (!Array.isArray(peers) || peers.length === 0) return;
    const norm = normalizeUrl(url);
    let updated = false;
    for (const peer of peers) {
      if ((peerId && peer.id === peerId) || (norm && normalizeUrl(peer.url) === norm)) {
        const prevStatus = peer.live?.status;
        peer.live = {
          ...(peer.live || {}),
          ...extra,
          status,
          checkedAt: Date.now()
        };
        if (prevStatus !== status) updated = true;
      }
    }
    if (updated) {
      bumpSessionVisibility();
      scheduleSync();
    }
  }

  function clearStartupFallback() {
    startupFallbackPending = false;
    if (startupFallbackTimer) {
      clearInterval(startupFallbackTimer);
      startupFallbackTimer = null;
    }
  }

  function cancelStartupRecovery() {
    recoveryToken += 1;
    startupRemoteCandidate = null;
    clearStartupFallback();
  }

  function setRouteSilently(targetRoute, { replace = true, scroll = false } = {}) {
    const router = getRouterApi();
    if (!router || typeof router.set !== "function" || !targetRoute) return;
    if (getCurrentRoute() === targetRoute) return;
    switchingDepth += 1;
    try {
      router.set({ value: targetRoute, replace, scroll });
    } finally {
      switchingDepth = Math.max(0, switchingDepth - 1);
    }
  }

  function bindSessionLocallyAndPersist(sessionId, hostInfo, directory) {
    if (!sessionId || !hostInfo?.url) return;
    const normUrl = normalizeUrl(hostInfo.url);
    const peer = findPeerByIdOrUrl(hostInfo.peerId, normUrl);
    const record = {
      peerId: peer?.id || hostInfo.peerId || null,
      url: peer?.url || normUrl,
      name: peer?.name || hostInfo.name || normUrl.replace(/^https?:\/\//i, ""),
      directory: typeof directory === "string" && directory.trim() ? directory.trim() : null,
      boundAt: Date.now()
    };
    sessionHosts = {
      ...sessionHosts,
      [sessionId]: record
    };
    saveLocalSessionHosts(sessionHosts);
    void api.bindSessionHost?.({
      sessionId,
      peerId: record.peerId,
      url: record.url,
      name: record.name,
      directory: record.directory
    }).catch((err) => {
      console.warn("[MultiToolMod] Failed to persist session host binding:", err);
    });
  }

  function mergeSessionHostsFromConfig(remoteMap) {
    if (!remoteMap || typeof remoteMap !== "object") return;
    const merged = { ...sessionHosts };
    for (const [sid, entry] of Object.entries(remoteMap)) {
      if (!entry || !entry.url) continue;
      const prev = merged[sid];
      if (!prev || (entry.boundAt || 0) >= (prev.boundAt || 0)) {
        merged[sid] = entry;
      }
    }
    sessionHosts = merged;
    saveLocalSessionHosts(sessionHosts);
  }

  function activateServerForHost(host) {
    const srv = getServerApi();
    if (!srv) return;
    if (!host) {
      srv.setActive?.("sidecar");
      return;
    }
    const conn = {
      type: "http",
      displayName: host.name,
      http: {
        url: host.url,
        username: "opencode",
        ...(host.token ? { password: host.token } : {})
      }
    };
    const added = srv.add?.(conn);
    if (!added) {
      srv.setActive?.(host.url);
    }
  }

  function switchServerAndNavigate(targetRoute, host, { replace = false, scroll = true } = {}) {
    const srv = getServerApi();
    const router = getRouterApi();
    if (!srv) return;

    if (isCurrentServerMatching(host)) {
      if (router && targetRoute && getCurrentRoute() !== targetRoute) {
        setRouteSilently(targetRoute, { replace, scroll });
      }
      scheduleSync();
      return;
    }

    switchingDepth += 1;
    try {
      // Move old router to "/" before swapping active server so the old server never
      // fetches the target session and the new server never fetches the old session.
      if (router && getCurrentRoute() !== "/") {
        router.set({ value: "/", replace: true, scroll: false });
      }
      activateServerForHost(host);
    } finally {
      queueMicrotask(() => {
        try {
          if (router && targetRoute && targetRoute !== "/") {
            router.set({ value: targetRoute, replace, scroll });
          }
        } finally {
          switchingDepth = Math.max(0, switchingDepth - 1);
          scheduleSync();
        }
      });
    }
  }

  function findFirstAvailableSidebarChat() {
    const rows = document.querySelectorAll("[data-session-id]");
    for (const row of rows) {
      if (row.getAttribute("data-mtm-remote-unavailable") === "true") continue;
      if (row.closest('[aria-hidden="true"]')) continue;
      const sessionId = row.getAttribute("data-session-id");
      if (!sessionId || !isSessionAvailable(sessionId)) continue;
      const link = row.querySelector('a[href*="/session/"]') || row.querySelector("a");
      const href = link?.getAttribute("href");
      if (!href || !parseSessionRoute(href)) continue;
      return {
        href,
        sessionId,
        host: getSessionHost(sessionId)
      };
    }
    return null;
  }

  function tryNavigateToFirstAvailableChat() {
    if (!startupFallbackPending || startupFallbackToken !== recoveryToken) return false;
    if (Date.now() > startupFallbackDeadline) {
      clearStartupFallback();
      return false;
    }
    const first = findFirstAvailableSidebarChat();
    if (!first) return false;

    clearStartupFallback();
    explicitHomeTarget = null;
    switchServerAndNavigate(first.href, first.host, { replace: true, scroll: false });
    return true;
  }

  function requestFallbackToFirstAvailableChat() {
    const token = ++recoveryToken;
    startupRemoteCandidate = null;
    clearStartupFallback();

    const srv = getServerApi();
    if (srv && !srv.isLocal?.()) {
      activateServerForHost(null);
    }

    const curParsed = parseSessionRoute(getCurrentRoute());
    if (curParsed && !isSessionAvailable(curParsed.sessionId)) {
      setRouteSilently("/", { replace: true, scroll: false });
    }

    startupFallbackPending = true;
    startupFallbackToken = token;
    startupFallbackDeadline = Date.now() + 8000;

    if (!tryNavigateToFirstAvailableChat()) {
      startupFallbackTimer = setInterval(() => {
        if (!startupFallbackPending || startupFallbackToken !== recoveryToken) {
          clearStartupFallback();
          return;
        }
        if (tryNavigateToFirstAvailableChat() || Date.now() > startupFallbackDeadline) {
          clearStartupFallback();
        }
      }, 150);
    }
  }

  async function resolveStartupRemoteCandidate() {
    if (!startupRemoteCandidate || !sharingStateLoaded || startupResolveInFlight) return;
    const candidate = startupRemoteCandidate;
    if (candidate.token !== recoveryToken) {
      startupRemoteCandidate = null;
      return;
    }

    startupResolveInFlight = true;
    try {
      const host = getSessionHost(candidate.sessionId);
      if (!sharingState?.multishef?.enabled || !host?.peer) {
        startupRemoteCandidate = null;
        if (candidate.token === recoveryToken) {
          requestFallbackToFirstAvailableChat();
        }
        return;
      }

      const status = host.peer.live?.status;
      if (status === "online") {
        startupRemoteCandidate = null;
        if (candidate.token === recoveryToken) {
          switchServerAndNavigate(candidate.route, host, { replace: true, scroll: false });
        }
        return;
      }

      if (status === "offline" || status === "unauthorized") {
        startupRemoteCandidate = null;
        if (candidate.token === recoveryToken) {
          requestFallbackToFirstAvailableChat();
        }
        return;
      }

      // Status is still "unknown" — probe this peer directly before deciding
      const res = await api.probeSharingPeer?.({
        peerId: host.peer.id,
        url: host.url,
        token: host.token,
        timeoutMs: 2500
      }).catch(() => null);

      if (candidate.token !== recoveryToken) return;
      startupRemoteCandidate = null;

      if (res?.ok) {
        markPeerStatusLocally(host.peer.id, host.url, "online", res);
        switchServerAndNavigate(candidate.route, getSessionHost(candidate.sessionId) || host, {
          replace: true,
          scroll: false
        });
      } else {
        markPeerStatusLocally(host.peer.id, host.url, res?.status || "offline", res || { ok: false });
        requestFallbackToFirstAvailableChat();
      }
    } finally {
      startupResolveInFlight = false;
    }
  }

  // Exposed for `index-*.js` cross-host guards (settleHomeChatDirectory & pinnedSessions)
  window.__multitoolModIsSessionOnCurrentServer = (sessionId) => {
    return isCurrentServerMatching(getSessionHost(sessionId));
  };

  // Exposed for `index-*.js` reactive sidebar filtering (hides chats of unreachable remote peers)
  window.__multitoolModIsSessionVisible = (sessionId) => {
    return isSessionAvailable(sessionId);
  };

  // Exposed for `index-*.js` ConnectionGate fallback if a remote HTTP server fails startup health check
  window.__multitoolModOnRemoteUnreachable = (serverConn) => {
    window.__multitoolModPendingRemoteFallback = false;
    const url = normalizeUrl(serverConn?.http?.url);
    const peer = url ? findPeerByIdOrUrl(null, url) : null;
    if (url || peer) {
      markPeerStatusLocally(peer?.id || null, peer?.url || url, "offline", { ok: false });
      if (peer?.id) {
        void api.probeSharingPeer?.({
          peerId: peer.id,
          url: peer.url,
          token: peer.token,
          timeoutMs: 2500
        }).catch(() => {});
      }
    }
    requestFallbackToFirstAvailableChat();
  };

  // Exposed for `index-*.js` right after `client2.session.create(...)` succeeds
  window.__multitoolModOnSessionCreated = (created, sessionDirectory) => {
    const srv = getServerApi();
    explicitHomeTarget = null;
    if (!created?.id || !srv || srv.isLocal?.()) {
      scheduleSync();
      return;
    }
    const curUrl = normalizeUrl(srv.current?.http?.url);
    if (!curUrl) return;
    pendingRemoteDirs.delete(curUrl);
    const peer = findPeerByIdOrUrl(null, curUrl);
    markPeerStatusLocally(peer?.id || null, peer?.url || curUrl, "online", { ok: true });
    bindSessionLocallyAndPersist(
      created.id,
      {
        peerId: peer?.id || null,
        url: peer?.url || curUrl,
        name: peer?.name || srv.name || curUrl.replace(/^https?:\/\//i, "")
      },
      sessionDirectory || created.directory || null
    );
    bumpSessionVisibility();
    scheduleSync();
  };

  // Exposed for `home-*.js` chunk patch: allocates a fresh remote HomeChat folder via main process
  window.__multitoolModAllocRemoteHomeDir = async (serverConn) => {
    const url = normalizeUrl(serverConn?.http?.url);
    if (!url) return undefined;
    const cached = pendingRemoteDirs.get(url);
    if (cached) return cached;

    const peer = findPeerByIdOrUrl(null, url);
    try {
      const res = await api.allocRemoteChatDir?.({
        peerId: peer?.id,
        url,
        token: peer?.token || serverConn?.http?.password || ""
      });
      if (res?.ok && res.directory) {
        pendingRemoteDirs.set(url, res.directory);
        return res.directory;
      }
    } catch (err) {
      console.warn("[MultiToolMod] Failed to allocate remote HomeChat directory:", err);
    }
    return undefined;
  };

  function getActiveTarget() {
    const srv = getServerApi();
    if (!srv || srv.isLocal?.()) {
      return { kind: "local", id: "local", name: getLang() === "en" ? "This computer" : "Этот компьютер", peer: null };
    }
    const curUrl = normalizeUrl(srv.current?.http?.url);
    const matched = findPeerByIdOrUrl(null, curUrl);
    if (matched) {
      return { kind: "remote", id: matched.id, name: matched.name, peer: matched };
    }
    return {
      kind: "remote",
      id: curUrl || "remote",
      name: srv.name || curUrl.replace(/^https?:\/\//i, "") || "Remote",
      peer: null
    };
  }

  function selectNewChatLocal() {
    closePopover();
    cancelStartupRecovery();
    explicitHomeTarget = "local";
    switchServerAndNavigate("/", null);
  }

  async function selectNewChatPeer(peer) {
    if (!peer?.url) return;
    closePopover();
    cancelStartupRecovery();

    if (peer.live?.status === "offline" || peer.live?.status === "unauthorized") {
      const res = await api.probeSharingPeer?.({
        peerId: peer.id,
        url: peer.url,
        token: peer.token || "",
        timeoutMs: 2500
      }).catch(() => null);
      if (!res?.ok) {
        markPeerStatusLocally(peer.id, peer.url, res?.status || "offline", res || { ok: false });
        return;
      }
      markPeerStatusLocally(peer.id, peer.url, "online", res);
    }

    explicitHomeTarget = peer.id;
    switchServerAndNavigate("/", {
      kind: "remote",
      peerId: peer.id,
      url: normalizeUrl(peer.url),
      name: peer.name,
      token: peer.token || ""
    });
  }

  function handleRouteChange(nextRoute) {
    if (switchingDepth > 0) {
      scheduleSync();
      return;
    }

    const parsed = parseSessionRoute(nextRoute);
    if (parsed) {
      explicitHomeTarget = null;
      const desiredHost = getSessionHost(parsed.sessionId);
      if (desiredHost && !isHostAvailable(desiredHost)) {
        requestFallbackToFirstAvailableChat();
        return;
      }
      cancelStartupRecovery();
      if (!isCurrentServerMatching(desiredHost)) {
        switchServerAndNavigate(nextRoute, desiredHost);
        return;
      }
    } else if (nextRoute === "/") {
      cancelStartupRecovery();
      // Opening "New Chat" resets back to local machine by default unless the user
      // just explicitly chose a target in the New Chat picker.
      const srv = getServerApi();
      if (!explicitHomeTarget && srv && !srv.isLocal?.()) {
        switchServerAndNavigate("/", null);
        return;
      }
    } else {
      cancelStartupRecovery();
    }

    scheduleSync();
  }

  function attachRouterListener() {
    const router = getRouterApi();
    if (!router || typeof router.listen !== "function") return;
    if (routerUnsub) return;

    routerUnsub = router.listen((nextRoute) => {
      handleRouteChange(nextRoute);
    });

    syncStartupRoute();
  }

  function syncStartupRoute() {
    if (startupRouteSynced) return;
    const srv = getServerApi();
    const router = getRouterApi();
    if (!srv || !router) return;
    startupRouteSynced = true;

    if (window.__multitoolModPendingRemoteFallback) {
      window.__multitoolModPendingRemoteFallback = false;
      requestFallbackToFirstAvailableChat();
      scheduleSync();
      return;
    }

    const currentRoute = getCurrentRoute();
    const parsed = parseSessionRoute(currentRoute);
    if (parsed) {
      const desiredHost = getSessionHost(parsed.sessionId);
      if (desiredHost) {
        if (isHostAvailable(desiredHost)) {
          if (!isCurrentServerMatching(desiredHost)) {
            switchServerAndNavigate(currentRoute, desiredHost, { replace: true, scroll: false });
          }
        } else {
          // Never switch to an unverified/unreachable remote server before checking availability
          // (otherwise ConnectionGate blocks startup with the "Could not reach <peer>" screen).
          const token = ++recoveryToken;
          startupRemoteCandidate = {
            token,
            route: currentRoute,
            sessionId: parsed.sessionId,
            host: desiredHost
          };
          if (!srv.isLocal?.()) {
            activateServerForHost(null);
          }
          setRouteSilently("/", { replace: true, scroll: false });
          void resolveStartupRemoteCandidate();
        }
      } else if (!srv.isLocal?.()) {
        switchServerAndNavigate(currentRoute, null, { replace: true, scroll: false });
      }
    } else if (currentRoute === "/" && !explicitHomeTarget && !srv.isLocal?.()) {
      switchServerAndNavigate("/", null, { replace: true, scroll: false });
    }
    scheduleSync();
  }

  // Capture-phase click interceptor for seamless per-chat switching between local & remote chats
  document.addEventListener(
    "click",
    (ev) => {
      if (ev.defaultPrevented || ev.button !== 0) return;
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      const target = ev.target;
      if (!(target instanceof Element)) return;

      const link = target.closest("a[href]");
      if (!link) return;
      const href = link.getAttribute("href");
      const parsed = parseSessionRoute(href);
      if (!parsed) return;

      let desiredHost = getSessionHost(parsed.sessionId);

      // If clicking a subagent/child session link inside an active remote chat pane
      // (not a root chat row in the sidebar), keep it bound to the current remote host.
      if (!desiredHost) {
        const srv = getServerApi();
        const inSidebarRow = Boolean(link.closest("[data-session-id]"));
        if (!inSidebarRow && srv && !srv.isLocal?.()) {
          const curRoute = parseSessionRoute(getCurrentRoute());
          if (curRoute && curRoute.dirSlug === parsed.dirSlug) {
            const curUrl = normalizeUrl(srv.current?.http?.url);
            const peer = findPeerByIdOrUrl(null, curUrl);
            const dir = decodeBase64UrlSafe(parsed.dirSlug);
            bindSessionLocallyAndPersist(
              parsed.sessionId,
              {
                peerId: peer?.id || null,
                url: peer?.url || curUrl,
                name: peer?.name || srv.name || curUrl.replace(/^https?:\/\//i, "")
              },
              dir
            );
            desiredHost = getSessionHost(parsed.sessionId);
          }
        }
      }

      if (desiredHost && !isHostAvailable(desiredHost)) {
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }

      cancelStartupRecovery();

      if (!isCurrentServerMatching(desiredHost)) {
        ev.preventDefault();
        ev.stopPropagation();
        explicitHomeTarget = null;
        switchServerAndNavigate(href, desiredHost);
      }
    },
    true
  );

  function closePopover() {
    if (popoverEl) {
      popoverEl.remove();
      popoverEl = null;
    }
    if (popoverAnchor) {
      popoverAnchor.setAttribute("aria-expanded", "false");
      popoverAnchor.classList.remove("mtm-ms-picker-open");
      popoverAnchor = null;
    }
    document.removeEventListener("pointerdown", onDocPointerDown, true);
    document.removeEventListener("keydown", onDocKeyDown, true);
  }

  function onDocPointerDown(ev) {
    if (!popoverEl) return;
    if (popoverEl.contains(ev.target) || popoverAnchor?.contains(ev.target)) return;
    closePopover();
  }

  function onDocKeyDown(ev) {
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      closePopover();
    }
  }

  function openPopover(anchorBtn) {
    if (popoverAnchor === anchorBtn && popoverEl) {
      closePopover();
      return;
    }
    closePopover();

    const lang = getLang();
    const t = (ru, en) => (lang === "en" ? en : ru);
    const active = getActiveTarget();
    const peers = sharingState?.multishef?.peers || [];

    // Trigger background health check when opening menu
    if (peers.length > 0) {
      void api.probeAllSharingPeers?.().catch(() => {});
    }

    const menu = document.createElement("div");
    menu.className = "mtm-ms-popover";
    menu.setAttribute("role", "menu");

    const header = document.createElement("div");
    header.className = "mtm-ms-popover-header";
    header.textContent = t("Запустить чат на", "Run chat on");
    menu.appendChild(header);

    // Local computer option
    const localItem = document.createElement("button");
    localItem.type = "button";
    localItem.className = "mtm-ms-popover-item";
    localItem.setAttribute("role", "menuitemradio");
    localItem.setAttribute("aria-checked", active.kind === "local" ? "true" : "false");
    localItem.innerHTML = `
      <span class="mtm-ms-item-icon">${DESKTOP_SVG}</span>
      <span class="mtm-ms-item-main">
        <span class="mtm-ms-item-name">${t("Этот компьютер", "This computer")}</span>
        <span class="mtm-ms-item-sub">${t("Локальный MultiTool", "Local MultiTool")}</span>
      </span>
      <span class="mtm-ms-item-check">${active.kind === "local" ? CHECK_SVG : ""}</span>
    `;
    localItem.addEventListener("click", (ev) => {
      ev.stopPropagation();
      selectNewChatLocal();
    });
    menu.appendChild(localItem);

    if (peers.length > 0) {
      const divider = document.createElement("div");
      divider.className = "mtm-ms-popover-divider";
      menu.appendChild(divider);

      for (const peer of peers) {
        const isSelected = active.kind === "remote" && active.id === peer.id;
        const live = peer.live || {};
        const dotClass =
          live.status === "online"
            ? "mtm-dot-online"
            : live.status === "unauthorized"
              ? "mtm-dot-warn"
              : live.status === "offline"
                ? "mtm-dot-offline"
                : "mtm-dot-unknown";

        const item = document.createElement("button");
        item.type = "button";
        item.className = "mtm-ms-popover-item";
        item.setAttribute("role", "menuitemradio");
        item.setAttribute("aria-checked", isSelected ? "true" : "false");

        const iconWrap = document.createElement("span");
        iconWrap.className = "mtm-ms-item-icon";
        iconWrap.innerHTML = REMOTE_SVG;

        const main = document.createElement("span");
        main.className = "mtm-ms-item-main";

        const top = document.createElement("span");
        top.className = "mtm-ms-item-name-row";
        const dot = document.createElement("span");
        dot.className = `mtm-status-dot ${dotClass}`;
        const nameSpan = document.createElement("span");
        nameSpan.className = "mtm-ms-item-name";
        nameSpan.textContent = peer.name;
        const kindTag = document.createElement("span");
        kindTag.className = "mtm-ms-kind-tag";
        kindTag.textContent = networkBadgeLabel(peer.networkKind);
        top.appendChild(dot);
        top.appendChild(nameSpan);
        top.appendChild(kindTag);

        const sub = document.createElement("span");
        sub.className = "mtm-ms-item-sub";
        const hostText = peer.url.replace(/^https?:\/\//i, "");
        sub.textContent =
          live.status === "online" && typeof live.latencyMs === "number"
            ? `${hostText} · ${live.latencyMs} ms`
            : live.status === "offline"
              ? `${hostText} · ${t("недоступен", "offline")}`
              : hostText;

        main.appendChild(top);
        main.appendChild(sub);

        const check = document.createElement("span");
        check.className = "mtm-ms-item-check";
        if (isSelected) check.innerHTML = CHECK_SVG;

        item.appendChild(iconWrap);
        item.appendChild(main);
        item.appendChild(check);

        item.addEventListener("click", (ev) => {
          ev.stopPropagation();
          selectNewChatPeer(peer);
        });
        menu.appendChild(item);
      }
    }

    const footerDivider = document.createElement("div");
    footerDivider.className = "mtm-ms-popover-divider";
    menu.appendChild(footerDivider);

    const manageItem = document.createElement("button");
    manageItem.type = "button";
    manageItem.className = "mtm-ms-popover-item mtm-ms-popover-manage";
    manageItem.textContent =
      peers.length > 0
        ? t("Управление компьютерами…", "Manage computers…")
        : t("Добавить удалённый MultiTool…", "Add remote MultiTool…");
    manageItem.addEventListener("click", (ev) => {
      ev.stopPropagation();
      closePopover();
      openSharingSettingsTab();
    });
    menu.appendChild(manageItem);

    document.body.appendChild(menu);
    popoverEl = menu;
    popoverAnchor = anchorBtn;
    anchorBtn.setAttribute("aria-expanded", "true");
    anchorBtn.classList.add("mtm-ms-picker-open");

    // Position above or below anchor
    const rect = anchorBtn.getBoundingClientRect();
    const menuW = Math.max(250, menu.offsetWidth || 260);
    const menuH = menu.offsetHeight || 160;
    const gap = 6;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuW - 8));
    const preferAbove = rect.top > menuH + 24 && rect.bottom + menuH + gap > window.innerHeight - 16;
    const top = preferAbove ? Math.max(8, rect.top - menuH - gap) : Math.min(window.innerHeight - menuH - 8, rect.bottom + gap);

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;

    document.addEventListener("pointerdown", onDocPointerDown, true);
    document.addEventListener("keydown", onDocKeyDown, true);
  }

  function updatePickerButton(btn) {
    const active = getActiveTarget();
    const isRemote = active.kind === "remote";
    btn.classList.toggle("mtm-ms-picker-remote", isRemote);

    const iconEl = btn.querySelector(".mtm-ms-picker-icon");
    const labelEl = btn.querySelector(".mtm-ms-picker-label");
    if (iconEl) iconEl.innerHTML = isRemote ? REMOTE_SVG : DESKTOP_SVG;
    if (labelEl) labelEl.textContent = active.name;
  }

  function ensureComposerPicker() {
    const enabled = Boolean(sharingState?.multishef?.enabled);
    const frames = document.querySelectorAll('[data-component="prompt-input-frame"]');

    if (!enabled || !isNewChatContext()) {
      for (const el of document.querySelectorAll("[data-mtm-multishef-picker]")) {
        el.remove();
      }
      if (popoverAnchor && !popoverAnchor.isConnected) {
        closePopover();
      }
      return;
    }

    for (const frame of frames) {
      const paramsBar = frame.querySelector('[data-component="prompt-params"]');
      const layoutMode = frame.getAttribute("data-layout");
      let existing = frame.querySelector("[data-mtm-multishef-picker]");

      let mountHost = null;
      let insertRef = null;
      let wrapClass = "mtm-ms-picker-wrap";
      let hidePicker = false;

      if (paramsBar) {
        // Compact composer (`data-layout="chat"`): keep previous layout in the bottom params row
        mountHost = paramsBar;
        insertRef = paramsBar.firstChild;
        wrapClass = "mtm-ms-picker-wrap mtm-ms-picker-compact";
      } else if (layoutMode === "main") {
        // Centered multi-line composer: place inline inside the bottom toolbar between
        // the attachment button(s) and the permissions picker, without adding a row below.
        const toolbar = frame.querySelector(
          '[data-prompt-toolbar]:not([data-component="prompt-params"]):not([aria-hidden="true"])'
        );
        const attachBtn = toolbar?.querySelector('[data-action="prompt-attach"]');
        if (toolbar && attachBtn) {
          hidePicker = Boolean(attachBtn.closest('.hidden, [aria-hidden="true"]') || attachBtn.disabled);
          let attachGroup = attachBtn;
          while (attachGroup && attachGroup.parentElement !== toolbar) {
            attachGroup = attachGroup.parentElement;
          }
          mountHost = toolbar;
          insertRef = attachGroup ? attachGroup.nextSibling : toolbar.firstChild;
          wrapClass = "mtm-ms-picker-wrap mtm-ms-picker-inline";
        }
      }

      if (!mountHost) {
        if (existing) existing.remove();
        continue;
      }

      if (hidePicker) {
        if (existing) existing.style.display = "none";
        continue;
      }

      if (!existing) {
        const wrap = document.createElement("div");
        wrap.className = wrapClass;
        wrap.setAttribute("data-mtm-multishef-picker", "true");
        wrap.setAttribute("data-prevent-autofocus", "true");

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mtm-ms-picker-btn";
        btn.setAttribute("aria-haspopup", "menu");
        btn.setAttribute("aria-expanded", "false");
        btn.innerHTML = `
          <span class="mtm-ms-picker-icon"></span>
          <span class="mtm-ms-picker-label"></span>
          <span class="mtm-ms-picker-chevron">${CHEVRON_SVG}</span>
        `;
        btn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          openPopover(btn);
        });

        wrap.appendChild(btn);
        mountHost.insertBefore(wrap, insertRef);
        existing = wrap;
      } else {
        existing.style.display = "";
        if (existing.className !== wrapClass) {
          existing.className = wrapClass;
        }
        const alreadyInPlace =
          existing.parentElement === mountHost &&
          (insertRef === existing || existing.nextSibling === insertRef);
        if (!alreadyInPlace) {
          mountHost.insertBefore(existing, insertRef);
        }
      }

      const btn = existing.querySelector(".mtm-ms-picker-btn");
      if (btn) updatePickerButton(btn);
    }
  }

  function ensureSidebarHostBadges() {
    // Ensure any legacy titlebar switcher pill is removed
    const legacyBadge = document.querySelector("[data-mtm-remote-badge]");
    if (legacyBadge) legacyBadge.remove();

    const rows = document.querySelectorAll("[data-session-id]");
    for (const row of rows) {
      const sessionId = row.getAttribute("data-session-id");
      if (!sessionId) continue;
      const link = row.querySelector('a[href*="/session/"]') || row.querySelector("a");
      if (!link) continue;

      const host = getSessionHost(sessionId);
      const existingBadge = link.querySelector("[data-mtm-host-badge]");

      if (!host) {
        if (existingBadge) existingBadge.remove();
        if (row.hasAttribute("data-mtm-remote-session")) row.removeAttribute("data-mtm-remote-session");
        if (row.hasAttribute("data-mtm-remote-unavailable")) row.removeAttribute("data-mtm-remote-unavailable");
        if (link.hasAttribute("data-mtm-remote-link")) link.removeAttribute("data-mtm-remote-link");
        link.classList.remove("mtm-remote-session-link");
        continue;
      }

      const available = isHostAvailable(host);
      if (!available) {
        if (row.getAttribute("data-mtm-remote-unavailable") !== "true") {
          row.setAttribute("data-mtm-remote-unavailable", "true");
        }
      } else if (row.hasAttribute("data-mtm-remote-unavailable")) {
        row.removeAttribute("data-mtm-remote-unavailable");
      }

      if (row.getAttribute("data-mtm-remote-session") !== "true") {
        row.setAttribute("data-mtm-remote-session", "true");
      }
      if (link.getAttribute("data-mtm-remote-link") !== "true") {
        link.setAttribute("data-mtm-remote-link", "true");
      }

      let badge = existingBadge;
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "mtm-sidebar-host-row";
        badge.setAttribute("data-mtm-host-badge", "true");
        badge.innerHTML = `<span class="mtm-sidebar-host-icon">${SERVER_SVG}</span><span class="mtm-sidebar-host-name"></span>`;
        link.appendChild(badge);
      } else if (link.lastElementChild !== badge) {
        link.appendChild(badge);
      }

      const nameEl = badge.querySelector(".mtm-sidebar-host-name");
      if (nameEl && nameEl.textContent !== host.name) {
        nameEl.textContent = host.name;
      }
      if (badge.title !== host.name) {
        badge.title = host.name;
      }
    }
  }

  function syncDom() {
    syncScheduled = false;
    attachRouterListener();
    ensureComposerPicker();
    ensureSidebarHostBadges();
    tryNavigateToFirstAvailableChat();
  }

  function scheduleSync() {
    if (syncScheduled) return;
    syncScheduled = true;
    requestAnimationFrame(syncDom);
  }

  const observer = new MutationObserver(() => scheduleSync());
  observer.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener("mtm-server-ready", () => {
    syncStartupRoute();
    scheduleSync();
  });
  window.addEventListener("mtm-router-ready", () => {
    attachRouterListener();
    scheduleSync();
  });

  function applyIncomingSharingState(next) {
    if (!next) return;
    sharingState = next;
    sharingStateLoaded = true;
    mergeSessionHostsFromConfig(next?.multishef?.sessionHosts);
    bumpSessionVisibility();

    // If startup route was already synced before config sessionHosts loaded,
    // verify whether the currently active route turned out to be an unavailable remote chat.
    if (startupRouteSynced && !startupRemoteCandidate && !startupFallbackPending) {
      const curRoute = getCurrentRoute();
      const curParsed = parseSessionRoute(curRoute);
      if (curParsed) {
        const host = getSessionHost(curParsed.sessionId);
        if (host && !isHostAvailable(host)) {
          const token = ++recoveryToken;
          startupRemoteCandidate = {
            token,
            route: curRoute,
            sessionId: curParsed.sessionId,
            host
          };
          const srv = getServerApi();
          if (srv && !srv.isLocal?.()) {
            activateServerForHost(null);
          }
          setRouteSilently("/", { replace: true, scroll: false });
        }
      }
    }

    syncStartupRoute();
    void resolveStartupRemoteCandidate();
    scheduleSync();
  }

  api.getSharingState?.()
    .then((st) => {
      applyIncomingSharingState(st);
    })
    .catch(() => {
    });

  api.onSharingState?.((next) => {
    applyIncomingSharingState(next);
  });

  bumpSessionVisibility();
  attachRouterListener();
  scheduleSync();
}
