import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createAgencyPrivacyBridge, type CsPrivacyState } from '../src/lib/analytics/agency-bridge.ts';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(key: string) { return this.map.has(key) ? this.map.get(key)! : null; }
  key(index: number) { return [...this.map.keys()][index] ?? null; }
  removeItem(key: string) { this.map.delete(key); }
  setItem(key: string, value: string) { this.map.set(key, String(value)); }
}

type Listener = (event: unknown) => void;

function createEnv(opts: {
  href?: string;
  referrer?: string;
  doNotTrack?: string;
  globalPrivacyControl?: boolean;
  visibilityState?: 'visible' | 'hidden';
  local?: Storage;
  session?: Storage;
  now?: () => number;
} = {}) {
  const winListeners = new Map<string, Set<Listener>>();
  const docListeners = new Map<string, Set<Listener>>();
  const dispatched: Array<{ type: string; detail: unknown }> = [];
  const beacons: Array<{ url: string; payload: string }> = [];
  const localStorage = opts.local ?? new MemoryStorage();
  const sessionStorage = opts.session ?? new MemoryStorage();
  const location = new URL(opts.href ?? 'https://createsomething.agency/');

  const add = (map: Map<string, Set<Listener>>, type: string, fn: Listener) => {
    const set = map.get(type) ?? new Set();
    set.add(fn);
    map.set(type, set);
  };
  const remove = (map: Map<string, Set<Listener>>, type: string, fn: Listener) => {
    map.get(type)?.delete(fn);
  };
  const fire = (map: Map<string, Set<Listener>>, type: string, event: unknown) => {
    for (const fn of [...(map.get(type) ?? [])]) fn(event);
  };

  const windowObj = {
    location,
    localStorage,
    sessionStorage,
    doNotTrack: opts.doNotTrack,
    addEventListener: (type: string, fn: Listener) => add(winListeners, type, fn),
    removeEventListener: (type: string, fn: Listener) => remove(winListeners, type, fn),
    dispatchEvent: (ev: { type: string; detail?: unknown }) => {
      dispatched.push({ type: ev.type, detail: ev.detail });
      return true;
    }
  };
  const documentObj = {
    title: 'CREATE SOMETHING Agency',
    referrer: opts.referrer ?? '',
    visibilityState: opts.visibilityState ?? 'visible',
    addEventListener: (type: string, fn: Listener) => add(docListeners, type, fn),
    removeEventListener: (type: string, fn: Listener) => remove(docListeners, type, fn)
  };
  const navigatorObj = {
    doNotTrack: opts.doNotTrack,
    globalPrivacyControl: opts.globalPrivacyControl,
    sendBeacon: (url: string, data: Blob | string) => {
      if (typeof data === 'string') {
        beacons.push({ url, payload: data });
      } else {
        void data.text().then((payload) => beacons.push({ url, payload }));
      }
      return true;
    }
  };

  return {
    window: windowObj,
    document: documentObj,
    navigator: navigatorObj,
    localStorage,
    sessionStorage,
    dispatched,
    beacons,
    fireWin: (type: string, event: unknown = {}) => fire(winListeners, type, event),
    fireDoc: (type: string, event: unknown = {}) => fire(docListeners, type, event)
  };
}

function makeClickTarget(attrs: Record<string, string>, inMain = true) {
  const el = {
    getAttribute: (k: string) => attrs[k] ?? null,
    textContent: attrs.text ?? 'Book',
    closest: (sel: string) => {
      if (sel.includes('a') || sel.includes('button')) return el;
      if (sel.includes('main') && inMain) return {};
      return null;
    }
  };
  return { target: el };
}

