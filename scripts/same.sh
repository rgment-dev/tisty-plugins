#!/usr/bin/env bash
# Holds the manifest of the author's repository to the one proposed in Tisty, which is the one people read there.
#   same.sh <manifest.json> <sha256>
set -euo pipefail
if [ "$(sha256sum <"$1" | cut -d' ' -f1)" != "$2" ]; then
  echo "The manifest.json of its repository at that commit is not, byte by byte, the one proposed in Tisty."
  exit 1
fi
echo "ok its manifest.json is the one proposed in Tisty"
