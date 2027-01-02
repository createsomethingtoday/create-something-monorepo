import assert from 'node:assert/strict';
import test from 'node:test';
import { IdentityVerifier } from '../src/auth/identity.js';
import {
  base64UrlDecode,
  base64UrlEncode,
  pushNotifyTranscript,
  signEd25519,
  utf8ToBytes,
  verifyEs256Jwk,
} from '../src/crypto/webcrypto.js';
import { HostRelayDO } from '../src/durable-objects/host-relay.js';
import { createRelayWorker } from '../src/index.js';
import { ApnsPushGateway, buildApnsPayload, mintApnsProviderJwt } from '../src/push/apns.js';
import {
  createMemoryState,
  createMockUpgradeResponse,
  createMockWebSocketPair,
  createTestEs256Issuer,
  createTestRelayHarness,
  generateDeviceKeyBundle,
} from './helpers.js';

function arrayBufferToPem(pkcs8: ArrayBuffer): string {
  const bytes = new Uint8Array(pkcs8);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) binary += String.fromCharCode(bytes[i]!);
  const b64 = btoa(binary);
  const lines = b64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN PRIVATE KEY-----\n${lines.join('\n')}\n-----END PRIVATE KEY-----`;
}

async function createTestApnsKey() {
  const kp = (await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', kp.privateKey);
  const publicJwk = (await crypto.subtle.exportKey('jwk', kp.publicKey)) as JsonWebKey;
  return { pem: arrayBufferToPem(pkcs8), publicJwk };
}

test('mintApnsProviderJwt signs valid ES256 provider JWT verifiable by public P-256 JWK', async () => {
  const { pem, publicJwk } = await createTestApnsKey();
  const jwt = await mintApnsProviderJwt(
    {
      teamId: 'TEAM123456',
      keyId: 'KEY9876543',
      privateKeyPem: pem,
      topic: 'agency.createsomething.substrate.mobile',
      sandbox: true,
    },
    1_800_000_000,
  );
  const [h, p, s] = jwt.split('.') as [string, string, string];
  const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(h))) as { alg: string; kid: string };
  const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(p))) as { iss: string; iat: number };
  assert.equal(header.alg, 'ES256');
  assert.equal(header.kid, 'KEY9876543');
  assert.equal(claims.iss, 'TEAM123456');
  assert.equal(claims.iat, 1_800_000_000);
  assert.equal(await verifyEs256Jwk(publicJwk, utf8ToBytes(`${h}.${p}`), base64UrlDecode(s)), true);
});

test('buildApnsPayload emits fixed metadata-only loc-key and zero transcript/body fields', () => {
  const payload = buildApnsPayload({
    hostId: 'host_studio',
    spaceId: 'create-something',
    category: 'needs_approval',
    badgeCount: 3,
  });
  const encoded = JSON.stringify(payload);
  assert.ok(encoded.includes('SUBSTRATE_NEEDS_APPROVAL'));
  assert.equal(encoded.includes('"body"'), false);
  assert.equal(encoded.includes('"title"'), false);
  assert.equal(encoded.includes('"prompt"'), false);
  assert.equal(encoded.includes('"transcript"'), false);
});

test('APNs gateway delivers 200 and automatically retires HTTP 410 tokens in DeviceRegistryDO', async () => {
  const { pem } = await createTestApnsKey();
  const issuer = await createTestEs256Issuer();
  const harness = createTestRelayHarness();
  const verifier = new IdentityVerifier({
    fetchFn: async () => new Response(JSON.stringify({ keys: [issuer.jwk] }), { status: 200 }),
    nowFn: harness.now,
  });
  const worker = createRelayWorker({ identityVerifier: verifier, nowFn: harness.now });
  const nowSec = Math.floor(harness.now() / 1000);
  const ownerJwt = await issuer.mintJwt({
    iss: 'https://id.createsomething.space',
    aud: 'substrate-blood',
    sub: 'usr_apns',
    email: 'micah@createsomething.io',
    email_verified: true,
    kind: 'identity_access_token',
    session_version: 2,
    iat: nowSec - 10,
    exp: nowSec + 900,
  });

  const hostKeys = await generateDeviceKeyBundle();
  const iosOkKeys = await generateDeviceKeyBundle();
  const iosGoneKeys = await generateDeviceKeyBundle();
  const hostId = 'host_apns_studio';

  // Pair two iOS peers via QR.
  const qr1 = (await (
    await worker.fetch(
      new Request('https://relay.createsomething.space/v1/pairing/qr/start', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostId,
          hostLabel: 'APNs Host',
          hostEd25519PublicKey: hostKeys.ed25519PublicKeyB64,
          hostX25519PublicKey: hostKeys.x25519PublicKeyB64,
          allowedSpaces: ['create-something'],
          capabilityTier: 'operator',
        }),
      }),
      harness.env,
    )
  ).json()) as { pairingId: string; nonce: string; hostDeviceId: string };
  const iosOk = (
    (await (
      await worker.fetch(
        new Request('https://relay.createsomething.space/v1/pairing/qr/claim', {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pairingId: qr1.pairingId,
            nonce: qr1.nonce,
            label: 'iPhone Active',
            ed25519PublicKey: iosOkKeys.ed25519PublicKeyB64,
            x25519PublicKey: iosOkKeys.x25519PublicKeyB64,
          }),
        }),
        harness.env,
      )
    ).json()) as { device: { deviceId: string } }
  ).device;

  const qr2 = (await (
    await worker.fetch(
      new Request('https://relay.createsomething.space/v1/pairing/qr/start', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostId,
          hostLabel: 'APNs Host',
          hostEd25519PublicKey: hostKeys.ed25519PublicKeyB64,
          hostX25519PublicKey: hostKeys.x25519PublicKeyB64,
          allowedSpaces: ['create-something'],
          capabilityTier: 'operator',
        }),
      }),
      harness.env,
    )
  ).json()) as { pairingId: string; nonce: string };
  const iosGone = (
    (await (
      await worker.fetch(
        new Request('https://relay.createsomething.space/v1/pairing/qr/claim', {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pairingId: qr2.pairingId,
            nonce: qr2.nonce,
            label: 'iPhone Uninstalled',
            ed25519PublicKey: iosGoneKeys.ed25519PublicKeyB64,
            x25519PublicKey: iosGoneKeys.x25519PublicKeyB64,
          }),
        }),
        harness.env,
      )
    ).json()) as { device: { deviceId: string } }
  ).device;

  const tokenOk = 'a'.repeat(64);
  const tokenGone = 'b'.repeat(64);
  assert.equal(
    (
      await worker.fetch(
        new Request(`https://relay.createsomething.space/v1/devices/${iosOk.deviceId}/push-token`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ apnsToken: tokenOk }),
        }),
        harness.env,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await worker.fetch(
        new Request(`https://relay.createsomething.space/v1/devices/${iosGone.deviceId}/push-token`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ apnsToken: tokenGone }),
        }),
        harness.env,
      )
    ).status,
    200,
  );

  // Inject mock APNs gateway returning 200 for tokenOk and 410 for tokenGone.
  const apnsCalls: string[] = [];
  const gateway = new ApnsPushGateway(
    {
      teamId: 'TEAM123456',
      keyId: 'KEY9876543',
      privateKeyPem: pem,
      topic: 'agency.createsomething.substrate.mobile',
      sandbox: true,
    },
    {
      nowFn: harness.now,
      fetchFn: async (input) => {
        const urlStr = String(input);
        apnsCalls.push(urlStr);
        if (urlStr.includes(tokenGone)) {
          return new Response(JSON.stringify({ reason: 'Unregistered' }), { status: 410 });
        }
        return new Response(null, { status: 200 });
      },
    },
  );

  const relayState = createMemoryState();
  await relayState.storage.put('host_id', hostId);
  await relayState.storage.put('owner_sub', 'usr_apns');
  const relayDO = new HostRelayDO(relayState, harness.env, {
    webSocketPairFactory: createMockWebSocketPair,
    upgradeResponseFactory: createMockUpgradeResponse,
    apnsGateway: gateway,
    nowFn: harness.now,
  });

  const ts = harness.now();
  const nonce = base64UrlEncode(new Uint8Array(16).fill(7));
  const targetIds = [iosOk.deviceId, iosGone.deviceId].sort();
  const sig = await signEd25519(
    hostKeys.ed25519PrivateKey,
    pushNotifyTranscript({
      hostId,
      deviceId: qr1.hostDeviceId,
      category: 'turn_completed',
      spaceId: 'create-something',
      targetDeviceIds: targetIds,
      badgeCount: 1,
      timestamp: ts,
      nonce,
    }),
  );

  const pushRes = await relayDO.fetch(
    new Request('https://relay.internal/internal/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostId,
        deviceId: qr1.hostDeviceId,
        targetDeviceIds: targetIds,
        category: 'turn_completed',
        spaceId: 'create-something',
        badgeCount: 1,
        timestamp: ts,
        nonce,
        signature: sig,
      }),
    }),
  );
  assert.equal(pushRes.status, 202);
  const body = (await pushRes.json()) as {
    accepted: boolean;
    deliveredCount: number;
    retiredCount: number;
    failedCount: number;
    deliveryMode: string;
  };
  assert.equal(body.accepted, true);
  assert.equal(body.deliveryMode, 'apns_delivered');
  assert.equal(body.deliveredCount, 1);
  assert.equal(body.retiredCount, 1);
  assert.equal(body.failedCount, 0);
  assert.equal(apnsCalls.length, 2);

  // Confirm tokenGone was retired in DeviceRegistryDO while tokenOk remains.
  const devicesRes = (await (
    await worker.fetch(
      new Request('https://relay.createsomething.space/v1/devices', {
        headers: { Authorization: `Bearer ${ownerJwt}` },
      }),
      harness.env,
    )
  ).json()) as { devices: Array<{ deviceId: string; apnsToken?: string }> };
  assert.equal(devicesRes.devices.find((d) => d.deviceId === iosOk.deviceId)?.apnsToken, tokenOk);
  assert.equal(devicesRes.devices.find((d) => d.deviceId === iosGone.deviceId)?.apnsToken, undefined);

  // Denied webflow Space push fails closed.
  const wfSig = await signEd25519(
    hostKeys.ed25519PrivateKey,
    pushNotifyTranscript({
      hostId,
      deviceId: qr1.hostDeviceId,
      category: 'turn_completed',
      spaceId: 'webflow',
      targetDeviceIds: [iosOk.deviceId],
      timestamp: ts,
      nonce,
    }),
  );
  const wfRes = await relayDO.fetch(
    new Request('https://relay.internal/internal/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostId,
        deviceId: qr1.hostDeviceId,
        targetDeviceIds: [iosOk.deviceId],
        category: 'turn_completed',
        spaceId: 'webflow',
        timestamp: ts,
        nonce,
        signature: wfSig,
      }),
    }),
  );
  assert.equal(wfRes.status, 403);
  const remove = await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/devices/${iosOk.deviceId}/push-token`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${ownerJwt}` },
    }), harness.env,
  );
  assert.equal(remove.status, 200);
  assert.equal((await remove.json() as { retired: boolean }).retired, true);
});

