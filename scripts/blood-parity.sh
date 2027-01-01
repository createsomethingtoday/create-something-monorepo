#!/usr/bin/env bash
# Same checks for CI and desktop agents. Keep the default receipt small enough for chat.
set -euo pipefail
cd "$(dirname "$0")/.."
version=0.0.30
if [[ -x "$HOME/.blood/toolchains/v$version/blood" ]]; then
  export PATH="$HOME/.blood/toolchains/v$version:$PATH"
fi
BLOOD_EXEC=$(command -v blood) || { echo "Install Blood $version" >&2; exit 2; }
actual=$(blood --version)
echo "$actual on $(uname -sm)"
[[ "$actual" == "blood $version "* ]] || { echo "Expected Blood $version" >&2; exit 2; }
if [[ $(uname -s) == Darwin ]]; then
  for suffix in "" @22; do
    if [[ -x /opt/homebrew/opt/llvm$suffix/bin/clang ]]; then
      export BLOOD_CC=${BLOOD_CC:-/opt/homebrew/opt/llvm$suffix/bin/clang}
    fi
    if [[ -x /opt/homebrew/opt/lld$suffix/bin/wasm-ld ]]; then
      export BLOOD_WASM_LD=${BLOOD_WASM_LD:-/opt/homebrew/opt/lld$suffix/bin/wasm-ld}
    fi
  done
fi
export PATH="$PWD/packages/render-pipeline/node_modules/.bin:$PATH"
OUT=$(mktemp -d "${TMPDIR:-/tmp}/blood-parity.XXXXXXXX")
finish() {
  local status=$?
  if (( status != 0 )) && [[ -f "$OUT/log" ]]; then
    echo "FAILED $suite (exit $status)" >&2
    if [[ -n ${CI:-} ]]; then cat "$OUT/log" >&2; else head -c 2500 "$OUT/log" >&2; fi
  fi
  rm -rf "$OUT"
  exit "$status"
}
trap finish EXIT
verify() {
  local pkg=$1
  echo "Checking $pkg"
  (cd "packages/$pkg" && blood check && blood lint && blood test)
}

# 1. simulation-blood (native + wasm32 + Rust differential oracle)
suite=simulation-blood
(
  verify "$suite"
  cd "packages/$suite"
  blood build simulation_cli.main --release -o "$OUT/simulation-blood"
  blood build simulation_wasm --release --target wasm32-unknown-unknown --emit cdylib -o "$OUT/simulation.wasm"
  ls -lh "$OUT/simulation-blood" "$OUT/simulation.wasm"
  BLOOD_BIN="$BLOOD_EXEC" node tools/compare-oracle.mjs
) > "$OUT/log" 2>&1
echo "PASS $suite"
if [[ -n ${CI:-} ]]; then cat "$OUT/log"; fi

# 2. ascii-renderer-blood (native + wasm32 + TS/CLI/Wasm differential oracle)
suite=ascii-renderer-blood
(
  verify "$suite"
  cd "packages/$suite"
  blood build ascii_renderer_cli.main --release -o "$OUT/ascii-renderer-blood"
  blood build ascii_renderer_wasm --release --target wasm32-unknown-unknown --emit cdylib -o "$OUT/ascii-renderer.wasm"
  ls -lh "$OUT/ascii-renderer-blood" "$OUT/ascii-renderer.wasm"
  BLOOD_BIN="$BLOOD_EXEC" node tools/compare-oracle.mjs
) > "$OUT/log" 2>&1
echo "PASS $suite"
if [[ -n ${CI:-} ]]; then cat "$OUT/log"; fi

# 3. bundle-scanner-blood (native + wasm32 + TS/CLI/Wasm differential oracle)
suite=bundle-scanner-blood
(
  verify "$suite"
  cd "packages/$suite"
  blood build bundle_scanner_cli.main --release -o "$OUT/bundle-scanner-blood"
  blood build bundle_scanner_wasm --target wasm32-unknown-unknown --emit cdylib -o "$OUT/bundle-scanner.wasm"
  ls -lh "$OUT/bundle-scanner-blood" "$OUT/bundle-scanner.wasm"
  node tools/compare-oracle.mjs --bin "$OUT/bundle-scanner-blood" --wasm "$OUT/bundle-scanner.wasm"
) > "$OUT/log" 2>&1
echo "PASS $suite"
if [[ -n ${CI:-} ]]; then cat "$OUT/log"; fi

# 4. render-pipeline-blood (native + wasm32 + TS/CLI/Wasm differential oracle)
suite=render-pipeline-blood
(
  verify "$suite"
  cd "packages/$suite"
  blood build render_pipeline_cli.main --release -o "$OUT/render-pipeline-blood"
  blood build render_pipeline_wasm --target wasm32-unknown-unknown --emit cdylib -o "$OUT/render-pipeline.wasm"
  ls -lh "$OUT/render-pipeline-blood" "$OUT/render-pipeline.wasm"
  BLOOD_BIN="$BLOOD_EXEC" BLOOD_CLI="$OUT/render-pipeline-blood" BLOOD_WASM="$OUT/render-pipeline.wasm" node tools/compare-oracle.mjs
) > "$OUT/log" 2>&1
echo "PASS $suite"
if [[ -n ${CI:-} ]]; then cat "$OUT/log"; fi

# 5. triad-audit-blood (native + schema/CLI/live MCP stdio oracle)
suite=triad-audit-blood
(
  verify "$suite"
  cd "packages/$suite"
  blood build --release -o "$OUT/triad-audit-blood"
  ls -lh "$OUT/triad-audit-blood"
  BLOOD_BIN="$OUT/triad-audit-blood" node tools/compare-oracle.mjs
) > "$OUT/log" 2>&1
echo "PASS $suite"
if [[ -n ${CI:-} ]]; then cat "$OUT/log"; fi

# 6. zellij-cockpit-blood (native + Rust source/render parity oracle)
suite=zellij-cockpit-blood
(
  verify "$suite"
  cd "packages/$suite"
  blood build --release -o "$OUT/zellij-cockpit-blood"
  ls -lh "$OUT/zellij-cockpit-blood"
  BLOOD_BIN="$OUT/zellij-cockpit-blood" node tools/compare-oracle.mjs
) > "$OUT/log" 2>&1
echo "PASS $suite"
if [[ -n ${CI:-} ]]; then cat "$OUT/log"; fi

# 7. exception-flow-blood (native + flow.ts verbatim parity oracle)
suite=exception-flow-blood
(
  verify "$suite"
  cd "packages/$suite"
  blood build --release -o "$OUT/exception-flow-blood"
  ls -lh "$OUT/exception-flow-blood"
  BLOOD_BIN="$OUT/exception-flow-blood" node tools/compare-oracle.mjs
) > "$OUT/log" 2>&1
echo "PASS $suite"
if [[ -n ${CI:-} ]]; then cat "$OUT/log"; fi

echo "PASS 7/7 Blood parity suites"
