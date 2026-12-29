import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  parseOperatingBundle,
  projectOperatingBundleToAtlasCanvas
} from '../../packages/database-layer/src/operating-bundle.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const bin = process.env.OPENPROSE_BIN || join(root, 'packages/openprose-blood/openprose');
const registry = '.agents/prose/registry.json';
const src = '.agents/prose/src';
const read = (file) => readFileSync(file, 'utf8');
const policy = JSON.parse(read(join(root, registry)));

function run(command, dir = root) {
  const result = spawnSync(bin, [command, dir], { encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.signal, null, result.stderr);
  return result;
}

function json(command, dir = root) {
  const result = run(command, dir);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'openprose-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const path of [
    src,
    registry,
    ...policy.packages.map((play) => play.source).filter((path) => !path.startsWith(src))
  ]) {
    let from = root;
    for (const part of path.split('/')) {
      assert.ok(part && part !== '.' && part !== '..' && !part.includes('\\'), path);
      from = join(from, part);
      assert.equal(lstatSync(from).isSymbolicLink(), false, path);
    }
    if (path !== src) assert.ok(lstatSync(from).isFile(), path);
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    cpSync(join(root, path), join(dir, path), { recursive: true });
  }
  return dir;
}

function replace(dir, file, before, after) {
  const path = join(dir, file);
  const original = read(path);
  assert.ok(original.includes(before), before);
  writeFileSync(path, original.replace(before, after));
}

function denied(dir, code) {
  const result = run('bundle', dir);
  assert.equal(result.status, 1, result.stderr);
  assert.ok(result.stderr.includes('[' + code + ']'), result.stderr);
  assert.equal(result.stdout, '', 'do not export invalid workflows');
}

test('catalog resolves the owned contracts, tests and static calls, without run data', (t) => {
  const dir = fixture(t);
  const catalog = json('catalog', dir);
  assert.equal(catalog.authority, 'review_only');
  assert.equal(catalog.verification, 'structural_only');
  assert.deepEqual(catalog.packages, policy.packages);
  const kinds = new Set(catalog.links.map((link) => link.kind));
  assert.deepEqual(kinds, new Set(['requires', 'calls', 'tests']));
  const tests = catalog.contracts.filter((c) => c.kind === 'test');
  assert.equal(tests.length, catalog.links.filter((edge) => edge.kind === 'tests').length);
  assert.ok(
    catalog.links.some(
      (link) =>
        link.source === 'daily-work-log/work-log-delivered' &&
        link.target === 'daily-work-log/candidates-reviewed' &&
        link.label === 'reviewed_candidates'
    )
  );
  assert.ok(
    catalog.links.some(
      (link) =>
        link.source === 'weekly-reviews-notes/weekly-notes-tick' &&
        link.target === 'weekly-reviews-notes/resolve-open-items'
    )
  );
  for (const subdir of ['runs', 'state', 'deps', 'dist']) {
    const folder = join(dir, '.agents/prose', subdir);
    mkdirSync(folder);
    writeFileSync(join(folder, 'private.prose.md'), 'private runtime secret');
  }
  assert.deepEqual(json('catalog', dir), catalog);
  assert.ok(!JSON.stringify(catalog).includes('recTEST'));
});

test('Atlas can open each workflow and inspect all declarations without promoting them', () => {
  const catalog = json('catalog');
  const output = json('bundle');
  assert.deepEqual(output, json('bundle'));
  const bundle = parseOperatingBundle(output);
  const overview = projectOperatingBundleToAtlasCanvas(bundle);
  assert.deepEqual(
    overview.nodes.map((n) => n.id),
    policy.packages.map((p) => 'package:' + p.name)
  );
  let nodeCount = 0;
  let edgeCount = 0;
  for (const play of policy.packages) {
    const graph = bundle.subgraphs[play.name];
    assert.equal(graph.policyGate.state, 'wait');
    assert.deepEqual(graph.policyGate.requiredReceipts, play.receipts);
    assert.equal(graph.policyGate.policyRef, play.source);
    for (const name of play.protected_steps) {
      const id = play.name + '/' + name;
      assert.ok(bundle.protectedNodeIds.includes(id));
      assert.equal(graph.nodes.find((n) => n.id === id).protected, true);
    }
    const zoom = projectOperatingBundleToAtlasCanvas(bundle, {
      zoomPath: ['package:' + play.name]
    });
    nodeCount += zoom.nodes.length;
    edgeCount += zoom.edges.length;
    for (const node of zoom.nodes) {
      assert.equal(node.status, 'wait');
      assert.deepEqual(node.provenance, { kind: 'declared', verification: 'unverified' });
    }
  }
  assert.equal(nodeCount, catalog.contracts.length);
  assert.equal(edgeCount, catalog.links.length);
  assert.equal(bundle.evidenceGraphs, undefined);
  assert.equal(bundle.workflows, undefined);
});

