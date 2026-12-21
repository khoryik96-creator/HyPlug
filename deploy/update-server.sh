#!/bin/sh
# On the server: get the latest version and restart what changed in it.
#   sh deploy/update-server.sh
# Your data is kept (the database, files and backups live in Docker volumes and
# the backups folder). Settings come from deploy/.env (see
# docs/playbooks/deploy-to-a-server.md).
#
# Given a commit (the Update the server button on GitHub sends the one CI
# passed on), it goes to that version of main exactly, and only while the
# server is on main: a server set back to an earlier version on purpose stays
# there.
#   sh deploy/update-server.sh <commit>
#
# The base images, and the images used as they are (the database, the HTTPS
# front), are fetched afresh once a week (the first update after a week since
# the last time) or when asked, so their security fixes come in:
#   sh deploy/update-server.sh --fresh-images [<commit>]
# Other updates build on the images already here, so one that leaves a part
# as it was (the AI worker, usually) leaves it running: a recorded call goes on
# being read through the update.
set -eu
cd "$(dirname "$0")/.."

if [ ! -f deploy/.env ]; then
  echo "deploy/.env is missing: create it first (docs/playbooks/deploy-to-a-server.md)." >&2
  exit 1
fi

target=""
fresh=no
for arg in "$@"; do
  case $arg in
    --fresh-images) fresh=yes ;;
    *) target=$arg ;;
  esac
done
# When the images were last fetched afresh (not in git).
refreshed=deploy/.images-refreshed
if [ "$fresh" = no ] && [ -z "$(find "$refreshed" -mtime -7 2>/dev/null || true)" ]; then
  fresh=yes
fi
if [ -z "$target" ]; then
  echo "Getting the latest version..."
  git pull --ff-only
else
  if [ "$(git symbolic-ref --quiet --short HEAD || true)" != main ]; then
    echo "The server is not on main (was it set back to an earlier version on purpose?): nothing changed. To update again, run on the server: git checkout main" >&2
    exit 1
  fi
  echo "Getting version $target of main..."
  git fetch --quiet origin main
  if ! git merge-base --is-ancestor "$target" FETCH_HEAD 2>/dev/null; then
    echo "$target is not a commit of main: nothing changed." >&2
    exit 1
  fi
  git merge --ff-only "$target"
fi

compose() {
  docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml "$@"
}
# Weekly or when asked: built on the newest base images (--pull), with the
# newest build of the images used as they are (same versions). Otherwise
# built on the images here: Docker reuses what did not change, and compose
# restarts only the containers whose image or settings changed. A failed build
# or download stops here, before anything restarts: the version running now
# keeps running.
if [ "$fresh" = yes ]; then
  echo "Building on the newest base images (once a week, or when asked: a few minutes)..."
  compose build --pull
  echo "Getting the newest database and HTTPS front images..."
  compose pull --ignore-buildable
else
  echo "Building what changed (base images as they are; fetched afresh weekly)..."
  compose build
fi
# An AI worker whose image this update changed is stopped first, on its own:
# it finishes the pieces of recorded calls it reads (up to its stop grace
# period) while the app goes on serving, instead of during "up", which stops
# every changed container (the app too) before it starts any. One left as it
# was keeps running. When in doubt (none running, or Docker says nothing),
# "up" does it as before.
ai_image_changed() {
  id=$(compose ps -q ai-worker 2>/dev/null) || return 1
  [ -n "$id" ] || return 1
  # The image it runs, and the name it was made from (now the new build's).
  running=$(docker inspect -f '{{.Image}}' "$id" 2>/dev/null) || return 1
  name=$(docker inspect -f '{{.Config.Image}}' "$id" 2>/dev/null) || return 1
  built=$(docker image inspect -f '{{.Id}}' "$name" 2>/dev/null) || return 1
  [ -n "$running" ] && [ -n "$built" ] && [ "$built" != "$running" ]
}
if ai_image_changed; then
  echo "Letting the AI worker finish reading the calls it has (HyPlug keeps running)..."
  compose stop ai-worker
fi
echo "Restarting what changed..."
compose up -d --remove-orphans
if [ "$fresh" = yes ]; then
  touch "$refreshed"
fi
# The images this update replaced (no longer named or used) would otherwise
# fill the disk, one full set per update. Volumes (the data) are never touched.
echo "Removing the images no longer used..."
docker image prune -f >/dev/null || echo "Could not remove the old images (the update itself is done)." >&2

echo "Waiting for the app..."
domain=$(sh deploy/env-value.sh HP_DOMAIN deploy/.env)
i=0
while [ "$i" -lt 60 ]; do
  if curl -sf -o /dev/null "https://$domain/health/ready"; then
    echo "HyPlug is running at https://$domain"
    exit 0
  fi
  i=$((i + 1))
  sleep 5
done
echo "The app did not answer at https://$domain/health/ready: see 'docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml logs api'." >&2
exit 1
