#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tisty=$(cd "$1" && pwd) work=$(cd "$2" && pwd) out=$3
mine=$work/plugin
most=$((150 * 1024))
source "$here/contained.sh"

inside() {
  local network=$1
  shift
  contained "$network" --tmpfs /tmp:exec,size=3g --env npm_config_cache=/tmp/npm \
    --volume "$mine:/plugin" --workdir /plugin "$(cat "$here/../build.image")" "$@"
}
has() { node -e 'process.exit(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).scripts?.[process.argv[2]] ? 0 : 1)' "$mine/package.json" "$1"; }

node "$here/deps.mjs" locked "$mine"
inside bridge npm ci --ignore-scripts --no-audit --no-fund
node "$here/deps.mjs" installed "$mine" "$tisty"

if has types; then inside none npm run types; fi
inside none npm run build
if ! (ulimit -f "$most" && tar -C "$mine" -cf "$out" package); then
  echo "package/ was not kept: unpacked it may weigh 150 MB at most" >&2
  exit 1
fi
