#!/usr/bin/env bash
# Holds a built package to Tisty's rules and packs it. Runs nothing of the plugin's: it only reads.
#   judge.sh <tisty> <plugin source> <package.tar> <out folder> [--official]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tisty=$1 source=$2 built=$3 out=$4
shift 4

mkdir -p "$out"
unpacked=$(mktemp -d)
trap 'rm -rf "$unpacked"' EXIT
tar -C "$unpacked" --no-same-owner --no-same-permissions -xf "$built"
if [ -n "$(find "$unpacked" ! -type d ! -type f -print -quit)" ]; then
  echo "the build left something that is neither a file nor a folder" >&2
  exit 1
fi
node "$here/rules.mjs" "$tisty" "$source" "$unpacked/package" "$out/told.json" "$@"
cargo run -q --locked --manifest-path "$here/../Cargo.toml" -- pack "$unpacked/package" "$out/package.zip" >"$out/facts.json"
cat "$out/facts.json"
