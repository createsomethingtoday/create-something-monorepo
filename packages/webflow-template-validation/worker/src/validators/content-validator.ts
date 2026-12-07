/**
 * Content Validator - Comprehensive content analysis for Webflow templates
 *
 * Validates:
 * - Lorem Ipsum and placeholder text detection
 * - Heading hierarchy (H1-H6 structure)
 * - Alt text coverage and appropriateness
 * - Content quality and consistency
 */

import {
	ContentAnalysisResult,
	ValidationIssue,
	AnalyzedPage,
	HeadingHierarchy,
	ParsedHTML,
	PageSEOData,
	LinkAnalysis,
	ContentQualityAnalysis,
	ValidationOptions,
	ReviewerPageAudit
} from '../types';
import {
	collectClassUsage,
	createClassUsage,
	findUnusedStyles,
	generateUnusedStyleIssues,
	MIN_PAGES_FOR_UNUSED_STYLES,
	uncrawledItemPages,
	type ClassUsage
} from './unused-styles';
import { adjustUnusedStyles, expiredPreviewLinkIssue, generateDesignerUnusedStyleIssues, loadPreviewSiteData, parsePreviewLink, type UnusedStylesPolicy } from './designer-unused-styles';
import { auditDesignerAltText, auditDesignerAltTextOtherPages, generateDesignerAltTextIssues, generateDesignerAltTextOtherPagesIssues } from './designer-alt-text';
import { fetchHTML, isPlatformManagedHeading, parseHTML } from '../utils/fetch-utils';
import { analyzeHeadingSequence, extractDocumentOutline, visibleOutlineHeadings } from '../utils/document-outline';
import { isWebflowGeneratedVideoPosterSource } from '../utils/asset-utils';
import { hasTemplateTitleSuffix } from '../utils/template-title';
import { imageSpaceReserved, loadPageStyles, type PageStyles, type StyledNode } from './image-reserved-space';
import { auditFontLicenses } from './font-licenses';
import { auditVariableShare } from './variable-share';
import {
	REVIEWER_UTILITY_PATHS,
	auditReviewerStandards,
	generateReviewerStandardIssues,
	parseRenderedElements,
	type MarkupNode
} from './reviewer-standards';
import { generateReviewNoteIssues, uncheckedInternalTargets } from './review-note-checks';
import { isLicensesPath } from '../utils/licenses-path';

const LOREM_IPSUM_PATTERNS = [
	/lorem\s+ipsum/i,
	/dolor\s+sit\s+amet/i,
	/consectetur\s+adipiscing/i,
	/sed\s+do\s+eiusmod/i,
	/tempor\s+incididunt/i,
	/ut\s+labore\s+et\s+dolore/i,
	/mauris\s+blandit\s+aliquet/i,
	/suspendisse\s+potenti/i,
	/vestibulum\s+ante\s+ipsum/i,
	/faucibus\s+orci\s+luctus/i
];

const PLACEHOLDER_PATTERNS = [
	/your\s+(text|content|heading|title|description|story|message)\s+here/i,
	/placeholder\s+(text|content|image|description)/i,
	/sample\s+(text|content|description|heading)/i,
	/dummy\s+(text|content|data|info)/i,
	/type\s+here/i,
	/headline\s+goes\s+here/i,
	/subtitle\s+goes\s+here/i,
	/description\s+goes\s+here/i,
	/add\s+your\s+(text|content|description|story)/i,
	/click\s+to\s+edit/i,
	/edit\s+this\s+(text|content)/i,
	/replace\s+this\s+(text|content)/i,
	/example\s+(text|content|description)/i,
	/write\s+your\s+(text|content|description)/i,
	/enter\s+your\s+(text|content|description)/i,
	/\[your\s+(text|content|title|name)\]/i,
	/\{your\s+(text|content|title|name)\}/i,
	/change\s+this\s+(text|content)/i,
	/default\s+(text|content|description)/i,
	/template\s+(text|content|description)/i
];

const GENERIC_CONTENT_PATTERNS = [
	/^(text|content|heading|title|description)$/i,
	/^(item\s+\d+|section\s+\d+|page\s+\d+)$/i,
	/^(test|testing|demo|example)$/i,
	/^(coming\s+soon|under\s+construction|work\s+in\s+progress)$/i,
	/^(todo|fixme|update|change)$/i
];

const WEBFLOW_DEFAULT_PATTERNS = [
	/this\s+is\s+some\s+text\s+inside\s+of\s+a\s+div\s+block/i,
	/this\s+is\s+a\s+paragraph/i,
	/link\s+text/i,
	/button\s+text/i,
	/heading\s+\d+/i,
	/rich\s+text\s+element/i,
	/text\s+block/i
];

const UTILITY_PAGE_PLACEHOLDER_ALLOWED_SLUGS = new Set([
	'/401',
	'/404',
	'/changelog',
	'/info/changelog',
	'/info/license',
	'/info/licenses',
	'/info/licensing',
	'/info/style-guide',
	'/info/utilities',
	'/info/utility',
	'/instructions',
	'/license',
	'/licenses',
	'/licensing',
	'/password',
	'/search',
	'/style-guide',
	'/utilities',
	'/utility'
]);

const UTILITY_PAGE_PLACEHOLDER_ALLOWED_PREFIXES = [
	'/info/utilities/',
	'/info/utility/',
	'/utilities/',
	'/utility/'
];

type ImageAltDetail = {
	src: string;
	context: string;
	selector?: string;
};

type HeadingSkipTransition = NonNullable<HeadingHierarchy['skippedLevelTransitions']>[number];

type HeadingIssueDetail = {
	page: string;
	pageUrl: string;
	issue: string;
	issueType: 'multiple_h1' | 'missing_h1' | 'skipped_level';
	h1Count?: number;
	fromLevel?: number;
	toLevel?: number;
	fromPosition?: number;
	toPosition?: number;
	fromText?: string;
	toText?: string;
	missingLevel?: number;
	headingSequence?: string;
};

const SEARCH_TEXT_IGNORE_SELECTORS = [
	'script',
	'style',
	'noscript',
	'template',
	'input',
	'textarea',
	'select',
	'[role="search"]',
	'[data-wf-search]',
	'[data-wf-search-results]',
	'[data-search-result]',
	'.w-search',
	'.w-search-results',
	'.w-search-result',
	'.search-results',
	'.search-result',
	'.search-snippet',
	'.search-summary',
	'.search-description'
];

