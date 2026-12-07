import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { invalidateAssetsCache } from '$lib/server/assets-cache';
import { getAirtableClient, type AssetUpdateData } from '$lib/server/airtable';
import { checkReplyGate, effectiveReplyGatePolicy } from '$lib/server/reply-gate';
import { REPLY_GATE_URL_CLEARED_MESSAGE } from '$lib/utils/reply-gate';
import { creatorReviewStatusLabel } from '$lib/utils/review-status';
import { shouldCreateAssetVersionForChanges } from '$lib/utils/asset-version-changes';
import { APP_UPDATE_GUIDANCE, isAppAssetType } from '$lib/utils/asset-actions';
import {
  assetTypeUsesCarouselImages,
  withoutCarouselImagesChange
} from '$lib/utils/carousel-images';
import { sanitizeLongDescriptionHtml } from '@create-something/webflow-dashboard-core/long-description';
import { isAllowedAssetImageUrl } from '@create-something/webflow-dashboard-core/uploads-url';

function assertOptionalString(
  value: unknown,
  message: string
): asserts value is string | undefined {
  if (value !== undefined && typeof value !== 'string') {
    throw error(400, message);
  }
}

function assertOptionalNullableString(
  value: unknown,
  message: string
): asserts value is string | null | undefined {
  if (value !== undefined && value !== null && typeof value !== 'string') {
    throw error(400, message);
  }
}

function assertOptionalStringArray(
  value: unknown,
  message: string
): asserts value is string[] | undefined {
  if (value !== undefined) {
    if (!Array.isArray(value)) {
      throw error(400, message);
    }
    if (value.some((entry) => typeof entry !== 'string')) {
      throw error(400, message);
    }
  }
}

function assertOptionalAssetVersionChanges(
  value: unknown,
  message: string
): asserts value is Record<string, unknown> | string | undefined {
  if (value === undefined) return;
  if (typeof value === 'string') return;
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return;
  throw error(400, message);
}

function validateAssetUpdateBody(body: AssetUpdateData): void {
  assertOptionalString(body.name, 'Name must be a string');
  assertOptionalString(body.description, 'Description must be a string');
  assertOptionalString(body.descriptionShort, 'Short description must be a string');
  assertOptionalString(body.descriptionLongHtml, 'Long description must be a string');
  assertOptionalString(body.websiteUrl, 'Website URL must be a string');
  assertOptionalString(body.previewUrl, 'Preview URL must be a string');
  assertOptionalNullableString(body.thumbnailUrl, 'Thumbnail URL must be a string or null');
  assertOptionalNullableString(
    body.secondaryThumbnailUrl,
    'Secondary thumbnail URL must be a string or null'
  );
  assertOptionalStringArray(
    body.secondaryThumbnails,
    'Secondary thumbnails must be an array of strings'
  );
  assertOptionalStringArray(body.carouselImages, 'Carousel images must be an array of strings');
  assertOptionalString(body.appCapabilities, 'App capabilities must be a string');
  assertOptionalString(body.appInstallUrl, 'App install URL must be a string');
  assertOptionalStringArray(body.appScopes, 'App scopes must be an array of strings');
  assertOptionalString(body.appAvatarAltText, 'App icon alt text must be a string');
  assertOptionalStringArray(body.paymentType, 'Payment types must be an array of strings');
  assertOptionalString(body.visibility, 'Visibility must be a string');
  assertOptionalStringArray(body.appCategory, 'App categories must be an array of strings');
  assertOptionalString(body.creatorName, 'Creator name must be a string');
  assertOptionalString(
    body.creatorWebsite,
    'Creator Webflow account email override must be a string'
  );
  assertOptionalString(body.creatorContactEmail, 'Creator contact email must be a string');
  assertOptionalStringArray(body.appFeaturesOverview, 'App features must be an array of strings');
  assertOptionalString(body.appDeveloperNotes, 'Developer notes must be a string');
  assertOptionalString(body.appAccessCredentials, 'App access credentials must be a string');
  assertOptionalString(body.appVideoUrl, 'App promo video URL must be a string');
  assertOptionalString(body.appDemoVideoUrl, 'App demo video URL must be a string');
  assertOptionalString(body.appPrivacyPolicyUrl, 'Privacy policy URL must be a string');
  assertOptionalString(body.appSupportEmail, 'Support email must be a string');
  assertOptionalString(body.appSupportUrl, 'Support URL must be a string');
  assertOptionalString(body.appTermsUrl, 'Terms URL must be a string');
  assertOptionalStringArray(
    body.appScreenshotAltTexts,
    'App screenshot alt texts must be an array of strings'
  );
  assertOptionalAssetVersionChanges(
    body.assetVersionChanges,
    'Asset version changes must be a structured object or string'
  );
}

