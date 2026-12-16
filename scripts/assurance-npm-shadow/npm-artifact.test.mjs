import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { assessNpmArtifact, NPM_ARTIFACT_PROFILE } from './npm-artifact.mjs';
import { fixtureNow as now, oversizedArtifactInput, sha256, fixChecksum, ustar, manifestEntry, artifactInput, inputForGzip } from './npm-artifact-fixtures.mjs';
const assess = f => assessNpmArtifact(f, now);
const denied = r => { assert.equal(r.readiness, 'hold'); assert.equal(r.authorization.releaseAllowed, false); assert.deepEqual(r.actions, []); assert.equal(r.authentication, 'not_performed'); };
const bad = f => { const r = assess(f); assert.equal(r.formatAndIdentityComplete, false); assert.ok(r.issues.length); denied(r); return r; };
const fromTar = tar => inputForGzip(gzipSync(tar));
test('synthetic USTAR package binds exact manifest identity and compressed bytes without trust', () => {
  const f = artifactInput(), before = structuredClone(f), r = assess(f);
  assert.equal(r.formatAndIdentityComplete, true); assert.deepEqual(r.issues, []);
  assert.deepEqual(r.manifest, { name: f.candidate.package, version: f.candidate.version });
  assert.equal(r.artifactSha256, sha256(f.artifactBytes)); assert.equal(r.entries.length, 2);
  assert.equal(r.sourceCommitMembership, 'not_verified'); assert.equal(r.codeSafety, 'not_assessed');
  assert.equal(r.freshness, 'not_established_by_static_format_check');
  assert.deepEqual(structuredClone(f), before); denied(r);
});
test('independent installed tar reader recognizes synthetic fixture paths without extracting', () => {
  const r = spawnSync('/usr/bin/tar', ['-tzf', '-'], { input: artifactInput().artifactBytes, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' }, timeout: 5000, maxBuffer: 16384 });
  assert.equal(r.status, 0, r.stderr.toString()); assert.deepEqual(r.stdout.toString().trim().split('\n'), ['package/package.json', 'package/index.js']);
});
test('material hash consistency alone is insufficient for an npm archive', () => {
  const r = bad(inputForGzip(Buffer.from('synthetic artifact bytes; never executed')));
  assert.ok(r.issues.includes('invalid_unsupported_or_oversized_gzip'));
});
test('wrong digest, name or version fails exact candidate identity', () => {
  const f = artifactInput(); f.artifactBytes[0] ^= 1; assert.ok(bad(f).issues.includes('candidate_artifact_digest_mismatch'));
  for (const changes of [{ name: '@other/package' }, { version: '99.0.0' }, { name: null }, { version: 1 }]) bad(artifactInput([manifestEntry(changes)]));
});
test('unknown contract fields, malformed candidate, missing/invalid/oversized bytes or invalid clocks fail', () => {
  for (const mutate of [f => { f.extra = true; }, f => { f.candidate.sourceSha = 'bad'; }, f => { f.artifactBytes = null; },
    f => { f.artifactBytes = 'bytes'; }, f => { f.artifactBytes = Buffer.alloc(0); }, f => { f.artifactBytes = Buffer.alloc(NPM_ARTIFACT_PROFILE.compressedBytes + 1); }]) {
    const f = artifactInput(); mutate(f); bad(f);
  }
  for (const clock of [NaN, -1, Number.MAX_SAFE_INTEGER]) { const r = assessNpmArtifact(artifactInput(), clock); assert.equal(r.formatAndIdentityComplete, false); denied(r); }
});
test('gzip corruption, truncation, trailing bytes and concatenated members reject', () => {
  const f = artifactInput(), crc = Buffer.from(f.artifactBytes); crc[crc.length - 8] ^= 1;
  for (const bytes of [crc, f.artifactBytes.subarray(0, -1), Buffer.concat([f.artifactBytes, Buffer.from('junk')]),
    Buffer.concat([f.artifactBytes, gzipSync(Buffer.alloc(0))]), Buffer.concat([f.artifactBytes, Buffer.alloc(1)])]) bad(inputForGzip(bytes));
});
test('gzip expansion is bounded before archive parsing', () => {
  const r = bad(inputForGzip(gzipSync(Buffer.alloc(NPM_ARTIFACT_PROFILE.expandedBytes + 1))));
  assert.ok(r.issues.includes('invalid_unsupported_or_oversized_gzip')); assert.equal(r.expandedBytes, null);
});
test('archive entry, file and manifest limits fail closed', () => {
  bad(artifactInput([manifestEntry(), ...Array.from({ length: NPM_ARTIFACT_PROFILE.entries }, (_, i) => ({ path: 'package/f' + i }))]));
  bad(artifactInput([manifestEntry(), { path: 'package/large', data: Buffer.alloc(NPM_ARTIFACT_PROFILE.fileBytes + 1) }]));
  bad(artifactInput([{ path: 'package/package.json', data: Buffer.alloc(NPM_ARTIFACT_PROFILE.manifestBytes + 1, 32) }]));
});
test('archive checksums, magic/version, numeric encodings, padding and termination are strict', () => {
  const base = ustar([manifestEntry()]);
  for (const mutate of [b => { b[0] ^= 1; }, b => { b[257] |= 128; fixChecksum(b.subarray(0, 512)); },
    b => { b[263] = 49; fixChecksum(b.subarray(0, 512)); }, b => { b[124] = 128; fixChecksum(b.subarray(0, 512)); },
    b => { b[124] = 57; fixChecksum(b.subarray(0, 512)); },
    b => { b[108] = 57; fixChecksum(b.subarray(0, 512)); }, b => { b[500] = 1; fixChecksum(b.subarray(0, 512)); }, b => { b[512 + Buffer.byteLength(manifestEntry().data)] = 1; }]) {
    const bytes = Buffer.from(base); mutate(bytes); bad(fromTar(bytes));
  }
  for (const bytes of [base.subarray(0, -512), base.subarray(0, -1), base.subarray(0, 512), Buffer.concat([base, Buffer.alloc(512, 1)])]) bad(fromTar(bytes));
});
test('missing, duplicate and directory manifests reject', () => {
  for (const entries of [[], [{ path: 'package/index.js' }], [manifestEntry(), manifestEntry()], [{ path: 'package/package.json/', type: '5' }]]) bad(artifactInput(entries));
});
for (const path of ['/package/escape', '../package/escape', 'package/../escape', 'package/./escape', 'package//escape', 'other/file', 'package/a\\b', 'package/a:b', 'package/a\nname']) {
  test('unsupported path rejects: ' + JSON.stringify(path), () => bad(artifactInput([manifestEntry(), { path }])));
}
test('case aliases, directory aliases and file/ancestor conflicts reject in either order', () => {
  for (const pair of [[{ path: 'package/A' }, { path: 'package/a' }], [{ path: 'package/d/', type: '5' }, { path: 'package/d', type: '5' }],
    [{ path: 'package/a' }, { path: 'package/a/b' }]]) {
    bad(artifactInput([manifestEntry(), ...pair])); bad(artifactInput([manifestEntry(), ...pair.toReversed()]));
  }
});
test('USTAR prefix paths and ordinary directories work within the subset', () => {
  const r = assess(artifactInput([{ path: 'package/', type: '5' }, manifestEntry(), { path: 'index.js', prefix: 'package/lib', data: 'never execute' }]));
  assert.equal(r.formatAndIdentityComplete, true); assert.equal(r.entries[2].path, 'package/lib/index.js'); denied(r);
});
for (const type of ['1', '2', '3', '4', '6', '7', 'x', 'g', 'L', 'K']) {
  test('unsupported archive type fails: ' + type, () => bad(artifactInput([manifestEntry(), { path: 'package/entry', type, link: type === '1' || type === '2' ? '../../target' : '' }])));
}
test('nonempty link fields, directory data and hidden name suffix bytes reject', () => {
  bad(artifactInput([manifestEntry(), { path: 'package/a', link: 'target' }]));
  bad(artifactInput([manifestEntry(), { path: 'package/a/', type: '5', data: 'bad' }]));
  const tar = ustar([manifestEntry()]); tar[99] = 65; fixChecksum(tar.subarray(0, 512)); bad(fromTar(tar));
});
test('manifest duplicate decoded keys, nested aliases, invalid UTF8/JSON and excess depth reject', () => {
  const base = JSON.parse(manifestEntry().data);
  const texts = ['{', '[]', 'null', '{"name":"wrong","name":' + JSON.stringify(base.name) + ',"version":' + JSON.stringify(base.version) + '}',
    JSON.stringify(base).replace('"version"', '"versi\\u006fn":"wrong","version"'),
    JSON.stringify({ ...base, nested: { x: 1 } }).replace('"x":1', '"x":1,"\\u0078":2'),
    JSON.stringify(base).slice(0, -1) + ',"nested":' + '['.repeat(70) + '0' + ']'.repeat(70) + '}'];
  for (const data of [...texts, Buffer.from([0xff])]) bad(artifactInput([{ path: 'package/package.json', data }]));
});
test('pretty JSON, escapes, arrays and unrelated lifecycle text are parsed without executing it', () => {
  const r = assess(artifactInput([manifestEntry({ scripts: { preinstall: 'NEVER EXECUTE THIS' }, data: ['quote"', '\\', { v: [null, true, false, 1.5e20] }] })]));
  assert.equal(r.formatAndIdentityComplete, true); assert.equal(r.evaluationExecution, 'not_performed'); denied(r);
});
test('assessment identity binds exact bytes, candidate and observed outcome', () => {
  const f = artifactInput(), a = assess(f), b = assess(f); assert.equal(a.assessmentId, b.assessmentId);
  const changed = structuredClone(f); changed.candidate.sourceSha = 'e'.repeat(40);
  assert.notEqual(a.assessmentId, assess(changed).assessmentId);
  const different = artifactInput([manifestEntry(), { path: 'package/other' }]); assert.notEqual(a.assessmentId, assess(different).assessmentId);
  const saved = structuredClone(a); f.artifactBytes.fill(0); assert.deepEqual(a, saved); denied(a);
});

test('changing artifact accessors cannot swap oversized bytes after validation', () => {
  const f = oversizedArtifactInput(), large = f.artifactBytes; let reads = 0;
  assert.ok(large.byteLength > NPM_ARTIFACT_PROFILE.compressedBytes);
  Object.defineProperty(f, 'artifactBytes', { enumerable: true, get: () => ++reads <= 3 ? Buffer.from([1]) : large });
  const r = bad(f); assert.equal(reads, 1); assert.ok(r.issues.includes('candidate_artifact_digest_mismatch'));
});
test('shadowed byteLength cannot bypass bounds on the actual backing view', () => {
  const f = oversizedArtifactInput(); Object.defineProperty(f.artifactBytes, 'byteLength', { value: 1 });
  const r = bad(f); assert.ok(r.issues.includes('missing_invalid_or_oversized_artifact'));
});

test('intrinsic view capture ignores shadowed properties and honors actual slice offset', () => {
  const f = artifactInput(), raw = f.artifactBytes, backing = Buffer.alloc(raw.length + 20, 99);
  raw.copy(backing, 10);
  const source = new Uint8Array(backing.buffer, backing.byteOffset + 10, raw.length);
  for (const key of ['byteLength', 'length', 'byteOffset', 'buffer']) Object.defineProperty(source, key, { get: () => { throw Error('must not consult caller property'); } });
  source[Symbol.iterator] = () => { throw Error('must not consult caller iterator'); };
  f.artifactBytes = source; const r = assess(f); assert.equal(r.formatAndIdentityComplete, true);
  assert.equal(r.artifactSha256, sha256(raw)); denied(r);
});
test('portable npm tar ownership may be omitted but malformed octal fields still reject', () => {
  const bytes = ustar([manifestEntry()]);
  bytes.fill(0, 108, 124);
  fixChecksum(bytes.subarray(0, 512));
  const r = assess(fromTar(bytes));
  assert.equal(r.formatAndIdentityComplete, true);
  denied(r);
  bytes[110] = 57;
  fixChecksum(bytes.subarray(0, 512));
  bad(fromTar(bytes));
});
