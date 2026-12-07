#!/usr/bin/env node
// Production deploy with a version tag that records the commit. Run through `pnpm run deploy`.
// Extra arguments go to `wrangler deploy` unchanged. See ../scripts/deploy-args.mjs for the dirty-tree rule.
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { deployVersionArgs } from '../scripts/deploy-args.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

function git(...args) {
  try {
    return execFileSync('git', args, { cwd: here, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

const result = deployVersionArgs({
  sha: git('rev-parse', '--short=8', 'HEAD'),
  dirty: git('status', '--porcelain', '--untracked-files=no') !== '',
  branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
  allowDirty: process.env.ALLOW_DIRTY_DEPLOY === '1',
});
if (!result.ok) {
  console.error(result.error);
  process.exit(1);
}
console.log(`Deploying with version tag ${result.tag}`);

const runner = path.join(here, '..', '..', '..', 'scripts', 'run-wrangler.mjs');
const child = spawnSync(process.execPath, [runner, 'deploy', '--tag', result.tag, '--message', result.message, ...process.argv.slice(2)], {
  cwd: here,
  stdio: 'inherit',
});
process.exit(child.status ?? 1);
