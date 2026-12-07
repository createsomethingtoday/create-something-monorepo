import { describe, expect, it } from 'vitest';
import {
	ISSUE_CATEGORY_MAP,
	REPLY_GATE_CATEGORIES,
	categoriesForIssue,
	isFormSideIssue,
	parseCategories
} from '../src/reply-gate-categories';
import { decide, evaluateReplyGate, parseMinRuleset, parsePolicy, parseUntagged, rulesetBelowMinimum, type StoredRunLike } from '../src/reply-gate';
import { readLastPublishedAt } from '../../shared/published-freshness';

const FULL_SCOPE = { selectedChecks: ['designer', 'assets', 'content', 'accessibility'], pageScope: 'all', publishedChecks: 'full' };

function run(overrides: Partial<StoredRunLike> = {}, errors: Array<{ id: string; pages?: string[] }> = []): StoredRunLike {
	return {
		siteId: 'site_1',
		submittedAt: '2026-12-01T10:00:00.000Z',
		workerVersion: '2.28.0',
		summary: { passed: errors.length === 0, score: errors.length === 0 ? 100 : 90, totalErrors: errors.length },
		failedCategoryDetails: errors.length
			? [{ category: 'Any', issues: errors.map((e) => ({ id: e.id, severity: 'error', message: `Message for ${e.id}`, details: { pages: e.pages } })) }]
			: [],
		scope: FULL_SCOPE,
		...overrides
	};
}

const base = { policy: 'enforce' as const, untagged: 'all' as const, categories: [] as never[] };

describe('reply gate categories', () => {
	it('maps every id to categories from the fixed key list', () => {
		for (const [id, categories] of Object.entries(ISSUE_CATEGORY_MAP)) {
			expect(categories.length, id).toBeGreaterThan(0);
			for (const category of categories) expect(REPLY_GATE_CATEGORIES, id).toContain(category);
		}
	});

	it('keeps the rows the owner approved', () => {
		const approved: Array<[string, string]> = [
			['assets-other-project', 'licenses'],
			['form-default-messages', 'copy'],
			['form-default-names', 'form-labels'],
			['404-navigation', 'links'],
			['trademark-symbols', 'copy'],
			['required-pages.missing-style-guide', 'instructions-changelog'],
			['required-pages.missing-404', 'instructions-changelog'],
			['seo.missing-description', 'seo-title'],
			['missing-description-a1b2c3', 'seo-title'],
			['modes.anything', 'variables'],
			['modes.missing-dark', 'variables'],
			['utility-page-indexable-a1b2c3', 'instructions-changelog']
		];
		for (const [id, category] of approved) expect(categoriesForIssue(id), id).toEqual([category]);
	});

	it('maps the groups the reviewers named', () => {
		expect(categoriesForIssue('licenses-ai-not-identified')).toEqual(['licenses']);
		expect(categoriesForIssue('styles.variable-share')).toEqual(['variables']);
		expect(categoriesForIssue('variables.naming')).toEqual(['variables']);
		expect(categoriesForIssue('seo.missing-og-image-cms')).toEqual(['open-graph']);
		expect(categoriesForIssue('seo.duplicate-title')).toEqual(['seo-title']);
		expect(categoriesForIssue('missing-alt-text')).toEqual(['alt-text']);
		expect(categoriesForIssue('form-labels-missing')).toEqual(['form-labels']);
		expect(categoriesForIssue('images-missing-dimensions')).toEqual(['image-size']);
		expect(categoriesForIssue('default-favicon')).toEqual(['favicon-assets']);
		expect(categoriesForIssue('self-promotion')).toEqual(['self-promotion']);
		expect(categoriesForIssue('seo.home-title-format')).toEqual(['template-name']);
	});

	it('maps the per-page SEO ids of the published-page check (ids end in a page hash)', () => {
		for (const id of ['missing-title-a1b2c3', 'title-too-short-a1b2c3', 'title-too-long-a1b2c3', 'missing-description-a1b2c3', 'description-too-short-a1b2c3', 'description-too-long-a1b2c3']) {
			expect(categoriesForIssue(id), id).toEqual(['seo-title']);
		}
		for (const id of ['og-image-format-a1b2c3', 'missing-opengraph-a1b2c3']) expect(categoriesForIssue(id), id).toEqual(['open-graph']);
		expect(categoriesForIssue('utility-page-indexable-a1b2c3')).toEqual(['instructions-changelog']);
	});

	it('maps custom-code policy ids and their numbered repeats', () => {
		expect(categoriesForIssue('custom-code-external-script-not-allowed')).toEqual(['custom-code']);
		expect(categoriesForIssue('custom-code-external-script-not-allowed-2')).toEqual(['custom-code']);
		expect(categoriesForIssue('custom-code-html-embed-not-allowed-3')).toEqual(['custom-code']);
	});

	it('gives an unknown id no category and treats the form-side ids as outside the gate', () => {
		expect(categoriesForIssue('something-new')).toEqual([]);
		for (const id of ['unused-styles', 'unused-styles-not-counted', 'missing-alt-text-designer']) expect(isFormSideIssue(id)).toBe(true);
		expect(isFormSideIssue('missing-alt-text')).toBe(false);
	});

	it('parses the categories query and drops unknown keys', () => {
		expect(parseCategories('licenses, Copy,nope,licenses')).toEqual(['licenses', 'copy']);
		expect(parseCategories('')).toEqual([]);
		expect(parseCategories(null)).toEqual([]);
	});
});

