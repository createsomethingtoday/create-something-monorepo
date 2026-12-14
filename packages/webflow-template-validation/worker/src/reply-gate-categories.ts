/**
 * Reviewer categories for Validator issue IDs, used by the reply gate.
 *
 * A reviewer who asks for changes tags the version with the categories of the
 * items to fix. The gate blocks a reply only on errors in those categories.
 * An ID that is not in this table has no category: it blocks an untagged
 * version (REPLY_GATE_UNTAGGED=all) and never a tagged one.
 *
 * The owner approved the rows marked "approved" (judgment calls that were open before).
 */

export const REPLY_GATE_CATEGORIES = [
	'licenses',
	'copy',
	'variables',
	'instructions-changelog',
	'custom-code',
	'logos',
	'seo-title',
	'links',
	'alt-text',
	'cms-items',
	'image-size',
	'form-labels',
	'favicon-assets',
	'self-promotion',
	'open-graph',
	'unused-styles',
	'template-name'
] as const;

export type ReplyGateCategory = (typeof REPLY_GATE_CATEGORIES)[number];

/** One table: Validator issue ID -> reviewer categories. Prefix rules follow below. */
export const ISSUE_CATEGORY_MAP: Readonly<Record<string, readonly ReplyGateCategory[]>> = {
	// Review-note checks (BLOCKING ids and the warning ids that share the table)
	'links-placeholder-href': ['links'],
	'links-placeholder-social': ['links'],
	'links-own-domain-absolute': ['links'],
	'links-other-webflow-site': ['links'],
	'links-internal-not-found': ['links'],
	'cms-collection-over-item-limit': ['cms-items'],
	'changelog-future-date': ['instructions-changelog'],
	'powered-by-webflow-target': ['logos'],
	'gsap-interactions-instructions-page': ['instructions-changelog'],
	'licenses-asset-type-not-listed': ['licenses'],
	'licenses-flaticon-attribution': ['licenses'],
	'licenses-ai-not-identified': ['licenses'],
	'licenses-ai-source-unclear': ['licenses'],
	'assets-other-project': ['licenses'], // approved: asset provenance

	// Reviewer standards
	'form-default-messages': ['copy'], // approved
	'form-default-names': ['form-labels'], // approved
	'404-navigation': ['links'], // approved
	'licenses-link': ['licenses'],
	'default-favicon': ['favicon-assets'],
	'trademark-symbols': ['copy'], // approved
	'self-promotion': ['self-promotion'],
	'licenses-boilerplate': ['licenses'],
	'gsap-instructions-page': ['instructions-changelog'],
	'powered-by-webflow': ['logos'],
	'font-license-missing': ['licenses'],

	// Content and accessibility
	'lorem-ipsum-detected': ['copy'],
	'placeholder-content-detected': ['copy'],
	'webflow-default-content': ['copy'],
	'insufficient-content': ['copy'],
	'broken-links-detected': ['links'],
	'no-external-links': ['links'],
	'excessive-external-links': ['links'],
	'required-pages-not-linked': ['links'],
	'nav-duplicate-links': ['links'],
	'missing-alt-text': ['alt-text'],
	'missing-alt-text-critical': ['alt-text'],
	'form-labels-missing': ['form-labels'],
	'images-missing-dimensions': ['image-size'],

	// Assets
	'assets-above-compression-target': ['image-size'],
	'assets-extremely-large': ['image-size'],
	'assets-not-optimized': ['image-size'],

	// Designer data
	'styles.variable-share': ['variables'],
	'styles.static-values-not-linked': ['variables'],
	'required-pages.missing-changelog': ['instructions-changelog'],
	'required-pages.missing-license': ['licenses'],
	'required-pages.missing-style-guide': ['instructions-changelog'], // approved
	'required-pages.missing-404': ['instructions-changelog'], // approved
	'seo.missing-title': ['seo-title'],
	'seo.title-too-long': ['seo-title'],
	'seo.duplicate-title': ['seo-title'],
	'seo.page-title-format': ['seo-title'],
	'seo.home-title-format': ['template-name'],
	'seo.missing-description': ['seo-title'], // approved: no separate description key
	'seo.duplicate-description': ['seo-title'],
	'seo.description-too-long': ['seo-title'],
	'seo.description-too-short': ['seo-title'],
	'seo.data-unavailable': ['seo-title'],
	'seo.missing-og-image-home': ['open-graph'],
	'seo.missing-og-image-cms': ['open-graph']
};

/** Prefix rules for ID families (variables.*, modes.*, custom-code-*, and the per-page SEO ids). */
const PREFIX_CATEGORIES: ReadonlyArray<readonly [string, readonly ReplyGateCategory[]]> = [
	['variables.', ['variables']],
	['modes.', ['variables']], // approved
	['custom-code-', ['custom-code']],
	// Published-page SEO checks (content-validator generateSEOIssues): the ID ends in a hash of the page URL.
	['missing-title-', ['seo-title']],
	['title-too-short-', ['seo-title']],
	['title-too-long-', ['seo-title']],
	['missing-description-', ['seo-title']], // approved: no separate description key
	['description-too-short-', ['seo-title']],
	['description-too-long-', ['seo-title']],
	['og-image-format-', ['open-graph']],
	['missing-opengraph-', ['open-graph']],
	['utility-page-indexable-', ['instructions-changelog']] // approved: noindex on the Licenses and Changelog pages
];

/**
 * Checks that come from the form-side call (POST /unused-styles): unused styles and Designer alt text.
 * Owner ruling: not part of the gate. They never block and are not listed.
 */
export const FORM_SIDE_ISSUE_IDS: ReadonlySet<string> = new Set([
	'unused-styles',
	'unused-styles-not-counted',
	'unused-styles-preview-link-invalid',
	'unused-styles-preview-link-expired',
	'missing-alt-text-designer'
]);

/** Custom-code ids repeat as "<policy>-2", "<policy>-3". The suffix does not change the category. */
function baseIssueId(id: string): string {
	return id.replace(/^(custom-code-[a-z-]+?)-\d+$/, '$1');
}

export function isFormSideIssue(id: string): boolean {
	return FORM_SIDE_ISSUE_IDS.has(id);
}

export function categoriesForIssue(id: string): readonly ReplyGateCategory[] {
	const base = baseIssueId(id);
	const direct = ISSUE_CATEGORY_MAP[base];
	if (direct) return direct;
	for (const [prefix, categories] of PREFIX_CATEGORIES) if (base.startsWith(prefix)) return categories;
	return [];
}

export function isReplyGateCategory(value: string): value is ReplyGateCategory {
	return (REPLY_GATE_CATEGORIES as readonly string[]).includes(value);
}

/** Reads the categories query value. Unknown keys are dropped. Empty result means untagged. */
export function parseCategories(raw: string | null | undefined): ReplyGateCategory[] {
	if (!raw) return [];
	const found = raw
		.split(',')
		.map((item) => item.trim().toLowerCase())
		.filter(isReplyGateCategory);
	return Array.from(new Set(found));
}
