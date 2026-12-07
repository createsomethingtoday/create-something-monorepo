/**
 * TypeScript type definitions for the Webflow Way Validator Worker
 */

export type ReviewJobStatus =
	| 'queued'
	| 'running'
	| 'completed'
	| 'failed'
	| 'cancelled';

// Request/Response Types
export interface ValidationRequest {
	siteUrl: string;
	designerData: DesignerData;
	pageSlugs?: string[]; // Additional page slugs to validate beyond auto-discovery
	options?: ValidationOptions;
}

// Batched asset validation for 100% coverage
export interface AssetBatchRequest {
	siteUrl: string;
	assets: AssetData[]; // Assets to validate in this batch
	batchIndex: number;
	totalAssets: number;
}

export interface AssetBatchResponse {
	results: AnalyzedAsset[];
	issues: ValidationIssue[];
	processedCount: number;
	totalAssets: number;
	isComplete: boolean;
	remainingAssets?: AssetData[]; // Assets still to process
}

export interface ValidationResponse {
	siteUrl: string;
	workerVersion?: string;
	timestamp: string;
	analysis: {
		assets: AssetAnalysisResult;
		content: ContentAnalysisResult;
		accessibility: AccessibilityAnalysisResult;
		interactions: InteractionsAnalysisResult;
		customCode: CustomCodeAnalysisResult;
		// performance removed: too estimative without real browser metrics
	};
	summary: {
		totalIssues: number;
		criticalErrors: number;
		coverageImprovement: string;
	};
}

export interface ReviewStartRequest {
	siteUrl: string;
	pageSlugs: string[];
	designerData: unknown;
	checks?: string[];
	options?: ValidationOptions;
	correlationId?: string;
}

export interface ReviewStartResponse {
	jobId: string;
	statusUrl: string;
	eventsUrl: string;
	startedAt: string;
}

export interface ReviewStatusResponse {
	jobId: string;
	status: ReviewJobStatus;
	progress: number;
	message: string;
	startedAt: string;
	updatedAt: string;
	completedAt: string | null;
	correlationId?: string;
	fallbackUsed?: boolean;
	result?: unknown;
	error?: string;
}

export interface SnippetInstallRequest {
	siteId: string;
	siteName?: string;
	installTarget: 'head';
	mode: 'programmatic' | 'webflow-api' | 'manual-fallback';
	/** Designer identity token passed for future app-auth lookup; not a Data API access token. */
	idToken?: string;
}

export interface SnippetInstallResponse {
	installed: boolean;
	bridgeToken: string;
	snippetVersion: string;
	installMethod: 'webflow-api' | 'manual-fallback';
	status: 'active' | 'pending_manual' | 'failed';
	message?: string;
}

export interface SnippetStatusResponse extends SnippetInstallResponse {
	siteId: string;
	siteName?: string | null;
	updatedAt: string;
}

export interface SnippetRotateTokenRequest {
	siteId: string;
	siteName?: string;
}

export interface ValidationRunScope {
	selectedChecks: string[];
	pageScope: 'all' | 'current';
	publishedChecks: 'full' | 'designer-only';
	pageSlugsCount: number;
}

export interface ValidationSubmitRequest {
	siteId: string;
	siteName?: string;
	siteUrl?: string;
	/** Optional site-access proof for clients without the Designer bridge snippet. */
	evidence?: {
		type?: string;
		accessToken?: string;
	};
	validationResults: {
		url?: string;
		summary?: Record<string, unknown>;
		categories?: Array<{
			category?: string;
			passed?: boolean;
			issues?: Array<{
				id?: string;
				severity?: string;
				message?: string;
				howToFix?: string;
				location?: string;
				details?: {
					pages?: unknown;
					duplicates?: unknown;
					[key: string]: unknown;
				};
			}>;
		}>;
		scope?: Partial<ValidationRunScope>;
		/** Designer-side run times in milliseconds and item counts per step. Diagnostic only. */
		timings?: unknown;
	};
}

