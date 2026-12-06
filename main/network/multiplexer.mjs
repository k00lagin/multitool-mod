import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";

export const VIRTUAL_DIR_PREFIX = "mtm-peer://";

const SSE_HEARTBEAT_INTERVAL_MS = 8_000;
const PEER_SSE_INACTIVITY_TIMEOUT_MS = 35_000;
const PEER_TASKS_TIMEOUT_MS = 1_800;
const LOCAL_TASKS_TIMEOUT_MS = 3_500;
const MAX_JSON_REWRITE_BYTES = 8 * 1024 * 1024;
const MAX_TRACKED_IDS = 4000;

export function makeVirtualDir(peerId, realDir) {
  if (typeof peerId !== "string" || !peerId.trim()) return realDir;
  if (typeof realDir !== "string" || !realDir.trim()) return realDir;
  if (realDir.startsWith(VIRTUAL_DIR_PREFIX)) return realDir;
  return `${VIRTUAL_DIR_PREFIX}${peerId.trim()}/${realDir}`;
}

export function parseVirtualDir(dir) {
  if (typeof dir !== "string" || !dir.startsWith(VIRTUAL_DIR_PREFIX)) return null;
  const rest = dir.slice(VIRTUAL_DIR_PREFIX.length);
  const slashIdx = rest.indexOf("/");
  if (slashIdx <= 0) return null;
  const peerId = rest.slice(0, slashIdx);
  const realDir = rest.slice(slashIdx + 1);
  if (!peerId || !realDir) return null;
  return { peerId, realDir };
}

function normalizeUrl(url) {
  if (typeof url !== "string") return "";
  return url.trim().replace(/\/+$/, "");
}

