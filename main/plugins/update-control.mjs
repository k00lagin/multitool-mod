import path from "node:path";
import { createRequire } from "node:module";
import { app, shell } from "electron";

const FEED_BASE_TEMPLATE = "https://obs.ru-moscow-1.hc.sbercloud.ru/d-ssdev-crowd/function_descriptions/gigatool-electron";
const RELEASE_NOTES_URL = "https://multitool.works/release-notes.json";
const STARTUP_CHECK_DELAY_MS = 7_000;
const PERIODIC_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1_000;

function feedBaseUrl(channel) {
  const safeChannel = channel === "greenfield" ? "greenfield" : "prod";
  return `${FEED_BASE_TEMPLATE}/${safeChannel}`;
}

function downloadPageUrl(channel) {
  return channel === "greenfield" ? "https://multitool.works/greenfield/" : "https://multitool.works";
}

function stripLeadingV(v) {
  const s = String(v ?? "").trim();
  return s.startsWith("v") || s.startsWith("V") ? s.slice(1) : s;
}

export function compareVersions(a, b) {
  const pa = stripLeadingV(a).split(/[.-]/);
  const pb = stripLeadingV(b).split(/[.-]/);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const sa = pa[i] ?? "0";
    const sb = pb[i] ?? "0";
    const na = /^\d+$/.test(sa) ? Number(sa) : NaN;
    const nb = /^\d+$/.test(sb) ? Number(sb) : NaN;
    if (!Number.isNaN(na) && !Number.isNaN(nb)) {
      if (na !== nb) return na > nb ? 1 : -1;
    } else if (sa !== sb) {
      return sa > sb ? 1 : -1;
    }
  }
  return 0;
}

function unquoteYaml(val) {
  const s = val.trim();
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    return s.slice(1, -1);
  }
  return s;
}

/**
 * Zero-dependency parser for electron-builder's latest.yml manifest.
 * Extracts version, releaseDate, minSupportedVersion, stagingPercentage,
 * installer path/size, and optional single/multi-line releaseNotes.
 */
export function parseLatestYml(text) {
  const lines = String(text ?? "").replace(/\r\n/g, "\n").split("\n");
  const out = {
    version: null,
    releaseDate: null,
    minSupportedVersion: null,
    stagingPercentage: null,
    path: null,
    size: null,
    releaseNotes: null
  };

  let inFiles = false;
  let inReleaseNotes = false;
  let releaseNotesIndent = 0;
  const releaseNotesLines = [];

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (inReleaseNotes) {
      if (trimmed.length === 0) {
        releaseNotesLines.push("");
        continue;
      }
      const indent = rawLine.length - rawLine.trimStart().length;
      if (releaseNotesIndent === 0 && indent > 0) {
        releaseNotesIndent = indent;
      }
      if (indent > 0 && indent >= releaseNotesIndent) {
        releaseNotesLines.push(rawLine.slice(releaseNotesIndent));
        continue;
      }
      inReleaseNotes = false;
      out.releaseNotes = releaseNotesLines.join("\n").trim() || null;
    }

    if (!trimmed || trimmed.startsWith("#")) continue;

    if (inFiles) {
      if (/^\s+/.test(rawLine)) {
        const urlMatch = /^\s*-?\s*url:\s*(.+)$/.exec(rawLine);
        if (urlMatch && !out.path) out.path = unquoteYaml(urlMatch[1]);
        const sizeMatch = /^\s*size:\s*(\d+)\s*$/.exec(rawLine);
        if (sizeMatch && out.size === null) out.size = Number(sizeMatch[1]);
        continue;
      }
      inFiles = false;
    }

    const kv = /^([A-Za-z0-9_.-]+):\s*(.*)$/.exec(rawLine);
    if (!kv) continue;
    const [, key, rest] = kv;

    if (key === "files") {
      inFiles = true;
      continue;
    }
    if (key === "releaseNotes") {
      const val = rest.trim();
      if (val === "|" || val === "|-" || val === ">" || val === ">-") {
        inReleaseNotes = true;
        releaseNotesIndent = 0;
      } else if (val) {
        out.releaseNotes = unquoteYaml(val);
      }
      continue;
    }
    if (key === "version") out.version = unquoteYaml(rest);
    else if (key === "releaseDate") out.releaseDate = unquoteYaml(rest);
    else if (key === "minSupportedVersion") out.minSupportedVersion = unquoteYaml(rest) || null;
    else if (key === "stagingPercentage") {
      const n = Number(unquoteYaml(rest));
      if (Number.isFinite(n)) out.stagingPercentage = n;
    } else if (key === "path" && !out.path) {
      out.path = unquoteYaml(rest);
    }
  }

  if (inReleaseNotes && releaseNotesLines.length > 0) {
    out.releaseNotes = releaseNotesLines.join("\n").trim() || null;
  }

  return out;
}

