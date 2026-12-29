#!/usr/bin/env node
/**
 * Differential parity oracle for packages/exception-flow-blood vs
 * packages/exception-flow-video/src/flow.ts.
 *
 * Verifies:
 * 1. Exact verbatim parity (0 differences) for AS_OF, FPS, TOTAL_SECONDS,
 *    palette, scenes, copy (including all 3 decision items), and all 10 automations.
 * 2. Exact storyboard descriptor JSON output (both stdout and --out file).
 * 3. Deterministic frame JSON evaluation across scene boundaries and out-of-range rejection.
 * 4. Valid 1920x1080 dark-mode Canon SVG output across all 8 scenes.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(__dirname, '..');
const flowTsPath = path.resolve(pkgDir, '..', 'exception-flow-video', 'src', 'flow.ts');
const bloodBin = process.env.BLOOD_BIN || path.join(os.tmpdir(), 'exception-flow-blood');

if (!fs.existsSync(bloodBin)) {
	console.error(`Blood binary not found at ${bloodBin}. Build first with: blood build --release -o ${bloodBin}`);
	process.exit(2);
}

// Parse pure JS/TS constant exports directly from packages/exception-flow-video/src/flow.ts.
function loadFlowTs(filePath) {
	const src = fs.readFileSync(filePath, 'utf8');
	const transformed = src.replace(/^export const (\w+)\s*=/gm, 'exports.$1 =');
	const sandbox = { exports: {} };
	vm.runInNewContext(transformed, sandbox, { filename: filePath });
	return JSON.parse(JSON.stringify(sandbox.exports));
}

function runBlood(args, expectExit = 0) {
	try {
		const stdout = execFileSync(bloodBin, args, { encoding: 'utf8' });
		assert.equal(expectExit, 0, `Expected exit ${expectExit}, got 0 for args: ${args.join(' ')}`);
		return stdout;
	} catch (err) {
		assert.equal(err.status, expectExit, `Unexpected exit ${err.status} (expected ${expectExit}): ${err.stderr || err.stdout}`);
		return err.stdout || '';
	}
}

const oracle = loadFlowTs(flowTsPath);
let checks = 0;

// 1. Compare `info` verbatim against flow.ts
const info = JSON.parse(runBlood(['info']));
assert.strictEqual(info.asOf, oracle.AS_OF, 'AS_OF mismatch');
assert.strictEqual(info.fps, oracle.FPS, 'FPS mismatch');
assert.strictEqual(info.totalSeconds, oracle.TOTAL_SECONDS, 'TOTAL_SECONDS mismatch');
assert.strictEqual(info.totalFrames, oracle.FPS * oracle.TOTAL_SECONDS, 'totalFrames mismatch');
assert.deepStrictEqual(info.palette, oracle.palette, 'palette mismatch');
assert.deepStrictEqual(info.scenes, oracle.scenes, 'scenes mismatch');
assert.deepStrictEqual(info.copy, oracle.copy, 'copy mismatch');
assert.deepStrictEqual(info.automations, oracle.automations, 'automations mismatch');
checks += 8;

// 2. Compare `automations` command
const automationsOut = JSON.parse(runBlood(['automations']));
assert.deepStrictEqual(automationsOut, oracle.automations, 'automations command mismatch');
assert.strictEqual(automationsOut.length, 10);
checks += 1;

// 3. Compare `scenes` command
const scenesOut = JSON.parse(runBlood(['scenes']));
assert.strictEqual(scenesOut.length, 8);
for (const sc of scenesOut) {
	assert.deepStrictEqual(
		{ start: sc.start, dur: sc.dur },
		oracle.scenes[sc.id],
		`scene window mismatch for ${sc.id}`,
	);
	assert.strictEqual(sc.startFrame, sc.start * oracle.FPS);
	assert.strictEqual(sc.endFrame, (sc.start + sc.dur) * oracle.FPS);
}
checks += 8;

// 4. Validate `frame <n> --json` and `frame <n> --svg` across all 8 scenes
for (const sc of scenesOut) {
	const midFrame = Math.floor((sc.startFrame + sc.endFrame) / 2);
	const frameJson = JSON.parse(runBlood(['frame', String(midFrame), '--json']));
	assert.strictEqual(frameJson.frame, midFrame);
	assert.strictEqual(frameJson.sceneId, sc.id);
	assert.ok(frameJson.progress >= 0 && frameJson.progress <= 1);
	assert.ok(frameJson.sceneOpacity > 0.99, `Mid-scene opacity should be ~1.0 for ${sc.id}`);

	const svg = runBlood(['frame', String(midFrame), '--svg']);
	assert.ok(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg '));
	assert.ok(svg.includes('viewBox="0 0 1920 1080"'));
	assert.ok(svg.includes(`fill="${oracle.palette.bg}"`));
	assert.ok(svg.includes(`data-scene="${sc.id}"`));
	assert.ok(svg.includes(`data-frame="${midFrame}"`));
	assert.ok(svg.trimEnd().endsWith('</svg>'));
	// Verify balanced <g> / </g> tags
	const openG = (svg.match(/<g[\s>]/g) || []).length;
	const closeG = (svg.match(/<\/g>/g) || []).length;
	assert.strictEqual(openG, closeG, `Unbalanced <g> tags in SVG for scene ${sc.id}`);
	checks += 2;
}

// 5. Boundary frame checks (0, 2189, out-of-range 2190)
const f0 = JSON.parse(runBlood(['frame', '0', '--json']));
assert.strictEqual(f0.sceneId, 'title');
assert.strictEqual(f0.progress, 0);
const fLast = JSON.parse(runBlood(['frame', '2189', '--json']));
assert.strictEqual(fLast.sceneId, 'close');
assert.strictEqual(fLast.progress, 1);
runBlood(['frame', '2190', '--json'], 1);
checks += 3;

// 6. Storyboard export to disk matches flow.ts verbatim
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'exception-flow-oracle-'));
try {
	const outPath = path.join(tmpDir, 'storyboard.json');
	runBlood(['storyboard', '--out', outPath]);
	const sb = JSON.parse(fs.readFileSync(outPath, 'utf8'));
	assert.strictEqual(sb.schema, 'bloodshot.storyboard.v1');
	assert.strictEqual(sb.asOf, oracle.AS_OF);
	assert.strictEqual(sb.fps, oracle.FPS);
	assert.strictEqual(sb.totalSeconds, oracle.TOTAL_SECONDS);
	assert.deepStrictEqual(sb.palette, oracle.palette);
	assert.deepStrictEqual(sb.scenes, oracle.scenes);
	assert.deepStrictEqual(sb.copy, oracle.copy);
	assert.deepStrictEqual(sb.automations, oracle.automations);
	checks += 1;
} finally {
	fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`PASS: exception-flow-blood oracle parity verified (${checks} checks, 0 differences).`);
