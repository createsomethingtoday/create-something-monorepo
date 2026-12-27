export const RELAY_PROTOCOL_VERSION = 1;
export const RPC_PROTOCOL_VERSION = 1;
export const MIN_COMPATIBLE_HOST_VERSION = 1;
export const MIN_COMPATIBLE_CLIENT_VERSION = 1;

export const CLOSE_CODES = {
  BAD_FRAME: 4400,
  AUTH_FAILED: 4401,
  FORBIDDEN_OR_REVOKED: 4403,
  HOST_OFFLINE: 4404,
  STALE_LEASE_EPOCH: 4408,
  SUPERSEDED_BY_NEWER_EPOCH: 4409,
  FRAME_TOO_LARGE: 4413,
  VERSION_INCOMPATIBLE: 4426,
  RATE_OR_ADMISSION_LIMIT: 4429,
} as const;

export type RelayCloseCode = (typeof CLOSE_CODES)[keyof typeof CLOSE_CODES];

export const LIMITS = {
  MAX_CONTROL_FRAME_BYTES: 16_384,
  MAX_CIPHER_FRAME_BYTES: 262_144,
  MAX_CONCURRENT_PEERS_PER_HOST: 16,
  PAIRING_QR_TTL_MS: 300_000,
  PAIRING_REMOTE_TTL_MS: 600_000,
  CHALLENGE_TTL_MS: 60_000,
  MAX_PENDING_REMOTE_REQUESTS: 16,
  MAX_LABEL_LENGTH: 64,
  MAX_ID_LENGTH: 128,
  MAX_SPACES: 16,
  MAX_PUSH_TARGETS: 32,
  MAX_NONCE_LENGTH: 128,
  PUSH_TIMESTAMP_SKEW_MS: 300_000,
} as const;

export const DEFAULT_DENIED_SPACES = ['webflow'] as const;

export type CapabilityTier = 'observer' | 'operator' | 'full_local_opt_in';
export type DeviceRole = 'host' | 'peer';
export type PushCategory = 'turn_completed' | 'needs_approval' | 'turn_failed';

const VALID_TIERS = new Set<CapabilityTier>(['observer', 'operator', 'full_local_opt_in']);
const VALID_ROLES = new Set<DeviceRole>(['host', 'peer']);
const VALID_PUSH_CATEGORIES = new Set<PushCategory>(['turn_completed', 'needs_approval', 'turn_failed']);
const DEFAULT_DENIED_SPACE_SET = new Set<string>(DEFAULT_DENIED_SPACES);

const FORBIDDEN_PLAINTEXT_KEYS = new Set<string>([
  'text',
  'prompt',
  'message',
  'body',
  'transcript',
  'token',
  'secret',
  'title',
  'content',
  'preview',
]);

const CIPHER_FRAME_KEYS = new Set<string>(['type', 'sessionId', 'seq', 'nonce', 'ciphertext']);
const PUSH_PAYLOAD_KEYS = new Set<string>([
  'hostId',
  'deviceId',
  'targetDeviceIds',
  'category',
  'spaceId',
  'badgeCount',
  'timestamp',
  'nonce',
  'signature',
]);

const HOST_AUTH_KEYS = new Set<string>([
  'type',
  'role',
  'hostId',
  'deviceId',
  'leaseEpoch',
  'protocolVersion',
  'minRelayVersion',
  'x25519PublicKey',
  'signature',
]);

const PEER_AUTH_KEYS = new Set<string>([
  'type',
  'role',
  'hostId',
  'deviceId',
  'sessionId',
  'protocolVersion',
  'minRelayVersion',
  'x25519PublicKey',
  'signature',
]);

export interface SpacePolicyEntry {
  readonly spaceId: string;
  readonly allowed: boolean;
  readonly explicitOptIn: boolean;
}

export interface SpacePolicy {
  readonly allowedSpaces: readonly string[];
  readonly explicitOptInSpaces: readonly string[];
}