function extractReleaseNotesForUpdate(doc, currentVersion, latestVersion) {
  const releases = Array.isArray(doc?.releases) ? doc.releases : [];
  if (releases.length === 0) return { entries: [], matchedExact: false };

  const normalizeEntry = (r) => {
    const items = [];
    for (const block of Array.isArray(r.highlights) ? r.highlights : []) {
      if (block?.helpOnly) continue;
      for (const item of Array.isArray(block?.items) ? block.items : []) {
        if (!item?.title) continue;
        items.push({
          title: String(item.title),
          description: typeof item.description === "string" ? item.description : null
        });
      }
    }
    return {
      tag: String(r.tag || ""),
      version: stripLeadingV(r.tag || ""),
      title: String(r.title || r.tag || ""),
      date: typeof r.date === "string" ? r.date : null,
      items
    };
  };

  const normalized = releases.map(normalizeEntry).filter((r) => r.version && r.items.length > 0);
  const newer = normalized.filter(
    (r) =>
      compareVersions(r.version, currentVersion) > 0 &&
      (!latestVersion || compareVersions(r.version, latestVersion) <= 0)
  );
  const matchedExact = Boolean(
    latestVersion && normalized.some((r) => compareVersions(r.version, latestVersion) === 0)
  );

  if (newer.length > 0) {
    return { entries: newer.slice(0, 5), matchedExact };
  }
  // Fallback: include the latest published release note entry so the user can see recent changelog context
  return { entries: normalized.slice(0, 1), matchedExact: false };
}

