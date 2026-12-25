# ShortsBlocker for YouTube

A lightweight, zero-dependency Chrome Extension (Manifest V3) that blocks YouTube Shorts.

## How It Works

When **Enable ShortsBlocker** is turned on, all Shorts UI across YouTube (shelves, video cards, recommendations, sidebar link, channel Shorts tab, and filter chips) is hidden automatically.

For direct or shared `/shorts/` links, choose one of two mutually exclusive behaviors:

1. **Open in standard player**: Redirects `/shorts/<id>` links to the regular `/watch?v=<id>` video player.
2. **Redirect to Home page** *(default)*: Never opens Shorts and redirects straight to YouTube Home (`/`).

## Privacy & Minimal Permissions

ShortsBlocker is built for complete transparency and requests only the strict minimum needed to work:

| Requested | Purpose |
|---|---|
| `storage` | Saves only your 2 settings (`enabled`, `redirectMode`) inside Chrome—no install warning. |
| `youtube.com` content script | Hides Shorts UI and redirects `/shorts/` links exclusively on `youtube.com`. |

- **Zero access to any other website** (no broad `host_permissions`).
- **No** `tabs`, `history`, `cookies`, `bookmarks`, `webNavigation`, or `webRequest` permissions.
- **Zero telemetry, zero tracking, and zero external network requests**—verify directly in [manifest.json](manifest.json) or read the full [Privacy Policy](PRIVACY.md).

## Install in Chrome (Load Unpacked)

No build step or external packages are required.

1. Open Chrome and go to `chrome://extensions`.
2. Turn on **Developer mode** in the top-right corner.
3. Click **Load unpacked**.
4. Select the cloned repository directory (`path/to/ShortsBlocker`).
5. Pin **ShortsBlocker for YouTube** to your toolbar if you want quick access to toggles.

## Running Automated Tests

The test suite runs against real Chromium DOM APIs (`MutationObserver`, CSS `:has()`, click interception) inside an isolated temporary Chrome profile:

```bash
python3 tests/run_tests.py
# Include live YouTube DOM smoke checks (requires internet access):
python3 tests/run_tests.py --live
```

## License

Licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). Commercial use is not permitted without explicit permission from the copyright holder.

```text
Required Notice: Copyright 2026 Sushmitha Kirani (https://github.com/skirani/ShortsBlocker)
```