describe('reply gate evaluation', () => {
	it('passes a clean full run published before the run', () => {
		const answer = evaluateReplyGate({ ...base, run: run(), lastPublishedAt: '2026-12-01T09:00:00.000Z' });
		expect(answer.status).toBe('pass');
		expect(answer.decision).toBe('allow');
		expect(answer.run).toEqual({ submittedAt: '2026-12-01T10:00:00.000Z', workerVersion: '2.28.0', score: 100 });
		expect(answer.siteId).toBe('site_1');
	});

	it('fails on an error in an asked category and lists its pages', () => {
		const answer = evaluateReplyGate({
			...base,
			categories: ['licenses'],
			run: run({}, [{ id: 'licenses-ai-not-identified', pages: ['/licenses'] }, { id: 'missing-alt-text' }])
		});
		expect(answer.status).toBe('fail');
		expect(answer.decision).toBe('hold');
		expect(answer.blocking).toEqual([{ id: 'licenses-ai-not-identified', category: 'licenses', message: 'Message for licenses-ai-not-identified', pages: ['/licenses'] }]);
		expect(answer.notBlocking.map((item) => item.id)).toEqual(['missing-alt-text']);
	});

	it('passes when the errors are only outside the asked categories', () => {
		const answer = evaluateReplyGate({ ...base, categories: ['licenses'], run: run({}, [{ id: 'missing-alt-text' }, { id: 'something-new' }]) });
		expect(answer.status).toBe('pass');
		expect(answer.decision).toBe('allow');
		expect(answer.blocking).toEqual([]);
		expect(answer.notBlocking.map((item) => item.id)).toEqual(['missing-alt-text', 'something-new']);
		expect(answer.notBlocking[1].category).toBe('uncategorized');
	});

	it('blocks on every error for an untagged version with REPLY_GATE_UNTAGGED=all', () => {
		const answer = evaluateReplyGate({ ...base, untagged: 'all', run: run({}, [{ id: 'missing-alt-text' }, { id: 'something-new' }]) });
		expect(answer.status).toBe('fail');
		expect(answer.blocking).toHaveLength(2);
	});

	it('passes an untagged version with REPLY_GATE_UNTAGGED=none and lists the errors as not blocking', () => {
		const answer = evaluateReplyGate({ ...base, untagged: 'none', run: run({}, [{ id: 'missing-alt-text' }]) });
		expect(answer.status).toBe('pass');
		expect(answer.notBlocking).toHaveLength(1);
	});

	it('does not count the form-side checks', () => {
		const answer = evaluateReplyGate({ ...base, run: run({}, [{ id: 'unused-styles' }, { id: 'missing-alt-text-designer' }]) });
		expect(answer.status).toBe('pass');
		expect(answer.blocking).toEqual([]);
		expect(answer.notBlocking).toEqual([]);
	});

	it('is stale when the site was published after the run', () => {
		const answer = evaluateReplyGate({ ...base, run: run(), lastPublishedAt: '2026-12-01T10:00:01.000Z' });
		expect(answer.status).toBe('stale');
		expect(answer.decision).toBe('hold');
		expect(answer.lastPublishedAt).toBe('2026-12-01T10:00:01.000Z');
	});

	it('is not stale when the page shows no publish time, like the form', () => {
		expect(evaluateReplyGate({ ...base, run: run() }).status).toBe('pass');
	});

	it('fails a run that skipped checks, one page only, or no published-site checks, whatever the categories', () => {
		for (const scope of [
			{ ...FULL_SCOPE, selectedChecks: ['designer', 'assets'] },
			{ ...FULL_SCOPE, pageScope: 'current' },
			{ ...FULL_SCOPE, publishedChecks: 'designer-only' }
		]) {
			const answer = evaluateReplyGate({ ...base, categories: ['licenses'], run: run({ scope }) });
			expect(answer.status).toBe('fail');
			expect(answer.blocking[0].category).toBe('validator-run');
		}
	});

	it('treats a run with no recorded scope as a full run', () => {
		expect(evaluateReplyGate({ ...base, run: run({ scope: undefined }) }).status).toBe('pass');
	});

	it('fails closed on errors that the stored detail does not list', () => {
		const unlisted = run({ failedCategoryDetails: [], summary: { passed: false, score: 90, totalErrors: 3 } });
		expect(evaluateReplyGate({ ...base, categories: ['licenses'], run: unlisted }).status).toBe('fail');
		expect(evaluateReplyGate({ ...base, run: unlisted }).blocking[0].id).toBe('unclassified-errors');
		expect(evaluateReplyGate({ ...base, untagged: 'none', run: unlisted }).status).toBe('pass');
	});

	it('fails closed when the stored detail was cut at 10 categories, even if the kept errors are outside the asked categories', () => {
		const kept = Array.from({ length: 10 }, (_, i) => ({ category: `C${i}`, issues: [{ id: 'missing-alt-text', severity: 'error', message: 'm' }] }));
		const cut = run({ failedCategoryDetails: kept, summary: { passed: false, score: 60, totalErrors: 12, failedCategories: 12 } });
		const answer = evaluateReplyGate({ ...base, categories: ['licenses'], run: cut });
		expect(answer.status).toBe('fail');
		expect(answer.blocking.map((item) => item.id)).toEqual(['unclassified-errors']);
		// Untagged with none passes whatever the detail holds.
		expect(evaluateReplyGate({ ...base, untagged: 'none', run: cut }).status).toBe('pass');
		const whole = run({ failedCategoryDetails: kept, summary: { passed: false, score: 60, totalErrors: 10, failedCategories: 10 } });
		expect(evaluateReplyGate({ ...base, categories: ['licenses'], run: whole }).status).toBe('pass');
	});

	it('requires score 100 and passed for an untagged version', () => {
		const answer = evaluateReplyGate({ ...base, run: run({ summary: { passed: true, score: 97, totalErrors: 0 } }) });
		expect(answer.status).toBe('fail');
	});
});

