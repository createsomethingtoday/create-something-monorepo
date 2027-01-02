#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
SOURCE="${BLOOD_P2P_SOURCE:-$ROOT/../../../../upstream}"
PIN=86eaf73502f3d351ded9b5ffea060f25c247b1b5
BLOOD="${BLOOD:-$HOME/.blood/toolchains/v0.0.28/blood}"
if [[ "$(uname -s)" != Darwin ]]; then
  echo 'This native host adapter currently requires macOS, Swift/CryptoKit and Blood 0.0.28.' >&2
  exit 1
fi
[[ "$(git -C "$SOURCE" rev-parse HEAD)" == "$PIN" ]] || { echo 'Blood P2P source revision mismatch' >&2; exit 1; }
"$BLOOD" --version | grep -q '^blood 0.0.28 ' || { echo 'Blood 0.0.28 required' >&2; exit 1; }
mkdir -p "$ROOT/.build/source"
# Build only the pinned committed tree, in this sidecar's exclusively owned build directory.
git -C "$SOURCE" archive "$PIN" | tar -xf - -C "$ROOT/.build/source"
(
  cd "$ROOT/.build/source"
  "$BLOOD" build p2p_ffi.main --emit cdylib --release \
    --emit-header "$ROOT/.build/blood_p2p.h" -o "$ROOT/.build/libblood_p2p.dylib"
)
swiftc -O -import-objc-header "$ROOT/.build/blood_p2p.h" "$ROOT/main.swift" \
  -L "$ROOT/.build" -lblood_p2p -Xlinker -rpath -Xlinker @executable_path \
  -o "$ROOT/.build/substrate-blood-p2p"
{
  echo "blood_p2p_revision=$PIN"
  "$BLOOD" --version
  swiftc --version
  shasum -a 256 "$ROOT/.build/substrate-blood-p2p" "$ROOT/.build/libblood_p2p.dylib"
} > "$ROOT/.build/build-receipt.txt"
echo "$ROOT/.build/substrate-blood-p2p"
