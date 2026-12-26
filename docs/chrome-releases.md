# Chrome releases

**PR candidate → automated tests → signed-in X and screenshot review → merge → Store API submission.** Main never rebuilds the release. Google’s review and Chrome’s update delivery follow submission.

## Before merge

Chrome displays the release label from `version_name` (for example, `v1.4` for base `1.4.0`). The numeric `version` identifies the exact build for updates.

Branch CI runs typecheck, unit tests, release-promotion tests and the installed Chromium fixture suite. It stamps the Chrome version as `<base version>.<CI run number>` before testing, so routine builds increment automatically. The candidate artifact contains the ZIP, SHA-256 checksum and `candidate.json` with source commit, source tree, version and CI run. The three-part base version stays in the source manifests and package.json. Build numbers over 65535 stop packaging rather than producing an invalid Chrome version.

From the clean PR checkout on the Mac, use the retained dedicated X profile:

```sh
PLAYWRIGHT_BROWSERS_PATH="$PWD/.local-testing/browsers" \
  .local-testing/venv/bin/python scripts/chrome_release.py prepare \
  --profile .local-testing/manual-testing-profile \
  --output .local-testing/review-<commit>
```

This downloads the successful CI candidate for the current HEAD, records a pending `release/live-x` status and runs `e2e/live_x_smoke.py` without intercepting X requests. A failure records a failed status. Keep at least four views available for Home, Next and fresh posts on return from native routes. The check preserves existing counts and does not send engagement.

Review all screenshots in the output’s `smoke` directory. Confirm the focused post, native composer, four navigation icons and their alignment, action order/spacing, readable long posts, native routes and media controls. Then record approval:

```sh
.local-testing/venv/bin/python scripts/chrome_release.py approve \
  --output .local-testing/review-<commit> --screenshots-reviewed
```

Approval rechecks the clean checkout, CI source, ZIP checksum and successful smoke receipt. Only the maintainer’s success status can authorize publishing. Any new commit needs a new candidate and live check. Require both `verify` and `release/live-x`, with the PR up to date with main, before merge. The development agent runs this sequence as part of normal verification; no always-on Mac runner or exported login is required.

## After merge

`Publish verified Chrome candidate` runs automatically on a main push. It finds the merged internal PR, reads the maintainer’s latest signed-in status, verifies its candidate came from successful branch CI, and compares the PR source tree with the merged tree. It downloads the same artifact and verifies the checksum and manifest before passing the ZIP to the Store API. There is no rebuild, version change, release tag or manual publishing dispatch.

Direct main pushes, missing or failed live checks, changed merge content, foreign candidates and checksum mismatches stop submission. Store submissions are serialized. Retrying an already submitted version is harmless; a newer Store version or another pending review stops the job instead of replacing that review. Retry the failed publishing run after Google finishes the pending review.

Rejected or cancelled submissions stop for dashboard review. The job reports Google’s returned submission state and fails on an unexpected state.

## One-time GitHub setup

The existing Store item is `abomaefamfkfjjdjljpmoggpnnonjafh`. Keep its identity and configured visibility when publishing updates.

- Protect main with required checks `verify` and `release/live-x`, strict up-to-date branches, and PR-only changes.
- Restrict the `chrome-web-store` environment to the `main` branch. Remove the old `v*` tag policy.
- Keep environment variable `CWS_PUBLISHER_ID` and secrets `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, `CWS_REFRESH_TOKEN`.
- Set repository variable `CHROME_WEB_STORE_ENABLED=true`. Clear it to stop automatic submissions.
- Use production OAuth consent for durable authorization. Google expires refresh tokens from external apps in Testing after seven days for this scope. [OAuth setup](https://developer.chrome.com/docs/webstore/using-api)

For a read-only credential and publication check, run **Verify Chrome extension** with `store_status_only=true`. That maintenance dispatch only reads status; it never uploads or publishes. Normal releases require no dispatch.

## Local sign-in and private evidence

Install Node, Python and Playwright as described in the README. For initial sign-in, run `e2e/live_x_smoke.py` with the inner candidate ZIP, `--run-id`, a fresh private `--output`, a dedicated `--profile` and `--manual-login`. Sign in in Chrome for Testing, then press Enter. Subsequent runs reuse that profile with `--non-interactive`. Do not copy cookies, automate the everyday Chrome profile or switch the dedicated profile between regular Chrome and Chrome for Testing. Close its browser before another run.

Screenshots, captured DOM, console logs and login stay local. GitHub receives only the candidate run ID and ZIP checksum in the commit status. Fixture screenshots are separate from signed-in evidence.

X’s rebuilt client uses pinned timeline identifiers, native post frames, textarea composers and SVG sprites. Regression fixtures cover these separately from legacy markup. The live check requires a focused post, native action icons, hidden rails/docks, neutral wheel input and matching single increments on Next. It also checks native Explore, settings, profile, detail, search, overlays and media routes. Native pages leave quotas unchanged; returning Home may count a newly displayed post once.

## Install once, then receive updates

Once the approved release is published, install the existing Store item with a trusted tester account. Disable the unpacked copy to avoid overlapping controls. Storage belongs to the extension ID; an unpacked prototype with a different ID needs a one-time data/settings migration. Subsequent Store updates keep that Store ID and its local storage. Verify a second published version arrives automatically and retains limits, blocked sites and activity. [Chrome update behavior](https://developer.chrome.com/docs/extensions/reference/manifest/version)

For recovery, stop submissions by clearing the enable flag. Use the Store rollback control if available, or publish the previous working code as a higher-version candidate through the same pre-merge gate. Keep local validation records linked to the source commit, CI run and checksum.
