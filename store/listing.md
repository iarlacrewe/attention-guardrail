# Attention Guardrail — Store Listing Reference

> Use this file when filling out the Chrome Web Store and Firefox AMO submission forms.

---

## Extension Name

Attention Guardrail

## Short Description (≤132 characters)

Track screen time by website in Chrome, block distractions, and read X one post at a time with an optional daily limit.

## Detailed Description

In Chrome, see how much time you spend on each website today, yesterday, over the last seven days, or across all recorded days. The report stays on your device. You can also block websites and read your X feed one post at a time.

**How it works**

• Choose a session size when opening For You or Following on X Home.
• Read one post at a time. Repost, Bookmark, Like and Dislike use X’s native controls. Next skips without sending feedback.
• Set an optional daily post limit across sessions. It resets at local midnight.
• In Chrome, export screen time, blocked visits and a 90-day website timeline as JSON.
• Settings and activity records stay in your browser profile.

**Settings**

Click the toolbar icon to open Settings. Review screen time by website, set a daily post limit, block websites, choose a theme, and clear session data or browsing activity.

**Keyboard shortcuts**

• J or ↓: next post
• K or ↑: previous post
• O: open the post in a background tab
• S: bookmark
• X: not interested

---

## Category

**Chrome Web Store:** Productivity
**Firefox AMO:** Privacy & Security (or Productivity if available)

## Tags

focus, productivity, digital wellbeing, screen time, feed control, intentional browsing

---

## Single Purpose Description

> Required by Chrome Web Store. This justifies the extension's access patterns.

Help people manage browsing distractions by measuring time spent on websites, blocking selected domains, and setting limits on X.

The extension does not use a browser-action popup because clicking the toolbar icon opens the full Settings page — the same experience Chrome provides via the context-menu "Options" entry. This avoids duplicating UI and gives users a richer settings surface (theme control, daily limit configuration, session data management) that would not fit in a small popup frame.

---

## Permission Justifications

### `storage`
Stores settings, daily counts, session snapshots, website time totals, and blocked visits locally. No data leaves the browser.

### `tabs`
Used to manage tabs and measure time spent on websites.
1. When the user clicks the toolbar icon, Attention Guardrail queries open tabs to check if the Settings page is already open (to re-focus it rather than opening a duplicate).
2. The "Close tab" action in the daily-limit modal removes the current tab via `tabs.remove`.
3. The `Open` action opens the focused post in an inactive background tab via `tabs.create` (same window when available).
4. To resume an unfinished session only after its original tab has closed, Attention Guardrail checks which tab IDs are still open via `tabs.query`. Only numeric tab IDs are compared.
5. In Chrome, the extension reads the focused tab’s URL to record time by hostname and check for blocked sites. The local timeline stores hostnames and visit times for 90 days. Activity records exclude full URLs.

### `idle` and `alarms`
After five minutes without input, the extension counts time only when Chrome reports unmuted audio in the focused tab. It pauses on screen lock and saves totals every minute.

### Host permissions (`*://*.x.com/*`, `*://*.twitter.com/*`)
Content scripts run only on X / Twitter pages to apply the focus layer, manage session state, and support user-initiated feed actions such as Bookmark, Like and Dislike using native page context.

---

## Privacy Practices

### Data Use Disclosures (Chrome Web Store)

| Question | Answer |
|----------|--------|
| Does the extension collect personally identifiable information? | No |
| Does the extension collect health information? | No |
| Does the extension collect financial and payment information? | No |
| Does the extension collect authentication information? | No |
| Does the extension collect personal communications? | No |
| Does the extension collect location data? | No |
| Does the extension collect web history? | No |
| Does the extension collect user activity? | No* |
| Does the extension collect website content? | No |

\* Website screen time, blocked visits, and post counts stay in local browser storage.

### Firefox Data Collection Permissions
`data_collection_permissions.required: ["none"]`

---

## Privacy Policy URL

`https://github.com/iarlacrewe/attention-guardrail/blob/main/docs/privacy-policy.md`

---

## Screenshots

Use the [Lantern Store assets](../store-assets/README.md). The 1280×800 screenshots use synthetic data.

| File | Shows |
|------|-------|
| `private-settings.png` | Screen time by website and the daily post limit |
| `focused-reader.png` | A single focused post and its actions |
| `session-boundary.png` | Choosing a session size |
| `website-boundary.png` | A blocked website |

---

## Support URL

GitHub Issues: `https://github.com/iarlacrewe/attention-guardrail/issues`

## Homepage URL

`https://github.com/iarlacrewe/attention-guardrail`
