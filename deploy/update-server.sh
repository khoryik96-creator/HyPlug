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
# as it was (the AI worker, usually) leaves it running. Recorded calls go on
# being read through every update: their reader's new version reads before the
# old one stops.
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
# Since when each part has been running, and how often Docker had to start it
# again: said before the update replaces the containers, whose logs go with
# them, so that an evening when nobody could sign in can still be explained
# (the server restarted at night, a part ran out of memory). Only times and
# counts: GitHub shows the run to everyone. Not knowing never stops an update.
how_they_ran() {
  started=$(sed -n 's/^btime //p' /proc/stat 2>/dev/null) && [ -n "$started" ] &&
    echo "This server last started $(date -u -d "@$started" +%Y-%m-%dT%H:%M:%SZ). Its parts:"
  for id in $(compose ps -a -q 2>/dev/null || true); do
    docker inspect -f '  {{index .Config.Labels "com.docker.compose.service"}}: {{.State.Status}} since {{.State.StartedAt}}, started again {{.RestartCount}} times' "$id" 2>/dev/null
  done
  return 0
}
how_they_ran || true
# Docker adds a note of how and when it was built to every image, and counts
# it into the image's id: an image built again from the very same parts then
# looks changed, and every update stopped the AI worker, with the calls it
# reads, for nothing. Without that note the same parts give the same id.
export BUILDX_NO_DEFAULT_ATTESTATIONS=1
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
# Did this update build a newer image than the one a container runs?
image_changed() {
  # The image it runs, and the name it was made from (now the new build's).
  running=$(docker inspect -f '{{.Image}}' "$1" 2>/dev/null) || return 1
  name=$(docker inspect -f '{{.Config.Image}}' "$1" 2>/dev/null) || return 1
  built=$(docker image inspect -f '{{.Id}}' "$name" 2>/dev/null) || return 1
  [ -n "$running" ] && [ -n "$built" ] && [ "$built" != "$running" ]
}
# From here until "up" has started everything, the update is not left half
# done: a lost connection (the button's SSH session dropping, which sends
# SIGHUP, and then broken pipes for what is printed) no longer ends it, and
# if it stops anyway (an error, Ctrl+C) an AI worker it stopped is started
# again: stopped on purpose, Docker would leave it stopped, even after a
# reboot. A second reader of calls, started beside the one that reads, is
# taken away.
ai_stopped=no
beside=""
bring_back_ai() {
  [ -z "$beside" ] || docker rm -f "$beside" >/dev/null 2>&1 || true
  [ "$ai_stopped" = yes ] || return 0
  compose stop ai-worker >/dev/null 2>&1 || true # still stopping: waits for it
  compose start ai-worker >/dev/null 2>&1 || true
}
say() { echo "$@" 2>/dev/null || true; }
trap '' HUP PIPE
trap bring_back_ai EXIT
trap 'exit 1' INT TERM