test('US fresh tab starts loading, buffers booking CTA click, creates sessionStorage, and flushes page_view + click', async () => {
  let resolveConsent!: (r: Response) => void;
  const eventBatches: Array<{ events: Array<Record<string, unknown>> }> = [];
  const env = createEnv({ href: 'https://createsomething.agency/?utm_source=test', referrer: 'https://www.google.com/' });

  const bridge = createAgencyPrivacyBridge({
    ...env,
    fetch: async (url, init) => {
      if (url === '/api/marketing/consent') {
        return new Promise<Response>((resolve) => { resolveConsent = resolve; });
      }
      if (url === '/api/analytics/events') {
        eventBatches.push(JSON.parse(init?.body as string));
        return Response.json({ success: true });
      }
      throw new Error(`Unexpected url: ${String(url)}`);
    }
  });

  try {
    assert.equal(bridge.getState().status, 'loading');
    assert.equal(bridge.getState().analyticsAllowed, false);
    assert.equal(env.sessionStorage.getItem('cs_analytics_session'), null);

    // Click during loading window is buffered in memory (no storage yet).
    env.fireDoc('click', makeClickTarget({
      href: '/book?source=technical-review&intent=technical-review&lane=workflow_infrastructure&secret=drop-me'
    }));
    assert.equal(env.sessionStorage.getItem('cs_analytics_session'), null);

    resolveConsent(Response.json({
      marketing: false, available: true, blocked: false, analyticsOptInRequired: false
    }));
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(bridge.getState().status, 'ready');
    assert.equal(bridge.getState().analyticsAllowed, true);
    assert.equal(bridge.getState().needsChoice, false);
    const storedSession = JSON.parse(env.sessionStorage.getItem('cs_analytics_session')!);
    assert.match(storedSession.id, /^s_/);

    // Flush via visibilitychange hidden
    env.document.visibilityState = 'hidden';
    env.fireDoc('visibilitychange');
    await new Promise((r) => setTimeout(r, 10));

    const sent = env.beacons.length
      ? JSON.parse(env.beacons[0].payload).events
      : eventBatches.flatMap((b) => b.events);
    assert.deepEqual(sent.map((e: { action: string }) => e.action), ['page_view', 'booking_cta_click']);
    assert.equal(sent[0].url, 'https://createsomething.agency/');
    assert.equal(sent[1].category, 'conversion');
    assert.equal(sent[1].target, 'https://createsomething.agency/book');
    assert.deepEqual(sent[1].metadata, {
      source: 'technical-review',
      intent: 'technical-review',
      lane: 'workflow_infrastructure'
    });
    assert.doesNotMatch(JSON.stringify(sent), /drop-me/);
    assert.equal(sent[0].sessionId, storedSession.id);
    assert.equal(sent[1].sessionId, storedSession.id);
  } finally {
    bridge.destroy();
  }
});

test('US page 2 with existing cs_analytics_session rechecks account restrictions and reuses sessionId when allowed', async () => {
  const session = new MemoryStorage();
  const now = 1_790_000_000_000;
  session.setItem('cs_analytics_session', JSON.stringify({
    id: 's_existing_abc',
    startedAt: now - 5000,
    lastActivityAt: now - 1000
  }));
  let consentCalls = 0;
  const env = createEnv({ href: 'https://createsomething.agency/dispatch', session, now: () => now });
  const bridge = createAgencyPrivacyBridge({
    ...env,
    now: () => now,
    fetch: async (url) => {
      if (url === '/api/marketing/consent') {
        consentCalls++;
        return Response.json({
          marketing: false, available: true, blocked: false, analyticsOptInRequired: false
        });
      }
      return Response.json({ success: true });
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(consentCalls, 1);
    assert.equal(bridge.getState().status, 'ready');
    assert.equal(bridge.getState().analyticsAllowed, true);
    assert.equal(bridge.getState().optInRequired, false);

    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));
    const events = JSON.parse(env.beacons[0].payload).events;
    assert.deepEqual(events.map((e: { action: string }) => e.action), ['page_view', 'session_end']);
    assert.equal(events[0].sessionId, 's_existing_abc');
    assert.equal(events[1].value, 4);
  } finally {
    bridge.destroy();
  }
});

