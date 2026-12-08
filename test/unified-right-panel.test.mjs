import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { createMeetingsPanelPlugin } from "../main/plugins/meetings-panel.mjs";
import { createUnifiedRightPanelPlugin } from "../main/plugins/unified-right-panel.mjs";
import {
  hasOpenBlockingDialog,
  isUnifiedRightPanelToggleShortcut
} from "../renderer/plugins/unified-right-panel.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOD_ROOT = path.resolve(__dirname, "..");

function readAsarIndexBundle(asarPath) {
  const fd = fs.openSync(asarPath, "r");
  try {
    const header = Buffer.alloc(16);
    fs.readSync(fd, header, 0, 16, 0);
    const headerSize = header.readUInt32LE(4);
    const jsonSize = header.readUInt32LE(12);
    const jsonBuf = Buffer.alloc(jsonSize);
    fs.readSync(fd, jsonBuf, 0, jsonSize, 16);
    const tree = JSON.parse(jsonBuf.toString("utf8"));
    const assets = tree?.files?.out?.files?.renderer?.files?.assets?.files ?? {};
    const name = Object.keys(assets).find((k) => /^index-[^/]+\.js$/.test(k) && assets[k].size > 100000);
    if (!name) return null;
    const node = assets[name];
    const buf = Buffer.alloc(node.size);
    fs.readSync(fd, buf, 0, node.size, 8 + headerSize + Number(node.offset));
    return { name, code: buf.toString("utf8") };
  } finally {
    fs.closeSync(fd);
  }
}

test("isUnifiedRightPanelToggleShortcut matches Ctrl+Alt+B (and Cmd+Opt+B on macOS) layout-independently", () => {
  assert.equal(
    isUnifiedRightPanelToggleShortcut({ code: "KeyB", key: "и", ctrlKey: true, altKey: true, shiftKey: false, metaKey: false, repeat: false }, false),
    true
  );
  assert.equal(
    isUnifiedRightPanelToggleShortcut({ code: "KeyB", key: "b", ctrlKey: false, altKey: true, shiftKey: false, metaKey: true, repeat: false }, true),
    true
  );

  // Reject repeat, Shift, missing Alt, missing Ctrl/Meta, extra Meta/Ctrl, or other keys
  assert.equal(isUnifiedRightPanelToggleShortcut({ code: "KeyB", ctrlKey: true, altKey: true, shiftKey: false, metaKey: false, repeat: true }, false), false);
  assert.equal(isUnifiedRightPanelToggleShortcut({ code: "KeyB", ctrlKey: true, altKey: true, shiftKey: true, metaKey: false, repeat: false }, false), false);
  assert.equal(isUnifiedRightPanelToggleShortcut({ code: "KeyB", ctrlKey: true, altKey: false, shiftKey: false, metaKey: false, repeat: false }, false), false);
  assert.equal(isUnifiedRightPanelToggleShortcut({ code: "KeyB", ctrlKey: false, altKey: true, shiftKey: false, metaKey: false, repeat: false }, false), false);
  assert.equal(isUnifiedRightPanelToggleShortcut({ code: "KeyB", ctrlKey: true, altKey: true, shiftKey: false, metaKey: true, repeat: false }, false), false);
  assert.equal(isUnifiedRightPanelToggleShortcut({ code: "KeyN", ctrlKey: true, altKey: true, shiftKey: false, metaKey: false, repeat: false }, false), false);
});

test("hasOpenBlockingDialog ignores hidden/closed dialogs and detects visible modals", () => {
  const makeEl = ({ hidden = false, closed = false, ariaHidden = false } = {}) => ({
    isConnected: true,
    hidden,
    hasAttribute: (k) => (k === "hidden" ? hidden : k === "data-closed" ? closed : false),
    getAttribute: (k) => (k === "aria-hidden" && ariaHidden ? "true" : null),
    closest: () => null
  });

  assert.equal(hasOpenBlockingDialog({ querySelectorAll: () => [] }), false);
  assert.equal(hasOpenBlockingDialog({ querySelectorAll: () => [makeEl({ hidden: true }), makeEl({ closed: true }), makeEl({ ariaHidden: true })] }), false);
  assert.equal(hasOpenBlockingDialog({ querySelectorAll: () => [makeEl({ hidden: true }), makeEl()] }), true);
});

test("unified-right-panel patches index bundle with Ctrl+Alt+B toggle shortcut, command, and TooltipKeybind", () => {
  const asarPath = path.resolve(MOD_ROOT, "..", "app", "resources", "_app.asar");
  if (!fs.existsSync(asarPath)) return;

  const bundle = readAsarIndexBundle(asarPath);
  assert.ok(bundle && bundle.code.length > 100000);

  const patches = [];
  const protocol = { addChunkPatch: (patch) => patches.push(patch) };
  createMeetingsPanelPlugin().setup({ protocol });
  createUnifiedRightPanelPlugin().setup({ protocol });

  let code = bundle.code;
  const assetPath = `/assets/${bundle.name}`;
  for (const patch of patches) {
    if (!patch.match.test(assetPath)) continue;
    const res = patch.transform(code);
    if (res?.skipped) continue;
    assert.equal(res.applied, true, `${patch.id}: ${res.note}`);
    code = res.code;
  }

  assert.match(code, /__mtmIsUnifiedRightPanelToggleShortcut/);
  assert.match(code, /id:\s*"rightPanel\.toggle"/);
  assert.match(code, /keybind:\s*"mod\+alt\+b"/);
  assert.match(code, /createComponent\(TooltipKeybind,/);

  const tmpFile = path.join(os.tmpdir(), `mtm-urp-syntax-${Date.now()}.mjs`);
  fs.writeFileSync(tmpFile, code, "utf8");
  try {
    execFileSync(process.execPath, ["--check", tmpFile], { stdio: "pipe" });
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});
