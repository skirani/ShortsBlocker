/**
 * @fileoverview Content script entry point executed at document_start on desktop
 * YouTube pages. Applies blocking immediately and syncs with user settings.
 */
(function initMainModule(globalScope) {
  "use strict";

  const ns = (globalScope.ShortsBlocker = globalScope.ShortsBlocker || {});

  /**
   * Wires SettingsStore, ShortsDomBlocker, and page lifecycle handlers for a
   * YouTube document. Applies optimistic CSS hiding immediately while deferring
   * URL redirects until persisted settings resolve (with fallback to defaults).
   *
   * @param {object} [deps] Injectable dependencies (defaults to live browser globals).
   * @param {Window|EventTarget} [deps.win=window] Window object.
   * @param {Document} [deps.doc=document] Document object.
   * @param {import("../shared/settings.js").SettingsStore} [deps.settingsStore] Settings store.
   * @param {import("./dom-blocker.js").ShortsDomBlocker} [deps.blocker] DOM blocker instance.
   * @param {typeof ns.attachPageLifecycle} [deps.attachLifecycle] Page lifecycle binder.
   * @param {import("../shared/logger.js").StructuredLogger} [deps.logger] Structured logger.
   * @returns {{ blocker: object, settingsStore: object, ready: Promise<void>, close: () => void } | null}
   */
  function bootstrapContentScript({
    win = globalScope,
    doc = globalScope.document,
    settingsStore,
    blocker,
    attachLifecycle = ns.attachPageLifecycle,
    logger,
  } = {}) {
    if (!ns.ShortsDomBlocker || !ns.SettingsStore || !attachLifecycle) {
      return null;
    }

    const activeLogger =
      logger ||
      new ns.StructuredLogger({
        component: "ContentBootstrap",
        level: "warn",
      });
    const store = settingsStore || new ns.SettingsStore({ logger: activeLogger });
    const domBlocker =
      blocker ||
      new ns.ShortsDomBlocker({
        win,
        doc,
        resolveRedirect: ns.resolveShortsRedirectUrl,
        logger: activeLogger,
      });

    // Apply optimistic CSS hiding at document_start to avoid visual flash,
    // while deferring URL redirect until stored user preferences resolve.
    domBlocker.start(ns.DEFAULT_SETTINGS, { deferRedirect: true });

    // Reconcile with stored user preferences as soon as storage resolves.
    const ready = store
      .load()
      .then((settings) => {
        domBlocker.applySettings(settings);
      })
      .catch((err) => {
        activeLogger.warn("Failed to hydrate persisted settings", {
          error: String(err),
        });
        domBlocker.applySettings(ns.DEFAULT_SETTINGS);
      });

    // Keep open YouTube tabs synchronized in real time when toggled from the popup.
    const unsubscribe = store.subscribe((updatedSettings) => {
      domBlocker.applySettings(updatedSettings);
    });

    // pagehide/pageshow (not unload) keeps YouTube eligible for the back/forward cache.
    const detachLifecycle = attachLifecycle({
      win,
      settingsStore: store,
      blocker: domBlocker,
      logger: activeLogger,
    });

    return {
      blocker: domBlocker,
      settingsStore: store,
      ready,
      close() {
        unsubscribe();
        detachLifecycle();
        store.close();
        domBlocker.close();
      },
    };
  }

  ns.bootstrapContentScript = bootstrapContentScript;

  const hostname =
    globalScope.location && typeof globalScope.location.hostname === "string"
      ? globalScope.location.hostname.toLowerCase()
      : "";
  if (hostname === "www.youtube.com" || hostname === "youtube.com") {
    bootstrapContentScript();
  }
})(globalThis);