export interface ValidationSubmitResponse {
	success: boolean;
	accepted: boolean;
	persisted: boolean;
	siteId: string;
	siteName?: string | null;
	message: string;
	submittedAt: string;
	recordId?: string;
	reason?: 'record_not_found' | 'airtable_not_configured' | 'rate_limited';
	limit: {
		windowMs: number;
		maxSubmissions: number;
		remaining: number;
		resetAt: string;
		retryAfterSeconds?: number;
	};
	anomaly: {
		flagged: boolean;
		reasons: string[];
	};
	artifact?: {
		persisted: boolean;
		key?: string;
		sha256?: string;
		byteSize?: number;
		reason?: 'r2_not_configured' | 'r2_write_failed';
	};
	/** Verified site-access evidence, or null when the submission carried none. */
	evidence?: OauthSiteAccessEvidence | null;
}

/** Stored proof that the submitter could read the site through Webflow's MCP server. */
export interface OauthSiteAccessEvidence {
	type: 'oauth_site_access';
	verified: true;
	verifiedAt: string;
	workspaceId: string | null;
	accessTokenSha256: string;
	rawAccessTokenStored: false;
	publishedHosts: string[];
}

export interface ValidationOptions {
	skipAssets?: boolean;
	skipContent?: boolean;
	skipPerformance?: boolean;
	skipAccessibility?: boolean;
	maxPages?: number;
	/**
	 * Page slugs/paths to exclude from content analysis (leading "/" optional).
	 * This is primarily used to skip intentional demo pages like Style Guide.
	 */
	excludePageSlugs?: string[];
	/**
	 * Controls how many pages the content validator analyzes.
	 * - 'all' (default): analyze homepage + additional pages (from slugs or discovery)
	 * - 'current': analyze only the current page slug (or homepage fallback)
	 */
	pageScope?: 'all' | 'current';
	/**
	 * True when `pageSlugs` is the full static page list from the Designer.
	 * The worker sets it from the Designer data; a value from the client is
	 * replaced. A page list from a sitemap or from links can be cut short.
	 */
	pageListComplete?: boolean;
	/**
	 * The template's Webflow preview link
	 * (`https://preview.webflow.com/preview/<site>?preview=<token>`). With it,
	 * the unused styles check reads the Designer's own site data and gives
	 * the list that the Designer's Clean up panel gives. Without it, or when
	 * the link does not load, the check compares the published pages.
	 */
	previewUrl?: string;
	/**
	 * Path of the Designer site data on the preview host. The worker sets it
	 * from its `PREVIEW_SITE_DATA_PATH` secret; a value from the client is
	 * replaced. Without it, `previewUrl` is not used.
	 */
	previewSiteDataPath?: string;
	/** The Variable share block. Only the worker sets it, from its variable `VARIABLE_SHARE_BLOCK`. */
	variableShareBlock?: boolean;
	/** The block of the alt text finding from the Designer's site data. Only the worker sets it, from its variable `ALT_TEXT_DESIGNER_BLOCK`. */
	designerAltTextBlock?: boolean;
	/**
	 * Policy of the unused styles check. The worker sets it from its
	 * settings; a value from the client is replaced.
	 */
	unusedStylesPolicy?: { expiredLink: 'note' | 'block'; frameworkClasses: 'count' | 'remove'; publishedLimit: number; keepStyleLimit: number };
	/**
	 * The current page slug from the Designer (e.g., "/about").
	 * Used when pageScope is 'current'.
	 */
	currentPageSlug?: string;
	/**
	 * Fine-grained toggles for Content & Accessibility subchecks.
	 * Any key left undefined is treated as enabled.
	 */
	contentChecks?: {
		lorem?: boolean;
		headings?: boolean;
		altText?: boolean;
		seo?: boolean;
		links?: boolean;
		contentQuality?: boolean;
	};
}

