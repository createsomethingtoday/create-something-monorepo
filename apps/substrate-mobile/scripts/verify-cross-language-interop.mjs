import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IdentityVerifier } from '../../../packages/substrate-relay/src/auth/identity.ts';
import { RELAY_PROTOCOL_VERSION } from '../../../packages/substrate-relay/src/contract/protocol.ts';
import {
  base64UrlEncode,
  hostAuthTranscript,
  peerAuthTranscript,
  pushNotifyTranscript,
  signEd25519,
  verifyEd25519,
} from '../../../packages/substrate-relay/src/crypto/webcrypto.ts';
import { createRelayWorker } from '../../../packages/substrate-relay/src/index.ts';
import {
  createTestEs256Issuer,
  createTestRelayHarness,
  decryptCipherFrame,
  deriveAes256GcmKey,
  encryptCipherFrame,
  generateDeviceKeyBundle,
} from '../../../packages/substrate-relay/test/helpers.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(__dirname, '..');
const binDir = execFileSync('swift', ['build', '--package-path', packageDir, '--show-bin-path'], {
  encoding: 'utf8',
}).trim();
const daemonBin = path.join(binDir, 'substrate-tunnel-daemon');

function swiftInterop(command) {
  const raw = execFileSync(daemonBin, ['--interop-selftest'], {
    input: JSON.stringify(command),
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  return JSON.parse(raw.trim());
}

// 1. Generate real Apple CryptoKit Ed25519 + X25519 keypairs for a Swift host and Swift iOS client.
const swiftHostKeys = swiftInterop({ op: 'keygen' });
const swiftIosKeys = swiftInterop({ op: 'keygen' });
const nodeKeys = await generateDeviceKeyBundle();

// 2. Verify Swift CryptoKit Ed25519 signatures in Node Web Crypto for all 3 transcripts.
const hostId = 'host_interop_studio';
const sessionId = 'ios-interop-1';
const nonce = base64UrlEncode(new Uint8Array(24).fill(0x42));
const pushNonce = base64UrlEncode(new Uint8Array(16).fill(0x5a));
const nowMs = Date.now();

const hostSigs = swiftInterop({
  op: 'sign_transcripts',
  ed25519PrivateKeyB64: swiftHostKeys.ed25519PrivateKeyB64,
  x25519PrivateKeyB64: swiftHostKeys.x25519PrivateKeyB64,
  hostId,
  deviceId: 'dev_swift_host',
  sessionId,
  leaseEpoch: 1,
  nonce,
  protocolVersion: RELAY_PROTOCOL_VERSION,
  category: 'needs_approval',
  spaceId: 'create-something',
  targetDeviceIds: ['dev_ios_interop'],
  badgeCount: 2,
  timestamp: nowMs,
  pushNonce,
});

assert.equal(
  await verifyEd25519(
    swiftHostKeys.ed25519PublicKeyB64,
    hostAuthTranscript({ hostId, deviceId: 'dev_swift_host', leaseEpoch: 1, nonce, protocolVersion: RELAY_PROTOCOL_VERSION }),
    hostSigs.hostAuthSignature,
  ),
  true,
  'Swift hostAuthSignature must verify in Node Web Crypto',
);

assert.equal(
  await verifyEd25519(
    swiftHostKeys.ed25519PublicKeyB64,
    peerAuthTranscript({ hostId, deviceId: 'dev_swift_host', sessionId, nonce, protocolVersion: RELAY_PROTOCOL_VERSION }),
    hostSigs.peerAuthSignature,
  ),
  true,
  'Swift peerAuthSignature must verify in Node Web Crypto',
);

assert.equal(
  await verifyEd25519(
    swiftHostKeys.ed25519PublicKeyB64,
    pushNotifyTranscript({
      hostId,
      deviceId: 'dev_swift_host',
      category: 'needs_approval',
      spaceId: 'create-something',
      targetDeviceIds: ['dev_ios_interop'],
      badgeCount: 2,
      timestamp: nowMs,
      nonce: pushNonce,
    }),
    hostSigs.pushNotifySignature,
  ),
  true,
  'Swift pushNotifySignature must verify in Node Web Crypto',
);

// 3. Verify Node Web Crypto Ed25519 signature inside Swift CryptoKit (and reject tampered message).
const nodeMessage = 'substrate-interop-ed25519-check';
const nodeSig = await signEd25519(nodeKeys.ed25519PrivateKey, nodeMessage);
assert.equal(
  swiftInterop({
    op: 'verify_ed25519',
    publicKeyB64: nodeKeys.ed25519PublicKeyB64,
    message: nodeMessage,
    signatureB64: nodeSig,
  }).valid,
  true,
  'Node Ed25519 signature must verify in Swift CryptoKit',
);
assert.equal(
  swiftInterop({
    op: 'verify_ed25519',
    publicKeyB64: nodeKeys.ed25519PublicKeyB64,
    message: `${nodeMessage}-tampered`,
    signatureB64: nodeSig,
  }).valid,
  false,
  'Tampered Ed25519 signature must fail in Swift CryptoKit',
);

// 4. Live HostRelayDO splice using Swift-generated Ed25519 keys + Swift <-> Node X25519/HKDF/AES-256-GCM frames.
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
  sub: 'usr_interop',
  email: 'micah@createsomething.io',
  email_verified: true,
  kind: 'identity_access_token',
  session_version: 2,
  iat: nowSec - 10,
  exp: nowSec + 900,
});

