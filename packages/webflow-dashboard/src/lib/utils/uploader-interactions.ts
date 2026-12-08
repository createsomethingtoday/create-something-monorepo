export type UploadQueueStatus = 'pending' | 'uploading' | 'complete' | 'error';

export interface UploadQueueLike {
	status: UploadQueueStatus;
}

export function isSingleUploadInteractive(options: {
	disabled: boolean;
	isUploading: boolean;
}): boolean {
	return !options.disabled && !options.isUploading;
}

/**
 * An upload still occupies a slot only while it is queued or in flight.
 *
 * `complete` items do NOT count: the uploaded URL is appended to `value` in the
 * same tick the status flips, so the item and its URL would be double-counted
 * during the ~1s window before the completed entry is purged from the queue.
 * `error` items never reserved a slot to begin with.
 */
export function isUploadInFlight(item: UploadQueueLike): boolean {
	return item.status === 'pending' || item.status === 'uploading';
}

export function hasUploadWork(items: UploadQueueLike[]): boolean {
	return items.some(isUploadInFlight);
}

export function countReservedCarouselSlots(items: UploadQueueLike[]): number {
	return items.filter(isUploadInFlight).length;
}

/**
 * Assign a thumbnail URL at `index` without leaving array holes.
 *
 * Writing past the end of a copied array produces a SPARSE array. `Array.some`
 * skips holes, so the server's `assertOptionalStringArray` guard passes, but
 * `JSON.stringify` serializes each hole as `null` and the request is rejected
 * with a 400. Compacting matches the delete branch's `filter` semantics and
 * never sends blank strings to the API.
 */
export function setThumbnailUrlAtIndex(urls: string[], index: number, url: string): string[] {
	const nextUrls = [...urls];
	nextUrls[index] = url;
	return nextUrls.filter((entry) => typeof entry === 'string' && entry.length > 0);
}

export function getRemainingCarouselSlots(options: {
	uploadedCount: number;
	maxImages: number;
	queue: UploadQueueLike[];
}): number {
	return Math.max(0, options.maxImages - options.uploadedCount - countReservedCarouselSlots(options.queue));
}

export function canAcceptCarouselFiles(options: {
	disabled: boolean;
	uploadedCount: number;
	maxImages: number;
	queue: UploadQueueLike[];
}): boolean {
	return (
		!options.disabled &&
		getRemainingCarouselSlots({
			uploadedCount: options.uploadedCount,
			maxImages: options.maxImages,
			queue: options.queue
		}) > 0
	);
}

/** The thumbnail maker setting of a listing, as the edit form knows it. */
export type ThumbnailMakerSetting = 'unknown' | 'on' | 'off';

/**
 * Template thumbnails come from the thumbnail options only: the edit form shows
 * the two images with no upload control. The upload control stays for other
 * asset types, and for a template only when the maker is off (then there are
 * no options to choose from). While the setting is not known, a template shows
 * no upload control.
 */
export function isThumbnailOptionsOnly(assetType: string, maker: ThumbnailMakerSetting): boolean {
	return assetType === 'Template' && maker !== 'off';
}
