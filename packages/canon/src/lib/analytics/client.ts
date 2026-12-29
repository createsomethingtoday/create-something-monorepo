/**
 * Analytics Tracking Client
 *
 * Unified client for tracking user behavior across CREATE SOMETHING properties.
 * Features: session management, event batching, DNT respect, silent failures.
 *
 * Philosophy: The tracker recedes into transparent operation.
 * Users experience the product; we understand their intent.
 *
 * @packageDocumentation
 */

import {
	PROPERTY_DOMAINS,
	type AnalyticsEvent,
	type AnalyticsConfig,
	type Property,
	type EventCategory,
	type EventBatch,
} from './types.js';
import { shouldTrackAnalytics, initializeConsent, getConsentState } from '../gdpr/consent.js';
import { getJourneyIdFromUrl, type FunnelProperty } from '../funnel/property-intent.js';

// =============================================================================
// SESSION MANAGEMENT
// =============================================================================

const SESSION_KEY = 'cs_analytics_session';
const SESSION_TIMEOUT = 30 * 60 * 1000; // 30 minutes
const MAX_SESSION_DURATION_SECONDS = 4 * 60 * 60;

interface SessionData {
	id: string;
	startedAt: number;
	lastActivityAt: number;
	sourceProperty?: Property;
}

// =============================================================================
// CROSS-PROPERTY DETECTION
// =============================================================================

/**
 * Detect which CREATE SOMETHING property a URL belongs to
 */
function detectPropertyFromUrl(url: string): Property | null {
	try {
		const parsed = new URL(url);
		const hostname = parsed.hostname;

		// Check for exact domain matches
		for (const [domain, property] of Object.entries(PROPERTY_DOMAINS)) {
			if (hostname === domain || hostname.endsWith('.' + domain)) {
				return property;
			}
		}

		// Check for localhost/dev patterns
		if (hostname === 'localhost' || hostname === '127.0.0.1') {
			// Can't determine property from localhost
			return null;
		}

		return null;
	} catch {
		return null;
	}
}

/**
 * Get source property from referrer if it's a different CREATE SOMETHING property
 */
function getSourcePropertyFromReferrer(currentProperty: Property): Property | null {
	if (typeof document === 'undefined') return null;

	const referrer = document.referrer;
	if (!referrer) return null;

	const sourceProperty = detectPropertyFromUrl(referrer);

	// Only return if it's a different property (actual cross-property navigation)
	if (sourceProperty && sourceProperty !== currentProperty) {
		return sourceProperty;
	}

	return null;
}

function getSourcePropertyFromQuery(currentProperty: Property): Property | null {
	if (typeof window === 'undefined') return null;

	try {
		const source = new URL(window.location.href).searchParams.get('source') as FunnelProperty | null;
		if (source && ['space', 'io', 'agency', 'ltd', 'lms'].includes(source) && source !== currentProperty) {
			return source;
		}
	} catch {
		// Ignore malformed location state.
	}

	return null;
}

