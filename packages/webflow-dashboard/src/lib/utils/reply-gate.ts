/**
 * Reply gate: shared types and the creator-facing texts.
 *
 * A creator reply to Changes Requested returns the version to the review queue
 * only when the Webflow Way Validator passes again (the check runs in the
 * validation worker, GET /app-validator/reply-gate). When it does not pass, the
 * reply is saved and the round status stays as it is.
 */

export type ReplyGateStatus = 'pass' | 'fail' | 'stale' | 'no_result' | 'site_mismatch' | 'unavailable';

export interface ReplyGateItem {
	id: string;
	category: string;
	message: string;
	pages: string[];
}

/** What the creator-facing routes return when a reply or a URL change is held. */
export interface ReplyGateHold {
	status: Exclude<ReplyGateStatus, 'pass'>;
	blocking: ReplyGateItem[];
	message: string;
}

export const REPLY_GATE_STATUSES: readonly ReplyGateStatus[] = ['pass', 'fail', 'stale', 'no_result', 'site_mismatch', 'unavailable'];

/**
 * PENDING OWNER APPROVAL. These five sentences are placeholders. They must not
 * go live (REPLY_GATE_POLICY=enforce) before the owner approves the final text.
 */
export const REPLY_GATE_MESSAGES: Record<Exclude<ReplyGateStatus, 'pass'>, string> = {
	fail: 'Your reply is saved. Before we review your template again, the Webflow Way Validator must pass on your published site for the items the reviewer asked about. Fix the items below, publish your site, run the Validator again, then send a short reply here.',
	stale: 'Your reply is saved. Your site was published after your last Validator run. Run the Validator again on the published site, then send a short reply here.',
	no_result: 'Your reply is saved. We found no Validator run for this site. Run the Validator on the published site, then send a short reply here.',
	site_mismatch: 'Your reply is saved. The published site is not the site you submitted. Use the site from your submission, run the Validator, then send a short reply here.',
	unavailable: 'Your reply is saved. We could not check your Validator result just now. Try again in a few minutes by sending a short reply here.'
};

export function replyGateMessage(status: Exclude<ReplyGateStatus, 'pass'>): string {
	return REPLY_GATE_MESSAGES[status];
}

/** Requested categories as stored in Airtable: a multiple select (array) or comma-separated text. Empty means untagged. */
export function parseRequestedCategories(value: unknown): string[] {
	const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
	const seen = new Set<string>();
	for (const item of items) {
		const text = typeof item === 'string' ? item : (item as { name?: unknown } | null)?.name;
		if (typeof text === 'string' && text.trim()) seen.add(text.trim().toLowerCase());
	}
	return [...seen];
}
