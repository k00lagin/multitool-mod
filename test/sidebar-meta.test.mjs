import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { registerHooks } from "node:module";
import { transformSidebarMetaChunk } from "../main/plugins/sidebar-meta.mjs";
import { patchModelPicker, findProviderSprite } from "../main/plugins/model-picker.mjs";
import { initMultishefPicker } from "../renderer/plugins/multishef-picker.js";
import {
  buildChatTooltipData,
  buildProviderIconStack,
  extractSessionModels,
  extractWorkingStartMs,
  formatRelativeActivity,
  formatWorkingElapsed,
  initSidebarMeta,
  mergeSessionModels,
  resolveSessionState
} from "../renderer/plugins/sidebar-meta.js";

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

test("resolveSessionState enforces priority: input > working > error > ready > idle", () => {
  assert.equal(resolveSessionState({ hasQuestion: true, isWorking: true, hasError: true, unseenCount: 2 }), "input");
  assert.equal(resolveSessionState({ hasApproval: true, isWorking: true, unseenCount: 1 }), "input");
  assert.equal(resolveSessionState({ isWorking: true, hasError: true, unseenCount: 3 }), "working");
  assert.equal(resolveSessionState({ isWorking: false, hasError: true, unseenCount: 1 }), "error");
  assert.equal(resolveSessionState({ isWorking: false, hasError: false, unseenCount: 2 }), "ready");
  assert.equal(resolveSessionState({ isWorking: false, hasError: false, unseenCount: 0 }), "idle");
  assert.equal(resolveSessionState(null), "idle");
});

test("formatWorkingElapsed and formatRelativeActivity format RU and EN concisely", () => {
  assert.equal(formatWorkingElapsed(51_000, "ru"), "Работает 51 с");
  assert.equal(formatWorkingElapsed(51_000, "en"), "Working 51s");
  assert.equal(formatWorkingElapsed(120_000, "ru"), "Работает 2 мин");
  assert.equal(formatWorkingElapsed(125_000, "ru"), "Работает 2 м 5 с");
  assert.equal(formatWorkingElapsed(3660_000, "ru"), "Работает 1 ч 1 м");
  assert.equal(formatWorkingElapsed(3600_000, "en"), "Working 1h");
  assert.equal(formatWorkingElapsed(-5000, "ru"), "Работает 0 с");

  const now = 1_800_000_000_000;
  assert.equal(formatRelativeActivity(now - 20_000, now, "ru"), "сейчас");
  assert.equal(formatRelativeActivity(now - 20_000, now, "en"), "now");
  assert.equal(formatRelativeActivity(now - 9 * 60_000, now, "ru"), "9 мин");
  assert.equal(formatRelativeActivity(now - 53 * 60_000, now, "ru"), "53 мин");
  assert.equal(formatRelativeActivity(now - 7 * 3600_000, now, "ru"), "7 ч");
  assert.equal(formatRelativeActivity(now - 7 * 3600_000, now, "en"), "7h");
  assert.equal(formatRelativeActivity(now - 3 * 86400_000, now, "ru"), "3 д");
  assert.equal(formatRelativeActivity(now - 65 * 86400_000, now, "ru"), "2 мес");
});

