#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ELECTRON:?Set ELECTRON to the absolute path of the Electron executable}"
if [[ "$ELECTRON" != /* || ! -x "$ELECTRON" || -d "$ELECTRON" ]]; then
 echo 'ELECTRON 需指向 Electron 可执行文件的绝对路径' >&2
 exit 1
fi
out=$(mktemp -d /tmp/tc-output-XXXXXX)
echo "$out"
function run_fixture(){
 local key=$1
 shift
 node lab/run.cjs "$@" 2>&1 | tee "$out/$key.txt"
 local root
 root=$(awk '/^ROOT /{print $2}' "$out/$key.txt")
 test -s "$root/complete.json"
 mkdir "$out/$key"
 for f in complete.json trace.jsonl source workspace.json starts observed.json worker-observation stage published; do
  if test -e "$root/$f"; then cp -R "$root/$f" "$out/$key/"; fi
 done
}
for fault in untargeted running flat unowned; do
 for mode in bad good; do run_fixture "$fault-$mode" "$fault" "$mode"; done
done
for round in 1 2 3; do run_fixture "reverse-$round" reverse good; done
node lab/owners.cjs | tee "$out/locks.txt"

for round in 1 2 3; do run_fixture "main-$round"; done
python3 verify.py "$out"
echo "complete $out"
