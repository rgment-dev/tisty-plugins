#!/usr/bin/env bash
# Breaks the template and holds that each copy is stopped, for its own reason and before a package is left to sign.
# Then holds that a build which reaches for the network finds none.
#   broken.sh <tisty> <work folder>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tisty=$1 work=$2

licence() { sed -i 's/"license": "MIT"/"license": "WTFPL"/' "$1/manifest.json" "$1/package.json"; }
heavy() { head -c 3000000 /dev/urandom | base64 >>"$1/README.md"; }
undeclared() { sed -i 's/^if (into) void draw(into);$/&\nvoid call("docs.list", {});/' "$1/src/view.ts"; }

stopped() {
  local broken=$1 why=$2 at=$work/$1
  mkdir -p "$at"
  cp -R "$tisty/templates/plugin" "$at/source"
  "$broken" "$at/source"
  if diff -rq "$tisty/templates/plugin" "$at/source" >/dev/null; then
    echo "x  $broken: nothing was broken"
    return 1
  fi
  if ! { "$here/lay.sh" "$tisty" "$at/source" "$at/work" && "$here/build.sh" "$tisty" "$at/work" "$at/package.tar"; } >"$at/build.log" 2>&1; then
    echo "x  $broken: it did not even build"
    cat "$at/build.log"
    return 1
  fi
  if "$here/judge.sh" "$tisty" "$at/source" "$at/package.tar" "$at/out" >"$at/judge.log" 2>&1; then
    echo "x  $broken: it was let through"
    return 1
  fi
  if ! grep -qF "$why" "$at/judge.log" || [ -e "$at/out/package.zip" ]; then
    echo "x  $broken: it was not stopped for that"
    cat "$at/judge.log"
    return 1
  fi
  echo "ok $broken: $(grep -F "$why" "$at/judge.log" | head -1 | sed 's/^ *//')"
}

# The install before it does reach npm, so what stops this one is the container the build runs in.
alone() {
  local at=$work/alone
  mkdir -p "$at"
  cp -R "$tisty/templates/plugin" "$at/source"
  sed -i '1i await fetch("https://registry.npmjs.org/").then(() => console.log("REACHED"), (why) => { console.log("UNREACHABLE", why.cause?.code); process.exit(1); });' "$at/source/build.mjs"
  "$here/lay.sh" "$tisty" "$at/source" "$at/work"
  if "$here/build.sh" "$tisty" "$at/work" "$at/package.tar" >"$at/build.log" 2>&1 || ! grep -q '^UNREACHABLE' "$at/build.log"; then
    echo "x  alone: the build was not cut off from the network"
    cat "$at/build.log"
    return 1
  fi
  echo "ok alone: the build finds no network ($(grep '^UNREACHABLE' "$at/build.log"))"
}

failed=0
stopped licence 'the license "WTFPL" is not one a plugin or what it bundles may be under' || failed=1
stopped heavy 'the .zip is past the package limit' || failed=1
stopped undeclared 'the package calls docs.list and manifest.json does not ask for docs.read' || failed=1
alone || failed=1
exit "$failed"
