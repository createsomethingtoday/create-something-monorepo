/**
 * Standalone first-party analytics & privacy bridge runtime for createsomething.agency.
 * Served to Webflow Cloud pages at /api/analytics/bridge.js and tested directly in Node.
 */

const CONSENT_KEY = 'cs_consent';
const SESSION_KEY = 'cs_analytics_session';
const ATTRIBUTION_KEYS = [
  'cs.agency.high-intent-search.v1',
  'cs.agency.marketing-attribution.v1'
];
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
const MAX_SESSION_DURATION_S = 4 * 60 * 60;
const BATCH_SIZE = 10;
const BATCH_TIMEOUT_MS = 5000;
const MAX_PENDING_EVENTS = 5;
const VISIBILITY_REFRESH_MS = 1000;
const PREFERENCES_URL = '/privacy?preferences=1';
const CONSENT_ENDPOINT = '/api/marketing/consent';
const EVENTS_ENDPOINT = '/api/analytics/events';
const PROPERTY = 'agency';

const PROPERTY_DOMAINS = {
  'createsomething.space': 'space',
  'createsomething.io': 'io',
  'createsomething.agency': 'agency',
  'createsomething.ltd': 'ltd',
  'learn.createsomething.space': 'lms'
};

const DECLARED_TRAFFIC_CLASSES = new Set([
  'external',
  'internal',
  'preview',
  'automated',
  'test'
]);
const FUNNEL_METADATA_KEYS = ['source', 'intent', 'lane', 'stage'];
const FUNNEL_TOKEN_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

const PRIVATE_PATH_RE =
  /(?:^|\/)(?:admin|api|auth|login|logout|account|dashboard|profile|progress|preferences|billing|settings|oauth|callback|confirm|unsubscribe|check-in|reset|verify|token|share|workspace|customer|portal|room|join|manage|delivery|prospects|mcp-access)(?:\/|$)/i;

/**
 * @typedef {'loading' | 'ready'} BridgeStatus
 * @typedef {{
 *   status: BridgeStatus;
 *   analyticsAllowed: boolean;
 *   storedChoice: boolean | null;
 *   optInRequired: boolean;
 *   browserBlocked: boolean;
 *   needsChoice: boolean;
 *   marketingActive: boolean;
 *   preferencesUrl: '/privacy?preferences=1';
 * }} CsPrivacyState
 * @typedef {{
 *   readonly version: 1;
 *   getState(): Readonly<CsPrivacyState>;
 *   subscribe(listener: (state: Readonly<CsPrivacyState>) => void): () => void;
 *   setAnalytics(allowed: boolean): Promise<Readonly<CsPrivacyState>>;
 *   necessaryOnly(): Promise<Readonly<CsPrivacyState>>;
 *   destroy(): void;
 * }} CsPrivacyBridge
 * @typedef {{
 *   category: string;
 *   action: string;
 *   target?: string;
 *   value?: number;
 *   metadata?: Record<string, unknown>;
 *   url?: string;
 *   referrer?: string;
 * }} RawBridgeEvent
 */

/**
 * @param {any} win
 * @param {any} nav
 * @returns {boolean}
 */
export function isBrowserBlocked(win, nav) {
  if (!win || !nav) return true;
  return (
    nav.doNotTrack === '1' ||
    win.doNotTrack === '1' ||
    nav.globalPrivacyControl === true
  );
}

/**
 * @param {string} pathname
 * @returns {boolean}
 */
function isPrivatePath(pathname) {
  return PRIVATE_PATH_RE.test(pathname) || /(?:^|\/)map\/subscribe(?:\/|$)/i.test(pathname);
}

/**
 * @param {string} rawUrl
 * @returns {string}
 */
