import type {
  CfCloseEvent,
  CfDurableObjectId,
  CfDurableObjectNamespace,
  CfDurableObjectState,
  CfDurableObjectStorage,
  CfDurableObjectStub,
  CfMessageEvent,
  CfWebSocket,
  CfWebSocketPair,
  RelayEnv,
} from '../src/cloudflare-types.js';
import { base64UrlEncode, toArrayBuffer, utf8ToBytes } from '../src/crypto/webcrypto.js';
import { DeviceRegistryDO, PairingInboxDO } from '../src/durable-objects/device-registry.js';
import { HostRelayDO } from '../src/durable-objects/host-relay.js';

export class MemoryStorage implements CfDurableObjectStorage {
  private readonly store = new Map<string, unknown>();

  async get<T = unknown>(key: string): Promise<T | undefined> {
    const val = this.store.get(key);
    return val === undefined ? undefined : (structuredClone(val) as T);
  }

  async put<T = unknown>(key: string, value: T): Promise<void> {
    this.store.set(key, structuredClone(value));
  }

  async delete(key: string): Promise<boolean> {
    return this.store.delete(key);
  }

  async list<T = unknown>(options?: { prefix?: string }): Promise<Map<string, T>> {
    const out = new Map<string, T>();
    const prefix = options?.prefix ?? '';
    for (const [k, v] of this.store.entries()) {
      if (k.startsWith(prefix)) {
        out.set(k, structuredClone(v) as T);
      }
    }
    return out;
  }
}

export function createMemoryState(): CfDurableObjectState {
  const storage = new MemoryStorage();
  let queue = Promise.resolve();
  return {
    storage,
    blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T> {
      const next = queue.then(callback, callback);
      queue = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
  };
}

export class MockWebSocket implements CfWebSocket {
  private readonly messageListeners: Array<(event: CfMessageEvent) => void> = [];
  private readonly closeListeners: Array<(event: CfCloseEvent) => void> = [];
  private readonly errorListeners: Array<(event: unknown) => void> = [];
  peer: MockWebSocket | null = null;
  accepted = false;
  closed = false;
  closeCode: number | null = null;
  closeReason: string | null = null;
  readonly receivedMessages: string[] = [];
  private messageWaiters: Array<{ resolve: (msg: string) => void; reject: (err: Error) => void }> = [];
  private closeWaiters: Array<(event: CfCloseEvent) => void> = [];

  accept(): void {
    this.accepted = true;
  }

  send(message: string | ArrayBuffer | ArrayBufferView): void {
    if (this.closed) {
      throw new Error('socket_closed');
    }
    const target = this.peer;
    if (!target || target.closed) return;
    queueMicrotask(() => {
      if (target.closed) return;
      if (typeof message === 'string') {
        if (target.messageWaiters.length > 0) {
          const waiter = target.messageWaiters.shift()!;
          waiter.resolve(message);
        } else {
          target.receivedMessages.push(message);
        }
      }
      for (const listener of target.messageListeners) {
        listener({ data: message });
      }
    });
  }

  close(code = 1000, reason = ''): void {
    if (this.closed) return;
    this.closed = true;
    this.closeCode = code;
    this.closeReason = reason;
    const event: CfCloseEvent = { code, reason, wasClean: true };
    const peer = this.peer;
    if (peer && !peer.closed) {
      peer.closed = true;
      peer.closeCode = code;
      peer.closeReason = reason;
      queueMicrotask(() => {
        for (const waiter of peer.messageWaiters.splice(0)) {
          waiter.reject(new Error(`socket_closed:${code}:${reason}`));
        }
        for (const cw of peer.closeWaiters.splice(0)) {
          cw(event);
        }
        for (const listener of peer.closeListeners) {
          listener(event);
        }
      });
    }
    queueMicrotask(() => {
      for (const waiter of this.messageWaiters.splice(0)) {
        waiter.reject(new Error(`socket_closed:${code}:${reason}`));
      }
      for (const cw of this.closeWaiters.splice(0)) {
        cw(event);
      }
      for (const listener of this.closeListeners) {
        listener(event);
      }
    });
  }

  addEventListener(type: 'message', listener: (event: CfMessageEvent) => void): void;
  addEventListener(type: 'close', listener: (event: CfCloseEvent) => void): void;
  addEventListener(type: 'error', listener: (event: unknown) => void): void;
  addEventListener(
    type: 'message' | 'close' | 'error',
    listener: ((event: CfMessageEvent) => void) | ((event: CfCloseEvent) => void) | ((event: unknown) => void),
  ): void {
    if (type === 'message') {
      this.messageListeners.push(listener as (event: CfMessageEvent) => void);
    } else if (type === 'close') {
      this.closeListeners.push(listener as (event: CfCloseEvent) => void);
    } else {
      this.errorListeners.push(listener as (event: unknown) => void);
    }
  }

  nextJson<T = Record<string, unknown>>(timeoutMs = 2000): Promise<T> {
    if (this.receivedMessages.length > 0) {
      return Promise.resolve(JSON.parse(this.receivedMessages.shift()!) as T);
    }
    if (this.closed) {
      return Promise.reject(new Error(`socket_closed:${this.closeCode}:${this.closeReason}`));
    }
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('timed_out_waiting_for_ws_message'));
      }, timeoutMs);
      this.messageWaiters.push({
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(JSON.parse(msg) as T);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
    });
  }

  waitForClose(timeoutMs = 2000): Promise<CfCloseEvent> {
    if (this.closed) {
      return Promise.resolve({
        code: this.closeCode ?? 1000,
        reason: this.closeReason ?? '',
        wasClean: true,
      });
    }
    return new Promise<CfCloseEvent>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('timed_out_waiting_for_ws_close'));
      }, timeoutMs);
      this.closeWaiters.push((event) => {
        clearTimeout(timer);
        resolve(event);
      });
    });
  }
}

