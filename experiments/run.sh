#!/bin/bash
# Run the historical probes in private copies. Never move or overwrite the source fixtures.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
root=$(cd .. && pwd)
case "${1:-}" in
  m0-view-race) exec bash m0-view-race/run.sh ;;
  m0-open-file) exec python3 m0-open-file/run.py ;;
  m0-process-tree) exec python3 m0-process-tree/run.py ;;
  m0-reconnect) exec bash m0-reconnect/all.sh ;;
  framework|preflight)
    if [[ "${ELECTRON:-}" != /* || ! -x "$ELECTRON" || -d "$ELECTRON" ]]; then
      echo '请将 ELECTRON 设为 Electron 可执行文件的绝对路径。' >&2
      exit 1
    fi
    export E="$ELECTRON" NODE="$(command -v node)"
    ;;
  pi|skill-trials|media|engine|doc-preview) ;;
  *) echo '用法：bash experiments/run.sh {pi|m0-reconnect|m0-process-tree|m0-open-file|m0-view-race|preflight|framework|engine|skill-trials|media|doc-preview}' >&2; exit 2 ;;
esac
work=$(mktemp -d /tmp/taichu-run.XXXXXX)
echo "实验输出 $work"
case "$1" in
  pi)
    cp pi/*.mjs pi/*.py "$work/"
    cd "$work"
    if [[ -n "${PI_MODULES:-}" ]]; then
      [[ "$PI_MODULES" = /* && -d "$PI_MODULES" ]] || { echo 'PI_MODULES 需要绝对目录路径' >&2; exit 2; }
      ln -s "$PI_MODULES" node_modules
    else
      npm install --prefix "$work" --ignore-scripts --no-fund --no-audit --save-exact @earendil-works/pi-coding-agent@1.10.0
    fi
    node -e 'if(require("./node_modules/@earendil-works/pi-coding-agent/package.json").version !== "1.10.0") throw Error("需要 Pi 1.10.0")'
    export TMPDIR="$work" HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HOME="$work/hf"
    if [[ -n "${PI_WEIGHTS:-}" ]]; then
      [[ "$PI_WEIGHTS" = /* && -f "$PI_WEIGHTS/model.safetensors" ]] || { echo 'PI_WEIGHTS 需要本机模型目录的绝对路径' >&2; exit 2; }
      python3 cases.py --model
    else
      python3 cases.py
    fi
    python3 verify.py "$work"
    ;;
  preflight)
    cp -R preflight "$work/"
    cd "$work/preflight"
    node crash.cjs
    node reload.mjs
    mkdir isolated
    (cd run && node dev.cjs && node --permission --allow-fs-read=. --allow-fs-write=. dev.cjs)
    bash cut.sh
    python3 cancel.py
    bash run.sh
    ;;
  framework)
    cp -R framework "$work/"
    cd "$work/framework"
    export HOME="$work"
    for test in probe again; do
      mkdir "ipc/$test"
      (cd "ipc/$test" && node "../$test.cjs")
    done
    node "$root/.agents/skills/taichu-verify/scripts/check-replay.mjs" < ipc/again/observed.json
    # Replay a fixed proposal, without invoking a model.
    echo '{"action":"gain","type":"slider","value":3}' > generated.json
    for dir in lab lab/alternate hand; do
      mkdir -p "$dir"/{read,out}
      printf unchanged > "$dir/read/canary"
      node -e 'process.stdout.write("abcdef".repeat(2048))' > "$dir/read/sample"
    done
    function desktop_probe() {
      local entry=$1
      shift
      "$E" "$PWD/$entry" "$@" --disable-background-networking --user-data-dir="$PWD/profile"
    }
    (cd lab && bash run.sh && desktop_probe race.cjs)
    cp generated.json lab/alternate/saved.json
    (cd lab/alternate && desktop_probe race.cjs && desktop_probe hold.cjs '{"action":"digest","type":"slider","value":20}')
    (cd hand && desktop_probe check.cjs capture && mv parts/glow.* . && desktop_probe check.cjs cold && desktop_probe late.cjs)
    python3 compare-repair.py
    ;;
  engine)
    cp -R framework/engine "$work/"
    cd "$work/engine"
    bash eng.sh
    ;;
  skill-trials)
    for test in replay delayed views versions timing controls; do node "skill-trials/$test.mjs"; done
    (cd "$work" && node "$root/experiments/skill-trials/export/compare.cjs")
    ;;
  media)
    cd "$work"
    python3 "$root/experiments/skill-trials/media/run.py"
    ;;
  doc-preview)
    cd "$work"
    node "$root/experiments/doc-preview/check.cjs" "$root"
    ;;
esac
