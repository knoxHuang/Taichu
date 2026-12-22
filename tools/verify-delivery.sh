#!/bin/bash
# Called by deliver.py in an isolated copy of the exact candidate tree.
set -euo pipefail
mode=${1:-}
if [[ $# -gt 1 || ( -n "$mode" && "$mode" != --native-mlx ) ]]; then
  echo '用法：bash tools/verify-delivery.sh [--native-mlx]' >&2
  exit 2
fi

ai="$HOME/.taichu/local-ai"
export TAICHU_PI_DIR="$ai/pi"
if [[ "$(uname -s)" != Darwin ]]; then
  echo '完整回归需要 macOS 图形会话和本机 Pi 1.10.0。' >&2
  exit 1
fi
unset TAICHU_AGENT TAICHU_REMOTE TAICHU_RELAY_TOKEN TAICHU_PI_PORT TAICHU_PI_MODEL_ID TAICHU_PI_MODEL_NAME TAICHU_VISUAL_REF
if ! node --input-type=module -e '
  import { runtime } from "./src/shared/piRuntime.ts"
  if (!runtime({ name: "test", modelId: "default_model", port: 1024 })) process.exit(1)
'; then
  echo "本机 Pi 1.10.0 不可用，请检查 $TAICHU_PI_DIR 和 Node 24.15+。" >&2
  exit 1
fi

# Every retry gets a new HOME, so linking native dependencies never writes into the original HOME.
test_home=$(mktemp -d "${TMPDIR:-/tmp}/taichu-verify-home.XXXXXX")
export HOME="$test_home"
server=
cleanup() {
  if [[ -n "$server" ]]; then
    kill "$server" 2>/dev/null || true
    wait "$server" 2>/dev/null || true
  fi
  rm -rf -- "$test_home"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
export HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 npm_config_offline=true

if [[ -z "$mode" ]]; then
  export TAICHU_VERIFY_NATIVE_MLX=0
  echo '交付回归使用实际 Pi IPC 和本机固定回环响应。'
  npm run verify
  exit 0
fi

export TAICHU_VERIFY_NATIVE_MLX=1 TAICHU_PI_MODEL_NAME=Qwen3-4B-Instruct-2507-4bit
mkdir -p "$HOME/.taichu" "$HOME/.cache/huggingface/hub"
ln -s "$ai" "$HOME/.taichu/local-ai"
for model in "$TAICHU_PI_MODEL_NAME" Qwen3-0.6B-4bit; do
  if [[ ! -x "$ai/python/bin/python" || ! -f "$ai/$model/model.safetensors" ||
        ! -f "$ai/$model/config.json" || ! -f "$ai/$model/tokenizer_config.json" ]]; then
    echo "本机 MLX 回归需要可执行的 $ai/python/bin/python 和完整模型目录 $ai/$model" >&2
    exit 1
  fi
done

echo '发版回归使用实际 Pi IPC 和本机 MLX/Qwen 权重。'
port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
export TAICHU_PI_PORT="$port"
"$ai/python/bin/python" -m mlx_lm.server --model "$ai/$TAICHU_PI_MODEL_NAME" \
  --host 127.0.0.1 --port "$port" --chat-template-args '{"enable_thinking":false}' --temp 0 &
server=$!
for attempt in {1..60}; do
  if ! kill -0 "$server" 2>/dev/null; then
    echo '本机 MLX 进程在就绪前退出，请检查上方启动日志。' >&2
    exit 1
  fi
  if curl --noproxy '*' --max-time 3 -fs "http://127.0.0.1:$port/v1/models" | grep -q "$TAICHU_PI_MODEL_NAME"; then
    npm run verify
    exit 0
  fi
  sleep 1
done
echo '本机 MLX 服务未在等待期内就绪，请检查上方启动日志。' >&2
exit 1
