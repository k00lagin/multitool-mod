import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { execFile } from "node:child_process";

const CLI_TIMEOUT_MS = 3500;
const STATUS_CACHE_TTL_MS = 15000;

// Matches t3code's DesktopServerExposure virtual/host-only interface filter + NetBird wt*
const HOST_ONLY_INTERFACE_RE =
  /^(bridge\d|utun|ipsec|ppp|tun|tap|wg|wt\d*|docker|br-|veth|virbr|vmnet|vboxnet|VirtualBox|VMware|tailscale|ZeroTier|NordLynx|ProtonVPN)/i;
const WINDOWS_VIRTUAL_IFACE_RE = /(vEthernet|WSL|Hyper-V|Loopback|VirtualBox|VMware|Tailscale|NetBird|WireGuard)/i;
const WINDOWS_HOST_ADAPTER_MAC_RE = /^00:15:5d:/i;
const TAILSCALE_IPV6_PREFIX_RE = /^fd7a:115c:a1e0:/i;
const TAILSCALE_IFACE_RE = /^tailscale(?:\d+|ipv[46])?$/i;
const NETBIRD_IFACE_RE = /^(?:wt\d*|netbird\d*)$/i;

/**
 * Checks whether an IPv4 address lies inside RFC 6598 CGNAT 100.64.0.0/10
 * (used by both Tailscale and NetBird overlays).
 */
export function isCgnatIpv4(address) {
  if (!net.isIPv4(address)) return false;
  const parts = address.split(".").map(Number);
  return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

export function isUsableLanIpv4(address) {
  if (!net.isIPv4(address)) return false;
  if (address.startsWith("127.") || address.startsWith("169.254.") || address === "0.0.0.0") return false;
  if (isCgnatIpv4(address)) return false;
  return true;
}

export function isTailscaleInterface(interfaceName, entries) {
  if (TAILSCALE_IFACE_RE.test(interfaceName) || /tailscale/i.test(interfaceName)) {
    return entries.some((a) => !a.internal && (a.family === "IPv4" ? isCgnatIpv4(a.address) : TAILSCALE_IPV6_PREFIX_RE.test(a.address)));
  }
  return entries.some((a) => !a.internal && a.family === "IPv6" && TAILSCALE_IPV6_PREFIX_RE.test(a.address));
}

export function isNetBirdInterface(interfaceName, entries) {
  if (!NETBIRD_IFACE_RE.test(interfaceName) && !/netbird/i.test(interfaceName)) return false;
  return entries.some((a) => !a.internal && a.family === "IPv4" && isCgnatIpv4(a.address));
}

export function classifyAddressKind(urlStr) {
  try {
    const parsed = new URL(/^https?:\/\//i.test(urlStr) ? urlStr : `http://${urlStr}`);
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (host === "127.0.0.1" || host === "localhost" || host === "::1") return "local";
    if (host.endsWith(".ts.net") || TAILSCALE_IPV6_PREFIX_RE.test(host)) return "tailscale";
    if (host.endsWith(".netbird.cloud") || host.endsWith(".netbird.selfhosted") || host.includes(".netbird.")) {
      return "netbird";
    }
    if (isCgnatIpv4(host)) return "vpn";
    if (parsed.protocol === "https:") return "https";
    return "lan";
  } catch {
    return "lan";
  }
}

export function parseDirectConnectionInput(rawInput, explicitToken = "") {
  const raw = String(rawInput || "").trim();
  if (!raw) return null;
  try {
    const withProto = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
    const u = new URL(withProto);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    let extractedToken = String(explicitToken || "").trim();
    if (!extractedToken) {
      const qToken = u.searchParams.get("token") || u.searchParams.get("code");
      if (qToken) extractedToken = qToken.trim();
    }
    if (!extractedToken && u.hash) {
      const hashParams = new URLSearchParams(u.hash.replace(/^#\/?/, ""));
      const hToken = hashParams.get("token") || hashParams.get("code");
      if (hToken) extractedToken = hToken.trim();
    }
    if (!extractedToken && u.password) {
      extractedToken = decodeURIComponent(u.password);
    }
    u.username = "";
    u.password = "";
    u.search = "";
    u.hash = "";
    const normalizedUrl = u.toString().replace(/\/+$/, "");
    return {
      url: normalizedUrl,
      token: extractedToken,
      networkKind: classifyAddressKind(normalizedUrl)
    };
  } catch {
    return null;
  }
}

function findExecutable(candidates) {
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (!candidate.includes("/") && !candidate.includes("\\")) {
      return candidate;
    }
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
    }
  }
  return candidates[0] || null;
}

function tailscaleBinaryCandidates() {
  if (process.platform === "win32") {
    return [
      path.join(process.env.ProgramFiles || "C:\\Program Files", "Tailscale", "tailscale.exe"),
      path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Tailscale", "tailscale.exe"),
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Tailscale", "tailscale.exe") : null,
      "tailscale.exe",
      "tailscale"
    ].filter(Boolean);
  }
  if (process.platform === "darwin") {
    return ["/Applications/Tailscale.app/Contents/MacOS/Tailscale", "/opt/homebrew/bin/tailscale", "/usr/local/bin/tailscale", "tailscale"];
  }
  return ["/usr/bin/tailscale", "/usr/local/bin/tailscale", "tailscale"];
}

function netbirdBinaryCandidates() {
  if (process.platform === "win32") {
    return [
      path.join(process.env.ProgramFiles || "C:\\Program Files", "NetBird", "netbird.exe"),
      path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "NetBird", "netbird.exe"),
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "NetBird", "netbird.exe") : null,
      "netbird.exe",
      "netbird"
    ].filter(Boolean);
  }
  if (process.platform === "darwin") {
    return ["/usr/local/bin/netbird", "/opt/homebrew/bin/netbird", "/Applications/NetBird.app/Contents/MacOS/netbird", "netbird"];
  }
  return ["/usr/bin/netbird", "/usr/local/bin/netbird", "netbird"];
}