test("extractSessionModels, mergeSessionModels and buildProviderIconStack order most recent last and dedupe icons", () => {
  const messages = [
    { role: "user", providerID: "openai", modelID: "gpt-5.4", created: 100 },
    { role: "assistant", providerID: "openai", modelID: "gpt-5.4", created: 110 },
    { role: "user", providerID: "anthropic", modelID: "claude-sonnet-4-6", created: 200 },
    { role: "assistant", providerID: "anthropic", modelID: "claude-sonnet-4-6", created: 210 },
    { role: "user", providerID: "deepseek-personal", modelID: "deepseek-r1", created: 300 },
    { role: "user", providerID: "openai", modelID: "o3", created: 400 }
  ];

  const models = extractSessionModels(messages, (_p, m) => m);
  assert.deepEqual(
    models.map((m) => `${m.providerID}/${m.modelID}`),
    ["openai/gpt-5.4", "anthropic/claude-sonnet-4-6", "deepseek-personal/deepseek-r1", "openai/o3"]
  );

  // Provider icon stack deduplicates by icon key and places latest (openai) on top (last)
  const stack = buildProviderIconStack(models, 4);
  assert.deepEqual(
    stack.map((s) => s.iconKey),
    ["anthropic", "deepseek", "openai"]
  );

  // Merge preserves earlier cached model while moving reused live model to top
  const merged = mergeSessionModels(
    [{ providerID: "google", modelID: "gemini-3-pro", name: "Gemini 3 Pro" }],
    models,
    { replace: false }
  );
  assert.equal(merged[0].providerID, "google");
  assert.equal(merged.at(-1).modelID, "o3");

  // Cap stack to maxIcons=2 keeps 2 most recent distinct provider icons
  const capped = buildProviderIconStack(merged, 2);
  assert.deepEqual(
    capped.map((s) => s.iconKey),
    ["deepseek", "openai"]
  );
});

test("extractWorkingStartMs keeps turn start stable across multi-step tool calls and guards against stale turns", () => {
  const now = 1_000_000;
  // Multi-step turn: user sent at now - 51s, step 1 finished tool-calls at now - 30s, step 2 running
  const activeMsgs = [
    { role: "user", created: now - 51_000 },
    { role: "assistant", created: now - 50_000, completed: now - 30_000, finish: "tool-calls" },
    { role: "assistant", created: now - 29_000, completed: null, finish: null }
  ];
  assert.equal(extractWorkingStartMs(activeMsgs, { updatedAt: now - 2_000 }, now - 5_000, now), now - 51_000);

  // Stale completed turn in cache (before new prompt arrived): should fall back to fallbackSince
  const staleMsgs = [
    { role: "user", created: now - 3_600_000 },
    { role: "assistant", created: now - 3_599_000, completed: now - 3_500_000, finish: "stop" }
  ];
  assert.equal(extractWorkingStartMs(staleMsgs, { updatedAt: now - 10_000 }, now - 4_000, now), now - 4_000);
});

test("buildChatTooltipData builds full title, project, host, branch, current & earlier models, status and draft", () => {
  const data = buildChatTooltipData({
    session: { title: "Show No Project Label in Chat Header", branch: "master" },
    project: { name: "multitool-mod", worktree: "/repo/multitool-mod" },
    hostName: "kpad",
    hostKind: "remote",
    models: [
      { providerID: "openai", modelID: "gpt-5.4", name: "GPT-5.4" },
      { providerID: "anthropic", modelID: "claude-sonnet-4-6", name: "Claude Sonnet 4.6" },
      { providerID: "google", modelID: "gemini-4-neon", name: "4 Neon" }
    ],
    state: "ready",
    statusText: "Ответ готов · не прочитано",
    draftText: "проверь ещё кейс",
    lang: "ru"
  });

  assert.equal(data.title, "Show No Project Label in Chat Header");
  assert.deepEqual(data.project, { name: "multitool-mod", isNone: false, worktree: "/repo/multitool-mod" });
  assert.deepEqual(data.host, { name: "kpad", kind: "remote" });
  assert.equal(data.branch, "master");
  assert.equal(data.currentModel.name, "4 Neon");
  assert.equal(data.earlierLabel, "Ранее: Claude Sonnet 4.6, GPT-5.4");
  assert.equal(data.status.state, "ready");
  assert.equal(data.draftLabel, "Черновик: проверь ещё кейс");

  const minimal = buildChatTooltipData({
    session: { title: "Quick note" },
    project: null,
    hostName: "LOCAL-PC",
    hostKind: "local",
    models: [{ providerID: "openai", modelID: "gpt-5.4", name: "GPT-5.4" }],
    state: "idle",
    statusText: "9m",
    lang: "en"
  });
  assert.equal(minimal.project.name, "No project");
  assert.equal(minimal.project.isNone, true);
  assert.equal(minimal.branch, null);
  assert.equal(minimal.earlierLabel, null);
  assert.equal(minimal.draftLabel, null);
});

