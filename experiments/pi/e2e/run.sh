#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
: "${PI_MODULES:?Set PI_MODULES to external node_modules containing Pi 1.10.0}"
: "${PI_WEIGHTS:?Set PI_WEIGHTS to the local MLX model directory}"
: "${ELECTRON:?Set ELECTRON to the Electron executable}"
[[ "$PI_MODULES" = /* && "$PI_WEIGHTS" = /* && "$ELECTRON" = /* && -x "$ELECTRON" ]]
work=$(mktemp -d /tmp/taichu-view.XXXXXX)
echo "$work"
cp ../probe.py ./*.py view.cjs ../../framework/hand/{relay,route}.cjs "$work"
cp -R ../../framework/hand/parts "$work/"
cat ../../m0-reconnect/lab/core.cjs gate.cjs > "$work/core.cjs"
cd "$work"
ln -s "$PI_MODULES" node_modules
node -e 'if(require("./node_modules/@earendil-works/pi-coding-agent/package.json").version!=="1.10.0")throw Error("Pi version")'
export TMPDIR="$work" HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HOME="$work/hf"
cp parts/glow.json source
python3 run.py --model >pi.jsonl
python3 verify.py .