describe('reply gate policy', () => {
	it('reads the policy and defaults to off', () => {
		expect(parsePolicy(undefined)).toBe('off');
		expect(parsePolicy('')).toBe('off');
		expect(parsePolicy('typo')).toBe('off');
		expect(parsePolicy('Shadow')).toBe('shadow');
		expect(parsePolicy('enforce')).toBe('enforce');
		expect(parseUntagged(undefined)).toBe('all');
		expect(parseUntagged('none')).toBe('none');
	});

	it('allows under off and shadow whatever the status, and holds under enforce unless pass', () => {
		for (const status of ['pass', 'fail', 'stale', 'no_result', 'site_mismatch', 'unavailable'] as const) {
			expect(decide('off', status)).toBe('allow');
			expect(decide('shadow', status)).toBe('allow');
			expect(decide('enforce', status)).toBe(status === 'pass' ? 'allow' : 'hold');
		}
	});

	it('computes the status under off', () => {
		const answer = evaluateReplyGate({ ...base, policy: 'off', run: run({}, [{ id: 'missing-alt-text' }]) });
		expect(answer.status).toBe('fail');
		expect(answer.decision).toBe('allow');
		expect(answer.policy).toBe('off');
	});
});

describe('shared freshness', () => {
	it('reads the Last Published comment', () => {
		expect(readLastPublishedAt('<!-- Last Published: Tue Dec 01 2026 10:00:00 GMT+0000 (Coordinated Universal Time) --><html>')).toBe('2026-12-01T10:00:00.000Z');
		expect(readLastPublishedAt('<html></html>')).toBeUndefined();
	});
});

