/**
 * Freshness and scope rules for a stored Validator run, shared by the worker.
 *
 * Same rules as the submission form (lib/intake/validator-app.ts:
 * evaluateValidatorRunScope and publishedAfterValidation) and the review MCP
 * (packages/webflow-template-review-mcp/src/submission-gate.ts). The MCP keeps
 * its own copy because its tsconfig has rootDir "src".
 */

export const REQUIRED_VALIDATOR_CHECKS = ['designer', 'assets', 'content'] as const;

const LAST_PUBLISHED_COMMENT = /<!--\s*Last Published:\s*([^>]*?)\s*-->/i;

/** Reads the "Last Published" comment that Webflow writes into published HTML. ISO string, or undefined. */
export function readLastPublishedAt(html: string): string | undefined {
	const match = LAST_PUBLISHED_COMMENT.exec(html);
	if (!match) return undefined;
	const time = Date.parse(match[1].replace(/\s*\([^)]*\)\s*$/, ''));
	return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

/** True when the site was published after the run. Compares exact times, like the form. */
export function publishedAfterRun(runAt: string | undefined, lastPublishedAt: string | undefined): boolean {
	const run = Date.parse(runAt ?? '');
	const published = Date.parse(lastPublishedAt ?? '');
	return Number.isFinite(run) && Number.isFinite(published) && published > run;
}

export interface RunScopeLike {
	selectedChecks?: unknown;
	pageScope?: unknown;
	publishedChecks?: unknown;
}

/** A pass counts only when all checks ran on all published pages. A run with no recorded scope predates scope reporting and counts as full. */
export function evaluateRunScope(scope: RunScopeLike | undefined | null): { complete: boolean; problems: string[] } {
	if (!scope) return { complete: true, problems: [] };
	const problems: string[] = [];
	const selected = Array.isArray(scope.selectedChecks) ? scope.selectedChecks.map((check) => String(check).trim().toLowerCase()) : [];
	const missing = REQUIRED_VALIDATOR_CHECKS.filter((check) => !selected.includes(check));
	if (missing.length > 0) problems.push(`The run skipped check group${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}.`);
	if (scope.pageScope === 'current') problems.push('The run covered the current page only.');
	if (scope.publishedChecks === 'designer-only') problems.push('The run had no published-site checks.');
	return { complete: problems.length === 0, problems };
}
