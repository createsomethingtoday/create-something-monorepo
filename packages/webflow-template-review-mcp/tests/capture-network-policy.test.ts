import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CAPTURE_PAGE_GUARD,
  CAPTURE_POLICY_LIMITS,
  applyCapturePolicy,
  capturePolicyModeFrom,
  captureOrigin,
  checkCaptureRequest,
  checkRemoteAddress,
  checkTopNavigation,
  isSpecialUseAddress,
  type CapturePolicyPage,
  type CapturePolicyRequest,
  type CapturePolicyResponse,
} from '../src/capture-network-policy.js';

const reasonOf = (verdict: ReturnType<typeof checkCaptureRequest>) => (verdict.allowed ? 'allowed' : verdict.reason);

test('a request goes to a public https name on the default port, or it is refused', () => {
  const cases: Array<[string, string]> = [
    ['https://cdn.prod.website-files.com/a/b.png', 'allowed'],
    ['https://fonts.googleapis.com/css2?family=Inter', 'allowed'],
    ['https://example-template.webflow.io:443/', 'allowed'],
    ['data:image/png;base64,AAAA', 'allowed'],
    ['blob:https://example-template.webflow.io/1b2c', 'allowed'],
    ['about:blank', 'allowed'],
    ['http://cdn.example.com/a.js', 'scheme'],
    ['ws://example.com/socket', 'scheme'],
    ['wss://example.com/socket', 'scheme'],
    ['ftp://example.com/a', 'scheme'],
    ['file:///etc/hosts', 'scheme'],
    ['chrome://settings', 'scheme'],
    ['javascript:void(0)', 'scheme'],
    ['https://user:secret@example.com/', 'credentials'],
    ['https://example.com:8443/', 'port'],
    ['https://example.com:80/', 'port'],
    ['https://192.0.2.10/', 'address-literal'],
    ['https://8.8.8.8/', 'address-literal'],
    ['https://2130706433/', 'address-literal'],
    ['https://0x7f.1/', 'address-literal'],
    ['https://017700000001/', 'address-literal'],
    ['https://[2001:db8::1]/', 'address-literal'],
    ['https://[::ffff:192.0.2.1]/', 'address-literal'],
    ['https://localhost/', 'local-name'],
    ['https://intranet/', 'local-name'],
    ['https://printer.local/', 'local-name'],
    ['https://app.localhost/', 'local-name'],
    ['https://service.internal/', 'local-name'],
    ['https://router.home.arpa/', 'local-name'],
    ['https://example.com./', 'allowed'],
    ['https://localhost./', 'local-name'],
    ['not a url', 'not-a-url'],
    ['', 'not-a-url'],
  ];
  for (const [url, expected] of cases) assert.equal(reasonOf(checkCaptureRequest(url)), expected, url);
});

test('the top document stays on the one allowed origin: scheme, host and port', () => {
  const origin = captureOrigin('Example-Template.webflow.io');
  assert.equal(origin, 'https://example-template.webflow.io');
  const cases: Array<[string, string]> = [
    ['https://example-template.webflow.io/', 'allowed'],
    ['https://example-template.webflow.io/about?x=1#top', 'allowed'],
    ['https://EXAMPLE-template.webflow.io:443/', 'allowed'],
    ['about:blank', 'allowed'],
    ['https://example-template.webflow.io:8443/', 'port'],
    ['http://example-template.webflow.io/', 'scheme'],
    ['https://deeper.example-template.webflow.io/', 'other-origin'],
    ['https://other-template.webflow.io/', 'other-origin'],
    ['https://example-template.webflow.io.example.com/', 'other-origin'],
    ['https://example.com/', 'other-origin'],
    ['data:text/html,hi', 'scheme'],
    ['blob:https://example-template.webflow.io/1b2c', 'scheme'],
  ];
  for (const [url, expected] of cases) assert.equal(reasonOf(checkTopNavigation(origin, url)), expected, url);
});

