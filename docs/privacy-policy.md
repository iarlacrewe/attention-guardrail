# Attention Guardrail privacy policy

Attention Guardrail keeps its settings and activity records in your browser profile.

- **Feed settings and sessions.** The extension stores session and daily limits, usage counts, and the post identifiers needed to resume a session.
- **Blocked websites.** The extension stores the domains you choose. It requests Chrome site access for a domain when you add it.
- **Activity history.** Chrome records time on HTTP and HTTPS websites in the active tab of the focused window. After five minutes without input, the extension counts only a focused tab playing unmuted audio. It reads Chrome’s sound and mute indicators without capturing audio. Screen lock pauses tracking. Incognito and background tabs are excluded. The extension stores the hostname, time interval, time zone offset, and active duration in 15-minute totals. It also stores counts of blocked visits and a per-tab timer for the current X visit. The extension keeps totals until you clear them.
- **Website timeline.** Chrome keeps the order, hostname, start and end times, duration and time zone offset of active visits for 90 local calendar days. The extension removes older detail as it runs.
- **Export and deletion.** In Settings, **Export JSON** downloads a local copy of the timeline, screen time and blocked-visit counts. **Clear history** deletes the stored activity records. Downloaded copies remain until you delete them.

The extension reads tab URLs to identify websites, resume feed sessions, and enforce blocks. Activity history excludes full URLs, paths, search terms, page titles, and page content. The extension keeps activity on your device without cloud sync or analytics.

Explicit actions on X use its native controls and may cause X to send its usual requests.

Chrome Web Store updates do not send your settings or activity history to the developer. Storage belongs to the extension ID; moving from an unpacked prototype to a different Store ID is a one-time migration. Updates to the same Store installation retain its local storage.

Questions: [GitHub issues](https://github.com/iarlacrewe/attention-guardrail/issues). Keep account details and activity records out of public issues.