export function createUpdateControlPlugin() {
  return {
    id: "update-control",
    name: "Update Control & Changelog",
    version: "0.1.0",
    description:
      "Blocks stock automatic & forced updates, displays non-invasive update/changelog alerts, and enables manual updates from Mod settings.",

    setup({ asarPath, config, ipc }) {
      let autoUpdaterRef = null;
      let origCheckForUpdates = null;
      let origDownloadUpdate = null;
      let origQuitAndInstall = null;
      let manualUpdateInProgress = false;
      let checkInFlight = null;

      const state = {
        currentVersion: app.getVersion() || "0.0.0",
        channel: config.get().updates.channel,
        checking: false,
        checkedAt: null,
        error: null,
        latest: null,
        hasUpdate: false,
        isForced: false,
        minSupportedVersion: null,
        changelog: {
          manifestNotes: null,
          entries: [],
          matchedExact: false
        },
        blockedAutoChecks: 0,
        updaterPatched: false,
        installState: {
          phase: "idle", // idle | checking | downloading | installing | error
          percent: 0,
          transferred: 0,
          total: 0,
          bytesPerSecond: 0,
          error: null
        }
      };

      function isBlockingStockUpdates() {
        return config.get().updates.blockAutoUpdates === true && !manualUpdateInProgress;
      }

      function getSnapshot() {
        const u = config.get().updates;
        const latestVer = state.latest?.version || null;
        const ignored = Boolean(latestVer && u.ignoredVersions.includes(latestVer));
        return {
          ...state,
          currentVersion: app.getVersion() || state.currentVersion,
          channel: u.channel,
          ignored,
          ignoredVersions: [...u.ignoredVersions],
          installState: { ...state.installState },
          changelog: {
            manifestNotes: state.changelog.manifestNotes,
            entries: state.changelog.entries,
            matchedExact: state.changelog.matchedExact
          }
        };
      }

      function broadcastState() {
        ipc.broadcast("mod:update-state", getSnapshot());
      }

      // 1) Patch the singleton electron-updater BEFORE _app.asar imports it.
      //    This intercepts runStartupUpdateCheck AND runForcedUpdate cleanly (zero app.exit(1)!).
      try {
        const asarRequire = createRequire(path.join(asarPath, "package.json"));
        const updaterPkg = asarRequire("electron-updater");
        const autoUpdater = updaterPkg?.autoUpdater;
        if (autoUpdater && typeof autoUpdater.checkForUpdates === "function") {
          autoUpdaterRef = autoUpdater;
          origCheckForUpdates = autoUpdater.checkForUpdates.bind(autoUpdater);
          origDownloadUpdate = autoUpdater.downloadUpdate.bind(autoUpdater);
          origQuitAndInstall = autoUpdater.quitAndInstall.bind(autoUpdater);

          autoUpdater.checkForUpdates = async function modWrappedCheckForUpdates(...args) {
            if (isBlockingStockUpdates()) {
              state.blockedAutoChecks += 1;
              console.log("[MultiToolMod] Blocked stock autoUpdater.checkForUpdates()");
              broadcastState();
              return null;
            }
            return origCheckForUpdates(...args);
          };

          autoUpdater.downloadUpdate = async function modWrappedDownloadUpdate(...args) {
            if (isBlockingStockUpdates()) {
              console.log("[MultiToolMod] Blocked stock autoUpdater.downloadUpdate()");
              return [];
            }
            return origDownloadUpdate(...args);
          };

          autoUpdater.quitAndInstall = function modWrappedQuitAndInstall(...args) {
            if (isBlockingStockUpdates()) {
              console.log("[MultiToolMod] Blocked stock autoUpdater.quitAndInstall()");
              return;
            }
            return origQuitAndInstall(...args);
          };

          autoUpdater.on("download-progress", (progress) => {
            if (!manualUpdateInProgress) return;
            state.installState = {
              phase: "downloading",
              percent: Math.max(0, Math.min(100, Number(progress?.percent) || 0)),
              transferred: Number(progress?.transferred) || 0,
              total: Number(progress?.total) || 0,
              bytesPerSecond: Number(progress?.bytesPerSecond) || 0,
              error: null
            };
            broadcastState();
          });

          autoUpdater.on("update-downloaded", () => {
            if (!manualUpdateInProgress) return;
            state.installState = {
              ...state.installState,
              phase: "installing",
              percent: 100,
              error: null
            };
            broadcastState();
          });

          state.updaterPatched = true;
          console.log("[MultiToolMod] Hooked electron-updater singleton (auto & forced updates controlled)");
        }
      } catch (err) {
        console.warn("[MultiToolMod] Could not pre-hook electron-updater:", err?.message || err);
      }

      // 2) Intercept stock IPC handlers so hourly renderer polling never triggers stock toasts/downloads
      ipc.interceptHandle("check-update", () => {
        if (!isBlockingStockUpdates()) return null;
        state.blockedAutoChecks += 1;
        broadcastState();
        return { block: true, value: { updateAvailable: false } };
      });

      ipc.interceptHandle("run-updater", () => {
        if (!isBlockingStockUpdates()) return null;
        return { block: true, value: null };
      });

      ipc.interceptHandle("install-update", () => {
        if (!isBlockingStockUpdates()) return null;
        return { block: true, value: null };
      });

      // 3) Lightweight read-only update & changelog checker
      async function checkNow() {
        if (checkInFlight) return checkInFlight;

        const run = (async () => {
          const currentVersion = app.getVersion() || state.currentVersion;
          const channel = config.get().updates.channel;
          const feedBase = feedBaseUrl(channel);
          state.currentVersion = currentVersion;
          state.channel = channel;
          state.checking = true;
          state.error = null;
          broadcastState();

          try {
            let parsed;
            if (process.env.MULTITOOL_MOD_TEST_UPDATE_JSON) {
              parsed = JSON.parse(process.env.MULTITOOL_MOD_TEST_UPDATE_JSON);
            } else {
              const ymlRes = await fetch(`${feedBase}/latest.yml`, {
                cache: "no-store",
                signal: AbortSignal.timeout(10_000)
              });
              if (!ymlRes.ok) {
                throw new Error(`HTTP ${ymlRes.status} при чтении latest.yml`);
              }
              parsed = parseLatestYml(await ymlRes.text());
            }

            if (!parsed?.version) {
              throw new Error("Не удалось прочитать версию из latest.yml");
            }

            const hasUpdate = compareVersions(parsed.version, currentVersion) > 0;
            const minSupported = parsed.minSupportedVersion || null;
            const isForced = Boolean(minSupported && compareVersions(currentVersion, minSupported) < 0);
            const directDownloadUrl = parsed.path ? `${feedBase}/${parsed.path}` : downloadPageUrl(channel);

            state.latest = {
              version: parsed.version,
              releaseDate: parsed.releaseDate || null,
              size: parsed.size ?? null,
              path: parsed.path || null,
              stagingPercentage: parsed.stagingPercentage ?? null,
              directDownloadUrl,
              downloadPageUrl: downloadPageUrl(channel)
            };
            state.hasUpdate = hasUpdate;
            state.isForced = isForced;
            state.minSupportedVersion = minSupported;
            state.checkedAt = Date.now();

            // Fetch remote release notes (best-effort; never fails the update check)
            let releaseEntries = [];
            let matchedExact = false;
            try {
              const rnRes = await fetch(RELEASE_NOTES_URL, {
                cache: "no-store",
                signal: AbortSignal.timeout(8_000)
              });
              if (rnRes.ok) {
                const rnDoc = await rnRes.json();
                const extracted = extractReleaseNotesForUpdate(rnDoc, currentVersion, parsed.version);
                releaseEntries = extracted.entries;
                matchedExact = extracted.matchedExact;
              }
            } catch {
            }

            state.changelog = {
              manifestNotes: parsed.releaseNotes || null,
              entries: releaseEntries,
              matchedExact
            };
          } catch (err) {
            state.error = err instanceof Error ? err.message : String(err);
            state.checkedAt = Date.now();
          } finally {
            state.checking = false;
            checkInFlight = null;
            broadcastState();
          }

          return getSnapshot();
        })();

        checkInFlight = run;
        return run;
      }

      // 4) User-triggered manual install from Mod settings tab
      async function runManualInstall() {
        if (manualUpdateInProgress) return getSnapshot();

        if (!autoUpdaterRef || !origCheckForUpdates || !origDownloadUpdate || !origQuitAndInstall) {
          const fallbackUrl = state.latest?.directDownloadUrl || downloadPageUrl(config.get().updates.channel);
          await shell.openExternal(fallbackUrl);
          return getSnapshot();
        }

        manualUpdateInProgress = true;
        const channel = config.get().updates.channel;
        state.installState = {
          phase: "checking",
          percent: 0,
          transferred: 0,
          total: 0,
          bytesPerSecond: 0,
          error: null
        };
        broadcastState();

        try {
          autoUpdaterRef.setFeedURL({
            provider: "generic",
            url: feedBaseUrl(channel),
            channel: "latest"
          });
          const checkResult = await origCheckForUpdates();
          const remoteVer = checkResult?.updateInfo?.version;
          if (!remoteVer || compareVersions(remoteVer, app.getVersion()) <= 0) {
            state.installState = {
              phase: "idle",
              percent: 0,
              transferred: 0,
              total: 0,
              bytesPerSecond: 0,
              error: null
            };
            manualUpdateInProgress = false;
            broadcastState();
            return getSnapshot();
          }

          state.installState = {
            phase: "downloading",
            percent: 0,
            transferred: 0,
            total: state.latest?.size || 0,
            bytesPerSecond: 0,
            error: null
          };
          broadcastState();

          await origDownloadUpdate();

          state.installState = {
            ...state.installState,
            phase: "installing",
            percent: 100
          };
          broadcastState();

          // Launch NSIS installer cleanly
          setTimeout(() => {
            try {
              origQuitAndInstall(false, true);
            } catch (err) {
              manualUpdateInProgress = false;
              state.installState = {
                ...state.installState,
                phase: "error",
                error: err instanceof Error ? err.message : String(err)
              };
              broadcastState();
            }
          }, 300);
        } catch (err) {
          manualUpdateInProgress = false;
          state.installState = {
            ...state.installState,
            phase: "error",
            error: err instanceof Error ? err.message : String(err)
          };
          broadcastState();
        }

        return getSnapshot();
      }

      // Schedule non-invasive startup & periodic checks once Electron is ready
      app.whenReady().then(() => {
        state.currentVersion = app.getVersion() || state.currentVersion;
        if (config.get().updates.checkOnStartup) {
          const startupTimer = setTimeout(() => {
            void checkNow();
          }, STARTUP_CHECK_DELAY_MS);
          if (typeof startupTimer.unref === "function") startupTimer.unref();
        }

        const periodicTimer = setInterval(() => {
          if (config.get().updates.checkOnStartup) {
            void checkNow();
          }
        }, PERIODIC_CHECK_INTERVAL_MS);
        if (typeof periodicTimer.unref === "function") periodicTimer.unref();
      });

      config.onChange((next, prev) => {
        if (next.updates.channel !== prev.updates.channel) {
          void checkNow();
        } else {
          broadcastState();
        }
      });

      // Mod IPC endpoints
      ipc.handleMod("mod:updates:get-state", () => getSnapshot());
      ipc.handleMod("mod:updates:check", () => checkNow());
      ipc.handleMod("mod:updates:install", () => runManualInstall());

      ipc.handleMod("mod:updates:ignore", (_event, version) => {
        const target = String(version || state.latest?.version || "").trim();
        if (!target) return getSnapshot();
        const current = config.get().updates.ignoredVersions;
        if (!current.includes(target)) {
          config.update({ updates: { ignoredVersions: [...current, target] } });
        }
        return getSnapshot();
      });

      ipc.handleMod("mod:updates:unignore", (_event, version) => {
        const current = config.get().updates.ignoredVersions;
        const next = version ? current.filter((v) => v !== version) : [];
        config.update({ updates: { ignoredVersions: next } });
        return getSnapshot();
      });

      ipc.handleMod("mod:updates:open-download", async (_event, kind) => {
        const channel = config.get().updates.channel;
        const url =
          kind === "installer" && state.latest?.directDownloadUrl
            ? state.latest.directDownloadUrl
            : downloadPageUrl(channel);
        await shell.openExternal(url);
        return { opened: url };
      });
    }
  };
}
