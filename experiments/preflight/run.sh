set -eu
umask 077
mkdir -p home
node socket.cjs server &
pid=$!
trap 'kill "$pid" || true' EXIT
for i in {1..100}; do
  if [[ -S p.sock ]]; then break; fi
  sleep 0.05
done
node socket.cjs get
node socket.cjs add
: "${E:?Set E to the Electron executable}"
HOME="$PWD/home" "$E" "$PWD/socket.cjs" --disable-background-networking --user-data-dir="$PWD/el-data"
node socket.cjs get