const SEARCH_TEXT_CONTAINER_ATTRIBUTE_PATTERN =
	/\s(?:class|id|role|aria-label|data-[A-Za-z0-9_-]+)=["'][^"']*(?:w-search|search-results?|search-snippet|search-summary|search-description|wf-search)[^"']*["']/i;

const VIDEO_FALLBACK_ANCESTOR_SELECTOR = [
	'.w-background-video',
	'.w-video',
	'[data-video-urls]',
	'[data-video-url]',
	'[data-poster-url]'
].join(', ');

function normalizeSlugForComparison(slugOrUrl: string): string | null {
	if (!slugOrUrl) return null;
	let s = String(slugOrUrl).trim();
	if (!s) return null;

	// If a full URL is provided, compare by pathname.
	try {
		if (/^https?:\/\//i.test(s)) {
			s = new URL(s).pathname || '';
		}
	} catch { /* ignore */ }

	if (!s.startsWith('/')) s = `/${s}`;
	if (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);

	const lower = s.toLowerCase();
	if (lower === '/' || lower === '') return null; // root/non-excludable
	return lower;
}

function getExcludedSlugSet(options?: ValidationOptions): Set<string> {
	const set = new Set<string>();
	const slugs = options?.excludePageSlugs;
	if (!Array.isArray(slugs)) return set;

	for (const slug of slugs) {
		const norm = normalizeSlugForComparison(typeof slug === 'string' ? slug : '');
		if (norm) set.add(norm);
	}

	return set;
}

export async function validateContent(
	siteUrl: string,
	pageSlugs?: string[],
	options?: ValidationOptions
): Promise<ContentAnalysisResult> {
	console.log(`Starting content validation for ${siteUrl}`);

	try {
		const resolvedChecks = options?.contentChecks;
		const pageScope = options?.pageScope || 'all';
		const excludedSlugs = getExcludedSlugSet(options);

		// Current page only: analyze just the target slug (or homepage fallback).
		if (pageScope === 'current') {
			const currentSlug = (options?.currentPageSlug || '').trim();
			const normalizedCurrentSlug = normalizeSlugForComparison(currentSlug);
			if (normalizedCurrentSlug && excludedSlugs.has(normalizedCurrentSlug)) {
				return {
					issues: [{
						id: 'content-excluded-page',
						category: 'Content & Accessibility',
						severity: 'warning',
						message: `Skipped content validation for excluded page: ${normalizedCurrentSlug}`,
						description: 'This page was excluded from content validation.',
						howToFix: 'Disable Style Guide exclusion (or remove this slug from excludePageSlugs) to validate it.'
					}],
					stats: {
						totalPages: 0,
						pagesWithLoremIpsum: 0,
						headingHierarchyErrors: 0,
						altTextCoverage: 0,
						seoComplianceScore: 0,
						pagesWithSEOIssues: 0,
						averageContentScore: 0,
						pagesWithContentIssues: 0,
						totalLinks: 0,
						totalBrokenLinks: 0,
						averageLinksPerPage: 0
					},
					pages: []
				};
			}
			const pageUrl = currentSlug && currentSlug !== '/' ? new URL(currentSlug.startsWith('/') ? currentSlug : `/${currentSlug}`, siteUrl).href : siteUrl;

			const htmlResult = await fetchHTML(pageUrl);
			const parsedHTML = parseHTML(htmlResult.html);
			const pageAnalysis = await analyzePage(pageUrl, parsedHTML);

			const issues = [
				...generateContentIssues([pageAnalysis], resolvedChecks),
				...generateReviewerStandardIssues(pageAnalysis.reviewerAudit ? [pageAnalysis.reviewerAudit] : []),
				...generateReviewNoteIssues(pageAnalysis.reviewerAudit ? [pageAnalysis.reviewerAudit] : [])
			];
			dropReviewNoteData(pageAnalysis.reviewerAudit ? [pageAnalysis.reviewerAudit] : []);
			const stats = calculateContentStats([pageAnalysis]);

			return { issues, stats, pages: [pageAnalysis] };
		}

		// Default: homepage + additional pages (provided slugs or discovery)
		const classUsage = createClassUsage();
		const htmlResult = await fetchHTML(siteUrl);
		const parsedHTML = parseHTML(htmlResult.html);
		const pageAnalysis = await analyzePage(siteUrl, parsedHTML, classUsage);

		const maxPages = typeof options?.maxPages === 'number' && Number.isFinite(options.maxPages)
			? Math.max(1, Math.floor(options.maxPages))
			: undefined;
		const maxAdditionalPages = maxPages ? Math.max(0, maxPages - 1) : undefined;

		const filteredPageSlugs = Array.isArray(pageSlugs) && excludedSlugs.size > 0
			? pageSlugs.filter(slug => {
				const norm = normalizeSlugForComparison(slug);
				return !(norm && excludedSlugs.has(norm));
			})
			: pageSlugs;

		const additionalPages = maxAdditionalPages === 0
			? []
			: await discoverAdditionalPages(parsedHTML, siteUrl, filteredPageSlugs, maxAdditionalPages, excludedSlugs, classUsage);

		// The page list from the Designer has no CMS item pages, and only an
		// item page shows what a CMS template renders: its images, its SEO
		// fields and its Open Graph image. A page limit cuts the run short, so
		// a limited run reads no item pages.
		const itemPages = maxPages === undefined
			? await analyzeItemPageSample(siteUrl, classUsage, [pageAnalysis, ...additionalPages].map(page => page.url), excludedSlugs)
			: [];

		const combinedPages = [pageAnalysis, ...additionalPages, ...itemPages];
		const allPages = excludedSlugs.size > 0
			? combinedPages.filter(p => {
				const norm = normalizeSlugForComparison(p.url);
				return !(norm && excludedSlugs.has(norm));
			})
			: combinedPages;

		// Generate content validation issues. The reviewer standards also read
		// the utility pages, which the crawl does not always reach.
		const utility = await auditUtilityPages(siteUrl, allPages, excludedSlugs, classUsage);
		const reviewerAudits = [...allPages.flatMap(page => (page.reviewerAudit ? [page.reviewerAudit] : [])), ...utility.audits];
		// A page limit cuts the run short, so a limited run asks for no link targets.
		const notFoundTargets = maxPages === undefined ? await findMissingInternalTargets(siteUrl, reviewerAudits, excludedSlugs) : [];
		// An expired preview link gives no Designer answer. The published
		// pages are compared as before; the policy can also ask for a new link.
		const auditFromDesignerOrPublishedPages = async (): Promise<ValidationIssue[]> => {
			const designer = await auditDesignerUnusedStyles(options?.previewUrl, options?.previewSiteDataPath, { scripts: classUsage.scriptText, elementIds: classUsage.elementIds }, options?.unusedStylesPolicy);
			// The same site data shows which images have no alt text and are not decorative.
			// A published page shows an empty alt attribute for both, so only this source can tell.
			const altText = resolvedChecks?.altText !== false ? designerAltTextIssues(designer.siteData, options?.designerAltTextBlock === true) : [];
			if (designer.issues) return [...designer.issues, ...altText];
			const published = maxPages === undefined && options?.pageListComplete === true && Array.isArray(pageSlugs) && pageSlugs.length > 0
				? await auditUnusedStyles(siteUrl, classUsage, excludedSlugs, allPages.map(page => page.url), options?.unusedStylesPolicy?.publishedLimit)
				: [];
			const expired = (designer.expired || designer.notALink) && options?.unusedStylesPolicy?.expiredLink === 'block' ? [expiredPreviewLinkIssue(designer.notALink === true)] : [];
			return [...expired, ...published, ...altText];
		};
		const issues = [
			...generateContentIssues(allPages, resolvedChecks),
			...generateReviewerStandardIssues(reviewerAudits, { missingPaths: utility.missingPaths }),
			...generateReviewNoteIssues(reviewerAudits, { missingPaths: utility.missingPaths, notFoundTargets }),
			// The check needs every static page. Only the page list from the
			// Designer gives that: a list from a sitemap or from links can be
			// cut short, and a page limit cuts any list. A style on a page that
			// was not read is not unused.
			// With a preview link, the Designer's site data gives the Clean
			// up list and no page list is necessary.
			// The font check and the Variable share both read the site stylesheet. They run
			// at the same time, so a stylesheet that does not answer costs one timeout, not two.
			// The share blocks only when the worker variable turns the block on.
			...(await Promise.all([
				auditFontLicenses(siteUrl, classUsage.stylesheetUrls),
				auditVariableShare(classUsage.stylesheetUrls, options?.variableShareBlock === true)
			])).flat(),
			...(await auditFromDesignerOrPublishedPages())
		];

		// The Designer's CMS Open Graph check joins on these (see cmsOgImageContext in index.ts).
		const noteAudits = reviewerAudits.filter(audit => audit.notes);
		const cmsLinkedCollections = noteAudits.length > 0
			? [...new Set(noteAudits.flatMap(audit => audit.notes!.cmsItemPaths.map(path => (path.split('/')[1] ?? '').toLowerCase()).filter(Boolean)))].sort()
			: undefined;

		dropReviewNoteData(reviewerAudits);

		// Calculate content statistics
		const stats = {
			...calculateContentStats(allPages),
			cmsLinkedCollections,
			cmsItemPagesChecked: itemPages.length,
			cmsItemPagePaths: itemPages.map(page => new URL(page.url).pathname)
		};

		return {
			issues,
			stats,
			pages: allPages
		};

	} catch (error) {
		console.error('Content validation error:', error);
		return {
			issues: [{
				id: 'content-analysis-failed',
				category: 'Content & Accessibility',
				severity: 'warning',
				message: 'Content analysis could not be completed',
				description: `Error analyzing content: ${error instanceof Error ? error.message : 'Unknown error'}`,
				howToFix: 'Check that the site URL is accessible and contains content to analyze'
			}],
			stats: {
				totalPages: 0,
				pagesWithLoremIpsum: 0,
				headingHierarchyErrors: 0,
				altTextCoverage: 0,
				seoComplianceScore: 0,
				pagesWithSEOIssues: 0,
				averageContentScore: 0,
				pagesWithContentIssues: 0,
				totalLinks: 0,
				totalBrokenLinks: 0,
				averageLinksPerPage: 0
			},
			pages: []
		};
	}
}

async function analyzePage(url: string, parsedHTML: ParsedHTML, classUsage?: ClassUsage): Promise<AnalyzedPage> {
	if (classUsage) collectClassUsage(parsedHTML.rawHtml, classUsage);
	// Extract page title
	const titleElement = parsedHTML.document.querySelector('title');
	const title = titleElement?.textContent || 'Untitled Page';
	const allowsUtilityPlaceholderText = isUtilityPagePlaceholderAllowed(url);

	// Utility pages often include sample labels/copy by design; keep other audits active.
	const hasLoremIpsum = allowsUtilityPlaceholderText ? false : checkForLoremIpsum(parsedHTML);

	// Analyze heading hierarchy against the visible outline. HTMLRewriter
	// tracks hidden ancestors (display:none modals, w-condition-invisible);
	// fall back to the flat regex-extracted list when it is unavailable.
	const outline = await extractDocumentOutline(parsedHTML.rawHtml);
	const headingStructure = outline && outline.length > 0
		? visibleOutlineHeadings(outline).map((heading, index) => ({
			level: heading.level,
			text: heading.text,
			position: index + 1
		}))
		: parsedHTML.headings
			.filter(h => !isPlatformManagedHeading(h))
			.map((heading, index) => ({
				level: parseInt(heading.tagName.substring(1), 10),
				text: heading.textContent?.trim() || '',
				position: index + 1
			}));
	const headingHierarchy = analyzeHeadingHierarchy(headingStructure);

	// Count images and alt text coverage
	const imageAltAudit = analyzeContentImages(parsedHTML);
	const imageCount = imageAltAudit.totalImages;
	const imagesWithoutAlt = imageAltAudit.imagesWithoutAlt.length;
	// Stylesheets are read only when an image lacks the attributes; most
	// pages of a template share one cached stylesheet.
	const imageDimensionAudit = await analyzeImageDimensionsWithStyles(parsedHTML, url);
	const reviewerAudit = auditReviewerStandards(parsedHTML.rawHtml, url) ?? undefined;

	// Extract comprehensive SEO data
	const seo = extractSEOData(parsedHTML);

	// Analyze links
	const links = await analyzeLinks(parsedHTML, url);

	// Analyze content quality
	const contentQuality = analyzeContentQuality(parsedHTML, url, { allowsUtilityPlaceholderText });

	return {
		url,
		title,
		hasLoremIpsum,
		headingHierarchy,
		imageCount,
		imagesWithoutAlt,
		imagesWithoutAltDetails: imageAltAudit.imagesWithoutAlt,
		imagesMissingDimensions: imageDimensionAudit.missing,
		imagesMissingDimensionsDetails: imageDimensionAudit.details,
		imagesSizedByCss: imageDimensionAudit.sizedByCss,
		reviewerAudit,
		seo,
		links,
		contentQuality
	};
}

/**
 * Fetch and audit the reviewer-standard utility pages (/404, /401, /licenses,
 * /instructions) when the crawl did not include them and they are not
 * excluded. The 404 page may answer with HTTP 404, so its HTML is kept. Any
 * other path that answers HTTP 404 is reported as missing; a page that fails
 * to load for another reason is skipped, so a network error never blocks.
 */
/**
 * Unused styles need the site stylesheet and the site's own JavaScript. A page
 * or file that does not load ends the check without a finding: a missing
 * script could hide the interaction that adds a class.
 */
const UNUSED_STYLES_ITEM_PAGE_LIMIT = 30;
const UNUSED_STYLES_ITEM_ROUNDS = 3;

/** The alt text finding from the Designer's site data, or nothing when the data did not load or has a shape the check does not know. */
function designerAltTextIssues(siteData: unknown, block: boolean): ValidationIssue[] {
	try {
		const result = auditDesignerAltText(siteData);
		const others = auditDesignerAltTextOtherPages(siteData);
		return [...(result ? generateDesignerAltTextIssues(result, block) : []), ...(others ? generateDesignerAltTextOtherPagesIssues(others) : [])];
	} catch (error) {
		console.warn('Alt text: Designer site data check failed:', error);
		return [];
	}
}

/**
 * Unused styles from the Designer's site data, read with the preview link.
 * `issues: null` means "no answer": no link, a link that is not a Webflow
 * preview link, no `PREVIEW_SITE_DATA_PATH` secret on the worker, an expired
 * link, or data in a shape this check does not know. The caller then
 * compares the published pages. `expired` is true only when the preview host
 * says that the link is dead.
 * @param published Script text and element ids from the crawled pages. A
 *   script on a page can add a class that the Designer lists as unused, and
 *   it can select its element by id.
 */
async function auditDesignerUnusedStyles(previewUrl: unknown, siteDataPath: unknown, published: { scripts: string[]; elementIds: Map<string, string[][]> }, policy?: UnusedStylesPolicy): Promise<{ issues: ValidationIssue[] | null; expired: boolean; notALink?: boolean; siteData?: unknown }> {
	const link = parsePreviewLink(previewUrl);
	// A link was sent, and it is not a preview link (no token): nobody can
	// open the site with it. No link at all is a run without the check.
	if (!link && typeof previewUrl === 'string' && previewUrl.trim() !== '') return { issues: null, expired: false, notALink: true };
	if (!link || !siteDataPath) return { issues: null, expired: false };
	try {
		const answer = await loadPreviewSiteData(link, siteDataPath);
		const result = answer.ok ? adjustUnusedStyles(answer.data, { publishedScripts: published.scripts, publishedElementIds: published.elementIds, frameworkClasses: policy?.frameworkClasses, keepStyleLimit: policy?.keepStyleLimit }) : null;
		// The site data that loaded is kept for the other check that reads it (alt text), also when it gives no Clean up list.
		const siteData = answer.ok ? answer.data : undefined;
		if (!result) {
			console.warn('Unused styles: no Designer site data for the preview link; the published pages are compared.');
			return { issues: null, expired: !answer.ok && answer.cause === 'expired', siteData };
		}
		return { issues: generateDesignerUnusedStyleIssues(result), expired: false, siteData };
	} catch (error) {
		console.warn('Unused styles: Designer site data check failed:', error);
		return { issues: null, expired: false };
	}
}

async function auditUnusedStyles(siteUrl: string, classUsage: ClassUsage, excludedSlugs: Set<string>, crawledUrls: string[], limit?: number): Promise<ValidationIssue[]> {
	// Without a Webflow site stylesheet there is nothing to compare, and no
	// reason to read more pages.
	if (classUsage.incomplete || classUsage.stylesheetUrls.size === 0) return [];
	try {
		// Pages excluded from the content checks (the Style Guide by default)
		// still use styles, so their class lists are read here.
		const excludedUrls = [...excludedSlugs].map(slug => new URL(slug, siteUrl).href);
		// The default exclusion list names both /style-guide and /styleguide,
		// and a site has one of them. A path that answers 404 is not a page.
		await Promise.all(excludedUrls.map(async url => {
			try {
				collectClassUsage((await fetchHTML(url)).html, classUsage);
			} catch (error) {
				if (!(error instanceof Error && /^HTTP 404\b/.test(error.message))) throw error;
			}
		}));
		// The page list from the Designer has no CMS item pages. One item
		// page that fails to load is not a reason to stop when another page
		// of the same collection was read. A collection with no page read
		// ends the check: its template styles would all look unused.
		const utilityUrls = REVIEWER_UTILITY_PATHS.map(path => new URL(path, siteUrl).href);
		const parentOf = (url: string) => new URL(url).pathname.replace(/\/+$/, '').replace(/\/[^/]*$/, '');
		const readUrls = [...crawledUrls, ...excludedUrls, ...utilityUrls];
		const readParents = new Set(crawledUrls.map(parentOf));
		const failedParents = new Set<string>();
		// An item page can link to a collection that no static page links to
		// (a post links to its author), so the sample repeats on the new links.
		let budget = UNUSED_STYLES_ITEM_PAGE_LIMIT;
		for (let round = 0; ; round++) {
			const items = uncrawledItemPages(classUsage, siteUrl, readUrls, 2, budget);
			// More item pages than the sample can hold, or links that go on
			// and on: some template is unread.
			if (items.truncated || (items.pages.length > 0 && round >= UNUSED_STYLES_ITEM_ROUNDS)) return [];
			if (items.pages.length === 0) break;
			budget -= items.pages.length;
			readUrls.push(...items.pages);
			await Promise.all(items.pages.map(async url => {
				try {
					collectClassUsage((await fetchHTML(url)).html, classUsage);
					readParents.add(parentOf(url));
				} catch {
					failedParents.add(parentOf(url));
				}
			}));
		}
		if ([...failedParents].some(parent => !readParents.has(parent))) return [];
		if (classUsage.pageCount < MIN_PAGES_FOR_UNUSED_STYLES) return [];
		const load = async (url: string): Promise<string> => {
			const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
			if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
			return response.text();
		};
		const [stylesheets, scripts] = await Promise.all([
			Promise.all([...classUsage.stylesheetUrls].map(load)),
			Promise.all([...classUsage.scriptUrls].map(load))
		]);
		return generateUnusedStyleIssues(findUnusedStyles(stylesheets.join('\n'), classUsage, scripts), classUsage.pageCount, 'published', limit);
	} catch (error) {
		console.warn('Unused styles check skipped:', error);
		return [];
	}
}

/** Item pages read for each collection (pages that share a parent path). */
const ITEM_PAGES_PER_COLLECTION = 3;
/** Item pages read in one run. Each one costs a page fetch and its link checks. */
const ITEM_PAGE_SAMPLE_LIMIT = 15;
/** An item page can link to a collection that no static page links to (a post links to its author). */
const ITEM_PAGE_SAMPLE_ROUNDS = 2;

/**
 * Analyze a sample of CMS item pages: linked pages under a parent path that
 * the crawl has not read (`/blog/a`, `/blog/b`). They get the same checks as
 * the static pages. A sample is enough to find a defect in the template page;
 * a defect in one item's own content can be outside the sample. An item page
 * that does not load is skipped: the unused styles check, which needs every
 * template, makes its own decision about that.
 */
async function analyzeItemPageSample(
	siteUrl: string,
	classUsage: ClassUsage,
	crawledUrls: string[],
	excludedSlugs: Set<string>
): Promise<AnalyzedPage[]> {
	const sampled: AnalyzedPage[] = [];
	try {
		// Excluded pages and the utility pages are not item pages, and other code reads them.
		const readUrls = [
			...crawledUrls,
			...[...excludedSlugs].map(slug => new URL(slug, siteUrl).href),
			...REVIEWER_UTILITY_PATHS.map(path => new URL(path, siteUrl).href)
		];
		let budget = ITEM_PAGE_SAMPLE_LIMIT;
		for (let round = 0; round < ITEM_PAGE_SAMPLE_ROUNDS && budget > 0; round++) {
			const items = uncrawledItemPages(classUsage, siteUrl, readUrls, ITEM_PAGES_PER_COLLECTION, budget);
			if (items.pages.length === 0) break;
			budget -= items.pages.length;
			readUrls.push(...items.pages);
			const analyzed = await Promise.all(items.pages.map(async url => {
				try {
					const html = await fetchHTML(url);
					return { ...(await analyzePage(url, parseHTML(html.html), classUsage)), isCmsItemSample: true };
				} catch (error) {
					console.warn(`Item page not analyzed: ${url}`, error);
					return null;
				}
			}));
			sampled.push(...analyzed.filter((page): page is NonNullable<typeof page> => page !== null));
		}
	} catch (error) {
		console.warn('Item page sample stopped:', error);
	}
	return sampled;
}

/** The page data of the review-note checks is working data: the issues carry what the creator needs, so the result does not return it. */
function dropReviewNoteData(audits: ReviewerPageAudit[]): void {
	for (const audit of audits) delete audit.notes;
}

/** How many internal link targets outside the page list a run asks the site for. */
const INTERNAL_TARGET_CHECK_LIMIT = 40;
/** A Worker keeps about six connections open at a time. Requests above that wait, and a waiting request would use up its timeout. */
const INTERNAL_TARGET_CONCURRENCY = 5;

/** Internal link targets, outside the pages already read, that the site answers with HTTP 404. */
async function findMissingInternalTargets(siteUrl: string, audits: ReviewerPageAudit[], excludedSlugs: Set<string>): Promise<string[]> {
	const queue = uncheckedInternalTargets(audits, INTERNAL_TARGET_CHECK_LIMIT).filter(path => !excludedSlugs.has(normalizeSlugForComparison(path) ?? ''));
	const origin = new URL(siteUrl).origin;
	const missing: string[] = [];
	const checkNext = async (): Promise<void> => {
		for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
			try {
				const target = new URL(siteUrl);
				target.pathname = path;
				if (target.origin !== origin) continue; // Never ask another host.
				const response = await fetch(target.href, {
					method: 'HEAD',
					signal: AbortSignal.timeout(8_000),
					headers: { 'User-Agent': 'WebflowWayValidator/1.0' }
				});
				if (response.status === 404) missing.push(path);
			} catch {
				// No answer is not a missing page.
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(INTERNAL_TARGET_CONCURRENCY, queue.length) }, () => checkNext()));
	return missing.sort();
}

