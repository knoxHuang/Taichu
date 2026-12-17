#!/bin/bash
# Called by deliver.py in an isolated copy of the exact candidate tree.
set -euo pipefail
ai="$HOME/.taichu/local-ai"
export HOME="$PWD/../test-home"
mkdir -p "$HOME/.taichu" "$HOME/.cache/huggingface/hub"
ln -s "$ai" "$HOME/.taichu/local-ai"
export HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 npm_config_offline=true
export TAICHU_PI_DIR="$ai/pi" TAICHU_PI_MODEL_NAME=Qwen3-4B-Instruct-2507-4bit
port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
export TAICHU_PI_PORT="$port"
"$ai/python/bin/python" -m mlx_lm.server --model "$ai/$TAICHU_PI_MODEL_NAME" \
  --host 127.0.0.1 --port "$port" --chat-template-args '{"enable_thinking":false}' --temp 0 &
server=$!
trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true' EXIT
for attempt in {1..60}; do
  kill -0 "$server"
  if curl --noproxy '*' --max-time 3 -fs "http://127.0.0.1:$port/v1/models" | grep -q "$TAICHU_PI_MODEL_NAME"; then
    npm run verify
    exit 0
  fi
  sleep 1
done
echo '本机模型未就绪。' >&2
exit 1
