import type { RelayEnv } from '../cloudflare-types.js';
import type { PushCategory } from '../contract/protocol.js';
import { base64UrlEncode, toArrayBuffer, utf8ToBytes } from '../crypto/webcrypto.js';

export interface ApnsConfig {
  readonly teamId: string;
  readonly keyId: string;
  readonly privateKeyPem: string;
  readonly topic: string;
  readonly sandbox?: boolean;
}

export interface ApnsPushEvent {
  readonly hostId: string;
  readonly spaceId: string;
  readonly category: PushCategory;
  readonly badgeCount?: number;
}

export type ApnsEnvironment = 'sandbox' | 'production';

export function isValidApnsEnvironment(value: unknown): value is ApnsEnvironment {
  return value === 'sandbox' || value === 'production';
}

export interface ApnsDispatchTarget {
  readonly deviceId: string;
  readonly apnsToken: string;
  readonly apnsEnvironment?: ApnsEnvironment;
}

export interface ApnsDispatchResult {
  readonly deliveredCount: number;
  readonly retiredDeviceIds: readonly string[];
  readonly failedCount: number;
}

const APNS_LOC_KEYS: Record<PushCategory, string> = {
  turn_completed: 'SUBSTRATE_TURN_COMPLETED',
  needs_approval: 'SUBSTRATE_NEEDS_APPROVAL',
  turn_failed: 'SUBSTRATE_TURN_FAILED',
};

const APNS_TOKEN_PATTERN = /^[0-9a-fA-F]{64,200}$/;

export function isValidApnsToken(value: unknown): value is string {
  return typeof value === 'string' && APNS_TOKEN_PATTERN.test(value);
}

export function resolveApnsConfig(env: Partial<RelayEnv>): ApnsConfig | null {
  const teamId = env.APNS_TEAM_ID?.trim();
  const keyId = env.APNS_KEY_ID?.trim();
  const privateKeyPem = env.APNS_PRIVATE_KEY_P8?.trim();
  const topic = env.APNS_TOPIC?.trim();
  if (!teamId || !keyId || !privateKeyPem || !topic) {
    return null;
  }
  return {
    teamId,
    keyId,
    privateKeyPem,
    topic,
    sandbox: env.APNS_SANDBOX === 'true',
  };
}

function decodePkcs8Pem(pem: string): Uint8Array {
  const stripped = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  if (stripped.length === 0) {
    throw new Error('invalid_apns_private_key_pem');
  }
  const binary = atob(stripped);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function mintApnsProviderJwt(config: ApnsConfig, nowSec = Math.floor(Date.now() / 1000)): Promise<string> {
  const der = decodePkcs8Pem(config.privateKeyPem);
  const key = await crypto.subtle.importKey(
    'pkcs8',
    toArrayBuffer(der),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const encodedHeader = base64UrlEncode(utf8ToBytes(JSON.stringify({ alg: 'ES256', kid: config.keyId })));
  const encodedPayload = base64UrlEncode(utf8ToBytes(JSON.stringify({ iss: config.teamId, iat: nowSec })));
  const signingInput = utf8ToBytes(`${encodedHeader}.${encodedPayload}`);
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      toArrayBuffer(signingInput),
    ),
  );
  return `${encodedHeader}.${encodedPayload}.${base64UrlEncode(signature)}`;
}

/**
 * Strictly metadata-only APNs payload. Uses fixed `loc-key` identifiers only —
 * zero prompts, titles, bodies, or transcript excerpts ever leave the host.
 */
export function buildApnsPayload(event: ApnsPushEvent): Record<string, unknown> {
  const aps: Record<string, unknown> = {
    alert: {
      'loc-key': APNS_LOC_KEYS[event.category],
    },
    sound: 'default',
    'thread-id': `${event.hostId}:${event.spaceId}`,
  };
  if (event.badgeCount !== undefined) {
    aps.badge = event.badgeCount;
  }
  return {
    aps,
    substrate: {
      hostId: event.hostId,
      spaceId: event.spaceId,
      category: event.category,
    },
  };
}

export interface ApnsPushGatewayOptions {
  readonly fetchFn?: typeof fetch;
  readonly nowFn?: () => number;
}

export class ApnsPushGateway {
  private readonly config: ApnsConfig;
  private readonly fetchFn: typeof fetch;
  private readonly nowFn: () => number;
  private cachedJwt: string | null = null;
  private cachedJwtIssuedAtSec = 0;

  constructor(config: ApnsConfig, options: ApnsPushGatewayOptions = {}) {
    this.config = config;
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  private async getProviderJwt(): Promise<string> {
    const nowSec = Math.floor(this.nowFn() / 1000);
    // Apple requires APNs provider JWT rotation within 60 minutes; rotate at 50 minutes.
    if (this.cachedJwt !== null && nowSec - this.cachedJwtIssuedAtSec < 3000) {
      return this.cachedJwt;
    }
    const token = await mintApnsProviderJwt(this.config, nowSec);
    this.cachedJwt = token;
    this.cachedJwtIssuedAtSec = nowSec;
    return token;
  }

  async send(event: ApnsPushEvent, targets: readonly ApnsDispatchTarget[]): Promise<ApnsDispatchResult> {
    if (targets.length === 0) {
      return { deliveredCount: 0, retiredDeviceIds: [], failedCount: 0 };
    }
    const jwt = await this.getProviderJwt();
    const body = JSON.stringify(buildApnsPayload(event));

    let deliveredCount = 0;
    const retiredDeviceIds: string[] = [];
    let failedCount = 0;

    for (const target of targets) {
      if (!isValidApnsToken(target.apnsToken)) {
        failedCount += 1;
        continue;
      }
      const useSandbox = target.apnsEnvironment
        ? target.apnsEnvironment === 'sandbox'
        : Boolean(this.config.sandbox);
      const host = useSandbox ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';
      try {
        const res = await this.fetchFn(`${host}/3/device/${encodeURIComponent(target.apnsToken)}`, {
          method: 'POST',
          redirect: 'manual',
          headers: {
            authorization: `bearer ${jwt}`,
            'apns-push-type': 'alert',
            'apns-topic': this.config.topic,
            'apns-priority': '10',
            'content-type': 'application/json',
          },
          body,
        });
        if (res.status === 200) {
          deliveredCount += 1;
        } else if (res.status === 410) {
          retiredDeviceIds.push(target.deviceId);
        } else {
          failedCount += 1;
        }
      } catch {
        failedCount += 1;
      }
    }

    return { deliveredCount, retiredDeviceIds, failedCount };
  }
}