function getJourneyMetadata(): Record<string, string> | undefined {
	if (typeof window === 'undefined') return undefined;

	try {
		const params = new URL(window.location.href).searchParams;
		const metadata: Record<string, string> = {};
		for (const key of ['intent', 'stage', 'lane'] as const) {
			const value = params.get(key);
			if (value && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value)) metadata[key] = value;
		}
		return Object.keys(metadata).length > 0 ? metadata : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Generate a collision-resistant session ID
 */
function generateSessionId(): string {
	const timestamp = Date.now().toString(36);
	const random = Math.random().toString(36).substring(2, 8);
	return `s_${timestamp}_${random}`;
}

/**
 * Get or create a session ID
 */
function getSessionId(): string {
	if (typeof window === 'undefined') {
		return generateSessionId();
	}

	try {
		const resumedJourneyId = getJourneyIdFromUrl(window.location.href);
		const stored = sessionStorage.getItem(SESSION_KEY);
		const storedSession: SessionData | null = stored ? JSON.parse(stored) : null;

		if (resumedJourneyId) {
			const now = Date.now();
			const resumedSession: SessionData = {
				id: resumedJourneyId,
				startedAt: storedSession?.id === resumedJourneyId ? storedSession.startedAt : now,
				lastActivityAt: now,
				sourceProperty: storedSession?.sourceProperty
			};
			sessionStorage.setItem(SESSION_KEY, JSON.stringify(resumedSession));
			return resumedJourneyId;
		}

		if (stored) {
			const session: SessionData = storedSession!;
			const now = Date.now();

			// Check if session is still valid
			if (now - session.lastActivityAt < SESSION_TIMEOUT) {
				// Update last activity
				session.lastActivityAt = now;
				sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
				return session.id;
			}
		}

		// Create new session
		const newSession: SessionData = {
			id: generateSessionId(),
			startedAt: Date.now(),
			lastActivityAt: Date.now(),
		};
		sessionStorage.setItem(SESSION_KEY, JSON.stringify(newSession));
		return newSession.id;
	} catch {
		// sessionStorage not available
		return generateSessionId();
	}
}

/**
 * Get session start time from storage or return current time as fallback
 */
function getSessionStartedAt(): number {
	if (typeof window === 'undefined') {
		return Date.now();
	}

	try {
		const stored = sessionStorage.getItem(SESSION_KEY);
		if (stored) {
			const session: SessionData = JSON.parse(stored);
			return session.startedAt;
		}
	} catch {
		// sessionStorage not available
	}
	return Date.now();
}

function getStoredSessionSourceProperty(currentProperty: Property): Property | null {
	if (typeof window === 'undefined') return null;

	try {
		const stored = sessionStorage.getItem(SESSION_KEY);
		if (!stored) return null;

		const session: SessionData = JSON.parse(stored);
		return session.sourceProperty && session.sourceProperty !== currentProperty
			? session.sourceProperty
			: null;
	} catch {
		return null;
	}
}

// =============================================================================
// PRIVACY
// =============================================================================

/**
 * Check if Do Not Track is enabled in the browser
 * This is always respected regardless of other settings
 */
export function isDNTEnabled(): boolean {
	if (typeof window === 'undefined') return false;

	return (
		navigator.doNotTrack === '1' ||
		(window as unknown as { doNotTrack?: string }).doNotTrack === '1'
	);
}

// =============================================================================
// ANALYTICS CLIENT CLASS
// =============================================================================

export class AnalyticsClient {
	private config: Omit<Required<AnalyticsConfig>, 'userId' | 'globalMetadata'> & {
		userId?: string;
		globalMetadata?: Record<string, unknown>;
	};
	private queue: AnalyticsEvent[] = [];
	private flushTimer: ReturnType<typeof setTimeout> | null = null;
	private sessionId: string;
	private sessionStartedAt: number;
	private sessionEndSent: boolean = false;
	private sourceProperty: Property | null = null;
	private userOptedOut: boolean = false;
	private isAuthenticated: boolean = false;
	private userId: string | null = null;

	constructor(config: AnalyticsConfig) {
		const journeyMetadata = getJourneyMetadata();
		this.config = {
			property: config.property,
			endpoint: config.endpoint ?? '/api/analytics/events',
			batchSize: config.batchSize ?? 10,
			batchTimeout: config.batchTimeout ?? 5000,
			respectDNT: config.respectDNT ?? true,
			debug: config.debug ?? false,
			userOptedOut: config.userOptedOut ?? false,
			userId: config.userId,
			globalMetadata:
				config.globalMetadata || journeyMetadata
					? { ...(journeyMetadata ?? {}), ...(config.globalMetadata ?? {}) }
					: undefined,
		};
		this.userOptedOut = config.userOptedOut ?? false;
		this.userId = config.userId ?? null;
		this.isAuthenticated = config.userId !== undefined || config.userOptedOut !== undefined;
		this.sessionId = getSessionId();
		this.sessionStartedAt = getSessionStartedAt();

		// Detect cross-property navigation
		const referrerSourceProperty =
			getSourcePropertyFromReferrer(config.property) ?? getSourcePropertyFromQuery(config.property);
		this.sourceProperty =
			referrerSourceProperty ?? getStoredSessionSourceProperty(config.property);

		if (referrerSourceProperty) {
			// Store source property in session for persistence
			this.updateSessionSourceProperty(referrerSourceProperty);

			// Fire property_transition event
			this.propertyTransition(referrerSourceProperty, config.property);

			if (this.config.debug) {
				console.log('[Analytics] Cross-property navigation detected:', referrerSourceProperty, '→', config.property);
			}
		}

		// Flush on page unload
		if (typeof window !== 'undefined') {
			window.addEventListener('visibilitychange', () => {
				if (document.visibilityState === 'hidden') {
					this.flush();
				}
			});

			window.addEventListener('pagehide', () => {
				this.flush();
			});
		}
	}

	/**
	 * Check if tracking is disabled (DNT, user opt-out, or consent state)
	 */
	isTrackingDisabled(): boolean {
		if (this.config.debug) {
			// Log all values being checked for debugging
			const dntEnabled = isDNTEnabled();
			const consentState = getConsentState();
			const dntValue = typeof navigator !== 'undefined' ? navigator.doNotTrack : 'N/A';
			console.log('[Analytics] Tracking check:', {
				dntEnabled,
				dntValue,
				consentState,
				userOptedOut: this.userOptedOut,
			});
		}

		// Check DNT first (most common cause)
		if (isDNTEnabled()) {
			if (this.config.debug) {
				console.log('[Analytics] BLOCKED: Do Not Track (DNT) is enabled in browser. Disable DNT in browser settings to enable analytics.');
			}
			return true;
		}

		// Check localStorage consent state
		const consentState = getConsentState();
		if (consentState && !consentState.analytics) {
			if (this.config.debug) {
				console.log('[Analytics] BLOCKED: User consent analytics=false in localStorage. Run: localStorage.setItem("cs_consent", JSON.stringify({analytics:true,timestamp:new Date().toISOString()}))');
			}
			return true;
		}

		// User opt-out from profile settings (fallback for server-side preference)
		if (this.userOptedOut) {
			if (this.config.debug) {
				console.log('[Analytics] BLOCKED: User opted out via profile settings');
			}
			return true;
		}

		return false;
	}

	/**
	 * Update user opt-out preference (called when user changes setting)
	 * Also updates the consent state in localStorage for persistence
	 */
	setUserOptOut(optedOut: boolean): void {
		this.userOptedOut = optedOut;
		this.config.userOptedOut = optedOut;

		// Only persist an explicit opt-out; never fabricate explicit opt-in from default userOptedOut=false.
		if (optedOut) {
			initializeConsent(true);
		}

		if (this.config.debug) {
			console.log('[Analytics] User opt-out updated:', optedOut);
		}
	}

	/**
	 * Set authenticated state (called when user logs in/out)
	 */
	setAuthenticated(isAuthenticated: boolean, analyticsOptOut?: boolean, userId?: string): void {
		this.isAuthenticated = isAuthenticated;

		if (isAuthenticated) {
			// Set user ID for cross-property tracking
			if (userId) {
				this.userId = userId;
				this.config.userId = userId;
			}

			if (analyticsOptOut !== undefined) {
				// Only persist an explicit server opt-out; never fabricate explicit opt-in.
				if (analyticsOptOut) {
					initializeConsent(true);
				}
				this.userOptedOut = analyticsOptOut;
				this.config.userOptedOut = analyticsOptOut;
			}
		}

		if (!isAuthenticated) {
			// User logged out - clear user ID and server preference
			this.userId = null;
			this.config.userId = undefined;
			this.userOptedOut = false;
			this.config.userOptedOut = false;
		}

		if (this.config.debug) {
			console.log('[Analytics] Authentication state updated:', { isAuthenticated, analyticsOptOut, userId });
		}
	}

	/**
	 * Set user ID for cross-property analytics tracking
	 */
	setUserId(userId: string | null): void {
		this.userId = userId;
		this.config.userId = userId ?? undefined;

		if (this.config.debug) {
			console.log('[Analytics] User ID updated:', userId);
		}
	}

	setGlobalMetadata(metadata: Record<string, unknown> | null): void {
		this.config.globalMetadata = metadata ?? undefined;
	}

	/**
	 * Get current user ID
	 */
	getUserId(): string | null {
		return this.userId;
	}

	/**
	 * Track an event
	 */
	track(
		category: EventCategory,
		action: string,
		options?: {
			target?: string;
			value?: number;
			metadata?: Record<string, unknown>;
		}
	): void {
		// Use unified tracking check (DNT + consent + user opt-out)
		if (this.isTrackingDisabled()) {
			if (this.config.debug) {
				console.log('[Analytics] Tracking disabled, event skipped:', action);
			}
			return;
		}

		const metadata =
			this.config.globalMetadata || options?.metadata
				? {
						...(this.config.globalMetadata ?? {}),
						...(options?.metadata ?? {}),
					}
				: undefined;

		const event: AnalyticsEvent = {
			eventId: this.generateEventId(),
			sessionId: this.sessionId,
			userId: this.userId ?? undefined,
			property: this.config.property,
			sourceProperty: this.sourceProperty ?? undefined,
			timestamp: new Date().toISOString(),
			url: typeof window !== 'undefined' ? window.location.href : '',
			referrer: typeof document !== 'undefined' ? document.referrer : undefined,
			category,
			action,
			target: options?.target,
			value: options?.value,
			metadata,
		};

		this.enqueue(event);
	}

	/**
	 * Track a property transition (cross-property navigation)
	 */
	propertyTransition(fromProperty: Property, toProperty: Property): void {
		this.track('navigation', 'property_transition', {
			metadata: {
				sourceProperty: fromProperty,
				targetProperty: toProperty,
			},
		});
	}

	/**
	 * Update session storage with source property
	 */
	private updateSessionSourceProperty(sourceProperty: Property): void {
		if (typeof window === 'undefined') return;

		try {
			const stored = sessionStorage.getItem(SESSION_KEY);
			if (stored) {
				const session: SessionData = JSON.parse(stored);
				session.sourceProperty = sourceProperty;
				sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
			}
		} catch {
			// sessionStorage not available
		}
	}

	/**
	 * Get source property for this session
	 */
	getSourceProperty(): Property | null {
		return this.sourceProperty;
	}

	/**
	 * Track a page view
	 */
	pageView(options?: { title?: string; loadTime?: number }): void {
		this.track('navigation', 'page_view', {
			metadata: options,
		});
	}

	/**
	 * Track a route change (SPA navigation)
	 */
	routeChange(fromPath: string, toPath: string): void {
		this.track('navigation', 'route_change', {
			metadata: { fromPath, toPath },
		});
	}

	/**
	 * Track a button click
	 */
	buttonClick(target: string, buttonType?: 'cta' | 'nav' | 'action'): void {
		this.track('interaction', 'button_click', {
			target,
			metadata: buttonType ? { buttonType } : undefined,
		});
	}

	/**
	 * Track scroll depth
	 */
	scrollDepth(depth: 25 | 50 | 75 | 100): void {
		this.track('content', 'scroll_depth', { value: depth });
	}

	/**
	 * Track time on page
	 */
	timeOnPage(seconds: number): void {
		this.track('content', 'time_on_page', { value: seconds });
	}

	/**
	 * Track a search query
	 */
	searchQuery(query: string, resultCount?: number): void {
		// Sanitize query - remove potential PII
		const sanitized = this.sanitizeQuery(query);
		this.track('search', 'search_query', {
			target: sanitized,
			metadata: resultCount !== undefined ? { resultCount } : undefined,
		});
	}

	/**
	 * Track search result click
	 */
	searchResultClick(resultId: string, position?: number): void {
		this.track('search', 'search_result_click', {
			target: resultId,
			value: position,
		});
	}

	/**
	 * Track an error displayed to user
	 */
	errorDisplayed(message: string, errorType?: string, component?: string): void {
		this.track('error', 'error_displayed', {
			target: message,
			metadata: { errorType, component },
		});
	}

	/**
	 * Track a 404 page
	 */
	notFound(requestedUrl: string): void {
		this.track('error', '404_page', {
			target: requestedUrl,
		});
	}

	/**
	 * Track rage clicks (frustration signal)
	 */
	rageClick(target: string, clickCount: number): void {
		this.track('interaction', 'rage_click', {
			target,
			value: clickCount,
		});
	}

	/**
	 * Track form interactions
	 */
	formStart(formId: string): void {
		this.track('interaction', 'form_start', { target: formId });
	}

	formSubmit(formId: string, success: boolean): void {
		this.track('interaction', 'form_submit', {
			target: formId,
			metadata: { success },
		});
	}

	formAbandon(formId: string, lastField?: string, timeSpent?: number): void {
		this.track('interaction', 'form_abandon', {
			target: formId,
			metadata: { lastField, timeSpent },
		});
	}

	/**
	 * Track content copy
	 */
	contentCopy(textLength?: number): void {
		this.track('content', 'content_copy', {
			metadata: textLength ? { textLength } : undefined,
		});
	}

	/**
	 * Track conversion events
	 */
	conversion(action: string, metadata?: Record<string, unknown>): void {
		this.track('conversion', action, { metadata });
	}

	/**
	 * Track Core Web Vitals
	 */
	webVital(
		name: 'lcp' | 'fid' | 'cls' | 'ttfb',
		value: number,
		rating?: 'good' | 'needs-improvement' | 'poor'
	): void {
		this.track('performance', `web_vital_${name}`, {
			value,
			metadata: rating ? { rating } : undefined,
		});
	}

	/**
	 * Flush queued events immediately
	 */
	async flush(): Promise<void> {
		if (this.config.debug) {
			console.log('[Analytics] Flush called, queue length:', this.queue.length);
		}

		// Send session_end event on page unload (only once per session)
		if (
			typeof document !== 'undefined' &&
			document.visibilityState === 'hidden' &&
			!this.sessionEndSent
		) {
			this.sessionEndSent = true;
			const elapsedSeconds = Math.min(
				Math.floor((Date.now() - this.sessionStartedAt) / 1000),
				MAX_SESSION_DURATION_SECONDS
			);
			this.track('navigation', 'session_end', { value: elapsedSeconds });
		}

		if (this.queue.length === 0) return;

		const events = [...this.queue];
		this.queue = [];

		if (this.flushTimer) {
			clearTimeout(this.flushTimer);
			this.flushTimer = null;
		}

		try {
			if (this.config.debug) {
				console.log('[Analytics] Sending', events.length, 'events to', this.config.endpoint);
			}
			await this.sendEvents(events);
			if (this.config.debug) {
				console.log('[Analytics] Events sent successfully');
			}
		} catch (error) {
			if (this.config.debug) {
				console.error('[Analytics] Failed to send events:', error);
			}
			// Silent failure - don't re-queue to prevent infinite loops
		}
	}

	/**
	 * Get current session ID
	 */
	getSessionId(): string {
		return this.sessionId;
	}

	// ===========================================================================
	// PRIVATE METHODS
	// ===========================================================================

	private generateEventId(): string {
		const timestamp = Date.now().toString(36);
		const random = Math.random().toString(36).substring(2, 6);
		return `e_${timestamp}_${random}`;
	}

	private enqueue(event: AnalyticsEvent): void {
		this.queue.push(event);

		if (this.config.debug) {
			console.log('[Analytics] Event queued:', event.action, `(queue: ${this.queue.length}/${this.config.batchSize})`, event);
		}

		// Flush if batch size reached
		if (this.queue.length >= this.config.batchSize) {
			if (this.config.debug) {
				console.log('[Analytics] Batch size reached, triggering flush');
			}
			this.flush();
			return;
		}

		// Set up flush timer if not already running
		if (!this.flushTimer) {
			if (this.config.debug) {
				console.log('[Analytics] Setting flush timer for', this.config.batchTimeout, 'ms');
			}
			this.flushTimer = setTimeout(() => {
				this.flush();
			}, this.config.batchTimeout);
		}
	}

	private async sendEvents(events: AnalyticsEvent[]): Promise<void> {
		if (typeof window === 'undefined') return;

		const batch: EventBatch = {
			events,
			sentAt: new Date().toISOString(),
		};

		// Use sendBeacon for reliability on page unload
		if (navigator.sendBeacon && document.visibilityState === 'hidden') {
			const blob = new Blob([JSON.stringify(batch)], {
				type: 'application/json',
			});
			navigator.sendBeacon(this.config.endpoint, blob);
			return;
		}

		// Use fetch for normal operation
		await fetch(this.config.endpoint, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(batch),
			keepalive: true,
		});
	}

	private sanitizeQuery(query: string): string {
		// Remove potential email addresses
		let sanitized = query.replace(/[\w.-]+@[\w.-]+\.\w+/g, '[email]');
		// Remove potential phone numbers
		sanitized = sanitized.replace(/\d{10,}/g, '[phone]');
		// Remove potential credit card numbers
		sanitized = sanitized.replace(/\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}/g, '[card]');
		// Truncate long queries
		if (sanitized.length > 200) {
			sanitized = sanitized.substring(0, 200) + '...';
		}
		return sanitized;
	}
}

// =============================================================================
// SINGLETON FACTORY
// =============================================================================

let clientInstance: AnalyticsClient | null = null;

/**
 * Initialize the analytics client
 */
export function initAnalytics(config: AnalyticsConfig): AnalyticsClient {
	clientInstance = new AnalyticsClient(config);
	return clientInstance;
}

/**
 * Get the analytics client instance
 */
export function getAnalytics(): AnalyticsClient | null {
	return clientInstance;
}

/**
 * Track an event using the singleton client
 */
export function track(
	category: EventCategory,
	action: string,
	options?: {
		target?: string;
		value?: number;
		metadata?: Record<string, unknown>;
	}
): void {
	clientInstance?.track(category, action, options);
}
