export const VIRTUAL_DIR_PREFIX = "mtm-peer://";

export function makeVirtualDir(peerId, directory) {
  if (!peerId || typeof directory !== "string" || !directory || directory.startsWith(VIRTUAL_DIR_PREFIX)) {
    return directory;
  }
  return `${VIRTUAL_DIR_PREFIX}${peerId}/${directory}`;
}

export function parseVirtualDir(directory) {
  if (typeof directory !== "string" || !directory.startsWith(VIRTUAL_DIR_PREFIX)) return null;
  const rest = directory.slice(VIRTUAL_DIR_PREFIX.length);
  const slash = rest.indexOf("/");
  if (slash <= 0 || slash === rest.length - 1) return null;
  return { peerId: rest.slice(0, slash), realDir: rest.slice(slash + 1) };
}

export function parseSessionRoute(route) {
  const match = typeof route === "string" && route.match(/^\/([^/]+)\/session\/([^/?#]+)/);
  if (!match) return null;
  try {
    return { dirSlug: match[1], sessionId: decodeURIComponent(match[2]) };
  } catch {
    return null;
  }
}

export function decodeDirectorySlug(slug) {
  try {
    const bin = atob(slug.replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder().decode(Uint8Array.from(bin, (char) => char.charCodeAt(0)));
  } catch {
    return null;
  }
}

export function scopeSessionRoute(route, resolveDirectory) {
  const session = parseSessionRoute(route);
  if (!session) return route;
  const directory = decodeDirectorySlug(session.dirSlug);
  const scoped = resolveDirectory(directory, session.sessionId);
  if (!scoped || scoped === directory) return route;
  const bytes = new TextEncoder().encode(scoped);
  const slug = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `/${slug}${route.slice(1 + session.dirSlug.length)}`;
}