# The reader of recorded calls (speech) is replaced without a moment's stop,
# while everything runs on: the new one starts beside the old one, checks and
# loads its models and reads too, and only then the old one is stopped, on its
# own, finishing the recordings it reads ("up" would stop it together with the
# app). A new one that does not get ready, or that reads wrong or without the
# fast readers where the old one reads with them (calls would wait minutes for
# their words), is taken away again and the update ends here: nothing was
# restarted. It meets the database as it was before this version's
# migrations, and with the passwords it had: a new HP_DB_AI_PASSWORD reaches the
# database with "up", so then "up" replaces the reader too.
speech_state() { # "running healthy": it reads
  docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$1" 2>/dev/null || true
}
who_reads() { docker exec "$1" cat /tmp/speech-ready 2>/dev/null || true; } # parakeet; whisper: read wrong here, so off; off
it_reads() { # waits for it, five minutes at most
  waited=0
  while [ "$waited" -lt 300 ] && [ "$(speech_state "$1")" != "running healthy" ]; do
    sleep 2
    waited=$((waited + 2))
  done
  [ "$(speech_state "$1")" = "running healthy" ]
}
# Its settings (passwords are in there: never print this), and of those: how
# it signs in to the database; whether the fast readers are off on purpose (by
# their switch, or by a small Whisper, which comes without them).
settings_of() {
  docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$1" 2>/dev/null || true
}
signs_in_with() { settings_of "$1" | sed -n 's/^HP_AI_DATABASE_URL=//p'; }
fast_not_wanted() {
  settings_of "$1" | grep -qiE '^HP_AI_DICTATION_(PARAKEET= *off|MODEL= *(small|tiny)) *$'
}
# Why the reader $1 leaves calls to Whisper that the one before it, where $2
# read (who_reads), read within seconds; nothing when it does not.
slower_reader() {
  [ "$2" = parakeet ] || return 0
  case "$(who_reads "$1")" in
    whisper) echo "reads wrong on this server" ;;
    off) fast_not_wanted "$1" || echo "came without the fast readers" ;;
  esac
}
# Other settings make a new container too: Compose keeps their fingerprint on it.
settings_changed() {
  was=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.config-hash"}}' "$1" 2>/dev/null) || return 1
  now=$(compose config --hash speech 2>/dev/null) || return 1
  now=${now#* }
  [ -n "$was" ] && [ -n "$now" ] && [ "$now" != "$was" ]
}
# The one that reads now, if any does. An update cut off half way can leave
# two: the first that reads stays.
speech=""
for id in $(compose ps -a -q speech 2>/dev/null || true); do
  if [ -z "$speech" ] && [ "$(speech_state "$id")" = "running healthy" ]; then speech=$id; fi
done
if [ -n "$speech" ]; then
  for id in $(compose ps -a -q speech 2>/dev/null || true); do
    if [ "$id" != "$speech" ]; then
      docker stop "$id" >/dev/null 2>&1 || true
      docker rm "$id" >/dev/null 2>&1 || true
    fi
  done
fi
# Two of them at once need the memory for it: the new one takes up to 3.3 GB
# (docker-compose.prod.yml). With less than 4 GB free, or when none reads,
# "up" replaces it: calls then wait about half a minute, and one that reads
# worse than the one before is only seen, and said, at the end.
read_with=""
[ -z "$speech" ] || read_with=$(who_reads "$speech")
memory_free=$(awk '/^MemAvailable:/ { print $2 }' "${MEMINFO:-/proc/meminfo}" 2>/dev/null || true)
replaced=no
if [ -n "$speech" ] && { image_changed "$speech" || settings_changed "$speech"; }; then replaced=yes; fi
if [ "$replaced" = yes ] && [ "${memory_free:-0}" -lt 4194304 ]; then
  say "Too little memory is free for two readers of recorded calls at once: calls wait while it is replaced."
  replaced=no
fi
if [ "$replaced" = yes ]; then
  say "Starting the new reader of recorded calls beside the one that reads (HyPlug keeps running)..."
  compose up -d --no-deps --no-recreate --scale speech=2 speech || true
  beside=$(compose ps -a -q speech 2>/dev/null | grep -vxF "$speech" | head -n 1 || true)
  if [ -n "$beside" ] && [ "$(signs_in_with "$beside")" != "$(signs_in_with "$speech")" ]; then
    docker rm -f "$beside" >/dev/null 2>&1 || true
    beside=""
    replaced=no
    say "The database gets its new password as HyPlug restarts: calls wait while their reader is replaced."
  fi
fi
if [ "$replaced" = yes ]; then
  wrong=""
  if [ -z "$beside" ] || ! it_reads "$beside"; then
    wrong="did not get ready"
  else
    wrong=$(slower_reader "$beside" "$read_with")
  fi
  if [ -n "$wrong" ]; then
    [ -z "$beside" ] || docker logs --tail 15 "$beside" >&2 || true
    say "The new reader of recorded calls $wrong: nothing was restarted, HyPlug goes on as it was." >&2
    exit 1
  fi
  beside=""
  say "Letting the old one finish the recordings it reads..."
  docker stop "$speech" >/dev/null || true
  docker rm "$speech" >/dev/null || true
fi

# An AI worker whose image this update changed is stopped first, on its own:
# it finishes the pieces of recorded calls it reads (up to its stop grace
# period) while the app goes on serving, instead of during "up", which stops
# every changed container (the app too) before it starts any. One left as it
# was keeps running. When in doubt (none running, or Docker says nothing),
# "up" does it as before.
ai=$(compose ps -q ai-worker 2>/dev/null || true)
if [ -n "$ai" ] && image_changed "$ai"; then
  say "Letting the AI worker finish reading the calls it has (HyPlug keeps running)..."
  ai_stopped=yes
  compose stop ai-worker
fi
say "Restarting what changed..."
if ! compose up -d --remove-orphans; then
  trap - EXIT
  bring_back_ai
  say "The restart failed: see the lines above. The AI worker was started again." >&2
  exit 1
fi
trap - EXIT INT TERM HUP PIPE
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
    # One that "up" started (the first, or with too little memory for two) has
    # not been seen reading yet, and nothing else would say that it never does.
    reader=$(compose ps -a -q speech 2>/dev/null | head -n 1 || true)
    if [ -n "$reader" ] && ! it_reads "$reader"; then
      docker inspect -f 'Started again {{.RestartCount}} times, last exit code {{.State.ExitCode}}, out of memory: {{.State.OOMKilled}}' "$reader" >&2 || true
      docker logs --tail 15 "$reader" 2>&1 | grep -v '_id"' >&2 || true # why; nothing of the calls it read before
      echo "The reader of recorded calls did not get ready: HyPlug runs, and the AI worker reads calls until it does. See 'docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml logs speech'." >&2
      exit 1
    fi
    wrong=""
    [ -z "$reader" ] || wrong=$(slower_reader "$reader" "$read_with")
    if [ -n "$wrong" ]; then
      echo "The new reader of recorded calls $wrong: HyPlug runs, but Whisper reads every call, minutes later when several call at once. See 'docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml logs speech'." >&2
      exit 1
    fi
    exit 0
  fi
  i=$((i + 1))
  sleep 5
done
echo "The app did not answer at https://$domain/health/ready: see 'docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.prod.yml logs api'." >&2
exit 1