function runCli(candidates, args, timeoutMs = CLI_TIMEOUT_MS) {
  const ordered = [];
  for (const c of candidates) {
    if (!c) continue;
    if (c.includes("/") || c.includes("\\")) {
      try {
        if (fs.existsSync(c)) ordered.push(c);
      } catch {
      }
    } else {
      ordered.push(c);
    }
  }
  const exe = ordered[0] || findExecutable(candidates);
  if (!exe) {
    return Promise.resolve({ ok: false, notFound: true, stdout: "", stderr: "Executable not found" });
  }
  return new Promise((resolve) => {
    execFile(
      exe,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true
      },
      (err, stdout, stderr) => {
        if (err) {
          const isMissing = err.code === "ENOENT" || err.errno === -4058 || err.errno === -2;
          resolve({
            ok: false,
            notFound: isMissing,
            code: err.code,
            stdout: String(stdout || ""),
            stderr: String(stderr || err.message || "")
          });
          return;
        }
        resolve({
          ok: true,
          notFound: false,
          stdout: String(stdout || ""),
          stderr: String(stderr || "")
        });
      }
    );
  });
}

function parseTailscaleStatusJson(raw) {
  try {
    const parsed = JSON.parse(raw);
    const backendState = typeof parsed?.BackendState === "string" ? parsed.BackendState : "";
    const running = backendState === "Running";
    const self = parsed?.Self && typeof parsed.Self === "object" ? parsed.Self : {};
    const ips = Array.isArray(self.TailscaleIPs) ? self.TailscaleIPs.filter((x) => typeof x === "string") : [];
    const ipv4 = ips.filter((ip) => isCgnatIpv4(ip));
    const dnsRaw = typeof self.DNSName === "string" ? self.DNSName.trim().replace(/\.+$/, "") : "";
    const magicDnsName = dnsRaw && dnsRaw.includes(".") ? dnsRaw : null;
    return {
      installed: true,
      running,
      backendState,
      tailnetIpv4Addresses: ipv4,
      magicDnsName,
      hostName: typeof self.HostName === "string" ? self.HostName : null
    };
  } catch {
    return null;
  }
}

function parseTailscaleServeStatusJson(raw, localPort) {
  try {
    const parsed = JSON.parse(raw);
    const web = parsed?.Web && typeof parsed.Web === "object" ? parsed.Web : {};
    const localTargetRe = new RegExp(`https?://(?:127\\.0\\.0\\.1|localhost):${localPort}(?:/|$)`, "i");
    for (const [hostPort, cfg] of Object.entries(web)) {
      const handlers = cfg?.Handlers && typeof cfg.Handlers === "object" ? cfg.Handlers : {};
      for (const handler of Object.values(handlers)) {
        const proxy = typeof handler?.Proxy === "string" ? handler.Proxy : "";
        if (localTargetRe.test(proxy)) {
          const match = hostPort.match(/^(.+?):(\d+)$/);
          return {
            active: true,
            hostPort,
            servePort: match ? Number(match[2]) : 443
          };
        }
      }
    }
    return { active: false, hostPort: null, servePort: null };
  } catch {
    return { active: false, hostPort: null, servePort: null };
  }
}

