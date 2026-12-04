const CHANNEL_ITEMS = [
  {
    key: "productAnalytics",
    title: {
      ru: "Продуктовая аналитика и UI-события",
      en: "Product analytics & UI events"
    },
    description: {
      ru: "События запуска, действия в интерфейсе, ошибки и события sidecar (<code>stats.gigatool.app</code>, <code>/telemetry/v1</code>).",
      en: "App launch, UI clicks, error reports, and sidecar events (<code>stats.gigatool.app</code>, <code>/telemetry/v1</code>)."
    }
  },
  {
    key: "performanceMetrics",
    title: {
      ru: "Метрики производительности",
      en: "Performance metrics"
    },
    description: {
      ru: "Гистограммы скорости запуска, потребления памяти и лагов event-loop (события <code>perf</code>).",
      en: "Startup timing, memory histograms, and event-loop lag telemetry (<code>perf</code> events)."
    }
  },
  {
    key: "crossProductIdentity",
    title: {
      ru: "Кросс-продуктовая идентификация",
      en: "Cross-product identity linking"
    },
    description: {
      ru: "Чтение локальных ID GigaType и Memento для связывания устройств между продуктами (<code>identity.product_linked</code>).",
      en: "Reads local GigaType & Memento device IDs to link installations (<code>identity.product_linked</code>)."
    }
  },
  {
    key: "gatewayReceipts",
    title: {
      ru: "Квитанции телеметрии LLM-шлюза",
      en: "LLM gateway telemetry receipts"
    },
    description: {
      ru: "Заголовок <code>x-gigatool-telemetry: 1</code> в запросах к DeepSeek и трекинг <code>x-gigatool-receipt-id</code>.",
      en: "Attaches <code>x-gigatool-telemetry: 1</code> on DeepSeek requests and tracks <code>x-gigatool-receipt-id</code>."
    }
  },
  {
    key: "mementoAnalytics",
    title: {
      ru: "Аналитика раздела встреч (Memento)",
      en: "Meetings analytics (Memento)"
    },
    description: {
      ru: "Аналитика и диагностика встреч (<code>/telemetry/meetings</code>, <code>stats.multitool.works/p/memento/events</code>, <code>analytics.json</code>).",
      en: "Meetings analytics & diagnostics (<code>/telemetry/meetings</code>, <code>stats.multitool.works/p/memento/events</code>, <code>analytics.json</code>)."
    }
  }
];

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

