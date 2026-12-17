#!/usr/bin/env bash
# Usage: ci/matrix.sh [only] [with-macos15]
# Prints `matrix=<json>` for the job matrix of the tests workflow. `only` is one label such as
# macos-26-safari and limits the matrix to that job. macos-15 Safari is added only with `true`,
# because it costs 75 minutes of Mac runner time.
set -euo pipefail

only="${1:-}"
with_macos15="${2:-false}"

jobs=(
  "ubuntu-latest chromium"
  "ubuntu-latest firefox"
  "ubuntu-latest webkit"
  "windows-latest chromium"
  "windows-latest msedge"
  "windows-latest firefox"
  "macos-26 safari"
  "macos-26 webkit"
)
if [ "$with_macos15" = true ]; then jobs+=("macos-15 safari"); fi

include=""
for job in "${jobs[@]}"; do
  os="${job% *}"
  browser="${job#* }"
  if [ -n "$only" ] && [ "$only" != "$os-$browser" ]; then continue; fi
  include+="${include:+,}{\"os\":\"$os\",\"browser\":\"$browser\"}"
done

[ -n "$include" ] || { echo "no job is called '$only'" >&2; exit 1; }
echo "matrix={\"include\":[$include]}"
