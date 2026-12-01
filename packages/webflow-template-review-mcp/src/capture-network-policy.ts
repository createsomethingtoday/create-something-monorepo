/**
 * One network policy for a capture of a published page.
 *
 * A published template is not trusted content: its own code decides which
 * addresses the capture browser asks for. This file says, for each request of
 * each frame, whether the browser may send it. It has no browser import, so
 * the reviewer tool, the job service and the CLI all use the same rules.
 *
 * The rules:
 * - A request goes to `https` on the default port only. `data:`, `blob:` and
 *   `about:` make no connection and pass.
 * - The host is a public DNS name. An address literal (IPv4 or IPv6, in any
 *   spelling) is refused, and so is a name that is for local use.
 * - The top document stays on the one allowed origin: scheme, host and port.
 * - After a connection, the address that answered is checked. An address for
 *   private, loopback, link-local or other special use fails the whole run,
 *   so no picture of it leaves the capture.
 *
 * What these rules cannot do alone: stop a connection to a public name that
 * resolves to a special-use address before it is made. The last rule sees it
 * only after the answer, and only in a browser that connects directly. The
 * hosted browser service sends everything through a proxy of its own and
 * reports that proxy's address for every answer, so there the last rule is
 * off (the report says so) and the service's own egress is the boundary. The
 * caller states which of the two browsers it has (`CaptureConnection`); the
 * policy does not work it out from an answer. A capture on a creator's
 * computer adds a filtering proxy that checks the address at the time of the
 * connection (CLI).
 */

export type NetworkVerdict = { allowed: true } | { allowed: false; reason: NetworkRefusal };

export type NetworkRefusal =
  | 'not-a-url'
  | 'scheme'
  | 'credentials'
  | 'port'
  | 'address-literal'
  | 'local-name'
  | 'other-origin'
  | 'special-use-address';

const ALLOWED: NetworkVerdict = { allowed: true };
const refuse = (reason: NetworkRefusal): NetworkVerdict => ({ allowed: false, reason });

/** Schemes that make no network connection. */
const LOCAL_SCHEMES = new Set(['data:', 'blob:', 'about:']);

/** Top-level names that are for local or private use, never for a public site. */
const LOCAL_SUFFIXES = ['localhost', 'local', 'localdomain', 'internal', 'intranet', 'lan', 'home', 'corp', 'private', 'home.arpa', 'test', 'invalid', 'example', 'onion'];

function parseIpv4(text: string): number[] | null {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const bytes: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    bytes.push(value);
  }
  return bytes;
}

/** The 8 groups of an IPv6 address, or null. Accepts `::` and a dotted IPv4 tail. */
function parseIpv6(text: string): number[] | null {
  let source = text.toLowerCase();
  const zone = source.indexOf('%');
  if (zone >= 0) source = source.slice(0, zone);
  if (!/^[0-9a-f:.]+$/.test(source) || !source.includes(':')) return null;
  let tail: number[] = [];
  const lastColon = source.lastIndexOf(':');
  const last = source.slice(lastColon + 1);
  if (last.includes('.')) {
    const v4 = parseIpv4(last);
    if (!v4) return null;
    tail = [(v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]];
    source = source.slice(0, lastColon + 1) + '0:0';
  }
  const halves = source.split('::');
  if (halves.length > 2) return null;
  const toGroups = (part: string): number[] | null => {
    if (part === '') return [];
    const groups: number[] = [];
    for (const piece of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(piece)) return null;
      groups.push(parseInt(piece, 16));
    }
    return groups;
  };
  const head = toGroups(halves[0]);
  const rest = halves.length === 2 ? toGroups(halves[1]) : [];
  if (!head || !rest) return null;
  let groups: number[];
  if (halves.length === 2) {
    const missing = 8 - head.length - rest.length;
    if (missing < 1) return null;
    groups = [...head, ...new Array<number>(missing).fill(0), ...rest];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;
  if (tail.length === 2) {
    groups[6] = tail[0];
    groups[7] = tail[1];
  }
  return groups;
}

