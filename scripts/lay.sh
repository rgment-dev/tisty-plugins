#!/usr/bin/env bash
set -euo pipefail
source=$1 work=$2

links=$(find "$source" -name .git -prune -o -type l -print)
if [ -n "$links" ]; then
  echo "the repository holds links, and a plugin carries only files:" >&2
  echo "$links" >&2
  exit 1
fi
mkdir -p "$work"
cp -R "$source" "$work/plugin"
rm -rf "$work/plugin/.git" "$work/plugin/package" "$work/plugin/node_modules"
