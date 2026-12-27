import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const wasmDir = import.meta.dirname;
const bloodDir = resolve(wasmDir, '..');
const pkgDir = resolve(bloodDir, '..');
const repoRoot = resolve(pkgDir, '../..');
const wasmLocal = resolve(wasmDir, 'operating-bundle.wasm');
const distWasmDir = resolve(pkgDir, 'dist/wasm');
const distWasm = resolve(distWasmDir, 'operating-bundle.wasm');
const drawWasmDir = resolve(repoRoot, 'packages/mapping-canvas/static/wasm');
const drawWasm = resolve(drawWasmDir, 'operating-bundle.wasm');

if (process.argv.includes('--compile')) {
  const blood = process.env.BLOOD_BIN || resolve(process.env.HOME || '', '.blood/bin/blood');
  execFileSync(blood, ['check'], { cwd: bloodDir, stdio: 'inherit' });
  execFileSync(blood, ['test'], { cwd: bloodDir, stdio: 'inherit' });
  execFileSync(blood, ['lint'], { cwd: bloodDir, stdio: 'inherit' });
  execFileSync(
    blood,
    [
      'build',
      'operating_bundle_wasm',
      '--target',
      'wasm32-unknown-unknown',
      '--emit',
      'cdylib',
      '-o',
      wasmLocal
    ],
    { cwd: bloodDir, stdio: 'inherit' }
  );
}

if (!existsSync(wasmLocal)) {
  throw new Error('Missing operating-bundle.wasm — run `node blood/wasm/build.mjs --compile`');
}
const bytes = readFileSync(wasmLocal);
if (!WebAssembly.validate(bytes)) {
  throw new Error('Invalid Blood Wasm module: operating-bundle.wasm');
}
mkdirSync(distWasmDir, { recursive: true });
copyFileSync(wasmLocal, distWasm);
if (existsSync(resolve(repoRoot, 'packages/mapping-canvas/static'))) {
  mkdirSync(drawWasmDir, { recursive: true });
  if (!existsSync(drawWasm) || Buffer.compare(readFileSync(drawWasm), bytes) !== 0) {
    copyFileSync(wasmLocal, drawWasm);
  }
}
console.log(
  `Built operating-bundle.wasm (${bytes.byteLength} bytes) -> dist/wasm and mapping-canvas/static/wasm`
);