async function auditUtilityPages(siteUrl: string, pages: AnalyzedPage[], excludedSlugs: Set<string>, classUsage?: ClassUsage) {
	const crawled = new Set(pages.map(page => page.reviewerAudit?.path).filter(Boolean));
	const paths = REVIEWER_UTILITY_PATHS.filter(path => !crawled.has(path) && !excludedSlugs.has(normalizeSlugForComparison(path) ?? ''));
	const missingPaths: string[] = [];
	const audits = await Promise.all(
		paths.map(async path => {
			const pageUrl = new URL(path, siteUrl).href;
			try {
				const page = await fetchHTML(pageUrl, path === '/404' ? { acceptStatus: [404] } : undefined);
				if (classUsage) collectClassUsage(page.html, classUsage);
				return auditReviewerStandards(page.html, pageUrl);
			} catch (error) {
				if (error instanceof Error && /^HTTP 404\b/.test(error.message)) missingPaths.push(path);
				else if (classUsage) classUsage.incomplete = true;
				return null;
			}
		})
	);
	return { audits: audits.filter((audit): audit is NonNullable<typeof audit> => audit !== null), missingPaths };
}

function isUtilityPagePlaceholderAllowed(url: string): boolean {
	const normalizedSlug = normalizeSlugForComparison(url);
	if (!normalizedSlug) return false;

	return UTILITY_PAGE_PLACEHOLDER_ALLOWED_SLUGS.has(normalizedSlug)
		|| UTILITY_PAGE_PLACEHOLDER_ALLOWED_PREFIXES.some(prefix => normalizedSlug.startsWith(prefix));
}

