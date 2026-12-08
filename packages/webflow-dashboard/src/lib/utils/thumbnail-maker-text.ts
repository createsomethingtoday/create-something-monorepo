/**
 * Creator text of the thumbnail maker ("make options from my published site").
 * One place, so the wording can be reviewed and changed without a search.
 */

export const THUMBNAIL_MAKER_TEXT = {
	button: 'Make options from my published site',
	buttonAgain: 'Make the options again',
	help: 'We open your published template site and make thumbnail options from it: a main image and a hover image in up to 4 styles. Nothing is uploaded until you choose.',
	working: 'Making your options. This takes about 30 seconds.',
	pickMain: 'Main image',
	pickHover: 'Hover image',
	viewLarger: 'View larger',
	close: 'Close',
	hasNote: 'Has a note',
	selected: 'Selected',
	use: 'Use these two images',
	using: 'Adding the images...',
	used: 'Both images are added. Save your changes to use them on your listing.',
	choose: 'Choose one main image and one hover image.',
	pinnedWarning:
		'Your page holds an element in place while the page scrolls (for example a sticky image). It can show twice in this image. Look at the image before you use it.',
	imagesWarning: 'Some images on your page were not loaded in this image. Look at the image before you use it.',
	failed: 'We could not make options from your site. Try again later, or open a support ticket.',
	redirect: 'Your published site redirects to another address, so we could not open it. Remove the redirect and try again, or open a support ticket.',
	busy: 'Your last run is not finished. Wait a moment, then try again.',
	noAddress: 'Options need the published webflow.io address of this template (https://your-site.webflow.io).',
	expired: 'These options are no longer stored. Make them again.',
	uploadFailed: 'We could not add the images. Your listing is not changed. Try again later, or open a support ticket.',
	unavailable: 'Thumbnail options are not available now. Try again later, or open a support ticket.',
	// Shown where the upload control was: template thumbnails come from the options only.
	optionsOnly: 'Template thumbnails come from the thumbnail options. You cannot upload your own image.',
	optionsOnlyEmpty: 'No image yet. Choose one from the thumbnail options.',
	hoverLabel: 'Secondary Thumbnail Image',
	hoverDescription: 'The hover image that you choose in the thumbnail options.'
} as const;

/** The text for the limit, with the wait in whole minutes. */
export function thumbnailLimitText(retryAfterSeconds: number | undefined): string {
	const minutes = Math.max(1, Math.ceil((retryAfterSeconds ?? 60) / 60));
	return `You reached the limit of runs for now. Try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`;
}

/** The text for one warning of one file. */
export function thumbnailWarningText(warning: { code: string; message: string }): string {
	if (warning.code.startsWith('PINNED_ELEMENT')) return THUMBNAIL_MAKER_TEXT.pinnedWarning;
	if (warning.code === 'IMAGES_NOT_LOADED') return THUMBNAIL_MAKER_TEXT.imagesWarning;
	return warning.message;
}

/** The text for a failed start or a failed run, by its code. */
export function thumbnailErrorText(code: string | undefined, retryAfterSeconds?: number): string {
	switch (code) {
		case 'LIMIT_REACHED':
			return thumbnailLimitText(retryAfterSeconds);
		case 'RUN_IN_PROGRESS':
			return THUMBNAIL_MAKER_TEXT.busy;
		case 'REDIRECT_NOT_ALLOWED':
			return THUMBNAIL_MAKER_TEXT.redirect;
		case 'ADDRESS_NOT_ALLOWED':
		case 'NO_PUBLISHED_ADDRESS':
			return THUMBNAIL_MAKER_TEXT.noAddress;
		case 'EXPIRED':
			return THUMBNAIL_MAKER_TEXT.expired;
		case 'DISABLED':
		case 'UNAVAILABLE':
			return THUMBNAIL_MAKER_TEXT.unavailable;
		default:
			return THUMBNAIL_MAKER_TEXT.failed;
	}
}

export const OPTION_LABELS: Record<string, string> = {
	'full-bleed': 'Full bleed',
	'framed-tone': 'Framed, page tone',
	'framed-accent': 'Framed, accent colour',
	'framed-gradient': 'Framed, gradient'
};
