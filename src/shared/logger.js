/**
 * @fileoverview Structured logging helper shared across content, popup, and
 * background contexts without relying on global mutable state.
 */
(function initLoggerModule(globalScope) {
  "use strict";

  const ns = (globalScope.ShortsBlocker = globalScope.ShortsBlocker || {});

  /**
   * Numeric severity map for structured log filtering.
   * @readonly
   * @enum {number}
   */
  const LOG_LEVELS = Object.freeze({
    debug: 10,
    info: 20,
    warn: 30,
    error: 40,
    silent: 100,
  });

  /**
   * Emits structured log records to an injected console-compatible sink.
   */
  class StructuredLogger {
    /**
     * Creates a structured logger instance.
     *
     * @param {object} [options] Logger configuration.
     * @param {string} [options.component="ShortsBlocker"] Logical component name.
     * @param {keyof typeof LOG_LEVELS} [options.level="warn"] Minimum log level.
     * @param {Console} [options.sink=console] Output sink implementing warn/error/info/debug.
     */
    constructor({ component = "ShortsBlocker", level = "warn", sink = console } = {}) {
      this.component = component;
      this.level = level in LOG_LEVELS ? level : "warn";
      this.sink = sink;
    }

    /**
     * Updates the minimum severity threshold for emitted logs.
     *
     * @param {keyof typeof LOG_LEVELS} level New severity level.
     */
    setLevel(level) {
      if (level in LOG_LEVELS) {
        this.level = level;
      }
    }

    /**
     * Emits a structured log record if its severity meets the configured threshold.
     *
     * @param {"debug"|"info"|"warn"|"error"} level Severity level.
     * @param {string} message Human-readable summary.
     * @param {Record<string, unknown>} [context] Optional structured metadata.
     */
    log(level, message, context) {
      if (LOG_LEVELS[level] < LOG_LEVELS[this.level]) {
        return;
      }

      const record = {
        timestamp: new Date().toISOString(),
        level,
        component: this.component,
        message,
      };
      if (context !== undefined) {
        record.context = context;
      }

      const writer =
        typeof this.sink[level] === "function"
          ? this.sink[level].bind(this.sink)
          : typeof this.sink.log === "function"
            ? this.sink.log.bind(this.sink)
            : null;

      if (writer) {
        writer(`[${this.component}]`, record);
      }
    }

    /**
     * Logs a debug message.
     *
     * @param {string} message Log message.
     * @param {Record<string, unknown>} [context] Optional metadata.
     */
    debug(message, context) {
      this.log("debug", message, context);
    }

    /**
     * Logs an informational message.
     *
     * @param {string} message Log message.
     * @param {Record<string, unknown>} [context] Optional metadata.
     */
    info(message, context) {
      this.log("info", message, context);
    }

    /**
     * Logs a warning message.
     *
     * @param {string} message Log message.
     * @param {Record<string, unknown>} [context] Optional metadata.
     */
    warn(message, context) {
      this.log("warn", message, context);
    }

    /**
     * Logs an error message.
     *
     * @param {string} message Log message.
     * @param {Record<string, unknown>} [context] Optional metadata.
     */
    error(message, context) {
      this.log("error", message, context);
    }
  }

  ns.LOG_LEVELS = LOG_LEVELS;
  ns.StructuredLogger = StructuredLogger;
})(globalThis);
