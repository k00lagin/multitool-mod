/**
 * Non-invasive floating corner notification for MultiTool updates.
 * - Appears only when a newer version is available and not ignored
 * - Highlights server-forced updates (minSupportedVersion) without blocking the app
 * - Shows an optional inline changelog preview
 * - Allows ignoring the version permanently or jumping directly to Settings -> Mod
 */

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
  let changelogOpen = false;
  let toastEl = null;

  function removeToast() {
    if (toastEl) {
      toastEl.remove();
      toastEl = null;
    }
  }

  function render() {
    const showAllowed = config?.updates?.showNotifications !== false;
    const latestVer = state?.latest?.version;

    if (
      !showAllowed ||
      !state?.hasUpdate ||
      !latestVer ||
      state.ignored ||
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
      ? t("Принудительное обновление (забл.)", "Forced update (blocked)")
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

    // Body text
    const title = document.createElement("div");
    title.className = "mtm-toast-title";
    title.textContent = `MultiTool v${latestVer}`;
    toastEl.appendChild(title);

    const desc = document.createElement("p");
    desc.className = "mtm-toast-desc";
    if (state.isForced) {
      desc.textContent = t(
        `Сервер требует минимум v${state.minSupportedVersion} (у вас v${state.currentVersion}). Мод заблокировал принудительный выход — можно продолжать работу или обновиться вручную.`,
        `Server requires at least v${state.minSupportedVersion} (current: v${state.currentVersion}). The mod blocked forced shutdown — keep working or update manually.`
      );
    } else {
      desc.textContent = t(
        `Установлена v${state.currentVersion}. Автообновление остановлено модом — вы можете игнорировать или обновиться вручную.`,
        `Installed: v${state.currentVersion}. Auto-update is paused by the mod — ignore or update manually.`
      );
    }
    toastEl.appendChild(desc);

    // Optional inline changelog preview
    if (hasChangelog) {
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "mtm-toast-link";
      toggle.textContent = changelogOpen
        ? t("Скрыть список изменений", "Hide changelog")
        : t("Показать список изменений", "Show changelog");
      toggle.addEventListener("click", () => {
        changelogOpen = !changelogOpen;
        render();
      });
      toastEl.appendChild(toggle);

      if (changelogOpen) {
        const box = document.createElement("div");
        box.className = "mtm-toast-changelog";
        if (manifestNotes) {
          const p = document.createElement("div");
          p.className = "mtm-changelog-manifest";
          p.textContent = manifestNotes;
          box.appendChild(p);
        }
        const firstEntry = entries[0];
        if (firstEntry) {
          if (!state.changelog?.matchedExact) {
            const note = document.createElement("div");
            note.className = "mtm-changelog-note";
            note.textContent = t(
              `Последний опубликованный чейнджлог (${firstEntry.tag}):`,
              `Latest published changelog (${firstEntry.tag}):`
            );
            box.appendChild(note);
          }
          const ul = document.createElement("ul");
          ul.className = "mtm-changelog-list";
          for (const item of (firstEntry.items || []).slice(0, 5)) {
            const li = document.createElement("li");
            const s = document.createElement("span");
            s.className = "mtm-changelog-item-title";
            s.textContent = item.title;
            li.appendChild(s);
            ul.appendChild(li);
          }
          box.appendChild(ul);
        }
        toastEl.appendChild(box);
      }
    }

    // Action buttons
    const actions = document.createElement("div");
    actions.className = "mtm-toast-actions";

    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "mtm-btn mtm-btn-primary";
    openBtn.textContent = t("Открыть в настройках", "Open in Settings");
    openBtn.addEventListener("click", () => {
      dismissedVersion = latestVer;
      removeToast();
      openModSettingsTab("update-settings");
    });

    const ignoreBtn = document.createElement("button");
    ignoreBtn.type = "button";
    ignoreBtn.className = "mtm-btn";
    ignoreBtn.textContent = t(`Игнорировать v${latestVer}`, `Ignore v${latestVer}`);
    ignoreBtn.addEventListener("click", () => {
      void api.ignoreUpdateVersion?.(latestVer);
      removeToast();
    });

    actions.appendChild(openBtn);
    actions.appendChild(ignoreBtn);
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
