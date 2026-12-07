import {
	REPLY_GATE_STATUSES,
	replyGateMessage,
	type ReplyGateHold,
	type ReplyGateItem,
	type ReplyGateStatus
} from '$lib/utils/reply-gate';

/**
 * Client of the validation worker's reply gate (GET /app-validator/reply-gate).
 *
 * REPLY_GATE_POLICY: unset or "off" = no call, nothing changes. "shadow" = the
 * call is made and logged, and the reply always goes through. "enforce" = a hold
 * from the worker holds the reply, and a worker that cannot answer holds it too
 * (fail closed).
 */

export type ReplyGatePolicy = 'off' | 'shadow' | 'enforce';

export interface ReplyGateEnv {
	REPLY_GATE_URL?: string;
	/** Secret. Sent in X-Reply-Gate-Token. Never logged. */
	REPLY_GATE_TOKEN?: string;
	REPLY_GATE_POLICY?: string;
}

export interface ReplyGateQuery {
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
async function askGate(env: ReplyGateEnv, query: ReplyGateQuery): Promise<{ status: ReplyGateStatus; decision: 'allow' | 'hold'; blocking: ReplyGateItem[] } | null> {
	const base = env.REPLY_GATE_URL?.trim();
	const token = env.REPLY_GATE_TOKEN?.trim();
	if (!base || !token) return null;

	const url = new URL('/app-validator/reply-gate', base);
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
		const data = (await response.json()) as { status?: unknown; decision?: unknown; blocking?: unknown };
		if (!isStatus(data.status) || (data.decision !== 'allow' && data.decision !== 'hold')) return null;
		return { status: data.status, decision: data.decision, blocking: toItems(data.blocking) };
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Checks the reply gate for a published site. Never throws.
 * Off: allows without a call. Shadow: calls, logs, allows. Enforce: holds on
 * the worker's "hold", and on no answer (status unavailable).
 */
export async function checkReplyGate(env: ReplyGateEnv | undefined, query: ReplyGateQuery): Promise<ReplyGateResult> {
	const policy = replyGatePolicy(env);
	if (!env || policy === 'off') return { allow: true };

	const answer = await askGate(env, query);
	if (policy === 'shadow') {
		console.log('[Reply gate] shadow', answer ? `${answer.status} (worker decision: ${answer.decision})` : 'no answer');
		return { allow: true };
	}

	const status: ReplyGateStatus = answer?.status ?? 'unavailable';
	const hold = answer ? answer.decision === 'hold' : true;
	if (!hold) return { allow: true };
	// A hold always carries a reason a creator can read. "pass" with a hold cannot come from the worker; treat it as unavailable.
	const holdStatus = status === 'pass' ? 'unavailable' : status;
	return { allow: false, hold: { status: holdStatus, blocking: answer?.blocking ?? [], message: replyGateMessage(holdStatus) } };
}
