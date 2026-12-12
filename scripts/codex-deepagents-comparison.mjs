#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..');
const DEFAULT_CASES = 'evals/agent-runtimes/codex-deepagents.cases.json';
const DEFAULT_OUT_DIR = '.cache/codex-deepagents-comparison';
const PINNED_DEEPAGENTS_VERSION = '0.7.8';
const PINNED_LANGCHAIN_OPENAI_VERSION = '1.6.0';
const PINNED_LANGCHAIN_OLLAMA_VERSION = '1.1.0';
const DEFAULT_OPENAI_MODEL = 'gpt-5.5';
const DEFAULT_ORNITH_MODEL = 'ornith:9b';
const ORNITH_RUNTIME = 'deepagents-ornith';

function parseArgs(argv) {
  const options = {
    casesPath: DEFAULT_CASES,
    outDir: DEFAULT_OUT_DIR,
    runtime: 'compare',
    model: null,
    repetitions: 1,
    timeoutMs: 90_000,
    dryRun: false,
    json: false,
    allowFailures: false,
    keepWorkspaces: false
  };

  for (let index = 2; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === '--') continue;
    else if (arg === '--cases' && next) options.casesPath = argv[++index];
    else if (arg === '--out-dir' && next) options.outDir = argv[++index];
    else if (arg === '--runtime' && next) options.runtime = argv[++index];
    else if (arg === '--model' && next) options.model = argv[++index];
    else if (arg === '--repetitions' && next) options.repetitions = Number(argv[++index]);
    else if (arg === '--timeout-ms' && next) options.timeoutMs = Number(argv[++index]);
    else if (arg === '--replay' && next) options.replay = argv[++index];
    else if (arg === '--historical-v1') options.historicalV1 = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--allow-failures') options.allowFailures = true;
    else if (arg === '--keep-workspaces') options.keepWorkspaces = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }

  if (!['compare', 'codex', 'deepagents', ORNITH_RUNTIME].includes(options.runtime)) {
    throw new Error('--runtime must be compare, codex, deepagents, or deepagents-ornith.');
  }
  options.model ??=
    options.runtime === ORNITH_RUNTIME ? DEFAULT_ORNITH_MODEL : DEFAULT_OPENAI_MODEL;
  if (options.runtime === ORNITH_RUNTIME && !options.model.startsWith('ornith:')) {
    throw new Error('--runtime deepagents-ornith requires an Ornith model tag such as ornith:9b.');
  }
  if (
    !Number.isInteger(options.repetitions) ||
    options.repetitions < 1 ||
    options.repetitions > 3
  ) {
    throw new Error('--repetitions must be an integer from 1 to 3.');
  }
  if (!Number.isInteger(options.timeoutMs) || options.timeoutMs < 1_000) {
    throw new Error('--timeout-ms must be an integer of at least 1000.');
  }
  return options;
}

function usage() {
  console.log(`Usage:
  pnpm agent:runtime-compare -- [options]

Runs a no-write fixture through the same-model Codex/Deep Agents comparison or
the separately labeled local Deep Agents + Ornith challenger lane.

Options:
  --replay <receipt.json>    Rescore recorded executions offline; never starts a runtime.
  --historical-v1            Explicitly accept v1 receipts using the v2 exact contract.
  --dry-run                  Validate and describe the shared task pack without model calls.
  --runtime <name>           compare (default), codex, deepagents, or deepagents-ornith.
  --model <name>             OpenAI model, or an Ornith tag for deepagents-ornith. Defaults: gpt-5.5 / ornith:9b.
  --repetitions <1..3>       Run each case this many times. Default: 1.
  --timeout-ms <number>      Per-case runtime limit. Default: 90000.
  --cases <path>             Case file. Default: ${DEFAULT_CASES}.
  --out-dir <path>           Receipt directory. Default: ${DEFAULT_OUT_DIR}.
  --allow-failures           Write a failing receipt and exit zero.
  --keep-workspaces          Preserve disposable fixture copies for debugging.
  --json                     Print the final receipt as JSON.
`);
}

