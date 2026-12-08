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
  if (!code.includes("window.__mtmMeetings") || !code.includes("meetingsPanel:")) {
    return { skipped: true };
  }

  const helperBlock = `
const [__mtmUnifiedRightPanel, __setMtmUnifiedRightPanel] = createSignal(true);
__subscribeMtmUnifiedRightPanel(__setMtmUnifiedRightPanel);
const [__mtmRightPanelToggleMount, __setMtmRightPanelToggleMount] = createSignal(null);
__subscribeMtmRightPanelToggleMount(__setMtmRightPanelToggleMount);

const [__mtmUnifiedStore, __setMtmUnifiedStore] = createStore({
  sessions: {},
  terminalOwned: {},
  openReq: {},
  closedHistory: {}
});
const __mtmUnifiedClosers = new Map();

function __mtmPushClosedTab(key, entry) {
  if (!key || !entry) return;
  const cur = untrack(() => __mtmUnifiedStore.closedHistory[key] || []);
  const next = [...cur.slice(-19), entry];
  __setMtmUnifiedStore("closedHistory", key, next);
}

function __mtmPopClosedTab(key) {
  if (!key) return null;
  const cur = untrack(() => __mtmUnifiedStore.closedHistory[key] || []);
  if (cur.length === 0) return null;
  const last = cur[cur.length - 1];
  __setMtmUnifiedStore("closedHistory", key, cur.slice(0, -1));
  return last;
}

function __mtmGetUnifiedSession(key) {
  if (!key) return { order: [], active: null };
  return __mtmUnifiedStore.sessions[key] || { order: [], active: null };
}

function __mtmEnsureUnifiedSession(key) {
  if (!key) return;
  if (!__mtmUnifiedStore.sessions[key]) {
    __setMtmUnifiedStore("sessions", key, { order: [], active: null });
  }
}

function __mtmOpenUnifiedTab(key, tabId, opts) {
  if (!key || !tabId) return;
  const activate = opts?.activate !== false;
  __mtmEnsureUnifiedSession(key);
  const current = untrack(() => __mtmUnifiedStore.sessions[key]);
  if (!current.order.includes(tabId)) {
    __setMtmUnifiedStore("sessions", key, "order", [...current.order, tabId]);
  }
  if (activate) {
    __setMtmUnifiedStore("sessions", key, "active", tabId);
  }
}

function __mtmRemoveUnifiedTab(key, tabId) {
  if (!key || !tabId) return;
  const current = untrack(() => __mtmUnifiedStore.sessions[key]);
  if (!current) return;
  const idx = current.order.indexOf(tabId);
  if (idx === -1) return;
  const nextOrder = current.order.filter((id) => id !== tabId);
  __setMtmUnifiedStore("sessions", key, "order", nextOrder);
  if (current.active === tabId) {
    const fallback = nextOrder[idx] ?? nextOrder[idx - 1] ?? null;
    __setMtmUnifiedStore("sessions", key, "active", fallback);
  }
}

function __mtmSetUnifiedActive(key, tabId) {
  if (!key) return;
  __mtmEnsureUnifiedSession(key);
  __setMtmUnifiedStore("sessions", key, "active", tabId || null);
}

function __mtmReorderUnifiedTabs(key, ids, from, to) {
  if (!key || from === to) return;
  __mtmEnsureUnifiedSession(key);
  const next = [...ids];
  next.splice(to, 0, ...next.splice(from, 1));
  __setMtmUnifiedStore("sessions", key, "order", next);
}

function __mtmClaimUnifiedTerminal(key, ptyId) {
  if (!key || !ptyId) return;
  const cur = untrack(() => __mtmUnifiedStore.terminalOwned[key] || []);
  if (!cur.includes(ptyId)) {
    __setMtmUnifiedStore("terminalOwned", key, [...cur, ptyId]);
  }
}

function __mtmReleaseUnifiedTerminal(key, ptyId) {
  if (!key || !ptyId) return;
  const cur = untrack(() => __mtmUnifiedStore.terminalOwned[key] || []);
  if (cur.includes(ptyId)) {
    __setMtmUnifiedStore("terminalOwned", key, cur.filter((id) => id !== ptyId));
  }
}

function __mtmIsTerminalClaimed(ptyId) {
  if (!__mtmUnifiedRightPanel() || !ptyId) return false;
  const owned = __mtmUnifiedStore.terminalOwned;
  for (const key in owned) {
    if (Array.isArray(owned[key]) && owned[key].includes(ptyId)) return true;
  }
  return false;
}

function __mtmIsUnifiedKindActive(key, kind) {
  const active = __mtmGetUnifiedSession(key).active;
  if (!active) return false;
  if (kind === "browser") return active.startsWith("browser:");
  if (kind === "meetings") return active === "meetings";
  if (kind === "terminal") return active.startsWith("terminal:");
  if (kind === "files") return active === "files" || active === "tasks" || active === "aside" || active.startsWith("file://");
  return false;
}

function __mtmEmitUnifiedOpen(key, kind) {
  if (!key || !kind) return;
  const prev = untrack(() => __mtmUnifiedStore.openReq[key]?.seq ?? 0);
  __setMtmUnifiedStore("openReq", key, { seq: prev + 1, kind });
}

function __mtmCreateRightPanelSvg() {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.style.transform = "scaleX(-1)";
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("fill", "currentColor");
  path.setAttribute(
    "d",
    "M19 2a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3zM5 4a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4V4zm6 16h8a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1h-8z"
  );
  svg.appendChild(path);
  return svg;
}

function __MtmUnifiedPanelToggle(props) {
  const language = useLanguage();
  const platform = usePlatform();
  const command = useCommand();
  const memento = useMemento();
  const chat = useChatPane();
  const ru = () => language.locale() === "ru";
  const opened = () => Boolean(props.view?.sidePanel?.opened());
  const label = () =>
    ru()
      ? opened()
        ? "Закрыть правую панель"
        : "Открыть правую панель"
      : opened()
        ? "Close right panel"
        : "Open right panel";
  const keybindText = () => formatKeybind("mod+alt+b", language.t);
  const recording = () => __mtmMeetingsInPanel() && Boolean(memento.live.recording);
  const unread = () =>
    __mtmMeetingsInPanel() &&
    !memento.visible() &&
    memento.library.meetings.some((m) => memento.state.preferences[m.id]?.unread);

  command.register(() => {
    if (!__mtmUnifiedRightPanel() || !chat.active() || !props.view?.sidePanel?.toggle) return [];
    return [
      {
        id: "rightPanel.toggle",
        telemetry: "navigation.unified_panel.toggle",
        title: label(),
        category: language.t("command.category.view"),
        keybind: "mod+alt+b",
        onSelect: (source) => {
          if (source === "keybind" && __mtmHasOpenBlockingDialog()) return;
          props.view?.sidePanel?.toggle?.();
        }
      }
    ];
  });

  onMount(() => {
    const onToggleKeyDown = (event) => {
      if (!__mtmUnifiedRightPanel() || !chat.active()) return;
      const sidePanel = props.view?.sidePanel;
      if (!sidePanel?.toggle) return;
      if (!__mtmIsUnifiedRightPanelToggleShortcut(event, platform.os === "macos")) return;
      if (__mtmHasOpenBlockingDialog()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      sidePanel.toggle();
    };
    window.addEventListener("keydown", onToggleKeyDown, true);
    onCleanup(() => window.removeEventListener("keydown", onToggleKeyDown, true));
  });

  const renderBtn = () =>
    createComponent(TooltipKeybind, {
      get title() {
        return label();
      },
      get keybind() {
        return keybindText();
      },
      placement: "bottom",
      get children() {
        return createComponent(
          Button,
          mergeProps$1(
            {
              variant: "ghost",
              size: "icon-lg",
              "class": "relative mtm-urp-toggle-btn",
              get active() {
                return opened();
              }
            },
            () => actionAttributes("navigation.unified_panel.toggle", "chat"),
            {
              onClick: () => props.view?.sidePanel?.toggle?.(),
              get ["aria-label"]() {
                return label();
              },
              get ["aria-expanded"]() {
                return opened();
              },
              "aria-controls": "files-panel",
              get children() {
                return [
                  __mtmCreateRightPanelSvg(),
                  createComponent(Show, {
                    get when() {
                      return !opened() && recording();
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
                      return !opened() && unread() && !recording();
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

  return createComponent(Show, {
    get when() {
      return __mtmUnifiedRightPanel() && Boolean(props.view?.sidePanel);
    },
    get children() {
      return createComponent(Show, {
        get when() {
          return chat.active() ? __mtmRightPanelToggleMount() : null;
        },
        get fallback() {
          return createComponent(Show, {
            get when() {
              return !__mtmRightPanelToggleMount();
            },
            get children() {
              return renderBtn();
            }
          });
        },
        children: (mount) =>
          createComponent(Portal, {
            get mount() {
              return mount();
            },
            get children() {
              return renderBtn();
            }
          })
      });
    }
  });
}

const __mtmUnifiedBrowserNames = createStore({});
const __mtmBrowserTabTitle = (page, ru) =>
  !page?.title || page.title === "about:blank" || page.url === "about:blank"
    ? ru
      ? "Браузер"
      : "Browser"
    : page.title;
const __mtmSiteOf = (url) => {
  try {
    const host = new URL(url).hostname;
    return host.replace(/^www\\./, "") || void 0;
  } catch {
    return void 0;
  }
};

function __MtmUnifiedAddMenu(props) {
  const language = useLanguage();
  const ru = () => language.locale() === "ru";
  const [localOpen, setLocalOpen] = createSignal(false);
  const open = () => (props.open ? props.open() : localOpen());
  const setOpen = (next) => {
    if (props.onOpenChange) props.onOpenChange(next);
    else setLocalOpen(next);
  };
  let closedBySelection = false;
  const selectAndClose = (fn) => {
    closedBySelection = true;
    setOpen(false);
    fn();
  };

  onMount(() => {
    const onMenuKeyDown = (ev) => {
      if (!open() || ev.repeat) return;
      if (props.active && !props.active()) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const keyName = layoutAwareKey(ev);
      const match = props.options().find(
        (opt) =>
          !opt.disabled &&
          ((opt.code && opt.code === ev.code) || (opt.shortcut && opt.shortcut.toLowerCase() === keyName))
      );
      if (!match) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      selectAndClose(() => match.onSelect());
    };
    window.addEventListener("keydown", onMenuKeyDown, true);
    onCleanup(() => window.removeEventListener("keydown", onMenuKeyDown, true));
  });

  return createComponent(DropdownMenu, {
    placement: "bottom-start",
    gutter: 6,
    get open() {
      return open();
    },
    onOpenChange: (next) => {
      if (!next) setOpen(false);
      else {
        closedBySelection = false;
        setOpen(true);
      }
    },
    get children() {
      return [
        createComponent(DropdownMenu.Trigger, {
          as: Button,
          type: "button",
          variant: "ghost",
          size: "icon-lg",
          "class": "mtm-urp-plus-btn",
          get active() {
            return open();
          },
          get ["aria-label"]() {
            return ru() ? "Открыть панель" : "Open panel";
          },
          get children() {
            return createComponent(Icon, {
              size: "small",
              name: "plus"
            });
          }
        }),
        createComponent(DropdownMenu.Portal, {
          get children() {
            return createComponent(DropdownMenu.Content, {
              "class": "mtm-urp-add-menu",
              "data-browser-cover": "",
              onCloseAutoFocus: (ev) => {
                if (closedBySelection) {
                  closedBySelection = false;
                  ev.preventDefault();
                }
              },
              get children() {
                return createComponent(For, {
                  get each() {
                    return props.options();
                  },
                  children: (item) => {
                    if (item.subItems && item.subItems.length > 0 && !item.disabled) {
                      return createComponent(DropdownMenu.Sub, {
                        gutter: 6,
                        get children() {
                          return [
                            createComponent(DropdownMenu.SubTrigger, {
                              "class": "mtm-urp-menu-item",
                              onClick: (ev) => {
                                ev.preventDefault();
                                selectAndClose(() => item.onSelect());
                              },
                              get children() {
                                const labelSpan = document.createElement("span");
                                labelSpan.className = "mtm-urp-menu-label";
                                labelSpan.textContent = item.label;
                                const right = document.createElement("span");
                                right.className = "mtm-urp-menu-right";
                                if (item.shortcut) {
                                  const kbd = document.createElement("span");
                                  kbd.className = "mtm-urp-menu-kbd";
                                  kbd.textContent = item.shortcut;
                                  right.appendChild(kbd);
                                }
                                insert(
                                  right,
                                  createComponent(Icon, {
                                    name: "chevron-small-right",
                                    size: "small",
                                    "class": "mtm-urp-menu-chevron"
                                  }),
                                  null
                                );
                                return [
                                  createComponent(Icon, {
                                    name: item.icon,
                                    size: "small"
                                  }),
                                  labelSpan,
                                  right
                                ];
                              }
                            }),
                            createComponent(DropdownMenu.Portal, {
                              get children() {
                                return createComponent(DropdownMenu.SubContent, {
                                  "class": "mtm-urp-add-menu mtm-urp-add-submenu",
                                  "data-browser-cover": "",
                                  get children() {
                                    return createComponent(For, {
                                      each: item.subItems,
                                      children: (sub) =>
                                        createComponent(DropdownMenu.Item, {
                                          "class": "mtm-urp-menu-item",
                                          onSelect: () => {
                                            selectAndClose(() => sub.onSelect());
                                          },
                                          get children() {
                                            const subLabel = document.createElement("span");
                                            subLabel.className = "mtm-urp-menu-label";
                                            subLabel.textContent = sub.label;
                                            return [
                                              createComponent(Icon, {
                                                name: sub.icon,
                                                size: "small"
                                              }),
                                              subLabel
                                            ];
                                          }
                                        })
                                    });
                                  }
                                });
                              }
                            })
                          ];
                        }
                      });
                    }

                    return createComponent(DropdownMenu.Item, {
                      "class": "mtm-urp-menu-item",
                      get disabled() {
                        return Boolean(item.disabled);
                      },
                      onSelect: () => {
                        if (!item.disabled) selectAndClose(() => item.onSelect());
                        else setOpen(false);
                      },
                      get children() {
                        const labelSpan = document.createElement("span");
                        labelSpan.className = "mtm-urp-menu-label";
                        labelSpan.textContent = item.label;
                        const kbd = document.createElement("span");
                        kbd.className = "mtm-urp-menu-kbd";
                        kbd.textContent = item.shortcut || "";
                        return [
                          createComponent(Icon, {
                            name: item.icon,
                            size: "small"
                          }),
                          labelSpan,
                          item.shortcut ? kbd : null
                        ];
                      }
                    });
                  }
                });
              }
            });
          }
        })
      ];
    }
  });
}

function __MtmUnifiedEmptyPicker(props) {
  const language = useLanguage();
  const ru = () => language.locale() === "ru";
  const [expandedId, setExpandedId] = createSignal(null);

  onMount(() => {
    const onKeyDown = (ev) => {
      if (!props.active()) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || ev.repeat) return;
      if (document.querySelector(\`[role="dialog"], [role="alertdialog"], \${OPEN_OVERLAY}\`)) return;
      const target = ev.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest("input, textarea, select, [role='dialog'], [role='alertdialog']"))
      ) {
        return;
      }
      const keyName = layoutAwareKey(ev);
      const match = props.options().find(
        (opt) =>
          !opt.disabled &&
          ((opt.code && opt.code === ev.code) || (opt.shortcut && opt.shortcut.toLowerCase() === keyName))
      );
      if (!match) return;
      ev.preventDefault();
      ev.stopPropagation();
      match.onSelect();
    };
    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => window.removeEventListener("keydown", onKeyDown));
  });

  const root = document.createElement("div");
  root.className = "mtm-urp-empty";

  const box = document.createElement("div");
  box.className = "mtm-urp-picker";

  const title = document.createElement("div");
  title.className = "mtm-urp-picker-title";
  insert(title, () => (ru() ? "Открыть панель" : "Open panel"));
  box.appendChild(title);

  const list = document.createElement("div");
  list.className = "mtm-urp-picker-list";
  insert(
    list,
    createComponent(For, {
      get each() {
        return props.options();
      },
      children: (item) => {
        const group = document.createElement("div");
        group.className = "mtm-urp-picker-group";

        const rowWrap = document.createElement("div");
        rowWrap.className = "mtm-urp-picker-row";
        if (item.disabled) rowWrap.setAttribute("data-disabled", "true");

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mtm-urp-picker-item";
        btn.disabled = Boolean(item.disabled);
        btn.addEventListener("click", () => {
          if (!item.disabled) item.onSelect();
        });

        const iconWrap = document.createElement("span");
        iconWrap.className = "mtm-urp-picker-icon";
        insert(iconWrap, createComponent(Icon, { name: item.icon, size: "small" }));

        const label = document.createElement("span");
        label.className = "mtm-urp-picker-label";
        label.textContent = item.label;

        btn.appendChild(iconWrap);
        btn.appendChild(label);

        if (item.subItems && item.subItems.length > 0 && !item.disabled) {
          const chevBtn = document.createElement("button");
          chevBtn.type = "button";
          chevBtn.className = "mtm-urp-picker-chevron";
          chevBtn.setAttribute("aria-label", ru() ? "Дополнительные варианты" : "More options");
          chevBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            setExpandedId((cur) => (cur === item.id ? null : item.id));
          });
          insert(chevBtn, createComponent(Icon, { name: "chevron-small-down", size: "small" }));
          createRenderEffect(() => {
            chevBtn.toggleAttribute("data-expanded", expandedId() === item.id);
          });
          rowWrap.appendChild(btn);
          rowWrap.appendChild(chevBtn);
        } else {
          rowWrap.appendChild(btn);
        }

        if (item.shortcut) {
          const kbd = document.createElement("kbd");
          kbd.className = "mtm-urp-kbd";
          kbd.textContent = item.shortcut;
          rowWrap.appendChild(kbd);
        }

        group.appendChild(rowWrap);

        if (item.subItems && item.subItems.length > 0 && !item.disabled) {
          insert(
            group,
            createComponent(Show, {
              get when() {
                return expandedId() === item.id;
              },
              get children() {
                const subList = document.createElement("div");
                subList.className = "mtm-urp-picker-sublist";
                insert(
                  subList,
                  createComponent(For, {
                    each: item.subItems,
                    children: (sub) => {
                      const subBtn = document.createElement("button");
                      subBtn.type = "button";
                      subBtn.className = "mtm-urp-picker-subitem";
                      subBtn.addEventListener("click", () => sub.onSelect());
                      const subIcon = document.createElement("span");
                      subIcon.className = "mtm-urp-picker-icon";
                      insert(subIcon, createComponent(Icon, { name: sub.icon, size: "small" }));
                      const subLabel = document.createElement("span");
                      subLabel.className = "mtm-urp-picker-label";
                      subLabel.textContent = sub.label;
                      subBtn.appendChild(subIcon);
                      subBtn.appendChild(subLabel);
                      return subBtn;
                    }
                  })
                );
                return subList;
              }
            }),
            null
          );
        }

        return group;
      }
    })
  );

  box.appendChild(list);
  root.appendChild(box);
  return root;
}

function __MtmUnifiedTabChip(props) {
  const language = useLanguage();
  const ru = () => language.locale() === "ru";
  const TabRenameField = window.__mtmPanelPrimitives?.TabRenameField;

  const chip = document.createElement("div");
  chip.setAttribute("data-file-chip", "");
  chip.setAttribute("data-file-tab", "");
  chip.setAttribute("data-mtm-urp-tab", "");
  chip.className = "h-full flex items-center mtm-urp-tab";

  const innerWrap = document.createElement("div");
  innerWrap.className = "relative min-w-0 flex-1 self-stretch flex items-center";

  const trigWrap = document.createElement("div");
  trigWrap.setAttribute("data-slot", "tabs-trigger-wrapper");
  trigWrap.className = "mtm-urp-tab-wrap";

  const triggerBtn = document.createElement("button");
  triggerBtn.type = "button";
  triggerBtn.setAttribute("role", "tab");
  triggerBtn.setAttribute("data-slot", "tabs-trigger");
  triggerBtn.className = "mtm-urp-tab-trigger";
  triggerBtn.addEventListener("click", () => props.onSelect());
  triggerBtn.addEventListener("mousedown", (ev) => {
    if (ev.button === 1) ev.preventDefault();
  });
  triggerBtn.addEventListener("auxclick", (ev) => {
    if (ev.button === 1) {
      ev.preventDefault();
      ev.stopPropagation();
      props.onClose();
    }
  });

  const content = document.createElement("div");
  content.className = "mtm-urp-tab-content";

  const iconSlot = document.createElement("span");
  iconSlot.className = "mtm-urp-tab-icon";
  insert(iconSlot, () => props.renderIcon());
  content.appendChild(iconSlot);

  insert(
    content,
    createComponent(Show, {
      get when() {
        return props.renderBadge?.();
      },
      children: (badge) => badge()
    }),
    null
  );

  const labelEl = document.createElement("span");
  labelEl.setAttribute("data-tab-label", "");
  labelEl.className = "mtm-urp-tab-label";
  insert(labelEl, () => props.title());
  if (props.onRename) {
    labelEl.addEventListener("dblclick", (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      props.onRename();
    });
  }
  content.appendChild(labelEl);
  triggerBtn.appendChild(content);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "mtm-urp-tab-close";
  closeBtn.setAttribute("data-slot", "tabs-trigger-close-button");
  closeBtn.addEventListener("pointerdown", (ev) => {
    ev.stopPropagation();
  });
  closeBtn.addEventListener("mousedown", (ev) => {
    ev.stopPropagation();
  });
  closeBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    props.onClose();
  });
  insert(closeBtn, createComponent(Icon, { name: "close-small", size: "small" }));

  trigWrap.appendChild(triggerBtn);
  trigWrap.appendChild(closeBtn);
  innerWrap.appendChild(trigWrap);

  if (TabRenameField && props.onRenamed) {
    insert(
      innerWrap,
      createComponent(Show, {
        get when() {
          return props.renaming?.();
        },
        get children() {
          return createComponent(TabRenameField, {
            get value() {
              return props.title();
            },
            onSave: (val) => props.onRenamed(val),
            onCancel: () => props.onRenamed(void 0)
          });
        }
      }),
      null
    );
  }

  chip.appendChild(innerWrap);

  chip.addEventListener("contextmenu", (ev) => {
    if (!props.onMenu) return;
    ev.preventDefault();
    props.onMenu(ev);
  });

  createRenderEffect(() => {
    const sel = Boolean(props.selected());
    setAttribute(chip, "data-tab-id", props.id);
    setAttribute(chip, "data-renaming", props.renaming?.() ? "" : void 0);
    setAttribute(chip, "data-menu-open", props.menuOpen?.() ? "" : void 0);
    setAttribute(triggerBtn, "data-selected", sel ? "" : void 0);
    setAttribute(triggerBtn, "aria-selected", sel ? "true" : "false");
    setAttribute(closeBtn, "aria-label", ru() ? "Закрыть вкладку" : "Close tab");
    labelEl.classList.toggle("invisible", Boolean(props.renaming?.()));
  });

  onMount(() => {
    props.watch?.observe(chip);
    onCleanup(() => props.watch?.unobserve(chip));
  });

  return chip;
}

function __MtmUnifiedPanelBody(props) {
  const language = useLanguage();
  const platform = usePlatform();
  const memento = useMemento();
  const chat = useChatPane();
  const ru = () => language.locale() === "ru";
  const [addMenuOpen, setAddMenuOpen] = createSignal(false);
  const [browserNames, setBrowserNames] = __mtmUnifiedBrowserNames;
  const [defaultBrowser] = createResource(() => platform.defaultBrowserName?.().catch(() => void 0));

  const key = () => props.panelKey();
  const session = createMemo(() => __mtmGetUnifiedSession(key()));
  const order = createMemo(() => session().order);
  const activeTabId = createMemo(() => session().active);

  const browserPages = createMemo(() => props.browser?.store?.state?.tabs ?? []);
  const browserAvailable = createMemo(() => Boolean(props.browser?.available?.()));
  const meetingsAvailable = createMemo(() => __mtmMeetingsInPanel() && Boolean(memento.state.available));
  const isSessionMode = () => Boolean(props.mode === "session");

  const closingBrowserIds = new Set();
  const closingFileTabs = new Set();
  const closingTerminalIds = new Set();
  let pendingActivateBrowser = false;
  let pendingActivateTerminal = false;
  let browserAddressFocus = false;
  let lastBrowserSelection = void 0;
  let knownBrowserIds = new Set();
  let knownFileTabs = new Set();
  let knownTerminalIds = new Set();
  let lastHandledReqSeq = 0;

  createEffect(
    on$1(key, () => {
      closingBrowserIds.clear();
      closingFileTabs.clear();
      closingTerminalIds.clear();
      pendingActivateBrowser = false;
      pendingActivateTerminal = false;
      lastBrowserSelection = untrack(() => props.browser?.store?.state?.selection);
      knownBrowserIds = new Set(untrack(() => (props.browser?.store?.state?.tabs ?? []).map((p) => p.id)));
      knownFileTabs = new Set(untrack(() => (props.fileTabs ? props.fileTabs() : [])));
      knownTerminalIds = new Set(untrack(() => (props.terminal ? props.terminal.all().map((p) => p.id) : [])));
      lastHandledReqSeq = untrack(() => __mtmUnifiedStore.openReq[key()]?.seq ?? 0);
    })
  );

  // Sync Browser tabs <-> unified order
  createEffect(() => {
    const k = key();
    const state = props.browser?.store?.state;
    if (!k || !state) return;
    const pages = state.tabs || [];
    const liveIds = new Set(pages.map((p) => p.id));

    for (const id of [...closingBrowserIds]) {
      if (!liveIds.has(id)) closingBrowserIds.delete(id);
    }

    const curOrder = untrack(() => __mtmGetUnifiedSession(k).order);
    for (const tabId of curOrder) {
      if (tabId.startsWith("browser:")) {
        const pid = tabId.slice(8);
        if (!liveIds.has(pid)) __mtmRemoveUnifiedTab(k, tabId);
      }
    }

    const selectionChanged = state.selection !== lastBrowserSelection;
    lastBrowserSelection = state.selection;

    let newlyAddedId = null;
    for (const page of pages) {
      if (closingBrowserIds.has(page.id)) continue;
      const tabId = "browser:" + page.id;
      const wasKnown = knownBrowserIds.has(page.id);
      if (!untrack(() => __mtmGetUnifiedSession(k).order).includes(tabId)) {
        const shouldActivate =
          pendingActivateBrowser ||
          (!wasKnown && (selectionChanged || Boolean(props.open()))) ||
          !untrack(() => __mtmGetUnifiedSession(k).active);
        __mtmOpenUnifiedTab(k, tabId, { activate: shouldActivate });
        if (!wasKnown) newlyAddedId = page.id;
      }
    }

    if (pendingActivateBrowser && (newlyAddedId || state.focusedTabID)) {
      const targetId = newlyAddedId || state.focusedTabID;
      if (targetId && liveIds.has(targetId) && !closingBrowserIds.has(targetId)) {
        pendingActivateBrowser = false;
        browserAddressFocus = true;
        __mtmOpenUnifiedTab(k, "browser:" + targetId, { activate: true });
      }
    } else if (selectionChanged && state.focusedTabID && liveIds.has(state.focusedTabID) && !closingBrowserIds.has(state.focusedTabID)) {
      if (untrack(() => props.open())) {
        __mtmOpenUnifiedTab(k, "browser:" + state.focusedTabID, { activate: true });
      }
    }

    knownBrowserIds = liveIds;
  });

  // Sync File tabs (session only) <-> unified order
  createEffect(() => {
    if (!isSessionMode() || !props.fileTabs) return;
    const k = key();
    if (!k) return;
    const fTabs = props.fileTabs();
    const liveFiles = new Set(fTabs);

    for (const id of [...closingFileTabs]) {
      if (!liveFiles.has(id)) closingFileTabs.delete(id);
    }

    const curOrder = untrack(() => __mtmGetUnifiedSession(k).order);
    for (const tabId of curOrder) {
      if (tabId.startsWith("file://") && !liveFiles.has(tabId)) {
        __mtmRemoveUnifiedTab(k, tabId);
      }
    }

    for (const tabId of fTabs) {
      if (closingFileTabs.has(tabId)) continue;
      const wasKnown = knownFileTabs.has(tabId);
      if (!untrack(() => __mtmGetUnifiedSession(k).order).includes(tabId)) {
        __mtmOpenUnifiedTab(k, tabId, {
          activate: !wasKnown || !untrack(() => __mtmGetUnifiedSession(k).active)
        });
      }
    }

    knownFileTabs = liveFiles;
  });

  // Sync active file tab selection (e.g. clicking an already-open file from file tree or chat)
  createEffect(
    on$1(
      () => (isSessionMode() && props.tabsApi ? props.tabsApi().active() : void 0),
      (nextActive) => {
        if (!nextActive || !isSessionMode()) return;
        const k = key();
        if (!k) return;
        if (nextActive.startsWith("file://") && !closingFileTabs.has(nextActive)) {
          __mtmOpenUnifiedTab(k, nextActive, { activate: true });
        } else if (nextActive === "aside" && props.asideEnabled?.()) {
          __mtmOpenUnifiedTab(k, "aside", { activate: true });
        }
      },
      { defer: true }
    )
  );

  // Sync Terminal PTYs (session only) <-> unified order
  createEffect(() => {
    if (!isSessionMode() || !props.terminal) return;
    const k = key();
    if (!k) return;
    const allPtys = props.terminal.all();
    const liveIds = new Set(allPtys.map((p) => p.id));

    for (const id of [...closingTerminalIds]) {
      if (!liveIds.has(id)) closingTerminalIds.delete(id);
    }

    const curOrder = untrack(() => __mtmGetUnifiedSession(k).order);
    for (const tabId of curOrder) {
      if (tabId.startsWith("terminal:")) {
        const pid = tabId.slice(9);
        if (!liveIds.has(pid)) {
          __mtmRemoveUnifiedTab(k, tabId);
          __mtmReleaseUnifiedTerminal(k, pid);
        }
      }
    }

    if (pendingActivateTerminal) {
      const fresh = allPtys.find((p) => !knownTerminalIds.has(p.id) && !closingTerminalIds.has(p.id));
      if (fresh) {
        pendingActivateTerminal = false;
        __mtmClaimUnifiedTerminal(k, fresh.id);
        __mtmOpenUnifiedTab(k, "terminal:" + fresh.id, { activate: true });
        props.terminal.open(fresh.id);
        props.view?.()?.terminal?.close?.();
      }
    }

    knownTerminalIds = liveIds;
  });

  // Prune conditional tabs (meetings / tasks / aside) when they become unavailable
  createEffect(() => {
    const k = key();
    if (!k) return;
    const curOrder = untrack(() => __mtmGetUnifiedSession(k).order);
    if (curOrder.includes("meetings") && !meetingsAvailable()) {
      __mtmRemoveUnifiedTab(k, "meetings");
    }
    if (curOrder.includes("tasks") && !props.tasksEnabled?.()) {
      __mtmRemoveUnifiedTab(k, "tasks");
    }
    if (curOrder.includes("aside") && !props.asideEnabled?.()) {
      __mtmRemoveUnifiedTab(k, "aside");
    }
  });

  // Close the panel when its last tab disappears, while allowing it to open empty.
  createEffect(
    on$1([key, () => order().length], ([panelKey, count], previous) => {
      if (count === 0 && previous?.[0] === panelKey && previous?.[1] > 0 && props.open()) {
        props.onClosePanel?.();
      }
    })
  );

  // Handle external open requests (filesPanel.open(), browserPanel.open(), meetingsPanel.open())
  createEffect(() => {
    const k = key();
    if (!k) return;
    const req = __mtmUnifiedStore.openReq[k];
    if (!req || req.seq <= lastHandledReqSeq) return;
    lastHandledReqSeq = req.seq;
    const kind = req.kind;
    queueMicrotask(() => {
      if (kind === "meetings") {
        if (meetingsAvailable()) __mtmOpenUnifiedTab(k, "meetings", { activate: true });
        return;
      }
      if (kind === "browser") {
        if (!browserAvailable()) return;
        const activeB = props.browser?.active?.();
        if (activeB && !closingBrowserIds.has(activeB)) {
          __mtmOpenUnifiedTab(k, "browser:" + activeB, { activate: true });
        } else {
          pendingActivateBrowser = true;
        }
        return;
      }
      if (kind === "files" && isSessionMode()) {
        const currentRaw = props.tabsApi?.()?.active?.();
        if (currentRaw && currentRaw.startsWith("file://") && !closingFileTabs.has(currentRaw)) {
          __mtmOpenUnifiedTab(k, currentRaw, { activate: true });
        } else if (currentRaw === "aside" && props.asideEnabled?.()) {
          __mtmOpenUnifiedTab(k, "aside", { activate: true });
        } else {
          __mtmOpenUnifiedTab(k, "files", { activate: true });
          props.tabsApi?.()?.setActive?.("files");
        }
      }
    });
  });

  // Actions to open each panel kind
  const openBrowserTab = () => {
    if (!browserAvailable()) return;
    pendingActivateBrowser = true;
    browserAddressFocus = true;
    void props.browser.open();
  };

  const openBrowserHtml = () => {
    if (!browserAvailable() || !props.browser?.api?.openFile) return;
    pendingActivateBrowser = true;
    void props.browser.openFile();
  };

  const openFilesExplorer = () => {
    if (!isSessionMode()) return;
    __mtmOpenUnifiedTab(key(), "files", { activate: true });
    props.tabsApi?.()?.setActive?.("files");
  };

  const openTerminalTab = (preferExisting = false) => {
    if (!isSessionMode() || !props.terminal) return;
    const k = key();
    const existing = props.terminal.all();
    const curOrder = untrack(() => __mtmGetUnifiedSession(k).order);
    if (preferExisting && existing.length > 0) {
      const candidate = existing.find((p) => p.id === props.terminal.active()) || existing[0];
      if (candidate && !curOrder.includes("terminal:" + candidate.id)) {
        __mtmClaimUnifiedTerminal(k, candidate.id);
        __mtmOpenUnifiedTab(k, "terminal:" + candidate.id, { activate: true });
        props.terminal.open(candidate.id);
        props.view?.()?.terminal?.close?.();
        return;
      }
    }
    pendingActivateTerminal = true;
    props.view?.()?.terminal?.close?.();
    void props.terminal.new();
  };

  const openMeetingsTab = () => {
    if (!meetingsAvailable()) return;
    __mtmOpenUnifiedTab(key(), "meetings", { activate: true });
  };

  const openTasksTab = () => {
    if (!isSessionMode() || !props.tasksEnabled?.()) return;
    __mtmOpenUnifiedTab(key(), "tasks", { activate: true });
    props.tabsApi?.()?.setActive?.("tasks");
  };

  const openAsideTab = () => {
    if (!isSessionMode() || !props.asideEnabled?.()) return;
    __mtmOpenUnifiedTab(key(), "aside", { activate: true });
    props.tabsApi?.()?.setActive?.("aside");
  };

  const buildPickerOptions = (isAddMenu) => {
    const items = [];
    const browserSub = [];
    if (browserAvailable() && props.browser?.api?.openFile) {
      browserSub.push({
        id: "browser-new",
        icon: "plus",
        label: ru() ? "Новая вкладка" : "New tab",
        onSelect: openBrowserTab
      });
      browserSub.push({
        id: "browser-html",
        icon: "code",
        label: ru() ? "Открыть HTML…" : "Open HTML…",
        onSelect: openBrowserHtml
      });
    }
    items.push({
      id: "browser",
      icon: "globe",
      label: ru() ? "Браузер" : "Browser",
      shortcut: "B",
      code: "KeyB",
      disabled: !browserAvailable(),
      subItems: browserSub,
      onSelect: openBrowserTab
    });

    if (isSessionMode()) {
      items.push({
        id: "terminal",
        icon: "terminal",
        label: language.t("terminal.title"),
        shortcut: "T",
        code: "KeyT",
        disabled: !props.terminal,
        onSelect: () => openTerminalTab(!isAddMenu)
      });

      const filesSub = [];
      if (props.openFilePicker) {
        filesSub.push({
          id: "files-tree",
          icon: "folder",
          label: ru() ? "Дерево файлов" : "File explorer",
          onSelect: openFilesExplorer
        });
        filesSub.push({
          id: "files-pick",
          icon: "open-file",
          label: ru() ? "Открыть файл…" : "Open file…",
          onSelect: () => props.openFilePicker()
        });
      }
      items.push({
        id: "files",
        icon: "folder",
        label: language.t("palette.group.files"),
        shortcut: "F",
        code: "KeyF",
        disabled: false,
        subItems: filesSub,
        onSelect: openFilesExplorer
      });
    }

    if (__mtmMeetingsInPanel()) {
      items.push({
        id: "meetings",
        icon: "calendar",
        label: ru() ? "Встречи" : "Meetings",
        shortcut: "M",
        code: "KeyM",
        disabled: !memento.state.available,
        onSelect: openMeetingsTab
      });
    }

    if (isSessionMode()) {
      items.push({
        id: "tasks",
        icon: "task",
        label: language.t("session.tasks.tab"),
        shortcut: "A",
        code: "KeyA",
        disabled: !props.tasksEnabled?.(),
        onSelect: openTasksTab
      });
      items.push({
        id: "aside",
        icon: "speech-bubble",
        label: language.t("session.aside.tab"),
        shortcut: "S",
        code: "KeyS",
        disabled: !props.asideEnabled?.(),
        onSelect: openAsideTab
      });
    }

    return items;
  };

  const emptyOptions = createMemo(() => buildPickerOptions(false));
  const menuOptions = createMemo(() => buildPickerOptions(true));

  const selectUnifiedTab = (tabId) => {
    const k = key();
    __mtmSetUnifiedActive(k, tabId);
    if (tabId.startsWith("browser:")) {
      const pid = tabId.slice(8);
      if (props.browser?.active?.() !== pid) {
        void props.browser?.focus?.(pid);
      }
    } else if (tabId.startsWith("file://")) {
      props.selectFileTab?.(tabId);
    } else if (tabId === "files" || tabId === "tasks" || tabId === "aside") {
      props.tabsApi?.()?.setActive?.(tabId);
    } else if (tabId.startsWith("terminal:")) {
      const ptyId = tabId.slice(9);
      props.terminal?.open?.(ptyId);
      props.view?.()?.terminal?.close?.();
    }
  };

  const closeUnifiedTab = (tabId) => {
    const k = key();
    if (tabId.startsWith("browser:")) {
      const pid = tabId.slice(8);
      const page = browserPages().find((p) => p.id === pid);
      __mtmPushClosedTab(k, { kind: "browser", id: tabId, url: page?.url || "" });
    } else if (tabId.startsWith("file://")) {
      __mtmPushClosedTab(k, { kind: "file", id: tabId });
    } else if (tabId.startsWith("terminal:")) {
      __mtmPushClosedTab(k, { kind: "terminal", id: tabId });
    } else if (tabId === "files" || tabId === "meetings" || tabId === "tasks" || tabId === "aside") {
      __mtmPushClosedTab(k, { kind: tabId, id: tabId });
    }
    __mtmRemoveUnifiedTab(k, tabId);
    if (tabId.startsWith("browser:")) {
      const pid = tabId.slice(8);
      closingBrowserIds.add(pid);
      setBrowserNames(pid, void 0);
      void props.browser?.action?.({ type: "tabs.close", tabID: pid });
    } else if (tabId.startsWith("file://")) {
      closingFileTabs.add(tabId);
      props.closeFileTab?.(tabId);
    } else if (tabId.startsWith("terminal:")) {
      const ptyId = tabId.slice(9);
      closingTerminalIds.add(ptyId);
      __mtmReleaseUnifiedTerminal(k, ptyId);
      void props.terminal?.close?.(ptyId);
    }
  };

  const reopenLastClosedTab = () => {
    const k = key();
    const entry = __mtmPopClosedTab(k);
    if (!entry) return false;
    if (!props.open()) props.view?.()?.sidePanel?.open?.();
    if (entry.kind === "browser") {
      if (!browserAvailable()) return false;
      pendingActivateBrowser = true;
      if (entry.url && entry.url !== "about:blank") {
        void props.browser.action({ type: "tabs.open", url: entry.url });
      } else {
        openBrowserTab();
      }
      return true;
    }
    if (entry.kind === "file" && isSessionMode() && props.selectFileTab) {
      props.selectFileTab(entry.id);
      return true;
    }
    if (entry.kind === "files" && isSessionMode()) {
      openFilesExplorer();
      return true;
    }
    if (entry.kind === "meetings" && meetingsAvailable()) {
      openMeetingsTab();
      return true;
    }
    if (entry.kind === "terminal" && isSessionMode() && props.terminal) {
      openTerminalTab(false);
      return true;
    }
    if (entry.kind === "tasks" && isSessionMode() && props.tasksEnabled?.()) {
      openTasksTab();
      return true;
    }
    if (entry.kind === "aside" && isSessionMode() && props.asideEnabled?.()) {
      openAsideTab();
      return true;
    }
    return false;
  };

  const cycleUnifiedTab = (delta) => {
    const list = order();
    if (list.length < 2) return false;
    const cur = activeTabId();
    const idx = list.indexOf(cur);
    const nextIdx = idx === -1 ? 0 : (idx + delta + list.length) % list.length;
    selectUnifiedTab(list[nextIdx]);
    return true;
  };

  const closeActiveUnifiedTab = () => {
    const active = activeTabId();
    if (active) {
      closeUnifiedTab(active);
      return true;
    }
    if (props.open()) {
      props.onClosePanel?.();
      return true;
    }
    return false;
  };

  createEffect(() => {
    const k = key();
    if (!k) return;
    __mtmUnifiedClosers.set(k, closeActiveUnifiedTab);
    onCleanup(() => {
      if (__mtmUnifiedClosers.get(k) === closeActiveUnifiedTab) {
        __mtmUnifiedClosers.delete(k);
      }
    });
  });

  createEffect(() => {
    if (!props.open() || !chat.active()) setAddMenuOpen(false);
  });

  onMount(() => {
    const onUnifiedKeyDown = (event) => {
      if (!__mtmUnifiedRightPanel() || !chat.active() || event.repeat) return;

      const isMac = platform.os === "macos";
      const mod = isMac ? event.metaKey : event.ctrlKey;
      const keyName = layoutAwareKey(event);

      // Ctrl+T / Cmd+T -> open (or toggle) the "+" menu in the right panel
      if (mod && !event.shiftKey && !event.altKey && keyName === "t") {
        if (addMenuOpen()) {
          setAddMenuOpen(false);
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        if (document.querySelector(\`[role="dialog"], [role="alertdialog"], \${OPEN_OVERLAY}\`)) return;
        if (!props.open()) {
          props.view?.()?.sidePanel?.open?.();
          requestAnimationFrame(() => {
            window.focus?.();
            setAddMenuOpen(true);
          });
        } else {
          window.focus?.();
          setAddMenuOpen(true);
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }

      if (document.querySelector(\`[role="dialog"], [role="alertdialog"], \${OPEN_OVERLAY}\`)) return;

      // Ctrl+Tab / Ctrl+Shift+Tab (standard on Windows, Linux, and macOS)
      if (event.ctrlKey && !event.metaKey && !event.altKey && event.key === "Tab") {
        if (!props.open() || order().length < 2) return;
        if (cycleUnifiedTab(event.shiftKey ? -1 : 1)) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }

      // Ctrl+PageDown / Ctrl+PageUp -> next / previous unified tab
      if (event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && (event.key === "PageDown" || event.key === "PageUp")) {
        if (!props.open() || order().length < 2) return;
        if (cycleUnifiedTab(event.key === "PageDown" ? 1 : -1)) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }

      // Ctrl+Shift+T / Cmd+Shift+T -> reopen last closed tab
      if (mod && event.shiftKey && !event.altKey && keyName === "t") {
        if (reopenLastClosedTab()) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }

      if (!mod || event.shiftKey || event.altKey) return;
      if (!props.open()) return;

      // Ctrl+W / Cmd+W -> close active tab of ANY type (or close empty panel)
      if (keyName === "w") {
        if (closeActiveUnifiedTab()) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }

      // Ctrl+1..9 / Cmd+1..9 -> jump to tab by index (9 = last tab)
      if (/^Digit[1-9]$/.test(event.code)) {
        const list = order();
        if (list.length === 0) return;
        const num = Number(event.code.slice(5));
        const target = num === 9 ? list[list.length - 1] : list[num - 1];
        if (target) {
          selectUnifiedTab(target);
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }

      // Ctrl+R / Cmd+R -> refresh active tab content instead of reloading whole app
      if (keyName === "r") {
        const active = activeTabId();
        if (active?.startsWith("browser:")) {
          const pid = active.slice(8);
          void props.browser?.action?.({ type: "reload", tabID: pid });
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        if (active === "files" && props.refreshFilesTree) {
          props.refreshFilesTree();
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        if (active?.startsWith("file://") && props.refreshFileTab) {
          props.refreshFileTab(active);
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        if (active === "meetings" && meetingsAvailable()) {
          void memento.refreshLibrary?.();
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        return;
      }

      // Ctrl+L / Cmd+L -> focus address/search bar of active tab
      if (keyName === "l") {
        const active = activeTabId();
        if (active?.startsWith("browser:")) {
          const address = document.getElementById("multitool-browser-address");
          if (address) {
            address.focus();
            event.preventDefault();
            event.stopImmediatePropagation();
          }
          return;
        }
        if (active === "files" || active === "meetings") {
          const searchInput = root.querySelector(
            '.mtm-urp-body input:not([type="file"]):not([type="hidden"]):not([type="checkbox"]):not([type="radio"])'
          );
          if (searchInput instanceof HTMLElement && searchInput.offsetParent !== null) {
            searchInput.focus();
            if ("select" in searchInput && typeof searchInput.select === "function") searchInput.select();
            event.preventDefault();
            event.stopImmediatePropagation();
          }
          return;
        }
      }
    };

    window.addEventListener("keydown", onUnifiedKeyDown, true);
    onCleanup(() => window.removeEventListener("keydown", onUnifiedKeyDown, true));
  });

  const closeOtherTabs = (keepId) => {
    const allIds = [...order()];
    for (const id of allIds) {
      if (id !== keepId) closeUnifiedTab(id);
    }
    selectUnifiedTab(keepId);
  };

  const activeBrowserId = createMemo(() => {
    const a = activeTabId();
    if (!a || !a.startsWith("browser:")) return void 0;
    const pid = a.slice(8);
    return browserPages().some((p) => p.id === pid) ? pid : void 0;
  });

  const activeFileId = createMemo(() => {
    const a = activeTabId();
    return a && a.startsWith("file://") ? a : void 0;
  });

  const activeTerminalId = createMemo(() => {
    const a = activeTabId();
    if (!a || !a.startsWith("terminal:")) return void 0;
    const pid = a.slice(9);
    return props.terminal?.all?.().some((p) => p.id === pid) ? pid : void 0;
  });

  const takeBrowserAddressFocus = () => {
    const take = browserAddressFocus;
    browserAddressFocus = false;
    return take;
  };

  // Tab strip scroll edges, drag reorder, rename & context menu
  let listEl;
  const [more, setMore] = createStore({ left: false, right: false });
  const updateEdges = () => {
    if (!listEl) return;
    setMore({
      left: listEl.scrollLeft > 1,
      right: listEl.scrollLeft + listEl.clientWidth < listEl.scrollWidth - 1
    });
  };
  const watch = new ResizeObserver(updateEdges);
  onCleanup(() => watch.disconnect());

  createEffect(
    on$1(activeTabId, (id) => {
      if (!id) return;
      requestAnimationFrame(() => {
        const reduced = window.__mtmPanelPrimitives?.reducedMotion?.() ?? false;
        listEl?.querySelector(\`[data-tab-id="\${CSS.escape(id)}"]\`)?.scrollIntoView({
          inline: "nearest",
          block: "nearest",
          behavior: reduced ? "auto" : "smooth"
        });
        updateEdges();
      });
    })
  );

  const tabDrag = window.__mtmPanelPrimitives?.createTabDrag
    ? window.__mtmPanelPrimitives.createTabDrag({
        chips: (el) => [...el.querySelectorAll("[data-mtm-urp-tab]")],
        idOf: (chip) => chip.dataset.tabId,
        onMove: (ids, from, to) => __mtmReorderUnifiedTabs(key(), ids, from, to)
      })
    : null;

  const [renamingId, setRenamingId] = createSignal(null);
  const [tabMenu, setTabMenu] = createStore({ open: false, x: 0, y: 0, id: null });
  let renameRequested = false;

  const tabMenuBrowserPage = () => {
    if (!tabMenu.id || !tabMenu.id.startsWith("browser:")) return void 0;
    const pid = tabMenu.id.slice(8);
    return browserPages().find((p) => p.id === pid);
  };
  const tabMenuBrowserUrl = () => {
    const page = tabMenuBrowserPage();
    return page && __mtmSiteOf(page.url) ? page.url : void 0;
  };
  const tabMenuCanRename = () => Boolean(tabMenu.id && (tabMenu.id.startsWith("browser:") || tabMenu.id.startsWith("terminal:")));

  const expandLabel = () =>
    props.expanded()
      ? ru()
        ? "Свернуть панель"
        : "Restore panel"
      : ru()
        ? "Развернуть на весь чат"
        : "Expand to full chat";

  const PanelTopComp = props.PanelTop || window.__mtmPanelPrimitives?.PanelTop;
  const BrowserPanelComp = props.BrowserPanel || window.__mtmPanelPrimitives?.BrowserPanel;

  const root = document.createElement("div");
  root.className = "mtm-urp-root relative min-w-0 h-full flex-1 flex flex-col overflow-hidden bg-background-base";

  // Top strip (docked into titlebar on desktop, inline when overlay)
  if (PanelTopComp) {
    insert(
      root,
      createComponent(PanelTopComp, {
        get docked() {
          return Boolean(props.docked());
        },
        get children() {
          const tabsRoot = document.createElement("div");
          tabsRoot.setAttribute("data-component", "tabs");
          tabsRoot.setAttribute("data-variant", "normal");
          tabsRoot.setAttribute("data-orientation", "horizontal");
          tabsRoot.className = "!h-auto shrink-0 mtm-urp-strip-root";

          const sticky = document.createElement("div");
          sticky.className =
            "sticky top-0 shrink-0 flex items-center after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-[light-dark(var(--deslop-primary-10),var(--border-weaker-base))]";

          const tabsList = document.createElement("div");
          tabsList.setAttribute("data-slot", "tabs-list");
          tabsList.setAttribute("data-browser-tabs", "");
          tabsList.setAttribute("data-mtm-urp-list", "");
          tabsList.setAttribute("data-titlebar-no-drag", "");
          tabsList.setAttribute("role", "tablist");
          tabsList.className = "min-w-0";
          tabsList.addEventListener("scroll", updateEdges);
          if (tabDrag) {
            tabsList.addEventListener("pointerdown", tabDrag.onPointerDown);
            tabsList.addEventListener("click", tabDrag.onClickCapture, true);
          }

          onMount(() => {
            listEl = tabsList;
            watch.observe(tabsList);
            updateEdges();
          });

          createRenderEffect(() => {
            setAttribute(tabsList, "data-more-left", more.left ? "" : void 0);
            setAttribute(tabsList, "data-more-right", more.right ? "" : void 0);
            tabsList.classList.toggle("mtm-urp-list-empty", order().length === 0);
          });

          insert(
            tabsList,
            createComponent(For, {
              get each() {
                return order();
              },
              children: (tabId) => {
                if (tabId.startsWith("browser:")) {
                  const pid = tabId.slice(8);
                  const page = () => browserPages().find((p) => p.id === pid);
                  const details = () => props.browser?.store?.state?.details?.[pid];
                  return createComponent(Show, {
                    get when() {
                      return page();
                    },
                    get children() {
                      return createComponent(__MtmUnifiedTabChip, {
                        id: tabId,
                        selected: () => activeTabId() === tabId,
                        title: () => browserNames[pid] ?? __mtmBrowserTabTitle(page(), ru()),
                        renaming: () => renamingId() === tabId,
                        menuOpen: () => tabMenu.open && tabMenu.id === tabId,
                        watch,
                        onSelect: () => selectUnifiedTab(tabId),
                        onClose: () => closeUnifiedTab(tabId),
                        onRename: () => setRenamingId(tabId),
                        onRenamed: (val) => {
                          setRenamingId(null);
                          if (val === void 0) return;
                          const def = __mtmBrowserTabTitle(page(), ru());
                          setBrowserNames(pid, val && val !== def ? val : void 0);
                        },
                        onMenu: (ev) => {
                          setTabMenu({ open: true, x: ev.clientX, y: ev.clientY, id: tabId });
                        },
                        renderIcon: () =>
                          createComponent(Show, {
                            get when() {
                              return page()?.loading;
                            },
                            get fallback() {
                              return createComponent(Show, {
                                get when() {
                                  return details()?.icon;
                                },
                                get fallback() {
                                  return createComponent(Icon, { name: "globe", size: "small" });
                                },
                                children: (iconSrc) => {
                                  const img = document.createElement("img");
                                  img.className = "size-3.5 shrink-0 rounded-[3px]";
                                  img.alt = "";
                                  createRenderEffect(() => setAttribute(img, "src", iconSrc()));
                                  return img;
                                }
                              });
                            },
                            get children() {
                              return createComponent(Spinner, { "class": "size-3.5" });
                            }
                          }),
                        renderBadge: () =>
                          createComponent(SoundSlot, {
                            get state() {
                              const d = details();
                              return d?.muted ? "muted" : d?.audible ? "playing" : void 0;
                            },
                            margin: "0 -2px",
                            gone: "0 -6px 0 0",
                            onToggle: () => void props.browser?.mute?.(pid, !details()?.muted)
                          })
                      });
                    }
                  });
                }

                if (tabId.startsWith("file://")) {
                  const filePath = () => props.pathFromTab?.(tabId);
                  return createComponent(__MtmUnifiedTabChip, {
                    id: tabId,
                    selected: () => activeTabId() === tabId,
                    title: () => {
                      const p = filePath();
                      return p ? props.getFilename?.(p) || p : tabId;
                    },
                    watch,
                    onSelect: () => selectUnifiedTab(tabId),
                    onClose: () => closeUnifiedTab(tabId),
                    onMenu: (ev) => {
                      if (props.openFileMenu) props.openFileMenu(tabId, ev);
                      else setTabMenu({ open: true, x: ev.clientX, y: ev.clientY, id: tabId });
                    },
                    renderIcon: () => {
                      const p = filePath();
                      if (p && props.renderFileIcon) return props.renderFileIcon(p);
                      return createComponent(Icon, { name: "file-doc", size: "small" });
                    }
                  });
                }

                if (tabId.startsWith("terminal:")) {
                  const ptyId = tabId.slice(9);
                  const pty = () => props.terminal?.all?.().find((t) => t.id === ptyId);
                  return createComponent(Show, {
                    get when() {
                      return pty();
                    },
                    get children() {
                      return createComponent(__MtmUnifiedTabChip, {
                        id: tabId,
                        selected: () => activeTabId() === tabId,
                        title: () => props.getTerminalLabel?.(pty()) || language.t("terminal.title"),
                        renaming: () => renamingId() === tabId,
                        menuOpen: () => tabMenu.open && tabMenu.id === tabId,
                        watch,
                        onSelect: () => selectUnifiedTab(tabId),
                        onClose: () => closeUnifiedTab(tabId),
                        onRename: () => setRenamingId(tabId),
                        onRenamed: (val) => {
                          setRenamingId(null);
                          if (val && props.terminal?.update) {
                            props.terminal.update({ id: ptyId, title: val });
                          }
                        },
                        onMenu: (ev) => {
                          setTabMenu({ open: true, x: ev.clientX, y: ev.clientY, id: tabId });
                        },
                        renderIcon: () => createComponent(Icon, { name: "terminal", size: "small" })
                      });
                    }
                  });
                }

                if (tabId === "files") {
                  return createComponent(__MtmUnifiedTabChip, {
                    id: tabId,
                    selected: () => activeTabId() === tabId,
                    title: () => language.t("palette.group.files"),
                    menuOpen: () => tabMenu.open && tabMenu.id === tabId,
                    watch,
                    onSelect: () => selectUnifiedTab(tabId),
                    onClose: () => closeUnifiedTab(tabId),
                    onMenu: (ev) => setTabMenu({ open: true, x: ev.clientX, y: ev.clientY, id: tabId }),
                    renderIcon: () => createComponent(Icon, { name: "folder", size: "small" })
                  });
                }

                if (tabId === "meetings") {
                  return createComponent(__MtmUnifiedTabChip, {
                    id: tabId,
                    selected: () => activeTabId() === tabId,
                    title: () => (ru() ? "Встречи" : "Meetings"),
                    menuOpen: () => tabMenu.open && tabMenu.id === tabId,
                    watch,
                    onSelect: () => selectUnifiedTab(tabId),
                    onClose: () => closeUnifiedTab(tabId),
                    onMenu: (ev) => setTabMenu({ open: true, x: ev.clientX, y: ev.clientY, id: tabId }),
                    renderIcon: () => createComponent(Icon, { name: "calendar", size: "small" }),
                    renderBadge: () =>
                      createComponent(Show, {
                        get when() {
                          return Boolean(memento.live.recording);
                        },
                        get children() {
                          const dot = document.createElement("span");
                          dot.className = "mtm-urp-tab-dot mtm-urp-tab-dot-recording";
                          dot.setAttribute("aria-hidden", "true");
                          return dot;
                        }
                      })
                  });
                }

                if (tabId === "tasks") {
                  return createComponent(__MtmUnifiedTabChip, {
                    id: tabId,
                    selected: () => activeTabId() === tabId,
                    title: () => language.t("session.tasks.tab"),
                    menuOpen: () => tabMenu.open && tabMenu.id === tabId,
                    watch,
                    onSelect: () => selectUnifiedTab(tabId),
                    onClose: () => closeUnifiedTab(tabId),
                    onMenu: (ev) => setTabMenu({ open: true, x: ev.clientX, y: ev.clientY, id: tabId }),
                    renderIcon: () => createComponent(Icon, { name: "task", size: "small" })
                  });
                }

                if (tabId === "aside") {
                  return createComponent(__MtmUnifiedTabChip, {
                    id: tabId,
                    selected: () => activeTabId() === tabId,
                    title: () => language.t("session.aside.tab"),
                    menuOpen: () => tabMenu.open && tabMenu.id === tabId,
                    watch,
                    onSelect: () => selectUnifiedTab(tabId),
                    onClose: () => closeUnifiedTab(tabId),
                    onMenu: (ev) => setTabMenu({ open: true, x: ev.clientX, y: ev.clientY, id: tabId }),
                    renderIcon: () => createComponent(Icon, { name: "speech-bubble", size: "small" }),
                    renderBadge: () =>
                      createComponent(Show, {
                        get when() {
                          return props.aside?.()?.status === "streaming";
                        },
                        get children() {
                          const dot = document.createElement("span");
                          dot.className = "inline-block size-1.5 rounded-full bg-icon-info-active animate-pulse";
                          dot.setAttribute("aria-hidden", "true");
                          return dot;
                        }
                      })
                  });
                }

                return null;
              }
            })
          );

          const actions = document.createElement("div");
          actions.className = "flex min-w-fit flex-1 items-center gap-0.5 self-stretch pl-1 pr-1.5";
          insert(
            actions,
            createComponent(__MtmUnifiedAddMenu, {
              options: menuOptions,
              open: addMenuOpen,
              active: () => Boolean(props.open()) && Boolean(chat.active()),
              onOpenChange: setAddMenuOpen
            }),
            null
          );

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
                        return props.expanded() ? "arrows-in" : "arrows-out";
                      },
                      get ["aria-label"]() {
                        return expandLabel();
                      },
                      get ["aria-pressed"]() {
                        return props.expanded();
                      }
                    },
                    () => actionAttributes("unified.panel.expand", "chat"),
                    {
                      onClick: () => props.onExpand()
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
                return language.t("session.panel.close");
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
                        return language.t("session.panel.close");
                      }
                    },
                    () => actionAttributes("unified.panel.close", "chat"),
                    {
                      onClick: () => props.onClosePanel()
                    }
                  )
                );
              }
            }),
            null
          );

          sticky.appendChild(tabsList);
          sticky.appendChild(actions);
          tabsRoot.appendChild(sticky);
          return tabsRoot;
        }
      }),
      null
    );
  }

  // Body area
  const body = document.createElement("div");
  body.className = "mtm-urp-body relative flex-1 min-h-0 flex flex-col overflow-hidden bg-background-base";

  // 1) Empty picker when no tabs are open
  insert(
    body,
    createComponent(Show, {
      get when() {
        return order().length === 0 || !activeTabId();
      },
      get children() {
        return createComponent(__MtmUnifiedEmptyPicker, {
          options: emptyOptions,
          active: () => Boolean(props.open()) && Boolean(chat.active()) && (order().length === 0 || !activeTabId())
        });
      }
    }),
    null
  );

  // 2) Browser tab body (mounted ONLY while open && browser tab is active so WebContentsView hides immediately on switch!)
  if (BrowserPanelComp) {
    insert(
      body,
      createComponent(Show, {
        get when() {
          return props.open() ? activeBrowserId() : void 0;
        },
        keyed: true,
        children: (id) =>
          createComponent(BrowserPanelComp, {
            browser: props.browser,
            tabID: id,
            get focusAddress() {
              return takeBrowserAddressFocus();
            }
          })
      }),
      null
    );
  }

  // 3) Files explorer body
  if (props.filesList) {
    insert(
      body,
      createComponent(Show, {
        get when() {
          return activeTabId() === "files";
        },
        get children() {
          const wrap = document.createElement("div");
          wrap.className = "flex flex-col h-full min-h-0 overflow-hidden";
          insert(wrap, () => props.filesList());
          return wrap;
        }
      }),
      null
    );
  }

  // 4) Opened File tab body
  if (props.renderFileContent) {
    insert(
      body,
      createComponent(Show, {
        get when() {
          return activeFileId();
        },
        keyed: true,
        children: (tab) => props.renderFileContent(tab, () => Boolean(props.open()) && activeTabId() === tab)
      }),
      null
    );
  }

  // 5) Meetings body (without duplicate top strip)
  insert(
    body,
    createComponent(Show, {
      get when() {
        return activeTabId() === "meetings" && meetingsAvailable() && Boolean(window.__mtmMeetings?.PanelBody);
      },
      get children() {
        return createComponent(window.__mtmMeetings.PanelBody, {});
      }
    }),
    null
  );

  // 6) Terminal tab body
  if (props.renderTerminalContent) {
    insert(
      body,
      createComponent(Show, {
        get when() {
          return props.open() ? activeTerminalId() : void 0;
        },
        keyed: true,
        children: (ptyId) => props.renderTerminalContent(ptyId, () => Boolean(props.open()) && activeTabId() === "terminal:" + ptyId)
      }),
      null
    );
  }

  // 7) Agents (tasks) tab body
  if (props.renderTasks) {
    insert(
      body,
      createComponent(Show, {
        get when() {
          return activeTabId() === "tasks" && Boolean(props.tasksEnabled?.());
        },
        get children() {
          const wrap = document.createElement("div");
          wrap.className = "flex flex-col h-full min-h-0 overflow-hidden";
          insert(wrap, () => props.renderTasks());
          return wrap;
        }
      }),
      null
    );
  }

  // 8) Aside tab body
  if (props.renderAside) {
    insert(
      body,
      createComponent(Show, {
        get when() {
          return activeTabId() === "aside" && Boolean(props.asideEnabled?.());
        },
        get children() {
          const wrap = document.createElement("div");
          wrap.className = "flex flex-col h-full min-h-0 overflow-hidden";
          insert(wrap, () => props.renderAside());
          return wrap;
        }
      }),
      null
    );
  }

  root.appendChild(body);

  // Unified tab right-click context menu
  insert(
    root,
    createComponent(DropdownMenu, {
      get open() {
        return tabMenu.open;
      },
      onOpenChange: (val) => setTabMenu("open", val),
      getAnchorRect: () => ({ x: tabMenu.x, y: tabMenu.y, width: 0, height: 0 }),
      placement: "bottom-start",
      gutter: 0,
      get children() {
        return createComponent(DropdownMenu.Portal, {
          get children() {
            return createComponent(DropdownMenu.Content, {
              "data-browser-cover": "",
              onCloseAutoFocus: (ev) => {
                if (!renameRequested) return;
                ev.preventDefault();
                renameRequested = false;
                const id = tabMenu.id;
                requestAnimationFrame(() => {
                  if (id) setRenamingId(id);
                });
              },
              get children() {
                return [
                  createComponent(Show, {
                    get when() {
                      return tabMenuCanRename();
                    },
                    get children() {
                      return [
                        createComponent(DropdownMenu.Item, {
                          onSelect: () => {
                            renameRequested = true;
                          },
                          get children() {
                            return [
                              createComponent(Icon, { name: actionIcon.rename, size: "small" }),
                              language.t("common.rename")
                            ];
                          }
                        }),
                        createComponent(DropdownMenu.Separator, {})
                      ];
                    }
                  }),
                  createComponent(Show, {
                    get when() {
                      return Boolean(tabMenuBrowserPage());
                    },
                    get children() {
                      return [
                        createComponent(DropdownMenu.Item, {
                          get disabled() {
                            return !tabMenuBrowserUrl();
                          },
                          onSelect: () => {
                            const url = tabMenuBrowserUrl();
                            if (url) platform.openLink(url);
                          },
                          get children() {
                            return [
                              createComponent(Icon, { name: "square-arrow-top-right", size: "small" }),
                              defaultBrowser()
                                ? ru()
                                  ? \`Открыть в \${defaultBrowser()}\`
                                  : \`Open in \${defaultBrowser()}\`
                                : ru()
                                  ? "Открыть в браузере по умолчанию"
                                  : "Open in the default browser"
                            ];
                          }
                        }),
                        createComponent(DropdownMenu.Item, {
                          get disabled() {
                            return !tabMenuBrowserUrl();
                          },
                          onSelect: () => {
                            const url = tabMenuBrowserUrl();
                            if (url) void navigator.clipboard?.writeText(url);
                          },
                          get children() {
                            return [
                              createComponent(Icon, { name: "link", size: "small" }),
                              ru() ? "Копировать ссылку" : "Copy link"
                            ];
                          }
                        }),
                        createComponent(DropdownMenu.Separator, {})
                      ];
                    }
                  }),
                  createComponent(DropdownMenu.Item, {
                    onSelect: () => {
                      if (tabMenu.id) closeUnifiedTab(tabMenu.id);
                    },
                    get children() {
                      return [
                        createComponent(Icon, { name: "close-small", size: "small" }),
                        language.t("common.closeTab")
                      ];
                    }
                  }),
                  createComponent(DropdownMenu.Item, {
                    get disabled() {
                      return order().length < 2;
                    },
                    onSelect: () => {
                      if (tabMenu.id) closeOtherTabs(tabMenu.id);
                    },
                    get children() {
                      return [
                        createComponent(Icon, { name: "close-small", size: "small" }),
                        language.t("session.files.closeOtherTabs")
                      ];
                    }
                  })
                ];
              }
            });
          }
        });
      }
    }),
    null
  );

  return root;
}

if (typeof window !== "undefined") {
  window.__mtmUnifiedPanel = {
    isEnabled: __mtmUnifiedRightPanel,
    Toggle: __MtmUnifiedPanelToggle,
    Body: __MtmUnifiedPanelBody,
    isTerminalClaimed: __mtmIsTerminalClaimed,
    hasActiveTab: (key) => Boolean(__mtmGetUnifiedSession(key).active),
    closeActiveTab: (key) => Boolean(__mtmUnifiedClosers.get(key)?.())
  };
}
`;

  const edits = [
    [
      "inject unified panel helpers after meetings helpers",
      /if \(typeof window !== "undefined"\) \{\r?\n  window\.__mtmMeetings = \{[\s\S]*?\r?\n  \};\r?\n\}/,
      (m) => `${m}${helperBlock}`
    ],
    [
      "layout.view sidePanel memos for unified mode",
      /const sidePanelOpened = createMemo\(\(\) => panel\(\)\.opened && \(panel\(\)\.mode !== "meetings" \|\| __mtmMeetingsInPanel\(\)\)\);\r?\n        const filesPanelOpened = createMemo\(\(\) => panel\(\)\.opened && panel\(\)\.mode !== "browser" && panel\(\)\.mode !== "meetings"\);\r?\n        const browserPanelOpened = createMemo\(\(\) => panel\(\)\.opened && panel\(\)\.mode === "browser"\);\r?\n        const meetingsPanelOpened = createMemo\(\(\) => __mtmMeetingsInPanel\(\) && panel\(\)\.opened && panel\(\)\.mode === "meetings"\);/,
      () => `const sidePanelOpened = createMemo(() => __mtmUnifiedRightPanel() ? panel().opened : panel().opened && (panel().mode !== "meetings" || __mtmMeetingsInPanel()));
        const filesPanelOpened = createMemo(() => __mtmUnifiedRightPanel() ? panel().opened && __mtmIsUnifiedKindActive(key2(), "files") : panel().opened && panel().mode !== "browser" && panel().mode !== "meetings");
        const browserPanelOpened = createMemo(() => __mtmUnifiedRightPanel() ? panel().opened && __mtmIsUnifiedKindActive(key2(), "browser") : panel().opened && panel().mode === "browser");
        const meetingsPanelOpened = createMemo(() => __mtmMeetingsInPanel() && (__mtmUnifiedRightPanel() ? panel().opened && __mtmIsUnifiedKindActive(key2(), "meetings") : panel().opened && panel().mode === "meetings"));`
    ],
    [
      "layout.view sidePanel/filesPanel/browserPanel/meetingsPanel actions",
      /sidePanel: \{\r?\n            opened: sidePanelOpened\r?\n          \},\r?\n          filesPanel: \{\r?\n            opened: filesPanelOpened,\r?\n            open\(\) \{\r?\n              setPanel\(true, "files"\);\r?\n            \},\r?\n            \/\/ Closes the slot only while it shows the files panel: a stray\r?\n            \/\/ "close files" must not shut the browser the user is looking at\.\r?\n            close\(\) \{\r?\n              if \(filesPanelOpened\(\)\) setPanel\(false, "files"\);\r?\n            \},\r?\n            toggle\(\) \{\r?\n              setPanel\(!filesPanelOpened\(\), "files"\);\r?\n            \}\r?\n          \},\r?\n          browserPanel: \{\r?\n            opened: browserPanelOpened,\r?\n            open\(\) \{\r?\n              setPanel\(true, "browser"\);\r?\n            \},\r?\n            close\(\) \{\r?\n              if \(browserPanelOpened\(\)\) setPanel\(false, "browser"\);\r?\n            \},\r?\n            toggle\(\) \{\r?\n              setPanel\(!browserPanelOpened\(\), "browser"\);\r?\n            \}\r?\n          \},\r?\n          meetingsPanel: \{\r?\n            opened: meetingsPanelOpened,\r?\n            open\(\) \{\r?\n              if \(!__mtmMeetingsInPanel\(\)\) return;\r?\n              setPanel\(true, "meetings"\);\r?\n            \},\r?\n            close\(\) \{\r?\n              if \(panel\(\)\.opened && panel\(\)\.mode === "meetings"\) setPanel\(false, "meetings"\);\r?\n            \},\r?\n            toggle\(\) \{\r?\n              if \(!__mtmMeetingsInPanel\(\)\) return;\r?\n              setPanel\(!meetingsPanelOpened\(\), "meetings"\);\r?\n            \}\r?\n          \},/,
      () => `sidePanel: {
            opened: sidePanelOpened,
            open() {
              setPanel(true, __mtmUnifiedRightPanel() ? "unified" : panel().mode || "files");
            },
            close() {
              setPanel(false, panel().mode || "files");
            },
            toggle() {
              setPanel(!sidePanelOpened(), __mtmUnifiedRightPanel() ? "unified" : panel().mode || "files");
            }
          },
          filesPanel: {
            opened: filesPanelOpened,
            open() {
              if (__mtmUnifiedRightPanel()) {
                setPanel(true, "unified");
                __mtmEmitUnifiedOpen(key2(), "files");
                return;
              }
              setPanel(true, "files");
            },
            close() {
              if (__mtmUnifiedRightPanel()) return;
              if (filesPanelOpened()) setPanel(false, "files");
            },
            toggle() {
              if (__mtmUnifiedRightPanel()) {
                if (panel().opened && __mtmIsUnifiedKindActive(key2(), "files")) {
                  setPanel(false, "unified");
                } else {
                  setPanel(true, "unified");
                  __mtmEmitUnifiedOpen(key2(), "files");
                }
                return;
              }
              setPanel(!filesPanelOpened(), "files");
            }
          },
          browserPanel: {
            opened: browserPanelOpened,
            open() {
              if (__mtmUnifiedRightPanel()) {
                setPanel(true, "unified");
                __mtmEmitUnifiedOpen(key2(), "browser");
                return;
              }
              setPanel(true, "browser");
            },
            close() {
              if (__mtmUnifiedRightPanel()) return;
              if (browserPanelOpened()) setPanel(false, "browser");
            },
            toggle() {
              if (__mtmUnifiedRightPanel()) {
                if (panel().opened && __mtmIsUnifiedKindActive(key2(), "browser")) {
                  setPanel(false, "unified");
                } else {
                  setPanel(true, "unified");
                  __mtmEmitUnifiedOpen(key2(), "browser");
                }
                return;
              }
              setPanel(!browserPanelOpened(), "browser");
            }
          },
          meetingsPanel: {
            opened: meetingsPanelOpened,
            open() {
              if (!__mtmMeetingsInPanel()) return;
              if (__mtmUnifiedRightPanel()) {
                setPanel(true, "unified");
                __mtmEmitUnifiedOpen(key2(), "meetings");
                return;
              }
              setPanel(true, "meetings");
            },
            close() {
              if (__mtmUnifiedRightPanel()) return;
              if (panel().opened && panel().mode === "meetings") setPanel(false, "meetings");
            },
            toggle() {
              if (!__mtmMeetingsInPanel()) return;
              if (__mtmUnifiedRightPanel()) {
                if (panel().opened && __mtmIsUnifiedKindActive(key2(), "meetings")) {
                  setPanel(false, "unified");
                } else {
                  setPanel(true, "unified");
                  __mtmEmitUnifiedOpen(key2(), "meetings");
                }
                return;
              }
              setPanel(!meetingsPanelOpened(), "meetings");
            }
          },`
    ]
  ];

  const res = applyEdits(code, edits);
  if (!res.applied) return res;
  return {
    applied: true,
    code: `import { subscribeUnifiedRightPanelEnabled as __subscribeMtmUnifiedRightPanel, subscribeRightPanelToggleMount as __subscribeMtmRightPanelToggleMount, isUnifiedRightPanelToggleShortcut as __mtmIsUnifiedRightPanelToggleShortcut, hasOpenBlockingDialog as __mtmHasOpenBlockingDialog } from "/__mod__/plugins/unified-right-panel.js";\n${res.code}`,
    note: "Added unified right panel state, toggle button, empty picker, add menu, and mixed-tab strip"
  };
}

