/**
 * "Header wordmark" appearance mode:
 * - Replaces the plain "MultiTool" text in the desktop window titlebar with
 *   MultiTool's stylized SVG wordmark ("МУЛЬТИТУЛ" / "MULTITOOL" from index.html).
 * - Replaces the titlebar icon tile with the live sidebar toggle button, keeping
 *   all SolidJS reactivity, hover peek, and native keybind tooltip intact.
 */

const WORDMARK_RU_SVG = `<svg class="mtm-wordmark-svg" data-mtm-wordmark-lang="ru" viewBox="0 0 1052 70" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><g fill="currentColor" fill-rule="evenodd"><path d="M1051.96 0H1007.4C996.331 0 986.164 6.09201 980.944 15.8498L952 69.9596H988.422L1012.21 14.9821C1012.64 13.9857 1014.13 14.2937 1014.12 15.3793L1014.12 57.754C1014.12 61.4429 1014.07 66.2897 1014.12 69.9646L1046.13 69.9732C1050.09 69.9727 1048.02 70.0277 1051.97 69.9596L1051.97 25.3301C1051.97 16.9398 1052.04 8.37551 1051.96 0Z"/><path d="M384.962 0H340.397C329.331 0 319.164 6.09201 313.944 15.8498L285 69.9596H321.422L345.207 14.9821C345.638 13.9857 347.125 14.2937 347.125 15.3793L347.119 57.754C347.119 61.4429 347.072 66.2897 347.124 69.9646L379.128 69.9732C383.094 69.9727 381.018 70.0277 384.974 69.9596L384.972 25.3301C384.972 18.9398 385.041 8.37551 384.962 0Z"/><path d="M623.509 69.4761C628.963 70.2884 648.835 69.9136 655.266 69.9139L719.995 69.8948L720 1.33656e-06H681.95V42.9244V59.9339L667.478 59.9683C639.613 59.9206 640.036 51.9905 640.059 27.4161L640.116 1.33656e-06H602.061L602.014 28.2883C601.976 46.4167 601.074 64.6585 623.509 69.4761Z"/><path d="M834.199 0.00560465L870.605 0C870.564 38.1273 870.169 37.0438 908.595 36.755C910.724 36.7389 913.126 36.7517 915.286 36.7488L915.291 0H951.846L951.914 29.6516C951.928 34.9291 952.187 40.7285 951.733 45.9399C949.867 67.3584 929.12 69.7055 912.871 70H839.647V60.2669L873.928 60.3044C887.262 60.3111 909.739 63.2799 914.256 46.4819L863.641 46.5052C830.159 46.4458 834.077 27.2048 834.199 0.00560465Z"/><path d="M167.199 0.00560465L203.605 0C203.564 38.1273 203.169 37.0438 241.595 36.755C243.724 36.7389 246.126 36.7517 248.286 36.7488L248.291 0H284.846L284.914 29.6516C284.928 34.9291 285.187 40.7285 284.733 45.9399C282.867 67.3584 262.12 69.7055 245.871 70H172.647V60.2669L206.928 60.3044C220.262 60.3111 242.739 63.2799 247.256 46.4819L196.641 46.5052C163.159 46.4458 167.077 27.2048 167.199 0.00560465Z"/><path d="M727 0.238319C765.931 -0.29173 787.975 0.228415 827 0.224624V10.1755H795.068V25.2212V69.9882L757.409 70V10.1755H727V0.238319Z"/><path d="M495 0.238319C533.931 -0.29173 555.975 0.228415 595 0.224624V10.1755H563.068V25.2212V69.9882L525.409 70V10.1755H495V0.238319Z"/><path d="M434.5 21.46H456.5C469.135 21.46 480.145 21.6895 482.375 21.9961C484.505 22.2924 488.05 23.0179 490.25 23.6055C492.45 24.1879 495.6 25.2765 497.25 26.0225C498.9 26.7633 501.455 28.5163 502.93 29.9111C504.405 31.306 506.12 33.4821 506.735 34.7441C507.355 36.0113 508.15 38.3114 508.5 39.8545C508.905 41.6275 509.045 44.4531 508.88 47.5186C508.715 50.6148 508.245 53.3892 507.585 55.1826C507.015 56.7307 505.58 59.1271 504.4 60.5117C503.215 61.9014 501.235 63.6843 500 64.4814C498.76 65.2785 496.4 66.3769 494.75 66.9287C493.1 67.4805 489.835 68.319 487.5 68.7891C483.765 69.5402 478.01 69.6679 397 70V0H434.5V21.46ZM434.496 60.292C445.541 60.2869 450.771 60.0515 453.246 59.7705C455.721 59.4895 459.206 58.8207 460.996 58.2842C462.786 57.7477 465.261 56.5368 466.496 55.5967C467.731 54.6565 469.141 53.0824 469.626 52.1064C470.111 51.1306 470.646 49.0667 470.816 47.5186C471.021 45.6485 470.866 43.7675 470.356 41.8975C469.751 39.6954 469.056 38.5866 467.141 36.7881C465.391 35.138 463.726 34.1621 461.227 33.3242C459.312 32.6855 456.396 31.9398 454.746 31.6689C453.096 31.3981 447.866 31.1729 443.121 31.1729L434.496 31.168V60.292Z"/><path d="M79.9619 0C80.0404 8.37614 79.9727 16.941 79.9727 25.332V36.3623L90.9443 15.8506C96.1638 6.09232 106.332 0 117.398 0H159.962C160.04 8.37614 159.973 16.941 159.973 25.332L159.974 69.9658C156.018 70.0339 158.094 69.979 154.128 69.9795L122.124 69.9707C122.073 66.2956 122.119 61.448 122.119 57.7588L122.125 15.3809C122.125 14.2952 120.638 13.987 120.207 14.9834L96.4229 69.9658H79.9736L77.9492 69.9961C76.6784 70.0094 77.1025 69.9792 74.1279 69.9795L62.124 69.9707C62.124 69.9692 62.124 69.9674 62.124 69.9658H62L62.1211 69.7383C62.0747 66.093 62.1191 61.3709 62.1191 57.7588L62.125 15.3809C62.1251 14.2952 60.6381 13.987 60.207 14.9834L36.4229 69.9658H0L28.9443 15.8506C34.1638 6.09232 44.332 0 55.3984 0H79.9619Z"/></g></svg>`;