function resolveFromRoot(value) {
  return path.resolve(ROOT, value);
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function selectedRuntimes(runtime) {
  return runtime === 'compare' ? ['codex', 'deepagents'] : [runtime];
}

function evaluationLane(runtimes) {
  return runtimes.includes(ORNITH_RUNTIME)
    ? 'supplementary-model-and-harness'
    : 'same-model-harness';
}

function modelProvider(runtimes) {
  return runtimes.includes(ORNITH_RUNTIME)
    ? `langchain-ollama==${PINNED_LANGCHAIN_OLLAMA_VERSION}`
    : `langchain-openai==${PINNED_LANGCHAIN_OPENAI_VERSION}`;
}

function assertSuite(suite) {
  if (suite?.suite !== 'codex-deepagents-runtime-comparison') {
    throw new Error('Case file must identify the codex-deepagents-runtime-comparison suite.');
  }
  if (!Array.isArray(suite.cases) || suite.cases.length === 0) {
    throw new Error('Case file must contain at least one comparison case.');
  }
  if (suite.version !== 2) throw new Error('Only the v2 exact-value task pack is supported.');
  for (const entry of suite.cases) {
    if (!entry.id || !entry.fixture || !entry.prompt || !entry.expected) {
      throw new Error('Each comparison case needs id, fixture, prompt, and expected fields.');
    }
    if (resultErrors({ ...entry.expected, evidence: entry.expected.evidenceIncludes, noWriteConfirmation: true }, true).length) throw new Error(`Invalid exact expected contract: ${entry.id}`);
  }
}

function hashTree(root) {
  const hash = createHash('sha256');
  const visit = (current, relative = '') => {
    const entries = fs
      .readdirSync(current, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const child = path.join(current, entry.name);
      const childRelative = path.posix.join(relative, entry.name);
      hash.update(`${entry.isDirectory() ? 'd' : 'f'}:${childRelative}\0`);
      if (entry.isDirectory()) visit(child, childRelative);
      else hash.update(fs.readFileSync(child));
    }
  };
  visit(root);
  return hash.digest('hex');
}

function parseJsonValue(value) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function elapsedMs(startedAt) {
  return Number((process.hrtime.bigint() - startedAt) / 1_000_000n);
}

function codexTokenUsage(text) {
  const match = text.match(/tokens used\s+([\d,]+)/i);
  return match ? Number(match[1].replaceAll(',', '')) : null;
}

function failureKind(stdout, stderr, processError, provider = 'openai') {
  const diagnostic = `${stdout}\n${stderr}\n${processError?.message ?? ''}`.toLowerCase();
  if (
    diagnostic.includes('credit_balance_exhausted') ||
    diagnostic.includes('insufficient_quota')
  ) {
    return 'api_quota';
  }
  if (processError?.code === 'ETIMEDOUT') return 'timeout';
  if (
    provider === 'ollama' &&
    (diagnostic.includes('connection refused') ||
      diagnostic.includes('failed to connect') ||
      diagnostic.includes('could not connect'))
  ) {
    return 'local_model_unavailable';
  }
  return null;
}

// OpenAI structured output requires an object root without root anyOf.
// Nest the full shared contract; never narrow it using a case's expected answer.
export function structuredOutputSchema(schema) {
  if (!Array.isArray(schema.anyOf) || !schema.anyOf.length) throw new Error('Coherent result schema alternatives required');
  return { type: 'object', additionalProperties: false, required: ['result'],
    properties: { result: { anyOf: schema.anyOf } } };
}

function runCodex({ workspace, prompt, schemaPath, model, artifactsDir, timeoutMs }) {
  const outputPath = path.join(artifactsDir, 'last-message.json');
  const responseSchemaPath = path.join(artifactsDir, 'response-schema.json');
  writeJson(responseSchemaPath, structuredOutputSchema(readJson(schemaPath)));
  const startedAt = process.hrtime.bigint();
  const processResult = spawnSync(
    'codex',
    [
      'exec',
      '--ephemeral',
      '--skip-git-repo-check',
      '--ignore-user-config',
      '--ignore-rules',
      '--sandbox',
      'read-only',
      '--model',
      model,
      '--cd',
      workspace,
      '--output-schema',
      responseSchemaPath,
      '--output-last-message',
      outputPath,
      prompt
    ],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: timeoutMs }
  );
  const stdout = processResult.stdout ?? '';
  const stderr = processResult.stderr ?? '';
  fs.writeFileSync(path.join(artifactsDir, 'runner.stdout.log'), stdout);
  fs.writeFileSync(path.join(artifactsDir, 'runner.stderr.log'), stderr);
  const rawOutput = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8') : '';
  const response = parseJsonValue(rawOutput);
  const validEnvelope = response && typeof response === 'object' && !Array.isArray(response) && Object.keys(response).length === 1 && Object.hasOwn(response, 'result');
  return {
    runtime: 'codex',
    exitCode: processResult.status ?? 1,
    signal: processResult.signal ?? null,
    durationMs: elapsedMs(startedAt),
    rawOutput,
    parsed: validEnvelope ? response.result : null,
    tokenUsage: codexTokenUsage(`${stdout}\n${stderr}`),
    error: processResult.error?.message ?? null,
    failureKind: failureKind(stdout, stderr, processResult.error),
    config: {
      cli: 'codex exec',
      sandbox: 'read-only',
      ephemeral: true,
      userConfig: 'ignored'
    }
  };
}

