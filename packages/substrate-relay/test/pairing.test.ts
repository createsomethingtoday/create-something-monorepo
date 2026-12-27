import { sha256Hex } from '../src/crypto/webcrypto.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { IdentityVerifier } from '../src/auth/identity.js';
import { LIMITS } from '../src/contract/protocol.js';
import { createRelayWorker } from '../src/index.js';
import { createTestEs256Issuer, createTestRelayHarness, generateDeviceKeyBundle } from './helpers.js';

const ISSUER = 'https://id.createsomething.space';
const AUDIENCE = 'substrate-blood';

async function setupWorker() {
  const issuer = await createTestEs256Issuer();
  const harness = createTestRelayHarness();
  const verifier = new IdentityVerifier({
    fetchFn: async () => new Response(JSON.stringify({ keys: [issuer.jwk] }), { status: 200 }),
    nowFn: harness.now,
  });
  const worker = createRelayWorker({ identityVerifier: verifier, nowFn: harness.now });
  const nowSec = Math.floor(harness.now() / 1000);
  const ownerJwt = await issuer.mintJwt({
    iss: ISSUER,
    aud: AUDIENCE,
    sub: 'usr_micah',
    email: 'micah@createsomething.io',
    email_verified: true,
    kind: 'identity_access_token',
    session_version: 2,
    iat: nowSec - 10,
    exp: nowSec + 900,
  });
  return { harness, worker, ownerJwt };
}

test('QR pairing enforces single-use, expiry, and Space isolation', async () => {
  const { harness, worker, ownerJwt } = await setupWorker();
  const hostKeys = await generateDeviceKeyBundle();
  const iosKeys = await generateDeviceKeyBundle();

  // webflow without explicit opt-in must fail closed.
  const deniedStart = await worker.fetch(
    new Request('https://relay.createsomething.space/v1/pairing/qr/start', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostId: 'host_studio',
        hostLabel: 'Mac Studio',
        hostEd25519PublicKey: hostKeys.ed25519PublicKeyB64,
        hostX25519PublicKey: hostKeys.x25519PublicKeyB64,
        allowedSpaces: ['create-something', 'webflow'],
        capabilityTier: 'operator',
      }),
    }),
    harness.env,
  );
  assert.equal(deniedStart.status, 403);

  const startRes = await worker.fetch(
    new Request('https://relay.createsomething.space/v1/pairing/qr/start', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostId: 'host_studio',
        hostLabel: 'Mac Studio',
        hostEd25519PublicKey: hostKeys.ed25519PublicKeyB64,
        hostX25519PublicKey: hostKeys.x25519PublicKeyB64,
        allowedSpaces: ['create-something'],
        capabilityTier: 'operator',
      }),
    }),
    harness.env,
  );
  assert.equal(startRes.status, 201);
  assert.equal(startRes.headers.get('Cache-Control'), 'no-store');
  assert.equal(startRes.headers.get('Access-Control-Allow-Origin'), null);
  const startBody = (await startRes.json()) as { pairingId: string; nonce: string; qrUri: string };
  assert.ok(startBody.qrUri.startsWith('substrate://pair/v1?'));

  const claimRes = await worker.fetch(
    new Request('https://relay.createsomething.space/v1/pairing/qr/claim', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingId: startBody.pairingId,
        nonce: startBody.nonce,
        label: 'Micah iPhone',
        ed25519PublicKey: iosKeys.ed25519PublicKeyB64,
        x25519PublicKey: iosKeys.x25519PublicKeyB64,
      }),
    }),
    harness.env,
  );
  assert.equal(claimRes.status, 201);
  const claimed = (await claimRes.json()) as { device: { deviceId: string; hostId: string }; hostId: string };
  assert.equal(claimed.hostId, 'host_studio');
  assert.equal(claimed.device.hostId, claimed.hostId);

  // Replay must fail closed.
  const replayRes = await worker.fetch(
    new Request('https://relay.createsomething.space/v1/pairing/qr/claim', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingId: startBody.pairingId,
        nonce: startBody.nonce,
        label: 'Replay Device',
        ed25519PublicKey: iosKeys.ed25519PublicKeyB64,
        x25519PublicKey: iosKeys.x25519PublicKeyB64,
      }),
    }),
    harness.env,
  );
  assert.equal(replayRes.status, 409);

  // Expired QR must fail closed.
  const startRes2 = await worker.fetch(
    new Request('https://relay.createsomething.space/v1/pairing/qr/start', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostId: 'host_studio',
        hostLabel: 'Mac Studio',
        hostEd25519PublicKey: hostKeys.ed25519PublicKeyB64,
        hostX25519PublicKey: hostKeys.x25519PublicKeyB64,
        allowedSpaces: ['create-something'],
      }),
    }),
    harness.env,
  );
  const startBody2 = (await startRes2.json()) as { pairingId: string; nonce: string };
  harness.advanceTime(LIMITS.PAIRING_QR_TTL_MS + 1000);
  const expiredClaim = await worker.fetch(
    new Request('https://relay.createsomething.space/v1/pairing/qr/claim', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingId: startBody2.pairingId,
        nonce: startBody2.nonce,
        label: 'Late iPhone',
        ed25519PublicKey: iosKeys.ed25519PublicKeyB64,
        x25519PublicKey: iosKeys.x25519PublicKeyB64,
      }),
    }),
    harness.env,
  );
  assert.equal(expiredClaim.status, 410);
});