function checkForLoremIpsum(parsedHTML: ParsedHTML): boolean {
	const textContent = getScannableContentText(parsedHTML);

	// Check for Lorem Ipsum patterns
	const hasLorem = LOREM_IPSUM_PATTERNS.some(pattern => pattern.test(textContent));

	// Check for placeholder patterns
	const hasPlaceholders = PLACEHOLDER_PATTERNS.some(pattern => pattern.test(textContent));

	// Check for generic content patterns
	const hasGenericContent = GENERIC_CONTENT_PATTERNS.some(pattern => pattern.test(textContent));

	// Check for Webflow default patterns
	const hasWebflowDefaults = WEBFLOW_DEFAULT_PATTERNS.some(pattern => pattern.test(textContent));

	return hasLorem || hasPlaceholders || hasGenericContent || hasWebflowDefaults;
}

function analyzeContentImages(parsedHTML: ParsedHTML): { totalImages: number; imagesWithoutAlt: ImageAltDetail[] } {
	const imagesWithoutAlt: ImageAltDetail[] = [];
	let totalImages = 0;

	parsedHTML.images.forEach((img, index) => {
		if (shouldIgnoreImageForAltAudit(img)) return;

		totalImages++;
		const alt = img.getAttribute('alt');
		if (alt === null) {
			imagesWithoutAlt.push({
				src: getImageSource(img),
				context: determineImageContext(img, index),
				selector: buildImageSelector(img, index)
			});
		}
	});

	return { totalImages, imagesWithoutAlt };
}

const MAX_DIMENSION_DETAILS_PER_PAGE = 10;

/**
 * Images whose space is not reserved before they load. An image passes with a
 * positive width and height attribute (Webflow writes them only when they are
 * set in the image settings), or when the published CSS reserves the space
 * (see image-reserved-space.ts). Background video fallback and poster images
 * are platform markup, so they are skipped. So are Ecommerce cart item
 * images: Webflow renders them and their image settings have no width and
 * height.
 *
 * Without `styles` the check reads attributes only.
 */
export function analyzeImageDimensions(parsedHTML: ParsedHTML, styles?: PageStyles | null): {
	missing: number;
	sizedByCss: number;
	details: Array<{ src: string; selector: string }>;
} {
	const details: Array<{ src: string; selector: string }> = [];
	let missing = 0;
	let sizedByCss = 0;

	renderedImages(parsedHTML).forEach((img, index) => {
		if (isLikelyPlatformVideoFallbackImage(img)) return;
		if (isPlatformCartItemImage(img)) return;
		// An image in a Rich Text element has no size settings in the Designer or in the CMS editor.
		if (img.closest?.('.w-richtext')) return;
		if (hasPositiveDimension(img, 'width') && hasPositiveDimension(img, 'height')) return;
		if (styles && img.node && imageSpaceReserved(img.node as StyledNode, styles)) {
			sizedByCss++;
			return;
		}

		missing++;
		if (details.length < MAX_DIMENSION_DETAILS_PER_PAGE) {
			details.push({ src: getImageSource(img), selector: buildImageSelector(img, index) });
		}
	});

	return { missing, sizedByCss, details };
}

/** The image size audit, with the page's stylesheets read when an image needs them. */
export async function analyzeImageDimensionsWithStyles(
	parsedHTML: ParsedHTML,
	pageUrl: string
): Promise<ReturnType<typeof analyzeImageDimensions>> {
	const byAttributes = analyzeImageDimensions(parsedHTML);
	if (byAttributes.missing === 0 || !parsedHTML.rawHtml) return byAttributes;
	const styles = await loadPageStyles(parsedHTML.rawHtml, pageUrl).catch(() => null);
	return styles ? analyzeImageDimensions(parsedHTML, styles) : byAttributes;
}

/**
 * Images a browser renders. The Worker's regex parser also returns <img> tags
 * inside comments, scripts, <template> and <noscript>, which never render and
 * cannot shift the layout.
 */
function renderedImages(parsedHTML: ParsedHTML): Array<HTMLImageElement | any> {
	if (!parsedHTML.rawHtml) return parsedHTML.images;
	return parseRenderedElements(parsedHTML.rawHtml)
		.filter(el => el.name === 'img')
		.map(img => ({
			getAttribute: (name: string) => img.attribs?.[name] ?? null,
			// The parsed element, for the CSS read in image-reserved-space.ts.
			node: img,
			// Keeps the ancestor exemption in isLikelyPlatformVideoFallbackImage working.
			closest: (selector: string) => closestNode(img, selector)
		}));
}

/** Element.closest() for selector lists of `.class`, `[attribute]` and tag names, over the parsed tree. */
function closestNode(node: MarkupNode, selector: string): MarkupNode | null {
	const parts = selector.split(',').map(part => part.trim()).filter(Boolean);
	const matches = (el: MarkupNode, part: string) => {
		if (part.startsWith('.')) return (el.attribs?.class ?? '').split(/\s+/).includes(part.slice(1));
		const attribute = /^\[([\w-]+)\]$/.exec(part);
		if (attribute) return el.attribs?.[attribute[1]] !== undefined;
		return el.name === part.toLowerCase();
	};
	for (let current: MarkupNode | null | undefined = node; current; current = current.parent) {
		if (current.name && parts.some(part => matches(current!, part))) return current;
	}
	return null;
}

function hasPositiveDimension(img: HTMLImageElement | any, name: 'width' | 'height'): boolean {
	return /^[1-9]\d*$/.test(String(img.getAttribute?.(name) ?? '').trim());
}

function shouldIgnoreImageForAltAudit(img: HTMLImageElement | any): boolean {
	const alt = img.getAttribute?.('alt');
	if (typeof alt === 'string' && alt.trim() === '') return true;

	const role = (img.getAttribute?.('role') || '').toLowerCase();
	if (role === 'presentation' || role === 'none') return true;

	if ((img.getAttribute?.('aria-hidden') || '').toLowerCase() === 'true') return true;

	return isLikelyPlatformVideoFallbackImage(img);
}

function isPlatformCartItemImage(img: HTMLImageElement | any): boolean {
	const className = String(img.getAttribute?.('class') || img.className || '');
	return className.split(/\s+/).includes('w-commerce-commercecartitemimage');
}

function isLikelyPlatformVideoFallbackImage(img: HTMLImageElement | any): boolean {
	if (typeof img.closest === 'function' && img.closest(VIDEO_FALLBACK_ANCESTOR_SELECTOR)) {
		return true;
	}

	const className = String(img.getAttribute?.('class') || img.className || '').toLowerCase();
	const src = getImageSource(img).toLowerCase();
	const attrs = [
		img.getAttribute?.('data-wf-bgvideo-fallback-img'),
		img.getAttribute?.('data-poster-url'),
		img.getAttribute?.('data-video-urls'),
		img.getAttribute?.('data-video-url')
	].filter(Boolean).join(' ').toLowerCase();

	return (
		/\b(w-background-video|w-video|video-fallback|fallback-image|poster-image)\b/.test(className) ||
		/\b(video-fallback|fallback-image|poster-image)\b/.test(src) ||
		isWebflowGeneratedVideoPosterSource(src) ||
		attrs.length > 0
	);
}

function getImageSource(img: HTMLImageElement | any): string {
	return img.getAttribute?.('src') || img.getAttribute?.('data-src') || img.src || 'unknown';
}

function determineImageContext(img: HTMLImageElement | any, index: number): string {
	const src = getImageSource(img).toLowerCase();
	const className = String(img.getAttribute?.('class') || img.className || '').toLowerCase();

	if (src.includes('hero') || className.includes('hero') || index === 0) return 'hero-image';
	if (src.includes('logo') || className.includes('logo')) return 'logo';
	if (src.includes('thumb') || src.includes('preview') || className.includes('thumb')) return 'thumbnail';

	return 'content-image';
}

function buildImageSelector(img: HTMLImageElement | any, index: number): string {
	const id = img.getAttribute?.('id');
	if (id) return `#${id}`;

	const className = String(img.getAttribute?.('class') || '').trim();
	if (className) {
		const firstClass = className.split(/\s+/).find(Boolean);
		if (firstClass) return `img.${firstClass}`;
	}

	const src = getImageSource(img);
	if (src && src !== 'unknown') return `img[src*="${getAssetNameFromUrl(src)}"]`;

	return `img:nth-of-type(${index + 1})`;
}

function getAssetNameFromUrl(value: string): string {
	try {
		const pathname = new URL(value, 'https://example.com').pathname;
		return pathname.split('/').pop() || value;
	} catch {
		return value.split('/').pop() || value;
	}
}

function getScannableContentText(parsedHTML: ParsedHTML): string {
	const body = parsedHTML.document.body as any;

	if (body && typeof body.cloneNode === 'function') {
		const clonedBody = body.cloneNode(true) as Element;
		for (const selector of SEARCH_TEXT_IGNORE_SELECTORS) {
			clonedBody.querySelectorAll(selector).forEach((node) => node.remove());
		}
		return normalizeText(clonedBody.textContent || '');
	}

	const rawHtml = parsedHTML.rawHtml || body?.innerHTML || body?.textContent || '';
	if (rawHtml && rawHtml.includes('<')) {
		return normalizeText(stripTags(stripIgnoredSearchContent(rawHtml)));
	}

	return normalizeText(String(rawHtml || ''));
}

