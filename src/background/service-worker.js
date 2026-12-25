/**
 * @fileoverview Manifest V3 background service worker responsible for seeding
 * default settings and keeping the toolbar action badge in sync with state.
 */
importScripts("../shared/logger.js", "../shared/settings.js");

(function initServiceWorker(globalScope) {
  "use strict";

  const ns = globalScope.ShortsBlocker;
  const logger = new ns.StructuredLogger({
    component: "ServiceWorker",
    level: "warn",
  });
  const settingsStore = new ns.SettingsStore({ logger });

  /**
   * Updates the Chrome extension toolbar badge to reflect active/paused state.
   *
   * @param {import("../shared/settings.js").BlockerSettings} settings Current settings.
   * @returns {Promise<void>}
   */
  async function syncActionBadge(settings) {
    if (!chrome.action) {
      return;
    }

    try {
      if (settings.enabled) {
        await chrome.action.setBadgeText({ text: "" });
        await chrome.action.setTitle({
          title: "ShortsBlocker for YouTube (Active)",
        });
      } else {
        await chrome.action.setBadgeText({ text: "OFF" });
        await chrome.action.setBadgeBackgroundColor({ color: "#52525b" });
        await chrome.action.setTitle({
          title: "ShortsBlocker for YouTube (Paused)",
        });
      }
    } catch (err) {
      logger.warn("Failed to update action badge", { error: String(err) });
    }
  }

  chrome.runtime.onInstalled.addListener(() => {
    settingsStore
      .ensureDefaults()
      .then(syncActionBadge)
      .catch((err) => {
        logger.error("Failed to initialize settings on install", {
          error: String(err),
        });
      });
  });

  chrome.runtime.onStartup.addListener(() => {
    settingsStore
      .ensureDefaults()
      .then(syncActionBadge)
      .catch((err) => {
        logger.warn("Failed to sync settings and badge on startup", {
          error: String(err),
        });
      });
  });

  settingsStore.subscribe((updatedSettings) => {
    syncActionBadge(updatedSettings);
  });

  settingsStore
    .load()
    .then(syncActionBadge)
    .catch((err) => {
      logger.warn("Failed to perform initial badge sync", {
        error: String(err),
      });
    });
})(globalThis);
