#!/usr/bin/env bash
# Usage: ci/setup-safari.sh
# Turns on Safari's WebDriver on a macOS runner.
set -euo pipefail

[ "$(uname -s)" = Darwin ] || { echo "Safari runs on macOS only" >&2; exit 1; }
sudo safaridriver --enable
safaridriver --version