function stripIgnoredSearchContent(html: string): string {
	let output = html
		.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
		.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
		.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
		.replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, ' ')
		.replace(/<(input|textarea|select)\b[^>]*>[\s\S]*?(?:<\/\1>)?/gi, ' ');

	let previous: string;
	do {
		previous = output;
		output = output.replace(
			new RegExp(`<([a-z][\\w:-]*)\\b(?=[^>]*${SEARCH_TEXT_CONTAINER_ATTRIBUTE_PATTERN.source})[^>]*>[\\s\\S]*?<\\/\\1>`, 'gi'),
			' '
		);
	} while (output !== previous);

	return output;
}

function stripTags(html: string): string {
	return html.replace(/<[^>]*>/g, ' ');
}

function collectPatternMatches(patterns: RegExp[], textContent: string): Array<{ pattern: string; sample: string }> {
	return patterns.flatMap(pattern => {
		const match = textContent.match(pattern);
		if (!match?.[0]) return [];
		return [{
			pattern: pattern.source,
			sample: match[0].trim().slice(0, 120)
		}];
	});
}

function normalizeText(value: string): string {
	return decodeBasicHtmlEntities(value).replace(/\s+/g, ' ').trim();
}

function decodeBasicHtmlEntities(value: string): string {
	return value
		.replace(/&nbsp;/g, ' ')
		.replace(/&amp;/g, '&')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'");
}

export function extractSEOData(parsedHTML: ParsedHTML): PageSEOData {
	const document = parsedHTML.document;

	// Title extraction and validation
	const titleElement = document.querySelector('title');
	const title = decodeCommonHtmlEntities(titleElement?.textContent ?? '').trim() || null;
	const titleLength = title?.length || 0;
	const hasValidTitle = title !== null && titleLength >= 30 && titleLength <= 60;

	// Meta description extraction and validation
	const metaDescElement = document.querySelector('meta[name="description"]');
	const metaDescription = decodeCommonHtmlEntities(metaDescElement?.getAttribute('content') ?? '').trim() || null;
	const metaDescriptionLength = metaDescription?.length || 0;
	const hasValidDescription = metaDescription !== null && metaDescriptionLength >= 150 && metaDescriptionLength <= 160;

	// Open Graph data extraction
	const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() || null;
	const ogDescription = document.querySelector('meta[property="og:description"]')?.getAttribute('content')?.trim() || null;
	const ogImage = document.querySelector('meta[property="og:image"]')?.getAttribute('content')?.trim() || null;
	const ogUrl = document.querySelector('meta[property="og:url"]')?.getAttribute('content')?.trim() || null;

	// Twitter Card data extraction
	const twitterTitle = document.querySelector('meta[name="twitter:title"]')?.getAttribute('content')?.trim() || null;
	const twitterDescription = document.querySelector('meta[name="twitter:description"]')?.getAttribute('content')?.trim() || null;
	const twitterImage = document.querySelector('meta[name="twitter:image"]')?.getAttribute('content')?.trim() || null;

	// Other SEO elements
	const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim() || null;
	// Crawlers combine directives from every robots tag, so read them all.
	const robotsDirectives = Array.from(document.querySelectorAll('meta[name="robots"]') as ArrayLike<Element>)
		.map(meta => meta.getAttribute('content')?.trim())
		.filter((content): content is string => !!content);
	const robots = robotsDirectives.length > 0 ? robotsDirectives.join(', ') : null;

	return {
		title,
		titleLength,
		metaDescription,
		metaDescriptionLength,
		hasValidTitle,
		hasValidDescription,
		openGraph: {
			title: ogTitle,
			description: ogDescription,
			image: ogImage,
			url: ogUrl
		},
		twitterCard: {
			title: twitterTitle,
			description: twitterDescription,
			image: twitterImage
		},
		canonical,
		robots
	};
}

function analyzeHeadingHierarchy(structure: HeadingHierarchy['structure']): HeadingHierarchy {
	// The sequence rules live in the shared walker (document-outline.ts) so
	// every validator reports the same skips.
	const sequence = analyzeHeadingSequence(structure);

	return {
		h1Count: sequence.h1Count,
		hasSkippedLevels: sequence.hasSkippedLevels,
		structure,
		skippedLevelTransitions: sequence.skips
	};
}

async function discoverAdditionalPages(
	parsedHTML: ParsedHTML,
	baseUrl: string,
	pageSlugs?: string[],
	maxAdditionalPages?: number,
	excludedSlugs?: Set<string>,
	classUsage?: ClassUsage
): Promise<AnalyzedPage[]> {
	const additionalPages: AnalyzedPage[] = [];
	const discoveredUrls = new Set<string>();
	let urlsToAnalyze: string[] = [];

	// First priority: Use provided page slugs
	if (pageSlugs && pageSlugs.length > 0) {
		console.log(`Using ${pageSlugs.length} provided page slugs for comprehensive validation`);

		// Convert slugs to full URLs
		let slugUrls = pageSlugs
			.filter(slug => slug && slug.trim() !== '')
			.filter(slug => {
				const norm = normalizeSlugForComparison(slug);
				return !(norm && excludedSlugs?.has(norm));
			})
			.map(slug => {
				try {
					// Handle both absolute paths and slugs
					const cleanSlug = slug.startsWith('/') ? slug : `/${slug}`;
					return new URL(cleanSlug, baseUrl).href;
				} catch {
					console.warn(`Invalid slug provided: ${slug}`);
					return null;
				}
			})
			.filter((url): url is string => url !== null);

		if (typeof maxAdditionalPages === 'number') {
			slugUrls = slugUrls.slice(0, Math.max(0, maxAdditionalPages));
		}

		urlsToAnalyze = [...slugUrls];
		console.log(`Analyzing ${urlsToAnalyze.length} pages from provided slugs`);
	} else {
		// Fallback: Auto-discover from navigation links (original behavior)
		console.log('No page slugs provided, using auto-discovery from navigation');

		const navLinks = parsedHTML.links.filter(link => {
			const href = link.getAttribute('href');
			if (!href) return false;

			try {
				const url = new URL(href, baseUrl);
				// Only analyze pages from the same domain
				const isSameDomain = url.hostname === new URL(baseUrl).hostname;
				if (!isSameDomain) return false;

				const isExcluded = (() => {
					const norm = normalizeSlugForComparison(url.pathname);
					return !!(norm && excludedSlugs?.has(norm));
				})();

				return !isExcluded &&
					   !href.includes('#') && // Skip anchor links
					   !href.includes('mailto:') && // Skip email links
					   !href.includes('tel:'); // Skip phone links
			} catch {
				return false;
			}
		});

		const limit = typeof maxAdditionalPages === 'number'
			? Math.min(Math.max(0, maxAdditionalPages), 5)
			: 5;
		// Limit to a small number of pages to avoid excessive requests when auto-discovering
		urlsToAnalyze = navLinks
			.slice(0, limit)
			.map(link => new URL(link.getAttribute('href')!, baseUrl).href)
			.filter(url => !discoveredUrls.has(url));
	}

	// Analyze pages concurrently (capped) — sequential fetches made 30-page
	// template runs take most of the validation wall-clock.
	const CONCURRENCY = 5;
	const queue = urlsToAnalyze.filter(pageUrl => {
		if (discoveredUrls.has(pageUrl)) return false;
		discoveredUrls.add(pageUrl);
		return true;
	});
	const results: Array<AnalyzedPage | null> = new Array(queue.length).fill(null);
	let nextIndex = 0;

	async function analyzeNext(): Promise<void> {
		while (nextIndex < queue.length) {
			const index = nextIndex++;
			const pageUrl = queue[index];
			try {
				const htmlResult = await fetchHTML(pageUrl);
				const parsedPageHTML = parseHTML(htmlResult.html);
				results[index] = await analyzePage(pageUrl, parsedPageHTML, classUsage);
			} catch (error) {
				console.warn(`Failed to analyze page ${pageUrl}:`, error);
				// The styles of a page that did not load look unused.
				if (classUsage) classUsage.incomplete = true;
			}
		}
	}

	await Promise.all(
		Array.from({ length: Math.min(CONCURRENCY, queue.length) }, () => analyzeNext())
	);

	// Preserve the original page order regardless of completion order
	additionalPages.push(...results.filter((page): page is AnalyzedPage => page !== null));

	return additionalPages;
}

