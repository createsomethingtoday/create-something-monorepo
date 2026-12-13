import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, matchesGlob } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parse } from 'yaml';
import { checkSyntheticArtifacts } from '../langfuse-mcp-synthetic-safety.mjs';
const branch = 'ci/mcp-evals/cre-2755-synthetic';
const workflow = parse(readFileSync('.github/workflows/langfuse-mcp-synthetic.yml', 'utf8'));
function matches(value, patterns) { let allowed = false; for (const pattern of patterns) if (matchesGlob(value, pattern.startsWith('!') ? pattern.slice(1) : pattern)) allowed = !pattern.startsWith('!'); return allowed; }
test('proposed synthetic branch can trigger only the dedicated synthetic workflow', () => {
  // Conservatively audit every tracked path; this works in a depth-one CI checkout.
  const changed = [...execFileSync('git', ['ls-files'], { encoding: 'utf8', maxBuffer: 16_000_000 }).trim().split('\n'), '.github/workflows/langfuse-mcp-synthetic.yml'];
  const matched = [];
  for (const file of readdirSync('.github/workflows').filter(file => /\.ya?ml$/.test(file))) {
    const row = parse(readFileSync('.github/workflows/' + file, 'utf8')); let push = row.on?.push;
    if (push === undefined) continue; push ??= {};
    if (push.tags && !push.branches) continue;
    if (push.branches && !matches(branch, push.branches)) continue;
    if (push['branches-ignore'] && matches(branch, push['branches-ignore'])) continue;
    if (push.paths && !changed.some(path => matches(path, push.paths))) continue;
    if (push['paths-ignore'] && changed.every(path => matches(path, push['paths-ignore']))) continue;
    matched.push(file);
  }
  assert.deepEqual(matched, ['langfuse-mcp-synthetic.yml']);
});
test('synthetic job has no credential, provider, publication or deployment capability', () => {
  assert.deepEqual(workflow.on.push.branches, [branch]);
  const existing = parse(readFileSync('.github/workflows/langfuse-mcp-evals.yml', 'utf8'));
  assert.deepEqual(existing.on.push.branches, ['main']);
  assert.equal(existing.jobs['evals-live'].if, "${{ always() && github.ref == 'refs/heads/main' }}");
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.deepEqual(Object.keys(workflow.jobs), ['synthetic']);
  const job = workflow.jobs.synthetic;
  assert.equal(job.if, `github.ref == 'refs/heads/${branch}'`);
  assert.deepEqual(job.env, { LANGFUSE_DELIVERY_MODE: 'off' });
  const raw = readFileSync('.github/workflows/langfuse-mcp-synthetic.yml', 'utf8');
  assert.doesNotMatch(raw, /secrets\.|vars\.|id-token:|--live|publish|deploy/i);
  assert.match(raw, /sudo -n -- \/usr\/bin\/unshare --net --mount --pid --fork --mount-proc --propagation private -- \/usr\/bin\/setpriv/);
  assert.doesNotMatch(raw, /--map-root-user|sysctl|apparmor/i);
  assert.match(raw, /--frozen-lockfile --ignore-scripts/);
  assert.equal(job.steps.find(step => step.name === 'Checkout reviewed revision').with['persist-credentials'], false);
  assert.equal(job.steps.find(step => step.name === 'Retain sanitized synthetic evidence').if, "always() && steps.safety.outcome == 'success'");
});
function fixture(run) {
  const root = mkdtempSync(join(tmpdir(), 'synthetic-artifacts-'));
  try {
    for (const name of ['offline', 'pass', 'fail']) {
      mkdirSync(join(root, name));
      writeFileSync(join(root, name, 'status.json'), JSON.stringify({ runnerExit: name === 'fail' ? 1 : 0, teeExit: 0, validationExit: name === 'fail' ? 1 : 0 }));
      writeFileSync(join(root, name, 'evidence.json'), JSON.stringify({ mode: 'offline', suites: [{ emittedToLangfuse: false }] }));
    }
    run(root);
  } finally { rmSync(root, { recursive: true, force: true }); }
}
test('complete retained pass/fail controls satisfy the synthetic artifact contract', () => fixture(root => assert.equal(checkSyntheticArtifacts(root, { complete: true }).complete, true)));
for (const [name, value] of [['token', 'sk-lf-synthetic-control'], ['bearer', 'Bearer synthetic-control'], ['emission', '{"emittedToLangfuse":true}'], ['private fixture', 'SYNTHETIC_PRIVATE_CONTROL']]) {
  test('unsafe artifact content rejects: ' + name, () => fixture(root => { writeFileSync(join(root, 'bad.log'), value); assert.throws(() => checkSyntheticArtifacts(root)); }));
}
test('artifact symlinks cannot expose arbitrary files', () => fixture(root => { symlinkSync('/does-not-exist', join(root, 'linked.log')); assert.throws(() => checkSyntheticArtifacts(root), /symlink_denied/); }));
test('missing negative-control failure cannot pass complete validation', () => fixture(root => { writeFileSync(join(root, 'fail', 'status.json'), '{"runnerExit":0,"teeExit":0,"validationExit":0}'); assert.throws(() => checkSyntheticArtifacts(root, { complete: true }), /control_status_mismatch/); }));
