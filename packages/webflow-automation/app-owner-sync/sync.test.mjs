// node --test sync.test.mjs — no network: fake `uvx` on PATH, sync.mjs run with --check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync } from 'node:fs';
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
