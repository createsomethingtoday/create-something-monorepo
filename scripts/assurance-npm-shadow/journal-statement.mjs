import { createHash } from 'node:crypto';
import { uint64 } from './checkpoint-proof.mjs';

export const JOURNAL_PREDICATE = 'urn:createsomething:assurance:journal-checkpoint:v1';
const FIELDS = ['schemaVersion', 'journalId', 'epoch', 'rootId', 'policyDigest', 'head', 'sequence',
  'candidateId', 'evaluationInputDigest', 'issuedAt', 'expiresAt'];
export const isHash = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
export const exact = (v, fields) => v !== null && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length === fields.length && fields.every(k => Object.hasOwn(v, k));
export function time(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s)) throw Error('Invalid checkpoint timestamp');
  const n = Date.parse(s);
  if (!Number.isFinite(n) || new Date(n).toISOString() !== s) throw Error('Invalid checkpoint timestamp');
  return n;
}
export function validateJournalCheckpoint(c) {
  if (!exact(c, FIELDS) || c.schemaVersion !== 'assurance-journal-checkpoint.v1' ||
    !['journalId', 'epoch'].every(k => typeof c[k] === 'string' && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/.test(c[k])) ||
    !['rootId', 'policyDigest', 'head', 'candidateId', 'evaluationInputDigest'].every(k => isHash(c[k])) ||
    typeof c.sequence !== 'string' || uint64(c.sequence) === 0n || time(c.expiresAt) <= time(c.issuedAt))
    throw Error('Invalid journal checkpoint');
}
// Restricted JSON profile: sorted object keys, strings/booleans/arrays/objects; no floating point.
export function encodeCanonical(v) {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(encodeCanonical).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + encodeCanonical(v[k])).join(',') + '}';
  throw Error('Unsupported canonical checkpoint value');
}
export function makeJournalSigningRequest(checkpoint, signerPolicyDigest) {
  validateJournalCheckpoint(checkpoint);
  if (!isHash(signerPolicyDigest)) throw Error('Explicit proposed signer-policy digest required');
  const checkpointBytes = Buffer.from(encodeCanonical(checkpoint));
  const statement = { _type: 'https://in-toto.io/Statement/v1',
    subject: [{ name: 'assurance-journal-checkpoint.json', digest: { sha256: createHash('sha256').update(checkpointBytes).digest('hex') } }],
    predicateType: JOURNAL_PREDICATE, predicate: { checkpoint: structuredClone(checkpoint), signerPolicyDigest } };
  const statementBytes = Buffer.from(encodeCanonical(statement)), type = Buffer.from('application/vnd.in-toto+json');
  const pae = Buffer.concat([Buffer.from('DSSEv1 ' + type.length + ' '), type, Buffer.from(' ' + statementBytes.length + ' '), statementBytes]);
  return { statement, checkpointBytes, statementBytes, payloadType: type.toString(), payload: statementBytes.toString('base64'),
    preAuthenticationEncoding: pae, status: 'unsigned_signing_request_no_signer_selected', readiness: 'hold',
    authorization: { releaseAllowed: false }, actions: [] };
}