function stripUrlQuery(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return rawUrl.split(/[?#]/, 1)[0];
  }
}

/**
 * Extract allowlisted funnel parameters from a booking CTA URL before stripping query strings.
 * @param {URL | null} parsedUrl
 * @returns {Record<string, string> | undefined}
 */
function readBookingFunnelMetadata(parsedUrl) {
  if (!parsedUrl) return undefined;
  /** @type {Record<string, string>} */
  const meta = {};
  for (const key of FUNNEL_METADATA_KEYS) {
    const value = parsedUrl.searchParams.get(key)?.trim();
    if (value && FUNNEL_TOKEN_RE.test(value)) meta[key] = value;
  }
  return Object.keys(meta).length > 0 ? meta : undefined;
}
/**
 * Extract an allowlisted ?traffic_class=... declaration before stripping query parameters.
 * @param {string} rawUrl
 * @returns {string | undefined}
 */
function readDeclaredTrafficClass(rawUrl) {
  if (!rawUrl) return undefined;
  try {
    const value = new URL(rawUrl).searchParams.get('traffic_class')?.trim().toLowerCase();
    return value && DECLARED_TRAFFIC_CLASSES.has(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * @param {string} rawUrl
 * @returns {string | undefined}
 */
function detectSourceProperty(rawUrl) {
  if (!rawUrl) return undefined;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    for (const [domain, prop] of Object.entries(PROPERTY_DOMAINS)) {
      if (host === domain || host.endsWith(`.${domain}`)) {
        return prop !== PROPERTY ? prop : undefined;
      }
    }
  } catch {
    // Ignore malformed referrer.
  }
  return undefined;
}

/**
 * @param {Storage | undefined} storage
 * @returns {{ analytics: boolean; timestamp: string } | null}
 */
function readConsent(storage) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.analytics === 'boolean' &&
      typeof parsed.timestamp === 'string'
    ) {
      return parsed;
    }
    storage.removeItem(CONSENT_KEY);
  } catch {
    // Ignore storage read errors.
  }
  return null;
}

/**
 * @param {Storage | undefined} storage
 * @param {number} now
 * @returns {{ id: string; startedAt: number; lastActivityAt: number; activeDurationMs?: number; sourceProperty?: string } | null}
 */
function readValidSession(storage, now) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.id === 'string' &&
      typeof parsed.startedAt === 'number' &&
      typeof parsed.lastActivityAt === 'number' &&
      now - parsed.lastActivityAt < SESSION_TIMEOUT_MS
    ) {
      return parsed;
    }
  } catch {
    // Ignore corrupt or blocked sessionStorage.
  }
  return null;
}

/**
 * @param {string} prefix
 * @param {() => number} nowFn
 * @returns {string}
 */
