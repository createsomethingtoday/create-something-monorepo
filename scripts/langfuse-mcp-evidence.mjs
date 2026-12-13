import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { expectedManifest } from './langfuse-mcp-manifest.mjs';

export function classifyCases(cases) {
  let prerequisiteUnavailable = 0;
  let actualFailures = 0;
  for (const row of cases) {
    const scores = Array.isArray(row.scores) ? row.scores : [];
    const unavailable = scores.some((score) => score.name === 'configured_for_live_run' && score.score === 0 && typeof score.metadata?.reason === 'string' && score.metadata.reason.length > 0);
    const otherFailure = scores.some((score) => score.name !== 'configured_for_live_run' && score.score !== null && Number(score.score) < 1);
    if (unavailable) prerequisiteUnavailable++;
    if (row.ok === false && (!unavailable || otherFailure || row.error)) actualFailures++;
  }
  return { prerequisiteUnavailable, actualFailures };
}

// Counts of skipped scores in the shared harness are not skipped case counts.
export function validateEvidence(evidence, { live = false, target = 'evals/langfuse/mcp', binding } = {}) {
  const fail = (message) => { throw new Error(`Invalid MCP evidence: ${message}`); };
  const integer = (value) => Number.isSafeInteger(value) && value >= 0;
  const sameSet = (actual, expected) => actual.length === expected.length
    && new Set(actual).size === actual.length && actual.every((value) => expected.includes(value));
  const plan = expectedManifest(target, { live });
  if (!evidence || evidence.version !== 1 || evidence.mode !== (live ? 'live' : 'offline')) fail('version/mode');
  if (!Array.isArray(evidence.files) || !plan.selected.length
    || !sameSet(evidence.files, plan.selected.map((entry) => entry.file))) fail('required file manifest');
  if (!Array.isArray(evidence.suites) || evidence.suites.length !== plan.selected.length) fail('missing suites');
  if (!Array.isArray(evidence.excluded) || !Array.isArray(evidence.cases)) fail('missing coverage');
  if (live && evidence.excluded.length) fail('partial live coverage');
  if (!sameSet(evidence.excluded.map((row) => row?.file), plan.excluded.map((entry) => entry.file))) fail('required excluded manifest');
  if (evidence.excluded.some((row) => row.status !== 'live_disabled'
    || typeof row.reason !== 'string' || !row.reason.trim())) fail('excluded coverage');
  if (!sameSet(evidence.suites.map((suite) => suite?.experimentName), plan.selected.map((entry) => entry.experimentName))) fail('file/suite binding');

  let total = 0;
  for (const suite of evidence.suites) {
    const contract = plan.selected.find((entry) => entry.experimentName === suite.experimentName);
    if (![suite.total, suite.failed, suite.skipped].every(integer)
      || suite.total !== contract.total || suite.failed > suite.total) fail('suite counts');
    const cases = evidence.cases.filter((row) => row?.eval === suite.experimentName);
    if (cases.length !== suite.total || new Set(cases.map((row) => row.case)).size !== suite.total
      || cases.some((row) => !integer(row.case) || row.case < 1 || row.case > suite.total || typeof row.ok !== 'boolean')) fail('case coverage');
    if (cases.filter((row) => !row.ok).length !== suite.failed) fail('failure counts disagree');
    if (suite.failed !== 0) fail('actual evaluator failure');
    for (const row of cases) {
      if (Object.hasOwn(row, 'error')) fail('case error contradicts success');
      if (!Array.isArray(row.scores) || !sameSet(row.scores.map((score) => score?.name), contract.scores)) fail('score names/schema');
      if (row.scores.some((score) => !(typeof score.score === 'boolean'
        || (typeof score.score === 'number' && Number.isFinite(score.score))) || Number(score.score) < contract.thresholds[score.name])) fail('missing or failed scores');
    }
    if (suite.skipped !== 0) fail('skipped scores');
    if (suite.emittedToLangfuse !== live) fail('emission');
    if (live) {
      if (!binding?.host || !binding?.projectId || !binding?.projectName) fail('expected project binding required');
      const proofs = evidence.deliveryProofs?.filter(proof => proof.eval === suite.experimentName);
      if (!Array.isArray(proofs) || proofs.length !== cases.length) fail('delivery proof coverage');
      for (const row of cases) {
        const matches = proofs.filter(proof => proof.case === row.case);
        if (matches.length !== 1) fail('delivery case binding');
        const proof = matches[0];
        if (proof.host !== binding.host || proof.projectId !== binding.projectId || proof.projectName !== binding.projectName
          || !/^[a-f0-9]{32}$/.test(proof.traceId) || !/^[a-f0-9]{16}$/.test(proof.observationId)
          || !proof.sessionId || proof.name !== suite.projectName + ':' + suite.experimentName) fail('delivery identity');
        if (!Array.isArray(proof.scores) || !sameSet(proof.scores.map(score => score.name), contract.scores)
          || new Set(proof.scores.map(score => score.id)).size !== contract.scores.length) fail('delivery score coverage');
        for (const score of proof.scores) {
          const expected = row.scores.find(item => item.name === score.name);
          if (score.traceId !== proof.traceId || !/^[a-f0-9-]{36}$/.test(score.id)
            || score.value !== Number(expected.score)
            || score.dataType !== (typeof expected.score === 'boolean' ? 'BOOLEAN' : 'NUMERIC')) fail('delivery score subject/value');
        }
      }
    }
    total += suite.total;
  }
  if (evidence.cases.length !== total) fail('foreign cases');
  if (live && (evidence.deliveryProofs?.length !== total
    || new Set(evidence.deliveryProofs.map(proof => proof.traceId)).size !== total
    || new Set(evidence.deliveryProofs.flatMap(proof => proof.scores.map(score => score.id))).size !== evidence.deliveryProofs.reduce((n, proof) => n + proof.scores.length, 0))) fail('foreign or reused delivery proofs');
  const coverage = classifyCases(evidence.cases);
  if (!evidence.coverage || !integer(evidence.coverage.prerequisiteUnavailable)
    || !integer(evidence.coverage.actualFailures)
    || evidence.coverage.prerequisiteUnavailable !== coverage.prerequisiteUnavailable
    || evidence.coverage.actualFailures !== coverage.actualFailures) fail('coverage counts disagree');
  return { mode: evidence.mode, suites: evidence.suites.length, cases: total,
    excluded: evidence.excluded.length, liveVerified: live };
}

if (process.argv[1]?.endsWith('/langfuse-mcp-evidence.mjs') && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(3);
    const targetIndex = args.indexOf('--target');
    const target = targetIndex === -1 ? undefined : args[targetIndex + 1];
    if (targetIndex !== -1 && (!target || target.startsWith('--'))) {
      throw new Error('--target requires a value');
    }
    console.log(JSON.stringify({ validated: validateEvidence(JSON.parse(readFileSync(process.argv[2], 'utf8')), {
      live: args.includes('--live'), target, binding: { host: process.env.LANGFUSE_BASE_URL, projectId: process.env.LANGFUSE_PROJECT_ID, projectName: process.env.LANGFUSE_PROJECT_NAME },
    }) }));
  } catch (error) {
    console.error(error.message === '--target requires a value' ? error.message : error.message?.startsWith('Unknown MCP manifest target:') ? 'Unknown MCP manifest target' : 'MCP evidence validation failed');
    process.exitCode = 1;
  }
}
