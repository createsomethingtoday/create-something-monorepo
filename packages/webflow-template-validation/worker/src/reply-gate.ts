/**
 * Reply gate: does the stored Validator run let a creator's reply return a
 * version to the review queue?
 *
 * Pure evaluation. The route in index.ts reads the stored run and the
 * published page, and calls this. Owner rulings:
 * - live rules, but only the categories the reviewer asked for block (a);
 * - no grandfathering (b);
 * - a worker that cannot answer holds the reply (c), decided by the caller;
 * - unused styles and Designer alt text are not part of the gate (e).
 */

import { evaluateRunScope, publishedAfterRun, type RunScopeLike } from '../../shared/published-freshness';
import { compareVersions } from './version-compare';
import { categoriesForIssue, isFormSideIssue, type ReplyGateCategory } from './reply-gate-categories';

/** Failed categories that a stored run keeps in its detail. Same number as getCategoryDetails in index.ts. */
export const STORED_CATEGORY_LIMIT = 10;

export type ReplyGatePolicy = 'off' | 'shadow' | 'enforce';
export type ReplyGateUntagged = 'all' | 'none';
export type ReplyGateStaleReason = 'published_after_run' | 'ruleset_below_minimum';
export type ReplyGateStatus = 'pass' | 'fail' | 'stale' | 'no_result' | 'site_mismatch' | 'unavailable';

export interface ReplyGateItem {
	id: string;
	category: string;
	message: string;
	pages: string[];
}

export interface ReplyGateAnswer {
	status: ReplyGateStatus;
	policy: ReplyGatePolicy;
	decision: 'allow' | 'hold';
	blocking: ReplyGateItem[];
	notBlocking: ReplyGateItem[];
	run: { submittedAt: string; workerVersion: string | null; score: number } | null;
	siteId: string | null;
	lastPublishedAt: string | null;
	/** Why a stale answer is stale. Null for every other status. */
	reason: ReplyGateStaleReason | null;
}

export interface StoredRunLike {
	siteId: string;
	submittedAt: string;
	workerVersion?: string;
	passed?: boolean;
	summary: { passed?: boolean; score?: number; totalErrors?: number; failedCategories?: number };
	failedCategoryDetails?: Array<{
		category?: string;
		issues?: Array<{ id?: string; severity?: string; message?: string; details?: { pages?: string[] } }>;
	}>;
	scope?: RunScopeLike;
}

export function parsePolicy(raw: string | undefined): ReplyGatePolicy {
	const value = raw?.trim().toLowerCase();
	return value === 'shadow' || value === 'enforce' ? value : 'off';
}

/** REPLY_GATE_MIN_RULESET_VERSION. An x.y.z value, or null (unset or not x.y.z) for off. */
export function parseMinRuleset(raw: string | undefined): string | null {
	const value = raw?.trim();
	return value && compareVersions(value, value) === 0 ? value : null;
}

/** True when the run's worker version is below the minimum. A run with no usable version counts as below. */
export function rulesetBelowMinimum(workerVersion: string | undefined, minimum: string | null): boolean {
	if (!minimum) return false;
	const order = workerVersion ? compareVersions(workerVersion.trim(), minimum) : null;
	return order === null || order < 0;
}

export function parseUntagged(raw: string | undefined): ReplyGateUntagged {
	return raw?.trim().toLowerCase() === 'none' ? 'none' : 'all';
}

/** The decision. Only enforce holds, and it holds on any status other than pass. */
export function decide(policy: ReplyGatePolicy, status: ReplyGateStatus): 'allow' | 'hold' {
	return policy === 'enforce' && status !== 'pass' ? 'hold' : 'allow';
}

export function buildAnswer(
	policy: ReplyGatePolicy,
	status: ReplyGateStatus,
	parts: Partial<Pick<ReplyGateAnswer, 'blocking' | 'notBlocking' | 'run' | 'siteId' | 'lastPublishedAt' | 'reason'>> = {}
): ReplyGateAnswer {
	return {
		status,
		policy,
		decision: decide(policy, status),
		blocking: parts.blocking ?? [],
		notBlocking: parts.notBlocking ?? [],
		run: parts.run ?? null,
		siteId: parts.siteId ?? null,
		lastPublishedAt: parts.lastPublishedAt ?? null,
		reason: parts.reason ?? null
	};
}

