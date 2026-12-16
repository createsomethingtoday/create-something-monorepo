// PR validation only. No signing, publication or release authorization.
import { openSync, closeSync, constants, fstatSync, readSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { assessCompilerInventory } from './compiler-inventory.mjs';

function read(path, maximum) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || !info.size || info.size > maximum) throw Error();
    const bytes = Buffer.alloc(info.size);
    if (readSync(fd, bytes, 0, info.size, 0) !== info.size || fstatSync(fd).size !== info.size) throw Error();
    return bytes;
  } finally { closeSync(fd); }
}
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const result = { readiness: 'hold', authorization: { releaseAllowed: false }, actions: [],
  authentication: 'not_performed', scope: 'unsigned_pr_inventory_only' };
try {
  if (process.argv.length !== 3) throw Error();
  const pkg = 'packages/workflow-compiler/';
  const artifactBytes = read(process.argv[2], 4 * 1024 * 1024);
  const inventoryBytes = read(pkg + 'package-files.json', 1024 * 1024);
  const manifest = JSON.parse(read(pkg + 'package.json', 256 * 1024));
  const workflow = read('.github/workflows/workflow-compiler-public-release.yml', 256 * 1024);
  const checks = readdirSync(pkg + 'test').filter(n => n.endsWith('.test.mjs')).sort().map(n => 'test/' + n);
  if (!checks.length) throw Error();
  const suite = ['scripts/acceptance.mjs', ...checks].map(path => [path, hash(read(pkg + path, 1024 * 1024))]);
  const sourceSha = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { encoding: 'utf8' }).trim();
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request' || process.env.GITHUB_SHA !== sourceSha ||
    process.env.GITHUB_REPOSITORY !== 'createsomethingtoday/create-something-monorepo') throw Error();
  const now = Date.now();
  const candidate = { package: manifest.name, version: manifest.version, sourceSha,
    tarballSha256: hash(artifactBytes), inventorySha256: hash(inventoryBytes),
    workflowSha256: hash(workflow), evalSuiteSha256: hash(JSON.stringify(suite)),
    createdAt: new Date(now).toISOString(), repairAttempt: 0, builder: 'pr-observer',
    runId: [process.env.GITHUB_RUN_ID, process.env.GITHUB_RUN_ATTEMPT].join('-') };
  if (!/^[1-9][0-9]*-[1-9][0-9]*$/.test(candidate.runId)) throw Error();
  const inventory = assessCompilerInventory({ candidate, artifactBytes, inventoryBytes }, now);
  Object.assign(result, { candidate, suite, inventory });
  if (!inventory.inventoryComplete) process.exitCode = 1;
} catch {
  result.error = 'compiler_observation_unavailable';
  process.exitCode = 1;
}
console.log(JSON.stringify(result));
