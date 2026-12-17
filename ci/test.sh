#!/usr/bin/env bash
# Usage: ci/test.sh <chromium|msedge|firefox|webkit|safari> [browser|sync]
# Runs one browser project. LAB_LABEL names the run in the result files (default: system and browser).
# WebKit and Safari run one vitest invocation per test file with a time limit (10 min, 5 min for Safari), so a dead session
# or a hang loses one file, not the rest.
set -euo pipefail

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
browser="${1:?usage: test.sh <browser> [browser|sync]}"
suite="${2:-browser}"

label="${LAB_LABEL:-$(uname -s)-$browser}"
# read by the tier probe test
export VITE_LAB_LABEL="$label"

node scripts/fetch-test-assets.ts
mkdir -p test-suite/results

# Failure screenshots are uploaded with the results, and each run of vitest may clear them
keep_screenshots() {
  if [ -d .vitest/attachments ]; then
    mkdir -p test-suite/results/attachments
    cp -R .vitest/attachments/. test-suite/results/attachments/
  fi
}
trap keep_screenshots EXIT

if [ "$browser" != safari ] && [ "$browser" != webkit ]; then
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
file_limit_seconds=600
if [ "$browser" = safari ]; then file_limit_seconds=300; fi
for f in "${files[@]}"; do
  name="$(basename "$f" .test.ts)"
  echo "=== $f"
  perl ci/limit.pl "$file_limit_seconds" pnpm exec vitest run --project "$suite-$browser" "$f" \
    --reporter=default --reporter=junit --outputFile.junit="test-suite/results/junit-$suite-$label-$name.xml" ||
    { echo "=== failed: $f"; failed=$((failed + 1)); }
  keep_screenshots
done
echo "$failed of ${#files[@]} files failed"
[ "$failed" = 0 ]
