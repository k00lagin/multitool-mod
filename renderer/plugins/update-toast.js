/**
 * Non-invasive floating corner notification for MultiTool updates.
 * - Appears only when a newer version is available and not ignored
 * - Highlights server-forced updates (minSupportedVersion) without blocking the app
 * - Displays the version changelog directly (fetched & cached from installer when needed)
 * - Allows skipping the version permanently or jumping directly to Settings -> Mod
 */

import { appendFormattedReleaseNoteText } from "../ui/release-note-format.js";

function getLang() {
  return document.documentElement.lang === "en" ? "en" : "ru";
}

function openModSettingsTab(sectionId) {
  if (sectionId) {
    window.multitoolModUI?.selectSettingsTab?.(sectionId);
  }

  const selectModTab = () => {
    const trigger = document.querySelector(".settings-dialog [data-mod-tab-trigger]");
    if (trigger) {
      trigger.click();
      if (sectionId) {
        window.multitoolModUI?.selectSettingsTab?.(sectionId);
      }
      return true;
    }
    return false;
  };

  if (selectModTab()) return;

  // Open MultiTool's Settings dialog via its sidebar Settings button or Ctrl+,
  const settingsBtn = document.querySelector('[data-telemetry-action="settings.open"]');
  if (settingsBtn instanceof HTMLElement) {
    settingsBtn.click();
  } else {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: ",",
        code: "Comma",
        ctrlKey: navigator.platform.toLowerCase().includes("win") || navigator.platform.toLowerCase().includes("linux"),
        metaKey: navigator.platform.toLowerCase().includes("mac"),
        bubbles: true
      })
    );
  }

  let attempts = 0;
  const timer = setInterval(() => {
    attempts += 1;
    if (selectModTab() || attempts >= 25) {
      clearInterval(timer);
    }
  }, 60);
}

export function initUpdateToast() {
  const api = window.multitoolMod;
  if (!api?.getUpdateState) return;

  let config = { updates: { showNotifications: true } };
  let state = null;
  let dismissedVersion = null;
  let toastEl = null;

  function removeToast() {
    if (toastEl) {
      toastEl.remove();
      toastEl = null;
    }
  }

  function appendChangelogItems(parentEl, items) {
    const ul = document.createElement("ul");
    ul.className = "mtm-changelog-list";
    for (const item of items || []) {
      const li = document.createElement("li");
      const titleSpan = document.createElement("span");
      titleSpan.className = "mtm-changelog-item-title";
      appendFormattedReleaseNoteText(titleSpan, item.title);
      li.appendChild(titleSpan);
      if (item.description) {
        const descSpan = document.createElement("span");
        descSpan.className = "mtm-changelog-item-desc";
        appendFormattedReleaseNoteText(descSpan, item.description);
        li.appendChild(descSpan);
      }
      ul.appendChild(li);
    }
    parentEl.appendChild(ul);
  }

  function render() {
    const showAllowed = config?.updates?.showNotifications !== false;
    const latestVer = state?.latest?.version;

    if (
      !showAllowed ||
      !state?.hasUpdate ||
      !latestVer ||
      state.ignored ||
      state.changelog?.loading ||
      dismissedVersion === latestVer
    ) {
      removeToast();
      return;
    }

    const lang = getLang();
    const t = (ru, en) => (lang === "en" ? en : ru);

    if (!toastEl) {
      toastEl = document.createElement("aside");
      toastEl.className = "mtm-toast";
      toastEl.setAttribute("role", "status");
      toastEl.setAttribute("aria-live", "polite");
      document.body.appendChild(toastEl);
    }

    toastEl.classList.toggle("mtm-toast-forced", Boolean(state.isForced));

    const entries = Array.isArray(state.changelog?.entries) ? state.changelog.entries : [];
    const manifestNotes = state.changelog?.manifestNotes;
    const hasChangelog = Boolean(manifestNotes || entries.length > 0);

    toastEl.textContent = "";

    // Header row
    const head = document.createElement("div");
    head.className = "mtm-toast-head";

    const badge = document.createElement("span");
    badge.className = state.isForced ? "mtm-badge mtm-badge-danger" : "mtm-badge mtm-badge-warn";
    badge.textContent = state.isForced
      ? t("Принудительное обновление", "Forced update")
      : t("Доступно обновление", "Update available");

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "mtm-toast-close";
    closeBtn.setAttribute("aria-label", t("Скрыть уведомление", "Dismiss notification"));
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", () => {
      dismissedVersion = latestVer;
      removeToast();
    });

    head.appendChild(badge);
    head.appendChild(closeBtn);
    toastEl.appendChild(head);

    // Version title
    const title = document.createElement("div");
    title.className = "mtm-toast-title";
    title.textContent = `MultiTool v${latestVer}`;
    toastEl.appendChild(title);

    // Changelog (always visible, no collapsible container)
    if (hasChangelog) {
      const box = document.createElement("div");
      box.className = "mtm-toast-changelog";
      if (manifestNotes) {
        const p = document.createElement("div");
        p.className = "mtm-changelog-manifest";
        p.textContent = manifestNotes;
        box.appendChild(p);
      }
      if (entries.length === 1) {
        const only = entries[0];
        if (!state.changelog?.matchedExact && only.version) {
          const verLabel = document.createElement("div");
          verLabel.className = "mtm-toast-changelog-ver";
          verLabel.textContent = `v${only.version}`;
          box.appendChild(verLabel);
        }
        appendChangelogItems(box, only.items);
      } else if (entries.length > 1) {
        for (const entry of entries) {
          const group = document.createElement("div");
          group.className = "mtm-toast-changelog-group";
          const verLabel = document.createElement("div");
          verLabel.className = "mtm-toast-changelog-ver";
          verLabel.textContent = `v${entry.version}`;
          group.appendChild(verLabel);
          appendChangelogItems(group, entry.items);
          box.appendChild(group);
        }
      }
      toastEl.appendChild(box);
    } else {
      const empty = document.createElement("p");
      empty.className = "mtm-toast-desc mtm-toast-empty";
      empty.textContent = t(
        "Список изменений для этой версии не опубликован.",
        "Release notes for this version have not been published."
      );
      toastEl.appendChild(empty);
    }

    // Action buttons (single row)
    const actions = document.createElement("div");
    actions.className = "mtm-toast-actions";

    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "mtm-btn mtm-btn-primary";
    openBtn.textContent = t("Настройки", "Settings");
    openBtn.addEventListener("click", () => {
      dismissedVersion = latestVer;
      removeToast();
      openModSettingsTab("update-settings");
    });

    const skipBtn = document.createElement("button");
    skipBtn.type = "button";
    skipBtn.className = "mtm-btn";
    skipBtn.textContent = t("Пропустить версию", "Skip version");
    skipBtn.addEventListener("click", () => {
      void api.ignoreUpdateVersion?.(latestVer);
      removeToast();
    });

    actions.appendChild(openBtn);
    actions.appendChild(skipBtn);
    toastEl.appendChild(actions);
  }

  Promise.all([api.getConfig?.(), api.getUpdateState?.()])
    .then(([cfg, st]) => {
      if (cfg) config = cfg;
      if (st) state = st;
      render();
    })
    .catch(() => {
    });

  api.onConfigChanged?.((next) => {
    config = next;
    render();
  });

  api.onUpdateState?.((next) => {
    state = next;
    render();
  });
}
