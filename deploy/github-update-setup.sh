#!/bin/sh
# Once, on the server, to turn on the Update the server button on GitHub
# (docs/playbooks/deploy-to-a-server.md, "The Update button on GitHub").
#   sh deploy/github-update-setup.sh
# Makes a key that can only update HyPlug (the server runs
# deploy/update-from-github.sh for it, whatever it asks), lets it in, and
# prints what to save in GitHub. The key is not kept on the server. Run it
# again to replace the key: the old one stops working.
set -eu
cd "$(dirname "$0")/.."
here=$(pwd)
host_key_file=${SSH_HOST_KEY_FILE:-/etc/ssh/ssh_host_ed25519_key.pub}
label=hyplug-github-update

if [ ! -f deploy/update-from-github.sh ]; then
  echo "deploy/update-from-github.sh is missing: run sh deploy/update-server.sh first." >&2
  exit 1
fi
if [ ! -r "$host_key_file" ]; then
  echo "This server's SSH key ($host_key_file) cannot be read: run this as root." >&2
  exit 1
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
ssh-keygen -q -t ed25519 -N "" -C "$label" -f "$work/key"

umask 077
mkdir -p "$HOME/.ssh"
chmod 700 "$HOME/.ssh"
keys=$HOME/.ssh/authorized_keys
touch "$keys"
chmod 600 "$keys"
# The earlier button key goes; every other key stays.
grep -v " $label\$" "$keys" >"$work/kept" || true
{
  cat "$work/kept"
  printf 'command="sh %s/deploy/update-from-github.sh",restrict %s\n' "$here" "$(cat "$work/key.pub")"
} >"$work/keys"
cat "$work/keys" >"$keys"

address=$(hostname -I 2>/dev/null | awk '{print $1}' || true)
[ -n "$address" ] || address="<the server's IP address, from your provider's page>"
cat <<EOF
Done: the button's key is let in, and can only update HyPlug.

Now in GitHub: your HyPlug repository > Settings > Secrets and variables >
Actions > New repository secret. Add these three (name, then the value):

1. HYPLUG_SERVER
$address

2. HYPLUG_SERVER_KEY (all the lines below, BEGIN and END included)
$(cat "$work/key")

3. HYPLUG_SERVER_HOST_KEY
$(cat "$host_key_file")

The key is not kept on this server: once it is saved in GitHub, clear this
screen (type clear).
EOF
user=$(id -un)
if [ "$user" != root ]; then
  echo "This server signs in as $user: also add, under the Variables tab, HYPLUG_SERVER_USER = $user"
fi
