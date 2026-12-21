#!/usr/bin/env bash
# repeat.sh <tisty> <plugin source> <work folder>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tisty=$1 source=$2 work=$3

"$here/lay.sh" "$source" "$work"
work=$(cd "$work" && pwd)
rm -rf "$work/plugin/tisty"
cp -R "$tisty/templates/plugin/tisty" "$work/plugin/tisty"
mkdir -p "$work/kept"

contained() {
  local network=$1
  shift
  docker run --rm --init --network "$network" \
    --user "$(id -u):$(id -g)" --cap-drop ALL --security-opt no-new-privileges \
    --pids-limit 1024 --memory 6g --shm-size 1g --read-only --tmpfs /tmp:exec,size=4g \
    --env HOME=/tmp --env npm_config_cache=/kept/npm --env PLAYWRIGHT_BROWSERS_PATH=/kept/browsers --env CI=true \
    --volume "$work/plugin:/plugin" --volume "$work/kept:/kept" --workdir /plugin "$(cat "$here/../tests.image")" "$@"
}
contained bridge npm ci --ignore-scripts --no-audit --no-fund
contained bridge npx --no-install playwright-core install chromium
contained none env npm_config_offline=true node tisty/check.mjs
