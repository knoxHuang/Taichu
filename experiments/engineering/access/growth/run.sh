#!/bin/bash
set -euo pipefail
root=$PWD
lab=experiments/engineering/access
out=$(mktemp -d /tmp/tcg.XXXXXX)
echo "$out"
export HOME=$out/home TAICHU_PI_DIR=disabled npm_config_offline=true npm_config_update_notifier=false
unset TAICHU_PI_PORT TAICHU_VALIDATION TAICHU_REMOTE TAICHU_RELAY_TOKEN
mkdir -p "$HOME" "$out/$lab"
if [[ ${1:-pack} == pack ]]; then
  # These patches and the blind-test hash belong to the original frozen host.
  git archive 0b1ba11e42b8430bcf3efae13a697ff31c8cd01f src tests package.json package-lock.json tsconfig.json tsconfig.check.json | tar -x -C "$out"
else
  git archive taichu-foundation-v1.0 src tests scripts package.json package-lock.json tsconfig.json tsconfig.check.json | tar -x -C "$out"
fi
ln -s "$root/node_modules" "$out/node_modules"
cp -R "$lab/growth" "$lab/seal.mjs" "$out/$lab/"
cd "$out"
if [[ ${1:-pack} == scale || ${1:-pack} == cold || ${1:-pack} == release ]]; then
  node "$lab/growth/$1.mjs"
  exit
fi
git apply "$root/$lab/combined.patch"
cp -R "$root/$lab/packs" src/core/
git apply "$root/$lab/acyclic.patch"
node "$lab/seal.mjs" loom count press
find src tests -type f | sort | xargs shasum -a 256 > hashes
shasum -a 256 hashes
node "$lab/growth/test.mjs"
cp "$lab/growth/captions.ts" src/core/packs/
node "$lab/seal.mjs" loom count press captions
node --test tests/architecture.test.ts
node "$lab/growth/fault.mjs"
npm run build
node "$lab/growth/integrate.mjs"
