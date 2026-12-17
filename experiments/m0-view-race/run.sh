#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
: "${ELECTRON:?Set ELECTRON to the absolute executable path}"
[[ "$ELECTRON" = /* && -x "$ELECTRON" && ! -d "$ELECTRON" ]]
out=$(mktemp -d /tmp/taichu-view-race.XXXXXX)
echo "$out"
export NODE="$(command -v node)"
for round in 1 2 3; do
  dir="$out/$round"
  mkdir "$dir"
  cp driver.cjs ../framework/hand/{relay,route}.cjs "$dir/"
  cp -R ../framework/hand/parts "$dir/"
  cat ../m0-reconnect/lab/core.cjs ../pi/e2e/gate.cjs > "$dir/core.cjs"
  cat hooks.js >> "$dir/parts/glow.js"
  cp "$dir/parts/glow.json" "$dir/source"
  (cd "$dir" && "$ELECTRON" "$dir/driver.cjs" --user-data-dir="$dir/profile" --disable-background-networking > desktop.log)
done
python3 verify.py "$out"
