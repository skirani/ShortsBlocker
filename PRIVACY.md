# Privacy Policy & Permissions — ShortsBlocker for YouTube

**Last updated:** December 2026

ShortsBlocker for YouTube is built on a strict principle of minimal permissions and complete transparency.

## Data Collection

**ShortsBlocker collects, transmits, and sells zero user data.**

- No analytics, telemetry, crash reporting, or tracking pixels.
- No external network requests (`fetch`, `XMLHttpRequest`, `WebSocket`, or third-party scripts/CDNs).
- No access to your YouTube account, watch history, cookies, passwords, or browsing history.
- No remote code execution—every line of code is bundled locally inside the extension and readable in this repository.

## What Is Stored (and Where)

The extension stores **only** your two preferences using Chrome's built-in `chrome.storage` API:

1. `enabled` (`true` / `false`) — whether blocking is currently active or paused.
2. `redirectMode` (`"home"` / `"watch"`) — whether direct `/shorts/` links redirect to YouTube Home or open in the standard video player.

These two values stay inside your Chrome profile (and sync across your own signed-in Chrome browsers if Chrome Sync is enabled). They are never sent to the developer or any third party.

## Permissions Explained

You can verify the exact permissions in [manifest.json](manifest.json):

| Permission / Scope | Why It Is Needed | What It Cannot Do |
|---|---|---|
| `storage` | Saves and syncs your two toggle preferences (`enabled` and `redirectMode`) across open YouTube tabs and the popup. | Cannot read files, cookies, passwords, or data from any other extension or site. |
| Content script on `https://www.youtube.com/*` and `https://youtube.com/*` | Hides YouTube Shorts UI elements on the page and redirects `/shorts/` URLs. *(This causes Chrome to display: "Read and change your data on youtube.com".)* | Cannot run on or read any website other than `youtube.com`. |

### Permissions Intentionally NOT Requested
- No `host_permissions` for any other site
- No `tabs`, `activeTab`, `history`, `bookmarks`, `cookies`, `webNavigation`, `webRequest`, or `scripting` permissions

## Contact

If you have questions about privacy or permissions, please open an issue at <https://github.com/skirani/ShortsBlocker/issues>.