export function generateContentIssues(
	pages: AnalyzedPage[],
	checks?: ValidationOptions['contentChecks']
): ValidationIssue[] {
	const resolvedChecks = {
		lorem: checks?.lorem !== false,
		headings: checks?.headings !== false,
		altText: checks?.altText !== false,
		seo: checks?.seo !== false,
		links: checks?.links !== false,
		contentQuality: checks?.contentQuality !== false
	};

	const issues: ValidationIssue[] = [];

	// Check for Lorem Ipsum across all pages
	const pagesWithLorem = pages.filter(page => page.hasLoremIpsum);
	if (resolvedChecks.lorem && pagesWithLorem.length > 0) {
		issues.push({
			id: 'lorem-ipsum-detected',
			category: 'Content & Accessibility',
			severity: 'error',
			message: `Lorem Ipsum or placeholder text detected on ${pagesWithLorem.length} page(s)`,
			description: 'Webflow Way guidelines require all placeholder text to be replaced with real, relevant content.',
			howToFix: 'Replace all Lorem Ipsum and placeholder text with actual content relevant to the template purpose',
			details: {
				pagesWithLorem: pagesWithLorem.map(page => ({
					title: page.title,
					url: page.url
				}))
			}
		});
	}

	// Check heading hierarchy issues
	const headingIssues: HeadingIssueDetail[] = [];

	if (resolvedChecks.headings) {
		pages.forEach(page => {
			// Multiple H1s
			if (page.headingHierarchy.h1Count > 1) {
				headingIssues.push({
					page: page.title,
					pageUrl: page.url,
					issue: `Has ${page.headingHierarchy.h1Count} H1 elements (should have exactly 1)`,
					issueType: 'multiple_h1',
					h1Count: page.headingHierarchy.h1Count,
					headingSequence: formatHeadingSequence(page.headingHierarchy.structure)
				});
			}

			// No H1
			if (page.headingHierarchy.h1Count === 0) {
				headingIssues.push({
					page: page.title,
					pageUrl: page.url,
					issue: 'Missing H1 element (should have exactly 1)',
					issueType: 'missing_h1',
					h1Count: page.headingHierarchy.h1Count,
					headingSequence: formatHeadingSequence(page.headingHierarchy.structure)
				});
			}

			// Skipped heading levels
			if (page.headingHierarchy.hasSkippedLevels) {
				const skippedTransitions = page.headingHierarchy.skippedLevelTransitions || [];
				if (skippedTransitions.length > 0) {
					skippedTransitions.forEach(transition => {
						headingIssues.push({
							page: page.title,
							pageUrl: page.url,
							issue: describeSkippedHeadingTransition(transition),
							issueType: 'skipped_level',
							fromLevel: transition.fromLevel,
							toLevel: transition.toLevel,
							fromPosition: transition.fromPosition,
							toPosition: transition.toPosition,
							fromText: transition.fromText,
							toText: transition.toText,
							missingLevel: transition.missingLevel,
							headingSequence: formatHeadingSequence(page.headingHierarchy.structure)
						});
					});
				} else {
					headingIssues.push({
						page: page.title,
						pageUrl: page.url,
						issue: 'Has skipped heading levels. Review the heading sequence for a jump such as H1 to H3 or H2 to H4.',
						issueType: 'skipped_level',
						headingSequence: formatHeadingSequence(page.headingHierarchy.structure)
					});
				}
			}
		});

		if (headingIssues.length > 0) {
			const affectedPageCount = new Set(headingIssues.map(issue => issue.pageUrl || issue.page)).size;
			issues.push({
				id: 'heading-hierarchy-errors',
				category: 'Content & Accessibility',
				severity: 'error',
				message: `Heading hierarchy errors found on ${affectedPageCount} page(s)`,
				description: 'Proper heading hierarchy is essential for accessibility and SEO. Each page should have exactly one H1, and heading levels should not be skipped.',
				howToFix: 'Ensure each page has exactly one H1 element and use heading levels in sequential order (H1 → H2 → H3, etc.)',
				details: {
					headingIssues: headingIssues
				}
			});
		}
	}

	// Generate comprehensive SEO issues
	if (resolvedChecks.seo) {
		const seoIssues = generateSEOIssues(pages);
		issues.push(...seoIssues);
	}

	// Generate content quality issues
	if (resolvedChecks.contentQuality) {
		const contentQualityIssues = generateContentQualityIssues(pages);
		issues.push(...contentQualityIssues);
	}

	// Generate link validation issues
	if (resolvedChecks.links) {
		const linkValidationIssues = generateLinkValidationIssues(pages);
		issues.push(...linkValidationIssues);
	}

	// Check alt text coverage
	const totalImages = pages.reduce((sum, page) => sum + page.imageCount, 0);
	const totalImagesWithoutAlt = pages.reduce((sum, page) => sum + page.imagesWithoutAlt, 0);
	const missingAltImageDetails = pages.flatMap(page =>
		(page.imagesWithoutAltDetails || []).map(image => ({
			...image,
			page: page.title,
			pageUrl: page.url
		}))
	);

	if (resolvedChecks.altText && totalImagesWithoutAlt > 0 && totalImages > 0) {
		const coveragePercentage = Math.round(((totalImages - totalImagesWithoutAlt) / totalImages) * 100);

		issues.push({
			id: 'missing-alt-text',
			category: 'Content & Accessibility',
			severity: 'error',
			message: `${totalImagesWithoutAlt} images missing alt text (${coveragePercentage}% coverage)`,
			description: 'All images must have descriptive alt text for accessibility compliance and SEO.',
			howToFix: 'Add descriptive alt text to all images. Decorative images should have empty alt="" attributes.',
			details: {
				totalImages,
				imagesWithoutAlt: totalImagesWithoutAlt,
				coveragePercentage,
				missingImages: missingAltImageDetails.slice(0, 20),
				pagesWithIssues: pages.filter(p => p.imagesWithoutAlt > 0).map(p => ({
					title: p.title,
					url: p.url,
					imagesWithoutAlt: p.imagesWithoutAlt
				}))
			}
		});
	}

	// Blocks the submission gate, like the other reviewer standards: reviewers
	// ask for it on every template, so creators fix it before review.
	const pagesMissingDimensions = pages.filter(page => (page.imagesMissingDimensions ?? 0) > 0);
	if (pagesMissingDimensions.length > 0) {
		const totalMissingDimensions = pagesMissingDimensions.reduce((sum, page) => sum + (page.imagesMissingDimensions ?? 0), 0);

		issues.push({
			id: 'images-missing-dimensions',
			category: 'Content & Accessibility',
			severity: 'error',
			message: `${totalMissingDimensions} image(s) on ${pagesMissingDimensions.length} page(s) have no reserved width and height`,
			description: 'The browser must know the size of every image before it loads. Without that, it cannot reserve the space, so the layout shifts.',
			howToFix: 'Give the image a class that fixes its size: a width and a height, or an aspect ratio with a width or a height. A percentage width needs a parent with a set width. Or select the image in the Designer and set its Width and Height in the image settings.',
			details: {
				imagesMissingDimensions: totalMissingDimensions,
				pagesWithIssues: pagesMissingDimensions.map(page => ({
					title: page.title,
					url: page.url,
					imagesMissingDimensions: page.imagesMissingDimensions,
					images: page.imagesMissingDimensionsDetails || []
				}))
			}
		});
	}

	return issues;
}

function describeSkippedHeadingTransition(transition: HeadingSkipTransition): string {
	return `${formatHeadingReference(transition.fromLevel, transition.fromText)} is followed by ${formatHeadingReference(transition.toLevel, transition.toText)}, skipping H${transition.missingLevel}`;
}

function formatHeadingReference(level: number, text: string): string {
	const normalizedText = normalizeHeadingText(text);
	return normalizedText ? `H${level} "${normalizedText}"` : `H${level}`;
}

function formatHeadingSequence(structure: HeadingHierarchy['structure']): string {
	const visibleStructure = structure.slice(0, 12).map(heading => formatHeadingReference(heading.level, heading.text));
	const suffix = structure.length > visibleStructure.length ? ` → ${structure.length - visibleStructure.length} more` : '';
	return `${visibleStructure.join(' → ')}${suffix}`;
}

function normalizeHeadingText(text: string): string {
	const normalized = decodeCommonHtmlEntities(text).replace(/\s+/g, ' ').trim();
	return normalized.length > 80 ? `${normalized.slice(0, 77)}...` : normalized;
}

const NAMED_HTML_ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };

/** Decodes numeric entities (&#39; &#x27;) and the common named ones, so text is measured as the reader sees it. */
function decodeCommonHtmlEntities(value: string): string {
	return value.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (entity, decimal, hex, name) => {
		if (name) return NAMED_HTML_ENTITIES[name.toLowerCase()] ?? entity;
		const codePoint = decimal ? Number.parseInt(decimal, 10) : Number.parseInt(hex, 16);
		return codePoint > 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : entity;
	});
}

function generateSEOIssues(pages: AnalyzedPage[]): ValidationIssue[] {
	const seoIssues: ValidationIssue[] = [];

	pages.forEach(page => {
		const pageName = getPageNameFromUrl(page.url);
		const seo = page.seo;

		// The submission guidelines require noindex on the Licenses and Changelog pages.
		if (isNoindexUtilityPage(page.url) && !hasNoindexDirective(seo.robots)) {
			seoIssues.push({
				id: `utility-page-indexable-${generatePageId(page.url)}`,
				category: 'Content & Accessibility',
				severity: 'error',
				message: `"${pageName}" can be indexed by search engines`,
				description: 'Licenses and Changelog pages should not show in search results for the template.',
				howToFix: 'Add <meta name="robots" content="noindex"> to the page\'s custom code (Page settings → Custom code → Inside <head> tag)',
				location: page.url,
				details: {
					page: pageName,
					url: page.url,
					currentRobots: seo.robots
				}
			});
		}

		// Missing title issues
		if (!seo.title) {
			seoIssues.push({
				id: `missing-title-${generatePageId(page.url)}`,
				category: 'Content & Accessibility',
				severity: 'error',
				message: `"${pageName}" is missing a title tag`,
				description: 'Every page must have a descriptive title tag for SEO and accessibility.',
				howToFix: 'Add a descriptive title tag (30-60 characters) to the page',
				location: page.url,
				details: {
					page: pageName,
					url: page.url,
					currentTitle: seo.title,
					recommendedLength: '30-60 characters'
				}
			});
		} else if (seo.titleLength < 30) {
			seoIssues.push({
				id: `title-too-short-${generatePageId(page.url)}`,
				category: 'Content & Accessibility',
				severity: 'warning',
				message: `"${pageName}" title is too short (${seo.titleLength} characters)`,
				description: 'Title tags should be 30-60 characters for optimal SEO performance.',
				howToFix: 'Expand the title to include more descriptive keywords',
				location: page.url,
				details: {
					page: pageName,
					url: page.url,
					currentLength: seo.titleLength,
					currentTitle: seo.title,
					recommendedLength: '30-60 characters'
				}
			});
		} else if (seo.titleLength > 60 && !hasTemplateTitleSuffix(seo.title)) {
			seoIssues.push({
				id: `title-too-long-${generatePageId(page.url)}`,
				category: 'Content & Accessibility',
				severity: 'warning',
				message: `"${pageName}" title is too long (${seo.titleLength} characters)`,
				description: 'Title tags longer than 60 characters may be truncated in search results.',
				howToFix: 'Shorten the title while maintaining descriptive keywords',
				location: page.url,
				details: {
					page: pageName,
					url: page.url,
					currentLength: seo.titleLength,
					currentTitle: seo.title,
					recommendedLength: '30-60 characters'
				}
			});
		}

		// Missing meta description issues
		if (!seo.metaDescription) {
			seoIssues.push({
				id: `missing-description-${generatePageId(page.url)}`,
				category: 'Content & Accessibility',
				severity: 'error',
				message: `"${pageName}" is missing a meta description`,
				description: 'Meta descriptions are essential for SEO and appear in search results.',
				howToFix: 'Add a compelling meta description (150-160 characters) that summarizes the page content',
				location: page.url,
				details: {
					page: pageName,
					url: page.url,
					currentDescription: seo.metaDescription,
					recommendedLength: '150-160 characters'
				}
			});
		} else if (seo.metaDescriptionLength < 150) {
			seoIssues.push({
				id: `description-too-short-${generatePageId(page.url)}`,
				category: 'Content & Accessibility',
				severity: 'warning',
				message: `"${pageName}" meta description is too short (${seo.metaDescriptionLength} characters)`,
				description: 'Meta descriptions should be 150-160 characters for optimal search result display.',
				howToFix: `Write a meta description of 150 to 160 characters. This one has ${seo.metaDescriptionLength}.`,
				location: page.url,
				details: {
					page: pageName,
					url: page.url,
					currentLength: seo.metaDescriptionLength,
					currentDescription: seo.metaDescription,
					recommendedLength: '150-160 characters'
				}
			});
		} else if (seo.metaDescriptionLength > 160) {
			seoIssues.push({
				id: `description-too-long-${generatePageId(page.url)}`,
				category: 'Content & Accessibility',
				severity: 'warning',
				message: `"${pageName}" meta description is too long (${seo.metaDescriptionLength} characters)`,
				description: 'Meta descriptions longer than 160 characters may be truncated in search results.',
				howToFix: `Write a meta description of 150 to 160 characters. This one has ${seo.metaDescriptionLength}.`,
				location: page.url,
				details: {
					page: pageName,
					url: page.url,
					currentLength: seo.metaDescriptionLength,
					currentDescription: seo.metaDescription,
					recommendedLength: '150-160 characters'
				}
			});
		}

		// WebP and AVIF Open Graph images do not show on every platform that reads the tag.
		const ogImageFormat = unsupportedSocialImageFormat(seo.openGraph.image);
		if (ogImageFormat) {
			seoIssues.push({
				id: `og-image-format-${generatePageId(page.url)}`,
				category: 'Content & Accessibility',
				severity: 'warning',
				message: `"${pageName}" has an Open Graph image in ${ogImageFormat} format`,
				description: 'Some social platforms and chat apps do not show WebP or AVIF link previews. JPEG and PNG show everywhere.',
				howToFix: 'Use a JPEG or PNG file for the Open Graph image only. Keep WebP or AVIF for the images that show on the page. On a CMS template page, set one static JPEG or PNG, or add an image field that only the Open Graph image reads.',
				location: page.url,
				details: {
					page: pageName,
					url: page.url,
					image: seo.openGraph.image
				}
			});
		}

		// Open Graph validation
		if (!seo.openGraph.title && !seo.openGraph.description && !seo.openGraph.image) {
			seoIssues.push({
				id: `missing-opengraph-${generatePageId(page.url)}`,
				category: 'Content & Accessibility',
				severity: 'info',
				message: `"${pageName}" has no Open Graph meta tags`,
				description: 'Open Graph tags improve how your content appears when shared on social media.',
				howToFix: 'Add Open Graph title, description, and image meta tags',
				location: page.url,
				details: {
					page: pageName,
					url: page.url,
					missingTags: ['og:title', 'og:description', 'og:image']
				}
			});
		}
	});

	return seoIssues;
}

