/**
 * @fileoverview Page lifecycle wiring for the content script. Uses
 * pagehide/pageshow instead of the deprecated unload event so YouTube pages
 * stay eligible for Chrome's back/forward cache.
 */
(function initLifecycleModule(globalScope) {
  "use strict";

  const ns = (globalScope.ShortsBlocker = globalScope.ShortsBlocker || {});

  /**
   * Attaches pagehide/pageshow handlers that tear down the blocker only when the
   * page is really discarded, and re-sync settings when a page is restored from
   * the back/forward cache (settings may have changed while it was cached).
   *
   * @param {object} deps Dependencies.
   * @param {Window|EventTarget} deps.win Window (or EventTarget in tests).
   * @param {{ load: () => Promise<object>, close: () => void }} deps.settingsStore Settings store.
   * @param {{ applySettings: (s: object) => void, close: () => void }} deps.blocker DOM blocker.
   * @param {{ warn: (msg: string, ctx?: object) => void }} [deps.logger] Structured logger.
   * @returns {() => void} Function that detaches the lifecycle handlers.
   */
  function attachPageLifecycle({ win, settingsStore, blocker, logger }) {
    const onPageHide = (event) => {
      if (event && event.persisted) {
        // Page is entering the back/forward cache and may be restored; keep state.
        return;
      }
      settingsStore.close();
      blocker.close();
    };

    const onPageShow = (event) => {
      if (!event || !event.persisted) {
        return;
      }
      settingsStore
        .load()
        .then((settings) => blocker.applySettings(settings))
        .catch((err) => {
          if (logger) {
            logger.warn("Failed to re-sync settings after back/forward cache restore", {
              error: String(err),
            });
          }
        });
    };

    win.addEventListener("pagehide", onPageHide);
    win.addEventListener("pageshow", onPageShow);

    return () => {
      win.removeEventListener("pagehide", onPageHide);
      win.removeEventListener("pageshow", onPageShow);
    };
  }

  ns.attachPageLifecycle = attachPageLifecycle;
})(globalThis);
