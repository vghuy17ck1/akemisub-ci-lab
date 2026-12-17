#!/usr/bin/env bash
# Usage: ci/test.sh <chromium|msedge|firefox|webkit|safari> [browser|sync]
# Runs one browser project. LAB_LABEL names the run in the result files (default: system and browser).
set -euo pipefail

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
browser="${1:?usage: test.sh <browser> [browser|sync]}"
suite="${2:-browser}"

label="${LAB_LABEL:-$(uname -s)-$browser}"
# read by the tier probe test
export VITE_LAB_LABEL="$label"

node scripts/fetch-test-assets.ts
mkdir -p test-suite/results
pnpm exec vitest run --project "$suite-$browser" \
  --reporter=default --reporter=junit --outputFile.junit="test-suite/results/junit-$suite-$label.xml"
