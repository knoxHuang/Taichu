#!/bin/bash
# Start only local dependencies. Sources and workspaces always live in a fresh temporary directory.
set -euo pipefail
lab="$(cd "$(dirname "$0")" && pwd)"
out="$(mktemp -d /tmp/taichu-l2.XXXXXX)"
echo "$out"
ai="${LOCAL_AI:-$HOME/.taichu/local-ai}"
for name in ${!TAICHU_@}; do unset "$name"; done
export HOME="$out" TAICHU_PI_DIR="$ai/pi" HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1
export npm_config_offline=true npm_config_update_notifier=false
test -f "$TAICHU_PI_DIR/dist/bundle/cli.js"
unset CHECK_BASELINE
if [[ "${1:-}" == --verify ]]; then export CHECK_BASELINE=1; fi
if [[ "${1:-}" == --model || "${1:-}" == --verify ]]; then
  export LOCAL_MLX_PORT=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
  "$ai/python/bin/python" -m mlx_lm.server --host 127.0.0.1 --port "$LOCAL_MLX_PORT" \
    --model "$ai/Qwen3-4B-Instruct-2507-4bit" --temp 0 --chat-template-args '{"enable_thinking":false}' > "$out/mlx.log" 2>&1 &
  pid=$!
  trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
  for ((i=0; i<90; i++)); do
    kill -0 "$pid"
    if grep -q "Starting httpd at 127.0.0.1 on port $LOCAL_MLX_PORT" "$out/mlx.log"; then break; fi
    sleep 1
  done
  grep 'Starting httpd' "$out/mlx.log"
else
  unset LOCAL_MLX_PORT
fi
node "$lab/run.mjs" 2>&1 | tee "$out/results.log"