function patchPanelSizingChunk(code) {
  if (!code.includes("function createBrowserPanelState(") || !code.includes("function BrowserPanel(")) {
    return { skipped: true };
  }

  const edits = [
    [
      "browser onShortcut & onKeyDown delegate to unified right panel",
      /if \(mod && !event\.shift && !event\.alt && shortcut\(layoutAwareKey\(event\)\)\) return;([\s\S]*?)const onKeyDown = \(event\) => \{\r?\n    if \(!view\(\)\.browserPanel\.opened\(\) \|\| !owner2\(\) \|\| !chat\.active\(\)\) return;/,
      (_m, middle) =>
        `if (!window.__mtmUnifiedPanel?.isEnabled?.() && mod && !event.shift && !event.alt && shortcut(layoutAwareKey(event))) return;${middle}const onKeyDown = (event) => {
    if (window.__mtmUnifiedPanel?.isEnabled?.()) return;
    if (!view().browserPanel.opened() || !owner2() || !chat.active()) return;`
    ],
    [
      "browser.close unified guard",
      /function close\(id\) \{\r?\n    if \(\(store\.state\?\.tabs\.length \?\? 0\) <= 1\) view\(\)\.browserPanel\.close\(\);\r?\n    return action\(\{ type: "tabs\.close", tabID: id \}\);\r?\n  \}/,
      () => `function close(id) {
    if (!window.__mtmUnifiedPanel?.isEnabled?.() && (store.state?.tabs.length ?? 0) <= 1) view().browserPanel.close();
    return action({ type: "tabs.close", tabID: id });
  }`
    ],
    [
      "createBrowserPanelState auto-open unified guard",
      /if \(state\.tabs\.length > 0\) return;\r?\n    if \(inherited\) input\.close\(\);\r?\n    else void input\.browser\.open\(\);/,
      () => `if (window.__mtmUnifiedPanel?.isEnabled?.()) return;
    if (state.tabs.length > 0) return;
    if (inherited) input.close();
    else void input.browser.open();`
    ],
    [
      "blank browser tab title",
      /const tabTitle = \(page, ru\) => !page\.title \|\| page\.title === "about:blank" \|\| page\.url === "about:blank" \? ru \? "Новая вкладка" : "New tab" : page\.title;/,
      () => `const tabTitle = (page, ru) => !page.title || page.title === "about:blank" || page.url === "about:blank" ? ru ? "Браузер" : "Browser" : page.title;`
    ],
    [
      "expose panel primitives for unified right panel",
      /export \{\r?\n  BrowserTabStrip as B,/,
      (m) => `if (typeof window !== "undefined") {
  window.__mtmPanelPrimitives = {
    Tabs,
    PanelTop,
    BrowserPanel,
    TabRenameField,
    createTabDrag,
    animateTab,
    reducedMotion
  };
}
${m}`
    ]
  ];

  const res = applyEdits(code, edits);
  if (!res.applied) return res;
  return {
    applied: true,
    code: res.code,
    note: "Exposed panel primitives and guarded browser auto-close/auto-open for unified right panel"
  };
}

function patchSessionChunk(code) {
  if (!code.includes("function SessionSidePanel(") || !code.includes("window.__mtmMeetings?.PanelBody")) {
    return { skipped: true };
  }

  // Capture the exact dynamic DialogSelectFile preload call from the session chunk so it stays hash-independent.
  const filePickerMatch = code.match(/void __vitePreload\(\(\) => import\("\.\/dialog-select-file-[^"]+"\)[^\r\n]+\.then\(\(x\) => \{\r?\n\s*dialog\.show\(\(\) => createComponent\(x\.DialogSelectFile, \{\r?\n\s*mode: "files"\r?\n\s*\}\)\);\r?\n\s*\}\);/);
  if (!filePickerMatch) {
    return { applied: false, code, note: "Expected DialogSelectFile preload snippet in session chunk" };
  }
  const openFilePickerCode = filePickerMatch[0];

  const edits = [
    [
      "SessionHeader unified right panel toggle",
      /insert\(_el\$, createComponent\(FilesPanelToggle, \{\}\), null\);\r?\n        insert\(_el\$, createComponent\(BrowserPanelToggle, \{\}\), null\);\r?\n        if \(window\.__mtmMeetings\?\.Toggle\) \{\r?\n          insert\(_el\$, createComponent\(window\.__mtmMeetings\.Toggle, \{\r?\n            get view\(\) \{\r?\n              return view\(\);\r?\n            \}\r?\n          \}\), null\);\r?\n        \}/,
      () => `insert(_el$, createComponent(Show, {
          get when() {
            return !window.__mtmUnifiedPanel?.isEnabled?.();
          },
          get children() {
            return [
              createComponent(FilesPanelToggle, {}),
              createComponent(BrowserPanelToggle, {}),
              window.__mtmMeetings?.Toggle
                ? createComponent(window.__mtmMeetings.Toggle, {
                    get view() {
                      return view();
                    }
                  })
                : null
            ];
          }
        }), null);
        if (window.__mtmUnifiedPanel?.Toggle) {
          insert(_el$, createComponent(window.__mtmUnifiedPanel.Toggle, {
            get view() {
              return view();
            }
          }), null);
        }`
    ],
    [
      "SessionSidePanel fetch children & terminal/theme hooks",
      /useFetchSessionChildren\(\(\) => view\(\)\.filesPanel\.opened\(\)\);/,
      () => `const __mtmTerminal = useTerminal();
  const __mtmTheme = useTheme();
  const __mtmUnifiedOn = () => Boolean(window.__mtmUnifiedPanel?.isEnabled?.());
  useFetchSessionChildren(() => view().filesPanel.opened() || (__mtmUnifiedOn() && view().sidePanel.opened()));`
    ],
    [
      "SessionSidePanel guard browserShown/meetingsOpen in unified mode",
      /const meetingsOpen = createMemo\(\(\) => Boolean\(view\(\)\.meetingsPanel\?\.opened\(\) && __mtmMemento\.state\.available\)\);\r?\n  createEffect\(\(\) => \{\r?\n    const unregister = window\.__mtmMeetings\?\.registerOpener\?\.\(\(\) => view\(\)\.meetingsPanel\?\.open\(\)\);\r?\n    if \(unregister\) onCleanup\(unregister\);\r?\n  \}\);\r?\n  const browserShown = createMemo\(\(\) => browserOpen\(\) \|\| browserKept\(\) && !view\(\)\.filesPanel\.opened\(\) && !meetingsOpen\(\)\);/,
      () => `const meetingsOpen = createMemo(() => !__mtmUnifiedOn() && Boolean(view().meetingsPanel?.opened() && __mtmMemento.state.available));
  createEffect(() => {
    const unregister = window.__mtmMeetings?.registerOpener?.(() => view().meetingsPanel?.open());
    if (unregister) onCleanup(unregister);
  });
  const browserShown = createMemo(() => !__mtmUnifiedOn() && (browserOpen() || browserKept() && !view().filesPanel.opened() && !meetingsOpen()));`
    ],
    [
      "SessionSidePanel closePanel unified support",
      /if \(browserOpen\(\)\) view\(\)\.browserPanel\.close\(\);\r?\n    else if \(meetingsOpen\(\)\) view\(\)\.meetingsPanel\?\.close\(\);\r?\n    else view\(\)\.filesPanel\.close\(\);/,
      () => `if (__mtmUnifiedOn()) view().sidePanel.close?.();
    else if (browserOpen()) view().browserPanel.close();
    else if (meetingsOpen()) view().meetingsPanel?.close();
    else view().filesPanel.close();`
    ],
    [
      "SessionSidePanel render UnifiedPanelBody",
      /(if \(window\.__mtmMeetings\?\.PanelBody\) \{\r?\n      insert\((_el\$\d+), createComponent\(Show, \{\r?\n        get when\(\) \{\r?\n          return meetingsOpen\(\);\r?\n        \},[\s\S]*?\r?\n      \}\), (_el\$\d+)\);\r?\n    \})/,
      (m, _full, parentEl, markerEl) => `${m}
    if (window.__mtmUnifiedPanel?.Body) {
      insert(${parentEl}, createComponent(Show, {
        get when() {
          return __mtmUnifiedOn();
        },
        get children() {
          return createComponent(window.__mtmUnifiedPanel.Body, {
            mode: "session",
            panelKey: sessionKey,
            open,
            docked,
            expanded: () => store.expanded,
            onExpand: toggleExpanded,
            onClosePanel: closePanel,
            PanelTop,
            BrowserPanel,
            browser,
            view,
            tabsApi: tabs,
            fileTabs: openedTabs,
            pathFromTab: file2.pathFromTab,
            getFilename,
            selectFileTab: selectTab,
            closeFileTab: closeTab,
            filesList,
            tasksEnabled,
            asideEnabled,
            aside,
            terminal: __mtmTerminal,
            getTerminalLabel: (pty) => {
              if (!pty) return language.t("terminal.title");
              language.locale();
              const num = pty.titleNumber;
              if (pty.title && !(Number.isFinite(num) && num > 0 && isDefaultTitle(pty.title, num))) return pty.title;
              if (Number.isFinite(num) && num > 0) return language.t("terminal.title.numbered", { number: num });
              return pty.title || language.t("terminal.title");
            },
            openFilePicker: () => {
              ${openFilePickerCode}
            },
            refreshFilesTree: () => {
              void file2.tree.refresh("");
            },
            refreshFileTab: (tab) => {
              const target = file2.pathFromTab(tab);
              if (target) void file2.load(target, { force: true });
            },
            openFileMenu: (tab, event) => {
              const target = file2.pathFromTab(tab);
              if (!target) return;
              openMenu({
                path: isAbsoluteFilePath(target) ? target : path(sdk.directory, target),
                directory: false,
                tab
              }, event);
            },
            renderFileIcon: (filePath) => {
              const accent = fileCardLook(filePath).tint;
              return createComponent(FileIcon, {
                node: { path: filePath, type: "file" },
                "class": "size-4 shrink-0",
                style: { color: accent },
                mono: true
              });
            },
            renderFileContent: (tab, visible) =>
              createComponent(Tabs, {
                value: tab,
                "class": "flex flex-col h-full min-h-0 flex-1 overflow-hidden",
                get children() {
                  return createComponent(FileTabContent, {
                    tab,
                    get visible() {
                      return visible();
                    },
                    tree: fileTree
                  });
                }
              }),
            renderTerminalContent: (ptyId, visible) => {
              const ops = __mtmTerminal.bind();
              const themeKey = () => \`\${__mtmTheme.themeId()}:\${__mtmTheme.mode()}\`;
              return createComponent(Show, {
                get when() {
                  themeKey();
                  return __mtmTerminal.all().find((p) => p.id === ptyId);
                },
                children: (pty) => {
                  const wrap = document.createElement("div");
                  wrap.id = \`terminal-wrapper-\${ptyId}\`;
                  wrap.className = "mtm-urp-terminal-wrap flex-1 min-h-0 size-full overflow-hidden";
                  insert(
                    wrap,
                    createComponent(Terminal, {
                      get pty() {
                        return pty();
                      },
                      get autoFocus() {
                        return visible();
                      },
                      onConnect: () => ops.trim(ptyId),
                      get onCleanup() {
                        return ops.update;
                      },
                      onConnectError: () => ops.clone(ptyId)
                    })
                  );
                  return wrap;
                }
              });
            },
            renderTasks: () => createComponent(SessionTasksPanel, {}),
            renderAside: () => createComponent(SessionAsidePanel, {})
          });
        }
      }), ${markerEl});
    }`
    ],
    [
      "SessionSidePanel Files PanelTop docked guard for unified mode",
      /return memo\(\(\) => !!docked\(\)\)\(\) && !browserShown\(\) && !meetingsOpen\(\);/,
      () => `return memo(() => !!docked())() && !browserShown() && !meetingsOpen() && !__mtmUnifiedOn();`
    ],
    [
      "SessionSidePanel prevent duplicate legacy FileTabContent/filesList/tasks/aside mounts in unified mode",
      /return memo\(\(\) => !!filesPanelOpen\(\)\)\(\) && activeTab\(\) === "files";([\s\S]*?)return activeTab\(\) === "tasks";([\s\S]*?)return activeTab\(\) === "aside";([\s\S]*?)return activeFileTab\(\);/,
      (_m, g1, g2, g3) =>
        `return !__mtmUnifiedOn() && memo(() => !!filesPanelOpen())() && activeTab() === "files";${g1}return !__mtmUnifiedOn() && activeTab() === "tasks";${g2}return !__mtmUnifiedOn() && activeTab() === "aside";${g3}return !__mtmUnifiedOn() && activeFileTab();`
    ],
    [
      "SessionSidePanel aria-label & hide legacy files pane in unified mode",
      /var (_v\$\d*) = meetingsOpen\(\) \? language\.locale\(\) === "ru" \? "Встречи" : "Meetings" : browserOpen\(\) \? language\.locale\(\) === "ru" \? "Браузер" : "Browser" : language\.t\("palette\.group\.files"\),([\s\S]*?)(_v\$\d*) = !!\(browserShown\(\) \|\| meetingsOpen\(\)\);/,
      (_m, labelVar, middle, hideVar) =>
        `var ${labelVar} = __mtmUnifiedOn() ? language.locale() === "ru" ? "Правая панель" : "Right panel" : meetingsOpen() ? language.locale() === "ru" ? "Встречи" : "Meetings" : browserOpen() ? language.locale() === "ru" ? "Браузер" : "Browser" : language.t("palette.group.files"),${middle}${hideVar} = !!(browserShown() || meetingsOpen() || __mtmUnifiedOn());`
    ],
    [
      "TerminalPanel prevent duplicate mount when PTY claimed by unified right panel",
      /insert\((_el\$\d+), createComponent\(Show, \{\r?\n                get when\(\) \{\r?\n                  return activeTerminal\(\);\r?\n                \},\r?\n                keyed: true,/,
      (_m, elVar) => `insert(${elVar}, createComponent(Show, {
                get when() {
                  const active = activeTerminal();
                  if (!active) return void 0;
                  if (!opened() && window.__mtmUnifiedPanel?.isTerminalClaimed?.(active.id)) return void 0;
                  return active;
                },
                keyed: true,`
    ],
    [
      "useSessionCommands destructure sessionKey from useSessionLayout",
      /const terminal = useTerminal\(\);\r?\n  const navigate = useNavigate\(\);\r?\n  const \{\r?\n    params,\r?\n    tabs,\r?\n    view\r?\n  \} = useSessionLayout\(\);/,
      () => `const terminal = useTerminal();
  const navigate = useNavigate();
  const {
    params,
    sessionKey,
    tabs,
    view
  } = useSessionLayout();`
    ],
    [
      "Session command palette tab.close unified support",
      /const closeTab = \(\) => \{\r?\n    const tab = closableTab\(\);\r?\n    if \(!tab\) return;\r?\n    tabs\(\)\.close\(tab\);\r?\n  \};/,
      () => `const closeTab = () => {
    if (window.__mtmUnifiedPanel?.isEnabled?.()) {
      if (view().sidePanel.opened()) window.__mtmUnifiedPanel.closeActiveTab(sessionKey());
      return;
    }
    const tab = closableTab();
    if (!tab) return;
    tabs().close(tab);
  };`
    ],
    [
      "Session command palette tab.close disabled guard for unified mode",
      /id: "tab\.close",\r?\n    telemetry: "file\.tab\.close",\r?\n    title: language\.t\("command\.tab\.close"\),\r?\n    keybind: "mod\+w",\r?\n    disabled: !closableTab\(\),/,
      () => `id: "tab.close",
    telemetry: "file.tab.close",
    title: language.t("command.tab.close"),
    keybind: "mod+w",
    disabled: window.__mtmUnifiedPanel?.isEnabled?.() ? !(view().sidePanel.opened() && window.__mtmUnifiedPanel.hasActiveTab(sessionKey())) : !closableTab(),`
    ]
  ];

  const res = applyEdits(code, edits);
  if (!res.applied) return res;
  return {
    applied: true,
    code: res.code,
    note: "Integrated unified right panel into SessionHeader, SessionSidePanel, and TerminalPanel"
  };
}

function patchHomeChunk(code) {
  if (!code.includes("function HomeWithBrowser(") || !code.includes("window.__mtmMeetings?.PanelBody")) {
    return { skipped: true };
  }

  const edits = [
    [
      "HomeWithBrowser panelKey & opened for unified right panel",
      /const panelKey = createMemo\(\(\) => \{\r?\n    const folder = directory\(\);\r?\n    if \(folder\) return base64Encode\(folder\);\r?\n    return window\.__mtmMeetings\?\.isEnabled\?\.\(\) \? "__mtm_home__" : void 0;\r?\n  \}\);\r?\n  const view = createMemo\(\(\) => \{\r?\n    const key = panelKey\(\);\r?\n    return key \? layout\.view\(key\) : void 0;\r?\n  \}\);\r?\n  const opened = \(\) => Boolean\(view\(\)\?\.browserPanel\.opened\(\) \|\| view\(\)\?\.meetingsPanel\?\.opened\(\)\);/,
      () => `const panelKey = createMemo(() => {
    const folder = directory();
    if (folder) return base64Encode(folder);
    return window.__mtmUnifiedPanel?.isEnabled?.() || window.__mtmMeetings?.isEnabled?.() ? "__mtm_home__" : void 0;
  });
  const view = createMemo(() => {
    const key = panelKey();
    return key ? layout.view(key) : void 0;
  });
  const opened = () => Boolean(window.__mtmUnifiedPanel?.isEnabled?.() ? view()?.sidePanel?.opened() : view()?.browserPanel.opened() || view()?.meetingsPanel?.opened());`
    ],
    [
      "HomeWithBrowser titlebar toggle button",
      /(return createComponent\(Portal, \{\r?\n          get mount\(\) \{\r?\n            return slot\(\);\r?\n          \},\r?\n          get children\(\) \{\r?\n            return \[\r?\n              createComponent\(Show, \{\r?\n                get when\(\) \{\r?\n                  return Boolean\(directory\(\)\);\r?\n                \},[\s\S]*?window\.__mtmMeetings\?\.Toggle[\s\S]*?: null\r?\n            \];\r?\n          \}\r?\n        \}\);)/,
      () => `return createComponent(Portal, {
          get mount() {
            return slot();
          },
          get children() {
            return [
              createComponent(Show, {
                get when() {
                  return !window.__mtmUnifiedPanel?.isEnabled?.();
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
              }),
              window.__mtmUnifiedPanel?.Toggle
                ? createComponent(window.__mtmUnifiedPanel.Toggle, {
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
      /return memo\(\(\) => width\(\) > 0\)\(\) && \(directory\(\) \|\| \(window\.__mtmMeetings\?\.isEnabled\?\.\(\) \? "__mtm_home__" : void 0\)\);/,
      () => `return memo(() => width() > 0)() && (directory() || (window.__mtmUnifiedPanel?.isEnabled?.() || window.__mtmMeetings?.isEnabled?.() ? "__mtm_home__" : void 0));`
    ],
    [
      "Home Panel unified state",
      /const browserOpen = createMemo\(\(\) => props\.directory !== "__mtm_home__" && props\.view\.browserPanel\.opened\(\) && browser\.available\(\)\);\r?\n  const meetingsOpen = createMemo\(\(\) => Boolean\(props\.view\.meetingsPanel\?\.opened\(\)\)\);\r?\n  const open = createMemo\(\(\) => browserOpen\(\) \|\| meetingsOpen\(\)\);/,
      () => `const __mtmUnifiedOn = () => Boolean(window.__mtmUnifiedPanel?.isEnabled?.());
  const browserOpen = createMemo(() => !__mtmUnifiedOn() && props.directory !== "__mtm_home__" && props.view.browserPanel.opened() && browser.available());
  const meetingsOpen = createMemo(() => !__mtmUnifiedOn() && Boolean(props.view.meetingsPanel?.opened()));
  const open = createMemo(() => __mtmUnifiedOn() ? Boolean(props.view.sidePanel?.opened()) : browserOpen() || meetingsOpen());`
    ],
    [
      "Home Panel close handler",
      /if \(browserOpen\(\)\) props\.view\.browserPanel\.close\(\);\r?\n    else props\.view\.meetingsPanel\?\.close\(\);/,
      () => `if (__mtmUnifiedOn()) props.view.sidePanel?.close?.();
    else if (browserOpen()) props.view.browserPanel.close();
    else props.view.meetingsPanel?.close();`
    ],
    [
      "Home Panel render UnifiedPanelBody",
      /(insert\((_el\$\d+), createComponent\(Show, \{\r?\n      get when\(\) \{\r?\n        return meetingsOpen\(\) && Boolean\(window\.__mtmMeetings\?\.PanelBody\);\r?\n      \},)/,
      (m, _full, parentEl) => `insert(${parentEl}, createComponent(Show, {
      get when() {
        return __mtmUnifiedOn() && Boolean(window.__mtmUnifiedPanel?.Body);
      },
      get children() {
        return createComponent(window.__mtmUnifiedPanel.Body, {
          mode: "home",
          panelKey: () => key,
          open,
          docked: () => !props.overlay(),
          expanded,
          onExpand: () => setExpanded((value) => !value),
          onClosePanel: close,
          PanelTop,
          BrowserPanel,
          browser: props.directory !== "__mtm_home__" ? browser : void 0,
          view: () => props.view
        });
      }
    }));
    ${m}`
    ],
    [
      "Home Panel guard legacy browser branch in unified mode",
      /return browserOpen\(\) \|\| kept\(\) && !meetingsOpen\(\);/,
      () => `return !__mtmUnifiedOn() && (browserOpen() || kept() && !meetingsOpen());`
    ],
    [
      "Home Panel aria-label",
      /var (_v\$\d*) = meetingsOpen\(\) \? language\.locale\(\) === "ru" \? "Встречи" : "Meetings" : language\.locale\(\) === "ru" \? "Браузер" : "Browser",/,
      (_m, labelVar) => `var ${labelVar} = __mtmUnifiedOn() ? language.locale() === "ru" ? "Правая панель" : "Right panel" : meetingsOpen() ? language.locale() === "ru" ? "Встречи" : "Meetings" : language.locale() === "ru" ? "Браузер" : "Browser",`
    ]
  ];

  const res = applyEdits(code, edits);
  if (!res.applied) return res;
  return {
    applied: true,
    code: res.code,
    note: "Integrated unified right panel into HomeWithBrowser and Home Panel"
  };
}

export function createUnifiedRightPanelPlugin() {
  return {
    id: "unified-right-panel",
    name: "Unified Right Panel",
    version: "0.1.0",
    description: "Unifies Browser, Files, Terminal, Meetings, Agents, and Aside tabs inside one right side panel.",

    setup({ protocol }) {
      protocol.addChunkPatch({
        id: "unified-right-panel-core",
        match: /^\/assets\/index-[^/]+\.js$/,
        transform: patchIndexChunk
      });
      protocol.addChunkPatch({
        id: "unified-right-panel-browser",
        match: /^\/assets\/panel-sizing-[^/]+\.js$/,
        transform: patchPanelSizingChunk
      });
      protocol.addChunkPatch({
        id: "unified-right-panel-session",
        match: /^\/assets\/session-[^/]+\.js$/,
        transform: patchSessionChunk
      });
      protocol.addChunkPatch({
        id: "unified-right-panel-home",
        match: /^\/assets\/home-[^/]+\.js$/,
        transform: patchHomeChunk
      });
    }
  };
}