const qrRes = await worker.fetch(
  new Request('https://relay.createsomething.space/v1/pairing/qr/start', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      hostId,
      hostLabel: 'Swift Studio',
      hostEd25519PublicKey: swiftHostKeys.ed25519PublicKeyB64,
      hostX25519PublicKey: swiftHostKeys.x25519PublicKeyB64,
      allowedSpaces: ['create-something'],
      capabilityTier: 'operator',
    }),
  }),
  harness.env,
);
assert.equal(qrRes.status, 201);
const qr = await qrRes.json();

const claimRes = await worker.fetch(
  new Request('https://relay.createsomething.space/v1/pairing/qr/claim', {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pairingId: qr.pairingId,
      nonce: qr.nonce,
      label: 'Node Interop Peer',
      ed25519PublicKey: nodeKeys.ed25519PublicKeyB64,
      x25519PublicKey: nodeKeys.x25519PublicKeyB64,
    }),
  }),
  harness.env,
);
assert.equal(claimRes.status, 201);
const claimedPeer = (await claimRes.json()).device;

const hostUpgrade = await worker.fetch(
  new Request(`https://relay.createsomething.space/v1/hosts/${hostId}/ws?role=host`, { headers: { Upgrade: 'websocket' } }),
  harness.env,
);
const hostWs = hostUpgrade.webSocket;
const hostChallenge = await hostWs.nextJson();
const swiftHostAuth = swiftInterop({
  op: 'sign_transcripts',
  ed25519PrivateKeyB64: swiftHostKeys.ed25519PrivateKeyB64,
  x25519PrivateKeyB64: swiftHostKeys.x25519PrivateKeyB64,
  hostId,
  deviceId: qr.hostDeviceId,
  sessionId,
  leaseEpoch: 1,
  nonce: hostChallenge.nonce,
  protocolVersion: RELAY_PROTOCOL_VERSION,
  category: 'turn_completed',
  spaceId: 'create-something',
  targetDeviceIds: [claimedPeer.deviceId],
  badgeCount: 1,
  timestamp: harness.now(),
  pushNonce,
});
hostWs.send(
  JSON.stringify({
    type: 'auth',
    role: 'host',
    hostId,
    deviceId: qr.hostDeviceId,
    leaseEpoch: 1,
    protocolVersion: RELAY_PROTOCOL_VERSION,
    x25519PublicKey: swiftHostKeys.x25519PublicKeyB64,
    signature: swiftHostAuth.hostAuthSignature,
  }),
);
assert.equal((await hostWs.nextJson()).type, 'auth_ok');

