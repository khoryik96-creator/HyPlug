#!/usr/bin/env bash
# Recorded calls stay fast (AGENTS.md, rule 15): reads the same recording with
# this version and with the one before it, turn about, and fails where this one
# is slower (ai/tests/calls).
#
#   task test:calls
#
# The version before is what main holds; for a push to main, what main held
# before it (CALLS_BASE, given by CI). It is brought beside this one with the
# libraries and the models it was made with, as a new one of those may be what
# makes calls slower, and taken away again afterwards.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

base=${CALLS_BASE:-}
case "$base" in *[!0]*) ;; *) base="" ;; esac # all zeros: the first push to a branch
if [ -z "$base" ] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
  base=$(git merge-base origin/main HEAD)
fi
version=$(git show "$base:VERSION")
if git diff --quiet "$base" -- ai backend/db; then
  echo "Nothing that reads recorded calls has changed since $version: held to its limits alone."
  export HP_TEST_CALLS_BEFORE="nothing changed"
else
  echo "Bringing $version (${base:0:7}) beside this version..."
  here=$(mktemp -d)
  trap 'git worktree remove --force "$here/before" 2>/dev/null || true; rm -rf "$here"' EXIT
  git worktree add --quiet --detach "$here/before" "$base"
  (cd "$here/before/ai" && uv sync --frozen --quiet)
  # Its models: those of this version where they are the same (checked by their
  # sums), else fetched. The licences are written anew: not into this one's.
  models=$here/before/ai/.models/parakeet-v2
  mine=$(cd ai && uv run python -c 'from hiringplug_ai.dictation.folder import parakeet_folder as f; print(f())')
  mkdir -p "$models"
  cp -al "$mine/." "$models/" 2>/dev/null || cp -a "$mine/." "$models/" # links; copied where that is another disk
  find "$models" -name LICENCE.txt -delete
  (cd "$here/before/ai" && uv run --frozen python -m hiringplug_ai.dictation.fetch_parakeet "$models")
  export HP_TEST_CALLS_BEFORE=$here/before
fi
cd ai && uv run pytest -m calls tests/calls
