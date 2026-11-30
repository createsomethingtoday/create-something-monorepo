import { createHash } from 'node:crypto';
const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])])
        )
      : value;
const digest = (value) =>
  `sha256:${createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex')}`;
const text = (value) => {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Nonempty string required');
};
function closed(value, keys) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(value, key))
  )
    throw new TypeError('Unknown or missing input field');
}
function timestamp(value) {
  if (
    typeof value !== 'string' ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString() !== value
  )
    throw new TypeError('Canonical ISO timestamp required');
  return Date.parse(value);
}
function scope(value) {
  closed(value, ['accountId', 'tenantId', 'workspaceId']);
  Object.values(value).forEach(text);
  return digest(value);
}
const sorted = (values) => [...values].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
/** Offline, read-only projection of caller supplied local observations. No runtime claims are verified. */
export function projectOrcaEvidence(value) {
  const input = structuredClone(value);
  closed(input, ['schemaVersion', 'scope', 'asOf', 'maxAgeSeconds', 'observations']);
  if (input.schemaVersion !== 'orca_evidence_input.v0.1')
    throw new TypeError('Unknown Orca schema');
  const expectedScope = scope(input.scope),
    asOf = timestamp(input.asOf);
  if (
    !Number.isSafeInteger(input.maxAgeSeconds) ||
    input.maxAgeSeconds <= 0 ||
    !Array.isArray(input.observations)
  )
    throw new TypeError('Invalid projection bounds');
  const observations = new Map(),
    sources = [],
    nodes = [],
    edges = [],
    unresolved = new Set(['runtime_execution', 'owner_acceptance', 'publication_authority']);
  for (const entry of input.observations) {
    closed(entry, [
      'sourceId',
      'evidenceRef',
      'scope',
      'observedAt',
      'freshness',
      'kind',
      'canonicalId',
      'status',
      'contentSha256',
      'artifactRefs',
      'supersedes'
    ]);
    [entry.sourceId, entry.evidenceRef, entry.canonicalId, entry.status].forEach(text);
    if (scope(entry.scope) !== expectedScope)
      throw new TypeError('Cross-scope observation rejected');
    if (observations.has(entry.sourceId)) throw new TypeError('Duplicate source identity');
    if (entry.evidenceRef.startsWith('file://')) {
      const url = new URL(entry.evidenceRef);
      if (url.hostname && url.hostname !== 'localhost')
        throw new TypeError('Remote file host rejected');
      if (url.search || url.hash || !url.pathname.startsWith('/'))
        throw new TypeError('Local file path required');
    } else if (!entry.evidenceRef.startsWith('/') || entry.evidenceRef.startsWith('//')) {
      throw new TypeError('Explicit local evidence reference required');
    }
    if (
      !['task', 'artifact', 'review', 'owner_decision', 'publication'].includes(entry.kind) ||
      !/^sha256:[a-f0-9]{64}$/.test(entry.contentSha256)
    )
      throw new TypeError('Invalid observation kind or hash');
    for (const refs of [entry.artifactRefs, entry.supersedes]) {
      if (!Array.isArray(refs) || new Set(refs).size !== refs.length)
        throw new TypeError('Unique reference arrays required');
      refs.forEach(text);
    }
    if (!['current', 'stale', 'unknown'].includes(entry.freshness))
      throw new TypeError('Invalid freshness');
    let freshness = entry.freshness;
    if (entry.observedAt === null) freshness = 'unknown';
    else {
      const observed = timestamp(entry.observedAt);
      if (observed > asOf) throw new TypeError('Future observation');
      if (asOf - observed > input.maxAgeSeconds * 1000 && freshness === 'current')
        freshness = 'stale';
    }
    observations.set(entry.sourceId, entry);
    sources.push({
      id: entry.sourceId,
      owner: 'orca_local_observation',
      evidenceRef: entry.evidenceRef,
      observedAt: entry.observedAt,
      freshness,
      artifactDigest: entry.contentSha256,
      verification: 'caller_declared_hash_not_authenticated',
      scopeProvenance: 'caller_declared_not_authenticated'
    });
    nodes.push({
      id: entry.sourceId,
      sourceId: entry.sourceId,
      kind: entry.kind,
      canonicalId: entry.canonicalId,
      status: entry.status,
      owner: 'orca_local_observation',
      verification: 'declared_observation',
      contentSha256: entry.contentSha256
    });
    if (freshness !== 'current') unresolved.add(`${freshness}_source:${entry.sourceId}`);
  }
  const boundArtifacts = new Set();
  const edge = (from, to, relation) =>
    edges.push({
      id: JSON.stringify([relation, from, to]),
      source: from,
      target: to,
      relation,
      sourceId: from
    });
  for (const entry of observations.values()) {
    if (
      ['review', 'owner_decision', 'publication'].includes(entry.kind) &&
      entry.artifactRefs.length === 0
    )
      unresolved.add(`unbound_${entry.kind}:${entry.sourceId}`);
    for (const ref of entry.artifactRefs) {
      const target = observations.get(ref);
      if (!target) {
        unresolved.add(`missing_artifact:${entry.sourceId}:${ref}`);
        continue;
      }
      if (target.kind !== 'artifact')
        throw new TypeError('Artifact reference must identify artifact');
      edge(entry.sourceId, ref, `declares_${entry.kind}_artifact_binding`);
      boundArtifacts.add(ref);
    }
    for (const ref of entry.supersedes) {
      const previous = observations.get(ref);
      if (!previous) {
        unresolved.add(`missing_superseded_source:${entry.sourceId}:${ref}`);
        continue;
      }
      if (previous.kind !== entry.kind || previous.canonicalId !== entry.canonicalId)
        throw new TypeError('Supersession requires same kind and canonical identity');
      if (
        entry.observedAt !== null &&
        previous.observedAt !== null &&
        timestamp(entry.observedAt) < timestamp(previous.observedAt)
      )
        throw new TypeError('Supersession predates source');
      edge(entry.sourceId, ref, 'supersedes');
      unresolved.add(`superseded_source:${ref}`);
    }
  }
  const visiting = new Set(),
    visited = new Set();
  function visit(id) {
    if (visiting.has(id)) throw new TypeError('Supersession cycle');
    if (visited.has(id)) return;
    visiting.add(id);
    for (const ref of observations.get(id).supersedes) if (observations.has(ref)) visit(ref);
    visiting.delete(id);
    visited.add(id);
  }
  for (const entry of observations.values()) {
    visit(entry.sourceId);
    if (entry.kind === 'artifact' && !boundArtifacts.has(entry.sourceId))
      unresolved.add(`unbound_artifact:${entry.sourceId}`);
  }
  const graph = {
    schemaVersion: 'orca_evidence_graph.v0.1',
    authority: 'read_only',
    scopeProvenance: 'caller_declared_not_authenticated',
    scope: input.scope,
    asOf: input.asOf,
    maxAgeSeconds: input.maxAgeSeconds,
    sources: sorted(sources),
    nodes: sorted(nodes),
    edges: sorted(edges),
    unresolved: [...unresolved].sort(),
    publicationBoundary:
      'No observation, review, owner decision or publication claim grants permission to publish or proves publication.'
  };
  return { ...graph, digest: digest(graph) };
}
