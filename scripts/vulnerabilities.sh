#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
lock=$(realpath "$1")
empty=$(mktemp)
trap 'rm -f "$empty"' EXIT
source "$here/contained.sh"

came=0
contained bridge --tmpfs /tmp --volume "$lock:/lock/package-lock.json:ro" --volume "$empty:/nothing-ignored.toml:ro" \
  "$(cat "$here/../osv.image")" scan source --config=/nothing-ignored.toml --lockfile=/lock/package-lock.json || came=$?
if [ "$came" -eq 128 ]; then
  echo "ok its lockfile brings nothing to look for"
  exit 0
fi
exit "$came"
