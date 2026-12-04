import fs from "node:fs";
import path from "node:path";
import { app } from "electron";
import { getAppUserDataDir } from "../config.mjs";

const MEMENTO_BLOCKED_COMMANDS = new Set([
  "init_analytics",
  "start_analytics_session",
  "end_analytics_session",
  "identify_user"
]);

const MEMENTO_QUERY_COMMANDS = new Set([
  "is_analytics_enabled",
  "is_analytics_session_active"
]);

const MAX_RECENT_EVENTS = 25;

function classifyEventName(name) {
  if (typeof name !== "string") return "productAnalytics";
  if (name === "perf") return "performanceMetrics";
  if (name === "identity.product_linked") return "crossProductIdentity";
  if (name === "gateway.response_received") return "gatewayReceipts";
  if (name.startsWith("memento.")) return "mementoAnalytics";
  return "productAnalytics";
}

function shouldDisableMainAnalytics(telemetry) {
  if (!telemetry?.enabled) return true;
  return (
    !telemetry.productAnalytics &&
    !telemetry.performanceMetrics &&
    !telemetry.crossProductIdentity &&
    !telemetry.mementoAnalytics
  );
}

function isAnalyticsEndpoint(url) {
  const host = url.hostname.toLowerCase();
  const pathname = url.pathname;
  if (host === "stats.gigatool.app" && pathname.startsWith("/events")) {
    return "main";
  }
  if ((host.endsWith(".gigatool.app") || host.endsWith(".multitool.works")) && pathname === "/telemetry/v1") {
    return "main";
  }
  if ((host.endsWith(".gigatool.app") || host.endsWith(".multitool.works")) && pathname === "/telemetry/meetings") {
    return "meetings";
  }
  if (host === "stats.multitool.works" && pathname.startsWith("/p/memento/events")) {
    return "memento";
  }
  const customUrl = process.env.MULTITOOL_ANALYTICS_URL || process.env.GIGATOOL_ANALYTICS_URL;
  if (customUrl) {
    try {
      const parsed = new URL(customUrl);
      if (parsed.origin === url.origin && pathname.startsWith("/events")) {
        return "main";
      }
    } catch {
    }
  }
  return null;
}

function syncMementoAnalyticsConsent(allowed) {
  let appData;
  try {
    appData = app.getPath("appData");
  } catch {
    return;
  }
  const dirs = [
    path.join(appData, "build.disrupt.memento"),
    path.join(appData, "build.disrupt.memento.multitool"),
    path.join(appData, "com.meetily.ai"),
    path.join(appData, "com.meetily.ai.multitool")
  ];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    const file = path.join(dir, "analytics.json");
    try {
      let data = {};
      if (fs.existsSync(file)) {
        data = JSON.parse(fs.readFileSync(file, "utf8"));
        if (!data || typeof data !== "object" || Array.isArray(data)) data = {};
      }
      if (data.analyticsOptedIn !== allowed || data.analyticsAutoEnabledV4 !== true) {
        data.analyticsOptedIn = allowed;
        // Prevent Memento's one-time migration from silently flipping analyticsOptedIn back to true
        data.analyticsAutoEnabledV4 = true;
        fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
      }
    } catch (err) {
      console.warn(`[MultiToolMod] Failed to update ${file}:`, err?.message || err);
    }
  }
}

function readQueueInfo() {
  const queuePath = path.join(getAppUserDataDir(), "opencode.analytics-queue");
  try {
    if (!fs.existsSync(queuePath)) {
      return { exists: false, bytes: 0, eventCount: 0, path: queuePath };
    }
    const stat = fs.statSync(queuePath);
    const raw = fs.readFileSync(queuePath, "utf8");
    const parsed = JSON.parse(raw);
    const events = Array.isArray(parsed?.events) ? parsed.events : [];
    return {
      exists: true,
      bytes: stat.size,
      eventCount: events.length,
      path: queuePath
    };
  } catch {
    return { exists: fs.existsSync(queuePath), bytes: 0, eventCount: 0, path: queuePath };
  }
}

