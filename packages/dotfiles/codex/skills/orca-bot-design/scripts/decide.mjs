#!/usr/bin/env node
/** Advisory only. Canon interprets conversation into evidence; this program never creates bots. */
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const filled = (value) => typeof value === 'string' && value.trim().length > 0;
const hold = (reason, missingEvidence = []) => ({
  schemaVersion: 1,
  decision: 'hold',
  reasons: [reason],
  missingEvidence,
  nextStep: missingEvidence.length
    ? `Canon should resolve: ${missingEvidence.join('; ')}.`
    : 'Canon should obtain a complete current roster and retry.'
});

export function normalizeRoster(data) {
  if (data?.ok === false) throw new Error('Roster reports failure');
  const body = data?.result ?? data;
  if (body?.unreachable && (!Array.isArray(body.unreachable) || body.unreachable.length))
    throw new Error('Roster contains unreachable sources');
  const bots = Array.isArray(body) ? body : body?.bots;
  if (!Array.isArray(bots)) throw new Error('Roster must contain a bots array');
  const ids = new Set(),
    names = new Set();
  for (const bot of bots) {
    if (
      !bot ||
      !filled(bot.id) ||
      !filled(bot.name) ||
      typeof bot.paused !== 'boolean' ||
      (!bot.paused && !filled(bot.specialty))
    )
      throw new Error('Each roster bot requires id, name, paused boolean and specialty');
    const name = bot.name.trim().toLowerCase();
    if (ids.has(bot.id) || names.has(name)) throw new Error('Duplicate roster bot id or name');
    ids.add(bot.id);
    names.add(name);
  }
  return bots;
}

function validateComparisons(request, bots, active, assessments, missing) {
  for (const field of ['independence', 'clientBoundary']) {
    const boundary = request[field];
    if (!boundary || typeof boundary.required !== 'boolean')
      missing.push(`${field}.required boolean`);
    else if (
      boundary.required &&
      (!filled(boundary.reason) || !Array.isArray(boundary.compatibleBotIds))
    )
      missing.push(`${field} reason and compatibleBotIds`);
  }
  for (const field of ['independence', 'clientBoundary']) {
    const boundary = request[field];
    if (
      boundary?.compatibleBotIds !== undefined &&
      (!Array.isArray(boundary.compatibleBotIds) ||
        boundary.compatibleBotIds.some(
          (id) => typeof id !== 'string' || !bots.some((bot) => bot.id === id)
        ) ||
        new Set(boundary.compatibleBotIds).size !== boundary.compatibleBotIds.length)
    )
      missing.push(`${field}.compatibleBotIds must contain unique known roster IDs`);
  }
  if (!Array.isArray(assessments)) missing.push('assessments of every active role');
  else {
    const ids = new Set();
    for (const item of assessments) {
      if (
        !item ||
        !active.some((bot) => bot.id === item.botId) ||
        ids.has(item.botId) ||
        !['owns', 'skill', 'delegate', 'unsuitable'].includes(item.disposition) ||
        !filled(item.reason)
      )
        missing.push('unique valid assessment with reason for each active role');
      ids.add(item?.botId);
    }
    for (const bot of active)
      if (!ids.has(bot.id)) missing.push(`role comparison for ${bot.name} (${bot.id})`);
  }
}

// History is already interpreted by Canon: assignment is a stable job-occurrence
// key shared by retries and followups. References stay outside the native card.
function interpretHistory(history) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  if (!Array.isArray(history) || !history.length)
    throw new Error('history must be a nonempty array');
  const events = new Map(),
    assignments = new Map(),
    followed = new Set();
  for (const item of history) {
    if (
      !item ||
      !filled(item.assignment) ||
      !['assignment', 'followup'].includes(item.kind) ||
      typeof item.sessionId !== 'string' ||
      typeof item.eventId !== 'string' ||
      !uuid.test(item.sessionId) ||
      !uuid.test(item.eventId)
    )
      throw new Error(
        'history requires assignment, kind and canonical full CTX sessionId/eventId UUIDs'
      );
    const key = item.assignment.trim().replace(/\s+/g, ' ').toLowerCase();
    const identity = JSON.stringify([item.sessionId, key, item.kind]);
    if (events.has(item.eventId) && events.get(item.eventId) !== identity)
      throw new Error('history contains conflicting event identities');
    events.set(item.eventId, identity);
    if (item.kind === 'assignment' && !assignments.has(key))
      assignments.set(key, { sessionId: item.sessionId, eventId: item.eventId });
    if (item.kind === 'followup') followed.add(key);
  }
  if ([...followed].some((key) => !assignments.has(key)))
    throw new Error('history contains followup-only assignment ambiguity');
  return {
    assignmentCount: assignments.size,
    eventCount: events.size,
    citations: [...assignments.values()]
  };
}