function normalizeDirKey(dir) {
  if (typeof dir !== "string") return "";
  const trimmed = dir.trim().replace(/[/\\]+$/, "");
  if (/^[A-Za-z]:/.test(trimmed) || trimmed.startsWith("\\\\")) {
    return trimmed.replace(/\//g, "\\").toLowerCase();
  }
  return trimmed;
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
  if (typeof dir !== "string") return "";
  const isNonAscii = /[^\x00-\x7F]/.test(dir);
  return isNonAscii ? encodeURIComponent(dir) : dir;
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

function setCorsHeaders(req, res) {
  const origin = req.headers.origin;
  res.setHeader("Access-Control-Allow-Origin", origin || "*");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, X-Opencode-Directory, X-Opencode-Workspace, X-MultiTool-Direct, Cache-Control, Last-Event-ID, Accept"
  );
}

function sendJson(req, res, statusCode, payload) {
  setCorsHeaders(req, res);
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

export function createMultihostMultiplexer({
  getLocalSidecar,
  getPeers,
  getSessionHosts,
  isMultishefEnabled,
  onPeerLiveStatus
}) {
  let server = null;
  let boundPort = null;
  let stopped = false;

  // Connected renderer SSE clients: Set<{ res, lastWriteAt }>
  const sseClients = new Set();
  let heartbeatTimer = null;

  // Local sidecar persistent SSE client state
  let localSse = {
    connected: false,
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

  function mapPeerDirectoryForClient(peerId, realDir, sessionId) {
    if (!realDir || typeof realDir !== "string") return realDir;
    if (realDir.startsWith(VIRTUAL_DIR_PREFIX)) return realDir;

    const hosts = getSessionHosts?.() || {};
    if (sessionId && hosts[sessionId]) {
      const entry = hosts[sessionId];
      if (entry?.directory && !entry.directory.startsWith(VIRTUAL_DIR_PREFIX)) {
        return entry.directory;
      }
      if (entry?.directory && entry.directory.startsWith(VIRTUAL_DIR_PREFIX)) {
        return entry.directory;
      }
    }

    // Also check if any legacy non-virtual sessionHosts entry on this peer owns this exact directory
    const targetKey = normalizeDirKey(realDir);
    if (targetKey) {
      for (const entry of Object.values(hosts)) {
        if (!entry || !entry.directory || entry.directory.startsWith(VIRTUAL_DIR_PREFIX)) continue;
        if (entry.peerId === peerId && normalizeDirKey(entry.directory) === targetKey) {
          return entry.directory;
        }
      }
    }

    return makeVirtualDir(peerId, realDir);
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
    localSse.connected = false;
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
          localSse.connected = false;
          scheduleLocalSseReconnect();
          return;
        }

        localSse.res = res;
        localSse.connected = true;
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
            localSse.connected = false;
            scheduleLocalSseReconnect();
          }
        });
        res.on("error", () => {
          if (localSse.req === req) {
            localSse.req = null;
            localSse.res = null;
            localSse.connected = false;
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
        localSse.connected = false;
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
            directory: mapPeerDirectoryForClient(peer.id, task.directory, task.sessionID)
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
          directory: mapPeerDirectoryForClient(peer.id, props.directory, props.sessionID)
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
    let eventSessionId = null;
    if (props && typeof props === "object") {
      if (typeof props.sessionID === "string" && props.sessionID) {
        eventSessionId = props.sessionID;
        setBounded(runtimeSessionPeer, props.sessionID, peer.id);
      }
      if (props.info && typeof props.info === "object") {
        if ((type === "session.created" || type === "session.updated" || type === "session.deleted") && typeof props.info.id === "string") {
          eventSessionId = props.info.id;
          setBounded(runtimeSessionPeer, props.info.id, peer.id);
        } else if (typeof props.info.sessionID === "string") {
          eventSessionId = props.info.sessionID;
          setBounded(runtimeSessionPeer, props.info.sessionID, peer.id);
        }
        if ((type === "pty.created" || type === "pty.updated") && typeof props.info.id === "string") {
          setBounded(runtimePtyPeer, props.info.id, peer.id);
        }
      }
      if (props.part && typeof props.part === "object" && typeof props.part.sessionID === "string") {
        eventSessionId = props.part.sessionID;
        setBounded(runtimeSessionPeer, props.part.sessionID, peer.id);
      }
      if (type === "permission.asked" && typeof props.id === "string") {
        setBounded(runtimePermissionPeer, props.id, peer.id);
      }
      if (type === "question.asked" && typeof props.id === "string") {
        setBounded(runtimeQuestionPeer, props.id, peer.id);
      }
    }

    const mappedDir = mapPeerDirectoryForClient(peer.id, directory, eventSessionId);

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
            directory: mapPeerDirectoryForClient(peer.id, props.info.directory, props.info.id)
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
    if (stopped) return;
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

  function resolveRequestTarget(req, parsedUrl) {
    const queryDir = parsedUrl.searchParams.get("directory") || "";
    const headerDir = decodeDirectoryHeader(
      typeof req.headers["x-opencode-directory"] === "string" ? req.headers["x-opencode-directory"] : ""
    );
    const rawDir = queryDir || headerDir;
    const enabled = Boolean(isMultishefEnabled?.());

    // 1. Scoped virtual peer directory (`mtm-peer://<peerId>/<realDir>`)
    const virt = parseVirtualDir(rawDir);
    if (virt) {
      if (!enabled) {
        return { kind: "peer-unavailable", peerId: virt.peerId, reason: "MultiShef disabled" };
      }
      const peer = findPeerByIdOrUrl(virt.peerId, null);
      if (!peer) {
        return { kind: "peer-unavailable", peerId: virt.peerId, reason: "Remote peer not found" };
      }
      return {
        kind: "peer",
        peer,
        virtualDir: rawDir,
        realDir: virt.realDir,
        rewriteMode: "virtual"
      };
    }

    if (enabled) {
      const pathname = parsedUrl.pathname;

      // 2. Session ID in URL path (`/session/<id>` or `/experimental/session/<id>`)
      const sesMatch = pathname.match(/^\/(?:experimental\/)?session\/([^/]+)(?:\/|$)/);
      if (sesMatch && sesMatch[1] !== "status") {
        const sessionId = decodeURIComponent(sesMatch[1]);
        const hosts = getSessionHosts?.() || {};
        const binding = hosts[sessionId];
        if (binding) {
          const peer = findPeerByIdOrUrl(binding.peerId, binding.url);
          if (peer) {
            return { kind: "peer", peer, virtualDir: null, realDir: null, rewriteMode: "legacy" };
          }
          return { kind: "peer-unavailable", peerId: binding.peerId, reason: "Bound peer removed" };
        }
        const trackedPeerId = runtimeSessionPeer.get(sessionId);
        if (trackedPeerId) {
          const peer = findPeerByIdOrUrl(trackedPeerId, null);
          if (peer) {
            return { kind: "peer", peer, virtualDir: null, realDir: null, rewriteMode: "legacy" };
          }
        }
      }

      // 3. Tracked remote resource IDs (permission / question / pty)
      const permMatch = pathname.match(/^\/permission\/([^/]+)(?:\/|$)/);
      if (permMatch) {
        const peerId = runtimePermissionPeer.get(decodeURIComponent(permMatch[1]));
        const peer = peerId ? findPeerByIdOrUrl(peerId, null) : null;
        if (peer) return { kind: "peer", peer, virtualDir: null, realDir: null, rewriteMode: "legacy" };
      }
      const qMatch = pathname.match(/^\/question\/([^/]+)(?:\/|$)/);
      if (qMatch) {
        const peerId = runtimeQuestionPeer.get(decodeURIComponent(qMatch[1]));
        const peer = peerId ? findPeerByIdOrUrl(peerId, null) : null;
        if (peer) return { kind: "peer", peer, virtualDir: null, realDir: null, rewriteMode: "legacy" };
      }
      const ptyMatch = pathname.match(/^\/pty\/([^/]+)(?:\/|$)/);
      if (ptyMatch) {
        const peerId = runtimePtyPeer.get(decodeURIComponent(ptyMatch[1]));
        const peer = peerId ? findPeerByIdOrUrl(peerId, null) : null;
        if (peer) return { kind: "peer", peer, virtualDir: null, realDir: null, rewriteMode: "legacy" };
      }

      // 4. Legacy raw remote directory (only when that directory does NOT exist locally)
      if (rawDir) {
        const rawKey = normalizeDirKey(rawDir);
        const hosts = getSessionHosts?.() || {};
        for (const entry of Object.values(hosts)) {
          if (!entry || !entry.directory || entry.directory.startsWith(VIRTUAL_DIR_PREFIX)) continue;
          if (normalizeDirKey(entry.directory) === rawKey) {
            let existsLocally = false;
            try {
              existsLocally = fs.existsSync(rawDir);
            } catch {
              existsLocally = false;
            }
            if (!existsLocally) {
              const peer = findPeerByIdOrUrl(entry.peerId, entry.url);
              if (peer) {
                return { kind: "peer", peer, virtualDir: null, realDir: rawDir, rewriteMode: "legacy" };
              }
            }
            break;
          }
        }
      }
    }

    return { kind: "local" };
  }

  async function handleMergedGlobalTasks(req, res) {
    const sidecar = getLocalSidecar?.();
    if (!sidecar?.url) {
      return sendJson(req, res, 503, { error: "sidecar_starting" });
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
        // Only query peers that are currently connected (or unknown/online) so offline peers don't add latency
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

    return sendJson(req, res, 200, Array.from(bySession.values()));
  }

  function handleSseSubscription(req, res) {
    setCorsHeaders(req, res);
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

  function proxyHttpRequest(req, res, parsedUrl, target) {
    if (target.kind === "peer-unavailable") {
      return sendJson(req, res, 503, {
        error: "peer_unavailable",
        message: target.reason || "Remote peer is unavailable"
      });
    }

    let baseUrlStr;
    let authHeader = null;
    let extraHeaders = {};

    if (target.kind === "peer") {
      baseUrlStr = normalizeUrl(target.peer.url);
      authHeader = buildBasicAuth("opencode", target.peer.token);
      extraHeaders["x-multitool-direct"] = "1";
    } else {
      const sidecar = getLocalSidecar?.();
      if (!sidecar?.url) {
        return sendJson(req, res, 503, { error: "sidecar_starting", message: "MultiTool sidecar is starting" });
      }
      baseUrlStr = sidecar.url;
      authHeader = buildBasicAuth(sidecar.username, sidecar.password);
    }

    let upstreamBase;
    try {
      upstreamBase = new URL(baseUrlStr);
    } catch {
      return sendJson(req, res, 502, { error: "invalid_upstream_url" });
    }

    const forwardUrl = new URL(parsedUrl.toString());
    if (target.kind === "peer" && target.rewriteMode === "virtual" && target.realDir) {
      if (forwardUrl.searchParams.has("directory")) {
        forwardUrl.searchParams.set("directory", target.realDir);
      }
    }
    const forwardPath = forwardUrl.pathname + forwardUrl.search;

    const outHeaders = { ...req.headers, ...extraHeaders };
    delete outHeaders.host;
    delete outHeaders.origin;
    delete outHeaders.referer;

    if (authHeader) {
      outHeaders.authorization = authHeader;
    } else {
      delete outHeaders.authorization;
    }

    if (target.kind === "peer" && target.rewriteMode === "virtual" && target.realDir) {
      if (outHeaders["x-opencode-directory"] !== undefined) {
        outHeaders["x-opencode-directory"] = encodeDirectoryHeader(target.realDir);
      }
    }

    const needJsonRewrite =
      target.kind === "peer" &&
      target.rewriteMode === "virtual" &&
      shouldRewriteJsonResponse(parsedUrl.pathname);

    if (needJsonRewrite) {
      outHeaders["accept-encoding"] = "identity";
    }

    const mod = upstreamBase.protocol === "https:" ? https : http;
    const proxyReq = mod.request(
      {
        hostname: upstreamBase.hostname,
        port: Number(upstreamBase.port) || (upstreamBase.protocol === "https:" ? 443 : 80),
        method: req.method,
        path: forwardPath,
        headers: outHeaders
      },
      (proxyRes) => {
        const respHeaders = { ...proxyRes.headers };
        const origin = req.headers.origin;
        respHeaders["access-control-allow-origin"] = origin || "*";
        respHeaders["access-control-allow-credentials"] = "true";

        const contentType = String(respHeaders["content-type"] || "").toLowerCase();
        if (needJsonRewrite && contentType.includes("application/json")) {
          const chunks = [];
          let total = 0;
          let overflow = false;

          proxyRes.on("data", (chunk) => {
            total += chunk.length;
            if (total <= MAX_JSON_REWRITE_BYTES) {
              chunks.push(chunk);
            } else {
              overflow = true;
            }
          });
          proxyRes.on("end", () => {
            if (overflow) {
              res.writeHead(proxyRes.statusCode || 502, respHeaders);
              res.end(Buffer.concat(chunks));
              return;
            }
            const rawText = Buffer.concat(chunks).toString("utf8");
            try {
              const parsed = JSON.parse(rawText);
              const ids = [];
              extractSessionIdsFromPayload(parsed, ids);
              for (const sid of ids) {
                setBounded(runtimeSessionPeer, sid, target.peer.id);
              }
              const includeWorktree =
                parsedUrl.pathname === "/path" ||
                parsedUrl.pathname === "/project" ||
                parsedUrl.pathname === "/project/current";
              const rewritten = rewriteDirectoryFieldsDeep(parsed, target.peer.id, includeWorktree);
              const outBuf = Buffer.from(JSON.stringify(rewritten), "utf8");
              delete respHeaders["content-encoding"];
              delete respHeaders["transfer-encoding"];
              respHeaders["content-length"] = String(outBuf.length);
              res.writeHead(proxyRes.statusCode || 200, respHeaders);
              res.end(outBuf);
            } catch {
              res.writeHead(proxyRes.statusCode || 200, respHeaders);
              res.end(rawText);
            }
          });
          proxyRes.on("error", () => {
            if (!res.headersSent) {
              sendJson(req, res, 502, { error: "upstream_read_error" });
            } else {
              try {
                res.end();
              } catch {
              }
            }
          });
          return;
        }

        if (contentType.includes("text/event-stream")) {
          respHeaders["cache-control"] = "no-cache, no-transform";
          respHeaders["x-accel-buffering"] = "no";
        }

        res.writeHead(proxyRes.statusCode || 502, respHeaders);
        if (typeof res.flushHeaders === "function") res.flushHeaders();
        proxyRes.pipe(res);
      }
    );

    proxyReq.on("error", (err) => {
      if (!res.headersSent) {
        sendJson(req, res, 502, {
          error: target.kind === "peer" ? "peer_proxy_error" : "sidecar_proxy_error",
          message: err?.message || String(err)
        });
      } else {
        try {
          res.end();
        } catch {
        }
      }
    });

    res.on("close", () => {
      if (!res.writableEnded && !proxyReq.destroyed) proxyReq.destroy();
    });

    req.pipe(proxyReq);
  }

  function handleUpgrade(req, socket, head) {
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    } catch {
      socket.destroy();
      return;
    }

    const target = resolveRequestTarget(req, parsedUrl);
    if (target.kind === "peer-unavailable") {
      socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    let baseUrlStr;
    let authHeader = null;
    if (target.kind === "peer") {
      baseUrlStr = normalizeUrl(target.peer.url);
      authHeader = buildBasicAuth("opencode", target.peer.token);
    } else {
      const sidecar = getLocalSidecar?.();
      if (!sidecar?.url) {
        socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      baseUrlStr = sidecar.url;
      authHeader = buildBasicAuth(sidecar.username, sidecar.password);
    }

    let upstreamBase;
    try {
      upstreamBase = new URL(baseUrlStr);
    } catch {
      socket.destroy();
      return;
    }

    const forwardUrl = new URL(parsedUrl.toString());
    if (target.kind === "peer" && target.rewriteMode === "virtual" && target.realDir) {
      if (forwardUrl.searchParams.has("directory")) {
        forwardUrl.searchParams.set("directory", target.realDir);
      }
    }
    const forwardPath = forwardUrl.pathname + forwardUrl.search;

    const isTls = upstreamBase.protocol === "https:";
    const port = Number(upstreamBase.port) || (isTls ? 443 : 80);

    const onConnect = () => {
      const lines = [`${req.method || "GET"} ${forwardPath} HTTP/${req.httpVersion || "1.1"}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i];
        const v = req.rawHeaders[i + 1];
        const low = k.toLowerCase();
        if (low === "host" || low === "authorization" || low === "origin") continue;
        if (low === "x-opencode-directory" && target.kind === "peer" && target.rewriteMode === "virtual" && target.realDir) {
          lines.push(`${k}: ${encodeDirectoryHeader(target.realDir)}`);
          continue;
        }
        lines.push(`${k}: ${v}`);
      }
      lines.push(`Host: ${upstreamBase.host}`);
      if (authHeader) lines.push(`Authorization: ${authHeader}`);
      if (target.kind === "peer") lines.push("X-MultiTool-Direct: 1");
      lines.push("", "");
      upstream.write(lines.join("\r\n"));
      if (head && head.length > 0) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    };

    const upstream = isTls
      ? tls.connect({ host: upstreamBase.hostname, port, servername: upstreamBase.hostname }, onConnect)
      : net.connect(port, upstreamBase.hostname, onConnect);

    upstream.on("error", () => socket.destroy());
    socket.on("error", () => upstream.destroy());
  }

  async function start() {
    if (server && boundPort) {
      syncPeers();
      return `http://127.0.0.1:${boundPort}`;
    }
    stopped = false;

    const srv = http.createServer((req, res) => {
      setCorsHeaders(req, res);
      if ((req.method || "").toUpperCase() === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      let parsedUrl;
      try {
        parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
      } catch {
        return sendJson(req, res, 400, { error: "bad_request" });
      }

      const method = (req.method || "GET").toUpperCase();
      if (method === "GET" && parsedUrl.pathname === "/global/event") {
        handleSseSubscription(req, res);
        return;
      }
      if (method === "GET" && parsedUrl.pathname === "/global/tasks") {
        void handleMergedGlobalTasks(req, res);
        return;
      }

      const target = resolveRequestTarget(req, parsedUrl);
      proxyHttpRequest(req, res, parsedUrl, target);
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
    const addr = srv.address();
    boundPort = typeof addr === "object" && addr ? addr.port : null;
    syncPeers();
    return `http://127.0.0.1:${boundPort}`;
  }

  async function stop() {
    stopped = true;
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    stopLocalSse();
    for (const state of peerStreams.values()) {
      destroyPeerStream(state);
    }
    peerStreams.clear();
    for (const client of Array.from(sseClients)) {
      try {
        client.res.end();
      } catch {
      }
    }
    sseClients.clear();

    const srv = server;
    server = null;
    boundPort = null;
    if (!srv) return;
    await new Promise((resolve) => {
      try {
        srv.close(() => resolve());
        if (typeof srv.closeAllConnections === "function") {
          srv.closeAllConnections();
        }
      } catch {
        resolve();
      }
    });
  }

  return {
    start,
    stop,
    syncPeers,
    getUrl: () => (boundPort ? `http://127.0.0.1:${boundPort}` : null),
    getConnectedPeerIds: () => {
      const ids = [];
      for (const [peerId, st] of peerStreams.entries()) {
        if (st.connected) ids.push(peerId);
      }
      return ids;
    }
  };
}
