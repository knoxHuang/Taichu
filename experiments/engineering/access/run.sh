#!/bin/bash
# Run from the checkout root. All writes to src and tests are inside fresh /tmp copies.
set -euo pipefail
root=$PWD
lab=experiments/engineering/access
out=$(mktemp -d /tmp/tca.XXXXXX)
echo "$out"
export npm_config_offline=true npm_config_update_notifier=false
export HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1
ai=${LOCAL_AI:-$HOME/.taichu/local-ai}
export PI_ROOT=$ai/pi
unset TAICHU_VALIDATION TAICHU_REMOTE TAICHU_RELAY_TOKEN TAICHU_PI_DIR TAICHU_PI_PORT TAICHU_PI_MODEL_ID TAICHU_PI_MODEL_NAME
base=0b1ba11e42b8430bcf3efae13a697ff31c8cd01f
git rev-parse "$base" > "$out/head"
git status --short > "$out/status"
prepare() {
  cd "$root"
  mkdir "$out/$1"
  git archive "$base" src tests package.json package-lock.json tsconfig.json tsconfig.check.json | tar -x -C "$out/$1"
  mkdir -p "$out/$1/experiments/engineering"
  cp -R "$lab" "$out/$1/experiments/engineering/"
  ln -s "$root/node_modules" "$out/$1/node_modules"
  cd "$out/$1"
  export HOME="$out/$1/home"
  mkdir -p "$HOME"
}
patch_case() { git apply "$lab/$1.patch"; }
enable() {
  patch_case combined
  cp -R "$lab/packs" src/core/
  node "$lab/seal.mjs" loom count press
}
final_case() {
  enable
  patch_case acyclic
  patch_case grid-safe
  patch_case shared
  patch_case draw
}
build() { npm run build; }
run() { node "$lab/$1.mjs" "${@:2}"; }
case "${1:-edges}" in
  edges)
    prepare base
    run edges
    mkdir "$out/order"
    run ordering/run "$out/order"
    build
    run load
    prepare guard
    patch_case draw
    run edges --guard
    ;;
  models)
    prepare base
    build
    export TAICHU_PI_DIR="$PI_ROOT"
    run reopen "$out/reopen"
    run model "$out/proxy"
    run internal/run baseline "$out"
    prepare internal
    patch_case internal
    build
    run internal/run candidate "$out"
    ;;
  menu)
    prepare base
    build
    run tiny 0
    run direct "$out" --removed
    patch_case tiny
    build
    run tiny 1
    prepare direct
    patch_case direct
    build
    run direct "$out"
    prepare declared
    if run declared/check "$out" baseline >"$out/base-menu.log" 2>&1; then
      echo 'expected search to be missing in the original menu'; exit 1
    fi
    grep 'AssertionError.*搜索对话' "$out/base-menu.log"
    patch_case declared
    for mode in search both models empty invalid; do run declared/check "$out" "$mode"; done
    ;;
  agent)
    prepare agent
    patch_case route
    build
    export TAICHU_PI_DIR="$PI_ROOT"
    run agent/run "$out"
    ;;
  packs)
    prepare blocked
    patch_case loom-baseline
    build
    node --test tests/loom.test.ts
    if node --test tests/loom.acceptance.ts >"$out/blocked.log" 2>&1; then
      echo 'expected the frozen registry to reject loom'; exit 1
    fi
    grep -F 'loom: invalid control' "$out/blocked.log"
    prepare blind
    patch_case panels
    mkdir src/core/packs
    cp "$lab/packs/press.ts" src/core/packs/
    cp "$lab/blind/frozen.json" "$out/"
    build
    run blind/run "$out"
    prepare on
    enable
    build
    run view/run text "$out"
    patch_case grid
    build
    run view/run grid "$out"
    patch_case shared
    build
    run view/run shared "$out"
    ;;
  merged)
    prepare final
    final_case
    npm run test:fast
    npm run typecheck
    build
    run edges --guard
    run direct "$out"
    run view/run shared "$out"
    export TAICHU_PI_DIR="$PI_ROOT"
    run handoff "$out/handoff"
    run agent/run "$out"
    ;;
  windows)
    export TAICHU_PI_DIR="$PI_ROOT"
    for name in base on removed; do
      prepare "$name"
      if [[ $name != base ]]; then patch_case combined; fi
      if [[ $name = on ]]; then
        cp -R "$lab/packs" src/core/
        node "$lab/seal.mjs" loom count press
        for patch in acyclic grid-safe shared draw; do patch_case "$patch"; done
      fi
      if [[ $name = removed ]]; then git apply -R "$lab/combined.patch"; fi
      build
      run windows "$out/screens" "$name" > "$out/$name.jsonl"
    done
    for image in "$out"/screens/base-*.png; do cmp "$image" "${image/base-/removed-}"; done
    ;;
  verify)
    # Use only the two existing, trusted Qwen folders. No downloads.
    export TAICHU_PI_DIR="$PI_ROOT" TAICHU_PI_MODEL_NAME=Qwen3-4B-Instruct-2507-4bit
    export TAICHU_PI_PORT=$(node -e 'let s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
    cd "$out"
    HOME="$out" "$ai/python/bin/python" -m mlx_lm.server --host 127.0.0.1 --port "$TAICHU_PI_PORT" \
      --model "$ai/$TAICHU_PI_MODEL_NAME" --temp 0 --chat-template-args '{"enable_thinking":false}' > mlx.log 2>&1 &
    pid=$!
    trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
    for ((i=0; i<90; i++)); do
      kill -0 "$pid"
      if grep -q "Starting httpd at 127.0.0.1 on port $TAICHU_PI_PORT" "$out/mlx.log"; then break; fi
      sleep 1
    done
    grep 'Starting httpd' "$out/mlx.log"
    for name in base final removed; do
      prepare "$name"
      mkdir -m 700 "$HOME/.taichu"
      ln -s "$ai" "$HOME/.taichu/local-ai"
      if [[ $name = final ]]; then final_case; fi
      if [[ $name = removed ]]; then patch_case combined; git apply -R "$lab/combined.patch"; fi
      GIT_DIR="$(git -C "$root" rev-parse --absolute-git-dir)" GIT_WORK_TREE="$PWD" npm run verify 2>&1 | tee "$out/$name.log"
    done
    ;;
  *) echo 'edges | models | menu | agent | packs | merged | windows | verify'; exit 2;;
esac
echo "complete $out"