/** "WebP" or "AVIF" when the image URL's path ends in that extension; null for every other URL. */
export function unsupportedSocialImageFormat(imageUrl: string | null): 'WebP' | 'AVIF' | null {
	if (!imageUrl) return null;
	let path: string;
	try {
		path = new URL(imageUrl, 'https://placeholder.invalid').pathname.toLowerCase();
	} catch {
		return null;
	}
	if (path.endsWith('.webp')) return 'WebP';
	if (path.endsWith('.avif')) return 'AVIF';
	return null;
}

function isNoindexUtilityPage(url: string): boolean {
	try {
		const lastSegment = new URL(url).pathname.split('/').filter(Boolean).pop()?.toLowerCase();
		return lastSegment === 'licenses' || lastSegment === 'license' || lastSegment === 'changelog';
	} catch {
		return false;
	}
}

// `none` counts only as a whole directive; `max-image-preview:none` leaves the page indexable.
function hasNoindexDirective(robots: string | null): boolean {
	return (robots || '').split(',').some(directive => {
		const value = directive.trim().toLowerCase();
		return value === 'noindex' || value === 'none';
	});
}

function getPageNameFromUrl(url: string): string {
	try {
		const urlObj = new URL(url);
		const pathname = urlObj.pathname;

		if (pathname === '/' || pathname === '') {
			return 'Home';
		}

		// Extract page name from path
		const segments = pathname.split('/').filter(segment => segment.length > 0);
		const lastSegment = segments[segments.length - 1];

		// Convert slug to title case
		return lastSegment
			.split('-')
			.map(word => word.charAt(0).toUpperCase() + word.slice(1))
			.join(' ');
	} catch {
		return 'Unknown Page';
	}
}

function generatePageId(url: string): string {
	// Create a simple hash-like ID from URL
	let hash = 0;
	for (let i = 0; i < url.length; i++) {
		const char = url.charCodeAt(i);
		hash = ((hash << 5) - hash) + char;
		hash = hash & hash; // Convert to 32-bit integer
	}
	return Math.abs(hash).toString(16);
}

async function analyzeLinks(parsedHTML: ParsedHTML, baseUrl: string): Promise<LinkAnalysis> {
	const links = parsedHTML.links;
	const baseHostname = new URL(baseUrl).hostname;

	let internalLinks = 0;
	const internalLinkPaths = new Set<string>();
	let externalLinks = 0;
	let emailLinks = 0;
	let phoneLinks = 0;
	let anchorLinks = 0;
	let downloadLinks = 0;
	let socialMediaLinks = 0;
	const brokenLinks: Array<{
		href: string;
		text: string;
		status: 'broken' | 'suspicious' | 'redirect';
		statusCode?: number;
		error?: string;
	}> = [];

	const socialMediaDomains = [
		'facebook.com', 'twitter.com', 'instagram.com', 'linkedin.com',
		'youtube.com', 'tiktok.com', 'pinterest.com', 'snapchat.com',
		'whatsapp.com', 'telegram.org'
	];

	const downloadExtensions = ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.zip', '.rar'];

	for (const link of links) {
		const href = link.getAttribute('href');
		const text = link.textContent?.trim() || '';

		if (!href) continue;

		// Categorize links
		if (href.startsWith('mailto:')) {
			emailLinks++;
		} else if (href.startsWith('tel:')) {
			phoneLinks++;
		} else if (href.startsWith('#')) {
			anchorLinks++;
		} else if (downloadExtensions.some(ext => href.toLowerCase().includes(ext))) {
			downloadLinks++;
		} else {
			try {
				const linkUrl = new URL(href, baseUrl);

				if (linkUrl.hostname === baseHostname) {
					internalLinks++;
					let linkPath = linkUrl.pathname.toLowerCase();
					if (linkPath.length > 1 && linkPath.endsWith('/')) linkPath = linkPath.slice(0, -1);
					internalLinkPaths.add(linkPath);
				} else {
					externalLinks++;

					// Check if it's a social media link
					if (socialMediaDomains.some(domain => linkUrl.hostname.includes(domain))) {
						socialMediaLinks++;
					}
				}

				// Basic link validation for suspicious patterns
				if (href.includes('javascript:') || href.includes('data:')) {
					brokenLinks.push({
						href,
						text,
						status: 'suspicious',
						error: 'Potentially unsafe link type'
					});
				}

			} catch (error) {
				// Invalid URL
				brokenLinks.push({
					href,
					text,
					status: 'broken',
					error: 'Invalid URL format'
				});
			}
		}
	}

	return {
		totalLinks: links.length,
		internalLinks,
		internalLinkPaths: [...internalLinkPaths],
		externalLinks,
		brokenLinks,
		emailLinks,
		phoneLinks,
		anchorLinks,
		downloadLinks,
		socialMediaLinks
	};
}

function analyzeContentQuality(
	parsedHTML: ParsedHTML,
	url: string,
	options: { allowsUtilityPlaceholderText?: boolean } = {}
): ContentQualityAnalysis {
	const textContent = getScannableContentText(parsedHTML);
	const issues: Array<{
		type: 'placeholder' | 'lorem' | 'generic' | 'webflow-default' | 'short-content' | 'duplicate-content';
		text: string;
		location: string;
		severity: 'error' | 'warning' | 'info';
		matches?: Array<{ pattern: string; sample: string }>;
	}> = [];

	// Check for different types of problematic content
	let hasPlaceholderContent = false;
	let hasLoremIpsum = false;
	let hasWebflowDefaults = false;
	let hasGenericContent = false;

	if (!options.allowsUtilityPlaceholderText) {
		// Lorem Ipsum detection
		const loremMatches = LOREM_IPSUM_PATTERNS.filter(pattern => pattern.test(textContent));
		if (loremMatches.length > 0) {
			hasLoremIpsum = true;
			issues.push({
				type: 'lorem',
				text: 'Lorem Ipsum content detected',
				location: url,
				severity: 'warning'
			});
		}

		// Placeholder content detection
		const placeholderMatches = PLACEHOLDER_PATTERNS.filter(pattern => pattern.test(textContent));
		if (placeholderMatches.length > 0) {
			hasPlaceholderContent = true;
			issues.push({
				type: 'placeholder',
				text: 'Placeholder content detected',
				location: url,
				severity: 'warning'
			});
		}

		// Generic content detection
		const genericMatches = GENERIC_CONTENT_PATTERNS.filter(pattern => pattern.test(textContent));
		if (genericMatches.length > 0) {
			hasGenericContent = true;
			issues.push({
				type: 'generic',
				text: 'Generic content detected',
				location: url,
				severity: 'warning'
			});
		}

		// Webflow default content detection
		const webflowMatches = collectPatternMatches(WEBFLOW_DEFAULT_PATTERNS, textContent);
		if (webflowMatches.length > 0) {
			hasWebflowDefaults = true;
			issues.push({
				type: 'webflow-default',
				text: 'Webflow default content detected',
				location: url,
				severity: 'warning',
				matches: webflowMatches
			});
		}
	}

	// Word count and short content detection
	const words = textContent.trim().split(/\s+/).filter((word: string) => word.length > 0);
	const wordCount = words.length;

	if (wordCount < 50) {
		issues.push({
			type: 'short-content',
			text: `Very short content (${wordCount} words)`,
			location: url,
			severity: 'warning'
		});
	}

	// Calculate content quality score (0-100)
	let contentScore = 100;

	if (hasLoremIpsum) contentScore -= 40;
	if (hasPlaceholderContent) contentScore -= 30;
	if (hasWebflowDefaults) contentScore -= 20;
	if (hasGenericContent) contentScore -= 15;
	if (wordCount < 50) contentScore -= 10;
	if (wordCount < 20) contentScore -= 20;

	contentScore = Math.max(0, contentScore);

	return {
		hasPlaceholderContent,
		hasLoremIpsum,
		hasWebflowDefaults,
		hasGenericContent,
		contentScore,
		issues,
		wordCount,
		duplicateContent: [] // TODO: Implement cross-page duplicate detection
	};
}

