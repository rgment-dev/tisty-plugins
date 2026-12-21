#!/usr/bin/env bash
# Tells whether two builds of one commit left the same package. What cannot be built again cannot be signed again either.
#   alike.sh <package.tar> <package.tar>
set -euo pipefail
at=$(mktemp -d)
trap 'rm -rf "$at"' EXIT
for one in 1 2; do
  mkdir "$at/$one"
  tar -C "$at/$one" --no-same-owner --no-same-permissions -xf "${!one}"
done
if ! diff -rq --no-dereference "$at/1" "$at/2" | sed "s|$at/||g"; then
  echo "Built twice from the same commit, its package came out different." >&2
  exit 1
fi
echo "ok it comes out the same each time"
