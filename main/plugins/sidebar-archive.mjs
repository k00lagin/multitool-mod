const ARCHIVE_SECTION = String.raw`
const __mtmArchiveSection = template$1('<section data-mtm-archive-section><button type="button" data-mtm-archive-toggle><span></span><span data-mtm-archive-count></span><span data-mtm-archive-chevron aria-hidden="true"></span></button></section>');
const __mtmArchiveRow = template$1('<div data-mtm-archive-row data-sidebar-hover-row>');
const __mtmArchiveStatus = template$1('<p data-mtm-archive-status aria-live="polite">');

function __mtmSidebarArchive(props) {
  const language = useLanguage();
  const locale = () => language.locale?.() ?? document.documentElement.lang;
  const [open, setOpen] = createSignal(false);
  const [pageCount, setPageCount] = createSignal();
  const section = __mtmArchiveSection();
  const button = section.firstChild;
  const label = button.firstChild;
  const count = label.nextSibling;
  const chevron = count.nextSibling;
  spread(button, mergeProps$1(() => actionAttributes("sidebar.section.archive.toggle", "sidebar"), {
    onClick: () => {
      if (!open()) props.refreshCount();
      setOpen((value) => !value);
    }
  }), false, true);
  insert(label, () => locale() === "ru" ? "Архив" : "Archive");
  insert(count, () => {
    const format = new Intl.NumberFormat(locale() || undefined);
    const summary = props.count();
    if (summary?.complete) return format.format(summary.total);
    const loaded = pageCount()?.revision === props.revision() ? pageCount() : undefined;
    if (loaded?.complete) return format.format(loaded.total);
    const minimum = Math.max(summary?.total ?? 0, loaded?.total ?? 0);
    return minimum ? format.format(minimum) + "+" : "—";
  });
  insert(chevron, createComponent(Icon, { name: "chevron-small-down", size: "small" }));
  createRenderEffect(() => {
    const expanded = open();
    button.setAttribute("aria-expanded", String(expanded));
    section.toggleAttribute("data-expanded", expanded);
    count.title = locale() === "ru" ? "Всего в архиве" : "Total archived chats";
  });
  insert(section, createComponent(Fold, {
    get open() { return open(); },
    get children() {
      return createComponent(Show, {
        get when() { return open() && props.visible() && props.revision() + 1; },
        keyed: true,
        get children() {
          const controller = new AbortController();
          const loadPage = props.createPager();
          const [page, setPage] = createSignal({ sessions: [], more: false, failed: false });
          const [loading, setLoading] = createSignal(true);
          const visible = createMemo(() => page().sessions.filter(props.matches));
          const load = async () => {
            setLoading(true);
            const result = await loadPage(controller.signal);
            if (controller.signal.aborted) return;
            setPageCount({ revision: props.revision(), total: result.sessions.length, complete: !result.more && !result.failed });
            setPage(result);
            setLoading(false);
          };
          onMount(() => void load());
          onCleanup(() => controller.abort());
          return [createComponent(For, {
            get each() { return visible(); },
            children: (session) => {
              const row = __mtmArchiveRow();
              insert(row, [createComponent(A$3, {
                href: "/" + base64Encode(session.directory) + "/session/" + encodeURIComponent(session.id),
                get title() { return sessionTitleLabel(session.title, language.t); },
                get children() { return sessionTitleLabel(session.title, language.t); }
              }), createComponent(Tooltip, {
                get value() { return language.t("common.unarchive"); },
                placement: "top",
                get children() {
                  return createComponent(Button, {
                    type: "button",
                    icon: "archive",
                    variant: "ghost",
                    size: "icon-compact",
                    get ["aria-label"]() { return language.t("common.unarchive"); },
                    onClick: () => void props.restore(session)
                  });
                }
              })]);
              return row;
            }
          }), createComponent(Show, {
            get when() { return loading() || page().failed || (!page().more && visible().length === 0); },
            get children() {
              const status = __mtmArchiveStatus();
              insert(status, () => language.t(loading() ? "common.loading" : page().failed ? "common.requestFailed" : "dialog.archive.empty"));
              return status;
            }
          }), createComponent(Show, {
            get when() { return !loading() && page().more; },
            get children() {
              return createComponent(SidebarMore, {
                actionId: "sidebar.archive.load_more",
                get label() { return language.t(page().failed ? "common.retry" : "common.loadMore"); },
                onClick: () => void load()
              });
            }
          })];
        }
      });
    }
  }), null);
  return section;
}
`;

