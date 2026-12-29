#!/usr/bin/env node
/**
 * End-to-end smoke & schema parity oracle for packages/triad-audit-blood vs
 * packages/triad-audit TypeScript schema, scoring, commendations, Markdown structure,
 * rule generation, CLI exit codes, and MCP JSON-RPC 2.0 stdio protocol.
 */

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(__dirname, '..');
const tsTriadDir = path.resolve(pkgDir, '..', 'triad-audit');
const bloodBin = process.env.BLOOD_BIN || path.join(os.tmpdir(), 'triad-audit-blood');

if (!fs.existsSync(bloodBin)) {
	console.error(`Blood binary not found at ${bloodBin}. Build first with: blood build --release -o ${bloodBin}`);
	process.exit(2);
}

function runBlood(args, { expectExit = 0, input = undefined } = {}) {
	const res = spawnSync(bloodBin, args, {
		encoding: 'utf8',
		input,
		maxBuffer: 10 * 1024 * 1024,
	});
	if (res.error) throw res.error;
	if (expectExit !== null) {
		assert.strictEqual(
			res.status,
			expectExit,
			`Unexpected exit ${res.status} (expected ${expectExit}) for args: ${args.join(' ')}\nstderr: ${res.stderr}\nstdout: ${res.stdout?.slice(0, 400)}`,
		);
	}
	return res;
}

function validateAuditResultSchema(result, label) {
	assert.strictEqual(typeof result.timestamp, 'string', `${label}: timestamp string`);
	assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(result.timestamp), `${label}: ISO timestamp`);
	assert.strictEqual(typeof result.project, 'string', `${label}: project string`);
	assert.strictEqual(typeof result.path, 'string', `${label}: path string`);

	// Exact weighted score formula from packages/triad-audit/src/audit.ts
	assert.strictEqual(typeof result.scores.dry, 'number');
	assert.strictEqual(typeof result.scores.rams, 'number');
	assert.strictEqual(typeof result.scores.heidegger, 'number');
	assert.strictEqual(typeof result.scores.overall, 'number');
	assert.strictEqual(result.scores.dry, result.dry.score);
	assert.strictEqual(result.scores.rams, result.rams.score);
	assert.strictEqual(result.scores.heidegger, result.heidegger.score);
	const expectedOverall =
		Math.round((result.scores.dry * 0.3 + result.scores.rams * 0.3 + result.scores.heidegger * 0.4) * 10) / 10;
	assert.strictEqual(result.scores.overall, expectedOverall, `${label}: weighted overall score mismatch`);

	// DRY structure
	assert.ok(Array.isArray(result.dry.duplicateBlocks));
	assert.ok(Array.isArray(result.dry.similarFiles));
	assert.ok(Array.isArray(result.dry.duplicateConstants));
	assert.ok(Array.isArray(result.dry.violations));

	// Rams structure
	assert.ok(Array.isArray(result.rams.deadExports));
	assert.ok(Array.isArray(result.rams.unusedDependencies));
	assert.ok(Array.isArray(result.rams.largeFiles));
	assert.ok(Array.isArray(result.rams.emptyFiles));
	assert.ok(Array.isArray(result.rams.violations));

	// Heidegger structure
	assert.ok(Array.isArray(result.heidegger.packageCompleteness));
	assert.ok(Array.isArray(result.heidegger.orphanedFiles));
	assert.ok(Array.isArray(result.heidegger.circularDependencies));
	assert.ok(Array.isArray(result.heidegger.missingDocumentation));
	assert.ok(Array.isArray(result.heidegger.violations));

	// Summary counts must equal exact sum across all 3 collectors
	const allV = [
		...result.dry.violations,
		...result.rams.violations,
		...result.heidegger.violations,
	];
	assert.strictEqual(result.summary.totalViolations, allV.length);
	assert.strictEqual(result.summary.criticalCount, allV.filter((v) => v.severity === 'critical').length);
	assert.strictEqual(result.summary.highCount, allV.filter((v) => v.severity === 'high').length);
	assert.strictEqual(result.summary.mediumCount, allV.filter((v) => v.severity === 'medium').length);
	assert.strictEqual(result.summary.lowCount, allV.filter((v) => v.severity === 'low').length);

	// Commendations must match exact rules in packages/triad-audit/src/audit.ts
	const expectedCommendations = [];
	if (result.dry.score >= 8) {
		expectedCommendations.push({ level: 'dry', component: 'Codebase', reason: 'Minimal code duplication detected' });
	}
	if (result.dry.duplicateConstants.length === 0) {
		expectedCommendations.push({ level: 'dry', component: 'Constants', reason: 'No duplicate constant definitions found' });
	}
	if (result.rams.deadExports.length === 0) {
		expectedCommendations.push({ level: 'rams', component: 'Exports', reason: 'All exports are imported somewhere' });
	}
	if (result.rams.unusedDependencies.length === 0) {
		expectedCommendations.push({ level: 'rams', component: 'Dependencies', reason: 'No unused dependencies detected' });
	}
	if (result.rams.emptyFiles.length === 0) {
		expectedCommendations.push({ level: 'rams', component: 'Files', reason: 'No empty files found' });
	}
	if (result.heidegger.circularDependencies.length === 0) {
		expectedCommendations.push({ level: 'heidegger', component: 'Architecture', reason: 'No circular dependencies detected' });
	}
	const completePkgs = result.heidegger.packageCompleteness.filter((p) => p.completeness === 1);
	if (completePkgs.length > 0) {
		expectedCommendations.push({
			level: 'heidegger',
			component: 'Packages',
			reason: `${completePkgs.length} package(s) are fully complete`,
		});
	}
	if (result.heidegger.orphanedFiles.length === 0) {
		expectedCommendations.push({
			level: 'heidegger',
			component: 'File Structure',
			reason: 'All files are connected to the import graph',
		});
	}
	assert.deepStrictEqual(result.commendations, expectedCommendations, `${label}: commendations parity mismatch`);
}

