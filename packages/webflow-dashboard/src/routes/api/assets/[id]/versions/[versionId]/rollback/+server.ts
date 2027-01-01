import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAirtableClient } from '$lib/server/airtable';
import { replyGateHoldResponse, replyGateUrlChangeHold } from '$lib/server/reply-gate';
import { invalidateAssetsCache } from '$lib/server/assets-cache';
import { APP_UPDATE_GUIDANCE, isAppAssetType } from '$lib/utils/asset-actions';
import { REPLY_GATE_URL_CLEARED_MESSAGE, REPLY_GATE_URL_ROLLBACK_NO_URL_MESSAGE } from '$lib/utils/reply-gate';

// POST - Rollback to a specific version
export const POST: RequestHandler = async ({ params, locals, platform }) => {
	if (!locals.user?.email) {
		throw error(401, 'Unauthorized');
	}

	if (!platform?.env) {
		throw error(500, 'Platform environment not available');
	}

	const airtable = getAirtableClient(platform.env);

	// Verify ownership
	const { asset: existingAsset, isOwner } = await airtable.getAssetForOwner(
		params.id,
		locals.user.email
	);
	if (!existingAsset) {
		throw error(404, 'Asset not found');
	}
	if (!isOwner) {
		throw error(403, 'You do not have permission to modify this asset');
	}
	// A rollback rewrites the listing, so apps are excluded like any other direct write.
	if (isAppAssetType(existingAsset.type)) {
		throw error(409, APP_UPDATE_GUIDANCE);
	}

	// A listing-edit version records what changed, not a full snapshot, so it
	// cannot be restored. Say so instead of failing as a server error.
	const version = await airtable.getAssetVersion(params.versionId);
	if (!version || version.assetId !== params.id) {
		throw error(404, 'Version not found for this asset');
	}
	if (!version.snapshot) {
		throw error(409, 'This version has no stored snapshot to roll back to');
	}

	// A rollback writes the stored URL back, so it passes the same URL gate as a URL edit.
	// A null URL in the snapshot clears the site. A snapshot with no URL field leaves it alone.
	const snapshotUrl = version.snapshot.websiteUrl;
	const rollbackHold = await replyGateUrlChangeHold(
		platform.env,
		airtable,
		params.id,
		existingAsset.websiteUrl,
		snapshotUrl === undefined ? undefined : (snapshotUrl ?? '')
	);
	if (rollbackHold) {
		// An empty snapshot URL is held as a cleared URL. On this route it gets its own text, not the edit text.
		const message =
			rollbackHold.message === REPLY_GATE_URL_CLEARED_MESSAGE ? REPLY_GATE_URL_ROLLBACK_NO_URL_MESSAGE : rollbackHold.message;
		return replyGateHoldResponse({ ...rollbackHold, message });
	}

	const asset = await airtable.rollbackAssetToVersion(
		params.id,
		params.versionId,
		locals.user.email
	);

	if (!asset) {
		throw error(500, 'Failed to rollback asset');
	}

	await invalidateAssetsCache(platform.env.SESSIONS, locals.user.email);

	return json({ asset, success: true });
};