test('an address for private, loopback, link-local or other special use is told from a public one, for IPv4 and IPv6', () => {
  const special = [
    '0.0.0.0', '10.0.0.1', '10.255.255.255', '100.64.0.1', '100.127.255.254', '127.0.0.1', '127.255.255.254', '169.254.0.1', '169.254.169.254',
    '172.16.0.1', '172.31.255.255', '192.0.0.1', '192.0.2.1', '192.88.99.1', '192.168.0.1', '198.18.0.1', '198.19.255.255', '198.51.100.1',
    '203.0.113.1', '224.0.0.1', '239.255.255.255', '240.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:a00:1', '::10.0.0.1', '64:ff9b::a00:1', '64:ff9b:1::1', '2002:a00:1::1', '2002:7f00:1::',
    '2001::1', '2001:db8::1', '100::1', 'fc00::1', 'fd12:3456:789a::1', 'fe80::1', 'fe80::1%eth0', 'fec0::1', 'ff02::1', '[::1]', '4000::1',
    'not-an-address', '', '1.2.3', '1.2.3.4.5', '256.1.1.1', ':::', '1::2::3',
  ];
  const publicOnes = ['1.1.1.1', '8.8.8.8', '100.63.255.255', '100.128.0.1', '172.15.255.255', '172.32.0.1', '192.167.255.255', '198.17.255.255', '198.20.0.1', '223.255.255.254',
    '2606:4700:4700::1111', '2001:4860:4860::8888', '2a00:1450:4001:81b::200e', '::ffff:8.8.8.8', '64:ff9b::808:808', '2002:808:808::1', '[2606:4700::6810:84e5]'];
  for (const address of special) assert.equal(isSpecialUseAddress(address), true, `special: ${address}`);
  for (const address of publicOnes) assert.equal(isSpecialUseAddress(address), false, `public: ${address}`);
  assert.equal(checkRemoteAddress('10.0.0.1').allowed, false);
  assert.equal(checkRemoteAddress('1.1.1.1').allowed, true);
  // An answer with no address (from the browser's own cache) makes no connection.
  assert.equal(checkRemoteAddress(undefined).allowed, true);
  assert.equal(checkRemoteAddress('').allowed, true);
});

test('only the exact words turn enforcement off', () => {
  assert.equal(capturePolicyModeFrom(undefined), 'enforce');
  assert.equal(capturePolicyModeFrom(''), 'enforce');
  assert.equal(capturePolicyModeFrom('OFF'), 'enforce');
  assert.equal(capturePolicyModeFrom('false'), 'enforce');
  assert.equal(capturePolicyModeFrom('report'), 'report');
  assert.equal(capturePolicyModeFrom('off'), 'off');
});

// ---------- the policy on a page ----------

function fakePage() {
  const main = { name: 'main' };
  const child = { name: 'child' };
  let onRequest: ((request: CapturePolicyRequest) => void) | undefined;
  let onResponse: ((response: CapturePolicyResponse) => void) | undefined;
  const scripts: string[] = [];
  let intercepting = false;
  const page: CapturePolicyPage = {
    setRequestInterception: async (enabled) => {
      intercepting = enabled;
    },
    on: ((event: 'request' | 'response', handler: never) => {
      if (event === 'request') onRequest = handler;
      else onResponse = handler;
    }) as CapturePolicyPage['on'],
    mainFrame: () => main,
    evaluateOnNewDocument: async (script) => void scripts.push(script),
  };
  const send = (url: string, options: { navigation?: boolean; frame?: unknown; kind?: string } = {}) => {
    let outcome = 'pending';
    onRequest!({
      url: () => url,
      isNavigationRequest: () => options.navigation ?? false,
      frame: () => options.frame ?? main,
      resourceType: () => options.kind ?? (options.navigation ? 'document' : 'image'),
      abort: async () => void (outcome = 'aborted'),
      continue: async () => void (outcome = 'continued'),
    });
    return outcome;
  };
  const answer = (url: string, ip: string | undefined, port?: number, more: { fromCache?: boolean; unreadable?: boolean } = {}) =>
    onResponse!({
      url: () => url,
      remoteAddress: () => {
        if (more.unreadable) throw new Error('no peer data');
        return { ip, port };
      },
      ...(more.fromCache === undefined ? {} : { fromCache: () => more.fromCache as boolean }),
    });
  return { page, main, child, send, answer, scripts, intercepting: () => intercepting };
}

const ORIGIN = 'https://example-template.webflow.io';

