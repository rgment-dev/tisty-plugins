#!/usr/bin/env bash
# Lays a plugin where it builds: beside Tisty's public types, the one thing it takes from Tisty.
#   lay.sh <tisty> <plugin source> <work folder>
set -euo pipefail
tisty=$1 source=$2 work=$3

links=$(find "$source" -name .git -prune -o -type l -print)
if [ -n "$links" ]; then
  echo "the repository holds links, and a plugin carries only files:" >&2
  echo "$links" >&2
  exit 1
fi
mkdir -p "$work/packages" "$work/plugins"
cp -R "$tisty/packages/tisty-api" "$work/packages/tisty-api"
cp -R "$source" "$work/plugins/mine"
# What was built elsewhere never stands for what this builds.
rm -rf "$work/plugins/mine/.git" "$work/plugins/mine/package" "$work/plugins/mine/node_modules"
