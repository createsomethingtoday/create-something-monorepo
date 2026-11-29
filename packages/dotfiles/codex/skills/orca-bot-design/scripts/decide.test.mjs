import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assess } from './decide.mjs';
const bot = (id, name = id) => ({ id, name, paused: false, specialty: 'A scoped existing role' });
const roster = [bot('relay'), bot('wick'), bot('patch')];
const base = () => ({
  work: 'Recurring accountable delivery',
  recurring: true,
  independence: { required: false },
  clientBoundary: { required: false },
  assessments: roster.map((b) => ({
    botId: b.id,
    disposition: 'unsuitable',
    reason: 'Existing responsibility does not cover this work'
  })),
  recurrenceEvidence: 'Three weekly runs recorded in receipts',
  responsibility: 'Own the weekly evidence rollup',
  audience: 'Internal delivery owner',
  permissionBoundary: 'Read approved project evidence; no external sends',
  scope: 'Summarize approved receipts only',
  success: 'Weekly accurate rollup accepted by owner',
  retire: 'Retire after two months without demand',
  proposedName: 'Tally',
  trigger: 'Weekly owner request',
  output: 'Private evidence rollup'
});
test('historical job requests compare current roles rather than recreate old bot names', () => {
  const currentRoster = [bot('folio', 'Folio'), bot('nib', 'Nib'), bot('canon', 'Canon')];
  const cases = [
    {
      work: 'Relay: verify whether approved delivery shipped and has a provider receipt',
      id: 'folio',
      disposition: 'owns',
      expected: 'reuse',
      reason: 'Folio owns delivery receipt verification already'
    },
    {
      work: 'Wick: repeat a constrained internal draft technique from an approved public card',
      id: 'nib',
      disposition: 'skill',
      expected: 'skill',
      reason: 'Nib owns approved internal drafts; the repeatable technique belongs in its skill'
    },
    {
      work: 'Patch: perform one bounded repository repair without granting standing responsibility',
      id: 'canon',
      disposition: 'delegate',
      expected: 'delegate',
      reason: 'Canon can arrange one scoped execution handoff with existing permissions'
    }
  ];
  for (const example of cases) {
    const request = base();
    request.work = example.work;
    request.recurring = example.disposition !== 'delegate';
    request.assessments = currentRoster.map((role) => ({
      botId: role.id,
      disposition: role.id === example.id ? example.disposition : 'unsuitable',
      reason:
        role.id === example.id ? example.reason : 'This current role does not own the requested job'
    }));
    const result = assess(request, currentRoster);
    assert.equal(result.decision, example.expected);
    assert.equal(result.owner.id, example.id);
  }
});
test('new owner path has name-only identity and separate native-card content', () => {
  const result = assess(base(), roster);
  assert.equal(result.decision, 'propose_bot');
  assert.equal(result.proposal.name, 'Tally');
  assert.ok(result.proposal.soul.includes('retire:'));
  assert.equal(result.proposal.watches.split('\n')[0], `trigger: ${base().trigger}`);
});
test('deterministic results', () =>
  assert.equal(JSON.stringify(assess(base(), roster)), JSON.stringify(assess(base(), roster))));
