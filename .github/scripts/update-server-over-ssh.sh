#!/usr/bin/env bash
# The Update the server button's last step: signs in to the server with the
# button's key and asks it to update to a commit. On the server that key may
# do nothing else (deploy/update-from-github.sh), and the server is known by
# its own key, so a stand-in server is refused.
#   .github/scripts/update-server-over-ssh.sh <commit>
# From GitHub secrets: HYPLUG_SERVER (its address), HYPLUG_SERVER_KEY (the
# button's key), HYPLUG_SERVER_HOST_KEY (the server's own public key). From
# variables, when not the usual: HYPLUG_SERVER_USER (root), HYPLUG_SERVER_PORT
# (22). deploy/github-update-setup.sh prints them.
set -euo pipefail
commit=$1

say() {
  if [[ -n ${GITHUB_STEP_SUMMARY:-} ]]; then printf '### %s\n\n%s\n' "$1" "$2" >>"$GITHUB_STEP_SUMMARY"; fi
}
fail() {
  echo "::error title=$1::$2"
  say "$1" "$2"
}

missing=()
for name in HYPLUG_SERVER HYPLUG_SERVER_KEY HYPLUG_SERVER_HOST_KEY; do
  [[ -n ${!name:-} ]] || missing+=("$name")
done
if ((${#missing[@]} > 0)); then
  fail "The server's details are not saved in GitHub" "Missing secrets: ${missing[*]}. Nothing was changed on the server. Run sh deploy/github-update-setup.sh on the server once, and save what it prints under Settings > Secrets and variables > Actions."
  exit 1
fi
user=${HYPLUG_SERVER_USER:-root}
port=${HYPLUG_SERVER_PORT:-22}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
umask 077
printf '%s\n' "$HYPLUG_SERVER_KEY" | tr -d '\r' >"$work/key"
known=$HYPLUG_SERVER
if [[ $port != 22 ]]; then known="[$HYPLUG_SERVER]:$port"; fi
printf '%s %s\n' "$known" "$(printf '%s\n' "$HYPLUG_SERVER_HOST_KEY" | tr -d '\r' | head -n 1)" >"$work/known_hosts"

status=0
ssh -i "$work/key" -p "$port" \
  -o IdentitiesOnly=yes -o BatchMode=yes \
  -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$work/known_hosts" -o GlobalKnownHostsFile=/dev/null \
  -o ConnectTimeout=30 -o ServerAliveInterval=30 -o ServerAliveCountMax=10 -o LogLevel=ERROR \
  "$user@$HYPLUG_SERVER" "update $commit" || status=$?

case $status in
  0) say "HyPlug $(cat VERSION) is on the server" "The server runs ${commit:0:7}, the newest main, and HyPlug answered. Open tabs show \"HyPlug $(cat VERSION) is ready: reload to use it\" within a few minutes." ;;
  255) fail "Could not sign in to the server" "Nothing was changed on the server. Check that the server is on, that HYPLUG_SERVER is its address, and that the three secrets are what sh deploy/github-update-setup.sh printed (run it again for new ones). A message above about the host key means the server's own key differs from HYPLUG_SERVER_HOST_KEY: if the server was not replaced, do not go on." ;;
  64) fail "The server refused the request" "Nothing was changed on the server. Its copy of HyPlug may be too old for the button: run sh deploy/update-server.sh there once." ;;
  *) fail "The update did not finish" "The lines above, under Update the server, say why. If it stopped before the line Restarting what changed..., HyPlug kept running the version it had (an AI worker stopped just before it is started again by the update). If Settings > System still shows the AI worker as Stopped, run on the server: docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml start ai-worker. If HyPlug did not answer afterwards, the uptime monitor emails you as well; see Keeping it up to date in docs/playbooks/deploy-to-a-server.md to go back to the previous version." ;;
esac
exit "$status"
