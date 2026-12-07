/**
 * Shadow data for `CMS_OG_IMAGE_BLOCK`. While the variable is off, the finding
 * stays a warning, and the Designer check marks it `details.wouldBlock` when the
 * linked-page rule would make it an error. One log line per such run carries the
 * issue ID and the run correlation ID, and nothing else (no site name, no URL).
 */
export const CMS_OG_ISSUE_ID = 'seo.missing-og-image-cms';

interface CategoryWithIssues {
	issues?: Array<{ id: string; details?: Record<string, unknown> }>;
}

/** Issue IDs in a Designer result that would block if the variable were on. */
export function cmsOgWouldBlockIssueIds(categories: CategoryWithIssues[] | undefined): string[] {
	const ids = (categories ?? []).flatMap((category) =>
		(category.issues ?? []).filter((issue) => issue.id === CMS_OG_ISSUE_ID && issue.details?.wouldBlock === true).map((issue) => issue.id)
	);
	return [...new Set(ids)];
}

export async function logCmsOgWouldBlock(
	categories: CategoryWithIssues[] | undefined,
	correlationId: string,
	emit: (event: { event: string; correlationId: string; payload: { issueId: string } }) => Promise<void>
): Promise<void> {
	for (const issueId of cmsOgWouldBlockIssueIds(categories)) {
		await emit({ event: 'validator.would_block', correlationId, payload: { issueId } });
	}
}