describe('reply gate minimum ruleset version', () => {
	const input = (workerVersion: string | undefined, minRulesetVersion: string | null | undefined, errors: Array<{ id: string }> = []) => ({
		...base,
		run: run({ workerVersion }, errors),
		minRulesetVersion
	});

	it('is stale with reason ruleset_below_minimum when the run is below the minimum', () => {
		const answer = evaluateReplyGate(input('2.28.0', '2.29.0'));
		expect(answer.status).toBe('stale');
		expect(answer.reason).toBe('ruleset_below_minimum');
		expect(answer.decision).toBe('hold');
		expect(answer.blocking).toEqual([]);
		expect(evaluateReplyGate(input('1.99.99', '2.0.0')).reason).toBe('ruleset_below_minimum');
		// 2.9.0 is below 2.10.0: compared as numbers, not text.
		expect(evaluateReplyGate(input('2.9.0', '2.10.0')).status).toBe('stale');
	});

	it('passes a run at the minimum and above it', () => {
		expect(evaluateReplyGate(input('2.29.0', '2.29.0')).status).toBe('pass');
		expect(evaluateReplyGate(input('2.30.0', '2.29.0')).status).toBe('pass');
		expect(evaluateReplyGate(input('3.0.0', '2.29.0')).status).toBe('pass');
		expect(evaluateReplyGate(input('2.29.0', '2.29.0')).reason).toBeNull();
	});

	it('does nothing when the minimum is unset', () => {
		expect(evaluateReplyGate(input('0.0.1', undefined)).status).toBe('pass');
		expect(evaluateReplyGate(input('0.0.1', null)).status).toBe('pass');
		expect(evaluateReplyGate(input(undefined, null)).status).toBe('pass');
	});

	it('counts a run with no usable version as below a set minimum', () => {
		expect(evaluateReplyGate(input(undefined, '2.29.0')).reason).toBe('ruleset_below_minimum');
		expect(evaluateReplyGate(input('not-a-version', '2.29.0')).reason).toBe('ruleset_below_minimum');
	});

	it('asks for a new run before it lists errors of an old run', () => {
		const answer = evaluateReplyGate(input('2.28.0', '2.29.0', [{ id: 'missing-alt-text' }]));
		expect(answer.status).toBe('stale');
		expect(answer.blocking).toEqual([]);
		expect(evaluateReplyGate(input('2.29.0', '2.29.0', [{ id: 'missing-alt-text' }])).status).toBe('fail');
	});

	it('gives the old reason for a publish after the run', () => {
		const answer = evaluateReplyGate({ ...input('2.29.0', '2.29.0'), lastPublishedAt: '2026-12-02T10:00:00.000Z' });
		expect(answer.status).toBe('stale');
		expect(answer.reason).toBe('published_after_run');
	});

	it('reads the setting: x.y.z only, anything else is off', () => {
		expect(parseMinRuleset(' 2.29.0 ')).toBe('2.29.0');
		expect(parseMinRuleset(undefined)).toBeNull();
		expect(parseMinRuleset('')).toBeNull();
		expect(parseMinRuleset('2.29')).toBeNull();
		expect(parseMinRuleset('v2.29.0')).toBeNull();
		expect(rulesetBelowMinimum('1.0.0', null)).toBe(false);
	});
});