function isSpecialUseIpv4(bytes: number[]): boolean {
  const [a, b, c] = bytes;
  if (a === 0 || a === 10 || a === 127) return true; // this network, private, loopback
  if (a === 100 && b >= 64 && b <= 127) return true; // shared address space
  if (a === 169 && b === 254) return true; // link-local
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // protocol assignments, documentation
  if (a === 192 && b === 88 && c === 99) return true; // relay anycast (retired)
  if (a === 192 && b === 168) return true; // private
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // documentation
  if (a === 203 && b === 0 && c === 113) return true; // documentation
  if (a >= 224) return true; // multicast, reserved, broadcast
  return false;
}

/**
 * True for an address that is not a public unicast address: private,
 * loopback, link-local, shared, documentation, multicast, reserved, and the
 * IPv6 forms that carry such an IPv4 address inside. Text that is not an
 * address also gives true: what cannot be read is not trusted.
 */
export function isSpecialUseAddress(address: string): boolean {
  const text = address.trim().replace(/^\[/, '').replace(/\]$/, '');
  const v4 = parseIpv4(text);
  if (v4) return isSpecialUseIpv4(v4);
  const v6 = parseIpv6(text);
  if (!v6) return true;
  const embedded = (high: number, low: number): number[] => [high >> 8, high & 0xff, low >> 8, low & 0xff];
  const leadingZeros = v6.slice(0, 5).every((group) => group === 0);
  if (leadingZeros && v6[5] === 0 && v6[6] === 0 && v6[7] <= 1) return true; // unspecified, loopback
  if (leadingZeros && (v6[5] === 0xffff || v6[5] === 0)) return isSpecialUseIpv4(embedded(v6[6], v6[7])); // IPv4-mapped, IPv4-compatible
  if (v6[0] === 0x64 && v6[1] === 0xff9b) return v6[2] !== 0 || isSpecialUseIpv4(embedded(v6[6], v6[7])); // NAT64 (well-known and local-use)
  if (v6[0] === 0x2002) return isSpecialUseIpv4(embedded(v6[1], v6[2])); // 6to4
  if (v6[0] === 0x2001 && v6[1] === 0) return true; // Teredo
  if (v6[0] === 0x2001 && v6[1] === 0xdb8) return true; // documentation
  if (v6[0] === 0x100 && v6[1] === 0 && v6[2] === 0 && v6[3] === 0) return true; // discard
  if ((v6[0] & 0xfe00) === 0xfc00) return true; // unique local
  if ((v6[0] & 0xffc0) === 0xfe80) return true; // link-local
  if ((v6[0] & 0xffc0) === 0xfec0) return true; // site-local (retired)
  if ((v6[0] & 0xff00) === 0xff00) return true; // multicast
  if ((v6[0] & 0xe000) !== 0x2000) return true; // outside global unicast (2000::/3)
  return false;
}

/** True when the host of a URL is an address literal. The URL parser already made every IPv4 spelling dotted. */
export function isAddressLiteral(hostname: string): boolean {
  const host = hostname.replace(/\.$/, '');
  return host.includes(':') || host.startsWith('[') || parseIpv4(host) !== null || /^[\d.]+$/.test(host);
}

function isLocalName(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.')) return true; // a single label is resolved by the local network
  return LOCAL_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

/** The policy for any request of any frame: an image, a script, a child frame, a fetch. */
export function checkCaptureRequest(rawUrl: string): NetworkVerdict {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return refuse('not-a-url');
  }
  if (LOCAL_SCHEMES.has(url.protocol)) return ALLOWED;
  if (url.protocol !== 'https:') return refuse('scheme');
  if (url.username || url.password) return refuse('credentials');
  if (url.port !== '') return refuse('port');
  if (isAddressLiteral(url.hostname)) return refuse('address-literal');
  if (isLocalName(url.hostname)) return refuse('local-name');
  return ALLOWED;
}

/** The one origin that the top document of a capture may show: https, the requested host, the default port. */
export function captureOrigin(requestedHostname: string): string {
  return `https://${requestedHostname.toLowerCase()}`;
}

/** The policy for a navigation of the top document: the request policy, and the full origin must be the allowed one. */
export function checkTopNavigation(allowedOrigin: string, rawUrl: string): NetworkVerdict {
  if (rawUrl === 'about:blank') return ALLOWED;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return refuse('not-a-url');
  }
  if (url.protocol !== 'https:') return refuse('scheme');
  const request = checkCaptureRequest(rawUrl);
  if (!request.allowed) return request;
  // URL.origin holds scheme, host and port, with the default port left out.
  return url.origin === allowedOrigin ? ALLOWED : refuse('other-origin');
}

