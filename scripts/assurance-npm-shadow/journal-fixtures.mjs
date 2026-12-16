// Artificial identities, hashes and outcomes only. No tests or repairs are executed here.
import { candidateId, packet, reviewSubject } from './evaluate.mjs';

export function syntheticCandidate(now, attempt = 0) {
  return {
    package: '@createsomething/workflow-compiler', version: '0.5.1',
    sourceSha: String(attempt + 1).repeat(40), tarballSha256: String(attempt + 4).repeat(64),
    inventorySha256: 'a'.repeat(64), evalSuiteSha256: 'b'.repeat(64), workflowSha256: 'c'.repeat(64),
    runId: 'synthetic-attempt-' + attempt, createdAt: new Date(now).toISOString(),
    builder: 'synthetic-builder', repairAttempt: attempt
  };
}
export function syntheticEvidence(candidate, now, passes = true) {
  const make = (kind, actor, checks, subjectDigest = null) => packet({
    kind, actor, candidateId: candidateId(candidate), observedAt: new Date(now).toISOString(), checks, subjectDigest
  });
  const checks = make('checks', 'synthetic-builder', {
    types: true, tests: passes, acceptance: true, inventory: true, consumerNode22: true, consumerNode24: true
  });
  const evals = make('evals', 'synthetic-evaluator', { regression: passes, adversarial: true });
  const review = make('review', 'synthetic-reviewer', {
    retest: passes, candidateInspected: true, findingsResolved: passes
  }, reviewSubject(checks, evals));
  return [checks, evals, review];
}
