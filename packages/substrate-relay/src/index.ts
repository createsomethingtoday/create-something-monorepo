import {
  DEFAULT_IDENTITY_AUDIENCE,
  DEFAULT_IDENTITY_ISSUER,
  IdentityVerifier,
  validateRelayAuthConfig,
} from './auth/identity.js';
import {
  CLOSE_CODES,
  DEFAULT_DENIED_SPACES,
  LIMITS,
  MIN_COMPATIBLE_CLIENT_VERSION,
  MIN_COMPATIBLE_HOST_VERSION,
  RELAY_PROTOCOL_VERSION,
  RPC_PROTOCOL_VERSION,
  isPlainObject,
  isValidIdentifier,
  normalizeAllowedSpaces,
} from './contract/protocol.js';
import { randomTokenBase64Url, sha256Hex } from './crypto/webcrypto.js';
import { DeviceRegistryDO, PairingInboxDO } from './durable-objects/device-registry.js';
import { HostRelayDO } from './durable-objects/host-relay.js';
import type { CfExecutionContext, RelayEnv } from './cloudflare-types.js';

export { DeviceRegistryDO, PairingInboxDO, HostRelayDO };

export interface RelayWorkerDeps {
  readonly identityVerifier?: IdentityVerifier;
  readonly nowFn?: () => number;
}

