// node --test sync.test.mjs — no network: fake `uvx` on PATH, sync.mjs run with --check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, existsSync, readdirSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'aos-'));
const calls = join(dir, 'calls.log');
// Fake uvx: logs the authenticator; PAT_MODE decides how the PAT attempt ends.
writeFileSync(join(dir, 'uvx'), `#!/bin/bash
a="$*"; case "$a" in *PROGRAMMATIC*) m=pat;; *) m=sso;; esac
echo $m >> "${calls}"
if [ $m = pat ] && [ "$FAKE_PAT" = auth ]; then echo "250001: Incorrect username or password was specified." >&2; exit 1; fi
if [ $m = pat ] && [ "$FAKE_PAT" = query ]; then echo "SQL compilation error" >&2; exit 1; fi
echo '[{"CLIENT_ID":"x"}]'
`);
chmodSync(join(dir, 'uvx'), 0o755);

const id = (p, c) => p + c.repeat(14); // built at run time: no id-shaped literals in the repo
const ASSET_KEYS = ['name', 'clientId', 'workspaceId', 'workspaceIdOverride', 'wfEmailOverride'];
const schema = JSON.stringify({
  base: id('app', 'A'), tables: { assets: id('tbl', 'A') },
  assetFields: Object.fromEntries(ASSET_KEYS.map((k) => [k, id('fld', 'A')])),
});
const run = (env) => spawnSync('node', [join(HERE, 'sync.mjs'), '--check'], {
  encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir, SNOWFLAKE_USER: 'u', ...env },
});

