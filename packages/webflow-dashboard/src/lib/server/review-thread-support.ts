import type { ReviewRound } from './airtable';
import type { DecisionSummary, ReviewComment, ReviewEvent } from './review-comments';

export const SUPPORT_STATUS = '📤Changes Requested (No Notification)';
export interface ReviewThreadSupport {
	assetId: string;
	versionId: string;
	statusModifiedAt: string;
	releasedThrough: string;
}
const timestamp = (value: unknown): value is string =>
	typeof value === 'string' && Number.isFinite(Date.parse(value));

/** A support exception is data, bound to one unchanged status on one version. */
export async function getReviewThreadSupport(
	db: D1Database,
	assetId: string,
	round: ReviewRound
): Promise<ReviewThreadSupport | null> {
	if (round.rawStatus !== SUPPORT_STATUS || !timestamp(round.statusModifiedAt)) return null;
	try {
		const grant = await db
			.prepare(
				`SELECT asset_id AS assetId, version_id AS versionId,
			status_modified_at AS statusModifiedAt, released_through AS releasedThrough
			FROM review_thread_restorations WHERE asset_id = ? AND version_id = ?`
			)
			.bind(assetId, round.id)
			.first<ReviewThreadSupport>();
		return grant &&
			grant.assetId === assetId &&
			grant.versionId === round.id &&
			grant.statusModifiedAt === round.statusModifiedAt &&
			timestamp(grant.releasedThrough) &&
			Date.parse(grant.releasedThrough) <= Date.parse(grant.statusModifiedAt)
			? grant
			: null;
	} catch {
		return null;
	} // Missing or malformed support data never opens a silent round.
}

export function supportCommentVisible(comment: ReviewComment, grant: ReviewThreadSupport): boolean {
	if (
		comment.assetRef !== grant.assetId ||
		comment.versionRef !== grant.versionId ||
		comment.visibility !== 'released'
	)
		return false;
	const cutoff = Date.parse(grant.releasedThrough);
	return comment.authorRole === 'creator'
		? timestamp(comment.createdAt) // The client separately checks that this is the current owner's reply.
		: timestamp(comment.releasedAt) &&
				timestamp(comment.createdAt) &&
				Date.parse(comment.releasedAt) <= cutoff &&
				Date.parse(comment.createdAt) <= cutoff;
}
export function supportDatedVisible(
	entry: DecisionSummary | ReviewEvent,
	grant: ReviewThreadSupport
): boolean {
	const at = 'setAt' in entry ? entry.setAt : entry.occurredAt;
	return timestamp(at) && Date.parse(at) <= Date.parse(grant.releasedThrough);
}