export function assess(request, rosterData) {
  if (request?.history === undefined) return assessRequest(request, rosterData);
  let evidence;
  try {
    evidence = interpretHistory(request.history);
  } catch (error) {
    return hold(error.message, ['unambiguous interpreted assignment history']);
  }
  const recurring = evidence.assignmentCount >= 2;
  const result = assessRequest(
    {
      ...request,
      recurring,
      recurrenceEvidence: `${evidence.assignmentCount} distinct initiating assignments in the supplied history`
    },
    rosterData
  );
  return { ...result, historyEvidence: { ...evidence, recurring } };
}

function assessRequest(request, rosterData) {
  let bots;
  try {
    bots = normalizeRoster(rosterData);
  } catch (error) {
    return hold(error.message);
  }
  if (!request || typeof request !== 'object' || Array.isArray(request))
    return hold('Request must be a JSON object', ['interpreted work request']);
  const missing = [];
  if (!filled(request.work)) missing.push('work');
  if (typeof request.recurring !== 'boolean') missing.push('recurring boolean');
  const active = bots.filter((bot) => !bot.paused);
  const assessments = request.assessments;
  validateComparisons(request, bots, active, assessments, missing);
  if (missing.length) return hold('Evidence is incomplete or contradictory', [...new Set(missing)]);
  const eligible = assessments
    .filter((item) => item.disposition !== 'unsuitable')
    .filter((item) =>
      ['independence', 'clientBoundary'].every(
        (field) => !request[field].required || request[field].compatibleBotIds.includes(item.botId)
      )
    );
  if (eligible.length) {
    const rank = { owns: 0, skill: 1, delegate: 2 };
    const bestRank = Math.min(...eligible.map((item) => rank[item.disposition]));
    const preferred = eligible.filter((item) => rank[item.disposition] === bestRank);
    const chosen = request.targetBotId
      ? preferred.find((item) => item.botId === request.targetBotId)
      : preferred.length === 1
        ? preferred[0]
        : undefined;
    if (!chosen)
      return hold(
        'Multiple suitable roles or incompatible target require an explicit grounded selection',
        ['targetBotId selected from eligible role assessments']
      );
    const bot = active.find((bot) => bot.id === chosen.botId);
    const decision = chosen.disposition === 'owns' ? 'reuse' : chosen.disposition;
    return {
      schemaVersion: 1,
      decision,
      reasons: [
        `${bot.name}: ${chosen.reason}`,
        'All active roles were compared; applicable boundaries permit this role.'
      ],
      missingEvidence: [],
      nextStep: `Canon should prepare the scoped ${decision} handoff to ${bot.name}; preserve owner approval and permissions.`,
      targetBotId: bot.id,
      owner: { id: bot.id, name: bot.name }
    };
  }
  if (request.targetBotId)
    return hold('Selected role is unsuitable or violates a boundary', [
      'compatible target or corrected assessment'
    ]);
  if (!request.recurring)
    return hold('One-off work does not justify a standing bot', [
      'bounded delegation plan that preserves independence and client scope'
    ]);
  for (const field of [
    'recurrenceEvidence',
    'responsibility',
    'audience',
    'permissionBoundary',
    'scope',
    'success',
    'retire',
    'proposedName',
    'trigger',
    'output'
  ])
    if (!filled(request[field])) missing.push(field);
  if (missing.length)
    return hold('A standing owner needs concrete evidence and operating limits', missing);
  if (
    !/^[\p{L}\p{N}][\p{L}\p{N} .'-]{0,47}$/u.test(request.proposedName) ||
    bots.some((bot) => bot.name.trim().toLowerCase() === request.proposedName.trim().toLowerCase())
  )
    return hold('Proposed name is invalid or already present', [
      'unique name-only bot name (1–48 characters)'
    ]);
  if (/[\r\n]/.test(request.responsibility) || request.responsibility.length > 240)
    return hold('Purpose must be one line, at most 240 characters', ['concise responsibility']);
  return {
    schemaVersion: 1,
    decision: 'propose_bot',
    reasons: [
      'Recurring work has evidence, concrete operating limits, and no compatible existing owner after all active roles were compared.'
    ],
    missingEvidence: [],
    nextStep:
      'Canon should present this plain proposal through the owner’s native Orca approval card. Only the owner can approve creation. Read back the complete scoped contract in SOUL before the first operational assignment. This CLI performs no mutations.',
    proposal: buildProposal(request)
  };
}

// Native card fields retain every operating constraint. The optional SOUL copy
// repeats the exact same content; an adapter may not drop the other fields.
function buildProposal(request) {
  const line = (field) => `${field}: ${request[field].trim()}`;
  const watches = ['trigger', 'recurrenceEvidence'].map(line).join('\n');
  const boundaries = ['independence', 'clientBoundary'].map((field) => {
    const boundary = request[field];
    return `${field}: required=${boundary.required}${boundary.required ? `; ${boundary.reason.trim()}` : ''}`;
  });
  const does = [
    ...['scope', 'permissionBoundary'].map(line),
    ...boundaries,
    'First run: read back this scoped contract in SOUL before any operational assignment.'
  ].join('\n');
  const reports = ['output', 'audience', 'success', 'retire'].map(line).join('\n');
  const purpose = request.responsibility.trim();
  return {
    name: request.proposedName.trim(),
    purpose,
    watches,
    does,
    reports,
    soul: [purpose, watches, does, reports].join('\n')
  };
}

function parseOptions(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];
    if (!['--request', '--roster'].includes(flag) || !value || options[flag]) {
      throw new Error('Use --request file and optional --roster file; see --help');
    }
    options[flag] = value;
  }
  if (!options['--request']) throw new Error('--request is required; see --help');
  return options;
}

