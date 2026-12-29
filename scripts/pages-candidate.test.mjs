import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { candidateContext, packCandidate } from './pages-candidate.mjs';
import { approvedPr } from './io-pages-approved-pr.mjs';
const sha = 'a'.repeat(40), before = 'b'.repeat(40);
function fixture(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'pages-candidate-test-'));
  try { fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
test('context has exact broker contract, string run identities and event-specific before', () => fixture(dir => {
  const event = join(dir, 'event.json'); writeFileSync(event, JSON.stringify({ before }));
  const env = { GITHUB_EVENT_PATH: event, GITHUB_REF: 'refs/heads/main', GITHUB_SHA: sha, GITHUB_EVENT_NAME: 'push', GITHUB_RUN_ID: '12', GITHUB_RUN_ATTEMPT: '2', CANDIDATE_PR: '45' };
  assert.deepEqual(candidateContext('io', env, ['/papers/example']), { property: 'io', source: sha, before, event: 'push', runId: '12', attempt: '2', pr: 45, routes: ['/papers/example'] });
  assert.equal(candidateContext('ltd', { ...env, GITHUB_EVENT_NAME: 'workflow_dispatch' }).before, null);
  for (const patch of [{ GITHUB_REF: 'refs/heads/codex/test' }, { GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_SHA: 'bad' }, { CANDIDATE_PR: '' }, { GITHUB_RUN_ATTEMPT: 2 }]) assert.throws(() => candidateContext('io', { ...env, ...patch }));
  for (const route of ['//bad', '/bad?query', '/bad\\route', '/bad\npath']) assert.throws(() => candidateContext('io', env, [route]));
}));
test('archive has only regular files, exact cloudflare paths, standalone worker and root context', () => fixture(dir => {
  const output = join(dir, 'output'); mkdirSync(join(output, '_worker.js'), { recursive: true }); mkdirSync(join(output, 'assets'));
  writeFileSync(join(output, '_worker.js/index.js'), 'uncompiled'); writeFileSync(join(output, '_worker.js.map'), 'map'); writeFileSync(join(output, 'assets/a.js'), 'asset');
  const worker = join(dir, 'compiled.js'); writeFileSync(worker, 'export default {}');
  const tar = join(dir, 'candidate.tar'); const context = { property: 'agency' };
  assert.deepEqual(packCandidate(output, worker, context, tar), ['cloudflare/_worker.js', 'cloudflare/assets/a.js', 'context.json']);
  assert.equal(execFileSync('tar', ['-xOf', tar, 'cloudflare/_worker.js'], { encoding: 'utf8' }), 'export default {}');
  assert.deepEqual(JSON.parse(execFileSync('tar', ['-xOf', tar, 'context.json'], { encoding: 'utf8' })), context);
  assert.equal(execFileSync('tar', ['-tvf', tar], { encoding: 'utf8' }).trim().split('\n').every(line => line.startsWith('-')), true);
  symlinkSync(worker, join(output, 'linked')); assert.throws(() => packCandidate(output, worker, context, tar), /Symlinks/);
}));
test('IO approval fails closed for unmerged, stale SHA, other base/repository, missing label and ambiguity', () => {
  const pr = { number: 45, merged_at: '2026-01-01', merge_commit_sha: sha, base: { ref: 'main', sha: before, repo: { full_name: 'owner/repo' } }, labels: [{ name: 'publish-approved' }] };
  assert.equal(approvedPr([pr], sha, 'owner/repo').number, 45);
  for (const candidate of [{ ...pr, merged_at: null }, { ...pr, merge_commit_sha: before }, { ...pr, base: { ...pr.base, ref: 'preview' } }, { ...pr, labels: [] }, { ...pr, base: { ...pr.base, repo: { full_name: 'other/repo' } } }]) assert.throws(() => approvedPr([candidate], sha, 'owner/repo'));
  assert.throws(() => approvedPr([], sha, 'owner/repo')); assert.throws(() => approvedPr([pr, pr], sha, 'owner/repo'));
});
test('workflow migration pins artifact upload and scopes remaining cloud credentials to preview/legacy releases', () => {
  const names = ['agency-pages-deploy', 'io-paper-cycle-post-merge', 'property-pages-deploy'];
  for (const name of names) {
    const text = readFileSync(`.github/workflows/${name}.yml`, 'utf8');
    assert.match(text, /name: Queue Artifacts candidate/);
    assert.match(text, /uses: actions\/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02 # v4/);
    assert.match(text, /CANDIDATE_PROPERTY:/);
    assert.match(text, /path: candidate\.tar\n          if-no-files-found: error\n          retention-days: 7/);
    assert.doesNotMatch(text, /run:[^\n]*\$\{\{/);
    const blocks = text.split(/\n      - name:/).slice(1);
    for (const block of blocks.filter(block => block.includes('secrets.CLOUDFLARE'))) {
      assert.match(block, name.startsWith('agency') ? /github.ref_name != 'main' && startsWith\(github.ref_name, 'codex\/'\)/ : /if: inputs.property == 'space' \|\| inputs.property == 'clearway'/);
    }
  }
  const property = readFileSync('.github/workflows/property-pages-deploy.yml', 'utf8');
  assert.doesNotMatch(property, /d1 execute|Prepare LMS foundation/);
  assert.match(property, /--base "\$\{GITHUB_SHA\}\^1"/);
  const io = readFileSync('.github/workflows/io-paper-cycle-post-merge.yml', 'utf8');
  assert.doesNotMatch(io, /pages deploy|CLOUDFLARE|Verify published routes/);
});
