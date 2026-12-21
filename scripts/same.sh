#!/usr/bin/env bash
set -euo pipefail
if [ "$(sha256sum <"$1" | cut -d' ' -f1)" != "$2" ]; then
  echo "The manifest.json of its repository at that commit is not, byte by byte, the one proposed in Tisty."
  exit 1
fi
echo "ok its manifest.json is the one proposed in Tisty"
