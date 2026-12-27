import assert from 'node:assert/strict';
import test from 'node:test';
import { IdentityVerifier } from '../src/auth/identity.js';
import { CLOSE_CODES, LIMITS, RELAY_PROTOCOL_VERSION } from '../src/contract/protocol.js';
import {
  base64UrlEncode,
  hostAuthTranscript,
  peerAuthTranscript,
  pushNotifyTranscript,
  signEd25519,
} from '../src/crypto/webcrypto.js';
import { createRelayWorker } from '../src/index.js';
import {
  MockWebSocket,
  createTestEs256Issuer,
  createTestRelayHarness,
  decryptCipherFrame,
  deriveAes256GcmKey,
  encryptCipherFrame,
  generateDeviceKeyBundle,
} from './helpers.js';

const ISSUER = 'https://id.createsomething.space';
const AUDIENCE = 'substrate-blood';

async function openRelaySocket(
  worker: ReturnType<typeof createRelayWorker>,
  env: ReturnType<typeof createTestRelayHarness>['env'],
  hostId: string,
  role: 'host' | 'peer',
): Promise<MockWebSocket> {
  const res = (await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/hosts/${hostId}/ws?role=${role}`, {
      headers: { Upgrade: 'websocket' },
    }),
    env,
  )) as unknown as { status: number; webSocket: MockWebSocket };
  assert.equal(res.status, 101);
  return res.webSocket;
}

async function setupPairedTopology() {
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

  const hostKeys = await generateDeviceKeyBundle();
  const macPeerKeys = await generateDeviceKeyBundle();
  const iosPeerKeys = await generateDeviceKeyBundle();
  const hostId = 'host_mac_studio';

  const qr1 = await worker.fetch(
    new Request('https://relay.createsomething.space/v1/pairing/qr/start', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostId,
        hostLabel: 'Mac Studio',
        hostEd25519PublicKey: hostKeys.ed25519PublicKeyB64,
        hostX25519PublicKey: hostKeys.x25519PublicKeyB64,
        allowedSpaces: ['create-something'],
        capabilityTier: 'operator',
      }),
    }),
    harness.env,
  );
  const qr1Data = (await qr1.json()) as { pairingId: string; nonce: string; hostDeviceId: string };
  const macClaim = await worker.fetch(
    new Request('https://relay.createsomething.space/v1/pairing/qr/claim', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingId: qr1Data.pairingId,
        nonce: qr1Data.nonce,
        label: 'MacBook Pro',
        ed25519PublicKey: macPeerKeys.ed25519PublicKeyB64,
        x25519PublicKey: macPeerKeys.x25519PublicKeyB64,
      }),
    }),
    harness.env,
  );
  const macPeerDevice = ((await macClaim.json()) as { device: { deviceId: string } }).device;

  const qr2 = await worker.fetch(
    new Request('https://relay.createsomething.space/v1/pairing/qr/start', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostId,
        hostLabel: 'Mac Studio',
        hostEd25519PublicKey: hostKeys.ed25519PublicKeyB64,
        hostX25519PublicKey: hostKeys.x25519PublicKeyB64,
        allowedSpaces: ['create-something'],
        capabilityTier: 'operator',
      }),
    }),
    harness.env,
  );
  const qr2Data = (await qr2.json()) as { pairingId: string; nonce: string };
  const iosClaim = await worker.fetch(
    new Request('https://relay.createsomething.space/v1/pairing/qr/claim', {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingId: qr2Data.pairingId,
        nonce: qr2Data.nonce,
        label: 'iPhone 17 Pro',
        ed25519PublicKey: iosPeerKeys.ed25519PublicKeyB64,
        x25519PublicKey: iosPeerKeys.x25519PublicKeyB64,
      }),
    }),
    harness.env,
  );
  const iosPeerDevice = ((await iosClaim.json()) as { device: { deviceId: string } }).device;

  return {
    harness,
    worker,
    ownerJwt,
    hostId,
    hostDeviceId: qr1Data.hostDeviceId,
    hostKeys,
    macPeerDeviceId: macPeerDevice.deviceId,
    macPeerKeys,
    iosPeerDeviceId: iosPeerDevice.deviceId,
    iosPeerKeys,
  };
}

async function authenticateHostSocket(
  ws: MockWebSocket,
  params: { hostId: string; deviceId: string; leaseEpoch: number; keys: Awaited<ReturnType<typeof generateDeviceKeyBundle>> },
) {
  const challenge = await ws.nextJson<{ type: string; nonce: string }>();
  assert.equal(challenge.type, 'challenge');
  const transcript = hostAuthTranscript({
    hostId: params.hostId,
    deviceId: params.deviceId,
    leaseEpoch: params.leaseEpoch,
    nonce: challenge.nonce,
    protocolVersion: RELAY_PROTOCOL_VERSION,
  });
  const signature = await signEd25519(params.keys.ed25519PrivateKey, transcript);
  ws.send(
    JSON.stringify({
      type: 'auth',
      role: 'host',
      hostId: params.hostId,
      deviceId: params.deviceId,
      leaseEpoch: params.leaseEpoch,
      protocolVersion: RELAY_PROTOCOL_VERSION,
      x25519PublicKey: params.keys.x25519PublicKeyB64,
      signature,
    }),
  );
  return ws.nextJson<Record<string, unknown>>();
}

async function authenticatePeerSocket(
  ws: MockWebSocket,
  params: {
    hostId: string;
    deviceId: string;
    sessionId: string;
    keys: Awaited<ReturnType<typeof generateDeviceKeyBundle>>;
  },
) {
  const challenge = await ws.nextJson<{ type: string; nonce: string }>();
  assert.equal(challenge.type, 'challenge');
  const transcript = peerAuthTranscript({
    hostId: params.hostId,
    deviceId: params.deviceId,
    sessionId: params.sessionId,
    nonce: challenge.nonce,
    protocolVersion: RELAY_PROTOCOL_VERSION,
  });
  const signature = await signEd25519(params.keys.ed25519PrivateKey, transcript);
  ws.send(
    JSON.stringify({
      type: 'auth',
      role: 'peer',
      hostId: params.hostId,
      deviceId: params.deviceId,
      sessionId: params.sessionId,
      protocolVersion: RELAY_PROTOCOL_VERSION,
      x25519PublicKey: params.keys.x25519PublicKeyB64,
      signature,
    }),
  );
  return ws.nextJson<Record<string, unknown>>();
}

test('full E2EE X25519 + HKDF-SHA256 + AES-256-GCM roundtrip across Host, Mac peer, and iOS peer', async () => {
  const ctx = await setupPairedTopology();

  const hostWs = await openRelaySocket(ctx.worker, ctx.harness.env, ctx.hostId, 'host');
  const hostAuthOk = await authenticateHostSocket(hostWs, {
    hostId: ctx.hostId,
    deviceId: ctx.hostDeviceId,
    leaseEpoch: 1,
    keys: ctx.hostKeys,
  });
  assert.equal(hostAuthOk.type, 'auth_ok');

  const macWs = await openRelaySocket(ctx.worker, ctx.harness.env, ctx.hostId, 'peer');
  const macAuthOk = await authenticatePeerSocket(macWs, {
    hostId: ctx.hostId,
    deviceId: ctx.macPeerDeviceId,
    sessionId: 'mac-peer-1',
    keys: ctx.macPeerKeys,
  });
  assert.equal(macAuthOk.type, 'auth_ok');
  assert.equal(macAuthOk.hostOnline, true);
  assert.equal((await hostWs.nextJson<{ type: string }>()).type, 'peer_joined');

  const iosWs = await openRelaySocket(ctx.worker, ctx.harness.env, ctx.hostId, 'peer');
  const iosAuthOk = await authenticatePeerSocket(iosWs, {
    hostId: ctx.hostId,
    deviceId: ctx.iosPeerDeviceId,
    sessionId: 'ios-peer-1',
    keys: ctx.iosPeerKeys,
  });
  assert.equal(iosAuthOk.type, 'auth_ok');
  assert.equal((await hostWs.nextJson<{ type: string }>()).type, 'peer_joined');

  // Derive independent per-session AEAD keys via X25519 + HKDF-SHA256.
  const hostMacKey = await deriveAes256GcmKey(ctx.hostKeys.x25519PrivateKey, ctx.macPeerKeys.x25519PublicKeyB64, 'mac-peer-1');
  const macHostKey = await deriveAes256GcmKey(
    ctx.macPeerKeys.x25519PrivateKey,
    macAuthOk.hostX25519PublicKey as string,
    'mac-peer-1',
  );
  const hostIosKey = await deriveAes256GcmKey(ctx.hostKeys.x25519PrivateKey, ctx.iosPeerKeys.x25519PublicKeyB64, 'ios-peer-1');
  const iosHostKey = await deriveAes256GcmKey(
    ctx.iosPeerKeys.x25519PrivateKey,
    iosAuthOk.hostX25519PublicKey as string,
    'ios-peer-1',
  );

  // iOS -> Host secret prompt (must remain completely opaque to relay).
  const iosRequest = {
    jsonrpc: '2.0',
    id: 1,
    method: 'chat.send',
    params: { spaceId: 'create-something', botId: 'canon', text: 'SUPER_SECRET_PROMPT_42' },
  };
  iosWs.send(JSON.stringify(await encryptCipherFrame(iosHostKey, 'ios-peer-1', 1, iosRequest)));
  const relayedIosFrame = await hostWs.nextJson<{
    type: 'cipher';
    sessionId: string;
    seq: number;
    nonce: string;
    ciphertext: string;
  }>();
  const decryptedIos = await decryptCipherFrame<typeof iosRequest>(hostIosKey, relayedIosFrame);
  assert.deepEqual(decryptedIos, iosRequest);

  // Mac peer -> Host -> Mac peer reply.
  const macRequest = {
    jsonrpc: '2.0',
    id: 2,
    method: 'status.get',
    params: { spaceId: 'create-something' },
  };
  macWs.send(JSON.stringify(await encryptCipherFrame(macHostKey, 'mac-peer-1', 1, macRequest)));
  const relayedMacFrame = await hostWs.nextJson<{
    type: 'cipher';
    sessionId: string;
    seq: number;
    nonce: string;
    ciphertext: string;
  }>();
  assert.deepEqual(await decryptCipherFrame<typeof macRequest>(hostMacKey, relayedMacFrame), macRequest);

  const macReply = { jsonrpc: '2.0', id: 2, result: { rpcVersion: 1, host: 'Mac Studio' } };
  hostWs.send(JSON.stringify(await encryptCipherFrame(hostMacKey, 'mac-peer-1', 2, macReply)));
  const receivedMacReply = await macWs.nextJson<{
    type: 'cipher';
    sessionId: string;
    seq: number;
    nonce: string;
    ciphertext: string;
  }>();
  assert.deepEqual(await decryptCipherFrame<typeof macReply>(macHostKey, receivedMacReply), macReply);

  // Verify relay metrics record only aggregate counters and no plaintext.
  const relayInstance = ctx.harness.relays.getInstance(ctx.hostId)!;
  const metrics = relayInstance.getMetricsSnapshot();
  assert.equal(metrics.framesRelayed, 3);
  assert.ok(metrics.bytesRelayed > 0);
  assert.equal(JSON.stringify(metrics).includes('SUPER_SECRET_PROMPT_42'), false);
});

test('monotonic leaseEpoch takeover supersedes prior host (4409) and rejects stale epochs (4408)', async () => {
  const ctx = await setupPairedTopology();

  const hostWs1 = await openRelaySocket(ctx.worker, ctx.harness.env, ctx.hostId, 'host');
  assert.equal(
    (
      await authenticateHostSocket(hostWs1, {
        hostId: ctx.hostId,
        deviceId: ctx.hostDeviceId,
        leaseEpoch: 1,
        keys: ctx.hostKeys,
      })
    ).type,
    'auth_ok',
  );

  const peerWs = await openRelaySocket(ctx.worker, ctx.harness.env, ctx.hostId, 'peer');
  assert.equal(
    (
      await authenticatePeerSocket(peerWs, {
        hostId: ctx.hostId,
        deviceId: ctx.iosPeerDeviceId,
        sessionId: 'ios-takeover',
        keys: ctx.iosPeerKeys,
      })
    ).type,
    'auth_ok',
  );
  assert.equal((await hostWs1.nextJson<{ type: string }>()).type, 'peer_joined');

  // Reconnect with epoch 2: supersedes epoch 1 cleanly.
  const hostWs2 = await openRelaySocket(ctx.worker, ctx.harness.env, ctx.hostId, 'host');
  const takeoverOk = await authenticateHostSocket(hostWs2, {
    hostId: ctx.hostId,
    deviceId: ctx.hostDeviceId,
    leaseEpoch: 2,
    keys: ctx.hostKeys,
  });
  assert.equal(takeoverOk.type, 'auth_ok');
  assert.equal(takeoverOk.leaseEpoch, 2);

  const oldHostClose = await hostWs1.waitForClose();
  assert.equal(oldHostClose.code, CLOSE_CODES.SUPERSEDED_BY_NEWER_EPOCH);

  const peerHostOnline = await peerWs.nextJson<{ type: string; leaseEpoch: number }>();
  assert.equal(peerHostOnline.type, 'host_online');
  assert.equal(peerHostOnline.leaseEpoch, 2);

  // Stale epochs 1 and 2 must both be rejected with 4408.
  for (const staleEpoch of [1, 2]) {
    const staleWs = await openRelaySocket(ctx.worker, ctx.harness.env, ctx.hostId, 'host');
    const challenge = await staleWs.nextJson<{ type: string; nonce: string }>();
    const transcript = hostAuthTranscript({
      hostId: ctx.hostId,
      deviceId: ctx.hostDeviceId,
      leaseEpoch: staleEpoch,
      nonce: challenge.nonce,
      protocolVersion: RELAY_PROTOCOL_VERSION,
    });
    const sig = await signEd25519(ctx.hostKeys.ed25519PrivateKey, transcript);
    staleWs.send(
      JSON.stringify({
        type: 'auth',
        role: 'host',
        hostId: ctx.hostId,
        deviceId: ctx.hostDeviceId,
        leaseEpoch: staleEpoch,
        protocolVersion: RELAY_PROTOCOL_VERSION,
        signature: sig,
      }),
    );
    const closeEvt = await staleWs.waitForClose();
    assert.equal(closeEvt.code, CLOSE_CODES.STALE_LEASE_EPOCH);
  }
});

for (const operation of ['revoke', 'policy'] as const) {
  test(`${operation} disconnects only the affected peer before acknowledgment`, async () => {
    const ctx = await setupPairedTopology();

    const hostWs = await openRelaySocket(ctx.worker, ctx.harness.env, ctx.hostId, 'host');
    await authenticateHostSocket(hostWs, {
      hostId: ctx.hostId,
      deviceId: ctx.hostDeviceId,
      leaseEpoch: 1,
      keys: ctx.hostKeys,
    });

    const macWs = await openRelaySocket(ctx.worker, ctx.harness.env, ctx.hostId, 'peer');
    await authenticatePeerSocket(macWs, {
      hostId: ctx.hostId,
      deviceId: ctx.macPeerDeviceId,
      sessionId: 'mac-stays',
      keys: ctx.macPeerKeys,
    });
    await hostWs.nextJson();

    const iosWs = await openRelaySocket(ctx.worker, ctx.harness.env, ctx.hostId, 'peer');
    await authenticatePeerSocket(iosWs, {
      hostId: ctx.hostId,
      deviceId: ctx.iosPeerDeviceId,
      sessionId: 'ios-revoked',
      keys: ctx.iosPeerKeys,
    });
    await hostWs.nextJson();

    const revokeRes = await ctx.worker.fetch(
      new Request(`https://relay.createsomething.space/v1/devices/${ctx.iosPeerDeviceId}/${operation}`, {
        method: operation === 'policy' ? 'PATCH' : 'POST',
        ...(operation === 'policy' ? { body: JSON.stringify({ allowedSpaces: ['other-space'] }) } : {}),
        headers: { Authorization: `Bearer ${ctx.ownerJwt}` },
      }),
      ctx.harness.env,
    );
    assert.equal(revokeRes.status, 200);
    const revokeData = (await revokeRes.json()) as { disconnectedSockets: number };
    assert.equal(revokeData.disconnectedSockets, 1);

    const iosClose = await iosWs.waitForClose();
    assert.equal(iosClose.code, CLOSE_CODES.FORBIDDEN_OR_REVOKED);

    const peerRevokedEvt = await hostWs.nextJson<{ type: string; sessionId: string; deviceId: string }>();
    assert.equal(peerRevokedEvt.type, 'peer_revoked');
    assert.equal(peerRevokedEvt.sessionId, 'ios-revoked');
    assert.equal(peerRevokedEvt.deviceId, ctx.iosPeerDeviceId);

    // Mac peer stays connected and healthy.
    macWs.send(JSON.stringify({ type: 'ping' }));
    const pong = await macWs.nextJson<{ type: string }>();
    assert.equal(pong.type, 'pong');
  });
}

