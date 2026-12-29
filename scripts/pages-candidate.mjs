#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const properties = new Set(['agency', 'io', 'ltd', 'lms']);
export function candidateContext(property, env, routes = []) {
  if (!properties.has(property) || env.GITHUB_REF !== 'refs/heads/main') throw new Error('Candidate requires an allowlisted property on main');
  if (!['push', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)) throw new Error('Unsupported candidate event');
  if (!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA || '')) throw new Error('Invalid source SHA');
  if (![env.GITHUB_RUN_ID, env.GITHUB_RUN_ATTEMPT].every(value => typeof value === 'string' && /^[1-9][0-9]*$/.test(value))) throw new Error('Invalid run identity');
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const before = env.GITHUB_EVENT_NAME === 'push' ? event.before : null;
  if (before !== null && !/^[a-f0-9]{40}$/.test(before || '')) throw new Error('Invalid before SHA');
  const pr = property === 'io' ? Number(env.CANDIDATE_PR) : null;
  if (property === 'io' && (!Number.isSafeInteger(pr) || pr <= 0)) throw new Error('IO requires approved PR');
  if (!Array.isArray(routes) || routes.some(route => typeof route !== 'string' || !route.startsWith('/') || route.startsWith('//') || /[\x00-\x20\\?#]/.test(route))) throw new Error('Invalid verification routes');
  return { property, source: env.GITHUB_SHA, before, event: env.GITHUB_EVENT_NAME, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, pr, routes: property === 'io' ? routes : [] };
}
export function regularFiles(root, prefix = '') {
  return readdirSync(join(root, prefix)).sort().flatMap(name => {
    const relative = prefix ? `${prefix}/${name}` : name;
    const stat = lstatSync(join(root, relative));
    if (stat.isSymbolicLink()) throw new Error(`Symlinks forbidden: ${relative}`);
    if (stat.isDirectory()) return regularFiles(root, relative);
    if (!stat.isFile()) throw new Error(`Nonregular file forbidden: ${relative}`);
    return [relative];
  });
}
export function packCandidate(output, compiledWorker, context, destination) {
  const stage = mkdtempSync(join(tmpdir(), 'cs-pages-stage-'));
  try {
    const files = regularFiles(output).filter(file => file !== '_worker.js' && !file.startsWith('_worker.js/') && file !== '_worker.js.map');
    for (const file of files) {
      const target = join(stage, 'cloudflare', file);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(output, file), target);
    }
    if (!lstatSync(compiledWorker).isFile() || lstatSync(compiledWorker).isSymbolicLink()) throw new Error('Compiled worker must be regular');
    mkdirSync(join(stage, 'cloudflare'), { recursive: true });
    copyFileSync(compiledWorker, join(stage, 'cloudflare/_worker.js'));
    writeFileSync(join(stage, 'context.json'), JSON.stringify(context));
    const members = regularFiles(stage);
    execFileSync('tar', ['-cf', resolve(destination), '-C', stage, '--null', '-T', '-'], { input: members.join('\0') + '\0' });
    return members;
  } finally { rmSync(stage, { recursive: true, force: true }); }
}
function main() {
  const property = process.env.CANDIDATE_PROPERTY;
  const routes = property === 'io' ? JSON.parse(readFileSync('io-paper-cycle-context.json', 'utf8')).verification_routes : [];
  const context = candidateContext(property, process.env, routes);
  execFileSync('git', ['diff', '--exit-code'], { stdio: 'inherit' });
  execFileSync('git', ['diff', '--cached', '--exit-code'], { stdio: 'inherit' });
  if (execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== context.source) throw new Error('Checkout/source mismatch');
  const cwd = `packages/${property}`;
  const config = readFileSync(join(cwd, existsSync(join(cwd, 'wrangler.jsonc')) ? 'wrangler.jsonc' : 'wrangler.toml'), 'utf8');
  const date = config.match(/(?:"compatibility_date"\s*:|^compatibility_date\s*=)\s*"(\d{4}-\d{2}-\d{2})"/m)?.[1];
  if (!date) throw new Error('Missing compatibility date');
  const compiled = mkdtempSync(join(tmpdir(), 'cs-pages-compiled-'));
  try {
    execFileSync('node', ['scripts/run-wrangler.mjs', '--cwd', cwd, 'pages', 'functions', 'build', '--build-output-directory=.svelte-kit/cloudflare', `--compatibility-date=${date}`, '--compatibility-flags=nodejs_compat', `--outdir=${compiled}`], { stdio: 'inherit' });
    packCandidate(join(cwd, '.svelte-kit/cloudflare'), join(compiled, '_worker.js'), context, 'candidate.tar');
  } finally { rmSync(compiled, { recursive: true, force: true }); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
