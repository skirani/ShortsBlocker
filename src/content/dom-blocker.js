/**
 * @fileoverview Core DOM observer, SPA navigation guard, and click interceptor
 * that blocks YouTube Shorts on desktop without flashing or leaking listeners.
 */
(function initDomBlockerModule(globalScope) {
  "use strict";

  const ns = (globalScope.ShortsBlocker = globalScope.ShortsBlocker || {});

  const HIDDEN_ATTR = "data-shorts-blocker-hidden";

  const CARD_CONTAINER_SELECTOR = [
    "ytd-rich-item-renderer",
    "ytd-video-renderer",
    "ytd-grid-video-renderer",
    "ytd-compact-video-renderer",
    "ytd-playlist-video-renderer",
    "ytd-reel-item-renderer",
    "yt-lockup-view-model",
    "ytm-shorts-lockup-view-model",
    "ytm-shorts-lockup-view-model-v2",
  ].join(", ");

  const SHELF_CONTAINER_SELECTOR = [
    "ytd-reel-shelf-renderer",
    "ytd-rich-shelf-renderer",
    "grid-shelf-view-model",
  ].join(", ");

  const GUIDE_ENTRY_SELECTOR =
    "ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer";
  const CHANNEL_TAB_SELECTOR = "yt-tab-shape, tp-yt-paper-tab";
  const CHIP_SELECTOR = "yt-chip-cloud-chip-renderer, chip-shape";
  const SHELF_TITLE_SELECTOR =
    "#title, #title-text, h2, .yt-shelf-header-layout__title, yt-shelf-header-layout h2";

  /**
   * Language-independent SVG path prefixes used by YouTube's Shorts logo icons
   * in the sidebar, mini-guide, and shelf headers.
   * @readonly
   * @type {readonly string[]}
   */
  const SHORTS_ICON_PATH_PREFIXES = Object.freeze([
    "m13.467 1.19",
    "m19.45,3.88",
    "m17.77 10.32",
    "m10 14.65v-5.3l15 12",
  ]);

  /**
   * Seed set of normalized YouTube Shorts brand labels across common locales.
   * Dynamically augmented at runtime from structurally detected Shorts elements.
   * @readonly
   * @type {readonly string[]}
   */
  const KNOWN_SHORTS_LABELS = Object.freeze([
    "shorts",
    "ショート",
    "쇼츠",
    "шортс",
    "शॉर्ट्स",
    "شورتس",
  ]);

  /**
   * Normalizes element label text for case-insensitive exact comparison.
   *
   * @param {string|null|undefined} text Raw text content.
   * @returns {string} Trimmed lowercase string.
   */
  function normalizeLabel(text) {
    return (text || "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  /**
   * Returns true if an element contains a recognizable YouTube Shorts SVG icon path.
   *
   * @param {Element|null} element Element to inspect.
   * @returns {boolean} True when a Shorts SVG path is present.
   */
  function hasShortsIcon(element) {
    if (!element || typeof element.querySelectorAll !== "function") {
      return false;
    }
    for (const path of element.querySelectorAll("path[d]")) {
      const d = (path.getAttribute("d") || "").trim().toLowerCase();
      for (const prefix of SHORTS_ICON_PATH_PREFIXES) {
        if (d.startsWith(prefix)) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Controls Shorts UI hiding and Shorts URL redirection within a YouTube page.
   * Implements close() for clean teardown in tests or extension lifecycle hooks.
   */
  class ShortsDomBlocker {
    /**
     * Creates a ShortsDomBlocker instance with injectable browser dependencies.
     *
     * @param {object} [options] Dependencies.
     * @param {Window} [options.win=window] Window object.
     * @param {Document} [options.doc=document] Document object.
     * @param {(url: string, settings: object, baseUrl?: string) => string|null} [options.resolveRedirect] Redirect resolver function.
     * @param {(targetUrl: string) => void} [options.navigate] Custom navigation handler (defaults to win.location.replace).
     * @param {import("../shared/logger.js").StructuredLogger} [options.logger] Structured logger.
     */
    constructor({
      win = globalScope,
      doc = globalScope.document,
      resolveRedirect = ns.resolveShortsRedirectUrl,
      navigate,
      logger,
    } = {}) {
      this.win = win;
      this.doc = doc;
      this.resolveRedirect = resolveRedirect;
      this.navigate =
        navigate ||
        ((targetUrl, { replace = true } = {}) => {
          if (replace) {
            this.win.location.replace(targetUrl);
          } else {
            this.win.location.assign(targetUrl);
          }
        });
      this.logger =
        logger || new ns.StructuredLogger({ component: "ShortsDomBlocker" });

      this.settings = ns.normalizeSettings(ns.DEFAULT_SETTINGS);
      this.effective = ns.deriveEffectiveBehavior(this.settings);
      this._shortsLabels = new Set(KNOWN_SHORTS_LABELS);
      this._started = false;
      this._redirectsEnabled = false;
      this._observer = null;
      this._pendingTimeout = null;
      this._lastUrl = "";

      this._onNavigate = this._handleNavigationEvent.bind(this);
      this._onClick = this._handleClick.bind(this);
      this._onMutations = this._handleMutations.bind(this);
    }

    /**
     * Activates blocking, applies root CSS attributes, attaches SPA/click listeners,
     * and begins observing DOM mutations.
     *
     * @param {Partial<import("../shared/settings.js").BlockerSettings>} [initialSettings] Initial settings.
     * @param {object} [options] Startup options.
     * @param {boolean} [options.deferRedirect=false] Skip immediate URL redirect until persisted settings hydrate.
     */
    start(initialSettings, { deferRedirect = false } = {}) {
      this.applySettings(initialSettings || this.settings, { deferRedirect });

      if (this._started) {
        return;
      }
      this._started = true;

      this.win.addEventListener("yt-navigate-start", this._onNavigate, true);
      this.win.addEventListener("yt-navigate-finish", this._onNavigate, true);
      this.win.addEventListener("popstate", this._onNavigate, true);
      this.win.addEventListener("pageshow", this._onNavigate, true);
      this.doc.addEventListener("click", this._onClick, true);

      const MutationObserverCtor = this.win.MutationObserver;
      if (MutationObserverCtor && this.doc.documentElement) {
        this._observer = new MutationObserverCtor(this._onMutations);
        this._observer.observe(this.doc.documentElement, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: [
            "href",
            "title",
            "aria-label",
            "is-shorts",
            "overlay-style",
            "tab-title",
          ],
        });
      }
    }

    /**
     * Applies updated settings immediately to the active document.
     *
     * @param {Partial<import("../shared/settings.js").BlockerSettings>} nextSettings New settings.
     * @param {object} [options] Apply options.
     * @param {boolean} [options.deferRedirect=false] When true, defer URL redirect until storage confirms settings.
     */
    applySettings(nextSettings, { deferRedirect = false } = {}) {
      this.settings = ns.normalizeSettings(nextSettings);
      this.effective = ns.deriveEffectiveBehavior(this.settings);
      this._redirectsEnabled = !deferRedirect;
      this._syncRootAttributes();

      if (this._redirectsEnabled && this.effective.enabled && this.effective.blockUrls) {
        this.checkAndRedirect();
      }

      if (this.effective.enabled && this.effective.hideUi) {
        this.scanDocument();
      } else {
        this.clearHiddenMarkers();
      }
    }

    /**
     * Synchronizes root <html> data attributes that gate CSS rules.
     */
    _syncRootAttributes() {
      const root = this.doc && this.doc.documentElement;
      if (!root) {
        return;
      }
      root.dataset.shortsBlockerEnabled = String(this.effective.enabled);
      root.dataset.shortsBlockerHideUi = String(this.effective.hideUi);
      root.dataset.shortsBlockerBlockUrls = String(this.effective.blockUrls);
    }

    /**
     * Checks the current (or provided) URL and redirects if it matches a blocked Shorts route.
     *
     * @param {string} [candidateUrl] Optional URL override; defaults to win.location.href.
     * @returns {boolean} True if a redirect was triggered.
     */
    checkAndRedirect(candidateUrl) {
      const currentUrl =
        candidateUrl || (this.win.location ? this.win.location.href : "");
      if (!currentUrl) {
        return false;
      }

      this._lastUrl = currentUrl;
      const targetUrl = this.resolveRedirect(currentUrl, this.settings);
      if (!targetUrl || targetUrl === currentUrl) {
        return false;
      }

      this.logger.info("Redirecting blocked YouTube Shorts URL", {
        from: currentUrl,
        to: targetUrl,
        redirectMode: this.effective.redirectMode,
      });
      this.navigate(targetUrl, { replace: true });
      return true;
    }

    /**
     * Records a localized Shorts label discovered from a structurally verified
     * Shorts element (e.g. a /shorts/ link or Shorts SVG icon) so channel tabs,
     * filter chips, and placeholder shelves match in any YouTube locale.
     *
     * @param {string|null|undefined} rawLabel Candidate label text.
     */
    _harvestShortsLabel(rawLabel) {
      const normalized = normalizeLabel(rawLabel);
      if (normalized && normalized.length <= 32) {
        this._shortsLabels.add(normalized);
      }
    }

    /**
     * Checks whether a normalized label matches a known or dynamically discovered
     * localized YouTube Shorts label.
     *
     * @param {string} normalized Normalized lowercase label.
     * @returns {boolean} True if it matches a Shorts label.
     */
    _isShortsLabel(normalized) {
      return Boolean(normalized) && this._shortsLabels.has(normalized);
    }

    /**
     * Scans the document (or subtree) and marks dynamically rendered Shorts
     * elements with data-shorts-blocker-hidden="true". Markers on elements that
     * no longer match (e.g. cards recycled by YouTube for regular videos) are removed.
     *
     * @param {ParentNode} [root=this.doc] Root node to scan.
     * @returns {number} Count of elements newly marked hidden during this scan.
     */
    scanDocument(root = this.doc) {
      if (!this.effective.enabled || !this.effective.hideUi || !root) {
        return 0;
      }

      let newlyHidden = 0;
      const matched = new Set();
      const hideElement = (el) => {
        if (!el) {
          return;
        }
        matched.add(el);
        if (el.getAttribute(HIDDEN_ATTR) !== "true") {
          el.setAttribute(HIDDEN_ATTR, "true");
          newlyHidden += 1;
        }
      };

      // 1. Sidebar & mini-guide entries identified via /shorts href, Shorts SVG icon, or localized label.
      // Never hide subscribed channel links (/@..., /channel/..., /c/..., /user/...) that happen to share the name.
      for (const entry of root.querySelectorAll(GUIDE_ENTRY_SELECTOR)) {
        const anchor = entry.querySelector("a");
        const href = anchor ? anchor.getAttribute("href") || "" : "";
        const isChannelHref = /^(?:https?:\/\/(?:www\.)?youtube\.com)?\/(?:@|channel\/|c\/|user\/)/i.test(href);
        if (isChannelHref) {
          continue;
        }
        const anchorTitle = anchor ? normalizeLabel(anchor.getAttribute("title")) : "";
        const anchorAria = anchor ? normalizeLabel(anchor.getAttribute("aria-label")) : "";
        const entryTitle = normalizeLabel(entry.getAttribute("title"));
        const entryAria = normalizeLabel(entry.getAttribute("aria-label"));
        const labelEl = entry.querySelector("yt-formatted-string.title, .title, span.title");
        const labelText = labelEl ? normalizeLabel(labelEl.textContent) : "";
        const text = normalizeLabel(entry.textContent);
        const isShortsHref = /^(?:https?:\/\/(?:www\.)?youtube\.com)?\/shorts(?:\/|\?|$)/i.test(href);
        const isStructuralMatch = isShortsHref || hasShortsIcon(entry);

        if (isStructuralMatch) {
          this._harvestShortsLabel(labelText || anchorTitle || anchorAria || entryTitle || entryAria);
        }

        if (
          isStructuralMatch ||
          this._isShortsLabel(anchorTitle) ||
          this._isShortsLabel(anchorAria) ||
          this._isShortsLabel(entryTitle) ||
          this._isShortsLabel(entryAria) ||
          this._isShortsLabel(labelText) ||
          this._isShortsLabel(text)
        ) {
          hideElement(entry);
        }
      }

      // 2. Short cards and shelves identified structurally via /shorts/ links, lockups, or Shorts badges.
      // Runs before tabs/chips so any localized shelf title is harvested first.
      // Never hide containers that also hold regular /watch videos (such as search result sections).
      const shortMarkers = root.querySelectorAll(
        'a[href*="/shorts/"], ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, ytd-thumbnail-overlay-time-status-renderer[overlay-style="SHORTS"]'
      );
      for (const marker of shortMarkers) {
        const shelf = marker.closest(SHELF_CONTAINER_SELECTOR);
        if (shelf && !shelf.querySelector('a[href^="/watch"]')) {
          const titleEl = shelf.querySelector(SHELF_TITLE_SELECTOR);
          if (titleEl) {
            this._harvestShortsLabel(titleEl.textContent);
          }
          hideElement(shelf);
          const richSection = shelf.closest("ytd-rich-section-renderer");
          if (richSection && !richSection.querySelector('a[href^="/watch"]')) {
            hideElement(richSection);
          }
          continue;
        }

        const card = marker.closest(CARD_CONTAINER_SELECTOR);
        if (card) {
          hideElement(card);
        }
      }

      // 3. Shelves and rich sections marked [is-shorts], carrying the Shorts icon, or matching a Shorts title.
      for (const shelf of root.querySelectorAll(
        `${SHELF_CONTAINER_SELECTOR}, ytd-rich-section-renderer`
      )) {
        if (shelf.hasAttribute("is-shorts")) {
          const titleEl = shelf.querySelector(SHELF_TITLE_SELECTOR);
          if (titleEl) {
            this._harvestShortsLabel(titleEl.textContent);
          }
          hideElement(shelf);
          const richSection = shelf.closest("ytd-rich-section-renderer");
          if (richSection) {
            hideElement(richSection);
          }
          continue;
        }
        if (shelf.querySelector('a[href^="/watch"]')) {
          continue;
        }
        const titleEl = shelf.querySelector(SHELF_TITLE_SELECTOR);
        const iconMatch = hasShortsIcon(shelf);
        if (iconMatch && titleEl) {
          this._harvestShortsLabel(titleEl.textContent);
        }
        if (iconMatch || (titleEl && this._isShortsLabel(normalizeLabel(titleEl.textContent)))) {
          hideElement(shelf);
          const richSection = shelf.closest("ytd-rich-section-renderer");
          if (richSection && !richSection.querySelector('a[href^="/watch"]')) {
            hideElement(richSection);
          }
        }
      }

      // 4. Channel page Shorts tabs (matches known and dynamically harvested localized labels).
      for (const tab of root.querySelectorAll(CHANNEL_TAB_SELECTOR)) {
        const tabTitle = normalizeLabel(tab.getAttribute("tab-title"));
        const text = normalizeLabel(tab.textContent);
        if (this._isShortsLabel(tabTitle) || this._isShortsLabel(text)) {
          hideElement(tab);
        }
      }

      // 5. Search / Home feed Shorts filter chips.
      for (const chip of root.querySelectorAll(CHIP_SELECTOR)) {
        if (this._isShortsLabel(normalizeLabel(chip.textContent))) {
          hideElement(chip);
        }
      }

      // 6. Unhide stale markers on elements YouTube recycled for non-Shorts content.
      for (const el of root.querySelectorAll(`[${HIDDEN_ATTR}="true"]`)) {
        if (!matched.has(el)) {
          el.removeAttribute(HIDDEN_ATTR);
        }
      }

      return newlyHidden;
    }

    /**
     * Removes all dynamic hidden markers added by scanDocument().
     */
    clearHiddenMarkers() {
      if (!this.doc) {
        return;
      }
      for (const el of this.doc.querySelectorAll(`[${HIDDEN_ATTR}="true"]`)) {
        el.removeAttribute(HIDDEN_ATTR);
      }
    }

    /**
     * Handles YouTube SPA navigation and browser history events.
     */
    _handleNavigationEvent() {
      if (this._redirectsEnabled && this.effective.enabled && this.effective.blockUrls) {
        if (this.checkAndRedirect()) {
          return;
        }
      }
      if (this.effective.enabled && this.effective.hideUi) {
        this._scheduleScan();
      }
    }

    /**
     * Resolves the clicked anchor element from a MouseEvent, supporting both
     * Shadow DOM composed paths and Shorts lockup card wrappers.
     *
     * @param {MouseEvent} event Click event.
     * @returns {HTMLAnchorElement|null} Matching anchor element, if any.
     */
    _findClickedAnchor(event) {
      const path =
        typeof event.composedPath === "function" ? event.composedPath() : [];

      for (const node of path) {
        if (!node || typeof node !== "object") {
          continue;
        }
        const tag = typeof node.tagName === "string" ? node.tagName.toUpperCase() : "";
        if (tag === "BUTTON" || tag === "YT-ICON-BUTTON") {
          return null;
        }
        if (tag === "A" && typeof node.getAttribute === "function" && node.getAttribute("href")) {
          return node;
        }
      }

      const target = event.target;
      if (target && typeof target.closest === "function") {
        if (target.closest("button, yt-icon-button")) {
          return null;
        }
        const directAnchor = target.closest("a[href]");
        if (directAnchor) {
          return directAnchor;
        }
        const lockup = target.closest(
          "ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, ytd-reel-item-renderer"
        );
        if (lockup) {
          return lockup.querySelector('a[href^="/shorts/"]');
        }
      }

      return null;
    }

    /**
     * Intercepts unmodified primary clicks on Shorts links before YouTube's
     * SPA router navigates into the Shorts player. In "home" mode the click is
     * blocked and the user stays on the current page; in "watch" mode the link
     * opens in the standard player while preserving Back history.
     *
     * @param {MouseEvent} event Capture-phase click event.
     */
    _handleClick(event) {
      if (
        !this._redirectsEnabled ||
        !this.effective.enabled ||
        !this.effective.blockUrls ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const anchor = this._findClickedAnchor(event);
      if (!anchor) {
        return;
      }

      const rawHref = anchor.getAttribute("href");
      if (!rawHref) {
        return;
      }

      const baseUrl =
        (this.win.location && this.win.location.origin && this.win.location.origin !== "null"
          ? this.win.location.origin
          : "https://www.youtube.com");
      const redirectUrl = this.resolveRedirect(rawHref, this.settings, baseUrl);
      if (!redirectUrl) {
        return;
      }

      event.preventDefault();
      event.stopImmediatePropagation();

      if (this.effective.redirectMode !== "watch") {
        this.logger.info("Blocked click on YouTube Shorts link; staying on current page", {
          href: rawHref,
        });
        return;
      }

      const currentHref = this.win.location ? this.win.location.href : "";
      if (redirectUrl !== currentHref) {
        this.logger.info("Opening YouTube Shorts link in standard player", {
          href: rawHref,
          to: redirectUrl,
        });
        this.navigate(redirectUrl, { replace: false });
      }
    }

    /**
     * Responds to DOM mutations by verifying URL changes and scheduling a
     * batched DOM scan.
     */
    _handleMutations() {
      if (!this.effective.enabled) {
        return;
      }

      const currentUrl = this.win.location ? this.win.location.href : "";
      if (
        this._redirectsEnabled &&
        this.effective.blockUrls &&
        currentUrl &&
        currentUrl !== this._lastUrl
      ) {
        if (this.checkAndRedirect(currentUrl)) {
          return;
        }
      }

      if (this.effective.hideUi) {
        this._scheduleScan();
      }
    }

    /**
     * Coalesces rapid DOM mutations into a single batched scan.
     */
    _scheduleScan() {
      if (this._pendingTimeout !== null) {
        return;
      }

      this._pendingTimeout = this.win.setTimeout(() => {
        this._pendingTimeout = null;
        this.scanDocument();
      }, 100);
    }

    /**
     * Stops observing DOM changes and detaches all registered event listeners.
     */
    close() {
      if (!this._started) {
        return;
      }
      this._started = false;

      this.win.removeEventListener("yt-navigate-start", this._onNavigate, true);
      this.win.removeEventListener("yt-navigate-finish", this._onNavigate, true);
      this.win.removeEventListener("popstate", this._onNavigate, true);
      this.win.removeEventListener("pageshow", this._onNavigate, true);
      this.doc.removeEventListener("click", this._onClick, true);

      if (this._observer) {
        this._observer.disconnect();
        this._observer = null;
      }
      if (this._pendingTimeout !== null) {
        this.win.clearTimeout(this._pendingTimeout);
        this._pendingTimeout = null;
      }
    }
  }

  ns.HIDDEN_ATTR = HIDDEN_ATTR;
  ns.ShortsDomBlocker = ShortsDomBlocker;
})(globalThis);
