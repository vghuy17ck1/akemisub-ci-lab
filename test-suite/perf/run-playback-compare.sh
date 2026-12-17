#!/usr/bin/env bash
# One browser launch per script, renderer and backend, interleaved over the rounds.
# Usage: test-suite/perf/run-playback-compare.sh <out dir> <rounds> [script text...]
# Environment: PERF_BROWSER (chromium or firefox), VITE_PERF_WASM=1.
set -euo pipefail

out="${1:?out dir}"
rounds="${2:?rounds}"
shift 2
scripts=("$@")
[ ${#scripts[@]} -gt 0 ] || scripts=(kusriya timed-many long-text beastars particles)
browser="${PERF_BROWSER:-chromium}"
suffix=""
[ "${VITE_PERF_WASM:-0}" = 1 ] && suffix="-wasm"
backends=(canvas2d webgl2 webgpu)
[ "$browser" = firefox ] && backends=(canvas2d webgl2)

cd "$(dirname "$0")/../.."
mkdir -p "$out"

run() {
  local script="$1" renderer="$2" backend="$3" round="$4" run_name file
  if [ "$renderer" = other ]; then run_name=other; else run_name="akemisub-$backend"; fi
  file="$out/$browser$suffix-$script-$run_name-$round"
  VITE_PERF_SCRIPT="$script" VITE_PERF_RENDERER="$renderer" VITE_PERF_BACKENDS="$backend" \
    pnpm exec vitest run --project perf test-suite/perf/playback-compare.perf.ts > "$file.log"
  cp "test-suite/results/perf/playback-compare-$browser$suffix-$run_name.json" "$file.json"
}

for round in $(seq 1 "$rounds"); do
  for script in "${scripts[@]}"; do
    run "$script" other "" "$round"
    for backend in "${backends[@]}"; do run "$script" akemisub "$backend" "$round"; done
  done
done
