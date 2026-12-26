# Attention Guardrail privacy policy

Attention Guardrail keeps its settings and activity records in your browser profile.

- **Feed settings and sessions.** The extension stores session and daily limits, usage counts, and the post identifiers needed to resume a session.
- **Blocked websites.** The extension stores the domains you choose. It requests Chrome site access for a domain when you add it.
- **Activity history.** The extension records 15-minute totals for blocked visits and active time on X. A row contains a domain, local time interval, and time or count. It also keeps an active-time total associated with the tab for the current X visit. It excludes background tabs, pauses when Chrome detects inactivity, and skips incognito tabs. The extension reads the active tab's URL to decide whether it is on X and keeps only the domain for these totals. You can clear your history in settings.

The extension reads tab details to resume feed sessions, identify blocked navigations, and determine whether the active tab is on X. It keeps no copy of full browsing URLs, post text, or sign-in information in activity history. There is no analytics server or cloud sync.

Explicit actions on X use its native controls and may cause X to send its usual requests.

Chrome Web Store updates do not send your settings or activity history to the developer. Storage belongs to the extension ID; moving from an unpacked prototype to a different Store ID is a one-time migration. Updates to the same Store installation retain its local storage.

Questions: [GitHub issues](https://github.com/iarlacrewe/attention-guardrail/issues). Keep account details and activity records out of public issues.