test('resumed tab session is cleared and emits nothing when server reports account opt-out (blocked: true)', async () => {
  const session = new MemoryStorage();
  const now = 1_790_000_000_000;
  session.setItem('cs_analytics_session', JSON.stringify({
    id: 's_existing_opted_out',
    startedAt: now - 5000,
    lastActivityAt: now - 1000
  }));
  const env = createEnv({ href: 'https://createsomething.agency/dispatch', session, now: () => now });
  const bridge = createAgencyPrivacyBridge({
    ...env,
    now: () => now,
    fetch: async (url) => {
      if (url === '/api/marketing/consent') {
        return Response.json({
          marketing: false, available: true, blocked: true, analyticsOptInRequired: false
        });
      }
      throw new Error(`Must not emit events: ${String(url)}`);
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(bridge.getState().browserBlocked, true);
    assert.equal(bridge.getState().analyticsAllowed, false);
    assert.equal(session.getItem('cs_analytics_session'), null);
    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(env.beacons.length, 0);
  } finally {
    bridge.destroy();
  }
});

test('preserves allowlisted ?traffic_class= in metadata while stripping URL queries', async () => {
  const env = createEnv({
    href: 'https://createsomething.agency/services?traffic_class=internal&secret=do-not-leak'
  });
  const bridge = createAgencyPrivacyBridge({
    ...env,
    fetch: async (url) => {
      if (url === '/api/marketing/consent') {
        return Response.json({
          marketing: false, available: true, blocked: false, analyticsOptInRequired: false
        });
      }
      return Response.json({ success: true });
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 10));
    env.fireDoc('click', makeClickTarget({ href: '/book?ref=secret' }));
    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));
    const events = JSON.parse(env.beacons[0].payload).events;
    assert.deepEqual(events.map((e: { action: string }) => e.action), ['page_view', 'booking_cta_click', 'session_end']);
    for (const ev of events) {
      assert.equal(ev.url, 'https://createsomething.agency/services');
      assert.equal(ev.metadata?.trafficClass, 'internal');
      assert.doesNotMatch(JSON.stringify(ev), /do-not-leak|ref=secret/);
    }
  } finally {
    bridge.destroy();
  }
});

test('EEA/UK/CH or failed consent read fails closed without writing sessionStorage or sending buffered clicks', async () => {
  // 1. EEA opt-in required: fails closed until user opts in.
  {
    const posted: string[] = [];
    const env = createEnv();
    const bridge = createAgencyPrivacyBridge({
      ...env,
      fetch: async (url) => {
        if (url === '/api/marketing/consent') {
          return Response.json({ marketing: false, available: true, blocked: false, analyticsOptInRequired: true });
        }
        posted.push(String(url));
        return Response.json({ success: true });
      }
    });
    try {
      env.fireDoc('click', makeClickTarget({ href: 'https://schedule.createsomething.agency/micah' }));
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(bridge.getState().status, 'ready');
      assert.equal(bridge.getState().analyticsAllowed, false);
      assert.equal(bridge.getState().needsChoice, true);
      assert.equal(env.sessionStorage.getItem('cs_analytics_session'), null);
      assert.deepEqual(posted, []);

      // Opting in now enables analytics and fires page_view once (without replaying dropped pre-consent click).
      await bridge.setAnalytics(true);
      assert.equal(bridge.getState().analyticsAllowed, true);
      env.fireWin('pagehide');
      await new Promise((r) => setTimeout(r, 10));
      const events = JSON.parse(env.beacons[0].payload).events;
      assert.deepEqual(events.map((e: { action: string }) => e.action), ['page_view', 'session_end']);
    } finally {
      bridge.destroy();
    }
  }

  // 2. 503 consent read stays fail-closed even with local analytics:true until a 200 confirms not blocked.
  {
    let recovered = false;
    const local = new MemoryStorage();
    local.setItem('cs_consent', JSON.stringify({ analytics: true, timestamp: new Date().toISOString() }));
    const env = createEnv({ local });
    const bridge = createAgencyPrivacyBridge({
      ...env,
      fetch: async (url) => {
        if (url === '/api/marketing/consent') {
          return recovered
            ? Response.json({ marketing: false, available: true, blocked: false, analyticsOptInRequired: true })
            : new Response(null, { status: 503 });
        }
        return Response.json({ success: true });
      }
    });
    try {
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(bridge.getState().status, 'ready');
      assert.equal(bridge.getState().analyticsAllowed, false);
      assert.equal(env.sessionStorage.getItem('cs_analytics_session'), null);

      // Still 503: explicit setAnalytics(true) remains fail-closed.
      await bridge.setAnalytics(true);
      assert.equal(bridge.getState().analyticsAllowed, false);

      // Once consent endpoint recovers with blocked:false, retry activates cleanly.
      recovered = true;
      await bridge.setAnalytics(true);
      assert.equal(bridge.getState().analyticsAllowed, true);
      env.fireWin('pagehide');
      await new Promise((r) => setTimeout(r, 10));
      const events = JSON.parse(env.beacons[0].payload).events;
      assert.deepEqual(events.map((e: { action: string }) => e.action), ['page_view', 'session_end']);
    } finally {
      bridge.destroy();
    }
  }
});

