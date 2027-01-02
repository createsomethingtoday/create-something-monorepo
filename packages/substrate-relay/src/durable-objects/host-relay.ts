import {
  createWebSocketPair,
  createWebSocketUpgradeResponse,
  type CfDurableObjectState,
  type CfWebSocket,
  type CfWebSocketPairFactory,
  type RelayEnv,
} from '../cloudflare-types.js';
import {
  CLOSE_CODES,
  LIMITS,
  RELAY_PROTOCOL_VERSION,
  evaluateProtocolCompat,
  isPlainObject,
  isSpaceRemoteAllowed,
  isValidDeviceRole,
  isValidIdentifier,
  utf8ByteLength,
  validateHostAuthFrame,
  validateOpaqueCipherFrame,
  validatePeerAuthFrame,
  validatePushNotifyPayload,
  type DeviceRole,
} from '../contract/protocol.js';
import {
  hostAuthTranscript,
  peerAuthTranscript,
  pushNotifyTranscript,
  randomTokenBase64Url,
  verifyEd25519,
} from '../crypto/webcrypto.js';
import { ApnsPushGateway, resolveApnsConfig, type ApnsDispatchTarget } from '../push/apns.js';
import type { RegisteredDevice } from './device-registry.js';

export type DeviceLookupFn = (ownerSub: string, deviceId: string) => Promise<RegisteredDevice | null>;
export type PushTokenRemoverFn = (ownerSub: string, deviceId: string) => Promise<void>;

export interface RelayMetrics {
  framesRelayed: number;
  bytesRelayed: number;
  hostTakeovers: number;
  rejectedFrames: number;
  revocationsDisconnected: number;
  pushEventsAccepted: number;
}

export interface HostRelayDependencies {
  readonly webSocketPairFactory?: CfWebSocketPairFactory;
  readonly upgradeResponseFactory?: (clientSocket: CfWebSocket) => Response;
  readonly deviceLookup?: DeviceLookupFn;
  readonly pushTokenRemover?: PushTokenRemoverFn;
  readonly apnsGateway?: ApnsPushGateway;
  readonly nowFn?: () => number;
}

interface PendingConnection {
  readonly socket: CfWebSocket;
  readonly role: DeviceRole;
  readonly hostId: string;
  readonly nonce: string;
  readonly challengeIssuedAt: number;
  authenticated: boolean;
  closed: boolean;
}

interface ActiveHostSession {
  readonly socket: CfWebSocket;
  readonly deviceId: string;
  readonly ownerSub: string;
  readonly leaseEpoch: number;
  readonly x25519PublicKey: string;
  closed: boolean;
}

interface ActivePeerSession {
  readonly socket: CfWebSocket;
  readonly deviceId: string;
  readonly ownerSub: string;
  readonly sessionId: string;
  readonly x25519PublicKey: string;
  readonly allowedSpaces: readonly string[];
  readonly capabilityTier: string;
  closed: boolean;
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

function safeSend(socket: CfWebSocket, payload: unknown): void {
  try {
    socket.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
  } catch {
    // Peer disconnected concurrently.
  }
}

function safeClose(socket: CfWebSocket, code: number, reason: string): void {
  try {
    socket.close(code, reason);
  } catch {
    // Already closed.
  }
}

export class HostRelayDO {
  private readonly state: CfDurableObjectState;
  private readonly env: RelayEnv;
  private readonly webSocketPairFactory: CfWebSocketPairFactory;
  private readonly upgradeResponseFactory: (clientSocket: CfWebSocket) => Response;
  private readonly deviceLookup: DeviceLookupFn;
  private readonly pushTokenRemover: PushTokenRemoverFn;
  private readonly apnsGateway: ApnsPushGateway | null;
  private readonly nowFn: () => number;

  private activeHost: ActiveHostSession | null = null;
  private readonly accessVersions = new Map<string, number>();
  private readonly peers = new Map<string, ActivePeerSession>();
  private readonly metrics: RelayMetrics = {
    framesRelayed: 0,
    bytesRelayed: 0,
    hostTakeovers: 0,
    rejectedFrames: 0,
    revocationsDisconnected: 0,
    pushEventsAccepted: 0,
  };