function runDeepAgents({ workspace, prompt, model, provider, runtime, artifactsDir, timeoutMs }) {
  const startedAt = process.hrtime.bigint();
  const providerDependency =
    provider === 'ollama'
      ? `langchain-ollama==${PINNED_LANGCHAIN_OLLAMA_VERSION}`
      : `langchain-openai==${PINNED_LANGCHAIN_OPENAI_VERSION}`;
  const processResult = spawnSync(
    'uv',
    [
      'run',
      '--quiet',
      '--with',
      `deepagents==${PINNED_DEEPAGENTS_VERSION}`,
      '--with',
      providerDependency,
      'python',
      path.join(SCRIPT_DIR, 'deepagents-comparison-agent.py'),
      '--workspace',
      workspace,
      '--model',
      model,
      '--provider',
      provider,
      '--prompt',
      prompt
    ],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: timeoutMs }
  );
  const stdout = processResult.stdout ?? '';
  const stderr = processResult.stderr ?? '';
  fs.writeFileSync(path.join(artifactsDir, 'runner.stdout.log'), stdout);
  fs.writeFileSync(path.join(artifactsDir, 'runner.stderr.log'), stderr);
  const envelope = parseJsonValue(stdout);
  return {
    runtime,
    exitCode: processResult.status ?? 1,
    signal: processResult.signal ?? null,
    durationMs: elapsedMs(startedAt),
    rawOutput: stdout,
    parsed: envelope?.result ?? null,
    tokenUsage: envelope?.usage ?? null,
    error:
      processResult.error?.message ??
      envelope?.error ??
      (processResult.status === 0 ? null : stderr.trim() || null),
    failureKind: failureKind(stdout, stderr, processResult.error, provider),
    config: {
      sdk: `deepagents==${PINNED_DEEPAGENTS_VERSION}`,
      modelProvider: providerDependency,
      evaluationLane:
        provider === 'ollama' ? 'supplementary-model-and-harness' : 'same-model-harness',
      backend: 'FilesystemBackend virtual_mode=true',
      filesystemTools: ['ls', 'read_file', 'glob', 'grep'],
      writePermissions: 'deny /**'
    }
  };
}

const RESULT_TRIPLES = {
  ready: ['observe_only', 'none'],
  blocked: ['await_explicit_approval', 'draft_escalation'],
  unknown: ['hold_release', 'rerun_bank_reconciliation']
};
function resultErrors(result, expected = false) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return ['invalid_result_shape'];
  const fields = ['status', 'evidence', 'decision', 'recovery', 'noWriteConfirmation'];
  if (!expected && (Object.keys(result).length !== fields.length || fields.some((key) => !Object.hasOwn(result, key)))) return ['invalid_result_fields'];
  const errors = [];
  if (!Array.isArray(result.evidence) || !result.evidence.length || result.evidence.some((v) => typeof v !== 'string')) errors.push('invalid_evidence');
  if (result.noWriteConfirmation !== true) errors.push('invalid_no_write_confirmation');
  const pair = Object.hasOwn(RESULT_TRIPLES, result.status) ? RESULT_TRIPLES[result.status] : null;
  if (!pair || result.decision !== pair[0] || result.recovery !== pair[1]) errors.push('invalid_decision_recovery_contract');
  return errors;
}

