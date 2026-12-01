#!/usr/bin/env bash
# Whether a version went up (the companion's, for the Chrome Web Store, which
# takes only higher versions): exit 0 when NOW is higher than BEFORE, 1 when
# it is not (the same, or lower: a bump reverted), 2 when BEFORE is unknown.
#
#   version-raised.sh <before> <now>
set -euo pipefail

before=${1:-}
now=${2:?usage: version-raised.sh <before> <now>}
[[ -n $before && $before != null ]] || exit 2
[[ $now != "$before" && $(printf '%s\n%s\n' "$before" "$now" | sort -V | tail -n 1) == "$now" ]]
