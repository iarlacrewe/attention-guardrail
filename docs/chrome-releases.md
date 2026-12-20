# Chrome releases

GitHub Actions runs type checks, unit tests, and Chromium tests with the installed extension against controlled fixtures. A successful branch push produces a **candidate** ZIP and SHA-256 checksum, so a PR's exact package can be checked on live X before merge. Its artifact name includes the version and source commit. Store submission still requires a tested default-branch candidate. Require the `verify` check in the repository's branch rules before merging.

## Validate a candidate on signed-in X

Run the smoke test on the exact candidate ZIP before recommending the build for install or submitting it to the Store. Confirm that the Home and native-route screenshots match the intended layout. Keep the screenshots and the browser profile local because they can contain account information. Keep the CI link and the successful receipt with the handoff. If signed-in testing is unavailable or fails, report the candidate as unverified on live X.

On a desktop test machine, install the Playwright dependencies from the README. Use a dedicated browser profile so the X login can be reused. Run this command from the checkout for the candidate's commit:

```sh
python3 e2e/live_x_smoke.py /path/to/attention-guardrail-chrome-v1.3.0.zip \
  --run-id 123456789 --profile "$HOME/.attention-guardrail-test-chrome" \
  --output /path/to/new-private-smoke-results --manual-login
```

`--manual-login` opens Chrome for Testing for manual sign-in, then attaches Playwright after you press Enter. Close that dedicated browser before another run. On later runs, replace `--manual-login` with `--non-interactive` and keep the same `--profile` and Playwright browser installation. The profile retains X authentication and a fixed unpacked-extension directory so the extension's counters also persist. Automated launches use the macOS keychain used by manual Chrome, rather than Playwright's mock keychain. Do not switch this profile between regular Chrome and Chrome for Testing.

The smoke test checks the native post and composer, tabs, navigation icons and labels, native typography, equal action-icon spacing, hidden distractions, neutral wheel input, and single session/daily increments on Next. It also works with an active session or a new session smaller than ten posts because of the remaining daily allowance. Allow at least four available views for Home, Next and possible fresh posts when returning from native routes. Failures save a screenshot, DOM and console log locally; `receipt.json` is created only after success. The check also visits native Explore, Explore settings, account settings, profile, detail, search, advanced search, profile photos, composer and display controls at desktop and compact sizes, checks the four-item sidebar and hidden native rails, and checks that a direct unsupported URL redirects Home. Native pages must leave counters unchanged; a refreshed Home may charge one newly displayed post, with matching session/daily increments and no repeat charge. Review all success screenshots before handoff. The fixture suite deliberately breaks the page to verify that these assertions catch regressions.

On macOS, extract the downloaded workflow artifact and verify the extension ZIP in Terminal from that directory.

```sh
shasum -a 256 -c attention-guardrail-chrome-v*.zip.sha256
```

For unpacked testing, extract the verified extension ZIP and select its directory in `chrome://extensions`. To update an existing unpacked installation, keep the same directory, replace its files, then click **Reload** on its extension card and refresh X.

## Private automatic updates

Use a **Private** Chrome Web Store listing with the Google account used on the target Mac in the publisher's trusted testers list. The Store signs the extension, and Chrome checks for updates automatically. GitHub builds the package. Chrome gets updates from the Store. [Chrome distribution](https://developer.chrome.com/docs/extensions/how-to/distribute) · [Private listing visibility](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution)

The publisher first creates the item and submits a candidate that passed the live smoke test in the Developer Dashboard with Private visibility. Once Google approves it, install it on the Mac with the trusted tester account. A Store installation may use a different extension ID from an unpacked prototype. Chrome keeps storage per extension, so confirm what needs carrying over before switching.

The Store item ID is `abomaefamfkfjjdjljpmoggpnnonjafh`.

### Enable automated submissions

1. Wait for the first release to be published. In the Store Developer Dashboard, copy the publisher ID from the active publisher account.
2. Enable the Chrome Web Store API in your Google Cloud project and follow Google's [OAuth setup](https://developer.chrome.com/docs/webstore/using-api). Use the publisher account to authorize the `https://www.googleapis.com/auth/chromewebstore` scope. For a durable refresh token, use a production consent configuration. Google expires tokens from external apps in Testing after seven days for this scope.
3. In GitHub **Settings → Environments**, create `chrome-web-store`. Restrict deployment to tags matching `v*` and keep release tags under maintainer control. Set the environment variable `CWS_PUBLISHER_ID` and environment secrets `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, and `CWS_REFRESH_TOKEN`.
4. In **Settings → Secrets and variables → Actions → Variables**, set the repository variable `CHROME_WEB_STORE_ENABLED` to `true`. Leave this unset while the first submission is under review.

### Release an update

Bump the Chrome manifest and package versions together, then merge to the default branch. Run the live smoke test and review its screenshots. Push the matching version tag on the tested commit. Dispatch **Verify Chrome extension** against that tag with the contents of `receipt.json` as `live_smoke_receipt`. The submission job checks that the receipt points to a successful default-branch run for that exact commit and that the tested SHA-256 matches the candidate downloaded for submission. Google reviews the update before it can reach Chrome.

Check the Store dashboard for the review and publication result. On Mac Chrome, confirm that the installed Store copy receives the new version and retains its settings. If an update regresses, disable submissions by clearing the repository variable and use the Store rollback option if available, or submit the previous working code with a new version number.
