import { json } from '@sveltejs/kit';
import type { ReviewRound } from './airtable';
import { creatorReviewStatusLabel } from '$lib/utils/review-status';
import {
	REPLY_GATE_STATUSES,
	REPLY_GATE_URL_CLEARED_MESSAGE,
	replyGateMessage,
	type ReplyGateHold,
	type ReplyGateItem,
	type ReplyGateStaleReason,
	type ReplyGateStatus
} from '$lib/utils/reply-gate';

/**
 * Client of the validation worker's reply gate (GET /app-validator/reply-gate).
 *
 * REPLY_GATE_POLICY: unset or "off" = no call, nothing changes. "shadow" = the
 * call is made and logged, and the reply always goes through. "enforce" = a hold
 * from the worker holds the reply, and a worker that cannot answer holds it too
 * (fail closed).
 *
 * REPLY_GATE_ENFORCE_ASSETS (comma list of asset record IDs): while the policy is
 * "shadow", those assets are held like "enforce". With the policy "off" nothing
 * changes, so "off" stays the kill switch. The hold follows the worker's status
 * (any status other than "pass" holds), not its decision, because the worker
 * runs in shadow too.
 */

export type ReplyGatePolicy = 'off' | 'shadow' | 'enforce';

export interface ReplyGateEnv {
	REPLY_GATE_URL?: string;
	/** Secret. Sent in X-Reply-Gate-Token. Never logged. */
	REPLY_GATE_TOKEN?: string;
	REPLY_GATE_POLICY?: string;
	/** Asset record IDs, comma-separated. Enforced while the policy is shadow. */
	REPLY_GATE_ENFORCE_ASSETS?: string;
}

export interface ReplyGateQuery {
	/** Asset record ID. Used for REPLY_GATE_ENFORCE_ASSETS. */
	assetId?: string;
	/** "url" for a published URL change (texts say the changes were not saved). Default "reply". */
	purpose?: 'reply' | 'url';
	websiteUrl: string;
	/** The site ID the version was first submitted with, when known. */
	expectedSiteId?: string;
	/** Categories the reviewer asked for on this version. Empty means untagged. */
	categories?: string[];
}

export interface ReplyGateResult {
	/** True when the reply or change may go on. */
	allow: boolean;
	/** Present only when the gate held. */
	hold?: ReplyGateHold;
}

const GATE_TIMEOUT_MS = 5_000;

export function replyGatePolicy(env: ReplyGateEnv | undefined): ReplyGatePolicy {
	const value = env?.REPLY_GATE_POLICY?.trim().toLowerCase();
	return value === 'shadow' || value === 'enforce' ? value : 'off';
}

/** The policy that applies to one asset: "shadow" becomes "enforce" for an asset on REPLY_GATE_ENFORCE_ASSETS. */
export function effectiveReplyGatePolicy(env: ReplyGateEnv | undefined, assetId?: string): ReplyGatePolicy {
	const policy = replyGatePolicy(env);
	if (policy !== 'shadow' || !assetId) return policy;
	const listed = (env?.REPLY_GATE_ENFORCE_ASSETS ?? '').split(',').map((id) => id.trim()).filter(Boolean);
	return listed.includes(assetId) ? 'enforce' : policy;
}

function isStatus(value: unknown): value is ReplyGateStatus {
	return typeof value === 'string' && (REPLY_GATE_STATUSES as readonly string[]).includes(value);
}

function toItems(value: unknown): ReplyGateItem[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((entry) => {
		const item = entry as Partial<ReplyGateItem> | null;
		if (!item || typeof item.id !== 'string') return [];
		return [
			{
				id: item.id,
				category: typeof item.category === 'string' ? item.category : 'uncategorized',
				message: typeof item.message === 'string' ? item.message : item.id,
				pages: Array.isArray(item.pages) ? item.pages.filter((page): page is string => typeof page === 'string') : []
			}
		];
	});
}

