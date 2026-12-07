import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { deployVersionArgs } from '../scripts/deploy-args.mjs';
import { deploymentInfo } from '../src/deployment-info.js';

test('a clean tree gives the short commit as the tag, with a message', () => {
  const result = deployVersionArgs({ sha: 'ABCDEF12', dirty: false, branch: 'main' });
  assert.deepEqual(result, { ok: true, tag: 'abcdef12', message: 'webflow-template-review-mcp abcdef12 from main' });
});

test('a dirty tree is refused by default, and the refusal says how to override', () => {
  const result = deployVersionArgs({ sha: 'abcdef12', dirty: true, branch: 'main' });
  assert.equal(result.ok, false);
  assert.match((result as { error: string }).error, /uncommitted changes/);
  assert.match((result as { error: string }).error, /ALLOW_DIRTY_DEPLOY=1/);
});

test('with the override a dirty tree deploys and the tag ends in -dirty', () => {
  const result = deployVersionArgs({ sha: 'abcdef12', dirty: true, branch: 'HEAD', allowDirty: true });
  assert.deepEqual(result, { ok: true, tag: 'abcdef12-dirty', message: 'webflow-template-review-mcp abcdef12-dirty' });
});

test('a missing or malformed commit is refused', () => {
  for (const sha of ['', 'not-a-sha', undefined as unknown as string]) {
    assert.equal(deployVersionArgs({ sha, dirty: false }).ok, false);
  }
});

test('the tag reaches the health block', () => {
  const result = deployVersionArgs({ sha: 'abcdef12', dirty: false });
  assert.ok(result.ok);
  const info = deploymentInfo({ id: 'v1', tag: result.tag, timestamp: '2026-01-01T00:00:00Z' });
  assert.equal(info.tag, 'abcdef12');
  assert.doesNotMatch(info.note, /not recorded/);
});

test('the package deploy script goes through the tagging runner, not bare wrangler', () => {
  const pkg = JSON.parse(readFileSync(new URL('../worker/package.json', import.meta.url), 'utf8'));
  assert.match(pkg.scripts.deploy, /node deploy\.mjs/);
  assert.doesNotMatch(pkg.scripts.deploy, /run-wrangler\.mjs deploy/);
  const runner = readFileSync(new URL('../worker/deploy.mjs', import.meta.url), 'utf8');
  assert.match(runner, /'--tag'/);
  assert.match(runner, /'--message'/);
});
