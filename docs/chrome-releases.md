# Chrome releases

GitHub Actions runs type checks, unit tests, and Chromium browser tests. Successful pushes to the default branch and tags matching `v<version>` also produce a Chrome ZIP and SHA-256 checksum. Download the artifact from the workflow run. Its name includes the version and the source commit. Require the `verify` check in the repository's branch rules before merging to the default branch.

On macOS, extract the downloaded workflow artifact and verify the extension ZIP in Terminal from that directory.

```sh
shasum -a 256 -c attention-guardrail-chrome-v*.zip.sha256
```

For unpacked testing, extract the verified extension ZIP and select its directory in `chrome://extensions`. To update an existing unpacked installation, keep the same directory, replace its files, then click **Reload** on its extension card and refresh X.

## Private automatic updates

Use a **Private** Chrome Web Store listing with the Google account used on the target Mac in the publisher's trusted testers list. The Store signs the extension, and Chrome checks for updates automatically. GitHub builds the package. Chrome gets updates from the Store. [Chrome distribution](https://developer.chrome.com/docs/extensions/how-to/distribute) · [Private listing visibility](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution)

The publisher first creates the item and submits the verified ZIP in the Developer Dashboard with Private visibility. Once Google approves it, install it on the Mac with the trusted tester account. A Store installation may use a different extension ID from an unpacked prototype. Chrome keeps storage per extension, so confirm what needs carrying over before switching.

The Store item ID is `abomaefamfkfjjdjljpmoggpnnonjafh`.

### Enable automated submissions

1. Wait for the first release to be published. In the Store Developer Dashboard, copy the publisher ID from the active publisher account.
2. Enable the Chrome Web Store API in your Google Cloud project and follow Google's [OAuth setup](https://developer.chrome.com/docs/webstore/using-api). Use the publisher account to authorize the `https://www.googleapis.com/auth/chromewebstore` scope. For a durable refresh token, use a production consent configuration. Google expires tokens from external apps in Testing after seven days for this scope.
3. In GitHub **Settings → Environments**, create `chrome-web-store`. Restrict deployment to tags matching `v*` and keep release tags under maintainer control. Set the environment variable `CWS_PUBLISHER_ID` and environment secrets `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, and `CWS_REFRESH_TOKEN`.
4. In **Settings → Secrets and variables → Actions → Variables**, set the repository variable `CHROME_WEB_STORE_ENABLED` to `true`. Leave this unset while the first submission is under review.

### Release an update

Bump the Chrome manifest and package versions together. Merge the change into the default branch, then push a matching tag such as `v1.2.2` on that commit. CI runs the checks, builds the ZIP, and confirms the checksum before submitting the package to the existing Store item. Google reviews the update before it can reach Chrome. Regular branch pushes and pull requests do not submit updates.

Check the Store dashboard for the review and publication result. On Mac Chrome, confirm that the installed Store copy receives the new version and retains its settings. If an update regresses, disable submissions by clearing the repository variable and use the Store rollback option if available, or submit the previous working code with a new version number.
