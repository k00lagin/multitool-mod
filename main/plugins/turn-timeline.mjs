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

const VIZ_CANONICAL_RE = /\uE200visualize\uE202(\{[^\n]+\})\uE201/g;
const VIZ_PLAIN_RE = /^\s*`?visualize\s*:?\s*(\{[^\n]+\})[.]?`?\s*$/gm;

/**
 * Extract visualization IDs referenced in assistant text (canonical or plain syntax).
 */
export function extractVisualizationRefIDs(text) {
  const ids = new Set();
  if (typeof text !== "string" || !text) return ids;
  for (const re of [VIZ_CANONICAL_RE, VIZ_PLAIN_RE]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      try {
        const parsed = JSON.parse(m[1]);
        if (parsed && typeof parsed.id === "string" && parsed.id.length > 0 && parsed.id.length <= 200) {
          ids.add(parsed.id);
        }
      } catch {
      }
    }
  }
  return ids;
}

/**
 * Pure chronological turn-timeline builder (also inlined into session-*.js).
 *
 * Design aligned with T3 Code's ReadOnlyThreadTimeline:
 * 1. Assistant text parts and visualizations stay visible at top level in chronological order —
 *    they are never swallowed by a later backgroundShell reply or intermediate tool-call turn.
 * 2. Reasoning parts and tool calls are separated into distinct collapsible groups per activity
 *    segment instead of being dumped into one combined "thinking" bucket.
 * 3. Completed visualize/render_visual tool calls whose parentID has no visible text part get an
 *    orphan-viz fallback segment so widgets are never lost.
 */
