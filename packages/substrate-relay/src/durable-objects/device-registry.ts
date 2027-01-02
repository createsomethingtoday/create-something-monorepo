import type { CfDurableObjectState, RelayEnv } from '../cloudflare-types.js';
import {
  LIMITS,
  isPlainObject,
  isValidCapabilityTier,
  isValidDeviceRole,
  isValidIdentifier,
  isValidLabel,
  normalizeAllowedSpaces,
  type CapabilityTier,
  type DeviceRole,
} from '../contract/protocol.js';
import {
  constantTimeEqual,
  isValidRawKey32,
  randomTokenBase64Url,
  randomVerificationCode,
  sha256Hex,
} from '../crypto/webcrypto.js';
import { isValidApnsEnvironment, isValidApnsToken, type ApnsEnvironment } from '../push/apns.js';

export interface RegisteredDevice {
  readonly deviceId: string;
  readonly ownerSub: string;
  readonly role: DeviceRole;
  readonly hostId?: string;
  readonly label: string;
  readonly ed25519PublicKey: string;
  readonly x25519PublicKey: string;
  readonly allowedSpaces: readonly string[];
  readonly explicitOptInSpaces: readonly string[];
  readonly capabilityTier: CapabilityTier;
  readonly createdAt: number;
  readonly revokedAt?: number;
  readonly apnsToken?: string;
  readonly apnsEnvironment?: ApnsEnvironment;
}

export interface QrPairingRecord {
  readonly pairingId: string;
  readonly ownerSub: string;
  readonly hostId: string;
  readonly nonceHash: string;
  readonly allowedSpaces: readonly string[];
  readonly explicitOptInSpaces: readonly string[];
  readonly capabilityTier: CapabilityTier;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly consumedAt?: number;
  readonly claimedByDeviceId?: string;
}

export interface RemotePairingRecord {
  readonly requestId: string;
  readonly targetEmailHash: string;
  readonly verificationCode: string;
  readonly pollTokenHash?: string;
  readonly role: DeviceRole;
  readonly hostId?: string;
  readonly label: string;
  readonly ed25519PublicKey: string;
  readonly x25519PublicKey: string;
  readonly status: 'pending' | 'approved' | 'denied';
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly decidedAt?: number;
  readonly consumedAt?: number;
  readonly registrationPending?: boolean;
  readonly approval?: {
    readonly deviceId: string;
    readonly ownerSub: string;
    readonly hostId?: string;
    readonly allowedSpaces: readonly string[];
    readonly explicitOptInSpaces: readonly string[];
    readonly capabilityTier: CapabilityTier;
  };
}