export interface ProtocolCompatResultOk {
  readonly ok: true;
}

export interface ProtocolCompatResultError {
  readonly ok: false;
  readonly reason: string;
  readonly closeCode: RelayCloseCode;
}

export type ProtocolCompatResult = ProtocolCompatResultOk | ProtocolCompatResultError;

export interface HostAuthFrame {
  readonly type: 'auth';
  readonly role: 'host';
  readonly hostId: string;
  readonly deviceId: string;
  readonly leaseEpoch: number;
  readonly protocolVersion: number;
  readonly minRelayVersion?: number;
  readonly x25519PublicKey?: string;
  readonly signature: string;
}

export interface PeerAuthFrame {
  readonly type: 'auth';
  readonly role: 'peer';
  readonly hostId: string;
  readonly deviceId: string;
  readonly sessionId: string;
  readonly protocolVersion: number;
  readonly minRelayVersion?: number;
  readonly x25519PublicKey?: string;
  readonly signature: string;
}

export interface OpaqueCipherFrame {
  readonly type: 'cipher';
  readonly sessionId: string;
  readonly seq: number;
  readonly nonce: string;
  readonly ciphertext: string;
}

export interface PushNotifyPayload {
  readonly hostId: string;
  readonly deviceId: string;
  readonly targetDeviceIds: readonly string[];
  readonly category: PushCategory;
  readonly spaceId: string;
  readonly badgeCount?: number;
  readonly timestamp: number;
  readonly nonce: string;
  readonly signature: string;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string; readonly closeCode?: RelayCloseCode };

const SAFE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SAFE_SPACE_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SAFE_BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export function isValidIdentifier(value: unknown): value is string {
  return typeof value === 'string' && value.length <= LIMITS.MAX_ID_LENGTH && SAFE_ID_PATTERN.test(value);
}

export function isValidSpaceId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_SPACE_PATTERN.test(value);
}

export function isValidLabel(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > LIMITS.MAX_LABEL_LENGTH) return false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 32 || code === 127) return false;
  }
  return true;
}

export function isValidCapabilityTier(value: unknown): value is CapabilityTier {
  return typeof value === 'string' && VALID_TIERS.has(value as CapabilityTier);
}

export function isValidDeviceRole(value: unknown): value is DeviceRole {
  return typeof value === 'string' && VALID_ROLES.has(value as DeviceRole);
}

export function isValidBase64Url(
  value: unknown,
  minLength = 1,
  maxLength: number = LIMITS.MAX_CIPHER_FRAME_BYTES,
): value is string {
  return (
    typeof value === 'string' &&
    value.length >= minLength &&
    value.length <= maxLength &&
    SAFE_BASE64URL_PATTERN.test(value)
  );
}

export function evaluateProtocolCompat(
  role: DeviceRole,
  peerVersion: number,
  peerMinRelayVersion?: number,
): ProtocolCompatResult {
  if (!Number.isInteger(peerVersion) || peerVersion < 1) {
    return {
      ok: false,
      reason: 'invalid_protocol_version',
      closeCode: CLOSE_CODES.VERSION_INCOMPATIBLE,
    };
  }
  const minRequired = role === 'host' ? MIN_COMPATIBLE_HOST_VERSION : MIN_COMPATIBLE_CLIENT_VERSION;
  if (peerVersion < minRequired) {
    return {
      ok: false,
      reason: `${role}_version_too_old`,
      closeCode: CLOSE_CODES.VERSION_INCOMPATIBLE,
    };
  }
  if (peerMinRelayVersion !== undefined) {
    if (!Number.isInteger(peerMinRelayVersion) || peerMinRelayVersion < 1) {
      return {
        ok: false,
        reason: 'invalid_min_relay_version',
        closeCode: CLOSE_CODES.VERSION_INCOMPATIBLE,
      };
    }
    if (RELAY_PROTOCOL_VERSION < peerMinRelayVersion) {
      return {
        ok: false,
        reason: 'relay_version_too_old',
        closeCode: CLOSE_CODES.VERSION_INCOMPATIBLE,
      };
    }
  }
  return { ok: true };
}

