#!/usr/bin/env bash
# Usage: ci/compare.sh <chromium|msedge|firefox|webkit> <sample|all>...
# Times the engine from packages/*/dist against the other renderer in the same page, paced like
# playback, and writes rows and a table to test-suite/results. Samples come from $SAMPLES_DIR
# (default samples), filled by ci/fetch-samples.sh.
# Env: ROUNDS (default 2), PACE (ms, default 41.7), OURS_BACKEND (default auto), OURS_WORKERS, LAB_LABEL.
set -euo pipefail

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
browser="${1:?usage: compare.sh <browser> <sample|all>...}"
shift
[ "$#" -gt 0 ] || { echo "name at least one sample, or all" >&2; exit 1; }

samples="${SAMPLES_DIR:-samples}"
[ -d "$samples" ] || { echo "$samples is missing, run ci/fetch-samples.sh" >&2; exit 1; }
export SAMPLES_DIR="$samples"

ids=()
for id in "$@"; do
  if [ "$id" = all ]; then
    for dir in "$samples"/*/; do ids+=("$(basename "$dir")"); done
  else
    [ -f "$samples/$id/sub.ass" ] || { echo "no sample $id in $samples" >&2; exit 1; }
    ids+=("$id")
  fi
done
list="$(IFS=,; echo "${ids[*]}")"

label="${LAB_LABEL:-$(uname -s)-$browser}"
export LAB_LABEL="$label"
node scripts/fetch-test-assets.ts
mkdir -p test-suite/results
rows="test-suite/results/compare-$label.jsonl"
: > "$rows"
node compare/run.mjs "$browser" "$rows" "$list"
node compare/table.mjs "$rows" | tee "test-suite/results/compare-$label.md"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  { echo "### $label"; cat "test-suite/results/compare-$label.md"; } >> "$GITHUB_STEP_SUMMARY"
fi
