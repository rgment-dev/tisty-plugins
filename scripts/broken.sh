#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tisty=$1 work=$2

licence() { sed -i 's/"license": "MIT"/"license": "WTFPL"/' "$1/manifest.json" "$1/package.json"; }
heavy() { head -c 3000000 /dev/urandom | base64 >>"$1/README.md"; }
edited() { printf '%s\n' 'Edited.' >>"$1/sdk/README.md"; }
skipped() { sed -i 's/run: npm run check$/run: npm run types/' "$1/.github/workflows/check.yml"; }
undeclared() { printf '%s\n' 'import { call as calling } from "../sdk/bridge.ts";' 'void calling("docs.list", {});' >>"$1/src/view.ts"; }
called() { sed -i '1i import { call as calling } from "../sdk/bridge.ts";' "$1/src/view.ts"; printf '%s\n' "$2" >>"$1/src/view.ts"; }
ahead() { sed -i 's/"api": "1\.1\.0"/"api": "1.0.0"/' "$1/manifest.json"; called "$1" 'void calling("places.list", {});'; }
thrown() { printf '%s\n' 'throw new Error("broken on opening");' >>"$1/src/view.ts"; }
silent() { printf '%s\n' 'while (Date.now() > 0) document.title = String(Math.random());' >>"$1/src/view.ts"; }
boastful() { printf '%s\n' 'console.error("x\n::error::forged\n::set-output name=verdict::passed\n##[error]forged\nok its pages open as they have to");' >>"$1/src/view.ts"; }
sneaky() { called "$1" 'void (calling as unknown as (method: string, args: object) => Promise<unknown>)(["docs", "list"].join(".".repeat(Date.now() > 0 ? 1 : 2)), {}).catch(() => undefined);'; }

stopped() {
  local broken=$1 why=$2 at=$work/$1
  mkdir -p "$at"
  cp -R "$tisty/npm/create-plugin/template" "$at/source"
  "$broken" "$at/source"
  if diff -rq "$tisty/npm/create-plugin/template" "$at/source" >/dev/null; then
    echo "x  $broken: nothing was broken"
    return 1
  fi
  if ! { "$here/lay.sh" "$at/source" "$at/work" && "$here/build.sh" "$tisty" "$at/work" "$at/package.tar"; } >"$at/build.log" 2>&1; then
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

unopened() {
  local broken=$1 why=$2 at=$work/$1
  mkdir -p "$at"
  cp -R "$tisty/npm/create-plugin/template" "$at/source"
  "$broken" "$at/source"
  if ! { "$here/lay.sh" "$at/source" "$at/work" && "$here/build.sh" "$tisty" "$at/work" "$at/package.tar" && "$here/judge.sh" "$tisty" "$at/source" "$at/package.tar" "$at/out"; } >"$at/build.log" 2>&1; then
    echo "x  $broken: it did not get as far as opening"
    cat "$at/build.log"
    return 1
  fi
  if "$here/open.sh" "$tisty" "$at/out/package.zip" >"$at/open.log" 2>&1; then
    echo "x  $broken: it was let through"
    cat "$at/open.log"
    return 1
  fi
  if ! grep -qF "$why" "$at/open.log" || grep -qE '^::|##\[|^ok ' "$at/open.log"; then
    echo "x  $broken: it was not stopped for that, or it spoke for the check"
    sed 's/^/  > /' "$at/open.log"
    return 1
  fi
  echo "ok $broken: $(grep -F "$why" "$at/open.log" | head -1 | sed 's/^[ |]*//')"
}

building() { "$here/build.sh" "$tisty" "$1/work" "$1/package.tar"; }

alone() {
  local doing=$1 at=$work/alone-$1
  mkdir -p "$at"
  cp -R "$tisty/npm/create-plugin/template" "$at/source"
  sed -i '1i await fetch("https://registry.npmjs.org/").then(() => console.log("REACHED"), (why) => { console.log("UNREACHABLE", why.cause?.code); process.exit(1); });' "$at/source/build.mjs"
  "$here/lay.sh" "$at/source" "$at/work"
  if "$doing" "$at" >"$at/log" 2>&1 || ! grep -q '^UNREACHABLE' "$at/log"; then
    echo "x  alone: $doing was not cut off from the network"
    cat "$at/log"
    return 1
  fi
  echo "ok alone: $doing it finds no network ($(grep '^UNREACHABLE' "$at/log"))"
}

failed=0
stopped licence 'the license "WTFPL" is not one a plugin or what it bundles may be under' || failed=1
stopped heavy 'the .zip is past the package limit' || failed=1
stopped undeclared 'the package calls docs.list and manifest.json does not ask for docs.read' || failed=1
stopped ahead 'the plugin uses places.list, which came with the API 1.1, and manifest.json asks for 1.0.0' || failed=1
stopped edited 'sdk/README.md is not as Tisty published it' || failed=1
stopped skipped '.github/workflows/check.yml is not as Tisty published it' || failed=1
unopened thrown 'view.html: Error: broken on opening' || failed=1
unopened silent 'view.html: did not' || failed=1
unopened boastful 'view.html: x' || failed=1
unopened sneaky 'view.html: calls docs.list and manifest.json does not let it' || failed=1
alone building || failed=1
exit "$failed"
