import type { PushCategory } from '../contract/protocol.js';

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const VERIFICATION_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function utf8ToBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i] as number);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(input: string): Uint8Array {
  if (input.length === 0 || !BASE64URL_PATTERN.test(input)) {
    throw new Error('invalid_base64url');
  }
  const rem = input.length % 4;
  if (rem === 1) {
    throw new Error('invalid_base64url_length');
  }
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + (rem === 0 ? '' : '='.repeat(4 - rem));
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function isValidRawKey32(b64url: unknown): b64url is string {
  if (typeof b64url !== 'string') return false;
  try {
    return base64UrlDecode(b64url).byteLength === 32;
  } catch {
    return false;
  }
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === 'string' ? utf8ToBytes(input) : input;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(bytes)));
  let hex = '';
  for (let i = 0; i < digest.byteLength; i += 1) {
    hex += (digest[i] as number).toString(16).padStart(2, '0');
  }
  return hex;
}

export function randomTokenBase64Url(byteLength = 32): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return base64UrlEncode(buf);
}

export function randomVerificationCode(length = 6): string {
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += VERIFICATION_ALPHABET[(buf[i] as number) % VERIFICATION_ALPHABET.length];
  }
  return code;
}

export function constantTimeEqual(a: string, b: string): boolean {
  const aBytes = utf8ToBytes(a);
  const bBytes = utf8ToBytes(b);
  const maxLen = Math.max(aBytes.byteLength, bBytes.byteLength);
  let diff = aBytes.byteLength ^ bBytes.byteLength;
  for (let i = 0; i < maxLen; i += 1) {
    const av = i < aBytes.byteLength ? (aBytes[i] as number) : 0;
    const bv = i < bBytes.byteLength ? (bBytes[i] as number) : 0;
    diff |= av ^ bv;
  }
  return diff === 0;
}

export async function signEd25519(privateKey: CryptoKey, message: string | Uint8Array): Promise<string> {
  const bytes = typeof message === 'string' ? utf8ToBytes(message) : message;
  const signature = await crypto.subtle.sign({ name: 'Ed25519' }, privateKey, toArrayBuffer(bytes));
  return base64UrlEncode(new Uint8Array(signature));
}

export async function verifyEd25519(
  publicKeyB64Url: string,
  message: string | Uint8Array,
  signatureB64Url: string,
): Promise<boolean> {
  try {
    const rawKey = base64UrlDecode(publicKeyB64Url);
    if (rawKey.byteLength !== 32) return false;
    const sigBytes = base64UrlDecode(signatureB64Url);
    if (sigBytes.byteLength !== 64) return false;
    const key = await crypto.subtle.importKey('raw', toArrayBuffer(rawKey), { name: 'Ed25519' }, false, ['verify']);
    const msgBytes = typeof message === 'string' ? utf8ToBytes(message) : message;
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, toArrayBuffer(sigBytes), toArrayBuffer(msgBytes));
  } catch {
    return false;
  }
}

export async function verifyEs256Jwk(
  jwk: JsonWebKey,
  signingInput: Uint8Array,
  signatureBytes: Uint8Array,
): Promise<boolean> {
  try {
    if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || typeof jwk.x !== 'string' || typeof jwk.y !== 'string') {
      return false;
    }
    if (signatureBytes.byteLength !== 64) return false;
    const publicJwk: JsonWebKey = {
      kty: 'EC',
      crv: 'P-256',
      x: jwk.x,
      y: jwk.y,
      ext: true,
    };
    const key = await crypto.subtle.importKey(
      'jwk',
      publicJwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      toArrayBuffer(signatureBytes),
      toArrayBuffer(signingInput),
    );
  } catch {
    return false;
  }
}

export function hostAuthTranscript(params: {
  readonly hostId: string;
  readonly deviceId: string;
  readonly leaseEpoch: number;
  readonly nonce: string;
  readonly protocolVersion: number;
}): string {
  return [
    'substrate-relay/v1/host-auth',
    params.hostId,
    params.deviceId,
    String(params.leaseEpoch),
    params.nonce,
    String(params.protocolVersion),
  ].join('\n');
}

export function peerAuthTranscript(params: {
  readonly hostId: string;
  readonly deviceId: string;
  readonly sessionId: string;
  readonly nonce: string;
  readonly protocolVersion: number;
}): string {
  return [
    'substrate-relay/v1/peer-auth',
    params.hostId,
    params.deviceId,
    params.sessionId,
    params.nonce,
    String(params.protocolVersion),
  ].join('\n');
}

export function pushNotifyTranscript(params: {
  readonly hostId: string;
  readonly deviceId: string;
  readonly category: PushCategory;
  readonly spaceId: string;
  readonly targetDeviceIds: readonly string[];
  readonly badgeCount?: number;
  readonly timestamp: number;
  readonly nonce: string;
}): string {
  const sortedTargets = [...params.targetDeviceIds].sort().join(',');
  return [
    'substrate-relay/v1/push-notify',
    params.hostId,
    params.deviceId,
    params.category,
    params.spaceId,
    sortedTargets,
    params.badgeCount === undefined ? '' : String(params.badgeCount),
    String(params.timestamp),
    params.nonce,
  ].join('\n');
}
