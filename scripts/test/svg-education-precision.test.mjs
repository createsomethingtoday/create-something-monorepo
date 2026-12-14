import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const CLI = path.join(
  REPO_ROOT,
  'packages/dotfiles/codex/skills/svg-education-precision/scripts/svg-education.mjs'
);
const FIXTURES = path.join(
  REPO_ROOT,
  'packages/dotfiles/codex/skills/svg-education-precision/fixtures'
);

function runCli(...args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8'
  });
}

function readReport(result) {
  const output = result.stdout || result.stderr;
  return JSON.parse(output);
}

test('public CLI builds a deterministic accessible workflow SVG', (t) => {
  const outputDir = mkdtempSync(path.join(tmpdir(), 'svg-education-'));
  t.after(() => rmSync(outputDir, { recursive: true, force: true }));

  const spec = path.join(FIXTURES, 'workflow-valid.json');
  const firstOutput = path.join(outputDir, 'first.svg');
  const secondOutput = path.join(outputDir, 'second.svg');
  const first = runCli('build', spec, firstOutput);
  const second = runCli('build', spec, secondOutput);

  assert.equal(first.status, 0, first.stderr || first.stdout);
  assert.equal(second.status, 0, second.stderr || second.stdout);

  const firstSvg = readFileSync(firstOutput, 'utf8');
  const secondSvg = readFileSync(secondOutput, 'utf8');

  assert.equal(firstSvg, secondSvg);
  assert.match(firstSvg, /viewBox="0 0 1200 720"/);
  assert.match(firstSvg, /style="max-width:100%;height:auto"/);
  assert.match(firstSvg, /role="img"/);
  assert.match(firstSvg, /aria-labelledby="svg-title svg-desc"/);
  assert.match(firstSvg, /id="decision-card"/);
  assert.match(firstSvg, /id="signal-to-decision"/);
  assert.match(
    firstSvg,
    /<marker id="arrow-signal-to-decision"[\s\S]*?<path[^>]+fill="#255f85"\/\>/
  );
  assert.match(
    firstSvg,
    /id="signal-to-decision"[^>]+stroke="#255f85"[^>]+marker-end="url\(#arrow-signal-to-decision\)"/
  );
});

test('public CLI rejects an element that overflows the canvas', () => {
  const result = runCli('validate', path.join(FIXTURES, 'shape-overflow.json'));

  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.deepEqual(readReport(result).errors, [
    {
      code: 'ELEMENT_OUT_OF_BOUNDS',
      elementIds: ['overflow-card'],
      message: 'Element overflow-card extends outside canvas 0 0 400 240.'
    }
  ]);
});

test('public CLI rejects text that exceeds its declared box', () => {
  const result = runCli('validate', path.join(FIXTURES, 'text-overflow.json'));

  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.deepEqual(readReport(result).errors, [
    {
      code: 'TEXT_OVERFLOW',
      elementIds: ['overflow-label'],
      message: 'Text overflow-label line 1 exceeds its declared width of 120.'
    }
  ]);
});

test('public CLI rejects unintended element collisions', () => {
  const result = runCli('validate', path.join(FIXTURES, 'collision.json'));

  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.deepEqual(readReport(result).errors, [
    {
      code: 'ELEMENT_COLLISION',
      elementIds: ['first-card', 'second-card'],
      message: 'Elements first-card and second-card overlap without an explicit relationship.'
    }
  ]);
});

test('explicit relationships allow only selected containment and overlap', () => {
  const allowed = runCli('validate', path.join(FIXTURES, 'relationships-valid.json'));
  const unrelated = runCli(
    'validate',
    path.join(FIXTURES, 'relationships-unrelated-collision.json')
  );

  assert.equal(allowed.status, 0, allowed.stderr || allowed.stdout);
  assert.equal(unrelated.status, 1, unrelated.stderr || unrelated.stdout);
  assert.deepEqual(readReport(unrelated).errors, [
    {
      code: 'ELEMENT_COLLISION',
      elementIds: ['host-card', 'rogue-card'],
      message: 'Elements host-card and rogue-card overlap without an explicit relationship.'
    }
  ]);
});

test('public CLI reports malformed geometry and relationship references', () => {
  const result = runCli('validate', path.join(FIXTURES, 'invalid-structure.json'));

  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.deepEqual(
    readReport(result).errors.map((error) => error.code),
    ['INVALID_ELEMENT_ID', 'DUPLICATE_ID', 'INVALID_ELEMENT_BOUNDS', 'UNKNOWN_RELATIONSHIP_TARGET']
  );
});

test('containment cannot hide a child that extends outside its owner', () => {
  const result = runCli('validate', path.join(FIXTURES, 'containment-invalid.json'));

  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.deepEqual(readReport(result).errors, [
    {
      code: 'INVALID_CONTAINMENT',
      elementIds: ['host-card', 'escaping-label'],
      message: 'Element escaping-label is not fully contained by host-card.'
    }
  ]);
});

test('line baselines must fit the declared text box before geometry handoff', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'svg-line-budget-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'lines.json');
  const label = { id: 'status', type: 'text', x: 2, y: 4, width: 80, height: 36,
    fontSize: 16, lineHeight: 20, lines: ['A', 'B'] };
  function save() {
    writeFileSync(source, JSON.stringify({ canvas: { width: 100, height: 100 }, elements: [label] }));
  }
  save();
  assert.equal(runCli('handoff', source).status, 0, 'last baseline may reach the bottom of its box');
  label.lines.push('C');
  save();
  for (const command of ['validate', 'check', 'handoff']) {
    const result = runCli(command, source);
    assert.equal(result.status, 1, command);
    assert.deepEqual(readReport(result).errors.map(({ code, elementIds }) => [code, elementIds]),
      [['TEXT_OVERFLOW', ['status']]]);
  }
  label.lineHeight = -20;
  save();
  assert.equal(runCli('handoff', source).status, 1, 'a negative line advance cannot clear the gate');
});