test('per-device APNs environment routes sandbox and production targets independently and rejects invalid values', async () => {
  const { pem } = await createTestApnsKey();
  const issuer = await createTestEs256Issuer();
  const harness = createTestRelayHarness();
  const verifier = new IdentityVerifier({
    fetchFn: async () => new Response(JSON.stringify({ keys: [issuer.jwk] }), { status: 200 }),
    nowFn: harness.now,
  });
  const worker = createRelayWorker({ identityVerifier: verifier, nowFn: harness.now });
  const nowSec = Math.floor(harness.now() / 1000);
  const ownerJwt = await issuer.mintJwt({
    iss: 'https://id.createsomething.space',
    aud: 'substrate-blood',
    sub: 'usr_apns_env',
    email: 'micah@createsomething.io',
    email_verified: true,
    kind: 'identity_access_token',
    session_version: 2,
    iat: nowSec - 10,
    exp: nowSec + 900,
  });
  const hostKeys = await generateDeviceKeyBundle();
  const devPhoneKeys = await generateDeviceKeyBundle();
  const prodPhoneKeys = await generateDeviceKeyBundle();
  const hostId = 'host_apns_env';

  async function pairPeer(keys: Awaited<ReturnType<typeof generateDeviceKeyBundle>>, label: string) {
    const start = (await (await worker.fetch(
      new Request('https://relay.createsomething.space/v1/pairing/qr/start', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostId,
          hostLabel: 'Mac Studio',
          hostEd25519PublicKey: hostKeys.ed25519PublicKeyB64,
          hostX25519PublicKey: hostKeys.x25519PublicKeyB64,
          allowedSpaces: ['create-something'],
          capabilityTier: 'observer',
        }),
      }),
      harness.env,
    )).json()) as { pairingId: string; nonce: string; hostDeviceId: string };
    const claimed = (await (await worker.fetch(
      new Request('https://relay.createsomething.space/v1/pairing/qr/claim', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pairingId: start.pairingId,
          nonce: start.nonce,
          label,
          ed25519PublicKey: keys.ed25519PublicKeyB64,
          x25519PublicKey: keys.x25519PublicKeyB64,
        }),
      }),
      harness.env,
    )).json()) as { device: { deviceId: string } };
    return { hostDeviceId: start.hostDeviceId, deviceId: claimed.device.deviceId };
  }

  const devPeer = await pairPeer(devPhoneKeys, 'Debug iPhone');
  const prodPeer = await pairPeer(prodPhoneKeys, 'App Store iPhone');
  const devToken = 'c'.repeat(64);
  const prodToken = 'd'.repeat(64);

  // Reject invalid environment values.
  const badEnv = await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/devices/${devPeer.deviceId}/push-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ apnsToken: devToken, environment: 'staging' }),
    }),
    harness.env,
  );
  assert.equal(badEnv.status, 400);

  // Register debug device explicitly as sandbox, and App Store device with omitted environment (falls back to config.sandbox=false).
  assert.equal((await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/devices/${devPeer.deviceId}/push-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ apnsToken: devToken, environment: 'sandbox' }),
    }),
    harness.env,
  )).status, 200);
  assert.equal((await worker.fetch(
    new Request(`https://relay.createsomething.space/v1/devices/${prodPeer.deviceId}/push-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ apnsToken: prodToken }),
    }),
    harness.env,
  )).status, 200);

  const calls: string[] = [];
  const gateway = new ApnsPushGateway(
    {
      teamId: 'TEAM123456',
      keyId: 'KEY9876543',
      privateKeyPem: pem,
      topic: 'agency.createsomething.substrate.mobile',
      sandbox: false,
    },
    {
      nowFn: harness.now,
      fetchFn: async (input) => {
        calls.push(String(input));
        return new Response(null, { status: 200 });
      },
    },
  );

  const relayState = createMemoryState();
  await relayState.storage.put('host_id', hostId);
  await relayState.storage.put('owner_sub', 'usr_apns_env');
  const relayDO = new HostRelayDO(relayState, harness.env, {
    webSocketPairFactory: createMockWebSocketPair,
    upgradeResponseFactory: createMockUpgradeResponse,
    apnsGateway: gateway,
    nowFn: harness.now,
  });

  const ts = harness.now();
  const nonce = base64UrlEncode(new Uint8Array(16).fill(9));
  const targetIds = [devPeer.deviceId, prodPeer.deviceId].sort();
  const sig = await signEd25519(
    hostKeys.ed25519PrivateKey,
    pushNotifyTranscript({
      hostId,
      deviceId: devPeer.hostDeviceId,
      category: 'turn_completed',
      spaceId: 'create-something',
      targetDeviceIds: targetIds,
      timestamp: ts,
      nonce,
    }),
  );

  const pushRes = await relayDO.fetch(
    new Request('https://relay.internal/internal/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hostId,
        deviceId: devPeer.hostDeviceId,
        targetDeviceIds: targetIds,
        category: 'turn_completed',
        spaceId: 'create-something',
        timestamp: ts,
        nonce,
        signature: sig,
      }),
    }),
  );
  assert.equal(pushRes.status, 202);
  assert.equal(calls.length, 2);
  assert.ok(calls.includes(`https://api.sandbox.push.apple.com/3/device/${devToken}`));
  assert.ok(calls.includes(`https://api.push.apple.com/3/device/${prodToken}`));
});
