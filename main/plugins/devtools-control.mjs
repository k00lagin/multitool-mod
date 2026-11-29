import { app, BrowserWindow } from "electron";

function isCtrlShiftI(input) {
  if (!input || input.type !== "keyDown") return false;
  if (!input.control || !input.shift || input.alt || input.meta) return false;
  if (input.code === "KeyI") return true;
  return typeof input.key === "string" && input.key.toLowerCase() === "i";
}

function isInteractiveWindow(win) {
  if (!win || win.isDestroyed()) return false;
  try {
    if (win.webContents && typeof win.webContents.isOffscreen === "function" && win.webContents.isOffscreen()) {
      return false;
    }
  } catch {
  }
  return true;
}

export function createDevtoolsControlPlugin() {
  return {
    id: "devtools-control",
    name: "DevTools Shortcut",
    version: "0.1.0",
    description: "Controls toggling Electron DevTools via Ctrl+Shift+I.",

    setup({ config }) {
      const wiredWebContents = new WeakSet();

      function isShortcutEnabled() {
        return config.get().devtools?.ctrlShiftI === true;
      }

      function wireWindow(win) {
        if (!isInteractiveWindow(win)) return;
        const wc = win.webContents;
        if (!wc || wiredWebContents.has(wc)) return;
        wiredWebContents.add(wc);

        let handlingCtrlShiftI = false;
        let handledByMod = false;

        const originalToggleDevTools =
          typeof wc.toggleDevTools === "function" ? wc.toggleDevTools.bind(wc) : null;

        if (originalToggleDevTools) {
          wc.toggleDevTools = function guardedToggleDevTools(...args) {
            // Suppress stock Ctrl+Shift+I toggle when disabled or already toggled by this plugin
            if (handlingCtrlShiftI && (!isShortcutEnabled() || handledByMod)) {
              return;
            }
            return originalToggleDevTools(...args);
          };
        }

        wc.on("before-input-event", (event, input) => {
          if (!isCtrlShiftI(input)) return;

          handlingCtrlShiftI = true;
          handledByMod = false;
          queueMicrotask(() => {
            handlingCtrlShiftI = false;
            handledByMod = false;
          });

          if (!isShortcutEnabled()) {
            return;
          }

          event.preventDefault();
          if (input.isAutoRepeat) {
            handledByMod = true;
            return;
          }

          handledByMod = true;
          if (originalToggleDevTools) {
            originalToggleDevTools();
          } else if (typeof wc.openDevTools === "function") {
            wc.openDevTools();
          }
        });
      }

      app.on("browser-window-created", (_event, win) => {
        wireWindow(win);
      });

      for (const win of BrowserWindow.getAllWindows()) {
        wireWindow(win);
      }
    }
  };
}
