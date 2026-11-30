import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';

// Exercise the actual SvelteKit routes and real NBA upstream, without fixtures.
const root = fileURLToPath(new URL('../', import.meta.url));
const origin = 'http://127.0.0.1:5197';
let server;
let output = '';
before(async () => {
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'dev', '--host', '127.0.0.1', '--port', '5197', '--strictPort'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', (chunk) => { output += chunk; });
  server.stderr.on('data', (chunk) => { output += chunk; });
  for (let attempt = 0; attempt < 120; attempt++) {
    if (server.exitCode !== null) throw new Error(output);
    if (output.includes(origin)) {
      try {
        if ((await fetch(origin + '/robots.txt')).ok) return;
      } catch {}
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('Local SvelteKit server did not start: ' + output);
});
after(async () => {
  if (server && server.exitCode === null) {
    server.kill('SIGTERM');
    await once(server, 'exit');
  }
});

for (const view of ['', '/clutch', '/defensive-impact', '/duo-synergy', '/league-insights', '/overtime', '/pace', '/shot-network']) {
  test('legacy entry preserves the NBA destination and query: ' + (view || '/'), async () => {
    const query = '?date=2026-06-13&gameId=0042500405';
    const response = await fetch(origin + '/experiments/nba-live' + view + query, { redirect: 'manual' });
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('location'), '/data/nba' + view + query);
  });
}
test('unknown legacy views remain 404', async () => {
  assert.equal((await fetch(origin + '/experiments/nba-live/not-a-view', { redirect: 'manual' })).status, 404);
});
test('the original entry reaches the real NBA Analytics page', async () => {
  const response = await fetch(origin + '/experiments/nba-live', { signal: AbortSignal.timeout(60000) });
  assert.equal(response.status, 200);
  assert.equal(new URL(response.url).pathname, '/data/nba');
  const html = await response.text();
  assert.match(html, /NBA Analytics/);
  assert.match(html, /Jump to date/);
  assert.match(html, /How this works/);
  assert.doesNotMatch(html, /Internal Error/);
});

for (const [view, marker] of [['duo-synergy', 'Detailed Stats'], ['defensive-impact', 'Expected vs Actual'], ['shot-network', 'Network Summary']]) {
  test('legacy deep link loads real archived analysis: ' + view, async () => {
    const response = await fetch(origin + '/experiments/nba-live/' + view + '?gameId=0042500405&date=2026-06-13', { signal: AbortSignal.timeout(60000) });
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, new RegExp(marker));
    assert.doesNotMatch(html, /No game selected|Internal Error|Failed to fetch/);
  });
}
