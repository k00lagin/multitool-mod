import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "electron") {
      return {
        url: "data:text/javascript,export const shell={};export const app={};export const BrowserWindow={};export const dialog={};",
        shortCircuit: true
      };
    }
    return nextResolve(specifier, context);
  }
});

const {
  extractIcnsPng,
  listProjectImageFiles,
  normalizeProjectIconKey,
  resolveProjectIcon,
  transformDialogEditProjectChunk,
  transformHomeProjectIconChunk,
  transformIndexProjectIconChunk,
  transformSessionFilesRootIconChunk
} = await import("../main/plugins/project-icons.mjs");
const { browseDirectoryPath, transformSidebarInboxChunk } = await import("../main/plugins/sidebar-inbox.mjs");
const { transformSidebarMetaChunk } = await import("../main/plugins/sidebar-meta.mjs");
const {
  createProjectIconEl,
  projectColor,
  projectMonogram,
  resetProjectIconCacheForTests
} = await import("../renderer/shared/project-icons.js");
const { mountProjectIconPicker } = await import("../renderer/shared/project-icon-picker.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOD_ROOT = path.resolve(__dirname, "..");

const TEST_SVG = `<svg viewBox="0 0 40 20"><rect width="40" height="20" fill="#CC3333"/></svg>`;

function writeRelFile(rootDir, relPath, content) {
  const target = path.join(rootDir, relPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

function makeFakePng(width, height) {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function readAsarAsset(asarPath, matcher) {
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
    const name = Object.keys(assets).find((k) => matcher(k, assets[k]));
    if (!name) return null;
    const node = assets[name];
    const buf = Buffer.alloc(node.size);
    fs.readSync(fd, buf, 0, node.size, 8 + headerSize + Number(node.offset));
    return { name, code: buf.toString("utf8") };
  } finally {
    fs.closeSync(fd);
  }
}

function checkValidEsmSyntax(code, label) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mtm-syntax-"));
  const tmpFile = path.join(tmpDir, `${label}.mjs`);
  try {
    fs.writeFileSync(tmpFile, code, "utf8");
    execFileSync(process.execPath, ["--check", tmpFile], { stdio: "pipe" });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test("projectMonogram matches gogigrav monogram rules across Latin, camelCase, digits, and Cyrillic", () => {
  const cases = {
    "sier-anket": "SA",
    _EqGwHw: "EG",
    bs: "B",
    "mfc-plus": "MP",
    "мой-проект": "МП",
    "app2": "A2",
    "---": "PR",
    "": "PR"
  };
  for (const [name, expected] of Object.entries(cases)) {
    assert.equal(projectMonogram(name), expected, `monogram for ${name}`);
  }
  assert.match(projectColor("gogigrav"), /^#[0-9A-F]{6}$/i);
});

test("resolveProjectIcon follows gogigrav priority, blocks path traversal, and skips corrupt icons", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mtm-proj-icon-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  writeRelFile(dir, "src/root.tsx", `links: [{rel: 'icon', href: '/brand.svg?version=2'}]`);
  writeRelFile(dir, "public/brand.svg", TEST_SVG);
  let res = resolveProjectIcon(dir, "");
  assert.equal(res.found, true);
  assert.equal(res.path, "public/brand.svg");

  writeRelFile(dir, "assets/logo.svg", TEST_SVG);
  res = resolveProjectIcon(dir, "");
  assert.equal(res.found, true);
  assert.equal(res.path, "assets/logo.svg");

  writeRelFile(dir, "t3.json", JSON.stringify({ iconPath: "public/brand.svg" }));
  res = resolveProjectIcon(dir, "");
  assert.equal(res.found, true);
  assert.equal(res.path, "public/brand.svg");

  // Explicit override takes precedence
  res = resolveProjectIcon(dir, "assets/logo.svg");
  assert.equal(res.found, true);
  assert.equal(res.path, "assets/logo.svg");

  // Missing override falls back cleanly to t3.json
  res = resolveProjectIcon(dir, "removed.png");
  assert.equal(res.found, true);
  assert.equal(res.path, "public/brand.svg");

  // Path traversal in t3.json and corrupt favicon.ico are ignored
  writeRelFile(dir, "t3.json", JSON.stringify({ iconPath: "../outside.svg" }));
  writeRelFile(dir, "favicon.ico", "broken icon");
  res = resolveProjectIcon(dir, "");
  assert.equal(res.found, true);
  assert.equal(res.path, "assets/logo.svg");
});

test("extractIcnsPng picks the best PNG rendition >= 40px", () => {
  const small = makeFakePng(8, 8);
  const medium = makeFakePng(64, 64);
  const huge = makeFakePng(512, 512);

  const chunks = [
    { type: "icp4", data: small },
    { type: "icp6", data: medium },
    { type: "ic09", data: huge }
  ];
  const totalLen = 8 + chunks.reduce((acc, c) => acc + 8 + c.data.length, 0);
  const icns = Buffer.alloc(totalLen);
  icns.write("icns", 0, "ascii");
  icns.writeUInt32BE(totalLen, 4);
  let offset = 8;
  for (const c of chunks) {
    icns.write(c.type, offset, "ascii");
    icns.writeUInt32BE(8 + c.data.length, offset + 4);
    c.data.copy(icns, offset + 8);
    offset += 8 + c.data.length;
  }

  const picked = extractIcnsPng(icns);
  assert.ok(picked);
  assert.equal(picked.readUInt32BE(16), 64);
  assert.equal(picked.readUInt32BE(20), 64);
});

test("listProjectImageFiles respects .gitignore in git repos and falls back in non-git folders", async (t) => {
  const gitDir = fs.mkdtempSync(path.join(os.tmpdir(), "mtm-proj-git-"));
  const plainDir = fs.mkdtempSync(path.join(os.tmpdir(), "mtm-proj-plain-"));
  t.after(() => {
    fs.rmSync(gitDir, { recursive: true, force: true });
    fs.rmSync(plainDir, { recursive: true, force: true });
  });

  execFileSync("git", ["init", "-b", "main"], { cwd: gitDir, stdio: "pipe" });
  writeRelFile(gitDir, "brand/logo.svg", TEST_SVG);
  writeRelFile(gitDir, "another.svg", TEST_SVG);
  writeRelFile(gitDir, ".gitignore", "ignored/\n");
  writeRelFile(gitDir, "ignored/hidden.svg", TEST_SVG);
  writeRelFile(gitDir, "readme.txt", "not an image");

  const gitRes = await listProjectImageFiles(gitDir);
  assert.equal(gitRes.ok, true);
  assert.deepEqual(gitRes.files, ["another.svg", "brand/logo.svg"]);

  writeRelFile(plainDir, "assets/icon.svg", TEST_SVG);
  writeRelFile(plainDir, "node_modules/pkg/skip.svg", TEST_SVG);
  const plainRes = await listProjectImageFiles(plainDir);
  assert.equal(plainRes.ok, true);
  assert.deepEqual(plainRes.files, ["assets/icon.svg"]);
});

test("all project-icon and sidebar-inbox chunk patches apply cleanly to stock app.asar and produce valid ESM", (t) => {
  const candidates = [
    path.resolve(MOD_ROOT, "..", "app", "resources", "_app.asar"),
    path.resolve(MOD_ROOT, "..", "app", "resources", "app.asar")
  ];
  const asarPath = candidates.find((p) => fs.existsSync(p));
  if (!asarPath) {
    t.skip("Stock app.asar not present alongside mod-src");
    return;
  }

  // 1) index-*.js: sidebar-inbox (editProject + Copy path) + sidebar-meta + project-icons
  const idx = readAsarAsset(asarPath, (k, n) => /^index-[^/]+\.js$/.test(k) && n.size > 100000);
  assert.ok(idx, "index bundle found");
  const inboxRes = transformSidebarInboxChunk(idx.code);
  assert.equal(inboxRes.applied, true, inboxRes.note);
  assert.match(inboxRes.note, /listedInSidebar foldedPathKey/);
  assert.match(inboxRes.code, /editProject:\s*\(directory\)/);
  assert.match(inboxRes.code, /session\.header\.open\.copyPath/);
  assert.match(inboxRes.code, /get copyPath\(\)/);
  assert.match(inboxRes.code, /const dirKey = foldedPathKey\(directory\);/);
  const metaRes = transformSidebarMetaChunk(inboxRes.code);
  assert.equal(metaRes.applied, true, metaRes.note);
  const idxIconRes = transformIndexProjectIconChunk(metaRes.code);
  assert.equal(idxIconRes.applied, true, idxIconRes.note);
  checkValidEsmSyntax(idxIconRes.code, "index-patched");

  // 2) session-*.js: FilesRoot project icon
  const sess = readAsarAsset(asarPath, (k) => /^session-[^/]+\.js$/.test(k));
  assert.ok(sess, "session bundle found");
  const sessIconRes = transformSessionFilesRootIconChunk(sess.code);
  assert.equal(sessIconRes.applied, true, sessIconRes.note);
  checkValidEsmSyntax(sessIconRes.code, "session-patched");

  // 3) home-*.js: recent projects icon
  const home = readAsarAsset(asarPath, (k) => /^home-[^/]+\.js$/.test(k));
  assert.ok(home, "home bundle found");
  const homeIconRes = transformHomeProjectIconChunk(home.code);
  assert.equal(homeIconRes.applied, true, homeIconRes.note);
  checkValidEsmSyntax(homeIconRes.code, "home-patched");

  // 4) dialog-edit-project-*.js: icon picker inside DialogEditProject
  const editDlg = readAsarAsset(asarPath, (k) => /^dialog-edit-project-[^/]+\.js$/.test(k));
  assert.ok(editDlg, "dialog-edit-project bundle found");
  const editDlgRes = transformDialogEditProjectChunk(editDlg.code);
  assert.equal(editDlgRes.applied, true, editDlgRes.note);
  checkValidEsmSyntax(editDlgRes.code, "dialog-edit-project-patched");
});

test("browseDirectoryPath returns canonical OS path casing and strips surrounding quotes", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mtm-browse-case-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const child = path.join(root, "MyMixedCaseProj");
  fs.mkdirSync(child, { recursive: true });
  const expected = fs.realpathSync.native(child);

  const quotedRes = browseDirectoryPath(`"${child}"`);
  assert.equal(quotedRes.exactIsDir, true);
  assert.equal(quotedRes.resolvedPath, expected);

  if (process.platform === "win32") {
    const lowerRes = browseDirectoryPath(child.toLowerCase());
    assert.equal(lowerRes.exactIsDir, true);
    assert.equal(lowerRes.resolvedPath, expected);

    const parentLowerRes = browseDirectoryPath(`${root.toLowerCase()}\\`);
    assert.equal(parentLowerRes.exactIsDir, true);
    assert.equal(parentLowerRes.entries.length, 1);
    assert.equal(parentLowerRes.entries[0].path, expected);
  }
});

class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.className = "";
    this.attrs = new Map();
    this.style = {};
    this.children = [];
    this.parentNode = null;
    this.listeners = new Map();
    this.textContent = "";
    this.innerHTML = "";
    this.value = "";
    this.disabled = false;
    this.hidden = false;
    this.classList = {
      add: (...cls) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        cls.forEach((c) => set.add(c));
        this.className = [...set].join(" ");
      },
      remove: (...cls) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        cls.forEach((c) => set.delete(c));
        this.className = [...set].join(" ");
      },
      toggle: (c, force) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        const has = set.has(c);
        const next = force === undefined ? !has : Boolean(force);
        if (next) set.add(c);
        else set.delete(c);
        this.className = [...set].join(" ");
        return next;
      },
      contains: (c) => this.className.split(/\s+/).includes(c)
    };
  }
  get parentElement() {
    return this.parentNode;
  }
  get firstChild() {
    return this.children[0] || null;
  }
  setAttribute(k, v) {
    this.attrs.set(k, String(v));
  }
  getAttribute(k) {
    return this.attrs.has(k) ? this.attrs.get(k) : null;
  }
  appendChild(child) {
    if (child.tagName === "#FRAGMENT") {
      for (const c of [...child.children]) this.appendChild(c);
      child.children = [];
      return child;
    }
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  replaceChildren(...nodes) {
    this.children = [];
    for (const n of nodes) this.appendChild(n);
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatch(type, ev = {}) {
    const event = {
      type,
      target: this,
      preventDefault() {},
      stopPropagation() {},
      ...ev
    };
    for (const fn of this.listeners.get(type) || []) {
      fn(event);
    }
  }
  querySelectorAll(sel) {
    const out = [];
    const cls = sel.startsWith(".") ? sel.slice(1) : null;
    const walk = (node) => {
      for (const c of node.children) {
        if (cls && c.classList.contains(cls)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
}

test("mountProjectIconPicker filters images, selects override, resets to automatic, and saves via IPC", async (t) => {
  resetProjectIconCacheForTests();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  const savedCalls = [];
  globalThis.document = {
    createElement: (tag) => new FakeElement(tag),
    createDocumentFragment: () => new FakeElement("#fragment")
  };
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    multitoolMod: {
      resolveProjectIcon: async (_worktree, override) => {
        if (override === "") {
          return { found: true, mode: "auto", override: "", resolvedPath: "favicon.svg", url: "/__mod__/project-icon?auto=1" };
        }
        return { found: true, mode: "auto", override: "", resolvedPath: "favicon.svg", url: "/__mod__/project-icon?auto=1" };
      },
      listProjectImages: async () => ({
        ok: true,
        files: ["assets/logo.svg", "favicon.svg", "docs/banner.png"]
      }),
      setProjectIcon: async (worktree, iconPath) => {
        savedCalls.push({ worktree, iconPath });
        return { ok: true, found: Boolean(iconPath), override: iconPath, url: "/__mod__/project-icon?saved=1", revision: 2 };
      },
      chooseProjectIconFile: async () => ({
        canceled: false,
        ok: true,
        path: "C:\\external\\custom.png",
        previewUrl: "/__mod__/project-icon?ext=1"
      })
    }
  };

  t.after(() => {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    resetProjectIconCacheForTests();
  });

  const host = new FakeElement("div");
  const picker = mountProjectIconPicker(host, {
    worktree: "C:\\Git\\demo",
    getProjectName: () => "demo",
    getLang: () => "ru"
  });

  await new Promise((r) => setTimeout(r, 15));

  // Initial list has 3 images
  let rows = host.querySelectorAll(".mtm-proj-picker-row");
  assert.equal(rows.length, 3);

  // Filter by "logo"
  const input = host.querySelector(".mtm-proj-picker-input");
  input.value = "logo";
  input.dispatch("input");
  rows = host.querySelectorAll(".mtm-proj-picker-row");
  assert.equal(rows.length, 1);

  // Click matching row -> selects "assets/logo.svg"
  rows[0].dispatch("click");
  const autoBtn = host.querySelector(".mtm-proj-picker-auto-btn");
  assert.equal(autoBtn.disabled, false);

  // Save persists "assets/logo.svg"
  const saveRes = await picker.save();
  assert.equal(saveRes.ok, true);
  assert.deepEqual(savedCalls, [{ worktree: "C:\\Git\\demo", iconPath: "assets/logo.svg" }]);

  // Clicking "Автоматически" resets to automatic and saves ""
  autoBtn.dispatch("click");
  assert.equal(autoBtn.disabled, true);
  const resetRes = await picker.save();
  assert.equal(resetRes.ok, true);
  assert.deepEqual(savedCalls[1], { worktree: "C:\\Git\\demo", iconPath: "" });

  // Confirm normalizeProjectIconKey handles Windows slashes/case
  assert.equal(normalizeProjectIconKey("C:\\Git\\Demo\\"), "c:/git/demo");

  // Confirm createProjectIconEl renders monogram when no icon URL is cached
  const badge = createProjectIconEl({ worktree: "", name: "мой-проект", icon: null }, 16);
  assert.equal(badge.textContent, "МП");
  picker.destroy();
});

test("header project badge and draft cards expose Edit and Copy path context menus in Sidebar Inbox", async (t) => {
  const { initSidebarInbox } = await import("../renderer/plugins/sidebar-inbox.js");

  class MiniEl extends FakeElement {
    constructor(tag = "div") {
      super(tag);
      this._connected = true;
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (!cur._connected) return false;
        cur = cur.parentNode;
      }
      return true;
    }
    get firstElementChild() {
      return this.children[0] || null;
    }
    get nextSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode.children.indexOf(this);
      return i >= 0 && i + 1 < this.parentNode.children.length ? this.parentNode.children[i + 1] : null;
    }
    get previousElementSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode.children.indexOf(this);
      return i > 0 ? this.parentNode.children[i - 1] : null;
    }
    hasAttribute(k) {
      return this.attrs.has(k);
    }
    removeAttribute(k) {
      this.attrs.delete(k);
    }
    insertBefore(node, ref) {
      if (node.parentNode) {
        const prevIdx = node.parentNode.children.indexOf(node);
        if (prevIdx >= 0) node.parentNode.children.splice(prevIdx, 1);
      }
      node.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, node);
      else this.children.push(node);
      return node;
    }
    remove() {
      this._connected = false;
      if (this.parentNode) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
        this.parentNode = null;
      }
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    getBoundingClientRect() {
      return { left: 40, top: 20, right: 200, bottom: 48, width: 160, height: 28 };
    }
    matches(sel) {
      for (const part of sel.split(",").map((s) => s.trim())) {
        if (part.startsWith(".") && this.classList.contains(part.slice(1))) return true;
        const attrMatch = part.match(/^([a-z0-9-]*)?\[([^\]=]+)(?:="([^"]*)")?\]$/i);
        if (attrMatch) {
          const [, tag, attr, val] = attrMatch;
          if (tag && this.tagName !== tag.toUpperCase()) continue;
          if (!this.hasAttribute(attr)) continue;
          if (val !== undefined && this.getAttribute(attr) !== val) continue;
          return true;
        }
      }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const parts = sel.trim().split(/\s+/);
      const walk = (node) => {
        for (const c of node.children) {
          if (parts.length === 1) {
            if (c.matches(parts[0])) out.push(c);
          } else if (c.matches(parts[parts.length - 1])) {
            let anc = c.parentNode;
            let matchedAnc = false;
            while (anc) {
              if (anc.matches(parts[0])) {
                matchedAnc = true;
                break;
              }
              anc = anc.parentNode;
            }
            if (matchedAnc) out.push(c);
          }
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
  }

  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: globalThis.navigator,
    MutationObserver: globalThis.MutationObserver,
    CustomEvent: globalThis.CustomEvent,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    sessionStorage: globalThis.sessionStorage,
    HTMLButtonElement: globalThis.HTMLButtonElement,
    Element: globalThis.Element
  };

  const docEl = new MiniEl("html");
  docEl.lang = "ru";
  const body = new MiniEl("body");
  docEl.appendChild(body);

  // Build header with [data-session-titlebar-owner] -> [data-titlebar-no-drag] -> [data-slot="session-title-child"]
  const owner = new MiniEl("div");
  owner.setAttribute("data-session-titlebar-owner", "owner-1");
  const chrome = new MiniEl("div");
  chrome.setAttribute("data-titlebar-no-drag", "");
  const titleChild = new MiniEl("span");
  titleChild.setAttribute("data-slot", "session-title-child");
  titleChild.textContent = "Chat title";
  chrome.appendChild(titleChild);
  owner.appendChild(chrome);
  body.appendChild(owner);

  // Build sidebar with top section & scroll container for drafts
  const sidebar = new MiniEl("div");
  sidebar.setAttribute("data-component", "sidebar");
  const topSection = new MiniEl("div");
  topSection.setAttribute("data-sidebar-section", "true");
  const searchBtn = new MiniEl("button");
  searchBtn.setAttribute("data-telemetry-owner", "command:file.open");
  topSection.appendChild(searchBtn);
  const scroll = new MiniEl("div");
  scroll.setAttribute("data-component", "sidebar-scroll");
  sidebar.appendChild(topSection);
  sidebar.appendChild(scroll);
  body.appendChild(sidebar);

  const editedProjects = [];
  const copiedTexts = [];
  const winListeners = new Map();
  const docListeners = new Map();

  const worktree = "C:\\Git\\demo";
  const encodedDir = Buffer.from(worktree, "utf8").toString("base64url");

  globalThis.HTMLButtonElement = MiniEl;
  globalThis.Element = MiniEl;
  globalThis.MutationObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.CustomEvent = class {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
  globalThis.requestAnimationFrame = (fn) => {
    fn();
    return 1;
  };
  globalThis.sessionStorage = {
    getItem: () => null,
    setItem() {},
    removeItem() {}
  };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      platform: "Win32",
      clipboard: {
        writeText: async (text) => {
          copiedTexts.push(text);
        }
      }
    }
  });
  globalThis.document = {
    documentElement: docEl,
    body,
    activeElement: null,
    hidden: false,
    createElement: (tag) => new MiniEl(tag),
    querySelector: (sel) => docEl.querySelector(sel),
    querySelectorAll: (sel) => docEl.querySelectorAll(sel),
    addEventListener: (t, fn) => {
      if (!docListeners.has(t)) docListeners.set(t, []);
      docListeners.get(t).push(fn);
    },
    removeEventListener: (t, fn) => {
      const list = docListeners.get(t);
      if (list) docListeners.set(t, list.filter((f) => f !== fn));
    }
  };
  globalThis.window = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    removeEventListener: (t, fn) => {
      const list = winListeners.get(t);
      if (list) winListeners.set(t, list.filter((f) => f !== fn));
    },
    dispatchEvent() {},
    __multitoolModRouter: {
      get: () => `/${encodedDir}/session/sess-1`,
      listen: () => () => {}
    },
    __multitoolModInbox: {
      getProjects: () => [{ worktree, name: "demo", icon: null }],
      getCurrentProjectWorktree: () => worktree,
      getProjectForSession: () => ({ worktree, name: "demo", icon: null }),
      getProjectForDirectory: () => ({ worktree, name: "demo", icon: null }),
      hasNoProjectChats: () => false,
      editProject: (dir) => {
        editedProjects.push(dir);
        return true;
      }
    },
    __multitoolModDrafts: {
      listDrafts: () => [
        {
          dirSlug: encodedDir,
          rawSessionId: "__mtm_draft_abc",
          sessionId: null,
          draftId: "abc",
          isHomeDraft: false,
          text: "Unsent draft text",
          parked: true
        }
      ],
      getDraftForSession: () => null
    },
    multitoolMod: {
      getConfig: async () => ({ behavior: { sidebarInbox: true } }),
      onConfigChanged: () => () => {}
    }
  };

  let dispose = null;
  t.after(() => {
    dispose?.();
    globalThis.window = prev.window;
    globalThis.document = prev.document;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: prev.navigator });
    globalThis.MutationObserver = prev.MutationObserver;
    globalThis.CustomEvent = prev.CustomEvent;
    globalThis.requestAnimationFrame = prev.requestAnimationFrame;
    globalThis.sessionStorage = prev.sessionStorage;
    globalThis.HTMLButtonElement = prev.HTMLButtonElement;
    globalThis.Element = prev.Element;
  });

  dispose = initSidebarInbox();
  await new Promise((r) => setTimeout(r, 10));

  // 1) Header project badge context menu -> "Редактировать" opens project edit dialog
  const headerBadge = owner.querySelector(".mtm-header-project-badge");
  assert.ok(headerBadge, "header project badge rendered");
  headerBadge.dispatch("contextmenu", { clientX: 120, clientY: 28 });

  let menu = body.querySelector(".mtm-context-menu");
  assert.ok(menu, "project context menu opened");
  let editBtn = menu.querySelector('[data-mtm-context-action="project.edit"]');
  assert.ok(editBtn, "Edit option present in project context menu");
  assert.equal(editBtn.querySelector(".mtm-context-menu-label").textContent, "Редактировать");
  editBtn.dispatch("click");
  assert.deepEqual(editedProjects, [worktree]);
  assert.equal(body.querySelector(".mtm-context-menu"), null, "context menu closed after click");

  // 2) Draft card context menu -> "Копировать путь" copies directory path
  const draftCard = scroll.querySelector(".mtm-inbox-draft-card");
  assert.ok(draftCard, "draft card rendered");
  draftCard.dispatch("contextmenu", { clientX: 90, clientY: 120 });

  menu = body.querySelector(".mtm-context-menu");
  assert.ok(menu, "draft context menu opened");
  const copyBtn = menu.querySelector('[data-mtm-context-action="chat.copy-path"]');
  assert.ok(copyBtn, "Copy path option present in draft context menu");
  assert.equal(copyBtn.querySelector(".mtm-context-menu-label").textContent, "Копировать путь");
  copyBtn.dispatch("click");
  assert.deepEqual(copiedTexts, [worktree]);
});
