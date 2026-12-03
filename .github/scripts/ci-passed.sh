#!/usr/bin/env bash
# Whether CI passed on a commit, for the Update the server button: only a
# version CI passed on goes to the server.
#   GH_TOKEN=... GITHUB_REPOSITORY=owner/repo .github/scripts/ci-passed.sh <commit>
# Exit 0 when it passed; otherwise 1, saying why in plain words at the top of
# the run's page.
set -euo pipefail
commit=$1

fail() {
  echo "::error title=$1::$2"
  if [[ -n ${GITHUB_STEP_SUMMARY:-} ]]; then printf '### %s\n\n%s\n' "$1" "$2" >>"$GITHUB_STEP_SUMMARY"; fi
  exit 1
}

runs=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?head_sha=$commit&per_page=20") ||
  fail "Could not ask GitHub whether CI passed" "GitHub did not answer about CI on ${commit:0:7}. Nothing was changed on the server. Try again in a few minutes."
passed=$(jq '[.workflow_runs[] | select(.status == "completed" and .conclusion == "success")] | length' <<<"$runs")
running=$(jq '[.workflow_runs[] | select(.status != "completed")] | length' <<<"$runs")
ended=$(jq -r '[.workflow_runs[] | select(.status == "completed") | .conclusion] | first // ""' <<<"$runs")
short=${commit:0:7}

if ((passed > 0)); then
  echo "CI passed on $short."
elif ((running > 0)); then
  fail "CI is still checking this version" "CI has not finished on $short, the newest main. Nothing was changed on the server. Try again once CI shows a green tick (usually under 15 minutes)."
elif [[ -n $ended ]]; then
  fail "CI did not pass on this version" "CI ended \"$ended\" on $short, the newest main, so it was not sent to the server; the server is unchanged. Fix main first (or re-run CI if it failed for an outside reason)."
else
  fail "CI has not run on this version" "No CI run was found for $short, the newest main. Nothing was changed on the server. Open Actions > CI > Run workflow on main, then try again once it is green."
fi
