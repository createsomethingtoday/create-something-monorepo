/**
 * Consent State Management
 *
 * GDPR-compliant consent tracking for authenticated users.
 * Anonymous analytics don't require consent (no PII collected).
 * Authenticated users can opt-out of analytics tracking.
 *
 * Storage: localStorage (cs_consent)
 * Format: { analytics: boolean, timestamp: string }
 *
 * Philosophy: Privacy is not a feature—it's respect for the user's autonomy.
 *
 * @packageDocumentation
 */

// =============================================================================
// TYPES
// =============================================================================

export interface ConsentState {
	/** Whether user has consented to analytics tracking */
	analytics: boolean;
	/** ISO timestamp of when consent was given/updated */
	timestamp: string;
}

export interface ConsentSyncResult {
	success: boolean;
	synced: boolean;
	error?: string;
}

// =============================================================================
// CONSTANTS
// =============================================================================

/** localStorage key for consent state */
export const CONSENT_STORAGE_KEY = 'cs_consent';

/** localStorage key for cookie consent state */
export const COOKIE_CONSENT_STORAGE_KEY = 'cs_cookie_consent';

/** Default consent state (opted in by default, as per common practice) */
const DEFAULT_CONSENT: ConsentState = {
	analytics: true,
	timestamp: new Date().toISOString(),
};

// =============================================================================
// COOKIE CONSENT TYPES
// =============================================================================

export type CookieConsentStatus = 'pending' | 'accepted';

export interface CookieConsentState {
	/** Status of cookie consent */
	status: CookieConsentStatus;
	/** ISO timestamp of when consent was given */
	timestamp: string;
}

// =============================================================================
// LOCAL STORAGE OPERATIONS
// =============================================================================

/**
 * Get current consent state from localStorage
 *
 * @returns ConsentState or null if not set
 */
export function getConsentState(): ConsentState | null {
	if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
		return null;
	}

	try {
		const stored = localStorage.getItem(CONSENT_STORAGE_KEY);
		if (!stored) return null;

		const parsed = JSON.parse(stored) as ConsentState;

		// Validate structure
		if (typeof parsed.analytics !== 'boolean' || typeof parsed.timestamp !== 'string') {
			console.warn('[Consent] Invalid consent state in localStorage, clearing');
			localStorage.removeItem(CONSENT_STORAGE_KEY);
			return null;
		}

		return parsed;
	} catch (error) {
		console.warn('[Consent] Failed to parse consent state:', error);
		return null;
	}
}

/**
 * Set consent state in localStorage
 *
 * @param state - The consent state to save
 */
export function setConsentState(state: ConsentState): void {
	if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
		return;
	}

	try {
		localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(state));
	} catch (error) {
		console.error('[Consent] Failed to save consent state:', error);
	}
}

/**
 * Update analytics consent
 *
 * @param analytics - Whether to enable analytics
 * @returns The new consent state
 */
export function updateAnalyticsConsent(analytics: boolean): ConsentState {
	const state: ConsentState = {
		analytics,
		timestamp: new Date().toISOString(),
	};
	setConsentState(state);
	return state;
}

/**
 * Clear consent state from localStorage
 */
export function clearConsentState(): void {
	if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
		return;
	}

	try {
		localStorage.removeItem(CONSENT_STORAGE_KEY);
	} catch (error) {
		console.error('[Consent] Failed to clear consent state:', error);
	}
}

// =============================================================================
// CONSENT CHECKS
// =============================================================================

/**
 * Check if user has given analytics consent
 *
 * For unauthenticated users: Always returns true (anonymous analytics allowed)
 * For authenticated users: Checks localStorage consent state
 *
 * @param isAuthenticated - Whether the user is authenticated
 * @returns true if analytics tracking is allowed
 */
export function hasAnalyticsConsent(isAuthenticated: boolean): boolean {
	const state = getConsentState();

	// Honor explicit opt-out for both anonymous and authenticated visitors.
	if (state) {
		return state.analytics;
	}

	// No explicit choice recorded — default to opted in (anonymous cookieless analytics)
	if (!isAuthenticated) {
		return true;
	}

	return true;
}

/**
 * Initialize consent state if not present
 * Called when user logs in to ensure consent state exists
 *
 * @param analyticsOptOut - User's opt-out preference from identity-worker
 * @returns The consent state
 */
export function initializeConsent(analyticsOptOut?: boolean): ConsentState {
	const existing = getConsentState();

	if (existing) {
		return existing;
	}

	// Create default consent state
	// If user has opt-out set in their profile, respect that
	const state: ConsentState = {
		analytics: analyticsOptOut === undefined ? true : !analyticsOptOut,
		timestamp: new Date().toISOString(),
	};

	setConsentState(state);
	return state;
}

// =============================================================================
// SYNC WITH IDENTITY WORKER
// =============================================================================

/**
 * Sync local consent state with identity-worker
 *
 * Called when:
 * 1. User changes consent preference locally
 * 2. User logs in (to pull server-side preference)
 *
 * @param accessToken - The user's access token for authentication
 * @param analytics - The analytics consent value to sync
 * @returns Sync result
 */
