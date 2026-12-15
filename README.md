# Attention Guardrail

Attention Guardrail helps you reduce distractions while browsing. It gives X Home a one-post-at-a-time view, blocks websites you choose, and records local activity so you can see when distractions tend to happen.

| Input | Action |
| --- | --- |
| Scroll down or press `↓` | Advance without feedback |
| Scroll up or press `↑` | Return to the previous post without feedback |
| Click the post’s native **Like** button | Like the post and advance once X confirms the change |
| Click **Not interested** | Send X's feedback and advance |

The default cap is 20 posts a day across sessions. It resets at midnight. Choose a session size when you open **For You** or **Following**. A vertical gesture advances one post at a time. Long posts scroll within the current card before you can move on. Horizontal swipes leave the feed in place.

If X's feedback action is unavailable, the current post stays in view. If the next post hasn't loaded yet after a successful decision, scroll down or press `↓` to continue without sending feedback again.

## Website blocking and activity

Open settings from the extension’s toolbar icon. Under **Blocked websites**, enter a domain such as `reddit.com`. Grant site access if Chrome asks. The block covers the domain and its subdomains. The block screen links back to settings, where you can remove a site.

**Activity history** charts blocked visits and active time on X across recorded days, grouped by the local time of day. It excludes background tabs and pauses counting when Chrome reports inactivity. Use **Export CSV** to download the full history or **Clear history** to reset it. The browser keeps the activity data on your device. See the [privacy policy](docs/privacy-policy.md).

## Install on Chrome

1. Unzip the Chrome package into a folder you can keep.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder containing `manifest.json`.
4. Reload [X Home](https://x.com/home) and start a session in **For You** or **Following**.

If you already use the original FocusDeck, disable it in Chrome while using this build to avoid overlapping controls. To upgrade an unpacked Attention Guardrail installation, replace the files in the same folder, click **Reload** on its extension card, and refresh X. See [Chrome releases](docs/chrome-releases.md) for release packaging and the private auto-update route.

## Build and test from source

Use Node.js 22 or later and Python 3.11 or later.

```sh
npm ci
npm run typecheck
npm test
npm run build:chrome
python3 -m pip install playwright==1.62.0
python3 -m playwright install chromium
npm run test:e2e
```

The browser tests load `dist/chrome` into an isolated Chromium profile. All X requests are intercepted by a local test fixture. They exercise the keyboard, trackpad wheel events, native control selection, unavailable actions, and daily limits without touching a real account. `CHROME_EXECUTABLE` can point at an installed Chrome for Testing binary.

When Chrome cannot launch, `FEED_BROWSER=firefox-fixture npm run test:e2e` runs the same behavioral scenarios against the built scripts in Firefox, with Chrome messaging and storage emulated. Install that browser with `python3 -m playwright install firefox` first. This mode exercises real browser rendering and trusted inputs, while Chromium verifies loading the Manifest V3 extension itself.

Based on [FocusDeck](https://github.com/makeavish/FocusDeck) at revision `526db0db9fba4b29518bdfabc663c56f4eb54ef5`. The upstream MIT license is included in `LICENSE`.