export interface PublicRemotePairingSummary {
  readonly requestId: string;
  readonly verificationCode: string;
  readonly role: DeviceRole;
  readonly hostId?: string;
  readonly label: string;
  readonly ed25519PublicKey: string;
  readonly x25519PublicKey: string;
  readonly status: 'pending';
  readonly createdAt: number;
  readonly expiresAt: number;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const raw = await request.text();
    if (raw.length === 0 || raw.length > LIMITS.MAX_CONTROL_FRAME_BYTES) return null;
    const parsed: unknown = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export class DeviceRegistryDO {
  private readonly state: CfDurableObjectState;
  private readonly nowFn: () => number;

  constructor(state: CfDurableObjectState, _env?: RelayEnv, nowFn: () => number = () => Date.now()) {
    this.state = state;
    this.nowFn = nowFn;
  }

  private async loadDevices(): Promise<Record<string, RegisteredDevice>> {
    return (await this.state.storage.get<Record<string, RegisteredDevice>>('devices')) ?? {};
  }

  private async saveDevices(devices: Record<string, RegisteredDevice>): Promise<void> {
    await this.state.storage.put('devices', devices);
  }

  private async loadQrPairings(): Promise<Record<string, QrPairingRecord>> {
    return (await this.state.storage.get<Record<string, QrPairingRecord>>('qr_pairings')) ?? {};
  }

  private async saveQrPairings(pairings: Record<string, QrPairingRecord>): Promise<void> {
    await this.state.storage.put('qr_pairings', pairings);
  }

  private ownedHostIds(devices: Record<string, RegisteredDevice>, ownerSub: string): string[] {
    const ids = new Set<string>();
    for (const dev of Object.values(devices)) {
      if (dev.ownerSub === ownerSub && dev.role === 'host' && dev.hostId) {
        ids.add(dev.hostId);
      }
    }
    return [...ids].sort();
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === 'GET' && pathname === '/internal/devices') {
      const devices = await this.loadDevices();
      return jsonResponse({ devices: Object.values(devices) });
    }

    if (request.method === 'GET' && pathname.startsWith('/internal/devices/')) {
      const deviceId = decodeURIComponent(pathname.slice('/internal/devices/'.length));
      if (!isValidIdentifier(deviceId)) {
        return jsonResponse({ error: 'invalid_device_id' }, 400);
      }
      const devices = await this.loadDevices();
      const device = devices[deviceId];
      if (!device) {
        return jsonResponse({ error: 'device_not_found' }, 404);
      }
      return jsonResponse({ device });
    }

    if (request.method === 'POST' && pathname === '/internal/devices') {
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: 'invalid_body' }, 400);
      return this.state.blockConcurrencyWhile(async () => {
        const ownerSub = body.ownerSub;
        const role = body.role;
        const label = body.label;
        const ed25519PublicKey = body.ed25519PublicKey;
        const x25519PublicKey = body.x25519PublicKey;
        const capabilityTier = body.capabilityTier ?? 'operator';
        const explicitOptInSpaces = body.explicitOptInSpaces ?? [];
        const requestedHostId = body.hostId;
        const requestedDeviceId = body.deviceId;

        if (typeof ownerSub !== 'string' || ownerSub.length === 0 || ownerSub.length > 128) {
          return jsonResponse({ error: 'invalid_owner_sub' }, 400);
        }
        if (!isValidDeviceRole(role)) return jsonResponse({ error: 'invalid_role' }, 400);
        if (!isValidLabel(label)) return jsonResponse({ error: 'invalid_label' }, 400);
        if (!isValidRawKey32(ed25519PublicKey) || !isValidRawKey32(x25519PublicKey)) {
          return jsonResponse({ error: 'invalid_public_key' }, 400);
        }
        if (!isValidCapabilityTier(capabilityTier)) {
          return jsonResponse({ error: 'invalid_capability_tier' }, 400);
        }
        const spacePolicy = normalizeAllowedSpaces(body.allowedSpaces, explicitOptInSpaces);
        if (!spacePolicy.ok) {
          return jsonResponse({ error: spacePolicy.reason }, 403);
        }

        const deviceId = requestedDeviceId !== undefined
          ? requestedDeviceId
          : `dev_${randomTokenBase64Url(12)}`;
        if (!isValidIdentifier(deviceId)) {
          return jsonResponse({ error: 'invalid_device_id' }, 400);
        }

        const hostId: string | undefined = role === 'host'
          ? (typeof requestedHostId === 'string' ? requestedHostId : requestedHostId === undefined ? `host_${randomTokenBase64Url(12)}` : undefined)
          : undefined;
        if (role === 'host' && !isValidIdentifier(hostId)) {
          return jsonResponse({ error: 'invalid_host_id' }, 400);
        }

        const devices = await this.loadDevices();
        const existing = devices[deviceId];
        if (existing) {
          if (existing.revokedAt !== undefined) {
            return jsonResponse({ error: 'device_revoked' }, 409);
          }
          if (existing.ownerSub !== ownerSub || existing.role !== role) {
            return jsonResponse({ error: 'device_conflict' }, 409);
          }
          if (body.createOnly === true) {
            // Never restore a stale grant over a later owner policy edit.
            if (existing.ed25519PublicKey !== ed25519PublicKey ||
                existing.x25519PublicKey !== x25519PublicKey || existing.hostId !== hostId) {
              return jsonResponse({ error: 'device_conflict' }, 409);
            }
            return jsonResponse({ device: existing });
          }
        }

        const device: RegisteredDevice = {
          deviceId,
          ownerSub,
          role,
          ...(hostId ? { hostId } : {}),
          label: label.trim(),
          ed25519PublicKey,
          x25519PublicKey,
          allowedSpaces: spacePolicy.value.allowedSpaces,
          explicitOptInSpaces: spacePolicy.value.explicitOptInSpaces,
          capabilityTier,
          createdAt: existing?.createdAt ?? this.nowFn(),
        };
        devices[deviceId] = device;
        await this.saveDevices(devices);
        return jsonResponse({ device }, existing ? 200 : 201);
      });
    }

    if (request.method === 'POST' && pathname === '/internal/qr/start') {
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: 'invalid_body' }, 400);
      return this.state.blockConcurrencyWhile(async () => {
        const ownerSub = body.ownerSub;
        const hostId = body.hostId;
        const hostDeviceId = body.hostDeviceId;
        const hostLabel = body.hostLabel ?? 'Substrate Host';
        const hostEd25519PublicKey = body.hostEd25519PublicKey;
        const hostX25519PublicKey = body.hostX25519PublicKey;
        const capabilityTier = body.capabilityTier ?? 'operator';
        const explicitOptInSpaces = body.explicitOptInSpaces ?? [];

        if (typeof ownerSub !== 'string' || ownerSub.length === 0 || ownerSub.length > 128) {
          return jsonResponse({ error: 'invalid_owner_sub' }, 400);
        }
        if (!isValidIdentifier(hostId)) return jsonResponse({ error: 'invalid_host_id' }, 400);
        if (!isValidLabel(hostLabel)) return jsonResponse({ error: 'invalid_label' }, 400);
        if (!isValidRawKey32(hostEd25519PublicKey) || !isValidRawKey32(hostX25519PublicKey)) {
          return jsonResponse({ error: 'invalid_public_key' }, 400);
        }
        if (!isValidCapabilityTier(capabilityTier)) {
          return jsonResponse({ error: 'invalid_capability_tier' }, 400);
        }
        const spacePolicy = normalizeAllowedSpaces(body.allowedSpaces, explicitOptInSpaces);
        if (!spacePolicy.ok) {
          return jsonResponse({ error: spacePolicy.reason }, 403);
        }

        const resolvedHostDeviceId = hostDeviceId !== undefined ? hostDeviceId : `dev_${hostId}`;
        if (!isValidIdentifier(resolvedHostDeviceId)) {
          return jsonResponse({ error: 'invalid_host_device_id' }, 400);
        }

        const devices = await this.loadDevices();
        const existingHost = devices[resolvedHostDeviceId];
        if (existingHost && existingHost.revokedAt !== undefined) {
          return jsonResponse({ error: 'host_device_revoked' }, 403);
        }
        if (existingHost && existingHost.ownerSub !== ownerSub) {
          return jsonResponse({ error: 'host_ownership_conflict' }, 403);
        }

        const now = this.nowFn();
        const hostDevice: RegisteredDevice = {
          deviceId: resolvedHostDeviceId,
          ownerSub,
          role: 'host',
          hostId,
          label: hostLabel.trim(),
          ed25519PublicKey: hostEd25519PublicKey,
          x25519PublicKey: hostX25519PublicKey,
          allowedSpaces: spacePolicy.value.allowedSpaces,
          explicitOptInSpaces: spacePolicy.value.explicitOptInSpaces,
          capabilityTier,
          createdAt: existingHost?.createdAt ?? now,
        };
        devices[resolvedHostDeviceId] = hostDevice;
        await this.saveDevices(devices);

        const pairings = await this.loadQrPairings();
        for (const [id, rec] of Object.entries(pairings)) {
          if (rec.expiresAt <= now || rec.consumedAt !== undefined) {
            delete pairings[id];
          }
        }

        const pairingId = `qr_${randomTokenBase64Url(12)}`;
        const nonce = randomTokenBase64Url(24);
        const nonceHash = await sha256Hex(nonce);
        const expiresAt = now + LIMITS.PAIRING_QR_TTL_MS;

        pairings[pairingId] = {
          pairingId,
          ownerSub,
          hostId,
          nonceHash,
          allowedSpaces: spacePolicy.value.allowedSpaces,
          explicitOptInSpaces: spacePolicy.value.explicitOptInSpaces,
          capabilityTier,
          createdAt: now,
          expiresAt,
        };
        await this.saveQrPairings(pairings);

        return jsonResponse({
          pairingId,
          nonce,
          hostId,
          hostDeviceId: resolvedHostDeviceId,
          expiresAt,
          allowedSpaces: spacePolicy.value.allowedSpaces,
          capabilityTier,
        }, 201);
      });
    }

    if (request.method === 'POST' && pathname === '/internal/qr/claim') {
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: 'invalid_body' }, 400);
      return this.state.blockConcurrencyWhile(async () => {
        const ownerSub = body.ownerSub;
        const pairingId = body.pairingId;
        const nonce = body.nonce;
        const label = body.label;
        const ed25519PublicKey = body.ed25519PublicKey;
        const x25519PublicKey = body.x25519PublicKey;

        if (typeof ownerSub !== 'string' || ownerSub.length === 0) {
          return jsonResponse({ error: 'invalid_owner_sub' }, 400);
        }
        if (!isValidIdentifier(pairingId) || typeof nonce !== 'string' || nonce.length < 16) {
          return jsonResponse({ error: 'invalid_pairing_credentials' }, 400);
        }
        if (!isValidLabel(label)) return jsonResponse({ error: 'invalid_label' }, 400);
        if (!isValidRawKey32(ed25519PublicKey) || !isValidRawKey32(x25519PublicKey)) {
          return jsonResponse({ error: 'invalid_public_key' }, 400);
        }

        const pairings = await this.loadQrPairings();
        const record = pairings[pairingId];
        if (!record) return jsonResponse({ error: 'pairing_not_found' }, 404);
        if (record.ownerSub !== ownerSub) return jsonResponse({ error: 'pairing_forbidden' }, 403);
        if (record.consumedAt !== undefined) return jsonResponse({ error: 'pairing_already_used' }, 409);

        const now = this.nowFn();
        if (record.expiresAt <= now) {
          delete pairings[pairingId];
          await this.saveQrPairings(pairings);
          return jsonResponse({ error: 'pairing_expired' }, 410);
        }

        const providedHash = await sha256Hex(nonce);
        if (!constantTimeEqual(providedHash, record.nonceHash)) {
          return jsonResponse({ error: 'invalid_pairing_nonce' }, 401);
        }

        const recheckedPolicy = normalizeAllowedSpaces(record.allowedSpaces, record.explicitOptInSpaces);
        if (!recheckedPolicy.ok) {
          return jsonResponse({ error: recheckedPolicy.reason }, 403);
        }

        const deviceId = `dev_${randomTokenBase64Url(12)}`;
        const devices = await this.loadDevices();
        const device: RegisteredDevice = {
          deviceId,
          ownerSub,
          role: 'peer',
          hostId: record.hostId,
          label: label.trim(),
          ed25519PublicKey,
          x25519PublicKey,
          allowedSpaces: recheckedPolicy.value.allowedSpaces,
          explicitOptInSpaces: recheckedPolicy.value.explicitOptInSpaces,
          capabilityTier: record.capabilityTier,
          createdAt: now,
        };
        devices[deviceId] = device;
        pairings[pairingId] = {
          ...record,
          consumedAt: now,
          claimedByDeviceId: deviceId,
        };
        await this.saveDevices(devices);
        await this.saveQrPairings(pairings);

        return jsonResponse({
          device,
          hostId: record.hostId,
        }, 201);
      });
    }

    if (request.method === 'PATCH' && pathname.startsWith('/internal/devices/') && pathname.endsWith('/policy')) {
      const encoded = pathname.slice('/internal/devices/'.length, -'/policy'.length);
      const deviceId = decodeURIComponent(encoded);
      if (!isValidIdentifier(deviceId)) return jsonResponse({ error: 'invalid_device_id' }, 400);
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: 'invalid_body' }, 400);

      return this.state.blockConcurrencyWhile(async () => {
        const devices = await this.loadDevices();
        const existing = devices[deviceId];
        if (!existing) return jsonResponse({ error: 'device_not_found' }, 404);
        if (existing.revokedAt !== undefined) return jsonResponse({ error: 'device_revoked' }, 409);

        const nextTier = body.capabilityTier !== undefined ? body.capabilityTier : existing.capabilityTier;
        if (!isValidCapabilityTier(nextTier)) {
          return jsonResponse({ error: 'invalid_capability_tier' }, 400);
        }
        const nextSpaces = body.allowedSpaces !== undefined ? body.allowedSpaces : existing.allowedSpaces;
        const nextOptIn = body.explicitOptInSpaces !== undefined ? body.explicitOptInSpaces : [];
        const policy = normalizeAllowedSpaces(nextSpaces, nextOptIn);
        if (!policy.ok) {
          return jsonResponse({ error: policy.reason }, 403);
        }

        const updated: RegisteredDevice = {
          ...existing,
          allowedSpaces: policy.value.allowedSpaces,
          explicitOptInSpaces: policy.value.explicitOptInSpaces,
          capabilityTier: nextTier,
        };
        devices[deviceId] = updated;
        await this.saveDevices(devices);
        return jsonResponse({ device: updated, hostIds: this.ownedHostIds(devices, existing.ownerSub) });
      });
    }

    if (request.method === 'POST' && pathname.startsWith('/internal/devices/') && pathname.endsWith('/push-token')) {
      const encoded = pathname.slice('/internal/devices/'.length, -'/push-token'.length);
      const deviceId = decodeURIComponent(encoded);
      if (!isValidIdentifier(deviceId)) return jsonResponse({ error: 'invalid_device_id' }, 400);
      const body = await readJsonBody(request);
      if (!body || !isValidApnsToken(body.apnsToken)) {
        return jsonResponse({ error: 'invalid_apns_token' }, 400);
      }
      if (body.environment !== undefined && !isValidApnsEnvironment(body.environment)) {
        return jsonResponse({ error: 'invalid_apns_environment' }, 400);
      }
      const nextToken = body.apnsToken.toLowerCase();
      const nextEnvironment: ApnsEnvironment | undefined = body.environment;
      return this.state.blockConcurrencyWhile(async () => {
        const devices = await this.loadDevices();
        const existing = devices[deviceId];
        if (!existing) return jsonResponse({ error: 'device_not_found' }, 404);
        if (existing.revokedAt !== undefined) return jsonResponse({ error: 'device_revoked' }, 409);
        if (existing.role !== 'peer') return jsonResponse({ error: 'peer_device_required' }, 400);
        const { apnsEnvironment: _oldEnv, ...base } = existing;
        const updated: RegisteredDevice = nextEnvironment
          ? { ...base, apnsToken: nextToken, apnsEnvironment: nextEnvironment }
          : { ...base, apnsToken: nextToken };
        devices[deviceId] = updated;
        await this.saveDevices(devices);
        return jsonResponse({ ok: true, deviceId, registered: true });
      });
    }

    if (request.method === 'DELETE' && pathname.startsWith('/internal/devices/') && pathname.endsWith('/push-token')) {
      const encoded = pathname.slice('/internal/devices/'.length, -'/push-token'.length);
      const deviceId = decodeURIComponent(encoded);
      if (!isValidIdentifier(deviceId)) return jsonResponse({ error: 'invalid_device_id' }, 400);
      return this.state.blockConcurrencyWhile(async () => {
        const devices = await this.loadDevices();
        const existing = devices[deviceId];
        if (!existing) return jsonResponse({ error: 'device_not_found' }, 404);
        const { apnsToken: _removed, apnsEnvironment: _removedEnv, ...rest } = existing;
        devices[deviceId] = rest;
        await this.saveDevices(devices);
        return jsonResponse({ ok: true, deviceId, retired: true });
      });
    }

    if (request.method === 'POST' && pathname.startsWith('/internal/devices/') && pathname.endsWith('/revoke')) {
      const encoded = pathname.slice('/internal/devices/'.length, -'/revoke'.length);
      const deviceId = decodeURIComponent(encoded);
      if (!isValidIdentifier(deviceId)) return jsonResponse({ error: 'invalid_device_id' }, 400);

      return this.state.blockConcurrencyWhile(async () => {
        const devices = await this.loadDevices();
        const existing = devices[deviceId];
        if (!existing) return jsonResponse({ error: 'device_not_found' }, 404);

        const revoked: RegisteredDevice = {
          ...existing,
          revokedAt: existing.revokedAt ?? this.nowFn(),
        };
        devices[deviceId] = revoked;
        await this.saveDevices(devices);

        const hostIds = this.ownedHostIds(devices, existing.ownerSub);
        return jsonResponse({ device: revoked, hostIds });
      });
    }

    return jsonResponse({ error: 'not_found' }, 404);
  }
}

