import fs from "node:fs";
import path from "node:path";
import { protocol } from "electron";

const MIME_TYPES = {
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".html": "text/html; charset=utf-8"
};

const MOD_PREFIX = "/__mod__/";

export function installProtocolHooks({ modRoot }) {
  const rendererDir = path.join(modRoot, "renderer");
  const chunkPatches = [];
  const modRoutes = new Map();
  const patchResults = new Map();

  function addChunkPatch(patch) {
    // patch: { id, match: RegExp | (pathname) => boolean, transform: (code, ctx) => { code, applied, note? } }
    chunkPatches.push(patch);
  }

  function addModRoute(pathname, handler) {
    modRoutes.set(pathname, handler);
  }

  function getPatchStatuses() {
    return chunkPatches.map((p) => ({
      id: p.id,
      ...(patchResults.get(p.id) || { matched: false, applied: false, pathname: null })
    }));
  }

  function serveModAsset(pathname) {
    const rel = decodeURIComponent(pathname.slice(MOD_PREFIX.length));
    const target = path.resolve(rendererDir, rel);
    const relativeToRoot = path.relative(rendererDir, target);
    if (relativeToRoot.startsWith("..") || path.isAbsolute(relativeToRoot)) {
      return new Response("Forbidden", { status: 403 });
    }
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
      return new Response("Not Found", { status: 404 });
    }
    const ext = path.extname(target).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const body = fs.readFileSync(target);
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-store"
      }
    });
  }

  function injectIntoIndexHtml(html) {
    if (html.includes("/__mod__/bootstrap.js")) return html;
    const injection = [
      `    <link rel="stylesheet" href="./__mod__/mod.css" />`,
      `    <script type="module" src="./__mod__/bootstrap.js"></script>`
    ].join("\n");
    if (html.includes("</head>")) {
      return html.replace("</head>", `${injection}\n  </head>`);
    }
    return `${html}\n${injection}`;
  }

  const originalHandle = protocol.handle.bind(protocol);

  protocol.handle = function patchedProtocolHandle(scheme, handler) {
    if (scheme !== "oc") {
      return originalHandle(scheme, handler);
    }

    return originalHandle(scheme, async (request) => {
      let url;
      try {
        url = new URL(request.url);
      } catch {
        return handler(request);
      }

      if (url.host === "renderer" && url.pathname.startsWith(MOD_PREFIX)) {
        const dynamicHandler = modRoutes.get(url.pathname);
        if (dynamicHandler) {
          try {
            return await dynamicHandler(request, url);
          } catch (err) {
            console.error(`[MultiToolMod] Mod route "${url.pathname}" error:`, err);
            return new Response("Internal Server Error", { status: 500 });
          }
        }
        return serveModAsset(url.pathname);
      }

      const response = await handler(request);
      if (!response || !response.ok || url.host !== "renderer") {
        return response;
      }

      // Inject mod stylesheet and bootstrap module into main renderer HTML.
      if (url.pathname === "/index.html" || url.pathname === "/") {
        const html = await response.text();
        const patched = injectIntoIndexHtml(html);
        const headers = new Headers(response.headers);
        headers.delete("content-length");
        headers.set("cache-control", "no-store");
        return new Response(patched, {
          status: response.status,
          statusText: response.statusText,
          headers
        });
      }

      // Apply registered in-memory JS/CSS chunk patches.
      const matchingPatches = chunkPatches.filter((p) => {
        if (p.match instanceof RegExp) return p.match.test(url.pathname);
        if (typeof p.match === "function") return p.match(url.pathname);
        return false;
      });

      if (matchingPatches.length === 0) {
        return response;
      }

      let code = await response.text();
      let anyModified = false;

      for (const patch of matchingPatches) {
        try {
          const result = patch.transform(code, { pathname: url.pathname });
          if (result?.skipped) {
            continue;
          }
          const applied = Boolean(result?.applied);
          const prev = patchResults.get(patch.id);
          if (applied || !prev?.applied) {
            patchResults.set(patch.id, {
              matched: true,
              applied,
              pathname: url.pathname,
              note: result?.note || null
            });
          }
          if (applied && typeof result.code === "string") {
            code = result.code;
            anyModified = true;
          } else if (!prev?.applied) {
            console.warn(`[MultiToolMod] Patch "${patch.id}" matched ${url.pathname} but did not apply: ${result?.note || "anchor not found"}`);
          }
        } catch (err) {
          patchResults.set(patch.id, {
            matched: true,
            applied: false,
            pathname: url.pathname,
            note: err?.message || String(err)
          });
          console.error(`[MultiToolMod] Patch "${patch.id}" threw on ${url.pathname}:`, err);
        }
      }

      const headers = new Headers(response.headers);
      headers.delete("content-length");
      if (anyModified) {
        headers.set("cache-control", "no-store");
      }
      return new Response(code, {
        status: response.status,
        statusText: response.statusText,
        headers
      });
    });
  };

  return {
    addChunkPatch,
    addModRoute,
    getPatchStatuses
  };
}
