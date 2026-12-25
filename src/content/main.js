/**
 * @fileoverview Content script entry point executed at document_start on desktop
 * YouTube pages. Applies blocking immediately and syncs with user settings.
 */
(function bootstrapContentScript(globalScope) {
  "use strict";

  const ns = globalScope.ShortsBlocker;
  if (!ns || !ns.ShortsDomBlocker || !ns.SettingsStore || !ns.attachPageLifecycle) {
    return;
  }

  const logger = new ns.StructuredLogger({
    component: "ContentBootstrap",
    level: "warn",
  });
  const settingsStore = new ns.SettingsStore({ logger });
  const blocker = new ns.ShortsDomBlocker({
    win: globalScope,
    doc: globalScope.document,
    resolveRedirect: ns.resolveShortsRedirectUrl,
    logger,
  });

  // Apply optimistic CSS hiding at document_start to avoid visual flash,
  // while deferring URL redirect until stored user preferences resolve.
  blocker.start(ns.DEFAULT_SETTINGS, { deferRedirect: true });

  // Reconcile with stored user preferences as soon as storage resolves.
  settingsStore
    .load()
    .then((settings) => {
      blocker.applySettings(settings);
    })
    .catch((err) => {
      logger.warn("Failed to hydrate persisted settings", {
        error: String(err),
      });
      blocker.applySettings(ns.DEFAULT_SETTINGS);
    });

  // Keep open YouTube tabs synchronized in real time when toggled from the popup.
  settingsStore.subscribe((updatedSettings) => {
    blocker.applySettings(updatedSettings);
  });

  // pagehide/pageshow (not unload) keeps YouTube eligible for the back/forward cache.
  ns.attachPageLifecycle({ win: globalScope, settingsStore, blocker, logger });
})(globalThis);
