# Aire

Aire helps you reduce distractions while browsing. It gives X Home a one-post-at-a-time view, blocks websites you choose, and records local activity so you can see when distractions tend to happen.

| X Home control | Action |
| --- | --- |
| **Like** | Like the post and advance once X confirms |
| **Dislike** | Send X’s Not interested feedback and advance |
| **Next** | Advance without feedback |

When X connects posts in a conversation, they appear together and count as one post. The highlight and **Post 1 of 2** label show which post the controls affect. Like, Dislike or use Next on each in order before moving on.

The post’s action row is ordered Repost, Bookmark, Like, Dislike, Next. The posting time and available view count sit above the row. Open the post’s three-dot menu for Share. Wheel and trackpad input leave the feed on the same post. A post taller than the viewport can be read by scrolling inside the post. If X is still loading another post, use **Next** to try again.

Supported signed-in X pages keep Home, Search, Settings and Profile in the sidebar. Search opens X’s native Explore page and search field. Direct links to profiles, posts/media, search, settings, the composer and display controls remain available. Other app sections redirect to Home. Login and account-recovery flows stay native.

The default cap is 20 posts a day across sessions. It resets at midnight. Choose a session size when you open **For You** or **Following**. X Home is the only page that counts towards the post limits. On X you can see your post counts, active time in the current tab’s visit, and total active time this calendar week.

## Design previews

See the [Aire artwork and screenshot instructions](store-assets/README.md) for the Store listing and Settings header.

## Website blocking and activity

Open settings from the extension’s toolbar icon. Under **Blocked websites**, enter a domain such as `reddit.com`. Grant site access if Chrome asks. The block covers the domain and its subdomains. The block screen links back to settings, where you can remove a site.

**Screen time** ranks websites by time in Chrome’s focused tab. Choose today, yesterday, the last seven calendar days, or all recorded time. Tracking starts when the extension runs. After five minutes without input, the focused tab keeps counting only while Chrome reports unmuted audio. This includes audio-only playback. Chrome’s sound indicator can linger briefly after a pause or stay on when a player mutes a live stream. Muting the tab itself disables the audio exception. Locking the screen or switching apps pauses tracking. If Chrome misses the first app switch, the timer can include about one extra second. Incognito tabs and browser pages are excluded.

The report groups `www.example.com` with `example.com` and lists `docs.example.com` separately. X and Twitter share the `x.com` total. **Browsing activity** shows the time of day for blocked visits and X usage, including older hourly records. **Export JSON** under **Browsing activity** downloads all recorded screen-time and blocked-visit totals, plus an ordered timeline for today and the previous 89 local calendar days. The export includes every period regardless of the selected filter. Each visit has a hostname, UTC start and end timestamps, duration in milliseconds and time zone offset in minutes (UTC minus local time). Older totals cannot reconstruct past visits.

**Clear history** deletes both reports and the timeline from this browser. Downloaded files remain on your device. See the [privacy policy](docs/privacy-policy.md).

## Install on Chrome

1. Unzip the Chrome package into a folder you can keep.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder containing `manifest.json`.
4. Reload [X Home](https://x.com/home) and start a session in **For You** or **Following**.

If you already use the original FocusDeck, disable it in Chrome while using this build to avoid overlapping controls. To upgrade an unpacked Aire installation, replace the files in the same folder, click **Reload** on its extension card, and refresh X. See [Chrome releases](docs/chrome-releases.md) for release packaging and the private auto-update route.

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

Run the [pre-merge signed-in X check](docs/chrome-releases.md#before-merge) on the exact CI candidate before handoff. After screenshot review, record the required live check; merging submits that same ZIP automatically. Fixtures cannot detect changes to the live X client.

For the first X sign-in, use `--manual-login` with a dedicated `--profile`. Reuse that same profile and Chrome for Testing installation with `--non-interactive` afterward. Private test profiles and captures can be kept under the ignored `.local-testing/` directory.

When Chrome cannot launch, `FEED_BROWSER=firefox-fixture npm run test:e2e` runs the same behavioral scenarios against the built scripts in Firefox, with Chrome messaging and storage emulated. Install that browser with `python3 -m playwright install firefox` first. This mode exercises real browser rendering and trusted inputs, while Chromium verifies loading the Manifest V3 extension itself.

Based on [FocusDeck](https://github.com/makeavish/FocusDeck) at revision `526db0db9fba4b29518bdfabc663c56f4eb54ef5`. The upstream MIT license is included in `LICENSE`.

## Architecture

See the [architecture overview](docs/architecture.md) for the reader, native X actions, local tracking, and verification.
