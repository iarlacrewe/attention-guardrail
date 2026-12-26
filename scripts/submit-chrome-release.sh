#!/usr/bin/env bash
set -euo pipefail

archive=${1:?Pass the verified Chrome ZIP path or --status-only}
: "${CWS_PUBLISHER_ID:?Set the Chrome Web Store publisher ID}"
: "${CWS_CLIENT_ID:?Set the OAuth client ID}"
: "${CWS_CLIENT_SECRET:?Set the OAuth client secret}"
: "${CWS_REFRESH_TOKEN:?Set the OAuth refresh token}"

item="publishers/${CWS_PUBLISHER_ID}/items/abomaefamfkfjjdjljpmoggpnnonjafh"
api=https://chromewebstore.googleapis.com

token=$(curl --silent --show-error --fail --max-time 30 \
  --data-urlencode 'grant_type=refresh_token' \
  --data-urlencode "client_id=${CWS_CLIENT_ID}" \
  --data-urlencode "client_secret=${CWS_CLIENT_SECRET}" \
  --data-urlencode "refresh_token=${CWS_REFRESH_TOKEN}" \
  https://oauth2.googleapis.com/token | jq -er '.access_token | strings | select(length > 0)')
if [[ ${GITHUB_ACTIONS:-} == true ]]; then
  printf '::add-mask::%s\n' "$token"
fi

store_request() {
  curl --silent --show-error --fail --max-time 90 --oauth2-bearer "$token" "$@"
}

status=$(store_request "$api/v2/$item:fetchStatus")
if [[ $archive == --status-only ]]; then
  jq '{publishedItemRevisionStatus, submittedItemRevisionStatus, takenDown, warned}' <<< "$status"
  exit 0
fi

version=$(python3 -c 'import json,sys,zipfile; print(json.loads(zipfile.ZipFile(sys.argv[1]).read("manifest.json"))["version"])' "$archive")
decision=$(printf '%s' "$status" | python3 "$(dirname "$0")/chrome_release.py" store-decision --version "$version")
if [[ $decision == already-submitted ]]; then
  printf 'Chrome version %s is already published or submitted.\n' "$version"
  exit 0
fi

upload=$(store_request --header 'Content-Type: application/zip' --data-binary "@$archive" \
  "$api/upload/v2/$item:upload")
state=$(jq -er '.uploadState' <<< "$upload")

for ((attempt=0; attempt<24; attempt++)); do
  if [[ $state != IN_PROGRESS ]]; then break; fi
  sleep 5
  status=$(store_request "$api/v2/$item:fetchStatus")
  state=$(jq -er '.lastAsyncUploadState' <<< "$status")
done

if [[ $state != SUCCEEDED ]]; then
  printf 'Chrome Web Store upload did not succeed (state: %s). Check the Developer Dashboard.\n' "$state" >&2
  exit 1
fi

submission=$(store_request --header 'Content-Type: application/json' \
  --data '{"publishType":"DEFAULT_PUBLISH"}' "$api/v2/$item:publish")
state=$(jq -er '.state' <<< "$submission")
case "$state" in
  PENDING_REVIEW|PUBLISHED|PUBLISHED_TO_TESTERS) printf 'Chrome Web Store submission state: %s\n' "$state" ;;
  *) printf 'Unexpected Store submission state: %s. Check the Developer Dashboard.\n' "$state" >&2; exit 1 ;;
esac
