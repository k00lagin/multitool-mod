import test from "node:test";
import assert from "node:assert/strict";

import {
  formatChatShortcutLabel,
  initSidebarInbox,
  isChatShortcutModKey,
  isPureChatShortcutMod,
  parseChatShortcutDigit
} from "../renderer/plugins/sidebar-inbox.js";

test("parseChatShortcutDigit and formatChatShortcutLabel map 1..9, 0 across Digit and Numpad keys", () => {
  assert.equal(parseChatShortcutDigit("Digit1"), 0);
  assert.equal(parseChatShortcutDigit("Digit9"), 8);
  assert.equal(parseChatShortcutDigit("Digit0"), 9);
  assert.equal(parseChatShortcutDigit("Numpad1"), 0);
  assert.equal(parseChatShortcutDigit("Numpad0"), 9);
  assert.equal(parseChatShortcutDigit("KeyN"), -1);
  assert.equal(parseChatShortcutDigit(""), -1);

  assert.deepEqual(
    Array.from({ length: 10 }, (_, i) => formatChatShortcutLabel(i, false)),
    ["Ctrl+1", "Ctrl+2", "Ctrl+3", "Ctrl+4", "Ctrl+5", "Ctrl+6", "Ctrl+7", "Ctrl+8", "Ctrl+9", "Ctrl+0"]
  );
  assert.deepEqual(
    Array.from({ length: 10 }, (_, i) => formatChatShortcutLabel(i, true)),
    ["⌘1", "⌘2", "⌘3", "⌘4", "⌘5", "⌘6", "⌘7", "⌘8", "⌘9", "⌘0"]
  );
  assert.equal(formatChatShortcutLabel(-1, false), "");
  assert.equal(formatChatShortcutLabel(10, false), "");

  assert.equal(isPureChatShortcutMod({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, false), true);
  assert.equal(isPureChatShortcutMod({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: true }, false), false);
  assert.equal(isPureChatShortcutMod({ ctrlKey: true, metaKey: false, altKey: true, shiftKey: false }, false), false);
  assert.equal(isPureChatShortcutMod({ ctrlKey: false, metaKey: true, altKey: false, shiftKey: false }, true), true);
  assert.equal(isChatShortcutModKey("ControlLeft", false), true);
  assert.equal(isChatShortcutModKey("ControlRight", false), true);
  assert.equal(isChatShortcutModKey("MetaLeft", true), true);
  assert.equal(isChatShortcutModKey("AltLeft", false), false);
});

class FakeEl {
  constructor(tag = "div") {
    this.tagName = tag.toUpperCase();
    this.tag = tag.toLowerCase();
    this.className = "";
    this.attributes = new Map();
    this.children = [];
    this.parentElement = null;
    this.textContent = "";
    this.value = "";
    this.style = {};
    this.listeners = new Map();
    this._rect = { left: 0, right: 260, top: 0, bottom: 50, width: 260, height: 50 };
    this._connected = true;
    this.clicked = 0;
  }

  get isConnected() {
    let cur = this;
    while (cur) {
      if (!cur._connected) return false;
      cur = cur.parentElement;
    }
    return true;
  }

  get hidden() {
    return this.hasAttribute("hidden");
  }

  set hidden(v) {
    if (v) this.setAttribute("hidden", "");
    else this.removeAttribute("hidden");
  }

  get firstChild() {
    return this.children[0] ?? null;
  }

  get firstElementChild() {
    return this.children[0] ?? null;
  }

  get previousElementSibling() {
    if (!this.parentElement) return null;
    const idx = this.parentElement.children.indexOf(this);
    return idx > 0 ? this.parentElement.children[idx - 1] : null;
  }

  get nextSibling() {
    if (!this.parentElement) return null;
    const idx = this.parentElement.children.indexOf(this);
    return idx >= 0 && idx + 1 < this.parentElement.children.length ? this.parentElement.children[idx + 1] : null;
  }

  get classList() {
    const el = this;
    return {
      add(...cls) {
        const set = new Set(el.className.split(/\s+/).filter(Boolean));
        for (const c of cls) set.add(c);
        el.className = [...set].join(" ");
      },
      remove(...cls) {
        const set = new Set(el.className.split(/\s+/).filter(Boolean));
        for (const c of cls) set.delete(c);
        el.className = [...set].join(" ");
      },
      toggle(c, force) {
        const has = el.className.split(/\s+/).includes(c);
        const next = force === undefined ? !has : Boolean(force);
        if (next) this.add(c);
        else this.remove(c);
      },
      contains(c) {
        return el.className.split(/\s+/).includes(c);
      }
    };
  }

  getBoundingClientRect() {
    return this._rect;
  }

  setAttribute(k, v) {
    this.attributes.set(k, String(v));
  }

  getAttribute(k) {
    return this.attributes.get(k) ?? null;
  }

  hasAttribute(k) {
    return this.attributes.has(k);
  }

  removeAttribute(k) {
    this.attributes.delete(k);
  }

  appendChild(child) {
    if (child.parentElement) {
      child.parentElement.children = child.parentElement.children.filter((c) => c !== child);
    }
    child.parentElement = this;
    child._connected = true;
    this.children.push(child);
    return child;
  }

  insertBefore(child, ref) {
    if (child.parentElement) {
      child.parentElement.children = child.parentElement.children.filter((c) => c !== child);
    }
    child.parentElement = this;
    child._connected = true;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx < 0) this.children.push(child);
    else this.children.splice(idx, 0, child);
    return child;
  }

  replaceChildren(...nodes) {
    for (const c of this.children) {
      c.parentElement = null;
      c._connected = false;
    }
    this.children = [];
    for (const n of nodes) this.appendChild(n);
  }

  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
    }
    this._connected = false;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }

  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }

  contains(other) {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  focus() {}

  click() {
    this.clicked += 1;
  }

  matches(selectorList) {
    return selectorList.split(",").some((part) => matchesComplex(this, part.trim()));
  }

  closest(selectorList) {
    let cur = this;
    while (cur) {
      if (cur.matches(selectorList)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selectorList) {
    const out = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matches(selectorList)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  querySelector(selectorList) {
    return this.querySelectorAll(selectorList)[0] ?? null;
  }
}

function matchesSimple(el, sel) {
  let rest = sel.trim();
  if (!rest) return false;

  // Tag at start
  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tagMatch) {
    if (el.tag !== tagMatch[0].toLowerCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }

  while (rest.length > 0) {
    if (rest.startsWith(".")) {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m) return false;
      if (!el.className.split(/\s+/).includes(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith("[")) {
      const end = rest.indexOf("]");
      if (end < 0) return false;
      const body = rest.slice(1, end);
      rest = rest.slice(end + 1);
      const eq = body.indexOf("=");
      if (eq < 0) {
        if (!el.hasAttribute(body)) return false;
      } else {
        const isContains = body[eq - 1] === "*";
        const attr = isContains ? body.slice(0, eq - 1) : body.slice(0, eq);
        const expected = body.slice(eq + 1).replace(/^["']|["']$/g, "");
        const actual = el.getAttribute(attr);
        if (isContains) {
          if (!actual || !actual.includes(expected)) return false;
        } else if (actual !== expected) {
          return false;
        }
      }
    } else {
      return false;
    }
  }
  return true;
}

function matchesComplex(el, sel) {
  const parts = sel.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return false;
  if (!matchesSimple(el, parts[parts.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = parts.length - 2; i >= 0; i--) {
    let found = false;
    while (cur) {
      if (matchesSimple(cur, parts[i])) {
        found = true;
        cur = cur.parentElement;
        break;
      }
      cur = cur.parentElement;
    }
    if (!found) return false;
  }
  return true;
}

function createKeyEvent(init) {
  const ev = {
    code: "",
    key: "",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    target: null,
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.propagationStopped = true;
    },
    ...init
  };
  return ev;
}

test("Sidebar Inbox shows Ctrl+1..9,0 hints on visible cards, navigates on press, and respects modal/picker/terminal/config guards", async () => {
  const prevGlobals = {
    document: globalThis.document,
    window: globalThis.window,
    sessionStorage: globalThis.sessionStorage,
    MutationObserver: globalThis.MutationObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame
  };

  try {
    const docEl = new FakeEl("html");
    docEl.lang = "ru";
    const body = new FakeEl("body");
    docEl.appendChild(body);

    const navDesktop = new FakeEl("nav");
    navDesktop.setAttribute("data-component", "sidebar-nav-desktop");
    navDesktop._rect = { left: 0, right: 260, top: 0, bottom: 700, width: 260, height: 700 };

    const sidebar = new FakeEl("div");
    sidebar.setAttribute("data-component", "sidebar");
    sidebar._rect = { left: 0, right: 260, top: 0, bottom: 700, width: 260, height: 700 };

    const scroll = new FakeEl("div");
    scroll.setAttribute("data-component", "sidebar-scroll");
    scroll._rect = { left: 0, right: 260, top: 50, bottom: 560, width: 260, height: 510 };

    navDesktop.appendChild(sidebar);
    sidebar.appendChild(scroll);
    body.appendChild(navDesktop);

    // 1 parked draft card at top + 11 chat cards (card 0 scrolled above viewport, cards 1..9 visible, card 10 visible as 11th)
    const draftCard = new FakeEl("div");
    draftCard.className = "mtm-inbox-draft-card";
    draftCard.setAttribute("data-mtm-draft-route", "/L3A/session?draft=abc");
    draftCard._rect = { left: 0, right: 260, top: 60, bottom: 100, width: 260, height: 40 };
    scroll.appendChild(draftCard);

    const makeSessionRow = (id, top) => {
      const row = new FakeEl("div");
      row.setAttribute("data-session-id", id);
      row._rect = { left: 0, right: 260, top, bottom: top + 40, width: 260, height: 40 };
      const link = new FakeEl("a");
      link.setAttribute("href", `/L3A/session/${id}`);
      row.appendChild(link);
      return row;
    };

    const scrolledAbove = makeSessionRow("s_above", 0); // top 0 < scroll.top (50)
    scroll.appendChild(scrolledAbove);

    const visibleSessions = [];
    for (let i = 1; i <= 10; i++) {
      const row = makeSessionRow(`s_${i}`, 105 + (i - 1) * 42);
      scroll.appendChild(row);
      visibleSessions.push(row);

      // Attach a nested child sub-session right after s_2 to ensure child rows are skipped
      if (i === 2) {
        const childWrap = new FakeEl("div");
        childWrap.className = "w-full";
        const childRow = makeSessionRow("s_2_child", 150);
        childWrap.appendChild(childRow);
        scroll.appendChild(childWrap);
      }
    }

    // Chat composer (normal focused element)
    const composerWrap = new FakeEl("div");
    composerWrap.setAttribute("data-component", "prompt-input");
    const composer = new FakeEl("div");
    composer.setAttribute("contenteditable", "true");
    composerWrap.appendChild(composer);
    body.appendChild(composerWrap);

    // Closed model picker popover (hidden)
    const modelPickerPop = new FakeEl("div");
    modelPickerPop.className = "mtm-mp-pop";
    modelPickerPop.setAttribute("role", "dialog");
    modelPickerPop.hidden = true;
    body.appendChild(modelPickerPop);

    // Terminal container
    const terminal = new FakeEl("div");
    terminal.setAttribute("data-component", "terminal");
    const termInput = new FakeEl("textarea");
    terminal.appendChild(termInput);
    body.appendChild(terminal);

    const winListeners = { capture: new Map(), bubble: new Map() };
    const docListeners = { capture: new Map(), bubble: new Map() };
    const addL = (bucket, type, fn, capture = false) => {
      const map = capture ? bucket.capture : bucket.bubble;
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
    };
    const remL = (bucket, type, fn, capture = false) => {
      const map = capture ? bucket.capture : bucket.bubble;
      map.get(type)?.delete(fn);
    };

    const emitKey = (type, init) => {
      const ev = createKeyEvent({ target: composer, ...init });
      for (const fn of [...(winListeners.capture.get(type) ?? [])]) fn(ev);
      if (!ev.propagationStopped) {
        for (const fn of [...(docListeners.capture.get(type) ?? [])]) fn(ev);
      }
      if (!ev.propagationStopped) {
        for (const fn of [...(docListeners.bubble.get(type) ?? [])]) fn(ev);
      }
      if (!ev.propagationStopped) {
        for (const fn of [...(winListeners.bubble.get(type) ?? [])]) fn(ev);
      }
      return ev;
    };

    const emitWin = (type, ev = {}) => {
      for (const fn of [...(winListeners.capture.get(type) ?? [])]) fn(ev);
      for (const fn of [...(winListeners.bubble.get(type) ?? [])]) fn(ev);
    };
    const emitDoc = (type, ev = {}) => {
      for (const fn of [...(docListeners.capture.get(type) ?? [])]) fn(ev);
      for (const fn of [...(docListeners.bubble.get(type) ?? [])]) fn(ev);
    };

    const frames = [];
    const flushFrames = () => {
      while (frames.length > 0) frames.shift()();
    };

    const navigatedRoutes = [];
    let applyConfig;
    let zoomResetCount = 0;

    globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    globalThis.MutationObserver = class {
      observe() {}
      disconnect() {}
    };
    globalThis.requestAnimationFrame = (cb) => frames.push(cb);

    globalThis.document = {
      documentElement: docEl,
      body,
      hidden: false,
      activeElement: composer,
      createElement: (tag) => new FakeEl(tag),
      querySelector: (sel) => docEl.querySelector(sel),
      querySelectorAll: (sel) => docEl.querySelectorAll(sel),
      addEventListener: (type, fn, capture) => addL(docListeners, type, fn, Boolean(capture)),
      removeEventListener: (type, fn, capture) => remL(docListeners, type, fn, Boolean(capture))
    };

    globalThis.window = {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener: (type, fn, capture) => addL(winListeners, type, fn, Boolean(capture)),
      removeEventListener: (type, fn, capture) => remL(winListeners, type, fn, Boolean(capture)),
      dispatchEvent() {},
      __multitoolModInbox: {
        getProjects: () => [],
        getProjectForSession: () => null,
        navigateToRoute: (route) => navigatedRoutes.push(route)
      },
      multitoolMod: {
        getConfig: async () => ({ behavior: { sidebarInbox: true } }),
        onConfigChanged: (cb) => {
          applyConfig = cb;
          return () => {};
        }
      }
    };

    // Simulate stock window bubble Ctrl+0 zoom reset listener
    window.addEventListener("keydown", (ev) => {
      if (ev.ctrlKey && ev.key === "0") {
        zoomResetCount += 1;
      }
    });

    const dispose = initSidebarInbox();
    try {
      flushFrames();

      // 1. Holding Ctrl in normal state (composer focused, model picker hidden) labels 10 visible cards: draft + s_1..s_9
      emitKey("keydown", { code: "ControlLeft", key: "Control", ctrlKey: true });
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), "Ctrl+1");
      assert.equal(scrolledAbove.getAttribute("data-mtm-chat-shortcut"), null);
      for (let i = 0; i < 8; i++) {
        assert.equal(visibleSessions[i].getAttribute("data-mtm-chat-shortcut"), `Ctrl+${i + 2}`);
      }
      assert.equal(visibleSessions[8].getAttribute("data-mtm-chat-shortcut"), "Ctrl+0");
      assert.equal(visibleSessions[9].getAttribute("data-mtm-chat-shortcut"), null, "11th visible card gets no shortcut");
      assert.equal(
        scroll.querySelector('[data-session-id="s_2_child"]').getAttribute("data-mtm-chat-shortcut"),
        null,
        "Nested child session row is skipped"
      );

      // 2. Pressing Ctrl+1 navigates to draft card; Ctrl+3 navigates to s_2; Ctrl+0 navigates to s_9 and blocks window zoom reset
      const ev1 = emitKey("keydown", { code: "Digit1", key: "1", ctrlKey: true });
      assert.equal(ev1.defaultPrevented, true);
      assert.equal(navigatedRoutes.at(-1), "/L3A/session?draft=abc");

      const ev3 = emitKey("keydown", { code: "Digit3", key: "3", ctrlKey: true });
      assert.equal(ev3.defaultPrevented, true);
      assert.equal(navigatedRoutes.at(-1), "/L3A/session/s_2");

      const ev0 = emitKey("keydown", { code: "Digit0", key: "0", ctrlKey: true });
      assert.equal(ev0.defaultPrevented, true);
      assert.equal(ev0.propagationStopped, true);
      assert.equal(navigatedRoutes.at(-1), "/L3A/session/s_9");
      assert.equal(zoomResetCount, 0, "Window zoom reset must not fire when Ctrl+0 switches to 10th chat");

      // 3. Releasing Ctrl clears all hints
      emitKey("keyup", { code: "ControlLeft", key: "Control", ctrlKey: false });
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), null);
      assert.equal(visibleSessions[0].getAttribute("data-mtm-chat-shortcut"), null);
      assert.equal(visibleSessions[8].getAttribute("data-mtm-chat-shortcut"), null);

      // 4. Ctrl+Shift+1 and Ctrl+Alt+1 are ignored and hide hints
      emitKey("keydown", { code: "ControlLeft", key: "Control", ctrlKey: true });
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), "Ctrl+1");
      const evShift = emitKey("keydown", { code: "Digit1", key: "1", ctrlKey: true, shiftKey: true });
      assert.equal(evShift.defaultPrevented, false);
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), null);
      const evAlt = emitKey("keydown", { code: "Digit1", key: "1", ctrlKey: true, altKey: true });
      assert.equal(evAlt.defaultPrevented, false);
      emitKey("keyup", { code: "ControlLeft", key: "Control", ctrlKey: false });

      // 5. Open Model Picker (.mtm-mp-pop without hidden) blocks hints and Ctrl+1..9,0
      const countBeforeModelPicker = navigatedRoutes.length;
      modelPickerPop.hidden = false;
      emitKey("keydown", { code: "ControlLeft", key: "Control", ctrlKey: true });
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), null);
      const evInMp = emitKey("keydown", { code: "Digit2", key: "2", ctrlKey: true });
      assert.equal(evInMp.defaultPrevented, false);
      assert.equal(navigatedRoutes.length, countBeforeModelPicker);
      emitKey("keyup", { code: "ControlLeft", key: "Control", ctrlKey: false });

      // Also verify Ctrl+M opening model picker while holding Ctrl immediately hides hints via microtask
      modelPickerPop.hidden = true;
      emitKey("keydown", { code: "ControlLeft", key: "Control", ctrlKey: true });
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), "Ctrl+1");
      modelPickerPop.hidden = false;
      emitKey("keydown", { code: "KeyM", key: "m", ctrlKey: true });
      await Promise.resolve();
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), null);
      modelPickerPop.hidden = true;
      emitKey("keyup", { code: "ControlLeft", key: "Control", ctrlKey: false });

      // 6. Open New Chat Palette (Ctrl+N) clears hints and blocks Ctrl+1..9 and Ctrl+0
      emitKey("keydown", { code: "ControlLeft", key: "Control", ctrlKey: true });
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), "Ctrl+1");
      emitKey("keydown", { code: "KeyN", key: "n", ctrlKey: true });
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), null);
      const countBeforePalette = navigatedRoutes.length;
      const evInPalette = emitKey("keydown", { code: "Digit0", key: "0", ctrlKey: true });
      assert.equal(evInPalette.defaultPrevented, false);
      assert.equal(navigatedRoutes.length, countBeforePalette);
      // Close palette via Escape
      emitKey("keydown", { code: "Escape", key: "Escape" });
      emitKey("keyup", { code: "ControlLeft", key: "Control", ctrlKey: false });

      // 7. Stock dialog blocks hints and navigation
      const stockDialog = new FakeEl("div");
      stockDialog.setAttribute("data-component", "dialog");
      body.appendChild(stockDialog);
      emitKey("keydown", { code: "ControlLeft", key: "Control", ctrlKey: true });
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), null);
      const evInDialog = emitKey("keydown", { code: "Digit1", key: "1", ctrlKey: true });
      assert.equal(evInDialog.defaultPrevented, false);
      stockDialog.remove();
      emitKey("keyup", { code: "ControlLeft", key: "Control", ctrlKey: false });

      // 8. Terminal focus blocks hints and navigation
      document.activeElement = termInput;
      emitKey("keydown", { code: "ControlLeft", key: "Control", ctrlKey: true, target: termInput });
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), null);
      const evInTerm = emitKey("keydown", { code: "Digit1", key: "1", ctrlKey: true, target: termInput });
      assert.equal(evInTerm.defaultPrevented, false);
      document.activeElement = composer;
      emitKey("keyup", { code: "ControlLeft", key: "Control", ctrlKey: false });

      // 9. Inline chat rename blocks hints and navigation
      visibleSessions[0].setAttribute("data-renaming", "");
      emitKey("keydown", { code: "ControlLeft", key: "Control", ctrlKey: true });
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), null);
      visibleSessions[0].removeAttribute("data-renaming");
      emitKey("keyup", { code: "ControlLeft", key: "Control", ctrlKey: false });

      // 10. Collapsed sidebar (width 0) blocks hints and navigation
      navDesktop._rect = { left: 0, right: 0, top: 0, bottom: 700, width: 0, height: 700 };
      emitKey("keydown", { code: "ControlLeft", key: "Control", ctrlKey: true });
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), null);
      const evClosed = emitKey("keydown", { code: "Digit1", key: "1", ctrlKey: true });
      assert.equal(evClosed.defaultPrevented, false);
      navDesktop._rect = { left: 0, right: 260, top: 0, bottom: 700, width: 260, height: 700 };
      emitKey("keyup", { code: "ControlLeft", key: "Control", ctrlKey: false });

      // 11. Scrolling sidebar while holding Ctrl updates badges to the newly visible viewport cards
      emitKey("keydown", { code: "ControlLeft", key: "Control", ctrlKey: true });
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), "Ctrl+1");
      assert.equal(visibleSessions[9].getAttribute("data-mtm-chat-shortcut"), null);
      // Scroll draftCard above viewport so s_1..s_10 become 1..9, 0
      draftCard._rect = { left: 0, right: 260, top: 0, bottom: 40, width: 260, height: 40 };
      emitDoc("scroll", { target: scroll });
      assert.equal(draftCard.getAttribute("data-mtm-chat-shortcut"), null);
      assert.equal(visibleSessions[0].getAttribute("data-mtm-chat-shortcut"), "Ctrl+1");
      assert.equal(visibleSessions[9].getAttribute("data-mtm-chat-shortcut"), "Ctrl+0");

      // Window blur clears hints
      emitWin("blur");
      assert.equal(visibleSessions[0].getAttribute("data-mtm-chat-shortcut"), null);

      // 12. Disabling Sidebar Inbox disables hints and navigation completely
      applyConfig({ behavior: { sidebarInbox: false } });
      flushFrames();
      emitKey("keydown", { code: "ControlLeft", key: "Control", ctrlKey: true });
      assert.equal(visibleSessions[0].getAttribute("data-mtm-chat-shortcut"), null);
      const countDisabled = navigatedRoutes.length;
      const evDisabled = emitKey("keydown", { code: "Digit1", key: "1", ctrlKey: true });
      assert.equal(evDisabled.defaultPrevented, false);
      assert.equal(navigatedRoutes.length, countDisabled);
    } finally {
      dispose?.();
    }
  } finally {
    globalThis.document = prevGlobals.document;
    globalThis.window = prevGlobals.window;
    globalThis.sessionStorage = prevGlobals.sessionStorage;
    globalThis.MutationObserver = prevGlobals.MutationObserver;
    globalThis.requestAnimationFrame = prevGlobals.requestAnimationFrame;
  }
});