const ARCHIVE_LAYOUT = String.raw`
  const [__mtmArchiveRevision, __mtmSetArchiveRevision] = createSignal(0);
  const __mtmArchiveCountKey = createMemo(() => {
    __mtmInboxRev();
    if (!__mtmInboxEnabled() || window.__multitoolModServer?.isLocal?.() === false) return false;
    const peers = window.__multitoolModGetArchivePeers?.() ?? [];
    return JSON.stringify([__mtmArchiveRevision(), peers]);
  });
  const [__mtmArchiveCount, { refetch: __mtmRefreshArchiveCount }] = createResource(__mtmArchiveCountKey, async (key) => {
    const [, peers] = JSON.parse(key);
    try {
      return await window.multitoolMod?.countArchivedChats?.(peers);
    } catch {
      return undefined;
    }
  });
  const __mtmArchivePending = new Set();
  const __mtmCreateArchivePager = () => __mtmCreateArchivePages(
    [null, ...(window.__multitoolModGetArchivePeers?.() ?? [])],
    async (peer, cursor, signal) => {
      const result = await globalSDK.client.experimental.session.list({
        onlyArchived: true, roots: true, limit: 100, cursor
      }, {
        throwOnError: true,
        signal,
        ...(peer ? { headers: { [__mtmArchivePeerHeader]: peer } } : {})
      });
      return {
        sessions: result.data ?? [],
        cursor: result.response.headers.get("x-next-page-cursor") || result.response.headers.get("x-next-cursor")
      };
    }
  );
  const __mtmSetSessionArchived = async (session, archived) => {
    const directory = session.directory;
    const sessionID = session.id;
    const key = pathKey(directory) + "\0" + sessionID;
    if (__mtmArchivePending.has(key)) return;
    __mtmArchivePending.add(key);
    try {
      const { data } = await globalSDK.client.session.update({ directory, sessionID, time: { archived } }, { throwOnError: true });
      const saved = data ?? session;
      const info = { ...saved, directory, time: { ...saved.time, archived: archived ?? undefined } };
      batch(() => {
        const restoring = archived === null;
        const projectRoot = restoring && projects().some((project) => pathKey(project.worktree) === pathKey(directory));
        const child = projectRoot
          ? globalSync.child(directory, { bootstrap: false })
          : globalSync.readChild(directory);
        if (child) {
          const [store, setStore] = child;
          const match = Binary.search(store.session, sessionID, (item) => item.id);
          if (match.found) setStore("session", match.index, reconcile(info));
          else if (projectRoot) {
            setStore("session", produce((sessions) => { sessions.splice(match.index, 0, info); }));
          }
        }
        if (!restoring) {
          layout.homeChats.remove(sessionID);
          layout.pinnedSessions.unpin(directory, sessionID);
        } else if (!projectRoot) {
          layout.homeChats.add({ sessionID, directory, title: info.title, timeUpdated: info.time?.updated });
        }
        __mtmSetArchiveRevision((revision) => revision + 1);
      });
      if (archived === null) showToast({ title: language.t("session.unarchive.toast") });
    } catch {
      showToast({ title: language.t("common.requestFailed") });
    } finally {
      __mtmArchivePending.delete(key);
    }
  };
`;

