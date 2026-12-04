import { appendFormattedReleaseNoteText } from "../ui/release-note-format.js";

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function formatDate(iso, lang) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  try {
    return d.toLocaleDateString(lang === "en" ? "en-US" : "ru-RU", {
      year: "numeric",
      month: "short",
      day: "numeric"
    });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function formatTime(ts, lang) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleTimeString(lang === "en" ? "en-US" : "ru-RU", {
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch {
    return "";
  }
}

function createSwitchButton({ checked, ariaLabel, onToggle }) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.role = "switch";
  btn.className = "mtm-switch";
  btn.setAttribute("data-component", "switch");
  btn.setAttribute("aria-label", ariaLabel);
  btn.innerHTML = `
    <span data-slot="switch-control">
      <span data-slot="switch-thumb"></span>
    </span>
  `;

  function setChecked(val) {
    const isOn = Boolean(val);
    btn.setAttribute("aria-checked", isOn ? "true" : "false");
    if (isOn) btn.setAttribute("data-checked", "");
    else btn.removeAttribute("data-checked");
  }

  setChecked(checked);
  btn.addEventListener("click", () => {
    const current = btn.getAttribute("aria-checked") === "true";
    onToggle(!current);
  });

  return { el: btn, setChecked };
}

function renderChangelogInto(container, state, lang) {
  const t = (ru, en) => (lang === "en" ? en : ru);
  container.textContent = "";

  const manifestNotes = state.changelog?.manifestNotes;
  const entries = Array.isArray(state.changelog?.entries) ? state.changelog.entries : [];

  if (state.changelog?.loading && !manifestNotes && entries.length === 0) {
    const loading = document.createElement("p");
    loading.className = "mtm-row-desc";
    loading.textContent = t(
      "Загрузка списка изменений из установщика…",
      "Loading release notes from the installer…"
    );
    container.appendChild(loading);
    return;
  }

  if (!manifestNotes && entries.length === 0) {
    const empty = document.createElement("p");
    empty.className = "mtm-row-desc";
    empty.textContent = t(
      "Список изменений для этой версии не опубликован.",
      "Release notes for this version have not been published."
    );
    container.appendChild(empty);
    return;
  }

  if (manifestNotes) {
    const pre = document.createElement("div");
    pre.className = "mtm-changelog-manifest";
    pre.textContent = manifestNotes;
    container.appendChild(pre);
  }

  if (
    entries.length > 0 &&
    !state.changelog?.matchedExact &&
    state.hasUpdate &&
    state.latest?.version &&
    state.changelog?.source !== "installer-range"
  ) {
    const note = document.createElement("p");
    note.className = "mtm-changelog-note";
    note.textContent = t(
      `Примечание: описание конкретно для v${state.latest.version} не опубликовано. Ниже показаны промежуточные изменения:`,
      `Note: release notes specifically for v${state.latest.version} are not published. Showing intermediate changes:`
    );
    container.appendChild(note);
  }

  for (const entry of entries) {
    const block = document.createElement("div");
    block.className = "mtm-changelog-release";

    const head = document.createElement("div");
    head.className = "mtm-changelog-release-head";
    const titleEl = document.createElement("strong");
    titleEl.textContent = entry.title || `v${entry.version}`;
    head.appendChild(titleEl);
    if (entry.date) {
      const dateEl = document.createElement("span");
      dateEl.className = "mtm-pill";
      dateEl.textContent = formatDate(entry.date, lang);
      head.appendChild(dateEl);
    }
    block.appendChild(head);

    const ul = document.createElement("ul");
    ul.className = "mtm-changelog-list";
    for (const item of entry.items || []) {
      const li = document.createElement("li");
      const strong = document.createElement("span");
      strong.className = "mtm-changelog-item-title";
      appendFormattedReleaseNoteText(strong, item.title);
      li.appendChild(strong);
      if (item.description) {
        const desc = document.createElement("span");
        desc.className = "mtm-changelog-item-desc";
        appendFormattedReleaseNoteText(desc, item.description);
        li.appendChild(desc);
      }
      ul.appendChild(li);
    }
    block.appendChild(ul);
    container.appendChild(block);
  }
}

export function createUpdateSettingsSection() {
  return {
    id: "update-settings",
    tabId: "mod",
    tabTitle: {
      ru: "Статус",
      en: "Status"
    },
    title: {
      ru: "Обновления",
      en: "Updates"
    },

    mount(parent, { lang }) {
      const api = window.multitoolMod;
      const t = (ru, en) => (lang === "en" ? en : ru);

      let config = {
        updates: {
          blockAutoUpdates: true,
          showNotifications: true,
          checkOnStartup: true,
          channel: "prod",
          ignoredVersions: []
        }
      };

      let state = {
        currentVersion: "",
        channel: "prod",
        checking: false,
        checkedAt: null,
        error: null,
        latest: null,
        hasUpdate: false,
        isForced: false,
        minSupportedVersion: null,
        ignored: false,
        ignoredVersions: [],
        blockedAutoChecks: 0,
        changelog: { manifestNotes: null, entries: [], matchedExact: false },
        installState: { phase: "idle", percent: 0, transferred: 0, total: 0, bytesPerSecond: 0, error: null }
      };

      let changelogExpanded = false;

      const section = document.createElement("div");
      section.className = "mtm-section";

      const heading = document.createElement("h3");
      heading.className = "mtm-section-heading";
      heading.textContent = t("Обновления приложения", "App Updates");
      section.appendChild(heading);

      // Forced update alert banner (shown only when server sets minSupportedVersion > currentVersion)
      const forcedBanner = document.createElement("div");
      forcedBanner.className = "mtm-banner mtm-banner-danger";
      forcedBanner.hidden = true;
      const forcedText = document.createElement("div");
      forcedText.className = "mtm-banner-text";
      forcedBanner.appendChild(forcedText);
      section.appendChild(forcedBanner);

      // Card 1: Current version, available update, changelog, manual install
      const statusCard = document.createElement("div");
      statusCard.className = "mtm-card";
      statusCard.setAttribute("data-slot", "field-group");
      statusCard.setAttribute("data-variant", "outline");
      section.appendChild(statusCard);

      const summaryRow = document.createElement("div");
      summaryRow.className = "mtm-row mtm-row-stack";
      summaryRow.setAttribute("data-slot", "field");
      summaryRow.setAttribute("data-orientation", "vertical");

      const topLine = document.createElement("div");
      topLine.className = "mtm-update-top";

      const infoCol = document.createElement("div");
      infoCol.className = "mtm-row-main";
      infoCol.setAttribute("data-slot", "field-content");

      const titleRow = document.createElement("div");
      titleRow.className = "mtm-row-title";
      titleRow.setAttribute("data-slot", "field-title");
      const titleText = document.createElement("span");
      const statusBadge = document.createElement("span");
      statusBadge.className = "mtm-badge";
      titleRow.appendChild(titleText);
      titleRow.appendChild(statusBadge);

      const subDesc = document.createElement("p");
      subDesc.className = "mtm-row-desc";
      subDesc.setAttribute("data-slot", "field-description");

      const pillsWrap = document.createElement("div");
      pillsWrap.className = "mtm-pills";

      infoCol.appendChild(titleRow);
      infoCol.appendChild(subDesc);
      infoCol.appendChild(pillsWrap);

      const checkBtn = document.createElement("button");
      checkBtn.type = "button";
      checkBtn.className = "mtm-btn";
      checkBtn.addEventListener("click", () => {
        void api?.checkUpdates?.();
      });

      topLine.appendChild(infoCol);
      topLine.appendChild(checkBtn);
      summaryRow.appendChild(topLine);

      // Download / install progress bar (visible during manual update)
      const progressWrap = document.createElement("div");
      progressWrap.className = "mtm-progress-wrap";
      progressWrap.hidden = true;
      const progressLabel = document.createElement("div");
      progressLabel.className = "mtm-progress-label";
      const progressTrack = document.createElement("div");
      progressTrack.className = "mtm-progress-track";
      const progressFill = document.createElement("div");
      progressFill.className = "mtm-progress-fill";
      progressTrack.appendChild(progressFill);
      progressWrap.appendChild(progressLabel);
      progressWrap.appendChild(progressTrack);
      summaryRow.appendChild(progressWrap);

      // Manual action buttons row
      const actionBar = document.createElement("div");
      actionBar.className = "mtm-action-bar";

      const installBtn = document.createElement("button");
      installBtn.type = "button";
      installBtn.className = "mtm-btn mtm-btn-primary";
      installBtn.textContent = t("Установить обновление вручную", "Install update manually");
      installBtn.addEventListener("click", () => {
        void api?.installUpdate?.();
      });

      const downloadBtn = document.createElement("button");
      downloadBtn.type = "button";
      downloadBtn.className = "mtm-btn";
      downloadBtn.textContent = t("Скачать установщик", "Download installer");
      downloadBtn.addEventListener("click", () => {
        void api?.openUpdateDownload?.("installer");
      });

      const ignoreBtn = document.createElement("button");
      ignoreBtn.type = "button";
      ignoreBtn.className = "mtm-btn";
      ignoreBtn.addEventListener("click", () => {
        if (!state.latest?.version) return;
        if (state.ignored) {
          void api?.unignoreUpdateVersion?.(state.latest.version);
        } else {
          void api?.ignoreUpdateVersion?.(state.latest.version);
        }
      });

      actionBar.appendChild(installBtn);
      actionBar.appendChild(downloadBtn);
      actionBar.appendChild(ignoreBtn);
      summaryRow.appendChild(actionBar);

      const postUpdateHint = document.createElement("p");
      postUpdateHint.className = "mtm-row-desc mtm-hint-small";
      postUpdateHint.innerHTML = t(
        "После установки обновления MultiTool заново примените стаб мода командой <code>node .\\cli\\manage.mjs install</code> в папке <code>mod-src</code>.",
        "After installing a MultiTool update, re-apply the mod stub with <code>node .\\cli\\manage.mjs install</code> in <code>mod-src</code>."
      );
      summaryRow.appendChild(postUpdateHint);

      statusCard.appendChild(summaryRow);

      // Expandable changelog drawer inside the status card
      const changelogToggle = document.createElement("button");
      changelogToggle.type = "button";
      changelogToggle.className = "mtm-disclosure-btn";
      changelogToggle.setAttribute("aria-expanded", "false");
      changelogToggle.innerHTML = `
        <span class="mtm-disclosure-left">
          <svg class="mtm-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span>${t("Список изменений (Changelog)", "Release notes (Changelog)")}</span>
        </span>
        <span class="mtm-badge" data-mtm-changelog-badge></span>
      `;
      const changelogBadge = changelogToggle.querySelector("[data-mtm-changelog-badge]");

      const changelogBody = document.createElement("div");
      changelogBody.className = "mtm-changelog-body";
      changelogBody.hidden = true;

      changelogToggle.addEventListener("click", () => {
        changelogExpanded = !changelogExpanded;
        changelogToggle.setAttribute("aria-expanded", changelogExpanded ? "true" : "false");
        changelogBody.hidden = !changelogExpanded;
      });

      statusCard.appendChild(changelogToggle);
      statusCard.appendChild(changelogBody);

      // Card 2: Update behavior toggles
      const settingsCard = document.createElement("div");
      settingsCard.className = "mtm-card";
      settingsCard.setAttribute("data-slot", "field-group");
      settingsCard.setAttribute("data-variant", "outline");
      section.appendChild(settingsCard);

      const makeToggleRow = ({ title, desc, key }) => {
        const row = document.createElement("div");
        row.className = "mtm-row";
        row.setAttribute("data-slot", "field");
        row.setAttribute("data-orientation", "horizontal");
        row.innerHTML = `
          <div class="mtm-row-main" data-slot="field-content">
            <div class="mtm-row-title" data-slot="field-title"><span></span></div>
            <p class="mtm-row-desc" data-slot="field-description"></p>
          </div>
          <div class="mtm-row-actions" data-slot="field-actions"></div>
        `;
        row.querySelector("[data-slot='field-title'] span").textContent = title;
        row.querySelector("[data-slot='field-description']").textContent = desc;
        const sw = createSwitchButton({
          checked: true,
          ariaLabel: title,
          onToggle: (nextVal) => {
            void saveUpdatePatch({ [key]: nextVal });
          }
        });
        row.querySelector("[data-slot='field-actions']").appendChild(sw.el);
        settingsCard.appendChild(row);
        return sw;
      };

      const blockSwitch = makeToggleRow({
        key: "blockAutoUpdates",
        title: t("Блокировать автоматические и принудительные обновления", "Block automatic & forced updates"),
        desc: t(
          "Останавливает штатную проверку при старте, фоновую загрузку установщика и принудительное закрытие при устаревании версии (minSupportedVersion).",
          "Blocks stock startup checks, silent background downloads, and forced app exit when minSupportedVersion is raised."
        )
      });

      const notifySwitch = makeToggleRow({
        key: "showNotifications",
        title: t("Неинвазивные уведомления о новых версиях", "Non-invasive update notifications"),
        desc: t(
          "Показывает аккуратное скрываемое уведомление в углу окна при выходе новой или принудительной версии (с возможностью проигнорировать).",
          "Shows a dismissible corner notification when a newer or forced version is detected (with an ignore option)."
        )
      });

      const startupCheckSwitch = makeToggleRow({
        key: "checkOnStartup",
        title: t("Проверять наличие обновлений при запуске", "Check for updates on startup"),
        desc: t(
          "Только чтение latest.yml и release-notes.json для отображения информации и чейнджлога — установщик без вашего нажатия не скачивается.",
          "Read-only check of latest.yml and release-notes.json for info & changelog — never downloads the installer automatically."
        )
      });

      // Channel selector row
      const channelRow = document.createElement("div");
      channelRow.className = "mtm-row";
      channelRow.setAttribute("data-slot", "field");
      channelRow.setAttribute("data-orientation", "horizontal");
      channelRow.innerHTML = `
        <div class="mtm-row-main" data-slot="field-content">
          <div class="mtm-row-title" data-slot="field-title">
            <span>${t("Канал проверки обновлений", "Update feed channel")}</span>
          </div>
          <p class="mtm-row-desc" data-slot="field-description">
            ${t("Стабильный канал (prod) или ранние сборки (greenfield).", "Stable channel (prod) or early builds (greenfield).")}
          </p>
        </div>
        <div class="mtm-row-actions" data-slot="field-actions">
          <select class="mtm-select" aria-label="${t("Канал обновлений", "Update channel")}">
            <option value="prod">prod (стабильный)</option>
            <option value="greenfield">greenfield (тестовый)</option>
          </select>
        </div>
      `;
      const channelSelect = channelRow.querySelector("select");
      channelSelect.addEventListener("change", () => {
        void saveUpdatePatch({ channel: channelSelect.value });
      });
      settingsCard.appendChild(channelRow);

      parent.appendChild(section);

      function render() {
        const u = config.updates || {};
        blockSwitch.setChecked(u.blockAutoUpdates !== false);
        notifySwitch.setChecked(u.showNotifications !== false);
        startupCheckSwitch.setChecked(u.checkOnStartup !== false);
        channelSelect.value = u.channel === "greenfield" ? "greenfield" : "prod";

        // Forced banner
        if (state.isForced) {
          forcedBanner.hidden = false;
          forcedText.innerHTML = t(
            `<strong>Сервер форсирует обновление!</strong> Минимальная поддерживаемая версия: <code>v${state.minSupportedVersion}</code> (у вас <code>v${state.currentVersion}</code>). Мод заблокировал принудительный выход — вы можете игнорировать это предупреждение или обновиться вручную ниже.`,
            `<strong>Server is forcing an update!</strong> Minimum supported version is <code>v${state.minSupportedVersion}</code> (current: <code>v${state.currentVersion}</code>). The mod blocked the forced exit — you may ignore this or update manually below.`
          );
        } else {
          forcedBanner.hidden = true;
        }

        // Status title & badge
        const curVer = state.currentVersion || "?";
        const latestVer = state.latest?.version;

        if (state.checking) {
          titleText.textContent = t(`Текущая версия: v${curVer}`, `Current version: v${curVer}`);
          statusBadge.textContent = t("Проверка…", "Checking…");
          statusBadge.className = "mtm-badge";
        } else if (state.error) {
          titleText.textContent = t(`Текущая версия: v${curVer}`, `Current version: v${curVer}`);
          statusBadge.textContent = t("Ошибка проверки", "Check failed");
          statusBadge.className = "mtm-badge mtm-badge-warn";
        } else if (state.hasUpdate && latestVer) {
          titleText.textContent = t(`Доступна версия v${latestVer}`, `Version v${latestVer} available`);
          if (state.isForced) {
            statusBadge.textContent = t("Принудительное (забл.)", "Forced (blocked)");
            statusBadge.className = "mtm-badge mtm-badge-danger";
          } else if (state.ignored) {
            statusBadge.textContent = t("Игнорируется", "Ignored");
            statusBadge.className = "mtm-badge";
          } else {
            statusBadge.textContent = t("Обновление", "Update available");
            statusBadge.className = "mtm-badge mtm-badge-warn";
          }
        } else if (latestVer) {
          titleText.textContent = t(`Установлена актуальная версия v${curVer}`, `Up to date (v${curVer})`);
          statusBadge.textContent = t("Актуально", "Up to date");
          statusBadge.className = "mtm-badge mtm-badge-ok";
        } else {
          titleText.textContent = t(`Текущая версия: v${curVer}`, `Current version: v${curVer}`);
          statusBadge.textContent = t("Не проверялось", "Not checked");
          statusBadge.className = "mtm-badge";
        }

        if (state.error) {
          subDesc.textContent = state.error;
        } else if (state.hasUpdate && state.latest) {
          const parts = [
            t(`Текущая: v${curVer}`, `Current: v${curVer}`),
            state.latest.releaseDate ? formatDate(state.latest.releaseDate, lang) : "",
            state.latest.size ? formatBytes(state.latest.size) : ""
          ].filter(Boolean);
          subDesc.textContent = parts.join(" · ");
        } else if (state.checkedAt) {
          subDesc.textContent = t(
            `Последняя проверка в ${formatTime(state.checkedAt, lang)} (канал ${state.channel}).`,
            `Last checked at ${formatTime(state.checkedAt, lang)} (${state.channel} feed).`
          );
        } else {
          subDesc.textContent = t(
            "Нажмите «Проверить сейчас», чтобы запросить latest.yml и список изменений.",
            "Click 'Check now' to fetch latest.yml and release notes."
          );
        }

        // Metadata pills
        pillsWrap.textContent = "";
        const addPill = (text) => {
          const p = document.createElement("span");
          p.className = "mtm-pill";
          p.textContent = text;
          pillsWrap.appendChild(p);
        };
        addPill(t(`Забл. автопроверок: ${state.blockedAutoChecks || 0}`, `Blocked auto-checks: ${state.blockedAutoChecks || 0}`));
        if (state.minSupportedVersion) {
          addPill(t(`minSupported: v${state.minSupportedVersion}`, `minSupported: v${state.minSupportedVersion}`));
        }
        if (state.latest?.stagingPercentage != null) {
          addPill(`rollout: ${state.latest.stagingPercentage}%`);
        }

        // Buttons
        checkBtn.textContent = state.checking ? t("Проверяю…", "Checking…") : t("Проверить сейчас", "Check now");
        checkBtn.disabled = Boolean(state.checking);

        const inst = state.installState || { phase: "idle" };
        const busyInstalling = ["checking", "downloading", "installing"].includes(inst.phase);
        installBtn.hidden = !state.hasUpdate;
        installBtn.disabled = busyInstalling;
        downloadBtn.hidden = !state.hasUpdate;
        ignoreBtn.hidden = !state.hasUpdate || !latestVer;
        if (latestVer) {
          ignoreBtn.textContent = state.ignored
            ? t(`Снять игнор v${latestVer}`, `Unignore v${latestVer}`)
            : t(`Игнорировать v${latestVer}`, `Ignore v${latestVer}`);
        }
        postUpdateHint.hidden = !state.hasUpdate;

        // Progress indicator
        if (busyInstalling || inst.phase === "error") {
          progressWrap.hidden = false;
          if (inst.phase === "checking") {
            progressLabel.textContent = t("Подготовка загрузки обновления…", "Preparing update download…");
            progressFill.style.width = "8%";
          } else if (inst.phase === "downloading") {
            const pct = Math.round(inst.percent || 0);
            const xfer = inst.total ? ` (${formatBytes(inst.transferred)} / ${formatBytes(inst.total)})` : "";
            const spd = inst.bytesPerSecond ? ` · ${formatBytes(inst.bytesPerSecond)}/s` : "";
            progressLabel.textContent = t(`Скачивание: ${pct}%${xfer}${spd}`, `Downloading: ${pct}%${xfer}${spd}`);
            progressFill.style.width = `${Math.max(4, pct)}%`;
          } else if (inst.phase === "installing") {
            progressLabel.textContent = t("Запуск установщика MultiTool…", "Launching MultiTool installer…");
            progressFill.style.width = "100%";
          } else if (inst.phase === "error") {
            progressLabel.textContent = t(`Ошибка установки: ${inst.error}`, `Install failed: ${inst.error}`);
            progressFill.style.width = "0%";
          }
        } else {
          progressWrap.hidden = true;
        }

        // Changelog badge & body
        const entryCount = state.changelog?.entries?.length || 0;
        const hasNotes = Boolean(state.changelog?.manifestNotes || entryCount > 0);
        changelogBadge.textContent = state.changelog?.loading
          ? t("Загрузка…", "Loading…")
          : hasNotes
            ? state.changelog?.matchedExact
              ? t(`v${latestVer || state.currentVersion}`, `v${latestVer || state.currentVersion}`)
              : entryCount > 0
                ? state.changelog.entries[0].tag || t("Доступно", "Available")
                : t("Доступно", "Available")
            : t("Нет данных", "Unavailable");
        renderChangelogInto(changelogBody, state, lang);
      }

      async function saveUpdatePatch(updatesPatch) {
        if (!api?.setConfig) return;
        config = await api.setConfig({ updates: updatesPatch });
        if (api.getUpdateState) {
          state = await api.getUpdateState();
        }
        render();
      }

      render();

      const unsubs = [];
      if (api) {
        Promise.all([api.getConfig?.(), api.getUpdateState?.()])
          .then(([cfg, st]) => {
            if (cfg) config = cfg;
            if (st) state = st;
            // Automatically expand changelog if an update is available
            if (state.hasUpdate && (state.changelog?.manifestNotes || state.changelog?.entries?.length > 0)) {
              changelogExpanded = true;
              changelogToggle.setAttribute("aria-expanded", "true");
              changelogBody.hidden = false;
            }
            render();
          })
          .catch((err) => console.warn("[MultiToolMod] Failed to load update state:", err));

        if (api.onConfigChanged) {
          unsubs.push(
            api.onConfigChanged((next) => {
              config = next;
              render();
            })
          );
        }
        if (api.onUpdateState) {
          unsubs.push(
            api.onUpdateState((next) => {
              state = next;
              render();
            })
          );
        }
      }

      return () => {
        for (const fn of unsubs) fn();
      };
    }
  };
}