/**
 * Asset images are written into Airtable attachment fields, and Airtable
 * fetches whatever URL it is handed. Without this check an authenticated
 * creator could point a listing image at any host and publish content that
 * never passed the type/size/dimension checks in /api/upload.
 */
function assertAssetImageUrls(
  body: AssetUpdateData,
  requestOrigin: string,
  trustedOriginsCsv: string | undefined
): void {
  const reject = (label: string): never => {
    throw error(400, `${label} must be an image uploaded through this dashboard`);
  };

  const assertUrl = (value: string | null | undefined, label: string): void => {
    // Blank clears the image; only real URLs need vetting.
    if (!value) return;
    if (!isAllowedAssetImageUrl(value, requestOrigin, trustedOriginsCsv)) reject(label);
  };

  assertUrl(body.thumbnailUrl, 'Thumbnail');
  assertUrl(body.secondaryThumbnailUrl, 'Secondary thumbnail');
  body.secondaryThumbnails?.forEach((value) => assertUrl(value, 'Secondary thumbnail'));
  body.carouselImages?.forEach((value) => assertUrl(value, 'Carousel image'));
}

function normalizeAssetUpdateBody(body: AssetUpdateData): AssetUpdateData {
  if (body.descriptionLongHtml === undefined) return body;
  return {
    ...body,
    descriptionLongHtml: sanitizeLongDescriptionHtml(body.descriptionLongHtml)
  };
}

/**
 * An app listing changes only through the submission form, where the developer
 * signs in with Webflow and the update becomes a review version. A direct
 * write here would change the review record with no review.
 */
function assertNotApp(asset: { type?: string | null }): void {
  if (isAppAssetType(asset.type)) throw error(409, APP_UPDATE_GUIDANCE);
}

/** Creator-facing review statuses in which a new published URL must pass the reply gate. */
const GATED_ROUND_LABELS = new Set(['Changes Requested', 'Response Received', 'In Review']);

function normalizeUrl(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\/+$/, '').toLowerCase();
}

/**
 * Reply gate for a changed published URL. While a version is in Changes
 * Requested, Response to Review or In Review, the new URL must pass the
 * Validator, so a reply cannot be made to count by pointing the listing at
 * another site, or by clearing the URL. Only the newest round counts. Policy off (the default) = no call, no extra read.
 * Returns the 409 response on a hold, otherwise null.
 */
async function replyGateHoldForUrlChange(
  env: App.Platform['env'],
  airtable: ReturnType<typeof getAirtableClient>,
  assetId: string,
  currentUrl: string | null | undefined,
  nextUrl: string | undefined
): Promise<Response | null> {
  if (effectiveReplyGatePolicy(env, assetId) === 'off') return null;
  // Omitted URL: nothing changes. An empty URL is a change (it clears the site) and is checked below.
  if (nextUrl === undefined || normalizeUrl(nextUrl) === normalizeUrl(currentUrl)) return null;

  // Only the newest round counts: an older round that is still open was superseded.
  const [newest] = await airtable.getReviewRounds(assetId);
  if (!newest || !GATED_ROUND_LABELS.has(creatorReviewStatusLabel(newest.rawStatus) ?? '')) return null;

  // A cleared URL cannot pass the Validator. Under enforce, refuse it like a "no result" hold.
  // Under shadow nothing changes for the creator, so the write goes on.
  if (!nextUrl.trim() && effectiveReplyGatePolicy(env, assetId) !== 'enforce') return null;
  const hold = nextUrl.trim()
    ? (
        await checkReplyGate(env, {
          assetId,
          purpose: 'url',
          websiteUrl: nextUrl.trim(),
          expectedSiteId: newest.firstSubmittedSiteId,
          categories: newest.requestedCategories
        })
      ).hold
    : { status: 'no_result' as const, blocking: [], message: REPLY_GATE_URL_CLEARED_MESSAGE };
  if (!hold) return null;
  return json(
    { message: hold.message, gate: { status: hold.status, reason: hold.reason, blocking: hold.blocking, message: hold.message } },
    { status: 409 }
  );
}