export function createMockWebSocketPair(): CfWebSocketPair {
  const client = new MockWebSocket();
  const server = new MockWebSocket();
  client.peer = server;
  server.peer = client;
  return { 0: client, 1: server };
}

export function createMockUpgradeResponse(clientSocket: CfWebSocket): Response {
  return {
    status: 101,
    ok: false,
    headers: new Headers(),
    webSocket: clientSocket,
  } as unknown as Response;
}

class MemoryNamespace<T extends { fetch(req: Request): Promise<Response> }> implements CfDurableObjectNamespace {
  private readonly instances = new Map<string, T>();
  private readonly factory: (name: string, state: CfDurableObjectState) => T;

  constructor(factory: (name: string, state: CfDurableObjectState) => T) {
    this.factory = factory;
  }

  idFromName(name: string): CfDurableObjectId {
    return {
      name,
      toString: () => name,
    };
  }

  get(id: CfDurableObjectId): CfDurableObjectStub {
    const key = id.toString();
    let instance = this.instances.get(key);
    if (!instance) {
      instance = this.factory(key, createMemoryState());
      this.instances.set(key, instance);
    }
    return {
      fetch: (input: Request | string, init?: RequestInit) => {
        const req = input instanceof Request ? input : new Request(input, init);
        return instance!.fetch(req);
      },
    };
  }

  getInstance(name: string): T | undefined {
    return this.instances.get(name);
  }
}

export interface TestRelayHarness {
  readonly env: RelayEnv;
  readonly registries: MemoryNamespace<DeviceRegistryDO>;
  readonly inboxes: MemoryNamespace<PairingInboxDO>;
  readonly relays: MemoryNamespace<HostRelayDO>;
  advanceTime(ms: number): void;
  now(): number;
}

export function createTestRelayHarness(envOverrides: Partial<RelayEnv> = {}, initialTimeMs = Date.now()): TestRelayHarness {
  let currentTimeMs = initialTimeMs;
  const nowFn = () => currentTimeMs;

  let envRef!: RelayEnv;
  const registries = new MemoryNamespace<DeviceRegistryDO>((_name, state) => new DeviceRegistryDO(state, envRef, nowFn));
  const inboxes = new MemoryNamespace<PairingInboxDO>((_name, state) => new PairingInboxDO(state, envRef, nowFn));
  const relays = new MemoryNamespace<HostRelayDO>(
    (_name, state) =>
      new HostRelayDO(state, envRef, {
        webSocketPairFactory: createMockWebSocketPair,
        upgradeResponseFactory: createMockUpgradeResponse,
        nowFn,
      }),
  );

  envRef = {
    ENVIRONMENT: 'test',
    IDENTITY_ISSUER: 'https://id.createsomething.space',
    IDENTITY_AUDIENCE: 'substrate-blood',
    ALLOWED_EMAILS: 'micah@createsomething.io',
    ALLOW_ANY_AUTHENTICATED: 'false',
    ...envOverrides,
    DEVICE_REGISTRY: registries,
    PAIRING_INBOX: inboxes,
    HOST_RELAY: relays,
  };

  return {
    env: envRef,
    registries,
    inboxes,
    relays,
    advanceTime: (ms: number) => {
      currentTimeMs += ms;
    },
    now: nowFn,
  };
}

export interface TestEs256Issuer {
  readonly kid: string;
  readonly jwk: JsonWebKey & { readonly kid?: string };
  readonly privateKey: CryptoKey;
  mintJwt(claims: Record<string, unknown>, headerOverrides?: Record<string, unknown>): Promise<string>;
}

