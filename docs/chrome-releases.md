# Chrome releases

GitHub Actions runs type checks, unit tests, and Chromium browser tests. Successful pushes to the default branch and tags matching `v<version>` also produce a Chrome ZIP and SHA-256 checksum. Download the artifact from the workflow run. Its name includes the version and the source commit. Require the `verify` check in the repository's branch rules before merging to the default branch.

On macOS, extract the downloaded workflow artifact and verify the extension ZIP in Terminal from that directory.

```sh
shasum -a 256 -c attention-guardrail-chrome-v*.zip.sha256
```

For unpacked testing, extract the verified extension ZIP and select its directory in `chrome://extensions`. To update an existing unpacked installation, keep the same directory, replace its files, then click **Reload** on its extension card and refresh X.

## Private automatic updates

Use a **Private** Chrome Web Store listing with the Google account used on the target Mac in the publisher's trusted testers list. The Store signs the extension, and Chrome checks for updates automatically. A private GitHub artifact alone does not deliver updates to Chrome. [Chrome distribution](https://developer.chrome.com/docs/extensions/how-to/distribute) · [Private listing visibility](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution)

The publisher first creates the item and submits the verified ZIP in the Developer Dashboard with Private visibility. Once Google approves it, install it on the Mac with the trusted tester account. A Store installation may use a different extension ID from an unpacked prototype. Chrome keeps storage per extension, so confirm what needs carrying over before switching.

For subsequent releases, bump the Chrome manifest and package versions together, merge through the verification check, and push the matching tag. Submit the tag's verified ZIP to that same Store item. Exercise the next approved update on the Mac to verify delivery and settings retention. [Chrome Web Store publishing API](https://developer.chrome.com/docs/webstore/using-api)

Once the private item exists and the first updates are verified, API submission can be enabled with credentials in a protected GitHub environment and limited to verified release artifacts. ZIP packaging currently requires no credentials and performs no Store submission.