function randomId(prefix, nowFn) {
  return `${prefix}_${nowFn().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * @param {{
 *   window?: any;
 *   document?: any;
 *   navigator?: any;
 *   localStorage?: Storage;
 *   sessionStorage?: Storage;
 *   fetch?: typeof fetch;
 *   now?: () => number;
 *   consentEndpoint?: string;
 *   eventsEndpoint?: string;
 * }} [options]
 * @returns {CsPrivacyBridge}
 */
export function createAgencyPrivacyBridge(options = {}) {
  const win = options.window ?? (typeof window !== 'undefined' ? window : undefined);
  const doc = options.document ?? (typeof document !== 'undefined' ? document : undefined);
  const nav = options.navigator ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  const local = options.localStorage ?? win?.localStorage;
  const session = options.sessionStorage ?? win?.sessionStorage;
  const sendFetch = options.fetch ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
  const nowFn = options.now ?? (() => Date.now());
  const consentEndpoint = options.consentEndpoint ?? CONSENT_ENDPOINT;
  const eventsEndpoint = options.eventsEndpoint ?? EVENTS_ENDPOINT;

  /** @type {Set<(state: Readonly<CsPrivacyState>) => void>} */
  const listeners = new Set();
  /** @type {Array<Record<string, unknown>>} */
  const queue = [];
  /** @type {RawBridgeEvent[]} */
  let pendingEvents = [];
  /** @type {ReturnType<typeof setTimeout> | null} */
  let flushTimer = null;
  /** @type {AbortController | null} */
  let initAbort = null;
  /** @type {Promise<void> | null} */
  let pendingConsent = null;
  /** @type {Promise<unknown>} */
  let writes = Promise.resolve();
  let version = 0;
  let serverChecked = false;
  let pageViewSent = false;
  /** @type {string | null} */
  let pageViewSessionId = null;
  let sessionEndSent = false;
  /** @type {{ id: string; startedAt: number; lastActivityAt: number; activeDurationMs?: number; sourceProperty?: string } | null} */
  let memorySession = null;
  /** @type {number | null} */
  let hiddenAt = null;
  /** @type {number | null} */
  let visibleSince = !doc || doc.visibilityState === 'visible' ? nowFn() : null;
  let visibleDurationMs = 0;
  let destroyed = false;

  const localBrowserBlocked = isBrowserBlocked(win, nav);
  let serverBlocked = false;
  const initialStored = localBrowserBlocked ? null : readConsent(local);

  // Always check /api/marketing/consent unless blocked locally, so account-level opt-out is honored
  // even when a visitor already has local consent or an unexpired tab session.
  const canStartImmediately = localBrowserBlocked;

  /** @type {Readonly<CsPrivacyState>} */
  let state = Object.freeze({
    status: canStartImmediately ? 'ready' : 'loading',
    analyticsAllowed: false,
    storedChoice: initialStored ? initialStored.analytics : null,
    optInRequired: true,
    browserBlocked: localBrowserBlocked,
    needsChoice: false,
    marketingActive: false,
    preferencesUrl: PREFERENCES_URL
  });

  /**
   * @param {Readonly<CsPrivacyState>} next
   */
  function emit(next) {
    for (const listener of [...listeners]) {
      try {
        listener(next);
      } catch {
        // Isolate subscriber errors.
      }
    }
    if (win && typeof win.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      try {
        win.dispatchEvent(new CustomEvent('cs:privacy-change', { detail: next }));
      } catch {
        // Ignore CustomEvent dispatch failures.
      }
    }
  }

  function clearFlushTimer() {
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  }

  /**
   * @param {number} now
   */
  function pauseVisibleClock(now) {
    if (visibleSince !== null) {
      visibleDurationMs += Math.max(0, now - visibleSince);
      visibleSince = null;
    }
  }

  /**
   * @param {number} now
   */
  function resumeVisibleClock(now) {
    if (visibleSince === null && (!doc || doc.visibilityState === 'visible')) {
      visibleSince = now;
    }
  }

  /**
   * @param {number} now
   */
  function resetVisibleClock(now) {
    visibleDurationMs = 0;
    visibleSince = !doc || doc.visibilityState === 'visible' ? now : null;
  }

  /**
   * @param {number} now
   * @returns {number}
   */
  function currentActiveMs(now) {
    const inFlight = visibleSince !== null ? Math.max(0, now - visibleSince) : 0;
    return visibleDurationMs + inFlight;
  }

  function clearSessionAndAttribution() {
    memorySession = null;
    resetVisibleClock(nowFn());
    if (!session) return;
    try {
      session.removeItem(SESSION_KEY);
      for (const key of ATTRIBUTION_KEYS) session.removeItem(key);
    } catch {
      // Ignore storage errors.
    }
  }

  /**
   * @returns {{ id: string; startedAt: number; lastActivityAt: number; activeDurationMs?: number; sourceProperty?: string }}
   */
  function ensureSession() {
    const now = nowFn();
    const validMemory =
      memorySession && now - memorySession.lastActivityAt < SESSION_TIMEOUT_MS
        ? memorySession
        : null;
    const existing = readValidSession(session, now) ?? validMemory;
    const refSource = detectSourceProperty(doc?.referrer ?? '');
    if (existing) {
      const priorActive =
        typeof existing.activeDurationMs === 'number'
          ? existing.activeDurationMs
          : Math.max(0, existing.lastActivityAt - existing.startedAt);
      const updated = {
        ...existing,
        lastActivityAt: now,
        activeDurationMs: priorActive + currentActiveMs(now),
        ...(refSource && !existing.sourceProperty ? { sourceProperty: refSource } : {})
      };
      resetVisibleClock(now);
      memorySession = updated;
      try {
        session?.setItem(SESSION_KEY, JSON.stringify(updated));
      } catch {
        // Ignore storage write errors; memorySession preserves per-page continuity.
      }
      return updated;
    }
    resetVisibleClock(now);
    const created = {
      id: randomId('s', nowFn),
      startedAt: now,
      lastActivityAt: now,
      activeDurationMs: 0,
      ...(refSource ? { sourceProperty: refSource } : {})
    };
    memorySession = created;
    try {
      session?.setItem(SESSION_KEY, JSON.stringify(created));
    } catch {
      // Ignore storage write errors; memorySession preserves per-page continuity.
    }
    return created;
  }

  /**
   * @param {boolean} [useBeacon]
   */
  function flush(useBeacon = false) {
    clearFlushTimer();
    if (!state.analyticsAllowed || queue.length === 0) return;
    const events = queue.splice(0, queue.length);
    const payload = JSON.stringify({ events });
    if (useBeacon && nav && typeof nav.sendBeacon === 'function' && typeof Blob === 'function') {
      try {
        const sent = nav.sendBeacon(
          eventsEndpoint,
          new Blob([payload], { type: 'application/json' })
        );
        if (sent) return;
      } catch {
        // Fall through to keepalive fetch.
      }
    }
    if (!sendFetch) return;
    void sendFetch(eventsEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      credentials: 'same-origin',
      keepalive: true
    }).catch(() => {});
  }

  /**
   * @param {RawBridgeEvent} raw
   */
  function enqueue(raw) {
    if (destroyed || !state.analyticsAllowed) return;
    const href = raw.url ?? win?.location?.href ?? '';
    if (!href) return;
    try {
      if (isPrivatePath(new URL(href).pathname)) return;
    } catch {
      return;
    }
    const active = ensureSession();
    const ref = raw.referrer ?? doc?.referrer ?? '';
    const pageTrafficClass = readDeclaredTrafficClass(href);
    const pushEvent = (/** @type {RawBridgeEvent} */ item) => {
      const itemHref = item.url ?? href;
      const declaredTrafficClass = readDeclaredTrafficClass(itemHref) ?? pageTrafficClass;
      const mergedMetadata =
        declaredTrafficClass || item.metadata
          ? {
              ...(item.metadata ?? {}),
              ...(declaredTrafficClass ? { trafficClass: declaredTrafficClass } : {})
            }
          : undefined;
      /** @type {Record<string, unknown>} */
      const event = {
        eventId: randomId('e', nowFn),
        sessionId: active.id,
        property: PROPERTY,
        ...(active.sourceProperty ? { sourceProperty: active.sourceProperty } : {}),
        timestamp: new Date(nowFn()).toISOString(),
        url: stripUrlQuery(itemHref),
        ...(ref ? { referrer: item.referrer ?? ref } : {}),
        category: item.category,
        action: item.action,
        ...(item.target ? { target: item.target } : {}),
        ...(item.value !== undefined ? { value: item.value } : {}),
        ...(mergedMetadata ? { metadata: mergedMetadata } : {})
      };
      queue.push(event);
    };
    if (raw.action === 'page_view') {
      pageViewSessionId = active.id;
      pageViewSent = true;
    } else if (raw.action !== 'session_end' && pageViewSessionId !== active.id) {
      // Idle session rotated after >30m inactivity: initialize page_view for the new session first.
      const title = typeof doc?.title === 'string' ? doc.title : undefined;
      pageViewSessionId = active.id;
      pageViewSent = true;
      pushEvent({
        category: 'navigation',
        action: 'page_view',
        ...(title ? { metadata: { title } } : {})
      });
    }
    pushEvent(raw);
    if (queue.length >= BATCH_SIZE) {
      flush(false);
    } else if (flushTimer === null) {
      flushTimer = setTimeout(() => flush(false), BATCH_TIMEOUT_MS);
    }
  }

  /**
   * @param {RawBridgeEvent} raw
   */
  function recordInteraction(raw) {
    if (destroyed || state.browserBlocked) return;
    if (state.status === 'loading') {
      if (pendingEvents.length < MAX_PENDING_EVENTS) pendingEvents.push(raw);
      return;
    }
    if (state.analyticsAllowed) {
      enqueue(raw);
    }
  }

  function enqueuePageView() {
    const title = typeof doc?.title === 'string' ? doc.title : undefined;
    enqueue({
      category: 'navigation',
      action: 'page_view',
      ...(title ? { metadata: { title } } : {})
    });
  }

  /**
   * @param {Partial<CsPrivacyState>} patch
   * @param {{ silent?: boolean }} [opts]
   */
  function reconcile(patch, opts = {}) {
    const merged = { ...state, ...patch };
    const effectiveBlocked = localBrowserBlocked || serverBlocked;
    const analyticsAllowed =
      !effectiveBlocked &&
      serverChecked &&
      merged.status === 'ready' &&
      (merged.storedChoice === true ||
        (merged.storedChoice === null && !merged.optInRequired));
    const needsChoice =
      merged.status === 'ready' &&
      merged.optInRequired &&
      merged.storedChoice === null &&
      !effectiveBlocked;

    state = Object.freeze({
      status: merged.status,
      analyticsAllowed,
      storedChoice: merged.storedChoice,
      optInRequired: merged.optInRequired,
      browserBlocked: effectiveBlocked,
      needsChoice,
      marketingActive: effectiveBlocked ? false : merged.marketingActive,
      preferencesUrl: PREFERENCES_URL
    });

    if (!state.analyticsAllowed) {
      queue.length = 0;
      clearFlushTimer();
      if (state.status !== 'loading' || state.storedChoice === false || effectiveBlocked) {
        pendingEvents = [];
      }
      if (state.storedChoice === false || effectiveBlocked) {
        clearSessionAndAttribution();
        pageViewSent = false;
        pageViewSessionId = null;
        sessionEndSent = false;
      }
    } else if (!pageViewSent && (!doc || doc.visibilityState === 'visible')) {
      pageViewSent = true;
      enqueuePageView();
      const buffered = pendingEvents;
      pendingEvents = [];
      for (const item of buffered) enqueue(item);
    }

    if (!opts.silent) emit(state);
  }

  /**
   * @param {AbortSignal} [signal]
   * @returns {Promise<{ marketing: boolean; analyticsOptInRequired: boolean; blocked: boolean }>}
   */
  async function fetchServerConsent(signal) {
    if (!sendFetch) throw new Error('Consent fetch unavailable');
    const response = await sendFetch(consentEndpoint, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      ...(signal ? { signal } : {})
    });
    if (!response.ok) throw new Error('Consent read failed');
    const result = await response.json();
    if (
      !result ||
      typeof result !== 'object' ||
      typeof result.marketing !== 'boolean' ||
      typeof result.available !== 'boolean' ||
      typeof result.blocked !== 'boolean' ||
      typeof result.analyticsOptInRequired !== 'boolean'
    ) {
      throw new Error('Malformed consent payload');
    }
    return {
      marketing: result.marketing && result.available && !result.blocked,
      analyticsOptInRequired: result.analyticsOptInRequired,
      blocked: result.blocked
    };
  }

  function startConsentRefresh() {
    if (destroyed || localBrowserBlocked || !sendFetch) return Promise.resolve();
    const reqVersion = ++version;
    initAbort?.abort();
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    initAbort = controller;
    const promise = fetchServerConsent(controller?.signal)
      .then((server) => {
        if (destroyed || reqVersion !== version || controller?.signal.aborted) return;
        initAbort = null;
        pendingConsent = null;
        serverChecked = true;
        serverBlocked = server.blocked;
        reconcile({
          status: 'ready',
          optInRequired: server.analyticsOptInRequired,
          marketingActive: server.marketing
        });
      })
      .catch(() => {
        if (destroyed || reqVersion !== version || controller?.signal.aborted) return;
        initAbort = null;
        pendingConsent = null;
        // Keep serverChecked = false so a failed account-restriction check stays fail-closed.
        reconcile({
          status: 'ready',
          optInRequired: true,
          marketingActive: false
        });
      });
    pendingConsent = promise;
    return promise;
  }

  /**
   * @param {boolean} allowed
   * @returns {Promise<Readonly<CsPrivacyState>>}
   */
  async function setAnalytics(allowed) {
    const effective = Boolean(allowed) && !localBrowserBlocked && !serverBlocked;
    try {
      local?.setItem(
        CONSENT_KEY,
        JSON.stringify({ analytics: effective, timestamp: new Date(nowFn()).toISOString() })
      );
    } catch {
      // Ignore storage write errors.
    }
    if (!effective) {
      version++;
      initAbort?.abort();
      initAbort = null;
      pendingConsent = null;
      reconcile({ status: 'ready', storedChoice: false });
      return state;
    }
    if (!serverChecked && !localBrowserBlocked && sendFetch) {
      reconcile({ storedChoice: true });
      await (pendingConsent ?? startConsentRefresh());
      return state;
    }
    reconcile({ status: 'ready', storedChoice: true });
    return state;
  }

  /**
   * @returns {Promise<Readonly<CsPrivacyState>>}
   */
  async function necessaryOnly() {
    const reqVersion = ++version;
    initAbort?.abort();
    initAbort = null;
    pendingConsent = null;
    try {
      local?.setItem(
        CONSENT_KEY,
        JSON.stringify({ analytics: false, timestamp: new Date(nowFn()).toISOString() })
      );
    } catch {
      // Ignore storage write errors.
    }
    reconcile({ status: 'ready', storedChoice: false, marketingActive: false });

    if (!sendFetch) return state;

    const write = writes
      .catch(() => {})
      .then(async () => {
        const response = await sendFetch(consentEndpoint, {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ marketing: false })
        });
        if (!response.ok) throw new Error('Withdrawal failed');
        const result = await response.json();
        if (
          !result ||
          typeof result !== 'object' ||
          typeof result.marketing !== 'boolean' ||
          typeof result.analyticsOptInRequired !== 'boolean'
        ) {
          throw new Error('Malformed withdrawal response');
        }
        return result;
      });
    writes = write;

    try {
      const result = await write;
      if (!destroyed && reqVersion === version) {
        serverChecked = true;
        serverBlocked = Boolean(result.blocked);
        reconcile({
          optInRequired: result.analyticsOptInRequired,
          marketingActive: Boolean(result.marketing)
        });
      }
      return state;
    } catch {
      throw new Error(
        'Your analytics choice is saved. We could not confirm the Meta marketing withdrawal. Please try again.'
      );
    }
  }

  /**
   * @param {any} event
   */
  function onStorage(event) {
    if (destroyed) return;
    if (event?.storageArea && local && event.storageArea !== local) return;
    if (event?.key !== CONSENT_KEY && event?.key !== null) return;
    const stored = readConsent(local);
    if (stored?.analytics === false) {
      version++;
      initAbort?.abort();
      initAbort = null;
      pendingConsent = null;
      reconcile({ status: 'ready', storedChoice: false });
      return;
    }
    if (stored?.analytics === true) {
      reconcile({ storedChoice: true, ...(serverChecked ? { status: 'ready' } : {}) });
      if (!serverChecked && !pendingConsent && !localBrowserBlocked) {
        void startConsentRefresh();
      }
      return;
    }
    reconcile({ storedChoice: null });
    if (!serverChecked && !pendingConsent && !localBrowserBlocked) {
      void startConsentRefresh();
    } else if (state.status === 'loading' && !localBrowserBlocked) {
      void startConsentRefresh();
    }
  }

  function onVisibilityChange() {
    if (destroyed || !doc) return;
    const now = nowFn();
    if (doc.visibilityState === 'hidden') {
      pauseVisibleClock(now);
      hiddenAt = now;
      if (state.analyticsAllowed) flush(true);
      return;
    }
    if (doc.visibilityState === 'visible') {
      resumeVisibleClock(now);
      if (state.analyticsAllowed && !pageViewSent) {
        pageViewSent = true;
        enqueuePageView();
        const buffered = pendingEvents;
        pendingEvents = [];
        for (const item of buffered) enqueue(item);
      }
      const elapsed = hiddenAt === null ? 0 : now - hiddenAt;
      hiddenAt = null;
      if (elapsed >= VISIBILITY_REFRESH_MS && !localBrowserBlocked) {
        startConsentRefresh();
      }
    }
  }

  /**
   * @param {any} event
   */
  function onPageShow(event) {
    if (destroyed || !event?.persisted) return;
    const now = nowFn();
    sessionEndSent = false;
    pageViewSent = false;
    pageViewSessionId = null;
    hiddenAt = null;
    resumeVisibleClock(now);
    const stored = localBrowserBlocked ? null : readConsent(local);
    reconcile({ storedChoice: stored ? stored.analytics : null });
    if (!localBrowserBlocked) {
      startConsentRefresh();
    }
  }

  function onPageHide() {
    if (destroyed) return;
    const now = nowFn();
    pauseVisibleClock(now);
    initAbort?.abort();
    initAbort = null;
    pendingEvents = [];
    if (state.analyticsAllowed && pageViewSent && !sessionEndSent) {
      const existing =
        readValidSession(session, now) ??
        (memorySession && now - memorySession.lastActivityAt < SESSION_TIMEOUT_MS ? memorySession : null);
      if (existing && pageViewSessionId === existing.id) {
        sessionEndSent = true;
        const priorActive =
          typeof existing.activeDurationMs === 'number'
            ? existing.activeDurationMs
            : Math.max(0, existing.lastActivityAt - existing.startedAt);
        const totalActiveMs = priorActive + currentActiveMs(now);
        const duration = Math.min(
          Math.max(0, Math.round(totalActiveMs / 1000)),
          MAX_SESSION_DURATION_S
        );
        enqueue({ category: 'navigation', action: 'session_end', value: duration });
        // Ensure clock stays paused while the page is unloaded or parked in BFCache.
        pauseVisibleClock(now);
      }
      flush(true);
    }
  }

  /**
   * @param {any} event
   */
  function onClick(event) {
    if (destroyed) return;
    const targetEl = event?.target?.closest?.('a, button, [data-analytics-action]');
    if (!targetEl) return;
    const explicitAction = targetEl.getAttribute?.('data-analytics-action');
    const href = targetEl.getAttribute?.('href') ?? '';
    let parsedHref = null;
    if (href && win?.location?.href) {
      try {
        parsedHref = new URL(href, win.location.href);
      } catch {
        parsedHref = null;
      }
    }

    const isBookingCta =
      explicitAction === 'booking_cta_click' ||
      Boolean(
        parsedHref &&
          ((parsedHref.origin === win?.location?.origin &&
            /^\/book(?:\/|$)/.test(parsedHref.pathname)) ||
            parsedHref.hostname.toLowerCase() === 'schedule.createsomething.agency')
      );

    if (isBookingCta) {
      const funnelMetadata = readBookingFunnelMetadata(parsedHref);
      recordInteraction({
        category: 'conversion',
        action: 'booking_cta_click',
        target: parsedHref ? stripUrlQuery(parsedHref.href) : targetEl.textContent?.trim()?.slice(0, 80),
        ...(funnelMetadata ? { metadata: funnelMetadata } : {})
      });
      return;
    }

    if (
      explicitAction === 'content_link_click' ||
      (parsedHref &&
        parsedHref.origin !== win?.location?.origin &&
        /^https?:$/.test(parsedHref.protocol) &&
        Boolean(targetEl.closest?.('main, article')))
    ) {
      recordInteraction({
        category: 'content',
        action: 'content_link_click',
        target: parsedHref ? stripUrlQuery(parsedHref.href) : undefined
      });
    }
  }

  /**
   * @param {any} event
   */
  function onCopy(event) {
    if (destroyed) return;
    const node = event?.target;
    const el = typeof node?.closest === 'function' ? node : node?.parentElement;
    if (!el?.closest?.('main, article')) return;
    recordInteraction({ category: 'content', action: 'content_copy' });
  }

  // Initial synchronous reconciliation + edge consent/account-restriction check.
  reconcile({}, { silent: true });
  if (!localBrowserBlocked) {
    startConsentRefresh();
  }

  win?.addEventListener?.('storage', onStorage);
  win?.addEventListener?.('pageshow', onPageShow);
  win?.addEventListener?.('pagehide', onPageHide);
  doc?.addEventListener?.('visibilitychange', onVisibilityChange);
  doc?.addEventListener?.('click', onClick, true);
  doc?.addEventListener?.('copy', onCopy);

  return {
    version: 1,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      try {
        listener(state);
      } catch {
        // Isolate subscriber errors.
      }
      return () => {
        listeners.delete(listener);
      };
    },
    setAnalytics,
    necessaryOnly,
    destroy() {
      destroyed = true;
      initAbort?.abort();
      clearFlushTimer();
      queue.length = 0;
      pendingEvents = [];
      listeners.clear();
      win?.removeEventListener?.('storage', onStorage);
      win?.removeEventListener?.('pageshow', onPageShow);
      win?.removeEventListener?.('pagehide', onPageHide);
      doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
      doc?.removeEventListener?.('click', onClick, true);
      doc?.removeEventListener?.('copy', onCopy);
    }
  };
}
