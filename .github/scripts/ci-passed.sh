#!/usr/bin/env bash
# Whether CI passed on a commit, for the Update the server button: only a
# version CI passed on goes to the server.
#   GH_TOKEN=... GITHUB_REPOSITORY=owner/repo .github/scripts/ci-passed.sh <commit>
# Exit 0 when it passed; otherwise 1, saying why in plain words at the top of
# the run's page.
#
# CI on main takes 15-20 minutes and the button is often pressed just after a
# merge, so while CI is still checking the version this waits for it (up to
# CI_WAIT_SECONDS, 45 minutes) instead of failing (1.144.1). A commit that
# changes nothing but docs/WORKING-ON.md (the helpers' notes, which nothing
# builds, tests or ships; CI does not run for it) goes on the CI of the
# version before it.
set -euo pipefail
commit=$1
short=${commit:0:7}
wait_for=${CI_WAIT_SECONDS:-2700}
every=${CI_POLL_SECONDS:-30}
# A run appears a few seconds after a push: none at all after this long means none is coming.
none_for=${CI_NONE_SECONDS:-300}
# What a commit may change and still go on the CI of the version before it (as ci.yml's paths-ignore).
NOTES_ONLY='^docs/WORKING-ON\.md$'

fail() {
  echo "::error title=$1::$2"
  if [[ -n ${GITHUB_STEP_SUMMARY:-} ]]; then printf '### %s\n\n%s\n' "$1" "$2" >>"$GITHUB_STEP_SUMMARY"; fi
  exit 1
}

# CI on one commit: passed, running, none, or how it ended (failure, cancelled...).
ci_on() {
  local runs
  runs=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?head_sha=$1&per_page=20") || { echo unanswered; return; }
  jq -r 'if any(.workflow_runs[]; .status == "completed" and .conclusion == "success") then "passed"
    elif any(.workflow_runs[]; .status != "completed") then "running"
    else ([.workflow_runs[] | .conclusion] | first // "none") end' <<<"$runs"
}

# This version, then those before it that it differs from only in the helpers' notes, newest first.
candidates=("$commit")
for before in $(git rev-list --max-count=30 "$commit" 2>/dev/null | tail -n +2); do
  if git diff --name-only "$before" "$commit" | grep -qvE "$NOTES_ONLY"; then break; fi
  candidates+=("$before")
done

waited=0
while :; do
  # The newest of them CI ran on decides; a passing run on any of them is enough.
  state=none
  on=$commit
  for candidate in "${candidates[@]}"; do
    found=$(ci_on "$candidate")
    if [[ $found == unanswered ]]; then
      fail "Could not ask GitHub whether CI passed" "GitHub did not answer about CI on ${candidate:0:7}. Nothing was changed on the server. Try again in a few minutes."
    fi
    if [[ $found == passed ]]; then
      if [[ $candidate == "$commit" ]]; then echo "CI passed on $short."
      else echo "CI passed on ${candidate:0:7}; $short changes only docs/WORKING-ON.md after it."; fi
      exit 0
    fi
    if [[ $state == none && $found != none ]]; then state=$found on=$candidate; fi
  done
  if [[ $state == running ]] || { [[ $state == none ]] && ((waited < none_for)); }; then
    if [[ $state == running ]] && ((waited >= wait_for)); then
      fail "CI is still checking this version" "CI has not finished on ${on:0:7} after $((waited / 60)) minutes of waiting, so $short was not sent. Nothing was changed on the server. Try again once CI shows a green tick."
    fi
    if ((waited == 0)); then echo "CI is still checking ${on:0:7}; waiting for it (up to $((wait_for / 60)) minutes)."; fi
    sleep "$every"
    waited=$((waited + every))
    continue
  fi
  case $state in
    none) fail "CI has not run on this version" "No CI run was found for $short, the newest main. Nothing was changed on the server. Open Actions > CI > Run workflow on main, then try again once it is green." ;;
    cancelled) fail "CI did not pass on this version" "CI ended \"cancelled\" on ${on:0:7}, so $short was not sent to the server; the server is unchanged. A newer push to main stops CI on the one before it: press the button again to send the newest main." ;;
    *) fail "CI did not pass on this version" "CI ended \"$state\" on ${on:0:7}, so $short, the newest main, was not sent to the server; the server is unchanged. Fix main first (or re-run CI if it failed for an outside reason)." ;;
  esac
done
