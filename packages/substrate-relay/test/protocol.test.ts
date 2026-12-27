import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CLOSE_CODES,
  LIMITS,
  evaluateProtocolCompat,
  isSpaceRemoteAllowed,
  normalizeAllowedSpaces,
  validateOpaqueCipherFrame,
  validatePushNotifyPayload,
} from '../src/contract/protocol.js';
import { base64UrlEncode } from '../src/crypto/webcrypto.js';

test('evaluateProtocolCompat accepts current versions and rejects incompatible versions with 4426', () => {
  assert.deepEqual(evaluateProtocolCompat('host', 1, 1), { ok: true });
  assert.deepEqual(evaluateProtocolCompat('peer', 2, 1), { ok: true });

  const oldHost = evaluateProtocolCompat('host', 0);
  assert.equal(oldHost.ok, false);
  if (!oldHost.ok) assert.equal(oldHost.closeCode, CLOSE_CODES.VERSION_INCOMPATIBLE);

  const futureMinRelay = evaluateProtocolCompat('peer', 2, 99);
  assert.equal(futureMinRelay.ok, false);
  if (!futureMinRelay.ok) assert.equal(futureMinRelay.closeCode, CLOSE_CODES.VERSION_INCOMPATIBLE);
});

test('Space policy denies webflow by default unless explicitly opted in', () => {
  const csOnly = normalizeAllowedSpaces(['create-something']);
  assert.equal(csOnly.ok, true);
  if (csOnly.ok) {
    assert.equal(isSpaceRemoteAllowed(csOnly.value, 'create-something'), true);
    assert.equal(isSpaceRemoteAllowed(csOnly.value, 'webflow'), false);
  }

  const webflowWithoutOptIn = normalizeAllowedSpaces(['create-something', 'webflow'], []);
  assert.equal(webflowWithoutOptIn.ok, false);
  if (!webflowWithoutOptIn.ok) {
    assert.equal(webflowWithoutOptIn.reason, 'space_denied_without_explicit_opt_in:webflow');
  }

  const webflowExplicit = normalizeAllowedSpaces(['create-something', 'webflow'], ['webflow']);
  assert.equal(webflowExplicit.ok, true);
  if (webflowExplicit.ok) {
    assert.equal(isSpaceRemoteAllowed(webflowExplicit.value, 'webflow'), true);
  }
});

test('OpaqueCipherFrame validates shape, rejects plaintext keys, and enforces 256 KiB cap', () => {
  const nonce = base64UrlEncode(new Uint8Array(12).fill(1));
  const ct = base64UrlEncode(new Uint8Array(32).fill(2));

  const valid = validateOpaqueCipherFrame({
    type: 'cipher',
    sessionId: 'ios-peer-1',
    seq: 1,
    nonce,
    ciphertext: ct,
  });
  assert.equal(valid.ok, true);

  for (const badKey of ['text', 'prompt', 'message', 'body', 'transcript', 'token', 'secret']) {
    const res = validateOpaqueCipherFrame({
      type: 'cipher',
      sessionId: 'ios-peer-1',
      seq: 1,
      nonce,
      ciphertext: ct,
      [badKey]: 'should-fail',
    });
    assert.equal(res.ok, false, `expected ${badKey} to be rejected`);
    if (!res.ok) assert.equal(res.closeCode, CLOSE_CODES.BAD_FRAME);
  }

  const missingField = validateOpaqueCipherFrame({ type: 'cipher', sessionId: 'ios-peer-1', seq: 1, nonce });
  assert.equal(missingField.ok, false);

  const oversized = validateOpaqueCipherFrame(
    {
      type: 'cipher',
      sessionId: 'ios-peer-1',
      seq: 1,
      nonce,
      ciphertext: 'A'.repeat(LIMITS.MAX_CIPHER_FRAME_BYTES + 1),
    },
    LIMITS.MAX_CIPHER_FRAME_BYTES + 50,
  );
  assert.equal(oversized.ok, false);
  if (!oversized.ok) assert.equal(oversized.closeCode, CLOSE_CODES.FRAME_TOO_LARGE);
});

test('PushNotifyPayload accepts metadata-only categories and rejects transcript or body fields', () => {
  const nowMs = 1_800_000_000_000;
  const nonce = base64UrlEncode(new Uint8Array(16).fill(3));
  const sig = base64UrlEncode(new Uint8Array(64).fill(4));

  const ok = validatePushNotifyPayload(
    {
      hostId: 'host_mac_1',
      deviceId: 'dev_mac_1',
      targetDeviceIds: ['dev_ios_1'],
      category: 'needs_approval',
      spaceId: 'create-something',
      badgeCount: 2,
      timestamp: nowMs,
      nonce,
      signature: sig,
    },
    nowMs,
  );
  assert.equal(ok.ok, true);

  for (const forbidden of ['body', 'message', 'prompt', 'transcript', 'title']) {
    const rejected = validatePushNotifyPayload(
      {
        hostId: 'host_mac_1',
        deviceId: 'dev_mac_1',
        targetDeviceIds: ['dev_ios_1'],
        category: 'turn_completed',
        spaceId: 'create-something',
        timestamp: nowMs,
        nonce,
        signature: sig,
        [forbidden]: 'leak',
      },
      nowMs,
    );
    assert.equal(rejected.ok, false, `expected ${forbidden} to fail closed`);
  }
});
