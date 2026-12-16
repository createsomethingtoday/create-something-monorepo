import { createHash } from 'node:crypto';

// Policy is local and fixed. Callers cannot relax required checks or freshness.
export const POLICY = Object.freeze({
  id: 'npm-compiler-shadow.v1', maxRepairs: 2,
  ttlMs: 24 * 60 * 60 * 1000,
  registryTtlMs: 60 * 60 * 1000
});
const CHECKS = Object.freeze({
  checks: ['types', 'tests', 'acceptance', 'inventory', 'consumerNode22', 'consumerNode24'],
  evals: ['regression', 'adversarial'],
  review: ['retest', 'candidateInspected', 'findingsResolved'],
  registry: ['sourceMatched', 'tarballMatched', 'provenanceVerified', 'distTagMatched', 'consumerNode22', 'consumerNode24']
});
const exact = (v, keys) => v !== null && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const fail = () => { throw new TypeError('Invalid shadow evidence contract'); };
const hex = (s, n = 64) => typeof s === 'string' && new RegExp(`^[a-f0-9]{${n}}$`).test(s);
const label = s => typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,99}$/.test(s);
function version(s) {
  if (typeof s !== 'string' || s.length > 100 ||
    !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(s)) return false;
  const prerelease = s.indexOf('-');
  return prerelease < 0 || s.slice(prerelease + 1).split('.').every(part =>
    !/^\d+$/.test(part) || part === '0' || !part.startsWith('0'));
}
function timestamp(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s)) fail();
  const n = Date.parse(s);
  if (!Number.isFinite(n) || new Date(n).toISOString() !== s) fail();
  return n;
}
function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v !== null && typeof v === 'object') return '{' + Object.keys(v).sort()
    .map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
// Integrity only: anyone able to edit an input can also recompute its digest.
export const digest = v => createHash('sha256').update(canonical(v)).digest('hex');
export const candidateId = candidate => digest({ policy: POLICY, candidate });
export const packet = payload => ({ payload, digest: digest(payload) });
export const reviewSubject = (checks, evals) => digest([checks.digest, evals.digest]);

function validateCandidate(c, now) {
  if (!exact(c, ['package', 'version', 'sourceSha', 'tarballSha256', 'inventorySha256',
    'evalSuiteSha256', 'workflowSha256', 'runId', 'createdAt', 'builder', 'repairAttempt'])) fail();
  if (c.package !== '@createsomething/workflow-compiler' || !version(c.version) ||
    !hex(c.sourceSha, 40) || !['tarballSha256', 'inventorySha256', 'evalSuiteSha256', 'workflowSha256'].every(k => hex(c[k])) ||
    !label(c.runId) || !label(c.builder) || !Number.isInteger(c.repairAttempt) ||
    c.repairAttempt < 0 || c.repairAttempt > POLICY.maxRepairs || timestamp(c.createdAt) > now) fail();
}

/** Pure, offline advisory assessment. All checks and actor names are declarations. */
export function evaluate(input, nowMs) {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0 ||
    !exact(input, ['schemaVersion', 'candidate', 'evidence', 'publication']) ||
    input.schemaVersion !== 'npm-assurance-shadow.v1' || !Array.isArray(input.evidence) ||
    input.evidence.length > 100 || !['not_attempted', 'uncertain', 'reported_published'].includes(input.publication)) fail();
  const c = input.candidate;
  validateCandidate(c, nowMs);
  const id = candidateId(c), created = timestamp(c.createdAt), issues = new Set();
  const groups = Object.fromEntries(Object.keys(CHECKS).map(k => [k, []]));
  for (const e of input.evidence) {
    if (!exact(e, ['payload', 'digest']) || !hex(e.digest)) fail();
    const p = e.payload;
    if (!exact(p, ['kind', 'candidateId', 'actor', 'observedAt', 'checks', 'subjectDigest']) ||
      typeof p.kind !== 'string' || !Object.hasOwn(CHECKS, p.kind) || !hex(p.candidateId) || !label(p.actor) ||
      !exact(p.checks, CHECKS[p.kind]) || !Object.values(p.checks).every(v => typeof v === 'boolean') ||
      (p.kind === 'review' ? !hex(p.subjectDigest) : p.subjectDigest !== null)) fail();
    const time = timestamp(p.observedAt);
    if (digest(p) !== e.digest) { issues.add('packet_integrity_mismatch'); continue; }
    if (p.candidateId !== id) { issues.add('foreign_candidate_evidence'); continue; }
    if (time < created || time > nowMs) { issues.add('invalid_evidence_time'); continue; }
    groups[p.kind].push(e);
  }
  const gates = {};
  for (const [kind, records] of Object.entries(groups)) {
    const ttl = kind === 'registry' ? POLICY.registryTtlMs : POLICY.ttlMs;
    // Any negative is sticky for this immutable attempt; repair requires a new candidate.
    const negative = records.some(e => Object.values(e.payload.checks).some(v => v === false));
    const conflicting = records.some(e => records.some(other =>
      e.payload.observedAt === other.payload.observedAt && e.digest !== other.digest));
    const ordered = [...records].sort((a, b) =>
      b.payload.observedAt.localeCompare(a.payload.observedAt) || a.digest.localeCompare(b.digest));
    const latest = ordered[0];
    const state = negative ? 'failed' : conflicting ? 'conflict' : !latest ? 'missing' :
      nowMs - timestamp(latest.payload.observedAt) >= ttl ? 'expired' : 'declared_pass';
    gates[kind] = { state, packetDigest: latest?.digest ?? null };
    if (negative || conflicting) issues.add(kind + '_' + (negative ? 'failed' : 'conflict'));
  }
  const checks = groups.checks.find(e => e.digest === gates.checks.packetDigest);
  const evals = groups.evals.find(e => e.digest === gates.evals.packetDigest);
  const review = groups.review.find(e => e.digest === gates.review.packetDigest);
  if (review) {
    if (review.payload.actor === c.builder || review.payload.actor === checks?.payload.actor ||
      review.payload.actor === evals?.payload.actor) issues.add('review_actor_not_distinct');
    if (!checks || !evals || review.payload.subjectDigest !== reviewSubject(checks, evals) ||
      timestamp(review.payload.observedAt) < Math.max(timestamp(checks.payload.observedAt), timestamp(evals.payload.observedAt)))
      issues.add('review_does_not_cover_current_evaluation');
  }
  const complete = ['checks', 'evals', 'review'].every(k => gates[k].state === 'declared_pass') && issues.size === 0;
  const postRelease = input.publication === 'uncertain' ? 'reconciliation_required_no_retry' :
    input.publication === 'not_attempted' ? 'not_applicable' :
      gates.registry.state === 'declared_pass' && issues.size === 0 ? 'declared_verified_untrusted' : 'incomplete';
  return {
    schemaVersion: 'npm-assurance-shadow-result.v1', mode: 'shadow', candidateId: id,
    evaluatedAt: new Date(nowMs).toISOString(),
    readiness: complete ? 'review_required' : 'hold', evidenceComplete: complete,
    independence: 'unverified_actor_declarations', authenticity: 'unverified_local_packets',
    authorization: { status: 'not_evaluated_existing_gates_retained', releaseAllowed: false },
    repair: { used: c.repairAttempt, limit: POLICY.maxRepairs,
      next: c.repairAttempt === POLICY.maxRepairs ? 'stop_budget_exhausted' : 'separate_bounded_repair_required' },
    postRelease, issues: [...issues].sort(), gates, actions: []
  };
}
