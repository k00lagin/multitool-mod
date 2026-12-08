import { randomBytes, timingSafeEqual } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { makeVirtualDir, parseVirtualDir, VIRTUAL_DIR_PREFIX } from "../../renderer/shared/virtual-directory.js";
import { ARCHIVE_PEER_HEADER } from "../../renderer/shared/sidebar-archive.js";

const SSE_HEARTBEAT_INTERVAL_MS = 8_000;
const PEER_SSE_INACTIVITY_TIMEOUT_MS = 35_000;
const PEER_TASKS_TIMEOUT_MS = 1_800;
const LOCAL_TASKS_TIMEOUT_MS = 3_500;
const MAX_JSON_REWRITE_BYTES = 8 * 1024 * 1024;
const MAX_TRACKED_IDS = 4000;

function normalizeUrl(url) {
  if (typeof url !== "string") return "";
  return url.trim().replace(/\/+$/, "");
}

function decodeDirectoryHeader(raw) {
  if (typeof raw !== "string" || !raw) return "";
  if (raw.includes("%")) {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

function encodeDirectoryHeader(dir) {
  return encodeURIComponent(dir);
}

function setBounded(map, key, value) {
  if (!key || !value) return;
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > MAX_TRACKED_IDS) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

function buildBasicAuth(username, password) {
  if (!password) return null;
  const user = username || "opencode";
  return `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
}

function shouldRewriteJsonResponse(pathname) {
  if (!pathname) return false;
  if (pathname === "/session" || pathname === "/experimental/session") return true;
  if (pathname === "/path" || pathname === "/project" || pathname === "/project/current") return true;
  if (pathname === "/global/tasks" || pathname === "/permission" || pathname === "/question" || pathname === "/pty") {
    return true;
  }
  if (/^\/(?:experimental\/)?session\/[^/]+$/.test(pathname) && pathname !== "/session/status") return true;
  if (/^\/(?:experimental\/)?worktree(?:\/|$)/.test(pathname)) return true;
  return false;
}

function rewriteDirectoryFieldsDeep(value, peerId, includeWorktree) {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) => rewriteDirectoryFieldsDeep(item, peerId, includeWorktree));
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (k === "directory" && typeof v === "string" && v && !v.startsWith(VIRTUAL_DIR_PREFIX)) {
      out[k] = makeVirtualDir(peerId, v);
    } else if (
      includeWorktree &&
      k === "worktree" &&
      typeof v === "string" &&
      v &&
      v !== "/" &&
      !v.startsWith(VIRTUAL_DIR_PREFIX)
    ) {
      out[k] = makeVirtualDir(peerId, v);
    } else if (v && typeof v === "object") {
      out[k] = rewriteDirectoryFieldsDeep(v, peerId, includeWorktree);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function extractSessionIdsFromPayload(value, out) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) extractSessionIdsFromPayload(item, out);
    return;
  }
  if (typeof value.id === "string" && value.id.startsWith("ses_")) {
    out.push(value.id);
  }
  if (typeof value.sessionID === "string" && value.sessionID) {
    out.push(value.sessionID);
  }
  if (value.info && typeof value.info === "object") {
    extractSessionIdsFromPayload(value.info, out);
  }
}

function createSseLineParser(onData) {
  let buffer = "";
  let dataLines = [];

  function flushEvent() {
    if (dataLines.length === 0) return;
    const raw = dataLines.join("\n");
    dataLines = [];
    if (raw) onData(raw);
  }

  return {
    push(chunk) {
      buffer += chunk;
      let nlIdx;
      while ((nlIdx = buffer.indexOf("\n")) !== -1) {
        let line = buffer.slice(0, nlIdx);
        buffer = buffer.slice(nlIdx + 1);
        if (line.endsWith("\r")) line = line.slice(0, -1);

        if (line === "") {
          flushEvent();
          continue;
        }
        if (line.startsWith(":")) {
          continue;
        }
        if (line.startsWith("data:")) {
          const val = line.slice(5);
          dataLines.push(val.startsWith(" ") ? val.slice(1) : val);
        }
      }
    },
    end() {
      if (buffer.length > 0) {
        let line = buffer;
        buffer = "";
        if (line.endsWith("\r")) line = line.slice(0, -1);
        if (line.startsWith("data:")) {
          const val = line.slice(5);
          dataLines.push(val.startsWith(" ") ? val.slice(1) : val);
        }
      }
      flushEvent();
    }
  };
}

function setCorsHeaders(res, origin) {
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD");
  res.setHeader(
    "Access-Control-Allow-Headers",
    `Authorization, Content-Type, X-Opencode-Directory, X-Opencode-Workspace, X-MultiTool-Direct, Cache-Control, Last-Event-ID, Accept, ${ARCHIVE_PEER_HEADER}`
  );
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

export function createMultihostMultiplexer({
  rendererOrigin,
  getLocalSidecar,
  getPeers,
  getSessionHosts,
  isMultishefEnabled,
  onPeerLiveStatus
}) {
  const username = "opencode";
  const password = randomBytes(32).toString("hex");
  const authToken = Buffer.from(buildBasicAuth(username, password).slice("Basic ".length));
  let server = null;
  let listening = null;
  let stopped = false;
  const upgradedSockets = new Set();

  // Connected renderer SSE clients: Set<{ res, lastWriteAt }>
  const sseClients = new Set();
  let heartbeatTimer = null;

  // Local sidecar persistent SSE client state
  let localSse = {
    req: null,
    res: null,
    timer: null,
    backoffMs: 400,
    targetUrl: null
  };

  // Remote peer persistent SSE streams: peerId -> PeerStreamState
  const peerStreams = new Map();

  // Runtime resource -> peerId maps populated from remote SSE & API responses
  const runtimeSessionPeer = new Map();
  const runtimePermissionPeer = new Map();
  const runtimeQuestionPeer = new Map();
  const runtimePtyPeer = new Map();

  function getPeerList() {
    const list = getPeers?.();
    return Array.isArray(list) ? list : [];
  }

  function findPeerByIdOrUrl(peerId, url) {
    const peers = getPeerList();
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

  function writeSseToClient(client, frameText) {
    if (client.res.writableEnded || client.res.destroyed) {
      sseClients.delete(client);
      return;
    }
    try {
      client.res.write(frameText);
      client.lastWriteAt = Date.now();
    } catch {
      sseClients.delete(client);
    }
  }

  function broadcastSseEvent(eventObj) {
    if (sseClients.size === 0) return;
    let payloadStr;
    try {
      payloadStr = `data: ${JSON.stringify(eventObj)}\n\n`;
    } catch {
      return;
    }
    for (const client of Array.from(sseClients)) {
      writeSseToClient(client, payloadStr);
    }
  }

  function broadcastSseRaw(rawJson) {
    if (sseClients.size === 0) return;
    const frame = `data: ${rawJson}\n\n`;
    for (const client of Array.from(sseClients)) {
      writeSseToClient(client, frame);
    }
  }

  function ensureHeartbeatTimer() {
    if (heartbeatTimer) return;
    heartbeatTimer = setInterval(() => {
      if (sseClients.size === 0) return;
      const now = Date.now();
      const frame = `data: {"directory":"global","payload":{"type":"server.heartbeat","properties":{}}}\n\n`;
      for (const client of Array.from(sseClients)) {
        if (now - client.lastWriteAt >= SSE_HEARTBEAT_INTERVAL_MS) {
          writeSseToClient(client, frame);
        }
      }
    }, 3_000);
    heartbeatTimer.unref?.();
  }

  function stopLocalSse() {
    if (localSse.timer) {
      clearTimeout(localSse.timer);
      localSse.timer = null;
    }
    if (localSse.req) {
      try {
        localSse.req.destroy();
      } catch {
      }
      localSse.req = null;
    }
    if (localSse.res) {
      try {
        localSse.res.destroy();
      } catch {
      }
      localSse.res = null;
    }
  }

  function scheduleLocalSseReconnect() {
    if (stopped) return;
    if (localSse.timer) return;
    const delay = localSse.backoffMs;
    localSse.backoffMs = Math.min(3_000, Math.round(localSse.backoffMs * 1.6));
    localSse.timer = setTimeout(() => {
      localSse.timer = null;
      connectLocalSse();
    }, delay);
    localSse.timer.unref?.();
  }

  function connectLocalSse() {
    if (stopped) return;
    const sidecar = getLocalSidecar?.();
    if (!sidecar?.url) return;

    if (localSse.req && localSse.targetUrl === sidecar.url) return;
    stopLocalSse();
    localSse.targetUrl = sidecar.url;

    let target;
    try {
      target = new URL("/global/event", sidecar.url);
    } catch {
      return;
    }

    const headers = {
      Accept: "text/event-stream",
      "Cache-Control": "no-cache"
    };
    const auth = buildBasicAuth(sidecar.username, sidecar.password);
    if (auth) headers.Authorization = auth;

    const mod = target.protocol === "https:" ? https : http;
    const req = mod.request(
      {
        hostname: target.hostname,
        port: Number(target.port) || (target.protocol === "https:" ? 443 : 80),
        path: target.pathname + target.search,
        method: "GET",
        headers
      },
      (res) => {
        if (localSse.req !== req) {
          res.destroy();
          return;
        }
        if ((res.statusCode || 500) >= 400) {
          res.resume();
          localSse.req = null;
          scheduleLocalSseReconnect();
          return;
        }

        localSse.res = res;
        localSse.backoffMs = 400;

        const parser = createSseLineParser((rawData) => {
          broadcastSseRaw(rawData);
        });

        res.setEncoding("utf8");
        res.on("data", (chunk) => parser.push(chunk));
        res.on("end", () => {
          parser.end();
          if (localSse.req === req) {
            localSse.req = null;
            localSse.res = null;
            scheduleLocalSseReconnect();
          }
        });
        res.on("error", () => {
          if (localSse.req === req) {
            localSse.req = null;
            localSse.res = null;
            scheduleLocalSseReconnect();
          }
        });
      }
    );

    localSse.req = req;
    req.on("error", () => {
      if (localSse.req === req) {
        localSse.req = null;
        localSse.res = null;
        scheduleLocalSseReconnect();
      }
    });
    req.end();
  }

  async function fetchPeerTasks(peer, timeoutMs = PEER_TASKS_TIMEOUT_MS) {
    const baseUrl = normalizeUrl(peer?.url);
    if (!baseUrl) return [];
    const headers = {
      Accept: "application/json",
      "X-MultiTool-Direct": "1"
    };
    const auth = buildBasicAuth("opencode", peer.token);
    if (auth) headers.Authorization = auth;

    try {
      const res = await fetch(`${baseUrl}/global/tasks`, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!res.ok) return [];
      const data = await res.json().catch(() => null);
      if (!Array.isArray(data)) return [];
      return data
        .filter((t) => t && typeof t === "object" && typeof t.sessionID === "string")
        .map((task) => {
          setBounded(runtimeSessionPeer, task.sessionID, peer.id);
          return {
            ...task,
            directory: makeVirtualDir(peer.id, task.directory)
          };
        });
    } catch {
      return [];
    }
  }

  function handlePeerSseData(peer, rawData) {
    let parsed;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== "object") return;
    const payload = parsed.payload;
    if (!payload || typeof payload !== "object" || typeof payload.type !== "string") return;

    const directory = parsed.directory ?? "global";
    const type = payload.type;
    const props = payload.properties;

    if (directory === "global") {
      // Only forward session task state transitions on "global" channel so peer
      // lifecycle events (server.connected, global.disposed, project.updated) never
      // interfere with local sidecar bootstrap or project lists.
      if (type === "session.task-state" && props && typeof props === "object" && typeof props.sessionID === "string") {
        setBounded(runtimeSessionPeer, props.sessionID, peer.id);
        const mappedTask = {
          ...props,
          directory: makeVirtualDir(peer.id, props.directory)
        };
        broadcastSseEvent({
          directory: "global",
          payload: {
            ...payload,
            properties: mappedTask
          }
        });
      }
      return;
    }

    // Per-directory event: track remote IDs so follow-up HTTP/WS calls route back to this peer
    if (props && typeof props === "object") {
      if (typeof props.sessionID === "string" && props.sessionID) {
        setBounded(runtimeSessionPeer, props.sessionID, peer.id);
      }
      if (props.info && typeof props.info === "object") {
        if ((type === "session.created" || type === "session.updated" || type === "session.deleted") && typeof props.info.id === "string") {
          setBounded(runtimeSessionPeer, props.info.id, peer.id);
        } else if (typeof props.info.sessionID === "string") {
          setBounded(runtimeSessionPeer, props.info.sessionID, peer.id);
        }
        if ((type === "pty.created" || type === "pty.updated") && typeof props.info.id === "string") {
          setBounded(runtimePtyPeer, props.info.id, peer.id);
        }
      }
      if (props.part && typeof props.part === "object" && typeof props.part.sessionID === "string") {
        setBounded(runtimeSessionPeer, props.part.sessionID, peer.id);
      }
      if (type === "permission.asked" && typeof props.id === "string") {
        setBounded(runtimePermissionPeer, props.id, peer.id);
      }
      if (type === "question.asked" && typeof props.id === "string") {
        setBounded(runtimeQuestionPeer, props.id, peer.id);
      }
    }

    const mappedDir = makeVirtualDir(peer.id, directory);

    let mappedPayload = payload;
    if (
      (type === "session.created" || type === "session.updated") &&
      props?.info &&
      typeof props.info === "object" &&
      typeof props.info.directory === "string"
    ) {
      mappedPayload = {
        ...payload,
        properties: {
          ...props,
          info: {
            ...props.info,
            directory: makeVirtualDir(peer.id, props.info.directory)
          }
        }
      };
    }

    broadcastSseEvent({
      directory: mappedDir,
      payload: mappedPayload
    });
  }

  function destroyPeerStream(state) {
    if (!state) return;
    state.closed = true;
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }
    if (state.inactivityTimer) {
      clearTimeout(state.inactivityTimer);
      state.inactivityTimer = null;
    }
    if (state.req) {
      try {
        state.req.destroy();
      } catch {
      }
      state.req = null;
    }
    if (state.res) {
      try {
        state.res.destroy();
      } catch {
      }
      state.res = null;
    }
    state.connected = false;
  }

  function schedulePeerReconnect(state, overrideDelayMs) {
    if (stopped || state.closed) return;
    if (state.reconnectTimer) return;
    const delay = typeof overrideDelayMs === "number" ? overrideDelayMs : state.backoffMs;
    state.backoffMs = Math.min(15_000, Math.round(state.backoffMs * 1.8));
    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = null;
      connectPeerStream(state);
    }, delay);
    state.reconnectTimer.unref?.();
  }

  function connectPeerStream(state) {
    if (stopped || state.closed) return;
    const peer = state.peer;
    const baseUrl = normalizeUrl(peer?.url);
    if (!baseUrl) return;

    let target;
    try {
      target = new URL("/global/event", baseUrl);
    } catch {
      return;
    }

    const headers = {
      Accept: "text/event-stream",
      "Cache-Control": "no-cache",
      "X-MultiTool-Direct": "1"
    };
    const auth = buildBasicAuth("opencode", peer.token);
    if (auth) headers.Authorization = auth;

    const mod = target.protocol === "https:" ? https : http;
    const startedAt = Date.now();

    function resetInactivity() {
      if (state.inactivityTimer) clearTimeout(state.inactivityTimer);
      state.inactivityTimer = setTimeout(() => {
        state.inactivityTimer = null;
        if (state.req) {
          try {
            state.req.destroy(new Error("Peer SSE inactivity timeout"));
          } catch {
          }
        }
      }, PEER_SSE_INACTIVITY_TIMEOUT_MS);
      state.inactivityTimer.unref?.();
    }

    function cleanupReq(reqRef, overrideDelay) {
      if (state.req !== reqRef) return;
      if (state.inactivityTimer) {
        clearTimeout(state.inactivityTimer);
        state.inactivityTimer = null;
      }
      const wasConnected = state.connected;
      state.req = null;
      state.res = null;
      state.connected = false;
      if (wasConnected && Date.now() - startedAt > 5_000) {
        state.backoffMs = 1_500;
      }
      schedulePeerReconnect(state, overrideDelay);
    }

    const req = mod.request(
      {
        hostname: target.hostname,
        port: Number(target.port) || (target.protocol === "https:" ? 443 : 80),
        path: target.pathname + target.search,
        method: "GET",
        headers,
        timeout: 6_000
      },
      (res) => {
        if (state.closed || state.req !== req) {
          res.destroy();
          return;
        }
        req.setTimeout(0);
        const status = res.statusCode || 500;
        if (status === 401 || status === 403) {
          res.resume();
          onPeerLiveStatus?.(peer.id, "unauthorized");
          cleanupReq(req, 30_000);
          return;
        }
        if (status >= 400) {
          res.resume();
          cleanupReq(req);
          return;
        }

        state.res = res;
        state.connected = true;
        state.backoffMs = 1_500;
        resetInactivity();
        onPeerLiveStatus?.(peer.id, "online");

        // Hydrate active tasks immediately so the sidebar reflects live status right away
        void fetchPeerTasks(peer, PEER_TASKS_TIMEOUT_MS).then((tasks) => {
          if (state.closed || !state.connected) return;
          for (const task of tasks) {
            broadcastSseEvent({
              directory: "global",
              payload: {
                type: "session.task-state",
                properties: task
              }
            });
          }
        });

        const parser = createSseLineParser((rawData) => {
          resetInactivity();
          handlePeerSseData(state.peer, rawData);
        });

        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          resetInactivity();
          parser.push(chunk);
        });
        res.on("end", () => {
          parser.end();
          cleanupReq(req);
        });
        res.on("error", () => {
          cleanupReq(req);
        });
      }
    );

    state.req = req;
    req.on("timeout", () => {
      req.destroy(new Error("Peer SSE connect timeout"));
    });
    req.on("error", () => {
      cleanupReq(req);
    });
    req.end();
  }

  function syncPeers() {
    if (stopped || !server) return;
    connectLocalSse();

    const enabled = Boolean(isMultishefEnabled?.());
    const peers = enabled ? getPeerList() : [];
    const desiredIds = new Set(peers.map((p) => p.id));

    for (const [peerId, state] of Array.from(peerStreams.entries())) {
      if (!desiredIds.has(peerId)) {
        destroyPeerStream(state);
        peerStreams.delete(peerId);
      }
    }

    for (const peer of peers) {
      const existing = peerStreams.get(peer.id);
      const nextUrl = normalizeUrl(peer.url);
      const nextToken = peer.token || "";
      if (existing) {
        const sameTarget = normalizeUrl(existing.peer.url) === nextUrl && (existing.peer.token || "") === nextToken;
        existing.peer = peer;
        if (sameTarget) continue;
        destroyPeerStream(existing);
        peerStreams.delete(peer.id);
      }

      const state = {
        peer,
        closed: false,
        connected: false,
        req: null,
        res: null,
        reconnectTimer: null,
        inactivityTimer: null,
        backoffMs: 1_500
      };
      peerStreams.set(peer.id, state);
      connectPeerStream(state);
    }
  }

  function parseRequestUrl(req) {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      decodeURI(url.pathname);
      return url;
    } catch {
      return null;
    }
  }

  function isAllowedOrigin(req) {
    return !req.headers.origin || req.headers.origin === rendererOrigin;
  }

  function isAuthorized(req, url, upgrade = false) {
    const header = req.headers.authorization;
    const basicToken = typeof header === "string" && header.match(/^Basic ([^ ]+)$/i)?.[1];
    // The stock terminal supplies Basic credentials as auth_token for browser WebSockets.
    const terminalToken = upgrade && /^\/pty\/[^/]+\/connect$/.test(url.pathname)
      ? url.searchParams.get("auth_token")
      : null;
    const token = basicToken || terminalToken;
    if (typeof token !== "string") return false;
    const candidate = Buffer.from(token);
    return candidate.length === authToken.length && timingSafeEqual(candidate, authToken);
  }

  function resolveRequestTarget(req, url) {
    const archivePeer = req.headers[ARCHIVE_PEER_HEADER];
    if (archivePeer && req.method === "GET" && url.pathname === "/experimental/session" && url.searchParams.get("onlyArchived") === "true") {
      const peer = isMultishefEnabled?.() && findPeerByIdOrUrl(archivePeer, null);
      return peer ? { peer } : null;
    }
    const rawDir = url.searchParams.get("directory") || decodeDirectoryHeader(req.headers["x-opencode-directory"]);
    const enabled = Boolean(isMultishefEnabled?.());
    if (rawDir.startsWith(VIRTUAL_DIR_PREFIX)) {
      const virtual = parseVirtualDir(rawDir);
      if (!enabled || !virtual) return null;
      const peer = findPeerByIdOrUrl(virtual.peerId, null);
      return peer ? { peer, realDir: virtual.realDir } : null;
    }
    if (!enabled) return {};

    const resource = url.pathname.match(/^\/(?:experimental\/)?(session|permission|question|pty)\/([^/]+)(?:\/|$)/);
    if (!resource) return {};
    const [, kind, encodedId] = resource;
    const id = decodeURIComponent(encodedId);
    if (kind === "session" && id === "status") return {};
    const sessionHosts = kind === "session" ? getSessionHosts?.() : null;
    const binding = sessionHosts && Object.hasOwn(sessionHosts, id) ? sessionHosts[id] : null;
    if (binding) {
      const peer = findPeerByIdOrUrl(binding.peerId, binding.url);
      const realDir = parseVirtualDir(binding.directory)?.realDir || binding.directory || rawDir;
      return peer ? { peer, realDir } : null;
    }
    const tracked = { session: runtimeSessionPeer, permission: runtimePermissionPeer, question: runtimeQuestionPeer, pty: runtimePtyPeer };
    const peerId = tracked[kind].get(id);
    if (!peerId) return {};
    const peer = findPeerByIdOrUrl(peerId, null);
    return peer ? { peer, realDir: rawDir } : null;
  }

  function prepareUpstream(req, url) {
    const target = resolveRequestTarget(req, url);
    if (!target) return null;
    const { peer, realDir } = target;
    const connection = peer || getLocalSidecar?.();
    if (!connection?.url) return null;

    let base;
    try {
      base = new URL(connection.url);
    } catch {
      return null;
    }
    const path = new URL(url);
    if (path.searchParams.has("auth_token")) path.searchParams.delete("auth_token");
    const headers = { ...req.headers };
    headers.host = base.host;
    delete headers.origin;
    delete headers.referer;
    delete headers.authorization;
    delete headers["x-multitool-direct"];
    if (headers[ARCHIVE_PEER_HEADER] && peer && url.pathname === "/experimental/session") {
      delete headers["x-opencode-directory"];
    }
    delete headers[ARCHIVE_PEER_HEADER];
    const auth = peer ? buildBasicAuth("opencode", peer.token) : buildBasicAuth(connection.username, connection.password);
    if (auth) headers.authorization = auth;
    if (peer) headers["x-multitool-direct"] = "1";
    if (realDir) {
      const hasDirectoryQuery = path.searchParams.has("directory");
      if (hasDirectoryQuery) path.searchParams.set("directory", realDir);
      if (!hasDirectoryQuery || headers["x-opencode-directory"] !== undefined) {
        headers["x-opencode-directory"] = encodeDirectoryHeader(realDir);
      }
    }
    return { base, path: path.pathname + path.search, headers, peer };
  }

  async function handleMergedGlobalTasks(res) {
    const sidecar = getLocalSidecar?.();
    if (!sidecar?.url) {
      return sendJson(res, 503, { error: "sidecar_starting" });
    }

    const localPromise = (async () => {
      try {
        const headers = { Accept: "application/json" };
        const auth = buildBasicAuth(sidecar.username, sidecar.password);
        if (auth) headers.Authorization = auth;
        const r = await fetch(new URL("/global/tasks", sidecar.url), {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(LOCAL_TASKS_TIMEOUT_MS)
        });
        if (!r.ok) return [];
        const data = await r.json().catch(() => []);
        return Array.isArray(data) ? data : [];
      } catch {
        return [];
      }
    })();

    const peerPromises = [];
    if (isMultishefEnabled?.()) {
      for (const peer of getPeerList()) {
        const st = peerStreams.get(peer.id);
        // Only query connected peers so offline peers don't add latency.
        if (st && st.connected) {
          peerPromises.push(fetchPeerTasks(peer, PEER_TASKS_TIMEOUT_MS));
        }
      }
    }

    const [localTasks, ...remoteTaskLists] = await Promise.all([localPromise, ...peerPromises]);
    const bySession = new Map();
    for (const task of localTasks) {
      if (task && typeof task.sessionID === "string") {
        bySession.set(task.sessionID, task);
      }
    }
    for (const list of remoteTaskLists) {
      for (const task of list) {
        if (!task || typeof task.sessionID !== "string") continue;
        const prev = bySession.get(task.sessionID);
        if (!prev || (task.updated ?? 0) >= (prev.updated ?? 0)) {
          bySession.set(task.sessionID, task);
        }
      }
    }

    return sendJson(res, 200, Array.from(bySession.values()));
  }

  function handleSseSubscription(req, res) {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    });
    if (typeof res.flushHeaders === "function") res.flushHeaders();

    const client = { res, lastWriteAt: Date.now() };
    sseClients.add(client);
    ensureHeartbeatTimer();
    connectLocalSse();

    // Always greet new SSE subscribers with server.connected so GlobalSync immediately refetches /global/tasks
    writeSseToClient(client, `data: {"directory":"global","payload":{"type":"server.connected","properties":{}}}\n\n`);

    const cleanup = () => {
      sseClients.delete(client);
    };
    req.on("close", cleanup);
    res.on("close", cleanup);
    res.on("error", cleanup);
  }

  function proxyHttpRequest(req, res, url, target) {
    const { base, path, headers, peer } = target;
    const rewrite = Boolean(peer && req.method !== "HEAD" && shouldRewriteJsonResponse(url.pathname));
    if (rewrite) headers["accept-encoding"] = "identity";

    const transport = base.protocol === "https:" ? https : http;
    const proxyReq = transport.request(base, { path, method: req.method, headers }, (proxyRes) => {
      const responseHeaders = { ...proxyRes.headers };
      for (const key of Object.keys(responseHeaders)) {
        if (key.startsWith("access-control-") && key !== "access-control-expose-headers") {
          delete responseHeaders[key];
        }
      }
      if (res.hasHeader("vary")) {
        responseHeaders.vary = [responseHeaders.vary, res.getHeader("vary")].filter(Boolean).join(", ");
      }
      const contentType = String(responseHeaders["content-type"] || "").toLowerCase();
      proxyRes.on("error", (error) => {
        if (res.writableEnded) return;
        if (res.headersSent) res.destroy(error);
        else sendJson(res, 502, { error: "upstream_read_error" });
      });

      if (rewrite && contentType.includes("application/json")) {
        const chunks = [];
        let total = 0;
        proxyRes.on("data", (chunk) => {
          total += chunk.length;
          if (total > MAX_JSON_REWRITE_BYTES) {
            sendJson(res, 502, { error: "upstream_json_too_large" });
            proxyRes.destroy();
            return;
          }
          chunks.push(chunk);
        });
        proxyRes.on("end", () => {
          if (res.writableEnded) return;
          let body = Buffer.concat(chunks);
          try {
            const parsed = JSON.parse(body.toString("utf8"));
            const ids = [];
            extractSessionIdsFromPayload(parsed, ids);
            for (const id of ids) setBounded(runtimeSessionPeer, id, peer.id);
            const includeWorktree = ["/path", "/project", "/project/current"].includes(url.pathname);
            body = Buffer.from(JSON.stringify(rewriteDirectoryFieldsDeep(parsed, peer.id, includeWorktree)));
            delete responseHeaders["content-encoding"];
            delete responseHeaders["transfer-encoding"];
            delete responseHeaders.etag;
            responseHeaders["content-length"] = String(body.length);
          } catch {
            // Preserve the original bytes and headers when the upstream body isn't valid JSON.
          }
          res.writeHead(proxyRes.statusCode || 502, responseHeaders);
          res.end(body);
        });
        return;
      }

      if (contentType.includes("text/event-stream")) {
        responseHeaders["cache-control"] = "no-cache, no-transform";
        responseHeaders["x-accel-buffering"] = "no";
      }
      res.writeHead(proxyRes.statusCode || 502, responseHeaders);
      res.flushHeaders();
      proxyRes.pipe(res);
    });

    proxyReq.on("error", (error) => {
      if (res.writableEnded || res.destroyed) return;
      if (res.headersSent) res.destroy(error);
      else sendJson(res, 502, { error: peer ? "peer_proxy_error" : "sidecar_proxy_error", message: error.message });
    });
    res.on("close", () => {
      if (!res.writableEnded) proxyReq.destroy();
    });
    req.pipe(proxyReq);
  }

  function rejectUpgrade(socket, status, reason) {
    socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  }

  function handleUpgrade(req, socket, head) {
    socket.on("error", () => socket.destroy());
    const url = parseRequestUrl(req);
    if (!url) return rejectUpgrade(socket, 400, "Bad Request");
    if (!isAllowedOrigin(req)) return rejectUpgrade(socket, 403, "Forbidden");
    if (!isAuthorized(req, url, true)) return rejectUpgrade(socket, 401, "Unauthorized");
    const target = prepareUpstream(req, url);
    if (!target) return rejectUpgrade(socket, 503, "Service Unavailable");

    const { base, path, headers } = target;
    const transport = base.protocol === "https:" ? https : http;
    const proxyReq = transport.request(base, { path, method: req.method, headers });
    upgradedSockets.add(socket);
    socket.once("close", () => {
      upgradedSockets.delete(socket);
      proxyReq.destroy();
    });
    proxyReq.on("error", () => {
      if (!socket.destroyed) rejectUpgrade(socket, 502, "Bad Gateway");
    });
    proxyReq.on("response", (res) => {
      res.resume();
      rejectUpgrade(socket, res.statusCode || 502, res.statusMessage || "Bad Gateway");
    });
    proxyReq.on("upgrade", (res, upstream, upstreamHead) => {
      if (socket.destroyed) {
        upstream.destroy();
        return;
      }
      const lines = [`HTTP/${res.httpVersion} ${res.statusCode} ${res.statusMessage}`];
      for (let i = 0; i < res.rawHeaders.length; i += 2) {
        lines.push(`${res.rawHeaders[i]}: ${res.rawHeaders[i + 1]}`);
      }
      lines.push("", "");
      socket.write(lines.join("\r\n"));
      if (upstreamHead.length) socket.write(upstreamHead);
      if (head.length) upstream.write(head);
      socket.once("close", () => upstream.destroy());
      upstream.once("close", () => socket.destroy());
      upstream.on("error", () => socket.destroy());
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    proxyReq.end();
  }

  async function listen() {
    const srv = http.createServer((req, res) => {
      if (!isAllowedOrigin(req)) return sendJson(res, 403, { error: "forbidden_origin" });
      if (req.headers.origin) setCorsHeaders(res, rendererOrigin);
      if (req.method === "OPTIONS") {
        res.writeHead(204).end();
        return;
      }

      const url = parseRequestUrl(req);
      if (!url) return sendJson(res, 400, { error: "bad_request" });
      if (!isAuthorized(req, url)) return sendJson(res, 401, { error: "unauthorized" });
      if (req.method === "GET" && url.pathname === "/global/event") {
        handleSseSubscription(req, res);
        return;
      }
      if (req.method === "GET" && url.pathname === "/global/tasks") {
        void handleMergedGlobalTasks(res);
        return;
      }

      const target = prepareUpstream(req, url);
      if (!target) return sendJson(res, 503, { error: "upstream_unavailable" });
      proxyHttpRequest(req, res, url, target);
    });
    srv.on("upgrade", handleUpgrade);
    await new Promise((resolve, reject) => {
      srv.once("error", reject);
      srv.listen(0, "127.0.0.1", () => {
        srv.removeListener("error", reject);
        resolve();
      });
    });
    server = srv;
    if (!stopped) syncPeers();
    return { url: `http://127.0.0.1:${srv.address().port}`, username, password };
  }

  function start() {
    if (listening) return listening;
    stopped = false;
    listening = listen().catch((error) => {
      listening = null;
      throw error;
    });
    return listening;
  }

  async function stop() {
    stopped = true;
    await listening?.catch(() => {});
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    stopLocalSse();
    for (const state of peerStreams.values()) destroyPeerStream(state);
    peerStreams.clear();
    for (const client of sseClients) client.res.end();
    sseClients.clear();
    for (const socket of upgradedSockets) socket.destroy();
    upgradedSockets.clear();

    const srv = server;
    if (srv) {
      await new Promise((resolve) => {
        srv.close(resolve);
        srv.closeAllConnections();
      });
    }
    server = null;
    listening = null;
  }

  return { start, stop, syncPeers };
}
