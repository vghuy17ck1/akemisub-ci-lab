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

# Safari on the macos-26 runner cannot read a canvas back (run 50122681012). When the probe says
# so, these files are skipped: every failure they had was a canvas read.
pixel_files=(
  test-suite/test/black-bars.browser.test.ts # the rows of lit pixels come back empty
  test-suite/test/bottom-inset.browser.test.ts # the rows of lit pixels come back empty
  test-suite/test/draw-ahead.browser.test.ts # readback throws InvalidStateError
  test-suite/test/element-examples.browser.test.ts # a lit count of 0
  test-suite/test/element.browser.test.ts # a lit count of 0
  test-suite/test/engine-wasm-kernels.browser.test.ts # a lit count of 0
  test-suite/test/gl-link-failure.browser.test.ts # the lit poll never sees a pixel
  test-suite/test/gpu-device.browser.test.ts # readback throws InvalidStateError
  test-suite/test/gpu-particles.browser.test.ts # readback throws InvalidStateError
  test-suite/test/gpu-recovery.browser.test.ts # readback throws InvalidStateError
  test-suite/test/native-cues.browser.test.ts # its one failure is a readback InvalidStateError
  test-suite/test/render-backends.browser.test.ts # readback throws InvalidStateError
  test-suite/test/stages-backends.browser.test.ts # readback throws InvalidStateError
  test-suite/test/subtitle-engine-playback.browser.test.ts # readback throws InvalidStateError
  test-suite/test/subtitle-engine.browser.test.ts # a lit count of 0
  test-suite/test/subtitle-worker.browser.test.ts # a lit count of 0
  test-suite/test/video-host.browser.test.ts # readback throws, and a frame from an unpainted canvas
  test-suite/test/video-rect.browser.test.ts # the screenshot decode and canvas bitmaps throw
)

is_pixel_file() {
  local f
  for f in "${pixel_files[@]}"; do
    if [ "$f" = "$1" ]; then return 0; fi
  done
  return 1
}

if [ "$browser" = safari ] && [ "$suite" = browser ]; then
  probe=test-suite/test/safari-canvas-read.browser.test.ts
  rm -f test-suite/results/canvas-read.txt
  perl ci/limit.pl 120 pnpm exec vitest run --project "$suite-$browser" "$probe" || true
  answer="$(cat test-suite/results/canvas-read.txt 2>/dev/null || echo 'no answer')"
  echo "=== canvas read probe: $answer"
  kept=()
  for f in "${files[@]}"; do
    if [ "$f" = "$probe" ]; then continue; fi
    if [ "$answer" != ok ] && is_pixel_file "$f"; then
      echo "=== skipped, the canvas cannot be read: $f"
      continue
    fi
    kept+=("$f")
  done
  files=("${kept[@]}")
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