export function normalizeAllowedSpaces(
  spaces: unknown,
  explicitOptInSpaces: unknown = [],
): ValidationResult<SpacePolicy> {
  if (!Array.isArray(spaces) || spaces.length === 0 || spaces.length > LIMITS.MAX_SPACES) {
    return { ok: false, reason: 'invalid_allowed_spaces' };
  }
  if (!Array.isArray(explicitOptInSpaces) || explicitOptInSpaces.length > LIMITS.MAX_SPACES) {
    return { ok: false, reason: 'invalid_explicit_opt_in_spaces' };
  }

  const optInNormalized = new Set<string>();
  for (const raw of explicitOptInSpaces) {
    if (!isValidSpaceId(raw)) {
      return { ok: false, reason: 'invalid_opt_in_space_id' };
    }
    optInNormalized.add(raw);
  }

  const allowedNormalized = new Set<string>();
  for (const raw of spaces) {
    if (!isValidSpaceId(raw)) {
      return { ok: false, reason: 'invalid_space_id' };
    }
    if (DEFAULT_DENIED_SPACE_SET.has(raw) && !optInNormalized.has(raw)) {
      return { ok: false, reason: `space_denied_without_explicit_opt_in:${raw}` };
    }
    allowedNormalized.add(raw);
  }

  return {
    ok: true,
    value: {
      allowedSpaces: [...allowedNormalized].sort(),
      explicitOptInSpaces: [...optInNormalized].filter((s) => allowedNormalized.has(s)).sort(),
    },
  };
}

export function isSpaceRemoteAllowed(policy: SpacePolicy, spaceId: string): boolean {
  if (!isValidSpaceId(spaceId)) return false;
  if (!policy.allowedSpaces.includes(spaceId)) return false;
  if (DEFAULT_DENIED_SPACE_SET.has(spaceId)) {
    return policy.explicitOptInSpaces.includes(spaceId);
  }
  return true;
}