test('every request of every frame is checked: an image, a script and a child frame get the same rules as the top document', async () => {
  const fake = fakePage();
  const report = await applyCapturePolicy(fake.page, () => ORIGIN);
  assert.equal(fake.intercepting(), true);
  assert.deepEqual(fake.scripts, [CAPTURE_PAGE_GUARD]);

  assert.equal(fake.send(`${ORIGIN}/`, { navigation: true }), 'continued');
  assert.equal(fake.send('https://cdn.prod.website-files.com/a.png'), 'continued');
  assert.equal(fake.send('https://www.youtube.com/embed/x', { navigation: true, frame: fake.child }), 'continued');
  // Requests that the earlier code let through without a check.
  assert.equal(fake.send('https://192.0.2.7/pixel.gif'), 'aborted');
  assert.equal(fake.send('http://assets.example.com/a.js', { kind: 'script' }), 'aborted');
  assert.equal(fake.send('https://assets.example.com:8443/a.js', { kind: 'script' }), 'aborted');
  assert.equal(fake.send('https://localhost/admin', { navigation: true, frame: fake.child }), 'aborted');
  assert.equal(fake.send('https://[fd00::1]/', { kind: 'fetch' }), 'aborted');
  assert.equal(report.topNavigationRefused, null);
  assert.equal(report.requests, 8);
  assert.equal(report.refusedCount, 5);
  assert.deepEqual(report.refused.map((refused) => `${refused.kind} ${refused.reason} ${refused.host}`), [
    'image address-literal 192.0.2.7',
    'script scheme assets.example.com',
    'script port assets.example.com',
    'document local-name localhost',
    'fetch address-literal [fd00::1]',
  ]);
  // A report holds hosts, never a path or a query.
  assert.ok(!JSON.stringify(report.refused).includes('pixel.gif'));
});

test('a navigation of the top document to another port, a deeper subdomain or another host is refused and recorded', async () => {
  for (const url of [`${ORIGIN}:8443/`, 'https://deeper.example-template.webflow.io/', 'https://other-template.webflow.io/', 'http://example-template.webflow.io/']) {
    const fake = fakePage();
    const report = await applyCapturePolicy(fake.page, () => ORIGIN);
    assert.equal(fake.send(url, { navigation: true }), 'aborted', url);
    assert.equal(report.topNavigationRefused?.top, true, url);
  }
  // No allowed origin: no top document loads (the page that only composes pictures).
  const closed = fakePage();
  await applyCapturePolicy(closed.page, () => null);
  assert.equal(closed.send(`${ORIGIN}/`, { navigation: true }), 'aborted');
  assert.equal(closed.send('data:image/png;base64,AAAA'), 'continued');
});

test('an answer from a special-use address is a violation; the origin can change between page loads in one tab', async () => {
  const fake = fakePage();
  let origin = ORIGIN;
  const report = await applyCapturePolicy(fake.page, () => origin);
  // A browser that connects directly: every answer is checked from the first one on.
  assert.equal(report.addressCheck, 'checked');
  fake.answer(`${ORIGIN}/`, '1.1.1.1');
  assert.equal(report.addressViolation, null);
  fake.answer('https://cdn.example.com/a.png', '203.0.113.9');
  assert.deepEqual(report.addressViolation, { host: 'cdn.example.com' });
  report.reset();
  assert.equal(report.addressViolation, null);
  assert.equal(report.addressCheck, 'checked');
  // An answer before the top document's answer is checked too.
  fake.answer('https://cdn.example.com/early.png', '203.0.113.9');
  assert.deepEqual(report.addressViolation, { host: 'cdn.example.com' });
  report.reset();
  fake.answer(`${ORIGIN}/`, '1.1.1.1');
  fake.answer('https://cdn.example.com/a.png', '1.1.1.1');
  fake.answer('https://cdn.example.com/b.png', undefined);
  assert.equal(report.addressViolation, null);
  origin = 'https://other-template.webflow.io';
  assert.equal(fake.send('https://other-template.webflow.io/', { navigation: true }), 'continued');
  assert.equal(fake.send(`${ORIGIN}/`, { navigation: true }), 'aborted');
});

