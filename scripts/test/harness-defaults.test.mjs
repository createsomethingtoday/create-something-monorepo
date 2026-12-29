import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
const servers = (file) => JSON.parse(read(file)).mcpServers;

test('project defaults need no local build or client-specific credentials', () => {
  const defaults = servers('.mcp.json');
  assert.deepEqual(Object.keys(defaults).sort(), ['context7', 'linear', 'mobbin', 'stripe']);
  for (const server of Object.values(defaults)) {
    assert.equal(server.type, 'http');
    assert.equal(new URL(server.url).protocol, 'https:');
    assert.equal(server.headers, undefined);
  }
});

test('optional integrations can be selected independently without shadowing defaults', () => {
  const names = new Set(Object.keys(servers('.mcp.json')));
  const dir = 'config/mcp-profiles/';
  const files = readdirSync(new URL('../../' + dir, import.meta.url)).filter((f) =>
    f.endsWith('.json')
  );
  for (const file of files) {
    const profile = servers(dir + file);
    const name = file.slice(0, -5);
    assert.deepEqual(Object.keys(profile), [name]);
    assert(!names.has(name));
    names.add(name);
    const server = profile[name];
    if (name === 'webflow') {
      assert.deepEqual(server, { command: 'node', args: ['./packages/webflow-mcp/dist/index.js'] });
    } else {
      assert.equal(server.type, 'http');
      assert.equal(new URL(server.url).protocol, 'https:');
      const variable = {
        'morgan-c3-management': 'CS_HUB_MORGAN_YOUNG_C3_MANAGEMENT_API_TOKEN',
        postman: 'POSTMAN_API_KEY'
      }[name];
      assert.deepEqual(
        server.headers,
        variable ? { Authorization: 'Bearer ${' + variable + '}' } : undefined
      );
    }
  }
  assert.deepEqual([...names].sort(), [
    'context7',
    'half-dozen-youtube-sync',
    'linear',
    'mobbin',
    'morgan-c3-management',
    'notion-halfdozen-create-something',
    'postman',
    'stripe',
    'webflow'
  ]);
});

test('router names the checkout path and all five specialist entries exist', () => {
  const router = read('.agents/skills/canon-work/SKILL.md');
  assert.match(router, /\.agents\/skills\/<name>\/SKILL.md/);
  assert.match(router, /Prefer that checkout over a same-name global copy/);
  for (const name of ['cs-build', 'cs-design', 'cs-release', 'cs-context', 'cs-retro']) {
    assert.match(read(`.agents/skills/${name}/SKILL.md`), new RegExp(`^name: ${name}$`, 'm'));
  }
});
