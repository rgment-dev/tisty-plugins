#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
sdk=$(cd "$1/npm/create-plugin/template/sdk" && pwd) package=$2
modules=$(cd "$here/../node_modules" && pwd)
image=$(cat "$here/../open.image")
at=$(mktemp -d)
name=opens-$$-$RANDOM
watch=
trap 'if [ -n "$watch" ]; then kill "$watch" 2>/dev/null || true; fi; docker rm -f "$name" >/dev/null 2>&1 || true; rm -rf "$at"' EXIT
unzip -q "$package" -d "$at/package"
source "$here/contained.sh"

docker pull -q "$image" >/dev/null
(
  sleep 300 &
  trap 'kill $! 2>/dev/null' TERM
  wait $!
  docker kill "$name" >/dev/null 2>&1
) &
watch=$!

set +e
contained none --name "$name" --tmpfs /tmp:exec,size=1g --shm-size 1g --workdir /work \
  --volume "$sdk:/work/sdk:ro" --volume "$modules:/work/node_modules:ro" \
  --volume "$at/package:/work/package:ro" --volume "$here/open.mjs:/work/open.mjs:ro" \
  "$image" timeout --kill-after=10 240 node open.mjs sdk package 2>&1 | head -c 200000 >"$at/said"
came=${PIPESTATUS[0]}
set -e

LC_ALL=C tr -c '[:print:]\n\200-\377' ' ' <"$at/said" | sed 's/:\{2,\}/:/g; s/##\[/## [/g; s/^/  | /' | head -n 100 || true
if [ "$came" -ne 0 ]; then
  echo "x  its pages did not open as they have to ($came)"
  exit 1
fi
echo "ok its pages open as they have to"
