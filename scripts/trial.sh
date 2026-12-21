#!/usr/bin/env bash
# Seals the template's package with keys made here and thrown away, and reads the index back as the app does.
#   trial.sh <tisty> <package.zip> <sha256>
set -euo pipefail
cd "$(dirname "$0")/.."
tisty=$1 package=$2 sha256=$3
at=$(mktemp -d)
trap 'rm -rf "$at"' EXIT
directory() { cargo run -q --locked -- "$@"; }

TISTY_COMMUNITY_PASSWORD=$(openssl rand -hex 16)
directory new-keys "$at/secrets" main spare --no-password
# With a password, as the real one has, so the signer is seen to open it.
paired() {
  printf '%s\n%s\n' "$TISTY_COMMUNITY_PASSWORD" "$TISTY_COMMUNITY_PASSWORD" |
    "${MINISIGN:-minisign}" -G "${@:2}" -p "$at/secrets/community.$1.pub" -s "$at/secrets/community.$1" >/dev/null
}
paired ed -E
paired pq
mkdir "$at/keys" "$at/packages"
directory roots "$at/secrets" "$at/keys"
echo null >"$at/keys/list.json"
directory list "$at/secrets" "$at/keys" --until "$(date -u -d '+1 year' +%F)" --community community
TISTY_COMMUNITY_ED=$(cat "$at/secrets/community.ed")
TISTY_COMMUNITY_PQ=$(cat "$at/secrets/community.pq")
export TISTY_COMMUNITY_ED TISTY_COMMUNITY_PQ TISTY_COMMUNITY_PASSWORD

cp "$package" "$at/packages/template.zip"
directory seal "$package" "$at/packages/template.zip.seal.json" --keys "$at/keys" --sha256 "$sha256" --manifest "$tisty/templates/plugin/manifest.json"
directory index "$at/packages" "$at/directory.json" --keys "$at/keys" --repository rgdevment/tisty-plugins --withdrawn withdrawn.json
directory open "$at/directory.json" "$at/packages" --keys "$at/keys"
[ "$(directory open "$at/directory.json" "$at/packages" --keys "$at/keys" | jq '.entries | length')" = 1 ]
