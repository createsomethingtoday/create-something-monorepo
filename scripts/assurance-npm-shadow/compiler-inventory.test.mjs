import test from 'node:test';
import assert from 'node:assert/strict';
import { assessCompilerInventory } from './compiler-inventory.mjs';
import { artifactInput, fixtureNow, manifestEntry, sha256 } from './npm-artifact-fixtures.mjs';

const inventory = { schemaVersion: 'workflow_compiler_package_inventory.v1',
  packageVersion: '0.5.1', files: ['dist/index.js', 'package.json'] };
const json = JSON.stringify(inventory, null, 2) + '\n';
function fixture(bytes = json, version = '0.5.1') {
  const { candidate, artifactBytes } = artifactInput([manifestEntry({ version }),
    { path: 'package/dist/', type: '5' }, { path: 'package/dist/index.js', data: 'synthetic' }]);
  const inventoryBytes = Buffer.from(bytes);
  return { candidate: { ...candidate, version, inventorySha256: sha256(inventoryBytes) }, artifactBytes, inventoryBytes };
}
function check(input, expected = false) {
  const result = assessCompilerInventory(input, fixtureNow);
  assert.equal(result.inventoryComplete, expected);
  assert.equal(result.issues.length === 0, expected);
  assert.equal(result.authentication, 'not_performed');
  assert.equal(result.readiness, 'hold');
  assert.equal(result.authorization.releaseAllowed, false);
  assert.deepEqual(result.actions, []);
  return result;
}

test('exact unordered pack paths exclude directories and remain static only', () => {
  const input = fixture();
  const result = check(input, true);
  assert.equal(result.fileCount, 2);
  assert.equal(result.inventorySha256, input.candidate.inventorySha256);
  assert.equal(result.artifactSha256, input.candidate.tarballSha256);
  assert.deepEqual(result, check(input, true));
});

test('both raw digests and successful artifact identity preflight are required', () => {
  const input = fixture();
  check({ ...input, inventoryBytes: Buffer.from(json.trim()) });
  check({ ...input, artifactBytes: Buffer.from('other') });
  const wrongManifest = fixture(json, '0.5.0');
  wrongManifest.candidate.version = '0.5.1';
  check(wrongManifest);
  check({ ...input, releaseAllowed: true });
});

test('reject wrong schema, old package version and extra fields even with matching digests', () => {
  for (const patch of [{ schemaVersion: 'other' }, { packageVersion: '0.5.0' }, { extra: true }])
    check(fixture(JSON.stringify({ ...inventory, ...patch })));
  check(fixture(json.replace('0.5.1', '0.5.0'), '0.5.0'), true);
});

test('reject missing, extra, renamed, aliased, directory, nonstring and repeated file paths', () => {
  for (const files of [[], ['package.json'], [...inventory.files, 'extra'], [...inventory.files, 'dist/'],
    ['package.json', 'DIST/index.js'], ['package.json', './dist/index.js'], ['package.json', null],
    ['package.json', 'package.json'], [...inventory.files, 'package.json']])
    check(fixture(JSON.stringify({ ...inventory, files })));
});

test('reject duplicate decoded keys, trailing data, malformed UTF-8, BOM and oversized input', () => {
  for (const bytes of [json.replace('{', '{"f\\u0069les":[],'), json.replace('{', '{"files":{"x":1},'),
    json + '{}', Buffer.concat([Buffer.from([255]), Buffer.from(json)]), '\ufeff' + json,
    json + ' '.repeat(256 * 1024)]) check(fixture(bytes));
  check({ ...fixture(), inventoryBytes: new Uint8Array(new SharedArrayBuffer(10)) });
});