test('DNT and GPC block all fetches, clear sessionStorage, and override setAnalytics(true)', async () => {
  for (const flags of [{ doNotTrack: '1' }, { globalPrivacyControl: true }]) {
    const session = new MemoryStorage();
    session.setItem('cs_analytics_session', JSON.stringify({ id: 's_old', startedAt: 1, lastActivityAt: Date.now() }));
    let fetches = 0;
    const env = createEnv({ ...flags, session });
    const bridge = createAgencyPrivacyBridge({
      ...env,
      fetch: async () => { fetches++; return Response.json({}); }
    });
    try {
      assert.equal(bridge.getState().browserBlocked, true);
      assert.equal(bridge.getState().analyticsAllowed, false);
      assert.equal(session.getItem('cs_analytics_session'), null);
      await bridge.setAnalytics(true);
      assert.equal(bridge.getState().analyticsAllowed, false);
      assert.equal(fetches, 0);
    } finally {
      bridge.destroy();
    }
  }
});

test('necessaryOnly wins over an in-flight GET consent read and revokes Meta marketing', async () => {
  let resolveGet!: (r: Response) => void;
  const methods: string[] = [];
  const env = createEnv();
  const bridge = createAgencyPrivacyBridge({
    ...env,
    fetch: async (url, init) => {
      if (url === '/api/marketing/consent') {
        const method = init?.method ?? 'GET';
        methods.push(method);
        if (method === 'GET') {
          return new Promise<Response>((resolve) => { resolveGet = resolve; });
        }
        return Response.json({
          marketing: false, available: true, blocked: false, analyticsOptInRequired: false
        });
      }
      throw new Error(`Must not emit events: ${String(url)}`);
    }
  });

  try {
    const stateAfter = await bridge.necessaryOnly();
    assert.equal(stateAfter.analyticsAllowed, false);
    assert.equal(stateAfter.storedChoice, false);
    assert.equal(stateAfter.marketingActive, false);

    // Late GET resolves claiming US + marketing:true — must be ignored.
    resolveGet(Response.json({
      marketing: true, available: true, blocked: false, analyticsOptInRequired: false
    }));
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(bridge.getState().analyticsAllowed, false);
    assert.equal(bridge.getState().marketingActive, false);
    assert.deepEqual(methods, ['GET', 'POST']);
  } finally {
    bridge.destroy();
  }
});