  constructor(state: CfDurableObjectState, env: RelayEnv, deps: HostRelayDependencies = {}) {
    this.state = state;
    this.env = env;
    this.webSocketPairFactory = deps.webSocketPairFactory ?? createWebSocketPair;
    this.upgradeResponseFactory = deps.upgradeResponseFactory ?? createWebSocketUpgradeResponse;
    this.nowFn = deps.nowFn ?? (() => Date.now());
    this.deviceLookup = deps.deviceLookup ?? ((ownerSub, deviceId) => this.fetchDeviceFromRegistry(ownerSub, deviceId));
    this.pushTokenRemover = deps.pushTokenRemover ?? ((ownerSub, deviceId) => this.retirePushTokenInRegistry(ownerSub, deviceId));
    const envApns = resolveApnsConfig(env);
    this.apnsGateway = deps.apnsGateway ?? (envApns ? new ApnsPushGateway(envApns, { nowFn: this.nowFn }) : null);
  }

  private async retirePushTokenInRegistry(ownerSub: string, deviceId: string): Promise<void> {
    const id = this.env.DEVICE_REGISTRY.idFromName(ownerSub);
    const stub = this.env.DEVICE_REGISTRY.get(id);
    await stub.fetch(`https://registry.internal/internal/devices/${encodeURIComponent(deviceId)}/push-token`, {
      method: 'DELETE',
    });
  }