test(
  'the native Substrate reader opens the same read-only graphs',
  {
    skip: !process.env.OPENPROSE_BUNDLE_READER
  },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'openprose-bundle-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const bundle = json('bundle');
    const saved = join(dir, 'export.operating-bundle.json');
    writeFileSync(saved, JSON.stringify(bundle));
    function native(command, ...args) {
      const result = spawnSync(process.env.OPENPROSE_BUNDLE_READER, [command, saved, ...args], {
        encoding: 'utf8'
      });
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout);
    }
    const evaluation = native('check');
    assert.equal(evaluation.authority, 'read_only');
    assert.equal(evaluation.ontologyValid, true);
    assert.equal(evaluation.workflowCount, 0);
    assert.equal(evaluation.evidenceGraphCount, 0);
    assert.equal(evaluation.subgraphCount, policy.packages.length);
    for (const play of policy.packages) {
      const graph = bundle.subgraphs[play.name];
      const { frame } = native('project', '--format', 'atlas', '--zoom', 'package:' + play.name);
      assert.equal(frame.refId, play.name);
      assert.equal(frame.verification, 'unverified');
      assert.equal(frame.boundary.policyGate.state, 'wait');
      assert.deepEqual(frame.nodes.map((n) => n.id).sort(), graph.nodes.map((n) => n.id).sort());
      assert.equal(frame.edges.length, graph.edges.length);
      assert.ok(
        frame.nodes.every((node) => node.gate === 'wait' && node.verification === 'unverified')
      );
    }
  }
);

const weekly = src + '/weekly-reviews-notes';
const daily = src + '/daily-work-log';
for (const [title, path, before, after, code] of [
  [
    'missing subject',
    weekly + '/tests/placement-verified.prose.md',
    'subject: write-doc-blocks\n',
    '',
    'subject_missing'
  ],
  [
    'unresolved subject',
    weekly + '/tests/placement-verified.prose.md',
    'subject: write-doc-blocks',
    'subject: other',
    'subject_unresolved'
  ],
  [
    'missing producer',
    weekly + '/notes-drafted.prose.md',
    '- `templates`:',
    '- `missing`:',
    'facet_unresolved'
  ],
  [
    'ambiguous producer',
    daily + '/candidates-reviewed.prose.md',
    '- `review_findings`:',
    '- `candidates`:',
    'facet_ambiguous'
  ],
  [
    'cycle',
    daily + '/candidates-reviewed.prose.md',
    '- `candidates`:',
    '- `threads`:',
    'dependency_cycle'
  ],
  [
    'unknown function',
    daily + '/work-log-delivered.prose.md',
    'call deliver-slack-message',
    'call imaginary',
    'call_unresolved'
  ],
  [
    'unresolved trigger',
    daily + '/daily-work-log-tick.prose.md',
    '- completed-work-discovered',
    '- missing',
    'emits_unresolved'
  ],
  [
    'unrecorded imports',
    daily + '/work-log-delivered.prose.md',
    'call stage-work-log-copy',
    'use "external/package" as imported\n      call stage-work-log-copy',
    'import_unsupported'
  ],
  [
    'unknown call with tab delimiter',
    daily + '/work-log-delivered.prose.md',
    'call deliver-slack-message',
    'call\timaginary',
    'call_unresolved'
  ],
  [
    'unknown registry key',
    registry,
    '"packages":',
    '"authority": "execute", "packages":',
    'registry_invalid'
  ],
  ['unknown package key', registry, '"owner":', '"approved": true, "owner":', 'registry_invalid'],
  ['duplicate package key', registry, '"owner":', '"owner": "other", "owner":', 'registry_invalid'],
  [
    'duplicate policy step',
    registry,
    '"deliver-slack-message"',
    '"deliver-slack-message", "deliver-slack-message"',
    'step_duplicate'
  ],
  ['malformed registry', registry, '"packages":', '"packages" ', 'registry_invalid'],
  ['Playbook drift', 'docs/guides/DAILY_WORK_LOG_RUNBOOK.md', '# ', '# Changed ', 'source_drift'],
  [
    'invalid entry',
    registry,
    '"entry": "completed-work-discovered"',
    '"entry": "daily-work-log-tick"',
    'entry_missing'
  ],
  ['unknown policy step', registry, '"deliver-slack-message"', '"other"', 'step_missing'],
  [
    'unregistered package',
    registry,
    '"name": "daily-work-log"',
    '"name": "other"',
    'package_unregistered'
  ],
  [
    'unsafe policy pointer',
    registry,
    'docs/guides/DAILY_WORK_LOG_RUNBOOK.md',
    'docs/../package.json',
    'source_missing'
  ]
]) {
  test('blocks ' + title, (t) => {
    const dir = fixture(t);
    replace(dir, path, before, after);
    denied(dir, code);
  });
}

test('no silent success on missing tests, bad arguments, symlinks or empty trees', (t) => {
  const dir = fixture(t);
  rmSync(join(dir, daily, 'tests'), { recursive: true });
  denied(dir, 'coverage_missing');
  assert.equal(run('execute', dir).status, 2);
  symlinkSync(join(dir, daily), join(dir, src, 'alias'));
  denied(dir, 'source-type');
  rmSync(join(dir, src), { recursive: true });
  mkdirSync(join(dir, src));
  denied(dir, 'empty');
});
