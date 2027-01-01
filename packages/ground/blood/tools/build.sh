#!/bin/sh
# Builds build/ground and build/ground-mcp from the Blood sources, with the commit and the target in `build-info`.
# Needs: blood 0.0.30 on PATH, a C compiler, and ts/vendor (tools/vendor-tree-sitter.sh).
# GROUND_TARGET=<triple> builds for another target (x86_64-apple-darwin on an Apple Silicon Mac).
# GROUND_SOURCE_SHA=<commit> sets the commit in `build-info`; the default is the checkout's HEAD.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
cd "$here"
[ -d ts/vendor ] || { echo "ts/vendor is missing: run tools/vendor-tree-sitter.sh" >&2; exit 1; }
sha=${GROUND_SOURCE_SHA:-$(git rev-parse HEAD 2>/dev/null || echo unknown)}
if [ "$sha" != unknown ] && [ -n "$(git status --porcelain -- . 2>/dev/null)" ]; then sha="$sha-dirty"; fi
case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) host=aarch64-apple-darwin ;;
    Darwin-x86_64) host=x86_64-apple-darwin ;;
    Linux-x86_64) host=x86_64-unknown-linux-gnu ;;
    Linux-aarch64) host=aarch64-unknown-linux-gnu ;;
    MINGW*-x86_64 | MSYS*-x86_64) host=x86_64-pc-windows-msvc ;;
    *) host=unknown ;;
esac
target=${GROUND_TARGET:-$host}
cross=""
[ "$target" = "$host" ] || cross="--target $target"
# Blood 0.0.22 cannot write x86-64 Mach-O objects one unit at a time (a relocation that the
# object format does not have). Full LTO writes one object, which does not have that relocation.
[ "$cross" = "--target x86_64-apple-darwin" ] && cross="$cross --lto full"
exe=""
case "$target" in *-windows-*) exe=.exe ;; esac
info=cli/build_info.blood
keep=$(mktemp)
cp "$info" "$keep"
trap 'cp "$keep" "$info"; rm -f "$keep"' EXIT
sed -e "s|^pub const SOURCE_SHA: str = .*|pub const SOURCE_SHA: str = \"$sha\"|" \
    -e "s|^pub const TARGET_TRIPLE: str = .*|pub const TARGET_TRIPLE: str = \"$target\"|" "$keep" > "$info"
mkdir -p build
# $cross is empty or two words.
# shellcheck disable=SC2086
blood build ground_command.main --release $cross -o "build/ground$exe"
# shellcheck disable=SC2086
blood build ground_mcp.main --release $cross -o "build/ground-mcp$exe"