  private async fetchDeviceFromRegistry(ownerSub: string, deviceId: string): Promise<RegisteredDevice | null> {
    const id = this.env.DEVICE_REGISTRY.idFromName(ownerSub);
    const stub = this.env.DEVICE_REGISTRY.get(id);
    const res = await stub.fetch(`https://registry.internal/internal/devices/${encodeURIComponent(deviceId)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { device?: RegisteredDevice };
    return data.device ?? null;
  }

  private async getBoundHost(): Promise<{ hostId: string; ownerSub: string } | null> {
    const hostId = await this.state.storage.get<string>('host_id');
    const ownerSub = await this.state.storage.get<string>('owner_sub');
    if (!hostId || !ownerSub) return null;
    return { hostId, ownerSub };
  }

  private async getLastLeaseEpoch(): Promise<number> {
    return (await this.state.storage.get<number>('last_lease_epoch')) ?? 0;
  }

  private async setLastLeaseEpoch(epoch: number): Promise<void> {
    await this.state.storage.put('last_lease_epoch', epoch);
  }

  getMetricsSnapshot(): RelayMetrics {
    return { ...this.metrics };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === 'POST' && pathname === '/internal/bind-host') {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: 'invalid_body' }, 400);
      }
      if (!isPlainObject(body)) return jsonResponse({ error: 'invalid_body' }, 400);
      const hostId = body.hostId;
      const ownerSub = body.ownerSub;
      if (!isValidIdentifier(hostId) || typeof ownerSub !== 'string' || ownerSub.length === 0) {
        return jsonResponse({ error: 'invalid_binding' }, 400);
      }

      return this.state.blockConcurrencyWhile(async () => {
        const existingOwner = await this.state.storage.get<string>('owner_sub');
        if (existingOwner && existingOwner !== ownerSub) {
          return jsonResponse({ error: 'host_owner_conflict' }, 403);
        }
        await this.state.storage.put('host_id', hostId);
        await this.state.storage.put('owner_sub', ownerSub);
        return jsonResponse({ ok: true, hostId });
      });
    }

    if (request.method === 'GET' && pathname === '/internal/metrics') {
      return jsonResponse({
        metrics: this.getMetricsSnapshot(),
        hostOnline: this.activeHost !== null && !this.activeHost.closed,
        connectedPeers: this.peers.size,
      });
    }

    if (request.method === 'POST' && pathname === '/internal/revoke') {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: 'invalid_body' }, 400);
      }
      if (!isPlainObject(body) || !isValidIdentifier(body.deviceId)) {
        return jsonResponse({ error: 'invalid_device_id' }, 400);
      }
      const targetDeviceId = body.deviceId;
      // Reject admissions still awaiting registry reads or signature checks.
      this.accessVersions.set(targetDeviceId, (this.accessVersions.get(targetDeviceId) ?? 0) + 1);
      let disconnected = 0;

      if (this.activeHost && !this.activeHost.closed && this.activeHost.deviceId === targetDeviceId) {
        const host = this.activeHost;
        host.closed = true;
        this.activeHost = null;
        safeClose(host.socket, CLOSE_CODES.FORBIDDEN_OR_REVOKED, 'device_revoked');
        disconnected += 1;
        for (const peer of this.peers.values()) {
          if (!peer.closed) {
            safeSend(peer.socket, { type: 'host_offline', reason: 'host_revoked' });
          }
        }
      }

      for (const [sessionId, peer] of this.peers.entries()) {
        if (peer.deviceId !== targetDeviceId) continue;
        peer.closed = true;
        this.peers.delete(sessionId);
        safeClose(peer.socket, CLOSE_CODES.FORBIDDEN_OR_REVOKED, 'device_revoked');
        disconnected += 1;
        if (this.activeHost && !this.activeHost.closed) {
          safeSend(this.activeHost.socket, {
            type: 'peer_revoked',
            sessionId,
            deviceId: targetDeviceId,
          });
        }
      }

      this.metrics.revocationsDisconnected += disconnected;
      return jsonResponse({ ok: true, disconnected });
    }

    if (request.method === 'POST' && pathname === '/internal/push') {
      let rawBody: string;
      try {
        rawBody = await request.text();
      } catch {
        return jsonResponse({ error: 'invalid_body' }, 400);
      }
      if (rawBody.length === 0 || utf8ByteLength(rawBody) > LIMITS.MAX_CONTROL_FRAME_BYTES) {
        return jsonResponse({ error: 'push_payload_too_large' }, 413);
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        return jsonResponse({ error: 'invalid_json' }, 400);
      }

      const validated = validatePushNotifyPayload(parsed, this.nowFn());
      if (!validated.ok) {
        this.metrics.rejectedFrames += 1;
        return jsonResponse({ error: validated.reason }, 400);
      }
      const payload = validated.value;

      const bound = await this.getBoundHost();
      if (!bound || bound.hostId !== payload.hostId) {
        return jsonResponse({ error: 'host_not_registered' }, 404);
      }

      const hostDevice = await this.deviceLookup(bound.ownerSub, payload.deviceId);
      if (
        !hostDevice ||
        hostDevice.revokedAt !== undefined ||
        hostDevice.ownerSub !== bound.ownerSub ||
        hostDevice.role !== 'host' ||
        hostDevice.hostId !== bound.hostId
      ) {
        return jsonResponse({ error: 'host_device_unauthorized' }, 403);
      }

      const transcript = pushNotifyTranscript({
        hostId: payload.hostId,
        deviceId: payload.deviceId,
        category: payload.category,
        spaceId: payload.spaceId,
        targetDeviceIds: payload.targetDeviceIds,
        ...(payload.badgeCount !== undefined ? { badgeCount: payload.badgeCount } : {}),
        timestamp: payload.timestamp,
        nonce: payload.nonce,
      });

      const sigValid = await verifyEd25519(hostDevice.ed25519PublicKey, transcript, payload.signature);
      if (!sigValid) {
        this.metrics.rejectedFrames += 1;
        return jsonResponse({ error: 'invalid_push_signature' }, 401);
      }

      // Enforce Space policy for push metadata as well (never emit for denied Space without opt-in).
      const hostPolicy = {
        allowedSpaces: hostDevice.allowedSpaces,
        explicitOptInSpaces: hostDevice.explicitOptInSpaces,
      };
      if (!isSpaceRemoteAllowed(hostPolicy, payload.spaceId)) {
        return jsonResponse({ error: 'space_not_allowed' }, 403);
      }

      let validTargetCount = 0;
      const apnsTargets: ApnsDispatchTarget[] = [];
      for (const targetId of payload.targetDeviceIds) {
        const target = await this.deviceLookup(bound.ownerSub, targetId);
        if (!target || target.role !== 'peer' || target.revokedAt !== undefined ||
            target.ownerSub !== bound.ownerSub || (target.hostId && target.hostId !== bound.hostId)) {
          return jsonResponse({ error: 'target_device_invalid' }, 403);
        }
        const targetPolicy = {
          allowedSpaces: target.allowedSpaces,
          explicitOptInSpaces: target.explicitOptInSpaces,
        };
        if (!isSpaceRemoteAllowed(targetPolicy, payload.spaceId)) {
          return jsonResponse({ error: 'target_space_not_allowed' }, 403);
        }
        validTargetCount += 1;
        if (target.apnsToken) {
          apnsTargets.push({
            deviceId: target.deviceId,
            apnsToken: target.apnsToken,
            ...(target.apnsEnvironment ? { apnsEnvironment: target.apnsEnvironment } : {}),
          });
        }
      }

      this.metrics.pushEventsAccepted += 1;
      const eventId = `push_${randomTokenBase64Url(12)}`;

      if (this.apnsGateway && apnsTargets.length > 0) {
        const dispatch = await this.apnsGateway.send(
          {
            hostId: payload.hostId,
            spaceId: payload.spaceId,
            category: payload.category,
            ...(payload.badgeCount !== undefined ? { badgeCount: payload.badgeCount } : {}),
          },
          apnsTargets,
        );
        for (const retiredId of dispatch.retiredDeviceIds) {
          await this.pushTokenRemover(bound.ownerSub, retiredId);
        }
        return jsonResponse({
          accepted: true,
          eventId,
          targetCount: validTargetCount,
          deliveredCount: dispatch.deliveredCount,
          retiredCount: dispatch.retiredDeviceIds.length,
          failedCount: dispatch.failedCount,
          deliveryMode: 'apns_delivered',
        }, 202);
      }

      return jsonResponse({
        accepted: true,
        eventId,
        targetCount: validTargetCount,
        deliveryMode: 'queued_phase3_apns_stub',
      }, 202);
    }

    if (request.method === 'GET' && pathname === '/ws') {
      const role = url.searchParams.get('role');
      const hostId = url.searchParams.get('hostId');
      if (!isValidDeviceRole(role) || !isValidIdentifier(hostId)) {
        return jsonResponse({ error: 'invalid_websocket_params' }, 400);
      }

      const upgradeHeader = request.headers.get('Upgrade');
      if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
        return jsonResponse({ error: 'upgrade_required' }, 426);
      }

      const pair = this.webSocketPairFactory();
      const clientSocket = pair[0];
      const serverSocket = pair[1];
      this.handleSocket(serverSocket, role, hostId);
      return this.upgradeResponseFactory(clientSocket);
    }

    return jsonResponse({ error: 'not_found' }, 404);
  }

  private handleSocket(socket: CfWebSocket, role: DeviceRole, hostId: string): void {
    socket.accept();

    const pending: PendingConnection = {
      socket,
      role,
      hostId,
      nonce: randomTokenBase64Url(32),
      challengeIssuedAt: this.nowFn(),
      authenticated: false,
      closed: false,
    };

    let boundHostSession: ActiveHostSession | null = null;
    let boundPeerSession: ActivePeerSession | null = null;
    let processing = Promise.resolve();

    const closePending = (code: number, reason: string): void => {
      if (pending.closed) return;
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(socket, code, reason);
    };

    socket.addEventListener('message', (event) => {
      processing = processing.then(async () => {
        if (pending.closed) return;
        if (typeof event.data !== 'string') {
          closePending(CLOSE_CODES.BAD_FRAME, 'text_frame_required');
          return;
        }

        const raw = event.data;
        const rawBytes = utf8ByteLength(raw);

        if (!pending.authenticated) {
          if (rawBytes > LIMITS.MAX_CONTROL_FRAME_BYTES) {
            closePending(CLOSE_CODES.FRAME_TOO_LARGE, 'control_frame_too_large');
            return;
          }
          if (this.nowFn() - pending.challengeIssuedAt > LIMITS.CHALLENGE_TTL_MS) {
            closePending(CLOSE_CODES.AUTH_FAILED, 'challenge_expired');
            return;
          }

          let parsed: unknown;
          try {
            parsed = JSON.parse(raw);
          } catch {
            closePending(CLOSE_CODES.BAD_FRAME, 'invalid_json');
            return;
          }

          if (pending.role === 'host') {
            const session = await this.authenticateHost(pending, parsed);
            if (session) {
              pending.authenticated = true;
              boundHostSession = session;
              if (pending.closed) handleClose();
            }
          } else {
            const session = await this.authenticatePeer(pending, parsed);
            if (session) {
              pending.authenticated = true;
              boundPeerSession = session;
              if (pending.closed) handleClose();
            }
          }
          return;
        }

        if (rawBytes > LIMITS.MAX_CIPHER_FRAME_BYTES) {
          this.metrics.rejectedFrames += 1;
          safeClose(socket, CLOSE_CODES.FRAME_TOO_LARGE, 'cipher_frame_too_large');
          return;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          this.metrics.rejectedFrames += 1;
          safeClose(socket, CLOSE_CODES.BAD_FRAME, 'invalid_json');
          return;
        }

        if (isPlainObject(parsed) && parsed.type === 'ping') {
          if (rawBytes > LIMITS.MAX_CONTROL_FRAME_BYTES) {
            this.metrics.rejectedFrames += 1;
            safeClose(socket, CLOSE_CODES.FRAME_TOO_LARGE, 'control_frame_too_large');
            return;
          }
          safeSend(socket, { type: 'pong', ts: this.nowFn() });
          return;
        }

        const validated = validateOpaqueCipherFrame(parsed, rawBytes);
        if (!validated.ok) {
          this.metrics.rejectedFrames += 1;
          safeClose(socket, validated.closeCode ?? CLOSE_CODES.BAD_FRAME, validated.reason);
          return;
        }

        const frame = validated.value;
        const canonical = JSON.stringify(frame);
        const canonicalBytes = utf8ByteLength(canonical);

        if (boundHostSession) {
          if (boundHostSession.closed) return;
          const targetPeer = this.peers.get(frame.sessionId);
          if (!targetPeer || targetPeer.closed) {
            safeSend(socket, {
              type: 'error',
              code: CLOSE_CODES.HOST_OFFLINE,
              reason: 'peer_offline',
              sessionId: frame.sessionId,
            });
            return;
          }
          safeSend(targetPeer.socket, canonical);
          this.metrics.framesRelayed += 1;
          this.metrics.bytesRelayed += canonicalBytes;
          return;
        }

        if (boundPeerSession) {
          if (boundPeerSession.closed) return;
          if (frame.sessionId !== boundPeerSession.sessionId) {
            this.metrics.rejectedFrames += 1;
            safeClose(socket, CLOSE_CODES.FORBIDDEN_OR_REVOKED, 'session_id_mismatch');
            return;
          }
          if (!this.activeHost || this.activeHost.closed) {
            safeSend(socket, {
              type: 'error',
              code: CLOSE_CODES.HOST_OFFLINE,
              reason: 'host_offline',
              sessionId: boundPeerSession.sessionId,
            });
            return;
          }
          safeSend(this.activeHost.socket, canonical);
          this.metrics.framesRelayed += 1;
          this.metrics.bytesRelayed += canonicalBytes;
        }
      }).catch(() => {
        closePending(CLOSE_CODES.BAD_FRAME, 'internal_frame_error');
      });
    });

    const handleClose = (): void => {
      pending.closed = true;
      if (boundHostSession && !boundHostSession.closed) {
        boundHostSession.closed = true;
        if (this.activeHost === boundHostSession) {
          this.activeHost = null;
          for (const peer of this.peers.values()) {
            if (!peer.closed) {
              safeSend(peer.socket, { type: 'host_offline', reason: 'host_disconnected' });
            }
          }
        }
      }
      if (boundPeerSession && !boundPeerSession.closed) {
        boundPeerSession.closed = true;
        const current = this.peers.get(boundPeerSession.sessionId);
        if (current === boundPeerSession) {
          this.peers.delete(boundPeerSession.sessionId);
          if (this.activeHost && !this.activeHost.closed) {
            safeSend(this.activeHost.socket, {
              type: 'peer_left',
              sessionId: boundPeerSession.sessionId,
              deviceId: boundPeerSession.deviceId,
            });
          }
        }
      }
    };

    socket.addEventListener('close', handleClose);
    socket.addEventListener('error', handleClose);

    safeSend(socket, {
      type: 'challenge',
      nonce: pending.nonce,
      relayVersion: RELAY_PROTOCOL_VERSION,
      expiresAt: pending.challengeIssuedAt + LIMITS.CHALLENGE_TTL_MS,
    });
  }

  private async authenticateHost(pending: PendingConnection, parsed: unknown): Promise<ActiveHostSession | null> {
    const validated = validateHostAuthFrame(parsed);
    if (!validated.ok) {
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(pending.socket, validated.closeCode ?? CLOSE_CODES.BAD_FRAME, validated.reason);
      return null;
    }

    const auth = validated.value;
    if (auth.hostId !== pending.hostId) {
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(pending.socket, CLOSE_CODES.FORBIDDEN_OR_REVOKED, 'host_id_mismatch');
      return null;
    }

    const compat = evaluateProtocolCompat('host', auth.protocolVersion, auth.minRelayVersion);
    if (!compat.ok) {
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(pending.socket, compat.closeCode, compat.reason);
      return null;
    }

    const bound = await this.getBoundHost();
    if (!bound || bound.hostId !== auth.hostId) {
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(pending.socket, CLOSE_CODES.FORBIDDEN_OR_REVOKED, 'host_not_bound');
      return null;
    }

    const version = this.accessVersions.get(auth.deviceId);
    const device = await this.deviceLookup(bound.ownerSub, auth.deviceId);
    if (pending.closed) return null;
    if (
      !device ||
      device.revokedAt !== undefined ||
      device.ownerSub !== bound.ownerSub ||
      device.role !== 'host' ||
      device.hostId !== auth.hostId
    ) {
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(pending.socket, CLOSE_CODES.FORBIDDEN_OR_REVOKED, 'device_unauthorized_or_revoked');
      return null;
    }

    const transcript = hostAuthTranscript({
      hostId: auth.hostId,
      deviceId: auth.deviceId,
      leaseEpoch: auth.leaseEpoch,
      nonce: pending.nonce,
      protocolVersion: auth.protocolVersion,
    });
    const sigOk = await verifyEd25519(device.ed25519PublicKey, transcript, auth.signature);
    if (pending.closed) return null;
    if (!sigOk) {
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(pending.socket, CLOSE_CODES.AUTH_FAILED, 'invalid_signature');
      return null;
    }

    return this.state.blockConcurrencyWhile(async () => {
      if (version !== this.accessVersions.get(auth.deviceId)) {
        pending.closed = true;
        safeClose(pending.socket, CLOSE_CODES.FORBIDDEN_OR_REVOKED, 'policy_changed');
        return null;
      }
      const lastEpoch = await this.getLastLeaseEpoch();
      if (pending.closed) return null;
      if (auth.leaseEpoch <= lastEpoch) {
        pending.closed = true;
        this.metrics.rejectedFrames += 1;
        safeClose(pending.socket, CLOSE_CODES.STALE_LEASE_EPOCH, 'stale_lease_epoch');
        return null;
      }

      await this.setLastLeaseEpoch(auth.leaseEpoch);
      if (pending.closed) return null;

      const previousHost = this.activeHost;
      if (previousHost && !previousHost.closed) {
        previousHost.closed = true;
        this.metrics.hostTakeovers += 1;
        safeClose(previousHost.socket, CLOSE_CODES.SUPERSEDED_BY_NEWER_EPOCH, 'superseded_by_newer_epoch');
      }

      const session: ActiveHostSession = {
        socket: pending.socket,
        deviceId: device.deviceId,
        ownerSub: device.ownerSub,
        leaseEpoch: auth.leaseEpoch,
        x25519PublicKey: auth.x25519PublicKey ?? device.x25519PublicKey,
        closed: false,
      };
      this.activeHost = session;

      safeSend(session.socket, {
        type: 'auth_ok',
        role: 'host',
        hostId: auth.hostId,
        leaseEpoch: auth.leaseEpoch,
        relayVersion: RELAY_PROTOCOL_VERSION,
        connectedPeers: [...this.peers.values()].map((p) => ({
          sessionId: p.sessionId,
          deviceId: p.deviceId,
          x25519PublicKey: p.x25519PublicKey,
          allowedSpaces: p.allowedSpaces,
          capabilityTier: p.capabilityTier,
        })),
      });

      for (const peer of this.peers.values()) {
        if (!peer.closed) {
          safeSend(peer.socket, {
            type: 'host_online',
            hostId: auth.hostId,
            leaseEpoch: auth.leaseEpoch,
            hostX25519PublicKey: session.x25519PublicKey,
          });
        }
      }

      return session;
    });
  }

  private async authenticatePeer(pending: PendingConnection, parsed: unknown): Promise<ActivePeerSession | null> {
    const validated = validatePeerAuthFrame(parsed);
    if (!validated.ok) {
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(pending.socket, validated.closeCode ?? CLOSE_CODES.BAD_FRAME, validated.reason);
      return null;
    }

    const auth = validated.value;
    if (auth.hostId !== pending.hostId) {
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(pending.socket, CLOSE_CODES.FORBIDDEN_OR_REVOKED, 'host_id_mismatch');
      return null;
    }

    const compat = evaluateProtocolCompat('peer', auth.protocolVersion, auth.minRelayVersion);
    if (!compat.ok) {
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(pending.socket, compat.closeCode, compat.reason);
      return null;
    }

    const bound = await this.getBoundHost();
    if (!bound || bound.hostId !== auth.hostId) {
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(pending.socket, CLOSE_CODES.FORBIDDEN_OR_REVOKED, 'host_not_bound');
      return null;
    }

    const version = this.accessVersions.get(auth.deviceId);
    const device = await this.deviceLookup(bound.ownerSub, auth.deviceId);
    if (pending.closed) return null;
    if (!device || device.role !== 'peer' || device.revokedAt !== undefined ||
        device.ownerSub !== bound.ownerSub || (device.hostId && device.hostId !== bound.hostId)) {
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(pending.socket, CLOSE_CODES.FORBIDDEN_OR_REVOKED, 'device_unauthorized_or_revoked');
      return null;
    }

    const transcript = peerAuthTranscript({
      hostId: auth.hostId,
      deviceId: auth.deviceId,
      sessionId: auth.sessionId,
      nonce: pending.nonce,
      protocolVersion: auth.protocolVersion,
    });
    const sigOk = await verifyEd25519(device.ed25519PublicKey, transcript, auth.signature);
    if (pending.closed) return null;
    if (!sigOk) {
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(pending.socket, CLOSE_CODES.AUTH_FAILED, 'invalid_signature');
      return null;
    }

    if (version !== this.accessVersions.get(auth.deviceId)) {
      pending.closed = true;
      safeClose(pending.socket, CLOSE_CODES.FORBIDDEN_OR_REVOKED, 'policy_changed');
      return null;
    }
    if (this.peers.has(auth.sessionId)) {
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(pending.socket, CLOSE_CODES.FORBIDDEN_OR_REVOKED, 'duplicate_session_id');
      return null;
    }

    if (this.peers.size >= LIMITS.MAX_CONCURRENT_PEERS_PER_HOST) {
      pending.closed = true;
      this.metrics.rejectedFrames += 1;
      safeClose(pending.socket, CLOSE_CODES.RATE_OR_ADMISSION_LIMIT, 'peer_limit_reached');
      return null;
    }

    const session: ActivePeerSession = {
      socket: pending.socket,
      deviceId: device.deviceId,
      ownerSub: device.ownerSub,
      sessionId: auth.sessionId,
      x25519PublicKey: auth.x25519PublicKey ?? device.x25519PublicKey,
      allowedSpaces: device.allowedSpaces,
      capabilityTier: device.capabilityTier,
      closed: false,
    };
    this.peers.set(auth.sessionId, session);

    const hostOnline = this.activeHost !== null && !this.activeHost.closed;
    safeSend(session.socket, {
      type: 'auth_ok',
      role: 'peer',
      hostId: auth.hostId,
      sessionId: auth.sessionId,
      hostOnline,
      ...(hostOnline && this.activeHost ? { hostX25519PublicKey: this.activeHost.x25519PublicKey } : {}),
      allowedSpaces: device.allowedSpaces,
      capabilityTier: device.capabilityTier,
      relayVersion: RELAY_PROTOCOL_VERSION,
    });

    if (hostOnline && this.activeHost) {
      safeSend(this.activeHost.socket, {
        type: 'peer_joined',
        sessionId: session.sessionId,
        deviceId: session.deviceId,
        x25519PublicKey: session.x25519PublicKey,
        allowedSpaces: session.allowedSpaces,
        capabilityTier: session.capabilityTier,
      });
    }

    return session;
  }
}