export async function syncConsentWithServer(
	accessToken: string,
	analytics: boolean
): Promise<ConsentSyncResult> {
	try {
		const response = await fetch('https://id.createsomething.space/v1/users/me/analytics', {
			method: 'PATCH',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${accessToken}`,
			},
			body: JSON.stringify({ analytics_opt_out: !analytics }),
		});

		if (!response.ok) {
			const error = await response.json().catch(() => ({ message: 'Unknown error' }));
			return {
				success: false,
				synced: false,
				error: (error as { message?: string }).message || 'Sync failed',
			};
		}

		return {
			success: true,
			synced: true,
		};
	} catch (error) {
		return {
			success: false,
			synced: false,
			error: error instanceof Error ? error.message : 'Network error',
		};
	}
}

/**
 * Update consent and optionally sync with server
 *
 * @param analytics - New analytics consent value
 * @param accessToken - Optional access token for server sync
 * @returns The new consent state and sync result
 */
export async function updateAndSyncConsent(
	analytics: boolean,
	accessToken?: string
): Promise<{ state: ConsentState; sync: ConsentSyncResult | null }> {
	// Update local state first
	const state = updateAnalyticsConsent(analytics);

	// Sync with server if authenticated
	let sync: ConsentSyncResult | null = null;
	if (accessToken) {
		sync = await syncConsentWithServer(accessToken, analytics);
	}

	return { state, sync };
}

// =============================================================================
// BROWSER DETECTION
// =============================================================================

/**
 * Check if Do Not Track or Global Privacy Control is enabled in browser.
 * DNT/GPC is always respected regardless of consent state.
 */
export function isDNTEnabled(): boolean {
	if (typeof window === 'undefined' || typeof navigator === 'undefined') {
		return false;
	}

	return (
		navigator.doNotTrack === '1' ||
		(window as unknown as { doNotTrack?: string }).doNotTrack === '1' ||
		(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true
	);
}

/**
 * Check if analytics should be tracked for the current user
 *
 * This is the main function to call before tracking any event.
 * It checks:
 * 1. Browser DNT setting (always respected)
 * 2. User consent state (for authenticated users)
 *
 * @param isAuthenticated - Whether the user is authenticated
 * @returns true if tracking is allowed
 */
export function shouldTrackAnalytics(isAuthenticated: boolean): boolean {
	// DNT always takes precedence
	if (isDNTEnabled()) {
		return false;
	}

	// Check consent for authenticated users
	return hasAnalyticsConsent(isAuthenticated);
}

// =============================================================================
// COOKIE CONSENT OPERATIONS
// =============================================================================

/**
 * Get current cookie consent state from localStorage
 *
 * @returns CookieConsentState or null if not set
 */
export function getCookieConsentState(): CookieConsentState | null {
	if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
		return null;
	}

	try {
		const stored = localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
		if (!stored) return null;

		const parsed = JSON.parse(stored) as CookieConsentState;

		// Validate structure
		if (
			(parsed.status !== 'pending' && parsed.status !== 'accepted') ||
			typeof parsed.timestamp !== 'string'
		) {
			console.warn('[CookieConsent] Invalid consent state in localStorage, clearing');
			localStorage.removeItem(COOKIE_CONSENT_STORAGE_KEY);
			return null;
		}

		return parsed;
	} catch (error) {
		console.warn('[CookieConsent] Failed to parse consent state:', error);
		return null;
	}
}

/**
 * Set cookie consent state in localStorage
 *
 * @param state - The cookie consent state to save
 */
export function setCookieConsentState(state: CookieConsentState): void {
	if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
		return;
	}

	try {
		localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, JSON.stringify(state));
	} catch (error) {
		console.error('[CookieConsent] Failed to save consent state:', error);
	}
}

/**
 * Accept cookie consent for authentication cookies
 *
 * @returns The new consent state
 */
export function acceptCookieConsent(): CookieConsentState {
	const state: CookieConsentState = {
		status: 'accepted',
		timestamp: new Date().toISOString(),
	};
	setCookieConsentState(state);
	return state;
}

/**
 * Check if user has accepted cookie consent
 *
 * @returns true if cookies can be set
 */
export function hasCookieConsent(): boolean {
	const state = getCookieConsentState();
	return state?.status === 'accepted';
}

/**
 * Check if cookie consent is pending (user hasn't interacted with banner)
 *
 * @returns true if consent is pending or not set
 */
export function isCookieConsentPending(): boolean {
	const state = getCookieConsentState();
	return state === null || state.status === 'pending';
}

/**
 * Clear cookie consent state from localStorage
 */
export function clearCookieConsentState(): void {
	if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
		return;
	}

	try {
		localStorage.removeItem(COOKIE_CONSENT_STORAGE_KEY);
	} catch (error) {
		console.error('[CookieConsent] Failed to clear consent state:', error);
	}
}
