import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import { buildRuntimeCoverage } from './generate-runtime-binding-coverage.mjs';
import { executionOwner } from './execution-owners.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

export function actionSchedules(configPath, text) {
  const doc = parse(text);
  return (doc?.on?.schedule ?? []).map(({ cron, timezone }) => ({
    kind: 'github-cron',
    script: doc.name ?? configPath,
    resource: cron,
    timezone: timezone ?? 'UTC',
    configPath,
    configSha256: createHash('sha256').update(text).digest('hex'),
    executionOwner: executionOwner(configPath, doc.name)
  }));
}

export function declarations(records) {
  return records.flatMap((r) => {
    const base = {
      account: r.account ?? null,
      configPath: r.configPath,
      environment: r.environment ?? null,
      configSha256: r.configSha256,
      script: r.name ?? null,
      executionOwner: r.executionOwner
    };
    const rows = [];
    function add(kind, resource, extras = {}) {
      rows.push({ ...base, kind, resource, ...extras });
    }
    add('worker', base.script);
    for (const rule of r.triggers) add('cron', rule.schedule);
    for (const b of r.bindings) {
      if (b.kind === 'queue') {
        add('queue-' + b.role, b.target);
        if (b.deadLetterQueue) add('dead-letter', b.deadLetterQueue, { sourceQueue: b.target });
      } else if (b.kind === 'workflow')
        add('workflow', b.target, { script: b.scriptName ?? base.script });
      else if (['durable_object', 'service'].includes(b.kind))
        add(b.kind, b.target, {
          binding: b.name,
          targetScript: b.scriptName ?? null,
          targetEnvironment: b.environment,
          entrypoint: b.entrypoint
        });
    }
    return rows;
  });
}

// The caller supplies read-only metadata. Never copy raw settings into the report.
export function readSnapshot(input) {
  const { observedAt, accounts, rows } = input;
  const validString = (x) => typeof x === 'string' && x.trim().length > 0;
  if (
    !validString(observedAt) ||
    !Number.isFinite(Date.parse(observedAt)) ||
    !Array.isArray(rows) ||
    !accounts ||
    Array.isArray(accounts) ||
    !Object.keys(accounts).length ||
    new Set(Object.values(accounts)).size !== Object.keys(accounts).length ||
    Object.entries(accounts).some(
      ([label, id]) =>
        !/^[A-Za-z][A-Za-z0-9_-]{0,23}$/.test(label) ||
        label === 'unmapped' ||
        typeof id !== 'string' ||
        !/^[a-f0-9]{32}$/i.test(id)
    )
  )
    throw new Error('Invalid inventory snapshot header');
  const kinds = new Set([
    'worker',
    'workflow',
    'queue-consumer',
    'queue-producer',
    'dead-letter',
    'cron',
    'durable_object',
    'service'
  ]);
  return {
    observedAt,
    accounts,
    rows: rows.map(
      ({
        account,
        kind,
        script,
        resource,
        binding,
        targetScript,
        targetEnvironment,
        entrypoint,
        sourceQueue
      }) => {
        if (
          !Object.hasOwn(accounts, account) ||
          !kinds.has(kind) ||
          !validString(script) ||
          !validString(resource) ||
          (['durable_object', 'service'].includes(kind) && !validString(binding)) ||
          (kind === 'dead-letter' && !validString(sourceQueue)) ||
          [binding, targetScript, targetEnvironment, entrypoint, sourceQueue].some(
            (x) => x != null && !validString(x)
          )
        )
          throw new Error('Invalid execution inventory row');
        return {
          account,
          kind,
          script,
          resource,
          binding,
          targetScript,
          targetEnvironment,
          entrypoint,
          sourceQueue
        };
      }
    )
  };
}

// Resolve both directions. Multiple plausible sources or accounts must stay visible.
export function reconcile(source, observed) {
  const key = (r) =>
    JSON.stringify([
      r.kind,
      r.script,
      r.resource,
      r.binding,
      r.targetScript ?? null,
      r.targetEnvironment,
      r.entrypoint,
      r.sourceQueue
    ]);
  const compatible = (s, o) =>
    s.script && s.resource && key(s) === key(o) && (!s.account || s.account === o.account);
  const matches = observed.map((o) => source.filter((s) => compatible(s, o)));
  const uses = new Map();
  for (const candidates of matches) for (const s of candidates) uses.set(s, (uses.get(s) ?? 0) + 1);
  const rows = observed.map((o, i) => {
    const candidates = matches[i];
    const match = !candidates.length
      ? 'observed-only'
      : candidates.length > 1 || uses.get(candidates[0]) > 1
        ? 'ambiguous'
        : candidates[0].account
          ? 'matched'
          : 'account-unverified';
    return { ...o, match, candidates };
  });
  for (const s of source)
    if (!uses.has(s)) rows.push({ ...s, match: 'declared-only', candidates: [s] });
  return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({ options: { snapshot: { type: 'string' } } });
  const snapshot = values.snapshot
    ? readSnapshot(JSON.parse(readFileSync(values.snapshot, 'utf8')))
    : null;
  const { records, generatedAt } = buildRuntimeCoverage(snapshot?.accounts);
  const source = declarations(records);
  const actions = git('ls-files', '-z', '--', '.github/workflows/*.yml', '.github/workflows/*.yaml')
    .split('\0')
    .filter(Boolean)
    .flatMap((p) => actionSchedules(p, readFileSync(resolve(root, p), 'utf8')));
  const report = {
    generatedAt,
    checkout: git('rev-parse', 'HEAD'),
    observedAt: snapshot?.observedAt ?? null,
    configs: new Set(records.map((r) => r.configPath)).size,
    scopes: records.length,
    actions,
    cloudflare: snapshot ? reconcile(source, snapshot.rows) : source
  };
  console.log(JSON.stringify(report, null, 2));
}
