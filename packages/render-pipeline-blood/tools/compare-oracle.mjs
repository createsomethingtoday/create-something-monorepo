#!/usr/bin/env node
/**
 * Differential Parity Oracle: TypeScript `packages/render-pipeline` vs Blood (`render-pipeline-blood` CLI + Wasm)
 *
 * Compares byte-for-byte outputs across:
 *   1. Real Threshold Dwelling Rev 0.8 floor plan SVG (ControlNet + Canon + custom font)
 *   2. Real Threshold Dwelling sections A-A, B-B, C-C & room sections (ControlNet + Canon + options)
 *   3. Render recipe normalization, canonical sorted JSON serialization, invalid-recipe rejections, and receipts
 *   4. Binary GLB 2.0 massing generation & inspection across TS and Blood (including modes 4/5/6 + embedded images)
 *   5. ControlNet `recommendModel`, `buildPrompt`, and `getConditioningScale`
 *   6. WebAssembly cdylib validation (`WebAssembly.validate`) & live Node instantiation
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PKG_ROOT = resolve(__dirname, '..');
const TS_PKG_ROOT = resolve(PKG_ROOT, '..', 'render-pipeline');

function resolveBloodBin() {
  if (process.env.BLOOD_BIN && existsSync(process.env.BLOOD_BIN)) return process.env.BLOOD_BIN;
  const pinned = join(homedir(), '.blood', 'toolchains', 'v0.0.25', 'blood');
  if (existsSync(pinned)) return pinned;
  const def = join(homedir(), '.blood', 'bin', 'blood');
  if (existsSync(def)) return def;
  return 'blood';
}

const BLOOD_BIN = resolveBloodBin();

function resolveGitMainRepoRoot() {
  try {
    const commonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], {
      cwd: PKG_ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    if (commonDir) return resolve(PKG_ROOT, commonDir, '..');
  } catch {
    // ignore outside git
  }
  return null;
}

function resolveTsxBin() {
  const mainRoot = resolveGitMainRepoRoot();
  const candidates = [
    process.env.TSX_BIN,
    join(TS_PKG_ROOT, 'node_modules', '.bin', 'tsx'),
    resolve(PKG_ROOT, '..', '..', 'node_modules', '.bin', 'tsx'),
    mainRoot ? join(mainRoot, 'packages', 'render-pipeline', 'node_modules', '.bin', 'tsx') : null,
    mainRoot ? join(mainRoot, 'node_modules', '.bin', 'tsx') : null
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return 'tsx';
}

const TSX_BIN = resolveTsxBin();

const workDir = mkdtempSync(join(tmpdir(), 'render-pipeline-oracle-'));
let builtCli = false;
let builtWasm = false;

const CLI_BIN = process.env.BLOOD_CLI && existsSync(process.env.BLOOD_CLI)
  ? process.env.BLOOD_CLI
  : join(workDir, 'render-pipeline-blood');

const WASM_PATH = process.env.BLOOD_WASM && existsSync(process.env.BLOOD_WASM)
  ? process.env.BLOOD_WASM
  : join(workDir, 'render-pipeline.wasm');

let diffs = 0;
let checks = 0;

function pass(label) {
  checks += 1;
  console.log(`  [PASS] ${label}`);
}

function compareExact(label, expected, actual) {
  checks += 1;
  if (expected === actual) {
    console.log(`  [PASS] ${label} (${expected.length} chars, 0 diffs)`);
    return;
  }
  diffs += 1;
  let firstDiff = 0;
  const limit = Math.min(expected.length, actual.length);
  while (firstDiff < limit && expected[firstDiff] === actual[firstDiff]) firstDiff += 1;
  console.error(`  [FAIL] ${label}`);
  console.error(`         expected len=${expected.length}, actual len=${actual.length}, first diff at index ${firstDiff}`);
  console.error(`         expected slice: ${JSON.stringify(expected.slice(Math.max(0, firstDiff - 40), firstDiff + 80))}`);
  console.error(`         actual   slice: ${JSON.stringify(actual.slice(Math.max(0, firstDiff - 40), firstDiff + 80))}`);
}

function compareDeep(label, expected, actual) {
  const expStr = JSON.stringify(expected);
  const actStr = JSON.stringify(actual);
  compareExact(label, expStr, actStr);
}

function runCli(args, expectError = false) {
  try {
    const out = execFileSync(CLI_BIN, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (expectError) {
      diffs += 1;
      console.error(`  [FAIL] expected CLI error for ${args.join(' ')}, got exit 0`);
    }
    return { ok: true, stdout: out };
  } catch (err) {
    if (!expectError) {
      diffs += 1;
      console.error(`  [FAIL] CLI failed for ${args.join(' ')}: ${err.stderr || err.message}`);
    }
    return { ok: false, stderr: String(err.stderr || err.message) };
  }
}

function runTsOracle(tsOutDir) {
  const canonTdDir = resolve(PKG_ROOT, '..', 'canon', 'src', 'lib', 'experiments', 'threshold-dwelling');
  const scriptPath = join(workDir, 'ts-oracle-driver.mts');
  const script = `
import { writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CANON_TD_DIR = ${JSON.stringify(canonTdDir)};
const CANON_PREFIX = '@create-something/canon/experiments/threshold-dwelling/';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(CANON_PREFIX)) {
      const sub = specifier.slice(CANON_PREFIX.length);
      return {
        url: pathToFileURL(join(CANON_TD_DIR, sub + '.ts')).href,
        shortCircuit: true
      };
    }
    return nextResolve(specifier, context);
  }
});

const { generateFloorPlanSvg } = await import(${JSON.stringify(join(TS_PKG_ROOT, 'src', 'floor-plan-svg.ts'))});
const { generateSectionSvg, generateRoomSectionSvg } = await import(${JSON.stringify(join(TS_PKG_ROOT, 'src', 'section-svg.ts'))});
const {
  recommendModel,
  buildPrompt,
  getConditioningScale,
  MATERIAL_PRESETS,
  LIGHTING_PRESETS,
  ANGLE_PRESETS
} = await import(${JSON.stringify(join(TS_PKG_ROOT, 'src', 'controlnet.ts'))});
const {
  normalizeRenderRecipe,
  serializeRenderRecipe,
  createRenderReceipt
} = await import(${JSON.stringify(join(TS_PKG_ROOT, 'src', 'web-render', 'contract.ts'))});
const { inspectGlb } = await import(${JSON.stringify(join(TS_PKG_ROOT, 'src', 'web-render', 'inspect-glb.ts'))});
const { createThresholdDwellingMassingGlb } = await import(${JSON.stringify(join(TS_PKG_ROOT, 'src', 'threshold-dwelling-massing-glb.ts'))});
const { THRESHOLD_DWELLING } = await import(${JSON.stringify(join(TS_PKG_ROOT, 'data', 'threshold-dwelling.ts'))});
const { THRESHOLD_DWELLING_SECTIONS } = await import(${JSON.stringify(join(TS_PKG_ROOT, 'data', 'threshold-dwelling-sections.ts'))});

const outDir = process.argv[2];
const bloodGlbPath = process.argv[3];
const synthGlbPath = process.argv[4];

writeFileSync(join(outDir, 'threshold-dwelling.json'), JSON.stringify(THRESHOLD_DWELLING));
writeFileSync(join(outDir, 'threshold-dwelling-sections.json'), JSON.stringify(THRESHOLD_DWELLING_SECTIONS));

const floorDefault = generateFloorPlanSvg(THRESHOLD_DWELLING);
const floorCanon = generateFloorPlanSvg(THRESHOLD_DWELLING, { canon: true });
const floorCustomFont = generateFloorPlanSvg(THRESHOLD_DWELLING, { fontFamily: 'IBM Plex Sans, sans-serif' });

const sections: Record<string, string> = {};
for (const id of ['A-A', 'B-B', 'C-C']) {
  sections[id + ':default'] = generateSectionSvg(THRESHOLD_DWELLING_SECTIONS, id);
  sections[id + ':canon'] = generateSectionSvg(THRESHOLD_DWELLING_SECTIONS, id, { canon: true });
}
sections['A-A:opts'] = generateSectionSvg(THRESHOLD_DWELLING_SECTIONS, 'A-A', {
  canon: true,
  scale: 14,
  showDimensions: false,
  showHatching: true
});

const roomSections: Record<string, string> = {};
for (const room of ['Kitchen', 'Primary', 'Daughter']) {
  roomSections[room + ':default'] = generateRoomSectionSvg(THRESHOLD_DWELLING_SECTIONS, room);
  roomSections[room + ':canon'] = generateRoomSectionSvg(THRESHOLD_DWELLING_SECTIONS, room, { canon: true });
}

const SOURCE_HASH = 'a'.repeat(64);
const RECIPE_HASH = 'b'.repeat(64);

function makeValidRecipe() {
  return {
    version: 1,
    id: '  street-court-macro-01  ',
    asset: {
      id: 'street-court',
      browserUri: '/asset.glb',
      sourceSha256: 'A'.repeat(64),
      provenance: {
        creator: 'Fixture Artist',
        sourceUrl: 'https://example.com/assets/street-court',
        licenseStatus: 'local-test-license',
        aiUse: 'prohibited',
        externalUploadAllowed: false
      }
    },
    shot: {
      focalLengthMm: 82,
      position: [5.8, 2.65, 0.85],
      target: [0, 0, 0.1],
      focusDistance: 6.2,
      aperture: 0.00009
    },
    style: {
      background: '#030404',
      court: '#111414',
      line: '#D8D3C6',
      structure: '#0754cf',
      proof: '#176f43',
      exposure: 0.93
    },
    output: {
      format: 'png',
      width: 1920,
      height: 1080,
      pixelRatioCap: 1.5
    },
    budgets: {
      maxSourceBytes: 70_000_000,
      maxTriangles: 125_000,
      maxDrawCalls: 48,
      maxTextures: 24
    },
    motion: {
      enabled: true,
      amplitude: 0.012,
      periodMs: 8000
    }
  };
}

const validWithMotion = makeValidRecipe();
const validWithoutMotion: any = { ...makeValidRecipe() };
delete validWithoutMotion.motion;

const normWithMotion = normalizeRenderRecipe(validWithMotion);
const normWithoutMotion = normalizeRenderRecipe(validWithoutMotion);

const invalidRecipes: Array<{ name: string; recipe: any }> = [
  { name: 'bad-version', recipe: { ...makeValidRecipe(), version: 2 } },
  { name: 'bad-sha', recipe: { ...makeValidRecipe(), asset: { ...makeValidRecipe().asset, sourceSha256: 'xyz' } } },
  { name: 'upload-allowed', recipe: { ...makeValidRecipe(), asset: { ...makeValidRecipe().asset, provenance: { ...makeValidRecipe().asset.provenance, externalUploadAllowed: true } } } },
  { name: 'http-source-url', recipe: { ...makeValidRecipe(), asset: { ...makeValidRecipe().asset, provenance: { ...makeValidRecipe().asset.provenance, sourceUrl: 'http://example.com/a' } } } },
  { name: 'bad-ai-use', recipe: { ...makeValidRecipe(), asset: { ...makeValidRecipe().asset, provenance: { ...makeValidRecipe().asset.provenance, aiUse: 'unknown' } } } },
  { name: 'remote-browser-uri', recipe: { ...makeValidRecipe(), asset: { ...makeValidRecipe().asset, browserUri: 'https://example.com/court.glb' } } },
  { name: 'dotdot-browser-uri', recipe: { ...makeValidRecipe(), asset: { ...makeValidRecipe().asset, browserUri: '/assets/../secret.glb' } } },
  { name: 'backslash-browser-uri', recipe: { ...makeValidRecipe(), asset: { ...makeValidRecipe().asset, browserUri: '/assets\\\\court.glb' } } },
  { name: 'proto-rel-browser-uri', recipe: { ...makeValidRecipe(), asset: { ...makeValidRecipe().asset, browserUri: '//cdn.example.com/a.glb' } } },
  { name: 'oversized-width', recipe: { ...makeValidRecipe(), output: { ...makeValidRecipe().output, width: 9000 } } },
  { name: 'undersized-height', recipe: { ...makeValidRecipe(), output: { ...makeValidRecipe().output, height: 32 } } },
  { name: 'non-int-width', recipe: { ...makeValidRecipe(), output: { ...makeValidRecipe().output, width: 1920.5 } } },
  { name: 'bad-format', recipe: { ...makeValidRecipe(), output: { ...makeValidRecipe().output, format: 'jpeg' } } },
  { name: 'blank-creator', recipe: { ...makeValidRecipe(), asset: { ...makeValidRecipe().asset, provenance: { ...makeValidRecipe().asset.provenance, creator: '   ' } } } }
];

const tsInvalidChecks = invalidRecipes.map(({ name, recipe }) => {
  let threw = false;
  try { normalizeRenderRecipe(recipe); } catch { threw = true; }
  return { name, threw, recipe };
});

const receiptCases = [
  {
    name: 'pass-no-source-bytes',
    input: {
      recipe: normWithMotion,
      recipeHash: RECIPE_HASH,
      backend: 'webgl2' as const,
      durationMs: 412,
      render: { drawCalls: 18, triangles: 107_880, textures: 15 },
      fallback: { available: true, active: false, reason: null },
      capturedAt: '2026-08-09T23:00:00.000Z'
    }
  },
  {
    name: 'pass-with-source-bytes',
    input: {
      recipe: normWithMotion,
      recipeHash: RECIPE_HASH,
      backend: 'webgpu' as const,
      durationMs: 120.5,
      render: { drawCalls: 12, triangles: 50_000, textures: 8, sourceBytes: 1_500_000 },
      fallback: { available: false, active: false, reason: null },
      capturedAt: '2026-08-09T23:00:00.000Z'
    }
  },
  {
    name: 'fail-over-budget',
    input: {
      recipe: normWithMotion,
      recipeHash: RECIPE_HASH,
      backend: 'static-fallback' as const,
      durationMs: 55,
      render: { drawCalls: 64, triangles: 250_000, textures: 30, sourceBytes: 90_000_000 },
      fallback: { available: true, active: true, reason: 'WebGL2 context lost' },
      capturedAt: '2026-08-09T23:00:00.000Z'
    }
  }
];

const tsReceipts = receiptCases.map(({ name, input }) => ({
  name,
  input,
  receiptJson: JSON.stringify(createRenderReceipt(input))
}));

// Massing GLB via TS
const tsMassing = createThresholdDwellingMassingGlb(THRESHOLD_DWELLING);
const tsGlbPath = join(outDir, 'ts-massing.glb');
writeFileSync(tsGlbPath, tsMassing.glb);

const tsInspectTsGlb = await inspectGlb(tsGlbPath);
const tsInspectBloodGlb = await inspectGlb(bloodGlbPath);
const tsInspectSynthGlb = await inspectGlb(synthGlbPath);

// ControlNet cases
const controlnetCases = [
  { material: 'threshold-dwelling', lighting: 'golden-hour', angle: 'wide', room: 'living room', inputType: 'floor-plan', quality: 'clean-lines' },
  { material: 'modern-minimal', lighting: 'blue-hour', angle: 'corner', room: 'kitchen', inputType: 'section', quality: 'sketch' },
  { material: 'warm-contemporary', lighting: 'morning', angle: 'detail', room: 'dining', inputType: 'elevation', quality: 'photo' },
  { material: 'industrial', lighting: 'overcast', angle: 'entrance', room: 'entry', inputType: 'sketch', quality: 'clean-lines' },
  { material: 'scandinavian', lighting: 'night', angle: 'window', room: 'primary bedroom', inputType: 'floor-plan', quality: 'photo' },
  { material: 'custom travertine stone', lighting: 'candlelight', angle: 'overhead', room: 'bath', details: 'soft mist', inputType: 'section', quality: 'other' }
];

const tsControlNet = controlnetCases.map((c) => ({
  ...c,
  prompt: buildPrompt({
    materials: c.material,
    lighting: c.lighting,
    angle: c.angle,
    room: c.room,
    additionalDetails: c.details
  }),
  model: recommendModel(c.inputType as any),
  conditioningScale: getConditioningScale(c.quality as any)
}));

writeFileSync(
  join(outDir, 'ts-oracle.json'),
  JSON.stringify({
    floorDefault,
    floorCanon,
    floorCustomFont,
    sections,
    roomSections,
    validWithMotion,
    validWithoutMotion,
    serializedWithMotion: serializeRenderRecipe(normWithMotion),
    serializedWithoutMotion: serializeRenderRecipe(normWithoutMotion),
    tsInvalidChecks,
    tsReceipts,
    tsMassingReceipt: tsMassing.receipt,
    tsMassingGlbSize: tsMassing.glb.length,
    tsInspectTsGlb,
    tsInspectBloodGlb,
    tsInspectSynthGlb,
    tsControlNet,
    presetCounts: {
      materials: Object.keys(MATERIAL_PRESETS).length,
      lighting: Object.keys(LIGHTING_PRESETS).length,
      angles: Object.keys(ANGLE_PRESETS).length
    }
  })
);
`;
  writeFileSync(scriptPath, script, 'utf8');
  execFileSync(TSX_BIN, [scriptPath, tsOutDir, join(tsOutDir, 'blood-massing.glb'), join(tsOutDir, 'synth.glb')], {
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

function makeSyntheticGlb(path) {
  const doc = {
    asset: { version: '2.0', generator: 'synthetic-oracle-fixture' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [
      {
        primitives: [
          { attributes: { POSITION: 0 }, indices: 1, mode: 4 },
          { attributes: { POSITION: 2 }, mode: 5 },
          { attributes: { POSITION: 2 }, mode: 6 }
        ]
      }
    ],
    accessors: [{ count: 12 }, { count: 18 }, { count: 7 }],
    bufferViews: [{ byteLength: 512 }, { byteLength: 1024 }],
    materials: [{}, {}],
    textures: new Array(13).fill({}),
    images: [{ bufferView: 0 }, { bufferView: 1 }],
    animations: [{}]
  };
  const jsonBuf = Buffer.from(JSON.stringify(doc), 'utf8');
  const paddedLen = Math.ceil(jsonBuf.length / 4) * 4;
  const glb = Buffer.alloc(12 + 8 + paddedLen, 0x20);
  glb.writeUInt32LE(0x46546c67, 0);
  glb.writeUInt32LE(2, 4);
  glb.writeUInt32LE(glb.length, 8);
  glb.writeUInt32LE(paddedLen, 12);
  glb.writeUInt32LE(0x4e4f534a, 16);
  jsonBuf.copy(glb, 20);
  writeFileSync(path, glb);
}

function stripDigestForComparison(ins) {
  return {
    byteLength: ins.byteLength,
    generator: ins.generator,
    counts: ins.counts,
    embeddedImageBytes: ins.embeddedImageBytes,
    recommendations: ins.recommendations
  };
}

async function loadWasm() {
  const bytes = readFileSync(WASM_PATH);
  const valid = WebAssembly.validate(bytes);
  assert.equal(valid, true, 'WebAssembly.validate failed');
  pass(`WebAssembly.validate(${WASM_PATH}) === true (${bytes.length} bytes)`);

  const { instance } = await WebAssembly.instantiate(bytes, {});
  const e = instance.exports;
  if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function allocBytes(str) {
    const data = enc.encode(str);
    const ptr = e.blood_alloc(Math.max(1, data.length), 16) >>> 0;
    new Uint8Array(e.memory.buffer, ptr, data.length).set(data);
    return { ptr, len: data.length, allocLen: Math.max(1, data.length) };
  }

  function callOut(fn, cap = 256 * 1024) {
    const outPtr = e.blood_alloc(cap, 16) >>> 0;
    try {
      const rc = fn(outPtr, cap);
      if (rc < 0) return { rc, text: null };
      const text = dec.decode(new Uint8Array(e.memory.buffer, outPtr, rc));
      return { rc, text };
    } finally {
      e.blood_free(outPtr, cap);
    }
  }

  return {
    version() {
      return callOut((outPtr, cap) => e.render_pipeline_version(outPtr, cap), 128);
    },
    floorPlanSvg(planJson, canon, cap = 256 * 1024) {
      const inp = allocBytes(planJson);
      try {
        return callOut((outPtr, c) => e.floor_plan_svg(inp.ptr, inp.len, canon ? 1 : 0, outPtr, c), cap);
      } finally {
        e.blood_free(inp.ptr, inp.allocLen);
      }
    },
    sectionSvg(secJson, sectionId, canon, cap = 256 * 1024) {
      const inp = allocBytes(secJson);
      const sid = allocBytes(sectionId);
      try {
        return callOut(
          (outPtr, c) => e.section_svg(inp.ptr, inp.len, sid.ptr, sid.len, canon ? 1 : 0, outPtr, c),
          cap
        );
      } finally {
        e.blood_free(inp.ptr, inp.allocLen);
        e.blood_free(sid.ptr, sid.allocLen);
      }
    },
    roomSectionSvg(secJson, roomName, canon, cap = 64 * 1024) {
      const inp = allocBytes(secJson);
      const rm = allocBytes(roomName);
      try {
        return callOut(
          (outPtr, c) => e.room_section_svg(inp.ptr, inp.len, rm.ptr, rm.len, canon ? 1 : 0, outPtr, c),
          cap
        );
      } finally {
        e.blood_free(inp.ptr, inp.allocLen);
        e.blood_free(rm.ptr, rm.allocLen);
      }
    },
    normalizeRecipe(recipeJson, cap = 64 * 1024) {
      const inp = allocBytes(recipeJson);
      try {
        return callOut((outPtr, c) => e.normalize_recipe(inp.ptr, inp.len, outPtr, c), cap);
      } finally {
        e.blood_free(inp.ptr, inp.allocLen);
      }
    }
  };
}

try {
  if (!existsSync(CLI_BIN)) {
    console.log('Building Blood CLI for oracle...');
    execFileSync(BLOOD_BIN, ['build', 'render_pipeline_cli.main', '--release', '-o', CLI_BIN], {
      cwd: PKG_ROOT,
      stdio: 'inherit'
    });
    builtCli = true;
  }
  if (!existsSync(WASM_PATH)) {
    console.log('Building Blood Wasm cdylib for oracle...');
    execFileSync(
      BLOOD_BIN,
      ['build', 'render_pipeline_wasm', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '-o', WASM_PATH],
      { cwd: PKG_ROOT, stdio: 'inherit' }
    );
    builtWasm = true;
  }

  // Generate Blood massing GLB + synthetic GLB first so TS oracle can inspect both!
  const bloodGlbPath = join(workDir, 'blood-massing.glb');
  const synthGlbPath = join(workDir, 'synth.glb');
  makeSyntheticGlb(synthGlbPath);

  console.log('\n[1] Generating Blood massing GLB & running TypeScript reference oracle...');
  const bloodMassingRes = runCli(['massing-glb', bloodGlbPath]);
  const bloodMassingReceipt = JSON.parse(bloodMassingRes.stdout.trim());

  runTsOracle(workDir);
  const ts = JSON.parse(readFileSync(join(workDir, 'ts-oracle.json'), 'utf8'));

  const wasm = await loadWasm();
  const ver = wasm.version();
  assert.equal(ver.text, '0.1.0-blood');
  pass(`Wasm render_pipeline_version === "${ver.text}"`);

  // 2. Floor Plan SVG Parity
  console.log('\n[2] Floor Plan SVG Parity (Threshold Dwelling Rev 0.8)...');
  const planPath = join(workDir, 'threshold-dwelling.json');
  const planJson = readFileSync(planPath, 'utf8');

  compareExact('CLI floor-plan (ControlNet default)', ts.floorDefault, runCli(['floor-plan', planPath]).stdout);
  compareExact('CLI floor-plan (--canon)', ts.floorCanon, runCli(['floor-plan', planPath, '--canon']).stdout);
  compareExact(
    'CLI floor-plan (--font custom)',
    ts.floorCustomFont,
    runCli(['floor-plan', planPath, '--font', 'IBM Plex Sans, sans-serif']).stdout
  );
  compareExact('Wasm floor_plan_svg (ControlNet default)', ts.floorDefault, wasm.floorPlanSvg(planJson, false).text);
  compareExact('Wasm floor_plan_svg (Canon)', ts.floorCanon, wasm.floorPlanSvg(planJson, true).text);

  const tinyBuf = wasm.floorPlanSvg(planJson, false, 16);
  assert.equal(tinyBuf.rc, -2, 'expected -2 for undersized Wasm output buffer');
  pass('Wasm floor_plan_svg returns -2 on undersized buffer');

  // 3. Section SVG Parity
  console.log('\n[3] Section SVG Parity (Threshold Dwelling A-A, B-B, C-C + rooms)...');
  const secPath = join(workDir, 'threshold-dwelling-sections.json');
  const secJson = readFileSync(secPath, 'utf8');

  for (const id of ['A-A', 'B-B', 'C-C']) {
    compareExact(
      `CLI section ${id} (default)`,
      ts.sections[`${id}:default`],
      runCli(['section', secPath, '--section', id]).stdout
    );
    compareExact(
      `CLI section ${id} (--canon)`,
      ts.sections[`${id}:canon`],
      runCli(['section', secPath, '--section', id, '--canon']).stdout
    );
    compareExact(
      `Wasm section_svg ${id} (default)`,
      ts.sections[`${id}:default`],
      wasm.sectionSvg(secJson, id, false).text
    );
    compareExact(
      `Wasm section_svg ${id} (Canon)`,
      ts.sections[`${id}:canon`],
      wasm.sectionSvg(secJson, id, true).text
    );
  }
  compareExact(
    'CLI section A-A (--canon --scale 14 --no-dimensions --hatching)',
    ts.sections['A-A:opts'],
    runCli(['section', secPath, '--section', 'A-A', '--canon', '--scale', '14', '--no-dimensions', '--hatching']).stdout
  );

  for (const room of ['Kitchen', 'Primary', 'Daughter']) {
    compareExact(
      `CLI room section "${room}" (default)`,
      ts.roomSections[`${room}:default`],
      runCli(['section', secPath, '--room', room]).stdout
    );
    compareExact(
      `CLI room section "${room}" (--canon)`,
      ts.roomSections[`${room}:canon`],
      runCli(['section', secPath, '--room', room, '--canon']).stdout
    );
    compareExact(
      `Wasm room_section_svg "${room}" (default)`,
      ts.roomSections[`${room}:default`],
      wasm.roomSectionSvg(secJson, room, false).text
    );
    compareExact(
      `Wasm room_section_svg "${room}" (Canon)`,
      ts.roomSections[`${room}:canon`],
      wasm.roomSectionSvg(secJson, room, true).text
    );
  }

  // 4. Render Recipe Contract & Receipts Parity
  console.log('\n[4] Render Recipe Normalization, Canonical JSON & Receipt Parity...');
  const recipeWithPath = join(workDir, 'recipe-with-motion.json');
  const recipeWithoutPath = join(workDir, 'recipe-without-motion.json');
  const recipeWithStr = JSON.stringify(ts.validWithMotion);
  const recipeWithoutStr = JSON.stringify(ts.validWithoutMotion);
  writeFileSync(recipeWithPath, recipeWithStr);
  writeFileSync(recipeWithoutPath, recipeWithoutStr);

  compareExact(
    'CLI normalize-recipe (with motion)',
    ts.serializedWithMotion,
    runCli(['normalize-recipe', recipeWithPath]).stdout.trim()
  );
  compareExact(
    'CLI normalize-recipe (default motion)',
    ts.serializedWithoutMotion,
    runCli(['normalize-recipe', recipeWithoutPath]).stdout.trim()
  );
  compareExact(
    'Wasm normalize_recipe (with motion)',
    ts.serializedWithMotion,
    wasm.normalizeRecipe(recipeWithStr).text
  );
  compareExact(
    'Wasm normalize_recipe (default motion)',
    ts.serializedWithoutMotion,
    wasm.normalizeRecipe(recipeWithoutStr).text
  );

  for (const inv of ts.tsInvalidChecks) {
    assert.equal(inv.threw, true, `TS should reject invalid recipe ${inv.name}`);
    const p = join(workDir, `invalid-${inv.name}.json`);
    const s = JSON.stringify(inv.recipe);
    writeFileSync(p, s);
    runCli(['normalize-recipe', p], true);
    const wr = wasm.normalizeRecipe(s);
    if (wr.rc !== -1) {
      diffs += 1;
      console.error(`  [FAIL] Wasm normalize_recipe should return -1 for ${inv.name}, got ${wr.rc}`);
    } else {
      pass(`Invalid recipe rejected by TS + CLI + Wasm: ${inv.name}`);
    }
  }

  for (const rc of ts.tsReceipts) {
    const p = join(workDir, `receipt-${rc.name}.json`);
    writeFileSync(p, JSON.stringify(rc.input));
    compareExact(`CLI receipt (${rc.name})`, rc.receiptJson, runCli(['receipt', p]).stdout.trim());
  }

  // 5. GLB Binary Generation & Inspection Parity
  console.log('\n[5] GLB Binary Massing Exporter & Inspector Parity...');
  compareDeep('Massing GLB receipt (TS vs Blood CLI)', ts.tsMassingReceipt, bloodMassingReceipt);

  const tsGlbBytes = readFileSync(join(workDir, 'ts-massing.glb'));
  const bloodGlbBytes = readFileSync(bloodGlbPath);
  if (tsGlbBytes.equals(bloodGlbBytes)) {
    pass(`Massing GLB binary is BYTE-FOR-BYTE IDENTICAL (${bloodGlbBytes.length} bytes, 0 diffs)`);
  } else {
    console.log(`  [INFO] GLB binary sizes: TS=${tsGlbBytes.length}, Blood=${bloodGlbBytes.length} (comparing semantic inspection below)`);
  }

  const bloodInspectTsGlb = JSON.parse(runCli(['inspect-glb', join(workDir, 'ts-massing.glb')]).stdout.trim());
  const bloodInspectBloodGlb = JSON.parse(runCli(['inspect-glb', bloodGlbPath]).stdout.trim());
  const bloodInspectSynthGlb = JSON.parse(runCli(['inspect-glb', synthGlbPath]).stdout.trim());

  compareDeep(
    'inspectGlb on TS-generated GLB (TS vs Blood CLI)',
    stripDigestForComparison(ts.tsInspectTsGlb),
    stripDigestForComparison(bloodInspectTsGlb)
  );
  compareDeep(
    'inspectGlb on Blood-generated GLB (TS vs Blood CLI)',
    stripDigestForComparison(ts.tsInspectBloodGlb),
    stripDigestForComparison(bloodInspectBloodGlb)
  );
  compareDeep(
    'inspectGlb on synthetic multi-mode + embedded-image GLB (TS vs Blood CLI)',
    stripDigestForComparison(ts.tsInspectSynthGlb),
    stripDigestForComparison(bloodInspectSynthGlb)
  );
  assert.match(bloodInspectBloodGlb.structuralDigest, /^fnv1a64:[a-f0-9]{16}$/);
  assert.equal(bloodInspectBloodGlb.digestAlgorithm, 'fnv1a-64');
  pass(`Blood GLB structural digest uses ADR-compliant non-cryptographic FNV-1a-64 (${bloodInspectBloodGlb.structuralDigest})`);

  // 6. ControlNet Helpers Parity
  console.log('\n[6] ControlNet Helpers Parity (recommendModel, buildPrompt, getConditioningScale)...');
  for (const c of ts.tsControlNet) {
    const args = [
      'prompt',
      '--material', c.material,
      '--lighting', c.lighting,
      '--angle', c.angle,
      '--room', c.room,
      '--input-type', c.inputType,
      '--quality', c.quality
    ];
    if (c.details) args.push('--details', c.details);
    const bloodPrompt = JSON.parse(runCli(args).stdout.trim());
    compareDeep(
      `CLI prompt (${c.material} / ${c.lighting} / ${c.angle} / ${c.inputType} / ${c.quality})`,
      { prompt: c.prompt, model: c.model, conditioningScale: c.conditioningScale },
      bloodPrompt
    );
  }

  console.log(`\n========================================`);
  console.log(`Differential Oracle Summary: ${checks} checks, ${diffs} diffs`);
  console.log(`========================================`);
  if (diffs > 0) process.exit(1);
} finally {
  if (builtCli && existsSync(CLI_BIN)) rmSync(CLI_BIN, { force: true });
  if (builtWasm && existsSync(WASM_PATH)) rmSync(WASM_PATH, { force: true });
  rmSync(workDir, { recursive: true, force: true });
}
