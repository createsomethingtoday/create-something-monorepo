/**
 * Shadow data for `CMS_ITEM_COUNT_BLOCK`. While the variable is off, the finding
 * stays a warning and carries `details.wouldBlock`. One log line per such run
 * carries the issue ID and the run correlation ID, and nothing else (no site
 * name, no URL).
 */
export const CMS_COUNT_ISSUE_ID = 'cms-collection-over-item-limit';

interface IssueWithDetails {
	id: string;
	details?: Record<string, unknown>;
}

/** True when the issue list holds the finding marked as would-block. */
export function cmsCountWouldBlock(issues: IssueWithDetails[] | undefined): boolean {
	return (issues ?? []).some((issue) => issue.id === CMS_COUNT_ISSUE_ID && issue.details?.wouldBlock === true);
}

export async function logCmsCountWouldBlock(
	issues: IssueWithDetails[] | undefined,
	correlationId: string,
	emit: (event: { event: string; correlationId: string; payload: { issueId: string } }) => Promise<void>
): Promise<void> {
	if (cmsCountWouldBlock(issues)) {
		await emit({ event: 'validator.would_block', correlationId, payload: { issueId: CMS_COUNT_ISSUE_ID } });
	}
}