test('example schema fails validation', () => {
  const r = run({ APP_OWNER_SYNC_SCHEMA: readFileSync(join(HERE, 'schema.example.json'), 'utf8') });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /schema invalid.*base \(expected app/);
});
test('missing schema fails closed', () => {
  const r = run({});
  assert.equal(r.status, 1);
  assert.match(r.stderr, /schema unavailable/);
});
test('missing key is named', () => {
  const s = JSON.parse(schema); delete s.assetFields.wfEmailOverride;
  const r = run({ APP_OWNER_SYNC_SCHEMA: JSON.stringify(s) });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /assetFields\.wfEmailOverride \(missing\)/);
});
test('rejected PAT retries once with SSO', () => {
  writeFileSync(calls, '');
  const r = run({ APP_OWNER_SYNC_SCHEMA: schema, SNOWFLAKE_PAT: 't', FAKE_PAT: 'auth' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /PAT rejected; using cached SSO/);
  assert.equal(readFileSync(calls, 'utf8'), 'pat\nsso\n');
});
test('query error is not retried', () => {
  writeFileSync(calls, '');
  const r = run({ APP_OWNER_SYNC_SCHEMA: schema, SNOWFLAKE_PAT: 't', FAKE_PAT: 'query' });
  assert.notEqual(r.status, 0);
  assert.equal(readFileSync(calls, 'utf8'), 'pat\n');
});

test('schema with old extra keys (creators table, creatorFields) still loads', () => {
  const s = JSON.parse(schema);
  s.tables.creators = id('tbl', 'B');
  s.assetFields.creator = id('fld', 'A');
  s.creatorFields = Object.fromEntries(['wfEmail', 'wfUserId', 'workspaceIdOverride'].map((k) => [k, id('fld', 'A')]));
  const r = run({ APP_OWNER_SYNC_SCHEMA: JSON.stringify(s) });
  assert.equal(r.status, 0, r.stderr);
});

// Dry run with a stubbed Airtable fetch (no network). The stub records every requested URL.
const ws = (c) => c.repeat(24);
const F = Object.fromEntries(ASSET_KEYS.map((k, i) => [k, id('fld', String.fromCharCode(97 + i))]));
const planSchema = JSON.stringify({
  base: id('app', 'A'), tables: { assets: id('tbl', 'A') },
  assetFields: F,
});
function dryRun(assetRows, ownerRows) {
  const tmp = mkdtempSync(join(tmpdir(), 'aos-plan-'));
  const urlLog = join(tmp, 'urls.log');
  writeFileSync(join(tmp, 'stub.mjs'), `
import { appendFileSync } from 'node:fs';
const pages = ${JSON.stringify({ [id('tbl', 'A')]: assetRows })};
globalThis.fetch = async (url) => {
  appendFileSync(${JSON.stringify(urlLog)}, String(url) + '\\n');
  const t = Object.keys(pages).find((k) => String(url).includes('/' + k + '?'));
  if (!t) return { ok: false, status: 404, text: async () => 'unexpected table' };
  return { ok: true, status: 200, json: async () => ({ records: pages[t] }) };
};`);
  writeFileSync(join(tmp, 'owners.json'), JSON.stringify(ownerRows));
  // Run a copy in the temp directory, so the plan file goes there and the package's runs/ is not touched.
  copyFileSync(join(HERE, 'sync.mjs'), join(tmp, 'sync.mjs'));
  const r = spawnSync('node', ['--import', join(tmp, 'stub.mjs'), join(tmp, 'sync.mjs'), '--owners', join(tmp, 'owners.json')], {
    encoding: 'utf8', cwd: tmp, env: { PATH: process.env.PATH, HOME: tmp, AIRTABLE_API_KEY: 'dummy', APP_OWNER_SYNC_SCHEMA: planSchema },
  });
  const runs = join(tmp, 'runs');
  const files = existsSync(runs) ? readdirSync(runs).filter((n) => n.startsWith('plan-')) : [];
  const newest = files.sort().pop();
  const plan = newest ? JSON.parse(readFileSync(join(runs, newest), 'utf8')) : null;
  const urls = existsSync(urlLog) ? readFileSync(urlLog, 'utf8').split('\n').filter(Boolean) : [];
  rmSync(tmp, { recursive: true, force: true });
  return { r, plan, urls };
}
const asset = (n, cid, fields = {}) => ({ id: id('rec', n), fields: { [F.name]: 'app ' + n, [F.clientId]: cid, ...fields } });
const owner = (cid, w, e) => ({ CLIENT_ID: cid, OWNER_WORKSPACE_ID: ws(w), OWNER_TYPE: 'Workspace', WS_OWNER_USER_ID: ws('b'), WS_OWNER_EMAIL: e, WS_OWNER_DELETED: false });

test('dry run requests only the assets table, never creators', () => {
  const { r, urls } = dryRun([asset('1', 'c1')], [owner('c1', 'a', 'a@example.com')]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(urls.length > 0);
  assert.ok(urls.every((u) => u.includes('/' + id('tbl', 'A') + '?')), urls.join('\n'));
});
test('plan has no creator keys', () => {
  const { r, plan } = dryRun([asset('1', 'c1')], [owner('c1', 'a', 'a@example.com')]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(Object.keys(plan).sort(), ['assetEmailOverrideFix', 'assetWorkspaceOverride', 'conflicts', 'unmatched']);
  assert.ok(!('creatorUserId' in plan) && !('creatorEmail' in plan));
  assert.doesNotMatch(r.stdout, /creator/i);
});
test('workspace override is planned when the live owner workspace differs', () => {
  const { r, plan } = dryRun([asset('1', 'c1', { [F.workspaceId]: ws('d') })], [owner('c1', 'a', 'a@example.com')]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(plan.assetWorkspaceOverride.map((x) => [x.from, x.to]), [[ws('d'), ws('a')]]);
});
test('email-override fix is planned when the field holds a URL', () => {
  const { r, plan } = dryRun([asset('1', 'c1', { [F.workspaceId]: ws('a'), [F.wfEmailOverride]: 'https://example.com' })], [owner('c1', 'a', 'a@example.com')]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(plan.assetWorkspaceOverride.length, 0);
  assert.deepEqual(plan.assetEmailOverrideFix.map((x) => x.to), ['a@example.com']);
});