test('an installed skill symlink runs the CLI and propagates geometry holds', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'svg-installed-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const installed = path.join(dir, 'svg-education-precision');
  symlinkSync(path.dirname(path.dirname(CLI)), installed, 'dir');
  const result = spawnSync(process.execPath, [
    path.join(installed, 'scripts', 'svg-education.mjs'), 'handoff', path.join(FIXTURES, 'text-overflow.json')
  ], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(readReport(result).status, 'hold');
});

test('handoff freshly binds exact input and validator bytes, holds errors, rejects invalid input', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'svg-handoff-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'source.json');
  const bytes = readFileSync(path.join(FIXTURES, 'workflow-valid.json'));
  writeFileSync(source, bytes);
  const first = runCli('handoff', source);
  const receipt = readReport(first);
  assert.equal(first.status, 0);
  assert.equal(receipt.schema, 'svg-geometry-handoff/v1');
  assert.equal(receipt.status, 'pass');
  assert.equal(receipt.scope, 'visual-review-only');
  const digest = (value) => createHash('sha256').update(value).digest('hex');
  assert.equal(receipt.input.sha256, digest(bytes));
  assert.equal(receipt.validator.sha256, digest(readFileSync(CLI)));
  assert.equal(receipt.input.bytes, bytes.length);
  writeFileSync(source, readFileSync(path.join(FIXTURES, 'text-overflow.json')));
  const held = runCli('handoff', source);
  assert.equal(held.status, 1);
  assert.equal(readReport(held).status, 'hold');
  assert.notEqual(readReport(held).input.sha256, receipt.input.sha256);
  assert.deepEqual(readReport(held).errors[0].elementIds, ['overflow-label']);
  assert.equal(readReport(held).errors[0].code, 'TEXT_OVERFLOW');
  for (const malformed of [{ canvas: { width: 10, height: 10 } }, { canvas: { width: 10, height: 10 }, elements: [null] }, { canvas: { width: 10, height: 10 }, elements: [{ type: 'unknown' }] }]) {
    writeFileSync(source, JSON.stringify(malformed));
    assert.equal(runCli('handoff', source).status, 2);
  }
  writeFileSync(source, '{');
  assert.equal(readReport(runCli('handoff', source)).status, 'invalid');
  assert.equal(runCli('handoff', source).status, 2);
  assert.equal(runCli('handoff', path.join(dir, 'missing')).status, 2);
  assert.equal(runCli('handoff', source, 'untrusted-receipt.json').status, 2);
});

test('compact prompt bounds pathological diagnostics and preserves recovery', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'svg-prompt-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'many.json');
  writeFileSync(source, JSON.stringify({ canvas: { width: 100, height: 100 }, elements:
    Array.from({ length: 100 }, (_, i) => ({ id: `card-${i}`, type: 'rect', x: 0, y: 0, width: 20, height: 20 })) }));
  const result = runCli('handoff-prompt', source);
  assert.equal(result.status, 1);
  const receipt = JSON.parse(result.stdout.split('\n')[1]);
  assert.equal(receipt.errors.length, 12);
  assert.equal(receipt.totalErrors, 4950);
  assert.match(result.stdout, /A hold requires repair and revalidation first/);
  assert.match(result.stdout, /If either changed or provenance is uncertain, rerun handoff/);
  assert.ok(result.stdout.length < 7000);
});

test('real host command delivers fresh bounded prompt on stdin and never launches invalid input', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'svg-host-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const capture = path.join(dir, 'capture.json');
  const stub = path.join(dir, 'codex');
  writeFileSync(stub, `#!${process.execPath}\nconst fs = require('node:fs'); fs.writeFileSync(process.env.SVG_CAPTURE, JSON.stringify({args: process.argv.slice(2), prompt: fs.readFileSync(0, 'utf8')})); process.exit(Number(process.env.SVG_HOST_EXIT || 0));\n`);
  chmodSync(stub, 0o755);
  function host(spec, exit = '0') {
    return spawnSync(process.execPath, [CLI, 'handoff-codex', spec, '--model', 'contract-model'], {
      cwd: REPO_ROOT, encoding: 'utf8', env: { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}`, SVG_CAPTURE: capture, SVG_HOST_EXIT: exit }
    });
  }
  assert.equal(host(path.join(FIXTURES, 'workflow-valid.json')).status, 0);
  const passed = JSON.parse(readFileSync(capture));
  assert.deepEqual(passed.args, ['exec', '--sandbox', 'read-only', '--model', 'contract-model', '-']);
  assert.match(passed.prompt, /"status":"pass"/);
  assert.equal(host(path.join(FIXTURES, 'text-overflow.json')).status, 1);
  const held = readFileSync(capture, 'utf8');
  assert.match(JSON.parse(held).prompt, /"status":"hold"/);
  assert.equal(host(path.join(dir, 'missing.json')).status, 2);
  assert.equal(readFileSync(capture, 'utf8'), held);
  const failedHost = host(path.join(FIXTURES, 'workflow-valid.json'), '7');
  assert.equal(failedHost.status, 2);
  assert.match(failedHost.stderr, /Codex handoff failed: exit 7/);
  assert.equal(runCli('handoff-codex', path.join(FIXTURES, 'workflow-valid.json'), '--dangerously-bypass-approvals-and-sandbox').status, 2);
});