/** The policy for the address that answered a request. No address (a cached or local answer) passes. */
export function checkRemoteAddress(address: string | null | undefined): NetworkVerdict {
  if (!address) return ALLOWED;
  return isSpecialUseAddress(address) ? refuse('special-use-address') : ALLOWED;
}

/**
 * Runs in every document before the page's own code. Request interception
 * does not see a socket, a peer connection or a worker that outlives the
 * page, so the page gets stand-ins that open no connection. The stand-ins do
 * not throw: a page that uses one of them runs on as if the other side never
 * answered. A capture does not need them.
 */
export const CAPTURE_PAGE_GUARD = `(function () {
  if (window.__captureGuard) return;
  try { Object.defineProperty(window, '__captureGuard', { value: true }); } catch (e) { return; }
  function quiet(target) {
    var methods = ['addEventListener', 'removeEventListener', 'send', 'close', 'postMessage', 'start', 'terminate', 'setLocalDescription', 'setRemoteDescription', 'addIceCandidate', 'addTrack', 'removeTrack', 'restartIce'];
    for (var i = 0; i < methods.length; i++) target[methods[i]] = function () {};
    target.dispatchEvent = function () { return true; };
    return target;
  }
  function never() { return new Promise(function () {}); }
  function Socket(url) { quiet(this); this.url = String(url || ''); this.readyState = 3; this.bufferedAmount = 0; this.extensions = ''; this.protocol = ''; this.binaryType = 'blob'; }
  Socket.CONNECTING = 0; Socket.OPEN = 1; Socket.CLOSING = 2; Socket.CLOSED = 3;
  function Peer() {
    quiet(this);
    this.connectionState = 'closed'; this.iceConnectionState = 'closed'; this.signalingState = 'closed'; this.iceGatheringState = 'complete';
    this.createOffer = never; this.createAnswer = never; this.getStats = never;
    this.createDataChannel = function () { return quiet({ readyState: 'closed' }); };
    this.getSenders = function () { return []; }; this.getReceivers = function () { return []; }; this.getTransceivers = function () { return []; };
    this.addTransceiver = function () { return quiet({}); };
  }
  function Transport() { quiet(this); this.ready = never(); this.closed = never(); }
  function Shared() { quiet(this); this.port = quiet({}); }
  function put(name, value) { try { Object.defineProperty(window, name, { value: value, configurable: false, writable: false }); } catch (e) {} }
  if (window.WebSocket) put('WebSocket', Socket);
  if (window.WebTransport) put('WebTransport', Transport);
  if (window.RTCPeerConnection) put('RTCPeerConnection', Peer);
  if (window.webkitRTCPeerConnection) put('webkitRTCPeerConnection', Peer);
  if (window.SharedWorker) put('SharedWorker', Shared);
  try {
    if (navigator.serviceWorker) {
      var workers = quiet({ controller: null, ready: never() });
      workers.register = never;
      workers.getRegistration = function () { return Promise.resolve(undefined); };
      workers.getRegistrations = function () { return Promise.resolve([]); };
      Object.defineProperty(Navigator.prototype, 'serviceWorker', { get: function () { return workers; }, configurable: false });
    }
  } catch (e) {}
})();`;

// ---------- the policy on a browser page ----------

/** The part of a Puppeteer request, response and page that the policy uses. */
export interface CapturePolicyRequest {
  isNavigationRequest(): boolean;
  frame(): unknown;
  url(): string;
  resourceType?(): string;
  abort(): Promise<void>;
  continue(): Promise<void>;
}

export interface CapturePolicyResponse {
  url(): string;
  remoteAddress?(): { ip?: string; port?: number } | null | undefined;
  /** True when the browser says that this answer came from its cache and not from the network. Read only for a local filtering proxy. */
  fromCache?(): boolean;
}

export interface CapturePolicyPage {
  setRequestInterception(enabled: boolean): Promise<void>;
  on(event: 'request', handler: (request: CapturePolicyRequest) => void): unknown;
  on(event: 'response', handler: (response: CapturePolicyResponse) => void): unknown;
  mainFrame(): unknown;
  evaluateOnNewDocument?(script: string): Promise<unknown>;
}

