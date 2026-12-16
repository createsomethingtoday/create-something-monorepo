import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { capture } from './bounded-bytes.mjs';
import { gunzipSync } from 'node:zlib';
import { evaluate, digest } from './evaluate.mjs';
import { exact } from './journal-statement.mjs';
const hash = b => createHash('sha256').update(b).digest('hex');
export const NPM_ARTIFACT_PROFILE = Object.freeze({ id: 'offline-npm-ustar-subset.v1',
  compressedBytes: 4 * 1024 * 1024, expandedBytes: 16 * 1024 * 1024,
  fileBytes: 4 * 1024 * 1024, manifestBytes: 256 * 1024, entries: 1000, jsonDepth: 64 });
export const NPM_ARTIFACT_IMPLEMENTATION_DIGEST = digest({ profile: NPM_ARTIFACT_PROFILE,
  sources: Object.fromEntries(['bounded-bytes.mjs', 'npm-artifact.mjs', 'evaluate.mjs', 'journal-statement.mjs'].map(n =>
    [n, hash(readFileSync(new URL('./' + n, import.meta.url)))])) });
const reject = () => { throw Error('Unsupported or ambiguous npm archive'); };
const zero = b => b.every(x => x === 0);
function field(header, start, length) {
  const bytes = header.subarray(start, start + length), at = bytes.indexOf(0);
  if (at >= 0 && !zero(bytes.subarray(at))) reject();
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(at < 0 ? bytes : bytes.subarray(0, at));
}
function octal(header, start, length) {
  const bytes = header.subarray(start, start + length);
  if (bytes.some(b => b > 127)) reject();
  const s = bytes.toString('ascii').replace(/[\0 ]+$/, '').replace(/^ +/, '');
  if (!/^[0-7]+$/.test(s)) reject();
  const n = Number.parseInt(s, 8); if (!Number.isSafeInteger(n)) reject(); return n;
}
function pathName(header, directory) {
  const name = field(header, 0, 100), prefix = field(header, 345, 155);
  let path = prefix ? prefix + '/' + name : name;
  if (directory && path.endsWith('/')) path = path.slice(0, -1);
  if (!path || path !== path.normalize('NFC') || /[\\:\u0000-\u001f\u007f]/.test(path) ||
    path.split('/').some(p => !p || p === '.' || p === '..') ||
    (path !== 'package' && !path.startsWith('package/')) || (!directory && path === 'package')) reject();
  return path;
}
// JSON.parse validates syntax. This bounded second scan rejects duplicate decoded keys,
// including escape aliases, at every object depth without normalizing the signed bytes.
function manifestJson(bytes) {
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  const parsed = JSON.parse(text); let i = 0;
  const ws = () => { while (/[ \t\r\n]/.test(text[i] ?? '') && i < text.length) i++; };
  function string() {
    const start = i++; while (i < text.length) {
      const c = text[i++]; if (c === '\\') i++; else if (c === '"') return JSON.parse(text.slice(start, i));
    } reject();
  }
  function value(depth) {
    if (depth > NPM_ARTIFACT_PROFILE.jsonDepth) reject(); ws();
    if (text[i] === '"') { string(); return; }
    if (text[i] === '{') {
      i++; ws(); const keys = new Set();
      if (text[i] !== '}') while (true) {
        const key = string(); if (keys.has(key)) reject(); keys.add(key); ws(); i++; value(depth + 1); ws();
        if (text[i] !== ',') break; i++; ws();
      }
      i++; return;
    }
    if (text[i] === '[') {
      i++; ws(); if (text[i] !== ']') while (true) { value(depth + 1); ws(); if (text[i] !== ',') break; i++; }
      i++; return;
    }
    const match = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(i));
    if (!match) reject(); i += match[0].length;
  }
  value(0); ws(); if (i !== text.length || !parsed || typeof parsed !== 'object' || Array.isArray(parsed)) reject();
  return parsed;
}

