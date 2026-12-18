import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { executionOwner } from '../scripts/execution-owners.mjs';

const root = path.resolve(new URL('../../..', import.meta.url).pathname);

test('queue, cron, named config and scheduled workflow ownership is component evidence', () => {
  for (const configPath of [
    'packages/meetings/wrangler.toml',
    'packages/space/workers/agentic-executor/wrangler.toml',
    'packages/gsap-validation-worker/wrangler.toml',
    'packages/halfdozen-notion-mcp/worker/wrangler.blondish.cs.toml',
    'packages/clearway/workers/notifier/wrangler.toml',
    'packages/private-pcn/wrangler.retention.jsonc',
    '.github/workflows/internal-workflow-operations.yml',
    '.github/workflows/agency-governance-slack-monitor.yml'
  ]) {
    const entry = executionOwner(configPath, 'configured-component');
    assert.equal(entry.owner, 'configured-component');
    assert.equal(entry.ownerKind, 'component');
    assert.ok(fs.existsSync(path.join(root, entry.evidence)));
    assert.ok(entry.replayPolicy === null || typeof entry.replayPolicy === 'string');
    assert.ok(entry.alertDestination === null || typeof entry.alertDestination === 'string');
    assert.equal(entry.classification, 'unknown');
  }
});

test('missing component names retain the config as explicit responsibility boundary', () => {
  const configPath = 'packages/social-agent/wrangler.toml';
  assert.equal(executionOwner(configPath).owner, configPath);
  assert.equal(executionOwner(configPath, ' ').owner, configPath);
});

test('replay constraints cite actual operating evidence without granting approval', () => {
  const zoom = executionOwner('packages/halfdozen-zoom-transcript-sync/wrangler.toml', 'zoom-sync');
  assert.match(zoom.replayPolicy, /separate authorization/);
  assert.equal(zoom.classification, 'production');
  const source = fs.readFileSync(path.join(root, zoom.evidence), 'utf8');
  assert.match(source, /HTTP 409/);
  assert.match(source, /separate authorization/);
  const a2a = executionOwner('packages/a2a/wrangler.jsonc', 'a2a');
  assert.match(a2a.replayPolicy, /ADMIN_SCOPE/);
  assert.match(
    fs.readFileSync(path.join(root, a2a.evidence), 'utf8'),
    /requireScope\(p,ADMIN_SCOPE\)/
  );
});

test('synthetic and test stages do not bleed into sibling production configs', () => {
  assert.equal(
    executionOwner('packages/goldin-coordinator/wrangler.synthetic.jsonc').classification,
    'synthetic'
  );
  assert.equal(
    executionOwner('packages/goldin-coordinator/wrangler.jsonc').classification,
    'unknown'
  );
  assert.equal(
    executionOwner('apps/create-something-scheduler/wrangler.test.jsonc').classification,
    'test'
  );
});

test('records are fresh and unsafe or non-repository paths have no owner evidence', () => {
  const entry = executionOwner('packages/meetings/wrangler.toml');
  entry.replayPolicy = 'mutated';
  assert.notEqual(executionOwner('packages/meetings/wrangler.toml').replayPolicy, 'mutated');
  for (const invalid of [
    null,
    '',
    '/tmp/config',
    '../apps/test',
    'apps/../secrets',
    'apps/./test',
    '__proto__'
  ]) {
    assert.equal(executionOwner(invalid).evidence, null);
    assert.equal(executionOwner(invalid).ownerKind, null);
  }
});

test('all ten queue consumers carry source-reviewed recovery or delivery constraints', () => {
  const configs = [
    'apps/bettermode-marketplace-creator-agent/wrangler.jsonc',
    'packages/a2a/wrangler.jsonc',
    'packages/agency/workers/social-poster/wrangler.toml',
    'packages/clearway/workers/notifier/wrangler.toml',
    'packages/halfdozen-zoom-transcript-sync/wrangler.toml',
    'packages/meetings/wrangler.toml',
    'packages/schedule-mcp/workers/notifier/wrangler.toml',
    'packages/social-agent/wrangler.toml',
    'packages/space/workers/agentic-executor/wrangler.toml',
    'packages/webflow-review/workers/queue-consumer/wrangler.toml'
  ];
  for (const configPath of configs) {
    const entry = executionOwner(configPath);
    assert.ok(entry.replayPolicy, configPath);
    assert.ok(entry.alertDestination, configPath);
    assert.ok(fs.existsSync(path.join(root, entry.policyEvidence)), configPath);
  }
  assert.match(
    executionOwner('packages/meetings/wrangler.toml').replayPolicy,
    /ack does not forward/
  );
  assert.match(
    executionOwner('packages/social-agent/wrangler.toml').replayPolicy,
    /no forwarding or posting/
  );
});

test('every scheduled GitHub action has evidence and distinguishes output from alert delivery', () => {
  const files = fs.readdirSync(path.join(root, '.github/workflows'));
  const scheduled = files.filter((file) =>
    /\n\s+schedule:/.test(fs.readFileSync(path.join(root, '.github/workflows', file), 'utf8'))
  );
  assert.equal(scheduled.length, 9);
  for (const file of scheduled) {
    const configPath = `.github/workflows/${file}`;
    const entry = executionOwner(configPath);
    assert.equal(entry.policyEvidence, configPath);
    assert.ok(entry.replayPolicy, file);
    assert.match(entry.alertDestination, /GitHub Actions/);
  }
  const monitor = executionOwner('.github/workflows/agency-map-production-monitor.yml');
  assert.equal(monitor.owner, 'Micah Johnson');
  assert.equal(monitor.ownerKind, 'person');
  assert.match(monitor.alertDestination, /console only/);
});
