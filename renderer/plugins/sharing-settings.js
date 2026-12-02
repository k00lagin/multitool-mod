/**
 * Settings -> Mod -> "Общий доступ" (Sharing) tab.
 *
 * Includes:
 * 1) "Доступ по сети" (Network access) — direct LAN / Tailscale / NetBird exposure
 *    modeled visually & functionally after T3 Code, bypassing the cloud relay server.
 * 2) "Мультишеф" (MultiShef) — direct MultiTool-to-MultiTool peer connections using
 *    Shef strategies so new chats can be launched locally or on a remote MultiTool.
 */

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
    if (btn.disabled) return;
    const current = btn.getAttribute("aria-checked") === "true";
    onToggle(!current);
  });

  return { el: btn, setChecked };
}

async function copyText(text) {
  if (!text) return false;
  try {
    if (window.api?.writeClipboardText) {
      await window.api.writeClipboardText(text);
      return true;
    }
  } catch {
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function networkKindLabel(kind, lang) {
  switch (kind) {
    case "tailscale":
    case "tailscale-https":
      return "Tailscale";
    case "netbird":
      return "NetBird";
    case "vpn":
      return "VPN";
    case "https":
      return "HTTPS";
    case "local":
      return lang === "en" ? "Local" : "Локально";
    default:
      return "LAN";
  }
}

function parseUrlTokenPreview(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    const u = new URL(withProto);
    let token = u.searchParams.get("token") || u.searchParams.get("code") || "";
    if (!token && u.hash) {
      const hp = new URLSearchParams(u.hash.replace(/^#\/?/, ""));
      token = hp.get("token") || hp.get("code") || "";
    }
    if (!token) return null;
    u.search = "";
    u.hash = "";
    return {
      url: u.toString().replace(/\/+$/, ""),
      token: token.trim()
    };
  } catch {
    return null;
  }
}

export function createSharingSettingsSection() {
  return {
    id: "sharing-settings",
    tabId: "sharing",
    tabTitle: {
      ru: "Общий доступ",
      en: "Sharing"
    },
    title: {
      ru: "Общий доступ",
      en: "Sharing"
    },

    mount(parent, { lang }) {
      const api = window.multitoolMod;
      const t = (ru, en) => (lang === "en" ? en : ru);

      let state = {
        deviceName: "",
        sidecarReady: false,
        networkAccess: {
          enabled: false,
          running: false,
          port: 4096,
          boundPort: null,
          error: null,
          accessToken: "",
          pairingUri: null,
          defaultEndpointId: null,
          defaultEndpoint: null,
          endpoints: [],
          tailscaleServeEnabled: false,
          tailscaleServePort: 443,
          tailscale: { installed: false, running: false, magicDnsName: null, serveActive: false },
          netbird: { installed: false, running: false, connected: false, fqdn: null }
        },
        multishef: {
          enabled: false,
          defaultTargetId: "local",
          peers: []
        }
      };

      let endpointsExpanded = true;
      let busyNetwork = false;
      let busyTailscale = false;
      let busyRefreshing = false;
      let localNetError = null;
      let tokenVisible = false;
      let copyFeedback = null;
      let copyTimer = null;

      let showAddPeerForm = false;
      let addBusy = false;
      let addError = null;
      let probingAll = false;
      let probingPeerId = null;

      // =========================================================================
      // SECTION 1: "Доступ по сети" (Network access) — T3 Code visual reference
      // =========================================================================
      const netSection = document.createElement("div");
      netSection.className = "mtm-section";

      const netHeading = document.createElement("h3");
      netHeading.className = "mtm-section-heading";
      netHeading.textContent = t("Прямой доступ к этому компьютеру", "Direct access to this computer");
      netSection.appendChild(netHeading);

      const netCard = document.createElement("div");
      netCard.className = "mtm-card";
      netCard.setAttribute("data-slot", "field-group");
      netCard.setAttribute("data-variant", "outline");
      netSection.appendChild(netCard);

      // Master row: "Доступ по сети" + "Доступен по адресу http://... Скрыть" + Switch
      const netHeaderRow = document.createElement("div");
      netHeaderRow.className = "mtm-row mtm-net-header-row";

      const netHeaderMain = document.createElement("div");
      netHeaderMain.className = "mtm-row-main";

      const netTitle = document.createElement("div");
      netTitle.className = "mtm-row-title";
      const netTitleText = document.createElement("span");
      netTitleText.textContent = t("Доступ по сети", "Network access");
      netTitle.appendChild(netTitleText);

      const netSubtitle = document.createElement("div");
      netSubtitle.className = "mtm-row-desc mtm-net-reachable";

      const netErrorLine = document.createElement("p");
      netErrorLine.className = "mtm-row-desc mtm-error-text";
      netErrorLine.hidden = true;

      netHeaderMain.appendChild(netTitle);
      netHeaderMain.appendChild(netSubtitle);
      netHeaderMain.appendChild(netErrorLine);

      const netHeaderActions = document.createElement("div");
      netHeaderActions.className = "mtm-row-actions";

      const netSwitch = createSwitchButton({
        checked: false,
        ariaLabel: t("Доступ по сети", "Network access"),
        onToggle: (nextEnabled) => {
          void handleToggleNetworkAccess(nextEnabled);
        }
      });
      netHeaderActions.appendChild(netSwitch.el);

      netHeaderRow.appendChild(netHeaderMain);
      netHeaderRow.appendChild(netHeaderActions);
      netCard.appendChild(netHeaderRow);

      // Expanded endpoints list container (This machine, Local network, Tailscale IP, NetBird IP/DNS, Tailscale HTTPS)
      const endpointsListEl = document.createElement("div");
      endpointsListEl.className = "mtm-net-endpoints";
      netCard.appendChild(endpointsListEl);

      // Direct connection credentials & port row
      const credsRow = document.createElement("div");
      credsRow.className = "mtm-row mtm-row-stack mtm-net-creds";
      credsRow.hidden = true;
      netCard.appendChild(credsRow);

      parent.appendChild(netSection);

      // =========================================================================
      // SECTION 2: "Мультишеф" (MultiShef) — Direct MultiTool-to-MultiTool
      // =========================================================================
      const msSection = document.createElement("div");
      msSection.className = "mtm-section";

      const msHeading = document.createElement("h3");
      msHeading.className = "mtm-section-heading";
      msHeading.textContent = t("Мультишеф", "MultiShef");
      msSection.appendChild(msHeading);

      const msCard = document.createElement("div");
      msCard.className = "mtm-card";
      msCard.setAttribute("data-slot", "field-group");
      msCard.setAttribute("data-variant", "outline");
      msSection.appendChild(msCard);

      // Master MultiShef toggle row
      const msHeaderRow = document.createElement("div");
      msHeaderRow.className = "mtm-row";

      const msHeaderMain = document.createElement("div");
      msHeaderMain.className = "mtm-row-main";

      const msTitle = document.createElement("div");
      msTitle.className = "mtm-row-title";
      const msTitleSpan = document.createElement("span");
      msTitleSpan.textContent = t("Мультишеф", "MultiShef");
      const msStateBadge = document.createElement("span");
      msStateBadge.className = "mtm-badge";
      msTitle.appendChild(msTitleSpan);
      msTitle.appendChild(msStateBadge);

      const msDesc = document.createElement("p");
      msDesc.className = "mtm-row-desc";
      msDesc.textContent = t(
        "Подключение напрямую к MultiTool на других компьютерах (по стратегиям Шефа, без сервера-посредника). Позволяет при начале нового чата выбрать локальный или удалённый MultiTool.",
        "Connect directly to MultiTool on other computers using Shef strategies (no relay server). Choose local or remote MultiTool when starting a new chat."
      );

      msHeaderMain.appendChild(msTitle);
      msHeaderMain.appendChild(msDesc);

      const msHeaderActions = document.createElement("div");
      msHeaderActions.className = "mtm-row-actions";

      const msSwitch = createSwitchButton({
        checked: false,
        ariaLabel: t("Мультишеф", "MultiShef"),
        onToggle: (nextEnabled) => {
          void handleToggleMultishef(nextEnabled);
        }
      });
      msHeaderActions.appendChild(msSwitch.el);

      msHeaderRow.appendChild(msHeaderMain);
      msHeaderRow.appendChild(msHeaderActions);
      msCard.appendChild(msHeaderRow);

      // Peers list + add form body (visible when MultiShef is enabled)
      const msBody = document.createElement("div");
      msBody.className = "mtm-ms-body";
      msBody.hidden = true;
      msCard.appendChild(msBody);

      parent.appendChild(msSection);

      function flashCopied(key) {
        copyFeedback = key;
        clearTimeout(copyTimer);
        renderNetworkSection();
        copyTimer = setTimeout(() => {
          copyFeedback = null;
          renderNetworkSection();
        }, 1500);
      }

      function renderEndpointRow(ep, { isDefault, tailscaleServe = false }) {
        const row = document.createElement("div");
        row.className = "mtm-net-endpoint-row";
        if (isDefault) row.classList.add("mtm-net-endpoint-default");

        const left = document.createElement("div");
        left.className = "mtm-net-endpoint-left";

        const label = document.createElement("span");
        label.className = "mtm-net-endpoint-label";
        label.textContent = ep.label;
        left.appendChild(label);

        if (ep.httpBaseUrl && ep.status === "available") {
          const urlBtn = document.createElement("button");
          urlBtn.type = "button";
          urlBtn.className = "mtm-net-endpoint-url";
          urlBtn.title = t("Нажмите, чтобы скопировать адрес", "Click to copy address");
          urlBtn.textContent = copyFeedback === ep.id ? t("Скопировано!", "Copied!") : ep.httpBaseUrl;
          urlBtn.addEventListener("click", async () => {
            if (await copyText(ep.httpBaseUrl)) flashCopied(ep.id);
          });
          left.appendChild(urlBtn);
        } else if (ep.httpBaseUrl) {
          const urlSpan = document.createElement("span");
          urlSpan.className = "mtm-net-endpoint-url mtm-net-endpoint-url-muted";
          urlSpan.textContent = ep.httpBaseUrl;
          left.appendChild(urlSpan);
        }

        if (ep.status === "setup-required") {
          const badge = document.createElement("span");
          badge.className = "mtm-badge";
          badge.textContent = t("Требуется настройка", "Setup required");
          left.appendChild(badge);
        }

        const right = document.createElement("div");
        right.className = "mtm-net-endpoint-actions";

        if (tailscaleServe && ep.status === "setup-required") {
          const setupBtn = document.createElement("button");
          setupBtn.type = "button";
          setupBtn.className = "mtm-btn mtm-btn-sm";
          setupBtn.disabled = busyTailscale;
          setupBtn.textContent = busyTailscale ? t("Настройка…", "Setting up…") : t("Настроить", "Setup");
          setupBtn.addEventListener("click", () => {
            void handleTailscaleServe(true);
          });
          right.appendChild(setupBtn);
        } else if (tailscaleServe && ep.status === "available") {
          const disableBtn = document.createElement("button");
          disableBtn.type = "button";
          disableBtn.className = "mtm-btn mtm-btn-sm mtm-btn-danger-outline";
          disableBtn.disabled = busyTailscale;
          disableBtn.textContent = busyTailscale ? t("Отключение…", "Disabling…") : t("Отключить", "Disable");
          disableBtn.addEventListener("click", () => {
            void handleTailscaleServe(false);
          });
          right.appendChild(disableBtn);
        }

        if (ep.status === "available") {
          if (isDefault) {
            const defPill = document.createElement("span");
            defPill.className = "mtm-net-default-pill";
            defPill.textContent = t("По умолчанию", "Default");
            right.appendChild(defPill);
          } else {
            const makeDefBtn = document.createElement("button");
            makeDefBtn.type = "button";
            makeDefBtn.className = "mtm-btn mtm-btn-sm";
            makeDefBtn.disabled = busyNetwork;
            makeDefBtn.textContent = t("Сделать по умолчанию", "Set as default");
            makeDefBtn.addEventListener("click", () => {
              void handleSetDefaultEndpoint(ep.id);
            });
            right.appendChild(makeDefBtn);
          }
        }

        row.appendChild(left);
        row.appendChild(right);
        return row;
      }

      function renderNetworkSection() {
        const na = state.networkAccess || {};
        const enabled = Boolean(na.enabled);
        const endpoints = Array.isArray(na.endpoints) ? na.endpoints : [];
        const defaultEp = na.defaultEndpoint || endpoints.find((e) => e.id === na.defaultEndpointId) || endpoints[0] || null;
        const availableEndpoints = endpoints.filter((e) => e.status === "available");

        netSwitch.setChecked(enabled);
        netSwitch.el.disabled = busyNetwork;

        // Subtitle line matching T3 Code screenshot
        netSubtitle.textContent = "";
        if (!enabled) {
          netSubtitle.textContent = t(
            "Ограничено этим компьютером. Прямые подключения из локальной сети, Tailscale и NetBird отключены.",
            "Limited to this machine. Direct LAN, Tailscale, and NetBird connections are disabled."
          );
        } else if (defaultEp?.httpBaseUrl) {
          const prefix = document.createElement("span");
          prefix.textContent = t("Доступен по адресу ", "Reachable at ");
          netSubtitle.appendChild(prefix);

          const toggleBtn = document.createElement("button");
          toggleBtn.type = "button";
          toggleBtn.className = "mtm-net-reachable-toggle";
          toggleBtn.setAttribute("aria-expanded", endpointsExpanded ? "true" : "false");

          const urlSpan = document.createElement("span");
          urlSpan.className = "mtm-net-reachable-url";
          urlSpan.textContent = defaultEp.httpBaseUrl;
          toggleBtn.appendChild(urlSpan);

          const extraCount = Math.max(availableEndpoints.length - 1, 0);
          const actionSpan = document.createElement("span");
          actionSpan.className = "mtm-net-reachable-action";
          actionSpan.textContent = endpointsExpanded
            ? t("Скрыть", "Hide")
            : extraCount > 0
              ? `+${extraCount}`
              : t("Показать", "Show");
          toggleBtn.appendChild(actionSpan);

          toggleBtn.addEventListener("click", () => {
            endpointsExpanded = !endpointsExpanded;
            renderNetworkSection();
          });
          netSubtitle.appendChild(toggleBtn);
        } else {
          netSubtitle.textContent = t("Открыт на всех интерфейсах.", "Exposed on all interfaces.");
        }

        const errMsg = localNetError || na.error;
        if (errMsg) {
          netErrorLine.hidden = false;
          netErrorLine.textContent = errMsg;
        } else {
          netErrorLine.hidden = true;
          netErrorLine.textContent = "";
        }

        // Expanded endpoint list rows
        endpointsListEl.textContent = "";
        if (enabled && endpointsExpanded) {
          endpointsListEl.hidden = false;

          const nonTsHttps = endpoints.filter((e) => e.kind !== "tailscale-https");
          const tsHttpsEp = endpoints.find((e) => e.kind === "tailscale-https") || null;

          for (const ep of nonTsHttps) {
            endpointsListEl.appendChild(
              renderEndpointRow(ep, {
                isDefault: ep.id === na.defaultEndpointId
              })
            );
          }

          // Tailscale HTTPS row (always visible when Network Access is ON, exact T3 Code UX)
          if (tsHttpsEp) {
            endpointsListEl.appendChild(
              renderEndpointRow(tsHttpsEp, {
                isDefault: tsHttpsEp.id === na.defaultEndpointId,
                tailscaleServe: true
              })
            );
          } else {
            const tsRow = document.createElement("div");
            tsRow.className = "mtm-net-endpoint-row mtm-net-endpoint-stack";
            const tsTitle = document.createElement("div");
            tsTitle.className = "mtm-net-endpoint-label";
            tsTitle.textContent = "Tailscale HTTPS";
            const tsDesc = document.createElement("p");
            tsDesc.className = "mtm-row-desc";
            tsDesc.textContent = na.tailscale?.running
              ? t(
                  "Включите MagicDNS в панели Tailscale, чтобы настроить доступ по HTTPS.",
                  "Enable MagicDNS in Tailscale to configure HTTPS access."
                )
              : t(
                  "Запустите Tailscale, чтобы настроить доступ по HTTPS через MagicDNS.",
                  "Start Tailscale to set up HTTPS access through MagicDNS."
                );
            tsRow.appendChild(tsTitle);
            tsRow.appendChild(tsDesc);
            endpointsListEl.appendChild(tsRow);
          }

          // NetBird status hint row when NetBird isn't already listed among endpoints
          const hasNetbirdEndpoint = endpoints.some((e) => e.kind === "netbird");
          if (!hasNetbirdEndpoint) {
            const nbRow = document.createElement("div");
            nbRow.className = "mtm-net-endpoint-row mtm-net-endpoint-stack";
            const nbTitle = document.createElement("div");
            nbTitle.className = "mtm-net-endpoint-label";
            nbTitle.textContent = "NetBird";
            const nbDesc = document.createElement("p");
            nbDesc.className = "mtm-row-desc";
            nbDesc.textContent = na.netbird?.installed
              ? t(
                  "Подключите NetBird, чтобы автоматически публиковать IP и DNS-адрес в сети NetBird.",
                  "Connect NetBird to advertise your NetBird IP and DNS address automatically."
                )
              : t(
                  "Установите и запустите NetBird, чтобы публиковать адрес в частной сети NetBird.",
                  "Start NetBird to advertise an address on your NetBird mesh network."
                );
            nbRow.appendChild(nbTitle);
            nbRow.appendChild(nbDesc);
            endpointsListEl.appendChild(nbRow);
          }
        } else {
          endpointsListEl.hidden = true;
        }

        // Credentials + Port + Copy direct link footer
        credsRow.textContent = "";
        if (enabled) {
          credsRow.hidden = false;

          const topLine = document.createElement("div");
          topLine.className = "mtm-net-creds-top";

          const credInfo = document.createElement("div");
          credInfo.className = "mtm-row-main";
          const credTitle = document.createElement("div");
          credTitle.className = "mtm-row-title";
          credTitle.textContent = t("Данные для прямого подключения", "Direct connection credentials");
          const credDesc = document.createElement("p");
          credDesc.className = "mtm-row-desc";
          credDesc.textContent = t(
            "Скопируйте ссылку подключения и вставьте её в «Мультишеф» на другом компьютере. Подключение идёт напрямую, без сервера-посредника.",
            "Copy the connection link and paste it into MultiShef on another computer. Connects directly without a relay server."
          );
          credInfo.appendChild(credTitle);
          credInfo.appendChild(credDesc);
          topLine.appendChild(credInfo);

          const portWrap = document.createElement("div");
          portWrap.className = "mtm-net-port-wrap";
          const portLabel = document.createElement("span");
          portLabel.className = "mtm-row-desc";
          portLabel.textContent = t("Порт:", "Port:");
          const portInput = document.createElement("input");
          portInput.type = "number";
          portInput.min = "1024";
          portInput.max = "65535";
          portInput.className = "mtm-input mtm-input-port";
          portInput.value = String(na.port || 4096);
          portInput.setAttribute("aria-label", t("Порт", "Port"));

          const applyPortBtn = document.createElement("button");
          applyPortBtn.type = "button";
          applyPortBtn.className = "mtm-btn mtm-btn-sm";
          applyPortBtn.textContent = t("Применить", "Apply");
          applyPortBtn.hidden = true;

          portInput.addEventListener("input", () => {
            const val = Number.parseInt(portInput.value, 10);
            applyPortBtn.hidden = !(Number.isInteger(val) && val >= 1024 && val <= 65535 && val !== na.port);
          });
          applyPortBtn.addEventListener("click", () => {
            const val = Number.parseInt(portInput.value, 10);
            if (Number.isInteger(val) && val >= 1024 && val <= 65535) {
              void handleChangePort(val);
            }
          });

          portWrap.appendChild(portLabel);
          portWrap.appendChild(portInput);
          portWrap.appendChild(applyPortBtn);
          topLine.appendChild(portWrap);
          credsRow.appendChild(topLine);

          // Token & action buttons bar
          const actionBar = document.createElement("div");
          actionBar.className = "mtm-action-bar";

          const tokenBox = document.createElement("code");
          tokenBox.className = "mtm-token-pill";
          tokenBox.textContent = tokenVisible
            ? na.accessToken || ""
            : "•".repeat(Math.min(18, (na.accessToken || "").length || 12));
          actionBar.appendChild(tokenBox);

          const copyLinkBtn = document.createElement("button");
          copyLinkBtn.type = "button";
          copyLinkBtn.className = "mtm-btn mtm-btn-sm mtm-btn-primary";
          copyLinkBtn.textContent =
            copyFeedback === "link"
              ? t("Ссылка скопирована", "Link copied")
              : t("Скопировать ссылку", "Copy link");
          copyLinkBtn.disabled = !na.pairingUri;
          copyLinkBtn.addEventListener("click", async () => {
            if (await copyText(na.pairingUri)) flashCopied("link");
          });
          actionBar.appendChild(copyLinkBtn);

          const copyTokenBtn = document.createElement("button");
          copyTokenBtn.type = "button";
          copyTokenBtn.className = "mtm-btn mtm-btn-sm";
          copyTokenBtn.textContent =
            copyFeedback === "token" ? t("Токен скопирован", "Token copied") : t("Токен", "Copy token");
          copyTokenBtn.addEventListener("click", async () => {
            if (await copyText(na.accessToken)) flashCopied("token");
          });
          actionBar.appendChild(copyTokenBtn);

          const toggleVisBtn = document.createElement("button");
          toggleVisBtn.type = "button";
          toggleVisBtn.className = "mtm-btn mtm-btn-sm";
          toggleVisBtn.textContent = tokenVisible ? t("Скрыть", "Hide") : t("Показать", "Reveal");
          toggleVisBtn.addEventListener("click", () => {
            tokenVisible = !tokenVisible;
            renderNetworkSection();
          });
          actionBar.appendChild(toggleVisBtn);

          const regenBtn = document.createElement("button");
          regenBtn.type = "button";
          regenBtn.className = "mtm-btn mtm-btn-sm";
          regenBtn.disabled = busyNetwork;
          regenBtn.textContent = t("Новый токен", "Regenerate");
          regenBtn.addEventListener("click", () => {
            void handleRegenerateToken();
          });
          actionBar.appendChild(regenBtn);

          const refreshBtn = document.createElement("button");
          refreshBtn.type = "button";
          refreshBtn.className = "mtm-btn mtm-btn-sm";
          refreshBtn.disabled = busyRefreshing;
          refreshBtn.textContent = busyRefreshing ? t("Обновление…", "Refreshing…") : t("Обновить адреса", "Refresh");
          refreshBtn.addEventListener("click", () => {
            void handleRefreshEndpoints();
          });
          actionBar.appendChild(refreshBtn);

          credsRow.appendChild(actionBar);
        } else {
          credsRow.hidden = true;
        }
      }

      function renderMultishefSection() {
        const ms = state.multishef || {};
        const enabled = Boolean(ms.enabled);
        const peers = Array.isArray(ms.peers) ? ms.peers : [];

        msSwitch.setChecked(enabled);
        msStateBadge.textContent = enabled ? t("Включено", "Enabled") : t("Выключено", "Disabled");
        msStateBadge.className = enabled ? "mtm-badge mtm-badge-ok" : "mtm-badge";

        msBody.hidden = !enabled;
        msBody.textContent = "";
        if (!enabled) return;

        // Toolbar row for peers
        const barRow = document.createElement("div");
        barRow.className = "mtm-row mtm-divider mtm-ms-toolbar";

        const barLabel = document.createElement("div");
        barLabel.className = "mtm-row-main";
        const barTitle = document.createElement("div");
        barTitle.className = "mtm-row-title";
        barTitle.textContent = t(
          `Подключённые компьютеры (${peers.length})`,
          `Connected computers (${peers.length})`
        );
        const barSub = document.createElement("p");
        barSub.className = "mtm-row-desc";
        barSub.textContent = t(
          "Добавьте адрес другого MultiTool (LAN, Tailscale или NetBird) — он появится в выборе цели при создании нового чата.",
          "Add another MultiTool address (LAN, Tailscale, or NetBird) — it will appear in the New Chat target picker."
        );
        barLabel.appendChild(barTitle);
        barLabel.appendChild(barSub);

        const barActions = document.createElement("div");
        barActions.className = "mtm-row-actions";

        if (peers.length > 0) {
          const checkAllBtn = document.createElement("button");
          checkAllBtn.type = "button";
          checkAllBtn.className = "mtm-btn mtm-btn-sm";
          checkAllBtn.disabled = probingAll;
          checkAllBtn.textContent = probingAll ? t("Проверка…", "Checking…") : t("Проверить все", "Check all");
          checkAllBtn.addEventListener("click", () => {
            void handleProbeAllPeers();
          });
          barActions.appendChild(checkAllBtn);
        }

        const addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "mtm-btn mtm-btn-sm mtm-btn-primary";
        addBtn.textContent = showAddPeerForm ? t("Скрыть форму", "Close") : t("Добавить компьютер", "Add computer");
        addBtn.addEventListener("click", () => {
          showAddPeerForm = !showAddPeerForm;
          addError = null;
          renderMultishefSection();
        });
        barActions.appendChild(addBtn);

        barRow.appendChild(barLabel);
        barRow.appendChild(barActions);
        msBody.appendChild(barRow);

        // Inline Add Peer Form
        if (showAddPeerForm) {
          const formWrap = document.createElement("form");
          formWrap.className = "mtm-ms-form";

          const urlGroup = document.createElement("div");
          urlGroup.className = "mtm-field";
          const urlLabel = document.createElement("label");
          urlLabel.className = "mtm-field-label";
          urlLabel.textContent = t("Адрес или ссылка подключения", "Address or connection link");
          const urlInput = document.createElement("input");
          urlInput.type = "text";
          urlInput.className = "mtm-input";
          urlInput.placeholder = "http://192.168.1.50:4096  /  http://100.x.y.z:4096/?token=...";
          urlInput.autocomplete = "off";
          urlInput.spellcheck = false;
          urlGroup.appendChild(urlLabel);
          urlGroup.appendChild(urlInput);

          const twoCol = document.createElement("div");
          twoCol.className = "mtm-field-grid";

          const tokenGroup = document.createElement("div");
          tokenGroup.className = "mtm-field";
          const tokenLabel = document.createElement("label");
          tokenLabel.className = "mtm-field-label";
          tokenLabel.textContent = t("Токен доступа", "Access token");
          const tokenInput = document.createElement("input");
          tokenInput.type = "password";
          tokenInput.className = "mtm-input";
          tokenInput.placeholder = t("Из настроек удалённого MultiTool", "From remote MultiTool settings");
          tokenInput.autocomplete = "off";
          tokenGroup.appendChild(tokenLabel);
          tokenGroup.appendChild(tokenInput);

          const nameGroup = document.createElement("div");
          nameGroup.className = "mtm-field";
          const nameLabel = document.createElement("label");
          nameLabel.className = "mtm-field-label";
          nameLabel.textContent = t("Название (необязательно)", "Name (optional)");
          const nameInput = document.createElement("input");
          nameInput.type = "text";
          nameInput.className = "mtm-input";
          nameInput.placeholder = t("Определится автоматически", "Auto-detected on connect");
          nameGroup.appendChild(nameLabel);
          nameGroup.appendChild(nameInput);

          twoCol.appendChild(tokenGroup);
          twoCol.appendChild(nameGroup);

          // Auto-extract token if full link with ?token=... is pasted
          urlInput.addEventListener("input", () => {
            const parsed = parseUrlTokenPreview(urlInput.value);
            if (parsed && !tokenInput.value.trim()) {
              urlInput.value = parsed.url;
              tokenInput.value = parsed.token;
            }
          });

          const formErr = document.createElement("p");
          formErr.className = "mtm-row-desc mtm-error-text";
          formErr.hidden = !addError;
          formErr.textContent = addError || "";

          const formActions = document.createElement("div");
          formActions.className = "mtm-action-bar";

          const submitBtn = document.createElement("button");
          submitBtn.type = "submit";
          submitBtn.className = "mtm-btn mtm-btn-sm mtm-btn-primary";
          submitBtn.disabled = addBusy;
          submitBtn.textContent = addBusy
            ? t("Подключение…", "Connecting…")
            : t("Проверить и добавить", "Test & add");

          const saveWithoutCheckBtn = document.createElement("button");
          saveWithoutCheckBtn.type = "button";
          saveWithoutCheckBtn.className = "mtm-btn mtm-btn-sm";
          saveWithoutCheckBtn.disabled = addBusy;
          saveWithoutCheckBtn.textContent = t("Сохранить без проверки", "Save offline");
          saveWithoutCheckBtn.addEventListener("click", () => {
            void submitPeer({
              url: urlInput.value,
              token: tokenInput.value,
              name: nameInput.value,
              skipProbe: true
            });
          });

          const cancelBtn = document.createElement("button");
          cancelBtn.type = "button";
          cancelBtn.className = "mtm-btn mtm-btn-sm";
          cancelBtn.disabled = addBusy;
          cancelBtn.textContent = t("Отмена", "Cancel");
          cancelBtn.addEventListener("click", () => {
            showAddPeerForm = false;
            addError = null;
            renderMultishefSection();
          });

          formActions.appendChild(submitBtn);
          formActions.appendChild(saveWithoutCheckBtn);
          formActions.appendChild(cancelBtn);

          formWrap.appendChild(urlGroup);
          formWrap.appendChild(twoCol);
          formWrap.appendChild(formErr);
          formWrap.appendChild(formActions);

          formWrap.addEventListener("submit", (ev) => {
            ev.preventDefault();
            void submitPeer({
              url: urlInput.value,
              token: tokenInput.value,
              name: nameInput.value,
              skipProbe: false
            });
          });

          msBody.appendChild(formWrap);
          requestAnimationFrame(() => urlInput.focus());
        }

        // Saved peers list
        if (peers.length === 0) {
          const emptyRow = document.createElement("div");
          emptyRow.className = "mtm-row mtm-divider";
          const emptyText = document.createElement("p");
          emptyText.className = "mtm-row-desc";
          emptyText.textContent = t(
            "Удалённые компьютеры ещё не добавлены. Включите «Доступ по сети» на другом компьютере и добавьте его адрес сюда.",
            "No remote computers added yet. Turn on Network access on another computer and add its address here."
          );
          emptyRow.appendChild(emptyText);
          msBody.appendChild(emptyRow);
          return;
        }

        for (const peer of peers) {
          const row = document.createElement("div");
          row.className = "mtm-row mtm-divider mtm-ms-peer-row";

          const live = peer.live || {};
          const statusClass =
            live.status === "online"
              ? "mtm-dot-online"
              : live.status === "unauthorized"
                ? "mtm-dot-warn"
                : live.status === "offline"
                  ? "mtm-dot-offline"
                  : "mtm-dot-unknown";

          const main = document.createElement("div");
          main.className = "mtm-row-main";

          const titleLine = document.createElement("div");
          titleLine.className = "mtm-row-title";

          const dot = document.createElement("span");
          dot.className = `mtm-status-dot ${statusClass}`;
          titleLine.appendChild(dot);

          const nameSpan = document.createElement("span");
          nameSpan.textContent = peer.name;
          titleLine.appendChild(nameSpan);

          const kindBadge = document.createElement("span");
          kindBadge.className = "mtm-badge";
          kindBadge.textContent = networkKindLabel(peer.networkKind, lang);
          titleLine.appendChild(kindBadge);

          if (live.status === "online" && typeof live.latencyMs === "number") {
            const lat = document.createElement("span");
            lat.className = "mtm-pill";
            lat.textContent = `${live.latencyMs} ms`;
            titleLine.appendChild(lat);
          }

          if (live.appVersion) {
            const ver = document.createElement("span");
            ver.className = "mtm-pill";
            ver.textContent = `v${live.appVersion}`;
            titleLine.appendChild(ver);
          }

          const descLine = document.createElement("p");
          descLine.className = "mtm-row-desc mtm-meta-path";
          descLine.textContent = peer.url + (live.status === "offline" && live.error ? ` · ${live.error}` : live.status === "unauthorized" ? ` · ${t("Неверный токен", "Invalid token")}` : "");

          main.appendChild(titleLine);
          main.appendChild(descLine);

          const actions = document.createElement("div");
          actions.className = "mtm-row-actions";

          const testBtn = document.createElement("button");
          testBtn.type = "button";
          testBtn.className = "mtm-btn mtm-btn-sm";
          testBtn.disabled = probingPeerId === peer.id;
          testBtn.textContent = probingPeerId === peer.id ? t("…", "…") : t("Проверить", "Test");
          testBtn.addEventListener("click", () => {
            void handleProbeOnePeer(peer);
          });
          actions.appendChild(testBtn);

          const removeBtn = document.createElement("button");
          removeBtn.type = "button";
          removeBtn.className = "mtm-btn mtm-btn-sm mtm-btn-danger-outline";
          removeBtn.textContent = t("Удалить", "Remove");
          removeBtn.addEventListener("click", () => {
            void handleRemovePeer(peer.id);
          });
          actions.appendChild(removeBtn);

          row.appendChild(main);
          row.appendChild(actions);
          msBody.appendChild(row);
        }
      }

      function renderAll() {
        renderNetworkSection();
        renderMultishefSection();
      }

      async function handleToggleNetworkAccess(nextEnabled) {
        if (!api?.setNetworkAccess || busyNetwork) return;
        busyNetwork = true;
        localNetError = null;
        renderNetworkSection();
        try {
          const next = await api.setNetworkAccess({ enabled: nextEnabled });
          if (next) state = next;
          if (nextEnabled) endpointsExpanded = true;
        } catch (err) {
          localNetError = err?.message || String(err);
        } finally {
          busyNetwork = false;
          renderAll();
        }
      }

      async function handleSetDefaultEndpoint(endpointId) {
        if (!api?.setNetworkAccess || busyNetwork) return;
        busyNetwork = true;
        localNetError = null;
        renderNetworkSection();
        try {
          const next = await api.setNetworkAccess({ defaultEndpointId: endpointId });
          if (next) state = next;
        } catch (err) {
          localNetError = err?.message || String(err);
        } finally {
          busyNetwork = false;
          renderAll();
        }
      }

      async function handleChangePort(port) {
        if (!api?.setNetworkAccess || busyNetwork) return;
        busyNetwork = true;
        localNetError = null;
        renderNetworkSection();
        try {
          const next = await api.setNetworkAccess({ port });
          if (next) state = next;
        } catch (err) {
          localNetError = err?.message || String(err);
        } finally {
          busyNetwork = false;
          renderAll();
        }
      }

      async function handleRegenerateToken() {
        if (!api?.regenerateSharingToken || busyNetwork) return;
        busyNetwork = true;
        renderNetworkSection();
        try {
          const next = await api.regenerateSharingToken();
          if (next) state = next;
        } finally {
          busyNetwork = false;
          renderAll();
        }
      }

      async function handleRefreshEndpoints() {
        if (!api?.refreshSharingEndpoints || busyRefreshing) return;
        busyRefreshing = true;
        localNetError = null;
        renderNetworkSection();
        try {
          const next = await api.refreshSharingEndpoints();
          if (next) state = next;
        } catch (err) {
          localNetError = err?.message || String(err);
        } finally {
          busyRefreshing = false;
          renderAll();
        }
      }

      async function handleTailscaleServe(enabled) {
        if (!api?.setTailscaleServe || busyTailscale) return;
        busyTailscale = true;
        localNetError = null;
        renderNetworkSection();
        try {
          const next = await api.setTailscaleServe({ enabled });
          if (next) state = next;
        } catch (err) {
          localNetError = err?.message || String(err);
        } finally {
          busyTailscale = false;
          renderAll();
        }
      }

      async function handleToggleMultishef(nextEnabled) {
        if (!api?.setMultishef) return;
        const next = await api.setMultishef({ enabled: nextEnabled });
        if (next) state = next;
        renderAll();
        if (nextEnabled && state.multishef?.peers?.length > 0) {
          void handleProbeAllPeers();
        }
      }

      async function submitPeer({ url, token, name, skipProbe }) {
        if (!api?.addSharingPeer || addBusy) return;
        addBusy = true;
        addError = null;
        renderMultishefSection();
        try {
          const res = await api.addSharingPeer({ url, token, name, skipProbe });
          if (res?.state) state = res.state;
          showAddPeerForm = false;
          addError = null;
        } catch (err) {
          addError = (err?.message || String(err)).replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, "");
        } finally {
          addBusy = false;
          renderAll();
        }
      }

      async function handleProbeOnePeer(peer) {
        if (!api?.probeSharingPeer || probingPeerId) return;
        probingPeerId = peer.id;
        renderMultishefSection();
        try {
          await api.probeSharingPeer({ peerId: peer.id, url: peer.url, token: peer.token });
        } finally {
          probingPeerId = null;
          renderMultishefSection();
        }
      }

      async function handleProbeAllPeers() {
        if (!api?.probeAllSharingPeers || probingAll) return;
        probingAll = true;
        renderMultishefSection();
        try {
          const next = await api.probeAllSharingPeers();
          if (next) state = next;
        } finally {
          probingAll = false;
          renderAll();
        }
      }

      async function handleRemovePeer(peerId) {
        if (!api?.removeSharingPeer) return;
        const next = await api.removeSharingPeer(peerId);
        if (next) state = next;
        renderAll();
      }

      renderAll();

      const unsubs = [];
      if (api) {
        api.getSharingState?.()
          .then((st) => {
            if (st) state = st;
            renderAll();
            if (state.multishef?.enabled && state.multishef?.peers?.length > 0) {
              void handleProbeAllPeers();
            }
          })
          .catch((err) => console.warn("[MultiToolMod] Failed to load sharing state:", err));

        if (api.onSharingState) {
          unsubs.push(
            api.onSharingState((next) => {
              if (next) state = next;
              renderAll();
            })
          );
        }
      }

      return () => {
        clearTimeout(copyTimer);
        for (const fn of unsubs) fn();
      };
    }
  };
}