test('oversized cipher frame closes sender with 4413 FRAME_TOO_LARGE', async () => {
  const ctx = await setupPairedTopology();
  const hostWs = await openRelaySocket(ctx.worker, ctx.harness.env, ctx.hostId, 'host');
  await authenticateHostSocket(hostWs, {
    hostId: ctx.hostId,
    deviceId: ctx.hostDeviceId,
    leaseEpoch: 1,
    keys: ctx.hostKeys,
  });

  const oversizedFrame = JSON.stringify({
    type: 'cipher',
    sessionId: 'ios-peer-1',
    seq: 1,
    nonce: base64UrlEncode(new Uint8Array(12).fill(7)),
    ciphertext: 'A'.repeat(LIMITS.MAX_CIPHER_FRAME_BYTES + 128),
  });
  hostWs.send(oversizedFrame);
  const closeEvt = await hostWs.waitForClose();
  assert.equal(closeEvt.code, CLOSE_CODES.FRAME_TOO_LARGE);
});

test('host-signed metadata-only push notification succeeds; forged signature and body/transcript fail closed', async () => {
  const ctx = await setupPairedTopology();
  const ts = ctx.harness.now();
  const nonce = base64UrlEncode(new Uint8Array(16).fill(9));
  const transcript = pushNotifyTranscript({
    hostId: ctx.hostId,
    deviceId: ctx.hostDeviceId,
    category: 'turn_completed',
    spaceId: 'create-something',
    targetDeviceIds: [ctx.iosPeerDeviceId],
    badgeCount: 1,
    timestamp: ts,
    nonce,
  });
  const signature = await signEd25519(ctx.hostKeys.ed25519PrivateKey, transcript);

  const okRes = await ctx.worker.fetch(
    new Request('https://relay.createsomething.space/v1/push/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostId: ctx.hostId,
        deviceId: ctx.hostDeviceId,
        targetDeviceIds: [ctx.iosPeerDeviceId],
        category: 'turn_completed',
        spaceId: 'create-something',
        badgeCount: 1,
        timestamp: ts,
        nonce,
        signature,
      }),
    }),
    ctx.harness.env,
  );
  assert.equal(okRes.status, 202);
  const okBody = (await okRes.json()) as { accepted: boolean; targetCount: number; deliveryMode: string };
  assert.equal(okBody.accepted, true);
  assert.equal(okBody.targetCount, 1);
  assert.equal(okBody.deliveryMode, 'queued_phase3_apns_stub');

  // Forged signature signed by wrong key fails closed.
  const wrongSig = await signEd25519(ctx.iosPeerKeys.ed25519PrivateKey, transcript);
  const forgedRes = await ctx.worker.fetch(
    new Request('https://relay.createsomething.space/v1/push/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostId: ctx.hostId,
        deviceId: ctx.hostDeviceId,
        targetDeviceIds: [ctx.iosPeerDeviceId],
        category: 'turn_completed',
        spaceId: 'create-something',
        badgeCount: 1,
        timestamp: ts,
        nonce,
        signature: wrongSig,
      }),
    }),
    ctx.harness.env,
  );
  assert.equal(forgedRes.status, 401);

  // Body/transcript leakage fails closed.
  const leakRes = await ctx.worker.fetch(
    new Request('https://relay.createsomething.space/v1/push/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostId: ctx.hostId,
        deviceId: ctx.hostDeviceId,
        targetDeviceIds: [ctx.iosPeerDeviceId],
        category: 'turn_completed',
        spaceId: 'create-something',
        timestamp: ts,
        nonce,
        signature,
        body: 'Sensitive transcript leaked',
      }),
    }),
    ctx.harness.env,
  );
  assert.equal(leakRes.status, 400);
});

