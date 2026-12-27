import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const bloodDir = import.meta.dirname;
const pkgDir = resolve(bloodDir, '../../../..');
const wasmLocal = resolve(bloodDir, 'visual.wasm');
const staticDir = resolve(pkgDir, 'static/wasm');
const wasmStatic = resolve(staticDir, 'agency-visual.wasm');

if (process.argv.includes('--compile')) {
  const blood = process.env.BLOOD_BIN || resolve(process.env.HOME || '', '.blood/bin/blood');
  execFileSync(blood, ['check'], { cwd: bloodDir, stdio: 'inherit' });
  execFileSync(blood, ['test'], { cwd: bloodDir, stdio: 'inherit' });
  execFileSync(
    blood,
    ['build', 'agency_visual', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '-o', wasmLocal],
    { cwd: bloodDir, stdio: 'inherit' }
  );
}

if (!existsSync(wasmLocal)) {
  throw new Error('Missing visual.wasm — run with --compile');
}
const bytes = readFileSync(wasmLocal);
if (!WebAssembly.validate(bytes)) {
  throw new Error('Invalid Blood Wasm module: visual.wasm');
}
mkdirSync(staticDir, { recursive: true });
copyFileSync(wasmLocal, wasmStatic);
console.log(`Built packages/agency/static/wasm/agency-visual.wasm (${bytes.byteLength} bytes)`);