export function createTelemetrySettingsSection() {
  return {
    id: "telemetry-settings",
    title: {
      ru: "Приватность и телеметрия",
      en: "Privacy & Telemetry"
    },

    mount(parent, { lang }) {
      const api = window.multitoolMod;
      const t = (ru, en) => (lang === "en" ? en : ru);

      let config = {
        telemetry: {
          enabled: false,
          productAnalytics: false,
          performanceMetrics: false,
          crossProductIdentity: false,
          gatewayReceipts: false,
          mementoAnalytics: false
        }
      };

      let stats = {
        blockedTotal: 0,
        blockedByCategory: {},
        requiresRestart: false,
        queue: { exists: false, eventCount: 0, bytes: 0 }
      };

      let detailsExpanded = false;

      const section = document.createElement("div");
      section.className = "mtm-section";

      const heading = document.createElement("h3");
      heading.className = "mtm-section-heading";
      heading.textContent = t("Приватность и телеметрия", "Privacy & Telemetry");
      section.appendChild(heading);

      // Restart notice banner (hidden unless boot was disabled and user turned telemetry ON)
      const restartBanner = document.createElement("div");
      restartBanner.className = "mtm-banner";
      restartBanner.hidden = true;
      restartBanner.innerHTML = `
        <div class="mtm-banner-text">
          ${t(
            "Приложение запущено с отключённой аналитикой. Чтобы полностью активировать сбор событий, перезапустите MultiTool.",
            "The app started with analytics disabled. Restart MultiTool to fully enable event collection."
          )}
        </div>
      `;
      const restartBtn = document.createElement("button");
      restartBtn.type = "button";
      restartBtn.className = "mtm-btn mtm-btn-primary";
      restartBtn.textContent = t("Перезапустить", "Restart");
      restartBtn.addEventListener("click", () => {
        window.api?.relaunch?.();
      });
      restartBanner.appendChild(restartBtn);
      section.appendChild(restartBanner);

      // Main settings card
      const card = document.createElement("div");
      card.className = "mtm-card";
      card.setAttribute("data-slot", "field-group");
      card.setAttribute("data-variant", "outline");
      section.appendChild(card);

      // 1) Master Switch Row
      const masterRow = document.createElement("div");
      masterRow.className = "mtm-row";
      masterRow.setAttribute("data-slot", "field");
      masterRow.setAttribute("data-orientation", "horizontal");

      const masterMain = document.createElement("div");
      masterMain.className = "mtm-row-main";
      masterMain.setAttribute("data-slot", "field-content");

      const masterTitle = document.createElement("div");
      masterTitle.className = "mtm-row-title";
      masterTitle.setAttribute("data-slot", "field-title");
      const masterTitleSpan = document.createElement("span");
      masterTitleSpan.textContent = t("Отправлять телеметрию и аналитику", "Send telemetry & analytics");
      const masterStateBadge = document.createElement("span");
      masterStateBadge.className = "mtm-badge";
      masterTitle.appendChild(masterTitleSpan);
      masterTitle.appendChild(masterStateBadge);

      const masterDesc = document.createElement("p");
      masterDesc.className = "mtm-row-desc";
      masterDesc.setAttribute("data-slot", "field-description");
      masterDesc.textContent = t(
        "Отключено по умолчанию. При выключении блокируются все каналы отправки телеметрии (MultiTool, sidecar, квитанции шлюза и Memento).",
        "Disabled by default. When off, blocks all outbound telemetry channels (MultiTool, sidecar, gateway receipts, and Memento)."
      );

      masterMain.appendChild(masterTitle);
      masterMain.appendChild(masterDesc);

      const masterActions = document.createElement("div");
      masterActions.className = "mtm-row-actions";
      masterActions.setAttribute("data-slot", "field-actions");

      const masterSwitch = createSwitchButton({
        checked: false,
        ariaLabel: t("Отправлять телеметрию и аналитику", "Send telemetry & analytics"),
        onToggle: (nextEnabled) => {
          const cur = config.telemetry;
          const patch = { enabled: nextEnabled };
          // If turning ON while every sub-channel is OFF, enable all sub-channels so the switch takes effect.
          if (nextEnabled && CHANNEL_ITEMS.every((item) => !cur[item.key])) {
            for (const item of CHANNEL_ITEMS) {
              patch[item.key] = true;
            }
          }
          void savePatch(patch);
        }
      });

      masterActions.appendChild(masterSwitch.el);
      masterRow.appendChild(masterMain);
      masterRow.appendChild(masterActions);
      card.appendChild(masterRow);

      // 2) Expandable Per-Channel Disclosure
      const disclosureBtn = document.createElement("button");
      disclosureBtn.type = "button";
      disclosureBtn.className = "mtm-disclosure-btn";
      disclosureBtn.setAttribute("aria-expanded", "false");
      disclosureBtn.innerHTML = `
        <span class="mtm-disclosure-left">
          <svg class="mtm-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span>${t("Детальная настройка каналов", "Per-channel controls")}</span>
        </span>
        <span class="mtm-badge" data-mtm-channel-summary></span>
      `;
      const summaryBadge = disclosureBtn.querySelector("[data-mtm-channel-summary]");

      const sublist = document.createElement("div");
      sublist.className = "mtm-sublist";
      sublist.hidden = true;

      disclosureBtn.addEventListener("click", () => {
        detailsExpanded = !detailsExpanded;
        disclosureBtn.setAttribute("aria-expanded", detailsExpanded ? "true" : "false");
        sublist.hidden = !detailsExpanded;
      });

      const subSwitches = new Map();

      for (const item of CHANNEL_ITEMS) {
        const row = document.createElement("div");
        row.className = "mtm-row";
        row.setAttribute("data-slot", "field");
        row.setAttribute("data-orientation", "horizontal");

        const main = document.createElement("div");
        main.className = "mtm-row-main";
        main.setAttribute("data-slot", "field-content");

        const title = document.createElement("div");
        title.className = "mtm-row-title";
        title.setAttribute("data-slot", "field-title");
        const titleSpan = document.createElement("span");
        titleSpan.textContent = item.title[lang];
        const countPill = document.createElement("span");
        countPill.className = "mtm-pill";
        countPill.hidden = true;
        title.appendChild(titleSpan);
        title.appendChild(countPill);

        const desc = document.createElement("p");
        desc.className = "mtm-row-desc";
        desc.setAttribute("data-slot", "field-description");
        desc.innerHTML = item.description[lang];

        main.appendChild(title);
        main.appendChild(desc);

        const actions = document.createElement("div");
        actions.className = "mtm-row-actions";
        actions.setAttribute("data-slot", "field-actions");

        const sw = createSwitchButton({
          checked: false,
          ariaLabel: item.title[lang],
          onToggle: (nextVal) => {
            const cur = config.telemetry;
            const patch = { [item.key]: nextVal };
            if (nextVal && !cur.enabled) {
              // Enabling an individual channel automatically enables the master toggle
              patch.enabled = true;
            } else if (!nextVal && cur.enabled) {
              // If all channels are now OFF, turn off master toggle too
              const anyStillOn = CHANNEL_ITEMS.some((other) =>
                other.key === item.key ? false : Boolean(cur[other.key])
              );
              if (!anyStillOn) patch.enabled = false;
            }
            void savePatch(patch);
          }
        });

        actions.appendChild(sw.el);
        row.appendChild(main);
        row.appendChild(actions);
        sublist.appendChild(row);
        subSwitches.set(item.key, { sw, countPill });
      }

      card.appendChild(disclosureBtn);
      card.appendChild(sublist);

      // 3) Live Statistics & Local Queue Management Row
      const statsRow = document.createElement("div");
      statsRow.className = "mtm-row mtm-divider";
      statsRow.setAttribute("data-slot", "field");
      statsRow.setAttribute("data-orientation", "horizontal");

      const statsMain = document.createElement("div");
      statsMain.className = "mtm-row-main";
      statsMain.setAttribute("data-slot", "field-content");

      const statsTitle = document.createElement("div");
      statsTitle.className = "mtm-row-title";
      statsTitle.setAttribute("data-slot", "field-title");
      const statsTitleSpan = document.createElement("span");
      statsTitleSpan.textContent = t("Статистика блокировки и локальная очередь", "Block statistics & local queue");
      statsTitle.appendChild(statsTitleSpan);

      const statsDesc = document.createElement("p");
      statsDesc.className = "mtm-row-desc";
      statsDesc.setAttribute("data-slot", "field-description");

      const pillsWrap = document.createElement("div");
      pillsWrap.className = "mtm-pills";

      const blockedPill = document.createElement("span");
      blockedPill.className = "mtm-pill";
      const queuePill = document.createElement("span");
      queuePill.className = "mtm-pill";
      pillsWrap.appendChild(blockedPill);
      pillsWrap.appendChild(queuePill);

      statsMain.appendChild(statsTitle);
      statsMain.appendChild(statsDesc);
      statsMain.appendChild(pillsWrap);

      const statsActions = document.createElement("div");
      statsActions.className = "mtm-row-actions";
      statsActions.setAttribute("data-slot", "field-actions");

      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "mtm-btn";
      clearBtn.textContent = t("Очистить очередь", "Clear queue");
      clearBtn.addEventListener("click", async () => {
        if (!api?.clearTelemetryQueue) return;
        clearBtn.disabled = true;
        try {
          await api.clearTelemetryQueue();
          clearBtn.textContent = t("Очищено", "Cleared");
          setTimeout(() => {
            clearBtn.textContent = t("Очистить очередь", "Clear queue");
            render();
          }, 1200);
        } finally {
          clearBtn.disabled = false;
        }
      });

      statsActions.appendChild(clearBtn);
      statsRow.appendChild(statsMain);
      statsRow.appendChild(statsActions);
      card.appendChild(statsRow);

      parent.appendChild(section);

      function render() {
        const tel = config.telemetry || {};
        const masterOn = Boolean(tel.enabled);
        masterSwitch.setChecked(masterOn);

        const activeCount = masterOn
          ? CHANNEL_ITEMS.filter((item) => Boolean(tel[item.key])).length
          : 0;

        masterStateBadge.textContent = masterOn
          ? t("Включено", "Enabled")
          : t("Заблокировано", "Blocked");
        masterStateBadge.className = masterOn
          ? "mtm-badge mtm-badge-warn"
          : "mtm-badge mtm-badge-ok";

        summaryBadge.textContent = masterOn
          ? t(`${activeCount} из ${CHANNEL_ITEMS.length} активно`, `${activeCount} of ${CHANNEL_ITEMS.length} active`)
          : t("Все выкл.", "All off");

        sublist.classList.toggle("mtm-master-off", !masterOn);

        for (const item of CHANNEL_ITEMS) {
          const entry = subSwitches.get(item.key);
          if (!entry) continue;
          entry.sw.setChecked(masterOn && Boolean(tel[item.key]));
          const blockedInCat = stats.blockedByCategory?.[item.key] || 0;
          if (blockedInCat > 0) {
            entry.countPill.hidden = false;
            entry.countPill.textContent = t(`забл.: ${blockedInCat}`, `blocked: ${blockedInCat}`);
          } else {
            entry.countPill.hidden = true;
          }
        }

        restartBanner.hidden = !stats.requiresRestart;

        const qCount = stats.queue?.eventCount || 0;
        const qExists = Boolean(stats.queue?.exists);
        statsDesc.textContent = t(
          "Неотправленные события хранятся на диске в opencode.analytics-queue. Вы можете удалить их в любой момент.",
          "Unsent events are persisted on disk in opencode.analytics-queue. You can clear them anytime."
        );
        blockedPill.textContent = t(
          `Заблокировано за сессию: ${stats.blockedTotal || 0}`,
          `Blocked this session: ${stats.blockedTotal || 0}`
        );
        queuePill.textContent = qExists
          ? t(`В очереди на диске: ${qCount}`, `Queued on disk: ${qCount}`)
          : t("Очередь на диске: пусто", "Disk queue: empty");
        clearBtn.disabled = !qExists;
      }

      async function savePatch(telemetryPatch) {
        if (!api?.setConfig) return;
        config = await api.setConfig({ telemetry: telemetryPatch });
        if (api.getTelemetryStats) {
          stats = await api.getTelemetryStats();
        }
        render();
      }

      render();

      const unsubs = [];
      if (api) {
        Promise.all([
          api.getConfig?.(),
          api.getTelemetryStats?.()
        ])
          .then(([cfg, st]) => {
            if (cfg) config = cfg;
            if (st) stats = st;
            render();
          })
          .catch((err) => console.warn("[MultiToolMod] Failed to load telemetry state:", err));

        if (api.onConfigChanged) {
          unsubs.push(
            api.onConfigChanged((next) => {
              config = next;
              render();
            })
          );
        }
        if (api.onTelemetryStats) {
          unsubs.push(
            api.onTelemetryStats((next) => {
              stats = next;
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
