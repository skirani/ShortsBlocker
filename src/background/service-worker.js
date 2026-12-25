/**
 * @fileoverview Manifest V3 background service worker responsible for seeding
 * default settings, cleaning up legacy keys, and keeping the toolbar action
 * badge in sync with state.
 */
if (typeof importScripts === "function") {
  importScripts("../shared/logger.js", "../shared/settings.js");
}

(function initServiceWorkerModule(globalScope) {
  "use strict";

  const ns = (globalScope.ShortsBlocker = globalScope.ShortsBlocker || {});

  /**
   * Updates the Chrome extension toolbar badge to reflect active/paused state.
   *
   * @param {import("../shared/settings.js").BlockerSettings} settings Current settings.
   * @param {object} [deps] Injectable action API and logger.
   * @param {typeof chrome.action} [deps.actionApi] Chrome action API.
   * @param {import("../shared/logger.js").StructuredLogger} [deps.logger] Structured logger.
   * @returns {Promise<void>}
   */
  async function syncActionBadge(settings, { actionApi, logger } = {}) {
    const action =
      actionApi || (typeof chrome !== "undefined" ? chrome.action : null);
    if (!action) {
      return;
    }

    try {
      if (settings.enabled) {
        await action.setBadgeText({ text: "" });
        await action.setTitle({
          title: "ShortsBlocker for YouTube (Active)",
        });
      } else {
        await action.setBadgeText({ text: "OFF" });
        await action.setBadgeBackgroundColor({ color: "#52525b" });
        await action.setTitle({
          title: "ShortsBlocker for YouTube (Paused)",
        });
      }
    } catch (err) {
      if (logger) {
        logger.warn("Failed to update action badge", { error: String(err) });
      }
    }
  }

  /**
   * Wires runtime install/startup hooks and settings change subscriptions for
   * the background service worker.
   *
   * @param {object} [deps] Injectable dependencies.
   * @param {typeof chrome} [deps.chromeApi] Chrome extension API root.
   * @param {import("../shared/settings.js").SettingsStore} [deps.settingsStore] Settings store.
   * @param {import("../shared/logger.js").StructuredLogger} [deps.logger] Structured logger.
   * @returns {{ ready: Promise<void>, close: () => void }} Lifecycle handle.
   */
  function initBackgroundWorker({ chromeApi, settingsStore, logger } = {}) {
    const api =
      chromeApi || (typeof chrome !== "undefined" ? chrome : null);
    const activeLogger =
      logger ||
      new ns.StructuredLogger({
        component: "ServiceWorker",
        level: "warn",
      });
    const store = settingsStore || new ns.SettingsStore({ logger: activeLogger });
    const actionApi = api ? api.action : null;

    const updateBadge = (settings) =>
      syncActionBadge(settings, { actionApi, logger: activeLogger });

    const onInstalled = () => {
      store
        .ensureDefaults()
        .then(updateBadge)
        .catch((err) => {
          activeLogger.error("Failed to initialize settings on install", {
            error: String(err),
          });
        });
    };

    const onStartup = () => {
      store
        .ensureDefaults()
        .then(updateBadge)
        .catch((err) => {
          activeLogger.warn("Failed to sync settings and badge on startup", {
            error: String(err),
          });
        });
    };

    if (api && api.runtime && api.runtime.onInstalled) {
      api.runtime.onInstalled.addListener(onInstalled);
    }
    if (api && api.runtime && api.runtime.onStartup) {
      api.runtime.onStartup.addListener(onStartup);
    }

    const unsubscribe = store.subscribe((updatedSettings) => {
      updateBadge(updatedSettings);
    });

    const ready = store
      .load()
      .then(updateBadge)
      .catch((err) => {
        activeLogger.warn("Failed to perform initial badge sync", {
          error: String(err),
        });
      });

    return {
      ready,
      close() {
        unsubscribe();
        if (api && api.runtime && api.runtime.onInstalled) {
          api.runtime.onInstalled.removeListener(onInstalled);
        }
        if (api && api.runtime && api.runtime.onStartup) {
          api.runtime.onStartup.removeListener(onStartup);
        }
        store.close();
      },
    };
  }

  ns.syncActionBadge = syncActionBadge;
  ns.initBackgroundWorker = initBackgroundWorker;

  // Auto-initialize only inside the actual extension service worker runtime.
  if (
    typeof chrome !== "undefined" &&
    chrome.runtime &&
    chrome.runtime.onInstalled &&
    typeof globalScope.document === "undefined"
  ) {
    initBackgroundWorker();
  }
})(globalThis);
