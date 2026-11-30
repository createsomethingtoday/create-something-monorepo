import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { FOLLOWUP_POLICY_VERSION, JEV_FOLLOWUP_MODEL, followupRequestHash, notionPageId } from './jev-followup.js';

const PAGE = '00000000000000000000000000000001';
const OTHER = '00000000000000000000000000000002';
const script = new URL('../evaluation/jev-followup/audit-history.ts', import.meta.url).pathname;

function makeCase(id: string, split: string, meeting: string, candidateText = `Synthetic follow-up ${id}.`) {
  return {
    id, split, sourceMeetingUrl: `https://app.notion.com/p/${meeting}`, historicalLane: 'ticket',
    evidenceKind: 'analyst_only', historicalEvidenceUrl: null, candidateText,
    requesterKind: 'external', outputLocation: 'client_workspace'
  };
}

function resultFor(item: ReturnType<typeof makeCase>, candidateText = item.candidateText) {
  return {
    id: item.id, modelLane: 'ticket', suggested: 'ticket', status: 'suggested',
    requestHash: followupRequestHash({
      sourcePageUrl: item.sourceMeetingUrl, candidateText,
      requesterKind: 'external', outputLocation: 'client_workspace'
    })
  };
}

function audit(cases: ReturnType<typeof makeCase>[], results?: Record<string, unknown[]>) {
  const dir = mkdtempSync(join(tmpdir(), 'jev-audit-'));
  const corpus = join(dir, 'corpus.json');
  writeFileSync(corpus, JSON.stringify({ policyVersion: FOLLOWUP_POLICY_VERSION, cases }));
  const args = ['--import', 'tsx', script, '--corpus', corpus];
  if (results) {
    for (const [flag, name] of [['--development-results', 'development'], ['--held-out-results', 'held_out']] as const) {
      const path = join(dir, `${name}.json`);
      writeFileSync(path, JSON.stringify({ model: JEV_FOLLOWUP_MODEL, policyVersion: FOLLOWUP_POLICY_VERSION, results: results[name] }));
      args.push(flag, path);
    }
  }
  return spawnSync(process.execPath, args, { encoding: 'utf8' });
}

test('extracts one normalized page id from URL variants', () => {
  const dashed = '00000000-0000-0000-0000-000000000001';
  for (const url of [
    `https://app.notion.com/p/${PAGE}`, `https://app.notion.com/p/${PAGE}?source=copy_link#frag`,
    `https://www.notion.so/Synthetic-Title-${PAGE.toUpperCase()}`, `https://www.notion.so/${dashed}/`
  ]) assert.equal(notionPageId(url), PAGE);
  assert.equal(notionPageId('https://app.notion.com/p/not-a-page'), null);
});

test('rejects URL variants of one meeting across splits', () => {
  const run = audit([
    makeCase('a', 'development', PAGE),
    makeCase('b', 'held_out', `${PAGE}?source=copy_link`)
  ]);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /Meeting appears in both splits: b/);
});

test('rejects a source meeting with no page id', () => {
  const run = audit([makeCase('a', 'development', 'not-a-page')]);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /Source meeting has no Notion page id: a/);
});

test('rejects a result whose requestHash belongs to earlier inputs', () => {
  const dev = makeCase('a', 'development', PAGE, 'Changed candidate text.');
  const held = makeCase('b', 'held_out', OTHER);
  const run = audit([dev, held], {
    development: [resultFor(dev, 'Original candidate text.')],
    held_out: [resultFor(held)]
  });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /requestHash is missing or does not match the corpus inputs: a/);
});

test('accepts matching results and counts URL variants as one meeting group', () => {
  const dev = makeCase('a', 'development', PAGE);
  const dev2 = makeCase('c', 'development', `${PAGE}?source=copy_link`);
  const held = makeCase('b', 'held_out', OTHER);
  const run = audit([dev, dev2, held], {
    development: [resultFor(dev), resultFor(dev2)],
    held_out: [resultFor(held)]
  });
  assert.equal(run.status, 0, run.stderr);
  const summary = JSON.parse(run.stdout);
  assert.equal(summary.meetingGroups, 2);
  assert.deepEqual(summary.splitMeetingGroups, { development: 1, heldOut: 1 });
});
