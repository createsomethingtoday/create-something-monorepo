#!/usr/bin/env node
/**
 * Differential oracle parity test for packages/ascii-renderer-blood.
 *
 * Executes the unmodified TypeScript packages/ascii-renderer/src/index.ts via
 * tsx, builds the Blood CLI and wasm32 cdylib into a temporary directory, and
 * verifies 100% character-for-character parity across TypeScript, Blood native
 * CLI, and Blood Wasm for 3D scenes, gradients, and 1/3/4-channel pixel buffers.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const tsIndexPath = resolve(pkgRoot, '..', 'ascii-renderer', 'src', 'index.ts');

function resolveBloodBin() {
  if (process.env.BLOOD_BIN && existsSync(process.env.BLOOD_BIN)) return process.env.BLOOD_BIN;
  const pinned = join(homedir(), '.blood', 'toolchains', 'v0.0.25', 'blood');
  if (existsSync(pinned)) return pinned;
  const def = join(homedir(), '.blood', 'bin', 'blood');
  if (existsSync(def)) return def;
  return 'blood';
}

const BLOOD = resolveBloodBin();

function resolveGitMainRepoRoot() {
  try {
    const commonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], {
      cwd: pkgRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (commonDir) return resolve(pkgRoot, commonDir, '..');
  } catch {
    // ignore outside git
  }
  return null;
}

function findTsx() {
  const mainRoot = resolveGitMainRepoRoot();
  const candidates = [
    process.env.TSX_BIN,
    resolve(pkgRoot, '..', 'ascii-renderer', 'node_modules', '.bin', 'tsx'),
    resolve(pkgRoot, '..', '..', 'node_modules', '.bin', 'tsx'),
    mainRoot ? resolve(mainRoot, 'packages', 'ascii-renderer', 'node_modules', '.bin', 'tsx') : null,
    mainRoot ? resolve(mainRoot, 'node_modules', '.bin', 'tsx') : null,
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return 'tsx';
}

const SCENE_IDS = { sphere: 0, cube: 1, torus: 2, donut: 3 };

function makeSyntheticBuffer(kind, width, height) {
  if (kind === 'rgba') {
    const buf = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const dx = x - width / 2;
        const dy = y - height / 2;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const checker = ((Math.floor(x / 8) + Math.floor(y / 8)) % 2) === 0 ? 1 : 0;
        buf[idx] = Math.min(255, Math.floor((x / width) * 255));
        buf[idx + 1] = dist < Math.min(width, height) * 0.4 ? 220 : checker * 140;
        buf[idx + 2] = Math.min(255, Math.floor((y / height) * 255));
        buf[idx + 3] = 255;
      }
    }
    return { channels: 4, data: buf };
  }
  if (kind === 'rgb') {
    const buf = new Uint8Array(width * height * 3);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 3;
        const v1 = Math.floor((Math.sin(x * 0.15) * 0.5 + 0.5) * 255);
        const v2 = Math.floor((Math.cos(y * 0.18) * 0.5 + 0.5) * 255);
        const v3 = Math.floor((Math.sin((x + y) * 0.1) * 0.5 + 0.5) * 255);
        buf[idx] = v1;
        buf[idx + 1] = v2;
        buf[idx + 2] = v3;
      }
    }
    return { channels: 3, data: buf };
  }
  // Grayscale (1 channel)
  const buf = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (x - width / 2) / (width / 2);
      const dy = (y - height / 2) / (height / 2);
      const r = Math.sqrt(dx * dx + dy * dy);
      const ring = Math.sin(r * 12.0) * 0.5 + 0.5;
      buf[y * width + x] = Math.max(0, Math.min(255, Math.floor(ring * 255)));
    }
  }
  return { channels: 1, data: buf };
}

function assertExactFrame(label, expected, actual) {
  if (expected === actual) return;
  const expLines = expected.split('\n');
  const actLines = actual.split('\n');
  const diffs = [];
  if (expLines.length !== actLines.length) {
    diffs.push(`row count: expected=${expLines.length} actual=${actLines.length}`);
  }
  const rows = Math.min(expLines.length, actLines.length);
  for (let r = 0; r < rows; r++) {
    if (expLines[r] !== actLines[r]) {
      const cols = Math.max(expLines[r].length, actLines[r].length);
      for (let c = 0; c < cols; c++) {
        if (expLines[r][c] !== actLines[r][c]) {
          diffs.push(
            `(${r},${c}): expected=${JSON.stringify(expLines[r][c])} actual=${JSON.stringify(actLines[r][c])}`
          );
          if (diffs.length >= 10) break;
        }
      }
      if (diffs.length >= 10) break;
    }
  }
  throw new Error(`[${label}] frame mismatch:\n  ${diffs.join('\n  ')}`);
}

function runTsOracle(tsxBin, workDir, sceneCases, bufferCases, gradientCase) {
  const runnerPath = join(workDir, 'ts-oracle.ts');
  const specPath = join(workDir, 'spec.json');
  writeFileSync(
    specPath,
    JSON.stringify({
      sceneCases,
      bufferCases: bufferCases.map((b) => ({
        ...b,
        data: Array.from(b.data),
      })),
      gradientCase,
    }),
    'utf8'
  );

  const runnerSrc = `
import { readFileSync } from 'node:fs';
import { AsciiRenderer } from ${JSON.stringify(tsIndexPath)};

const spec = JSON.parse(readFileSync(${JSON.stringify(specPath)}, 'utf8'));
const out: Record<string, string> = {};

for (const sc of spec.sceneCases) {
  const renderer = new AsciiRenderer({
    cellWidth: sc.cellW,
    cellHeight: sc.cellH,
    samplesPerCircle: sc.samples,
    globalContrast: sc.globalContrast,
    directionalContrast: sc.directionalContrast,
  });
  out[sc.name] = renderer
    .renderScene3D(sc.width, sc.height, sc.scene, { x: sc.rx, y: sc.ry, z: sc.rz })
    .toString();
}

for (const bc of spec.bufferCases) {
  const renderer = new AsciiRenderer({
    cellWidth: bc.cellW,
    cellHeight: bc.cellH,
    samplesPerCircle: bc.samples,
    globalContrast: bc.globalContrast,
    directionalContrast: bc.directionalContrast,
  });
  const buf = new Uint8Array(bc.data);
  out[bc.name] = renderer.renderBuffer(buf, bc.width, bc.height, bc.channels).toString();
}

{
  const gc = spec.gradientCase;
  const renderer = new AsciiRenderer({
    cellWidth: gc.cellW,
    cellHeight: gc.cellH,
    samplesPerCircle: gc.samples,
    globalContrast: gc.globalContrast,
    directionalContrast: gc.directionalContrast,
  });
  const denom = gc.width > 1 ? gc.width - 1 : 1;
  out[gc.name] = renderer.renderFunction(gc.width, gc.height, (px) => px / denom).toString();
}

process.stdout.write(JSON.stringify(out));
`;
  writeFileSync(runnerPath, runnerSrc, 'utf8');

  const stdout = execFileSync(tsxBin, [runnerPath], {
    encoding: 'utf8',
    env: { ...process.env, NODE_NO_WARNINGS: '1' },
  });
  return JSON.parse(stdout);
}

async function runWasmOracle(wasmPath, sceneCases, bufferCases) {
  const wasmBytes = readFileSync(wasmPath);
  if (!WebAssembly.validate(wasmBytes)) {
    throw new Error('WebAssembly.validate() returned false for ascii_renderer_wasm');
  }
  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  const exports = instance.exports;
  if (typeof exports.__wasm_call_ctors === 'function') {
    exports.__wasm_call_ctors();
  }

  const decoder = new TextDecoder('utf-8');
  const results = {};

  for (const sc of sceneCases) {
    const cols = Math.floor(sc.width / sc.cellW);
    const rows = Math.floor(sc.height / sc.cellH);
    const expectedLen = rows > 0 && cols > 0 ? rows * cols + (rows - 1) : 0;
    const outPtr = exports.blood_alloc(Math.max(1, expectedLen), 16) >>> 0;
    if (outPtr === 0) throw new Error('blood_alloc failed for scene output');
    try {
      const written = exports.render_scene_3d(
        SCENE_IDS[sc.scene],
        sc.width,
        sc.height,
        sc.cellW,
        sc.cellH,
        sc.samples,
        sc.globalContrast,
        sc.directionalContrast,
        sc.rx,
        sc.ry,
        sc.rz,
        outPtr,
        expectedLen
      ) >>> 0;
      if (written !== expectedLen) {
        throw new Error(`[WASM:${sc.name}] expected len=${expectedLen}, got=${written}`);
      }
      const view = new Uint8Array(exports.memory.buffer, outPtr, written);
      results[sc.name] = decoder.decode(view);
    } finally {
      exports.blood_free(outPtr, Math.max(1, expectedLen));
    }
  }

  for (const bc of bufferCases) {
    const cols = Math.floor(bc.width / bc.cellW);
    const rows = Math.floor(bc.height / bc.cellH);
    const expectedLen = rows > 0 && cols > 0 ? rows * cols + (rows - 1) : 0;
    const inPtr = exports.blood_alloc(bc.data.length, 16) >>> 0;
    const outPtr = exports.blood_alloc(Math.max(1, expectedLen), 16) >>> 0;
    if (inPtr === 0 || outPtr === 0) throw new Error('blood_alloc failed for buffer');
    try {
      new Uint8Array(exports.memory.buffer, inPtr, bc.data.length).set(bc.data);
      const written = exports.render_rgba_buffer(
        inPtr,
        bc.data.length,
        bc.width,
        bc.height,
        bc.channels,
        bc.cellW,
        bc.cellH,
        bc.samples,
        bc.globalContrast,
        bc.directionalContrast,
        outPtr,
        expectedLen
      ) >>> 0;
      if (written !== expectedLen) {
        throw new Error(`[WASM:${bc.name}] expected len=${expectedLen}, got=${written}`);
      }
      const view = new Uint8Array(exports.memory.buffer, outPtr, written);
      results[bc.name] = decoder.decode(view);
    } finally {
      exports.blood_free(inPtr, bc.data.length);
      exports.blood_free(outPtr, Math.max(1, expectedLen));
    }
  }

  return results;
}

async function main() {
  const workDir = mkdtempSync(join(tmpdir(), 'ascii-blood-oracle-'));
  try {
    const bloodCliPath = join(workDir, 'ascii-renderer-cli');
    const bloodWasmPath = join(workDir, 'ascii-renderer.wasm');

    // 1. Build Blood CLI (release) & Wasm cdylib (release)
    execFileSync(
      BLOOD,
      ['build', 'ascii_renderer_cli.main', '--release', '-o', bloodCliPath],
      { cwd: pkgRoot, stdio: 'inherit' }
    );
    execFileSync(
      BLOOD,
      ['build', 'ascii_renderer_wasm', '--release', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '-o', bloodWasmPath],
      { cwd: pkgRoot, stdio: 'inherit' }
    );

    const sceneCases = [
      {
        name: 'sphere_default',
        scene: 'sphere',
        width: 128,
        height: 128,
        cellW: 8,
        cellH: 16,
        samples: 12,
        globalContrast: 2.0,
        directionalContrast: 3.0,
        rx: 0.0,
        ry: 0.0,
        rz: 0.0,
      },
      {
        name: 'sphere_rotated_high_contrast',
        scene: 'sphere',
        width: 120,
        height: 96,
        cellW: 6,
        cellH: 12,
        samples: 16,
        globalContrast: 2.5,
        directionalContrast: 3.5,
        rx: 0.35,
        ry: 0.8,
        rz: 0.1,
      },
      {
        name: 'cube_rotated',
        scene: 'cube',
        width: 120,
        height: 96,
        cellW: 8,
        cellH: 16,
        samples: 12,
        globalContrast: 2.0,
        directionalContrast: 3.0,
        rx: 0.0,
        ry: 0.45,
        rz: 0.0,
      },
      {
        name: 'cube_no_contrast',
        scene: 'cube',
        width: 96,
        height: 96,
        cellW: 8,
        cellH: 16,
        samples: 12,
        globalContrast: 1.0,
        directionalContrast: 1.0,
        rx: 0.0,
        ry: 0.7,
        rz: 0.0,
      },
      {
        name: 'donut_rotated',
        scene: 'donut',
        width: 160,
        height: 96,
        cellW: 8,
        cellH: 16,
        samples: 12,
        globalContrast: 2.0,
        directionalContrast: 3.0,
        rx: 0.2,
        ry: 0.6,
        rz: 1.1,
      },
      {
        name: 'torus_custom',
        scene: 'torus',
        width: 128,
        height: 96,
        cellW: 8,
        cellH: 16,
        samples: 10,
        globalContrast: 1.8,
        directionalContrast: 2.5,
        rx: 0.0,
        ry: 1.2,
        rz: 0.4,
      },
    ];

    const rgbaBuf = makeSyntheticBuffer('rgba', 96, 64);
    const rgbBuf = makeSyntheticBuffer('rgb', 80, 64);
    const grayBuf = makeSyntheticBuffer('gray', 96, 64);

    const bufferCases = [
      {
        name: 'buffer_rgba',
        width: 96,
        height: 64,
        channels: rgbaBuf.channels,
        data: rgbaBuf.data,
        cellW: 8,
        cellH: 16,
        samples: 12,
        globalContrast: 2.0,
        directionalContrast: 3.0,
      },
      {
        name: 'buffer_rgb',
        width: 80,
        height: 64,
        channels: rgbBuf.channels,
        data: rgbBuf.data,
        cellW: 8,
        cellH: 16,
        samples: 12,
        globalContrast: 2.2,
        directionalContrast: 2.8,
      },
      {
        name: 'buffer_grayscale',
        width: 96,
        height: 64,
        channels: grayBuf.channels,
        data: grayBuf.data,
        cellW: 8,
        cellH: 16,
        samples: 12,
        globalContrast: 1.5,
        directionalContrast: 2.0,
      },
    ];

    const gradientCase = {
      name: 'gradient_horizontal',
      width: 128,
      height: 48,
      cellW: 8,
      cellH: 16,
      samples: 12,
      globalContrast: 2.0,
      directionalContrast: 3.0,
    };

    // 2. Run TypeScript oracle
    const tsxBin = findTsx();
    const tsFrames = runTsOracle(tsxBin, workDir, sceneCases, bufferCases, gradientCase);

    // 3. Run Blood Wasm oracle
    const wasmFrames = await runWasmOracle(bloodWasmPath, sceneCases, bufferCases);

    // 4. Compare all scenes: TS == Blood CLI == Blood Wasm
    for (const sc of sceneCases) {
      const cliOut = execFileSync(
        bloodCliPath,
        [
          'scene', sc.scene,
          '--width', String(sc.width),
          '--height', String(sc.height),
          '--cell-w', String(sc.cellW),
          '--cell-h', String(sc.cellH),
          '--samples', String(sc.samples),
          '--global-contrast', String(sc.globalContrast),
          '--directional-contrast', String(sc.directionalContrast),
          '--rx', String(sc.rx),
          '--ry', String(sc.ry),
          '--rz', String(sc.rz),
        ],
        { encoding: 'utf8' }
      );
      assertExactFrame(`CLI:${sc.name}`, tsFrames[sc.name], cliOut);
      assertExactFrame(`WASM:${sc.name}`, tsFrames[sc.name], wasmFrames[sc.name]);
      console.log(`PASS ${sc.name}: ${cliOut.length} chars (TS == Blood CLI == Blood Wasm, 0 diffs)`);
    }

    // 5. Compare all synthetic buffers: TS == Blood CLI == Blood Wasm
    for (const bc of bufferCases) {
      const cliOut = execFileSync(
        bloodCliPath,
        [
          'buffer',
          '--width', String(bc.width),
          '--height', String(bc.height),
          '--channels', String(bc.channels),
          '--cell-w', String(bc.cellW),
          '--cell-h', String(bc.cellH),
          '--samples', String(bc.samples),
          '--global-contrast', String(bc.globalContrast),
          '--directional-contrast', String(bc.directionalContrast),
        ],
        { input: Buffer.from(bc.data), encoding: 'utf8' }
      );
      assertExactFrame(`CLI:${bc.name}`, tsFrames[bc.name], cliOut);
      assertExactFrame(`WASM:${bc.name}`, tsFrames[bc.name], wasmFrames[bc.name]);
      console.log(`PASS ${bc.name}: ${cliOut.length} chars (TS == Blood CLI == Blood Wasm, 0 diffs)`);
    }

    // 6. Compare gradient: TS == Blood CLI
    const gc = gradientCase;
    const gradOut = execFileSync(
      bloodCliPath,
      [
        'gradient',
        '--width', String(gc.width),
        '--height', String(gc.height),
        '--cell-w', String(gc.cellW),
        '--cell-h', String(gc.cellH),
        '--samples', String(gc.samples),
        '--global-contrast', String(gc.globalContrast),
        '--directional-contrast', String(gc.directionalContrast),
      ],
      { encoding: 'utf8' }
    );
    assertExactFrame(`CLI:${gc.name}`, tsFrames[gc.name], gradOut);
    console.log(`PASS ${gc.name}: ${gradOut.length} chars (TS == Blood CLI, 0 diffs)`);

    const total = sceneCases.length + bufferCases.length + 1;
    console.log(`\nALL ${total} ASCII-RENDERER ORACLE CASES PASSED CHARACTER-FOR-CHARACTER WITH 0 DIFFERENCES.`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('ORACLE FAILED:', err);
  process.exit(1);
});
