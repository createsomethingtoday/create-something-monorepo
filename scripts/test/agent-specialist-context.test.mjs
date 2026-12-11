import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));
function reader(...args) {
  return spawnSync(process.execPath, [resolve(root, 'scripts/agent-specialist-context.mjs'), ...args],
    { cwd: tmpdir(), encoding: 'utf8' });
}

test('Pi evidence exposes configured discovery, package visibility and local version provenance', () => {
  const result = reader('pi');
  assert.equal(result.status, 0, result.stderr);
  const packet = JSON.parse(result.stdout);
  const settings = JSON.parse(readFileSync(resolve(root, packet.source), 'utf8'));
  assert.deepEqual(packet.skills, settings.skills);
  assert.deepEqual(packet.prompts, settings.prompts);
  assert.deepEqual(packet.extensions, settings.extensions ?? []);
  assert.equal(packet.manifests.length, 4);
  for (const row of packet.manifests) {
    const manifest = JSON.parse(readFileSync(resolve(root, row.source), 'utf8'));
    assert.equal(row.name, manifest.name);
    assert.equal(row.localVersion, manifest.version);
    assert.equal(row.private, manifest.private === true);
    assert.equal(row.publishAccess, manifest.publishConfig?.access ?? null);
    assert.deepEqual(row.declaredResources, manifest.pi);
  }
});

test('Atlas evidence points to exact lines in local policy, the invoked handlers and their store', () => {
  const result = reader('atlas');
  assert.equal(result.status, 0, result.stderr);
  const sections = new Map();
  for (const section of result.stdout.trim().split('\n\n')) {
    const [source, ...rows] = section.split('\n');
    const file = readFileSync(resolve(root, source), 'utf8').split('\n');
    for (const row of rows) {
      const [, number, text] = /^(\d+)  (.*)$/.exec(row);
      assert.equal(text, file[Number(number) - 1].trim(), source);
    }
    sections.set(source, rows.join('\n'));
  }
  const owner = 'packages/interaction-atlas-mcp/dist/studio';
  assert.match(sections.get(owner + '/cli.js'), /await reviewWritebackProposalAction/);
  assert.match(sections.get(owner + '/production-bindings.js'), /writeSession\(healed.session/);
  assert.match(sections.get(owner + '/writeback-proposals.js'), /writeSession\(next/);
  assert.match(sections.get(owner + '/store.js'), /writeFile\(getSessionPath/);
  assert.match(sections.get('docs/guides/ATLAS_SUBSTRATE_AGENT_CONTEXT.md'), /liveVerified.*false/);
});

test('an unavailable topic returns usage without an evidence packet', () => {
  const result = reader('deploy');
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /<atlas\|pi>/);
});
