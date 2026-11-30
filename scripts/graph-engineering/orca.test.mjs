import assert from 'node:assert/strict';
import test from 'node:test';
import { projectOrcaEvidence } from './orca.mjs';
const scope = { accountId: 'local', tenantId: 'private', workspaceId: 'example' };
const observation = (sourceId, kind = 'artifact', extra = {}) => ({
  sourceId,
  evidenceRef: `file:///private/example/${sourceId}.json`,
  scope,
  observedAt: '2026-11-29T00:00:00.000Z',
  freshness: 'current',
  kind,
  canonicalId: sourceId,
  status: 'observed',
  contentSha256: `sha256:${'a'.repeat(64)}`,
  artifactRefs: [],
  supersedes: [],
  ...extra
});
const input = (...observations) => ({
  schemaVersion: 'orca_evidence_input.v0.1',
  scope,
  asOf: '2026-11-29T01:00:00.000Z',
  maxAgeSeconds: 7200,
  observations
});
test('Orca projects declared local provenance without fabricating runtime or approval', () => {
  const graph = projectOrcaEvidence(
    input(observation('a'), observation('r', 'review', { artifactRefs: ['a'], status: 'passed' }))
  );
  assert.equal(graph.authority, 'read_only');
  assert.ok(graph.nodes.every((n) => n.owner === 'orca_local_observation'));
  assert.ok(graph.unresolved.includes('owner_acceptance'));
  assert.ok(graph.unresolved.includes('publication_authority'));
  assert.equal(graph.nodes.find((n) => n.kind === 'review').status, 'passed');
  assert.ok(!graph.nodes.some((n) => n.kind === 'run' || n.kind === 'receipt'));
  assert.equal(
    graph.digest,
    projectOrcaEvidence(
      input(observation('r', 'review', { artifactRefs: ['a'], status: 'passed' }), observation('a'))
    ).digest
  );
});
test('Orca preserves unbound, missing, stale, superseded and unknown claims', () => {
  const graph = projectOrcaEvidence(
    input(
      observation('old'),
      observation('new', 'artifact', { canonicalId: 'old', supersedes: ['old'] }),
      observation('r', 'review', { artifactRefs: ['absent'], observedAt: null }),
      observation('d', 'owner_decision'),
      observation('stale', 'task', { observedAt: '2026-11-28T00:00:00.000Z' })
    )
  );
  assert.equal(graph.sources.find((s) => s.id === 'r').freshness, 'unknown');
  assert.equal(graph.sources.find((s) => s.id === 'stale').freshness, 'stale');
  assert.ok(graph.unresolved.includes('missing_artifact:r:absent'));
  assert.ok(graph.unresolved.includes('unbound_owner_decision:d'));
  assert.ok(graph.unresolved.includes('unbound_artifact:new'));
  assert.ok(graph.edges.some((e) => e.relation === 'supersedes'));
});
test('Orca rejects cross scope, duplicate identity, remote evidence, invalid hash and cycles', () => {
  for (const bad of [
    input(observation('a', {}, { kind: 'artifact', scope: { ...scope, workspaceId: 'other' } })),
    input(observation('a'), observation('a')),
    input(observation('a', 'artifact', { evidenceRef: 'https://example.com' })),
    input(observation('a', 'artifact', { contentSha256: 'bad' })),
    input(
      observation('a', 'artifact', { canonicalId: 'shared', supersedes: ['b'] }),
      observation('b', 'artifact', { canonicalId: 'shared', supersedes: ['a'] })
    )
  ])
    assert.throws(() => projectOrcaEvidence(bad));
});

test('Orca refuses remote file hosts and ambiguous supersession', () => {
  assert.throws(() =>
    projectOrcaEvidence(
      input(observation('a', 'artifact', { evidenceRef: 'file://remote/private/a' }))
    )
  );
  assert.throws(() =>
    projectOrcaEvidence(
      input(observation('a'), observation('b', 'artifact', { supersedes: ['a'] }))
    )
  );
  assert.throws(() =>
    projectOrcaEvidence(
      input(observation('a'), observation('r', 'review', { artifactRefs: ['r'] }))
    )
  );
  assert.throws(() =>
    projectOrcaEvidence(
      input(observation('a', 'artifact', { observedAt: '2026-11-30T00:00:00.000Z' }))
    )
  );
});