test('in a browser that connects directly, a top document that answers from a special-use address is a violation and does not turn the check off', async () => {
  for (const address of ['10.0.0.5', '127.0.0.1', '[::1]', '169.254.169.254']) {
    const fake = fakePage();
    const report = await applyCapturePolicy(fake.page, () => ORIGIN);
    fake.answer(`${ORIGIN}/`, address);
    assert.deepEqual(report.addressViolation, { host: 'example-template.webflow.io' }, address);
    assert.equal(report.addressCheck, 'checked', address);
    // Report mode counts it and gives no violation.
    const counted = fakePage();
    const reportOnly = await applyCapturePolicy(counted.page, () => ORIGIN, 'report');
    counted.answer(`${ORIGIN}/`, address);
    assert.equal(reportOnly.refusedCount, 1, address);
    assert.equal(reportOnly.addressViolation, null, address);
  }
});

test('the hosted browser, which answers through its own proxy, gets no address check only when the caller says so, and the report says so', async () => {
  const fake = fakePage();
  const report = await applyCapturePolicy(fake.page, () => ORIGIN, 'enforce', 'hosted-proxy');
  assert.equal(report.addressCheck, 'behind-proxy');
  // Every answer, the top document's too, comes from the browser's own loopback proxy.
  fake.answer(`${ORIGIN}/`, '[::1]');
  fake.answer('https://cdn.example.com/a.png', '[::1]');
  fake.answer('https://cdn.example.com/b.png', '127.0.0.1');
  assert.equal(report.addressViolation, null);
  report.reset();
  assert.equal(report.addressCheck, 'behind-proxy');
  // The rules for the address as text still hold in that browser.
  assert.equal(fake.send('https://192.0.2.7/pixel.gif'), 'aborted');
  assert.equal(fake.send('https://localhost/', { navigation: true, frame: fake.child }), 'aborted');
});

test('a page that asks for more requests than the budget gets no more answers', async () => {
  const fake = fakePage();
  const report = await applyCapturePolicy(fake.page, () => ORIGIN);
  for (let index = 0; index < CAPTURE_POLICY_LIMITS.maxRequests; index += 1) fake.send(`https://cdn.example.com/${index}.png`);
  assert.equal(report.refusedCount, 0);
  assert.equal(fake.send('https://cdn.example.com/one-more.png'), 'aborted');
  assert.equal(report.refused[0].reason, 'request-budget');
  assert.ok(report.refused.length <= CAPTURE_POLICY_LIMITS.maxRefusedKept);
});

test('report mode records the same refusals and lets every request through, without the page stand-ins', async () => {
  const fake = fakePage();
  const report = await applyCapturePolicy(fake.page, () => ORIGIN, 'report');
  assert.deepEqual(fake.scripts, []);
  assert.equal(fake.send('https://192.0.2.7/pixel.gif'), 'continued');
  assert.equal(fake.send('https://other-template.webflow.io/', { navigation: true }), 'continued');
  fake.answer(`${ORIGIN}/`, '1.1.1.1');
  fake.answer('https://cdn.example.com/a.png', '10.0.0.1');
  assert.equal(report.refusedCount, 3);
  assert.equal(report.topNavigationRefused, null);
  assert.equal(report.addressViolation, null);
});

test('the page stand-ins open no connection and do not throw', () => {
  const made: string[] = [];
  const windowLike: Record<string, unknown> = {
    WebSocket: function () { made.push('real socket'); },
    RTCPeerConnection: function () { made.push('real peer'); },
    SharedWorker: function () { made.push('real shared worker'); },
  };
  const navigatorLike = Object.create({ serviceWorker: { register: () => void made.push('real registration') } });
  new Function('window', 'navigator', 'Navigator', CAPTURE_PAGE_GUARD)(windowLike, navigatorLike, { prototype: Object.getPrototypeOf(navigatorLike) });
  const Socket = windowLike.WebSocket as new (url: string) => { readyState: number; send(data: string): void; addEventListener(name: string, handler: () => void): void; close(): void };
  const socket = new Socket('wss://example.com/x');
  socket.addEventListener('open', () => made.push('opened'));
  socket.send('x');
  socket.close();
  assert.equal(socket.readyState, 3);
  const Peer = windowLike.RTCPeerConnection as new () => { createDataChannel(name: string): { readyState: string }; getSenders(): unknown[] };
  const peer = new Peer();
  assert.equal(peer.createDataChannel('x').readyState, 'closed');
  assert.deepEqual(peer.getSenders(), []);
  new (windowLike.SharedWorker as new (url: string) => { port: { postMessage(m: string): void } })('/w.js').port.postMessage('x');
  void (navigatorLike as { serviceWorker: { register(url: string): Promise<unknown> } }).serviceWorker.register('/sw.js');
  assert.deepEqual(made, []);
});