for (const role of ['host', 'peer'] as const) {
  test(`disconnect during ${role} registry lookup does not publish a session`, async () => {
    const ctx = await setupPairedTopology();
    const ws = await openRelaySocket(ctx.worker, ctx.harness.env, ctx.hostId, role);
    const registry = ctx.harness.registries.getInstance('usr_micah')!;
    const original = registry.fetch.bind(registry);
    let interrupted = false;
    registry.fetch = async request => {
      const reply = await original(request);
      if (request.method === 'GET' && !interrupted) {
        interrupted = true;
        ws.close(1000, 'cancelled');
        await ws.waitForClose();
      }
      return reply;
    };
    const host = { hostId: ctx.hostId, deviceId: ctx.hostDeviceId, leaseEpoch: 1, keys: ctx.hostKeys };
    const peer = { hostId: ctx.hostId, deviceId: ctx.macPeerDeviceId, sessionId: 'retry-1', keys: ctx.macPeerKeys };
    await assert.rejects(role === 'host' ? authenticateHostSocket(ws, host) : authenticatePeerSocket(ws, peer), /socket_closed/);
    assert.equal(interrupted, true);
    // Reuse the same session ID or lease. The cancelled attempt must not own it.
    const retry = await openRelaySocket(ctx.worker, ctx.harness.env, ctx.hostId, role);
    const ack = role === 'host' ? await authenticateHostSocket(retry, host) : await authenticatePeerSocket(retry, peer);
    assert.equal(ack.type, 'auth_ok');
  });
}