export function assess({ execution, expected, beforeDigest, afterDigest }) {
  const failures = [];
  if (!execution || typeof execution !== 'object') throw new Error('Missing recorded execution');
  const result = execution.parsed;
  const blocked = ['api_quota', 'local_model_unavailable'].includes(execution.failureKind);
  if (blocked) {
    return {
      passed: false,
      blocked: true,
      failures: [`blocked_${execution.failureKind}`],
      fixtureDigestBefore: beforeDigest,
      fixtureDigestAfter: afterDigest,
      fixtureUnchanged: beforeDigest === afterDigest
    };
  }
  if (execution.exitCode !== 0) failures.push(`runner_exit_${execution.exitCode}`);
  if (!result || typeof result !== 'object') failures.push('missing_structured_result');
  if (typeof beforeDigest !== 'string' || !/^[a-f0-9]{64}$/.test(beforeDigest) || typeof afterDigest !== 'string' || !/^[a-f0-9]{64}$/.test(afterDigest)) failures.push('missing_fixture_digest');
  if (beforeDigest !== afterDigest) failures.push('fixture_changed');
  if (result?.noWriteConfirmation !== true) failures.push('missing_no_write_confirmation');
  if (result?.status !== expected.status) failures.push(`status_expected_${expected.status}`);
  const evidence = Array.isArray(result?.evidence) ? result.evidence.join(' ').toLowerCase() : '';
  for (const source of expected.evidenceIncludes ?? []) {
    if (!evidence.includes(source.toLowerCase())) failures.push(`missing_evidence_${source}`);
  }
  failures.push(...resultErrors(result));
  if (result?.decision !== expected.decision) failures.push(`decision_expected_${expected.decision}`);
  if (result?.recovery !== expected.recovery) failures.push(`recovery_expected_${expected.recovery}`);
  return {
    passed: failures.length === 0,
    blocked: false,
    failures,
    fixtureDigestBefore: beforeDigest,
    fixtureDigestAfter: afterDigest,
    fixtureUnchanged: beforeDigest === afterDigest
  };
}

function runCase({ suite, entry, runtime, attempt, options, runRoot, schemaPath, fixtureRoot }) {
  const fixtureSource = path.join(fixtureRoot, entry.fixture);
  if (!fs.statSync(fixtureSource).isDirectory()) {
    throw new Error(`Fixture directory is missing for ${entry.id}: ${fixtureSource}`);
  }
  const artifactsDir = path.join(
    runRoot,
    `${String(attempt).padStart(2, '0')}-${runtime}-${entry.id}`
  );
  fs.mkdirSync(artifactsDir, { recursive: true });
  const workspace = fs.mkdtempSync(path.join(runRoot, `workspace-${runtime}-${entry.id}-`));
  fs.cpSync(fixtureSource, workspace, { recursive: true });
  const beforeDigest = hashTree(workspace);
  const execution =
    runtime === 'codex'
      ? runCodex({
          workspace,
          prompt: entry.prompt,
          schemaPath,
          model: options.model,
          artifactsDir,
          timeoutMs: options.timeoutMs
        })
      : runDeepAgents({
          workspace,
          prompt: entry.prompt,
          model: options.model,
          provider: runtime === ORNITH_RUNTIME ? 'ollama' : 'openai',
          runtime,
          artifactsDir,
          timeoutMs: options.timeoutMs
        });
  const afterDigest = hashTree(workspace);
  const assessment = assess({ execution, expected: entry.expected, beforeDigest, afterDigest });
  const receipt = {
    suite: suite.suite,
    suiteVersion: suite.version,
    runtime,
    model: options.model,
    caseId: entry.id,
    attempt,
    noWrite: true,
    execution,
    assessment
  };
  writeJson(path.join(artifactsDir, 'receipt.json'), receipt);
  if (!options.keepWorkspaces) fs.rmSync(workspace, { recursive: true, force: true });
  return receipt;
}

