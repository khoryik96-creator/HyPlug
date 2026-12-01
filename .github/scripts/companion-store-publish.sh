#!/usr/bin/env bash
# Sends the LinkedIn companion's store package to the Chrome Web Store for
# review (docs/playbooks/chrome-web-store.md): signs in as the publisher's
# service account, uploads the zip to the item and submits it. Google
# reviews it; once approved, Chrome updates everyone's companion.
#
#   companion-store-publish.sh <linkedin-companion-store.zip>
#
# From the environment (the repository's Actions secret and variables):
#   CWS_SERVICE_ACCOUNT_KEY  the service account's JSON key (a secret)
#   CWS_PUBLISHER_ID         the publisher's id
#   CWS_ITEM_ID              the item's id (32 letters)
# Without any of them it says so and does nothing; with only some, it fails
# (a name mistyped would otherwise pass unseen). Google's answer is shown
# when it refuses. CWS_API and CWS_TOKEN_URL point it elsewhere (its tests).
set -euo pipefail

zip=${1:?usage: companion-store-publish.sh <linkedin-companion-store.zip>}
api=${CWS_API:-https://chromewebstore.googleapis.com}
token_url=${CWS_TOKEN_URL:-https://oauth2.googleapis.com/token}
scope=https://www.googleapis.com/auth/chromewebstore

missing=()
for name in CWS_SERVICE_ACCOUNT_KEY CWS_PUBLISHER_ID CWS_ITEM_ID; do
  [[ -n ${!name:-} ]] || missing+=("$name")
done
if ((${#missing[@]} == 3)); then
  echo "The Chrome Web Store is not set up for this repository (CWS_SERVICE_ACCOUNT_KEY, CWS_PUBLISHER_ID, CWS_ITEM_ID): nothing sent."
  exit 0
fi
if ((${#missing[@]})); then
  echo "The Chrome Web Store is half set up: ${missing[*]} missing (the repository's Actions secrets and variables)." >&2
  exit 1
fi
[[ -f $zip ]] || { echo "No package at $zip" >&2; exit 1; }
item="$api/v2/publishers/$CWS_PUBLISHER_ID/items/$CWS_ITEM_ID"

b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }

# A token for the store's API: a JWT signed with the service account's key.
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
umask 077
email=$(jq -r '.client_email // empty' <<<"$CWS_SERVICE_ACCOUNT_KEY")
jq -r '.private_key // empty' <<<"$CWS_SERVICE_ACCOUNT_KEY" >"$work/key.pem"
if [[ -z $email || ! -s $work/key.pem ]]; then
  echo "CWS_SERVICE_ACCOUNT_KEY is not a service account's JSON key (client_email, private_key)." >&2
  exit 1
fi
now=$(date +%s)
header=$(printf '{"alg":"RS256","typ":"JWT"}' | b64url)
claims=$(jq -cn --arg iss "$email" --arg scope "$scope" --arg aud "$token_url" --argjson iat "$now" \
  '{iss: $iss, scope: $scope, aud: $aud, iat: $iat, exp: ($iat + 600)}' | tr -d '\n' | b64url)
signature=$(printf '%s.%s' "$header" "$claims" | openssl dgst -sha256 -sign "$work/key.pem" | b64url)
if ! answer=$(curl -sS --fail-with-body -X POST "$token_url" \
  --data-urlencode 'grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer' \
  --data-urlencode "assertion=$header.$claims.$signature"); then
  echo "Google refused the service account's sign-in: $answer" >&2 # its error, never a token
  exit 1
fi
token=$(jq -r '.access_token // empty' <<<"$answer")
[[ -n $token ]] || { echo "Google gave no token for the service account." >&2; exit 1; }
printf 'header = "Authorization: Bearer %s"\n' "$token" >"$work/auth" # kept out of the command line

# Upload, waiting while the store reads it.
echo "Uploading $(basename "$zip") to item $CWS_ITEM_ID…"
if ! reply=$(curl -sS --fail-with-body -K "$work/auth" -X POST -H 'Content-Type: application/zip' \
  --data-binary "@$zip" "$api/upload/v2/publishers/$CWS_PUBLISHER_ID/items/$CWS_ITEM_ID:upload"); then
  echo "The store refused the package: $reply" >&2
  exit 1
fi
state=$(jq -r '.uploadState // empty' <<<"$reply")
for _ in $(seq 1 20); do
  [[ $state == IN_PROGRESS ]] || break
  sleep "${CWS_POLL_SECONDS:-15}"
  if ! reply=$(curl -sS --fail-with-body -K "$work/auth" "$item:fetchStatus"); then
    echo "The store could not say how the package is: $reply" >&2
    exit 1
  fi
  state=$(jq -r '.lastAsyncUploadState // .uploadState // empty' <<<"$reply")
done
if [[ $state != SUCCEEDED ]]; then
  echo "The store did not take the package (upload state: ${state:-none}):" >&2
  echo "$reply" >&2
  exit 1
fi

# Submit it for review; published once approved.
echo "Submitting it for review…"
if ! reply=$(curl -sS --fail-with-body -K "$work/auth" -X POST -H 'Content-Type: application/json' -d '{}' "$item:publish"); then
  echo "The store refused to submit it for review: $reply" >&2
  exit 1
fi
echo "$reply"
echo "Sent: Google reviews it, then Chrome updates every companion from the store."
