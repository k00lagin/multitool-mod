import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import net from "node:net";
import crypto from "node:crypto";
import { app } from "electron";
import {
  classifyAddressKind,
  createEndpointDiscovery,
  parseDirectConnectionInput
} from "../network/endpoints.mjs";
import { createMultihostMultiplexer } from "../network/multiplexer.mjs";
import { ARCHIVE_COUNT_PATH, countLocalArchivedChats } from "../network/archive-count.mjs";
import { makeVirtualDir } from "../../renderer/shared/virtual-directory.js";

const RENDERER_ORIGIN = "oc://renderer";
const DIRECT_PROTOCOL_VERSION = 1;
const PEER_PROBE_TIMEOUT_MS = 4500;
const PEER_BACKGROUND_PROBE_TIMEOUT_MS = 2500;
const PEER_POLL_INTERVAL_MS = 20_000;
const REQUEST_BODY_LIMIT_BYTES = 2 * 1024 * 1024;

function timingSafeEqualsString(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function resolveHomeChatsDir() {
  if (process.env.GIGATOOL_HOME_CHATS_DIR && process.env.GIGATOOL_HOME_CHATS_DIR.trim()) {
    return process.env.GIGATOOL_HOME_CHATS_DIR.trim();
  }
  try {
    return path.join(app.getPath("documents"), "MultiTool", "HomeChats");
  } catch {
    return path.join(os.homedir(), "Documents", "MultiTool", "HomeChats");
  }
}

function allocateHomeChatDirectory() {
  const baseDir = resolveHomeChatsDir();
  fs.mkdirSync(baseDir, { recursive: true });
  let maxNum = 0;
  try {
    for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const m = /^Chat\s+(\d+)$/i.exec(entry.name);
      if (m) {
        const n = Number.parseInt(m[1], 10);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
  } catch {
  }
  for (let i = maxNum + 1; i < maxNum + 1000; i++) {
    const candidate = path.join(baseDir, `Chat ${i}`);
    if (!fs.existsSync(candidate)) {
      fs.mkdirSync(candidate, { recursive: true });
      return candidate;
    }
  }
  const fallback = path.join(baseDir, `Chat ${Date.now()}`);
  fs.mkdirSync(fallback, { recursive: true });
  return fallback;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > REQUEST_BODY_LIMIT_BYTES) {
        reject(new Error("Body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        resolve({});
      }
    });
    req.on("error", reject);
  });
}

