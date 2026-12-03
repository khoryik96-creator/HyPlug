#!/bin/sh
# The only thing the Update the server button's key may do on the server.
# deploy/github-update-setup.sh lets the key in with this as its command, so
# whatever the key asks, this runs instead. It accepts one request,
# "update <commit>" (a commit of main), and runs update-server.sh for it.
#
# GitHub shows the run's output to anyone who opens the repository (it is
# public), so the web address is left out of what this prints; the server's
# address and key are GitHub secrets, hidden there.
set -eu
cd "$(dirname "$0")/.."

refuse() {
  echo "$1: nothing done. This key only updates HyPlug (update <commit>)." >&2
  exit 64
}

request=${SSH_ORIGINAL_COMMAND:-}
case $request in
  "update "*) commit=${request#update } ;;
  *) refuse "Not an update" ;;
esac
# Exactly 40 of 0-9 a-f: no spaces, no new lines, nothing else to run.
case $commit in
  *[!0-9a-f]* | "") refuse "Not a commit" ;;
esac
[ "${#commit}" -eq 40 ] || refuse "Not a commit"

domain=""
if [ -f deploy/.env ]; then
  domain=$(sh deploy/env-value.sh HP_DOMAIN deploy/.env || true)
fi
hide_address() {
  if [ -z "$domain" ]; then
    cat
  else
    sed "s/$(printf '%s' "$domain" | sed 's/[][\.*^$/]/\\&/g')/(your web address)/g"
  fi
}

status_file=$(mktemp)
trap 'rm -f "$status_file"' EXIT
{
  status=0
  sh deploy/update-server.sh "$commit" 2>&1 || status=$?
  echo "$status" >"$status_file"
} | hide_address
status=$(cat "$status_file")
if [ "$status" = 0 ]; then
  echo "HyPlug $(cat VERSION) is running."
fi
exit "$status"
