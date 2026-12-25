/**
 * @fileoverview Extension settings schema, effective behavior derivation,
 * Shorts URL resolution logic, and a lifecycle-managed chrome.storage wrapper.
 */
(function initSettingsModule(globalScope) {
  "use strict";

  const ns = (globalScope.ShortsBlocker = globalScope.ShortsBlocker || {});

  /**
   * Mutually exclusive actions when a /shorts/ link is opened directly.
   * - "watch": Open /shorts/<id> in the standard /watch?v=<id> player.
   * - "home": Never open Shorts; redirect to the YouTube Home page.
   * @readonly
   * @type {readonly ["watch", "home"]}
   */
  const VALID_REDIRECT_MODES = Object.freeze(["watch", "home"]);

  /**
   * Default extension configuration.
   * When enabled, all Shorts UI is hidden by default and direct /shorts/ links
   * follow redirectMode ("home" or "watch").
   * @readonly
   * @typedef {object} BlockerSettings
   * @property {boolean} enabled Master switch for the extension.
   * @property {"watch"|"home"} redirectMode Action for direct /shorts/ links.
   */
  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    redirectMode: "home",
  });

  const LEGACY_STORAGE_KEYS = Object.freeze([
    "mode",
    "directLinkAction",
    "hideUi",
    "blockUrls",
  ]);

  const STORAGE_KEYS = Object.freeze([
    "enabled",
    "redirectMode",
    ...LEGACY_STORAGE_KEYS,
  ]);

  const YOUTUBE_HOSTS = new Set(["www.youtube.com", "youtube.com"]);
  const SHORTS_VIDEO_PATH_RE = /^\/shorts\/([^/?#]+)\/?$/i;
  const SHORTS_ROOT_PATH_RE = /^\/shorts\/?$/i;
  const CHANNEL_SHORTS_PATH_RE =
    /^\/((?:@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+))\/shorts\/?$/i;

  /**
   * Produces a validated copy of settings merged over DEFAULT_SETTINGS,
   * migrating legacy keys if present.
   *
   * @param {Partial<BlockerSettings> & Record<string, unknown> | null | undefined} raw Raw settings object.
   * @returns {BlockerSettings} Normalized settings object.
   */
  function normalizeSettings(raw) {
    const source = raw && typeof raw === "object" ? raw : {};

    const enabled =
      typeof source.enabled === "boolean"
        ? source.enabled
        : DEFAULT_SETTINGS.enabled;

    let redirectMode;
    if (VALID_REDIRECT_MODES.includes(source.redirectMode)) {
      redirectMode = source.redirectMode;
    } else if (
      source.mode === "normalPlayer" ||
      source.directLinkAction === "watch"
    ) {
      redirectMode = "watch";
    } else {
      redirectMode = DEFAULT_SETTINGS.redirectMode;
    }

    return {
      enabled,
      redirectMode,
    };
  }

  /**
   * Derives the effective DOM hiding and URL redirection flags from settings.
   * Whenever enabled is true, all Shorts UI is hidden and direct /shorts/ links
   * are redirected according to redirectMode.
   *
   * @param {Partial<BlockerSettings>|null|undefined} settings Raw or normalized settings.
   * @returns {{ enabled: boolean, hideUi: boolean, blockUrls: boolean, redirectMode: "watch"|"home" }} Effective behavior flags.
   */
  function deriveEffectiveBehavior(settings) {
    const normalized = normalizeSettings(settings);
    if (!normalized.enabled) {
      return {
        enabled: false,
        hideUi: false,
        blockUrls: false,
        redirectMode: normalized.redirectMode,
      };
    }

    return {
      enabled: true,
      hideUi: true,
      blockUrls: true,
      redirectMode: normalized.redirectMode,
    };
  }

  /**
   * Determines whether a URL points to YouTube Shorts and returns the redirect
   * destination according to the active settings, or null if no redirect applies.
   *
   * @param {string} urlString Full or relative URL string.
   * @param {Partial<BlockerSettings>} settings Active blocker settings.
   * @param {string} [baseUrl="https://www.youtube.com"] Base URL used for relative paths.
   * @returns {string|null} Absolute redirect URL, or null if URL should not be redirected.
   */
  function resolveShortsRedirectUrl(
    urlString,
    settings,
    baseUrl = "https://www.youtube.com"
  ) {
    const effective = deriveEffectiveBehavior(settings);
    if (!effective.enabled || !effective.blockUrls || !urlString) {
      return null;
    }

    let parsed;
    try {
      parsed = new URL(urlString, baseUrl);
    } catch (_err) {
      return null;
    }

    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      !YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())
    ) {
      return null;
    }

    const pathname = parsed.pathname;

    if (SHORTS_ROOT_PATH_RE.test(pathname)) {
      return `${parsed.origin}/`;
    }

    const videoMatch = SHORTS_VIDEO_PATH_RE.exec(pathname);
    if (videoMatch) {
      let videoId = "";
      try {
        videoId = decodeURIComponent(videoMatch[1]);
      } catch (_err) {
        // Malformed percent-encoding: fall back to redirecting to Home.
        videoId = "";
      }
      if (effective.redirectMode === "watch" && videoId) {
        const watchUrl = new URL("/watch", parsed.origin);
        watchUrl.searchParams.set("v", videoId);
        const startTime = parsed.searchParams.get("t");
        if (startTime) {
          watchUrl.searchParams.set("t", startTime);
        }
        return watchUrl.toString();
      }
      return `${parsed.origin}/`;
    }

    const channelMatch = CHANNEL_SHORTS_PATH_RE.exec(pathname);
    if (channelMatch) {
      return `${parsed.origin}/${channelMatch[1]}`;
    }

    return null;
  }

  /**
   * Manages loading, updating, and observing persisted extension settings.
   * Implements close() to detach storage listeners cleanly.
   */
  class SettingsStore {
    /**
     * Creates a settings store backed by Chrome storage (or an injected mock).
     *
     * @param {object} [options] Dependencies.
     * @param {chrome.storage.StorageArea} [options.storageArea] Storage area to use.
     * @param {chrome.storage.StorageChangedEvent} [options.onChangedEvent] Change event emitter.
     * @param {string} [options.areaName] Expected storage area name ("sync" or "local").
     * @param {import("./logger.js").StructuredLogger} [options.logger] Structured logger.
     */
    constructor({ storageArea, onChangedEvent, areaName, logger } = {}) {
      const chromeStorage =
        typeof chrome !== "undefined" && chrome.storage ? chrome.storage : null;

      if (storageArea) {
        this.storageArea = storageArea;
        this.areaName = areaName || "sync";
      } else if (chromeStorage && chromeStorage.sync) {
        this.storageArea = chromeStorage.sync;
        this.areaName = "sync";
      } else if (chromeStorage && chromeStorage.local) {
        this.storageArea = chromeStorage.local;
        this.areaName = "local";
      } else {
        this.storageArea = null;
        this.areaName = "memory";
      }

      this.onChangedEvent =
        onChangedEvent || (chromeStorage ? chromeStorage.onChanged : null);
      this.logger =
        logger || new ns.StructuredLogger({ component: "SettingsStore" });
      this._listeners = new Set();
      this._memoryState = normalizeSettings(DEFAULT_SETTINGS);
    }

    /**
     * Loads and normalizes settings from storage.
     *
     * @returns {Promise<BlockerSettings>} Current settings.
     */
    async load() {
      if (!this.storageArea) {
        return normalizeSettings(this._memoryState);
      }

      try {
        const stored = await this.storageArea.get([...STORAGE_KEYS]);
        return normalizeSettings(stored);
      } catch (err) {
        this.logger.warn("Failed to load settings from storage; using defaults", {
          error: String(err),
        });
        return normalizeSettings(DEFAULT_SETTINGS);
      }
    }

    /**
     * Validates and persists partial settings updates. Only valid keys present
     * in `partial` are written (invalid or unknown values are ignored), so
     * concurrent updates to different keys cannot overwrite each other.
     *
     * @param {Partial<BlockerSettings>} partial Partial settings to update.
     * @returns {Promise<BlockerSettings>} Resulting normalized settings.
     */
    async update(partial) {
      const current = await this.load();
      const candidate = normalizeSettings({ ...current, ...partial });
      const toWrite = {};
      for (const key of Object.keys(partial || {})) {
        if (
          Object.prototype.hasOwnProperty.call(candidate, key) &&
          candidate[key] === partial[key]
        ) {
          toWrite[key] = partial[key];
        }
      }
      const next = normalizeSettings({ ...current, ...toWrite });

      if (!this.storageArea) {
        this._memoryState = normalizeSettings({ ...this._memoryState, ...toWrite });
        return normalizeSettings(this._memoryState);
      }

      if (Object.keys(toWrite).length === 0) {
        return next;
      }

      try {
        await this.storageArea.set(toWrite);
      } catch (err) {
        this.logger.error("Failed to persist settings update", {
          error: String(err),
          toWrite,
        });
        throw err;
      }

      return next;
    }

    /**
     * Ensures default keys exist in storage without overwriting existing user
     * preferences, migrates any legacy keys, and removes obsolete keys once the
     * normalized settings are safely persisted.
     *
     * @returns {Promise<BlockerSettings>} Initialized settings.
     */
    async ensureDefaults() {
      if (!this.storageArea) {
        return normalizeSettings(this._memoryState);
      }

      let stored;
      try {
        stored = await this.storageArea.get([...STORAGE_KEYS]);
      } catch (err) {
        this.logger.warn("Failed to read settings while seeding defaults", {
          error: String(err),
        });
        return normalizeSettings(DEFAULT_SETTINGS);
      }

      const current = normalizeSettings(stored);
      const needsSet =
        stored.enabled !== current.enabled ||
        stored.redirectMode !== current.redirectMode;

      if (needsSet) {
        try {
          await this.storageArea.set(current);
        } catch (err) {
          this.logger.warn("Failed to seed default settings; keeping legacy keys", {
            error: String(err),
          });
          return current;
        }
      }

      const staleKeys = LEGACY_STORAGE_KEYS.filter((key) =>
        Object.prototype.hasOwnProperty.call(stored, key)
      );
      if (staleKeys.length > 0 && typeof this.storageArea.remove === "function") {
        try {
          await this.storageArea.remove(staleKeys);
        } catch (err) {
          this.logger.warn("Failed to remove obsolete legacy settings keys", {
            error: String(err),
            staleKeys,
          });
        }
      }

      return current;
    }

    /**
     * Subscribes to settings updates from any extension context.
     *
     * @param {(settings: BlockerSettings) => void} callback Listener called with updated settings.
     * @returns {() => void} Unsubscribe callback.
     */
    subscribe(callback) {
      if (!this.onChangedEvent || typeof callback !== "function") {
        return () => {};
      }

      const handler = (_changes, area) => {
        if (this.areaName && area && area !== this.areaName) {
          return;
        }
        this.load()
          .then((settings) => callback(settings))
          .catch((err) => {
            this.logger.warn("Settings change listener failed", {
              error: String(err),
            });
          });
      };

      this.onChangedEvent.addListener(handler);
      this._listeners.add(handler);

      return () => {
        if (this._listeners.has(handler)) {
          this.onChangedEvent.removeListener(handler);
          this._listeners.delete(handler);
        }
      };
    }

    /**
     * Detaches all active storage change listeners.
     */
    close() {
      if (this.onChangedEvent) {
        for (const handler of this._listeners) {
          this.onChangedEvent.removeListener(handler);
        }
      }
      this._listeners.clear();
    }
  }

  ns.VALID_REDIRECT_MODES = VALID_REDIRECT_MODES;
  ns.LEGACY_STORAGE_KEYS = LEGACY_STORAGE_KEYS;
  ns.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
  ns.normalizeSettings = normalizeSettings;
  ns.deriveEffectiveBehavior = deriveEffectiveBehavior;
  ns.resolveShortsRedirectUrl = resolveShortsRedirectUrl;
  ns.SettingsStore = SettingsStore;
})(globalThis);
