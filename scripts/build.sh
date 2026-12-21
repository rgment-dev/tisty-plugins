#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tisty=$(cd "$1" && pwd) work=$(cd "$2" && pwd) out=$3
mine=$work/plugin

contained() {
  local network=$1
  shift
  docker run --rm --init --network "$network" \
    --user "$(id -u):$(id -g)" --cap-drop ALL --security-opt no-new-privileges \
    --pids-limit 1024 --memory 6g --read-only --tmpfs /tmp:exec,size=3g \
    --env HOME=/tmp --env npm_config_cache=/tmp/npm --env CI=true \
    --volume "$mine:/plugin" --workdir /plugin "$(cat "$here/../build.image")" "$@"
}
has() { node -e 'process.exit(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).scripts?.[process.argv[2]] ? 0 : 1)' "$mine/package.json" "$1"; }

node "$here/deps.mjs" locked "$mine"
contained bridge npm ci --ignore-scripts --no-audit --no-fund
node "$here/deps.mjs" installed "$mine" "$tisty"

if has types; then contained none npm run types; fi
contained none npm run build
tar -C "$mine" -cf "$out" package
