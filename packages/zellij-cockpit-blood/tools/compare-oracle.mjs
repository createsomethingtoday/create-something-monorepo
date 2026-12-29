#!/usr/bin/env node
/**
 * Differential parity oracle for packages/zellij-cockpit-blood vs
 * packages/zellij-cockpit/src/main.rs.
 *
 * Verifies:
 * 1. Exact constants & 14-line cockpit layout strings anchored in Rust main.rs.
 * 2. Byte-for-byte identical render output across all 5 terminal states
 *    (Permission needed, No worker assigned, Worker missing, Worker exited, Connected)
 *    and row/column truncation boundaries.
 * 3. Pipe message updates, pane_id change resetting present=false, unknown pipe rejection,
 *    and atomic cache persistence + pane_id-gated cache hydration.
 * 4. Control character stripping (C0 < 0x20, DEL 0x7F, C1 0x80..=0x9F) and Unicode scalar truncation.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(__dirname, '..');
const rustMainPath = path.resolve(pkgDir, '..', 'zellij-cockpit', 'src', 'main.rs');
const bloodBin = process.env.BLOOD_BIN || path.join(os.tmpdir(), 'zellij-cockpit-blood');

if (!fs.existsSync(bloodBin)) {
	console.error(`Blood binary not found at ${bloodBin}. Build first with: blood build --release -o ${bloodBin}`);
	process.exit(2);
}

// Verify Rust source still contains the exact expected literals.
const rustSrc = fs.readFileSync(rustMainPath, 'utf8');
for (const literal of [
	'"create-something-task"',
	'"Permission needed"',
	'"No worker assigned"',
	'"Worker missing"',
	'"Worker exited"',
	'"Connected"',
	'"Unknown"',
	'"CREATE SOMETHING"',
	'"Enter / click: focus worker"',
	'"Completion: Codex verifies"',
	'"unassigned"',
]) {
	assert.ok(rustSrc.includes(literal), `Expected Rust main.rs to contain ${literal}`);
}

// Reference implementation matching packages/zellij-cockpit/src/main.rs verbatim.
function isControlScalar(cp) {
	return cp < 0x20 || (cp >= 0x7f && cp <= 0x9f);
}

function rustCleanLine(text, cols) {
	const out = [];
	for (const ch of text) {
		const cp = ch.codePointAt(0);
		if (isControlScalar(cp)) continue;
		if (out.length >= cols) break;
		out.push(ch);
	}
	return out.join('');
}

function rustRender(state, rows, cols) {
	const terminal = !state.allowed
		? 'Permission needed'
		: state.task.pane_id == null
			? 'No worker assigned'
			: !state.present
				? 'Worker missing'
				: state.exited
					? 'Worker exited'
					: 'Connected';
	const agent =
		state.present && !state.exited && state.task.agent_state.length > 0
			? state.task.agent_state
			: 'Unknown';
	const lines = [
		'CREATE SOMETHING',
		'',
		state.task.issue,
		state.task.title,
		'',
		`Terminal: ${terminal}`,
		`Last agent state: ${agent}`,
		`Pane: ${state.task.pane_id == null ? 'unassigned' : String(state.task.pane_id)}`,
		'',
		'Enter / click: focus worker',
		'',
		'Completion: Codex verifies',
		'',
		state.task.evidence,
	];
	return lines
		.slice(0, rows)
		.map((line) => rustCleanLine(line, cols))
		.join('\n') + (Math.min(rows, lines.length) > 0 ? '\n' : '');
}

function runBlood(args, expectExit = 0) {
	try {
		const stdout = execFileSync(bloodBin, args, { encoding: 'utf8' });
		assert.equal(expectExit, 0, `Expected exit ${expectExit}, got 0 for args: ${args.join(' ')}`);
		return { stdout, status: 0 };
	} catch (err) {
		assert.equal(err.status, expectExit, `Unexpected exit ${err.status} (expected ${expectExit}): ${err.stderr || err.stdout}`);
		return { stdout: err.stdout || '', status: err.status };
	}
}

let checks = 0;

// 1. All 5 terminal states + row/col bounds
const scenarios = [
	{
		name: 'Permission needed',
		rows: 24,
		cols: 80,
		state: {
			allowed: false,
			present: true,
			exited: false,
			task: { issue: 'CRE-2971', title: 'Shadow port', pane_id: 11, agent_state: 'running', evidence: 'waiting' },
		},
	},
	{
		name: 'No worker assigned',
		rows: 24,
		cols: 80,
		state: {
			allowed: true,
			present: false,
			exited: false,
			task: { issue: 'CRE-2971', title: 'Idle cockpit', pane_id: null, agent_state: 'idle', evidence: 'none' },
		},
	},
	{
		name: 'Worker missing',
		rows: 24,
		cols: 80,
		state: {
			allowed: true,
			present: false,
			exited: false,
			task: { issue: 'CRE-2971', title: 'Missing pane', pane_id: 42, agent_state: 'running', evidence: 'pane gone' },
		},
	},
	{
		name: 'Worker exited',
		rows: 24,
		cols: 80,
		state: {
			allowed: true,
			present: true,
			exited: true,
			task: { issue: 'CRE-2971', title: 'Completed run', pane_id: 42, agent_state: 'running', evidence: 'exit 0' },
		},
	},
	{
		name: 'Connected',
		rows: 24,
		cols: 80,
		state: {
			allowed: true,
			present: true,
			exited: false,
			task: { issue: 'CRE-2971', title: 'Active worker', pane_id: 7, agent_state: 'editing', evidence: 'blood test ok' },
		},
	},
	{
		name: 'Connected with empty agent_state falls back to Unknown',
		rows: 24,
		cols: 80,
		state: {
			allowed: true,
			present: true,
			exited: false,
			task: { issue: 'CRE-2971', title: 'Silent worker', pane_id: 7, agent_state: '', evidence: 'ok' },
		},
	},
	{
		name: 'Narrow cols and short rows with ANSI/C1 injection',
		rows: 8,
		cols: 18,
		state: {
			allowed: true,
			present: true,
			exited: false,
			task: {
				issue: '\x1b[31mCRE-2971\x07',
				title: 'A\u0085B\u009bC → very long title beyond cols',
				pane_id: 99,
				agent_state: 'run\nning\x7f!',
				evidence: 'ignored below row 8',
			},
		},
	},
	{
		name: 'Zero rows renders empty',
		rows: 0,
		cols: 80,
		state: {
			allowed: true,
			present: true,
			exited: false,
			task: { issue: 'CRE-1', title: 'Zero', pane_id: 1, agent_state: 'ok', evidence: 'ev' },
		},
	},
];

for (const sc of scenarios) {
	const args = [
		'render',
		'--rows', String(sc.rows),
		'--cols', String(sc.cols),
		'--issue', sc.state.task.issue,
		'--title', sc.state.task.title,
		'--agent-state', sc.state.task.agent_state,
		'--evidence', sc.state.task.evidence,
	];
	if (sc.state.task.pane_id != null) args.push('--pane-id', String(sc.state.task.pane_id));
	if (sc.state.allowed) args.push('--allowed');
	if (sc.state.present) args.push('--present');
	if (sc.state.exited) args.push('--exited');

	const expected = rustRender(sc.state, sc.rows, sc.cols);
	const actual = runBlood(args).stdout;
	assert.equal(actual, expected, `Render mismatch in scenario "${sc.name}"`);
	checks += 1;
}

// 2. Control-char stripping checks via clean-line CLI
const cleanCases = [
	['a\x1bb\nc', 10],
	['hello', 3],
	['hello', 0],
	['\x01\x02\x1fok\x7f\u0080\u0085\u009f→✓', 4],
	['emoji ⚖️ + arrow → ok', 12],
];
for (const [text, cols] of cleanCases) {
	const expected = rustCleanLine(text, cols) + '\n';
	const actual = runBlood(['clean-line', text, String(cols)]).stdout;
	assert.equal(actual, expected, `clean-line mismatch for cols=${cols}`);
	checks += 1;
}

// 3. Pipe updates, atomic cache persistence, pane_id reset & cache hydration
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zellij-cockpit-oracle-'));
try {
	// Unknown pipe name must be rejected (exit 1)
	const rejected = runBlood([
		'pipe',
		'--name', 'wrong-pipe',
		'--payload', JSON.stringify({ title: 'nope' }),
		'--json',
	], 1);
	const rejReport = JSON.parse(rejected.stdout);
	assert.equal(rejReport.accepted, false);
	checks += 1;

	// Valid pipe changes pane_id from 5 -> 9, resets present=false, writes cache atomically
	const pipePayload = {
		title: 'Updated via pipe',
		issue: 'CRE-2971',
		pane_id: 9,
		agent_state: 'testing',
		evidence: 'parity verified',
	};
	const accepted = runBlood([
		'pipe',
		'--name', 'create-something-task',
		'--payload', JSON.stringify(pipePayload),
		'--task-key', 'cre-2971_test',
		'--cache-root', tmpDir,
		'--pane-id', '5',
		'--allowed',
		'--present',
		'--rows', '24',
		'--cols', '80',
		'--writer-id', '42',
		'--json',
	]);
	const accReport = JSON.parse(accepted.stdout);
	assert.equal(accReport.accepted, true);
	assert.equal(accReport.present, false, 'Changing pane_id must reset present=false');
	assert.equal(accReport.terminal, 'Worker missing');
	assert.equal(accReport.agent, 'Unknown');
	assert.equal(
		accReport.rendered,
		rustRender({ allowed: true, present: false, exited: false, task: pipePayload }, 24, 80),
	);
	const expectedCache = path.join(tmpDir, 'create-something-cre-2971_test.json');
	assert.ok(fs.existsSync(expectedCache), 'Atomic cache file must exist');
	assert.ok(!fs.existsSync(`${expectedCache}.42.tmp`), 'Temp file must be renamed away');
	checks += 1;

	// Hydrate from cache with matching pane_id=9
	const hydrated = runBlood([
		'render',
		'--task-key', 'cre-2971_test',
		'--cache-root', tmpDir,
		'--issue', 'STALE',
		'--title', 'STALE',
		'--pane-id', '9',
		'--allowed',
		'--present',
		'--rows', '24',
		'--cols', '80',
	]).stdout;
	assert.equal(
		hydrated,
		rustRender({ allowed: true, present: true, exited: false, task: pipePayload }, 24, 80),
		'Cache hydration with matching pane_id failed',
	);
	checks += 1;

	// Ignore cache when pane_id does not match (12 != 9)
	const mismatchTask = {
		issue: 'FRESH',
		title: 'Fresh Title',
		pane_id: 12,
		agent_state: '',
		evidence: '',
	};
	const ignored = runBlood([
		'render',
		'--task-key', 'cre-2971_test',
		'--cache-root', tmpDir,
		'--issue', mismatchTask.issue,
		'--title', mismatchTask.title,
		'--pane-id', '12',
		'--allowed',
		'--rows', '24',
		'--cols', '80',
	]).stdout;
	assert.equal(
		ignored,
		rustRender({ allowed: true, present: false, exited: false, task: mismatchTask }, 24, 80),
		'Cache hydration with mismatched pane_id should ignore cache',
	);
	checks += 1;
} finally {
	fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`PASS: zellij-cockpit-blood oracle parity verified (${checks} checks, 0 differences).`);
