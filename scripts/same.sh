#!/usr/bin/env bash
set -euo pipefail
if [ "$(sha256sum <"$1" | cut -d' ' -f1)" != "$2" ]; then
  if [ "$(tr -d '\r' <"$1" | sha256sum | cut -d' ' -f1)" = "$2" ]; then
    echo "The manifest.json of its repository at that commit ends its lines as Windows does, and the one proposed in Tisty does not. In that repository, write \`* text=auto eol=lf\` in .gitattributes, run \`git add --renormalize .\` and commit it, in a higher version."
    exit 1
  fi
  echo "The manifest.json of its repository at that commit is not, byte by byte, the one proposed in Tisty."
  exit 1
fi
echo "ok its manifest.json is the one proposed in Tisty"
