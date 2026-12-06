import { BrowserWindow, ipcMain } from "electron";

export function installIpcHooks() {
  const onInterceptors = new Map();
  const handleInterceptors = new Map();
  const handleObservers = new Map();
  const handleTransformers = new Map();

  const originalOn = ipcMain.on.bind(ipcMain);
  const originalHandle = ipcMain.handle.bind(ipcMain);

  function interceptOn(channel, fn) {
    const list = onInterceptors.get(channel) || [];
    list.push(fn);
    onInterceptors.set(channel, list);
  }

  function interceptHandle(channel, fn) {
    const list = handleInterceptors.get(channel) || [];
    list.push(fn);
    handleInterceptors.set(channel, list);
  }

  function observeHandle(channel, fn) {
    const list = handleObservers.get(channel) || [];
    list.push(fn);
    handleObservers.set(channel, list);
  }

  function transformHandle(channel, fn) {
    const list = handleTransformers.get(channel) || [];
    list.push(fn);
    handleTransformers.set(channel, list);
  }

  ipcMain.on = function patchedIpcOn(channel, listener) {
    return originalOn(channel, (event, ...args) => {
      const chain = onInterceptors.get(channel);
      if (chain && chain.length > 0) {
        for (const interceptor of chain) {
          try {
            const verdict = interceptor(event, ...args);
            if (verdict && verdict.block === true) {
              return;
            }
          } catch (err) {
            console.error(`[MultiToolMod] ipcMain.on interceptor error on "${channel}":`, err);
          }
        }
      }
      return listener(event, ...args);
    });
  };

  ipcMain.handle = function patchedIpcHandle(channel, listener) {
    return originalHandle(channel, async (event, ...args) => {
      const chain = handleInterceptors.get(channel);
      if (chain && chain.length > 0) {
        for (const interceptor of chain) {
          try {
            const verdict = await interceptor(event, ...args);
            if (verdict && verdict.block === true) {
              return verdict.value;
            }
          } catch (err) {
            console.error(`[MultiToolMod] ipcMain.handle interceptor error on "${channel}":`, err);
          }
        }
      }
      let result = await listener(event, ...args);
      const observers = handleObservers.get(channel);
      if (observers && observers.length > 0) {
        for (const observer of observers) {
          try {
            observer(result, event, ...args);
          } catch (err) {
            console.error(`[MultiToolMod] ipcMain.handle observer error on "${channel}":`, err);
          }
        }
      }
      const transformers = handleTransformers.get(channel);
      if (transformers && transformers.length > 0) {
        for (const transformer of transformers) {
          try {
            const next = await transformer(result, event, ...args);
            if (next !== undefined) result = next;
          } catch (err) {
            console.error(`[MultiToolMod] ipcMain.handle transformer error on "${channel}":`, err);
          }
        }
      }
      return result;
    });
  };

  function handleMod(channel, listener) {
    return originalHandle(channel, listener);
  }

  function broadcast(channel, payload) {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        try {
          win.webContents.send(channel, payload);
        } catch {
        }
      }
    }
  }

  return {
    interceptOn,
    interceptHandle,
    observeHandle,
    transformHandle,
    handleMod,
    broadcast
  };
}
