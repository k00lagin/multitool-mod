import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { createMultihostMultiplexer } from "../main/network/multiplexer.mjs";

async function startServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
  const addr = server.address();
  return {
    server,
    url: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections?.();
      })
  };
}

test("multiplexer preserves Access-Control-Expose-Headers while stripping other upstream CORS headers", async (t) => {
  const rendererOrigin = "oc://renderer";

  const localSidecar = await startServer((req, res) => {
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "X-Upstream-Only",
      "Access-Control-Allow-Methods": "GET",
      "Access-Control-Max-Age": "600",
      "Access-Control-Expose-Headers": "Link, X-Next-Cursor",
      "X-Next-Cursor": "cursor-page-2"
    });
    res.end(JSON.stringify([{ info: { id: "msg_1" } }]));
  });
  t.after(() => localSidecar.close());

  const remotePeer = await startServer((req, res) => {
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Expose-Headers": "X-Next-Cursor, X-Next-Page-Cursor",
      "X-Next-Cursor": "1700000000000",
      "X-Next-Page-Cursor": "page-2"
    });
    res.end(JSON.stringify([{ id: "ses_remote_1", directory: "/srv/project" }]));
  });
  t.after(() => remotePeer.close());

  const mux = createMultihostMultiplexer({
    rendererOrigin,
    getLocalSidecar: () => ({ url: localSidecar.url }),
    getPeers: () => [{ id: "peer-1", url: remotePeer.url, token: "secret-token" }],
    getSessionHosts: () => ({}),
    isMultishefEnabled: () => true
  });
  t.after(() => mux.stop());

  const { url, username, password } = await mux.start();
  const auth = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;

  // 1. Passthrough route (/session/:id/message) on local sidecar
  const localRes = await fetch(`${url}/session/ses_local/message?limit=80`, {
    headers: {
      Origin: rendererOrigin,
      Authorization: auth
    }
  });
  assert.equal(localRes.status, 200);
  assert.equal(localRes.headers.get("x-next-cursor"), "cursor-page-2");
  assert.equal(localRes.headers.get("access-control-expose-headers"), "Link, X-Next-Cursor");
  assert.equal(localRes.headers.get("access-control-allow-origin"), rendererOrigin);
  assert.equal(localRes.headers.get("access-control-allow-credentials"), null);
  assert.equal(localRes.headers.get("access-control-max-age"), null);
  assert.notEqual(localRes.headers.get("access-control-allow-headers"), "X-Upstream-Only");

  // 2. JSON-rewriting route (/experimental/session) on remote peer
  const remoteRes = await fetch(
    `${url}/experimental/session?directory=${encodeURIComponent("mtm-peer://peer-1//srv/project")}`,
    {
      headers: {
        Origin: rendererOrigin,
        Authorization: auth
      }
    }
  );
  assert.equal(remoteRes.status, 200);
  assert.equal(remoteRes.headers.get("x-next-cursor"), "1700000000000");
  assert.equal(remoteRes.headers.get("x-next-page-cursor"), "page-2");
  assert.equal(remoteRes.headers.get("access-control-expose-headers"), "X-Next-Cursor, X-Next-Page-Cursor");
  assert.equal(remoteRes.headers.get("access-control-allow-origin"), rendererOrigin);
  assert.equal(remoteRes.headers.get("access-control-allow-credentials"), null);
  const rewritten = await remoteRes.json();
  assert.equal(rewritten[0].directory, "mtm-peer://peer-1//srv/project");
});