export function buildTurnTimeline(entries, options = {}) {
  const {
    messages = [],
    showReasoning = true,
    ultraCoordinator = false,
    latestUltraMessageID = undefined,
    hasPlan = false,
    isRenderable = defaultRenderable,
    isMemoryChip = defaultIsMemoryChip,
    parseVisualization = defaultParseVisualization
  } = options;

  const messageByID = new Map();
  for (const msg of messages) {
    if (msg && msg.id) messageByID.set(msg.id, msg);
  }

  const thinkingIDs = new Set();
  const segments = [];
  let currentActivity = null;
  let currentContent = null;

  const visibleParentIDs = new Set();
  const referencedVizIDs = new Set();
  const completedVizEntries = [];

  const flushActivity = () => {
    if (!currentActivity) return;
    if (currentActivity.reasoningCount > 0 || currentActivity.toolCount > 0 || currentActivity.includePlan) {
      segments.push(currentActivity);
    }
    currentActivity = null;
  };

  const flushContent = () => {
    if (!currentContent) return;
    if (currentContent.partIDs.size > 0) {
      segments.push(currentContent);
    }
    currentContent = null;
  };

  const ensureActivity = (seedID) => {
    flushContent();
    if (!currentActivity) {
      currentActivity = {
        kind: "activity",
        key: `activity:${seedID}`,
        reasoningIDs: new Set(),
        toolIDs: new Set(),
        reasoningCount: 0,
        toolCount: 0,
        activeToolCount: 0,
        includePlan: false
      };
    }
    return currentActivity;
  };

  const ensureContent = (seedID) => {
    flushActivity();
    if (!currentContent) {
      currentContent = {
        kind: "content",
        key: `content:${seedID}`,
        partIDs: new Set()
      };
    }
    return currentContent;
  };

  for (const entry of entries) {
    if (!entry || !entry.part) continue;
    const part = entry.part;
    const messageID = entry.messageID ?? part.messageID;
    const msg = messageByID.get(messageID);

    if (
      part.type === "tool" &&
      (part.tool === "visualize" || part.tool === "render_visual") &&
      part.state?.status === "completed"
    ) {
      const viz = parseVisualization(part.state?.metadata?.visualization);
      if (viz) {
        completedVizEntries.push({
          partID: part.id,
          parentID: msg?.parentID ?? null,
          viz,
          activityKey: null
        });
      }
    }

    if (isMemoryChip(part) || !isRenderable(part, showReasoning)) continue;

    if (part.type === "reasoning") {
      const act = ensureActivity(part.id);
      act.reasoningIDs.add(part.id);
      act.reasoningCount += 1;
      thinkingIDs.add(part.id);
      continue;
    }

    if (part.type === "tool") {
      const act = ensureActivity(part.id);
      act.toolIDs.add(part.id);
      act.toolCount += 1;
      const st = part.state?.status;
      if (st === "pending" || st === "running") {
        act.activeToolCount += 1;
      }
      thinkingIDs.add(part.id);
      if (completedVizEntries.length > 0 && completedVizEntries[completedVizEntries.length - 1].partID === part.id) {
        completedVizEntries[completedVizEntries.length - 1].activityKey = act.key;
      }
      continue;
    }

    if (part.type === "text") {
      const refs = extractVisualizationRefIDs(part.text);
      const isUltraHiddenDraft =
        ultraCoordinator &&
        messageID !== latestUltraMessageID &&
        msg?.finish !== "stop" &&
        refs.size === 0;

      if (isUltraHiddenDraft) {
        const act = ensureActivity(part.id);
        if (showReasoning) {
          act.reasoningIDs.add(part.id);
          act.reasoningCount += 1;
        } else {
          act.toolIDs.add(part.id);
          act.toolCount += 1;
        }
        thinkingIDs.add(part.id);
        continue;
      }

      if (msg?.parentID) visibleParentIDs.add(msg.parentID);
      for (const id of refs) referencedVizIDs.add(id);
      const content = ensureContent(part.id);
      content.partIDs.add(part.id);
      continue;
    }

    const content = ensureContent(part.id);
    content.partIDs.add(part.id);
  }

  flushActivity();
  flushContent();

  // Attach turnPlan to the last activity segment with tools (or last activity, or a dedicated one).
  if (hasPlan) {
    let target = null;
    for (let i = segments.length - 1; i >= 0; i--) {
      if (segments[i].kind === "activity" && segments[i].toolCount > 0) {
        target = segments[i];
        break;
      }
    }
    if (!target) {
      for (let i = segments.length - 1; i >= 0; i--) {
        if (segments[i].kind === "activity") {
          target = segments[i];
          break;
        }
      }
    }
    if (target) {
      target.includePlan = true;
    } else {
      segments.unshift({
        kind: "activity",
        key: "activity:plan",
        reasoningIDs: new Set(),
        toolIDs: new Set(),
        reasoningCount: 0,
        toolCount: 0,
        activeToolCount: 0,
        includePlan: true
      });
    }
  }

  // Fallback for completed visualizations whose parentID produced no visible text part.
  let hasOrphanViz = false;
  if (completedVizEntries.length > 0) {
    const orphansByActivity = new Map();
    const trailingOrphans = [];
    const seenOrphanIDs = new Set();

    for (const item of completedVizEntries) {
      const vizID = item.viz?.id;
      if (!vizID || seenOrphanIDs.has(vizID)) continue;
      if (referencedVizIDs.has(vizID)) continue;
      if (item.parentID && visibleParentIDs.has(item.parentID)) continue;
      seenOrphanIDs.add(vizID);
      hasOrphanViz = true;
      const seg = {
        kind: "orphan-viz",
        key: `orphan-viz:${item.partID}`,
        viz: item.viz
      };
      if (item.activityKey) {
        const list = orphansByActivity.get(item.activityKey) ?? [];
        list.push(seg);
        orphansByActivity.set(item.activityKey, list);
      } else {
        trailingOrphans.push(seg);
      }
    }

    if (hasOrphanViz) {
      const merged = [];
      for (const seg of segments) {
        merged.push(seg);
        if (seg.kind === "activity" && orphansByActivity.has(seg.key)) {
          merged.push(...orphansByActivity.get(seg.key));
        }
      }
      if (trailingOrphans.length > 0) merged.push(...trailingOrphans);
      segments.length = 0;
      segments.push(...merged);
    }
  }

  return { segments, thinkingIDs, hasOrphanViz };
}

function defaultIsMemoryChip(part) {
  return (
    part?.type === "tool" &&
    part.tool === "memory" &&
    part.state?.status === "completed" &&
    part.state?.metadata?.saved === true
  );
}

