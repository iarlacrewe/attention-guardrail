# Aire architecture

Aire is a Manifest V3 extension. X renders the posts, videos, composer, and feed. Aire decides which Home post can be read, gives it a reading area, and provides a small set of controls around it.

```mermaid
flowchart LR
    X["Native X DOM"] --> Page["Content script"]
    Page --> Session["Session engine"]
    Session --> Worker["Extension service worker"]
    Worker --> Storage["Chrome storage"]
```

## Page integration

| Responsibility | Source | What it does |
| --- | --- | --- |
| Identify X posts and actions | `src/adapters/x-dom.ts`, `src/adapters/x-adapter.ts` | Recognizes both supported X markup variants, resolves canonical post IDs, and scopes actions to the primary post instead of a nested quote. |
| Manage X chrome | `src/content/x-home.ts` | Curates the sidebar and Home tabs independently of post recognition. |
| Lay out a focused post | `src/content/x-reader.ts` | Keeps the native post in its existing X row. When X uses a positioned virtual row, projects that row into the reader. Mounts the action bar directly in the document body so a virtual row cannot clip it. |
| Render actions and metrics | `src/content/x-post-controls.ts`, `src/content/x-icons.ts` | Shows the post's timestamp and available views, renders the toolbar, and delegates trusted user actions to the current native control. Reads geometry, groups, transforms, and paint properties from X's live SVGs using a restricted set of SVG elements and attributes. Uses text when X has no matching SVG. |
| Coordinate the session | `src/content/index.ts`, `src/core/deck-engine.ts` | Handles session prompts, route changes, identity changes, limits, and progression. One observer gates recycled posts immediately and batches broader reconciliation. |

The reader leaves post identity, media, and links with X. Tall posts scroll inside the focused post, including with keyboard focus. Resizing or expanding the composer recalculates the reading space. A short window can scroll enough to reach the reader. As the reader advances it moves X’s scroll container along with the active row so the virtual timeline loads more posts. The tabs and composer stay in place. At a batch boundary, Next waits up to 1.2 seconds for new rows after advancing the timeline, without replaying feedback. Changing the focused post clears the old reader styles. On profile, search, and detail pages the reader is removed and the native page scrolls normally. Supported signed-in X routes retain the Home, Search, Settings and Profile sidebar. Search opens native Explore. Account settings retain their native columns, and settings routes omit the usage panel to leave space for their content. Rebuilding Home navigation also restores the active post’s controls. On Home, `src/adapters/x-surface.ts` checks the active column for Home tabs, a timeline marker or a composer above the feed. A missing switcher leaves reading and Next available. Ambiguous pages and posts stay gated with automatic recovery and Retry. Both For You and Following remain subject to limits.

The route policy in `src/content/x-routes.ts` permits Home, native Explore/search, settings, profiles, posts/media, composer and display controls. Unsupported app routes use `location.replace` to return Home on direct entry and SPA navigation. Authentication/recovery routes remain native, and non-app subdomains such as docs and API hosts are untouched. The policy is inactive when the extension is disabled. Media viewers reserve space for the sidebar. Native media, composer, advanced search and display overlays hide the usage panel so it cannot cover their content.

When X renders multiple distinct posts in one timeline row, the reader scrolls their shared container and highlights one action target at a time. The last reply supplies the shared progress key so removing the parent leaves the rest of the conversation actionable, including at the cap. The reader records individual member IDs in memory for revisiting posts after the limit. Quotes and adjacent rows are separate from this grouping.

Like and Dislike use X's native actions and advance after success. The action order is Repost, Bookmark, Like, Dislike, Next. Next advances without sending feedback. Bookmark, Repost, and Share delegate to the native controls when present. Changing posts pauses the previous post's media, and a playback guard pauses media that starts inside a gated post. When X leaves the view count out of Home, the Views link opens the original post. The Dislike glyph is bundled so it's available before X renders the native menu.

## Storage and tracking

- **Post allowance.** The engine counts a canonical post once per session. The service worker owns daily allowance and session persistence. It leases sessions to a specific tab and document, and serializes the reservation, commit, and acknowledgement of a view. This protects the cap against simultaneous tabs and lets a charged post be recovered after an interrupted presentation.
- **Activity.** On Chrome, the worker samples the focused window's active tab on navigation, tab, audio, mute, window focus, and idle changes. Until Chrome sends its first window focus event, the worker also checks focus once a second while counting to catch a missed initial app switch. After five minutes without input, only an audible, unmuted foreground tab counts. Screen lock always pauses tracking. The worker checkpoints elapsed time each minute and splits it into local 15-minute intervals by hostname. Settings ranks websites by duration and charts blocked visits and X usage by time of day. Older hourly records still load. The X panel reads the current visit and calendar-week totals for X alone.
- **Site blocking.** Chrome declarative rules redirect top-level navigations for domains the user grants and adds. The extension's local blocked page reports attempts, which the worker deduplicates by tab and document.
- **Timeline.** The same foreground intervals feed a separate extension-local IndexedDB store. Each local day has a hostname dictionary and compact spans. Contiguous time on one hostname merges across checkpoints. The worker prunes detail older than 90 calendar days on startup, day changes and export. The settings-only JSON download includes ordered visits and the existing activity totals. Historical totals have no inferred visits.
- **Privacy.** Settings, limits, and activity stay in the browser profile. Session leases and ownership use session storage. X processes native actions. The extension adds no analytics backend.

## Verification and delivery

Run `npm run typecheck`, `npm test`, and `npm run release:chrome`. The Chromium suite installs the built Manifest V3 extension and uses deterministic fixtures for X's supported DOM variants. It checks short and tall posts, virtual rows, DOM remounts, explicit actions, playback, quota recovery, and activity settings. CI versions and packages candidates before merge. The Mac validates the exact ZIP on signed-in X; screenshot review records the required `release/live-x` status. Merging submits that same ZIP only when its source tree matches the merged tree. See [Chrome releases](chrome-releases.md).

The fixtures can prove layout and extension behavior against the modeled DOM. A signed-in desktop Chrome smoke test is still needed for X rollout variants and live native menu behavior.

At the daily limit, automatic recovery can present the first committed post that is available on the initial feed scan. A post that X has yet to load can remain hidden until the allowance resets.

Home keeps recommendations and other auxiliary modules hidden while limits restrict the feed to previously viewed posts. Profile, search, and detail routes remain readable after the Home allowance is exhausted.

Non-post Grok promotions can occupy virtual feed rows without ad wrappers. Home hides those prompts while preserving cells containing post permalinks or the composer.
