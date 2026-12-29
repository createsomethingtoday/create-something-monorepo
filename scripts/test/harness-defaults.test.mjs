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
        'notion-halfdozen-create-something': 'HALFDOZEN_NOTION_BEARER_TOKEN',
        'half-dozen-youtube-sync': 'HALFDOZEN_YOUTUBE_SYNC_MCP_BEARER_TOKEN',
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

test('Zed coordinates through Linear while retaining Ground verification', () => {
  const instructions = read('.zed/AGENTS.md');
  assert.match(instructions, /pnpm linear:ready/);
  assert.match(instructions, /pnpm linear:claim -- --issue CRE-123/);
  assert.doesNotMatch(instructions, /\b(?:lm|bd)\s|loom_|\.(?:loom|beads)\//i);
  assert.match(instructions, /ground find-duplicates/);
  assert.match(instructions, /ground_count_uses/);
  assert.match(instructions, /ground_check_connections/);
  assert.match(instructions, /ground_compare/);
});

test('CSS Canon examples use current exported package paths', () => {
  const skill = read('.claude/skills/css-canon/SKILL.md');
  const canon = JSON.parse(read('packages/canon/package.json'));
  assert.doesNotMatch(skill, /(?:packages\/components|@create-something\/components)/);
  assert.match(skill, /packages\/canon\/src\/lib\/styles\/tokens\.css/);
  const references = [...skill.matchAll(/@create-something\/canon(\/[a-zA-Z0-9./-]+)/g)];
  const imports = new Set(references.map(([, subpath]) => subpath));
  for (const expected of ['/styles/tokens.css', '/styles/canon.css', '/styles/vertical-base.css', '/interactive']) {
    assert(imports.has(expected), expected);
  }
  for (const [, subpath] of references) {
    assert(Object.hasOwn(canon.exports, '.' + subpath), `Canon must export ${subpath}`);
  }
  assert.match(skill, /LiquidGlass, LiquidGlassIcon, IntegrationFlow/);
});

test('draft work skips promotion guidance and keeps specialist sources available', () => {
  const router = read('.agents/skills/canon-work/SKILL.md');
  assert.match(router, /skip.*cs-release.*draft/i);
  for (const name of ['cs-build', 'cs-design', 'cs-release', 'cs-context', 'cs-retro']) {
    assert(router.includes(name));
  }
});

test('bounded RLM guidance distinguishes partial coverage from a complete result', () => {
  const skill = read('.claude/skills/rlm-patterns.md');
  for (const term of ['max_sub_calls', 'max_iterations', 'FINAL_VAR', 'llm_query', 'partial']) {
    assert(skill.includes(term), term);
  }
  assert(!skill.includes('relevant[:10]'));
});

test('domain comparison covers each condition with one bit per criterion', () => {
  const fixture = (name) => JSON.parse(read(`evals/harness-ablation/domain/${name}.json`));
  const results = fixture('results');
  const transfer = fixture('transfer');
  const cases = fixture('cases');
  assert.equal(new Set(cases.map(({ id }) => id)).size, 8);
  for (const { id, fields, keys } of cases) {
    assert.equal(fields.length, 8);
    assert.equal(keys.length, fields.length);
    assert.equal(transfer[id].checks.length, 5);
    const arms = ['none', 'short', 'full'];
    if (['context7-docs', 'rlm-patterns'].includes(id)) arms.push('proposed');
    assert.deepEqual(Object.keys(results[id]).sort(), arms.sort());
    for (const { raw, transfer: open } of Object.values(results[id])) {
      assert.equal(raw.length, 3);
      assert.equal(open.length, 2);
      for (const bits of raw) assert.match(bits, /^[01]{8}$/);
      for (const bits of open) assert.match(bits, /^[01]{5}$/);
    }
  }
});

test('Linear API-key alternative keeps the OAuth endpoint and references only the environment', () => {
  const { linear } = servers('.mcp.json');
  assert.equal(linear.url, 'https://mcp.linear.app/mcp');
  assert.deepEqual(servers('config/mcp-auth/linear.json'), {
    linear: { ...linear, headers: { Authorization: 'Bearer ${LINEAR_API_KEY}' } }
  });
});
