set -eu
: "${E:?Set E to the Electron executable}"
export NODE="$(command -v node)"
export HOME="$PWD"
function probe_step { "$E" "$PWD/demo.cjs" "$1" --disable-background-networking --user-data-dir="$PWD/profile" ; }
shasum -a 256 route.cjs demo.cjs
probe_step empty
probe_step first
probe_step reopen
mkdir -p detached
mv parts/glow.* detached/
trap 'mv detached/glow.* parts/' EXIT
probe_step removed
shasum -a 256 route.cjs demo.cjs