test('necessaryOnly saves analytics opt-out locally even when Meta withdrawal fails', async () => {
  const env = createEnv();
  const bridge = createAgencyPrivacyBridge({
    ...env,
    fetch: async (_url, init) => {
      if (init?.method === 'POST') return new Response(null, { status: 503 });
      return Response.json({ marketing: true, available: true, blocked: false, analyticsOptInRequired: false });
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(bridge.getState().analyticsAllowed, true);
    assert.ok(env.sessionStorage.getItem('cs_analytics_session'));

    await assert.rejects(bridge.necessaryOnly(), /could not confirm the Meta marketing withdrawal/i);
    assert.equal(bridge.getState().analyticsAllowed, false);
    assert.equal(env.sessionStorage.getItem('cs_analytics_session'), null);
    assert.equal(JSON.parse(env.localStorage.getItem('cs_consent')!).analytics, false);
  } finally {
    bridge.destroy();
  }
});

test('cross-tab storage opt-out drops queued events and clears sessionStorage; hidden-tab opt-in waits for visibility', async () => {
  const env = createEnv({ visibilityState: 'hidden' });
  const states: CsPrivacyState[] = [];
  let now = 1_790_000_000_000;
  let consentGets = 0;

  const bridge = createAgencyPrivacyBridge({
    ...env,
    now: () => now,
    fetch: async (url) => {
      if (url === '/api/marketing/consent') {
        consentGets++;
        return Response.json({
          marketing: consentGets > 1,
          available: true,
          blocked: false,
          analyticsOptInRequired: true
        });
      }
      return Response.json({ success: true });
    }
  });

  try {
    bridge.subscribe((s) => states.push(s));
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(bridge.getState().analyticsAllowed, false);

    // Another tab writes opt-in while this tab is hidden: no phantom page_view yet.
    env.localStorage.setItem('cs_consent', JSON.stringify({ analytics: true, timestamp: new Date(now).toISOString() }));
    env.fireWin('storage', { storageArea: env.localStorage, key: 'cs_consent' });
    assert.equal(bridge.getState().analyticsAllowed, true);
    assert.equal(env.sessionStorage.getItem('cs_analytics_session'), null);

    // Tab becomes visible after >1s hidden: fires page_view once and refreshes Meta status.
    env.fireDoc('visibilitychange'); // still hidden -> sets hiddenAt
    now += 2000;
    env.document.visibilityState = 'visible';
    env.fireDoc('visibilitychange');
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(env.sessionStorage.getItem('cs_analytics_session'));
    assert.equal(bridge.getState().marketingActive, true);

    // Another tab opts out: drops queued page_view without flushing and removes sessionStorage.
    env.localStorage.setItem('cs_consent', JSON.stringify({ analytics: false, timestamp: new Date(now).toISOString() }));
    env.fireWin('storage', { storageArea: env.localStorage, key: 'cs_consent' });
    assert.equal(bridge.getState().analyticsAllowed, false);
    assert.equal(env.sessionStorage.getItem('cs_analytics_session'), null);
    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(env.beacons.length, 0);
  } finally {
    bridge.destroy();
  }
});

test('suppresses page_view on private routes even when analyticsAllowed is true', async () => {
  const local = new MemoryStorage();
  local.setItem('cs_consent', JSON.stringify({ analytics: true, timestamp: new Date().toISOString() }));
  const env = createEnv({ href: 'https://createsomething.agency/login', local });
  const bridge = createAgencyPrivacyBridge({
    ...env,
    fetch: async () => Response.json({ marketing: false, available: true, blocked: false, analyticsOptInRequired: false })
  });
  try {
    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(env.beacons.length, 0);
  } finally {
    bridge.destroy();
  }
});

test('cross-tab consent opt-in during initial loading waits for account check before activating and records clicks once ready', async () => {
  let resolveInitialGet!: (r: Response) => void;
  let getCount = 0;
  const env = createEnv({ href: 'https://createsomething.agency/services' });
  const bridge = createAgencyPrivacyBridge({
    ...env,
    fetch: async (url) => {
      if (url === '/api/marketing/consent') {
        getCount++;
        return new Promise<Response>((resolve) => { resolveInitialGet = resolve; });
      }
      return Response.json({ success: true });
    }
  });
  try {
    assert.equal(bridge.getState().status, 'loading');
    assert.equal(getCount, 1);

    // Booking click buffered BEFORE cross-tab opt-in arrives while initial GET is still pending.
    env.fireDoc('click', makeClickTarget({ href: '/book' }));

    // Another tab writes explicit opt-in while initial GET is still pending:
    // stays loading until server confirms account is not blocked, without dropping buffered click.
    env.localStorage.setItem('cs_consent', JSON.stringify({ analytics: true, timestamp: new Date().toISOString() }));
    env.fireWin('storage', { storageArea: env.localStorage, key: 'cs_consent' });
    assert.equal(bridge.getState().status, 'loading');
    assert.equal(bridge.getState().storedChoice, true);
    assert.equal(bridge.getState().analyticsAllowed, false);

    resolveInitialGet(Response.json({ marketing: false, available: true, blocked: false, analyticsOptInRequired: true }));
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(bridge.getState().status, 'ready');
    assert.equal(bridge.getState().analyticsAllowed, true);

    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));
    const events = JSON.parse(env.beacons[0].payload).events;
    assert.deepEqual(events.map((e: { action: string }) => e.action), ['page_view', 'booking_cta_click', 'session_end']);
  } finally {
    bridge.destroy();
  }
});

test('cross-tab opt-in and setAnalytics(true) during initial loading are blocked when server reports account opt-out', async () => {
  for (const trigger of ['storage', 'setAnalytics'] as const) {
    let resolveInitialGet!: (r: Response) => void;
    const env = createEnv({ href: 'https://createsomething.agency/services' });
    const bridge = createAgencyPrivacyBridge({
      ...env,
      fetch: async (url) => {
        if (url === '/api/marketing/consent') {
          return new Promise<Response>((resolve) => { resolveInitialGet = resolve; });
        }
        throw new Error(`Must not emit events: ${String(url)}`);
      }
    });
    try {
      let pendingCall: Promise<CsPrivacyState> | undefined;
      if (trigger === 'storage') {
        env.localStorage.setItem('cs_consent', JSON.stringify({ analytics: true, timestamp: new Date().toISOString() }));
        env.fireWin('storage', { storageArea: env.localStorage, key: 'cs_consent' });
      } else {
        pendingCall = bridge.setAnalytics(true);
      }
      assert.equal(bridge.getState().analyticsAllowed, false);
      assert.equal(env.sessionStorage.getItem('cs_analytics_session'), null);

      resolveInitialGet(Response.json({ marketing: false, available: true, blocked: true, analyticsOptInRequired: false }));
      if (pendingCall) await pendingCall;
      await new Promise((r) => setTimeout(r, 10));

      assert.equal(bridge.getState().status, 'ready');
      assert.equal(bridge.getState().browserBlocked, true);
      assert.equal(bridge.getState().analyticsAllowed, false);
      assert.equal(env.sessionStorage.getItem('cs_analytics_session'), null);
      env.fireWin('pagehide');
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(env.beacons.length, 0);
    } finally {
      bridge.destroy();
    }
  }
});

