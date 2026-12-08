import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAirtableClient, type ReviewRound } from '$lib/server/airtable';
import {
	getReviewCommentsClient,
	isReviewCommentsEnabled,
	ReviewCommentsError
} from '$lib/server/review-comments';
import { checkReplyGate } from '$lib/server/reply-gate';
import { isAppAssetType } from '$lib/utils/asset-actions';
import { visibleThread } from '$lib/utils/review-decision-summary';
import { creatorReviewStatusLabel, isSilencedReviewStatus } from '$lib/utils/review-status';

import {
	getReviewThreadSupport,
	supportCommentVisible,
	supportDatedVisible,
	SUPPORT_STATUS
} from '$lib/server/review-thread-support';

const MAX_BODY_CHARS = 20_000;
const CHANGES_REQUESTED = '📤Changes Requested';

/** What a creator may know about one review round: no internal status, no reviewer. */
function toCreatorRound(round: ReviewRound, respondedNow = false) {
	return {
		id: round.id,
		versionNumber: round.versionNumber,
		reviewType: round.reviewType ?? null,
		submittedAt: round.submittedAt ?? null,
		status: respondedNow
			? creatorReviewStatusLabel('🔁Response to Review')
			: (creatorReviewStatusLabel(round.rawStatus) ?? 'In Review')
	};
}

async function requireContext(
	locals: App.Locals,
	platform: App.Platform | undefined,
	assetId: string,
	denied: string
) {
	if (!locals.user?.email) throw error(401, 'Unauthorized');
	if (!platform?.env) throw error(500, 'Platform environment not available');

	const comments = getReviewCommentsClient(platform.env);
	if (!comments) throw error(404, 'Review comments are not enabled');

	const airtable = getAirtableClient(platform.env);
	const { asset, isOwner } = await airtable.getAssetForOwner(assetId, locals.user.email);
	if (!asset) throw error(404, 'Asset not found');
	if (!isOwner) throw error(403, denied);
	if (!isReviewCommentsEnabled(platform.env, asset.type)) {
		throw error(404, 'Review comments are not enabled for this asset');
	}

	return { email: locals.user.email, db: platform.env.DB, airtable, comments, asset };
}

function rethrow(err: unknown): never {
	if (err instanceof ReviewCommentsError) {
		// Caller mistakes pass through; anything else is the Worker's problem, not the creator's.
		if (err.status === 400 || err.status === 404) throw error(err.status, err.message);
		console.error('[Review comments] Worker request failed:', err.status, err.message);
		throw error(502, 'Review comments are temporarily unavailable');
	}
	throw err;
}

// GET - Review rounds of the asset and the released comments on them
export const GET: RequestHandler = async ({ params, locals, platform }) => {
	const { email, db, airtable, comments } = await requireContext(
		locals,
		platform,
		params.id,
		'You do not have permission to view this asset'
	);

	try {
		const rounds = await airtable.getReviewRounds(params.id);
		// A restoration applies only while this is still the current round.
		const latest = rounds[0];
		const grant = latest ? await getReviewThreadSupport(db, params.id, latest) : null;
		const [thread, summaries, events] = await Promise.all([
			comments.listForAsset(params.id, email, grant?.versionId),
			comments.listSummariesByAsset(params.id, email),
			comments.listEventsByAsset(params.id, email)
		]);
		const displayedRounds = rounds.map((round) =>
			round.id === grant?.versionId ? { ...round, rawStatus: CHANGES_REQUESTED } : round
		);
		const visible = visibleThread(
			displayedRounds,
			thread.filter(
				(entry) => !grant || entry.versionRef !== grant.versionId || supportCommentVisible(entry, grant)
			),
			summaries.filter(
				(entry) =>
					!grant ||
					entry.versionRef !== grant.versionId ||
					(entry.assetRef === params.id && supportDatedVisible(entry, grant))
			),
			events.filter(
				(entry) => !grant || entry.versionRef !== grant.versionId || supportDatedVisible(entry, grant)
			)
		);
		return json({ ...visible, versions: displayedRounds.map((round) => toCreatorRound(round)) });
	} catch (err) {
		rethrow(err);
	}
};