test("transformSidebarMetaChunk patches index bundle cleanly alongside sidebar-inbox and model-picker and produces valid JS", async () => {
  const asarPath = path.resolve(MOD_ROOT, "..", "app", "resources", "_app.asar");
  if (!fs.existsSync(asarPath)) return;

  const bundle = readAsarIndexBundle(asarPath);
  assert.ok(bundle && bundle.code.length > 100000, "Expected main index-*.js bundle in _app.asar");
  const sprite = findProviderSprite(asarPath);

  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "electron") {
        return { url: "data:text/javascript,export const shell={};export const app={};", shortCircuit: true };
      }
      return nextResolve(specifier, context);
    }
  });
  const { transformSidebarInboxChunk } = await import("../main/plugins/sidebar-inbox.mjs");

  const step0 = transformSidebarInboxChunk(bundle.code);
  assert.equal(step0.applied, true, step0.note);
  assert.match(step0.note, /SidebarBody pinned top search bar/);
  assert.match(step0.note, /Sidebar archive section and actions/);
  assert.match(step0.code, /insert\(\w[\w$]*, \(\) => props\.renderArchive\?\.\(\), null\);/);
  assert.match(step0.code, /props\.archiveSession; \},\s*children: \(archive\) => createComponent\(DropdownMenu\.Item/);
  assert.match(step0.code, /props\.togglePinned\?\.\(props\.session\);[\s\S]{0,750}?"data-mtm-archive-action"/);

  const step1 = transformSidebarMetaChunk(step0.code, { sprite });
  assert.equal(step1.applied, true, step1.note);
  assert.match(step1.code, /data-mtm-stock-status/);
  assert.match(step1.code, /data-mtm-row-actions/);
  assert.match(step1.code, /__multitoolModSidebarMetaHost/);
  const padding = step1.code.match(/\(__mtmRowInboxEnabled\(\) \? (\{[^}]+\}) : (\{[^}]+\})\)/);
  assert.ok(padding, "Expected the chat row padding to follow the Inbox signal");
  assert.doesNotMatch(padding[1], /group-hover\/session:!pr-\[60px\]/);
  assert.match(padding[2], /group-hover\/session:!pr-\[60px\]/);
  assert.match(padding[2], /"pr-7":\s*statusVisible\(\)/);

  const step2 = patchModelPicker(step1.code, { sprite });
  assert.equal(step2.applied, true, step2.note);

  const tmpFile = path.join(os.tmpdir(), `mtm-index-meta-syntax-${Date.now()}.mjs`);
  fs.writeFileSync(tmpFile, step2.code, "utf8");
  try {
    execFileSync(process.execPath, ["--check", tmpFile], { stdio: "pipe" });
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});