test('T3-style --for email remote pairing approves without handing Identity credentials and supports deny', async () => {
  const { harness, worker, ownerJwt } = await setupWorker();
  const newMacKeys = await generateDeviceKeyBundle();
  const deniedMacKeys = await generateDeviceKeyBundle();

  // Unauthenticated machine submits remote join request.
  const reqRes = await worker.fetch(
    new Request('https://relay.createsomething.space/v1/pairing/remote-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetEmail: 'micah@createsomething.io',
        role: 'host',
        hostId: 'host_mac_mini',
        label: 'Office Mac mini',
        ed25519PublicKey: newMacKeys.ed25519PublicKeyB64,
        x25519PublicKey: newMacKeys.x25519PublicKeyB64,
      }),
    }),
    harness.env,
  );
  assert.equal(reqRes.status, 201);
  const reqBody = (await reqRes.json()) as { requestId: string; verificationCode: string; pollToken: string };
  assert.equal(reqBody.verificationCode.length, 6);

  // Wrong poll token rejected.
  const badPoll = await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/pairing/remote-requests/${reqBody.requestId}?email=micah@createsomething.io`, {
      headers: { Authorization: 'Bearer wrong-poll-token-value-12345' },
    }),
    harness.env,
  );
  assert.equal(badPoll.status, 401);

  // Valid poll returns pending.
  const pendingPoll = await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/pairing/remote-requests/${reqBody.requestId}?email=micah@createsomething.io`, {
      headers: { Authorization: `Bearer ${reqBody.pollToken}` },
    }),
    harness.env,
  );
  assert.equal(pendingPoll.status, 200);
  assert.equal(((await pendingPoll.json()) as { status: string }).status, 'pending');

  // Authenticated owner lists pending requests (pollTokenHash never exposed).
  const listRes = await worker.fetch(
    new Request('https://relay.createsomething.space/v1/pairing/remote-requests', {
      headers: { Authorization: `Bearer ${ownerJwt}` },
    }),
    harness.env,
  );
  assert.equal(listRes.status, 200);
  const listData = (await listRes.json()) as { requests: Array<Record<string, unknown>> };
  assert.equal(listData.requests.length, 1);
  assert.equal(listData.requests[0]!.pollTokenHash, undefined);
  assert.equal(listData.requests[0]!.verificationCode, reqBody.verificationCode);

  // Attempting to approve with webflow without explicitOptInSpaces fails closed.
  const blockedApprove = await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/pairing/remote-requests/${reqBody.requestId}/decide`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decision: 'approve',
        verificationCode: reqBody.verificationCode,
        allowedSpaces: ['webflow'],
        capabilityTier: 'operator',
      }),
    }),
    harness.env,
  );
  assert.equal(blockedApprove.status, 403);

  // Approve properly with create-something.
  const approveRes = await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/pairing/remote-requests/${reqBody.requestId}/decide`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decision: 'approve',
        verificationCode: reqBody.verificationCode,
        allowedSpaces: ['create-something'],
        capabilityTier: 'operator',
      }),
    }),
    harness.env,
  );
  assert.equal(approveRes.status, 200);

  // New Mac polls approved payload — contains zero Identity JWT fields.
  const approvedPoll = await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/pairing/remote-requests/${reqBody.requestId}?email=micah@createsomething.io`, {
      headers: { Authorization: `Bearer ${reqBody.pollToken}` },
    }),
    harness.env,
  );
  assert.equal(approvedPoll.status, 200);
  const approvedData = (await approvedPoll.json()) as Record<string, unknown>;
  assert.equal(approvedData.status, 'approved');
  assert.equal(approvedData.hostId, 'host_mac_mini');
  assert.equal(typeof approvedData.deviceId, 'string');
  assert.equal(approvedData.jwt, undefined);
  assert.equal(approvedData.accessToken, undefined);
  assert.equal(approvedData.refreshToken, undefined);
  assert.equal(approvedData.token, undefined);

  // Second poll after consumption reports consumed (approval payload cleared).
  const consumedPoll = await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/pairing/remote-requests/${reqBody.requestId}?email=micah@createsomething.io`, {
      headers: { Authorization: `Bearer ${reqBody.pollToken}` },
    }),
    harness.env,
  );
  assert.equal(((await consumedPoll.json()) as { status: string }).status, 'consumed');

  // Denied flow.
  const reqRes2 = await worker.fetch(
    new Request('https://relay.createsomething.space/v1/pairing/remote-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetEmail: 'micah@createsomething.io',
        role: 'peer',
        label: 'Unknown Laptop',
        ed25519PublicKey: deniedMacKeys.ed25519PublicKeyB64,
        x25519PublicKey: deniedMacKeys.x25519PublicKeyB64,
      }),
    }),
    harness.env,
  );
  const reqBody2 = (await reqRes2.json()) as { requestId: string; pollToken: string };
  const denyRes = await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/pairing/remote-requests/${reqBody2.requestId}/decide`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'deny' }),
    }),
    harness.env,
  );
  assert.equal(denyRes.status, 200);
  const deniedPoll = await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/pairing/remote-requests/${reqBody2.requestId}?email=micah@createsomething.io`, {
      headers: { Authorization: `Bearer ${reqBody2.pollToken}` },
    }),
    harness.env,
  );
  assert.equal(((await deniedPoll.json()) as { status: string }).status, 'denied');
});

