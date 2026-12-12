import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function classifyCases(cases) {
  let prerequisiteUnavailable = 0;
  let actualFailures = 0;
  for (const row of cases) {
    const scores = Array.isArray(row.scores) ? row.scores : [];
    const unavailable = scores.some((score) => score.name === 'configured_for_live_run' && score.score === 0 && typeof score.metadata?.reason === 'string' && score.metadata.reason.length > 0);
    const otherFailure = scores.some((score) => score.name !== 'configured_for_live_run' && score.score !== null && Number(score.score) <= 0);
    if (unavailable) prerequisiteUnavailable++;
    if (row.ok === false && (!unavailable || otherFailure || row.error)) actualFailures++;
  }
  return { prerequisiteUnavailable, actualFailures };
}

// Counts of skipped scores in the shared harness are not counts of skipped cases.
export function validateEvidence(evidence, { live = false } = {}) {
  const fail = (message) => { throw new Error(`Invalid MCP evidence: ${message}`); };
  const integer = (value) => Number.isSafeInteger(value) && value >= 0;
  if (!evidence || evidence.version !== 1 || !['offline', 'live'].includes(evidence.mode)) fail('version/mode');
  if (live !== (evidence.mode === 'live')) fail('requested mode differs');
  if (!Array.isArray(evidence.files) || evidence.files.length === 0 || new Set(evidence.files).size !== evidence.files.length || evidence.files.some((f) => typeof f !== 'string' || !f.endsWith('.eval.ts'))) fail('files');
  if (!Array.isArray(evidence.suites) || evidence.suites.length !== evidence.files.length) fail('missing suites');
  if (!Array.isArray(evidence.excluded) || !Array.isArray(evidence.cases)) fail('missing coverage');
  const names = new Set();
  let total = 0;
  for (const suite of evidence.suites) {
    if (typeof suite.experimentName !== 'string' || !suite.experimentName || names.has(suite.experimentName)) fail('duplicate/unnamed suite');
    names.add(suite.experimentName);
    if (![suite.total, suite.failed, suite.skipped].every(integer) || suite.total === 0 || suite.failed > suite.total) fail('suite counts');
    const cases = evidence.cases.filter((row) => row.eval === suite.experimentName);
    if (cases.length !== suite.total || new Set(cases.map((row) => row.case)).size !== suite.total || cases.some((row) => !integer(row.case) || row.case < 1 || row.case > suite.total || typeof row.ok !== 'boolean')) fail('case coverage');
    if (cases.filter((row) => !row.ok).length !== suite.failed) fail('failure counts disagree');
    if (suite.failed !== 0) fail('actual evaluator failure');
    if (suite.skipped !== 0 || cases.some((row) => !Array.isArray(row.scores) || row.scores.length === 0 || row.scores.some((s) => !s || !(typeof s.score === 'boolean' || (typeof s.score === 'number' && Number.isFinite(s.score))) || Number(s.score) <= 0))) fail('missing or failed scores');
    if (typeof suite.emittedToLangfuse !== 'boolean' || suite.emittedToLangfuse !== live) fail('emission');
    total += suite.total;
  }
  if (evidence.cases.length !== total) fail('foreign cases');
  if (evidence.excluded.some((row) => !row || typeof row.file !== 'string' || !['live_disabled', 'prerequisite_unavailable'].includes(row.status) || typeof row.reason !== 'string' || !row.reason)) fail('excluded coverage');
  return { mode: evidence.mode, suites: evidence.suites.length, cases: total, excluded: evidence.excluded.length, liveVerified: live };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify({ validated: validateEvidence(JSON.parse(readFileSync(process.argv[2], 'utf8')), { live: process.argv[3] === '--live' }) }));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