test('all active roles need human-readable comparisons', () => {
  const req = base();
  req.assessments.pop();
  assert.equal(assess(req, roster).decision, 'hold');
  req.assessments = base().assessments;
  req.assessments[0].reason = '';
  assert.equal(assess(req, roster).decision, 'hold');
});
test('empty reachable roster differs from unreachable or malformed roster', () => {
  const req = base();
  req.assessments = [];
  assert.equal(
    assess(req, { ok: true, result: { bots: [], unreachable: [] } }).decision,
    'propose_bot'
  );
  for (const data of [
    null,
    {},
    { ok: false, bots: [] },
    { bots: [], unreachable: ['tenant'] },
    { bots: [], unreachable: true },
    [{ id: 'broken' }]
  ])
    assert.equal(assess(req, data).decision, 'hold');
});
test('duplicate roster and assessment identities hold', () => {
  assert.equal(assess(base(), [...roster, roster[0]]).decision, 'hold');
  assert.equal(assess(base(), [...roster, bot('other', 'RELAY')]).decision, 'hold');
  const req = base();
  req.assessments.push(req.assessments[0]);
  assert.equal(assess(req, roster).decision, 'hold');
});
test('client and independence boundaries never silently bypassed', () => {
  for (const boundary of ['independence', 'clientBoundary']) {
    const req = base();
    req[boundary] = { required: true };
    req.assessments[0].disposition = 'owns';
    assert.equal(assess(req, roster).decision, 'hold');
    req[boundary] = {
      required: true,
      reason: 'Separate authorized client scope',
      compatibleBotIds: []
    };
    req.targetBotId = 'relay';
    assert.equal(assess(req, roster).decision, 'hold');
    req[boundary].compatibleBotIds = ['relay'];
    assert.equal(assess(req, roster).decision, 'reuse');
  }
});
test('one-off work cannot yield a standing owner; ambiguous candidates hold', () => {
  const req = base();
  req.recurring = false;
  assert.equal(assess(req, roster).decision, 'hold');
  req.assessments[0].disposition = 'delegate';
  req.assessments[1].disposition = 'delegate';
  assert.equal(assess(req, roster).decision, 'hold');
  req.targetBotId = 'wick';
  assert.equal(assess(req, roster).decision, 'delegate');
});
test('incomplete standing owner, duplicate names, invalid names hold', () => {
  for (const field of [
    'recurrenceEvidence',
    'responsibility',
    'trigger',
    'output',
    'scope',
    'success',
    'retire',
    'audience',
    'permissionBoundary'
  ]) {
    const req = base();
    delete req[field];
    assert.equal(assess(req, roster).decision, 'hold');
  }
  for (const name of ['relay', 'Role: Reviewer', '']) {
    const req = base();
    req.proposedName = name;
    assert.equal(assess(req, roster).decision, 'hold');
  }
});
test('CLI accepts stdin and fixtures, rejects malformed input and unavailable live roster', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bot-design-'));
  try {
    const path = join(dir, 'roster.json');
    writeFileSync(path, JSON.stringify(roster));
    const cli = fileURLToPath(new URL('./decide.mjs', import.meta.url));
    const run = (args, input, env = process.env) =>
      spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', input, env });
    const good = run(['--request', '-', '--roster', path], JSON.stringify(base()));
    assert.equal(good.status, 0);
    assert.equal(JSON.parse(good.stdout).schemaVersion, 1);
    const malformed = run(['--request', '-', '--roster', path], '{');
    assert.equal(malformed.status, 2);
    assert.equal(JSON.parse(malformed.stdout).decision, 'hold');
    const unavailable = run(['--request', '-'], JSON.stringify(base()), {
      ...process.env,
      PATH: dir
    });
    assert.equal(unavailable.status, 2);
    assert.match(JSON.parse(unavailable.stdout).reasons[0], /unavailable/);
    assert.equal(run(['--help']).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test('existing ownership outranks techniques and bounded workers', () => {
  const req = base();
  req.assessments[0].disposition = 'owns';
  req.assessments[1].disposition = 'skill';
  req.assessments[2].disposition = 'delegate';
  assert.equal(assess(req, roster).decision, 'reuse');
  req.targetBotId = 'patch';
  assert.equal(assess(req, roster).decision, 'hold');
});
test('boundary typos and malformed members cannot manufacture unowned work', () => {
  for (const compatibleBotIds of [['typo'], [null], ['relay', 'relay'], 'relay']) {
    const req = base();
    req.clientBoundary = { required: true, reason: 'Client scope', compatibleBotIds };
    assert.equal(assess(req, roster).decision, 'hold');
  }
});
test('paused roles need no specialty and are not assessed as active candidates', () => {
  assert.equal(
    assess(base(), [...roster, { id: 'paused', name: 'Paused', paused: true }]).decision,
    'propose_bot'
  );
});
test('purpose is bounded to one readable line', () => {
  const req = base();
  req.responsibility = 'Role\nextra';
  assert.equal(assess(req, roster).decision, 'hold');
  req.responsibility = 'x'.repeat(241);
  assert.equal(assess(req, roster).decision, 'hold');
});

test('native proposal fields retain exactly the SOUL scoped contract and all safety evidence', () => {
  const request = base();
  request.independence = {
    required: true,
    reason: 'Reviewer cannot implement its own fixes',
    compatibleBotIds: []
  };
  request.clientBoundary = {
    required: true,
    reason: 'Only client-approved records; no cross-client reads',
    compatibleBotIds: []
  };
  const { proposal } = assess(request, roster);
  const nativeContract = [proposal.purpose, proposal.watches, proposal.does, proposal.reports].join(
    '\n'
  );
  assert.equal(nativeContract, proposal.soul);
  for (const field of [
    'scope',
    'permissionBoundary',
    'trigger',
    'output',
    'audience',
    'success',
    'retire',
    'recurrenceEvidence'
  ]) {
    assert.ok(nativeContract.includes(`${field}: ${request[field]}`), field);
  }
  assert.ok(proposal.does.includes(request.independence.reason));
  assert.ok(proposal.does.includes(request.clientBoundary.reason));
  assert.ok(proposal.does.includes('before any operational assignment'));
});

const ctxId = (n) => `019f0000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const historyEvent = (assignment, n, kind = 'assignment') => ({
  assignment,
  kind,
  sessionId: ctxId(1),
  eventId: ctxId(n)
});
test('history derives recurrence from distinct initiating jobs and keeps citations private', () => {
  const req = base();
  delete req.recurring;
  delete req.recurrenceEvidence;
  req.history = [historyEvent('week one', 2), historyEvent('week two', 3)];
  const result = assess(req, roster);
  assert.equal(result.decision, 'propose_bot');
  assert.equal(result.historyEvidence.assignmentCount, 2);
  assert.equal(result.historyEvidence.recurring, true);
  assert.deepEqual(
    result.historyEvidence.citations,
    req.history.map(({ sessionId, eventId }) => ({ sessionId, eventId }))
  );
  assert.ok(!JSON.stringify(result.proposal).includes(ctxId(1)));
  assert.match(result.proposal.watches, /2 distinct initiating assignments/);
});
test('duplicates, retries and followups cannot manufacture recurrence from one job', () => {
  const req = base();
  req.recurrenceEvidence = 'Hundreds of recurring assignments';
  const first = historyEvent('One job', 2);
  req.history = [
    first,
    { ...first },
    historyEvent(' one   JOB ', 3),
    historyEvent('One job', 4, 'followup')
  ];
  const result = assess(req, roster);
  assert.equal(result.decision, 'hold');
  assert.equal(result.historyEvidence.assignmentCount, 1);
  assert.equal(result.historyEvidence.eventCount, 3);
  assert.equal(result.historyEvidence.recurring, false);
});
test('historical evidence overrides a false recurring flag and arbitrary free text', () => {
  const req = base();
  req.recurring = false;
  req.recurrenceEvidence = 'arbitrary recurrence claim';
  req.history = [historyEvent('job one', 2), historyEvent('job two', 3)];
  const result = assess(req, roster);
  assert.equal(result.decision, 'propose_bot');
  assert.ok(!JSON.stringify(result.proposal).includes(req.recurrenceEvidence));
});
test('conflicting event identity and followup-only ambiguity hold', () => {
  const first = historyEvent('job one', 2);
  for (const conflicting of [
    { ...first, assignment: 'another job' },
    { ...first, kind: 'followup' },
    { ...first, sessionId: ctxId(9) }
  ]) {
    const result = assess({ ...base(), history: [first, conflicting] }, roster);
    assert.equal(result.decision, 'hold');
    assert.match(result.reasons[0], /conflicting/);
  }
  for (const history of [
    [historyEvent('job one', 2, 'followup')],
    [first, historyEvent('job two', 3, 'followup')]
  ]) {
    const result = assess({ ...base(), history }, roster);
    assert.equal(result.decision, 'hold');
    assert.match(result.reasons[0], /followup-only/);
  }
  assert.equal(
    assess({ ...base(), history: [historyEvent('job one', 3, 'followup'), first] }, roster)
      .historyEvidence.assignmentCount,
    1
  );
});
test('history validates full canonical UUID references and nonempty records', () => {
  for (const history of [
    [],
    null,
    {},
    [null],
    [{ ...historyEvent('job', 2), eventId: 'abcd' }],
    [{ ...historyEvent('job', 2), sessionId: ctxId(1).toUpperCase() }],
    [{ ...historyEvent('job', 2), sessionId: [ctxId(1)] }],
    [{ ...historyEvent('job', 2), eventId: [ctxId(2)] }],
    [{ ...historyEvent('job', 2), assignment: '' }],
    [{ ...historyEvent('job', 2), kind: 'retry' }]
  ]) {
    assert.equal(assess({ ...base(), history }, roster).decision, 'hold');
  }
});
test('ordinary requests retain the existing contract without history output', () => {
  const result = assess(base(), roster);
  assert.equal(result.decision, 'propose_bot');
  assert.equal(result.historyEvidence, undefined);
  assert.ok(result.proposal.watches.includes(base().recurrenceEvidence));
});
