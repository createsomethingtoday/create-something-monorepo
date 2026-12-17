import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CALLER_KEY_HEADER,
  START_LIMIT,
  START_LIMIT_WINDOW_MS,
  StartLimitDurableObject,
  hasCallerKey,
  isStartRequest,
  rateLimitedResponse,
  startLimitMode,
  startRateLimited,
} from '../src/start-limit.js';

// The start limit must: count only requests that begin work, refuse start
// eleven from one address in one minute, never count a caller that holds the
// shared key, and never block when it is off, in shadow mode, or broken.

/** In-memory copy of the Durable Object storage calls the limiter uses. */
function memoryState() {
  const data = new Map();
  const state = {
    alarmAt: null,
    storage: {
      get: async (key) => data.get(key),
      put: async (key, value) => void data.set(key, value),
      setAlarm: async (at) => void (state.alarmAt = at),
      deleteAll: async () => void data.clear(),
    },
    data,
  };
  return state;
}

/** A namespace that keeps one object for each name, as the platform does. */
function memoryNamespace() {
  const objects = new Map();
  return {
    names: () => [...objects.keys()],
    object: (name) => objects.get(name),
    idFromName: (name) => name,
    get(name) {
      if (!objects.has(name)) {
        const state = memoryState();
        objects.set(name, { state, instance: new StartLimitDurableObject(state) });
      }
      const { instance } = objects.get(name);
      return { fetch: (url, init) => instance.fetch(new Request(url, init)) };
    },
  };
}

const request = (address, headers = {}) =>
  new Request('https://gsap-validation-worker.example/crawlWebsite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(address ? { 'cf-connecting-ip': address } : {}), ...headers },
  });

const KEY = 'test-caller-key';
const body = { url: 'https://fixture.webflow.io/' };

// Mode.
assert.equal(startLimitMode({}), 'off');
assert.equal(startLimitMode({ GSAP_START_LIMIT_MODE: ' On ' }), 'on');
assert.equal(startLimitMode({ GSAP_START_LIMIT_MODE: 'shadow' }), 'shadow');
assert.equal(startLimitMode({ GSAP_START_LIMIT_MODE: 'true' }), 'off', 'an unknown value must not turn the limit on');

// Which requests begin work.
for (const path of ['/validateGsap', '/api/gsapValidation', '/validateGsapUsage', '/api/validateGsapUsage', '/crawlWebsite', '/api/crawlWebsite']) {
  assert.equal(isStartRequest(path, body), true, `${path} begins work`);
}
assert.equal(isStartRequest('/crawlWebsite', { instanceId: 'abc' }), false, 'a poll of a queued crawl is not a start');
assert.equal(isStartRequest('/validateGsap', { instanceId: 'abc' }), true, 'instanceId has no meaning outside the crawl route');
assert.equal(isStartRequest('/', body), false);
assert.equal(isStartRequest('/unknown', body), false);

// Caller key.
assert.equal(await hasCallerKey(request('203.0.113.1', { [CALLER_KEY_HEADER]: KEY }), { GSAP_CALLER_KEY: KEY }), true);
assert.equal(await hasCallerKey(request('203.0.113.1', { [CALLER_KEY_HEADER]: 'wrong' }), { GSAP_CALLER_KEY: KEY }), false);
assert.equal(await hasCallerKey(request('203.0.113.1'), { GSAP_CALLER_KEY: KEY }), false);
assert.equal(await hasCallerKey(request('203.0.113.1', { [CALLER_KEY_HEADER]: KEY }), {}), false, 'no secret set: no request holds the key');
assert.equal(await hasCallerKey(request('203.0.113.1', { [CALLER_KEY_HEADER]: '' }), { GSAP_CALLER_KEY: '' }), false, 'an empty secret matches nothing');

// On: start eleven from one address is refused; a second address has its own count.
{
  const env = { GSAP_START_LIMIT_MODE: 'on', START_LIMIT_DO: memoryNamespace(), GSAP_CALLER_KEY: KEY };
  for (let start = 1; start <= START_LIMIT; start += 1) {
    assert.equal(await startRateLimited(request('203.0.113.7'), env, '/crawlWebsite', body), false, `start ${start} is allowed`);
  }
  assert.equal(await startRateLimited(request('203.0.113.7'), env, '/crawlWebsite', body), true, 'start eleven is refused');
  assert.equal(await startRateLimited(request('203.0.113.7'), env, '/validateGsap', body), true, 'the count covers every start route');
  assert.equal(await startRateLimited(request('203.0.113.8'), env, '/crawlWebsite', body), false, 'another address is not affected');

  // A refused start is not counted, so the stored list stays at the limit.
  const [name] = env.START_LIMIT_DO.names();
  assert.match(name, /^start-limit:[0-9a-f]{64}$/, 'the object name holds a digest, not the address');
  assert.equal(env.START_LIMIT_DO.object(name).state.data.get('starts').length, START_LIMIT);

  // A poll is never limited, and the key holder is never limited or counted.
  assert.equal(await startRateLimited(request('203.0.113.7'), env, '/crawlWebsite', { instanceId: 'abc' }), false);
  assert.equal(await startRateLimited(request('203.0.113.7', { [CALLER_KEY_HEADER]: KEY }), env, '/crawlWebsite', body), false);
  assert.equal(env.START_LIMIT_DO.object(name).state.data.get('starts').length, START_LIMIT);

  // After the window, the alarm empties the storage and the address can start again.
  const { state, instance } = env.START_LIMIT_DO.object(name);
  assert.ok(state.alarmAt > Date.now() && state.alarmAt <= Date.now() + START_LIMIT_WINDOW_MS);
  await instance.alarm();
  assert.equal(await startRateLimited(request('203.0.113.7'), env, '/crawlWebsite', body), false);
}