function parseNetBirdStatusJson(raw) {
  try {
    const parsed = JSON.parse(raw);
    const rawIp = typeof parsed?.netbirdIp === "string" ? parsed.netbirdIp.split("/")[0].trim() : "";
    const ip = isCgnatIpv4(rawIp) ? rawIp : null;
    const fqdnRaw = typeof parsed?.fqdn === "string" ? parsed.fqdn.trim().replace(/\.+$/, "") : "";
    const fqdn = fqdnRaw && fqdnRaw.includes(".") ? fqdnRaw : null;
    const mgmtConnected = parsed?.management?.connected === true;
    const signalConnected = parsed?.signal?.connected === true;
    const running = Boolean(mgmtConnected || signalConnected || ip);
    return {
      installed: true,
      running,
      connected: mgmtConnected,
      ipv4Addresses: ip ? [ip] : [],
      fqdn,
      daemonVersion: typeof parsed?.daemonVersion === "string" ? parsed.daemonVersion : null
    };
  } catch {
    return null;
  }
}

export function buildTailscaleHttpsBaseUrl({ magicDnsName, servePort = 443 }) {
  if (!magicDnsName) return null;
  const url = new URL(`https://${magicDnsName}`);
  if (servePort && servePort !== 443) {
    url.port = String(servePort);
  }
  url.pathname = "/";
  return url.toString();
}