const peerUpgrade = await worker.fetch(
  new Request(`https://relay.createsomething.space/v1/hosts/${hostId}/ws?role=peer`, { headers: { Upgrade: 'websocket' } }),
  harness.env,
);
const peerWs = peerUpgrade.webSocket;
const peerChallenge = await peerWs.nextJson();
const peerSig = await signEd25519(
  nodeKeys.ed25519PrivateKey,
  peerAuthTranscript({ hostId, deviceId: claimedPeer.deviceId, sessionId, nonce: peerChallenge.nonce, protocolVersion: RELAY_PROTOCOL_VERSION }),
);
peerWs.send(
  JSON.stringify({
    type: 'auth',
    role: 'peer',
    hostId,
    deviceId: claimedPeer.deviceId,
    sessionId,
    protocolVersion: RELAY_PROTOCOL_VERSION,
    x25519PublicKey: nodeKeys.x25519PublicKeyB64,
    signature: peerSig,
  }),
);
const peerAuthOk = await peerWs.nextJson();
assert.equal(peerAuthOk.type, 'auth_ok');
assert.equal((await hostWs.nextJson()).type, 'peer_joined');

// 4a. Swift CryptoKit -> HostRelayDO -> Node Web Crypto decrypt
const swiftSealed = swiftInterop({
  op: 'seal_cipher',
  localX25519PrivateKeyB64: swiftHostKeys.x25519PrivateKeyB64,
  remoteX25519PublicKeyB64: nodeKeys.x25519PublicKeyB64,
  sessionId,
  seq: 1,
  payload: { kind: 'swift_to_node', text: 'CRYPTOKIT_TO_WEBCRYPTO_OK' },
});
hostWs.send(JSON.stringify(swiftSealed));
const relayedToNode = await peerWs.nextJson();
const nodeSessionKey = await deriveAes256GcmKey(nodeKeys.x25519PrivateKey, swiftHostKeys.x25519PublicKeyB64, sessionId);
assert.deepEqual(await decryptCipherFrame(nodeSessionKey, relayedToNode), {
  kind: 'swift_to_node',
  text: 'CRYPTOKIT_TO_WEBCRYPTO_OK',
});

// 4b. Node Web Crypto -> HostRelayDO -> Swift CryptoKit decrypt
const nodeSealed = await encryptCipherFrame(nodeSessionKey, sessionId, 2, {
  kind: 'node_to_swift',
  text: 'WEBCRYPTO_TO_CRYPTOKIT_OK',
});
peerWs.send(JSON.stringify(nodeSealed));
const relayedToSwift = await hostWs.nextJson();
const swiftOpened = swiftInterop({
  op: 'open_cipher',
  localX25519PrivateKeyB64: swiftHostKeys.x25519PrivateKeyB64,
  remoteX25519PublicKeyB64: nodeKeys.x25519PublicKeyB64,
  frame: relayedToSwift,
});
assert.deepEqual(swiftOpened.payload, {
  kind: 'node_to_swift',
  text: 'WEBCRYPTO_TO_CRYPTOKIT_OK',
});

// 4c. Swift-signed metadata-only push notification accepted by relay.
const pushTs = harness.now();
const swiftPushSign = swiftInterop({
  op: 'sign_transcripts',
  ed25519PrivateKeyB64: swiftHostKeys.ed25519PrivateKeyB64,
  x25519PrivateKeyB64: swiftHostKeys.x25519PrivateKeyB64,
  hostId,
  deviceId: qr.hostDeviceId,
  sessionId,
  leaseEpoch: 1,
  nonce: hostChallenge.nonce,
  protocolVersion: RELAY_PROTOCOL_VERSION,
  category: 'turn_completed',
  spaceId: 'create-something',
  targetDeviceIds: [claimedPeer.deviceId],
  badgeCount: 1,
  timestamp: pushTs,
  pushNonce,
});
const pushRes = await worker.fetch(
  new Request('https://relay.createsomething.space/v1/push/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      hostId,
      deviceId: qr.hostDeviceId,
      targetDeviceIds: [claimedPeer.deviceId],
      category: 'turn_completed',
      spaceId: 'create-something',
      badgeCount: 1,
      timestamp: pushTs,
      nonce: pushNonce,
      signature: swiftPushSign.pushNotifySignature,
    }),
  }),
  harness.env,
);
assert.equal(pushRes.status, 202);

// Verify Swift iOS client keypair is distinct and cleanly usable.
assert.notEqual(swiftIosKeys.ed25519PublicKeyB64, swiftHostKeys.ed25519PublicKeyB64);

console.log('CROSS_LANGUAGE_INTEROP_OK: Swift CryptoKit <-> HostRelayDO <-> Node Web Crypto verified (Ed25519, X25519, HKDF-SHA256, AES-256-GCM, Push)');
