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

# Files left out of the lab for now: "label pattern|file|reason". They stay listed in the log and the job summary.
known_open=(
)

excluded=()
for entry in ${known_open[@]+"${known_open[@]}"}; do
  IFS='|' read -r pattern file reason <<<"$entry"
  if [[ "$label" =~ $pattern ]]; then
    excluded+=("$file")
    echo "=== known open, skipped: $file ($reason)"
    echo "- known open, skipped in $label: \`$file\` ($reason)" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  fi
done

# Tests skipped by a hook in the exported test files, listed here so the log and summary show them
known_open_tests=(
)
for entry in ${known_open_tests[@]+"${known_open_tests[@]}"}; do
  IFS='|' read -r pattern name reason <<<"$entry"
  if [[ "$label" =~ $pattern ]]; then
    echo "=== known open, skipped: $name ($reason)"
    echo "- known open, skipped in $label: \`$name\` ($reason)" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  fi
done

node scripts/fetch-test-assets.ts
mkdir -p test-suite/results

# Failure screenshots are uploaded with the results, and each run of vitest may clear them
keep_screenshots() {
  if [ -d .vitest/attachments ]; then
    mkdir -p test-suite/results/attachments
    cp -R .vitest/attachments/. test-suite/results/attachments/
  fi
}
# Crash reports written during the job, to tell a crashed WebKit process from a dropped driver session
crash_marker="$(mktemp)"
keep_crash_reports() {
  [ "$(uname -s)" = Darwin ] || return 0
  local dir
  mkdir -p test-suite/results/crash-reports
  for dir in "$HOME/Library/Logs/DiagnosticReports" /Library/Logs/DiagnosticReports; do
    [ -d "$dir" ] || continue
    find "$dir" -type f -newer "$crash_marker" -exec cp {} test-suite/results/crash-reports/ \; 2>/dev/null || true
  done
  echo "=== crash reports: $(ls test-suite/results/crash-reports | tr '\n' ' ')"
  # WebKit ends a page process over its memory limit without a crash report; the system log says so
  log show --last 3h --style compact \
    --predicate 'process CONTAINS "WebContent" OR process CONTAINS "GPU" OR subsystem == "com.apple.WebKit"' 2>/dev/null |
    grep -iE 'memory|terminat|jetsam|kill|crash|exceed' | tail -n 3000 > test-suite/results/webkit-log.txt || true
  echo "=== webkit log lines: $(wc -l < test-suite/results/webkit-log.txt)"
}
on_exit() {
  keep_screenshots
  keep_crash_reports
}
trap on_exit EXIT

# probe branch: only the window probes, one try each, stopping before the job limit
for f in test-suite/test/q-*.browser.test.ts; do
  if [ "$SECONDS" -gt 3600 ]; then echo "=== out of time before $f"; break; fi
  echo "=== $f"
  perl ci/limit.pl 90 pnpm exec vitest run --project "$suite-$browser" "$f" || echo "=== failed: $f"
done
if [ "$(uname -s)" = Darwin ]; then
  log show --last 2h --style compact \
    --predicate 'process CONTAINS "WebContent" OR process CONTAINS "GPU" OR subsystem == "com.apple.WebKit"' 2>/dev/null |
    grep -E 'AddTrack|invalid message|unresponsive' > test-suite/results/addtrack-log.txt || true
fi
exit 0

if [ "$browser" != safari ] && [ "$browser" != webkit ]; then
  exclude_args=()
  for file in ${excluded[@]+"${excluded[@]}"}; do exclude_args+=(--exclude "$file"); done
  pnpm exec vitest run --project "$suite-$browser" ${exclude_args[@]+"${exclude_args[@]}"} \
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

file_limit_seconds=600
if [ "$browser" = safari ]; then file_limit_seconds=300; fi

# One try at a file. A closed browser session with no failed assertion gets one more try.
try_file() {
  local f="$1" log status
  log="$(mktemp)"
  set +e
  perl ci/limit.pl "$file_limit_seconds" pnpm exec vitest run --project "$suite-$browser" "$f" \
    --reporter=default --reporter=junit --outputFile.junit="test-suite/results/junit-$suite-$label-$(basename "$f" .test.ts).xml" 2>&1 | tee "$log"
  status="${PIPESTATUS[0]}"
  set -e
  if [ "$status" != 0 ] && grep -q VITEST_BROWSER_CONNECTION_CLOSED "$log" && ! grep -q AssertionError "$log"; then
    echo "=== retried after a closed session: $f"
    rm -f "$log"
    perl ci/limit.pl "$file_limit_seconds" pnpm exec vitest run --project "$suite-$browser" "$f" \
      --reporter=default --reporter=junit --outputFile.junit="test-suite/results/junit-$suite-$label-$(basename "$f" .test.ts).xml"
    return
  fi
  rm -f "$log"
  return "$status"
}

failed=0
for f in "${files[@]}"; do
  case " ${excluded[*]-} " in *" $f "*) continue ;; esac
  echo "=== $f"
  try_file "$f" || { echo "=== failed: $f"; failed=$((failed + 1)); }
  keep_screenshots
done
echo "$failed of ${#files[@]} files failed"
[ "$failed" = 0 ]