// Designer Data (from Webflow Extension)
export interface DesignerData {
	variables?: VariableData;
	components: ComponentData[];
	styles: StyleData[];
	pages: PageData[];
	assets: AssetData[];
	siteInfo?: SiteInfo;
	/** Site breakpoints (Designer API 2.2+). Absent on older extensions/runtimes. */
	mediaQueries?: MediaQueryData[];
}

export interface MediaQueryData {
	id: string;
	name: string;
	minWidth: number | null;
	maxWidth: number | null;
	isBase: boolean;
}

export interface VariableData {
	collections: VariableCollection[];
}

export interface VariableCollection {
	id: string;
	name: string;
	variables: Variable[];
	modes?: VariableMode[];
}

export interface VariableMode {
	id: string;
	name: string;
	// Designer API 2.2+: breakpoint driving an automatic mode, null for a manual
	// mode. Absent when the extension/runtime could not report it.
	breakpointId?: string | null;
}

export interface Variable {
	id: string;
	name: string;
	type: string;
	value: any;
}

export interface ComponentData {
	id: string;
	name: string;
	type: string;
	instances?: number;
	isNested?: boolean;
	// Designer API 2.2+. Absent or null when the runtime did not report the field.
	readOnly?: boolean | null;
	codeComponent?: boolean | null;
	library?: ComponentLibraryInfo | null;
}

export interface ComponentLibraryInfo {
	id: string | null;
	name: string | null;
}

export interface StyleData {
	id: string;
	name: string;
	/**
	 * 'global' | 'combo' | 'tag' | 'element' | 'descendant' from Designer API 2.2+.
	 * Older extensions always send 'class'.
	 */
	type: string;
	/** 'library' for Shared Library / AI Site Generation imports. Absent on older extensions. */
	source?: 'site' | 'library';
	isHtmlTag?: boolean;
	hasVariables?: boolean;
	properties?: Record<string, any>;
	/** Whitelisted properties (width, min-width, max-width) keyed by breakpoint id. */
	breakpointProperties?: Record<string, Record<string, string>>;
}

export interface PageData {
	id: string;
	name: string;
	slug: string;
	type: string;
	path?: string;
	publishPath?: string | null;
	collectionId?: string | null;
	collectionName?: string | null;
	isCmsTemplate?: boolean;
	isDraft?: boolean;
	kind?: string;
	isHomePage?: boolean;
	seo?: {
		title?: string;
		description?: string;
		openGraphTitle?: string;
		openGraphDescription?: string;
		openGraphImage?: string;
	};
}

export interface AssetData {
	id: string;
	name: string;
	url: string;
	mimeType: string;
	altText?: string;
}

export interface SiteInfo {
	name: string;
	id: string;
}

// Analysis Results
export interface AssetAnalysisResult {
	issues: ValidationIssue[];
	stats: {
		totalAssets: number;
		oversizedAssets: number;
		unoptimizedAssets: number;
		unusedAssets: number;
		licensingIssues: number;
		totalPageWeight: number;
	};
	assets: AnalyzedAsset[];
}

export interface ContentAnalysisResult {
	issues: ValidationIssue[];
	stats: {
		totalPages: number;
		pagesWithLoremIpsum: number;
		headingHierarchyErrors: number;
		altTextCoverage: number;
		seoComplianceScore: number;
		pagesWithSEOIssues: number;
		averageContentScore: number;
		pagesWithContentIssues: number;
		totalLinks: number;
		totalBrokenLinks: number;
		averageLinksPerPage: number;
		/** CMS item pages read as a sample, in addition to the page list. Absent on a current-page run. */
		cmsItemPagesChecked?: number;
		/** Paths of those item pages. The sample is the same on each run while the site's links do not change. */
		cmsItemPagePaths?: string[];
		/**
		 * Slugs of the collections that have at least one item linked on the published site
		 * (first segment of the item paths). Absent when the run read no published pages for it.
		 */
		cmsLinkedCollections?: string[];
	};
	pages: AnalyzedPage[];
}

