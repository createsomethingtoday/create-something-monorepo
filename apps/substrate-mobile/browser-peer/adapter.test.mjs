import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BrowserPeer } from './adapter.mjs';
const local = 'a'.repeat(64), remote = 'b'.repeat(64);
const binding = { localPeerKey: local, remotePeerKey: remote, sessionId: 'session' };
const payload = JSON.stringify({ type: 'cipher', sessionId: 'session', seq: 1, nonce: 'opaque', ciphertext: 'opaque' });
const digest = async text => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).toString('hex');
function setup(overrides = {}) {
  const frames = [], fallbacks = [];
  const signaling = { authed: true, peerId: local, sendSignal: () => true };
  const pc = { close() {}, remoteDescription: null, async addIceCandidate() {} };
  const peer = new BrowserPeer({ signaling, binding, onFrame: b => frames.push(new TextDecoder().decode(b)), onFallback: r => fallbacks.push(r), createPeer: () => pc, ...overrides });
  return { peer, frames, fallbacks, signaling };
}
test('requires authenticated signaling and explicit identity binding', () => {
  assert.throws(() => setup({ signaling: { authed: false } }), /identity binding/);
  assert.throws(() => setup({ binding: { ...binding, localPeerKey: remote } }), /identity binding/);
});
test('opaque bytes withheld until exact lowercase relay digest; deduplicates', async () => {
  const { peer, frames } = setup();
  try {
    await peer.receive(payload); assert.equal(frames.length, 0);
    const d = await digest(payload);
    peer.authorize({ peerKey: remote, sessionId: 'session', digest: 'c'.repeat(64) }); assert.equal(frames.length, 0);
    assert.throws(() => peer.authorize({ peerKey: remote, sessionId: 'session', digest: d.toUpperCase() }));
    peer.authorize({ peerKey: remote, sessionId: 'session', digest: d }); assert.deepEqual(frames, [payload]);
    await peer.receive(payload); assert.equal(frames.length, 1);
  } finally { peer.revoke(); }
});
test('authorization may precede arrival; wrong session and identity rejected', async () => {
  const { peer, frames } = setup();
  try {
    const auth = { peerKey: remote, sessionId: 'session', digest: await digest(payload) };
    assert.throws(() => peer.authorize({ ...auth, peerKey: local }));
    await assert.rejects(peer.handleSignal({ type: 'candidate', from: local, to: local }), /identity mismatch/);
    peer.authorize(auth); await peer.receive(new TextEncoder().encode(payload).buffer); assert.equal(frames.length, 1);
    await assert.rejects(peer.receive(payload.replace('session', 'other')), /invalid cipher/);
    await assert.rejects(peer.receive(new Uint8Array([255]).buffer));
  } finally { peer.revoke(); }
});
test('revocation clears buffered bytes and prevents later delivery; fallback once', async () => {
  const { peer, frames, fallbacks } = setup(); await peer.receive(payload);
  peer.revoke(); peer.stop(); assert.equal(peer.bytes, 0); assert.equal(peer.pending.size, 0);
  assert.throws(() => peer.authorize({ peerKey: remote, sessionId: 'session', digest: 'c'.repeat(64) }));
  assert.equal(frames.length, 0); assert.deepEqual(fallbacks, ['revoked']);
});
test('authentication loss, timeout, expiry and capacity are bounded', async () => {
  const a = setup(); a.signaling.authed = false; await assert.rejects(a.peer.receive(payload)); assert.deepEqual(a.fallbacks, ['authentication-lost']);
  const b = setup({ timeoutMs: 5 }); await new Promise(r => setTimeout(r, 15)); assert.deepEqual(b.fallbacks, ['open-timeout']);
  const c = setup({ maxBytes: 2 }); await assert.rejects(c.peer.receive(payload), /size/); c.peer.revoke();
  const d = setup({ ttlMs: 5 }); await d.peer.receive(payload); await new Promise(r => setTimeout(r, 15)); d.peer.expire(); assert.equal(d.peer.bytes, 0); d.peer.revoke();
});