/** Static restricted-format observation only. No extraction, execution, provider or authorization. */
export function assessNpmArtifact(input, nowMs) {
  let stage = 'invalid_candidate_or_contract', candidateId = null, candidateDigest = null;
  let artifactSha256 = null, expandedSha256 = null, expandedBytes = null, manifestSha256 = null, manifest = null;
  let formatAndIdentityComplete = false; const issues = [], entries = [];
  try {
    if (!exact(input, ['schemaVersion', 'candidate', 'artifactBytes']) || input.schemaVersion !== 'assurance-npm-artifact.v1') reject();
    const candidate = structuredClone(input.candidate);
    candidateId = evaluate({ schemaVersion: 'npm-assurance-shadow.v1', candidate, evidence: [], publication: 'not_attempted' }, nowMs).candidateId;
    candidateDigest = digest(candidate);
    stage = 'missing_invalid_or_oversized_artifact';
    const source = input.artifactBytes;
    const captured = capture(source, NPM_ARTIFACT_PROFILE.compressedBytes); artifactSha256 = hash(captured);
    stage = 'candidate_artifact_digest_mismatch'; if (artifactSha256 !== candidate.tarballSha256) reject();
    stage = 'unsupported_runtime';
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major !== 26 || minor < 5) reject(); // This profile relies on documented rejectGarbageAfterEnd support.
    stage = 'invalid_unsupported_or_oversized_gzip';
    const tar = gunzipSync(captured, { maxOutputLength: NPM_ARTIFACT_PROFILE.expandedBytes, rejectGarbageAfterEnd: true });
    expandedBytes = tar.length; expandedSha256 = hash(tar);
    stage = 'invalid_ambiguous_or_unsupported_ustar';
    if (tar.length < 1024 || tar.length % 512) reject();
    let offset = 0, terminated = false, manifestBytes = null; const paths = new Map();
    while (offset < tar.length) {
      const h = tar.subarray(offset, offset + 512);
      if (zero(h)) {
        if (tar.length - offset < 1024 || !zero(tar.subarray(offset))) reject(); terminated = true; break;
      }
      if (entries.length >= NPM_ARTIFACT_PROFILE.entries || !h.subarray(257, 263).equals(Buffer.from('ustar\0')) ||
        !h.subarray(263, 265).equals(Buffer.from('00'))) reject();
      const checksum = h.reduce((sum, b, at) => sum + (at >= 148 && at < 156 ? 32 : b), 0);
      if (checksum !== octal(h, 148, 8) || !zero(h.subarray(500))) reject();
      octal(h, 100, 8);
      octal(h, 136, 12);
      // npm portable archives omit uid and gid. All other encodings must be octal.
      for (const at of [108, 116]) if (!zero(h.subarray(at, at + 8))) octal(h, at, 8);
      const type = h[156], directory = type === 53;
      if (![0, 48, 53].includes(type) || field(h, 157, 100) !== '') reject();
      const path = pathName(h, directory), key = path.toLowerCase(), size = octal(h, 124, 12);
      if (paths.has(key) || (directory && size !== 0) || size > NPM_ARTIFACT_PROFILE.fileBytes) reject();
      for (const [other, isDirectory] of paths) {
        if ((!isDirectory && key.startsWith(other + '/')) || (!directory && other.startsWith(key + '/'))) reject();
      }
      const end = offset + 512 + size, next = offset + 512 + Math.ceil(size / 512) * 512;
      if (next > tar.length || !zero(tar.subarray(end, next))) reject();
      const data = tar.subarray(offset + 512, end);
      paths.set(key, directory); entries.push({ path, type: directory ? 'directory' : 'file', size, sha256: directory ? null : hash(data) });
      if (path === 'package/package.json') { if (directory || size > NPM_ARTIFACT_PROFILE.manifestBytes) reject(); manifestBytes = data; }
      offset = next;
    }
    if (!terminated || !manifestBytes) reject();
    stage = 'invalid_or_ambiguous_manifest'; manifestSha256 = hash(manifestBytes);
    const pkg = manifestJson(manifestBytes);
    manifest = { name: Object.hasOwn(pkg, 'name') && typeof pkg.name === 'string' ? pkg.name : null, version: Object.hasOwn(pkg, 'version') && typeof pkg.version === 'string' ? pkg.version : null };
    stage = 'candidate_package_name_or_version_mismatch';
    if (manifest.name !== candidate.package || manifest.version !== candidate.version) reject();
    formatAndIdentityComplete = true;
  } catch { issues.push(stage); }
  const observation = { profile: NPM_ARTIFACT_PROFILE, implementationDigest: NPM_ARTIFACT_IMPLEMENTATION_DIGEST,
    runtime: process.versions.node, candidateId, candidateDigest, artifactSha256, expandedSha256, expandedBytes,
    manifestSha256, manifest, entries, formatAndIdentityComplete, issues };
  return { schemaVersion: 'assurance-npm-artifact-result.v1', mode: 'offline_static_ustar_subset_only',
    ...observation, assessmentId: digest(observation), authentication: 'not_performed',
    sourceCommitMembership: 'not_verified', codeSafety: 'not_assessed', evaluationExecution: 'not_performed',
    freshness: 'not_established_by_static_format_check', operationalTrust: 'not_commissioned',
    readiness: 'hold', authorization: { releaseAllowed: false, status: 'existing_gates_retained' }, actions: [] };
}
