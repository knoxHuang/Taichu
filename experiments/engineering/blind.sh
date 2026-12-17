#!/bin/bash
# Prepare isolated copies, never modify the source checkout.
set -euo pipefail
root="$PWD"
out=$(mktemp -d /tmp/taichu-blind.XXXXXX)
echo "$out"
cp experiments/engineering/tasks.txt "$out/tasks"
for ref in baseline-m04 architecture-trial; do
  for task in A B C merged; do
    dir="$out/$ref-$task"
    mkdir "$dir"
    git archive "$ref" | tar -xf - -C "$dir"
    ln -s "$root/node_modules" "$dir/node_modules"
    (
      cd "$dir"
      git init -qb main
      echo /node_modules >> .git/info/exclude
      git add .
      git -c user.name=Lab -c user.email=lab@invalid commit -qm original
    )
  done
done