export function createEndpointDiscovery() {
  let cachedTailscale = { at: 0, value: null };
  let cachedNetBird = { at: 0, value: null };

  async function readTailscaleStatus({ force = false, localPort = 4096 } = {}) {
    const now = Date.now();
    if (!force && cachedTailscale.value && now - cachedTailscale.at < STATUS_CACHE_TTL_MS) {
      return cachedTailscale.value;
    }
    const res = await runCli(tailscaleBinaryCandidates(), ["status", "--json"]);
    let status;
    if (!res.ok) {
      status = {
        installed: !res.notFound,
        running: false,
        backendState: res.notFound ? "NotInstalled" : "Stopped",
        tailnetIpv4Addresses: [],
        magicDnsName: null,
        serveActive: false,
        servePort: null
      };
    } else {
      const parsed = parseTailscaleStatusJson(res.stdout);
      status = parsed || {
        installed: true,
        running: false,
        backendState: "Unknown",
        tailnetIpv4Addresses: [],
        magicDnsName: null
      };
      if (status.running) {
        const serveRes = await runCli(tailscaleBinaryCandidates(), ["serve", "status", "--json"]);
        const serveInfo = serveRes.ok ? parseTailscaleServeStatusJson(serveRes.stdout, localPort) : { active: false, servePort: null };
        status.serveActive = serveInfo.active;
        status.servePort = serveInfo.servePort;
      } else {
        status.serveActive = false;
        status.servePort = null;
      }
    }
    cachedTailscale = { at: Date.now(), value: status };
    return status;
  }

  async function readNetBirdStatus({ force = false } = {}) {
    const now = Date.now();
    if (!force && cachedNetBird.value && now - cachedNetBird.at < STATUS_CACHE_TTL_MS) {
      return cachedNetBird.value;
    }
    const res = await runCli(netbirdBinaryCandidates(), ["status", "--json"]);
    let status;
    if (!res.ok) {
      status = {
        installed: !res.notFound,
        running: false,
        connected: false,
        ipv4Addresses: [],
        fqdn: null,
        daemonVersion: null
      };
    } else {
      status = parseNetBirdStatusJson(res.stdout) || {
        installed: true,
        running: false,
        connected: false,
        ipv4Addresses: [],
        fqdn: null,
        daemonVersion: null
      };
    }
    cachedNetBird = { at: Date.now(), value: status };
    return status;
  }

  async function enableTailscaleServe(localPort, servePort = 443) {
    const args = ["serve", "--bg", `--https=${servePort}`, `http://127.0.0.1:${localPort}`];
    const res = await runCli(tailscaleBinaryCandidates(), args, 10000);
    cachedTailscale.at = 0;
    if (!res.ok) {
      const msg = (res.stderr || res.stdout || "Failed to configure Tailscale HTTPS").trim();
      throw new Error(msg);
    }
    return readTailscaleStatus({ force: true, localPort });
  }

  async function disableTailscaleServe(servePort = 443, localPort = 4096) {
    const args = ["serve", `--https=${servePort}`, "off"];
    const res = await runCli(tailscaleBinaryCandidates(), args, 10000);
    cachedTailscale.at = 0;
    if (!res.ok) {
      const msg = (res.stderr || res.stdout || "Failed to disable Tailscale HTTPS").trim();
      throw new Error(msg);
    }
    return readTailscaleStatus({ force: true, localPort });
  }

  function resolveLanAddresses(networkInterfaces) {
    const primary = [];
    const fallback = [];
    const seen = new Set();

    for (const [name, entries] of Object.entries(networkInterfaces || {})) {
      if (!Array.isArray(entries)) continue;
      const isVirtual =
        HOST_ONLY_INTERFACE_RE.test(name) ||
        (process.platform === "win32" && WINDOWS_VIRTUAL_IFACE_RE.test(name));

      for (const entry of entries) {
        if (!entry || entry.internal || entry.family !== "IPv4") continue;
        if (!isUsableLanIpv4(entry.address)) continue;
        if (seen.has(entry.address)) continue;
        const isWinVirtualMac = process.platform === "win32" && WINDOWS_HOST_ADAPTER_MAC_RE.test(entry.mac || "");
        seen.add(entry.address);
        if (!isVirtual && !isWinVirtualMac) {
          primary.push({ name, address: entry.address });
        } else {
          fallback.push({ name, address: entry.address });
        }
      }
    }

    return primary.length > 0 ? primary : fallback;
  }

  async function discoverEndpoints({
    port = 4096,
    networkEnabled = false,
    defaultEndpointId = null,
    tailscaleServeEnabled = false,
    tailscaleServePort = 443,
    force = false
  } = {}) {
    const interfaces = os.networkInterfaces();
    const endpoints = [];

    // 1) This machine (loopback)
    endpoints.push({
      id: `desktop-loopback:${port}`,
      provider: "desktop-core",
      kind: "loopback",
      label: "This machine",
      httpBaseUrl: `http://127.0.0.1:${port}/`,
      reachability: "loopback",
      status: "available"
    });

    let tailscale = {
      installed: false,
      running: false,
      backendState: "Stopped",
      tailnetIpv4Addresses: [],
      magicDnsName: null,
      serveActive: false,
      servePort: null
    };
    let netbird = {
      installed: false,
      running: false,
      connected: false,
      ipv4Addresses: [],
      fqdn: null,
      daemonVersion: null
    };

    if (networkEnabled || tailscaleServeEnabled) {
      [tailscale, netbird] = await Promise.all([
        readTailscaleStatus({ force, localPort: port }),
        readNetBirdStatus({ force })
      ]);
    }

    if (networkEnabled) {
      // 2) Local network (LAN IPv4)
      const lanList = resolveLanAddresses(interfaces);
      for (let i = 0; i < lanList.length; i++) {
        const lan = lanList[i];
        const url = `http://${lan.address}:${port}/`;
        endpoints.push({
          id: `desktop-lan:${url}`,
          provider: "desktop-core",
          kind: "lan",
          label: i === 0 ? "Local network" : `Local network (${lan.name})`,
          httpBaseUrl: url,
          reachability: "lan",
          status: "available",
          interfaceName: lan.name
        });
      }

      // 3) Tailscale IP + NetBird IP/DNS + Generic CGNAT VPN IP (modeled after t3code's tailscaleEndpointProvider)
      const seenCgnat = new Set();
      const tsIps = new Set(tailscale.running ? tailscale.tailnetIpv4Addresses : []);
      const nbIps = new Set(netbird.running ? netbird.ipv4Addresses : []);

      // Check OS interfaces for Tailscale / NetBird / VPN CGNAT addresses
      const ifaceEntries = Object.entries(interfaces || {});
      for (const [ifaceName, addrs] of ifaceEntries) {
        if (!Array.isArray(addrs)) continue;
        const onTs = isTailscaleInterface(ifaceName, addrs);
        const onNb = isNetBirdInterface(ifaceName, addrs);
        for (const addr of addrs) {
          if (!addr || addr.internal || addr.family !== "IPv4" || !isCgnatIpv4(addr.address)) continue;
          if (seenCgnat.has(addr.address)) continue;
          seenCgnat.add(addr.address);

          const url = `http://${addr.address}:${port}/`;
          if (onTs || tsIps.has(addr.address)) {
            endpoints.push({
              id: `tailscale-ip:${url}`,
              provider: "tailscale",
              kind: "tailscale",
              label: "Tailscale IP",
              httpBaseUrl: url,
              reachability: "private-network",
              status: "available",
              interfaceName: ifaceName
            });
          } else if (onNb || nbIps.has(addr.address)) {
            endpoints.push({
              id: `netbird-ip:${url}`,
              provider: "netbird",
              kind: "netbird",
              label: "NetBird IP",
              httpBaseUrl: url,
              reachability: "private-network",
              status: "available",
              interfaceName: ifaceName
            });
          } else {
            endpoints.push({
              id: `vpn-ip:${url}`,
              provider: "vpn",
              kind: "vpn",
              label: "VPN IP",
              httpBaseUrl: url,
              reachability: "private-network",
              status: "available",
              interfaceName: ifaceName
            });
          }
        }
      }

      // Also include Tailscale CLI-reported IPs if interface name wasn't matched
      for (const ip of tsIps) {
        if (seenCgnat.has(ip)) continue;
        seenCgnat.add(ip);
        const url = `http://${ip}:${port}/`;
        endpoints.push({
          id: `tailscale-ip:${url}`,
          provider: "tailscale",
          kind: "tailscale",
          label: "Tailscale IP",
          httpBaseUrl: url,
          reachability: "private-network",
          status: "available"
        });
      }

      // Include NetBird CLI-reported IP & FQDN
      for (const ip of nbIps) {
        if (seenCgnat.has(ip)) continue;
        seenCgnat.add(ip);
        const url = `http://${ip}:${port}/`;
        endpoints.push({
          id: `netbird-ip:${url}`,
          provider: "netbird",
          kind: "netbird",
          label: "NetBird IP",
          httpBaseUrl: url,
          reachability: "private-network",
          status: "available"
        });
      }
      if (netbird.running && netbird.fqdn) {
        const dnsUrl = `http://${netbird.fqdn}:${port}/`;
        endpoints.push({
          id: `netbird-dns:${dnsUrl}`,
          provider: "netbird-dns",
          kind: "netbird",
          label: "NetBird DNS",
          httpBaseUrl: dnsUrl,
          reachability: "private-network",
          status: "available"
        });
      }
    }

    // 4) Tailscale HTTPS via MagicDNS (exact t3code behavior)
    if (tailscale.running && tailscale.magicDnsName) {
      const effectiveServePort = tailscale.servePort || tailscaleServePort || 443;
      const httpsUrl = buildTailscaleHttpsBaseUrl({
        magicDnsName: tailscale.magicDnsName,
        servePort: effectiveServePort
      });
      if (httpsUrl) {
        endpoints.push({
          id: `tailscale-https:${httpsUrl}`,
          provider: "tailscale-https",
          kind: "tailscale-https",
          label: "Tailscale HTTPS",
          httpBaseUrl: httpsUrl,
          reachability: "private-network",
          status: tailscale.serveActive ? "available" : "setup-required"
        });
      }
    }

    // Resolve default endpoint (matching t3code's preference order)
    const available = endpoints.filter((e) => e.status === "available");
    let resolvedDefault =
      (defaultEndpointId && available.find((e) => e.id === defaultEndpointId)) ||
      available.find((e) => e.kind === "tailscale-https") ||
      available.find((e) => e.kind === "lan") ||
      available.find((e) => e.kind === "tailscale") ||
      available.find((e) => e.kind === "netbird") ||
      available.find((e) => e.kind === "vpn") ||
      available[0] ||
      null;

    return {
      endpoints,
      defaultEndpointId: resolvedDefault?.id || null,
      defaultEndpoint: resolvedDefault,
      tailscale,
      netbird
    };
  }

  return {
    discoverEndpoints,
    readTailscaleStatus,
    readNetBirdStatus,
    enableTailscaleServe,
    disableTailscaleServe
  };
}