export interface RefusedCaptureRequest {
  /** The kind of request: document, image, script, xhr, ... */
  kind: string;
  reason: NetworkRefusal | 'request-budget';
  /** The host only. A full address of a refused request is not kept. */
  host: string;
  /** True for a navigation of the top document. */
  top: boolean;
}

export const CAPTURE_POLICY_LIMITS = {
  /** Requests of one page load. A page that asks for more gets no more answers. */
  maxRequests: 3000,
  /** Refused requests that are kept for the report. All are counted. */
  maxRefusedKept: 200,
} as const;

/**
 * `enforce` refuses. `report` checks and records the same way but lets every
 * request through: it is for a measurement of what the policy would refuse.
 * `off` is for the caller: it then does not call applyCapturePolicy at all.
 */
export type CapturePolicyMode = 'enforce' | 'report';

/**
 * How the caller's browser connects. The caller knows this; an answer of a page cannot prove it.
 * `direct`: the browser connects to each address itself and reports the address that answered, so
 * every answer is checked, the top document's too. This is the default.
 * `hosted-proxy`: the browser is the hosted browser service, which sends everything through a proxy
 * of its own and reports the proxy's address for every answer. The address check is off there.
 * Only code that launches the hosted browser passes this.
 * A local filtering proxy (`LocalFilterProxyConnection`): the caller started a proxy on this computer
 * for this run, sent the browser through it, and states its exact address and port. The browser then
 * reports that proxy for every answer. An answer passes only when its address and port are exactly
 * the stated ones; any other address is a violation, as on a direct connection. The check of the
 * destination is then the proxy's job, at the time of the connection. Only code that started such a
 * proxy passes this.
 */
export interface LocalFilterProxyConnection {
  kind: 'local-filter-proxy';
  /** The loopback address literal that the proxy listens on, as the browser reports it. */
  address: string;
  port: number;
}

export type CaptureConnection = 'direct' | 'hosted-proxy' | LocalFilterProxyConnection;

/** True for an answer that is known to have made no connection: a local scheme, or the browser's own word that it came from the cache. */
function madeNoConnection(response: CapturePolicyResponse): boolean {
  try {
    if (LOCAL_SCHEMES.has(new URL(response.url()).protocol)) return true;
  } catch {
    return false;
  }
  try {
    return response.fromCache?.() === true;
  } catch {
    return false;
  }
}

/** The stated proxy, checked. It must be one loopback address literal and one port; anything else is an error of the caller. */
function statedLocalProxy(connection: CaptureConnection): { address: string; port: number } | null {
  if (typeof connection === 'string') return null;
  const { kind, address, port } = (connection ?? {}) as Partial<LocalFilterProxyConnection>;
  // A real loopback address: four numbers of 0 to 255 with 127 first, or the IPv6 loopback address. Not only the look of one.
  const octets = typeof address === 'string' ? parseIpv4(address) : null;
  const loopback = (octets !== null && octets[0] === 127) || address === '::1';
  if (kind !== 'local-filter-proxy' || !loopback || !Number.isInteger(port) || (port as number) < 1 || (port as number) > 65535) {
    throw new Error('The capture connection is not valid: a local filtering proxy needs one loopback address and one port.');
  }
  return { address: address as string, port: port as number };
}

/** The mode from a setting. Only the exact words turn enforcement off; any other value, and no value, enforce. */
export function capturePolicyModeFrom(setting: unknown): CapturePolicyMode | 'off' {
  return setting === 'off' || setting === 'report' ? setting : 'enforce';
}

/** What the policy saw on one page. `reset` starts a new count before the next page load in the same tab. */
export interface CaptureNetworkReport {
  requests: number;
  refusedCount: number;
  refused: RefusedCaptureRequest[];
  /** Set when a navigation of the top document was refused. */
  topNavigationRefused: RefusedCaptureRequest | null;
  /** Set when an answer came from a special-use address. The capture must then give no result. */
  addressViolation: { host: string } | null;
  /**
   * Whether the address of an answer is checked in this browser. It comes from the caller's
   * `CaptureConnection`, never from an answer.
   * `checked`: the browser connects directly and reports the address that answered.
   * `behind-proxy`: the hosted browser service. It reports its own proxy's address for every answer,
   * so the address says nothing about the destination and the check is off.
   * `local-filter-proxy`: the caller's own proxy on this computer. Every answer must come from exactly
   * that proxy; the proxy checks the destination.
   */
  addressCheck: 'checked' | 'behind-proxy' | 'local-filter-proxy';
  reset(): void;
}

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * Puts the policy on a page: every request of every frame is checked before it
 * is sent, the top document must stay on `allowedOrigin()`, and the address of
 * every answer is checked (in a browser that connects directly). Call it once
 * for a page, before the first load. `allowedOrigin` is read at each
 * navigation, so one tab can load page after page; null means "no top
 * document may load".
 */