export interface PerformanceAnalysisResult {
	issues: ValidationIssue[];
	stats: {
		totalPageWeight: number;
		renderBlockingResources: number;
		lazyLoadingImplemented: boolean;
		averageLoadTime: number;
	};
	metrics: PerformanceMetrics;
}

export interface AccessibilityAnalysisResult {
	issues: ValidationIssue[];
	stats: {
		missingAltText: number;
		headingStructureErrors: number;
		wcagComplianceScore: number;
	};
	audit: AccessibilityAudit;
}

export interface InteractionsAnalysisResult {
	issues: ValidationIssue[];
	stats: {
		legacyIx2Detected: boolean | null;
		legacyIx2Count: number;
		pagesRequested: number;
		pagesAnalyzed: number;
		pagesFailed: number;
		pagesSkipped?: number;
		pagesWithLegacyIx2: number;
		analysisComplete: boolean;
			analysisStatus: 'completed' | 'partial' | 'failed';
			errorMessage?: string;
			skippedCmsTemplateSlugs?: string[];
			cmsItemUrlsDiscovered?: number;
			cmsItemUrlsValidated?: number;
			cmsTemplateCoverageStatus?: 'none' | 'covered' | 'partial' | 'uncovered';
			cmsTemplateCoverage?: CmsTemplateCoverage[];
		};
		pages: Array<{
			url: string;
			legacyIx2Detected: boolean;
			legacyIx2Count: number;
			source?: 'page' | 'cms-item';
			cmsTemplateSlug?: string;
			discoverySource?: 'sitemap' | 'link';
			matches: Array<{
				label: string;
				count: number;
			}>;
		}>;
	}

export interface CmsTemplateCoverage {
	templateSlug: string;
	collectionId?: string;
	collectionName?: string;
	candidateSlugs: string[];
	discoveredUrls: string[];
	validatedUrls: string[];
	status: 'covered' | 'uncovered';
		source?: 'sitemap' | 'link';
	}

// Detailed Analysis Types
export interface AnalyzedAsset {
	url: string;
	name: string;
	size: number;
	format: string;
	isOptimized: boolean;
	usageCount: number;
	hasLicensingIssues: boolean;
	recommendedAction?: string;
}

export interface CustomCodeAnalysisResult {
	issues: ValidationIssue[];
	stats: {
		fontCustomCodeFindings: number;
		schemaMarkupFindings: number;
		analysisComplete: boolean;
	};
}

export interface AnalyzedPage {
	url: string;
	title: string;
	hasLoremIpsum: boolean;
	headingHierarchy: HeadingHierarchy;
	imageCount: number;
	imagesWithoutAlt: number;
	imagesWithoutAltDetails?: Array<{
		src: string;
		context: string;
		selector?: string;
	}>;
	/** Images without a positive width and height attribute (layout shift; reviewers ask for both). */
	imagesMissingDimensions?: number;
	/** Images with no width and height attributes whose space the published CSS reserves. */
	imagesSizedByCss?: number;
	imagesMissingDimensionsDetails?: Array<{
		src: string;
		selector: string;
	}>;
	/** Reviewer standards found on this page (validators/reviewer-standards.ts). */
	reviewerAudit?: ReviewerPageAudit;
	/** A CMS item page read as a sample; it is not in the page list of the run. */
	isCmsItemSample?: boolean;
	seo: PageSEOData;
	links: LinkAnalysis;
	contentQuality: ContentQualityAnalysis;
}

export type ReviewerStandardId =
	| 'form-default-messages'
	| 'form-default-names'
	| 'video-play-pause'
	| '404-navigation'
	| 'licenses-link'
	| 'default-favicon'
	| 'trademark-symbols'
	| 'self-promotion'
	| 'licenses-boilerplate'
	| 'gsap-instructions-page'
	| 'powered-by-webflow';