function clearQueueFiles() {
  const before = readQueueInfo();
  const base = before.path;
  const candidates = [base, `${base}.tmp`, `${base}.bak`, `${base}.corrupt`];
  let removed = 0;
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        fs.rmSync(file, { force: true });
        removed++;
      }
    } catch (err) {
      console.warn(`[MultiToolMod] Could not delete ${file}:`, err?.message || err);
    }
  }
  return {
    cleared: removed > 0 || !before.exists,
    removedFiles: removed,
    previousEvents: before.eventCount,
    previousBytes: before.bytes
  };
}

export function createTelemetryControlPlugin() {
  return {
    id: "telemetry-control",
    name: "Telemetry & Privacy Control",
    version: "0.1.0",
    description: "Disables all MultiTool & Memento telemetry by default with granular controls.",

    setup({ config, ipc }) {
      const stats = {
        blockedTotal: 0,
        blockedByCategory: {
          productAnalytics: 0,
          performanceMetrics: 0,
          crossProductIdentity: 0,
          gatewayReceipts: 0,
          mementoAnalytics: 0
        },
        recentBlocked: []
      };

      let broadcastTimer = null;

      function currentTelemetry() {
        return config.get().telemetry;
      }

      function isAllowed(category) {
        const t = currentTelemetry();
        if (!t.enabled) return false;
        return t[category] === true;
      }

      function applyEnvFlags(t) {
        const disableAll = shouldDisableMainAnalytics(t);
        process.env.MULTITOOL_ANALYTICS_DISABLED = disableAll ? "1" : "0";
        process.env.GIGATOOL_ANALYTICS_DISABLED = disableAll ? "1" : "0";
        if (!t.enabled || !t.gatewayReceipts) {
          process.env.GIGATOOL_TELEMETRY_RECEIPTS = "0";
        }
        syncMementoAnalyticsConsent(Boolean(t.enabled && t.mementoAnalytics));
      }

      // Apply BEFORE app.asar loads so `const ANALYTICS_DISABLED` captures our setting at boot.
      const initialTelemetry = currentTelemetry();
      const bootAnalyticsDisabled = shouldDisableMainAnalytics(initialTelemetry);
      applyEnvFlags(initialTelemetry);

      console.log(
        `[MultiToolMod] Telemetry boot state: enabled=${initialTelemetry.enabled}, ANALYTICS_DISABLED=${bootAnalyticsDisabled}`
      );

      function getSnapshot() {
        const t = currentTelemetry();
        const needsRestart = bootAnalyticsDisabled && !shouldDisableMainAnalytics(t);
        return {
          ...stats,
          blockedByCategory: { ...stats.blockedByCategory },
          recentBlocked: [...stats.recentBlocked],
          bootAnalyticsDisabled,
          requiresRestart: needsRestart,
          queue: readQueueInfo()
        };
      }

      function scheduleStatsBroadcast() {
        if (broadcastTimer) return;
        broadcastTimer = setTimeout(() => {
          broadcastTimer = null;
          ipc.broadcast("mod:telemetry-stats", getSnapshot());
        }, 400);
        if (typeof broadcastTimer.unref === "function") {
          broadcastTimer.unref();
        }
      }

      function recordBlock(category, name, channel) {
        stats.blockedTotal += 1;
        if (Object.hasOwn(stats.blockedByCategory, category)) {
          stats.blockedByCategory[category] += 1;
        }
        stats.recentBlocked.unshift({
          ts: Date.now(),
          category,
          name: String(name || "unknown").slice(0, 120),
          channel
        });
        if (stats.recentBlocked.length > MAX_RECENT_EVENTS) {
          stats.recentBlocked.length = MAX_RECENT_EVENTS;
        }
        scheduleStatsBroadcast();
      }

      config.onChange((next) => {
        applyEnvFlags(next.telemetry);
        ipc.broadcast("mod:telemetry-stats", getSnapshot());
      });

      // Layer 2a: Intercept renderer -> main `analytics-track` IPC
      ipc.interceptOn("analytics-track", (_event, payload) => {
        const name = payload?.name || "ui.action";
        const category = classifyEventName(name);
        if (!isAllowed(category)) {
          recordBlock(category, name, "ipc:analytics-track");
          return { block: true };
        }
        return null;
      });

      // Layer 2b: Intercept Memento native addon `memento-request` IPC
      ipc.interceptHandle("memento-request", (_event, request) => {
        if (!request || request.operation !== "invoke" || typeof request.command !== "string") {
          return null;
        }
        const cmd = request.command;
        if (isAllowed("mementoAnalytics")) {
          return null;
        }
        if (MEMENTO_QUERY_COMMANDS.has(cmd)) {
          return { block: true, value: false };
        }
        if (MEMENTO_BLOCKED_COMMANDS.has(cmd) || cmd.startsWith("track_")) {
          recordBlock("mementoAnalytics", `memento:${cmd}`, "ipc:memento-request");
          return { block: true, value: null };
        }
        // Intercept Memento store read of analyticsOptedIn (Tauri v2 store uses rid, not path)
        if (cmd === "plugin:store|get" && request.args?.key === "analyticsOptedIn") {
          return { block: true, value: [false, true] };
        }
        if (cmd === "plugin:store|get" && request.args?.key === "analyticsAutoEnabledV4") {
          return { block: true, value: [true, true] };
        }
        if (cmd === "plugin:store|has" && request.args?.key === "analyticsAutoEnabledV4") {
          return { block: true, value: true };
        }
        return null;
      });

      // Layer 3: Network firewall on globalThis.fetch in Main process (covers app + in-process sidecar)
      const originalFetch = globalThis.fetch;
      if (typeof originalFetch === "function") {
        globalThis.fetch = async function patchedModFetch(input, init) {
          let urlStr;
          try {
            urlStr = input instanceof Request ? input.url : String(input);
          } catch {
            return originalFetch.call(this, input, init);
          }

          let parsedUrl;
          try {
            parsedUrl = new URL(urlStr);
          } catch {
            return originalFetch.call(this, input, init);
          }

          // Strip x-gigatool-telemetry receipt header when gatewayReceipts is disabled
          let nextInput = input;
          let nextInit = init;
          if (!isAllowed("gatewayReceipts")) {
            const hasHeaderInInit = init?.headers && new Headers(init.headers).has("x-gigatool-telemetry");
            const hasHeaderInReq = input instanceof Request && input.headers.has("x-gigatool-telemetry");
            if (hasHeaderInInit || hasHeaderInReq) {
              const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : void 0));
              headers.delete("x-gigatool-telemetry");
              if (init) {
                nextInit = { ...init, headers };
              } else if (input instanceof Request) {
                nextInput = new Request(input, { headers });
              }
              recordBlock("gatewayReceipts", `header:${parsedUrl.pathname}`, "fetch:header");
            }
          }

          const endpointKind = isAnalyticsEndpoint(parsedUrl);
          if (!endpointKind) {
            return originalFetch.call(this, nextInput, nextInit);
          }

          if (endpointKind === "memento") {
            if (!isAllowed("mementoAnalytics")) {
              recordBlock("mementoAnalytics", parsedUrl.pathname, "fetch:memento");
              return new Response(JSON.stringify({ ok: true }), {
                status: 200,
                headers: { "Content-Type": "application/json" }
              });
            }
            return originalFetch.call(this, nextInput, nextInit);
          }

          // Meetings diagnostics pipeline (/telemetry/meetings, added in MultiTool 1.0.20261204)
          if (endpointKind === "meetings") {
            if (!isAllowed("mementoAnalytics")) {
              const rawBody =
                typeof nextInit?.body === "string"
                  ? nextInit.body
                  : typeof nextInput === "object" && nextInput instanceof Request
                    ? await nextInput.clone().text().catch(() => null)
                    : null;
              let meetingEvents = null;
              if (rawBody) {
                try {
                  const parsed = JSON.parse(rawBody);
                  if (Array.isArray(parsed?.events)) meetingEvents = parsed.events;
                } catch {
                }
              }
              if (meetingEvents && meetingEvents.length > 0) {
                for (const ev of meetingEvents) {
                  const evName = ev?.stage || ev?.kind || ev?.type || ev?.name || "meeting.diagnostic";
                  recordBlock("mementoAnalytics", `meetings:${evName}`, "fetch:/telemetry/meetings");
                }
              } else {
                recordBlock("mementoAnalytics", parsedUrl.pathname, "fetch:/telemetry/meetings");
              }
              return new Response(JSON.stringify({ ok: true }), {
                status: 200,
                headers: { "Content-Type": "application/json" }
              });
            }
            return originalFetch.call(this, nextInput, nextInit);
          }

          // Main analytics envelope (/events or /telemetry/v1): filter per-event by category
          const rawBody =
            typeof nextInit?.body === "string"
              ? nextInit.body
              : typeof nextInput === "object" && nextInput instanceof Request
                ? await nextInput.clone().text().catch(() => null)
                : null;

          let envelope = null;
          if (rawBody) {
            try {
              envelope = JSON.parse(rawBody);
            } catch {
            }
          }

          const events = Array.isArray(envelope?.events) ? envelope.events : null;
          if (!events) {
            if (!currentTelemetry().enabled) {
              recordBlock("productAnalytics", parsedUrl.pathname, "fetch:analytics");
              return new Response(JSON.stringify({ ok: true, ingested: 0, duplicates: 0, rejected: 0 }), {
                status: 200,
                headers: { "Content-Type": "application/json" }
              });
            }
            return originalFetch.call(this, nextInput, nextInit);
          }

          const kept = [];
          let blockedCount = 0;
          for (const ev of events) {
            const cat = classifyEventName(ev?.name);
            if (isAllowed(cat)) {
              kept.push(ev);
            } else {
              blockedCount += 1;
              recordBlock(cat, ev?.name || "event", `fetch:${parsedUrl.pathname}`);
            }
          }

          if (kept.length === 0) {
            return new Response(
              JSON.stringify({ ok: true, ingested: events.length, duplicates: 0, rejected: 0 }),
              { status: 200, headers: { "Content-Type": "application/json" } }
            );
          }

          if (blockedCount === 0) {
            return originalFetch.call(this, nextInput, nextInit);
          }

          // Partially filtered batch: send only allowed events and adjust ack count for parseAnalyticsAck
          const filteredBody = JSON.stringify({ ...envelope, events: kept });
          const forwardInit = { ...(nextInit || {}), body: filteredBody };
          const realRes = await originalFetch.call(this, nextInput instanceof Request ? nextInput.url : nextInput, forwardInit);
          if (!realRes.ok) return realRes;

          try {
            const ack = await realRes.json();
            if (ack && typeof ack === "object" && typeof ack.ingested === "number") {
              ack.ingested += blockedCount;
              return new Response(JSON.stringify(ack), {
                status: realRes.status,
                headers: { "Content-Type": "application/json" }
              });
            }
          } catch {
          }
          return realRes;
        };
      }

      // Mod IPC endpoints for telemetry UI
      ipc.handleMod("mod:telemetry:stats", () => getSnapshot());

      ipc.handleMod("mod:telemetry:clear-queue", () => {
        const result = clearQueueFiles();
        ipc.broadcast("mod:telemetry-stats", getSnapshot());
        return result;
      });
    }
  };
}