test('cross-tab storage clear during initial loading restarts jurisdiction check', async () => {
  let consentCalls = 0;
  let resolveSecond!: (r: Response) => void;
  const env = createEnv();
  const bridge = createAgencyPrivacyBridge({
    ...env,
    fetch: async (url) => {
      if (url === '/api/marketing/consent') {
        consentCalls++;
        if (consentCalls === 1) return new Promise<Response>(() => {});
        return new Promise<Response>((resolve) => { resolveSecond = resolve; });
      }
      return Response.json({ success: true });
    }
  });
  try {
    assert.equal(bridge.getState().status, 'loading');
    env.fireWin('storage', { storageArea: env.localStorage, key: null });
    assert.equal(consentCalls, 2);
    resolveSecond(Response.json({ marketing: false, available: true, blocked: false, analyticsOptInRequired: false }));
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(bridge.getState().status, 'ready');
    assert.equal(bridge.getState().analyticsAllowed, true);
  } finally {
    bridge.destroy();
  }
});

test('default-on page opened in a background tab defers session creation and page_view until visible', async () => {
  const env = createEnv({ visibilityState: 'hidden' });
  const bridge = createAgencyPrivacyBridge({
    ...env,
    fetch: async (url) => {
      if (url === '/api/marketing/consent') {
        return Response.json({ marketing: false, available: true, blocked: false, analyticsOptInRequired: false });
      }
      return Response.json({ success: true });
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(bridge.getState().status, 'ready');
    assert.equal(bridge.getState().analyticsAllowed, true);
    assert.equal(env.sessionStorage.getItem('cs_analytics_session'), null);

    // Navigating away without ever viewing the tab emits nothing.
    env.document.visibilityState = 'visible';
    env.fireDoc('visibilitychange');
    assert.ok(env.sessionStorage.getItem('cs_analytics_session'));
    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));
    const events = JSON.parse(env.beacons[0].payload).events;
    assert.deepEqual(events.map((e: { action: string }) => e.action), ['page_view', 'session_end']);
  } finally {
    bridge.destroy();
  }
});