function mergeHeaderTokenList(...values) {
  const seen = new Set();
  const out = [];
  for (const raw of values) {
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    for (const item of list) {
      for (const token of String(item).split(",")) {
        const trimmed = token.trim();
        if (!trimmed) continue;
        const lower = trimmed.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        out.push(trimmed);
      }
    }
  }
  return out.join(", ");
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
  res.setHeader("Access-Control-Expose-Headers", "Content-Type, X-MultiTool-Direct-Version");
  res.setHeader("X-MultiTool-Direct-Version", String(DIRECT_PROTOCOL_VERSION));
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

/**
 * In-memory protocol patch for `index-*.js`:
 * - Exposes MultiTool's live `ServerProvider` context on `window.__multitoolModServer`.
 * - Exposes `MemoryRouter`'s `routerHistory` on `window.__multitoolModRouter`.
 * - Notifies `window.__multitoolModOnSessionCreated` immediately after `session.create`
 *   so remote chats are bound to their host machine before navigation.
 * - Prevents cross-host homeChats/pinnedSessions reconciliation from deleting chats
 *   that belong to another computer.
 */
export function transformIndexServerBridge(code, initialSessionPeers = {}) {
  if (!code.includes("createMemoryHistory")) {
    return { applied: false, skipped: true, code, note: "Not main app bundle" };
  }

  let patched = code;
  const notes = [];

  const serverAnchorRe =
    /(return\s*\{\s*ready:\s*isReady,\s*healthy,\s*isLocal,\s*get\s+key\(\)\s*\{\s*return\s+state\d*\.active;\s*\},[\s\S]*?touch\(directory\)\s*\{[\s\S]*?\}\s*\}\s*\};)/;
  if (!serverAnchorRe.test(patched)) {
    return { applied: false, code, note: "ServerProvider return anchor not found" };
  }
  patched = patched.replace(serverAnchorRe, (block) => {
    const objExpr = block.replace(/^return\s*/, "").replace(/;\s*$/, "");
    return (
      `const __mtmServerApi = ${objExpr};\n` +
      `      if (typeof window !== "undefined") {\n` +
      `        window.__multitoolModServer = __mtmServerApi;\n` +
      `        window.dispatchEvent(new CustomEvent("mtm-server-ready"));\n` +
      `      }\n` +
      `      return __mtmServerApi;`
    );
  });
  notes.push("ServerProvider bridge");

  const routerAnchorRe = /const\s+routerHistory\s*=\s*createMemoryHistory\(\);/;
  if (routerAnchorRe.test(patched)) {
    patched = patched.replace(
      routerAnchorRe,
      `const routerHistory = createMemoryHistory();\n` +
        `const __mtmSetRoute = routerHistory.set;\n` +
        `routerHistory.set = (entry) => __mtmSetRoute({ ...entry, value: __mtmScopeSessionRoute(entry.value, __mtmChatDirectory) });\n` +
        `if (typeof window !== "undefined") {\n` +
        `  window.__multitoolModRouter = routerHistory;\n` +
        `  window.dispatchEvent(new CustomEvent("mtm-router-ready"));\n` +
        `}`
    );
    notes.push("routerHistory bridge");
  }

  const layoutChatsRe = /const\s+homeChats\s*=\s*createMemo\(\(\)\s*=>\s*(store\d+)\.homeChats\s*\?\?\s*\[\]\);/;
  if (layoutChatsRe.test(patched)) {
    patched = patched.replace(layoutChatsRe, (match, store) => {
      const setStore = `set${store[0].toUpperCase()}${store.slice(1)}`;
      return (
        `const [__mtmChatRevision, __mtmSetChatRevision] = createSignal(0);\n` +
        `    const __mtmUpdateChatRevision = () => __mtmSetChatRevision((n) => n + 1);\n` +
        `    window.addEventListener("mtm-session-visibility-changed", __mtmUpdateChatRevision);\n` +
        `    onCleanup(() => window.removeEventListener("mtm-session-visibility-changed", __mtmUpdateChatRevision));\n` +
        `    createEffect(() => {\n` +
        `      __mtmChatRevision();\n` +
        `      if (!ready()) return;\n` +
        `      for (const key of ["homeChats", "pinnedSessions"]) {\n` +
        `        for (const [index, item] of (${store}[key] || []).entries()) {\n` +
        `          const directory = __mtmChatDirectory(item.directory, item.sessionID);\n` +
        `          if (directory !== item.directory) ${setStore}(key, index, "directory", directory);\n` +
        `        }\n` +
        `      }\n` +
        `    });\n` +
        `    ${match}`
      );
    });
    patched = patched.replace(
      "cached2 && cached2.title === chat.title && cached2.time?.updated === updated",
      "cached2 && cached2.directory === chat.directory && cached2.title === chat.title && cached2.time?.updated === updated"
    );
    notes.push("stored chat directory migration");
  }

  const sessionCreatedRe = /(if\s*\(\s*created\s*\)\s*\{\s*\n?\s*seed\(\s*sessionDirectory\s*,\s*created\s*\)\s*;)/;
  if (sessionCreatedRe.test(patched)) {
    patched = patched.replace(
      sessionCreatedRe,
      `if (created) {\n` +
        `        if (typeof window !== "undefined") window.__multitoolModOnSessionCreated?.(created, sessionDirectory);\n` +
        `        seed(sessionDirectory, created);`
    );
    notes.push("session.create hook");
  }

  const settlePendingRe =
    /const\s+(pending\d*)\s*=\s*layout\.homeChats\.list\(\)\.filter\(\((c\d*)\)\s*=>\s*\2\.directory\s*===\s*directory\s*&&\s*!\2\.title\);/;
  if (settlePendingRe.test(patched)) {
    patched = patched.replace(
      settlePendingRe,
      `const $1 = layout.homeChats.list().filter(($2) => $2.directory === directory && !$2.title && (typeof window === "undefined" || window.__multitoolModIsSessionOnCurrentServer?.($2.sessionID, $2.directory) !== false));`
    );
    notes.push("homeChats cross-host guard");
  }

  const pinned404Re =
    /if\s*\(\s*result\.response\.status\s*===\s*404\s*\)\s*layout\.pinnedSessions\.unpin\(\s*(pin\d*)\.directory\s*,\s*\1\.sessionID\s*\);/g;
  if (pinned404Re.test(patched)) {
    patched = patched.replace(
      pinned404Re,
      `if (result.response.status === 404 && (typeof window === "undefined" || window.__multitoolModIsSessionOnCurrentServer?.($1.sessionID, $1.directory) !== false)) layout.pinnedSessions.unpin($1.directory, $1.sessionID);`
    );
    notes.push("pinnedSessions cross-host guard");
  }

  // Fallback to local sidecar in ConnectionGate when a remote HTTP server is unreachable
  // so the full-screen "Could not reach <peer>" error never blocks startup.
  const connGateRe =
    /if\s*\(\s*!server\.current\s*\)\s*return\s+true;\s*const\s*\{\s*http,\s*type\s*\}\s*=\s*server\.current;\s*while\s*\(\s*true\s*\)\s*\{\s*const\s+res\s*=\s*yield\*\s*promise\(\(\)\s*=>\s*(checkServerHealth\d*)\(http\)\);\s*if\s*\(\s*res\.healthy\s*\)\s*return\s+true;\s*if\s*\(\s*checkMode\(\)\s*===\s*"background"\s*\|\|\s*type\s*===\s*"http"\s*\)\s*return\s+false;\s*\}/;
  if (connGateRe.test(patched)) {
    patched = patched.replace(
      connGateRe,
      `if (!server.current) return true;\n` +
        `    let {\n` +
        `      http,\n` +
        `      type\n` +
        `    } = server.current;\n` +
        `    while (true) {\n` +
        `      const res = yield* promise(() => $1(http));\n` +
        `      if (res.healthy) return true;\n` +
        `      if (type === "http" && !server.isLocal()) {\n` +
        `        const __mtmLocal = server.list.find((s) => s.type === "sidecar");\n` +
        `        if (__mtmLocal) {\n` +
        `          if (typeof window !== "undefined") {\n` +
        `            window.__multitoolModPendingRemoteFallback = true;\n` +
        `            window.__multitoolModOnRemoteUnreachable?.(server.current);\n` +
        `          }\n` +
        `          server.setActive(ServerConnection.key(__mtmLocal));\n` +
        `          http = __mtmLocal.http;\n` +
        `          type = __mtmLocal.type;\n` +
        `          continue;\n` +
        `        }\n` +
        `      }\n` +
        `      if (checkMode() === "background" || type === "http") return false;\n` +
        `    }`
    );
    notes.push("ConnectionGate remote fallback");
  }

  // Reactive sidebar visibility filter so unreachable remote chats are cleanly excluded
  // from Home Chats, Pinned Chats, and counts (and reappear automatically when back online).
  const homeChatRowsRe =
    /const\s+homeChatRows\s*=\s*createMemo\(\(\)\s*=>\s*sortedSidebarSessions\(homeChatEntries\(\),\s*sortNow\(\)\)\);/;
  if (homeChatRowsRe.test(patched)) {
    patched = patched.replace(
      homeChatRowsRe,
      `const [__mtmSessionVisRev, __mtmSetSessionVisRev] = createSignal(0);\n` +
        `  if (typeof window !== "undefined") {\n` +
        `    const __mtmOnVis = () => __mtmSetSessionVisRev((v) => v + 1);\n` +
        `    window.addEventListener("mtm-session-visibility-changed", __mtmOnVis);\n` +
        `    onCleanup(() => window.removeEventListener("mtm-session-visibility-changed", __mtmOnVis));\n` +
        `  }\n` +
        `  const homeChatRows = createMemo(() => {\n` +
        `    __mtmSessionVisRev();\n` +
        `    return sortedSidebarSessions(homeChatEntries(), sortNow()).filter(\n` +
        `      (row) => typeof window === "undefined" || window.__multitoolModIsSessionVisible?.(row.id, row.directory) !== false\n` +
        `    );\n` +
        `  });`
    );
    notes.push("homeChatRows visibility filter");

    const pinnedSessionsRe =
      /(const\s+pinnedSessions\s*=\s*createMemo\(\(\)\s*=>\s*\{\s*hydratedPinnedRevision\(\);[\s\S]*?return\s+uniqueSidebarSessions\(\[\.\.\.pins\.flatMap\(\((pin\d*)\)\s*=>\s*\{)/;
    if (pinnedSessionsRe.test(patched)) {
      patched = patched.replace(
        pinnedSessionsRe,
        (match, _group, pinVar) =>
          match
            .replace("hydratedPinnedRevision();", "hydratedPinnedRevision();\n    __mtmSessionVisRev();")
            .replace(
              `pins.flatMap((${pinVar}) => {`,
              `pins.flatMap((${pinVar}) => {\n      if (typeof window !== "undefined" && window.__multitoolModIsSessionVisible?.(${pinVar}.sessionID, ${pinVar}.directory) === false) return [];`
            )
      );
      notes.push("pinnedSessions visibility filter");
    }

    const homeChatTotalRe =
      /homeChatTotal:\s*\(\)\s*=>\s*layout\.homeChats\.list\(\)\.filter\(\(chat\)\s*=>\s*!layout\.pinnedSessions\.isPinned\(chat\.directory,\s*chat\.sessionID\)\s*&&\s*!homeChatProjects\(\)\.has\(chat\.sessionID\)\)\.length,/;
    if (homeChatTotalRe.test(patched)) {
      patched = patched.replace(
        homeChatTotalRe,
        `homeChatTotal: () => {\n` +
          `      __mtmSessionVisRev();\n` +
          `      return layout.homeChats.list().filter((chat) => !layout.pinnedSessions.isPinned(chat.directory, chat.sessionID) && !homeChatProjects().has(chat.sessionID) && (typeof window === "undefined" || window.__multitoolModIsSessionVisible?.(chat.sessionID, chat.directory) !== false)).length;\n` +
          `    },`
      );
      notes.push("homeChatTotal visibility filter");
    }
  }

  // Guard local-only Electron APIs when inspecting a scoped virtual remote directory (`mtm-peer://...`)
  const computerUseRe =
    /(if\s*\(\s*directory\s*!==\s*"global"\s*&&\s*platform\d*\.computerUseGetState\s*&&\s*server\.isLocal\(\))/;
  if (computerUseRe.test(patched)) {
    patched = patched.replace(
      computerUseRe,
      (full) => `${full} && !__mtmParseVirtualDir(directory)`
    );
    notes.push("remote computerUse guard");
  }

  const canRevealRe =
    /const\s+canReveal\s*=\s*createMemo\(\(\)\s*=>\s*canUseNativeFileMenu\((platform\d*),\s*!!server\.isLocal\(\)\)\);/;
  if (canRevealRe.test(patched)) {
    patched = patched.replace(
      canRevealRe,
      (_full, platVar) =>
        `const canReveal = createMemo(() => canUseNativeFileMenu(${platVar}, !!server.isLocal() && !__mtmParseVirtualDir(sdk.directory)));`
    );
    notes.push("remote canReveal guard");
  }

  const mediaShownRe =
    /(const\s+shown\d*\s*=\s*\(\)\s*=>\s*!!server\.isLocal\(\))(\s*&&\s*\(picture\(\)\s*&&\s*!!platform\d*\.readFileAsDataUrl)/;
  if (mediaShownRe.test(patched)) {
    patched = patched.replace(
      mediaShownRe,
      (_full, head, tail) => `${head} && !__mtmParseVirtualDir(sdk.directory)${tail}`
    );
    notes.push("remote media preview guard");
  }

  const imageMenuRe = /function ImageMenu\(props\) \{[\s\S]*?(?=^\})/m;
  if (imageMenuRe.test(patched)) {
    patched = patched.replace(imageMenuRe, (menu) => menu
      .replace("const server = useServer();", "const server = useServer();\n  const __mtmImageSdk = useSDK();")
      .replaceAll("!!server.isLocal()", "!!server.isLocal() && !__mtmParseVirtualDir(__mtmImageSdk.directory)")
    );
    notes.push("remote ImageMenu guard");
  }

  const peersJson = JSON.stringify(initialSessionPeers);
  patched =
    `import { makeVirtualDir as __mtmMakeVirtualDir, parseVirtualDir as __mtmParseVirtualDir, scopeSessionRoute as __mtmScopeSessionRoute } from "/__mod__/shared/virtual-directory.js";\n` +
    `const __mtmInitialSessionPeers = JSON.parse(${JSON.stringify(peersJson)});\n` +
    `function __mtmChatDirectory(directory, sessionId) {\n` +
    `  const livePeer = window.__multitoolModGetSessionPeerId?.(sessionId);\n` +
    `  const peer = livePeer === undefined && Object.hasOwn(__mtmInitialSessionPeers, sessionId) ? __mtmInitialSessionPeers[sessionId] : livePeer;\n` +
    `  return __mtmMakeVirtualDir(peer, directory);\n` +
    `}\n` + patched;

  return {
    applied: true,
    code: patched,
    note: `Applied MultiShef index hooks (${notes.join(", ")})`
  };
}

/**
 * In-memory protocol patch for `home-*.js`:
 * Allows starting a new chat from Home when connected to a remote MultiTool
 * by requesting a remote HomeChat folder from the peer (Shef strategy).
 */
export function transformHomeRemoteDir(code) {
  if (!code.includes("homePromptDirectory")) {
    return { applied: false, skipped: true, code, note: "Not home route bundle" };
  }
  const anchorRe =
    /(const\s+homePromptDirectory\s*=\s*createMemo\(\(\)\s*=>\s*\{[\s\S]*?return\s+layout\.projects\.list\(\)\[0\]\?\.worktree;\s*\}\);)/;
  if (!anchorRe.test(code)) {
    return { applied: false, code, note: "homePromptDirectory anchor not found" };
  }
  const replacement =
    `const [mtmTargetPeer, setMtmTargetPeer] = createSignal(\n` +
    `    typeof window !== "undefined" ? window.__multitoolModGetHomeTargetPeer?.() || null : null\n` +
    `  );\n` +
    `  if (typeof window !== "undefined") {\n` +
    `    const __mtmOnTarget = () => setMtmTargetPeer(window.__multitoolModGetHomeTargetPeer?.() || null);\n` +
    `    window.addEventListener("mtm-home-target-changed", __mtmOnTarget);\n` +
    `    onCleanup(() => window.removeEventListener("mtm-home-target-changed", __mtmOnTarget));\n` +
    `  }\n` +
    `  const [mtmRemoteHomeDir] = createResource(\n` +
    `    () => {\n` +
    `      const target = mtmTargetPeer();\n` +
    `      if (target && target.url) {\n` +
    `        return { peerId: target.id || null, url: target.url, token: target.token || "", generation: homeChatFolders.generation() };\n` +
    `      }\n` +
    `      if (!server.isLocal() && server.current?.http?.url) {\n` +
    `        return { peerId: null, url: server.current.http.url, token: server.current.http.password || "", generation: homeChatFolders.generation() };\n` +
    `      }\n` +
    `      return void 0;\n` +
    `    },\n` +
    `    async (source) => {\n` +
    `      try {\n` +
    `        const fn = typeof window !== "undefined" ? window.__multitoolModAllocRemoteHomeDir : void 0;\n` +
    `        if (typeof fn === "function") return await fn(source);\n` +
    `      } catch {\n` +
    `      }\n` +
    `      return void 0;\n` +
    `    }\n` +
    `  );\n` +
    `  const homePromptDirectory = createMemo(() => {\n` +
    `    const target = mtmTargetPeer();\n` +
    `    if (target && target.url) {\n` +
    `      const cached = typeof window !== "undefined" ? window.__multitoolModGetCachedRemoteHomeDir?.(target) : void 0;\n` +
    `      return cached || mtmRemoteHomeDir();\n` +
    `    }\n` +
    `    if (server.isLocal() && platform.createHomeChatDirectory) {\n` +
    `      const current = homeChatDirectory();\n` +
    `      if (current?.generation === homeChatFolders.generation() && current.directory && !layout.homeChats.list().some((chat) => chat.directory === current.directory)) {\n` +
    `        return current.directory;\n` +
    `      }\n` +
    `      return unusedPendingHomeChatDirectory();\n` +
    `    }\n` +
    `    return mtmRemoteHomeDir() || layout.projects.list()[0]?.worktree;\n` +
    `  });`;

  const patched =
    `import { parseVirtualDir as __mtmParseVirtualDir } from "/__mod__/shared/virtual-directory.js";\n` +
    code.replace(anchorRe, () => replacement).replace(
      "previous?.generation === generation) return previous;",
      "previous?.generation === generation && !__mtmParseVirtualDir(previous.directory)) return previous;"
    );
  return {
    applied: true,
    code: patched,
    note: "Enabled remote HomeChat directory allocation for MultiShef remote chats"
  };
}

export function createNetworkSharingPlugin() {
  return {
    id: "network-sharing",
    name: "Direct Network Access & MultiShef",
    version: "0.1.0",
    description:
      "Direct LAN/Tailscale/NetBird access bypassing the relay server + MultiShef direct MultiTool-to-MultiTool chats.",

    setup({ config, ipc, protocol, modVersion }) {
      const discovery = createEndpointDiscovery();

      // Local MultiTool sidecar credentials captured from stock `await-initialization`
      let localSidecar = null; // { url, username, password, port }

      // Direct HTTP/SSE/WS gateway server state
      let directServer = null;
      let boundPort = null;
      let serverError = null;
      let startingServer = false;

      // Cached live peer health map: peerId -> { status, latencyMs, deviceName, appVersion, modVersion, direct, error, checkedAt }
      const peerHealth = new Map();
      let initialPeerProbeDone = false;
      let peerProbeInFlight = null;
      let peerPollTimer = null;

      function getDeviceName() {
        try {
          return os.hostname() || "MultiTool PC";
        } catch {
          return "MultiTool PC";
        }
      }

      function getAccessToken() {
        return config.get().sharing.networkAccess.accessToken;
      }

      function verifyRequestAuth(req, parsedUrl) {
        const expected = getAccessToken();
        if (!expected) return false;

        const authHeader = req.headers.authorization;
        if (typeof authHeader === "string" && authHeader.trim()) {
          if (/^Bearer\s+/i.test(authHeader)) {
            const candidate = authHeader.replace(/^Bearer\s+/i, "").trim();
            if (timingSafeEqualsString(candidate, expected)) return true;
          } else if (/^Basic\s+/i.test(authHeader)) {
            try {
              const decoded = Buffer.from(authHeader.replace(/^Basic\s+/i, "").trim(), "base64").toString("utf8");
              const colonIdx = decoded.indexOf(":");
              const pass = colonIdx >= 0 ? decoded.slice(colonIdx + 1) : decoded;
              if (timingSafeEqualsString(pass, expected)) return true;
            } catch {
            }
          }
        }

        // Allow query token for SSE/WS clients if provided
        const qToken = parsedUrl?.searchParams?.get("token");
        if (qToken && timingSafeEqualsString(qToken.trim(), expected)) return true;

        return false;
      }

      function buildLocalSidecarAuthHeader() {
        if (!localSidecar?.password) return null;
        const user = localSidecar.username || "opencode";
        return `Basic ${Buffer.from(`${user}:${localSidecar.password}`).toString("base64")}`;
      }

      async function localSidecarFetch(pathname, init = {}) {
        if (!localSidecar?.url) {
          throw new Error("Local MultiTool sidecar is not ready yet");
        }
        const headers = new Headers(init.headers || {});
        const auth = buildLocalSidecarAuthHeader();
        if (auth) headers.set("authorization", auth);
        return fetch(new URL(pathname, localSidecar.url), {
          ...init,
          headers
        });
      }

      async function handleDirectApi(req, res, parsedUrl) {
        const pathname = parsedUrl.pathname;
        const method = (req.method || "GET").toUpperCase();

        if (method === "GET" && pathname === ARCHIVE_COUNT_PATH) {
          const total = await countLocalArchivedChats().catch(() => null);
          return sendJson(req, res, total === null ? 503 : 200, { total });
        }

        // Shef strategy: GET /api/v1/multitool/connection
        if (method === "GET" && pathname === "/api/v1/multitool/connection") {
          const cfg = config.get().sharing.networkAccess;
          const discovered = await discovery.discoverEndpoints({
            port: boundPort || cfg.port,
            networkEnabled: cfg.enabled,
            defaultEndpointId: cfg.defaultEndpointId,
            tailscaleServeEnabled: cfg.tailscaleServeEnabled,
            tailscaleServePort: cfg.tailscaleServePort
          });
          return sendJson(req, res, 200, {
            ok: true,
            direct: true,
            protocolVersion: DIRECT_PROTOCOL_VERSION,
            deviceName: getDeviceName(),
            hostname: os.hostname(),
            platform: process.platform,
            appVersion: app.getVersion(),
            modVersion,
            sidecarReady: Boolean(localSidecar?.url),
            homeChatsDir: resolveHomeChatsDir(),
            capabilities: ["direct-opencode", "shef-v1", "home-chat-dir", "sse", "ws"],
            endpoints: discovered.endpoints.filter((e) => e.status === "available").map((e) => ({
              id: e.id,
              kind: e.kind,
              label: e.label,
              url: e.httpBaseUrl
            }))
          });
        }

        // Shef strategy: POST /api/v1/multitool/preview & /api/v1/multitool/claim
        if (method === "POST" && (pathname === "/api/v1/multitool/preview" || pathname === "/api/v1/multitool/claim")) {
          return sendJson(req, res, 200, {
            ok: true,
            confirmed: true,
            direct: true,
            protocolVersion: DIRECT_PROTOCOL_VERSION,
            deviceName: getDeviceName(),
            hostname: os.hostname(),
            platform: process.platform,
            appVersion: app.getVersion(),
            modVersion,
            sidecarReady: Boolean(localSidecar?.url),
            homeChatsDir: resolveHomeChatsDir(),
            capabilities: ["direct-opencode", "shef-v1", "home-chat-dir", "sse", "ws"]
          });
        }

        // Direct HomeChat directory allocator for remote MultiTool peers
        if (method === "POST" && pathname === "/api/v1/multitool/home-chat-dir") {
          try {
            const directory = allocateHomeChatDirectory();
            return sendJson(req, res, 200, { ok: true, directory });
          } catch (err) {
            return sendJson(req, res, 500, { ok: false, error: err?.message || String(err) });
          }
        }

        // Shef strategy: GET /api/v1/multitool/chats
        if (method === "GET" && pathname === "/api/v1/multitool/chats") {
          try {
            const r = await localSidecarFetch("/session");
            const data = await r.json().catch(() => []);
            return sendJson(req, res, r.ok ? 200 : r.status, { ok: r.ok, chats: Array.isArray(data) ? data : [] });
          } catch (err) {
            return sendJson(req, res, 503, { ok: false, error: err?.message || String(err) });
          }
        }

        // Shef strategy: POST /api/v1/multitool/chats (create a remote chat)
        if (method === "POST" && pathname === "/api/v1/multitool/chats") {
          try {
            const body = await readJsonBody(req);
            const directory = typeof body?.directory === "string" && body.directory.trim()
              ? body.directory.trim()
              : allocateHomeChatDirectory();
            const r = await localSidecarFetch("/session", {
              method: "POST",
              headers: {
                "content-type": "application/json",
                "x-opencode-directory": directory
              },
              body: JSON.stringify(body?.title ? { title: String(body.title).slice(0, 200) } : {})
            });
            const data = await r.json().catch(() => ({}));
            return sendJson(req, res, r.ok ? 200 : r.status, { ok: r.ok, directory, session: data });
          } catch (err) {
            return sendJson(req, res, 503, { ok: false, error: err?.message || String(err) });
          }
        }

        // Shef strategy: POST /api/v1/multitool/chats/:chatId/tasks
        const taskMatch = pathname.match(/^\/api\/v1\/multitool\/chats\/([A-Za-z0-9_-]+)\/tasks$/);
        if (method === "POST" && taskMatch) {
          try {
            const sessionId = taskMatch[1];
            const body = await readJsonBody(req);
            const directory = typeof body?.directory === "string" && body.directory.trim() ? body.directory.trim() : "";
            const text = typeof body?.text === "string" ? body.text : "";
            const r = await localSidecarFetch(`/session/${encodeURIComponent(sessionId)}/prompt_async`, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                ...(directory ? { "x-opencode-directory": directory } : {})
              },
              body: JSON.stringify({
                parts: [{ type: "text", text }],
                ...(body?.model ? { model: body.model } : {})
              })
            });
            const data = await r.json().catch(() => ({}));
            return sendJson(req, res, r.ok ? 200 : r.status, { ok: r.ok, sessionId, data });
          } catch (err) {
            return sendJson(req, res, 503, { ok: false, error: err?.message || String(err) });
          }
        }

        // Shef strategy: POST /api/v1/multitool/tasks/:taskId/cancel
        const cancelMatch = pathname.match(/^\/api\/v1\/multitool\/tasks\/([A-Za-z0-9_-]+)\/cancel$/);
        if (method === "POST" && cancelMatch) {
          try {
            const sessionId = cancelMatch[1];
            const body = await readJsonBody(req);
            const directory = typeof body?.directory === "string" && body.directory.trim() ? body.directory.trim() : "";
            const r = await localSidecarFetch(`/session/${encodeURIComponent(sessionId)}/abort`, {
              method: "POST",
              headers: directory ? { "x-opencode-directory": directory } : {}
            });
            return sendJson(req, res, r.ok ? 200 : r.status, { ok: r.ok, cancelled: r.ok });
          } catch (err) {
            return sendJson(req, res, 503, { ok: false, error: err?.message || String(err) });
          }
        }

        return false;
      }

      function proxyHttpToSidecar(req, res, parsedUrl) {
        if (!localSidecar?.url) {
          return sendJson(req, res, 503, { error: "sidecar_starting", message: "MultiTool sidecar is starting" });
        }

        let targetUrl;
        try {
          targetUrl = new URL(localSidecar.url);
        } catch {
          return sendJson(req, res, 502, { error: "invalid_sidecar_url" });
        }

        // Strip ?token=... from forwarded path
        const forwardUrl = new URL(parsedUrl.toString());
        forwardUrl.searchParams.delete("token");
        const forwardPath = forwardUrl.pathname + forwardUrl.search;

        const outHeaders = { ...req.headers };
        delete outHeaders.host;
        delete outHeaders.origin;
        delete outHeaders.referer;
        const sidecarAuth = buildLocalSidecarAuthHeader();
        if (sidecarAuth) {
          outHeaders.authorization = sidecarAuth;
        } else {
          delete outHeaders.authorization;
        }

        const proxyReq = http.request(
          {
            hostname: targetUrl.hostname,
            port: Number(targetUrl.port) || 80,
            method: req.method,
            path: forwardPath,
            headers: outHeaders
          },
          (proxyRes) => {
            const respHeaders = { ...proxyRes.headers };
            const origin = req.headers.origin;
            respHeaders["access-control-allow-origin"] = origin || "*";
            respHeaders["access-control-allow-credentials"] = "true";
            respHeaders["access-control-allow-headers"] =
              "Authorization, Content-Type, X-Opencode-Directory, X-Opencode-Workspace, X-MultiTool-Direct, Cache-Control, Last-Event-ID, Accept";
            const mergedExpose = mergeHeaderTokenList(
              res.getHeader("access-control-expose-headers"),
              respHeaders["access-control-expose-headers"]
            );
            if (mergedExpose) {
              respHeaders["access-control-expose-headers"] = mergedExpose;
            }
            respHeaders["x-multitool-direct-version"] = String(DIRECT_PROTOCOL_VERSION);

            const contentType = String(respHeaders["content-type"] || "").toLowerCase();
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
            sendJson(req, res, 502, { error: "sidecar_proxy_error", message: err?.message || String(err) });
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

      function proxyUpgradeToSidecar(req, socket, head) {
        let parsedUrl;
        try {
          parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
        } catch {
          socket.destroy();
          return;
        }

        if (!verifyRequestAuth(req, parsedUrl) || !localSidecar?.url) {
          socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }

        let targetUrl;
        try {
          targetUrl = new URL(localSidecar.url);
        } catch {
          socket.destroy();
          return;
        }

        const forwardUrl = new URL(parsedUrl.toString());
        forwardUrl.searchParams.delete("token");
        const forwardPath = forwardUrl.pathname + forwardUrl.search;

        const upstream = net.connect(Number(targetUrl.port) || 80, targetUrl.hostname, () => {
          const lines = [`${req.method || "GET"} ${forwardPath} HTTP/${req.httpVersion || "1.1"}`];
          const sidecarAuth = buildLocalSidecarAuthHeader();
          for (let i = 0; i < req.rawHeaders.length; i += 2) {
            const k = req.rawHeaders[i];
            const v = req.rawHeaders[i + 1];
            const low = k.toLowerCase();
            if (low === "host" || low === "authorization" || low === "origin") continue;
            lines.push(`${k}: ${v}`);
          }
          lines.push(`Host: ${targetUrl.host}`);
          if (sidecarAuth) lines.push(`Authorization: ${sidecarAuth}`);
          lines.push("", "");
          upstream.write(lines.join("\r\n"));
          if (head && head.length > 0) upstream.write(head);
          upstream.pipe(socket);
          socket.pipe(upstream);
        });

        upstream.on("error", () => socket.destroy());
        socket.on("error", () => upstream.destroy());
      }

      async function stopDirectServer() {
        const srv = directServer;
        directServer = null;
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

      async function startDirectServer(port) {
        if (startingServer) return;
        startingServer = true;
        serverError = null;
        try {
          await stopDirectServer();
          const srv = http.createServer(async (req, res) => {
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

            if (!verifyRequestAuth(req, parsedUrl)) {
              res.setHeader("WWW-Authenticate", 'Basic realm="MultiTool Direct", Bearer realm="MultiTool Direct"');
              return sendJson(req, res, 401, { error: "unauthorized", message: "Invalid or missing access token" });
            }

            if (parsedUrl.pathname.startsWith("/api/v1/multitool/")) {
              const handled = await handleDirectApi(req, res, parsedUrl);
              if (handled !== false) return;
            }

            proxyHttpToSidecar(req, res, parsedUrl);
          });

          srv.on("upgrade", proxyUpgradeToSidecar);

          await new Promise((resolve, reject) => {
            srv.once("error", reject);
            srv.listen(port, "0.0.0.0", () => {
              srv.removeListener("error", reject);
              resolve();
            });
          });

          directServer = srv;
          const addr = srv.address();
          boundPort = typeof addr === "object" && addr ? addr.port : port;
          serverError = null;
          console.log(`[MultiToolMod] Direct Network Access listening on 0.0.0.0:${boundPort}`);
        } catch (err) {
          serverError = err?.code === "EADDRINUSE"
            ? `Порт ${port} уже занят другим приложением`
            : err?.message || String(err);
          console.warn("[MultiToolMod] Failed to start Direct Network Access server:", serverError);
        } finally {
          startingServer = false;
        }
      }

      async function syncServerState() {
        const na = config.get().sharing.networkAccess;
        if (na.enabled) {
          if (!directServer || boundPort !== na.port) {
            await startDirectServer(na.port);
          }
        } else {
          serverError = null;
          if (directServer) {
            await stopDirectServer();
            console.log("[MultiToolMod] Direct Network Access stopped");
          }
        }
      }

      function buildPeerAuthHeaders(token) {
        const headers = {
          Accept: "application/json",
          "X-MultiTool-Direct": "1"
        };
        if (token) {
          headers.Authorization = `Basic ${Buffer.from(`opencode:${token}`).toString("base64")}`;
        }
        return headers;
      }

      async function probePeerDirect({ url, token, timeoutMs = PEER_PROBE_TIMEOUT_MS }) {
        const parsed = parseDirectConnectionInput(url, token);
        if (!parsed) {
          return { ok: false, status: "offline", error: "Некорректный адрес сервера" };
        }
        const effectiveTimeout =
          typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs >= 300
            ? Math.min(timeoutMs, 15_000)
            : PEER_PROBE_TIMEOUT_MS;
        const started = Date.now();
        const headers = buildPeerAuthHeaders(parsed.token);

        // 1) Try Shef-strategy direct handshake (`POST /api/v1/multitool/claim`)
        try {
          const claimRes = await fetch(`${parsed.url}/api/v1/multitool/claim`, {
            method: "POST",
            headers: {
              ...headers,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              client: "multitool-multishef",
              deviceName: getDeviceName(),
              protocolVersion: DIRECT_PROTOCOL_VERSION
            }),
            signal: AbortSignal.timeout(effectiveTimeout)
          });

          if (claimRes.status === 401 || claimRes.status === 403) {
            return {
              ok: false,
              status: "unauthorized",
              latencyMs: Date.now() - started,
              error: "Неверный токен доступа"
            };
          }

          if (claimRes.ok) {
            const data = await claimRes.json().catch(() => ({}));
            if (data?.confirmed || data?.ok) {
              return {
                ok: true,
                status: "online",
                direct: true,
                latencyMs: Date.now() - started,
                deviceName: data.deviceName || data.hostname || null,
                hostname: data.hostname || null,
                platform: data.platform || null,
                appVersion: data.appVersion || null,
                modVersion: data.modVersion || null,
                capabilities: Array.isArray(data.capabilities) ? data.capabilities : [],
                homeChatsDir: data.homeChatsDir || null,
                networkKind: parsed.networkKind,
                checkedAt: Date.now()
              };
            }
          }
        } catch (err) {
          // Fall through to /global/health for plain OpenCode servers or report network error
          const msg = err?.name === "TimeoutError" ? "Превышено время ожидания" : err?.message || String(err);
          // Check if it's a pure connection failure — no point trying a second endpoint immediately if refused/timed out
          if (err?.name === "TimeoutError" || /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|fetch failed/i.test(msg)) {
            return {
              ok: false,
              status: "offline",
              latencyMs: Date.now() - started,
              error: msg,
              networkKind: parsed.networkKind,
              checkedAt: Date.now()
            };
          }
        }

        // 2) Fallback: check native MultiTool/OpenCode `/global/health`
        try {
          const healthRes = await fetch(`${parsed.url}/global/health`, {
            method: "GET",
            headers,
            signal: AbortSignal.timeout(effectiveTimeout)
          });
          if (healthRes.status === 401 || healthRes.status === 403) {
            return {
              ok: false,
              status: "unauthorized",
              latencyMs: Date.now() - started,
              error: "Неверный токен доступа",
              checkedAt: Date.now()
            };
          }
          if (healthRes.ok) {
            const data = await healthRes.json().catch(() => ({}));
            if (data?.healthy) {
              return {
                ok: true,
                status: "online",
                direct: false,
                latencyMs: Date.now() - started,
                deviceName: null,
                appVersion: data.version || null,
                networkKind: parsed.networkKind,
                checkedAt: Date.now()
              };
            }
          }
          return {
            ok: false,
            status: "offline",
            latencyMs: Date.now() - started,
            error: `HTTP ${healthRes.status}`,
            checkedAt: Date.now()
          };
        } catch (err) {
          return {
            ok: false,
            status: "offline",
            latencyMs: Date.now() - started,
            error: err?.name === "TimeoutError" ? "Превышено время ожидания" : err?.message || String(err),
            checkedAt: Date.now()
          };
        }
      }

      async function buildStateSnapshot({ forceEndpoints = false } = {}) {
        const cfg = config.get().sharing;
        const na = cfg.networkAccess;
        const ms = cfg.multishef;

        const discovered = await discovery.discoverEndpoints({
          port: boundPort || na.port,
          networkEnabled: na.enabled,
          defaultEndpointId: na.defaultEndpointId,
          tailscaleServeEnabled: na.tailscaleServeEnabled,
          tailscaleServePort: na.tailscaleServePort,
          force: forceEndpoints
        });

        const defaultUrl = discovered.defaultEndpoint?.httpBaseUrl || `http://127.0.0.1:${boundPort || na.port}/`;
        const pairingUri = na.enabled && na.accessToken
          ? `${defaultUrl.replace(/\/+$/, "")}/?token=${encodeURIComponent(na.accessToken)}`
          : null;

        const peers = ms.peers.map((peer) => {
          const live = peerHealth.get(peer.id) || { status: "unknown" };
          return {
            ...peer,
            networkKind: peer.networkKind || classifyAddressKind(peer.url),
            live
          };
        });

        return {
          deviceName: getDeviceName(),
          sidecarReady: Boolean(localSidecar?.url),
          networkAccess: {
            enabled: na.enabled,
            running: Boolean(directServer),
            port: na.port,
            boundPort,
            error: serverError,
            accessToken: na.accessToken,
            pairingUri,
            defaultEndpointId: discovered.defaultEndpointId,
            defaultEndpoint: discovered.defaultEndpoint,
            endpoints: discovered.endpoints,
            tailscaleServeEnabled: na.tailscaleServeEnabled,
            tailscaleServePort: na.tailscaleServePort,
            tailscale: discovered.tailscale,
            netbird: discovered.netbird
          },
          multishef: {
            enabled: ms.enabled,
            defaultTargetId: ms.defaultTargetId,
            peers,
            peersProbed: initialPeerProbeDone,
            sessionHosts: ms.sessionHosts || {}
          }
        };
      }

      async function broadcastState(opts) {
        try {
          const snapshot = await buildStateSnapshot(opts);
          ipc.broadcast("mod:sharing-state", snapshot);
          return snapshot;
        } catch (err) {
          console.warn("[MultiToolMod] Failed to build sharing state:", err?.message || err);
          return null;
        }
      }

      function probeAllPeers({
        timeoutMs = PEER_BACKGROUND_PROBE_TIMEOUT_MS,
        forceBroadcast = false,
        retryOnlineFailure = false
      } = {}) {
        if (peerProbeInFlight) return peerProbeInFlight;

        const run = (async () => {
          const ms = config.get().sharing.multishef;
          const peers = Array.isArray(ms.peers) ? ms.peers : [];
          if (!ms.enabled || peers.length === 0) {
            const firstRun = !initialPeerProbeDone;
            initialPeerProbeDone = true;
            if (forceBroadcast || firstRun) return broadcastState();
            return null;
          }

          let changed = !initialPeerProbeDone;
          await Promise.all(
            peers.map(async (peer) => {
              const prev = peerHealth.get(peer.id);
              let res = await probePeerDirect({ url: peer.url, token: peer.token, timeoutMs });
              if (retryOnlineFailure && !res.ok && prev?.status === "online") {
                await new Promise((r) => setTimeout(r, 600));
                res = await probePeerDirect({ url: peer.url, token: peer.token, timeoutMs });
              }
              peerHealth.set(peer.id, res);
              if (!prev || prev.status !== res.status) {
                changed = true;
              }
            })
          );

          initialPeerProbeDone = true;
          if (forceBroadcast || changed) {
            return broadcastState();
          }
          return buildStateSnapshot();
        })().finally(() => {
          peerProbeInFlight = null;
        });

        peerProbeInFlight = run;
        return run;
      }

      // Local multi-host HTTP/SSE/WS multiplexer: keeps renderer bound to a single "sidecar" server
      // so chat switching never remounts the app while all peers stream live sidebar activity.
      const multiplexer = createMultihostMultiplexer({
        rendererOrigin: RENDERER_ORIGIN,
        getLocalSidecar: () => localSidecar,
        getPeers: () => config.get().sharing.multishef.peers || [],
        getSessionHosts: () => config.get().sharing.multishef.sessionHosts || {},
        isMultishefEnabled: () => Boolean(config.get().sharing.multishef.enabled),
        onPeerLiveStatus: (peerId, status) => {
          const prev = peerHealth.get(peerId);
          if (prev?.status === status) return;
          peerHealth.set(peerId, {
            ...(prev || {}),
            ok: status === "online",
            status,
            checkedAt: Date.now()
          });
          void broadcastState();
        }
      });

      // Capture real local sidecar and transparently route renderer through local loopback multiplexer
      ipc.transformHandle("await-initialization", async (res, event) => {
        const frame = event.senderFrame;
        const frameUrl = frame?.url;
        if (frame !== event.sender.mainFrame || typeof frameUrl !== "string" ||
            (frameUrl !== RENDERER_ORIGIN && !frameUrl.startsWith(`${RENDERER_ORIGIN}/`))) {
          return null;
        }
        if (res && typeof res.url === "string" && res.url.startsWith("http")) {
          localSidecar = {
            url: res.url,
            username: res.username || "opencode",
            password: res.password || ""
          };
          console.log(`[MultiToolMod] Captured local sidecar target: ${localSidecar.url}`);
          try {
            const connection = await multiplexer.start();
            multiplexer.syncPeers();
            console.log(`[MultiToolMod] Multi-host multiplexer listening at: ${connection.url}`);
            void broadcastState();
            return {
              ...res,
              ...connection
            };
          } catch (err) {
            console.warn("[MultiToolMod] Failed to start multi-host multiplexer, using direct sidecar:", err?.message || err);
            void broadcastState();
          }
        }
        return res;
      });

      // Minimal in-memory protocol patches for MultiShef server switching & remote HomeChat dir
      protocol.addChunkPatch({
        id: "index-multishef-server-bridge",
        match: /^\/assets\/index-[^/]+\.js$/,
        transform: (code) => {
          const { peers, sessionHosts } = config.get().sharing.multishef;
          const peerIds = new Set(peers.map((peer) => peer.id));
          const peersByUrl = new Map(peers.map((peer) => [peer.url, peer.id]));
          const bindings = Object.entries(sessionHosts).map(([sessionId, binding]) => [
            sessionId,
            peerIds.has(binding.peerId) ? binding.peerId : peersByUrl.get(binding.url) || binding.peerId
          ]);
          return transformIndexServerBridge(code, Object.fromEntries(bindings));
        }
      });

      protocol.addChunkPatch({
        id: "home-multishef-remote-dir",
        match: /^\/assets\/home-[^/]+\.js$/,
        transform: transformHomeRemoteDir
      });

      // Boot direct server if already enabled in saved config
      void syncServerState();

      // Probe configured remote peers immediately on startup (in parallel with local sidecar boot)
      // and keep checking periodically so unreachable peers' chats hide/reappear automatically.
      void probeAllPeers({ timeoutMs: PEER_BACKGROUND_PROBE_TIMEOUT_MS, forceBroadcast: true });
      peerPollTimer = setInterval(() => {
        const ms = config.get().sharing.multishef;
        if (!ms.enabled || !ms.peers?.length) return;
        void probeAllPeers({
          timeoutMs: PEER_BACKGROUND_PROBE_TIMEOUT_MS,
          forceBroadcast: false,
          retryOnlineFailure: true
        });
      }, PEER_POLL_INTERVAL_MS);
      peerPollTimer.unref?.();

      app.on("before-quit", () => {
        if (peerPollTimer) {
          clearInterval(peerPollTimer);
          peerPollTimer = null;
        }
        void multiplexer.stop();
        void stopDirectServer();
      });

      // IPC endpoints for Sharing settings tab and MultiShef new-chat picker
      ipc.handleMod("mod:sharing:get-state", () => buildStateSnapshot());

      ipc.handleMod("mod:inbox:archive-count", async (_event, peerIds) => {
        const sharing = config.get().sharing.multishef;
        const requested = new Set(Array.isArray(peerIds) ? peerIds : []);
        const peers = sharing.enabled ? sharing.peers.filter((peer) => requested.has(peer.id)) : [];
        const counts = [countLocalArchivedChats().catch(() => null)];
        for (const peer of peers) {
          counts.push(fetch(new URL(ARCHIVE_COUNT_PATH, peer.url), {
            headers: buildPeerAuthHeaders(peer.token),
            signal: AbortSignal.timeout(PEER_BACKGROUND_PROBE_TIMEOUT_MS),
            redirect: "error"
          }).then(async (response) => {
            if (!response.ok) return null;
            const { total } = await response.json();
            return Number.isSafeInteger(total) && total >= 0 ? total : null;
          }).catch(() => null));
        }
        const results = await Promise.all(counts);
        return {
          total: results.reduce((sum, count) => sum + (count ?? 0), 0),
          complete: results.every((count) => count !== null) && peers.length === requested.size
        };
      });

      ipc.handleMod("mod:sharing:refresh-endpoints", () => broadcastState({ forceEndpoints: true }));

      ipc.handleMod("mod:sharing:set-network-access", async (_event, patch) => {
        const nextPatch = {};
        if (typeof patch?.enabled === "boolean") nextPatch.enabled = patch.enabled;
        if (patch?.port !== undefined) nextPatch.port = patch.port;
        if (patch?.defaultEndpointId !== undefined) nextPatch.defaultEndpointId = patch.defaultEndpointId;
        if (typeof patch?.tailscaleServePort === "number") nextPatch.tailscaleServePort = patch.tailscaleServePort;

        const nextCfg = config.update({ sharing: { networkAccess: nextPatch } });
        ipc.broadcast("mod:config-changed", nextCfg);
        await syncServerState();
        return broadcastState({ forceEndpoints: true });
      });

      ipc.handleMod("mod:sharing:regenerate-token", async () => {
        const nextToken = crypto.randomBytes(24).toString("base64url");
        const nextCfg = config.update({ sharing: { networkAccess: { accessToken: nextToken } } });
        ipc.broadcast("mod:config-changed", nextCfg);
        return broadcastState();
      });

      ipc.handleMod("mod:sharing:tailscale-serve", async (_event, input) => {
        const enabled = Boolean(input?.enabled);
        const cfg = config.get().sharing.networkAccess;
        const servePort = Number.isInteger(input?.port) ? input.port : cfg.tailscaleServePort || 443;
        const localPort = boundPort || cfg.port;

        if (enabled && !cfg.enabled) {
          config.update({ sharing: { networkAccess: { enabled: true } } });
          await syncServerState();
        }

        if (enabled) {
          await discovery.enableTailscaleServe(boundPort || localPort, servePort);
        } else {
          await discovery.disableTailscaleServe(servePort, boundPort || localPort);
        }

        const nextCfg = config.update({
          sharing: {
            networkAccess: {
              tailscaleServeEnabled: enabled,
              tailscaleServePort: servePort
            }
          }
        });
        ipc.broadcast("mod:config-changed", nextCfg);
        return broadcastState({ forceEndpoints: true });
      });

      ipc.handleMod("mod:sharing:set-multishef", async (_event, patch) => {
        const nextPatch = {};
        if (typeof patch?.enabled === "boolean") nextPatch.enabled = patch.enabled;
        if (typeof patch?.defaultTargetId === "string") nextPatch.defaultTargetId = patch.defaultTargetId;
        const nextCfg = config.update({ sharing: { multishef: nextPatch } });
        ipc.broadcast("mod:config-changed", nextCfg);
        multiplexer.syncPeers();
        if (nextPatch.enabled === true && nextCfg.sharing.multishef.peers.length > 0) {
          void probeAllPeers({ timeoutMs: PEER_BACKGROUND_PROBE_TIMEOUT_MS, forceBroadcast: true });
        }
        return broadcastState();
      });

      ipc.handleMod("mod:sharing:probe-peer", async (_event, input) => {
        const result = await probePeerDirect({
          url: input?.url,
          token: input?.token,
          timeoutMs: input?.timeoutMs
        });
        if (input?.peerId) {
          peerHealth.set(input.peerId, result);
          void broadcastState();
        }
        return result;
      });

      ipc.handleMod("mod:sharing:probe-all-peers", async () => {
        return probeAllPeers({ timeoutMs: PEER_PROBE_TIMEOUT_MS, forceBroadcast: true });
      });

      ipc.handleMod("mod:sharing:add-peer", async (_event, input) => {
        const parsed = parseDirectConnectionInput(input?.url, input?.token);
        if (!parsed) {
          throw new Error("Укажите корректный адрес компьютера (например, http://192.168.1.50:4096)");
        }
        const probe = input?.skipProbe ? null : await probePeerDirect(parsed);
        if (probe && !probe.ok) {
          throw new Error(probe.error || "Не удалось подключиться к удалённому MultiTool");
        }

        const existing = config.get().sharing.multishef.peers;
        const id = `peer_${crypto.randomBytes(6).toString("hex")}`;
        const name =
          (typeof input?.name === "string" && input.name.trim()) ||
          probe?.deviceName ||
          parsed.url.replace(/^https?:\/\//i, "");

        const newPeer = {
          id,
          name: name.slice(0, 80),
          url: parsed.url,
          token: parsed.token,
          networkKind: parsed.networkKind,
          addedAt: Date.now()
        };

        const nextPeers = [...existing.filter((p) => p.url !== parsed.url), newPeer];
        if (probe) peerHealth.set(id, probe);

        const nextCfg = config.update({
          sharing: {
            multishef: {
              peers: nextPeers
            }
          }
        });
        ipc.broadcast("mod:config-changed", nextCfg);
        multiplexer.syncPeers();
        const state = await broadcastState();
        return { peer: newPeer, probe, state };
      });

      ipc.handleMod("mod:sharing:update-peer", async (_event, input) => {
        const peerId = typeof input?.id === "string" ? input.id : "";
        const existing = config.get().sharing.multishef.peers;
        const current = existing.find((p) => p.id === peerId);
        if (!current) throw new Error("Компьютер не найден");

        const parsed = parseDirectConnectionInput(input?.url ?? current.url, input?.token ?? current.token);
        if (!parsed) throw new Error("Некорректный адрес компьютера");

        const updated = {
          ...current,
          name: (typeof input?.name === "string" && input.name.trim() ? input.name.trim() : current.name).slice(0, 80),
          url: parsed.url,
          token: input?.token !== undefined ? parsed.token : current.token,
          networkKind: parsed.networkKind
        };

        const nextPeers = existing.map((p) => (p.id === peerId ? updated : p));
        const currentHosts = config.get().sharing.multishef.sessionHosts || {};
        let hostsChanged = false;
        const nextHosts = { ...currentHosts };
        for (const [sid, host] of Object.entries(nextHosts)) {
          if (host && (host.peerId === peerId || host.url === current.url)) {
            nextHosts[sid] = {
              ...host,
              peerId: updated.id,
              url: updated.url,
              name: updated.name
            };
            hostsChanged = true;
          }
        }
        const nextCfg = config.update({
          sharing: {
            multishef: {
              peers: nextPeers,
              ...(hostsChanged ? { sessionHosts: nextHosts } : {})
            }
          }
        });
        ipc.broadcast("mod:config-changed", nextCfg);
        multiplexer.syncPeers();

        const probe = await probePeerDirect({ url: updated.url, token: updated.token });
        peerHealth.set(peerId, probe);
        const state = await broadcastState();
        return { peer: updated, probe, state };
      });

      ipc.handleMod("mod:sharing:remove-peer", async (_event, peerId) => {
        const existing = config.get().sharing.multishef.peers;
        const nextPeers = existing.filter((p) => p.id !== peerId);
        peerHealth.delete(peerId);
        const nextCfg = config.update({ sharing: { multishef: { peers: nextPeers } } });
        ipc.broadcast("mod:config-changed", nextCfg);
        multiplexer.syncPeers();
        return broadcastState();
      });

      ipc.handleMod("mod:sharing:alloc-remote-chat-dir", async (_event, input) => {
        const urlRaw = typeof input?.url === "string" ? input.url : "";
        const token = typeof input?.token === "string" ? input.token : "";
        const peerId = typeof input?.peerId === "string" ? input.peerId : "";
        const peers = config.get().sharing.multishef.peers;
        const matched =
          (peerId && peers.find((p) => p.id === peerId)) ||
          peers.find((p) => p.url === urlRaw.replace(/\/+$/, ""));

        const targetUrl = (matched?.url || urlRaw).replace(/\/+$/, "");
        const targetToken = matched?.token || token;
        if (!targetUrl) return { ok: false, directory: null };

        const headers = {
          ...buildPeerAuthHeaders(targetToken),
          "Content-Type": "application/json"
        };

        const effectivePeerId = matched?.id || peerId || null;
        const wrapDir = (rawDir) => {
          const clean = rawDir.trim();
          return {
            ok: true,
            directory: effectivePeerId ? makeVirtualDir(effectivePeerId, clean) : clean,
            remoteDirectory: clean,
            peerId: effectivePeerId
          };
        };

        // 1) Try our direct HomeChat allocator endpoint on the remote MultiTool
        try {
          const res = await fetch(`${targetUrl}/api/v1/multitool/home-chat-dir`, {
            method: "POST",
            headers,
            body: "{}",
            signal: AbortSignal.timeout(PEER_PROBE_TIMEOUT_MS)
          });
          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            if (typeof data?.directory === "string" && data.directory.trim()) {
              return wrapDir(data.directory);
            }
          }
        } catch {
        }

        // 2) Fallback: ask remote OpenCode server for its current project/path
        try {
          const res = await fetch(`${targetUrl}/path`, {
            method: "GET",
            headers,
            signal: AbortSignal.timeout(PEER_PROBE_TIMEOUT_MS)
          });
          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            const dir = data?.directory || data?.worktree || data?.home;
            if (typeof dir === "string" && dir.trim()) {
              return wrapDir(dir);
            }
          }
        } catch {
        }

        return { ok: false, directory: null };
      });

      ipc.handleMod("mod:sharing:bind-session", async (_event, input) => {
        const sessionId = typeof input?.sessionId === "string" ? input.sessionId.trim() : "";
        const parsed = parseDirectConnectionInput(input?.url);
        if (!sessionId || !parsed) return { ok: false };

        const ms = config.get().sharing.multishef;
        const matchedPeer =
          (input?.peerId && ms.peers.find((p) => p.id === input.peerId)) ||
          ms.peers.find((p) => p.url === parsed.url);

        const nextHosts = {
          ...(ms.sessionHosts || {}),
          [sessionId]: {
            peerId: matchedPeer?.id || (typeof input?.peerId === "string" ? input.peerId : null),
            url: matchedPeer?.url || parsed.url,
            name:
              matchedPeer?.name ||
              (typeof input?.name === "string" && input.name.trim()) ||
              parsed.url.replace(/^https?:\/\//i, ""),
            directory: typeof input?.directory === "string" && input.directory.trim() ? input.directory.trim() : null,
            boundAt: Date.now()
          }
        };

        const nextCfg = config.update({ sharing: { multishef: { sessionHosts: nextHosts } } });
        ipc.broadcast("mod:config-changed", nextCfg);
        const state = await broadcastState();
        return { ok: true, state };
      });

      ipc.handleMod("mod:sharing:unbind-session", async (_event, sessionIdRaw) => {
        const sessionId = typeof sessionIdRaw === "string" ? sessionIdRaw.trim() : "";
        if (!sessionId) return { ok: false };
        const currentHosts = { ...(config.get().sharing.multishef.sessionHosts || {}) };
        if (!(sessionId in currentHosts)) return { ok: true };
        delete currentHosts[sessionId];
        const nextCfg = config.update({ sharing: { multishef: { sessionHosts: currentHosts } } });
        ipc.broadcast("mod:config-changed", nextCfg);
        const state = await broadcastState();
        return { ok: true, state };
      });
    }
  };
}
