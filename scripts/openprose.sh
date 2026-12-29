#!/usr/bin/env bash
# Build from the current sources. The Blood CLI never invokes an agent or a tool.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd -P)
pkg="$root/packages/openprose-blood"
if [[ $# != 1 ]]; then
  echo "Usage: bash scripts/openprose.sh check|catalog|bundle|build|test" >&2
  exit 2
fi
command_name=$1
case "$command_name" in check|catalog|bundle|build|test) ;; *) echo "Unknown command: $command_name" >&2; exit 2 ;; esac
version=0.0.25
compiler=${BLOOD_BIN:-}
if [[ -z "$compiler" ]]; then
  compiler="$HOME/.blood/toolchains/v$version/blood"
  [[ -x "$compiler" ]] || compiler=blood
fi
if [[ "$("$compiler" --version 2>/dev/null || true)" != "blood $version "* ]]; then
  echo "OpenProse requires Blood $version. Set BLOOD_BIN to the pinned compiler." >&2
  exit 2
fi
cd "$pkg"
out=$(mktemp -d "$pkg/.openprose-build.XXXXXXXX")
trap 'rm -rf "$out"' EXIT
flags=()
if [[ "$command_name" == test || "$command_name" == build ]]; then
  flags=(--release)
  "$compiler" check
  "$compiler" lint
  if [[ "$command_name" == test ]]; then "$compiler" test; fi
  "$compiler" build staging.main --release -o "$out/staging-policy"
fi
"$compiler" build openprose_cli.main ${flags[@]+"${flags[@]}"} -o "$out/openprose" >&2
cd "$root"
case "$command_name" in
  build)
    "$out/openprose" check "$root"
    mv -f "$out/openprose" "$pkg/openprose"
    mv -f "$out/staging-policy" "$pkg/staging-policy"
    ;;
  test)
    "$out/openprose" check "$root"
    # Exercise the same exported file in Substrate's native Blood reader, too.
    (cd "$root/packages/database-layer/blood" && "$compiler" build operating_bundle_cli.main -o "$out/bundle-reader")
    export OPENPROSE_BUNDLE_READER="$out/bundle-reader"
    export OPENPROSE_BIN="$out/openprose" TEMPLATE_REVIEW_POLICY_BIN="$out/staging-policy"
    node --experimental-strip-types --test scripts/test/openprose-*.test.mjs .agents/prose/bin/test/template-review-run.test.mjs
    ;;
  *) "$out/openprose" "$command_name" "$root" ;;
esac