/** Asks the worker. Returns null when it cannot answer (not configured, network, timeout, bad status or body). */
async function askGate(env: ReplyGateEnv, query: ReplyGateQuery): Promise<{ status: ReplyGateStatus; decision: 'allow' | 'hold'; blocking: ReplyGateItem[]; reason?: ReplyGateStaleReason; tagged?: boolean } | null> {
	const base = env.REPLY_GATE_URL?.trim();
	const token = env.REPLY_GATE_TOKEN?.trim();
	if (!base || !token) return null;

	let url: URL;
	try {
		url = new URL('/app-validator/reply-gate', base);
	} catch {
		return null; // a malformed REPLY_GATE_URL is "cannot answer", like a network error
	}
	url.searchParams.set('publishedUrl', query.websiteUrl);
	if (query.expectedSiteId) url.searchParams.set('expectedSiteId', query.expectedSiteId);
	if (query.categories?.length) url.searchParams.set('categories', query.categories.join(','));

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), GATE_TIMEOUT_MS);
	try {
		const response = await fetch(url, {
			headers: { 'X-Reply-Gate-Token': token, Accept: 'application/json' },
			signal: controller.signal
		});
		if (!response.ok) return null;
		const data = (await response.json()) as { status?: unknown; decision?: unknown; blocking?: unknown; reason?: unknown; tagged?: unknown };
		if (!isStatus(data.status) || (data.decision !== 'allow' && data.decision !== 'hold')) return null;
		return {
			status: data.status,
			decision: data.decision,
			blocking: toItems(data.blocking),
			...(data.reason === 'published_after_run' || data.reason === 'ruleset_below_minimum' ? { reason: data.reason } : {}),
			...(typeof data.tagged === 'boolean' ? { tagged: data.tagged } : {})
		};
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Checks the reply gate for a published site. Never throws.
 * Off: allows without a call. Shadow: calls, logs, allows. Enforce (policy, or
 * an asset on REPLY_GATE_ENFORCE_ASSETS under shadow): holds on any status other
 * than pass, and on no answer (status unavailable).
 */
async function checkReplyGateUnsafe(env: ReplyGateEnv | undefined, query: ReplyGateQuery): Promise<ReplyGateResult> {
	const policy = effectiveReplyGatePolicy(env, query.assetId);
	if (!env || policy === 'off') return { allow: true };

	const answer = await askGate(env, query);
	if (policy === 'shadow') {
		console.log('[Reply gate] shadow', answer ? `${answer.status} (worker decision: ${answer.decision})` : 'no answer');
		return { allow: true };
	}

	if (answer?.status === 'pass') return { allow: true };
	// No answer holds as "unavailable". A hold always carries a text a creator can read.
	const status: Exclude<ReplyGateStatus, 'pass'> = answer ? (answer.status as Exclude<ReplyGateStatus, 'pass'>) : 'unavailable';
	const tagged = answer?.tagged ?? (query.categories?.length ?? 0) > 0;
	const reason = status === 'stale' ? answer?.reason : undefined;
	return {
		allow: false,
		hold: { status, ...(reason ? { reason } : {}), blocking: answer?.blocking ?? [], message: replyGateMessage(status, { tagged, reason, purpose: query.purpose }) }
	};
}

/**
 * The public entry. A setting that cannot be read (a malformed URL, a value of
 * the wrong type) never fails or changes a reply: off and shadow log it and go on
 * as before, enforce treats it as "unavailable" (a hold).
 */
export async function checkReplyGate(env: ReplyGateEnv | undefined, query: ReplyGateQuery): Promise<ReplyGateResult> {
	try {
		return await checkReplyGateUnsafe(env, query);
	} catch (error) {
		console.error('[Reply gate] setting error:', error instanceof Error ? error.message : 'unknown');
		let policy: ReplyGatePolicy = 'off';
		try {
			policy = effectiveReplyGatePolicy(env, query.assetId);
		} catch {
			policy = replyGatePolicy(env);
		}
		if (policy !== 'enforce') return { allow: true };
		return {
			allow: false,
			hold: { status: 'unavailable', blocking: [], message: replyGateMessage('unavailable', { purpose: query.purpose }) }
		};
	}
}

/** Creator-facing review statuses in which a new published URL must pass the reply gate. */
const GATED_ROUND_LABELS = new Set(['Changes Requested', 'Response Received', 'In Review']);

function normalizeUrl(value: string | null | undefined): string {
	return (value ?? '').trim().replace(/\/+$/, '').toLowerCase();
}

/**
 * The one URL gate for every path that writes a template's published URL
 * (dashboard PUT and PATCH, creator API PATCH). While the newest version is in
 * Changes Requested, Response to Review or In Review, the new URL must pass the
 * Validator, so a reply cannot be made to count by pointing the listing at
 * another site, or by clearing the URL. Only the newest round counts.
 * Policy off (the default) = no call, no extra read. Under shadow, only an asset
 * on REPLY_GATE_ENFORCE_ASSETS is held. Returns the hold, or null to go on.
 */
export async function replyGateUrlChangeHold(
	env: ReplyGateEnv | undefined,
	airtable: { getReviewRounds(assetId: string): Promise<ReviewRound[]> },
	assetId: string,
	currentUrl: string | null | undefined,
	nextUrl: string | undefined
): Promise<ReplyGateHold | null> {
	const policy = effectiveReplyGatePolicy(env, assetId);
	if (policy === 'off') return null;
	// Omitted URL: nothing changes. An empty URL is a change (it clears the site) and is checked below.
	if (nextUrl === undefined || normalizeUrl(nextUrl) === normalizeUrl(currentUrl)) return null;

	// Only the newest round counts: an older round that is still open was superseded.
	const [newest] = await airtable.getReviewRounds(assetId);
	if (!newest || !GATED_ROUND_LABELS.has(creatorReviewStatusLabel(newest.rawStatus) ?? '')) return null;

	// A cleared URL cannot pass the Validator. Under enforce, refuse it like a "no result" hold.
	// Under shadow nothing changes for the creator, so the write goes on.
	if (!nextUrl.trim() && policy !== 'enforce') return null;
	if (!nextUrl.trim()) {
		return { status: 'no_result', blocking: [], message: REPLY_GATE_URL_CLEARED_MESSAGE };
	}
	const { hold } = await checkReplyGate(env, {
		assetId,
		purpose: 'url',
		websiteUrl: nextUrl.trim(),
		expectedSiteId: newest.firstSubmittedSiteId,
		categories: newest.requestedCategories
	});
	return hold ?? null;
}

/** The 409 a held URL change gets on the dashboard routes. The message is the gate text. */
export function replyGateHoldResponse(hold: ReplyGateHold): Response {
	return json(
		{ message: hold.message, gate: { status: hold.status, reason: hold.reason, blocking: hold.blocking, message: hold.message } },
		{ status: 409 }
	);
}