function defaultRenderable(part, showReasoning = true) {
  if (!part) return false;
  if (part.type === "tool") {
    if (part.tool === "todowrite") return false;
    if (defaultIsMemoryChip(part)) return false;
    if (part.tool === "question") return part.state?.status !== "pending" && part.state?.status !== "running";
    return true;
  }
  if (part.type === "text") {
    return !part.metadata?.harnessCompaction && !part.metadata?.harnessDraft && !!part.text?.trim();
  }
  if (part.type === "reasoning") {
    return showReasoning && !!part.text?.trim();
  }
  return false;
}

function defaultParseVisualization(value) {
  if (!value || typeof value !== "object") return undefined;
  if (typeof value.id !== "string" || !value.id) return undefined;
  return value;
}

export function patchSessionChunk(code) {
  if (
    !code.includes("function SessionTurn(props)") ||
    !code.includes("const thinkingLayerPartIDs = createMemo(")
  ) {
    return { skipped: true };
  }

  const helperBlock = `
const __MTM_VIZ_CANONICAL_RE = /\\uE200visualize\\uE202(\\{[^\\n]+\\})\\uE201/g;
const __MTM_VIZ_PLAIN_RE = /^\\s*\`?visualize\\s*:?\\s*(\\{[^\\n]+\\})[.]?\`?\\s*$/gm;

function __mtmExtractVizRefIDs(text) {
  const ids = new Set();
  if (typeof text !== "string" || !text) return ids;
  for (const re of [__MTM_VIZ_CANONICAL_RE, __MTM_VIZ_PLAIN_RE]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      try {
        const parsed = JSON.parse(m[1]);
        if (parsed && typeof parsed.id === "string" && parsed.id.length > 0 && parsed.id.length <= 200) {
          ids.add(parsed.id);
        }
      } catch {
      }
    }
  }
  return ids;
}

function __mtmBuildTurnTimeline(entries, opts) {
  const {
    messages = [],
    showReasoning = true,
    ultraCoordinator = false,
    latestUltraMessageID = void 0,
    hasPlan = false
  } = opts || {};

  const messageByID = new Map();
  for (const msg of messages) {
    if (msg && msg.id) messageByID.set(msg.id, msg);
  }

  const thinkingIDs = new Set();
  const segments = [];
  let currentActivity = null;
  let currentContent = null;
  const visibleParentIDs = new Set();
  const referencedVizIDs = new Set();
  const completedVizEntries = [];

  const flushActivity = () => {
    if (!currentActivity) return;
    if (currentActivity.reasoningCount > 0 || currentActivity.toolCount > 0 || currentActivity.includePlan) {
      segments.push(currentActivity);
    }
    currentActivity = null;
  };
  const flushContent = () => {
    if (!currentContent) return;
    if (currentContent.partIDs.size > 0) {
      segments.push(currentContent);
    }
    currentContent = null;
  };
  const ensureActivity = (seedID) => {
    flushContent();
    if (!currentActivity) {
      currentActivity = {
        kind: "activity",
        key: "activity:" + seedID,
        reasoningIDs: new Set(),
        toolIDs: new Set(),
        reasoningCount: 0,
        toolCount: 0,
        activeToolCount: 0,
        includePlan: false
      };
    }
    return currentActivity;
  };
  const ensureContent = (seedID) => {
    flushActivity();
    if (!currentContent) {
      currentContent = {
        kind: "content",
        key: "content:" + seedID,
        partIDs: new Set()
      };
    }
    return currentContent;
  };

  for (const entry of entries) {
    if (!entry || !entry.part) continue;
    const part = entry.part;
    const messageID = entry.messageID ?? part.messageID;
    const msg = messageByID.get(messageID);

    if (
      part.type === "tool" &&
      (part.tool === "visualize" || part.tool === "render_visual") &&
      part.state?.status === "completed"
    ) {
      const viz = visualization(part.state?.metadata?.visualization);
      if (viz) {
        completedVizEntries.push({
          partID: part.id,
          parentID: msg?.parentID ?? null,
          viz,
          activityKey: null
        });
      }
    }

    if (isMemoryChipPart(part) || !renderable(part, showReasoning)) continue;

    if (part.type === "reasoning") {
      const act = ensureActivity(part.id);
      act.reasoningIDs.add(part.id);
      act.reasoningCount += 1;
      thinkingIDs.add(part.id);
      continue;
    }

    if (part.type === "tool") {
      const act = ensureActivity(part.id);
      act.toolIDs.add(part.id);
      act.toolCount += 1;
      const st = part.state?.status;
      if (st === "pending" || st === "running") {
        act.activeToolCount += 1;
      }
      thinkingIDs.add(part.id);
      if (completedVizEntries.length > 0 && completedVizEntries[completedVizEntries.length - 1].partID === part.id) {
        completedVizEntries[completedVizEntries.length - 1].activityKey = act.key;
      }
      continue;
    }

    if (part.type === "text") {
      const refs = __mtmExtractVizRefIDs(part.text);
      const isUltraHiddenDraft =
        ultraCoordinator &&
        messageID !== latestUltraMessageID &&
        msg?.finish !== "stop" &&
        refs.size === 0;

      if (isUltraHiddenDraft) {
        const act = ensureActivity(part.id);
        if (showReasoning) {
          act.reasoningIDs.add(part.id);
          act.reasoningCount += 1;
        } else {
          act.toolIDs.add(part.id);
          act.toolCount += 1;
        }
        thinkingIDs.add(part.id);
        continue;
      }

      if (msg?.parentID) visibleParentIDs.add(msg.parentID);
      for (const id of refs) referencedVizIDs.add(id);
      const content = ensureContent(part.id);
      content.partIDs.add(part.id);
      continue;
    }

    const content = ensureContent(part.id);
    content.partIDs.add(part.id);
  }

  flushActivity();
  flushContent();

  if (hasPlan) {
    let target = null;
    for (let i = segments.length - 1; i >= 0; i--) {
      if (segments[i].kind === "activity" && segments[i].toolCount > 0) {
        target = segments[i];
        break;
      }
    }
    if (!target) {
      for (let i = segments.length - 1; i >= 0; i--) {
        if (segments[i].kind === "activity") {
          target = segments[i];
          break;
        }
      }
    }
    if (target) {
      target.includePlan = true;
    } else {
      segments.unshift({
        kind: "activity",
        key: "activity:plan",
        reasoningIDs: new Set(),
        toolIDs: new Set(),
        reasoningCount: 0,
        toolCount: 0,
        activeToolCount: 0,
        includePlan: true
      });
    }
  }

  let hasOrphanViz = false;
  if (completedVizEntries.length > 0) {
    const orphansByActivity = new Map();
    const trailingOrphans = [];
    const seenOrphanIDs = new Set();

    for (const item of completedVizEntries) {
      const vizID = item.viz?.id;
      if (!vizID || seenOrphanIDs.has(vizID)) continue;
      if (referencedVizIDs.has(vizID)) continue;
      if (item.parentID && visibleParentIDs.has(item.parentID)) continue;
      seenOrphanIDs.add(vizID);
      hasOrphanViz = true;
      const seg = {
        kind: "orphan-viz",
        key: "orphan-viz:" + item.partID,
        viz: item.viz
      };
      if (item.activityKey) {
        const list = orphansByActivity.get(item.activityKey) ?? [];
        list.push(seg);
        orphansByActivity.set(item.activityKey, list);
      } else {
        trailingOrphans.push(seg);
      }
    }

    if (hasOrphanViz) {
      const merged = [];
      for (const seg of segments) {
        merged.push(seg);
        if (seg.kind === "activity" && orphansByActivity.has(seg.key)) {
          merged.push(...orphansByActivity.get(seg.key));
        }
      }
      if (trailingOrphans.length > 0) merged.push(...trailingOrphans);
      segments.length = 0;
      segments.push(...merged);
    }
  }

  return { segments, thinkingIDs, hasOrphanViz };
}

function __MtmTurnTimeline(props) {
  const data = useData();
  const i18n = useI18n();
  const VisualizationComponent = useVisualization();
  const isRu = () => String(i18n?.locale?.() || "").toLowerCase().startsWith("ru");

  const [openPanels, setOpenPanels] = createSignal(new Set());
  createEffect(on(() => [props.sessionID, props.messageID], () => setOpenPanels(new Set())));

  const togglePanel = (panelKey) => {
    setOpenPanels((prev) => {
      const next = new Set(prev);
      if (next.has(panelKey)) next.delete(panelKey);
      else next.add(panelKey);
      return next;
    });
  };

  const segmentKeys = createMemo(
    () => props.segments.map((seg) => seg.key),
    [],
    { equals: sameStrings }
  );

  const segmentMap = createMemo(() => {
    const map = new Map();
    for (const seg of props.segments) map.set(seg.key, seg);
    return map;
  });

  const root = document.createElement("div");
  root.className = "mtm-turn-timeline";
  root.setAttribute("data-slot", "mtm-turn-timeline");

  insert(
    root,
    createComponent(For, {
      get each() {
        return segmentKeys();
      },
      children: (segKey) => {
        const seg = () => segmentMap().get(segKey);
        const kind = () => seg()?.kind;

        const wrap = document.createElement("div");
        wrap.className = "mtm-turn-segment";

        insert(
          wrap,
          createComponent(Show, {
            get when() {
              return kind() === "activity";
            },
            get children() {
              const reasoningKey = segKey + ":reasoning";
              const toolsKey = segKey + ":tools";
              const hasReasoning = () => (seg()?.reasoningCount ?? 0) > 0;
              const hasTools = () => (seg()?.toolCount ?? 0) > 0 || Boolean(seg()?.includePlan && props.turnPlan);
              const isReasoningOpen = () => hasReasoning() && openPanels().has(reasoningKey);
              const isToolsOpen = () => hasTools() && openPanels().has(toolsKey);

              const reasoningLabel = () => {
                const count = seg()?.reasoningCount ?? 0;
                const base = isRu() ? "Размышления" : "Reasoning";
                return count > 1 ? base + " · " + count : base;
              };

              const toolsLabel = () => {
                const count = seg()?.toolCount ?? 0;
                if (count === 0 && seg()?.includePlan) {
                  return i18n.t("ui.sessionTurn.plan");
                }
                const base = isRu() ? "Инструменты" : "Tools";
                return count > 0 ? base + " · " + count : base;
              };

              const block = document.createElement("div");
              block.className = "mtm-turn-activity-segment";

              const bar = document.createElement("div");
              bar.className = "mtm-turn-activity-bar";
              bar.setAttribute("data-slot", "mtm-turn-activity-bar");

              insert(
                bar,
                createComponent(Show, {
                  get when() {
                    return hasReasoning();
                  },
                  get children() {
                    const btn = document.createElement("button");
                    btn.type = "button";
                    btn.className = "mtm-turn-pill";
                    btn.setAttribute("data-mtm-kind", "reasoning");
                    btn.addEventListener("click", () => togglePanel(reasoningKey));
                    createRenderEffect(() => {
                      const open = isReasoningOpen();
                      setAttribute(btn, "aria-expanded", open ? "true" : "false");
                      setAttribute(btn, "data-expanded", open ? "" : void 0);
                    });
                    insert(btn, createComponent(Icon, { name: "brain", size: "small" }), null);
                    const lbl = document.createElement("span");
                    lbl.className = "mtm-turn-pill-label";
                    insert(lbl, reasoningLabel);
                    btn.appendChild(lbl);
                    insert(
                      btn,
                      createComponent(Icon, {
                        name: "chevron-small-right",
                        size: "small",
                        "class": "mtm-turn-pill-chevron"
                      }),
                      null
                    );
                    return btn;
                  }
                }),
                null
              );

              insert(
                bar,
                createComponent(Show, {
                  get when() {
                    return hasTools();
                  },
                  get children() {
                    const btn = document.createElement("button");
                    btn.type = "button";
                    btn.className = "mtm-turn-pill";
                    btn.setAttribute("data-mtm-kind", "tools");
                    btn.addEventListener("click", () => togglePanel(toolsKey));
                    createRenderEffect(() => {
                      const open = isToolsOpen();
                      const active = (seg()?.activeToolCount ?? 0) > 0;
                      setAttribute(btn, "aria-expanded", open ? "true" : "false");
                      setAttribute(btn, "data-expanded", open ? "" : void 0);
                      setAttribute(btn, "data-active", active ? "" : void 0);
                    });
                    insert(btn, createComponent(Icon, { name: "wrench", size: "small" }), null);
                    const lbl = document.createElement("span");
                    lbl.className = "mtm-turn-pill-label";
                    insert(lbl, toolsLabel);
                    btn.appendChild(lbl);
                    insert(
                      btn,
                      createComponent(Icon, {
                        name: "chevron-small-right",
                        size: "small",
                        "class": "mtm-turn-pill-chevron"
                      }),
                      null
                    );
                    return btn;
                  }
                }),
                null
              );

              block.appendChild(bar);

              insert(
                block,
                createComponent(Show, {
                  get when() {
                    return isReasoningOpen();
                  },
                  get children() {
                    const panel = document.createElement("div");
                    panel.className = "mtm-turn-panel mtm-turn-panel-reasoning";
                    panel.setAttribute("data-slot", "session-turn-thinking-body");
                    insert(
                      panel,
                      createComponent(AssistantParts, {
                        get messages() {
                          return props.messages;
                        },
                        get turnParts() {
                          return props.turnParts;
                        },
                        get turnDurationMs() {
                          return props.turnDurationMs;
                        },
                        get working() {
                          return props.working;
                        },
                        get showReasoningSummaries() {
                          return props.showReasoningSummaries;
                        },
                        get shellToolDefaultOpen() {
                          return props.shellToolDefaultOpen;
                        },
                        get editToolDefaultOpen() {
                          return props.editToolDefaultOpen;
                        },
                        includePart: (p) => seg()?.reasoningIDs?.has(p.id) ?? false,
                        showAssistantCopyPartID: null,
                        suppressArtifactPreviews: true,
                        showAllActivity: true
                      }),
                      null
                    );
                    return panel;
                  }
                }),
                null
              );

              insert(
                block,
                createComponent(Show, {
                  get when() {
                    return isToolsOpen();
                  },
                  get children() {
                    const panel = document.createElement("div");
                    panel.className = "mtm-turn-panel mtm-turn-panel-tools";
                    panel.setAttribute("data-slot", "session-turn-thinking-body");

                    insert(
                      panel,
                      createComponent(Show, {
                        get when() {
                          return seg()?.includePlan && props.turnPlan;
                        },
                        children: (todos) => {
                          const planWrap = document.createElement("div");
                          planWrap.setAttribute("data-component", "tool-part-wrapper");
                          planWrap.setAttribute("data-slot", "session-turn-plan");
                          insert(
                            planWrap,
                            createComponent(BasicTool, {
                              icon: "checklist",
                              get trigger() {
                                return { title: i18n.t("ui.sessionTurn.plan") };
                              },
                              get children() {
                                const sections = document.createElement("div");
                                sections.setAttribute("data-component", "tool-call-sections");
                                insert(
                                  sections,
                                  createComponent(ToolCallSection, {
                                    maxHeight: 480,
                                    get children() {
                                      const inner = document.createElement("div");
                                      inner.className = "-mb-[9px] -ml-[9px] -mr-[5px] -mt-[5px]";
                                      insert(
                                        inner,
                                        createComponent(PlanSteps, {
                                          get todos() {
                                            return todos();
                                          },
                                          settled: true
                                        })
                                      );
                                      return inner;
                                    }
                                  })
                                );
                                return sections;
                              }
                            })
                          );
                          return planWrap;
                        }
                      }),
                      null
                    );

                    insert(
                      panel,
                      createComponent(AssistantParts, {
                        get messages() {
                          return props.messages;
                        },
                        get turnParts() {
                          return props.turnParts;
                        },
                        get turnDurationMs() {
                          return props.turnDurationMs;
                        },
                        get working() {
                          return props.working;
                        },
                        get showReasoningSummaries() {
                          return props.showReasoningSummaries;
                        },
                        get shellToolDefaultOpen() {
                          return props.shellToolDefaultOpen;
                        },
                        get editToolDefaultOpen() {
                          return props.editToolDefaultOpen;
                        },
                        includePart: (p) => seg()?.toolIDs?.has(p.id) ?? false,
                        showAssistantCopyPartID: null,
                        suppressArtifactPreviews: true,
                        showAllActivity: true
                      }),
                      null
                    );
                    return panel;
                  }
                }),
                null
              );

              return block;
            }
          }),
          null
        );

        insert(
          wrap,
          createComponent(Show, {
            get when() {
              return kind() === "content";
            },
            get children() {
              const box = document.createElement("div");
              box.setAttribute("data-slot", "session-turn-assistant-content");
              box.className = "mtm-turn-content-segment";
              insert(
                box,
                createComponent(AssistantParts, {
                  get messages() {
                    return props.messages;
                  },
                  get turnParts() {
                    return props.turnParts;
                  },
                  get showAssistantCopyPartID() {
                    return props.showAssistantCopyPartID;
                  },
                  get turnDurationMs() {
                    return props.turnDurationMs;
                  },
                  get working() {
                    return props.working;
                  },
                  get showReasoningSummaries() {
                    return props.showReasoningSummaries;
                  },
                  get shellToolDefaultOpen() {
                    return props.shellToolDefaultOpen;
                  },
                  get editToolDefaultOpen() {
                    return props.editToolDefaultOpen;
                  },
                  includePart: (p) => seg()?.partIDs?.has(p.id) ?? false
                })
              );
              createRenderEffect(() => setAttribute(box, "aria-hidden", props.working));
              return box;
            }
          }),
          null
        );

        insert(
          wrap,
          createComponent(Show, {
            get when() {
              return kind() === "orphan-viz" && VisualizationComponent && seg()?.viz;
            },
            get children() {
              const box = document.createElement("div");
              box.setAttribute("data-slot", "session-turn-assistant-content");
              box.className = "mtm-turn-content-segment";
              insert(
                box,
                createComponent(Dynamic, {
                  component: VisualizationComponent,
                  get value() {
                    return seg()?.viz;
                  },
                  get sessionID() {
                    return props.sessionID;
                  },
                  get directory() {
                    return data.directory;
                  }
                })
              );
              return box;
            }
          }),
          null
        );

        return wrap;
      }
    })
  );

  return root;
}
`;

  const edits = [
    [
      "inject __MtmTurnTimeline helpers before SessionTurn",
      /function SessionTurn\(props\) \{/,
      (m) => `${helperBlock}\n${m}`
    ],
    [
      "replace thinkingLayerPartIDs with chronological timeline split",
      /const thinkingLayerPartIDs = createMemo\(\(\) => \{\r?\n    const ids = \/\* @__PURE__ \*\/ new Set\(\);\r?\n    const entries = assistantPartEntries\(\);\r?\n    const latest = latestTextMessageID\(entries\.map\(\(entry\) => entry\.part\), ultraCoordinator\(\) \? \{\r?\n      messages: assistantMessages\(\),\r?\n      working: working\(\)\r?\n    \} : void 0\);\r?\n    const showReasoning = showReasoningSummaries\(\);\r?\n    for \(const \{\r?\n      part\r?\n    \} of entries\) \{\r?\n      if \(isThinkingLayerPart\(part\)\) \{\r?\n        if \(!isMemoryChipPart\(part\) && renderable\(part, showReasoning\)\) ids\.add\(part\.id\);\r?\n        continue;\r?\n      \}\r?\n      if \(part\.type === "text" && part\.text\?\.trim\(\) && part\.messageID !== latest\) ids\.add\(part\.id\);\r?\n    \}\r?\n    return ids;\r?\n  \}\);/,
      () => `const __mtmTurnTimeline = createMemo(() => {
    const entries = assistantPartEntries();
    const isUltra = ultraCoordinator();
    const latestUltra = isUltra ? latestTextMessageID(entries.map((entry) => entry.part), {
      messages: assistantMessages(),
      working: working()
    }) : void 0;
    const hasPlan = !working() && entries.some(({ part: p }) =>
      p.type === "tool" &&
      (p.tool === "todowrite" || p.tool === "todoupdate") &&
      p.state?.status === "completed" &&
      Array.isArray(p.state?.metadata?.todos) &&
      p.state.metadata.todos.length > 0
    );
    return __mtmBuildTurnTimeline(entries, {
      messages: assistantMessages(),
      showReasoning: showReasoningSummaries(),
      ultraCoordinator: isUltra,
      latestUltraMessageID: latestUltra,
      hasPlan
    });
  });
  const thinkingLayerPartIDs = createMemo(() => __mtmTurnTimeline().thinkingIDs);`
    ],
    [
      "account for orphan visualizations in assistantDerived",
      /return \{\r?\n      answer,\r?\n      assistantContent,\r?\n      awaitingQuestion,\r?\n      declined,\r?\n      toolActive\r?\n    \};/,
      () => `const hasOrphanViz = __mtmTurnTimeline().hasOrphanViz;
    return {
      answer: answer || hasOrphanViz,
      assistantContent: assistantContent || hasOrphanViz,
      awaitingQuestion,
      declined,
      toolActive
    };`
    ],
    [
      "render status header and chronological separated timeline in SessionTurn",
      /insert\((_el\$\d+), createComponent\(Show, \{\r?\n          get when\(\) \{\r?\n            return showThinkingDropdown\(\);\r?\n          \},[\s\S]*?includePart: isAssistantContentPart\r?\n            \}\)\);\r?\n            createRenderEffect\(\(\) => setAttribute\(_el\$\d+, "aria-hidden", working\(\)\)\);\r?\n            return _el\$\d+;\r?\n          \}\r?\n        \}\), null\);/,
      (_m, elVar) => `insert(${elVar}, createComponent(Show, {
          get when() {
            return showThinkingDropdown();
          },
          get children() {
            const statusWrap = document.createElement("div");
            statusWrap.className = "mtm-turn-status-row";
            statusWrap.setAttribute("data-slot", "session-turn-thinking");
            statusWrap.setAttribute("data-mtm-status-row", "");
            createRenderEffect(() => {
              setAttribute(statusWrap, "data-working", working() ? "" : void 0);
            });
            insert(statusWrap, createComponent(ThinkingStatus, {
              summary: true,
              get interrupted() {
                return interrupted$1();
              },
              get working() {
                return working();
              },
              get createdAt() {
                return message()?.time.created;
              },
              get durationMs() {
                return turnDurationMs();
              },
              get spans() {
                return spans();
              },
              get outcome() {
                return outcome();
              },
              get progress() {
                return shownProgress();
              },
              get showActivity() {
                return props.showActivity;
              }
            }), null);
            insert(statusWrap, createComponent(Show, {
              get when() {
                return working() && !props.hideThinkingSeparator;
              },
              get children() {
                return createComponent(Separator, {
                  "class": "mt-4"
                });
              }
            }), null);
            return statusWrap;
          }
        }), null);
        insert(${elVar}, createComponent(Show, {
          get when() {
            return assistantMessages().length > 0 && __mtmTurnTimeline().segments.length > 0;
          },
          get children() {
            return createComponent(__MtmTurnTimeline, {
              get sessionID() {
                return props.sessionID;
              },
              get messageID() {
                return props.messageID;
              },
              get segments() {
                return __mtmTurnTimeline().segments;
              },
              get messages() {
                return assistantMessages();
              },
              get turnParts() {
                return parts();
              },
              get turnPlan() {
                return turnPlan();
              },
              get showAssistantCopyPartID() {
                return assistantCopyPartID();
              },
              get turnDurationMs() {
                return turnDurationMs();
              },
              get working() {
                return working();
              },
              get showReasoningSummaries() {
                return showReasoningSummaries();
              },
              get shellToolDefaultOpen() {
                return props.shellToolDefaultOpen;
              },
              get editToolDefaultOpen() {
                return props.editToolDefaultOpen;
              }
            });
          }
        }), null);`
    ]
  ];

  const res = applyEdits(code, edits);
  if (!res.applied) return res;
  return {
    applied: true,
    code: res.code,
    note: "Separated reasoning, tools, and visible text/visualizations in SessionTurn chronological timeline"
  };
}

export function createTurnTimelinePlugin() {
  return {
    id: "turn-timeline",
    name: "Turn Timeline Separation",
    version: "0.1.0",
    description: "Keeps assistant text and visualizations visible in chronological order while separating reasoning and tool calls into distinct collapsible groups.",

    setup({ protocol }) {
      protocol.addChunkPatch({
        id: "turn-timeline-session",
        match: /^\/assets\/session-[^/]+\.js$/,
        transform: patchSessionChunk
      });
    }
  };
}
