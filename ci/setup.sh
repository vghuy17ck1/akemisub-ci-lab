#!/usr/bin/env bash
# Usage: ci/setup.sh <chromium|msedge|firefox|webkit|safari>
# Installs the packages and the browser for one test run.
set -euo pipefail

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
browser="${1:?usage: setup.sh <browser>}"

pnpm install --frozen-lockfile
case "$browser" in
  chromium | firefox | webkit) pnpm exec playwright install --with-deps "$browser" ;;
  msedge) pnpm exec playwright install msedge ;;
  safari) bash ci/setup-safari.sh ;;
  *) echo "unknown browser $browser" >&2; exit 1 ;;
esac