function withSecurityHeaders(response: Response): Response {
  // Never add security header wrapper on 101 WebSocket upgrades; Cloudflare preserves webSocket handle only on direct 101.
  if (response.status === 101) {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function json(body: unknown, status = 200): Response {
  return withSecurityHeaders(
    new Response(JSON.stringify(body), {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
    }),
  );
}

async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const raw = await request.text();
    if (raw.length === 0 || raw.length > LIMITS.MAX_CONTROL_FRAME_BYTES) return null;
    const parsed: unknown = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function extractBearer(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match && match[1] ? match[1] : null;
}

async function invalidateSessions(env: RelayEnv, deviceId: string, result: Response, revoked: boolean) {
  if (!result.ok) return withSecurityHeaders(result);
  const { device, hostIds } = await result.json() as { device: unknown; hostIds: string[] };
  // Registry writes are idempotent. A retry also repeats every notification.
  const notifications = await Promise.allSettled(hostIds.map(async hostId => {
    const relay = env.HOST_RELAY.get(env.HOST_RELAY.idFromName(hostId));
    const res = await relay.fetch('https://relay.internal/internal/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId }),
    });
    if (!res.ok) throw new Error('relay_unavailable');
    const { disconnected } = await res.json() as { disconnected: number };
    if (!Number.isSafeInteger(disconnected)) throw new Error('invalid_receipt');
    return disconnected;
  }));
  let disconnectedSockets = 0;
  for (const receipt of notifications) {
    if (receipt.status === 'rejected') return json({ error: 'session_invalidation_pending' }, 503);
    disconnectedSockets += receipt.value;
  }
  return json({ device, disconnectedSockets, ...(revoked ? { revokedOnHosts: hostIds.length } : {}) });
}

export function createRelayWorker(deps: RelayWorkerDeps = {}) {
  const verifier = deps.identityVerifier ?? new IdentityVerifier(deps.nowFn ? { nowFn: deps.nowFn } : {});

  return {
    async fetch(request: Request, env: RelayEnv, _ctx?: CfExecutionContext): Promise<Response> {
      const url = new URL(request.url);
      const { pathname } = url;

      if (request.method === 'GET' && pathname === '/health') {
        const authConfig = validateRelayAuthConfig(env);
        return json({
          service: 'substrate-relay',
          status: 'ok',
          environment: env.ENVIRONMENT ?? 'development',
          relayProtocolVersion: RELAY_PROTOCOL_VERSION,
          authConfigStatus: authConfig.status,
        });
      }

      if (request.method === 'GET' && pathname === '/.well-known/substrate-relay') {
        return json({
          service: 'substrate-relay',
          relayProtocolVersion: RELAY_PROTOCOL_VERSION,
          rpcProtocolVersion: RPC_PROTOCOL_VERSION,
          minCompatibleHostVersion: MIN_COMPATIBLE_HOST_VERSION,
          minCompatibleClientVersion: MIN_COMPATIBLE_CLIENT_VERSION,
          identity: {
            issuer: env.IDENTITY_ISSUER ?? DEFAULT_IDENTITY_ISSUER,
            audience: env.IDENTITY_AUDIENCE ?? DEFAULT_IDENTITY_AUDIENCE,
            algorithms: ['ES256'],
          },
          crypto: {
            transportAuth: 'Ed25519',
            keyAgreement: 'X25519',
            e2ee: 'AEAD (HKDF-SHA256 + ChaCha20-Poly1305 or AES-256-GCM)',
            zeroKnowledge: true,
          },
          defaultDeniedSpaces: DEFAULT_DENIED_SPACES,
          closeCodes: CLOSE_CODES,
          limits: {
            maxControlFrameBytes: LIMITS.MAX_CONTROL_FRAME_BYTES,
            maxCipherFrameBytes: LIMITS.MAX_CIPHER_FRAME_BYTES,
            maxConcurrentPeersPerHost: LIMITS.MAX_CONCURRENT_PEERS_PER_HOST,
          },
        });
      }

      // Unauthenticated T3 Connect-style remote join request (--for <email>).
      if (request.method === 'POST' && pathname === '/v1/pairing/remote-request') {
        const body = await readJsonObject(request);
        if (!body) return json({ error: 'invalid_body' }, 400);
        const targetEmail = typeof body.targetEmail === 'string' ? body.targetEmail.trim().toLowerCase() : '';
        if (!targetEmail.includes('@') || targetEmail.length > 320) {
          return json({ error: 'invalid_target_email' }, 400);
        }
        const targetEmailHash = await sha256Hex(targetEmail);
        const inbox = env.PAIRING_INBOX.get(env.PAIRING_INBOX.idFromName(targetEmailHash));
        const res = await inbox.fetch('https://inbox.internal/internal/requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetEmailHash,
            role: body.role ?? 'host',
            ...(body.hostId !== undefined ? { hostId: body.hostId } : {}),
            label: body.label,
            ed25519PublicKey: body.ed25519PublicKey,
            x25519PublicKey: body.x25519PublicKey,
          }),
        });
        return withSecurityHeaders(res);
      }

      // Poll pending/approved/denied remote join request using pollToken (never returns Identity JWT).
      const pollMatch = /^\/v1\/pairing\/remote-requests\/([^/]+)$/.exec(pathname);
      if (request.method === 'GET' && pollMatch && pollMatch[1]) {
        const requestId = decodeURIComponent(pollMatch[1]);
        if (!isValidIdentifier(requestId)) return json({ error: 'invalid_request_id' }, 400);
        const email = (url.searchParams.get('email') ?? '').trim().toLowerCase();
        const pollToken = extractBearer(request);
        if (!email.includes('@') || email.length > 320) {
          return json({ error: 'invalid_email' }, 400);
        }
        if (!pollToken) {
          return json({ error: 'missing_poll_token' }, 401);
        }
        const emailHash = await sha256Hex(email);
        const inbox = env.PAIRING_INBOX.get(env.PAIRING_INBOX.idFromName(emailHash));
        const res = await inbox.fetch(
          `https://inbox.internal/internal/requests/${encodeURIComponent(requestId)}?pollToken=${encodeURIComponent(pollToken)}`,
        );
        return withSecurityHeaders(res);
      }

      // WebSocket splice route (device authenticates via Ed25519 challenge-response inside DO).
      const wsMatch = /^\/v1\/hosts\/([^/]+)\/ws$/.exec(pathname);
      if (request.method === 'GET' && wsMatch && wsMatch[1]) {
        const hostId = decodeURIComponent(wsMatch[1]);
        if (!isValidIdentifier(hostId)) return json({ error: 'invalid_host_id' }, 400);
        const role = url.searchParams.get('role') ?? '';
        const relay = env.HOST_RELAY.get(env.HOST_RELAY.idFromName(hostId));
        const doUrl = `https://relay.internal/ws?role=${encodeURIComponent(role)}&hostId=${encodeURIComponent(hostId)}`;
        const res = await relay.fetch(doUrl, {
          method: 'GET',
          headers: request.headers,
        });
        return withSecurityHeaders(res);
      }

      // Host-signed metadata-only push dispatch.
      if (request.method === 'POST' && pathname === '/v1/push/notify') {
        const body = await readJsonObject(request);
        if (!body) return json({ error: 'invalid_body' }, 400);
        const hostId = body.hostId;
        if (!isValidIdentifier(hostId)) return json({ error: 'invalid_host_id' }, 400);
        const relay = env.HOST_RELAY.get(env.HOST_RELAY.idFromName(hostId));
        const res = await relay.fetch('https://relay.internal/internal/push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        return withSecurityHeaders(res);
      }

      // All remaining control-plane routes require CREATE SOMETHING Identity ES256 authentication.
      const auth = await verifier.verifyRequest(request, env);
      if (!auth.ok) {
        return json({ error: auth.error }, auth.status);
      }
      const identity = auth.identity;
      const registry = env.DEVICE_REGISTRY.get(env.DEVICE_REGISTRY.idFromName(identity.sub));

      if (request.method === 'GET' && pathname === '/v1/pairing/remote-requests') {
        const emailHash = await sha256Hex(identity.email.toLowerCase());
        const inbox = env.PAIRING_INBOX.get(env.PAIRING_INBOX.idFromName(emailHash));
        const res = await inbox.fetch('https://inbox.internal/internal/requests');
        return withSecurityHeaders(res);
      }

      const decideMatch = /^\/v1\/pairing\/remote-requests\/([^/]+)\/decide$/.exec(pathname);
      if (request.method === 'POST' && decideMatch && decideMatch[1]) {
        const requestId = decodeURIComponent(decideMatch[1]);
        if (!isValidIdentifier(requestId)) return json({ error: 'invalid_request_id' }, 400);
        const body = await readJsonObject(request);
        if (!body) return json({ error: 'invalid_body' }, 400);

        const emailHash = await sha256Hex(identity.email.toLowerCase());
        const inbox = env.PAIRING_INBOX.get(env.PAIRING_INBOX.idFromName(emailHash));

        if (body.decision === 'deny') {
          const denyRes = await inbox.fetch(
            `https://inbox.internal/internal/requests/${encodeURIComponent(requestId)}/decide`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ decision: 'deny' }),
            },
          );
          return withSecurityHeaders(denyRes);
        }

        if (body.decision !== 'approve') {
          return json({ error: 'invalid_decision' }, 400);
        }

        // Pre-validate Space policy before reading/mutating registry.
        const spacePolicy = normalizeAllowedSpaces(body.allowedSpaces, body.explicitOptInSpaces ?? []);
        if (!spacePolicy.ok) {
          return json({ error: spacePolicy.reason }, 403);
        }

        const pendingRes = await inbox.fetch(
          `https://inbox.internal/internal/requests/${encodeURIComponent(requestId)}?owner=1`,
        );
        if (!pendingRes.ok) {
          return withSecurityHeaders(pendingRes);
        }
        const pendingData = (await pendingRes.json()) as {
          request: {
            verificationCode: string;
            role: 'host' | 'peer';
            hostId?: string;
            label: string;
            ed25519PublicKey: string;
            x25519PublicKey: string;
            status: string;
          };
        };
        const pendingReq = pendingData.request;
        if (pendingReq.status !== 'pending') {
          return json({ error: 'request_already_decided' }, 409);
        }
        if (typeof body.verificationCode === 'string' && body.verificationCode.trim().toUpperCase() !== pendingReq.verificationCode) {
          return json({ error: 'verification_code_mismatch' }, 400);
        }

        const mintedDeviceId = `dev_${randomTokenBase64Url(12)}`;
        const resolvedHostId = pendingReq.role === 'host'
          ? (pendingReq.hostId ?? `host_${randomTokenBase64Url(12)}`)
          : undefined;

        const registerRes = await registry.fetch('https://registry.internal/internal/devices', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deviceId: mintedDeviceId,
            ownerSub: identity.sub,
            role: pendingReq.role,
            ...(resolvedHostId ? { hostId: resolvedHostId } : {}),
            label: pendingReq.label,
            ed25519PublicKey: pendingReq.ed25519PublicKey,
            x25519PublicKey: pendingReq.x25519PublicKey,
            allowedSpaces: spacePolicy.value.allowedSpaces,
            explicitOptInSpaces: spacePolicy.value.explicitOptInSpaces,
            capabilityTier: body.capabilityTier ?? 'operator',
          }),
        });
        if (!registerRes.ok) {
          return withSecurityHeaders(registerRes);
        }

        if (resolvedHostId) {
          const relay = env.HOST_RELAY.get(env.HOST_RELAY.idFromName(resolvedHostId));
          const bindRes = await relay.fetch('https://relay.internal/internal/bind-host', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hostId: resolvedHostId, ownerSub: identity.sub }),
          });
          if (!bindRes.ok) {
            return withSecurityHeaders(bindRes);
          }
        }

        const decideRes = await inbox.fetch(
          `https://inbox.internal/internal/requests/${encodeURIComponent(requestId)}/decide`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              decision: 'approve',
              deviceId: mintedDeviceId,
              ownerSub: identity.sub,
              ...(resolvedHostId ? { hostId: resolvedHostId } : {}),
              allowedSpaces: spacePolicy.value.allowedSpaces,
              explicitOptInSpaces: spacePolicy.value.explicitOptInSpaces,
              capabilityTier: body.capabilityTier ?? 'operator',
            }),
          },
        );
        return withSecurityHeaders(decideRes);
      }

      if (request.method === 'POST' && pathname === '/v1/pairing/qr/start') {
        const body = await readJsonObject(request);
        if (!body) return json({ error: 'invalid_body' }, 400);
        const startRes = await registry.fetch('https://registry.internal/internal/qr/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...body,
            ownerSub: identity.sub,
          }),
        });
        if (!startRes.ok) {
          return withSecurityHeaders(startRes);
        }
        const startData = (await startRes.json()) as {
          pairingId: string;
          nonce: string;
          hostId: string;
          hostDeviceId: string;
          expiresAt: number;
          allowedSpaces: readonly string[];
          capabilityTier: string;
        };

        const relay = env.HOST_RELAY.get(env.HOST_RELAY.idFromName(startData.hostId));
        const bindRes = await relay.fetch('https://relay.internal/internal/bind-host', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hostId: startData.hostId, ownerSub: identity.sub }),
        });
        if (!bindRes.ok) {
          return withSecurityHeaders(bindRes);
        }

        return json({
          ...startData,
          qrUri: `substrate://pair/v1?pairingId=${encodeURIComponent(startData.pairingId)}&nonce=${encodeURIComponent(startData.nonce)}&host=${encodeURIComponent(startData.hostId)}`,
        }, 201);
      }

      if (request.method === 'POST' && pathname === '/v1/pairing/qr/claim') {
        const body = await readJsonObject(request);
        if (!body) return json({ error: 'invalid_body' }, 400);
        const res = await registry.fetch('https://registry.internal/internal/qr/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...body,
            ownerSub: identity.sub,
          }),
        });
        return withSecurityHeaders(res);
      }

      if (request.method === 'GET' && pathname === '/v1/devices') {
        const res = await registry.fetch('https://registry.internal/internal/devices');
        return withSecurityHeaders(res);
      }

      const pushTokenMatch = /^\/v1\/devices\/([^/]+)\/push-token$/.exec(pathname);
      if ((request.method === 'POST' || request.method === 'DELETE') && pushTokenMatch && pushTokenMatch[1]) {
        if (request.method === 'DELETE') {
          const id = decodeURIComponent(pushTokenMatch[1]);
          if (!isValidIdentifier(id)) return json({ error: 'invalid_device_id' }, 400);
          return withSecurityHeaders(await registry.fetch(
            `https://registry.internal/internal/devices/${encodeURIComponent(id)}/push-token`, { method: 'DELETE' },
          ));
        }
        const deviceId = decodeURIComponent(pushTokenMatch[1]);
        if (!isValidIdentifier(deviceId)) return json({ error: 'invalid_device_id' }, 400);
        const body = await readJsonObject(request);
        if (!body) return json({ error: 'invalid_body' }, 400);
        const res = await registry.fetch(
          `https://registry.internal/internal/devices/${encodeURIComponent(deviceId)}/push-token`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          },
        );
        return withSecurityHeaders(res);
      }

      const policyMatch = /^\/v1\/devices\/([^/]+)\/policy$/.exec(pathname);
      if (request.method === 'PATCH' && policyMatch && policyMatch[1]) {
        const deviceId = decodeURIComponent(policyMatch[1]);
        if (!isValidIdentifier(deviceId)) return json({ error: 'invalid_device_id' }, 400);
        const body = await readJsonObject(request);
        if (!body) return json({ error: 'invalid_body' }, 400);
        const res = await registry.fetch(`https://registry.internal/internal/devices/${encodeURIComponent(deviceId)}/policy`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        return invalidateSessions(env, deviceId, res, false);
      }

      const revokeMatch = /^\/v1\/devices\/([^/]+)\/revoke$/.exec(pathname);
      if (request.method === 'POST' && revokeMatch && revokeMatch[1]) {
        const deviceId = decodeURIComponent(revokeMatch[1]);
        if (!isValidIdentifier(deviceId)) return json({ error: 'invalid_device_id' }, 400);
        const revokeRes = await registry.fetch(
          `https://registry.internal/internal/devices/${encodeURIComponent(deviceId)}/revoke`,
          { method: 'POST' },
        );
        return invalidateSessions(env, deviceId, revokeRes, true);
      }

      return json({ error: 'not_found' }, 404);
    },
  };
}

const defaultWorker = createRelayWorker();

export default defaultWorker;
