#!/usr/bin/env bash
# Usage: ci/fetch-samples.sh
# Downloads the encrypted samples asset of this repo's release and unpacks it to $SAMPLES_DIR
# (default samples). The key is the first line of $SAMPLES_KEY_FILE, or the SAMPLES_KEY variable.
# Env: LAB_REPO (default GITHUB_REPOSITORY), SAMPLES_TAG (default samples), SAMPLES_URL (replaces the release URL).
set -euo pipefail

cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repo="${LAB_REPO:-${GITHUB_REPOSITORY:-}}"
tag="${SAMPLES_TAG:-samples}"
dest="${SAMPLES_DIR:-samples}"
url="${SAMPLES_URL:-https://github.com/$repo/releases/download/$tag/samples.tar.xz.enc}"

# A relative path, since a native Windows openssl cannot open an MSYS /tmp path
tmp="$(mktemp -d .samples-tmp.XXXXXX)"
trap 'rm -rf "$tmp"' EXIT
key="$tmp/key"
if [ -n "${SAMPLES_KEY_FILE:-}" ]; then
  head -n 1 "$SAMPLES_KEY_FILE" | tr -d '\r' > "$key"
else
  printf '%s' "${SAMPLES_KEY:?set SAMPLES_KEY or SAMPLES_KEY_FILE}" | head -n 1 | tr -d '\r' > "$key"
fi

rm -rf "$dest"
mkdir -p "$dest" "$tmp/unpacked"
# -md sha256 is the default of OpenSSL 3 and must be explicit for LibreSSL on macOS
curl -fL --retry 3 -sS "$url" |
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -md sha256 -pass "file:$key" |
  tar -xJ -C "$tmp/unpacked"

# Fonts are stored once by hash, with a list of file names per sample
for dir in "$tmp"/unpacked/samples/*/; do
  id="$(basename "$dir")"
  mkdir -p "$dest/$id/fonts"
  cp "$dir/sub.ass" "$dest/$id/sub.ass"
  while IFS=$'\t' read -r hash name; do
    [ -n "$hash" ] || continue
    cp "$tmp/unpacked/pool/$hash" "$dest/$id/fonts/$name"
  done < "$dir/fonts.tsv"
done
echo "unpacked $(ls "$dest" | wc -l) samples to $dest"
