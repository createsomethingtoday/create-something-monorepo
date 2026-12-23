#!/bin/sh
# Copies the tree-sitter C sources that the Rust Ground build uses into ts/vendor (not in git).
# Run `cargo fetch` in packages/ground first. The versions below are the ones Cargo resolves for
# Ground 0.5.4; change them together with Cargo.toml.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
reg=$(ls -d "${CARGO_HOME:-$HOME/.cargo}"/registry/src/*/ | head -1)
out="$here/ts/vendor"
rm -rf "$out"
mkdir -p "$out"
copy() {
    [ -d "$reg/$1" ] || { echo "missing $reg/$1: run cargo fetch" >&2; exit 1; }
    mkdir -p "$out/$2"
    cp -R "$reg/$1/$3" "$out/$2/"
}
copy tree-sitter-0.24.7 runtime src
copy tree-sitter-0.24.7 runtime include
copy tree-sitter-typescript-0.23.2 typescript common
copy tree-sitter-typescript-0.23.2 typescript typescript
copy tree-sitter-typescript-0.23.2 typescript tsx
copy tree-sitter-javascript-0.23.1 javascript src
copy tree-sitter-rust-0.23.3 rust src
copy tree-sitter-python-0.23.6 python src
echo "vendored into $out"