test('device revocation marks device revoked and preserves explicit webflow opt-in guard on policy patch', async () => {
  const { harness, worker, ownerJwt } = await setupWorker();
  const hostKeys = await generateDeviceKeyBundle();
  const startRes = await worker.fetch(
    new Request('https://relay.createsomething.space/v1/pairing/qr/start', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostId: 'host_rev',
        hostLabel: 'Rev Test Host',
        hostEd25519PublicKey: hostKeys.ed25519PublicKeyB64,
        hostX25519PublicKey: hostKeys.x25519PublicKeyB64,
        allowedSpaces: ['create-something'],
      }),
    }),
    harness.env,
  );
  const startBody = (await startRes.json()) as { hostDeviceId: string };

  const badPolicyPatch = await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/devices/${startBody.hostDeviceId}/policy`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ allowedSpaces: ['create-something', 'webflow'] }),
    }),
    harness.env,
  );
  assert.equal(badPolicyPatch.status, 403);

  const revokeRes = await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/devices/${startBody.hostDeviceId}/revoke`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}` },
    }),
    harness.env,
  );
  assert.equal(revokeRes.status, 200);
  const revoked = (await revokeRes.json()) as { device: { revokedAt?: number } };
  assert.equal(typeof revoked.device.revokedAt, 'number');
});

for (const outcome of ['approve', 'deny', 'expire'] as const) {
  test(`remote approval race with ${outcome} registers only the winning device`, async () => {
    const { harness, worker, ownerJwt } = await setupWorker();
    const keys = await generateDeviceKeyBundle();
    const root = 'https://relay.createsomething.space/v1';
    const headers = { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' };
    const response = await worker.fetch(new Request(root + '/pairing/remote-request', {
      method: 'POST', headers, body: JSON.stringify({
        targetEmail: 'micah@createsomething.io', role: 'peer', label: 'Phone',
        ed25519PublicKey: keys.ed25519PublicKeyB64, x25519PublicKey: keys.x25519PublicKeyB64,
      }),
    }), harness.env);
    assert.equal(response.status, 201);
    const { requestId, verificationCode } = await response.json() as { requestId: string; verificationCode: string };
    const decide = (decision: string) => worker.fetch(new Request(root + '/pairing/remote-requests/' + requestId + '/decide', {
      method: 'POST', headers, body: JSON.stringify({ decision, verificationCode, allowedSpaces: ['create-something'] }),
    }), harness.env);
    // Both owners see the same pending snapshot before either can commit.
    const inbox = harness.inboxes.getInstance(await sha256Hex('micah@createsomething.io'))!;
    const fetch = inbox.fetch.bind(inbox);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let reads = 0;
    inbox.fetch = async request => {
      const result = await fetch(request);
      if (request.url.endsWith('?owner=1')) {
        if (outcome === 'expire') {
          harness.advanceTime(LIMITS.PAIRING_REMOTE_TTL_MS + 1);
          release();
        } else if (outcome === 'deny') {
          assert.equal((await decide('deny')).status, 200);
          release();
        } else if (++reads === 2) release();
        await gate;
      }
      return result;
    };
    if (outcome === 'approve') {
      const results = await Promise.all([decide('approve'), decide('approve')]);
      assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    } else {
      assert.equal((await decide('approve')).status, outcome === 'deny' ? 409 : 410);
    }
    const list = await worker.fetch(new Request(root + '/devices', { headers }), harness.env);
    const { devices } = await list.json() as { devices: { revokedAt?: number }[] };
    assert.equal(devices.filter(d => !d.revokedAt).length, outcome === 'approve' ? 1 : 0);
  });
}
