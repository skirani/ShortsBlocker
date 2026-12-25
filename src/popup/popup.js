/**
 * @fileoverview Popup UI controller synchronizing the master toggle and the two
 * mutually exclusive direct /shorts/ link options (Open in standard player vs
 * Redirect to Home page) with SettingsStore.
 */
(function initPopupModule(globalScope) {
  "use strict";

  const ns = (globalScope.ShortsBlocker = globalScope.ShortsBlocker || {});

  /**
   * Coordinates DOM state and settings persistence inside the extension popup.
   * Implements close() for clean event teardown.
   */
  class PopupController {
    /**
     * Creates a PopupController with injectable document and settings store.
     *
     * @param {object} [options] Dependencies.
     * @param {Document} [options.doc=document] Popup document.
     * @param {import("../shared/settings.js").SettingsStore} [options.settingsStore] Settings store.
     * @param {import("../shared/logger.js").StructuredLogger} [options.logger] Structured logger.
     */
    constructor({ doc = globalScope.document, settingsStore, logger } = {}) {
      this.doc = doc;
      this.logger =
        logger || new ns.StructuredLogger({ component: "PopupController" });
      this.settingsStore =
        settingsStore || new ns.SettingsStore({ logger: this.logger });

      this._boundHandlers = [];
      this._unsubscribe = null;

      this.els = {
        statusBadge: this.doc.getElementById("status-badge"),
        directLinksSection: this.doc.getElementById("direct-links-section"),
        toggleEnabled: this.doc.getElementById("toggle-enabled"),
        toggleStandardPlayer: this.doc.getElementById("toggle-standard-player"),
        toggleRedirectHome: this.doc.getElementById("toggle-redirect-home"),
        feedbackText: this.doc.getElementById("feedback-text"),
      };
    }

    /**
     * Loads persisted settings, renders initial UI state, and wires input handlers.
     *
     * @returns {Promise<void>}
     */
    async init() {
      const initial = await this.settingsStore.load();
      this.render(initial);

      this._listen(this.els.toggleEnabled, "change", () => {
        this._persist({ enabled: this.els.toggleEnabled.checked });
      });

      // Direct-link options are mutually exclusive; toggling either flips to the other.
      this._listen(this.els.toggleStandardPlayer, "change", () => {
        const nextMode = this.els.toggleStandardPlayer.checked ? "watch" : "home";
        this._persist({ redirectMode: nextMode });
      });
      this._listen(this.els.toggleRedirectHome, "change", () => {
        const nextMode = this.els.toggleRedirectHome.checked ? "home" : "watch";
        this._persist({ redirectMode: nextMode });
      });

      this._unsubscribe = this.settingsStore.subscribe((updated) => {
        this.render(updated);
      });
    }

    /**
     * Renders the popup controls to reflect the provided settings object.
     *
     * @param {import("../shared/settings.js").BlockerSettings} settings Active settings.
     */
    render(settings) {
      const s = ns.normalizeSettings(settings);
      const isMasterOff = !s.enabled;
      const isWatch = s.redirectMode === "watch";

      this.els.toggleEnabled.checked = s.enabled;
      this.els.toggleStandardPlayer.checked = isWatch;
      this.els.toggleRedirectHome.checked = !isWatch;

      this.els.statusBadge.textContent = s.enabled ? "Active" : "Paused";
      this.els.statusBadge.classList.toggle("status-active", s.enabled);
      this.els.statusBadge.classList.toggle("status-paused", !s.enabled);

      this.els.directLinksSection.classList.toggle("is-disabled", isMasterOff);
      this.els.toggleStandardPlayer.disabled = isMasterOff;
      this.els.toggleRedirectHome.disabled = isMasterOff;
    }

    /**
     * Persists a partial settings change and updates UI feedback.
     *
     * @param {Partial<import("../shared/settings.js").BlockerSettings>} partial Partial update.
     */
    async _persist(partial) {
      try {
        const updated = await this.settingsStore.update(partial);
        this.render(updated);
        this.els.feedbackText.textContent = updated.enabled
          ? "Saved — active on YouTube tabs."
          : "Saved — ShortsBlocker is paused.";
      } catch (err) {
        this.logger.error("Failed to save popup setting change", {
          error: String(err),
          partial,
        });
        this.els.feedbackText.textContent = "Could not save settings.";
      }
    }

    /**
     * Registers a DOM event listener tracked for cleanup in close().
     *
     * @param {EventTarget|null} target Target element.
     * @param {string} eventName Event name.
     * @param {EventListener} handler Event handler.
     */
    _listen(target, eventName, handler) {
      if (!target) {
        return;
      }
      target.addEventListener(eventName, handler);
      this._boundHandlers.push({ target, eventName, handler });
    }

    /**
     * Detaches all DOM and storage event listeners.
     */
    close() {
      for (const { target, eventName, handler } of this._boundHandlers) {
        target.removeEventListener(eventName, handler);
      }
      this._boundHandlers = [];
      if (this._unsubscribe) {
        this._unsubscribe();
        this._unsubscribe = null;
      }
      this.settingsStore.close();
    }
  }

  ns.PopupController = PopupController;

  if (globalScope.document && globalScope.document.getElementById("toggle-enabled")) {
    const controller = new PopupController();
    controller.init().catch((err) => {
      controller.logger.error("Popup initialization failed", {
        error: String(err),
      });
    });
    globalScope.addEventListener("pagehide", () => controller.close());
  }
})(globalThis);
