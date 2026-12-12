import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { judge } from '../lib/judge.mjs';
import { ReviewReplay } from '../classes/replay.mjs';
import { Recorder } from '../lib/record.mjs';

const finding = (id) => ({ id, severity: 'blocking' });
const verdict = (id) => ({ id, verdict: 'unsupported', reason: 'Synthetic evidence is absent.' });
const invalid = [
  ['omitted', [finding('f1'), finding('f2')], [verdict('f1')]],
  ['duplicate verdict', [finding('f1'), finding('f2')], [verdict('f1'), verdict('f1')]],
  ['unknown identity', [finding('f1')], [verdict('other')]],
  ['duplicate source', [finding('f1'), finding('f1')], [verdict('f1')]],
  ['missing source id', [{}], [verdict('f1')]],
  ['blank source id', [finding(' ')], [verdict(' ')]],
  ['missing verdict id', [finding('f1')], [{ verdict: 'unsupported' }]],
  ['malformed source', null, []],
  ['null source finding', [null], []],
  ['invalid verdict', [finding('f1')], [{ ...verdict('f1'), verdict: 'not unsupported' }]],
  ['null verdict', [finding('f1')], [null]],
  ['malformed verdicts', [], {}],
];

test('judge persistence and replay reject invalid verdict coverage offline', async () => {
  const root = mkdtempSync(join(tmpdir(), 'verdict-contract-'));
  const oldHome = process.env.REVIEW_EVALS_HOME;
  const oldPath = process.env.PATH;
  process.env.REVIEW_EVALS_HOME = root;
  const put = (file, value) => { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, JSON.stringify(value)); };
  try {
    const bin = join(root, 'bin'); mkdirSync(bin);
    // Replace the provider boundary, never execute a model or read real review data.
    const fake = join(bin, 'claude');
    writeFileSync(fake, `#!/usr/bin/env node\nconst fs=require('node:fs');console.log(JSON.stringify({type:'result',structured_output:JSON.parse(fs.readFileSync(${JSON.stringify(join(root, 'answer.json'))},'utf8')),total_cost_usd:0}));\n`);
    chmodSync(fake, 0o755); process.env.PATH = `${bin}:${oldPath}`;
    const data = join(root, 'data', 'synthetic', 'replay');
    const args = { data: 'private:replay' };
    const registry = { suite: 'synthetic', dir: root, evals: { replay: { id: 'replay.test.v1' }, 'replay.test.v1': { class: 'replay:ReviewReplay', args } } };
    for (const [name, findings, verdicts] of [...invalid,
      ['reordered', [finding('f1'), finding('f2')], [verdict('f2'), verdict('f1')]],
      ['empty', [], []], ['text', undefined, []]]) {
      const valid = ['reordered', 'empty', 'text'].includes(name);
      const dir = join(data, 'runs', 'arm', 'case');
      const draft = findings === undefined ? { text: 'Synthetic text' } : { findings };
      put(join(dir, 'run.json'), {}); put(join(dir, 'draft.json'), draft);
      put(join(data, 'labels', 'case.json'), [{ id: 'h1' }]);
      put(join(data, 'set', 'case', 'input.json'), {});
      put(join(data, 'key', 'case.json'), { decision_class: 'changes' });
      const answer = { matches: [], draft_findings: verdicts };
      put(join(root, 'answer.json'), answer);
      put(join(dir, 'judgment.json'), { stale: true });
      assert.equal(await judge(registry, 'arm', { jobs: 1, force: true }), valid ? 0 : 1, name);
      assert.equal(existsSync(join(dir, 'judgment.json')), valid, name);
      // Replay must also reject historical or manually written incomplete judgments.
      put(join(dir, 'judgment.json'), { human_issues: [], draft_findings: verdicts });
      const recorder = new Recorder({ run_id: name }, join(root, `${name}.jsonl`));
      const report = await new ReviewReplay({ spec: { args }, method: { class: 'arm', args: { arm: 'arm' } }, options: {}, registry, recorder }).run();
      assert.equal(recorder.events('error').length, valid ? 0 : 1, name);
      assert.equal(report.judged, valid ? 1 : 0, name);
      if (!valid) assert.equal(report.unsupported_total, null, name);
    }
  } finally {
    if (oldHome === undefined) delete process.env.REVIEW_EVALS_HOME; else process.env.REVIEW_EVALS_HOME = oldHome;
    process.env.PATH = oldPath; rmSync(root, { recursive: true, force: true });
  }
});
