import assert from "node:assert/strict";
import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { countLocalArchivedChats } from "../main/network/archive-count.mjs";
import { createArchivePager } from "../renderer/shared/sidebar-archive.js";

function session(id, directory, updated, details = {}) {
  return { id, directory, time: { updated, archived: updated }, ...details };
}

test("archive pagination is lazy, retries only failed hosts and preserves scoped chats", async () => {
  const local = session("chat", "/local", 1);
  const remote = session("chat", "mtm-peer://peer-1//remote", 3);
  const localOlder = session("older", "/local", 0);
  const calls = [];
  const load = createArchivePager([null, "peer-1"], (source, cursor) => {
    calls.push([source, cursor]);
    if (source) {
      if (calls.length === 2) throw new Error("Peer unavailable");
      return { sessions: [remote, { ...remote, id: "child", parentID: "chat" }] };
    }
    if (cursor) return { sessions: [local, localOlder], cursor };
    return { sessions: [local, { ...local, id: "unarchived", time: {} }], cursor: "page-2" };
  });
  const signal = new AbortController().signal;
  assert.deepEqual(calls, []);
  assert.deepEqual(await load(signal), { sessions: [local], failed: true, more: true });
  assert.deepEqual(await load(signal), { sessions: [remote, local], failed: false, more: true });
  assert.deepEqual(await load(signal), { sessions: [remote, local, localOlder], failed: false, more: false });
  assert.deepEqual(calls, [[null, undefined], ["peer-1", undefined], ["peer-1", undefined], [null, "page-2"]]);
});

test("a collapsed archive ignores a response that arrives after cancellation", async () => {
  const controller = new AbortController();
  const load = createArchivePager([null], async () => {
    controller.abort();
    return { sessions: [session("chat", "/local", 1)], cursor: "page-2" };
  });
  const result = await load(controller.signal);
  assert.deepEqual(result.sessions, []);
  assert.equal(result.failed, false);
});

test("the closed archive can count archived roots without reading chat rows", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "mtm-archive-count-"));
  const filename = join(folder, "archive.db");
  const previous = process.env.OPENCODE_DB;
  process.env.OPENCODE_DB = filename;
  t.after(() => {
    if (previous === undefined) delete process.env.OPENCODE_DB;
    else process.env.OPENCODE_DB = previous;
    rmSync(filename, { force: true });
    rmdirSync(folder);
  });

  assert.equal(await countLocalArchivedChats(), null);
  const db = new DatabaseSync(filename);
  try {
    db.exec(`CREATE TABLE session (parent_id TEXT, time_archived INTEGER);
      INSERT INTO session VALUES (NULL, 3), (NULL, 0), ('parent', 2), (NULL, NULL);`);
  } finally {
    db.close();
  }
  assert.equal(await countLocalArchivedChats(), 2);
});
