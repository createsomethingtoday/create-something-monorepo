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
const schema = JSON.stringify({
  base: id('app', 'A'), tables: { assets: id('tbl', 'A'), creators: id('tbl', 'B') },
  assetFields: Object.fromEntries(['name', 'clientId', 'creator', 'workspaceId', 'workspaceIdOverride', 'wfEmailLookup', 'wfEmailOverride', 'wfUserIdLookup', 'status'].map((k) => [k, id('fld', 'A')])),
  creatorFields: Object.fromEntries(['wfEmail', 'wfUserId', 'workspaceIdOverride'].map((k) => [k, id('fld', 'A')])),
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
  const s = JSON.parse(schema); delete s.assetFields.status;
  const r = run({ APP_OWNER_SYNC_SCHEMA: JSON.stringify(s) });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /assetFields\.status \(missing\)/);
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

// Creator-level identity: dry run with a stubbed Airtable fetch (no network).
const ws = (c) => c.repeat(24), uid = (c) => c.repeat(24);
const F = Object.fromEntries(['name', 'clientId', 'creator', 'workspaceId', 'workspaceIdOverride', 'wfEmailLookup', 'wfEmailOverride', 'wfUserIdLookup', 'status', 'wfEmail', 'wfUserId'].map((k, i) => [k, id('fld', String.fromCharCode(97 + i))]));
const planSchema = JSON.stringify({
  base: id('app', 'A'), tables: { assets: id('tbl', 'A'), creators: id('tbl', 'B') },
  assetFields: Object.fromEntries(['name', 'clientId', 'creator', 'workspaceId', 'workspaceIdOverride', 'wfEmailLookup', 'wfEmailOverride', 'wfUserIdLookup', 'status'].map((k) => [k, F[k]])),
  creatorFields: { wfEmail: F.wfEmail, wfUserId: F.wfUserId, workspaceIdOverride: id('fld', 'z') },
});
function dryRun(assetRows, creatorRows, ownerRows) {
  const tmp = mkdtempSync(join(tmpdir(), 'aos-plan-'));
  writeFileSync(join(tmp, 'stub.mjs'), `
const pages = ${JSON.stringify({ [id('tbl', 'A')]: assetRows, [id('tbl', 'B')]: creatorRows })};
globalThis.fetch = async (url) => {
  const t = Object.keys(pages).find((k) => String(url).includes('/' + k + '?'));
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
  rmSync(tmp, { recursive: true, force: true });
  return { r, plan };
}
const asset = (n, cid, creator) => ({ id: id('rec', n), fields: { [F.name]: 'app ' + n, [F.clientId]: cid, [F.creator]: [creator] } });
const creatorRow = (fields = {}) => ({ id: id('rec', 'C'), fields });
const owner = (cid, w, u, e) => ({ CLIENT_ID: cid, OWNER_WORKSPACE_ID: ws(w), OWNER_TYPE: 'Workspace', WS_OWNER_USER_ID: uid(u), WS_OWNER_EMAIL: e, WS_OWNER_DELETED: false });
const cr = id('rec', 'C');

test('creator with one live owner and empty fields is filled', () => {
  const { r, plan } = dryRun([asset('1', 'c1', cr), asset('2', 'c2', cr)], [creatorRow()], [owner('c1', 'a', 'b', 'a@example.com'), owner('c2', 'a', 'b', 'a@example.com')]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /creatorUserId: 1,\s+creatorEmail: 1,/);
  assert.equal(plan.conflicts.length, 0);
});
test('creator spanning workspaces gets nothing, even with a majority owner', () => {
  const { r, plan } = dryRun([asset('1', 'c1', cr), asset('2', 'c2', cr), asset('3', 'c3', cr)], [creatorRow()],
    [owner('c1', 'a', 'b', 'b@example.com'), owner('c2', 'a', 'b', 'b@example.com'), owner('c3', 'c', 'd', 'a@example.com')]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /creatorUserId: 0,\s+creatorEmail: 0,/);
  assert.deepEqual(plan.conflicts.map((c) => c.reason), ['creator spans workspaces']);
});
test('creator with an app of unknown ownership gets nothing', () => {
  const { r, plan } = dryRun([asset('1', 'c1', cr), asset('2', 'c9', cr)], [creatorRow()], [owner('c1', 'a', 'b', 'b@example.com')]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /creatorUserId: 0,\s+creatorEmail: 0,/);
  assert.deepEqual(plan.conflicts.map((c) => c.reason), ['creator has an app with unresolved ownership']);
});
test('creator whose existing user id differs gets no email', () => {
  const { r, plan } = dryRun([asset('1', 'c1', cr)], [creatorRow({ [F.wfUserId]: uid('e') })], [owner('c1', 'a', 'b', 'a@example.com')]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /creatorUserId: 0,\s+creatorEmail: 0,/);
  assert.deepEqual(plan.conflicts.map((c) => c.reason), ['creator identity differs from live owner']);
});
test('creator whose existing email differs (any case) gets no user id', () => {
  const { r, plan } = dryRun([asset('1', 'c1', cr)], [creatorRow({ [F.wfEmail]: 'Other@Example.com' })], [owner('c1', 'a', 'b', 'a@example.com')]);
  assert.match(r.stdout, /creatorUserId: 0,\s+creatorEmail: 0,/);
  assert.equal(plan.conflicts.length, 1);
});