test('honors server-side account opt-out (blocked: true) even outside opt-in regions', async () => {
  const posted: string[] = [];
  const env = createEnv({ href: 'https://createsomething.agency/' });
  const bridge = createAgencyPrivacyBridge({
    ...env,
    fetch: async (url) => {
      if (url === '/api/marketing/consent') {
        return Response.json({
          marketing: false, available: true, blocked: true, analyticsOptInRequired: false
        });
      }
      posted.push(String(url));
      return Response.json({ success: true });
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(bridge.getState().status, 'ready');
    assert.equal(bridge.getState().browserBlocked, true);
    assert.equal(bridge.getState().analyticsAllowed, false);
    assert.equal(bridge.getState().needsChoice, false);
    assert.equal(env.sessionStorage.getItem('cs_analytics_session'), null);
    await bridge.setAnalytics(true);
    assert.equal(bridge.getState().analyticsAllowed, false);
    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(posted, []);
    assert.equal(env.beacons.length, 0);
  } finally {
    bridge.destroy();
  }
});

test('opting out then opting back in resets pageViewSent so the replacement session records page_view before session_end', async () => {
  const env = createEnv({ href: 'https://createsomething.agency/services' });
  const bridge = createAgencyPrivacyBridge({
    ...env,
    fetch: async (url) => {
      if (url === '/api/marketing/consent') {
        return Response.json({
          marketing: false, available: true, blocked: false, analyticsOptInRequired: false
        });
      }
      return Response.json({ success: true });
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(bridge.getState().analyticsAllowed, true);
    const firstSession = JSON.parse(env.sessionStorage.getItem('cs_analytics_session')!).id;

    // Opt out clears session and resets pageViewSent
    await bridge.setAnalytics(false);
    assert.equal(env.sessionStorage.getItem('cs_analytics_session'), null);

    // Opt back in creates a fresh session and records page_view
    await bridge.setAnalytics(true);
    const secondSession = JSON.parse(env.sessionStorage.getItem('cs_analytics_session')!).id;
    assert.notEqual(secondSession, firstSession);

    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));
    const events = JSON.parse(env.beacons[0].payload).events;
    assert.deepEqual(events.map((e: { action: string }) => e.action), ['page_view', 'session_end']);
    assert.equal(events[0].sessionId, secondSession);
    assert.equal(events[1].sessionId, secondSession);
  } finally {
    bridge.destroy();
  }
});

test('retains a consistent in-memory sessionId when sessionStorage writes fail and clears it on opt-out', async () => {
  const throwingSession = {
    length: 0,
    clear() {},
    key: () => null,
    getItem: () => null,
    removeItem() {},
    setItem() { throw new Error('QuotaExceededError'); }
  } as Storage;
  const env = createEnv({ href: 'https://createsomething.agency/', session: throwingSession });
  const bridge = createAgencyPrivacyBridge({
    ...env,
    fetch: async (url) => {
      if (url === '/api/marketing/consent') {
        return Response.json({
          marketing: false, available: true, blocked: false, analyticsOptInRequired: false
        });
      }
      return Response.json({ success: true });
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 10));
    env.fireDoc('click', makeClickTarget({ href: '/book' }));
    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));
    const events = JSON.parse(env.beacons[0].payload).events;
    assert.deepEqual(events.map((e: { action: string }) => e.action), ['page_view', 'booking_cta_click', 'session_end']);
    assert.equal(new Set(events.map((e: { sessionId: string }) => e.sessionId)).size, 1);

    // Opt-out clears the in-memory session fallback too.
    const firstId = events[0].sessionId;
    await bridge.setAnalytics(false);
    await bridge.setAnalytics(true);
    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));
    const secondEvents = JSON.parse(env.beacons[1].payload).events;
    assert.notEqual(secondEvents[0].sessionId, firstId);
  } finally {
    bridge.destroy();
  }
});

test('idle session rotation after >30m initializes page_view for the replacement session before interaction', async () => {
  let now = 1_790_000_000_000;
  const env = createEnv({ href: 'https://createsomething.agency/services', now: () => now });
  const bridge = createAgencyPrivacyBridge({
    ...env,
    now: () => now,
    fetch: async (url) => {
      if (url === '/api/marketing/consent') {
        return Response.json({
          marketing: false, available: true, blocked: false, analyticsOptInRequired: false
        });
      }
      return Response.json({ success: true });
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 10));
    const firstSession = JSON.parse(env.sessionStorage.getItem('cs_analytics_session')!).id;

    // Advance 31 minutes past the 30-minute idle timeout, then click a booking CTA.
    now += 31 * 60 * 1000;
    env.fireDoc('click', makeClickTarget({ href: '/book' }));
    const rotatedSession = JSON.parse(env.sessionStorage.getItem('cs_analytics_session')!).id;
    assert.notEqual(rotatedSession, firstSession);

    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));
    const events = JSON.parse(env.beacons[0].payload).events;
    const rotatedEvents = events.filter((e: { sessionId: string }) => e.sessionId === rotatedSession);
    assert.deepEqual(
      rotatedEvents.map((e: { action: string }) => e.action),
      ['page_view', 'booking_cta_click', 'session_end']
    );
  } finally {
    bridge.destroy();
  }
});

