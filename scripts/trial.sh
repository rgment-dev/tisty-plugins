#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tisty=$1 package=$2 sha256=$3
at=$(mktemp -d)
trap 'rm -rf "$at"' EXIT
directory() { cargo run -q --locked -- "$@"; }

TISTY_SIGNING_PASSWORD=$(openssl rand -hex 16)
directory new-keys "$at/secrets" main spare --no-password
printf '%s\n%s\n' "$TISTY_SIGNING_PASSWORD" "$TISTY_SIGNING_PASSWORD" |
  "${MINISIGN:-minisign}" -G -p "$at/secrets/community.pub" -s "$at/secrets/community.secret" >/dev/null
mkdir "$at/keys" "$at/packages"
directory roots "$at/secrets" "$at/keys"
echo null >"$at/keys/list.json"
directory list "$at/secrets" "$at/keys" --until "$(date -u -d '+364 days' +%F)" --community community
TISTY_SIGNING_KEY=$(cat "$at/secrets/community.secret")
export TISTY_SIGNING_KEY TISTY_SIGNING_PASSWORD

cp "$package" "$at/packages/template.zip"
echo '{"author":"rgment-dev","on":"2026-12-24"}' >"$at/packages/template.zip.listed.json"
directory seal "$package" "$at/packages/template.zip.seal.json" --keys "$at/keys" --sha256 "$sha256" --manifest "$tisty/npm/create-plugin/template/manifest.json"
directory index "$at/packages" "$at/directory.json" "$at/abouts.json" --keys "$at/keys" --repository rgment-dev/tisty-plugins --withdrawn withdrawn.json
directory open "$at/directory.json" "$at/packages" --keys "$at/keys"
[ "$(directory open "$at/directory.json" "$at/packages" --keys "$at/keys" | jq '.entries | length')" = 1 ]