export async function createTestEs256Issuer(kid = 'test-es256-1'): Promise<TestEs256Issuer> {
  const keyPair = (await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const exported = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const publicJwk: JsonWebKey & { readonly kid?: string } = {
    ...exported,
    kid,
    use: 'sig',
    alg: 'ES256',
  };

  return {
    kid,
    jwk: publicJwk,
    privateKey: keyPair.privateKey,
    async mintJwt(claims: Record<string, unknown>, headerOverrides: Record<string, unknown> = {}): Promise<string> {
      const header = { alg: 'ES256', typ: 'JWT', kid, ...headerOverrides };
      const encodedHeader = base64UrlEncode(utf8ToBytes(JSON.stringify(header)));
      const encodedPayload = base64UrlEncode(utf8ToBytes(JSON.stringify(claims)));
      const signingInput = utf8ToBytes(`${encodedHeader}.${encodedPayload}`);
      const sig = new Uint8Array(
        await crypto.subtle.sign(
          { name: 'ECDSA', hash: 'SHA-256' },
          keyPair.privateKey,
          toArrayBuffer(signingInput),
        ),
      );
      return `${encodedHeader}.${encodedPayload}.${base64UrlEncode(sig)}`;
    },
  };
}

export interface DeviceKeyBundle {
  readonly ed25519PrivateKey: CryptoKey;
  readonly ed25519PublicKeyB64: string;
  readonly x25519PrivateKey: CryptoKey;
  readonly x25519PublicKeyB64: string;
}

export async function generateDeviceKeyBundle(): Promise<DeviceKeyBundle> {
  const edPair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const edRaw = new Uint8Array(await crypto.subtle.exportKey('raw', edPair.publicKey));
  const xPair = (await crypto.subtle.generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
  const xRaw = new Uint8Array(await crypto.subtle.exportKey('raw', xPair.publicKey));

  return {
    ed25519PrivateKey: edPair.privateKey,
    ed25519PublicKeyB64: base64UrlEncode(edRaw),
    x25519PrivateKey: xPair.privateKey,
    x25519PublicKeyB64: base64UrlEncode(xRaw),
  };
}

export async function deriveAes256GcmKey(
  localX25519PrivateKey: CryptoKey,
  remoteX25519PublicKeyB64: string,
  sessionId: string,
): Promise<CryptoKey> {
  const remoteRaw = Uint8Array.from(
    atob(remoteX25519PublicKeyB64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (remoteX25519PublicKeyB64.length % 4)) % 4)),
    (c) => c.charCodeAt(0),
  );
  const remotePubKey = await crypto.subtle.importKey('raw', toArrayBuffer(remoteRaw), { name: 'X25519' }, false, []);
  const sharedSecret = await crypto.subtle.deriveBits(
    { name: 'X25519', public: remotePubKey },
    localX25519PrivateKey,
    256,
  );
  const hkdfKey = await crypto.subtle.importKey('raw', sharedSecret, { name: 'HKDF' }, false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(utf8ToBytes('substrate-e2ee-v1-salt')),
      info: toArrayBuffer(utf8ToBytes(`substrate-rpc/v1:${sessionId}`)),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptCipherFrame(
  key: CryptoKey,
  sessionId: string,
  seq: number,
  payload: unknown,
): Promise<{ type: 'cipher'; sessionId: string; seq: number; nonce: string; ciphertext: string }> {
  const nonce = new Uint8Array(12);
  crypto.getRandomValues(nonce);
  const plaintext = utf8ToBytes(JSON.stringify(payload));
  const aad = utf8ToBytes(`${sessionId}:${seq}`);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(nonce), additionalData: toArrayBuffer(aad) },
      key,
      toArrayBuffer(plaintext),
    ),
  );
  return {
    type: 'cipher',
    sessionId,
    seq,
    nonce: base64UrlEncode(nonce),
    ciphertext: base64UrlEncode(ct),
  };
}

export async function decryptCipherFrame<T = unknown>(
  key: CryptoKey,
  frame: { type: 'cipher'; sessionId: string; seq: number; nonce: string; ciphertext: string },
): Promise<T> {
  const decode = (b64: string): Uint8Array =>
    Uint8Array.from(
      atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4)),
      (c) => c.charCodeAt(0),
    );
  const nonce = decode(frame.nonce);
  const ct = decode(frame.ciphertext);
  const aad = utf8ToBytes(`${frame.sessionId}:${frame.seq}`);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(nonce), additionalData: toArrayBuffer(aad) },
    key,
    toArrayBuffer(ct),
  );
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}