test('superseded visibility refresh aborts initial GET without failing closed or dropping buffered clicks', async () => {
  let now = 1_790_000_000_000;
  let calls = 0;
  let resolveSecond!: (r: Response) => void;
  const env = createEnv({ href: 'https://createsomething.agency/', now: () => now });
  const bridge = createAgencyPrivacyBridge({
    ...env,
    now: () => now,
    fetch: async (url, init) => {
      if (url === '/api/marketing/consent') {
        calls++;
        if (calls === 1) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
          });
        }
        return new Promise<Response>((resolve) => { resolveSecond = resolve; });
      }
      return Response.json({ success: true });
    }
  });
  try {
    env.fireDoc('click', makeClickTarget({ href: '/book' }));
    // Hide and return after >1s while first GET is still pending.
    env.document.visibilityState = 'hidden';
    env.fireDoc('visibilitychange');
    now += 2000;
    env.document.visibilityState = 'visible';
    env.fireDoc('visibilitychange');
    await new Promise((r) => setTimeout(r, 10));

    // Aborted first GET must not have flipped status to ready / needsChoice or dropped pending click.
    assert.equal(calls, 2);
    assert.equal(bridge.getState().status, 'loading');
    assert.equal(bridge.getState().needsChoice, false);

    resolveSecond(Response.json({
      marketing: false, available: true, blocked: false, analyticsOptInRequired: false
    }));
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(bridge.getState().analyticsAllowed, true);

    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));
    const events = JSON.parse(env.beacons[0].payload).events;
    assert.deepEqual(events.map((e: { action: string }) => e.action), ['page_view', 'booking_cta_click', 'session_end']);
  } finally {
    bridge.destroy();
  }
});

test('excludes hidden-tab time from reported session_end duration', async () => {
  let now = 1_790_000_000_000;
  const env = createEnv({ href: 'https://createsomething.agency/', now: () => now });
  const bridge = createAgencyPrivacyBridge({
    ...env,
    now: () => now,
    fetch: async (url) => {
      if (url === '/api/marketing/consent') {
        return Response.json({
          marketing: false, available: true, blocked: false, analyticsOptInRequired: false
        });
      }
      return Response.json({ success: true });
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 10));
    // 10s visible
    now += 10_000;
    env.document.visibilityState = 'hidden';
    env.fireDoc('visibilitychange');
    // 10m hidden (excluded)
    now += 600_000;
    env.document.visibilityState = 'visible';
    env.fireDoc('visibilitychange');
    // 10s visible
    now += 10_000;
    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));
    const allEvents = env.beacons.flatMap((b) => JSON.parse(b.payload).events);
    const sessionEnd = allEvents.find((e: { action: string }) => e.action === 'session_end');
    assert.equal(sessionEnd?.value, 20);
  } finally {
    bridge.destroy();
  }
});

test('re-arms page_view and session_end reporting after a BFCache pageshow restore', async () => {
  let now = 1_790_000_000_000;
  const env = createEnv({ href: 'https://createsomething.agency/services', now: () => now });
  const bridge = createAgencyPrivacyBridge({
    ...env,
    now: () => now,
    fetch: async (url) => {
      if (url === '/api/marketing/consent') {
        return Response.json({
          marketing: false, available: true, blocked: false, analyticsOptInRequired: false
        });
      }
      return Response.json({ success: true });
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 10));
    now += 5_000;
    env.fireWin('pagehide', { persisted: true });
    await new Promise((r) => setTimeout(r, 10));

    // Restored from BFCache 60s later, viewed for 7s, then departed again.
    now += 60_000;
    env.fireWin('pageshow', { persisted: true });
    now += 7_000;
    env.fireWin('pagehide');
    await new Promise((r) => setTimeout(r, 10));

    const allEvents = env.beacons.flatMap((b) => JSON.parse(b.payload).events);
    const ends = allEvents.filter((e: { action: string }) => e.action === 'session_end');
    assert.equal(ends.length, 2);
    assert.equal(ends[0].value, 5);
    assert.equal(ends[1].value, 12);
  } finally {
    bridge.destroy();
  }
});

test('Canon AnalyticsClient.setUserOptOut(false) does not persist explicit cs_consent', async () => {
  const source = readFileSync(
    new URL('../../canon/src/lib/analytics/client.ts', import.meta.url),
    'utf8'
  );
  assert.match(source, /setUserOptOut\(optedOut: boolean\): void \{[\s\S]*?if \(optedOut\) \{\s*initializeConsent\(true\);/);
  assert.doesNotMatch(source, /initializeConsent\(optedOut\)/);
});

test('bridge runtime source is valid standalone ES module JS with no bare imports', () => {
  const source = readFileSync(new URL('../src/lib/analytics/agency-bridge-runtime.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /^\s*import\s+/m);
  assert.match(source, /export function createAgencyPrivacyBridge/);
  assert.match(source, /'\/api\/marketing\/consent'/);
  assert.match(source, /'\/api\/analytics\/events'/);
});