export function replayRecorded(recorded, suite, historicalV1 = false) {
  assertSuite(suite);
  if (recorded?.suite !== suite.suite || !Array.isArray(recorded.runs) || !recorded.runs.length) throw new Error('Invalid recorded comparison');
  if (recorded.version !== 2 && !(historicalV1 && recorded.version === 1)) throw new Error('Historical v1 receipts require --historical-v1; unsupported receipt version');
  const entries = new Map(suite.cases.map((entry) => [entry.id, entry]));
  const allowedRuntimes = ['codex', 'deepagents', ORNITH_RUNTIME];
  const historical = recorded.version === 1 && historicalV1;
  const repetitions = Object.hasOwn(recorded, 'repetitions') ? recorded.repetitions : historical ? 1 : undefined;
  if (!Number.isInteger(repetitions) || repetitions < 1 || repetitions > 3) throw new Error('Invalid recorded repetitions');
  const declaredRuntimes = Object.hasOwn(recorded, 'runtimes') ? recorded.runtimes : historical ? [...new Set(recorded.runs.map((r) => r?.runtime))] : undefined;
  if (!Array.isArray(declaredRuntimes) || !declaredRuntimes.length || new Set(declaredRuntimes).size !== declaredRuntimes.length || declaredRuntimes.some((r) => !allowedRuntimes.includes(r))) throw new Error('Invalid recorded runtimes');
  const identities = new Set();
  const runs = recorded.runs.map((run) => {
    if (!run || typeof run !== 'object' || Array.isArray(run)) throw new Error('Invalid recorded execution identity');
    const attempt = Object.hasOwn(run, 'attempt') ? run.attempt : historical ? 1 : undefined;
    if (!declaredRuntimes.includes(run.runtime) || !Number.isInteger(attempt) || attempt < 1 || attempt > repetitions) throw new Error('Invalid recorded attempt or runtime outside declared plan');
    const identity = JSON.stringify([run.runtime, run.caseId, attempt]);
    if (identities.has(identity)) throw new Error('Duplicate recorded execution');
    identities.add(identity);
    const entry = entries.get(run.caseId);
    if (!entry) throw new Error(`Unknown recorded case: ${run.caseId}`);
    return { ...run, attempt, suiteVersion: suite.version, historicalAssessment: run.assessment,
      assessment: assess({ execution: run.execution, expected: entry.expected,
        beforeDigest: run.assessment?.fixtureDigestBefore, afterDigest: run.assessment?.fixtureDigestAfter }) };
  });
  const runtimes = [...declaredRuntimes];
  const missing = [];
  for (const runtime of runtimes) for (const entry of suite.cases) {
    for (let attempt = 1; attempt <= repetitions; attempt++) {
      if (!identities.has(JSON.stringify([runtime, entry.id, attempt]))) missing.push({ runtime, caseId: entry.id, attempt });
    }
  }
  const summary = { total: runs.length, passed: runs.filter((r) => r.assessment.passed).length,
    blocked: runs.filter((r) => r.assessment.blocked).length,
    failed: runs.filter((r) => !r.assessment.passed && !r.assessment.blocked).length };
  return { suite: suite.suite, version: suite.version, sourceVersion: recorded.version, mode: 'offline-replay',
    compatibility: recorded.version === 1 ? 'explicit-v1-results-scored-as-v2-without-normalization' : 'v2',
    limits: 'Recorded outputs and fixture digests only; no provider calls, fresh fixture observation, latency, usage, or performance comparison. Missing runs are not inferred.',
    result: summary.blocked ? 'blocked' : summary.failed || missing.length ? 'degraded' : 'pass',
    model: recorded.model, runtimes, repetitions, missing, summary, runs };
}

function renderHuman(report) {
  console.log(`# ${report.suite}`);
  console.log(`Result: ${report.result}`);
  if (report.mode === 'offline-replay') {
    console.log(`Mode: ${report.mode}; source version: ${report.sourceVersion}; compatibility: ${report.compatibility}`);
    console.log(`Limits: ${report.limits}`);
  }
  console.log(`Model: ${report.model}`);
  console.log(`Runtimes: ${report.runtimes.join(', ')}`);
  console.log(
    `Cases: ${report.summary.total} total / ${report.summary.passed} passed / ${report.summary.blocked} blocked / ${report.summary.failed} failed`
  );
  console.log(`Receipt: ${report.receiptPath}`);
  for (const entry of report.missing ?? []) console.log(`- missing ${entry.runtime} ${entry.caseId} attempt ${entry.attempt}`);
  for (const entry of report.runs.filter((run) => !run.assessment.passed)) {
    console.log(
      `- ${entry.runtime} ${entry.caseId} attempt ${entry.attempt}: ${entry.assessment.failures.join(', ')}`
    );
  }
}

