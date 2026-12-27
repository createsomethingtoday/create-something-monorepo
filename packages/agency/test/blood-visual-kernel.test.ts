import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildCylinderGeometry } from '../src/lib/visual/webgl2Host.ts';

const wasmPath = new URL('../static/wasm/agency-visual.wasm', import.meta.url);
const pkgJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('pipeline x-axis cutaway cylinder opens toward the +y/+z desktop camera', () => {
  const cutawayCenter = -Math.PI / 4;
  const cutawayArc = (96 * Math.PI) / 180;
  const shellStart = cutawayCenter + cutawayArc / 2;
  const shellLen = Math.PI * 2 - cutawayArc;
  const geo = buildCylinderGeometry(0.46, 14, 36, shellStart, shellLen, 'x');

  // Desktop camera looks from (0, +0.34*d, +1.0*d) toward (0, 0, 0).
  // Verify no shell vertex lies inside the camera-facing opening around direction (0, +0.34, +1.0).
  const camDirY = 0.34 / Math.hypot(0.34, 1);
  const camDirZ = 1 / Math.hypot(0.34, 1);
  let maxDotTowardCamera = -1;
  for (let i = 0; i < geo.positions.length; i += 3) {
    const ny = geo.positions[i + 1] / 0.46;
    const nz = geo.positions[i + 2] / 0.46;
    const dot = ny * camDirY + nz * camDirZ;
    if (dot > maxDotTowardCamera) maxDotTowardCamera = dot;
  }
  assert.ok(
    maxDotTowardCamera < Math.cos((20 * Math.PI) / 180),
    `Expected camera-facing cutaway opening; found shell vertex with cos(angle)=${maxDotTowardCamera.toFixed(3)}`
  );
});

test('packages/agency has no Three.js dependency and ships valid Blood visual Wasm', async () => {
  assert.equal(pkgJson.dependencies?.three, undefined, 'three should be removed from dependencies');
  assert.equal(pkgJson.devDependencies?.['@types/three'], undefined, '@types/three should be removed');

  for (const file of ['inspectionRenderer.ts', 'paperPressureRenderer.ts', 'pipelineRenderer.ts']) {
    const src = readFileSync(new URL(`../src/lib/visual/${file}`, import.meta.url), 'utf8');
    assert.ok(!/from\s+['"]three['"]/.test(src), `${file} must not import three`);
  }

  const bytes = readFileSync(wasmPath);
  assert.ok(WebAssembly.validate(bytes), 'agency-visual.wasm must be valid WebAssembly');
  const mod = await WebAssembly.compile(bytes);
  const instance = new WebAssembly.Instance(mod, {});
  const exp = instance.exports as Record<string, CallableFunction> & { memory: WebAssembly.Memory };
  exp.__wasm_call_ctors?.();

  const pProj = exp.blood_alloc(64, 16) >>> 0;
  const pView = exp.blood_alloc(64, 16) >>> 0;
  const pVP = exp.blood_alloc(64, 16) >>> 0;
  const pPt = exp.blood_alloc(12, 16) >>> 0;
  const pSt = exp.blood_alloc(32, 16) >>> 0;
  try {
    exp.mat4_persp(pProj, 16, 0.6, 1.5, 0.1, 60.0);
    exp.mat4_look_at(pView, 16, 0, 2, 10, 0, 0, 0, 0, 1, 0);
    exp.mat4_mul(pVP, 16, pProj, 16, pView, 16);
    exp.project_point(pVP, 16, 0, 0, 0, pPt, 3);
    const pt = new Float32Array(exp.memory.buffer, pPt, 3);
    assert.ok(Math.abs(pt[0] - 0.5) < 0.001, 'center X projects to 0.5');
    assert.ok(Math.abs(pt[1] - 0.5) < 0.001, 'center Y projects to 0.5');
    assert.equal(pt[2], 1, 'origin is visible inside frustum');

    exp.pipeline_step(pSt, 8, 0.016, 0.8, 1, 2, 1, 0, 1, 1, 1);
    const st = new Float32Array(exp.memory.buffer, pSt, 8);
    assert.ok(Math.abs(st[0] - 0.8) < 0.001, 'reduced motion snaps flow progress');
    assert.equal(st[5], 1, 'held opacity snaps to 1');
  } finally {
    exp.blood_free(pProj, 64);
    exp.blood_free(pView, 64);
    exp.blood_free(pVP, 64);
    exp.blood_free(pPt, 12);
    exp.blood_free(pSt, 32);
  }
});