// ---------- a browser behind the caller's own filtering proxy on this computer ----------

const LOCAL_PROXY = { kind: 'local-filter-proxy', address: '127.0.0.1', port: 51234 } as const;

test('through the stated local filtering proxy, an answer from exactly that proxy passes, the top document too, and the report says which check ran', async () => {
  const fake = fakePage();
  const report = await applyCapturePolicy(fake.page, () => ORIGIN, 'enforce', LOCAL_PROXY);
  assert.equal(report.addressCheck, 'local-filter-proxy');
  fake.answer(`${ORIGIN}/`, '127.0.0.1', 51234);
  fake.answer('https://cdn.example.com/a.png', '127.0.0.1', 51234);
  // An answer with no address passes when it is known to have made no connection: a local scheme, or the browser's word that it came from the cache.
  fake.answer('data:image/png;base64,AAAA', undefined);
  fake.answer('blob:https://example-template.webflow.io/1', undefined);
  fake.answer('https://cdn.example.com/cached.png', undefined, undefined, { fromCache: true });
  assert.equal(report.addressViolation, null);
  report.reset();
  assert.equal(report.addressCheck, 'local-filter-proxy');
  // The rules for the address as text still hold in that browser.
  assert.equal(fake.send('https://192.0.2.7/pixel.gif'), 'aborted');
  assert.equal(fake.send('https://localhost/', { navigation: true, frame: fake.child }), 'aborted');
});

test('through the stated local filtering proxy, an answer from any other address or port is a violation', async () => {
  const cases: Array<[string, string, number | undefined]> = [
    ['another port of this computer', '127.0.0.1', 51235],
    ['the same address with no port', '127.0.0.1', undefined],
    ['another loopback address, the same port', '127.0.0.2', 51234],
    ['the IPv6 loopback address, the same port', '[::1]', 51234],
    ['a private address', '10.0.0.5', 443],
    ['a private address, the same port', '192.168.1.10', 51234],
    ['a link-local address', '169.254.169.254', 80],
    // A direct answer from a public address means that a connection did not go through the proxy.
    ['a public address', '1.1.1.1', 443],
  ];
  for (const [label, address, port] of cases) {
    const fake = fakePage();
    const report = await applyCapturePolicy(fake.page, () => ORIGIN, 'enforce', LOCAL_PROXY);
    fake.answer(`${ORIGIN}/`, '127.0.0.1', 51234);
    assert.equal(report.addressViolation, null, label);
    fake.answer('https://cdn.example.com/a.png', address, port);
    assert.deepEqual(report.addressViolation, { host: 'cdn.example.com' }, label);
    // Report mode counts it and gives no violation.
    const counted = fakePage();
    const reportOnly = await applyCapturePolicy(counted.page, () => ORIGIN, 'report', LOCAL_PROXY);
    counted.answer('https://cdn.example.com/a.png', address, port);
    assert.deepEqual([reportOnly.refusedCount, reportOnly.addressViolation], [1, null], label);
  }
});

