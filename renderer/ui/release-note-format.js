const RELEASE_NOTE_TOKEN_RE = /(\*\*[^*]+\*\*|https:\/\/[^\s<>"«»]+)/u;

/**
 * Safely renders MultiTool release-note text (supporting `**bold**` and `https://...` links,
 * introduced in MultiTool 1.0.20261204's `ReleaseNoteTitle`) without innerHTML.
 */
export function appendFormattedReleaseNoteText(container, text) {
  const parts = String(text ?? "").split(RELEASE_NOTE_TOKEN_RE);
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      const strong = document.createElement("strong");
      strong.className = "mtm-changelog-strong";
      strong.textContent = part.slice(2, -2);
      container.appendChild(strong);
    } else if (part.startsWith("https://")) {
      const trimmed = part.replace(/[.,;:!?)]+$/, "");
      const trailing = part.slice(trimmed.length);
      const link = document.createElement("a");
      link.className = "mtm-changelog-link";
      link.href = trimmed;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = trimmed;
      container.appendChild(link);
      if (trailing) {
        container.appendChild(document.createTextNode(trailing));
      }
    } else {
      container.appendChild(document.createTextNode(part));
    }
  }
}