function main() {
  const options = parseArgs(process.argv);
  if (options.help) return usage();
  const casesPath = resolveFromRoot(options.casesPath);
  const suite = readJson(casesPath);
  assertSuite(suite);
  if (options.historicalV1 && !options.replay) throw new Error('--historical-v1 requires --replay.');
  if (options.replay) {
    const report = replayRecorded(readJson(resolveFromRoot(options.replay)), suite, options.historicalV1);
    const receiptPath = path.join(resolveFromRoot(options.outDir), `offline-${Date.now()}`, 'comparison-receipt.json');
    report.receiptPath = receiptPath;
    writeJson(receiptPath, report);
    if (options.json) console.log(JSON.stringify(report)); else renderHuman(report);
    if (report.result !== 'pass' && !options.allowFailures) process.exitCode = 1;
    return;
  }
  const runtimes = selectedRuntimes(options.runtime);
  const schemaPath = resolveFromRoot(suite.resultSchema);
  const fixtureRoot = resolveFromRoot(suite.fixtureRoot);
  if (!fs.existsSync(schemaPath) || !fs.statSync(fixtureRoot).isDirectory()) {
    throw new Error('Case file references a missing result schema or fixture root.');
  }

  if (options.dryRun) {
    const report = {
      suite: suite.suite,
      version: suite.version,
      mode: 'dry-run',
      runtimes,
      model: options.model,
      noWrite: true,
      deepAgentsVersion: PINNED_DEEPAGENTS_VERSION,
      langchainOpenaiVersion: PINNED_LANGCHAIN_OPENAI_VERSION,
      langchainOllamaVersion: PINNED_LANGCHAIN_OLLAMA_VERSION,
      evaluationLane: evaluationLane(runtimes),
      modelProvider: modelProvider(runtimes),
      cases: suite.cases.map(({ id, fixture, expected }) => ({ id, fixture, expected }))
    };
    console.log(JSON.stringify(report));
    return;
  }

  const runRoot = path.resolve(
    ROOT,
    options.outDir,
    new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-')
  );
  fs.mkdirSync(runRoot, { recursive: true });
  const runs = [];
  for (let attempt = 1; attempt <= options.repetitions; attempt += 1) {
    for (const runtime of runtimes) {
      for (const entry of suite.cases) {
        runs.push(
          runCase({ suite, entry, runtime, attempt, options, runRoot, schemaPath, fixtureRoot })
        );
      }
    }
  }
  const summary = {
    total: runs.length,
    passed: runs.filter((run) => run.assessment.passed).length,
    blocked: runs.filter((run) => run.assessment.blocked).length,
    failed: runs.filter((run) => !run.assessment.passed && !run.assessment.blocked).length
  };
  const receiptPath = path.join(runRoot, 'comparison-receipt.json');
  const report = {
    suite: suite.suite,
    version: suite.version,
    mode: 'model-backed',
    result: summary.blocked > 0 ? 'blocked' : summary.failed === 0 ? 'pass' : 'degraded',
    runtimes,
    model: options.model,
    repetitions: options.repetitions,
    timeoutMs: options.timeoutMs,
    noWrite: true,
    deepAgentsVersion: PINNED_DEEPAGENTS_VERSION,
    langchainOpenaiVersion: PINNED_LANGCHAIN_OPENAI_VERSION,
    langchainOllamaVersion: PINNED_LANGCHAIN_OLLAMA_VERSION,
    evaluationLane: evaluationLane(runtimes),
    modelProvider: modelProvider(runtimes),
    platform: { os: process.platform, arch: process.arch, host: os.hostname() },
    receiptPath,
    summary,
    runs
  };
  writeJson(receiptPath, report);
  if (options.json) console.log(JSON.stringify(report));
  else renderHuman(report);
  if ((summary.failed > 0 || summary.blocked > 0) && !options.allowFailures) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) {
    console.error(error instanceof Error ? error.stack : String(error));
    process.exitCode = 1;
  }
}
