import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

import {
  buildTurnTimeline,
  extractVisualizationRefIDs,
  patchSessionChunk
} from "../main/plugins/turn-timeline.mjs";
import { createMeetingsPanelPlugin } from "../main/plugins/meetings-panel.mjs";
import { createUnifiedRightPanelPlugin } from "../main/plugins/unified-right-panel.mjs";
import { createQueuedInChatPlugin } from "../main/plugins/queued-in-chat.mjs";
import { createTurnTimelinePlugin } from "../main/plugins/turn-timeline.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOD_ROOT = path.resolve(__dirname, "..");

function readAsarFile(asarPath, relPath) {
  const fd = fs.openSync(asarPath, "r");
  try {
    const header = Buffer.alloc(16);
    fs.readSync(fd, header, 0, 16, 0);
    const headerSize = header.readUInt32LE(4);
    const jsonSize = header.readUInt32LE(12);
    const jsonBuf = Buffer.alloc(jsonSize);
    fs.readSync(fd, jsonBuf, 0, jsonSize, 16);
    const tree = JSON.parse(jsonBuf.toString("utf8"));

    let node = tree;
    for (const seg of relPath.split("/")) {
      node = node?.files?.[seg];
      if (!node) return null;
    }
    const buf = Buffer.alloc(node.size);
    fs.readSync(fd, buf, 0, node.size, 8 + headerSize + Number(node.offset));
    return buf.toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

function findSessionAssetInAsar(asarPath) {
  const fd = fs.openSync(asarPath, "r");
  try {
    const header = Buffer.alloc(16);
    fs.readSync(fd, header, 0, 16, 0);
    const jsonSize = header.readUInt32LE(12);
    const jsonBuf = Buffer.alloc(jsonSize);
    fs.readSync(fd, jsonBuf, 0, jsonSize, 16);
    const tree = JSON.parse(jsonBuf.toString("utf8"));
    const assets = tree?.files?.out?.files?.renderer?.files?.assets?.files ?? {};
    const name = Object.keys(assets).find((k) => /^session-[^/]+\.js$/.test(k));
    return name ? `out/renderer/assets/${name}` : null;
  } finally {
    fs.closeSync(fd);
  }
}

test("extractVisualizationRefIDs parses canonical and plain visualize references", () => {
  const canonical = 'Калькулятор готов:\n\n\uE200visualize\uE202{"id":"viz_abc123"}\uE201\n\nГотово.';
  assert.deepEqual([...extractVisualizationRefIDs(canonical)], ["viz_abc123"]);

  const plain = 'Готово.\n\nvisualize{"id":"viz_plain456"}';
  assert.deepEqual([...extractVisualizationRefIDs(plain)], ["viz_plain456"]);

  const backtickPlain = 'Готово.\n\n`visualize:{"id":"viz_bt789"}.`';
  assert.deepEqual([...extractVisualizationRefIDs(backtickPlain)], ["viz_bt789"]);
});

test("Chat-9 regression: visualize answer stays visible after trailing backgroundShell reply and tools stay separate from reasoning", () => {
  const messages = [
    { id: "m1", role: "assistant", parentID: "u1", finish: "tool-calls" },
    { id: "m2", role: "assistant", parentID: "u1", finish: "tool-calls" },
    { id: "m3", role: "assistant", parentID: "u1", finish: "stop" },
    { id: "m4", role: "assistant", parentID: "u_bg", finish: "stop" }
  ];

  const entries = [
    { messageID: "m1", part: { id: "p_r1", messageID: "m1", type: "reasoning", text: "Need to build calculator" } },
    { messageID: "m1", part: { id: "p_t1", messageID: "m1", type: "tool", tool: "bash", state: { status: "completed" } } },
    { messageID: "m2", part: { id: "p_r2", messageID: "m2", type: "reasoning", text: "Stopping server and publishing" } },
    {
      messageID: "m2",
      part: {
        id: "p_t2",
        messageID: "m2",
        type: "tool",
        tool: "visualize",
        state: {
          status: "completed",
          metadata: { visualization: { id: "viz_calc", title: "Калькулятор" } }
        }
      }
    },
    {
      messageID: "m3",
      part: {
        id: "p_txt_final",
        messageID: "m3",
        type: "text",
        text: 'Калькулятор готов.\n\n\uE200visualize\uE202{"id":"viz_calc"}\uE201'
      }
    },
    { messageID: "m4", part: { id: "p_r3", messageID: "m4", type: "reasoning", text: "Expected exit code 1" } },
    {
      messageID: "m4",
      part: {
        id: "p_txt_bg",
        messageID: "m4",
        type: "text",
        text: "Это ожидаемое завершение: тестовый сервер остановлен мной после проверки."
      }
    }
  ];

  const res = buildTurnTimeline(entries, { messages, showReasoning: true });

  assert.equal(res.hasOrphanViz, false);
  // Neither text part is ever placed inside thinkingIDs
  assert.equal(res.thinkingIDs.has("p_txt_final"), false);
  assert.equal(res.thinkingIDs.has("p_txt_bg"), false);

  // Chronological segments: [activity(r1,r2 | t1,t2), content(p_txt_final), activity(r3), content(p_txt_bg)]
  assert.deepEqual(
    res.segments.map((s) => s.kind),
    ["activity", "content", "activity", "content"]
  );
  assert.equal(res.segments[0].reasoningCount, 2);
  assert.equal(res.segments[0].toolCount, 2);
  assert.deepEqual([...res.segments[0].reasoningIDs], ["p_r1", "p_r2"]);
  assert.deepEqual([...res.segments[0].toolIDs], ["p_t1", "p_t2"]);

  assert.deepEqual([...res.segments[1].partIDs], ["p_txt_final"]);
  assert.equal(res.segments[2].reasoningCount, 1);
  assert.equal(res.segments[2].toolCount, 0);
  assert.deepEqual([...res.segments[3].partIDs], ["p_txt_bg"]);
});

test("Chat-8 regression: intermediate commentary texts stay interleaved and visible alongside final summary", () => {
  const messages = [
    { id: "m1", role: "assistant", parentID: "u1", finish: "tool-calls" },
    { id: "m2", role: "assistant", parentID: "u1", finish: "tool-calls" },
    { id: "m3", role: "assistant", parentID: "u1", finish: "stop" },
    { id: "m4", role: "assistant", parentID: "u_bg", finish: "stop" }
  ];

  const entries = [
    { messageID: "m1", part: { id: "r1", messageID: "m1", type: "reasoning", text: "Researching Vostok" } },
    { messageID: "m1", part: { id: "t1", messageID: "m1", type: "tool", tool: "read", state: { status: "completed" } } },
    { messageID: "m1", part: { id: "txt1", messageID: "m1", type: "text", text: "Исследование завершено: K3D VOSTOK." } },
    { messageID: "m2", part: { id: "r2", messageID: "m2", type: "reasoning", text: "Checking slicer" } },
    { messageID: "m2", part: { id: "t2", messageID: "m2", type: "tool", tool: "bash", state: { status: "completed" } } },
    { messageID: "m2", part: { id: "txt2", messageID: "m2", type: "text", text: "Слайсер работает во всех режимах." } },
    { messageID: "m3", part: { id: "txt_final", messageID: "m3", type: "text", text: "Готово. Симулятор собран, проверен и упакован." } },
    { messageID: "m4", part: { id: "r3", messageID: "m4", type: "reasoning", text: "Old background jobs" } },
    { messageID: "m4", part: { id: "txt_bg", messageID: "m4", type: "text", text: "Это отчёты о трёх старых фоновых заданиях." } }
  ];

  const res = buildTurnTimeline(entries, { messages, showReasoning: true });

  // Adjacent text parts (txt2 + txt_final) stay visible and merge cleanly; all 4 texts are outside thinkingIDs
  for (const id of ["txt1", "txt2", "txt_final", "txt_bg"]) {
    assert.equal(res.thinkingIDs.has(id), false, `${id} should not be hidden`);
  }
  assert.deepEqual(
    res.segments.map((s) => s.kind),
    ["activity", "content", "activity", "content", "activity", "content"]
  );
  assert.deepEqual([...res.segments[1].partIDs], ["txt1"]);
  assert.deepEqual([...res.segments[3].partIDs], ["txt2", "txt_final"]);
  assert.deepEqual([...res.segments[5].partIDs], ["txt_bg"]);
});

test("showReasoning=false hides reasoning blocks while keeping tools and text visible", () => {
  const messages = [
    { id: "m1", role: "assistant", parentID: "u1", finish: "tool-calls" },
    { id: "m2", role: "assistant", parentID: "u1", finish: "stop" }
  ];
  const entries = [
    { messageID: "m1", part: { id: "r1", messageID: "m1", type: "reasoning", text: "Hidden thinking" } },
    { messageID: "m1", part: { id: "t1", messageID: "m1", type: "tool", tool: "write", state: { status: "completed" } } },
    { messageID: "m2", part: { id: "txt1", messageID: "m2", type: "text", text: "Готово!" } }
  ];

  const res = buildTurnTimeline(entries, { messages, showReasoning: false });
  assert.equal(res.segments.length, 2);
  assert.equal(res.segments[0].kind, "activity");
  assert.equal(res.segments[0].reasoningCount, 0);
  assert.equal(res.segments[0].toolCount, 1);
  assert.equal(res.thinkingIDs.has("r1"), false);
  assert.equal(res.thinkingIDs.has("t1"), true);
  assert.equal(res.segments[1].kind, "content");
});

test("orphan visualize fallback renders widget when no text exists for its parentID", () => {
  const messages = [
    { id: "m1", role: "assistant", parentID: "u1", finish: "tool-calls" },
    { id: "m2", role: "assistant", parentID: "u_bg", finish: "stop" }
  ];
  const entries = [
    {
      messageID: "m1",
      part: {
        id: "t_viz",
        messageID: "m1",
        type: "tool",
        tool: "visualize",
        state: {
          status: "completed",
          metadata: { visualization: { id: "viz_orphan", title: "Orphan Widget" } }
        }
      }
    },
    { messageID: "m2", part: { id: "txt_bg", messageID: "m2", type: "text", text: "Фоновая задача завершена." } }
  ];

  const res = buildTurnTimeline(entries, { messages, showReasoning: true });
  assert.equal(res.hasOrphanViz, true);
  assert.deepEqual(
    res.segments.map((s) => s.kind),
    ["activity", "orphan-viz", "content"]
  );
  assert.equal(res.segments[1].viz.id, "viz_orphan");
});

test("turnPlan attaches to the last tool-bearing activity segment or creates dedicated plan segment", () => {
  const entriesWithTools = [
    { messageID: "m1", part: { id: "t1", messageID: "m1", type: "tool", tool: "read", state: { status: "completed" } } },
    { messageID: "m2", part: { id: "txt1", messageID: "m2", type: "text", text: "Done" } }
  ];
  const r1 = buildTurnTimeline(entriesWithTools, {
    messages: [{ id: "m1", parentID: "u1" }, { id: "m2", parentID: "u1", finish: "stop" }],
    hasPlan: true
  });
  assert.equal(r1.segments[0].includePlan, true);

  const entriesOnlyText = [
    { messageID: "m1", part: { id: "txt1", messageID: "m1", type: "text", text: "Done" } }
  ];
  const r2 = buildTurnTimeline(entriesOnlyText, {
    messages: [{ id: "m1", parentID: "u1", finish: "stop" }],
    hasPlan: true
  });
  assert.equal(r2.segments[0].kind, "activity");
  assert.equal(r2.segments[0].includePlan, true);
  assert.equal(r2.segments[1].kind, "content");
});

test("patchSessionChunk applies cleanly alongside all other session plugins and produces valid JS", async () => {
  const asarPath = path.resolve(MOD_ROOT, "..", "app", "resources", "_app.asar");
  if (!fs.existsSync(asarPath)) {
    return;
  }
  const relPath = findSessionAssetInAsar(asarPath);
  assert.ok(relPath, "Expected session-*.js asset inside _app.asar");
  const stockCode = readAsarFile(asarPath, relPath);
  assert.ok(stockCode && stockCode.length > 10000);

  // 1. Standalone patch check
  const standalone = patchSessionChunk(stockCode);
  assert.equal(standalone.applied, true, standalone.note);

  // 2. Full chain check with all session-*.js plugins in main/index.mjs registration order
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "electron") {
        return { url: "data:text/javascript,export const shell={};export const app={};", shortCircuit: true };
      }
      return nextResolve(specifier, context);
    }
  });
  const { createSidebarInboxPlugin } = await import("../main/plugins/sidebar-inbox.mjs");

  const sessionTransforms = [];
  const mockProtocol = {
    addChunkPatch(patch) {
      if (patch.match.test(`/${relPath.replace(/^out\/renderer\//, "")}`)) {
        sessionTransforms.push(patch);
      }
    }
  };
  for (const plugin of [
    createSidebarInboxPlugin(),
    createMeetingsPanelPlugin(),
    createUnifiedRightPanelPlugin(),
    createQueuedInChatPlugin(),
    createTurnTimelinePlugin()
  ]) {
    plugin.setup({ protocol: mockProtocol, ipc: { handleMod() {} } });
  }

  let chained = stockCode;
  for (const patch of sessionTransforms) {
    const out = patch.transform(chained);
    assert.equal(out.applied, true, `Patch ${patch.id} failed: ${out.note}`);
    chained = out.code;
  }

  // 3. Syntax check resulting chained ESM via `node --check`
  const tmpFile = path.join(os.tmpdir(), `mtm-session-syntax-${Date.now()}.mjs`);
  fs.writeFileSync(tmpFile, chained, "utf8");
  try {
    execFileSync(process.execPath, ["--check", tmpFile], { stdio: "pipe" });
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});