function loadRoster(fixturePath) {
  if (fixturePath) return JSON.parse(readFileSync(fixturePath, 'utf8'));
  const result = spawnSync('orca', ['bot', 'list', '--json'], {
    encoding: 'utf8',
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024
  });
  if (result.error || result.status !== 0) {
    throw new Error(
      'Live roster unavailable; retry Orca connectivity. No empty-roster inference was made'
    );
  }
  const roster = JSON.parse(result.stdout);
  if (roster?.ok !== true || !roster.result || !Array.isArray(roster.result.unreachable)) {
    throw new Error('Live roster envelope lacks explicit reachable-source evidence');
  }
  return roster;
}

export function main(args) {
  if (args.includes('--help')) {
    console.log(
      'Usage: node decide.mjs --request request.json|- [--roster roster.json]\nCanon supplies interpreted evidence, not a user form. Default roster: orca bot list --json (requires ok:true, result.bots and result.unreachable:[]). Fixtures accept an array or {bots:[]}; an explicit empty fixture asserts a complete reachable roster. Use --request - for stdin.\nRequest: work, recurring, independence/clientBoundary {required, reason?, compatibleBotIds?}, assessments [{botId, disposition: owns|skill|delegate|unsuitable, reason}], optional targetBotId. Optional history: nonempty [{assignment,kind:assignment|followup,sessionId,eventId}] with canonical full CTX UUIDs; assignment is a stable interpreted job-occurrence key. History derives recurrence from at least two distinct initiating assignment keys, overriding recurring/recurrenceEvidence; citations remain in historyEvidence outside the proposal.\nStanding owner also needs recurrenceEvidence, responsibility, audience, permissionBoundary, scope, success, retire, proposedName, trigger, output.\nOutput is advisory JSON; proposal {name,purpose,watches,does,reports,soul} is plain data for the owner-approved native card. No bot creation.'
    );
    return;
  }
  try {
    const options = parseOptions(args);
    const input = options['--request'] === '-' ? 0 : options['--request'];
    const request = JSON.parse(readFileSync(input, 'utf8'));
    const roster = loadRoster(options['--roster']);
    const result = assess(request, roster);
    console.log(JSON.stringify(result, null, 2));
    if (result.decision === 'hold') process.exitCode = 2;
  } catch (error) {
    console.log(JSON.stringify(hold(`Input or roster unavailable: ${error.message}`), null, 2));
    process.exitCode = 2;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2));
