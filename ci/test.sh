#!/usr/bin/env bash
# Usage: ci/test.sh <chromium|msedge|firefox|webkit|safari> [browser|sync]
# Runs one browser project. LAB_LABEL names the run in the result files (default: system and browser).
# Safari runs one vitest invocation per test file, so a dead session loses one file, not the rest.
set -euo pipefail

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
browser="${1:?usage: test.sh <browser> [browser|sync]}"
suite="${2:-browser}"

label="${LAB_LABEL:-$(uname -s)-$browser}"
# read by the tier probe test
export VITE_LAB_LABEL="$label"

node scripts/fetch-test-assets.ts
mkdir -p test-suite/results

if [ "$browser" != safari ]; then
  pnpm exec vitest run --project "$suite-$browser" \
    --reporter=default --reporter=junit --outputFile.junit="test-suite/results/junit-$suite-$label.xml"
  exit 0
fi

if [ "$suite" = sync ]; then
  files=(test-suite/test/*.sync.browser.test.ts)
else
  files=()
  for f in test-suite/test/*.browser.test.ts; do
    case "$f" in *.sync.browser.test.ts) ;; *) files+=("$f") ;; esac
  done
fi

failed=0
for f in "${files[@]}"; do
  name="$(basename "$f" .test.ts)"
  echo "=== $f"
  pnpm exec vitest run --project "$suite-$browser" "$f" \
    --reporter=default --reporter=junit --outputFile.junit="test-suite/results/junit-$suite-$label-$name.xml" ||
    { echo "=== failed: $f"; failed=$((failed + 1)); }
done
echo "$failed of ${#files[@]} files failed"
[ "$failed" = 0 ]