const WORDMARK_EN_SVG = `<svg class="mtm-wordmark-svg" data-mtm-wordmark-lang="en" viewBox="113 0 859 74" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><g fill="currentColor" fill-rule="evenodd"><path d="M0 72V2H37L59 41L81 2H118V72H81V23L66 53H52L37 23V72H0Z" transform="translate(113)"/><path d="M138 20H173V52C173 60 177 63 185 63C193 63 197 60 197 52V20H232V53C232 67 217 74 185 74C153 74 138 67 138 53V20Z" transform="translate(113)"/><path d="M252 2H287V72H252Z" transform="translate(113)"/><path d="M307 5H342V20H367V32H342V52C342 60 346 63 355 63H367V72H344C319 72 307 65 307 50V32H295V20H307Z" transform="translate(113)"/><path d="M387 20H422V72H387ZM387 2H422V14H387Z" transform="translate(113)"/><path d="M442 2H542V15H510V72H474V15H442Z" transform="translate(113)"/><path d="M562 19H616C641 19 653 28 653 46C653 64 641 73 616 73H562C537 73 525 64 525 46C525 28 537 19 562 19ZM579 31C566 31 561 35 561 46C561 57 566 61 579 61H599C612 61 617 57 617 46C617 35 612 31 599 31Z" transform="translate(121)"/><path d="M673 19H727C752 19 764 28 764 46C764 64 752 73 727 73H673C648 73 636 64 636 46C636 28 648 19 673 19ZM690 31C677 31 672 35 672 46C672 57 677 61 690 61H710C723 61 728 57 728 46C728 35 723 31 710 31Z" transform="translate(153)"/><path d="M784 2H819V72H784Z" transform="translate(153)"/></g></svg>`;

