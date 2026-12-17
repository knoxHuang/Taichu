#!/bin/bash
# Run from the project root. No network, Pi or original workspace.
set -euo pipefail
root="$PWD"
out=$(mktemp -d /tmp/taichu-clean.XXXXXX)
echo "$out"
if [[ "${1:-}" == --working ]]; then
  # Capture uncommitted sources once. Every run gets the same files and a fresh dist.
  tar -cf "$out/candidate.tar" src tests scripts package.json package-lock.json tsconfig.json tsconfig.check.json
  shasum -a 256 "$out/candidate.tar"
else
  ref=$(git rev-parse --verify "${1:-HEAD}^{commit}")
fi
for i in 1 2 3; do
  work="$out/$i"
  mkdir "$work"
  if [[ -f "$out/candidate.tar" ]]; then
    tar -xf "$out/candidate.tar" -C "$work"
  else
    git archive "$ref" src tests package.json package-lock.json tsconfig.json tsconfig.check.json | tar -xf - -C "$work"
    if git cat-file -e "$ref:scripts" 2>/dev/null; then
      git archive "$ref" scripts | tar -xf - -C "$work"
    fi
  fi
  ln -s "$root/node_modules" "$work/node_modules"
  (
    cd "$work"
    export TAICHU_PI_DIR=disabled
    unset TAICHU_PI_PORT TAICHU_PI_SCREEN TAICHU_SCREENSHOT
    npm run typecheck
    npm run build
    node --test --test-concurrency=1 --test-timeout=30000 tests/{architecture,contracts,core,dependencies,desktop,extensions,history,polish,rpc,workbench}.test.ts
  ) > "$out/$i.log" 2>&1 || { tail -50 "$out/$i.log"; exit 1; }
  tail -8 "$out/$i.log"
  grep -Eq 'skipped 0$' "$out/$i.log"
done