export interface ReviewerPageAudit {
	url: string;
	/** Pathname without a trailing slash; "/" for the home page. */
	path: string;
	/** One detail line per reviewer standard this page fails. */
	findings: Partial<Record<ReviewerStandardId, string>>;
	hasNav: boolean;
	hasFooter: boolean;
	/** The page calls GSAP from inline custom code (not only Webflow's own GSAP-powered Interactions). */
	usesCustomGsap: boolean;
	/** What the review-note checks read on the page. */
	notes?: ReviewNotePageData;
}

export type ReviewNoteCheckId =
	| 'links-placeholder-href'
	| 'links-placeholder-social'
	| 'links-own-domain-absolute'
	| 'links-other-webflow-site'
	| 'links-internal-not-found'
	| 'cms-collection-over-item-limit'
	| 'changelog-future-date'
	| 'powered-by-webflow-target'
	| 'gsap-interactions-instructions-page'
	| 'licenses-asset-type-not-listed'
	| 'licenses-flaticon-attribution'
	| 'licenses-ai-not-identified'
	| 'licenses-ai-source-unclear'
	| 'licenses-ai-images-not-identified'
	| 'licenses-icons-logos-not-listed'
	| 'form-labels-missing'
	| 'assets-other-project'
	| 'instructions-library-not-named'
	| 'self-promotion-wording';

export interface ReviewNotePageData {
	/** Site id on the html element. */
	siteId?: string;
	/** The page is a CMS item page: the platform writes data-wf-collection on its html element. */
	isCmsItemPage: boolean;
	/** Links with the target "#" that are not controls (tabs, lightboxes, menu buttons, interaction triggers). */
	placeholderLinks: Array<{ context: 'navigation' | 'footer' | 'button' | 'social' | 'other'; label: string }>;
	/** Links that hold the full address of the page's own host (samples). */
	ownDomainLinks: string[];
	/** Hosts of other webflow.io sites the page links to. */
	otherWebflowSites: string[];
	/** Pathnames of this site that the page links to. */
	internalTargets: string[];
	/** Item pathnames ("/collection/item") linked from a collection list on the page. */
	cmsItemPaths: string[];
	/** Footer links to webflow.com, and footer links that read "Webflow". `target` is host and path, "webflow.com" for the home page. */
	footerWebflowLinks: Array<{ text: string; target: string }>;
	/** Asset folders of cdn.prod.website-files.com that the page's images and videos use. */
	assetPrefixes: Record<string, { count: number; inCollectionList: boolean }>;
	loadsGsap: boolean;
	usesVideo: boolean;
	usesLottie: boolean;
	/** Names of the known libraries (Lenis, Swiper, ...) that the page loads from a script file, a style file or inline code. */
	libraries: string[];
	/** Self-promotion wording on the page: offers of a Figma file, Figma preview links and sales wording. Each entry is the matched text. */
	selfPromotion: string[];
	/** Form inputs with no label, no aria-label and no aria-labelledby (the page's forms). */
	unlabeledInputs: Array<{ tag: string; type: string; id?: string; name?: string; placeholder?: string }>;
	/** The page shows an inline SVG or an SVG image (an icon). Left false on specimen pages. */
	usesSvgIcons: boolean;
	/** The page shows a row of 3 or more logo images, or a marquee of images. */
	hasLogoStrip: boolean;
	/** Visible text. Kept only for the Licenses, Changelog and Instructions pages. */
	pageText?: string;
	/** Licenses page only: the blocks, list items, rows and heading sections that can hold one asset entry. */
	licenseEntries?: string[];
}

export interface PageSEOData {
	title: string | null;
	titleLength: number;
	metaDescription: string | null;
	metaDescriptionLength: number;
	hasValidTitle: boolean;
	hasValidDescription: boolean;
	openGraph: {
		title: string | null;
		description: string | null;
		image: string | null;
		url: string | null;
	};
	twitterCard: {
		title: string | null;
		description: string | null;
		image: string | null;
	};
	canonical: string | null;
	robots: string | null;
}

