/**
 * @fileoverview Popup UI controller synchronizing interactive controls with
 * SettingsStore.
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
        optionsSection: this.doc.getElementById("options-section"),
        redirectModeGroup: this.doc.getElementById("redirect-mode-group"),
        toggleEnabled: this.doc.getElementById("toggle-enabled"),
        toggleHideUi: this.doc.getElementById("toggle-hide-ui"),
        toggleBlockUrls: this.doc.getElementById("toggle-block-urls"),
        modeHome: this.doc.getElementById("mode-home"),
        modeWatch: this.doc.getElementById("mode-watch"),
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
      this._listen(this.els.toggleHideUi, "change", () => {
        this._persist({ hideUi: this.els.toggleHideUi.checked });
      });
      this._listen(this.els.toggleBlockUrls, "change", () => {
        this._persist({ blockUrls: this.els.toggleBlockUrls.checked });
      });
      this._listen(this.els.modeHome, "change", () => {
        if (this.els.modeHome.checked) {
          this._persist({ redirectMode: "home" });
        }
      });
      this._listen(this.els.modeWatch, "change", () => {
        if (this.els.modeWatch.checked) {
          this._persist({ redirectMode: "watch" });
        }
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

      this.els.toggleEnabled.checked = s.enabled;
      this.els.toggleHideUi.checked = s.hideUi;
      this.els.toggleBlockUrls.checked = s.blockUrls;
      this.els.modeHome.checked = s.redirectMode === "home";
      this.els.modeWatch.checked = s.redirectMode === "watch";

      this.els.statusBadge.textContent = s.enabled ? "Active" : "Paused";
      this.els.statusBadge.classList.toggle("status-active", s.enabled);
      this.els.statusBadge.classList.toggle("status-paused", !s.enabled);

      this.els.optionsSection.classList.toggle("is-disabled", !s.enabled);
      this.els.toggleHideUi.disabled = !s.enabled;
      this.els.toggleBlockUrls.disabled = !s.enabled;

      const disableModeGroup = !s.enabled || !s.blockUrls;
      this.els.redirectModeGroup.classList.toggle("is-disabled", disableModeGroup);
      this.els.redirectModeGroup.disabled = disableModeGroup;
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
    globalScope.addEventListener("unload", () => controller.close());
  }
})(globalThis);
