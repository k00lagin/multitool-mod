import {
  decodeDirectorySlug,
  makeVirtualDir,
  parseSessionRoute,
  parseVirtualDir,
  scopeSessionRoute
} from "../shared/virtual-directory.js";

/**
 * MultiShef ("Мультишеф") — Per-Chat Host Binding, New Chat Target Picker & Mixed Sidebar Badges.
 *
 * Design:
 * - No global "machine mode" switcher in the titlebar: all local and remote chats live
 *   mixed together in the sidebar.
 * - On the New Chat screen ("/"), shows a compact machine picker under/inside the composer
 *   ("Этот компьютер" / connected peers). Once the chat is started, that session is bound
 *   to the selected computer and the composer picker disappears inside the chat.
 * - Sidebar chats display their computer's name and icon under the title.
 * - Virtual directories route each chat to its host through the local multiplexer.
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

  // Cache an allocated (not yet used) remote HomeChat virtual directory per peer id / url
  const pendingRemoteDirs = new Map();
  const allocatingRemoteDirs = new Map();

  // Target peer selected on "/" (New Chat); null = local computer ("Этот компьютер")
  let selectedHomeTargetPeerId = null;
  let homeTargetRevision = 0;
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

  function getSessionHost(sessionId, directory = null) {
    const binding = sessionId && Object.hasOwn(sessionHosts, sessionId) ? sessionHosts[sessionId] : null;
    const virtual = parseVirtualDir(directory);
    if (!virtual && !binding?.url) return null;
    const peer = virtual
      ? findPeerByIdOrUrl(virtual.peerId, null)
      : findPeerByIdOrUrl(binding.peerId, binding.url);
    const url = normalizeUrl(peer?.url || (!virtual ? binding.url : ""));
    return {
      kind: "remote",
      peerId: virtual?.peerId || peer?.id || binding?.peerId || null,
      url,
      name: peer?.name || binding?.name || virtual?.peerId || url.replace(/^https?:\/\//i, ""),
      directory: virtual ? directory : binding?.directory || null,
      peer
    };
  }

  function getHostDisplay(host) {
    const localName = sharingState.deviceName || (getLang() === "en" ? "This computer" : "Этот компьютер");
    return { kind: host?.kind ?? "local", name: host?.name ?? localName };
  }

  function scopeChatRoute(route) {
    return scopeSessionRoute(route, (directory, id) => makeVirtualDir(getSessionHost(id, directory)?.peerId, directory));
  }

  function getPendingDirCacheKey(target) {
    return JSON.stringify([target.peerId || target.id || "", normalizeUrl(target.url), target.token || ""]);
  }

  function getSelectedHomeTargetPeer() {
    if (!selectedHomeTargetPeerId || !sharingState?.multishef?.enabled) return null;
    const peer = findPeerByIdOrUrl(selectedHomeTargetPeerId, null);
    if (!peer) return null;
    return {
      id: peer.id,
      peerId: peer.id,
      name: peer.name,
      url: normalizeUrl(peer.url),
      token: peer.token || "",
      peer
    };
  }

  function notifyHomeTargetChanged() {
    try {
      window.dispatchEvent(new CustomEvent("mtm-home-target-changed"));
    } catch {
    }
  }

  function setSelectedHomeTargetPeerId(nextPeerId) {
    const normalized = typeof nextPeerId === "string" && nextPeerId ? nextPeerId : null;
    if (selectedHomeTargetPeerId === normalized) return;
    selectedHomeTargetPeerId = normalized;
    notifyHomeTargetChanged();
  }

  function ensureLocalMultiplexerServer() {
    const srv = getServerApi();
    if (srv && !srv.isLocal?.()) {
      srv.setActive?.("sidecar");
    }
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

  function isSessionAvailable(sessionId, directory = null) {
    return isHostAvailable(getSessionHost(sessionId, directory));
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

  function navigateZeroFlicker(targetRoute, { replace = false, scroll = true } = {}) {
    ensureLocalMultiplexerServer();
    if (targetRoute && getCurrentRoute() !== targetRoute) {
      setRouteSilently(scopeChatRoute(targetRoute), { replace, scroll });
    }
    scheduleSync();
  }

  function findFirstAvailableSidebarChat() {
    const rows = document.querySelectorAll("[data-session-id]");
    for (const row of rows) {
      if (row.getAttribute("data-mtm-remote-unavailable") === "true") continue;
      if (row.closest('[aria-hidden="true"]')) continue;
      const sessionId = row.getAttribute("data-session-id");
      const link = row.querySelector('a[href*="/session/"]') || row.querySelector("a");
      const href = link?.getAttribute("href");
      const parsed = parseSessionRoute(href);
      if (!sessionId || !parsed || !isSessionAvailable(sessionId, decodeDirectorySlug(parsed.dirSlug))) continue;
      return {
        href,
        sessionId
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
    setSelectedHomeTargetPeerId(null);
    navigateZeroFlicker(first.href, { replace: true, scroll: false });
    return true;
  }

  function requestFallbackToFirstAvailableChat() {
    homeTargetRevision += 1;
    const token = ++recoveryToken;
    startupRemoteCandidate = null;
    clearStartupFallback();
    ensureLocalMultiplexerServer();

    const curParsed = parseSessionRoute(getCurrentRoute());
    if (curParsed && !isSessionAvailable(curParsed.sessionId, decodeDirectorySlug(curParsed.dirSlug))) {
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
      const host = getSessionHost(candidate.sessionId, decodeDirectorySlug(candidate.dirSlug));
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
          navigateZeroFlicker(candidate.route, { replace: true, scroll: false });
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
        navigateZeroFlicker(candidate.route, { replace: true, scroll: false });
      } else {
        markPeerStatusLocally(host.peer.id, host.url, res?.status || "offline", res || { ok: false });
        requestFallbackToFirstAvailableChat();
      }
    } finally {
      startupResolveInFlight = false;
    }
  }

  // Exposed for `index-*.js` cross-host guards (settleHomeChatDirectory & pinnedSessions):
  // All online peers are live simultaneously through the multiplexer; offline peers stay protected from 404 cleanup.
  window.__multitoolModIsSessionOnCurrentServer = isSessionAvailable;
  window.__multitoolModIsSessionVisible = isSessionAvailable;
  window.__multitoolModGetSessionPeerId = (sessionId) => {
    const host = getSessionHost(sessionId);
    return host?.peerId || (sharingStateLoaded ? null : undefined);
  };
  window.__multitoolModGetSessionHostDisplay = (sessionId, directory) =>
    getHostDisplay(getSessionHost(sessionId, directory));
  window.__multitoolModGetArchivePeers = () => {
    const sharing = sharingState?.multishef;
    if (!sharing?.enabled || !getServerApi()?.isLocal?.()) return [];
    return (sharing.peers ?? []).filter((peer) => peer.live?.status === "online").map((peer) => peer.id);
  };

  // Exposed for `home-*.js` chunk patch: reactive New Chat target peer without switching server.key
  window.__multitoolModGetHomeTargetPeer = () => {
    return getSelectedHomeTargetPeer();
  };

  window.__multitoolModGetCachedRemoteHomeDir = (target) => {
    return pendingRemoteDirs.get(getPendingDirCacheKey(target));
  };

  // Exposed for `index-*.js` ConnectionGate fallback if a legacy remote HTTP server fails startup health check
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
    homeTargetRevision += 1;
    const dir =
      (typeof sessionDirectory === "string" && sessionDirectory) ||
      (typeof created?.directory === "string" && created.directory) ||
      "";
    const virt = parseVirtualDir(dir);
    let peer = virt?.peerId ? findPeerByIdOrUrl(virt.peerId, null) : null;

    if (!peer && selectedHomeTargetPeerId) {
      const selected = getSelectedHomeTargetPeer();
      const cachedDir = selected ? pendingRemoteDirs.get(getPendingDirCacheKey(selected)) : null;
      if (selected && (!dir || dir === cachedDir)) {
        peer = selected.peer || findPeerByIdOrUrl(selected.id, selected.url);
      }
    }

    if (!created?.id || !peer) {
      setSelectedHomeTargetPeerId(null);
      scheduleSync();
      return;
    }

    const peerUrl = normalizeUrl(peer.url);
    const cacheKey = getPendingDirCacheKey(peer);
    if (pendingRemoteDirs.get(cacheKey) === dir) pendingRemoteDirs.delete(cacheKey);
    setSelectedHomeTargetPeerId(null);

    markPeerStatusLocally(peer.id, peerUrl, "online", { ok: true });
    bindSessionLocallyAndPersist(
      created.id,
      {
        peerId: peer.id,
        url: peerUrl,
        name: peer.name
      },
      dir || null
    );
    bumpSessionVisibility();
    scheduleSync();
  };

  // Exposed for `home-*.js` chunk patch: allocates a fresh remote HomeChat virtual folder via main process
  window.__multitoolModAllocRemoteHomeDir = async (source) => {
    const url = normalizeUrl(source?.url || source?.http?.url);
    const peerId = typeof source?.peerId === "string" && source.peerId
      ? source.peerId
      : typeof source?.id === "string" && source.id !== "local"
        ? source.id
        : null;
    const peer = findPeerByIdOrUrl(peerId, url);
    const effectiveUrl = normalizeUrl(peer?.url || url);
    if (!effectiveUrl) return undefined;

    const target = {
      peerId: peer?.id || peerId || undefined,
      url: effectiveUrl,
      token: peer ? peer.token || "" : source?.token || source?.http?.password || ""
    };
    const cacheKey = getPendingDirCacheKey(target);
    const cached = pendingRemoteDirs.get(cacheKey);
    if (cached) return cached;

    const pending = allocatingRemoteDirs.get(cacheKey);
    if (pending) return pending;

    const allocation = Promise.resolve().then(() => api.allocRemoteChatDir(target)).then((result) => {
      if (result?.ok && result.directory) {
        pendingRemoteDirs.set(cacheKey, result.directory);
        return result.directory;
      }
    }).catch((err) => {
      console.warn("[MultiToolMod] Failed to allocate remote HomeChat directory:", err);
    }).finally(() => {
      allocatingRemoteDirs.delete(cacheKey);
    });
    allocatingRemoteDirs.set(cacheKey, allocation);
    return allocation;
  };

  function getActiveTarget() {
    const selected = getSelectedHomeTargetPeer();
    if (selected) {
      return { kind: "remote", id: selected.id, name: selected.name, peer: selected.peer };
    }
    return { kind: "local", id: "local", name: getLang() === "en" ? "This computer" : "Этот компьютер", peer: null };
  }

  function selectNewChatLocal() {
    homeTargetRevision += 1;
    closePopover();
    cancelStartupRecovery();
    setSelectedHomeTargetPeerId(null);
    navigateZeroFlicker("/");
  }

  async function selectNewChatPeer(peer) {
    if (!peer?.url) return;
    const revision = ++homeTargetRevision;
    closePopover();
    cancelStartupRecovery();

    if (peer.live?.status === "offline" || peer.live?.status === "unauthorized") {
      const res = await api.probeSharingPeer?.({
        peerId: peer.id,
        url: peer.url,
        token: peer.token || "",
        timeoutMs: 2500
      }).catch(() => null);
      if (revision !== homeTargetRevision) return;
      if (!res?.ok) {
        markPeerStatusLocally(peer.id, peer.url, res?.status || "offline", res || { ok: false });
        return;
      }
      markPeerStatusLocally(peer.id, peer.url, "online", res);
    }

    // Allocate the directory before switching the composer so the new target is ready to use.
    const allocatedDir = await window.__multitoolModAllocRemoteHomeDir?.({
      peerId: peer.id,
      url: normalizeUrl(peer.url),
      token: peer.token || ""
    });
    const currentPeer = findPeerByIdOrUrl(peer.id, null);
    if (revision !== homeTargetRevision || !sharingState?.multishef?.enabled || !currentPeer ||
        getPendingDirCacheKey(currentPeer) !== getPendingDirCacheKey(peer)) return;
    if (!allocatedDir) {
      markPeerStatusLocally(peer.id, peer.url, "offline", { ok: false });
      return;
    }

    setSelectedHomeTargetPeerId(peer.id);
    navigateZeroFlicker("/");
  }

  function handleRouteChange(nextRoute) {
    if (switchingDepth > 0) {
      scheduleSync();
      return;
    }

    homeTargetRevision += 1;
    const scoped = scopeChatRoute(nextRoute);
    if (scoped !== nextRoute) setRouteSilently(scoped);
    const parsed = parseSessionRoute(nextRoute);
    if (parsed) {
      setSelectedHomeTargetPeerId(null);
      const desiredHost = getSessionHost(parsed.sessionId, decodeDirectorySlug(parsed.dirSlug));
      if (desiredHost && !isHostAvailable(desiredHost)) {
        requestFallbackToFirstAvailableChat();
        return;
      }
      cancelStartupRecovery();
    } else if (nextRoute === "/") {
      cancelStartupRecovery();
      const selected = getSelectedHomeTargetPeer();
      if (selected && !isHostAvailable({ peer: selected.peer, peerId: selected.id, url: selected.url })) {
        setSelectedHomeTargetPeerId(null);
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

    // Ensure the app stays on the single local multiplexer ("sidecar") server
    ensureLocalMultiplexerServer();

    if (window.__multitoolModPendingRemoteFallback) {
      window.__multitoolModPendingRemoteFallback = false;
      requestFallbackToFirstAvailableChat();
      scheduleSync();
      return;
    }

    const previousRoute = getCurrentRoute();
    const currentRoute = scopeChatRoute(previousRoute);
    if (currentRoute !== previousRoute) setRouteSilently(currentRoute);
    const parsed = parseSessionRoute(currentRoute);
    if (parsed) {
      const desiredHost = getSessionHost(parsed.sessionId, decodeDirectorySlug(parsed.dirSlug));
      if (desiredHost && !isHostAvailable(desiredHost)) {
        const token = ++recoveryToken;
        startupRemoteCandidate = {
          token,
          route: currentRoute,
          sessionId: parsed.sessionId,
          dirSlug: parsed.dirSlug,
          host: desiredHost
        };
        setRouteSilently("/", { replace: true, scroll: false });
        void resolveStartupRemoteCandidate();
      }
    }
    scheduleSync();
  }

  // Capture-phase click guard: blocks clicking offline remote chats and tracks subagent links,
  // while letting all available local & remote chats navigate natively with ZERO flicker.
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

      let desiredHost = getSessionHost(parsed.sessionId, decodeDirectorySlug(parsed.dirSlug));

      // If clicking a subagent/child session link inside an active remote chat pane,
      // bind the child session to the same remote peer without interrupting native navigation.
      if (!desiredHost) {
        const inSidebarRow = Boolean(link.closest("[data-session-id]"));
        if (!inSidebarRow) {
          const curRoute = parseSessionRoute(getCurrentRoute());
          const curHost = curRoute ? getSessionHost(curRoute.sessionId, decodeDirectorySlug(curRoute.dirSlug)) : null;
          if (curHost && curRoute && curRoute.dirSlug === parsed.dirSlug) {
            const dir = decodeDirectorySlug(parsed.dirSlug);
            bindSessionLocallyAndPersist(
              parsed.sessionId,
              {
                peerId: curHost.peerId,
                url: curHost.url,
                name: curHost.name
              },
              dir
            );
            desiredHost = getSessionHost(parsed.sessionId, decodeDirectorySlug(parsed.dirSlug));
          }
        }
      }

      if (desiredHost && !isHostAvailable(desiredHost)) {
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }

      cancelStartupRecovery();
      homeTargetRevision += 1;
      setSelectedHomeTargetPeerId(null);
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

    const rows = document.querySelectorAll('[data-component="sidebar"] [data-session-id]');
    const inboxEnabled = Boolean(window.__multitoolModInboxEnabled?.());
    for (const row of rows) {
      const sessionId = row.getAttribute("data-session-id");
      if (!sessionId) continue;
      const link = row.querySelector('a[href*="/session/"]') || row.querySelector("a");
      if (!link) continue;

      const parsedLink = parseSessionRoute(link.getAttribute("href"));
      const host = getSessionHost(sessionId, parsedLink ? decodeDirectorySlug(parsedLink.dirSlug) : null);
      if (host && !isHostAvailable(host)) {
        row.setAttribute("data-mtm-remote-unavailable", "true");
      } else if (row.hasAttribute("data-mtm-remote-unavailable")) {
        row.removeAttribute("data-mtm-remote-unavailable");
      }

      let badge = link.querySelector("[data-mtm-host-badge]");
      if (!inboxEnabled) {
        badge?.remove();
        continue;
      }

      const { kind, name } = getHostDisplay(host);
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "mtm-sidebar-host-row";
      }
      if (badge.getAttribute("data-mtm-host-badge") !== kind) {
        const existingModels = badge.querySelector("[data-mtm-sidebar-models]");
        badge.setAttribute("data-mtm-host-badge", kind);
        badge.innerHTML = `<span class="mtm-sidebar-host-icon">${host ? SERVER_SVG : DESKTOP_SVG}</span><span class="mtm-sidebar-host-name"></span>`;
        if (existingModels) badge.appendChild(existingModels);
      }
      if (link.lastElementChild !== badge) {
        link.appendChild(badge);
      }

      const nameEl = badge.querySelector(".mtm-sidebar-host-name");
      if (nameEl && nameEl.textContent !== name) {
        nameEl.textContent = name;
      }
      if (badge.hasAttribute("title")) {
        badge.removeAttribute("title");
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
  window.addEventListener("mtm-inbox-state-changed", scheduleSync);

  function applyIncomingSharingState(next) {
    if (!next) return;
    const previousTarget = getSelectedHomeTargetPeer();
    sharingState = next;
    sharingStateLoaded = true;
    mergeSessionHostsFromConfig(next?.multishef?.sessionHosts);
    bumpSessionVisibility();

    // If startup route was already synced before config sessionHosts loaded,
    // verify whether the currently active route turned out to be an unavailable remote chat.
    if (startupRouteSynced && !startupRemoteCandidate && !startupFallbackPending) {
      const previousRoute = getCurrentRoute();
      const curRoute = scopeChatRoute(previousRoute);
      if (curRoute !== previousRoute) setRouteSilently(curRoute);
      const curParsed = parseSessionRoute(curRoute);
      if (curParsed) {
        const host = getSessionHost(curParsed.sessionId, decodeDirectorySlug(curParsed.dirSlug));
        if (host && !isHostAvailable(host)) {
          const token = ++recoveryToken;
          startupRemoteCandidate = {
            token,
            route: curRoute,
            sessionId: curParsed.sessionId,
            dirSlug: curParsed.dirSlug,
            host
          };
          ensureLocalMultiplexerServer();
          setRouteSilently("/", { replace: true, scroll: false });
        }
      }
    }

    if (selectedHomeTargetPeerId) {
      const selected = getSelectedHomeTargetPeer();
      if (!selected || selected.peer.live?.status !== "online" ||
          (previousTarget && getPendingDirCacheKey(previousTarget) !== getPendingDirCacheKey(selected))) {
        setSelectedHomeTargetPeerId(null);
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
