import { executionOwner } from './execution-owners.mjs';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { isRuntimeConfigPath, parseRuntimeConfigs } from './runtime-binding-parser.mjs';

const packageRoot = path.resolve(new URL('..', import.meta.url).pathname);
const repoRoot = findRepoRoot(packageRoot);
const outputPath = path.join(packageRoot, 'data', 'create-something-runtime-binding-coverage.json');

const topologyId = 'substrate:create-something:topology:internal';
const atlasCanvasId = 'create-something-internal-operating-topology';

function findRepoRoot(start) {
  let current = start;
  while (current !== path.dirname(current)) {
    if (fs.existsSync(path.join(current, 'pnpm-workspace.yaml'))) return current;
    current = path.dirname(current);
  }
  throw new Error(`Could not find repo root from ${start}`);
}

function relative(filePath) {
  return path.relative(repoRoot, filePath).split(path.sep).join('/');
}

function slug(value) {
  return value
    .toLowerCase()
    .replace(/^@/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function stableId(kind, key) {
  return `substrate:create-something:${kind}:${slug(key)}`;
}

function atlasNodeId(nodeId) {
  return nodeId.replace(/^substrate:/, 'atlas:').replace(/:/g, '_');
}

function findPackagePath(filePath) {
  let current = path.dirname(filePath);
  while (current !== repoRoot && current !== path.dirname(current)) {
    if (fs.existsSync(path.join(current, 'package.json'))) return relative(current);
    current = path.dirname(current);
  }
  return relative(path.dirname(filePath));
}

function buildRuntimeRecord(filePath, parsed, generatedAt) {
  const configPath = relative(filePath);
  const packagePath = findPackagePath(filePath);
  const recordId = stableId(
    'worker',
    parsed.environment === undefined ? configPath : `${configPath}:env:${parsed.environment}`
  );
  const title = parsed.name ?? configPath;
  const bindingKinds =
    [...new Set(parsed.bindings.map((binding) => binding.kind))].join(', ') || 'no bindings';

  const sourceRecord = {
    id: recordId,
    source: 'CREATE SOMETHING Cloudflare runtime binding coverage',
    sourceType: 'worker',
    title,
    owner: 'CREATE SOMETHING',
    status: 'ready',
    bindingHealth: 'bound',
    atlasCanvasId,
    atlasNodeId: atlasNodeId(stableId('worker', configPath)),
    relationCount: parsed.bindings.length + parsed.routes.length + 1,
    receiptId: `receipt:${recordId}`,
    updatedAt: generatedAt,
    summary: `${configPath} is a Cloudflare configuration declaration with ${parsed.bindings.length} binding refs (${bindingKinds}).`
  };

  return {
    recordId,
    atlasNodeId: atlasNodeId(stableId('worker', configPath)),
    configPath,
    packagePath,
    executionOwner: executionOwner(configPath, parsed.name),
    configSha256: parsed.configSha256,
    ...(parsed.account ? { account: parsed.account } : {}),
    name: parsed.name,
    main: parsed.main,
    compatibilityDate: parsed.compatibilityDate,
    pagesBuildOutputDir: parsed.pagesBuildOutputDir,
    format: parsed.format,
    ...(parsed.environment === undefined ? {} : { environment: parsed.environment }),
    triggers: parsed.triggers,
    serviceDependencies: parsed.serviceDependencies,
    bindings: parsed.bindings,
    routes: parsed.routes,
    sourceRecord,
    receipt: {
      id: `receipt:${recordId}`,
      recordId,
      type: 'proof',
      summary: `${title} has first-class Substrate runtime binding coverage.`,
      evidence: `${configPath} was parsed into Cloudflare runtime binding coverage at ${generatedAt}.`,
      createdAt: generatedAt
    },
    reviewAction: {
      id: `action:runtime-binding-review:${recordId}`,
      recordId,
      state: 'wait',
      title: `Review Cloudflare runtime binding for ${title}`,
      owner: 'CREATE SOMETHING',
      policy: 'Runtime binding review before external writes',
      detail: `${configPath} is mapped as Substrate runtime state. Review trigger, queue, workflow, service and storage declarations against the intended account before any change.`
    }
  };
}

export function buildRuntimeCoverage(accounts = {}) {
  const generatedAt = new Date().toISOString();
  const configFiles = execFileSync(
    'git',
    ['ls-files', '-z', '--', '*wrangler*.toml', '*wrangler*.json', '*wrangler*.jsonc'],
    { cwd: repoRoot, encoding: 'utf8' }
  )
    .split('\0')
    .filter(isRuntimeConfigPath)
    .sort();
  const records = configFiles.flatMap((configPath) => {
    const filePath = path.join(repoRoot, configPath);
    const format = configPath.endsWith('.toml')
      ? 'toml'
      : configPath.endsWith('.jsonc')
        ? 'jsonc'
        : 'json';
    const source = fs.readFileSync(filePath, 'utf8');
    const configSha256 = createHash('sha256').update(source).digest('hex');
    return parseRuntimeConfigs(source, format, accounts).map((parsed) =>
      buildRuntimeRecord(filePath, { ...parsed, format, configSha256 }, generatedAt)
    );
  });
  return {
    id: 'substrate:create-something:runtime-binding-coverage:cloudflare',
    generatedAt,
    topologyId,
    atlasCanvasId,
    runtime: 'cloudflare',
    records
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const coverage = buildRuntimeCoverage();
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(`${outputPath}.tmp`, `${JSON.stringify(coverage, null, 2)}\n`);
  fs.renameSync(`${outputPath}.tmp`, outputPath);

  console.log(
    JSON.stringify(
      {
        coverageId: coverage.id,
        outputPath: relative(outputPath),
        runtime: coverage.runtime,
        records: coverage.records.length,
        bindingRefs: coverage.records.reduce((count, record) => count + record.bindings.length, 0),
        routeRefs: coverage.records.reduce((count, record) => count + record.routes.length, 0)
      },
      null,
      2
    )
  );
}
