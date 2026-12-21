#!/usr/bin/env bash
# Builds a plugin someone else wrote, in a container that sees its folder and nothing else.
# Only the install reaches the network, and it runs none of the code it brings.
#   build.sh <tisty> <work folder> <package.tar>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tisty=$(cd "$1" && pwd) work=$(cd "$2" && pwd) out=$3
mine=$work/plugins/mine

contained() {
  local network=$1
  shift
  docker run --rm --init --network "$network" \
    --user "$(id -u):$(id -g)" --cap-drop ALL --security-opt no-new-privileges \
    --pids-limit 1024 --memory 6g --read-only --tmpfs /tmp:exec,size=3g \
    --env HOME=/tmp --env npm_config_cache=/tmp/npm --env CI=true \
    --volume "$work/packages:/work/packages:ro" --volume "$mine:/work/plugins/mine" \
    --workdir /work/plugins/mine "$(cat "$here/../build.image")" "$@"
}
has() { node -e 'process.exit(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).scripts?.[process.argv[2]] ? 0 : 1)' "$mine/package.json" "$1"; }

node "$here/deps.mjs" locked "$mine"
contained bridge npm ci --ignore-scripts --no-audit --no-fund
# Read before any of its code runs, while what is installed is still what the registry sent.
node "$here/deps.mjs" installed "$mine" "$tisty"

if has check; then contained none npm run check; fi
contained none npm run build
# Kept as it was left, links included, before the tests can touch it. Whoever reads it refuses a link.
tar -C "$mine" -cf "$out" package
contained none npm test
