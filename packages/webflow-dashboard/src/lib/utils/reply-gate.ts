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
	/** Why a stale answer is stale. */
	reason?: ReplyGateStaleReason;
	blocking: ReplyGateItem[];
	message: string;
}

export type ReplyGateStaleReason = 'published_after_run' | 'ruleset_below_minimum';

export const REPLY_GATE_STATUSES: readonly ReplyGateStatus[] = ['pass', 'fail', 'stale', 'no_result', 'site_mismatch', 'unavailable'];

/**
 * PENDING OWNER APPROVAL. These sentences must not go live
 * (REPLY_GATE_POLICY=enforce, or REPLY_GATE_ENFORCE_ASSETS) before the owner
 * approves the final text. The list of errors follows the fail texts in the card.
 */
export const REPLY_GATE_MESSAGES: Record<Exclude<ReplyGateStatus, 'pass'>, string> = {
	fail: 'Your reply is saved. Before we review your template again, the Webflow Way Validator must pass on your published site for the items the reviewer asked about. Fix the items below, publish your site, run the Validator again, then send a short reply here.',
	stale: 'Your reply is saved. Your site was published after your last Validator run. Run the Validator again on the published site, then send a short reply here.',
	no_result: 'Your reply is saved. We found no Validator run for this site. Run the Validator on the published site, then send a short reply here.',
	site_mismatch: 'Your reply is saved. The published site is not the site you submitted. Use the site from your submission, run the Validator, then send a short reply here.',
	unavailable: 'Your reply is saved. We could not check your Validator result just now. Try again in a few minutes by sending a short reply here.'
};

/** A version with no reviewer categories: every error blocks. */
export const REPLY_GATE_UNTAGGED_FAIL_MESSAGE =
	'Your reply is saved. Before we review your template again, the Webflow Way Validator must pass on your published site with no errors. Fix the items below, publish your site, run the Validator again, then send a short reply here.';

/** The last run was made with rules older than REPLY_GATE_MIN_RULESET_VERSION. */
export const REPLY_GATE_STALE_RULESET_MESSAGE = 'Your reply is saved. Your last Validator run is older than the current rules. Run the Validator again on the published site, then send a short reply here.';

/**
 * NOT YET APPROVED. The same statuses, for a published URL change on the asset
 * edit routes. The whole update is refused and nothing is saved there (no reply
 * text exists on those routes), so the creator saves the change again.
 */
export const REPLY_GATE_URL_MESSAGES: Record<Exclude<ReplyGateStatus, 'pass'>, string> = {
	fail: 'Your change was not saved. Before we accept a new site URL, the Webflow Way Validator must pass on that published site. Fix the items below, run the Validator again, then send your change again.',
	stale: 'Your change was not saved. That site was published after its last Validator run. Run the Validator again on the published site, then send your change again.',
	no_result: 'Your change was not saved. We found no Validator run for that site. Run the Validator on the published site, then send your change again.',
	site_mismatch: 'Your change was not saved. That site is not the site you submitted. Use the site from your submission, run the Validator, then send your change again.',
	unavailable: 'Your change was not saved. We could not check your Validator result just now. Try again in a few minutes.'
};
export const REPLY_GATE_URL_UNTAGGED_FAIL_MESSAGE = REPLY_GATE_URL_MESSAGES.fail;
export const REPLY_GATE_URL_STALE_RULESET_MESSAGE =
	'Your change was not saved. The last Validator run for that site is older than the current rules. Run the Validator again on the published site, then send your change again.';
export const REPLY_GATE_URL_CLEARED_MESSAGE =
	'Your change was not saved. While your template is in review, the published site URL cannot be empty. Enter the URL of your published site, then send your change again.';
export const REPLY_GATE_URL_ROLLBACK_NO_URL_MESSAGE =
	'Your change was not saved. That saved version has no site URL, so restoring it cannot change your published site URL while your template is in review. Enter the URL of your published site in the listing form, then restore the version again.';

export interface ReplyGateMessageOptions {
	/** "url": a published URL change on the asset edit routes. Default "reply". */
	purpose?: 'reply' | 'url';
	/** The version has reviewer categories. Default true (the original fail text). */
	tagged?: boolean;
	reason?: ReplyGateStaleReason | null;
}

export function replyGateMessage(status: Exclude<ReplyGateStatus, 'pass'>, options: ReplyGateMessageOptions = {}): string {
	const url = options.purpose === 'url';
	if (status === 'fail' && options.tagged === false) return url ? REPLY_GATE_URL_UNTAGGED_FAIL_MESSAGE : REPLY_GATE_UNTAGGED_FAIL_MESSAGE;
	if (status === 'stale' && options.reason === 'ruleset_below_minimum') return url ? REPLY_GATE_URL_STALE_RULESET_MESSAGE : REPLY_GATE_STALE_RULESET_MESSAGE;
	return (url ? REPLY_GATE_URL_MESSAGES : REPLY_GATE_MESSAGES)[status];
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