// Old starts leave the window without the alarm.
{
  const state = memoryState();
  const instance = new StartLimitDurableObject(state);
  const old = Date.now() - START_LIMIT_WINDOW_MS - 1;
  state.data.set('starts', Array.from({ length: START_LIMIT }, () => old));
  const response = await instance.fetch(
    new Request('https://internal/start-limit', { method: 'POST', body: JSON.stringify({ limit: START_LIMIT, windowMs: START_LIMIT_WINDOW_MS }) }),
  );
  assert.deepEqual(await response.json(), { limited: false });
  assert.equal(state.data.get('starts').length, 1);
  assert.equal((await instance.fetch(new Request('https://internal/other', { method: 'POST' }))).status, 404);
  assert.equal((await instance.fetch(new Request('https://internal/start-limit'))).status, 404);
}

// Off: nothing is counted.
{
  const env = { START_LIMIT_DO: memoryNamespace() };
  for (let start = 0; start < START_LIMIT + 5; start += 1) {
    assert.equal(await startRateLimited(request('203.0.113.9'), env, '/crawlWebsite', body), false);
  }
  assert.deepEqual(env.START_LIMIT_DO.names(), []);
}

// Shadow: counts and logs, never refuses, and the log line holds no address.
{
  const env = { GSAP_START_LIMIT_MODE: 'shadow', START_LIMIT_DO: memoryNamespace() };
  const lines = [];
  const log = console.log;
  console.log = (line) => lines.push(line);
  try {
    for (let start = 0; start < START_LIMIT + 2; start += 1) {
      assert.equal(await startRateLimited(request('203.0.113.10'), env, '/crawlWebsite', body), false);
    }
  } finally {
    console.log = log;
  }
  assert.deepEqual(lines, Array(2).fill(JSON.stringify({ event: 'start_limit_shadow', path: '/crawlWebsite' })));
}

// Never block when the limiter cannot decide.
{
  const on = { GSAP_START_LIMIT_MODE: 'on' };
  assert.equal(await startRateLimited(request(null), { ...on, START_LIMIT_DO: memoryNamespace() }, '/crawlWebsite', body), false, 'no address');
  assert.equal(await startRateLimited(request('203.0.113.11'), on, '/crawlWebsite', body), false, 'no binding');
  const broken = (fetch) => ({ ...on, START_LIMIT_DO: { idFromName: (name) => name, get: () => ({ fetch }) } });
  assert.equal(await startRateLimited(request('203.0.113.11'), broken(async () => { throw new Error('down'); }), '/crawlWebsite', body), false, 'counter throws');
  assert.equal(await startRateLimited(request('203.0.113.11'), broken(async () => new Response('no', { status: 500 })), '/crawlWebsite', body), false, 'counter answers 500');
  assert.equal(await startRateLimited(request('203.0.113.11'), broken(async () => new Response('not json')), '/crawlWebsite', body), false, 'counter answers no JSON');
  assert.equal(await startRateLimited(request('203.0.113.11'), broken(async () => Response.json({ limited: 'yes' })), '/crawlWebsite', body), false, 'only true refuses');
}

// The 429 answer.
{
  const response = rateLimitedResponse({ 'Access-Control-Allow-Origin': 'https://webflow.com' });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '60');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://webflow.com');
  const answer = await response.json();
  assert.equal(answer.reason, 'rate_limited');
  assert.equal(typeof answer.error, 'string');
}

// The worker must call the limiter after it reads the body and before any route does work,
// export the object class, and the config must bind it with a mode that never refuses a run.
{
  const worker = fs.readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  const parse = worker.indexOf('requestData = await request.json();');
  const check = worker.indexOf('if (await startRateLimited(request, env, path, requestData)) {');
  const firstRoute = worker.indexOf('return await handleGsapValidation(requestData, env, ctx, corsHeaders);');
  assert.ok(parse !== -1 && check !== -1 && firstRoute !== -1, 'router markers not found');
  assert.ok(parse < check && check < firstRoute, 'the limit check must sit between the body parse and the first route');
  assert.match(worker, /export \{[^}]*\bStartLimitDurableObject\b[^}]*\}/);

  const config = fs.readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.match(config, /^GSAP_START_LIMIT_MODE = "(off|shadow|on)"$/m, 'the committed mode is a valid value: any other text reads as off');
  assert.match(config, /name = "START_LIMIT_DO"\nclass_name = "StartLimitDurableObject"/);
  assert.match(config, /new_sqlite_classes = \["StartLimitDurableObject"\]/);
  assert.doesNotMatch(config, /GSAP_CALLER_KEY\s*=/, 'the caller key is a secret, never a config value');
}

console.log('start limit: all checks passed');