function generateContentQualityIssues(pages: AnalyzedPage[]): ValidationIssue[] {
	const issues: ValidationIssue[] = [];

	// Aggregate content quality issues across all pages
	const pagesWithQualityIssues = pages.filter(page =>
		page.contentQuality.contentScore < 70 || page.contentQuality.issues.length > 0
	);

	if (pagesWithQualityIssues.length > 0) {
		// Group by issue type
		const placeholderPages = pages.filter(p => p.contentQuality.hasPlaceholderContent);
		const loremPages = pages.filter(p => p.contentQuality.hasLoremIpsum);
		const webflowDefaultPages = pages.filter(p => p.contentQuality.hasWebflowDefaults);
		const shortContentPages = pages.filter(p => p.contentQuality.wordCount < 50);

		if (placeholderPages.length > 0) {
			issues.push({
				id: 'placeholder-content-detected',
				category: 'Content & Accessibility',
				severity: 'error',
				message: `Placeholder content detected on ${placeholderPages.length} page(s)`,
				description: 'Placeholder text should be replaced with real, relevant content before publishing.',
				howToFix: 'Replace all placeholder text with actual content that serves your users',
				details: {
					affectedPages: placeholderPages.map(p => ({
						url: p.url,
						pageName: getPageNameFromUrl(p.url),
						contentScore: p.contentQuality.contentScore
					}))
				}
			});
		}

		if (webflowDefaultPages.length > 0) {
			issues.push({
				id: 'webflow-default-content',
				category: 'Content & Accessibility',
				severity: 'error',
				message: `Webflow default content detected on ${webflowDefaultPages.length} page(s)`,
				description: 'Default Webflow content should be customized to match your brand and message.',
				howToFix: 'Replace default Webflow text with custom content',
				details: {
					affectedPages: webflowDefaultPages.map(p => ({
						url: p.url,
						pageName: getPageNameFromUrl(p.url),
						contentScore: p.contentQuality.contentScore,
						matches: p.contentQuality.issues
							.filter(issue => issue.type === 'webflow-default')
							.flatMap(issue => issue.matches || [])
							.slice(0, 5)
					}))
				}
			});
		}

		if (shortContentPages.length > 0) {
			issues.push({
				id: 'insufficient-content',
				category: 'Content & Accessibility',
				severity: 'warning',
				message: `${shortContentPages.length} page(s) have very little content`,
				description: 'Pages with minimal content may provide poor user experience and SEO performance.',
				howToFix: 'Add more meaningful content to provide value to users and improve SEO',
				details: {
					affectedPages: shortContentPages.map(p => ({
						url: p.url,
						pageName: getPageNameFromUrl(p.url),
						wordCount: p.contentQuality.wordCount
					}))
				}
			});
		}
	}

	return issues;
}

function generateLinkValidationIssues(pages: AnalyzedPage[]): ValidationIssue[] {
	const issues: ValidationIssue[] = [];

	// Aggregate broken links across all pages
	const allBrokenLinks = pages.flatMap(page =>
		page.links.brokenLinks.map(link => ({
			...link,
			page: getPageNameFromUrl(page.url),
			pageUrl: page.url
		}))
	);

	if (allBrokenLinks.length > 0) {
		issues.push({
			id: 'broken-links-detected',
			category: 'Content & Accessibility',
			severity: 'error',
			message: `${allBrokenLinks.length} broken or suspicious link(s) detected`,
			description: 'Broken links create poor user experience and should be fixed or removed.',
			howToFix: 'Review and fix all broken links, or remove them if no longer needed',
			details: {
				brokenLinks: allBrokenLinks.map(link => ({
					href: link.href,
					text: link.text,
					page: link.page,
					pageUrl: link.pageUrl,
					status: link.status,
					error: link.error
				}))
			}
		});
	}

	// Check for pages with no external links (might indicate poor linking strategy)
	const pagesWithNoExternalLinks = pages.filter(page =>
		page.links.externalLinks === 0 && page.links.totalLinks > 3
	);

	if (pagesWithNoExternalLinks.length > 0) {
		issues.push({
			id: 'no-external-links',
			category: 'Content & Accessibility',
			severity: 'info',
			message: `${pagesWithNoExternalLinks.length} page(s) have no external links`,
			description: 'Strategic external linking can improve SEO and provide value to users.',
			howToFix: 'Consider adding relevant external links to authoritative sources where appropriate',
			details: {
				affectedPages: pagesWithNoExternalLinks.map(p => ({
					url: p.url,
					pageName: getPageNameFromUrl(p.url),
					totalLinks: p.links.totalLinks
				}))
			}
		});
	}

	// Check for pages with too many external links
	const pagesWithTooManyExternalLinks = pages.filter(page =>
		page.links.externalLinks > 20
	);

	if (pagesWithTooManyExternalLinks.length > 0) {
		issues.push({
			id: 'excessive-external-links',
			category: 'Content & Accessibility',
			severity: 'warning',
			message: `${pagesWithTooManyExternalLinks.length} page(s) have excessive external links`,
			description: 'Too many external links can dilute page authority and may appear spammy.',
			howToFix: 'Review external links and remove unnecessary ones, focus on quality over quantity',
			details: {
				affectedPages: pagesWithTooManyExternalLinks.map(p => ({
					url: p.url,
					pageName: getPageNameFromUrl(p.url),
					externalLinks: p.links.externalLinks
				}))
			}
		});
	}

	// Required utility pages must be reachable — linked from at least one crawled
	// page (nav, footer, or a utility section). Reviewers reject templates whose
	// Style Guide/Licenses/Changelog exist but are orphaned. Only meaningful when
	// more than one page was crawled (full-site scope).
	if (pages.length > 1) {
		const allInternalPaths = new Set<string>();
		for (const page of pages) {
			for (const path of page.links.internalLinkPaths || []) {
				allInternalPaths.add(path);
			}
		}

		const requiredSlugs = ['style-guide', 'licenses', 'changelog'];
		const unlinked = requiredSlugs.filter(slug => {
			const exact = `/${slug}`;
			if (allInternalPaths.has(exact)) return false;
			// Tolerate near-miss link targets (e.g. /license) so the slug check —
			// not this reachability check — reports slug problems.
			const fragment = slug.split('-')[0];
			if (slug === 'licenses' && [...allInternalPaths].some(isLicensesPath)) return false;
			return ![...allInternalPaths].some(path => path.includes(fragment));
		});

		if (unlinked.length > 0) {
			issues.push({
				id: 'required-pages-not-linked',
				category: 'Content & Accessibility',
				severity: 'error',
				message: `Required utility page(s) not linked from anywhere on the site: ${unlinked.map(slug => `/${slug}`).join(', ')}`,
				description: 'Style Guide, Licenses, and Changelog pages must be reachable from the published site (typically the footer), not just published at a URL.',
				howToFix: 'Add links to each required utility page from the footer or a utility navigation section.',
				details: {
					unlinkedPages: unlinked.map(slug => `/${slug}`),
					pagesCrawled: pages.length
				}
			});
		}
	}

	return issues;
}

function calculateContentStats(pages: AnalyzedPage[]) {
	const totalPages = pages.length;
	const pagesWithLoremIpsum = pages.filter(p => p.hasLoremIpsum).length;
	const headingHierarchyErrors = pages.filter(p =>
		p.headingHierarchy.h1Count !== 1 || p.headingHierarchy.hasSkippedLevels
	).length;

	const totalImages = pages.reduce((sum, page) => sum + page.imageCount, 0);
	const totalImagesWithAlt = pages.reduce((sum, page) => sum + (page.imageCount - page.imagesWithoutAlt), 0);
	const altTextCoverage = totalImages > 0 ? Math.round((totalImagesWithAlt / totalImages) * 100) : 100;

	// SEO statistics
	const pagesWithValidTitles = pages.filter(p => p.seo.hasValidTitle).length;
	const pagesWithValidDescriptions = pages.filter(p => p.seo.hasValidDescription).length;
	const pagesWithSEOIssues = pages.filter(p => !p.seo.hasValidTitle || !p.seo.hasValidDescription).length;

	// Calculate overall SEO compliance score
	const totalSEOChecks = totalPages * 2; // Title + Description for each page
	const passedSEOChecks = pagesWithValidTitles + pagesWithValidDescriptions;
	const seoComplianceScore = totalPages > 0 ? Math.round((passedSEOChecks / totalSEOChecks) * 100) : 100;

	// Content quality metrics
	const averageContentScore = totalPages > 0 ?
		Math.round(pages.reduce((sum, p) => sum + p.contentQuality.contentScore, 0) / totalPages) : 100;
	const pagesWithContentIssues = pages.filter(p => p.contentQuality.contentScore < 70).length;

	// Link analysis metrics
	const totalLinks = pages.reduce((sum, p) => sum + p.links.totalLinks, 0);
	const totalBrokenLinks = pages.reduce((sum, p) => sum + p.links.brokenLinks.length, 0);
	const averageLinksPerPage = totalPages > 0 ? Math.round(totalLinks / totalPages) : 0;

	return {
		totalPages,
		pagesWithLoremIpsum,
		headingHierarchyErrors,
		altTextCoverage,
		seoComplianceScore,
		pagesWithSEOIssues,
		averageContentScore,
		pagesWithContentIssues,
		totalLinks,
		totalBrokenLinks,
		averageLinksPerPage
	};
}
