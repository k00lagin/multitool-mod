export const ARCHIVE_PEER_HEADER = "x-mtm-archive-peer";

export function createArchivePager(sources, loadPage) {
  const pages = sources.map((source) => ({ source, cursor: undefined, failed: false, done: false }));
  const sessions = new Map();
  const updatedAt = (session) => session.time?.updated ?? session.time?.created ?? 0;

  return async function load(signal) {
    const retry = pages.some((page) => page.failed);
    await Promise.all(pages.filter((page) => retry ? page.failed : !page.done).map(async (page) => {
      try {
        const result = await loadPage(page.source, page.cursor, signal);
        if (signal.aborted) return;
        for (const session of result.sessions) {
          if (!session?.id || !session.directory || session.time?.archived == null || session.parentID) continue;
          sessions.set(`${session.directory}\0${session.id}`, session);
        }
        page.done = !result.cursor || result.cursor === page.cursor;
        page.cursor = result.cursor;
        page.failed = false;
      } catch {
        if (!signal.aborted) page.failed = true;
      }
    }));

    return {
      sessions: [...sessions.values()].sort((a, b) => updatedAt(b) - updatedAt(a)),
      failed: pages.some((page) => page.failed),
      more: pages.some((page) => !page.done)
    };
  };
}