// POST - Creator reply on one review round of the asset
export const POST: RequestHandler = async ({ params, request, locals, platform }) => {
	const body = (await request.json().catch(() => null)) as {
		versionId?: unknown;
		body?: unknown;
		parentId?: unknown;
	} | null;

	const text = typeof body?.body === 'string' ? body.body.trim() : '';
	if (!text) throw error(400, 'Reply text is required');
	if (text.length > MAX_BODY_CHARS) throw error(400, `Reply exceeds ${MAX_BODY_CHARS} characters`);
	if (typeof body?.versionId !== 'string') throw error(400, 'versionId is required');
	if (body.parentId != null && typeof body.parentId !== 'string') throw error(400, 'Invalid parentId');

	const { email, db, airtable, comments, asset } = await requireContext(
		locals,
		platform,
		params.id,
		'You do not have permission to modify this asset'
	);

	// Ownership of the asset does not cover an arbitrary version id.
	const rounds = await airtable.getReviewRounds(params.id);
	const round = rounds.find((entry) => entry.id === body.versionId);
	if (!round) throw error(404, 'Version not found for this asset');
	// A silent round has no thread the creator can see, so there is nothing to reply to.
	const grant = await getReviewThreadSupport(db, params.id, round);
	if (isSilencedReviewStatus(round.rawStatus) && !grant)
		throw error(404, 'no review thread on this version');

	try {
		if (grant) {
			const [thread, summaries, events] = await Promise.all([
				comments.listForAsset(params.id, email, round.id),
				comments.listSummariesByAsset(params.id, email, true),
				comments.listEventsByAsset(params.id, email, true)
			]);
			// Requeueing must never expose a later reviewer release that remains held.
			if (
				thread.some(
					(entry) =>
						entry.versionRef === round.id &&
						entry.authorRole !== 'creator' &&
						!supportCommentVisible(entry, grant)
				) ||
				[...summaries, ...events].some(
					(entry) => entry.versionRef === round.id && !supportDatedVisible(entry, grant)
				)
			) {
				throw error(409, 'Review thread changed; please contact support');
			}
			if (
				body.parentId &&
				!thread.some((entry) => entry.id === body.parentId && supportCommentVisible(entry, grant))
			) {
				throw error(404, 'Parent comment not found in this review thread');
			}
			const latest = await airtable.getReviewRounds(params.id);
			const current = latest[0];
			const currentGrant =
				current?.id === round.id ? await getReviewThreadSupport(db, params.id, current) : null;
			if (
				currentGrant?.statusModifiedAt !== grant.statusModifiedAt ||
				currentGrant.releasedThrough !== grant.releasedThrough
			) {
				throw error(409, 'Review thread changed; please reload');
			}
		}
		const comment = await comments.reply(params.id, round.id, email, {
			body: text,
			parentId: body.parentId ?? null
		});

		// A reply to requested changes returns the round to the reviewer's queue,
		// as a reply on the Zendesk ticket does. Only the newest round: an older
		// one is superseded, and reopening it would put a dead item in the queue.
		// The reply is stored either way.
		// Reply gate: the Validator must pass again before the round goes back to the queue.
		// A creator reply in a restored conversation is gated like any reply to Changes Requested.
		// With the policy off (the default) this is a no-op. On a hold, the reply stays saved and
		// the round status stays as it is.
		// The gate checks a template's published site, so an App listing is not gated: its reply
		// returns the review to the queue as before.
		const gateReply = async () =>
			isAppAssetType(asset?.type)
				? undefined
				: (
				await checkReplyGate(platform?.env, {
					assetId: params.id,
					websiteUrl: asset?.websiteUrl ?? '',
					expectedSiteId: round.firstSubmittedSiteId,
					categories: round.requestedCategories
				})
			).hold;
		let gate: Awaited<ReturnType<typeof gateReply>>;
		let responded = false;
		if (grant) {
			// The comment is already saved. A failed follow-up read must not ask the owner to send it again.
			try {
				const [current] = await airtable.getReviewRounds(params.id);
				const currentGrant =
					current?.id === round.id ? await getReviewThreadSupport(db, params.id, current) : null;
				if (
					currentGrant?.statusModifiedAt === grant.statusModifiedAt &&
					currentGrant.releasedThrough === grant.releasedThrough
				) {
					gate = await gateReply();
					if (!gate) {
						responded = await airtable.markRoundResponded(round.id, {
							rawStatus: SUPPORT_STATUS,
							statusModifiedAt: grant.statusModifiedAt
						});
					}
				}
			} catch {
				console.error(
					'[Review comments] Reply saved; could not refresh the latest round for requeue',
					round.id
				);
			}
		} else if (round.id === rounds[0]?.id && round.rawStatus.trim() === CHANGES_REQUESTED) {
			gate = await gateReply();
			if (!gate) responded = await airtable.markRoundResponded(round.id);
		}

		return json(
			{
				comment,
				version: toCreatorRound(grant ? { ...round, rawStatus: CHANGES_REQUESTED } : round, responded),
				...(gate ? { gate: { status: gate.status, reason: gate.reason, blocking: gate.blocking, message: gate.message } } : {})
			},
			{ status: 201 }
		);
	} catch (err) {
		rethrow(err);
	}
};