test("New Chat Palette path mode: Enter only opens folders, Ctrl+Enter adds current path as project and opens chat", async () => {
  const prevGlobals = {
    document: globalThis.document,
    window: globalThis.window,
    sessionStorage: globalThis.sessionStorage,
    MutationObserver: globalThis.MutationObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame
  };

  try {
    const docEl = new FakeEl("html");
    docEl.lang = "ru";
    const body = new FakeEl("body");
    docEl.appendChild(body);

    const winListeners = { capture: new Map(), bubble: new Map() };
    const docListeners = { capture: new Map(), bubble: new Map() };
    const addL = (bucket, type, fn, capture = false) => {
      const map = capture ? bucket.capture : bucket.bubble;
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
    };
    const remL = (bucket, type, fn, capture = false) => {
      const map = capture ? bucket.capture : bucket.bubble;
      map.get(type)?.delete(fn);
    };

    const emitDocKey = (type, init) => {
      const ev = createKeyEvent(init);
      for (const fn of [...(winListeners.capture.get(type) ?? [])]) fn(ev);
      if (!ev.propagationStopped) {
        for (const fn of [...(docListeners.capture.get(type) ?? [])]) fn(ev);
      }
      if (!ev.propagationStopped) {
        for (const fn of [...(docListeners.bubble.get(type) ?? [])]) fn(ev);
      }
      return ev;
    };

    const emitEl = (el, type, init = {}) => {
      const ev = createKeyEvent({ target: el, ...init });
      for (const fn of [...(el.listeners.get(type) ?? [])]) fn(ev);
      return ev;
    };

    const flushMicrotasks = async (n = 6) => {
      for (let i = 0; i < n; i++) await Promise.resolve();
    };

    const listings = new Map([
      [
        "C:\\work\\",
        {
          ok: true,
          exactIsDir: true,
          directory: "C:\\work\\",
          listDirResolved: "C:\\work",
          resolvedPath: "C:\\work",
          parent: "C:\\",
          entries: [
            { name: "alpha", path: "C:\\work\\alpha", isGitRepo: true },
            { name: "beta", path: "C:\\work\\beta", isGitRepo: false }
          ]
        }
      ],
      [
        "C:\\work\\alpha\\",
        {
          ok: true,
          exactIsDir: true,
          directory: "C:\\work\\alpha\\",
          listDirResolved: "C:\\work\\alpha",
          resolvedPath: "C:\\work\\alpha",
          parent: "C:\\work\\",
          entries: [{ name: "sub", path: "C:\\work\\alpha\\sub", isGitRepo: false }]
        }
      ],
      [
        "C:\\work\\beta",
        {
          ok: true,
          exactIsDir: true,
          directory: "C:\\work\\",
          listDirResolved: "C:\\work",
          resolvedPath: "C:\\work\\beta",
          parent: "C:\\",
          entries: [{ name: "beta", path: "C:\\work\\beta", isGitRepo: false }]
        }
      ],
      [
        "C:\\work\\beta\\",
        {
          ok: true,
          exactIsDir: true,
          directory: "C:\\work\\beta\\",
          listDirResolved: "C:\\work\\beta",
          resolvedPath: "C:\\work\\beta",
          parent: "C:\\work\\",
          entries: []
        }
      ],
      [
        "Z:\\",
        {
          ok: true,
          exactIsDir: true,
          directory: "Z:\\",
          listDirResolved: "Z:\\",
          resolvedPath: "Z:\\",
          parent: null,
          entries: []
        }
      ],
      [
        "C:\\work\\missing",
        {
          ok: true,
          exactIsDir: false,
          directory: "C:\\work\\",
          listDirResolved: "C:\\work",
          resolvedPath: "C:\\work\\missing",
          parent: "C:\\",
          entries: []
        }
      ],
      [
        "~",
        {
          ok: true,
          exactIsDir: true,
          directory: "C:\\Users\\dev\\",
          listDirResolved: "C:\\Users\\dev",
          resolvedPath: "C:\\Users\\dev",
          parent: "C:\\Users\\",
          entries: [{ name: "Desktop", path: "C:\\Users\\dev\\Desktop", isGitRepo: false }]
        }
      ],
      [
        "~/Desktop/",
        {
          ok: true,
          exactIsDir: true,
          directory: "C:\\Users\\dev\\Desktop\\",
          listDirResolved: "C:\\Users\\dev\\Desktop",
          resolvedPath: "C:\\Users\\dev\\Desktop",
          parent: "C:\\Users\\dev\\",
          entries: []
        }
      ],
      [
        "C:",
        {
          ok: true,
          exactIsDir: true,
          directory: "C:\\",
          listDirResolved: "C:\\",
          resolvedPath: "C:\\",
          parent: null,
          entries: [{ name: "Users", path: "C:\\Users", isGitRepo: false }]
        }
      ],
      [
        "C:\\Users\\",
        {
          ok: true,
          exactIsDir: true,
          directory: "C:\\Users\\",
          listDirResolved: "C:\\Users",
          resolvedPath: "C:\\Users",
          parent: "C:\\",
          entries: []
        }
      ]
    ]);

    let deferredResolve = null;
    const openedProjects = [];

    globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    globalThis.MutationObserver = class {
      observe() {}
      disconnect() {}
    };
    globalThis.requestAnimationFrame = (cb) => cb();

    globalThis.document = {
      documentElement: docEl,
      body,
      hidden: false,
      activeElement: body,
      createElement: (tag) => new FakeEl(tag),
      querySelector: (sel) => docEl.querySelector(sel),
      querySelectorAll: (sel) => docEl.querySelectorAll(sel),
      addEventListener: (type, fn, capture) => addL(docListeners, type, fn, Boolean(capture)),
      removeEventListener: (type, fn, capture) => remL(docListeners, type, fn, Boolean(capture))
    };

    globalThis.window = {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener: (type, fn, capture) => addL(winListeners, type, fn, Boolean(capture)),
      removeEventListener: (type, fn, capture) => remL(winListeners, type, fn, Boolean(capture)),
      dispatchEvent() {},
      __multitoolModInbox: {
        getProjects: () => [],
        getCurrentProjectWorktree: () => null,
        openNewChatInProject: (dir) => openedProjects.push(dir),
        openNewChatNoProject: () => {},
        openNewChatInCurrentProject: () => {}
      },
      multitoolMod: {
        getConfig: async () => ({ behavior: { sidebarInbox: true } }),
        onConfigChanged: () => () => {},
        browsePath: async (raw) => {
          if (raw === "D:\\async-proj") {
            return new Promise((resolve) => {
              deferredResolve = resolve;
            });
          }
          return listings.get(raw) || { ok: false, exactIsDir: false, entries: [] };
        }
      }
    };

    const openPalette = () => {
      emitDocKey("keydown", { code: "KeyN", key: "n", ctrlKey: true });
      const backdrop = body.querySelector('[data-mtm-new-chat-palette="true"]');
      assert.ok(backdrop, "palette should open");
      const input = backdrop.querySelector(".mtm-cmd-input");
      const addBtn = backdrop.querySelector(".mtm-cmd-add-btn");
      const footer = backdrop.querySelector(".mtm-cmd-footer");
      return { backdrop, input, addBtn, footer };
    };

    const setPath = async (input, value) => {
      input.value = value;
      input.selectionStart = value.length;
      input.selectionEnd = value.length;
      emitEl(input, "input");
      await flushMicrotasks();
    };

    const dispose = initSidebarInbox();
    try {
      // 1. Enter immediately opens highlighted subfolder without needing arrow keys first
      let { input, addBtn, footer } = openPalette();
      await setPath(input, "C:\\work\\");
      assert.equal(addBtn.hidden, false);
      assert.match(addBtn.innerHTML, /Ctrl\+Enter/);
      assert.match(footer.querySelector(".mtm-cmd-hints").innerHTML, /Enter.*Открыть папку/);

      // IME Enter is ignored
      emitEl(input, "keydown", { key: "Enter", isComposing: true });
      assert.equal(input.value, "C:\\work\\");
      assert.equal(openedProjects.length, 0);

      // Plain Enter opens highlighted "alpha" folder, does NOT add project
      emitEl(input, "keydown", { key: "Enter" });
      await flushMicrotasks();
      assert.equal(input.value, "C:\\work\\alpha\\");
      assert.equal(openedProjects.length, 0);
      assert.ok(body.querySelector('[data-mtm-new-chat-palette="true"]'), "palette stays open");

      // 2. Highlighting ".." and pressing Ctrl+Enter still adds current path ("C:\work\alpha") as project and opens chat
      emitEl(input, "keydown", { key: "ArrowUp" });
      emitEl(input, "keydown", { key: "Enter", ctrlKey: true });
      await flushMicrotasks();
      assert.deepEqual(openedProjects, ["C:\\work\\alpha"]);
      assert.equal(body.querySelector('[data-mtm-new-chat-palette="true"]'), null, "palette closes on Ctrl+Enter");

      // 3. Exact directory without trailing slash: Enter opens folder instead of adding project; Ctrl+Enter adds project
      ({ input } = openPalette());
      await setPath(input, "C:\\work\\beta");
      emitEl(input, "keydown", { key: "Enter" });
      await flushMicrotasks();
      assert.equal(input.value, "C:\\work\\beta\\");
      assert.deepEqual(openedProjects, ["C:\\work\\alpha"]);

      // Inside empty folder (only ".." listed): plain Enter goes up to parent
      emitEl(input, "keydown", { key: "Enter" });
      await flushMicrotasks();
      assert.equal(input.value, "C:\\work\\");

      // Ctrl+Enter while subfolder "alpha" is highlighted adds current path "C:\work"
      emitEl(input, "keydown", { key: "Enter", ctrlKey: true });
      await flushMicrotasks();
      assert.deepEqual(openedProjects, ["C:\\work\\alpha", "C:\\work"]);

      // 4. Empty root drive (no entries, no ".."): Enter does nothing, Ctrl+Enter adds root
      ({ input } = openPalette());
      await setPath(input, "Z:\\");
      emitEl(input, "keydown", { key: "Enter" });
      await flushMicrotasks();
      assert.equal(openedProjects.length, 2, "plain Enter must not add empty root");
      assert.ok(body.querySelector('[data-mtm-new-chat-palette="true"]'));

      emitEl(input, "keydown", { key: "Enter", ctrlKey: true });
      await flushMicrotasks();
      assert.deepEqual(openedProjects, ["C:\\work\\alpha", "C:\\work", "Z:\\"]);

      // 5. Non-existent path: Ctrl+Enter does not add invalid directory
      ({ input, addBtn } = openPalette());
      await setPath(input, "C:\\work\\missing");
      assert.equal(addBtn.hidden, true);
      emitEl(input, "keydown", { key: "Enter", ctrlKey: true });
      await flushMicrotasks();
      assert.equal(openedProjects.length, 3);
      assert.ok(body.querySelector('[data-mtm-new-chat-palette="true"]'));

      // 6. Stepping into subfolder from "~" and "C:" preserves separator
      await setPath(input, "~");
      emitEl(input, "keydown", { key: "Enter" });
      await flushMicrotasks();
      assert.equal(input.value, "~/Desktop/");

      await setPath(input, "C:");
      emitEl(input, "keydown", { key: "Enter" });
      await flushMicrotasks();
      assert.equal(input.value, "C:\\Users\\");

      // 7. Instant Ctrl+Enter while browsePath is still pending awaits resolution and opens project
      input.value = "D:\\async-proj";
      emitEl(input, "input");
      emitEl(input, "keydown", { key: "Enter", ctrlKey: true });
      assert.equal(openedProjects.length, 3);
      deferredResolve({
        ok: true,
        exactIsDir: true,
        directory: "D:\\",
        listDirResolved: "D:\\",
        resolvedPath: "D:\\async-proj",
        parent: "D:\\",
        entries: []
      });
      await flushMicrotasks();
      assert.deepEqual(openedProjects, ["C:\\work\\alpha", "C:\\work", "Z:\\", "D:\\async-proj"]);
      assert.equal(body.querySelector('[data-mtm-new-chat-palette="true"]'), null);
    } finally {
      dispose?.();
    }
  } finally {
    globalThis.document = prevGlobals.document;
    globalThis.window = prevGlobals.window;
    globalThis.sessionStorage = prevGlobals.sessionStorage;
    globalThis.MutationObserver = prevGlobals.MutationObserver;
    globalThis.requestAnimationFrame = prevGlobals.requestAnimationFrame;
  }
});