export function validateHostAuthFrame(input: unknown): ValidationResult<HostAuthFrame> {
  if (!isPlainObject(input)) {
    return { ok: false, reason: 'auth_frame_not_object', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  for (const key of Object.keys(input)) {
    if (!HOST_AUTH_KEYS.has(key)) {
      return { ok: false, reason: `unexpected_field:${key}`, closeCode: CLOSE_CODES.BAD_FRAME };
    }
  }
  if (input.type !== 'auth' || input.role !== 'host') {
    return { ok: false, reason: 'invalid_auth_role', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (!isValidIdentifier(input.hostId) || !isValidIdentifier(input.deviceId)) {
    return { ok: false, reason: 'invalid_identifier', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (typeof input.leaseEpoch !== 'number' || !Number.isSafeInteger(input.leaseEpoch) || input.leaseEpoch < 1) {
    return { ok: false, reason: 'invalid_lease_epoch', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (typeof input.protocolVersion !== 'number' || !Number.isSafeInteger(input.protocolVersion)) {
    return { ok: false, reason: 'invalid_protocol_version', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (input.minRelayVersion !== undefined && (typeof input.minRelayVersion !== 'number' || !Number.isSafeInteger(input.minRelayVersion))) {
    return { ok: false, reason: 'invalid_min_relay_version', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (input.x25519PublicKey !== undefined && !isValidBase64Url(input.x25519PublicKey, 40, 64)) {
    return { ok: false, reason: 'invalid_x25519_key', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (!isValidBase64Url(input.signature, 80, 128)) {
    return { ok: false, reason: 'invalid_signature', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  return {
    ok: true,
    value: {
      type: 'auth',
      role: 'host',
      hostId: input.hostId,
      deviceId: input.deviceId,
      leaseEpoch: input.leaseEpoch,
      protocolVersion: input.protocolVersion,
      ...(input.minRelayVersion !== undefined ? { minRelayVersion: input.minRelayVersion } : {}),
      ...(input.x25519PublicKey !== undefined ? { x25519PublicKey: input.x25519PublicKey } : {}),
      signature: input.signature,
    },
  };
}

export function validatePeerAuthFrame(input: unknown): ValidationResult<PeerAuthFrame> {
  if (!isPlainObject(input)) {
    return { ok: false, reason: 'auth_frame_not_object', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  for (const key of Object.keys(input)) {
    if (!PEER_AUTH_KEYS.has(key)) {
      return { ok: false, reason: `unexpected_field:${key}`, closeCode: CLOSE_CODES.BAD_FRAME };
    }
  }
  if (input.type !== 'auth' || input.role !== 'peer') {
    return { ok: false, reason: 'invalid_auth_role', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (!isValidIdentifier(input.hostId) || !isValidIdentifier(input.deviceId) || !isValidIdentifier(input.sessionId)) {
    return { ok: false, reason: 'invalid_identifier', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (typeof input.protocolVersion !== 'number' || !Number.isSafeInteger(input.protocolVersion)) {
    return { ok: false, reason: 'invalid_protocol_version', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (input.minRelayVersion !== undefined && (typeof input.minRelayVersion !== 'number' || !Number.isSafeInteger(input.minRelayVersion))) {
    return { ok: false, reason: 'invalid_min_relay_version', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (input.x25519PublicKey !== undefined && !isValidBase64Url(input.x25519PublicKey, 40, 64)) {
    return { ok: false, reason: 'invalid_x25519_key', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (!isValidBase64Url(input.signature, 80, 128)) {
    return { ok: false, reason: 'invalid_signature', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  return {
    ok: true,
    value: {
      type: 'auth',
      role: 'peer',
      hostId: input.hostId,
      deviceId: input.deviceId,
      sessionId: input.sessionId,
      protocolVersion: input.protocolVersion,
      ...(input.minRelayVersion !== undefined ? { minRelayVersion: input.minRelayVersion } : {}),
      ...(input.x25519PublicKey !== undefined ? { x25519PublicKey: input.x25519PublicKey } : {}),
      signature: input.signature,
    },
  };
}

export function validateOpaqueCipherFrame(input: unknown, rawByteLength?: number): ValidationResult<OpaqueCipherFrame> {
  if (rawByteLength !== undefined && rawByteLength > LIMITS.MAX_CIPHER_FRAME_BYTES) {
    return { ok: false, reason: 'cipher_frame_too_large', closeCode: CLOSE_CODES.FRAME_TOO_LARGE };
  }
  if (!isPlainObject(input)) {
    return { ok: false, reason: 'cipher_frame_not_object', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  for (const key of Object.keys(input)) {
    if (FORBIDDEN_PLAINTEXT_KEYS.has(key)) {
      return { ok: false, reason: `forbidden_plaintext_field:${key}`, closeCode: CLOSE_CODES.BAD_FRAME };
    }
    if (!CIPHER_FRAME_KEYS.has(key)) {
      return { ok: false, reason: `unexpected_field:${key}`, closeCode: CLOSE_CODES.BAD_FRAME };
    }
  }
  if (input.type !== 'cipher') {
    return { ok: false, reason: 'invalid_frame_type', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (!isValidIdentifier(input.sessionId)) {
    return { ok: false, reason: 'invalid_session_id', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (typeof input.seq !== 'number' || !Number.isSafeInteger(input.seq) || input.seq < 0) {
    return { ok: false, reason: 'invalid_sequence_number', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (!isValidBase64Url(input.nonce, 12, LIMITS.MAX_NONCE_LENGTH)) {
    return { ok: false, reason: 'invalid_nonce', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  if (!isValidBase64Url(input.ciphertext, 16, LIMITS.MAX_CIPHER_FRAME_BYTES)) {
    return { ok: false, reason: 'invalid_ciphertext', closeCode: CLOSE_CODES.BAD_FRAME };
  }
  const encodedSize = rawByteLength ?? utf8ByteLength(JSON.stringify(input));
  if (encodedSize > LIMITS.MAX_CIPHER_FRAME_BYTES) {
    return { ok: false, reason: 'cipher_frame_too_large', closeCode: CLOSE_CODES.FRAME_TOO_LARGE };
  }
  return {
    ok: true,
    value: {
      type: 'cipher',
      sessionId: input.sessionId,
      seq: input.seq,
      nonce: input.nonce,
      ciphertext: input.ciphertext,
    },
  };
}

export function validatePushNotifyPayload(input: unknown, nowMs = Date.now()): ValidationResult<PushNotifyPayload> {
  if (!isPlainObject(input)) {
    return { ok: false, reason: 'push_payload_not_object' };
  }
  for (const key of Object.keys(input)) {
    if (FORBIDDEN_PLAINTEXT_KEYS.has(key)) {
      return { ok: false, reason: `forbidden_push_field:${key}` };
    }
    if (!PUSH_PAYLOAD_KEYS.has(key)) {
      return { ok: false, reason: `unexpected_push_field:${key}` };
    }
  }
  if (!isValidIdentifier(input.hostId) || !isValidIdentifier(input.deviceId)) {
    return { ok: false, reason: 'invalid_identifier' };
  }
  if (
    !Array.isArray(input.targetDeviceIds) ||
    input.targetDeviceIds.length === 0 ||
    input.targetDeviceIds.length > LIMITS.MAX_PUSH_TARGETS
  ) {
    return { ok: false, reason: 'invalid_target_device_ids' };
  }
  const targets = new Set<string>();
  for (const target of input.targetDeviceIds) {
    if (!isValidIdentifier(target)) {
      return { ok: false, reason: 'invalid_target_device_id' };
    }
    targets.add(target);
  }
  if (typeof input.category !== 'string' || !VALID_PUSH_CATEGORIES.has(input.category as PushCategory)) {
    return { ok: false, reason: 'invalid_push_category' };
  }
  if (!isValidSpaceId(input.spaceId)) {
    return { ok: false, reason: 'invalid_space_id' };
  }
  if (input.badgeCount !== undefined) {
    if (
      typeof input.badgeCount !== 'number' ||
      !Number.isSafeInteger(input.badgeCount) ||
      input.badgeCount < 0 ||
      input.badgeCount > 9999
    ) {
      return { ok: false, reason: 'invalid_badge_count' };
    }
  }
  if (typeof input.timestamp !== 'number' || !Number.isSafeInteger(input.timestamp) || input.timestamp <= 0) {
    return { ok: false, reason: 'invalid_timestamp' };
  }
  if (Math.abs(nowMs - input.timestamp) > LIMITS.PUSH_TIMESTAMP_SKEW_MS) {
    return { ok: false, reason: 'push_timestamp_out_of_window' };
  }
  if (!isValidBase64Url(input.nonce, 16, LIMITS.MAX_NONCE_LENGTH)) {
    return { ok: false, reason: 'invalid_nonce' };
  }
  if (!isValidBase64Url(input.signature, 80, 128)) {
    return { ok: false, reason: 'invalid_signature' };
  }

  return {
    ok: true,
    value: {
      hostId: input.hostId,
      deviceId: input.deviceId,
      targetDeviceIds: [...targets].sort(),
      category: input.category as PushCategory,
      spaceId: input.spaceId,
      ...(input.badgeCount !== undefined ? { badgeCount: input.badgeCount } : {}),
      timestamp: input.timestamp,
      nonce: input.nonce,
      signature: input.signature,
    },
  };
}
