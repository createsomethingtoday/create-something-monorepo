#!/bin/sh
# Builds build/ground and build/ground-mcp from the Blood sources, with the commit and the target in `build-info`.
# Needs: blood 0.0.19 on PATH, a C compiler, and ts/vendor (tools/vendor-tree-sitter.sh).
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
cd "$here"
[ -d ts/vendor ] || { echo "ts/vendor is missing: run tools/vendor-tree-sitter.sh" >&2; exit 1; }
sha=$(git rev-parse HEAD 2>/dev/null || echo unknown)
if [ "$sha" != unknown ] && [ -n "$(git status --porcelain -- . 2>/dev/null)" ]; then sha="$sha-dirty"; fi
case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) target=aarch64-apple-darwin ;;
    Darwin-x86_64) target=x86_64-apple-darwin ;;
    Linux-x86_64) target=x86_64-unknown-linux-gnu ;;
    Linux-aarch64) target=aarch64-unknown-linux-gnu ;;
    *) target=unknown ;;
esac
info=cli/build_info.blood
keep=$(mktemp)
cp "$info" "$keep"
trap 'cp "$keep" "$info"; rm -f "$keep"' EXIT
sed -e "s|^pub const SOURCE_SHA: str = .*|pub const SOURCE_SHA: str = \"$sha\"|" \
    -e "s|^pub const TARGET_TRIPLE: str = .*|pub const TARGET_TRIPLE: str = \"$target\"|" "$keep" > "$info"
mkdir -p build
blood build ground_cli.main --release -o build/ground
blood build ground_mcp.main --release -o build/ground-mcp
