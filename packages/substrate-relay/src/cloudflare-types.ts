/**
 * Minimal Cloudflare Workers & Durable Objects type declarations so this package
 * compiles with zero external dependency installation in the monorepo.
 */

export interface CfMessageEvent {
  readonly data: unknown;
}

export interface CfCloseEvent {
  readonly code: number;
  readonly reason: string;
  readonly wasClean: boolean;
}

export interface CfWebSocket {
  accept(): void;
  send(message: string | ArrayBuffer | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'message', listener: (event: CfMessageEvent) => void): void;
  addEventListener(type: 'close', listener: (event: CfCloseEvent) => void): void;
  addEventListener(type: 'error', listener: (event: unknown) => void): void;
}

export interface CfWebSocketPair {
  readonly 0: CfWebSocket;
  readonly 1: CfWebSocket;
}

export type CfWebSocketPairFactory = () => CfWebSocketPair;

export interface CfResponseInit extends ResponseInit {
  webSocket?: CfWebSocket;
}

export interface CfDurableObjectStorage {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  list<T = unknown>(options?: { prefix?: string }): Promise<Map<string, T>>;
}

export interface CfDurableObjectState {
  readonly storage: CfDurableObjectStorage;
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

export interface CfDurableObjectStub {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface CfDurableObjectId {
  toString(): string;
  readonly name?: string;
}

export interface CfDurableObjectNamespace {
  idFromName(name: string): CfDurableObjectId;
  get(id: CfDurableObjectId): CfDurableObjectStub;
}

export interface CfExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export interface RelayEnv {
  readonly ENVIRONMENT?: string;
  readonly IDENTITY_ISSUER?: string;
  readonly IDENTITY_AUDIENCE?: string;
  readonly ALLOW_ANY_AUTHENTICATED?: string;
  readonly ALLOWED_SUBJECTS?: string;
  readonly ALLOWED_EMAILS?: string;
  readonly ALLOWED_EMAIL_DOMAINS?: string;
  readonly APNS_TEAM_ID?: string;
  readonly APNS_KEY_ID?: string;
  readonly APNS_PRIVATE_KEY_P8?: string;
  readonly APNS_TOPIC?: string;
  readonly APNS_SANDBOX?: string;
  readonly DEVICE_REGISTRY: CfDurableObjectNamespace;
  readonly PAIRING_INBOX: CfDurableObjectNamespace;
  readonly HOST_RELAY: CfDurableObjectNamespace;
}

export function createWebSocketPair(): CfWebSocketPair {
  const ctor = (globalThis as { WebSocketPair?: new () => CfWebSocketPair }).WebSocketPair;
  if (!ctor) {
    throw new Error('WebSocketPair is unavailable in this runtime; inject a pair factory for tests.');
  }
  return new ctor();
}

export function createWebSocketUpgradeResponse(clientSocket: CfWebSocket): Response {
  const init: CfResponseInit = {
    status: 101,
    webSocket: clientSocket,
  };
  return new Response(null, init);
}
