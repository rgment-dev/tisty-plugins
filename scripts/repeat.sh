#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tisty=$1 source=$2 work=$3 official=${4:-}

"$here/lay.sh" "$source" "$work"
work=$(cd "$work" && pwd)
rm -rf "$work/plugin/sdk"
cp -R "$tisty/templates/plugin/sdk" "$work/plugin/sdk"
mkdir -p "$work/kept" "$work/empty"
playwright=$(jq -r '.packages["node_modules/playwright-core"].version // ""' "$work/plugin/package-lock.json")
if ! [[ $playwright =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "package-lock.json names no released playwright-core to open the pages with" >&2
  exit 1
fi

contained() {
  local network=$1 folder=$2
  shift 2
  docker run --rm --init --network "$network" \
    --user "$(id -u):$(id -g)" --cap-drop ALL --security-opt no-new-privileges \
    --pids-limit 1024 --memory 6g --shm-size 1g --read-only --tmpfs /tmp:exec,size=4g \
    --env HOME=/tmp --env npm_config_cache=/kept/npm --env PLAYWRIGHT_BROWSERS_PATH=/kept/browsers --env CI=true \
    --volume "$folder:/plugin" --volume "$work/kept:/kept" --workdir /plugin "$(cat "$here/../tests.image")" "$@"
}
contained bridge "$work/plugin" npm ci --ignore-scripts --no-audit --no-fund
contained bridge "$work/empty" npx --yes "playwright-core@$playwright" install chromium
contained none "$work/plugin" env npm_config_offline=true node sdk/check.mjs $official
