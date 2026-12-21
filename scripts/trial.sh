#!/usr/bin/env bash
# Signs the template's package with a key made here and thrown away, and reads the index back as the app does.
#   trial.sh <tisty> <package.zip> <sha256>
set -euo pipefail
cd "$(dirname "$0")/.."
tisty=$1 package=$2 sha256=$3
at=$(mktemp -d)
trap 'rm -rf "$at"' EXIT
directory() { cargo run -q --locked -- "$@"; }

root=$(directory new-key "$at/key")
TISTY_DIRECTORY_KEY=$(cat "$at/key/TISTY_DIRECTORY_KEY.txt")
TISTY_DIRECTORY_CERTIFICATE=$(cat "$at/key/TISTY_DIRECTORY_CERTIFICATE.txt")
export TISTY_DIRECTORY_KEY TISTY_DIRECTORY_CERTIFICATE

mkdir "$at/packages"
directory sign "$package" "$at/packages/template.zip" --sha256 "$sha256" --manifest "$tisty/templates/plugin/manifest.json"
directory index "$at/packages" "$at/directory.json" --repository rgdevment/tisty-plugins --withdrawn withdrawn.json
directory open "$at/directory.json" "$at/packages" --root "$root"