export async function applyCapturePolicy(
  page: CapturePolicyPage,
  allowedOrigin: () => string | null,
  mode: CapturePolicyMode = 'enforce',
  connection: CaptureConnection = 'direct',
): Promise<CaptureNetworkReport> {
  const localProxy = statedLocalProxy(connection);
  const addressCheck = connection === 'hosted-proxy' ? 'behind-proxy' : localProxy ? 'local-filter-proxy' : 'checked';
  const report: CaptureNetworkReport = {
    requests: 0,
    refusedCount: 0,
    refused: [],
    topNavigationRefused: null,
    addressViolation: null,
    addressCheck,
    reset() {
      report.requests = 0;
      report.refusedCount = 0;
      report.refused = [];
      report.topNavigationRefused = null;
      report.addressViolation = null;
    },
  };
  if (page.evaluateOnNewDocument && mode === 'enforce') await page.evaluateOnNewDocument(CAPTURE_PAGE_GUARD);
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = request.url();
    const top = request.isNavigationRequest() && request.frame() === page.mainFrame();
    report.requests += 1;
    let verdict: NetworkVerdict | { allowed: false; reason: 'request-budget' };
    if (top) {
      const origin = allowedOrigin();
      verdict = origin === null ? { allowed: false, reason: 'other-origin' } : checkTopNavigation(origin, url);
    } else if (report.requests > CAPTURE_POLICY_LIMITS.maxRequests) {
      verdict = { allowed: false, reason: 'request-budget' };
    } else {
      verdict = checkCaptureRequest(url);
    }
    if (verdict.allowed) {
      void request.continue().catch(() => undefined);
      return;
    }
    const refused: RefusedCaptureRequest = { kind: request.resourceType?.() ?? (request.isNavigationRequest() ? 'document' : 'other'), reason: verdict.reason, host: hostOf(url), top };
    report.refusedCount += 1;
    if (report.refused.length < CAPTURE_POLICY_LIMITS.maxRefusedKept) report.refused.push(refused);
    if (mode === 'report') {
      void request.continue().catch(() => undefined);
      return;
    }
    if (top && !report.topNavigationRefused) report.topNavigationRefused = refused;
    void request.abort().catch(() => undefined);
  });
  page.on('response', (response) => {
    let address: string | undefined;
    let port: number | undefined;
    let unreadable = false;
    try {
      const remote = response.remoteAddress?.();
      address = remote?.ip;
      port = remote?.port;
    } catch {
      address = undefined;
      unreadable = true;
    }
    // In a browser that connects directly, every answer is checked, the top document's too: a public
    // name can resolve to a special-use address. An answer never turns the check off.
    if (report.addressCheck === 'behind-proxy') return;
    // Through the caller's own proxy, the only address an answer may have is that proxy, port included.
    // An answer with no address passes only when it is known to have made no connection: its address has a
    // scheme that opens none, or the browser says that it came from its cache. An answer from the network
    // with no address, or with an address that cannot be read, is a violation: the check promises the exact peer.
    const fromStatedProxy = localProxy !== null && (address ? address.replace(/^\[|\]$/g, '') === localProxy.address && port === localProxy.port : !unreadable && madeNoConnection(response));
    if (localProxy ? fromStatedProxy : checkRemoteAddress(address).allowed) return;
    if (mode === 'report') {
      report.refusedCount += 1;
      if (report.refused.length < CAPTURE_POLICY_LIMITS.maxRefusedKept) report.refused.push({ kind: 'answer', reason: 'special-use-address', host: hostOf(response.url()), top: false });
      return;
    }
    if (!report.addressViolation) report.addressViolation = { host: hostOf(response.url()) };
  });
  return report;
}