export interface LinkAnalysis {
	totalLinks: number;
	internalLinks: number;
	internalLinkPaths?: string[];
	externalLinks: number;
	brokenLinks: Array<{
		href: string;
		text: string;
		status: 'broken' | 'suspicious' | 'redirect';
		statusCode?: number;
		error?: string;
	}>;
	emailLinks: number;
	phoneLinks: number;
	anchorLinks: number;
	downloadLinks: number;
	socialMediaLinks: number;
}

export interface ContentQualityAnalysis {
	hasPlaceholderContent: boolean;
	hasLoremIpsum: boolean;
	hasWebflowDefaults: boolean;
	hasGenericContent: boolean;
	contentScore: number; // 0-100
	issues: Array<{
		type: 'placeholder' | 'lorem' | 'generic' | 'webflow-default' | 'short-content' | 'duplicate-content';
		text: string;
		location: string;
		severity: 'error' | 'warning' | 'info';
		matches?: Array<{
			pattern: string;
			sample: string;
		}>;
	}>;
	wordCount: number;
	readabilityScore?: number;
	duplicateContent: Array<{
		text: string;
		occurrences: number;
		pages: string[];
	}>;
}

export interface HeadingHierarchy {
	h1Count: number;
	hasSkippedLevels: boolean;
	structure: Array<{
		level: number;
		text: string;
		position: number;
	}>;
	skippedLevelTransitions?: Array<{
		fromLevel: number;
		toLevel: number;
		fromPosition: number;
		toPosition: number;
		fromText: string;
		toText: string;
		missingLevel: number;
	}>;
}

export interface PerformanceMetrics {
	firstContentfulPaint: number;
	largestContentfulPaint: number;
	cumulativeLayoutShift: number;
	totalBlockingTime: number;
	pageWeight: number;
	resourceCounts: {
		images: number;
		scripts: number;
		stylesheets: number;
		fonts: number;
	};
}

export interface AccessibilityAudit {
	altTextCoverage: AltTextAudit;
	headingStructure: HeadingStructureAudit;
	formLabels: FormLabelAudit;
	focusManagement: FocusAudit;
}

export interface AltTextAudit {
	totalImages: number;
	imagesWithAlt: number;
	imagesWithoutAlt: Array<{
		src: string;
		context: string;
		isDecorative: boolean;
		selector?: string;
	}>;
	coveragePercentage: number;
}

export interface HeadingStructureAudit {
	isValid: boolean;
	errors: Array<{
		type: 'multiple_h1' | 'skipped_level' | 'empty_heading';
		description: string;
		element: string;
	}>;
}

export interface FormLabelAudit {
	totalInputs: number;
	inputsWithLabels: number;
	unlabeledInputs: Array<{
		type: string;
		id?: string;
		placeholder?: string;
	}>;
}

export interface FocusAudit {
	focusableElements: number;
	elementsWithoutFocusStyles: number;
	tabOrderIssues: Array<{
		element: string;
		issue: string;
	}>;
}

// Core Validation Types
export interface ValidationIssue {
	id: string;
	category: string;
	severity: 'error' | 'warning' | 'info';
	message: string;
	description?: string;
	howToFix?: string;
	location?: string;
	element?: string;
	details?: Record<string, any>;
}

// HTML Analysis Types
export interface ParsedHTML {
	rawHtml: string;
	document: Document;
	images: HTMLImageElement[];
	links: HTMLAnchorElement[];
	forms: HTMLFormElement[];
	headings: HTMLHeadingElement[];
	scripts: HTMLScriptElement[];
	stylesheets: HTMLLinkElement[];
}

// Utility Types
export interface FetchResult {
	html: string;
	status: number;
	headers: Record<string, string>;
	size: number;
	loadTime: number;
}

export interface AssetFetchResult {
	buffer: ArrayBuffer;
	size: number;
	mimeType: string;
	headers: Record<string, string>;
}
