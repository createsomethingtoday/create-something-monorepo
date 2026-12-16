import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { syntheticCandidate } from './journal-fixtures.mjs';
// Test-only archive generation, entirely in memory. No package code is run or extracted.
export const fixtureNow = Date.parse('2026-12-15T18:00:00.000Z');
export const sha256 = b => createHash('sha256').update(b).digest('hex');
export function fixChecksum(h) {
  h.fill(32, 148, 156); const sum = h.reduce((n, b) => n + b, 0);
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 'ascii'); return h;
}
export function ustar(entries, trailerBlocks = 2) {
  const chunks = [];
  for (const entry of entries) {
    const { path, data = Buffer.alloc(0), type = '0', prefix = '', link = '' } = entry;
    const b = Buffer.isBuffer(data) ? data : Buffer.from(data), h = Buffer.alloc(512);
    h.write(path, 0, 100, 'utf8'); h.write('0000644\0', 100, 'ascii');
    h.write('0000000\0', 108, 'ascii'); h.write('0000000\0', 116, 'ascii');
    h.write(b.length.toString(8).padStart(11, '0') + '\0', 124, 'ascii');
    h.write('00000000000\0', 136, 'ascii'); h[156] = type === '\0' ? 0 : type.charCodeAt(0);
    h.write(link, 157, 100, 'utf8'); h.write('ustar\0', 257, 'ascii'); h.write('00', 263, 'ascii'); h.write(prefix, 345, 155, 'utf8');
    chunks.push(fixChecksum(h), b, Buffer.alloc((512 - b.length % 512) % 512));
  }
  return Buffer.concat([...chunks, Buffer.alloc(trailerBlocks * 512)]);
}
export function manifestEntry(overrides = {}) {
  const c = syntheticCandidate(fixtureNow - 10000);
  return { path: 'package/package.json', data: JSON.stringify({ name: c.package, version: c.version, ...overrides }, null, 2) + '\n' };
}
export function artifactInput(entries = [manifestEntry(), { path: 'package/index.js', data: 'synthetic content; never executed' }]) {
  return inputForGzip(gzipSync(ustar(entries)));
}
export function inputForGzip(bytes) {
  const candidate = syntheticCandidate(fixtureNow - 10000); candidate.tarballSha256 = sha256(bytes);
  return { schemaVersion: 'assurance-npm-artifact.v1', candidate, artifactBytes: bytes };
}

export function oversizedArtifactInput() {
  const data = Buffer.alloc(6 * 1024 * 1024); let state = 1;
  for (let i = 0; i < data.length; i++) { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; data[i] = state & 255; }
  return artifactInput([manifestEntry(), { path: 'package/a', data: data.subarray(0, data.length / 2) },
    { path: 'package/b', data: data.subarray(data.length / 2) }]);
}
