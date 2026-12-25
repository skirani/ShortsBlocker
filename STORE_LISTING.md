# Chrome Web Store Listing Copy

Use the text below when publishing **ShortsBlocker for YouTube** on the Chrome Web Store Developer Dashboard.

---

## Short Description (`manifest.json` — 107 / 132 chars)

> Blocks YouTube Shorts by hiding Shorts shelves, cards, and navigation links and redirecting Shorts URLs.

---

## Full Store Description

```text
Block YouTube Shorts cleanly—without bloat, tracking, or unnecessary permissions.

WHAT IT DOES
• Hides all YouTube Shorts UI automatically when enabled: homepage & subscription Shorts shelves, Shorts cards in search and recommendations, the left sidebar / mini-sidebar Shorts button, channel Shorts tabs, and Shorts filter chips—while leaving regular videos untouched.
• Works across English and non-English YouTube locales.
• Choose how direct or shared /shorts/ links behave:
  1. Redirect to Home page (default) — never opens the Shorts player.
  2. Open in standard player — opens /shorts/<id> in the regular /watch?v=<id> player.
• Instant pause/resume from the toolbar popup with an "OFF" badge indicator—no page reload required.

PRIVACY & MINIMAL PERMISSIONS (100% TRANSPARENT)
ShortsBlocker only asks for the bare minimum needed to work—nothing more:
• Storage ("storage"): Saves only your 2 preferences (on/off and redirect mode) in your Chrome profile.
• YouTube access ("youtube.com" only): Needed solely to hide Shorts elements on YouTube pages and redirect /shorts/ URLs.

What ShortsBlocker NEVER does:
✗ Never runs on or reads any website other than youtube.com.
✗ Never requests tabs, browsing history, cookies, bookmarks, or broad host permissions.
✗ Zero analytics, zero tracking, zero ads, zero external network requests.
✗ 100% source-available—inspect every line of code and manifest.json on GitHub:
  https://github.com/skirani/ShortsBlocker
```

---

## Developer Dashboard — Privacy Tab Justifications

### Single Purpose Description
> Blocks YouTube Shorts by hiding Shorts UI elements on YouTube pages and redirecting YouTube Shorts URLs to either the YouTube Home page or the standard YouTube video player.

### Permission Justifications
- **`storage`**: Used solely to store and synchronize the user's two extension preferences (`enabled` and `redirectMode`) between the toolbar popup, background service worker, and active YouTube tabs.
- **Host / Content Script (`https://www.youtube.com/*`, `https://youtube.com/*`)**: Required to inject the content stylesheet and DOM observer that hide Shorts UI elements and intercept `/shorts/` navigations exclusively on YouTube. No other domains are accessed.
- **Remote Code**: `No` — all code is packaged directly inside the extension bundle.
- **User Data Usage**: Certify that no user data is collected, transmitted, or sold.
- **Privacy Policy URL**: `https://github.com/skirani/ShortsBlocker/blob/main/PRIVACY.md`