test("sidebar chat cards and rich tooltips follow their settings independently in simulated DOM", async () => {
  class FakeEl {
    constructor(tag = "span") {
      this.tag = tag;
      this.className = "";
      this.attributes = new Map();
      this.children = [];
      this.parentElement = null;
      this.textContent = "";
      this.title = "";
      this.style = {};
      this._html = "";
    }
    get isConnected() {
      return true;
    }
    getBoundingClientRect() {
      return { left: 0, right: 260, top: 80, bottom: 140, width: 260, height: 60 };
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (sel === '[data-component="sidebar"] [data-session-id]' && cur.hasAttribute("data-session-id")) return cur;
        if (sel === '[data-mtm-row-actions="true"]' && cur.getAttribute("data-mtm-row-actions") === "true") return cur;
        if (sel === '[data-component="sidebar"]' && cur.getAttribute("data-component") === "sidebar") return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    replaceChildren(...nodes) {
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    get lastElementChild() {
      return this.children.at(-1) ?? null;
    }
    getAttribute(k) {
      return this.attributes.get(k) ?? null;
    }
    hasAttribute(k) {
      return this.attributes.has(k);
    }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
    }
    removeAttribute(k) {
      this.attributes.delete(k);
    }
    appendChild(child) {
      if (child.parentElement) {
        child.parentElement.children = child.parentElement.children.filter((c) => c !== child);
      }
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    remove() {
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
        this.parentElement = null;
      }
    }
    set innerHTML(markup) {
      this._html = markup;
      this.children = [];
      if (markup.includes("mtm-sidebar-status-text")) {
        const textNode = new FakeEl("span");
        textNode.className = "mtm-sidebar-status-text";
        this.appendChild(textNode);
      }
    }
    get innerHTML() {
      return this._html;
    }
    querySelector(sel) {
      for (const c of this.children) {
        if (matches(c, sel)) return c;
        const deep = c.querySelector(sel);
        if (deep) return deep;
      }
      return null;
    }
  }

  function matches(el, sel) {
    if (sel.startsWith("a")) return el.tag === "a";
    if (sel.startsWith("[") && sel.endsWith("]")) return el.hasAttribute(sel.slice(1, -1));
    if (sel.startsWith(".")) return el.className.split(/\s+/).includes(sel.slice(1));
    return false;
  }

  function makeRow(id) {
    const row = new FakeEl("div");
    row.setAttribute("data-session-id", id);
    const link = new FakeEl("a");
    link.setAttribute("href", `/L3A/session/${id}`);
    const proj = new FakeEl("span");
    proj.setAttribute("data-mtm-inbox-project", "true");
    link.appendChild(proj);
    row.appendChild(link);
    return { row, link, proj, get host() { return link.querySelector("[data-mtm-host-badge]"); } };
  }

  const rWork = makeRow("s_work");
  const rReady = makeRow("s_ready");
  const rInput = makeRow("s_input");
  const rIdle = makeRow("s_idle");
  const cards = [rWork, rReady, rInput, rIdle];
  const rows = cards.map(({ row }) => row);

  const now = Date.now();
  const frames = [];
  const flushFrames = () => { for (const fn of frames.splice(0)) fn(); };
  const storage = new Map();
  let inboxEnabled = true;
  let applyConfig;
  const prevGlobals = {
    document: globalThis.document,
    window: globalThis.window,
    localStorage: globalThis.localStorage,
    MutationObserver: globalThis.MutationObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame
  };

  try {
    const docEl = new FakeEl("html");
    docEl.lang = "ru";
    const body = new FakeEl("body");
    const docListeners = new Map();
    globalThis.document = {
      documentElement: docEl,
      body,
      createElement: (tag) => new FakeEl(tag),
      querySelector: () => null,
      querySelectorAll: (sel) => (sel === '[data-component="sidebar"] [data-session-id]' ? rows : []),
      addEventListener: (type, fn) => {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type).add(fn);
      },
      removeEventListener: (type, fn) => {
        docListeners.get(type)?.delete(fn);
      }
    };
    const emitDoc = (type, ev) => {
      for (const fn of docListeners.get(type) ?? []) fn(ev);
    };
    globalThis.window = Object.assign(new EventTarget(), {
      innerWidth: 1280,
      innerHeight: 800,
      multitoolMod: {
        getConfig: async () => ({ behavior: {} }),
        onConfigChanged: (callback) => { applyConfig = callback; },
        getSharingState: async () => ({ deviceName: "kpad", multishef: { enabled: false } })
      },
      __multitoolModInboxEnabled: () => inboxEnabled,
      __multitoolModInbox: {
        getProjectForSession: (sid) => (sid === "s_ready" ? { name: "multitool-mod", worktree: "/repo/multitool-mod" } : null)
      },
      __multitoolModSidebarMetaHost: {
        sessions: new Map([
          [
            "s_work",
            {
              id: "s_work",
              directory: "/p",
              isWorking: true,
              hasQuestion: false,
              hasApproval: false,
              hasError: false,
              unseenCount: 0,
              updatedAt: now - 10_000,
              messages: [{ role: "user", providerID: "openai", modelID: "gpt-5.4", created: now - 51_000 }]
            }
          ],
          [
            "s_ready",
            {
              id: "s_ready",
              directory: "/p",
              title: "Show No Project Label in Chat Header",
              branch: "master",
              isWorking: false,
              hasQuestion: false,
              hasApproval: false,
              hasError: false,
              unseenCount: 1,
              updatedAt: now - 120_000,
              messages: [
                { role: "user", providerID: "openai", modelID: "gpt-5.4", created: now - 200_000 },
                { role: "assistant", providerID: "anthropic", modelID: "claude-sonnet-4-6", created: now - 120_000, completed: now - 115_000 }
              ]
            }
          ],
          [
            "s_input",
            {
              id: "s_input",
              directory: "/p",
              isWorking: false,
              hasQuestion: true,
              hasApproval: false,
              hasError: false,
              unseenCount: 0,
              updatedAt: now - 30_000,
              messages: [{ role: "assistant", providerID: "gigachat", modelID: "GigaChat-3.5", created: now - 30_000 }]
            }
          ],
          [
            "s_idle",
            {
              id: "s_idle",
              directory: "/p",
              isWorking: false,
              hasQuestion: false,
              hasApproval: false,
              hasError: false,
              unseenCount: 0,
              updatedAt: now - 9 * 60_000,
              messages: null
            }
          ]
        ]),
        fetchSessionMessages: async () => ({
          messages: [
            { role: "user", providerID: "openai", modelID: "gpt-5.4", created: now - 10 * 60_000 },
            { role: "assistant", providerID: "google", modelID: "gemini-3-pro", created: now - 9 * 60_000, completed: now - 9 * 60_000 }
          ],
          hasMore: false
        }),
        resolveModelName: (_p, m) => m
      }
    });
    globalThis.localStorage = {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v)
    };
    globalThis.MutationObserver = class {
      observe() {}
    };
    globalThis.requestAnimationFrame = (cb) => frames.push(cb);

    initMultishefPicker();
    const dispose = initSidebarMeta();
    try {
      flushFrames();
      // Wait for async fetchSessionMessages on s_idle
      await new Promise((r) => setTimeout(r, 20));
      flushFrames();

      assert.equal(docEl.getAttribute("data-mtm-sidebar-meta"), "true");
      assert.equal(rReady.host.getAttribute("data-mtm-host-badge"), "local");

      const workStatus = rWork.proj.querySelector("[data-mtm-sidebar-status]");
      assert.equal(workStatus.getAttribute("data-state"), "working");
      assert.match(workStatus.querySelector(".mtm-sidebar-status-text").textContent, /^Работает 5\d с$/);
      assert.match(workStatus.innerHTML, /mtm-sidebar-status-icon-working/);

      const readyStatus = rReady.proj.querySelector("[data-mtm-sidebar-status]");
      assert.equal(readyStatus.getAttribute("data-state"), "ready");
      assert.equal(readyStatus.querySelector(".mtm-sidebar-status-text").textContent, "Готово");
      assert.match(readyStatus.innerHTML, /rx="4\.25"/);

      const inputStatus = rInput.proj.querySelector("[data-mtm-sidebar-status]");
      assert.equal(inputStatus.getAttribute("data-state"), "input");
      assert.equal(inputStatus.querySelector(".mtm-sidebar-status-text").textContent, "Ввод");
      assert.match(inputStatus.innerHTML, /rx="4\.25"/);

      const idleStatus = rIdle.proj.querySelector("[data-mtm-sidebar-status]");
      assert.equal(idleStatus.getAttribute("data-state"), "idle");
      assert.equal(idleStatus.querySelector(".mtm-sidebar-status-text").textContent, "9 мин");

      // Multi-model stack on s_ready: openai behind (depth=1, z=1), anthropic on top (depth=0, z=2)
      const readyModels = rReady.host.querySelector("[data-mtm-sidebar-models]");
      assert.ok(readyModels);
      assert.match(readyModels.innerHTML, /data-depth="1" data-provider="openai" style="z-index:1"/);
      assert.match(readyModels.innerHTML, /data-depth="0" data-provider="anthropic" style="z-index:2"/);
      assert.equal(readyModels.hasAttribute("title"), false);

      // Background-fetched stack on s_idle: openai behind (depth=1), google on top (depth=0)
      const idleModels = rIdle.host.querySelector("[data-mtm-sidebar-models]");
      assert.ok(idleModels);
      assert.match(idleModels.innerHTML, /data-depth="1" data-provider="openai" style="z-index:1"/);
      assert.match(idleModels.innerHTML, /data-depth="0" data-provider="google" style="z-index:2"/);

      // Rich hover tooltip on s_ready
      emitDoc("pointerover", { target: rReady.link });
      await new Promise((r) => setTimeout(r, 290));
      const tip = body.querySelector("[data-mtm-chat-tooltip]");
      assert.ok(tip, "Expected rich chat tooltip to mount");
      assert.equal(tip.getAttribute("data-open"), "true");
      const tipTexts = [];
      const walkTexts = (el) => {
        if (el.textContent) tipTexts.push(el.textContent);
        for (const c of el.children) walkTexts(c);
      };
      walkTexts(tip);
      assert.ok(tipTexts.includes("Show No Project Label in Chat Header"));
      assert.ok(tipTexts.includes("multitool-mod"));
      assert.ok(tipTexts.includes("kpad"));
      assert.ok(tipTexts.includes("master"));
      assert.ok(tipTexts.includes("claude-sonnet-4-6"));
      assert.ok(tipTexts.includes("Ранее: gpt-5.4"));
      assert.ok(tipTexts.includes("Ответ готов · не прочитано"));

      // Escape closes tooltip immediately
      emitDoc("keydown", { key: "Escape" });
      assert.equal(tip.getAttribute("data-open"), "false");

      applyConfig({ behavior: { richChatTooltips: false } });
      emitDoc("pointerover", { target: rReady.link });
      await new Promise((r) => setTimeout(r, 290));
      assert.equal(tip.getAttribute("data-open"), "false");
      assert.equal(rReady.proj.querySelector("[data-mtm-sidebar-status]"), readyStatus);
      assert.equal(rReady.host.querySelector("[data-mtm-sidebar-models]"), readyModels);

      inboxEnabled = false;
      window.dispatchEvent(new Event("mtm-inbox-state-changed"));
      flushFrames();
      assert.equal(docEl.hasAttribute("data-mtm-sidebar-meta"), false);
      for (const { row, proj, host } of cards) {
        assert.equal(row.hasAttribute("data-mtm-session-state"), false);
        assert.equal(row.querySelector("[data-mtm-sidebar-status]"), null);
        assert.equal(row.querySelector("[data-mtm-sidebar-models]"), null);
        assert.equal(host, null);
        proj.remove();
      }

      applyConfig({ behavior: { richChatTooltips: true } });
      emitDoc("pointerover", { target: rReady.link });
      await new Promise((r) => setTimeout(r, 290));
      assert.equal(tip.getAttribute("data-open"), "true");
      tipTexts.length = 0;
      walkTexts(tip);
      for (const text of ["multitool-mod", "kpad", "claude-sonnet-4-6", "Ответ готов · не прочитано"]) {
        assert.ok(tipTexts.includes(text), `Expected ${text} in the tooltip with Inbox disabled`);
      }
      applyConfig({ behavior: { richChatTooltips: false } });
      assert.equal(tip.getAttribute("data-open"), "false");
      flushFrames();

      inboxEnabled = true;
      for (const { link, proj } of cards) link.appendChild(proj);
      window.dispatchEvent(new Event("mtm-inbox-state-changed"));
      flushFrames();
      assert.equal(docEl.getAttribute("data-mtm-sidebar-meta"), "true");
      assert.ok(rReady.proj.querySelector("[data-mtm-sidebar-status]"));
      assert.ok(rReady.host.querySelector("[data-mtm-sidebar-models]"));
    } finally {
      dispose?.();
    }
  } finally {
    globalThis.document = prevGlobals.document;
    globalThis.window = prevGlobals.window;
    globalThis.localStorage = prevGlobals.localStorage;
    globalThis.MutationObserver = prevGlobals.MutationObserver;
    globalThis.requestAnimationFrame = prevGlobals.requestAnimationFrame;
  }
});
