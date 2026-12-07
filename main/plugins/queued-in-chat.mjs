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

function patchSessionChunk(code) {
  if (!code.includes("function SessionFollowupDock(") || !code.includes("function SessionComposerRegion(")) {
    return { skipped: true };
  }

  const helperBlock = `
const [__mtmQueuedInChat, __setMtmQueuedInChat] = createSignal(true);
__subscribeMtmQueuedInChat(__setMtmQueuedInChat);

function __mtmFormatQueuedClock(at, locale) {
  if (typeof at !== "number" || !Number.isFinite(at)) return "";
  try {
    return new Intl.DateTimeFormat(locale || undefined, {
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(at));
  } catch {
    const d = new Date(at);
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
}

function __mtmExtractQueuedText(prompt) {
  if (!Array.isArray(prompt)) return "";
  return prompt
    .map((part) => {
      if (!part) return "";
      if (part.type === "image" || part.type === "audio") return "";
      if (part.type === "agent") return "@" + (part.name || "");
      return typeof part.content === "string" ? part.content : "";
    })
    .join("")
    .replace(/^\\s+|\\s+$/g, "");
}

function __mtmExtractQueuedAttachments(item) {
  const out = [];
  const prompt = Array.isArray(item?.prompt) ? item.prompt : [];
  for (const part of prompt) {
    if (!part) continue;
    if (part.type === "image") {
      const isImg = typeof part.mime === "string" && part.mime.startsWith("image/") && Boolean(part.dataUrl);
      out.push({
        kind: isImg ? "image" : "file",
        src: isImg ? part.dataUrl : "",
        name: part.filename || (isImg ? "image" : "file")
      });
    } else if (part.type === "audio") {
      out.push({
        kind: "audio",
        src: "",
        name: part.filename || "audio"
      });
    }
  }
  const ctx = Array.isArray(item?.context) ? item.context : [];
  for (const c of ctx) {
    if (!c || c.type !== "file" || !c.path) continue;
    const base = String(c.path).split(/[\\\\/]/).pop() || String(c.path);
    out.push({
      kind: "file",
      src: "",
      name: base
    });
  }
  return out;
}

function __MtmQueuedChatList(props) {
  const language = useLanguage();
  const ru = () => language.locale() === "ru";
  const data = () => props.data;

  const container = document.createElement("div");
  container.className = "mtm-queued-chat-list";
  container.setAttribute("data-component", "mtm-queued-chat-list");

  createRenderEffect(() => {
    const centered = Boolean(props.centered);
    container.classList.toggle("content-column", centered);
    container.classList.toggle("w-full", !centered);
  });

  insert(
    container,
    createComponent(Show, {
      get when() {
        return Boolean(data()?.paused);
      },
      get children() {
        const status = document.createElement("div");
        status.className = "mtm-queued-chat-status";
        status.setAttribute("role", "status");
        insert(status, () => language.t("session.followupDock.paused"));
        return status;
      }
    }),
    null
  );

  insert(
    container,
    createComponent(For, {
      get each() {
        return data()?.items ?? [];
      },
      children: (item) => {
        const attachments = () => __mtmExtractQueuedAttachments(item);
        const text = () => __mtmExtractQueuedText(item.prompt);
        const isScheduledItem = () => typeof item.notBefore === "number";
        const clockText = () =>
          isScheduledItem()
            ? formatScheduledClock(item.notBefore, language.intl())
            : __mtmFormatQueuedClock(item.createdAt, language.intl());
        const sendLabel = () => (ru() ? "Отправить сейчас" : "Send now");

        const entry = document.createElement("div");
        entry.className = "mtm-queued-entry";
        entry.setAttribute("data-mtm-queued-id", item.id);

        const bubble = document.createElement("div");
        bubble.className = "mtm-queued-bubble";

        insert(
          bubble,
          createComponent(Show, {
            get when() {
              return attachments().length > 0;
            },
            get children() {
              const row = document.createElement("div");
              row.className = "mtm-queued-attachments";
              insert(
                row,
                createComponent(For, {
                  get each() {
                    return attachments();
                  },
                  children: (att) => {
                    if (att.kind === "image" && att.src) {
                      const thumb = document.createElement("div");
                      thumb.className = "mtm-queued-thumb";
                      thumb.title = att.name;
                      const img = document.createElement("img");
                      img.src = att.src;
                      img.alt = att.name;
                      thumb.appendChild(img);
                      return thumb;
                    }
                    const chip = document.createElement("span");
                    chip.className = "mtm-queued-file-chip";
                    chip.title = att.name;
                    insert(
                      chip,
                      createComponent(Icon, {
                        name: att.kind === "audio" ? "microphone" : "file-doc",
                        size: "small"
                      }),
                      null
                    );
                    const nameSpan = document.createElement("span");
                    nameSpan.className = "mtm-queued-file-name";
                    nameSpan.textContent = att.name;
                    chip.appendChild(nameSpan);
                    return chip;
                  }
                })
              );
              return row;
            }
          }),
          null
        );

        insert(
          bubble,
          createComponent(Show, {
            get when() {
              return text().length > 0;
            },
            get children() {
              const textEl = document.createElement("div");
              textEl.className = "mtm-queued-text";
              insert(textEl, text);
              return textEl;
            }
          }),
          null
        );

        const footer = document.createElement("div");
        footer.className = "mtm-queued-footer";
        footer.setAttribute("data-tooltip-group", "");

        insert(
          footer,
          createComponent(Show, {
            get when() {
              return clockText().length > 0;
            },
            get children() {
              const timeSpan = document.createElement("span");
              timeSpan.className = "mtm-queued-time";
              if (isScheduledItem()) {
                timeSpan.classList.add("mtm-queued-time-scheduled");
                insert(timeSpan, createComponent(Icon, { name: "clock", size: "small" }), null);
                timeSpan.title = language.t("session.followupDock.sendAt", { time: clockText() });
              }
              const clockNode = document.createElement("span");
              insert(clockNode, clockText);
              timeSpan.appendChild(clockNode);
              return timeSpan;
            }
          }),
          null
        );

        const sendBtn = document.createElement("button");
        sendBtn.type = "button";
        sendBtn.className = "mtm-queued-send-btn";
        sendBtn.addEventListener("click", () => data()?.onSend?.(item.id));
        spread(
          sendBtn,
          mergeProps(
            {
              get disabled() {
                return Boolean(data()?.sending);
              }
            },
            () => actionAttributes("chat.followup.send", "composer")
          ),
          false,
          true
        );
        insert(sendBtn, createComponent(Icon, { name: "arrow-up", size: "small" }), null);
        const sendText = document.createElement("span");
        insert(sendText, sendLabel);
        sendBtn.appendChild(sendText);
        footer.appendChild(sendBtn);

        insert(
          footer,
          createComponent(Tooltip, {
            get value() {
              return language.t("session.followupDock.edit");
            },
            placement: "top",
            get children() {
              const editBtn = document.createElement("button");
              editBtn.type = "button";
              editBtn.className = "mtm-queued-icon-btn";
              editBtn.addEventListener("click", () => data()?.onEdit?.(item.id));
              spread(
                editBtn,
                mergeProps(
                  {
                    get disabled() {
                      return Boolean(data()?.sending);
                    },
                    get ["aria-label"]() {
                      return language.t("session.followupDock.edit");
                    }
                  },
                  () => actionAttributes("chat.followup.edit", "composer")
                ),
                false,
                true
              );
              insert(editBtn, createComponent(Icon, { name: "pencil", size: "small" }));
              return editBtn;
            }
          }),
          null
        );

        insert(
          footer,
          createComponent(Tooltip, {
            get value() {
              return language.t("session.followupDock.remove");
            },
            placement: "top",
            get children() {
              const rmBtn = document.createElement("button");
              rmBtn.type = "button";
              rmBtn.className = "mtm-queued-icon-btn";
              rmBtn.addEventListener("click", () => data()?.onRemove?.(item.id));
              spread(
                rmBtn,
                mergeProps(
                  {
                    get disabled() {
                      return Boolean(data()?.sending);
                    },
                    get ["aria-label"]() {
                      return language.t("session.followupDock.remove");
                    }
                  },
                  () => actionAttributes("chat.followup.remove", "composer")
                ),
                false,
                true
              );
              insert(rmBtn, createComponent(Icon, { name: "close-small", size: "small" }));
              return rmBtn;
            }
          }),
          null
        );

        entry.appendChild(bubble);
        entry.appendChild(footer);
        return entry;
      }
    }),
    null
  );

  return container;
}
`;

  const edits = [
    [
      "inject __MtmQueuedChatList helper",
      /function SessionFollowupDock\(props\) \{/,
      (m) => `${helperBlock}\n${m}`
    ],
    [
      "SessionComposerRegion hide followup dock when queuedMessagesInChat is enabled",
      /insert\((_el\$\d+), createComponent\(Show, \{\r?\n          get when\(\) \{\r?\n            return props\.followup\?\.items\.length;\r?\n          \},\r?\n          get children\(\) \{\r?\n            return createComponent\(SessionFollowupDock,/,
      (_m, elVar) => `insert(${elVar}, createComponent(Show, {
          get when() {
            return !__mtmQueuedInChat() && props.followup?.items.length;
          },
          get children() {
            return createComponent(SessionFollowupDock,`
    ],
    [
      "MessageTimeline render in-chat queued messages below agent turns",
      /(insert\((_el\$\d+), createComponent\(Show, \{\r?\n            get when\(\) \{\r?\n              return props\.preparation;\r?\n            \},[\s\S]*?return _el\$\d+;\r?\n            \}\)\(\)\r?\n          \}\), null\);)/,
      (m, _full, listEl) => `${m}
          insert(${listEl}, createComponent(Show, {
            get when() {
              return __mtmQueuedInChat() && (props.queuedChat?.items?.length ?? 0) > 0;
            },
            get children() {
              return createComponent(__MtmQueuedChatList, {
                get centered() {
                  return props.centered;
                },
                get data() {
                  return props.queuedChat;
                }
              });
            }
          }), null);`
    ],
    [
      "queueFollowup stamp createdAt timestamp",
      /const queueFollowup = \(draft2\) => \{\r?\n    setFollowup\("items", draft2\.sessionID, \(items\) => \[\.\.\.items \?\? \[\], \{\r?\n      id: Identifier\.ascending\("message"\),\r?\n      \.\.\.draft2\r?\n    \}\]\);/,
      () => `const queueFollowup = (draft2) => {
    setFollowup("items", draft2.sessionID, (items) => [...items ?? [], {
      id: Identifier.ascending("message"),
      createdAt: Date.now(),
      ...draft2
    }]);`
    ],
    [
      "Page pass queuedChat prop into MessageTimeline",
      /(get messagesReady\(\) \{\r?\n                      return messagesReady\(\);\r?\n                    \},\r?\n                    anchor)/,
      (m) => `get queuedChat() {
                      return memo(() => !!(params.id && !isChildSession()))() ? {
                        items: queuedFollowups(),
                        paused: !!followup.paused[params.id] || !!followup.failed[params.id] || queuedFollowups().some((entry) => !isScheduled(entry)) && hasFailedTurn(params.id),
                        sending: sendingFollowup(),
                        onSend: (id) => {
                          void sendFollowup(params.id, id, { manual: true });
                        },
                        onRemove: removeFollowup,
                        onEdit: editFollowup
                      } : void 0;
                    },
                    ${m}`
    ]
  ];

  const res = applyEdits(code, edits);
  if (!res.applied) return res;
  return {
    applied: true,
    code: `import { subscribeQueuedInChatEnabled as __subscribeMtmQueuedInChat } from "/__mod__/plugins/queued-in-chat.js";\n${res.code}`,
    note: "Added in-chat dashed queued/scheduled messages list inside MessageTimeline"
  };
}

export function createQueuedInChatPlugin() {
  return {
    id: "queued-in-chat",
    name: "Queued Messages in Chat",
    version: "0.1.0",
    description: "Renders queued and scheduled messages directly inside the chat feed below the agent's response.",

    setup({ protocol }) {
      protocol.addChunkPatch({
        id: "queued-in-chat-session",
        match: /^\/assets\/session-[^/]+\.js$/,
        transform: patchSessionChunk
      });
    }
  };
}