export class PairingInboxDO {
  private readonly state: CfDurableObjectState;
  private readonly nowFn: () => number;

  constructor(state: CfDurableObjectState, private readonly env: RelayEnv, nowFn: () => number = () => Date.now()) {
    this.state = state;
    this.nowFn = nowFn;
  }

  // Called under the inbox lock. A lost response can be retried by the
  // authenticated poller using the original immutable device ID and policy.
  private async registerApproved(rec: RemotePairingRecord): Promise<Response | null> {
    const approval = rec.approval;
    if (rec.status !== 'approved' || !approval) throw new Error('missing_approval');
    const { ownerSub, hostId } = approval;
    if (hostId) {
      const relay = this.env.HOST_RELAY.get(this.env.HOST_RELAY.idFromName(hostId));
      const bound = await relay.fetch('https://relay.internal/internal/bind-host', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostId, ownerSub }),
      });
      if (!bound.ok) return bound;
    }
    const registry = this.env.DEVICE_REGISTRY.get(this.env.DEVICE_REGISTRY.idFromName(ownerSub));
    const registered = await registry.fetch('https://registry.internal/internal/devices', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...approval, role: rec.role, label: rec.label, createOnly: true,
        ed25519PublicKey: rec.ed25519PublicKey, x25519PublicKey: rec.x25519PublicKey,
      }),
    });
    return registered.ok ? null : registered;
  }

  private async loadRequests(): Promise<Record<string, RemotePairingRecord>> {
    return (await this.state.storage.get<Record<string, RemotePairingRecord>>('remote_requests')) ?? {};
  }

  private async saveRequests(requests: Record<string, RemotePairingRecord>): Promise<void> {
    await this.state.storage.put('remote_requests', requests);
  }

  private pruneExpiredPending(requests: Record<string, RemotePairingRecord>, now: number): void {
    for (const [id, rec] of Object.entries(requests)) {
      if (rec.expiresAt <= now && rec.status === 'pending') {
        delete requests[id];
      } else if (rec.consumedAt !== undefined && now - rec.consumedAt > LIMITS.PAIRING_REMOTE_TTL_MS) {
        delete requests[id];
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === 'POST' && pathname === '/internal/requests') {
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: 'invalid_body' }, 400);

      return this.state.blockConcurrencyWhile(async () => {
        const targetEmailHash = body.targetEmailHash;
        const role = body.role ?? 'host';
        const hostId = body.hostId;
        const label = body.label;
        const ed25519PublicKey = body.ed25519PublicKey;
        const x25519PublicKey = body.x25519PublicKey;

        if (typeof targetEmailHash !== 'string' || !/^[0-9a-f]{64}$/.test(targetEmailHash)) {
          return jsonResponse({ error: 'invalid_target_email_hash' }, 400);
        }
        if (!isValidDeviceRole(role)) return jsonResponse({ error: 'invalid_role' }, 400);
        if (role === 'host' && hostId !== undefined && !isValidIdentifier(hostId)) {
          return jsonResponse({ error: 'invalid_host_id' }, 400);
        }
        if (!isValidLabel(label)) return jsonResponse({ error: 'invalid_label' }, 400);
        if (!isValidRawKey32(ed25519PublicKey) || !isValidRawKey32(x25519PublicKey)) {
          return jsonResponse({ error: 'invalid_public_key' }, 400);
        }

        const now = this.nowFn();
        const requests = await this.loadRequests();
        this.pruneExpiredPending(requests, now);

        let pendingCount = 0;
        for (const rec of Object.values(requests)) {
          if (rec.status === 'pending' && rec.expiresAt > now) pendingCount += 1;
        }
        if (pendingCount >= LIMITS.MAX_PENDING_REMOTE_REQUESTS) {
          return jsonResponse({ error: 'too_many_pending_requests' }, 429);
        }

        const requestId = `req_${randomTokenBase64Url(12)}`;
        const verificationCode = randomVerificationCode(6);
        const pollToken = randomTokenBase64Url(32);
        const pollTokenHash = await sha256Hex(pollToken);
        const expiresAt = now + LIMITS.PAIRING_REMOTE_TTL_MS;

        requests[requestId] = {
          requestId,
          targetEmailHash,
          verificationCode,
          pollTokenHash,
          role,
          ...(role === 'host' && typeof hostId === 'string' ? { hostId } : {}),
          label: label.trim(),
          ed25519PublicKey,
          x25519PublicKey,
          status: 'pending',
          createdAt: now,
          expiresAt,
        };
        await this.saveRequests(requests);

        return jsonResponse({
          requestId,
          verificationCode,
          pollToken,
          expiresAt,
        }, 201);
      });
    }

    if (request.method === 'GET' && pathname === '/internal/requests') {
      const now = this.nowFn();
      const requests = await this.loadRequests();
      this.pruneExpiredPending(requests, now);
      await this.saveRequests(requests);

      const pending: PublicRemotePairingSummary[] = [];
      for (const rec of Object.values(requests)) {
        if (rec.status !== 'pending' || rec.expiresAt <= now) continue;
        pending.push({
          requestId: rec.requestId,
          verificationCode: rec.verificationCode,
          role: rec.role,
          ...(rec.hostId ? { hostId: rec.hostId } : {}),
          label: rec.label,
          ed25519PublicKey: rec.ed25519PublicKey,
          x25519PublicKey: rec.x25519PublicKey,
          status: 'pending',
          createdAt: rec.createdAt,
          expiresAt: rec.expiresAt,
        });
      }
      pending.sort((a, b) => a.createdAt - b.createdAt);
      return jsonResponse({ requests: pending });
    }

    if (request.method === 'GET' && pathname.startsWith('/internal/requests/')) {
      const requestId = decodeURIComponent(pathname.slice('/internal/requests/'.length));
      if (!isValidIdentifier(requestId)) return jsonResponse({ error: 'invalid_request_id' }, 400);

      const isOwnerRead = url.searchParams.get('owner') === '1';
      if (isOwnerRead) {
        const requests = await this.loadRequests();
        const rec = requests[requestId];
        if (!rec || (rec.status === 'pending' && rec.expiresAt <= this.nowFn())) {
          return jsonResponse({ error: 'request_not_found' }, 404);
        }
        return jsonResponse({
          request: {
            requestId: rec.requestId,
            verificationCode: rec.verificationCode,
            role: rec.role,
            ...(rec.hostId ? { hostId: rec.hostId } : {}),
            label: rec.label,
            ed25519PublicKey: rec.ed25519PublicKey,
            x25519PublicKey: rec.x25519PublicKey,
            status: rec.status,
            createdAt: rec.createdAt,
            expiresAt: rec.expiresAt,
          },
        });
      }

      const pollToken = url.searchParams.get('pollToken') ?? '';
      if (pollToken.length < 16) return jsonResponse({ error: 'invalid_poll_token' }, 401);

      return this.state.blockConcurrencyWhile(async () => {
        const requests = await this.loadRequests();
        const rec = requests[requestId];
        if (!rec) return jsonResponse({ error: 'request_not_found' }, 404);
        if (!rec.pollTokenHash) {
          return jsonResponse({ status: 'consumed' });
        }

        const providedHash = await sha256Hex(pollToken);
        if (!constantTimeEqual(providedHash, rec.pollTokenHash)) {
          return jsonResponse({ error: 'invalid_poll_token' }, 401);
        }

        const now = this.nowFn();
        if (rec.status === 'pending') {
          if (rec.expiresAt <= now) {
            delete requests[requestId];
            await this.saveRequests(requests);
            return jsonResponse({ status: 'expired' });
          }
          return jsonResponse({
            status: 'pending',
            expiresAt: rec.expiresAt,
          });
        }

        if (rec.status === 'denied') {
          requests[requestId] = {
            ...rec,
            consumedAt: now,
            pollTokenHash: undefined,
          };
          await this.saveRequests(requests);
          return jsonResponse({ status: 'denied' });
        }

        const approval = rec.approval;
        if (!approval) {
          return jsonResponse({ status: 'expired' });
        }

        if (rec.registrationPending) {
          const failure = await this.registerApproved(rec);
          if (failure) return jsonResponse({ error: 'registration_unavailable' }, 503);
        }

        // Consume approval payload and clear poll hash cleanly on delivery.
        requests[requestId] = {
          ...rec,
          consumedAt: now,
          pollTokenHash: undefined,
          approval: undefined,
          registrationPending: false,
        };
        await this.saveRequests(requests);

        return jsonResponse({
          status: 'approved',
          deviceId: approval.deviceId,
          ownerSub: approval.ownerSub,
          ...(approval.hostId ? { hostId: approval.hostId } : {}),
          allowedSpaces: approval.allowedSpaces,
          capabilityTier: approval.capabilityTier,
        });
      });
    }

    if (request.method === 'POST' && pathname.startsWith('/internal/requests/') && pathname.endsWith('/decide')) {
      const encoded = pathname.slice('/internal/requests/'.length, -'/decide'.length);
      const requestId = decodeURIComponent(encoded);
      if (!isValidIdentifier(requestId)) return jsonResponse({ error: 'invalid_request_id' }, 400);
      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ error: 'invalid_body' }, 400);

      return this.state.blockConcurrencyWhile(async () => {
        const requests = await this.loadRequests();
        const rec = requests[requestId];
        if (!rec) return jsonResponse({ error: 'request_not_found' }, 404);
        if (rec.status !== 'pending') return jsonResponse({ error: 'request_already_decided' }, 409);

        const now = this.nowFn();
        if (rec.expiresAt <= now) {
          delete requests[requestId];
          await this.saveRequests(requests);
          return jsonResponse({ error: 'request_expired' }, 410);
        }

        const decision = body.decision;
        if (decision === 'deny') {
          requests[requestId] = {
            ...rec,
            status: 'denied',
            decidedAt: now,
          };
          await this.saveRequests(requests);
          return jsonResponse({ requestId, status: 'denied' });
        }

        if (decision !== 'approve') {
          return jsonResponse({ error: 'invalid_decision' }, 400);
        }

        const deviceId = body.deviceId;
        const ownerSub = body.ownerSub;
        const hostId = body.hostId;
        const capabilityTier = body.capabilityTier;
        const spacePolicy = normalizeAllowedSpaces(body.allowedSpaces, body.explicitOptInSpaces ?? []);
        if (!spacePolicy.ok) {
          return jsonResponse({ error: spacePolicy.reason }, 403);
        }
        if (!isValidIdentifier(deviceId) || typeof ownerSub !== 'string' || ownerSub.length === 0) {
          return jsonResponse({ error: 'invalid_approval_payload' }, 400);
        }
        if (hostId !== undefined && !isValidIdentifier(hostId)) {
          return jsonResponse({ error: 'invalid_host_id' }, 400);
        }
        if (!isValidCapabilityTier(capabilityTier)) {
          return jsonResponse({ error: 'invalid_capability_tier' }, 400);
        }

        requests[requestId] = {
          ...rec,
          status: 'approved',
          registrationPending: true,
          decidedAt: now,
          approval: {
            deviceId,
            ownerSub,
            ...(typeof hostId === 'string' ? { hostId } : {}),
            allowedSpaces: spacePolicy.value.allowedSpaces,
            explicitOptInSpaces: spacePolicy.value.explicitOptInSpaces,
            capabilityTier,
          },
        };
        // Persist the winning decision first. Denial, expiry and competing
        // approvals can no longer race the cross-object side effects.
        await this.saveRequests(requests);
        const committed = requests[requestId]!;
        const failure = await this.registerApproved(committed);
        if (failure) return failure;
        requests[requestId] = { ...committed, registrationPending: false };
        await this.saveRequests(requests);

        return jsonResponse({
          requestId,
          status: 'approved',
          deviceId,
          ...(typeof hostId === 'string' ? { hostId } : {}),
          allowedSpaces: spacePolicy.value.allowedSpaces,
          capabilityTier,
        });
      });
    }

    return jsonResponse({ error: 'not_found' }, 404);
  }
}