export function initHeaderWordmark() {
  if (window.__multitoolModHeaderWordmarkInit) return;
  window.__multitoolModHeaderWordmarkInit = true;

  const api = window.multitoolMod;
  let enabled = true;
  let scheduled = false;

  let movedToggleWrap = null;
  let originalToggleParent = null;
  let originalToggleAnchor = null;
  let wordmarkEl = null;
  let wordmarkLang = null;

  function getLang() {
    return document.documentElement.lang === "en" ? "en" : "ru";
  }

  function findTitlebarElements() {
    const strip = document.querySelector('[data-component="window-strip"]');
    if (!strip) return null;

    const inner = strip.firstElementChild;
    const brandBlock = inner?.firstElementChild;
    if (!brandBlock) return null;

    // Locate original icon tile span and text span (ignoring our injected nodes)
    let iconTile = brandBlock.querySelector('[data-mtm-brand-icon="true"]');
    let brandText = brandBlock.querySelector('[data-mtm-brand-text="true"]');
    if (!iconTile || !brandText) {
      for (const child of brandBlock.children) {
        if (!(child instanceof HTMLSpanElement)) continue;
        if (child.classList.contains("mtm-wordmark")) continue;
        if (!iconTile && child.querySelector("svg")) {
          iconTile = child;
        } else if (!brandText && !child.querySelector("svg")) {
          brandText = child;
        }
      }
    }

    const controls = strip.querySelector('[data-component="window-controls"]');
    return { strip, brandBlock, iconTile, brandText, controls };
  }

  function ensureWordmark(brandBlock, brandText) {
    const lang = getLang();
    if (!wordmarkEl || !wordmarkEl.isConnected || wordmarkEl.parentElement !== brandBlock || wordmarkLang !== lang) {
      if (wordmarkEl && wordmarkEl.isConnected) {
        wordmarkEl.remove();
      }
      wordmarkEl = document.createElement("span");
      wordmarkEl.className = "mtm-wordmark";
      wordmarkEl.setAttribute("aria-hidden", "true");
      wordmarkEl.innerHTML = lang === "en" ? WORDMARK_EN_SVG : WORDMARK_RU_SVG;
      wordmarkLang = lang;
      if (brandText && brandText.parentElement === brandBlock) {
        brandText.after(wordmarkEl);
      } else {
        brandBlock.appendChild(wordmarkEl);
      }
    }
  }

  function restoreAll() {
    if (movedToggleWrap && originalToggleParent && originalToggleParent.isConnected) {
      if (movedToggleWrap.parentElement !== originalToggleParent) {
        if (originalToggleAnchor && originalToggleAnchor.parentElement === originalToggleParent) {
          originalToggleParent.insertBefore(movedToggleWrap, originalToggleAnchor);
        } else {
          originalToggleParent.insertBefore(movedToggleWrap, originalToggleParent.firstChild);
        }
      }
      movedToggleWrap.removeAttribute("data-mtm-moved-sidebar-toggle");
    }
    movedToggleWrap = null;
    originalToggleParent = null;
    originalToggleAnchor = null;

    if (wordmarkEl) {
      wordmarkEl.remove();
      wordmarkEl = null;
      wordmarkLang = null;
    }

    for (const el of document.querySelectorAll('[data-mtm-brand-block="true"]')) {
      el.setAttribute("aria-hidden", "true");
      el.removeAttribute("data-mtm-brand-block");
    }
    for (const el of document.querySelectorAll('[data-mtm-brand-icon="true"]')) {
      el.removeAttribute("data-mtm-brand-icon");
    }
    for (const el of document.querySelectorAll('[data-mtm-brand-text="true"]')) {
      el.removeAttribute("data-mtm-brand-text");
    }
  }

  function moveSidebarToggle(brandBlock, controls) {
    if (!controls) return;

    // Already moved and still valid
    if (
      movedToggleWrap &&
      movedToggleWrap.parentElement === brandBlock &&
      originalToggleParent &&
      originalToggleParent.isConnected
    ) {
      return;
    }

    // Clean up orphaned reference if controls re-mounted
    if (movedToggleWrap && (!originalToggleParent || !originalToggleParent.isConnected)) {
      movedToggleWrap.remove();
      movedToggleWrap = null;
      originalToggleParent = null;
      originalToggleAnchor = null;
    }

    const toggleBtn = controls.querySelector('button[data-telemetry-action="navigation.sidebar.toggle"]');
    if (!toggleBtn) return;

    const controlsRow = toggleBtn.closest("[data-titlebar-no-drag]");
    const toggleWrap =
      controlsRow && toggleBtn.parentElement && toggleBtn.parentElement.parentElement === controlsRow
        ? toggleBtn.parentElement
        : toggleBtn;

    if (!controlsRow || !toggleWrap || toggleWrap === controlsRow) return;

    originalToggleParent = controlsRow;
    originalToggleAnchor = toggleWrap.nextSibling;
    movedToggleWrap = toggleWrap;
    toggleWrap.setAttribute("data-mtm-moved-sidebar-toggle", "true");
    brandBlock.insertBefore(toggleWrap, brandBlock.firstChild);
  }

  function syncDom() {
    scheduled = false;

    if (!enabled) {
      document.documentElement.removeAttribute("data-mtm-header-wordmark");
      restoreAll();
      return;
    }

    document.documentElement.setAttribute("data-mtm-header-wordmark", "true");

    const found = findTitlebarElements();
    if (!found) return;

    const { brandBlock, iconTile, brandText, controls } = found;
    brandBlock.setAttribute("data-mtm-brand-block", "true");
    brandBlock.removeAttribute("aria-hidden");
    if (iconTile) iconTile.setAttribute("data-mtm-brand-icon", "true");
    if (brandText) brandText.setAttribute("data-mtm-brand-text", "true");

    ensureWordmark(brandBlock, brandText);
    moveSidebarToggle(brandBlock, controls);
  }

  function scheduleSync() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(syncDom);
  }

  function setEnabled(next) {
    const val = next !== false;
    if (enabled === val) {
      scheduleSync();
      return;
    }
    enabled = val;
    syncDom();
  }

  syncDom();

  const observer = new MutationObserver(() => scheduleSync());
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["lang"]
  });

  if (api) {
    api.getConfig?.()
      .then((cfg) => {
        setEnabled(cfg?.appearance?.headerWordmark !== false);
      })
      .catch(() => {
      });

    api.onConfigChanged?.((next) => {
      setEnabled(next?.appearance?.headerWordmark !== false);
    });
  }
}