let checks = 0;
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'triad-audit-oracle-'));

try {
	// =========================================================================
	// 1. Dirty synthetic repo exercising every detector + >1 MiB skip
	// =========================================================================
	const dirtyDir = path.join(tmpRoot, 'dirty-repo');
	fs.mkdirSync(path.join(dirtyDir, 'src'), { recursive: true });
	fs.mkdirSync(path.join(dirtyDir, 'node_modules', 'ignored-pkg'), { recursive: true });
	fs.writeFileSync(
		path.join(dirtyDir, 'package.json'),
		JSON.stringify({
			name: 'dirty-repo',
			dependencies: { 'used-dep': '1.0.0', 'dyn-used-dep': '1.0.0', 'unused-dep': '2.0.0' },
			devDependencies: { typescript: '5.0.0', 'unused-dev-tool': '1.0.0' },
		}),
	);
	fs.writeFileSync(path.join(dirtyDir, 'README.md'), '# Dirty Repo\n');

	const sharedLogic = [
		'export function processInvoice(invoice: any) {',
		'  if (!invoice || !invoice.id) {',
		'    throw new Error("missing invoice id");',
		'  }',
		'  const subtotal = invoice.lines.reduce((acc: number, row: any) => acc + row.unitPrice * row.qty, 0);',
		'  if (subtotal < 0) {',
		'    throw new Error("negative subtotal");',
		'  }',
		'  const taxRate = invoice.region === "CA" ? 0.0825 : 0.06;',
		'  const taxAmount = Math.round(subtotal * taxRate * 100) / 100;',
		'  const totalAmount = subtotal + taxAmount;',
		'  return { id: invoice.id, subtotal, taxAmount, totalAmount, verified: true };',
		'}',
		'const SHARED_ENDPOINTS = ["https://a.example", "https://b.example"];',
		'',
	].join('\n');

	fs.writeFileSync(
		path.join(dirtyDir, 'src', 'index.ts'),
		`import { cycleA } from './cycleA.js';\nimport 'used-dep';\nexport const loadDyn = async () => await import('dyn-used-dep');\nexport const start = () => cycleA();\n`,
	);
	fs.writeFileSync(
		path.join(dirtyDir, 'src', 'cycleA.ts'),
		`import { cycleB } from './cycleB.js';\nexport function cycleA() { return cycleB(); }\n${sharedLogic}`,
	);
	fs.writeFileSync(
		path.join(dirtyDir, 'src', 'cycleB.ts'),
		`import { cycleA } from './cycleA.js';\nexport function cycleB() { return cycleA(); }\nexport function deadHelper() { return 42; }\n${sharedLogic}`,
	);
	fs.writeFileSync(
		path.join(dirtyDir, 'src', 'orphan.ts'),
		`const SHARED_ENDPOINTS = ["https://a.example", "https://b.example"];\nexport function lonely() { return SHARED_ENDPOINTS.length; }\n`,
	);
	fs.writeFileSync(
		path.join(dirtyDir, 'src', 'empty.ts'),
		`/* intentionally empty */\n// no code\n`,
	);
	// Ignored files: node_modules, .min.js, and >1 MiB blob
	fs.writeFileSync(path.join(dirtyDir, 'node_modules', 'ignored-pkg', 'index.js'), 'export const X = 1;\n');
	fs.writeFileSync(path.join(dirtyDir, 'src', 'vendor.min.js'), 'var a=1;'.repeat(50));
	fs.writeFileSync(path.join(dirtyDir, 'src', 'oversized.ts'), 'export const BIG = "' + 'x'.repeat(1050000) + '";\n');

	// Dirty fixture has high violations (unused-dep + circular dep) -> default exit 1
	const dirtyJsonRes = runBlood(['audit', dirtyDir, '--json'], { expectExit: 1 });
	const dirtyAudit = JSON.parse(dirtyJsonRes.stdout);
	validateAuditResultSchema(dirtyAudit, 'dirty-repo');

	assert.ok(dirtyAudit.dry.duplicateBlocks.length >= 1, 'must detect duplicate token block');
	assert.ok(
		dirtyAudit.dry.duplicateConstants.some((c) => c.name === 'SHARED_ENDPOINTS' && c.locations.length === 3),
		'must detect SHARED_ENDPOINTS across 3 files',
	);
	assert.ok(
		dirtyAudit.rams.deadExports.some((d) => d.export === 'deadHelper'),
		'must detect deadHelper dead export',
	);
	assert.ok(
		dirtyAudit.rams.unusedDependencies.some((d) => d.name === 'unused-dep' && d.type === 'dependency'),
		'must detect unused-dep',
	);
	assert.ok(
		!dirtyAudit.rams.unusedDependencies.some((d) => d.name === 'used-dep'),
		'must not flag used-dep',
	);
	assert.ok(
		!dirtyAudit.rams.unusedDependencies.some((d) => d.name === 'dyn-used-dep'),
		'must not flag dynamically imported dyn-used-dep',
	);
	assert.ok(dirtyAudit.rams.emptyFiles.includes('src/empty.ts'), 'must detect empty.ts');
	assert.ok(
		!dirtyAudit.rams.largeFiles.some((f) => f.file.includes('oversized')),
		'must skip >1 MiB file before reading',
	);
	assert.ok(dirtyAudit.heidegger.circularDependencies.length >= 1, 'must detect cycleA <-> cycleB');
	assert.ok(
		dirtyAudit.heidegger.orphanedFiles.some((o) => o.file === 'src/orphan.ts'),
		'must detect orphan.ts',
	);
	checks += 10;

	// --fail-below exit code checks
	runBlood(['audit', dirtyDir, '--json', '--fail-below', '9.9'], { expectExit: 1 });
	runBlood(['audit', dirtyDir, '--json', '--fail-below', '1.0'], { expectExit: 0 });
	checks += 2;

	// Markdown reporter parity checks
	const dirtyMdRes = runBlood(['audit', dirtyDir, '--markdown'], { expectExit: 1 });
	for (const heading of [
		'# Subtractive Triad Audit: dirty-repo',
		'## Score Summary',
		'| DRY (Implementation) |',
		'| Rams (Artifact) |',
		'| Heidegger (System) |',
		'## Violation Summary',
		'## DRY Violations',
		'## Rams Violations',
		'## Heidegger Violations',
		'*Audit conducted using the Subtractive Triad methodology.*',
		'*Reference: createsomething.ltd/ethos*',
	]) {
		assert.ok(dirtyMdRes.stdout.includes(heading), `Markdown report missing: ${heading}`);
	}
	checks += 1;

	// Rules generator CLI checks
	const rulesJson = JSON.parse(runBlood(['rules', dirtyDir, '--json']).stdout);
	assert.strictEqual(rulesJson.project, 'dirty-repo');
	assert.ok(rulesJson.rules.length >= 4, 'expected generated triad rules');
	assert.ok(rulesJson.eslintConfig.includes('create-something/no-circular-imports'));
	const rulesMd = runBlood(['rules', dirtyDir]).stdout;
	assert.ok(rulesMd.includes('# Subtractive Triad Rules: dirty-repo'));
	checks += 2;

	// =========================================================================
	// 2. Clean repo -> 10/10 score, 8 commendations, exit 0
	// =========================================================================
	const cleanDir = path.join(tmpRoot, 'clean-repo');
	fs.mkdirSync(path.join(cleanDir, 'src'), { recursive: true });
	fs.mkdirSync(path.join(cleanDir, 'tests'), { recursive: true });
	fs.writeFileSync(path.join(cleanDir, 'package.json'), JSON.stringify({ name: 'clean-repo', dependencies: {} }));
	fs.writeFileSync(path.join(cleanDir, 'README.md'), '# Clean Repo\n');
	fs.writeFileSync(
		path.join(cleanDir, 'src', 'index.ts'),
		`import { greet } from './greet.js';\n/** Run entrypoint. */\nexport function run() { return greet('world'); }\n`,
	);
	fs.writeFileSync(
		path.join(cleanDir, 'src', 'greet.ts'),
		`/** Greet caller. */\nexport function greet(name: string) { return 'hi ' + name; }\n`,
	);

	const cleanAudit = JSON.parse(runBlood(['audit', cleanDir, '--json'], { expectExit: 0 }).stdout);
	validateAuditResultSchema(cleanAudit, 'clean-repo');
	assert.strictEqual(cleanAudit.scores.overall, 10);
	assert.strictEqual(cleanAudit.summary.totalViolations, 0);
	assert.strictEqual(cleanAudit.commendations.length, 8);
	checks += 4;

	// =========================================================================
	// 3. MCP JSON-RPC 2.0 stdio server checks
	// =========================================================================
	const mcpRequests = [
		JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
		JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
		JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
		JSON.stringify({
			jsonrpc: '2.0',
			id: 3,
			method: 'tools/call',
			params: { name: 'triad_audit', arguments: { path: dirtyDir, format: 'json' } },
		}),
		JSON.stringify({
			jsonrpc: '2.0',
			id: 4,
			method: 'tools/call',
			params: { name: 'triad_check_file', arguments: { path: path.join(dirtyDir, 'src', 'empty.ts') } },
		}),
		JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'unknown/method' }),
	].join('\n') + '\n';

	const mcpRes = runBlood(['mcp'], { expectExit: 0, input: mcpRequests });
	const mcpLines = mcpRes.stdout.trim().split('\n').map((l) => JSON.parse(l));
	assert.strictEqual(mcpLines.length, 5, 'expected 5 JSON-RPC replies (notification silent)');

	assert.strictEqual(mcpLines[0].id, 1);
	assert.strictEqual(mcpLines[0].result.protocolVersion, '2024-11-05');
	assert.strictEqual(mcpLines[0].result.serverInfo.name, 'triad-audit-blood');

	assert.strictEqual(mcpLines[1].id, 2);
	const toolNames = mcpLines[1].result.tools.map((t) => t.name);
	assert.deepStrictEqual(toolNames, ['triad_audit', 'triad_check_file']);

	assert.strictEqual(mcpLines[2].id, 3);
	const mcpAuditJson = JSON.parse(mcpLines[2].result.content[0].text);
	validateAuditResultSchema(mcpAuditJson, 'mcp triad_audit');
	assert.strictEqual(mcpAuditJson.project, 'dirty-repo');

	assert.strictEqual(mcpLines[3].id, 4);
	const mcpFileCheck = JSON.parse(mcpLines[3].result.content[0].text);
	assert.strictEqual(mcpFileCheck.isEmpty, true);
	assert.ok(mcpFileCheck.violations.some((v) => v.type === 'empty_file'));

	assert.strictEqual(mcpLines[4].id, 5);
	assert.strictEqual(mcpLines[4].error.code, -32601);
	checks += 6;

	// =========================================================================
	// 4. Real-world self-audit smoke check on packages/triad-audit
	// =========================================================================
	const realRes = runBlood(['audit', tsTriadDir, '--json'], { expectExit: null });
	assert.ok(realRes.status === 0 || realRes.status === 1 || realRes.status === 2);
	const realAudit = JSON.parse(realRes.stdout);
	validateAuditResultSchema(realAudit, 'packages/triad-audit');
	assert.strictEqual(realAudit.project, 'triad-audit');
	checks += 2;
} finally {
	fs.rmSync(tmpRoot, { recursive: true, force: true });
}

console.log(`PASS: triad-audit-blood oracle parity verified (${checks} checks, 0 differences).`);
