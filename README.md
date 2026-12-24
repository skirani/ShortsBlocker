# ShortsBlocker for YouTube

A lightweight, zero-dependency Chrome Extension (Manifest V3) that blocks YouTube Shorts on desktop.

## Features

- **Zero-flash UI hiding**: Removes Shorts shelves, Short video cards (Home, Subscriptions, Search, Watch sidebar, History, Playlists), the sidebar Shorts link, channel Shorts tabs, and Shorts filter chips.
- **Direct & SPA URL blocking**: Intercepts clicks and navigations to `/shorts`, `/shorts/<id>`, and `/<channel>/shorts` before the Shorts player opens.
- **Configurable redirect target**: Choose between redirecting Shorts URLs to the **YouTube Home** page (`/`) or opening them in the **Standard Video Player** (`/watch?v=<id>`).
- **Instant toggle**: Pause or customize blocking from the toolbar popup; changes apply immediately to all open YouTube tabs without reloading.
- **Minimal permissions**: Only requests `storage` to save your preferences.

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
```