// GET - Fetch single asset
export const GET: RequestHandler = async ({ params, locals, platform }) => {
  if (!locals.user?.email) {
    throw error(401, 'Unauthorized');
  }

  if (!platform?.env) {
    throw error(500, 'Platform environment not available');
  }

  const airtable = getAirtableClient(platform.env);

  // Single Airtable call: fetch the record once, derive both ownership and the asset from it.
  const { asset, isOwner } = await airtable.getAssetForOwner(params.id, locals.user.email);
  if (!asset) {
    throw error(404, 'Asset not found');
  }
  if (!isOwner) {
    throw error(403, 'You do not have permission to view this asset');
  }

  return json({ asset });
};

// PATCH - Update asset (text fields only, legacy)
export const PATCH: RequestHandler = async ({ params, request, locals, platform }) => {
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
    throw error(403, 'You do not have permission to edit this asset');
  }
  assertNotApp(existingAsset);

  const body = normalizeAssetUpdateBody((await request.json()) as AssetUpdateData);
  validateAssetUpdateBody(body);
  const { assetVersionChanges: _assetVersionChanges, ...updateBody } = body;

  const patchHold = await replyGateHoldForUrlChange(
    platform.env,
    airtable,
    params.id,
    existingAsset.websiteUrl,
    updateBody.websiteUrl
  );
  if (patchHold) return patchHold;

  // Check name uniqueness if name is being changed
  if (updateBody.name) {
    const nameCheck = await airtable.checkAssetNameUniqueness(updateBody.name, params.id);
    if (!nameCheck.unique) {
      throw error(400, 'An asset with this name already exists');
    }
  }

  const updatedAsset = await airtable.updateAsset(params.id, updateBody);
  if (!updatedAsset) {
    throw error(500, 'Failed to update asset');
  }

  await invalidateAssetsCache(platform.env.SESSIONS, locals.user.email);

  return json({ asset: updatedAsset });
};

// PUT - Update asset with images
export const PUT: RequestHandler = async ({ params, request, locals, platform, url }) => {
  if (!locals.user?.email) {
    throw error(401, 'Unauthorized');
  }

  if (!platform?.env) {
    throw error(500, 'Platform environment not available');
  }

  const airtable = getAirtableClient(platform.env);

  // Fetch the original record once so version history can keep the pre-change snapshot.
  const { asset: originalAsset, isOwner } = await airtable.getAssetForOwner(
    params.id,
    locals.user.email
  );
  if (!originalAsset) {
    throw error(404, 'Asset not found');
  }
  if (!isOwner) {
    throw error(403, 'You do not have permission to edit this asset');
  }
  assertNotApp(originalAsset);

  const body = normalizeAssetUpdateBody((await request.json()) as AssetUpdateData);
  validateAssetUpdateBody(body);
  assertAssetImageUrls(body, url.origin, platform.env.CSRF_TRUSTED_ORIGINS);
  const { assetVersionChanges: sentVersionChanges, ...updateBody } = body;

  // Template detail pages do not show carousel images. A template save does
  // not write the field and makes no asset version from it, also when an older
  // copy of the dashboard still sends it. The stored images stay as they are.
  let assetVersionChanges = sentVersionChanges;
  if (!assetTypeUsesCarouselImages(originalAsset.type)) {
    delete updateBody.carouselImages;
    assetVersionChanges = withoutCarouselImagesChange(sentVersionChanges);
  }

  const putHold = await replyGateHoldForUrlChange(
    platform.env,
    airtable,
    params.id,
    originalAsset.websiteUrl,
    updateBody.websiteUrl
  );
  if (putHold) return putHold;

  // Check name uniqueness if name is being changed
  if (updateBody.name) {
    const nameCheck = await airtable.checkAssetNameUniqueness(updateBody.name, params.id);
    if (!nameCheck.unique) {
      throw error(400, 'An asset with this name already exists');
    }
  }

  const updatedAsset = await airtable.updateAssetWithImages(params.id, updateBody);
  if (!updatedAsset) {
    throw error(500, 'Failed to update asset');
  }

  let versionWarning: string | undefined;
  if (
    assetVersionChanges !== undefined &&
    shouldCreateAssetVersionForChanges(assetVersionChanges)
  ) {
    const version = await airtable.createAssetVersionFromAsset(
      originalAsset,
      locals.user.email,
      assetVersionChanges
    );
    if (!version) {
      versionWarning = 'Asset updated, but version history could not be recorded.';
    }
  }

  await invalidateAssetsCache(platform.env.SESSIONS, locals.user.email);

  return json({ asset: updatedAsset, versionWarning });
};