function errorItems(run: StoredRunLike): ReplyGateItem[] {
	const items: ReplyGateItem[] = [];
	for (const detail of run.failedCategoryDetails ?? []) {
		for (const issue of detail.issues ?? []) {
			if (issue.severity !== 'error') continue;
			const id = issue.id ?? 'unknown';
			if (isFormSideIssue(id)) continue;
			const categories = categoriesForIssue(id);
			items.push({
				id,
				category: categories[0] ?? 'uncategorized',
				message: issue.message ?? id,
				pages: Array.isArray(issue.details?.pages) ? issue.details.pages.filter((page) => typeof page === 'string') : []
			});
		}
	}
	return items;
}

export interface EvaluateInput {
	run: StoredRunLike;
	policy: ReplyGatePolicy;
	untagged: ReplyGateUntagged;
	/** Reviewer categories on the version. Empty means untagged. */
	categories: readonly ReplyGateCategory[];
	lastPublishedAt?: string;
	/** Lowest worker version whose run still counts. Null = off. */
	minRulesetVersion?: string | null;
}

/** Judges a stored run. Site match, missing run and page-read failures are decided by the caller. */
export function evaluateReplyGate(input: EvaluateInput): ReplyGateAnswer {
	const { run, policy, untagged, categories } = input;
	const summary = run.summary ?? {};
	const score = Number(summary.score ?? 0);
	const totalErrors = Number(summary.totalErrors ?? 0);
	const passed = run.passed === true || summary.passed === true;
	const tagged = categories.length > 0;
	const base = {
		run: { submittedAt: run.submittedAt, workerVersion: run.workerVersion ?? null, score },
		siteId: run.siteId,
		lastPublishedAt: input.lastPublishedAt ?? null
	};

	// A run made with older rules says nothing about the current rules: ask for a new run first.
	if (rulesetBelowMinimum(run.workerVersion, input.minRulesetVersion ?? null)) {
		return buildAnswer(policy, 'stale', { ...base, reason: 'ruleset_below_minimum' });
	}

	const blocking: ReplyGateItem[] = [];
	const notBlocking: ReplyGateItem[] = [];
	const errors = errorItems(run);
	const blocks = (id: string) => {
		if (tagged) return categoriesForIssue(id).some((category) => categories.includes(category));
		return untagged === 'all';
	};
	for (const item of errors) (blocks(item.id) ? blocking : notBlocking).push(item);

	// The run must cover all checks and all published pages, whatever the categories.
	const scope = evaluateRunScope(run.scope);
	if (!scope.complete) {
		scope.problems.forEach((message, index) => blocking.push({ id: `run-scope-${index + 1}`, category: 'validator-run', message, pages: [] }));
	}

	// Errors that the stored detail does not explain: block, because the gate cannot sort them into categories.
	// The stored detail keeps at most 10 failed categories (STORED_CATEGORY_LIMIT in index.ts). A run with more
	// failed categories than detail entries lost some errors, which can be in an asked category.
	const details = run.failedCategoryDetails ?? [];
	const listedErrors = details.reduce((total, detail) => total + (detail.issues ?? []).filter((issue) => issue.severity === 'error').length, 0);
	const truncated = details.length >= STORED_CATEGORY_LIMIT && Number(summary.failedCategories ?? 0) > details.length;
	// Untagged with "none" lets errors through, so a gap in the detail cannot matter there.
	const errorsCanBlock = tagged || untagged === 'all';
	const unexplained =
		errorsCanBlock && (truncated || (listedErrors === 0 && (tagged ? totalErrors > 0 : totalErrors > 0 || !passed || score < 100)));
	if (unexplained) {
		blocking.push({ id: 'unclassified-errors', category: 'validator-run', message: 'The stored run reports errors that it does not list.', pages: [] });
	}

	if (blocking.length > 0) return buildAnswer(policy, 'fail', { ...base, blocking, notBlocking });
	if (publishedAfterRun(run.submittedAt, input.lastPublishedAt)) return buildAnswer(policy, 'stale', { ...base, notBlocking, reason: 'published_after_run' });
	return buildAnswer(policy, 'pass', { ...base, notBlocking });
}
