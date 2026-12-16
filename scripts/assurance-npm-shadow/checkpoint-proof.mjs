import { createHash, createPublicKey, verify } from 'node:crypto';

// RFC 9162 §2.1 hash/proof algorithms; this is not the CT-v2 wire protocol.
const sha = bytes => createHash('sha256').update(bytes).digest();
export const hashLeaf = bytes => sha(Buffer.concat([Buffer.from([0]), bytes])).toString('hex');
const isHash = h => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h);
export const hashNode = (left, right) => {
  if (!isHash(left) || !isHash(right)) throw Error('Invalid Merkle child hash');
  return sha(Buffer.concat([Buffer.from([1]), Buffer.from(left, 'hex'), Buffer.from(right, 'hex')])).toString('hex');
};
export function uint64(v) {
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v) || v < 0) throw Error('Invalid uint64');
    v = String(v);
  }
  if (typeof v !== 'string' || !/^(0|[1-9]\d*)$/.test(v) || v.length > 20) throw Error('Invalid uint64');
  const n = BigInt(v);
  if (n >= (1n << 64n)) throw Error('Invalid uint64');
  return n;
}
const pathOK = p => Array.isArray(p) && p.length <= 65 && p.every(isHash);
export function verifyInclusion({ leafHash, leafIndex, treeSize, proof, rootHash }) {
  try {
    let fn = uint64(leafIndex), sn = uint64(treeSize);
    if (sn === 0n || fn >= sn || !isHash(leafHash) || !isHash(rootHash) || !pathOK(proof)) return false;
    sn--; let r = leafHash;
    for (const p of proof) {
      if (sn === 0n) return false;
      if ((fn & 1n) === 1n || fn === sn) {
        r = hashNode(p, r);
        while (fn !== 0n && (fn & 1n) === 0n) { fn >>= 1n; sn >>= 1n; }
      } else r = hashNode(r, p);
      fn >>= 1n; sn >>= 1n;
    }
    return sn === 0n && r === rootHash;
  } catch { return false; }
}
export function verifyConsistency({ firstSize, secondSize, firstRoot, secondRoot, proof }) {
  try {
    const first = uint64(firstSize), second = uint64(secondSize);
    if (first === 0n || first > second || !isHash(firstRoot) || !isHash(secondRoot) || !pathOK(proof)) return false;
    if (first === second) return proof.length === 0 && firstRoot === secondRoot;
    if (proof.length === 0) return false;
    const nodes = [...proof];
    if ((first & (first - 1n)) === 0n) nodes.unshift(firstRoot);
    let fn = first - 1n, sn = second - 1n;
    while ((fn & 1n) === 1n) { fn >>= 1n; sn >>= 1n; }
    let fr = nodes[0], sr = nodes[0];
    for (const c of nodes.slice(1)) {
      if (sn === 0n) return false;
      if ((fn & 1n) === 1n || fn === sn) {
        fr = hashNode(c, fr); sr = hashNode(c, sr);
        while (fn !== 0n && (fn & 1n) === 0n) { fn >>= 1n; sn >>= 1n; }
      } else sr = hashNode(sr, c);
      fn >>= 1n; sn >>= 1n;
    }
    return sn === 0n && fr === firstRoot && sr === secondRoot;
  } catch { return false; }
}
function base64(s, size) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) throw Error('Invalid base64');
  const b = Buffer.from(s, 'base64');
  if (b.length !== size || b.toString('base64') !== s) throw Error('Invalid base64');
  return b;
}
/** Strict subset: one Ed25519 log signature, three-line checkpoint, no extensions/witnesses. */
export function verifyPublicCheckpointNote(note, verifierKey, expectedOrigin) {
  try {
    if (typeof note !== 'string' || note.length > 8192 || /[\u0000-\u0009\u000b-\u001f\u007f]/.test(note) ||
      Buffer.from(note).toString('utf8') !== note || typeof verifierKey !== 'string') throw Error();
    const key = /^([^\s+]+)\+([a-f0-9]{8})\+([A-Za-z0-9+/]+={0,2})$/u.exec(verifierKey);
    if (!key) throw Error();
    const encoded = base64(key[3], 33);
    const hint = sha(Buffer.concat([Buffer.from(key[1] + '\n'), encoded])).subarray(0, 4);
    if (encoded[0] !== 1 || hint.toString('hex') !== key[2]) throw Error();
    const sections = note.split('\n\n');
    if (sections.length !== 2) throw Error();
    const body = sections[0] + '\n', lines = body.split('\n');
    if (lines.length !== 4 || !lines[0] || lines[0] !== expectedOrigin) throw Error();
    const size = uint64(lines[1]), root = base64(lines[2], 32).toString('hex');
    const sigLine = /^— ([^\s+]+) ([A-Za-z0-9+/]+={0,2})\n$/u.exec(sections[1]);
    if (!sigLine || sigLine[1] !== key[1]) throw Error();
    const signed = base64(sigLine[2], 68);
    if (!signed.subarray(0, 4).equals(hint)) throw Error();
    // Import existing public bytes; this does not generate a key or load private material.
    const publicKey = createPublicKey({ format: 'der', type: 'spki', key: Buffer.concat([
      Buffer.from('302a300506032b6570032100', 'hex'), encoded.subarray(1)
    ]) });
    if (!verify(null, Buffer.from(body), publicKey, signed.subarray(4))) throw Error();
    return { status: 'verified_under_supplied_public_key', origin: lines[0], treeSize: String(size), rootHash: root,
      bodySha256: sha(Buffer.from(body)).toString('hex'), freshness: 'not_authenticated_by_three_line_note',
      operationalTrust: 'not_configured', readiness: 'hold', authorization: { releaseAllowed: false }, actions: [] };
  } catch { return { status: 'rejected', operationalTrust: 'not_configured', readiness: 'hold',
    authorization: { releaseAllowed: false }, actions: [] }; }
}
