function applyEdits(code, edits) {
  for (const [label, anchor] of edits) {
    const matches = [...code.matchAll(new RegExp(anchor.source, `${anchor.flags}g`))];
    if (matches.length !== 1) {
      return { applied: false, code, note: `Expected one ${label} anchor, found ${matches.length}` };
    }
  }
  let patched = code;
  for (const [, anchor, replacer] of edits) {
    patched = patched.replace(anchor, replacer);
  }
  return { applied: true, code: patched };
}

function patchIndexChunk(code) {
  if (!code.includes("function MementoSurface(") || !code.includes("browserPanel:")) {
    return { skipped: true };
  }

  const helperBlock = `
const [__mtmMeetingsInPanel, __setMtmMeetingsInPanel] = createSignal(true);
__subscribeMtmMeetingsPanel(__setMtmMeetingsInPanel);
const __MtmMeetingsPanelCtx = createContext(false);
const [__mtmMeetingsRoute, __setMtmMeetingsRoute] = createStore({
  id: void 0,
  recording: false
});
const [__mtmMeetingsPanelOpenCount, __setMtmMeetingsPanelOpenCount] = createSignal(0);
const __mtmMeetingsOpeners = [];
let __mtmPendingOpenMeetings = false;

function __mtmRegisterMeetingsOpener(fn) {
  __mtmMeetingsOpeners.push(fn);
  if (__mtmPendingOpenMeetings) {
    __mtmPendingOpenMeetings = false;
    queueMicrotask(() => {
      try {
        fn();
      } catch {
      }
    });
  }
  return () => {
    const idx = __mtmMeetingsOpeners.lastIndexOf(fn);
    if (idx !== -1) __mtmMeetingsOpeners.splice(idx, 1);
  };
}

function __mtmTriggerMeetingsPanelOpen() {
  const fn = __mtmMeetingsOpeners[__mtmMeetingsOpeners.length - 1];
  if (fn) {
    __mtmPendingOpenMeetings = false;
    fn();
    return true;
  }
  __mtmPendingOpenMeetings = true;
  return false;
}

function __mtmGoMeetingsList(navigate, inPanel) {
  if (inPanel || __mtmMeetingsInPanel()) {
    __setMtmMeetingsRoute({ id: void 0, recording: false });
    return;
  }
  navigate("/memento");
}

function __MtmMeetingsPanelToggle(props) {
  const memento = useMemento();
  const language = useLanguage();
  const label = () => language.locale() === "ru" ? "Встречи" : "Meetings";
  const opened = () => Boolean(props.view?.meetingsPanel?.opened());
  const recording = () => Boolean(memento.live.recording);
  const unread = () =>
    !memento.visible() &&
    memento.library.meetings.some((m) => memento.state.preferences[m.id]?.unread);

  return createComponent(Show, {
    get when() {
      return __mtmMeetingsInPanel() && memento.state.available && Boolean(props.view?.meetingsPanel);
    },
    get children() {
      return createComponent(Tooltip, {
        get value() {
          return label();
        },
        placement: "bottom",
        get children() {
          return createComponent(
            Button,
            mergeProps$1(
              {
                variant: "ghost",
                size: "icon-lg",
                "class": "relative mtm-meetings-toggle-btn",
                get active() {
                  return opened();
                }
              },
              () => actionAttributes("navigation.meetings.toggle", "chat"),
              {
                onClick: () => props.view?.meetingsPanel?.toggle(),
                get ["aria-label"]() {
                  return label();
                },
                get ["aria-expanded"]() {
                  return opened();
                },
                "aria-controls": "files-panel",
                get children() {
                  return [
                    createComponent(Icon, {
                      size: "small",
                      name: "calendar"
                    }),
                    createComponent(Show, {
                      get when() {
                        return recording();
                      },
                      get children() {
                        const dot = document.createElement("span");
                        dot.className = "mtm-meetings-toggle-dot mtm-meetings-toggle-dot-recording";
                        dot.setAttribute("aria-hidden", "true");
                        return dot;
                      }
                    }),
                    createComponent(Show, {
                      get when() {
                        return unread() && !recording();
                      },
                      get children() {
                        const dot = document.createElement("span");
                        dot.className = "mtm-meetings-toggle-dot mtm-meetings-toggle-dot-unread";
                        dot.setAttribute("aria-hidden", "true");
                        return dot;
                      }
                    })
                  ];
                }
              }
            )
          );
        }
      });
    }
  });
}

function __MtmMeetingsTabStrip(props) {
  const memento = useMemento();
  const language = useLanguage();
  const ru = () => language.locale() === "ru";
  const currentMeeting = createMemo(() => {
    if (!__mtmMeetingsRoute.id || __mtmMeetingsRoute.recording) return void 0;
    return memento.library.meetings.find((m) => m.id === __mtmMeetingsRoute.id);
  });
  const activeTabTitle = createMemo(() => {
    if (__mtmMeetingsRoute.recording) {
      return memento.recordingName() || (ru() ? "Текущая встреча" : "Current meeting");
    }
    const m = currentMeeting();
    return m ? memento.meetingTitle(m) : void 0;
  });
  const isList = () => !activeTabTitle();
  const listLabel = () => (ru() ? "Встречи" : "Meetings");
  const expandLabel = () =>
    props.expanded
      ? ru()
        ? "Свернуть встречи"
        : "Restore meetings"
      : ru()
        ? "Развернуть на весь чат"
        : "Expand to full chat";
  const closeLabel = () => (ru() ? "Закрыть панель" : "Close panel");
  const goList = () => __setMtmMeetingsRoute({ id: void 0, recording: false });

  const root = document.createElement("div");
  root.setAttribute("data-component", "tabs");
  root.setAttribute("data-variant", "normal");
  root.setAttribute("data-orientation", "horizontal");
  root.className = "!h-auto shrink-0";

  const row = document.createElement("div");
  row.className =
    "sticky top-0 shrink-0 flex items-center after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-[light-dark(var(--deslop-primary-10),var(--border-weaker-base))]";

  const list = document.createElement("div");
  list.setAttribute("data-slot", "tabs-list");
  list.setAttribute("data-browser-tabs", "");
  list.setAttribute("data-titlebar-no-drag", "");
  list.className = "min-w-0";

  const listWrap = document.createElement("div");
  listWrap.setAttribute("data-slot", "tabs-trigger-wrapper");
  listWrap.setAttribute("data-value", "meetings");
  const listBtn = document.createElement("button");
  listBtn.type = "button";
  listBtn.setAttribute("data-slot", "tabs-trigger");
  listBtn.addEventListener("click", goList);
  const listInner = document.createElement("div");
  listInner.className = "flex items-center gap-1.5 min-w-0";
  insert(listInner, createComponent(Icon, { name: "calendar", size: "small" }), null);
  const listText = document.createElement("span");
  insert(listText, listLabel);
  listInner.appendChild(listText);
  listBtn.appendChild(listInner);
  listWrap.appendChild(listBtn);
  list.appendChild(listWrap);

  createRenderEffect(() => {
    setAttribute(listBtn, "data-selected", isList() ? "" : void 0);
    setAttribute(listBtn, "aria-selected", isList() ? "true" : "false");
  });

  insert(
    list,
    createComponent(Show, {
      get when() {
        return activeTabTitle();
      },
      children: (titleAcc) => {
        const chip = document.createElement("div");
        chip.setAttribute("data-file-chip", "");
        chip.setAttribute("data-file-tab", "");
        chip.className = "h-full flex items-center";

        const chipInner = document.createElement("div");
        chipInner.className = "relative min-w-0 flex-1 self-stretch flex items-center";

        const wrap = document.createElement("div");
        wrap.setAttribute("data-slot", "tabs-trigger-wrapper");

        const btn = document.createElement("button");
        btn.type = "button";
        btn.setAttribute("data-slot", "tabs-trigger");
        btn.setAttribute("data-selected", "");
        btn.setAttribute("aria-selected", "true");

        const content = document.createElement("div");
        content.className = "flex items-center gap-1.5 min-w-0";
        const labelEl = document.createElement("span");
        labelEl.setAttribute("data-tab-label", "");
        insert(labelEl, () => titleAcc());
        content.appendChild(labelEl);
        btn.appendChild(content);

        const closeWrap = document.createElement("div");
        closeWrap.setAttribute("data-slot", "tabs-trigger-close-button");
        insert(
          closeWrap,
          createComponent(IconButton, {
            icon: "close-small",
            variant: "ghost",
            "class": "file-chip-close",
            onClick: (ev) => {
              ev.stopPropagation();
              goList();
            },
            get ["aria-label"]() {
              return ru() ? "К списку встреч" : "Back to meetings";
            }
          })
        );

        wrap.appendChild(btn);
        wrap.appendChild(closeWrap);
        chipInner.appendChild(wrap);
        chip.appendChild(chipInner);
        return chip;
      }
    }),
    null
  );

  const actions = document.createElement("div");
  actions.className = "flex min-w-fit flex-1 items-center gap-0.5 self-stretch pl-1 pr-1.5";
  const spacer = document.createElement("div");
  spacer.className = "flex-1";
  actions.appendChild(spacer);

  insert(
    actions,
    createComponent(Tooltip, {
      get value() {
        return expandLabel();
      },
      placement: "bottom",
      get children() {
        return createComponent(
          Button,
          mergeProps$1(
            {
              type: "button",
              variant: "ghost",
              size: "icon-lg",
              get icon() {
                return props.expanded ? "arrows-in" : "arrows-out";
              },
              get ["aria-label"]() {
                return expandLabel();
              },
              get ["aria-pressed"]() {
                return props.expanded;
              }
            },
            () => actionAttributes("meetings.panel.expand", "meeting"),
            {
              get onClick() {
                return props.onExpand;
              }
            }
          )
        );
      }
    }),
    null
  );

  insert(
    actions,
    createComponent(Tooltip, {
      get value() {
        return closeLabel();
      },
      placement: "bottom",
      get children() {
        return createComponent(
          Button,
          mergeProps$1(
            {
              type: "button",
              variant: "ghost",
              size: "icon-lg",
              icon: "close",
              get ["aria-label"]() {
                return closeLabel();
              }
            },
            () => actionAttributes("meetings.panel.close", "meeting"),
            {
              get onClick() {
                return props.onClosePanel;
              }
            }
          )
        );
      }
    }),
    null
  );

  row.appendChild(list);
  row.appendChild(actions);
  root.appendChild(row);
  return root;
}

function __MtmMeetingsPanelBody(props) {
  createEffect(() => {
    __setMtmMeetingsPanelOpenCount((n) => n + 1);
    onCleanup(() => __setMtmMeetingsPanelOpenCount((n) => Math.max(0, n - 1)));
  });

  const hasDetail = () => Boolean(__mtmMeetingsRoute.id || __mtmMeetingsRoute.recording);

  return createComponent(__MtmMeetingsPanelCtx.Provider, {
    value: true,
    get children() {
      const container = document.createElement("div");
      container.className = "mtm-meetings-panel-root relative min-w-0 h-full flex-1 flex flex-col overflow-hidden bg-background-base";

      if (props.PanelTop) {
        insert(
          container,
          createComponent(props.PanelTop, {
            get docked() {
              return props.docked;
            },
            get children() {
              return createComponent(__MtmMeetingsTabStrip, {
                get expanded() {
                  return props.expanded;
                },
                get onExpand() {
                  return props.onExpand;
                },
                get onClosePanel() {
                  return props.onClosePanel;
                }
              });
            }
          }),
          null
        );
      }

      const bar = document.createElement("div");
      bar.className = "mtm-meetings-panel-bar";
      const barLeft = document.createElement("div");
      barLeft.className = "mtm-meetings-panel-bar-left";
      const barRight = document.createElement("div");
      barRight.className = "mtm-meetings-panel-bar-right";

      insert(
        barLeft,
        createComponent(Show, {
          get when() {
            return hasDetail();
          },
          get children() {
            return createComponent(MementoTitle, {});
          }
        })
      );
      insert(barRight, createComponent(MementoHeader, {}));
      bar.appendChild(barLeft);
      bar.appendChild(barRight);

      const surfaceWrap = document.createElement("div");
      surfaceWrap.className = "mtm-meetings-panel-surface flex-1 min-h-0 overflow-hidden";
      insert(surfaceWrap, createComponent(MementoSurface, {}));

      container.appendChild(bar);
      container.appendChild(surfaceWrap);
      return container;
    }
  });
}

if (typeof window !== "undefined") {
  window.__mtmMeetings = {
    isEnabled: __mtmMeetingsInPanel,
    registerOpener: __mtmRegisterMeetingsOpener,
    Toggle: __MtmMeetingsPanelToggle,
    PanelBody: __MtmMeetingsPanelBody
  };
}
`;

  const edits = [
    [
      "MementoProvider context helpers",
      /const delay = \(ms2\) => new Promise\(\(resolve2\) => setTimeout\(resolve2, ms2\)\);/,
      (m) => `${m}${helperBlock}`
    ],
    [
      "layout sidePanelOpened/filesPanelOpened",
      /const sidePanelOpened = createMemo\(\(\) => panel\(\)\.opened\);\r?\n        const filesPanelOpened = createMemo\(\(\) => panel\(\)\.opened && panel\(\)\.mode !== "browser"\);\r?\n        const browserPanelOpened = createMemo\(\(\) => panel\(\)\.opened && panel\(\)\.mode === "browser"\);/,
      () => `const sidePanelOpened = createMemo(() => panel().opened && (panel().mode !== "meetings" || __mtmMeetingsInPanel()));
        const filesPanelOpened = createMemo(() => panel().opened && panel().mode !== "browser" && panel().mode !== "meetings");
        const browserPanelOpened = createMemo(() => panel().opened && panel().mode === "browser");
        const meetingsPanelOpened = createMemo(() => __mtmMeetingsInPanel() && panel().opened && panel().mode === "meetings");`
    ],
    [
      "layout view meetingsPanel",
      /(browserPanel: \{\r?\n            opened: browserPanelOpened,\r?\n            open\(\) \{\r?\n              setPanel\(true, "browser"\);\r?\n            \},\r?\n            close\(\) \{\r?\n              if \(browserPanelOpened\(\)\) setPanel\(false, "browser"\);\r?\n            \},\r?\n            toggle\(\) \{\r?\n              setPanel\(!browserPanelOpened\(\), "browser"\);\r?\n            \}\r?\n          \},)/,
      (m) => `${m}
          meetingsPanel: {
            opened: meetingsPanelOpened,
            open() {
              if (!__mtmMeetingsInPanel()) return;
              setPanel(true, "meetings");
            },
            close() {
              if (panel().opened && panel().mode === "meetings") setPanel(false, "meetings");
            },
            toggle() {
              if (!__mtmMeetingsInPanel()) return;
              setPanel(!meetingsPanelOpened(), "meetings");
            }
          },`
    ],
    [
      "memento system silent toast",
      /label: translate\$2\("meetings\.recording\.openCurrent"\),\r?\n          onClick: \(\) => navigate\("\/memento\?recording=1"\)/,
      () => `label: translate$2("meetings.recording.openCurrent"),
          onClick: () => {
            if (__mtmMeetingsInPanel()) {
              __setMtmMeetingsRoute({ id: void 0, recording: true });
              if (location2.pathname === "/memento") {
                __mtmPendingOpenMeetings = true;
                navigate("/");
              } else {
                __mtmTriggerMeetingsPanelOpen();
              }
            } else {
              navigate("/memento?recording=1");
            }
          }`
    ],
    [
      "memento open2",
      /const open2 = \(id2\) => \{\r?\n      if \(id2 && state2\.preferences\[id2\]\?\.unread\) preference\(id2, "unread", false\);\r?\n      track2\("workspace_opened"\);\r?\n      navigate\(`\/memento\$\{id2 \? `\?id=\$\{encodeURIComponent\(id2\)\}` : ""\}`\);\r?\n      action\(id2 \? "open" : "home", id2 \? \{\r?\n        id: id2\r?\n      \} : \{\}\);\r?\n    \};/,
      () => `const open2 = (id2) => {
      if (id2 && state2.preferences[id2]?.unread) preference(id2, "unread", false);
      track2("workspace_opened");
      if (__mtmMeetingsInPanel()) {
        __setMtmMeetingsRoute({ id: id2 || void 0, recording: false });
        if (location2.pathname === "/memento") {
          __mtmPendingOpenMeetings = true;
          navigate("/");
        } else {
          __mtmTriggerMeetingsPanelOpen();
        }
      } else {
        navigate(\`/memento\${id2 ? \`?id=\${encodeURIComponent(id2)}\` : ""}\`);
      }
      action(id2 ? "open" : "home", id2 ? {
        id: id2
      } : {});
    };`
    ],
    [
      "memento record start navigation",
      /if \(location2\.pathname === "\/memento"\) navigate\("\/memento\?recording=1"\);/,
      () => `if (__mtmMeetingsInPanel()) {
        if (__mtmMeetingsPanelOpenCount() > 0) __setMtmMeetingsRoute({ id: void 0, recording: true });
      } else if (location2.pathname === "/memento") navigate("/memento?recording=1");`
    ],
    [
      "memento record error navigation",
      /if \(location2\.pathname === "\/memento" && location2\.search\.includes\("recording="\)\) navigate\("\/memento"\);/,
      () => `if (__mtmMeetingsInPanel() && __mtmMeetingsRoute.recording) __setMtmMeetingsRoute({ id: void 0, recording: false });
        else if (location2.pathname === "/memento" && location2.search.includes("recording=")) navigate("/memento");`
    ],
    [
      "memento visible & redirect effect",
      /const visible = \(\) => location2\.pathname === "\/memento";/,
      () => `const visible = () => location2.pathname === "/memento" || (__mtmMeetingsInPanel() && __mtmMeetingsPanelOpenCount() > 0);
    createEffect(() => {
      if (!__mtmMeetingsInPanel() || location2.pathname !== "/memento") return;
      const sp = new URLSearchParams(location2.search);
      const idParam = sp.get("id") || void 0;
      const recParam = Boolean(sp.get("recording"));
      __setMtmMeetingsRoute({ id: idParam, recording: recParam });
      __mtmPendingOpenMeetings = true;
      navigate("/", { replace: true });
    });`
    ],
    [
      "memento openRecording",
      /openRecording\(\) \{\r?\n        if \(!live2\.recording\) return;\r?\n        navigate\("\/memento\?recording=1"\);\r?\n      \},/,
      () => `openRecording() {
        if (!live2.recording) return;
        if (__mtmMeetingsInPanel()) {
          __setMtmMeetingsRoute({ id: void 0, recording: true });
          if (location2.pathname === "/memento") {
            __mtmPendingOpenMeetings = true;
            navigate("/");
          } else {
            __mtmTriggerMeetingsPanelOpen();
          }
          return;
        }
        navigate("/memento?recording=1");
      },`
    ],
    [
      "MementoPage panel support",
      /function MementoPage\(\) \{\r?\n  const \[params\] = useSearchParams\(\);\r?\n  const meeting = \(\) => typeof params\.id === "string" \? params\.id : void 0;\r?\n  let scroller;\r?\n  createEffect\(on\$1\(\(\) => \[params\.id, params\.recording\], \(\) => \{\r?\n    if \(scroller\) scroller\.scrollTop = 0;\r?\n    setTitlebarDivider\(false\);\r?\n  \}\)\);\r?\n  onCleanup\(\(\) => setTitlebarDivider\(false\)\);\r?\n  onMount\(loadAvatars\);\r?\n  return \(\r?\n    \/\/ The chats' own scroll view: the same thumb in every section\.\r?\n    createComponent\(ScrollView, \{\r?\n      viewportRef: \(el\) => scroller = el,\r?\n      "class": "content-pane size-full bg-background-base text-text-strong",\r?\n      onScroll: \(event\) => setTitlebarDivider\(reachedTop\(event\.currentTarget, event\.currentTarget\.firstElementChild\)\),/,
      () => `function MementoPage() {
  const __mtmPanel = useContext(__MtmMeetingsPanelCtx);
  const [__rawParams] = useSearchParams();
  const params = __mtmPanel ? __mtmMeetingsRoute : __rawParams;
  const meeting = () => typeof params.id === "string" ? params.id : void 0;
  let scroller;
  createEffect(on$1(() => [params.id, params.recording], () => {
    if (scroller) scroller.scrollTop = 0;
    if (!__mtmPanel) setTitlebarDivider(false);
  }));
  onCleanup(() => {
    if (!__mtmPanel) setTitlebarDivider(false);
  });
  onMount(loadAvatars);
  return (
    createComponent(ScrollView, {
      viewportRef: (el) => scroller = el,
      "class": "content-pane size-full bg-background-base text-text-strong",
      onScroll: (event) => {
        if (!__mtmPanel) setTitlebarDivider(reachedTop(event.currentTarget, event.currentTarget.firstElementChild));
      },`
    ],
    [
      "Meeting missing/remove panel support",
      /function Meeting\(props\) \{\r?\n  const memento = useMemento\(\);\r?\n  const dialog = useDialog\(\);\r?\n  const navigate = useNavigate\(\);\r?\n  const tab = \(\) => memento\.state\.tab;\r?\n  const meeting = \(\) => memento\.library\.meetings\.find\(\(item2\) => item2\.id === props\.id\);\r?\n  const missing = createMemo\(\(\) => memento\.library\.loaded && !meeting\(\)\);\r?\n  createEffect\(\(\) => \{\r?\n    if \(!missing\(\)\) return;\r?\n    void memento\.refreshLibrary\(\)\.then\(\(\) => \{\r?\n      if \(missing\(\)\) navigate\("\/memento"\);\r?\n    \}\);\r?\n  \}\);/,
      () => `function Meeting(props) {
  const __mtmPanel = useContext(__MtmMeetingsPanelCtx);
  const memento = useMemento();
  const dialog = useDialog();
  const navigate = useNavigate();
  const tab = () => memento.state.tab;
  const meeting = () => memento.library.meetings.find((item2) => item2.id === props.id);
  const missing = createMemo(() => memento.library.loaded && !meeting());
  createEffect(() => {
    if (!missing()) return;
    void memento.refreshLibrary().then(() => {
      if (missing()) __mtmGoMeetingsList(navigate, __mtmPanel);
    });
  });`
    ],
    [
      "Meeting delete navigation",
      /const remove = \(\) => void deleteMeeting\(memento, dialog, props\.id, title\(\)\)\.then\(\(gone\) => \{\r?\n    if \(gone\) navigate\("\/memento"\);\r?\n  \}\);/,
      () => `const remove = () => void deleteMeeting(memento, dialog, props.id, title()).then((gone) => {
    if (gone) __mtmGoMeetingsList(navigate, __mtmPanel);
  });`
    ],
    [
      "Recording end navigation",
      /function Recording\(\) \{\r?\n  const memento = useMemento\(\);\r?\n  const navigate = useNavigate\(\);/,
      () => `function Recording() {
  const __mtmPanel = useContext(__MtmMeetingsPanelCtx);
  const memento = useMemento();
  const navigate = useNavigate();`
    ],
    [
      "Recording end redirect",
      /createEffect\(on\$1\(\(\) => live2\.recording, \(recording, before\) => \{\r?\n    if \(before && !recording\) navigate\("\/memento"\);\r?\n  \}\)\);/,
      () => `createEffect(on$1(() => live2.recording, (recording, before) => {
    if (before && !recording) __mtmGoMeetingsList(navigate, __mtmPanel);
  }));`
    ],
    [
      "MementoHeader panel support",
      /function MementoHeader\(\) \{\r?\n  const memento = useMemento\(\);\r?\n  const dialog = useDialog\(\);\r?\n  const server = useServer\(\);\r?\n  const navigate = useNavigate\(\);\r?\n  const \[params\] = useSearchParams\(\);\r?\n  const meeting = \(\) => \{\r?\n    if \(!memento\.visible\(\) \|\| typeof params\.id !== "string" \|\| params\.recording\) return;\r?\n    return memento\.library\.meetings\.find\(\(item2\) => item2\.id === params\.id\);\r?\n  \};/,
      () => `function MementoHeader() {
  const __mtmPanel = useContext(__MtmMeetingsPanelCtx);
  const __mtmLocation = useLocation();
  const memento = useMemento();
  const dialog = useDialog();
  const server = useServer();
  const navigate = useNavigate();
  const [__rawParams] = useSearchParams();
  const params = __mtmPanel ? __mtmMeetingsRoute : __rawParams;
  const __mtmHeaderVisible = () => (__mtmPanel ? true : __mtmLocation.pathname === "/memento");
  const meeting = () => {
    if (!__mtmHeaderVisible() || typeof params.id !== "string" || params.recording) return;
    return memento.library.meetings.find((item2) => item2.id === params.id);
  };`
    ],
    [
      "MementoHeader list actions visibility",
      /return memo\$1\(\(\) => !!memento\.visible\(\)\)\(\) && !meeting\(\);/,
      () => `return memo$1(() => !!__mtmHeaderVisible())() && !meeting();`
    ],
    [
      "MementoTitle panel support",
      /function MementoTitle\(\) \{\r?\n  const memento = useMemento\(\);\r?\n  const navigate = useNavigate\(\);\r?\n  const \[params\] = useSearchParams\(\);\r?\n  const meeting = \(\) => \{\r?\n    if \(!memento\.visible\(\) \|\| typeof params\.id !== "string"\) return;\r?\n    return memento\.library\.meetings\.find\(\(item2\) => item2\.id === params\.id\);\r?\n  \};/,
      () => `function MementoTitle() {
  const __mtmPanel = useContext(__MtmMeetingsPanelCtx);
  const __mtmLocation = useLocation();
  const memento = useMemento();
  const navigate = useNavigate();
  const [__rawParams] = useSearchParams();
  const params = __mtmPanel ? __mtmMeetingsRoute : __rawParams;
  const __mtmTitleVisible = () => (__mtmPanel ? true : __mtmLocation.pathname === "/memento");
  const meeting = () => {
    if (!__mtmTitleVisible() || typeof params.id !== "string") return;
    return memento.library.meetings.find((item2) => item2.id === params.id);
  };`
    ],
    [
      "MementoTitle visible guard",
      /return memo\$1\(\(\) => !!memento\.state\.available\)\(\) && memento\.visible\(\);/,
      () => `return memo$1(() => !!memento.state.available)() && __mtmTitleVisible();`
    ],
    [
      "MementoTitle back from recording",
      /back\(translate\$2\("meetings\.back\.list"\), \(\) => navigate\("\/memento"\)\)\), (\(\(\) => \{\r?\n\s*var _el\$\d+ = _tmpl\$\d+(?:\$\d+)?\(\))/,
      (_m, tail) => `back(translate$2("meetings.back.list"), () => __mtmGoMeetingsList(navigate, __mtmPanel))), ${tail}`
    ],
    [
      "MementoTitle back from meeting",
      /children: \(current2\) => \[memo\$1\(\(\) => back\(translate\$2\("meetings\.back\.list"\), \(\) => navigate\("\/memento"\)\)\), createComponent\(MeetingSwitcher,/,
      () => `children: (current2) => [memo$1(() => back(translate$2("meetings.back.list"), () => __mtmGoMeetingsList(navigate, __mtmPanel))), createComponent(MeetingSwitcher,`
    ],
    [
      "MementoSidebarRow root tag",
      /(function MementoSidebarRow\(\) \{[\s\S]{0,600}?var (_el\$\d+) = _tmpl\$\d+(?:\$\d+)?\(\), (_el\$\d+) = \2\.firstChild, (_el\$\d+) = \3\.firstChild, (_el\$\d+) = \4\.firstChild, (_el\$\d+) = \5\.nextSibling;)/,
      (m, _full, rootEl) => `${m}
      ${rootEl}.setAttribute("data-mtm-memento-sidebar", "true");`
    ],
    [
      "MementoSurface panel support",
      /function MementoSurface\(\) \{\r?\n  const memento = useMemento\(\);\r?\n  const \[params\] = useSearchParams\(\);\r?\n  const current2 = \(\) => \{\r?\n    if \(typeof params\.id !== "string" \|\| params\.recording\) return;\r?\n    return memento\.library\.meetings\.find\(\(item2\) => item2\.id === params\.id\);\r?\n  \};/,
      () => `function MementoSurface() {
  const __mtmPanel = useContext(__MtmMeetingsPanelCtx);
  const memento = useMemento();
  const [__rawParams] = useSearchParams();
  const params = __mtmPanel ? __mtmMeetingsRoute : __rawParams;
  const current2 = () => {
    if (typeof params.id !== "string" || params.recording) return;
    return memento.library.meetings.find((item2) => item2.id === params.id);
  };`
    ]
  ];

  const res = applyEdits(code, edits);
  if (!res.applied) return res;
  return {
    applied: true,
    code: `import { subscribeMeetingsPanelEnabled as __subscribeMtmMeetingsPanel } from "/__mod__/plugins/meetings-panel.js";\n${res.code}`,
    note: "Added Meetings side panel mode, toggle button, and panel-aware Memento surface"
  };
}

function patchSessionChunk(code) {
  if (!code.includes("function SessionSidePanel(") || !code.includes("function SessionHeader(")) {
    return { skipped: true };
  }

  const edits = [
    [
      "SessionHeader view binding",
      /function SessionHeader\(\) \{\r?\n  const \[rightMount, setRightMount\] = createSignal\(null\);\r?\n  const \{\r?\n    params\r?\n  \} = useSessionLayout\(\);/,
      () => `function SessionHeader() {
  const [rightMount, setRightMount] = createSignal(null);
  const {
    params,
    view
  } = useSessionLayout();`
    ],
    [
      "SessionHeader Meetings toggle",
      /(insert\(_el\$, createComponent\(FilesPanelToggle, \{\}\), null\);\r?\n        insert\(_el\$, createComponent\(BrowserPanelToggle, \{\}\), null\);)/,
      (m) => `${m}
        if (window.__mtmMeetings?.Toggle) {
          insert(_el$, createComponent(window.__mtmMeetings.Toggle, {
            get view() {
              return view();
            }
          }), null);
        }`
    ],
    [
      "SessionSidePanel meetingsOpen & browserShown",
      /const browserShown = createMemo\(\(\) => browserOpen\(\) \|\| browserKept\(\) && !view\(\)\.filesPanel\.opened\(\)\);/,
      () => `const __mtmMemento = useMemento();
  const meetingsOpen = createMemo(() => Boolean(view().meetingsPanel?.opened() && __mtmMemento.state.available));
  createEffect(() => {
    const unregister = window.__mtmMeetings?.registerOpener?.(() => view().meetingsPanel?.open());
    if (unregister) onCleanup(unregister);
  });
  const browserShown = createMemo(() => browserOpen() || browserKept() && !view().filesPanel.opened() && !meetingsOpen());`
    ],
    [
      "SessionSidePanel closePanel",
      /if \(browserOpen\(\)\) view\(\)\.browserPanel\.close\(\);\r?\n    else view\(\)\.filesPanel\.close\(\);/,
      () => `if (browserOpen()) view().browserPanel.close();
    else if (meetingsOpen()) view().meetingsPanel?.close();
    else view().filesPanel.close();`
    ],
    [
      "SessionSidePanel render Meetings body",
      /(insert\((_el\$\d+), createComponent\(Show, \{\r?\n      get when\(\) \{\r?\n        return browserShown\(\);\r?\n      \},[\s\S]*?return _el\$\d+;\r?\n      \}\r?\n    \}\), (_el\$\d+)\);)/,
      (m, _full, parentEl, markerEl) => `${m}
    if (window.__mtmMeetings?.PanelBody) {
      insert(${parentEl}, createComponent(Show, {
        get when() {
          return meetingsOpen();
        },
        get children() {
          return createComponent(window.__mtmMeetings.PanelBody, {
            PanelTop,
            get docked() {
              return docked();
            },
            get expanded() {
              return store.expanded;
            },
            onExpand: toggleExpanded,
            onClosePanel: closePanel
          });
        }
      }), ${markerEl});
    }`
    ],
    [
      "SessionSidePanel Files PanelTop docked guard",
      /return memo\(\(\) => !!docked\(\)\)\(\) && !browserShown\(\);/,
      () => `return memo(() => !!docked())() && !browserShown() && !meetingsOpen();`
    ],
    [
      "SessionSidePanel aria-label & hide files panel",
      /var (_v\$\d*) = browserOpen\(\) \? language\.locale\(\) === "ru" \? "Браузер" : "Browser" : language\.t\("palette\.group\.files"\),([\s\S]*?)(_v\$\d*) = !!browserShown\(\);/,
      (_m, labelVar, middle, hideVar) =>
        `var ${labelVar} = meetingsOpen() ? language.locale() === "ru" ? "Встречи" : "Meetings" : browserOpen() ? language.locale() === "ru" ? "Браузер" : "Browser" : language.t("palette.group.files"),${middle}${hideVar} = !!(browserShown() || meetingsOpen());`
    ]
  ];

  const res = applyEdits(code, edits);
  if (!res.applied) return res;
  return {
    applied: true,
    code: res.code,
    note: "Integrated Meetings button and side panel view into SessionHeader & SessionSidePanel"
  };
}

function patchHomeChunk(code) {
  if (!code.includes("function HomeWithBrowser(") || !code.includes("function Panel(")) {
    return { skipped: true };
  }

  const edits = [
    [
      "HomeWithBrowser view & opened & opener",
      /const view = createMemo\(\(\) => \{\r?\n    const folder = directory\(\);\r?\n    return folder \? layout\.view\(base64Encode\(folder\)\) : void 0;\r?\n  \}\);\r?\n  const opened = \(\) => view\(\)\?\.browserPanel\.opened\(\) \?\? false;/,
      () => `const panelKey = createMemo(() => {
    const folder = directory();
    if (folder) return base64Encode(folder);
    return window.__mtmMeetings?.isEnabled?.() ? "__mtm_home__" : void 0;
  });
  const view = createMemo(() => {
    const key = panelKey();
    return key ? layout.view(key) : void 0;
  });
  const opened = () => Boolean(view()?.browserPanel.opened() || view()?.meetingsPanel?.opened());
  createEffect(() => {
    if (!view()) return;
    const unregister = window.__mtmMeetings?.registerOpener?.(() => view()?.meetingsPanel?.open());
    if (unregister) onCleanup(unregister);
  });`
    ],
    [
      "HomeWithBrowser titlebar buttons",
      /return createComponent\(Portal, \{\r?\n          get mount\(\) \{\r?\n            return slot\(\);\r?\n          \},\r?\n          get children\(\) \{\r?\n            return createComponent\(Tooltip, \{\r?\n              get value\(\) \{\r?\n                return label\(\);\r?\n              \},[\s\S]*?\}\);\r?\n          \}\r?\n        \}\);/,
      () => `return createComponent(Portal, {
          get mount() {
            return slot();
          },
          get children() {
            return [
              createComponent(Show, {
                get when() {
                  return Boolean(directory());
                },
                get children() {
                  return createComponent(Tooltip, {
                    get value() {
                      return label();
                    },
                    placement: "bottom",
                    get children() {
                      return createComponent(Button, mergeProps({
                        variant: "ghost",
                        size: "icon-lg",
                        get active() {
                          return Boolean(view()?.browserPanel.opened());
                        }
                      }, () => actionAttributes("navigation.browser.toggle", "home"), {
                        onClick: () => view()?.browserPanel.toggle(),
                        get ["aria-label"]() {
                          return label();
                        },
                        get ["aria-expanded"]() {
                          return Boolean(view()?.browserPanel.opened());
                        },
                        "aria-controls": "files-panel",
                        get children() {
                          return createComponent(Icon, {
                            size: "small",
                            name: "globe"
                          });
                        }
                      }));
                    }
                  });
                }
              }),
              window.__mtmMeetings?.Toggle
                ? createComponent(window.__mtmMeetings.Toggle, {
                    get view() {
                      return view();
                    }
                  })
                : null
            ];
          }
        });`
    ],
    [
      "HomeWithBrowser Panel mount condition",
      /get when\(\) \{\r?\n        return memo\(\(\) => width\(\) > 0\)\(\) && directory\(\);\r?\n      \},\r?\n      keyed: true,\r?\n      children: \(folder\) => createComponent\(Panel, \{/,
      () => `get when() {
        return memo(() => width() > 0)() && (directory() || (window.__mtmMeetings?.isEnabled?.() ? "__mtm_home__" : void 0));
      },
      keyed: true,
      children: (folder) => createComponent(Panel, {`
    ],
    [
      "Home Panel meetings support",
      /const open = createMemo\(\(\) => props\.view\.browserPanel\.opened\(\) && browser\.available\(\)\);\r?\n  const panel = createBrowserPanelState\(\{\r?\n    browser,\r?\n    open,\r?\n    close: \(\) => props\.view\.browserPanel\.close\(\)\r?\n  \}\);/,
      () => `const browserOpen = createMemo(() => props.directory !== "__mtm_home__" && props.view.browserPanel.opened() && browser.available());
  const meetingsOpen = createMemo(() => Boolean(props.view.meetingsPanel?.opened()));
  const open = createMemo(() => browserOpen() || meetingsOpen());
  const panel = createBrowserPanelState({
    browser,
    open: browserOpen,
    close: () => props.view.browserPanel.close()
  });`
    ],
    [
      "Home Panel close handler",
      /const close = \(\) => \{\r?\n    setExpanded\(false\);\r?\n    props\.view\.browserPanel\.close\(\);\r?\n  \};/,
      () => `const close = () => {
    setExpanded(false);
    if (browserOpen()) props.view.browserPanel.close();
    else props.view.meetingsPanel?.close();
  };`
    ],
    [
      "Home Panel render Meetings body",
      /insert\((_el\$\d+), createComponent\(Show, \{\r?\n      get when\(\) \{\r?\n        return open\(\) \|\| kept\(\);\r?\n      \},/,
      (_m, parentEl) => `insert(${parentEl}, createComponent(Show, {
      get when() {
        return meetingsOpen() && Boolean(window.__mtmMeetings?.PanelBody);
      },
      get children() {
        return createComponent(window.__mtmMeetings.PanelBody, {
          PanelTop,
          get docked() {
            return !props.overlay();
          },
          get expanded() {
            return expanded();
          },
          onExpand: () => setExpanded((value) => !value),
          onClosePanel: close
        });
      }
    }));
    insert(${parentEl}, createComponent(Show, {
      get when() {
        return browserOpen() || kept() && !meetingsOpen();
      },`
    ],
    [
      "Home Panel aria-label",
      /var (_v\$\d*) = language\.locale\(\) === "ru" \? "Браузер" : "Browser",/,
      (_m, labelVar) => `var ${labelVar} = meetingsOpen() ? language.locale() === "ru" ? "Встречи" : "Meetings" : language.locale() === "ru" ? "Браузер" : "Browser",`
    ]
  ];

  const res = applyEdits(code, edits);
  if (!res.applied) return res;
  return {
    applied: true,
    code: res.code,
    note: "Integrated Meetings button and side panel view into HomeWithBrowser"
  };
}

export function createMeetingsPanelPlugin() {
  return {
    id: "meetings-panel",
    name: "Meetings Side Panel",
    version: "0.1.0",
    description: "Adds a Meetings toggle button beside Files and Browser and opens Meetings inside the right side panel.",

    setup({ protocol }) {
      protocol.addChunkPatch({
        id: "meetings-panel-core",
        match: /^\/assets\/index-[^/]+\.js$/,
        transform: patchIndexChunk
      });
      protocol.addChunkPatch({
        id: "meetings-panel-session",
        match: /^\/assets\/session-[^/]+\.js$/,
        transform: patchSessionChunk
      });
      protocol.addChunkPatch({
        id: "meetings-panel-home",
        match: /^\/assets\/home-[^/]+\.js$/,
        transform: patchHomeChunk
      });
    }
  };
}