test('a local filtering proxy must be stated as one loopback address and one port; anything else is an error and puts no policy on the page', async () => {
  const wrong: unknown[] = [
    // The look of a loopback address is not enough: each of the four numbers must be a number of an address.
    { kind: 'local-filter-proxy', address: '127.999.1.1', port: 51234 },
    { kind: 'local-filter-proxy', address: '127.0.0.256', port: 51234 },
    { kind: 'local-filter-proxy', address: '127.1', port: 51234 },
    { kind: 'local-filter-proxy', address: '127.0.0.1.', port: 51234 },
    { kind: 'local-filter-proxy', address: '10.0.0.5', port: 51234 },
    { kind: 'local-filter-proxy', address: 'localhost', port: 51234 },
    { kind: 'local-filter-proxy', address: '0.0.0.0', port: 51234 },
    { kind: 'local-filter-proxy', address: '127.0.0.1' },
    { kind: 'local-filter-proxy', address: '127.0.0.1', port: 0 },
    { kind: 'local-filter-proxy', address: '127.0.0.1', port: 70000 },
    { kind: 'local-filter-proxy', address: '127.0.0.1', port: '51234' },
    { kind: 'hosted-proxy', address: '127.0.0.1', port: 51234 },
    { address: '127.0.0.1', port: 51234 },
    null,
  ];
  for (const connection of wrong) {
    const fake = fakePage();
    await assert.rejects(applyCapturePolicy(fake.page, () => ORIGIN, 'enforce', connection as never), /not valid/, JSON.stringify(connection));
    assert.equal(fake.intercepting(), false);
  }
});

test('a direct connection and a hosted connection are as before: the port of an answer changes nothing for them', async () => {
  // Direct (the default, and any word that is not "hosted-proxy"): a loopback answer is a violation, also from the port of a proxy.
  for (const connection of [undefined, 'direct', 'local-filter-proxy'] as const) {
    const fake = fakePage();
    const report = await applyCapturePolicy(fake.page, () => ORIGIN, 'enforce', connection as never);
    assert.equal(report.addressCheck, 'checked', String(connection));
    fake.answer(`${ORIGIN}/`, '1.1.1.1', 443);
    assert.equal(report.addressViolation, null, String(connection));
    fake.answer('https://cdn.example.com/a.png', '127.0.0.1', 51234);
    assert.deepEqual(report.addressViolation, { host: 'cdn.example.com' }, String(connection));
  }
  // Hosted: no address check, with or without a port.
  const hosted = fakePage();
  const report = await applyCapturePolicy(hosted.page, () => ORIGIN, 'enforce', 'hosted-proxy');
  hosted.answer(`${ORIGIN}/`, '[::1]', 9999);
  hosted.answer('https://cdn.example.com/a.png', '10.0.0.5', 443);
  assert.deepEqual([report.addressCheck, report.addressViolation], ['behind-proxy', null]);
});

test('through the stated local filtering proxy, an answer from the network with no peer address is a violation: only a local scheme or a cached answer passes without one', async () => {
  const cases: Array<[string, string, { fromCache?: boolean; unreadable?: boolean }]> = [
    ['a network answer with no address and no word about the cache', 'https://cdn.example.com/a.png', {}],
    ['a network answer that the browser says is not from the cache', 'https://cdn.example.com/a.png', { fromCache: false }],
    ['an answer whose peer data cannot be read', 'https://cdn.example.com/a.png', { unreadable: true }],
    ['an answer whose peer data cannot be read, although it is said to be cached', 'https://cdn.example.com/a.png', { unreadable: true, fromCache: true }],
    ['an address that is not one', 'not a url', {}],
  ];
  for (const [label, url, more] of cases) {
    const fake = fakePage();
    const report = await applyCapturePolicy(fake.page, () => ORIGIN, 'enforce', LOCAL_PROXY);
    fake.answer(`${ORIGIN}/`, '127.0.0.1', 51234);
    assert.equal(report.addressViolation, null, label);
    fake.answer(url, undefined, undefined, more);
    assert.notEqual(report.addressViolation, null, label);
  }
  // The top document too: it must come from the proxy, or from the cache.
  const top = fakePage();
  const report = await applyCapturePolicy(top.page, () => ORIGIN, 'enforce', LOCAL_PROXY);
  top.answer(`${ORIGIN}/`, undefined);
  assert.deepEqual(report.addressViolation, { host: 'example-template.webflow.io' });
  // A direct and a hosted connection are as before: an answer with no address is no violation there.
  for (const connection of ['direct', 'hosted-proxy'] as const) {
    const fake = fakePage();
    const same = await applyCapturePolicy(fake.page, () => ORIGIN, 'enforce', connection);
    fake.answer('https://cdn.example.com/a.png', undefined);
    fake.answer('https://cdn.example.com/b.png', undefined, undefined, { unreadable: true });
    assert.equal(same.addressViolation, null, connection);
  }
});
