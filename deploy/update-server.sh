#!/bin/sh
# On the server: get the latest version and restart HyPlug with it, built on
# the newest base images (their security fixes come with every update).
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
set -eu
cd "$(dirname "$0")/.."

if [ ! -f deploy/.env ]; then
  echo "deploy/.env is missing: create it first (docs/playbooks/deploy-to-a-server.md)." >&2
  exit 1
fi

target=${1:-}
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
# Built on the newest base images (--pull), and the newest build of the images
# used as they are (the database, the HTTPS front; same versions): their
# security fixes come with every update. A failed build or download stops
# here, before anything restarts: the version running now keeps running.
echo "Building (a few minutes)..."
compose build --pull
echo "Getting the newest database and HTTPS front images..."
compose pull --ignore-buildable
echo "Restarting..."
compose up -d --remove-orphans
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
