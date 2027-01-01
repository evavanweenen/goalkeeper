#!/usr/bin/env bash
# Uploads src/ to Google. The first run creates the Sheet and the app; later runs update
# the app at the same address.
set -euo pipefail
cd "$(dirname "$0")"
# Use the copy in .tools/ if there is one, otherwise let npx fetch clasp.
export PATH="$PWD/.tools/node/bin:$PATH"
clasp=(npx --yes @google/clasp)
if [ -x .tools/node_modules/.bin/clasp ]; then clasp=("$PWD/.tools/node_modules/.bin/clasp"); fi

if [ ! -f .clasp.json ]; then
  manifest=$(mktemp)
  cp src/appsscript.json "$manifest"
  "${clasp[@]}" create-script --type sheets --title "Goalkeeper" --rootDir src
  cp "$manifest" src/appsscript.json   # creating a script replaces this file with a default one
  rm "$manifest"
fi

"${clasp[@]}" push --force

if [ -f .deployment-id ]; then
  "${clasp[@]}" create-deployment --deploymentId "$(cat .deployment-id)" --description "Goalkeeper"
else
  output=$("${clasp[@]}" create-deployment --description "Goalkeeper")
  echo "$output"
  id=$(grep -oE 'AKfy[A-Za-z0-9_-]+' <<<"$output" | head -1) || { echo "No deployment id found in the output above." >&2; exit 1; }
  echo "$id" > .deployment-id
fi
echo
echo "App: https://script.google.com/macros/s/$(cat .deployment-id)/exec"