export function transformSidebarArchiveChunk(code) {
  const sectionSlot = /(insert\((\w[\w$]*),\s*createComponent\(Show,\s*\{\s*get when\(\)\s*\{\s*return collapseBelow\(\);)/;
  const rowProps = /(get showDelete\(\)\s*\{\s*return !props\.level;\s*\},)/;
  const menuSlot = /(\}\), )(createComponent\(Show,\s*\{\s*get when\(\)\s*\{\s*return props\.showDelete;)/;
  const buttonsSlot = /(createRenderEffect\(\([^)]*\)\s*=>\s*classList\$\d+\((\w[\w$]*),\s*\{\s*\/\/ The row whose menu is open)/;
  const contextSlot = /(sessionProps:\s*\{\s*navList:\s*currentSessions,)/;
  const layoutSlot = /const sidebarContent\s*=\s*\(mobile\)\s*=>\s*createComponent\(SidebarContent,\s*\{/;
  if (![sectionSlot, rowProps, menuSlot, buttonsSlot, contextSlot, layoutSlot].every((anchor) => anchor.test(code))) {
    return { applied: false, code };
  }
  const patched = code
    .replace("const SidebarBody =", () => ARCHIVE_SECTION + "\nconst SidebarBody =")
    .replace(sectionSlot, (_all, start, el) =>
      `insert(${el}, () => props.renderArchive?.(), null);\n    ${start}`)
    .replace(rowProps, `$1
    get archiveSession() {
      return !props.level && !props.session.parentID ? props.archiveSession : void 0;
    },`)
    .replace(menuSlot, `$1createComponent(Show, {
      get when() { return props.archiveSession; },
      children: (archive) => createComponent(DropdownMenu.Item, {
        onSelect: () => archive()(props.session),
        get children() {
          return [createComponent(Icon, { name: "archive", size: "small" }), createComponent(DropdownMenu.ItemLabel, {
            get children() { return language.t("common.archive"); }
          })];
        }
      })
    }), $2`)
    .replace(buttonsSlot, (_all, start, el) => `insert(${el}, createComponent(Show, {
      get when() { return !props.session.parentID && props.archiveSession; },
      children: (archive) => createComponent(Tooltip, {
        get value() { return language.t("common.archive"); },
        placement: "top",
        linger: 160,
        get children() {
          return createComponent(Button, {
            type: "button",
            icon: "archive",
            variant: "ghost",
            size: "icon-compact",
            "data-mtm-archive-action": "true",
            get ["aria-label"]() { return language.t("common.archive"); },
            onClick: (event) => {
              event.preventDefault();
              event.stopPropagation();
              archive()(props.session);
            }
          });
        }
      })
    }), null);
    ${start}`)
    .replace(contextSlot, `$1
      get archiveSession() {
        if (__mtmInboxEnabled()) return (session) => void __mtmSetSessionArchived(session, Date.now());
      },`)
    .replace(layoutSlot, (start) => ARCHIVE_LAYOUT + "\n  " + start + `
    renderArchive: () => createComponent(Show, {
      get when() { return __mtmInboxEnabled(); },
      get children() {
        return createComponent(__mtmSidebarArchive, {
          visible: () => mobile || layout.sidebar.opened() || sidebarPeek(),
          revision: __mtmArchiveRevision,
          count: __mtmArchiveCount,
          refreshCount: () => {
            if (!__mtmArchiveCount.loading) void __mtmRefreshArchiveCount();
          },
          createPager: __mtmCreateArchivePager,
          matches: __mtmMatchesInboxFilter,
          restore: (session) => __mtmSetSessionArchived(session, null)
        });
      }
    }),`);

  return {
    applied: true,
    code: 'import { ARCHIVE_PEER_HEADER as __mtmArchivePeerHeader, createArchivePager as __mtmCreateArchivePages } from "/__mod__/shared/sidebar-archive.js";\n' + patched
  };
}
