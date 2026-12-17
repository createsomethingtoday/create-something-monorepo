import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

vi.mock('../src/utils/fetch-utils', () => {
	const fetchHTML = vi.fn(async (url: string) => ({
		html: '<!doctype html><html><head><title>Test</title></head><body></body></html>',
		status: 200,
		headers: {},
		size: 0,
		loadTime: 0
	}));
	const fetchAsset = vi.fn(async () => ({
		buffer: new ArrayBuffer(0),
		size: 0,
		mimeType: 'image/webp',
		headers: {}
	}));
	const fetchAssetMetadata = vi.fn(async () => ({
		size: 0,
		mimeType: 'image/webp',
		headers: {}
	}));

	const parseHTML = vi.fn(() => ({
		rawHtml: '<!doctype html><html><head><title>Test</title></head><body></body></html>',
		document: {
			querySelector: (selector: string) => {
				if (selector === 'title') return { textContent: 'Test' };
				return null;
			},
			querySelectorAll: () => [],
			body: { textContent: '', innerHTML: '' }
		},
		images: [],
		links: [],
		forms: [],
		headings: [],
		scripts: [],
		stylesheets: []
	}));

	const isPlatformManagedHeading = (heading: any) => {
		const className = typeof heading.getAttribute === 'function'
			? heading.getAttribute('class') || ''
			: heading.className || '';
		return /(?:^|\s)w-commerce-/.test(className);
	};

	return { fetchHTML, parseHTML, fetchAsset, fetchAssetMetadata, isPlatformManagedHeading };
});

import { validateDesignerData } from '../src/validators/designer-validator';
import { analyzeImageDimensions, generateContentIssues, validateContent } from '../src/validators/content-validator';
import { validateAccessibility } from '../src/validators/accessibility-validator';
import { validateInteractions } from '../src/validators/interactions-validator';
import { generateAssetIssues } from '../src/validators/asset-validator';
import { analyzeImageOptimization } from '../src/utils/asset-utils';
import { fetchHTML, parseHTML } from '../src/utils/fetch-utils';
import worker from '../src/index';

function createParsedHTML(overrides: Partial<any> = {}) {
	return {
		rawHtml: '<!doctype html><html><head><title>Test</title></head><body></body></html>',
		document: {
			querySelector: (selector: string) => {
				if (selector === 'title') return { textContent: 'Test' };
				return null;
			},
			querySelectorAll: () => [],
			body: { textContent: '', innerHTML: '' }
		},
		images: [],
		links: [],
		forms: [],
		headings: [],
		scripts: [],
		stylesheets: [],
		...overrides
	};
}

function createImage(attrs: Record<string, string | null>, extras: Partial<any> = {}) {
	return {
		getAttribute: (name: string) => name in attrs ? attrs[name] : null,
		hasAttribute: (name: string) => name in attrs,
		className: attrs.class || '',
		src: attrs.src || undefined,
		...extras
	};
}

beforeEach(() => {
	vi.mocked(fetchHTML).mockResolvedValue({
		html: '<!doctype html><html><head><title>Test</title></head><body></body></html>',
		status: 200,
		headers: {},
		size: 0,
		loadTime: 0
	});
	vi.mocked(parseHTML).mockReturnValue(createParsedHTML());
});

afterEach(() => {
	vi.unstubAllGlobals();
});

function createExecutionContext() {
	return {
		waitUntil: vi.fn(),
		passThroughOnException: vi.fn()
	} as unknown as ExecutionContext;
}

async function sha256ForTest(value: string) {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
	return Array.from(new Uint8Array(digest))
		.map((byte) => byte.toString(16).padStart(2, '0'))
		.join('');
}

describe('Custom code policy', () => {
	it('returns a blocking validation issue for fonts loaded through published head code', async () => {
		vi.mocked(fetchHTML).mockResolvedValue({
			html: `<!doctype html><html><head>
				<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces&display=swap">
			</head><body></body></html>`,
			status: 200,
			headers: { 'content-type': 'text/html' },
			size: 0,
			loadTime: 0
		});

		const response = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/validate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					siteUrl: 'https://manual-font-links.webflow.io',
					designerData: { components: [], styles: [], pages: [], assets: [] },
					options: {
						skipAssets: true,
						skipContent: true,
						skipAccessibility: true
					}
				})
			}),
			{},
			createExecutionContext()
		);

		expect(response.status).toBe(200);
		const payload = await response.json() as any;
		expect(payload.analysis.customCode.issues).toEqual([
			expect.objectContaining({
				id: 'custom-code-font-loading',
				category: 'Custom Code & Site Settings',
				severity: 'error'
			})
		]);
	});

	it('blocks published JSON-LD schema markup for new Marketplace submissions', async () => {
		vi.mocked(fetchHTML).mockResolvedValue({
			html: `<!doctype html><html><head>
				<script type="application/ld+json">
					{
						"@context": "https://schema.org",
						"@type": "WebSite",
						"name": "Webflow Template",
						"description": "Included Figma File"
					}
				</script>
			</head><body></body></html>`,
			status: 200,
			headers: { 'content-type': 'text/html' },
			size: 0,
			loadTime: 0
		});

		const response = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/validate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					siteUrl: 'https://schema-template.webflow.io',
					designerData: { components: [], styles: [], pages: [], assets: [] },
					options: {
						skipAssets: true,
						skipContent: true,
						skipAccessibility: true
					}
				})
			}),
			{},
			createExecutionContext()
		);

		expect(response.status).toBe(200);
		const payload = await response.json() as any;
		expect(payload.analysis.customCode.issues).toEqual([
			expect.objectContaining({
				id: 'custom-code-schema-markup-not-allowed',
				category: 'Custom Code & Site Settings',
				severity: 'error'
			})
		]);
	});
});

describe('Designer Validator', () => {
	it('reports missing core designer primitives instead of skipping the categories', async () => {
		const result = await validateDesignerData({
			variables: undefined,
			components: [],
			styles: [],
			pages: [],
			assets: []
		} as any);

		expect(result.categories.find((category) => category.category === 'Variables')?.issues.some((issue) => issue.id === 'variables.none')).toBe(true);
		expect(result.categories.find((category) => category.category === 'Components')?.issues.some((issue) => issue.id === 'components.none')).toBe(true);
		expect(result.categories.find((category) => category.category === 'Styles')?.issues.some((issue) => issue.id === 'styles.missing-typography')).toBe(true);
		expect(result.categories.find((category) => category.category === 'Required Pages')?.issues.some((issue) => issue.id === 'required-pages.missing-style-guide')).toBe(true);
		expect(result.categories.find((category) => category.category === 'Page Structure')?.issues.some((issue) => issue.id === 'pages.no-pages')).toBe(true);
	});

	it('accepts Title Case variables with "/" grouping and numeric tokens (including 2XLarge)', async () => {
		const result = await validateDesignerData({
			variables: {
				collections: [
					{
						id: 'col_colors',
						name: 'Colors',
						variables: [
							{ id: 'v1', name: 'Primary 100', type: 'color', value: null },
							{ id: 'v2', name: 'Primary 200', type: 'color', value: null },
							{ id: 'v3', name: 'Primary 300', type: 'color', value: null }
						]
					},
					{
						id: 'col_typo',
						name: 'Typography',
						variables: [
							{ id: 'v4', name: 'Typography/Body Font', type: 'string', value: null },
							{ id: 'v5', name: 'Heading Size/2XLarge', type: 'string', value: null }
						]
					}
				]
			},
			components: [],
			styles: [],
			pages: [],
			assets: []
		});

		const variablesCategory = result.categories.find(c => c.category === 'Variables');
		expect(variablesCategory).toBeTruthy();
		const namingIssue = variablesCategory!.issues.find(i => i.id === 'variables.naming');
		expect(namingIssue).toBeUndefined();
	});

	it('does not report missing variable modes when mode data is absent from the Designer payload', async () => {
		const result = await validateDesignerData({
			variables: {
				collections: [
					{
						id: 'col_colors',
						name: 'Colors',
						variables: [
							{ id: 'v1', name: 'Primary 100', type: 'color', value: null },
							{ id: 'v2', name: 'Primary 200', type: 'color', value: null },
							{ id: 'v3', name: 'Primary 300', type: 'color', value: null }
						]
					}
				]
			},
			components: [],
			styles: [],
			pages: [],
			assets: []
		});

		const modesCategory = result.categories.find(c => c.category === 'Variable Modes');
		expect(modesCategory).toBeTruthy();
		expect(modesCategory!.passed).toBe(true);
		expect(modesCategory!.issues.find(i => i.id === 'modes.none')).toBeUndefined();
		expect(modesCategory!.issues.find(i => i.id === 'modes.unavailable')).toBeTruthy();
		expect(modesCategory!.stats?.modeDataAvailable).toBe(false);
	});

	it('reports missing variable modes only when mode data was collected and empty', async () => {
		const result = await validateDesignerData({
			variables: {
				collections: [
					{
						id: 'col_colors',
						name: 'Colors',
						variables: [
							{ id: 'v1', name: 'Primary 100', type: 'color', value: null },
							{ id: 'v2', name: 'Primary 200', type: 'color', value: null },
							{ id: 'v3', name: 'Primary 300', type: 'color', value: null }
						],
						modes: []
					}
				]
			},
			components: [],
			styles: [],
			pages: [],
			assets: []
		});

		const modesCategory = result.categories.find(c => c.category === 'Variable Modes');
		expect(modesCategory).toBeTruthy();
		expect(modesCategory!.issues.find(i => i.id === 'modes.none')).toBeTruthy();
		expect(modesCategory!.issues.find(i => i.id === 'modes.unavailable')).toBeUndefined();
		expect(modesCategory!.stats?.modeDataAvailable).toBe(true);
	});

	it('recognizes responsive variable modes collected from Designer collections', async () => {
		const result = await validateDesignerData({
			variables: {
				collections: [
					{
						id: 'col_spacing',
						name: 'Spacing',
						variables: [
							{ id: 'v1', name: 'Spacing 100', type: 'size', value: null },
							{ id: 'v2', name: 'Spacing 200', type: 'size', value: null },
							{ id: 'v3', name: 'Spacing 300', type: 'size', value: null }
						],
						modes: [
							{ id: 'mode_tablet', name: 'Tablet' },
							{ id: 'mode_mobile', name: 'Mobile' }
						]
					}
				]
			},
			components: [],
			styles: [],
			pages: [],
			assets: []
		});

		const modesCategory = result.categories.find(c => c.category === 'Variable Modes');
		expect(modesCategory).toBeTruthy();
		expect(modesCategory!.issues.find(i => i.id === 'modes.good')).toBeTruthy();
		expect(modesCategory!.issues.find(i => i.id === 'modes.none')).toBeUndefined();
		expect(modesCategory!.stats).toMatchObject({
			totalModes: 2,
			collectionsWithModes: 1,
			hasResponsiveModes: true,
			responsiveModeNamesDetected: true,
			modeDataAvailable: true
		});
	});

	it('does not warn when variable modes exist but their names are not breakpoint keywords', async () => {
		const result = await validateDesignerData({
			variables: {
				collections: [
					{
						id: 'col_modes',
						name: 'Design Modes',
						variables: [
							{ id: 'v1', name: 'Spacing 100', type: 'size', value: null },
							{ id: 'v2', name: 'Spacing 200', type: 'size', value: null },
							{ id: 'v3', name: 'Spacing 300', type: 'size', value: null }
						],
						modes: [
							{ id: 'mode_1', name: 'Compact' },
							{ id: 'mode_2', name: 'Comfortable' },
							{ id: 'mode_3', name: 'Dense' },
							{ id: 'mode_4', name: 'Expanded' }
						]
					}
				]
			},
			components: [],
			styles: [],
			pages: [],
			assets: []
		});

		const modesCategory = result.categories.find(c => c.category === 'Variable Modes');
		expect(modesCategory).toBeTruthy();
		expect(modesCategory!.passed).toBe(true);
		expect(modesCategory!.issues.find(i => i.id === 'modes.good')).toBeTruthy();
		expect(modesCategory!.issues.find(i => i.id === 'modes.no-responsive')).toBeUndefined();
		expect(modesCategory!.stats).toMatchObject({
			totalModes: 4,
			collectionsWithModes: 1,
			responsiveModeNamesDetected: false,
			modeNames: ['Compact', 'Comfortable', 'Dense', 'Expanded'],
			modeDataAvailable: true
		});
	});

	it('accepts common Webflow class naming formats (combo-like, acronyms, numeric modifiers)', async () => {
		const result = await validateDesignerData({
			variables: undefined,
			components: [],
			styles: [
				{ id: 's_body', name: 'Body', type: 'style' },
				{ id: 's_heading', name: 'Heading', type: 'style' },
				{ id: 's_combo', name: 'CTA Image 3rd', type: 'style' },
				{ id: 's_width', name: 'Max Width 30', type: 'style' },
				{ id: 's_state', name: 'Is 1st', type: 'style' },
				{ id: 's_clientfirst', name: 'section testimonials dark', type: 'style' },
				{ id: 's_bem', name: 'block__element--modifier', type: 'style' },
				{ id: 's_camel', name: 'heroContainerElement', type: 'style' },
				{ id: 's_pascal', name: 'HeroContainerElement', type: 'style' }
			] as any,
			pages: [],
			assets: []
		} as any);

		const stylesCategory = result.categories.find(c => c.category === 'Styles');
		expect(stylesCategory).toBeTruthy();
		const namingIssue = stylesCategory!.issues.find(i => i.id === 'styles.naming-inconsistent');
		expect(namingIssue).toBeUndefined();
	});

	it('rejects class names that encode literal units (e.g., 30px, 2rem)', async () => {
		const result = await validateDesignerData({
			variables: undefined,
			components: [],
			styles: [
				{ id: 's_body', name: 'Body', type: 'style' },
				{ id: 's_heading', name: 'Heading', type: 'style' },
				{ id: 's_bad_px', name: 'Max Width 30px', type: 'style' },
				{ id: 's_bad_rem', name: 'Padding 2rem', type: 'style' },
				{ id: 's_ok', name: 'Max Width 30', type: 'style' }
			] as any,
			pages: [],
			assets: []
		} as any);

		const stylesCategory = result.categories.find(c => c.category === 'Styles');
		expect(stylesCategory).toBeTruthy();
		const namingIssue = stylesCategory!.issues.find(i => i.id === 'styles.naming-inconsistent');
		expect(namingIssue).toBeTruthy();
		const sample = (namingIssue as any).details?.sample || [];
		expect(sample.join(' ')).toMatch(/Max Width 30px|Padding 2rem/);
	});

	it('rejects non-compliant variable names (lowercase, underscores)', async () => {
		const result = await validateDesignerData({
			variables: {
				collections: [
					{
						id: 'col_colors',
						name: 'Colors',
						variables: [
							{ id: 'v1', name: 'Primary_Color', type: 'color', value: null },
							{ id: 'v2', name: 'primary color', type: 'color', value: null },
							{ id: 'v3', name: 'Primary 100', type: 'color', value: null }
						]
					}
				]
			},
			components: [],
			styles: [],
			pages: [],
			assets: []
		});

		const variablesCategory = result.categories.find(c => c.category === 'Variables');
		expect(variablesCategory).toBeTruthy();
		const namingIssue = variablesCategory!.issues.find(i => i.id === 'variables.naming');
		expect(namingIssue).toBeTruthy();
		const sample = (namingIssue as any).details?.sample || [];
		expect(sample.join(' ')).toMatch(/Primary_Color|primary color/);
	});

	it('requires exact root slugs for Style Guide, Licenses, Changelog and a custom 404', async () => {
		const result = await validateDesignerData({
			variables: { collections: [] },
			components: [],
			styles: [],
			pages: [
				{ id: 'p1', name: 'Home', slug: '', type: 'Page', isHomePage: true, publishPath: '/' },
				// Near-miss: singular /license must not satisfy the /licenses requirement
				{ id: 'p2', name: 'License', slug: 'license', type: 'Page', publishPath: '/license' },
				// Nested style guide must not satisfy the exact root slug requirement
				{ id: 'p3', name: 'Style Guide', slug: 'style-guide', type: 'Page', publishPath: '/template/style-guide' }
			],
			assets: []
		} as any);

		const requiredPages = result.categories.find(c => c.category === 'Required Pages');
		expect(requiredPages).toBeTruthy();
		expect(requiredPages!.passed).toBe(false);
		const ids = requiredPages!.issues.map(i => i.id);
		expect(ids).toContain('required-pages.missing-style-guide');
		expect(ids).toContain('required-pages.missing-license');
		expect(ids).toContain('required-pages.missing-changelog');
		expect(ids).toContain('required-pages.missing-404');
		const licenseIssue = requiredPages!.issues.find(i => i.id === 'required-pages.missing-license');
		expect(licenseIssue!.howToFix).toContain('/license');
		expect(licenseIssue!.severity).toBe('error');
	});

	it('passes Required Pages when the exact root slugs and a 404 page exist', async () => {
		const result = await validateDesignerData({
			variables: { collections: [] },
			components: [],
			styles: [],
			pages: [
				{ id: 'p1', name: 'Home', slug: '', type: 'Page', isHomePage: true, publishPath: '/' },
				{ id: 'p2', name: 'Style Guide', slug: 'style-guide', type: 'Page', publishPath: '/style-guide' },
				{ id: 'p3', name: 'Licenses', slug: 'licenses', type: 'Page', publishPath: '/licenses' },
				{ id: 'p4', name: 'Changelog', slug: 'changelog', type: 'Page', publishPath: '/changelog' },
				{ id: 'p5', name: '404 Not Found', slug: '404', type: 'Page', publishPath: '/404' }
			],
			assets: []
		} as any);

		const requiredPages = result.categories.find(c => c.category === 'Required Pages');
		expect(requiredPages!.passed).toBe(true);
		expect(requiredPages!.issues.filter(i => i.severity === 'error')).toEqual([]);
	});

	it('does not ask for an /instructions page: the Designer page list cannot tell whether the template needs one', async () => {
		const result = await validateDesignerData({
			variables: { collections: [] },
			components: [],
			styles: [],
			pages: [
				{ id: 'p1', name: 'Home', slug: '', type: 'Page', isHomePage: true, publishPath: '/' },
				{ id: 'p2', name: 'Style Guide', slug: 'style-guide', type: 'Page', publishPath: '/style-guide' },
				{ id: 'p3', name: 'Licenses', slug: 'licenses', type: 'Page', publishPath: '/licenses' },
				{ id: 'p4', name: 'Changelog', slug: 'changelog', type: 'Page', publishPath: '/changelog' },
				{ id: 'p5', name: '404 Not Found', slug: '404', type: 'Page', publishPath: '/404' }
			],
			assets: []
		} as any);

		const requiredPages = result.categories.find(c => c.category === 'Required Pages');
		expect(requiredPages!.issues.map(i => i.id)).toEqual(['required-pages.complete']);
		expect(requiredPages!.stats).toMatchObject({ hasInstructions: false });
	});

	it('reports missing, duplicate, and CMS-template SEO metadata from Designer API data as errors', async () => {
		const result = await validateDesignerData({
			variables: { collections: [] },
			components: [],
			styles: [],
			pages: [
				{
					id: 'p1', name: 'Home', slug: '', type: 'Page', isHomePage: true, publishPath: '/',
					seo: { title: 'Acme - Webflow HTML website template', description: 'A'.repeat(140) }
				},
				{
					id: 'p2', name: 'About', slug: 'about', type: 'Page', publishPath: '/about',
					seo: { title: 'Shared Title', description: 'Shared description that is reused on multiple pages across the whole site.' }
				},
				{
					id: 'p3', name: 'Contact', slug: 'contact', type: 'Page', publishPath: '/contact',
					seo: { title: 'Shared Title', description: 'Shared description that is reused on multiple pages across the whole site.' }
				},
				// CMS template page with no dynamic SEO settings at all
				{
					id: 'p4', name: 'Blog Template', slug: 'detail_blog', type: 'Page', isCmsTemplate: true,
					collectionId: 'col1', publishPath: '/blog/detail_blog', seo: {}
				},
				// Draft pages must be ignored
				{
					id: 'p5', name: 'Draft Page', slug: 'draft', type: 'Page', isDraft: true, publishPath: '/draft', seo: {}
				}
			],
			assets: []
		} as any);

		const seoCategory = result.categories.find(c => c.category === 'SEO Metadata');
		expect(seoCategory).toBeTruthy();
		expect(seoCategory!.passed).toBe(false);
		const byId = (id: string) => seoCategory!.issues.find(i => i.id === id);

		const missingTitle = byId('seo.missing-title');
		expect(missingTitle?.severity).toBe('error');
		expect(JSON.stringify(missingTitle?.details)).toContain('Blog Template');
		expect(JSON.stringify(missingTitle?.details)).not.toContain('Draft Page');

		expect(byId('seo.missing-description')?.severity).toBe('error');
		expect(byId('seo.duplicate-title')?.severity).toBe('error');
		expect(byId('seo.duplicate-description')?.severity).toBe('error');
		// Home page has no OG image configured
		expect(byId('seo.missing-og-image-home')?.severity).toBe('error');
	});

		it('does not block on SEO Metadata when Designer SEO collection failed for every page', async () => {
		const result = await validateDesignerData({
			variables: { collections: [] },
			components: [],
			styles: [],
			pages: [
				// seo: null/undefined means the extension could not collect SEO data
				{ id: 'p1', name: 'Home', slug: '', type: 'Page', isHomePage: true, publishPath: '/', seo: null },
				{ id: 'p2', name: 'About', slug: 'about', type: 'Page', publishPath: '/about' }
			],
			assets: []
		} as any);

		const seoCategory = result.categories.find(c => c.category === 'SEO Metadata');
		expect(seoCategory!.passed).toBe(true);
		expect(seoCategory!.issues.map(i => i.id)).toEqual(['seo.data-unavailable']);
			expect(seoCategory!.issues[0].severity).toBe('warning');
		});

		it('does not treat the non-routable Ecommerce SKU template as a public SEO page', async () => {
			const result = await validateDesignerData({
				variables: { collections: [] },
				components: [],
				styles: [],
				pages: [
					{
						id: 'p1', name: 'Home', slug: '', type: 'Page', isHomePage: true, publishPath: '/',
						seo: { title: 'Acme - Webflow HTML website template', description: 'D'.repeat(140), openGraphImage: 'https://example.com/og.jpg' }
					},
					{
						id: 'p2', name: 'SKUs Template', slug: 'sku', type: 'Page', kind: 'ecommerce',
						isCmsTemplate: true, publishPath: '/sku', seo: {}
					}
				],
				assets: []
			} as any);

			const seoCategory = result.categories.find(c => c.category === 'SEO Metadata');
			expect(seoCategory!.issues.find(i => i.id === 'seo.missing-title')).toBeUndefined();
			expect(seoCategory!.issues.find(i => i.id === 'seo.missing-description')).toBeUndefined();
		});

		it('warns, without failing SEO Metadata, when Designer meta descriptions are under 150 characters', async () => {
		const result = await validateDesignerData({
			variables: { collections: [] },
			components: [],
			styles: [],
			pages: [
				{
					id: 'p1', name: 'Home', slug: '', type: 'Page', isHomePage: true, publishPath: '/',
					seo: { title: 'Acme - Webflow HTML website template', description: 'D'.repeat(155), openGraphImage: 'https://example.com/og.jpg' }
				},
				{
					id: 'p2', name: 'About', slug: 'about', type: 'Page', publishPath: '/about',
					seo: { title: 'About Acme', description: 'E'.repeat(130) }
				}
			],
			assets: []
		} as any);

		const seoCategory = result.categories.find(c => c.category === 'SEO Metadata');
		const short = seoCategory!.issues.find(i => i.id === 'seo.description-too-short');
		expect(short?.severity).toBe('warning');
		expect(JSON.stringify(short?.details)).toContain('About');
		expect(JSON.stringify(short?.details)).not.toContain('Home');
		expect(seoCategory!.passed).toBe(true);
	});

		it('passes SEO Metadata when every page has unique metadata and the home page has an OG image', async () => {
		const result = await validateDesignerData({
			variables: { collections: [] },
			components: [],
			styles: [],
			pages: [
				{
					id: 'p1', name: 'Home', slug: '', type: 'Page', isHomePage: true, publishPath: '/',
					seo: {
						title: 'Acme - Webflow HTML website template',
						description: 'D'.repeat(140),
						openGraphImage: 'https://example.com/og.jpg'
					}
				},
				{
					id: 'p2', name: 'About', slug: 'about', type: 'Page', publishPath: '/about',
					seo: { title: 'About Acme', description: 'E'.repeat(140) }
				}
			],
			assets: []
		} as any);

		const seoCategory = result.categories.find(c => c.category === 'SEO Metadata');
		expect(seoCategory!.passed).toBe(true);
		expect(seoCategory!.issues.filter(i => i.severity === 'error')).toEqual([]);
	});

	describe('home SEO title format', () => {
		const validateHomeTitle = (title: string) => validateDesignerData({
			variables: { collections: [] },
			components: [],
			styles: [],
			pages: [
				{
					id: 'p1', name: 'Home', slug: '', type: 'Page', isHomePage: true, publishPath: '/',
					seo: { title, description: 'D'.repeat(155), openGraphImage: 'https://example.com/og.jpg' }
				}
			],
			assets: []
		} as any).then(result => result.categories.find(c => c.category === 'SEO Metadata')!);

		it.each([
			'Acme - Webflow HTML website template',
			'Acme Studio - Webflow Ecommerce website template',
			'Acme – webflow html website template '
		])('accepts %j', async title => {
			const seoCategory = await validateHomeTitle(title);
			expect(seoCategory.issues.find(i => i.id === 'seo.home-title-format')).toBeUndefined();
		});

		it.each([
			'Acme | Creative Agency Template',
			'Acme - Webflow Website Template',
			'Webflow HTML website template',
			'- Webflow HTML website template'
		])('blocks %j', async title => {
			const seoCategory = await validateHomeTitle(title);
			const issue = seoCategory.issues.find(i => i.id === 'seo.home-title-format');
			expect(issue?.severity).toBe('error');
			expect(issue?.details?.currentTitle).toBe(title);
			expect(seoCategory.passed).toBe(false);
		});

		it('finds the home page by its root path when the homepage flag is missing', async () => {
			const result = await validateDesignerData({
				variables: { collections: [] },
				components: [],
				styles: [],
				pages: [
					{
						id: 'p1', name: 'Start', slug: '', type: 'Page', publishPath: '/',
						seo: { title: 'Acme | Agency', description: 'D'.repeat(155), openGraphImage: 'https://example.com/og.jpg' }
					}
				],
				assets: []
			} as any);

			const seoCategory = result.categories.find(c => c.category === 'SEO Metadata')!;
			expect(seoCategory.issues.find(i => i.id === 'seo.home-title-format')?.severity).toBe('error');
		});

		it('judges the root page, not a non-root page flagged as home by name', async () => {
			const result = await validateDesignerData({
				variables: { collections: [] },
				components: [],
				styles: [],
				pages: [
					{
						id: 'p2', name: 'Home', slug: 'home', type: 'Page', isHomePage: true, publishPath: '/home',
						seo: { title: 'Home Variant | Acme', description: 'E'.repeat(155), openGraphImage: 'https://example.com/og.jpg' }
					},
					{
						id: 'p1', name: 'Landing', slug: '', type: 'Page', isHomePage: true, publishPath: '/',
						seo: { title: 'Acme - Webflow HTML website template', description: 'D'.repeat(155), openGraphImage: 'https://example.com/og.jpg' }
					}
				],
				assets: []
			} as any);

			const seoCategory = result.categories.find(c => c.category === 'SEO Metadata')!;
			expect(seoCategory.issues.find(i => i.id === 'seo.home-title-format')).toBeUndefined();
		});

		it('leaves an empty home title to seo.missing-title', async () => {
			const seoCategory = await validateHomeTitle('');
			expect(seoCategory.issues.find(i => i.id === 'seo.missing-title')).toBeDefined();
			expect(seoCategory.issues.find(i => i.id === 'seo.home-title-format')).toBeUndefined();
		});
	});
});

describe('Content Validator', () => {
	it('preserves empty alt attributes in the Worker HTML parser', async () => {
		const actual = await vi.importActual<typeof import('../src/utils/fetch-utils')>('../src/utils/fetch-utils');
		const parsed = actual.parseHTMLWorker('<!doctype html><html><body><img src="/divider.svg" alt=""></body></html>');

		expect(parsed.images[0].getAttribute('alt')).toBe('');
		expect(parsed.images[0].hasAttribute('alt')).toBe(true);
	});

	it('detects placeholder content consistently across repeated runs', async () => {
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml: '<!doctype html><html><head><title>Repeated Placeholder Test</title></head><body><main><h1>Lorem Ipsum</h1><p>Lorem ipsum dolor sit amet.</p></main></body></html>',
			document: {
				querySelector: (selector: string) => selector === 'title' ? { textContent: 'Repeated Placeholder Test' } : null,
				querySelectorAll: () => [],
				body: {
					textContent: 'Lorem Ipsum Lorem ipsum dolor sit amet.',
					innerHTML: '<main><h1>Lorem Ipsum</h1><p>Lorem ipsum dolor sit amet.</p></main>'
				}
			},
			headings: [{ tagName: 'H1', textContent: 'Lorem Ipsum' }]
		}));

		const first = await validateContent('https://example.com');
		const second = await validateContent('https://example.com/about');

		expect(first.issues.find((issue) => issue.id === 'lorem-ipsum-detected')).toEqual(expect.objectContaining({
			severity: 'error'
		}));
		expect(second.issues.find((issue) => issue.id === 'lorem-ipsum-detected')).toEqual(expect.objectContaining({
			severity: 'error'
		}));
	});

	it('ignores placeholder text inside Webflow search result snippets', async () => {
		const rawHtml = `<!doctype html><html><head><title>Search</title></head><body>
			<main><h1>Search</h1><p>Find articles, resources, and updates from this template.</p></main>
			<div class="w-search-result"><p>Lorem ipsum dolor sit amet from a generated search snippet.</p></div>
		</body></html>`;
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml,
			document: {
				querySelector: (selector: string) => selector === 'title' ? { textContent: 'Search' } : null,
				querySelectorAll: () => [],
				body: {
					textContent: 'Search Find articles, resources, and updates from this template. Lorem ipsum dolor sit amet from a generated search snippet.',
					innerHTML: rawHtml
				}
			},
			headings: [{ tagName: 'H1', textContent: 'Search' }]
		}));

		const result = await validateContent('https://example.com/search');

		expect(result.issues.some((issue) => issue.id === 'lorem-ipsum-detected')).toBe(false);
		expect(result.issues.some((issue) => issue.id === 'placeholder-content-detected')).toBe(false);
	});

	it('ignores Webflow CSS comments when checking default content', async () => {
		const rawHtml = `<!doctype html><html><head><title>Styled Page</title>
			<style>/* Get rid of top margin on first element in any rich text element */</style>
		</head><body>
			<main><h1>Styled Page</h1><p>Purpose-built content that should not be treated as Webflow default text.</p></main>
		</body></html>`;
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml,
			document: {
				querySelector: (selector: string) => selector === 'title' ? { textContent: 'Styled Page' } : null,
				querySelectorAll: () => [],
				body: {
					textContent: 'Get rid of top margin on first element in any rich text element Styled Page Purpose-built content that should not be treated as Webflow default text.',
					innerHTML: rawHtml
				}
			},
			headings: [{ tagName: 'H1', textContent: 'Styled Page' }]
		}));

		const result = await validateContent('https://example.com/styled');

		expect(result.issues.some((issue) => issue.id === 'webflow-default-content')).toBe(false);
	});

	it('still flags authored placeholder text outside search result snippets', async () => {
		const rawHtml = `<!doctype html><html><head><title>About</title></head><body>
			<main><h1>About</h1><p>Lorem ipsum dolor sit amet in authored page copy.</p></main>
		</body></html>`;
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml,
			document: {
				querySelector: (selector: string) => selector === 'title' ? { textContent: 'About' } : null,
				querySelectorAll: () => [],
				body: {
					textContent: 'About Lorem ipsum dolor sit amet in authored page copy.',
					innerHTML: rawHtml
				}
			},
			headings: [{ tagName: 'H1', textContent: 'About' }]
		}));

		const result = await validateContent('https://example.com/about');

		expect(result.issues.find((issue) => issue.id === 'lorem-ipsum-detected')).toEqual(expect.objectContaining({
			severity: 'error'
		}));
	});

	it('allows placeholder/example copy on utility pages without suppressing other audits', async () => {
		const rawHtml = `<!doctype html><html><head><title>Style Guide</title></head><body>
			<main>
				<h1>Style Guide</h1>
				<h3>Typography</h3>
				<p>Lorem ipsum dolor sit amet.</p>
				<p>Heading 1</p>
				<a href="/contact">Button Text</a>
			</main>
		</body></html>`;
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml,
			document: {
				querySelector: (selector: string) => selector === 'title' ? { textContent: 'Style Guide' } : null,
				querySelectorAll: () => [],
				body: {
					textContent: 'Style Guide Typography Lorem ipsum dolor sit amet. Heading 1 Button Text',
					innerHTML: rawHtml
				}
			},
			headings: [
				{ tagName: 'H1', textContent: 'Style Guide' },
				{ tagName: 'H3', textContent: 'Typography' }
			]
		}));

		const result = await validateContent(
			'https://example.com',
			undefined,
			{
				pageScope: 'current',
				currentPageSlug: '/info/style-guide',
				contentChecks: { lorem: true, headings: true, altText: false, seo: false, links: false, contentQuality: true }
			} as any
		);

		expect(result.issues.some((issue) => issue.id === 'lorem-ipsum-detected')).toBe(false);
		expect(result.issues.some((issue) => issue.id === 'placeholder-content-detected')).toBe(false);
		expect(result.issues.some((issue) => issue.id === 'webflow-default-content')).toBe(false);
		expect(result.stats.pagesWithLoremIpsum).toBe(0);
		expect(result.issues.find((issue) => issue.id === 'heading-hierarchy-errors')).toEqual(expect.objectContaining({
			severity: 'error'
		}));
	});

	it('reports exact skipped heading transitions for blocking fix guidance', async () => {
		const rawHtml = `<!doctype html><html><head><title>Services</title></head><body>
			<main>
				<h1>Expert window services</h1>
				<h3>Window installation</h3>
			</main>
		</body></html>`;
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml,
			document: {
				querySelector: (selector: string) => selector === 'title' ? { textContent: 'Services' } : null,
				querySelectorAll: () => [],
				body: {
					textContent: 'Expert window services Window installation',
					innerHTML: rawHtml
				}
			},
			headings: [
				{ tagName: 'H1', textContent: 'Expert window services' },
				{ tagName: 'H3', textContent: 'Window installation' }
			]
		}));

		const result = await validateContent(
			'https://example.com/services',
			undefined,
			{
				pageScope: 'current',
				contentChecks: {
					lorem: false,
					headings: true,
					altText: false,
					seo: false,
					links: false,
					contentQuality: false
				}
			} as any
		);

		const issue = result.issues.find((item) => item.id === 'heading-hierarchy-errors');
		const headingIssue = issue?.details?.headingIssues?.[0];

		expect(issue?.message).toBe('Heading hierarchy errors found on 1 page(s)');
		expect(headingIssue).toEqual(expect.objectContaining({
			page: 'Services',
			pageUrl: 'https://example.com/services',
			issueType: 'skipped_level',
			fromLevel: 1,
			toLevel: 3,
			fromPosition: 1,
			toPosition: 2,
			fromText: 'Expert window services',
			toText: 'Window installation',
			missingLevel: 2
		}));
		expect(headingIssue?.issue).toBe('H1 "Expert window services" is followed by H3 "Window installation", skipping H2');
		expect(headingIssue?.headingSequence).toBe('H1 "Expert window services" → H3 "Window installation"');
	});

	it('surfaces matched snippets for real Webflow default content', async () => {
		const rawHtml = `<!doctype html><html><head><title>Default Copy</title></head><body>
			<main><h1>Default Copy</h1><div>This is some text inside of a div block.</div></main>
		</body></html>`;
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml,
			document: {
				querySelector: (selector: string) => selector === 'title' ? { textContent: 'Default Copy' } : null,
				querySelectorAll: () => [],
				body: {
					textContent: 'Default Copy This is some text inside of a div block.',
					innerHTML: rawHtml
				}
			},
			headings: [{ tagName: 'H1', textContent: 'Default Copy' }]
		}));

		const result = await validateContent('https://example.com/default-copy');
		const issue = result.issues.find((item) => item.id === 'webflow-default-content') as any;

		expect(issue).toBeTruthy();
		expect(issue.details.affectedPages[0].matches[0].sample).toBe('This is some text inside of a div block');
	});

	it('does not flag decorative images that use empty alt text', async () => {
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml: '<!doctype html><html><head><title>Decorative Image Test</title><meta name="description" content="A sufficiently long meta description for testing content analysis behavior without accessibility false positives."></head><body><h1>Decorative Image Test</h1><img src="/decorative-divider.svg" alt="" /></body></html>',
			document: {
				querySelector: (selector: string) => {
					if (selector === 'title') return { textContent: 'Decorative Image Test' };
					if (selector === 'meta[name="description"]') return { getAttribute: () => 'A sufficiently long meta description for testing content analysis behavior without accessibility false positives.' };
					return null;
				},
				querySelectorAll: () => [],
				body: {
					textContent: 'Decorative Image Test meaningful content for validation.',
					innerHTML: '<h1>Decorative Image Test</h1><img src="/decorative-divider.svg" alt="" />'
				}
			},
			images: [{ getAttribute: (name: string) => name === 'alt' ? '' : name === 'src' ? '/decorative-divider.svg' : null }],
			headings: [{ tagName: 'H1', textContent: 'Decorative Image Test' }]
		}));

		const result = await validateContent('https://example.com');

		expect(result.issues.some((issue) => issue.id === 'missing-alt-text')).toBe(false);
	});

	it('does not flag platform-controlled video fallback images as actionable missing alt text', async () => {
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml: '<!doctype html><html><head><title>Video Fallback Test</title></head><body><h1>Video Fallback Test</h1><div class="w-background-video"><img class="poster-image" src="/hero-poster.webp"></div></body></html>',
			document: {
				querySelector: (selector: string) => selector === 'title' ? { textContent: 'Video Fallback Test' } : null,
				querySelectorAll: () => [],
				body: {
					textContent: 'Video Fallback Test meaningful page content for validation.',
					innerHTML: '<h1>Video Fallback Test</h1><div class="w-background-video"><img class="poster-image" src="/hero-poster.webp"></div>'
				}
			},
			images: [createImage({ src: '/hero-poster.webp', class: 'poster-image' }, {
				closest: (selector: string) => selector.includes('.w-background-video') ? {} : null
			})],
			headings: [{ tagName: 'H1', textContent: 'Video Fallback Test' }]
		}));

		const result = await validateContent('https://example.com');

		expect(result.issues.some((issue) => issue.id === 'missing-alt-text')).toBe(false);
	});

	it('does not flag Webflow generated background video fallback images without editable alt text', async () => {
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml: '<!doctype html><html><head><title>Generated Video Fallback Test</title></head><body><h1>Generated Video Fallback Test</h1><img data-wf-bgvideo-fallback-img="true" src="/hero_poster.0000000.jpg"></body></html>',
			document: {
				querySelector: (selector: string) => selector === 'title' ? { textContent: 'Generated Video Fallback Test' } : null,
				querySelectorAll: () => [],
				body: {
					textContent: 'Generated Video Fallback Test meaningful page content for validation.',
					innerHTML: '<h1>Generated Video Fallback Test</h1><img data-wf-bgvideo-fallback-img="true" src="/hero_poster.0000000.jpg">'
				}
			},
			images: [createImage({ src: '/hero_poster.0000000.jpg', 'data-wf-bgvideo-fallback-img': 'true' })],
			headings: [{ tagName: 'H1', textContent: 'Generated Video Fallback Test' }]
		}));

		const result = await validateContent('https://example.com');

		expect(result.issues.some((issue) => issue.id === 'missing-alt-text')).toBe(false);
	});

	it('surfaces actionable image details for missing alt text', async () => {
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml: '<!doctype html><html><head><title>Image Detail Test</title></head><body><h1>Image Detail Test</h1><img class="team-photo" src="/team.webp"></body></html>',
			document: {
				querySelector: (selector: string) => selector === 'title' ? { textContent: 'Image Detail Test' } : null,
				querySelectorAll: () => [],
				body: {
					textContent: 'Image Detail Test meaningful page content for validation.',
					innerHTML: '<h1>Image Detail Test</h1><img class="team-photo" src="/team.webp">'
				}
			},
			images: [createImage({ src: '/team.webp', class: 'team-photo' })],
			headings: [{ tagName: 'H1', textContent: 'Image Detail Test' }]
		}));

		const result = await validateContent('https://example.com');
		const missingAltIssue = result.issues.find((issue) => issue.id === 'missing-alt-text');

		expect(missingAltIssue).toBeTruthy();
		expect(missingAltIssue?.details?.missingImages).toEqual([
			expect.objectContaining({
				src: '/team.webp',
				selector: 'img.team-photo',
				pageUrl: 'https://example.com'
			})
		]);
	});

	it('still flags regular non-video poster images without alt text', async () => {
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml: '<!doctype html><html><head><title>Poster Image Detail Test</title></head><body><h1>Poster Image Detail Test</h1><img class="event-poster" src="/product-poster.webp"></body></html>',
			document: {
				querySelector: (selector: string) => selector === 'title' ? { textContent: 'Poster Image Detail Test' } : null,
				querySelectorAll: () => [],
				body: {
					textContent: 'Poster Image Detail Test meaningful page content for validation.',
					innerHTML: '<h1>Poster Image Detail Test</h1><img class="event-poster" src="/product-poster.webp">'
				}
			},
			images: [createImage({ src: '/product-poster.webp', class: 'event-poster' })],
			headings: [{ tagName: 'H1', textContent: 'Poster Image Detail Test' }]
		}));

		const result = await validateContent('https://example.com');
		const missingAltIssue = result.issues.find((issue) => issue.id === 'missing-alt-text');

		expect(missingAltIssue).toBeTruthy();
		expect(missingAltIssue?.details?.missingImages).toEqual([
			expect.objectContaining({
				src: '/product-poster.webp',
				selector: 'img.event-poster'
			})
		]);
	});

	it('can run only the alt text check', () => {
		const pages: any[] = [{
			url: 'https://example.com/',
			title: 'Home',
			hasLoremIpsum: true,
			headingHierarchy: { h1Count: 0, hasSkippedLevels: true, structure: [] },
			imageCount: 2,
			imagesWithoutAlt: 1,
			seo: {
				title: null,
				titleLength: 0,
				metaDescription: null,
				metaDescriptionLength: 0,
				hasValidTitle: false,
				hasValidDescription: false,
				openGraph: { title: null, description: null, image: null, url: null },
				twitterCard: { title: null, description: null, image: null },
				canonical: null,
				robots: null
			},
			links: {
				totalLinks: 1,
				internalLinks: 0,
				externalLinks: 1,
				brokenLinks: [{ href: 'javascript:alert(1)', text: 'x', status: 'suspicious', error: 'Potentially unsafe link type' }],
				emailLinks: 0,
				phoneLinks: 0,
				anchorLinks: 0,
				downloadLinks: 0,
				socialMediaLinks: 0
			},
			contentQuality: {
				hasPlaceholderContent: true,
				hasLoremIpsum: true,
				hasWebflowDefaults: false,
				hasGenericContent: false,
				contentScore: 10,
				issues: [],
				wordCount: 10,
				duplicateContent: []
			}
		}];

		const issues = generateContentIssues(pages as any, {
			lorem: false,
			headings: false,
			altText: true,
			seo: false,
			links: false,
			contentQuality: false
		});

		expect(issues.map(i => i.id)).toEqual(['missing-alt-text']);
	});

	it('flags meta descriptions shorter than 150 characters to match the submission guidelines', () => {
		const pageWithDescriptionLength = (length: number) => ({
			url: `https://example.com/page-${length}`,
			title: `Page ${length}`,
			hasLoremIpsum: false,
			headingHierarchy: { h1Count: 1, hasSkippedLevels: false, structure: [] },
			imageCount: 0,
			imagesWithoutAlt: 0,
			seo: {
				title: 'A descriptive page title for testing',
				titleLength: 36,
				metaDescription: 'x'.repeat(length),
				metaDescriptionLength: length,
				hasValidTitle: true,
				hasValidDescription: length >= 150 && length <= 160,
				openGraph: { title: 'og', description: 'og', image: 'og.jpg', url: null },
				twitterCard: { title: null, description: null, image: null },
				canonical: null,
				robots: null
			}
		});

		const issues = generateContentIssues([pageWithDescriptionLength(130), pageWithDescriptionLength(155)] as any, {
			lorem: false,
			headings: false,
			altText: false,
			seo: true,
			links: false,
			contentQuality: false
		});

		const shortIssues = issues.filter(i => i.id.startsWith('description-too-short'));
		expect(shortIssues).toHaveLength(1);
		expect(shortIssues[0].location).toBe('https://example.com/page-130');
		expect(shortIssues[0].details?.recommendedLength).toBe('150-160 characters');
	});

	it('requires robots noindex on the Licenses and Changelog pages', () => {
		const pageWithRobots = (path: string, robots: string | null) => ({
			url: `https://example.com${path}`,
			title: path,
			hasLoremIpsum: false,
			headingHierarchy: { h1Count: 1, hasSkippedLevels: false, structure: [] },
			imageCount: 0,
			imagesWithoutAlt: 0,
			seo: {
				title: 'A descriptive page title for testing',
				titleLength: 36,
				metaDescription: 'x'.repeat(155),
				metaDescriptionLength: 155,
				hasValidTitle: true,
				hasValidDescription: true,
				openGraph: { title: 'og', description: 'og', image: 'og.jpg', url: null },
				twitterCard: { title: null, description: null, image: null },
				canonical: null,
				robots
			}
		});

		const issues = generateContentIssues([
			pageWithRobots('/', null),
			pageWithRobots('/about', null),
			pageWithRobots('/licenses', null),
			pageWithRobots('/utility/changelog', 'index, follow'),
			pageWithRobots('/license', 'NOINDEX, nofollow'),
			pageWithRobots('/changelog', 'none'),
			pageWithRobots('/archive/license', 'max-image-preview:none')
		] as any, {
			lorem: false,
			headings: false,
			altText: false,
			seo: true,
			links: false,
			contentQuality: false
		});

		const indexable = issues.filter(i => i.id.startsWith('utility-page-indexable'));
		expect(indexable.map(i => i.location)).toEqual([
			'https://example.com/licenses',
			'https://example.com/utility/changelog',
			'https://example.com/archive/license'
		]);
		expect(indexable.every(i => i.severity === 'error')).toBe(true);
		expect(indexable[1].details?.currentRobots).toBe('index, follow');
	});

	it('reads every robots meta tag on a published page, not only the first', async () => {
		const { parseHTML: realParseHTML } = await vi.importActual<typeof import('../src/utils/fetch-utils')>('../src/utils/fetch-utils');
		vi.mocked(parseHTML).mockReturnValue(realParseHTML(`<!doctype html><html><head><title>Licenses</title>
			<meta name="robots" content="index, follow">
			<meta content="noindex" name="robots">
		</head><body><main><h1>Licenses</h1></main></body></html>`));

		const result = await validateContent('https://example.com', undefined, {
			pageScope: 'current',
			currentPageSlug: '/licenses'
		} as any);

		expect(result.pages[0].seo.robots).toBe('index, follow, noindex');
		expect(result.issues.some(i => i.id.startsWith('utility-page-indexable'))).toBe(false);
	});

	it('reads robots meta tags whose attribute names are uppercase', async () => {
		const { parseHTML: realParseHTML } = await vi.importActual<typeof import('../src/utils/fetch-utils')>('../src/utils/fetch-utils');
		vi.mocked(parseHTML).mockReturnValue(realParseHTML(`<!doctype html><html><head><title>Changelog</title>
			<META NAME="ROBOTS" CONTENT="noindex">
		</head><body><main><h1>Changelog</h1></main></body></html>`));

		const result = await validateContent('https://example.com', undefined, {
			pageScope: 'current',
			currentPageSlug: '/changelog'
		} as any);

		expect(result.pages[0].seo.robots).toBe('noindex');
		expect(result.issues.some(i => i.id.startsWith('utility-page-indexable'))).toBe(false);
	});

	it.each([
		['unquoted attributes', '<meta name=robots content=noindex>', 'noindex'],
		['spaces around =', '<meta name = "robots" content = "noindex, follow">', 'noindex, follow']
	])('accepts a robots noindex tag with %s', async (_label, tag, robots) => {
		const { parseHTML: realParseHTML } = await vi.importActual<typeof import('../src/utils/fetch-utils')>('../src/utils/fetch-utils');
		vi.mocked(parseHTML).mockReturnValue(realParseHTML(`<!doctype html><html><head><title>Licenses</title>
			${tag}
		</head><body><main><h1>Licenses</h1></main></body></html>`));

		const result = await validateContent('https://example.com', undefined, {
			pageScope: 'current',
			currentPageSlug: '/licenses'
		} as any);

		expect(result.pages[0].seo.robots).toBe(robots);
		expect(result.issues.some(i => i.id.startsWith('utility-page-indexable'))).toBe(false);
	});

	it('ignores robots tags that crawlers do not apply', async () => {
		const { parseHTML: realParseHTML } = await vi.importActual<typeof import('../src/utils/fetch-utils')>('../src/utils/fetch-utils');
		vi.mocked(parseHTML).mockReturnValue(realParseHTML(`<!doctype html><html><head><title>Changelog</title>
			<!-- <meta name="robots" content="noindex"> -->
			<meta data-name="robots" content="noindex">
			<script>document.head.insertAdjacentHTML('beforeend', '<meta name="robots" content="noindex">');</script>
			<template><meta name="robots" content="noindex"></template>
		</head><body><main><h1>Changelog</h1></main></body></html>`));

		const result = await validateContent('https://example.com', undefined, {
			pageScope: 'current',
			currentPageSlug: '/changelog'
		} as any);

		expect(result.pages[0].seo.robots).toBeNull();
		expect(result.issues.find(i => i.id.startsWith('utility-page-indexable'))?.severity).toBe('error');
	});

	it('can run only the lorem/placeholder check', () => {
		const pages: any[] = [{
			url: 'https://example.com/',
			title: 'Home',
			hasLoremIpsum: true,
			headingHierarchy: { h1Count: 1, hasSkippedLevels: false, structure: [] },
			imageCount: 0,
			imagesWithoutAlt: 0,
			seo: {
				title: 'Ok Title',
				titleLength: 8,
				metaDescription: 'Ok desc',
				metaDescriptionLength: 7,
				hasValidTitle: true,
				hasValidDescription: true,
				openGraph: { title: null, description: null, image: null, url: null },
				twitterCard: { title: null, description: null, image: null },
				canonical: null,
				robots: null
			},
			links: {
				totalLinks: 0,
				internalLinks: 0,
				externalLinks: 0,
				brokenLinks: [],
				emailLinks: 0,
				phoneLinks: 0,
				anchorLinks: 0,
				downloadLinks: 0,
				socialMediaLinks: 0
			},
			contentQuality: {
				hasPlaceholderContent: false,
				hasLoremIpsum: true,
				hasWebflowDefaults: false,
				hasGenericContent: false,
				contentScore: 80,
				issues: [],
				wordCount: 100,
				duplicateContent: []
			}
		}];

		const issues = generateContentIssues(pages as any, {
			lorem: true,
			headings: false,
			altText: false,
			seo: false,
			links: false,
			contentQuality: false
		});

		expect(issues.map(i => i.id)).toEqual(['lorem-ipsum-detected']);
		expect(issues[0].severity).toBe('error');
	});

	it('pageScope=current analyzes only the current page URL and does not crawl slugs', async () => {
		(fetchHTML as any).mockClear();

		await validateContent(
			'https://example.com',
			['/a', '/b', '/c'],
			{
				pageScope: 'current',
				currentPageSlug: '/about',
				contentChecks: { lorem: false, headings: false, altText: false, seo: false, links: false, contentQuality: false }
			} as any
		);

		expect(fetchHTML).toHaveBeenCalledTimes(1);
		expect((fetchHTML as any).mock.calls[0][0]).toBe('https://example.com/about');
	});

	it('excludePageSlugs filters out provided slugs when pageScope=all', async () => {
		(fetchHTML as any).mockClear();

		await validateContent(
			'https://example.com',
			['/style-guide', '/about'],
			{
				excludePageSlugs: ['/style-guide'],
				contentChecks: { lorem: false, headings: false, altText: false, seo: false, links: false, contentQuality: false }
			} as any
		);

		// The reviewer standards also read the utility pages; the excluded slug is never fetched.
		expect(fetchHTML).toHaveBeenCalledTimes(6);
		const calledUrls = (fetchHTML as any).mock.calls.map((c: any[]) => c[0]);
		expect(calledUrls).toEqual([
			'https://example.com',
			'https://example.com/about',
			'https://example.com/404',
			'https://example.com/401',
			'https://example.com/licenses',
			'https://example.com/instructions'
		]);
	});

	it('audits /404 even when it answers with HTTP 404, and skips excluded utility pages', async () => {
		(fetchHTML as any).mockClear();

		await validateContent(
			'https://example.com',
			['/about'],
			{
				excludePageSlugs: ['/401'],
				contentChecks: { lorem: false, headings: false, altText: false, seo: false, links: false, contentQuality: false }
			} as any
		);

		const calls = (fetchHTML as any).mock.calls;
		expect(calls.map((c: any[]) => c[0])).toEqual([
			'https://example.com',
			'https://example.com/about',
			'https://example.com/404',
			'https://example.com/licenses',
			'https://example.com/instructions'
		]);
		expect(calls[2][1]).toEqual({ acceptStatus: [404] });
	});

	it('blocks custom-code GSAP when /instructions answers HTTP 404, and not when it fails for another reason', async () => {
		const original = (fetchHTML as any).getMockImplementation();
		const gsapPage = '<!doctype html><html><head><title>T</title></head><body><script>gsap.to(".hero", { y: 0 });</script></body></html>';
		const run = async (instructionsError: string) => {
			(fetchHTML as any).mockImplementation(async (url: string) => {
				if (url.endsWith('/instructions')) throw new Error(instructionsError);
				return { html: gsapPage, status: 200, headers: {}, size: 0, loadTime: 0 };
			});
			const result = await validateContent('https://example.com', [], {
				contentChecks: { lorem: false, headings: false, altText: false, seo: false, links: false, contentQuality: false }
			} as any);
			return result.issues.find(issue => issue.id === 'gsap-instructions-page');
		};
		try {
			expect(await run('HTTP 404: Not Found')).toEqual(expect.objectContaining({ severity: 'error', category: 'Content & Accessibility' }));
			expect(await run('The operation was aborted')).toBeUndefined();
		} finally {
			(fetchHTML as any).mockImplementation(original);
		}
	});

	it('fetchHTML keeps the HTML of an accepted non-OK status and rejects any other', async () => {
		const actual = await vi.importActual<typeof import('../src/utils/fetch-utils')>('../src/utils/fetch-utils');
		const notFound = () => new Response('<html><body><nav>Site</nav><h1>Not found</h1></body></html>', {
			status: 404,
			headers: { 'content-type': 'text/html; charset=utf-8' }
		});
		const fetchSpy = vi.spyOn(globalThis, 'fetch');
		try {
			fetchSpy.mockResolvedValueOnce(notFound());
			const page = await actual.fetchHTML('https://example.com/404', { acceptStatus: [404] });
			expect(page.status).toBe(404);
			expect(page.html).toContain('Not found');

			fetchSpy.mockResolvedValueOnce(notFound());
			await expect(actual.fetchHTML('https://example.com/404')).rejects.toThrow('HTTP 404');
		} finally {
			fetchSpy.mockRestore();
		}
	});

	it('pageScope=current returns warning without fetching when current page is excluded', async () => {
		(fetchHTML as any).mockClear();

		const result = await validateContent(
			'https://example.com',
			undefined,
			{
				pageScope: 'current',
				currentPageSlug: '/style-guide',
				excludePageSlugs: ['/style-guide'],
				contentChecks: { lorem: false, headings: false, altText: false, seo: false, links: false, contentQuality: false }
			} as any
		);

		expect(fetchHTML).toHaveBeenCalledTimes(0);
		expect(result.issues[0]?.id).toBe('content-excluded-page');
		expect(result.issues[0]?.severity).toBe('warning');
	});

	const linkAuditPage = (url: string, internalLinkPaths: string[]) => ({
		url,
		title: 'Test',
		hasLoremIpsum: false,
		headingHierarchy: { h1Count: 1, hasSkippedLevels: false, errors: [] },
		imageCount: 0,
		imagesWithoutAlt: 0,
		imagesWithoutAltDetails: [],
		seo: {},
		links: {
			totalLinks: internalLinkPaths.length,
			internalLinks: internalLinkPaths.length,
			internalLinkPaths,
			externalLinks: 0,
			brokenLinks: [],
			emailLinks: 0,
			phoneLinks: 0,
			anchorLinks: 0,
			downloadLinks: 0,
			socialMediaLinks: 0
		},
		contentQuality: { contentScore: 100, issues: [], wordCount: 500, hasPlaceholderContent: false, hasLoremIpsum: false, hasWebflowDefaults: false }
	});

	const linkOnlyChecks = { lorem: false, headings: false, altText: false, seo: false, links: true, contentQuality: false };

	it('reports required utility pages that are not linked from anywhere on the site', () => {
		const issues = generateContentIssues(
			[
				linkAuditPage('https://example.com', ['/about', '/licenses']),
				linkAuditPage('https://example.com/about', ['/'])
			] as any,
			linkOnlyChecks as any
		);

		const issue = issues.find(i => i.id === 'required-pages-not-linked');
		expect(issue).toBeTruthy();
		expect(issue!.severity).toBe('error');
		expect(issue!.message).toContain('/style-guide');
		expect(issue!.message).toContain('/changelog');
		expect(issue!.message).not.toContain('/licenses');
	});

	it('does not report unlinked utility pages when they are linked or only one page was crawled', () => {
		const linked = generateContentIssues(
			[
				linkAuditPage('https://example.com', ['/style-guide', '/licenses', '/changelog']),
				linkAuditPage('https://example.com/about', ['/'])
			] as any,
			linkOnlyChecks as any
		);
		expect(linked.some(i => i.id === 'required-pages-not-linked')).toBe(false);

		const singlePage = generateContentIssues(
			[linkAuditPage('https://example.com', [])] as any,
			linkOnlyChecks as any
		);
		expect(singlePage.some(i => i.id === 'required-pages-not-linked')).toBe(false);
	});

	it('accepts a link to the Licenses page under another spelling or folder, and still reports a site with no Licenses link', () => {
		const reported = (licensesLink: string[]) =>
			generateContentIssues(
				[
					linkAuditPage('https://example.com', ['/style-guide', '/changelog', ...licensesLink]),
					linkAuditPage('https://example.com/about', ['/'])
				] as any,
				linkOnlyChecks as any
			).find(i => i.id === 'required-pages-not-linked');

		for (const path of ['/license', '/licensing', '/info/licenses', '/info/license/', '/Licenses']) {
			expect(reported([path]), path).toBeUndefined();
		}
		expect(reported([])!.message).toContain('/licenses');
		expect(reported(['/about-us', '/licensed-by-us'])!.message).toContain('/licenses');
	});

	it('counts images without a positive width and height, skipping background video fallbacks', async () => {
		const actual = await vi.importActual<typeof import('../src/utils/fetch-utils')>('../src/utils/fetch-utils');
		const parsed = actual.parseHTMLWorker(`<!doctype html><html><body>
			<img src="/sized.webp" width="640" height="480" alt="">
			<img src="/width-only.webp" width="640" alt="">
			<img src="/auto.webp" width="auto" height="480" alt="">
			<img src="/none.webp" class="hero-image" alt="">
			<img src="/poster.jpg" data-wf-bgvideo-fallback-img="true" alt="">
		</body></html>`);

		const audit = analyzeImageDimensions(parsed);

		expect(audit.missing).toBe(3);
		expect(audit.details.map(detail => detail.src)).toEqual(['/width-only.webp', '/auto.webp', '/none.webp']);
		expect(audit.details[2].selector).toBe('img.hero-image');
	});

	it('ignores images that never render: comments, scripts, templates and noscript', async () => {
		const actual = await vi.importActual<typeof import('../src/utils/fetch-utils')>('../src/utils/fetch-utils');
		const parsed = actual.parseHTMLWorker(`<!doctype html><html><body>
			<!-- <img src="/old.jpg" alt=""> -->
			<script>const card = '<img src="/from-script.jpg">';</script>
			<template><img src="/from-template.jpg" alt=""></template>
			<noscript><img src="/pixel.gif" alt=""></noscript>
			<img src="/rendered.webp" alt="">
		</body></html>`);

		expect(parsed.images.length).toBeGreaterThan(1);
		const audit = analyzeImageDimensions(parsed);
		expect(audit.missing).toBe(1);
		expect(audit.details.map(detail => detail.src)).toEqual(['/rendered.webp']);
	});

	it('keeps the video-fallback exemption for images identified by their container', async () => {
		const actual = await vi.importActual<typeof import('../src/utils/fetch-utils')>('../src/utils/fetch-utils');
		const parsed = actual.parseHTMLWorker(`<!doctype html><html><body>
			<div class="hero w-background-video w-background-video-atom"><div class="inner"><img src="/hero.webp" alt=""></div></div>
			<div data-poster-url="/poster.jpg"><img src="/poster-frame.webp" alt=""></div>
			<div class="w-video"><img src="/embed-thumb.webp" alt=""></div>
			<div class="w-background-video--control"><img src="/pause-icon.svg" alt=""></div>
		</body></html>`);

		const audit = analyzeImageDimensions(parsed);
		expect(audit.details.map(detail => detail.src)).toEqual(['/pause-icon.svg']);
	});

	it('skips Webflow cart item images, which have no width and height settings', async () => {
		const actual = await vi.importActual<typeof import('../src/utils/fetch-utils')>('../src/utils/fetch-utils');
		const parsed = actual.parseHTMLWorker(`<!doctype html><html><body>
			<div class="w-commerce-commercecartitem"><img src="" alt="" class="w-commerce-commercecartitemimage cart-thumb"></div>
			<img src="/product.webp" alt="" class="cart-banner">
		</body></html>`);

		const audit = analyzeImageDimensions(parsed);
		expect(audit.details.map(detail => detail.src)).toEqual(['/product.webp']);
	});

	it('reports missing image dimensions as a blocking error, even when every toggled content check is off', () => {
		const allTogglesOff = { lorem: false, headings: false, altText: false, seo: false, links: false, contentQuality: false };
		const pages = [
			{
				...linkAuditPage('https://example.com', []),
				imagesMissingDimensions: 2,
				imagesMissingDimensionsDetails: [{ src: '/a.webp', selector: 'img.a' }, { src: '/b.webp', selector: 'img.b' }]
			},
			{ ...linkAuditPage('https://example.com/about', []), imagesMissingDimensions: 0 }
		];

		const issue = generateContentIssues(pages as any, allTogglesOff as any).find(i => i.id === 'images-missing-dimensions');
		expect(issue).toEqual(expect.objectContaining({ severity: 'error', category: 'Content & Accessibility' }));
		expect(issue!.message).toBe('2 image(s) on 1 page(s) have no reserved width and height');
		expect(issue!.howToFix).toContain('A percentage width needs a parent with a set width.');
		expect(issue!.details!.pagesWithIssues).toEqual([
			expect.objectContaining({ url: 'https://example.com', imagesMissingDimensions: 2 })
		]);
	});
});

describe('Accessibility Validator', () => {
	it('does not calculate, fetch, or emit automated color-contrast findings', async () => {
		const cssFetch = vi.fn(async () => new Response('', { status: 200 }));
		vi.stubGlobal('fetch', cssFetch);

		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml: '<!doctype html><html><head><link rel="stylesheet" href="https://assets.website-files.com/site-styles.css"></head><body><h1 style="color:#fff;background:#fff">Styled</h1></body></html>',
			document: {
				querySelector: () => null,
				querySelectorAll: () => [],
				body: { textContent: 'Styled', innerHTML: '<h1>Styled</h1>' }
			},
			headings: [{ tagName: 'H1', textContent: 'Styled' }]
		}));

		const result = await validateAccessibility('https://styled.webflow.io');

		expect(cssFetch).not.toHaveBeenCalled();
		expect(result.issues.some((issue) => issue.id === 'color-contrast-violations')).toBe(false);
		expect(result.stats).not.toHaveProperty('contrastViolations');
		expect(result.audit).not.toHaveProperty('colorContrast');
	});

	it('does not require labels for submit-style inputs with their own accessible value', async () => {
		const emailInput = {
			tagName: 'INPUT',
			getAttribute: (name: string) => {
				if (name === 'type') return 'email';
				if (name === 'id') return 'email';
				if (name === 'placeholder') return 'Enter your email';
				return null;
			},
			hasAttribute: () => false
		};
		const submitInput = {
			tagName: 'INPUT',
			getAttribute: (name: string) => {
				if (name === 'type') return 'submit';
				if (name === 'value') return 'Subscribe';
				return null;
			},
			hasAttribute: () => false
		};
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			forms: [{
				querySelectorAll: () => [emailInput, submitInput],
				querySelector: () => null
			}],
			headings: [{ tagName: 'H1', textContent: 'Home' }]
		}));

		const result = await validateAccessibility('https://example.com');
		const formIssue = result.issues.find((issue) => issue.id === 'form-labels-missing');

		expect(formIssue?.message).toBe('1 form inputs missing labels');
		expect(formIssue?.details).toMatchObject({
			totalInputs: 1,
			unlabeledInputs: [{ type: 'email', id: 'email', placeholder: 'Enter your email' }]
		});
	});

	it('does not flag platform-controlled video fallback images in accessibility-only checks', async () => {
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml: '<!doctype html><html><body><h1>Video Fallback Test</h1><div class="w-background-video"><img class="poster-image" src="/hero-poster.webp"></div></body></html>',
			document: {
				querySelector: () => null,
				querySelectorAll: () => [],
				body: {
					textContent: 'Video Fallback Test meaningful page content.',
					innerHTML: '<h1>Video Fallback Test</h1><div class="w-background-video"><img class="poster-image" src="/hero-poster.webp"></div>'
				}
			},
			images: [createImage({ src: '/hero-poster.webp', class: 'poster-image' }, {
				closest: (selector: string) => selector.includes('.w-background-video') ? {} : null
			})],
			headings: [{ tagName: 'H1', textContent: 'Video Fallback Test' }]
		}));

		const result = await validateAccessibility('https://example.com');

		expect(result.stats.missingAltText).toBe(0);
		expect(result.issues.some((issue) => issue.id === 'missing-alt-text-critical')).toBe(false);
	});

	it('does not flag generated video fallback images in accessibility-only checks', async () => {
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml: '<!doctype html><html><body><h1>Generated Video Fallback Test</h1><img data-wf-bgvideo-fallback-img="true" src="/hero_poster.0000000.jpg"></body></html>',
			document: {
				querySelector: () => null,
				querySelectorAll: () => [],
				body: {
					textContent: 'Generated Video Fallback Test meaningful page content.',
					innerHTML: '<h1>Generated Video Fallback Test</h1><img data-wf-bgvideo-fallback-img="true" src="/hero_poster.0000000.jpg">'
				}
			},
			images: [createImage({ src: '/hero_poster.0000000.jpg', 'data-wf-bgvideo-fallback-img': 'true' })],
			headings: [{ tagName: 'H1', textContent: 'Generated Video Fallback Test' }]
		}));

		const result = await validateAccessibility('https://example.com');

		expect(result.stats.missingAltText).toBe(0);
		expect(result.issues.some((issue) => issue.id === 'missing-alt-text-critical')).toBe(false);
	});

	it('excludes Webflow Ecommerce fixed-tag headings from content heading hierarchy analysis', async () => {
		const cartHeading = {
			tagName: 'H4',
			textContent: 'Your Cart',
			getAttribute: (name: string) => name === 'class' ? 'w-commerce-commercecartheading cart_title' : null,
			hasAttribute: (name: string) => name === 'class'
		};
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			rawHtml: '<!doctype html><html><head><title>Cart Page</title></head><body><h1>Hero Title</h1><h2>Section Title</h2><p>Purpose-built content for this page.</p></body></html>',
			document: {
				querySelector: (selector: string) => selector === 'title' ? { textContent: 'Cart Page' } : null,
				querySelectorAll: () => [],
				body: {
					textContent: 'Hero Title Section Title Purpose-built content for this page.',
					innerHTML: '<h1>Hero Title</h1><h2>Section Title</h2>'
				}
			},
			headings: [
				{ tagName: 'H1', textContent: 'Hero Title' },
				cartHeading,
				{ tagName: 'H2', textContent: 'Section Title' }
			]
		}));

		const result = await validateContent('https://example.com');

		expect(result.issues.some((issue) => issue.id === 'heading-hierarchy-errors')).toBe(false);
	});

	it('excludes Webflow Ecommerce fixed-tag headings from heading hierarchy analysis', async () => {
		const cartHeading = {
			tagName: 'H4',
			textContent: 'Your Cart',
			getAttribute: (name: string) => name === 'class' ? 'w-commerce-commercecartheading cart_title' : null,
			hasAttribute: (name: string) => name === 'class'
		};
		vi.mocked(parseHTML).mockReturnValue(createParsedHTML({
			headings: [
				{ tagName: 'H1', textContent: 'Hero Title' },
				cartHeading,
				{ tagName: 'H2', textContent: 'Section Title' }
			]
		}));

		const result = await validateAccessibility('https://example.com');

		expect(result.audit.headingStructure.errors.some((error: any) => error.type === 'skipped_level')).toBe(false);
		expect(result.issues.some((issue) => issue.id === 'heading-structure-errors')).toBe(false);
	});
});

describe('Asset Validator', () => {
	it('treats SVG assets as optimized vector assets instead of raster conversion candidates', () => {
		const optimization = analyzeImageOptimization(new ArrayBuffer(700 * 1024), 'image/svg+xml');
		const issues = generateAssetIssues([
			{
				name: 'utility-lock.svg',
				url: 'https://uploads-ssl.webflow.com/site/utility-lock.svg',
				size: 700 * 1024,
				format: 'image/svg+xml',
				isOptimized: optimization.isOptimized,
				usageCount: 1,
				hasLicensingIssues: false
			},
			{
				name: 'Frame 20 (5).svg',
				url: 'https://uploads-ssl.webflow.com/site/Frame%2020%20(5).svg',
				size: 280 * 1024,
				format: 'application/octet-stream',
				isOptimized: false,
				usageCount: 1,
				hasLicensingIssues: false
			}
		]);

		expect(optimization).toEqual(expect.objectContaining({
			isOptimized: true,
			recommendation: undefined
		}));
		expect(issues.some((issue) => issue.id === 'assets-not-optimized')).toBe(false);
		expect(issues.some((issue) => issue.id === 'assets-above-compression-target')).toBe(false);
	});

	it('treats 150KB as a review target and 4MB as the blocking maximum', () => {
		const issues = generateAssetIssues([
			{
				name: 'portfolio-hero.webp',
				url: 'https://uploads-ssl.webflow.com/site/portfolio-hero.webp',
				size: 280 * 1024,
				format: 'image/webp',
				isOptimized: true,
				usageCount: 1,
				hasLicensingIssues: false
			},
			{
				name: 'raw-gallery-image.png',
				url: 'https://uploads-ssl.webflow.com/site/raw-gallery-image.png',
				size: 5 * 1024 * 1024,
				format: 'image/png',
				isOptimized: false,
				usageCount: 1,
				hasLicensingIssues: false
			}
		]);

		const compressionIssue = issues.find((issue) => issue.id === 'assets-above-compression-target');
		const maxSizeIssue = issues.find((issue) => issue.id === 'assets-extremely-large');

		expect(compressionIssue).toEqual(expect.objectContaining({
			severity: 'error',
			message: '1 assets are above the 150KB compression target'
		}));
		expect(compressionIssue?.details?.oversizedAssets).toEqual([
			expect.objectContaining({ name: 'portfolio-hero.webp', size: '280KB' })
		]);
		expect(maxSizeIssue).toEqual(expect.objectContaining({
			severity: 'error',
			message: '1 assets exceed the 4MB maximum file size'
		}));
	});

	it('does not ask creators to compress Webflow-generated video posters', () => {
		// Real filename from a creator report (community.webflow.com, Sep 2026): a 177KB poster frame
		// Webflow extracted from a background video. Creators cannot replace or compress it.
		const posterName = '6aa109925d5dbc5060f776eb%2F6aa273caf7b2994b8b92b968_counter-bg-video_poster.0000000.jpg';
		const issues = generateAssetIssues([
			{
				name: posterName,
				url: `https://cdn.prod.website-files.com/6aa109925d5dbc5060f776eb/${posterName}`,
				size: 177 * 1024,
				format: 'image/jpeg',
				isOptimized: false,
				usageCount: 1,
				hasLicensingIssues: false
			},
			{
				name: 'hero.jpg',
				url: 'https://cdn.prod.website-files.com/6aa109925d5dbc5060f776eb/hero.jpg',
				size: 200 * 1024,
				format: 'image/jpeg',
				isOptimized: false,
				usageCount: 1,
				hasLicensingIssues: false
			}
		]);

		const compressionIssue = issues.find((issue) => issue.id === 'assets-above-compression-target');
		expect(compressionIssue?.message).toBe('1 assets are above the 150KB compression target');
		expect(compressionIssue?.details?.oversizedAssets).toEqual([expect.objectContaining({ name: 'hero.jpg' })]);

		const optimizationIssue = issues.find((issue) => issue.id === 'assets-not-optimized');
		expect(optimizationIssue?.details?.unoptimizedAssets).toEqual([expect.objectContaining({ name: 'hero.jpg' })]);
	});

	it('still blocks Webflow-generated video posters above the 4MB maximum', () => {
		const issues = generateAssetIssues([
			{
				name: 'hero-video_poster.0000000.jpg',
				url: 'https://cdn.prod.website-files.com/site/hero-video_poster.0000000.jpg',
				size: 5 * 1024 * 1024,
				format: 'image/jpeg',
				isOptimized: false,
				usageCount: 1,
				hasLicensingIssues: false
			}
		]);

		expect(issues.find((issue) => issue.id === 'assets-above-compression-target')).toBeUndefined();
		expect(issues.find((issue) => issue.id === 'assets-extremely-large')?.message).toBe('1 assets exceed the 4MB maximum file size');
	});
});

describe('Interactions Validator', () => {
	it('detects IX2 on accessible pages even when another page fails', async () => {
		vi.mocked(fetchHTML).mockImplementation(async (url: string) => {
			if (url.endsWith('/missing')) {
				throw new Error('HTTP 404: Not Found');
			}

			return {
				html: '<!doctype html><html><body><div data-w-id="abc"></div><script>Webflow.require("ix2").init({})</script></body></html>',
				status: 200,
				headers: { 'content-type': 'text/html' },
				size: 0,
				loadTime: 0
			};
		});

		const result = await validateInteractions('https://example.com', ['/missing']);

		expect(result.stats.legacyIx2Detected).toBe(true);
		expect(result.stats.legacyIx2Count).toBe(2);
		expect(result.stats.pagesAnalyzed).toBe(1);
		expect(result.stats.pagesFailed).toBe(1);
		expect(result.stats.analysisStatus).toBe('partial');
		expect(result.issues.some((issue) => issue.id === 'legacy-ix2-interactions-detected' && issue.severity === 'error')).toBe(true);
		expect(result.issues.some((issue) => issue.id === 'interactions-analysis-incomplete' && issue.severity === 'warning')).toBe(true);
	});

	it('skips internal CMS template detail slugs instead of fetching them as published pages', async () => {
		const fetchMock = vi.mocked(fetchHTML);
		vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
		fetchMock.mockClear();
		fetchMock.mockImplementation(async (url: string) => {
			if (url.includes('/detail_')) {
				throw new Error('Internal CMS template slug should not be fetched');
			}

			return {
				html: '<!doctype html><html><head><title>Published Page</title></head><body></body></html>',
				status: 200,
				headers: { 'content-type': 'text/html' },
				size: 0,
				loadTime: 0
			};
		});

		const result = await validateInteractions('https://example.com', [
			'/detail_blog-posts',
			'detail_portofolios',
			'/blog-posts/real-item'
		]);

		expect(result.stats.pagesRequested).toBe(2);
		expect(result.stats.pagesAnalyzed).toBe(2);
		expect(result.stats.pagesFailed).toBe(0);
		expect(result.stats.pagesSkipped).toBe(2);
		expect(result.stats.analysisStatus).toBe('completed');
		expect(result.stats.skippedCmsTemplateSlugs).toEqual(['/detail_blog-posts', '/detail_portofolios']);
		expect(result.stats.cmsTemplateCoverageStatus).toBe('uncovered');
		expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
			'https://example.com/',
			'https://example.com/blog-posts/real-item'
		]);
		expect(result.issues.some((issue) => issue.id === 'interactions-analysis-incomplete')).toBe(false);
	});

	it('validates CMS template coverage with real published item URLs from sitemap', async () => {
		const fetchMock = vi.mocked(fetchHTML);
		fetchMock.mockClear();
		fetchMock.mockImplementation(async (url: string) => {
			if (url.includes('/detail_')) {
				throw new Error('Internal CMS template slug should not be fetched');
			}

			return {
				html: '<!doctype html><html><head><title>Published Page</title></head><body></body></html>',
				status: 200,
				headers: { 'content-type': 'text/html' },
				size: 0,
				loadTime: 0
			};
		});
		vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
			const url = input instanceof Request ? input.url : String(input);
			if (url.endsWith('/sitemap.xml')) {
				return new Response(`<?xml version="1.0" encoding="UTF-8"?>
					<urlset>
						<url><loc>https://kitpro-aurix.webflow.io/</loc></url>
						<url><loc>https://kitpro-aurix.webflow.io/blog-posts/innovative-branding-strategies-for</loc></url>
						<url><loc>https://kitpro-aurix.webflow.io/portofolios/rejuve</loc></url>
					</urlset>`, {
					status: 200,
					headers: { 'Content-Type': 'application/xml' }
				});
			}
			return new Response('', { status: 404 });
		}));

		const result = await validateInteractions('https://kitpro-aurix.webflow.io', [], {
			cmsTemplateHints: [
				{ templateSlug: '/detail_blog-posts', collectionName: 'Blog Posts' },
				{ templateSlug: '/detail_portofolios', collectionName: 'Portofolios' }
			]
		});

		expect(result.stats.pagesRequested).toBe(3);
		expect(result.stats.pagesAnalyzed).toBe(3);
		expect(result.stats.pagesFailed).toBe(0);
		expect(result.stats.pagesSkipped).toBe(2);
		expect(result.stats.cmsItemUrlsDiscovered).toBe(2);
		expect(result.stats.cmsItemUrlsValidated).toBe(2);
		expect(result.stats.cmsTemplateCoverageStatus).toBe('covered');
		expect(result.stats.cmsTemplateCoverage).toEqual([
			expect.objectContaining({
				templateSlug: '/detail_blog-posts',
				source: 'sitemap',
				status: 'covered',
				validatedUrls: ['https://kitpro-aurix.webflow.io/blog-posts/innovative-branding-strategies-for']
			}),
			expect.objectContaining({
				templateSlug: '/detail_portofolios',
				source: 'sitemap',
				status: 'covered',
				validatedUrls: ['https://kitpro-aurix.webflow.io/portofolios/rejuve']
			})
		]);
		expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
			'https://kitpro-aurix.webflow.io/',
			'https://kitpro-aurix.webflow.io/blog-posts/innovative-branding-strategies-for',
			'https://kitpro-aurix.webflow.io/portofolios/rejuve'
		]);
	});

	it('falls back to homepage links when sitemap does not expose CMS item URLs', async () => {
		vi.mocked(fetchHTML).mockResolvedValue({
			html: '<!doctype html><html><head><title>Published Page</title></head><body></body></html>',
			status: 200,
			headers: { 'content-type': 'text/html' },
			size: 0,
			loadTime: 0
		});
		vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
			const url = input instanceof Request ? input.url : String(input);
			if (url.endsWith('/sitemap.xml')) {
				return new Response('', { status: 404 });
			}
			if (url === 'https://example.com/' || url === 'https://example.com') {
				return new Response('<a href="/blog-posts/from-homepage">Post</a>', {
					status: 200,
					headers: { 'Content-Type': 'text/html' }
				});
			}
			return new Response('', { status: 404 });
		}));

		const result = await validateInteractions('https://example.com', [], {
			cmsTemplateHints: [{ templateSlug: '/detail_blog-posts', collectionName: 'Blog Posts' }]
		});

		expect(result.stats.cmsTemplateCoverageStatus).toBe('covered');
		expect(result.stats.cmsTemplateCoverage?.[0]).toEqual(expect.objectContaining({
			source: 'link',
			validatedUrls: ['https://example.com/blog-posts/from-homepage']
		}));
	});

	it('skips ecommerce template roots and validates real product/category URLs from homepage links', async () => {
		const fetchHtmlMock = vi.mocked(fetchHTML);
		fetchHtmlMock.mockClear();
		fetchHtmlMock.mockImplementation(async (url: string) => {
			if (url === 'https://example.com/product' || url === 'https://example.com/category' || url === 'https://example.com/sku') {
				throw new Error('Template root should not be fetched');
			}

			return {
				html: '<!doctype html><html><head><title>Published Page</title></head><body></body></html>',
				status: 200,
				headers: { 'content-type': 'text/html' },
				size: 0,
				loadTime: 0
			};
		});
		vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
			const url = input instanceof Request ? input.url : String(input);
			if (url.endsWith('/sitemap.xml')) {
				return new Response('', { status: 404 });
			}
			if (url === 'https://example.com/' || url === 'https://example.com') {
				return new Response('<a href="/product/brightening-renewal-serum">Serum</a><a href="/category/toner">Toner</a>', {
					status: 200,
					headers: { 'Content-Type': 'text/html' }
				});
			}
			return new Response('', { status: 404 });
		}));

		const result = await validateInteractions('https://example.com', ['/product', '/sku', '/category']);

		expect(result.stats.pagesSkipped).toBe(3);
		expect(result.stats.pagesFailed).toBe(0);
		expect(result.stats.analysisStatus).toBe('completed');
		expect(result.stats.cmsItemUrlsDiscovered).toBe(2);
		expect(result.stats.cmsItemUrlsValidated).toBe(2);
		expect(result.stats.cmsTemplateCoverageStatus).toBe('partial');
		expect(result.issues.some((issue) => issue.id === 'interactions-analysis-incomplete')).toBe(false);
		expect(fetchHtmlMock.mock.calls.map(([url]) => url)).toEqual([
			'https://example.com/',
			'https://example.com/product/brightening-renewal-serum',
			'https://example.com/category/toner'
		]);
	});

	it('uses homepage links when an available sitemap misses a CMS collection', async () => {
		const fetchHtmlMock = vi.mocked(fetchHTML);
		fetchHtmlMock.mockClear();
		fetchHtmlMock.mockResolvedValue({
			html: '<!doctype html><html><head><title>Published Page</title></head><body></body></html>',
			status: 200,
			headers: { 'content-type': 'text/html' },
			size: 0,
			loadTime: 0
		});
		const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
			const url = input instanceof Request ? input.url : String(input);
			if (url.endsWith('/sitemap.xml')) {
				return new Response(`<?xml version="1.0" encoding="UTF-8"?>
					<urlset>
						<url><loc>https://example.webflow.io/</loc></url>
						<url><loc>https://example.webflow.io/utility/style-guide</loc></url>
					</urlset>`, {
					status: 200,
					headers: { 'Content-Type': 'application/xml' }
				});
			}
				if (url === 'https://example.webflow.io/' || url === 'https://example.webflow.io') {
					return new Response('<a href="/blog-posts/from-homepage">Post</a><a href="/project/from-homepage">Project</a>', {
					status: 200,
					headers: { 'Content-Type': 'text/html' }
				});
			}
			return new Response('', { status: 404 });
		});
		vi.stubGlobal('fetch', fetchMock);

		const response = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/validate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					siteUrl: 'https://example.webflow.io',
					pageSlugs: [],
					designerData: {
						components: [],
						styles: [],
							pages: [
								{
									id: 'page_blog',
									name: 'Blog Posts Template',
									slug: '/detail_blog-posts',
									type: 'Page',
									collectionId: 'collection_blog',
									collectionName: 'Blog Posts',
									isCmsTemplate: true
								},
								{
									id: 'page_project',
									name: 'Projects Template',
									slug: '/detail_projects',
									type: 'Page',
									collectionId: 'collection_project',
									collectionName: 'Projects',
									isCmsTemplate: true
								}
							],
						assets: [],
						siteInfo: { id: 'site_123' }
					},
					options: {
						skipAssets: true,
						skipContent: true,
						skipAccessibility: true
					}
				})
			}),
			{},
			createExecutionContext()
		);

		expect(response.status).toBe(200);
		const payload = await response.json() as any;
		expect(payload.analysis.interactions.stats.cmsTemplateCoverageStatus).toBe('covered');
		expect(payload.analysis.interactions.stats.cmsTemplateCoverage).toEqual([
			expect.objectContaining({
				templateSlug: '/detail_blog-posts',
				source: 'link',
				validatedUrls: ['https://example.webflow.io/blog-posts/from-homepage']
			}),
			expect.objectContaining({
				templateSlug: '/detail_projects',
				candidateSlugs: ['projects', 'project'],
				source: 'link',
				validatedUrls: ['https://example.webflow.io/project/from-homepage']
			})
		]);
		expect(fetchHtmlMock.mock.calls.map(([url]) => url)).toEqual([
			'https://example.webflow.io',
			'https://example.webflow.io/',
			'https://example.webflow.io/blog-posts/from-homepage',
			'https://example.webflow.io/project/from-homepage'
		]);
		expect(fetchMock.mock.calls.map(([input]) => input instanceof Request ? input.url : String(input))).toEqual([
			'https://example.webflow.io/sitemap.xml',
			'https://example.webflow.io'
		]);
	});

	it('uses sitemap URLs before homepage links when both expose the CMS collection', async () => {
		const fetchHtmlMock = vi.mocked(fetchHTML);
		fetchHtmlMock.mockClear();
		fetchHtmlMock.mockResolvedValue({
			html: '<!doctype html><html><head><title>Published Page</title></head><body></body></html>',
			status: 200,
			headers: { 'content-type': 'text/html' },
			size: 0,
			loadTime: 0
		});
		const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
			const url = input instanceof Request ? input.url : String(input);
			if (url.endsWith('/sitemap.xml')) {
				return new Response(`<?xml version="1.0" encoding="UTF-8"?>
					<urlset>
						<url><loc>https://example.webflow.io/blog-posts/from-sitemap</loc></url>
					</urlset>`, {
					status: 200,
					headers: { 'Content-Type': 'application/xml' }
				});
			}
			if (url === 'https://example.webflow.io/' || url === 'https://example.webflow.io') {
				return new Response('<a href="/blog-posts/from-homepage">Post</a>', {
					status: 200,
					headers: { 'Content-Type': 'text/html' }
				});
			}
			return new Response('', { status: 404 });
		});
		vi.stubGlobal('fetch', fetchMock);

		const response = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/validate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					siteUrl: 'https://example.webflow.io',
					pageSlugs: [],
					designerData: {
						components: [],
						styles: [],
						pages: [{
							id: 'page_blog',
							name: 'Blog Posts Template',
							slug: '/detail_blog-posts',
							type: 'Page',
							collectionId: 'collection_blog',
							collectionName: 'Blog Posts',
							isCmsTemplate: true
						}],
						assets: [],
						siteInfo: { id: 'site_123' }
					},
					options: {
						skipAssets: true,
						skipContent: true,
						skipAccessibility: true
					}
				})
			}),
			{},
			createExecutionContext()
		);

		expect(response.status).toBe(200);
		const payload = await response.json() as any;
		expect(payload.analysis.interactions.stats.cmsTemplateCoverageStatus).toBe('covered');
		expect(payload.analysis.interactions.stats.cmsTemplateCoverage[0]).toEqual(expect.objectContaining({
			source: 'sitemap',
			validatedUrls: ['https://example.webflow.io/blog-posts/from-sitemap']
		}));
		expect(fetchHtmlMock.mock.calls.map(([url]) => url)).toEqual([
			'https://example.webflow.io',
			'https://example.webflow.io/',
			'https://example.webflow.io/blog-posts/from-sitemap'
		]);
		expect(fetchMock.mock.calls.map(([input]) => input instanceof Request ? input.url : String(input))).toEqual([
			'https://example.webflow.io/sitemap.xml',
			'https://example.webflow.io'
		]);
	});

	it('does not treat Webflow Lottie element markers as legacy IX2', async () => {
		vi.mocked(fetchHTML).mockResolvedValue({
			html: `<!doctype html><html><body>
				<div data-w-id="lottie-1" data-is-ix2-target="0" data-animation-type="lottie" data-src="/animation.json" data-renderer="svg" data-default-duration="0"></div>
				<script>Webflow.require("ix2").init({ events: { "e-1": { action: { actionTypeId: "PLUGIN_LOTTIE_EFFECT" } } }, actionLists: { pluginLottie: { actionItemGroups: [{ actionItems: [{ actionTypeId: "PLUGIN_LOTTIE" }] }] } } })</script>
			</body></html>`,
			status: 200,
			headers: { 'content-type': 'text/html' },
			size: 0,
			loadTime: 0
		});

		const result = await validateInteractions('https://example.com');

		expect(result.stats.legacyIx2Detected).toBe(false);
		expect(result.stats.legacyIx2Count).toBe(0);
		expect(result.issues.some((issue) => issue.id === 'legacy-ix2-interactions-detected')).toBe(false);
	});

	it('does not reject bare Webflow DOM markers without IX2 runtime or action evidence', async () => {
		vi.mocked(fetchHTML).mockResolvedValue({
			html: '<!doctype html><html class="w-mod-js w-mod-ix"><body><div data-w-id="decorative-motion"></div></body></html>',
			status: 200,
			headers: { 'content-type': 'text/html' },
			size: 0,
			loadTime: 0
		});

		const result = await validateInteractions('https://example.com');

		expect(result.stats.legacyIx2Detected).toBe(false);
		expect(result.stats.legacyIx2Count).toBe(0);
		expect(result.issues.some((issue) => issue.id === 'legacy-ix2-interactions-detected')).toBe(false);
	});

	it('still detects non-Lottie IX2 markers on pages that also include Lottie', async () => {
		vi.mocked(fetchHTML).mockResolvedValue({
			html: `<!doctype html><html><body>
				<div data-w-id="lottie-1" data-is-ix2-target="0" data-animation-type="lottie" data-src="/animation.json" data-renderer="svg" data-default-duration="0"></div>
				<div data-w-id="legacy-card"></div>
				<script>Webflow.require("ix2").init({})</script>
			</body></html>`,
			status: 200,
			headers: { 'content-type': 'text/html' },
			size: 0,
			loadTime: 0
		});

		const result = await validateInteractions('https://example.com');

		expect(result.stats.legacyIx2Detected).toBe(true);
		expect(result.stats.legacyIx2Count).toBe(2);
		expect(result.issues.some((issue) => issue.id === 'legacy-ix2-interactions-detected')).toBe(true);
	});

	it('warns when no pages can be checked for IX2', async () => {
		vi.mocked(fetchHTML).mockRejectedValue(new Error('HTTP 404: Not Found'));

		const result = await validateInteractions('https://example.com', ['/missing']);

		expect(result.stats.legacyIx2Detected).toBeNull();
		expect(result.stats.pagesAnalyzed).toBe(0);
		expect(result.stats.pagesFailed).toBe(2);
		expect(result.stats.analysisStatus).toBe('failed');
		expect(result.issues).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					id: 'interactions-analysis-incomplete',
					severity: 'warning'
				})
			])
		);
	});
});

describe('Validation Submission Endpoint', () => {
	it('serves the published review snippet asset with permissive CORS headers', async () => {
		const assetFetch = vi.fn(async () =>
			new Response('// review snippet', {
				status: 200,
				headers: { 'Content-Type': 'application/javascript; charset=utf-8' }
			})
		);

		const response = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/snippet/review.js', {
				method: 'GET',
				headers: {
					Origin: 'https://clone-galleries-webflow-template-brix-t.webflow.io'
				}
			}),
			{ ASSETS: { fetch: assetFetch } } as any,
			createExecutionContext()
		);

		expect(response.status).toBe(200);
		expect(await response.text()).toContain('review snippet');
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
		expect(assetFetch).toHaveBeenCalledTimes(1);
	});

	it('keeps programmatic snippet install on the manual-first route', async () => {
		const response = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/snippet/install', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://designer.webflow-ext.com'
				},
				body: JSON.stringify({
					siteId: 'site_programmatic_disabled',
					siteName: 'Programmatic Disabled',
					installTarget: 'head',
					mode: 'webflow-api'
				})
			}),
			{ WEBFLOW_DATA_API_TOKEN: 'token-that-should-not-trigger-auto-install' } as any,
			createExecutionContext()
		);

		expect(response.status).toBe(200);
		const payload = await response.json() as any;
		expect(payload.status).toBe('pending_manual');
		expect(payload.installed).toBe(false);
		expect(payload.installMethod).toBe('manual-fallback');
		expect(payload.message).toContain('Copy the script');
		expect(payload.snippet).toContain('__WF_REVIEW_BRIDGE');
	});

	it('verifies a manually published bridge snippet and promotes status to active', async () => {
		const installResponse = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/snippet/install', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://designer.webflow-ext.com'
				},
				body: JSON.stringify({
					siteId: 'site_manual_verify',
					siteName: 'Manual Verify',
					installTarget: 'head',
					mode: 'manual-fallback'
				})
			}),
			{} as any,
			createExecutionContext()
		);

		expect(installResponse.status).toBe(200);
		const installPayload = await installResponse.json() as any;
		expect(installPayload.status).toBe('pending_manual');

		vi.mocked(fetchHTML).mockResolvedValueOnce({
			html: `<!doctype html><html><head><script>window.__WF_REVIEW_BRIDGE = { marker: "__wf_review_snippet_v1", bridgeToken: "${installPayload.bridgeToken}" };</script><script src="https://validation-worker.createsomething.workers.dev/app-validator/snippet/review.js"></script></head><body></body></html>`,
			status: 200,
			headers: { 'content-type': 'text/html' },
			size: 0,
			loadTime: 0
		});

		const statusResponse = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/snippet/status?siteId=site_manual_verify&siteUrl=https%3A%2F%2Fexample.com', {
				method: 'GET',
				headers: {
					Origin: 'https://designer.webflow-ext.com'
				}
			}),
			{} as any,
			createExecutionContext()
		);

		expect(statusResponse.status).toBe(200);
		const statusPayload = await statusResponse.json() as any;
		expect(statusPayload.status).toBe('active');
		expect(statusPayload.installed).toBe(true);
		expect(statusPayload.message).toContain('published-site audits');
	});

	it('keeps manual status pending when the bridge token is present but the review script is missing', async () => {
		const installResponse = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/snippet/install', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://designer.webflow-ext.com'
				},
				body: JSON.stringify({
					siteId: 'site_missing_review_surface',
					siteName: 'Missing Review Surface',
					installTarget: 'head',
					mode: 'manual-fallback'
				})
			}),
			{} as any,
			createExecutionContext()
		);

		const installPayload = await installResponse.json() as any;

		vi.mocked(fetchHTML).mockResolvedValueOnce({
			html: `<!doctype html><html><head><script>window.__WF_REVIEW_BRIDGE = { marker: "__wf_review_snippet_v1", bridgeToken: "${installPayload.bridgeToken}" };</script></head><body></body></html>`,
			status: 200,
			headers: { 'content-type': 'text/html' },
			size: 0,
			loadTime: 0
		});

		const statusResponse = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/snippet/status?siteId=site_missing_review_surface&siteUrl=https%3A%2F%2Fexample.com', {
				method: 'GET',
				headers: {
					Origin: 'https://designer.webflow-ext.com'
				}
			}),
			{} as any,
			createExecutionContext()
		);

		expect(statusResponse.status).toBe(200);
		const statusPayload = await statusResponse.json() as any;
		expect(statusPayload.status).toBe('pending_manual');
		expect(statusPayload.message).toContain('review script is missing');
	});

	it('resets manual bridge status after token rotation until the new snippet is republished', async () => {
		const installResponse = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/snippet/install', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://designer.webflow-ext.com'
				},
				body: JSON.stringify({
					siteId: 'site_manual_rotate',
					siteName: 'Manual Rotate',
					installTarget: 'head',
					mode: 'manual-fallback'
				})
			}),
			{} as any,
			createExecutionContext()
		);
		const installPayload = await installResponse.json() as any;

		vi.mocked(fetchHTML).mockResolvedValueOnce({
			html: `<!doctype html><html><head><script>window.__WF_REVIEW_BRIDGE = { marker: "__wf_review_snippet_v1", bridgeToken: "${installPayload.bridgeToken}" };</script><script src="https://validation-worker.createsomething.workers.dev/app-validator/snippet/review.js"></script></head><body></body></html>`,
			status: 200,
			headers: { 'content-type': 'text/html' },
			size: 0,
			loadTime: 0
		});
		await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/snippet/status?siteId=site_manual_rotate&siteUrl=https%3A%2F%2Fexample.com', {
				method: 'GET',
				headers: {
					Origin: 'https://designer.webflow-ext.com'
				}
			}),
			{} as any,
			createExecutionContext()
		);

		const rotateResponse = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/snippet/rotate-token', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://designer.webflow-ext.com'
				},
				body: JSON.stringify({
					siteId: 'site_manual_rotate',
					siteName: 'Manual Rotate'
				})
			}),
			{} as any,
			createExecutionContext()
		);

		expect(rotateResponse.status).toBe(200);
		const rotatePayload = await rotateResponse.json() as any;
		expect(rotatePayload.status).toBe('pending_manual');
		expect(rotatePayload.installed).toBe(false);
		expect(rotatePayload.bridgeToken).not.toBe(installPayload.bridgeToken);
		expect(rotatePayload.message).toContain('Publish the updated bridge and review surface');
	});

	it('allows webflow-ext.com origins for worker bridge routes', async () => {
		const origin = 'https://designer.webflow-ext.com';
		const response = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/snippet/status?siteId=site_bridge', {
				method: 'GET',
				headers: {
					Origin: origin
				}
			}),
			{} as any,
			createExecutionContext()
		);

		expect(response.status).toBe(200);
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
	});

	it('exposes latest submitted Validator result by site ID and bridge token hash', async () => {
		const installResponse = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/snippet/install', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://designer.webflow-ext.com'
				},
				body: JSON.stringify({
					siteId: 'site_latest_result',
					siteName: 'Latest Result',
					installTarget: 'head',
					mode: 'manual-fallback'
				})
			}),
			{} as any,
			createExecutionContext()
		);
		const installPayload = await installResponse.json() as any;
		const bridgeTokenSha256 = await sha256ForTest(installPayload.bridgeToken);

		const submitResponse = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/submit', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://app.webflow.com'
				},
				body: JSON.stringify({
					siteId: 'site_latest_result',
					siteName: 'Latest Result',
					siteUrl: 'https://latest-result.webflow.io',
					validationResults: {
						url: 'https://latest-result.webflow.io',
						summary: { totalErrors: 0, totalWarnings: 1, passedCategories: 4, failedCategories: 0 },
						categories: [
							{ category: 'Assets & Images', passed: true, issues: [] },
							{ category: 'Content & Accessibility', passed: true, issues: [] },
							{ category: 'Interactions and GSAP', passed: true, issues: [] },
							{ category: 'Designer Structure', passed: true, issues: [] }
						]
					}
				})
			}),
			{} as any,
			createExecutionContext()
		);
		expect(submitResponse.status).toBe(200);

		const bySiteResponse = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/submission/latest?siteId=site_latest_result', {
				method: 'GET',
				headers: {
					Origin: 'https://webflow.com'
				}
			}),
			{} as any,
			createExecutionContext()
		);
		const byTokenResponse = await worker.fetch(
			new Request(`https://validation-worker.createsomething.workers.dev/app-validator/submission/latest?bridgeTokenSha256=${bridgeTokenSha256}`, {
				method: 'GET',
				headers: {
					Origin: 'https://webflow.com'
				}
			}),
			{} as any,
			createExecutionContext()
		);

		expect(bySiteResponse.status).toBe(200);
		expect(byTokenResponse.status).toBe(200);
		const byTokenPayload = await byTokenResponse.json() as any;
		expect(byTokenPayload.status).toBe('available');
		expect(byTokenPayload.passed).toBe(true);
		expect(byTokenPayload.summary.score).toBe(100);
		expect(byTokenPayload.summary.totalCategories).toBe(4);
		expect(byTokenPayload.rawBridgeTokenStored).toBe(false);
		expect(JSON.stringify(byTokenPayload)).not.toContain(installPayload.bridgeToken);
	});

	it('tracks bridge usage for retroactive lookup without exposing raw bridge tokens', async () => {
		const installResponse = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/snippet/install', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://designer.webflow-ext.com'
				},
				body: JSON.stringify({
					siteId: 'site_bridge_usage',
					siteName: 'Bridge Usage Site',
					installTarget: 'head',
					mode: 'manual-fallback'
				})
			}),
			{} as any,
			createExecutionContext()
		);
		const installPayload = await installResponse.json() as any;

		vi.mocked(fetchHTML).mockResolvedValueOnce({
			html: `<!doctype html><html><head><script>window.__WF_REVIEW_BRIDGE = { marker: "__wf_review_snippet_v1", bridgeToken: "${installPayload.bridgeToken}" };</script><script src="https://validation-worker.createsomething.workers.dev/app-validator/snippet/review.js"></script></head><body></body></html>`,
			status: 200,
			headers: { 'content-type': 'text/html' },
			size: 0,
			loadTime: 0
		});

		await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/snippet/status?siteId=site_bridge_usage&siteUrl=https%3A%2F%2Fbridge-usage.webflow.io', {
				method: 'GET',
				headers: {
					Origin: 'https://designer.webflow-ext.com'
				}
			}),
			{} as any,
			createExecutionContext()
		);

		await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/submit', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://app.webflow.com'
				},
				body: JSON.stringify({
					siteId: 'site_bridge_usage',
					siteName: 'Bridge Usage Site',
					siteUrl: 'https://bridge-usage.webflow.io',
					validationResults: {
						url: 'https://bridge-usage.webflow.io',
						summary: { totalErrors: 0, totalWarnings: 0, passedCategories: 2, failedCategories: 0 },
						categories: [
							{ category: 'Assets & Images', passed: true, issues: [] },
							{ category: 'Content & Accessibility', passed: true, issues: [] }
						]
					}
				})
			}),
			{} as any,
			createExecutionContext()
		);

		const unauthorizedResponse = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/bridge/usage?siteId=site_bridge_usage', {
				method: 'GET',
				headers: { Origin: 'https://webflow.com' }
			}),
			{} as any,
			createExecutionContext()
		);
		expect(unauthorizedResponse.status).toBe(503);

		const usageResponse = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/bridge/usage?siteId=site_bridge_usage', {
				method: 'GET',
				headers: {
					Origin: 'https://webflow.com',
					Authorization: 'Bearer test-admin-token'
				}
			}),
			{ VALIDATOR_BRIDGE_USAGE_ADMIN_TOKEN: 'test-admin-token' } as any,
			createExecutionContext()
		);

		expect(usageResponse.status).toBe(200);
		const usagePayload = await usageResponse.json() as any;
		expect(usagePayload.count).toBe(1);
		expect(usagePayload.rawBridgeTokenStored).toBe(false);
		expect(usagePayload.items[0]).toEqual(expect.objectContaining({
			siteId: 'site_bridge_usage',
			siteName: 'Bridge Usage Site',
			siteUrl: 'https://bridge-usage.webflow.io/',
			status: 'active',
			installed: true,
			lastEvent: 'validation_submit',
			rawBridgeTokenStored: false
		}));
		expect(usagePayload.items[0].latestResult.passed).toBe(true);
		expect(usagePayload.items[0].eventCounts).toEqual(expect.objectContaining({
			install: 1,
			status: 1,
			submit: 1
		}));
		expect(JSON.stringify(usagePayload)).not.toContain(installPayload.bridgeToken);
	});

	it('marks latest Validator result as failed when errors or failed categories remain', async () => {
		await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/submit', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://app.webflow.com'
				},
				body: JSON.stringify({
					siteId: 'site_latest_failed_result',
					siteName: 'Latest Failed Result',
					validationResults: {
						summary: { totalErrors: 1, totalWarnings: 0, passedCategories: 3, failedCategories: 1 },
						categories: [
							{
								category: 'Assets & Images',
								passed: false,
								issues: [{ severity: 'error', message: 'Image exceeds the maximum size.' }]
							},
							{
								category: 'Page Structure',
								passed: true,
								issues: [{ severity: 'warning', message: 'Some pages need title-case names.' }]
							}
						]
					}
				})
			}),
			{} as any,
			createExecutionContext()
		);

		const latestResponse = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/submission/latest?siteId=site_latest_failed_result', {
				method: 'GET',
				headers: {
					Origin: 'https://webflow.com'
				}
			}),
			{} as any,
			createExecutionContext()
		);

		expect(latestResponse.status).toBe(200);
		const payload = await latestResponse.json() as any;
		expect(payload.passed).toBe(false);
		expect(payload.summary.failedCategories).toBe(1);
		expect(payload.summary.totalErrors).toBe(1);
		expect(payload.failedCategoryDetails).toEqual([
			{
				category: 'Assets & Images',
				passed: false,
				issues: [{ severity: 'error', message: 'Image exceeds the maximum size.' }]
			}
		]);
		expect(payload.warningCategoryDetails).toEqual([
			{
				category: 'Page Structure',
				passed: true,
				issues: [{ severity: 'warning', message: 'Some pages need title-case names.' }]
			}
		]);
	});

	it('returns missing when no latest Validator result has been submitted', async () => {
		const response = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/submission/latest?siteId=site_no_latest_result', {
				method: 'GET',
				headers: {
					Origin: 'https://webflow.com'
				}
			}),
			{} as any,
			createExecutionContext()
		);

		expect(response.status).toBe(404);
		const payload = await response.json() as any;
		expect(payload.status).toBe('missing');
		expect(payload.rawBridgeTokenStored).toBe(false);
	});

	it('accepts submissions for sites that are not in Airtable without failing the client flow', async () => {
		const fetchMock = vi.fn(async () =>
			new Response(JSON.stringify({ records: [] }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			})
		);
		vi.stubGlobal('fetch', fetchMock);

		const response = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/submit', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://app.webflow.com',
					'CF-Connecting-IP': '203.0.113.20'
				},
				body: JSON.stringify({
					siteId: 'site_missing_record',
					siteName: 'Missing Record',
					validationResults: {
						url: 'https://example.com',
						summary: { totalErrors: 2, totalWarnings: 1, passedCategories: 3, failedCategories: 1 },
						categories: []
					}
				})
			}),
			{ AIRTABLE_API_KEY: 'test_airtable_key' } as any,
			createExecutionContext()
		);

		expect(response.status).toBe(200);
		const payload = await response.json() as any;
		expect(payload.accepted).toBe(true);
		expect(payload.persisted).toBe(false);
		expect(payload.reason).toBe('record_not_found');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('persists sanitized validation result artifacts when R2 binding is configured', async () => {
		const putMock = vi.fn(async () => undefined);

		const response = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/submit', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://app.webflow.com',
					'CF-Connecting-IP': '203.0.113.22'
				},
				body: JSON.stringify({
					siteId: 'site_artifact',
					siteName: 'Artifact Site',
					siteUrl: 'https://artifact.example.com',
					validationResults: {
						url: 'https://artifact.example.com',
						summary: { totalErrors: 1, totalWarnings: 0, passedCategories: 1, failedCategories: 1 },
						timings: {
							steps: { styles: 60000.4, total: 61000, 'bad key': 5, nested: { no: 1 }, huge: 1e12 },
							counts: { styles: 3912, label: 'text' }
						},
						categories: [
							{
								category: 'Assets & Images',
								passed: false,
								stats: {
									totalModes: 3,
									hasResponsiveModes: false,
									modeNames: ['Base', 'Dark'],
									nested: { dropped: true },
									mixed: ['ok', 1]
								},
							issues: [
								{
									id: 'seo.missing-title',
									severity: 'error',
									message: '1 page(s) are missing an SEO title.',
									howToFix: 'Set a unique SEO title in the page settings.',
									location: 'Designer pages panel',
									details: {
										pages: ['Log In (/log-in)', { url: 'https://x.webflow.io/404', detail: '"More templates" → store.example' }, { other: 1 }],
										duplicates: [['About (/about)', 'Contact (/contact)']],
										samples: ['About us (/about)', { name: 'not a label' }],
										locations: ['/about — 375px: scrolls 40px sideways (widest: div.hero)'],
										bridgeToken: 'wfbt_should_not_persist'
									}
								}
								]
							}
						]
					}
				})
			}),
			{
				VALIDATOR_RESULT_ARTIFACTS: { put: putMock }
			} as any,
			createExecutionContext()
		);

		expect(response.status).toBe(200);
		const payload = await response.json() as any;
		expect(payload.accepted).toBe(true);
		expect(payload.persisted).toBe(false);
		expect(payload.reason).toBe('airtable_not_configured');
		expect(payload.artifact.persisted).toBe(true);
		expect(payload.artifact.key).toContain('validator-app-results/site=site_artifact/');
		expect(payload.artifact.sha256).toMatch(/^[a-f0-9]{64}$/);
		expect(putMock).toHaveBeenCalledTimes(1);

		const [key, body, options] = putMock.mock.calls[0];
		expect(key).toContain('validator-app-results/site=site_artifact/');
		expect(options.httpMetadata.contentType).toBe('application/json');
		expect(options.customMetadata.siteId).toBe('site_artifact');
		expect(body).not.toContain('wfbt_should_not_persist');
		expect(body).toContain('"raw_bridge_token_stored": false');
		const artifact = JSON.parse(body);
		expect(artifact.client_timings).toEqual({ steps: { styles: 60000, total: 61000, huge: 3600000 }, counts: { styles: 3912 } });
		expect(artifact.validation_results.timings).toBeUndefined();
		expect(artifact.validation_results.categories[0].stats).toEqual({
			totalModes: 3,
			hasResponsiveModes: false,
			modeNames: ['Base', 'Dark']
		});
		expect(artifact.validation_results.categories[0].issues[0]).toEqual({
			id: 'seo.missing-title',
			severity: 'error',
			message: '1 page(s) are missing an SEO title.',
			howToFix: 'Set a unique SEO title in the page settings.',
			location: 'Designer pages panel',
			details: {
				pages: ['Log In (/log-in)', 'https://x.webflow.io/404 — "More templates" → store.example'],
				duplicates: [['About (/about)', 'Contact (/contact)']],
				samples: ['About us (/about)'],
				locations: ['/about — 375px: scrolls 40px sideways (widest: div.hero)']
			}
		});
	});

	it('rate limits repeated submissions per site', async () => {
		const responseOne = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/submit', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://app.webflow.com',
					'CF-Connecting-IP': '203.0.113.21'
				},
				body: JSON.stringify({
					siteId: 'site_rate_limit',
					validationResults: {
						summary: { totalErrors: 0, totalWarnings: 0, passedCategories: 1, failedCategories: 0 },
						categories: []
					}
				})
			}),
			{
				VALIDATION_SUBMIT_MAX_PER_WINDOW: '2',
				VALIDATION_SUBMIT_WINDOW_MS: '600000'
			} as any,
			createExecutionContext()
		);

		const responseTwo = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/submit', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://app.webflow.com',
					'CF-Connecting-IP': '203.0.113.21'
				},
				body: JSON.stringify({
					siteId: 'site_rate_limit',
					validationResults: {
						summary: { totalErrors: 0, totalWarnings: 0, passedCategories: 1, failedCategories: 0 },
						categories: []
					}
				})
			}),
			{
				VALIDATION_SUBMIT_MAX_PER_WINDOW: '2',
				VALIDATION_SUBMIT_WINDOW_MS: '600000'
			} as any,
			createExecutionContext()
		);

		const responseThree = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/submit', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Origin: 'https://app.webflow.com',
					'CF-Connecting-IP': '203.0.113.21'
				},
				body: JSON.stringify({
					siteId: 'site_rate_limit',
					validationResults: {
						summary: { totalErrors: 0, totalWarnings: 0, passedCategories: 1, failedCategories: 0 },
						categories: []
					}
				})
			}),
			{
				VALIDATION_SUBMIT_MAX_PER_WINDOW: '2',
				VALIDATION_SUBMIT_WINDOW_MS: '600000'
			} as any,
			createExecutionContext()
		);

		expect(responseOne.status).toBe(200);
		expect(responseTwo.status).toBe(200);
		expect(responseThree.status).toBe(429);
		const payload = await responseThree.json() as any;
		expect(payload.reason).toBe('rate_limited');
		expect(payload.limit.remaining).toBe(0);
	});
});

describe('Document Outline', () => {
	it('excludes headings inside display:none containers from the visible outline', async () => {
		const { extractDocumentOutline, visibleOutlineHeadings } = await vi.importActual<typeof import('../src/utils/document-outline')>('../src/utils/document-outline');

		const html = `<!doctype html><html><body>
			<h1 class="heading-h1">Hero Title</h1>
			<div style="display:none" class="w-commerce-commercecartcontainerwrapper">
				<h4 class="w-commerce-commercecartheading">Your Cart</h4>
			</div>
			<h2>Section Title</h2>
		</body></html>`;

		const outline = await extractDocumentOutline(html);
		expect(outline).not.toBeNull();
		const visible = visibleOutlineHeadings(outline!);

		expect(visible.map(h => h.level)).toEqual([1, 2]);
		expect(outline!.find(h => h.text === 'Your Cart')).toMatchObject({ hidden: true, platformManaged: true });
	});

	it('excludes w-condition-invisible conditional-visibility headings', async () => {
		const { extractDocumentOutline, visibleOutlineHeadings } = await vi.importActual<typeof import('../src/utils/document-outline')>('../src/utils/document-outline');

		const html = `<!doctype html><html><body>
			<h1>Hero</h1>
			<div class="card w-condition-invisible"><h4>Hidden CMS card</h4></div>
			<h2>Visible Section</h2>
			<h3 class="w-condition-invisible">Hidden heading itself</h3>
		</body></html>`;

		const visible = visibleOutlineHeadings((await extractDocumentOutline(html))!);
		expect(visible.map(h => [h.level, h.text])).toEqual([[1, 'Hero'], [2, 'Visible Section']]);
	});

	it('still reports genuine skips through the shared sequence walker', async () => {
		const { extractDocumentOutline, visibleOutlineHeadings, analyzeHeadingSequence } = await vi.importActual<typeof import('../src/utils/document-outline')>('../src/utils/document-outline');

		const html = '<body><h1>Title</h1><h4 class="card_title">Jumped</h4></body>';
		const visible = visibleOutlineHeadings((await extractDocumentOutline(html))!);
		const sequence = analyzeHeadingSequence(visible);

		expect(sequence.hasSkippedLevels).toBe(true);
		expect(sequence.skips[0]).toMatchObject({ fromLevel: 1, toLevel: 4, missingLevel: 2 });
	});
});

describe('Issue Feedback Endpoint', () => {
	it('accepts a false-positive report', async () => {
		const response = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/feedback', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					issueId: 'heading-hierarchy-errors',
					category: 'Content & Accessibility',
					pageUrl: 'https://example.webflow.io/',
					note: 'Cart modal heading flagged again'
				})
			}),
			{} as any,
			createExecutionContext()
		);

		expect(response.status).toBe(200);
		const payload = await response.json() as any;
		expect(payload.received).toBe(true);
		expect(payload.correlationId).toBeTruthy();
	});

	it('rejects feedback without an issueId', async () => {
		const response = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/feedback', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ note: 'no id' })
			}),
			{} as any,
			createExecutionContext()
		);

		expect(response.status).toBe(400);
	});
});

describe('OAuth site-access evidence', () => {
	const MCP_URL = 'https://mcp.test.invalid/mcp';
	const WORKER_BASE = 'https://validation-worker.createsomething.workers.dev';

	function mockMcpServer(
		site: Record<string, unknown>,
		options: { sse?: boolean; protocolVersion?: string; pages?: Array<Record<string, unknown>> | 'error' } = {}
	) {
		const calls: Array<{ headers: Headers; body: any }> = [];
		const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
			if (url !== MCP_URL) return new Response('unexpected', { status: 500 });
			const body = JSON.parse(String(init?.body));
			calls.push({ headers: new Headers(init?.headers), body });
			if (!('id' in body)) return new Response(null, { status: 202 });
			const result =
				body.method === 'initialize'
					? { protocolVersion: options.protocolVersion ?? '2025-06-18', capabilities: {}, serverInfo: { name: 'mock', version: '0' } }
					: body.params?.name === 'data_pages_read_tool'
						? options.pages === 'error'
							? { isError: true, content: [{ type: 'text', text: 'pages unavailable' }] }
							: {
									content: [
										{
											type: 'text',
											text: JSON.stringify({
												label: 'pages',
												action: 'list_pages',
												result: { pages: options.pages ?? [], pagination: { total: (options.pages ?? []).length } }
											})
										}
									]
								}
						: {
								content: [
									{
										type: 'text',
										text: JSON.stringify({ label: 'site', action: 'get_site', result: site })
									}
								]
							};
			const message = JSON.stringify({ jsonrpc: '2.0', id: body.id, result });
			return options.sse
				? new Response(`event: message\ndata: ${message}\n\n`, {
						status: 200,
						headers: { 'Content-Type': 'text/event-stream', 'Mcp-Session-Id': 'mock-session' }
					})
				: new Response(message, {
						status: 200,
						headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'mock-session' }
					});
		});
		vi.stubGlobal('fetch', fetchMock);
		return calls;
	}

	const AVAILABLE_CANVAS = {
		available: true,
		pageName: 'Home',
		headingsChecked: 1,
		headingIssues: [],
		imagesChecked: 0,
		imagesMissingAlt: 0,
		missingAltElementKeys: []
	};

	/** Starts a validation run for the host and waits until it is complete. Returns its job id. */
	async function completedRun(host: string, overrides: Record<string, unknown> = {}) {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('<html><head><title>Home</title></head><body><h1>Home</h1></body></html>', { headers: { 'content-type': 'text/html' } }))
		);
		const ctx = createExecutionContext();
		const started = await worker.fetch(
			new Request(`${WORKER_BASE}/app-validator/review/start`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					siteUrl: `https://${host}`,
					pageSlugs: [],
					designerData: { variables: { collections: [] }, styles: [], components: [], pages: [], assets: [] },
					checks: ['designer', 'assets', 'content', 'accessibility'],
					canvasResult: AVAILABLE_CANVAS,
					...overrides
				})
			}),
			{} as any,
			ctx
		);
		const { jobId } = (await started.json()) as { jobId: string };
		await Promise.all((ctx.waitUntil as unknown as { mock: { calls: [Promise<unknown>][] } }).mock.calls.map(([work]) => work));
		return jobId;
	}

	function submitRequest(siteId: string, accessToken: string, cliVersion: string | null = '0.3.0', jobId?: string) {
		return new Request(`${WORKER_BASE}/app-validator/submit`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', ...(cliVersion ? { 'X-Template-Cli-Version': cliVersion } : {}) },
			body: JSON.stringify({
				siteId,
				siteName: 'Evidence Site',
				siteUrl: 'https://evidence-site.webflow.io',
				...(jobId ? { jobId } : {}),
				evidence: { type: 'oauth_site_access', accessToken },
				validationResults: {
					url: 'https://evidence-site.webflow.io',
					summary: { totalErrors: 0, totalWarnings: 0, passedCategories: 2, failedCategories: 0 },
					categories: [
						{ category: 'Designer Structure', passed: true, issues: [] },
						{ category: 'Assets & Images', passed: true, issues: [] }
					],
					scope: {
						selectedChecks: ['designer', 'assets', 'content', 'accessibility'],
						pageScope: 'all',
						publishedChecks: 'full',
						pageSlugsCount: 4
					}
				}
			})
		});
	}

	it('verifies oauth_site_access evidence through the MCP server and records it', async () => {
		const accessToken = 'mcp-test-token-valid-0001';
		const jobId = await completedRun('evidence-site.webflow.io');
		const calls = mockMcpServer(
			{
				id: 'site_oauth_evidence',
				workspaceId: 'ws_evidence',
				shortName: 'Evidence-Site',
				customDomains: [{ url: 'www.Evidence.example' }, { url: 'https://evidence.example/' }]
			},
			{ sse: true }
		);
		const putMock = vi.fn(async () => undefined);

		const response = await worker.fetch(
			submitRequest('site_oauth_evidence', accessToken, '0.3.0', jobId),
			{ VALIDATOR_MCP_SERVER_URL: MCP_URL, VALIDATOR_RESULT_ARTIFACTS: { put: putMock } } as any,
			createExecutionContext()
		);

		expect(response.status).toBe(200);
		const responseText = await response.text();
		expect(responseText).not.toContain(accessToken);
		const payload = JSON.parse(responseText);
		expect(payload.accepted).toBe(true);
		expect(payload.evidence).toEqual({
			type: 'oauth_site_access',
			verified: true,
			verifiedAt: expect.any(String),
			workspaceId: 'ws_evidence',
			accessTokenSha256: await sha256ForTest(accessToken),
			rawAccessTokenStored: false,
			publishedHosts: ['evidence-site.webflow.io', 'www.evidence.example', 'evidence.example']
		});

		expect(calls.map((call) => call.body.method)).toEqual([
			'initialize',
			'notifications/initialized',
			'tools/call',
			'tools/call'
		]);
		// The worker reads the page list itself, to check that the run covered every page.
		expect(calls[3].body.params.name).toBe('data_pages_read_tool');
		expect(calls[0].headers.get('Authorization')).toBe(`Bearer ${accessToken}`);
		expect(calls[0].headers.get('MCP-Protocol-Version')).toBe('2025-06-18');
		expect(calls[0].headers.get('Accept')).toBe('application/json, text/event-stream');
		expect(calls[2].headers.get('Mcp-Session-Id')).toBe('mock-session');
		const toolArgs = calls[2].body.params.arguments;
		expect(calls[2].body.params.name).toBe('data_sites_read_tool');
		expect(toolArgs.actions).toEqual([{ label: 'site', get_site: { site_id: 'site_oauth_evidence' } }]);
		expect(toolArgs.session_id).toBe('start');
		expect(toolArgs.agent_id).toMatch(/^validation-worker\|evidence\|[a-f0-9]+$/);
		const contextWords = String(toolArgs.context).split(/\s+/).length;
		expect(contextWords).toBeGreaterThanOrEqual(15);
		expect(contextWords).toBeLessThanOrEqual(25);

		expect(putMock).toHaveBeenCalledTimes(1);
		const [, body] = putMock.mock.calls[0] as unknown as [string, string];
		expect(body).not.toContain(accessToken);
		const artifact = JSON.parse(body);
		expect(artifact.schema_version).toBe('validator_app_results_submission.v0.2');
		expect(artifact.evidence.verified).toBe(true);
		expect(artifact.evidence.rawAccessTokenStored).toBe(false);
	});

	it('refuses a record from a Template CLI that is too old or names no version, before it reads the token', async () => {
		const calls = mockMcpServer({ id: 'site_old_cli', workspaceId: 'ws_evidence', shortName: 'old-cli' });
		const putMock = vi.fn(async () => undefined);
		for (const version of ['0.1.0', '0.2.0', null, 'latest']) {
			const response = await worker.fetch(
				submitRequest('site_old_cli', 'mcp-test-token-valid-0002', version),
				{ VALIDATOR_MCP_SERVER_URL: MCP_URL, VALIDATOR_RESULT_ARTIFACTS: { put: putMock } } as any,
				createExecutionContext()
			);
			expect(response.status).toBe(426);
			const payload = (await response.json()) as { reason: string; minimumVersion: string; error: string };
			expect(payload.reason).toBe('cli_outdated');
			expect(payload.minimumVersion).toBe('0.3.0');
			expect(payload.error).toContain(`npm install -g ${WORKER_BASE}/cli/wf-template-validate.tgz`);
		}
		expect(calls).toHaveLength(0);
		expect(putMock).not.toHaveBeenCalled();
	});

	it('refuses a Template CLI record that is not tied to a complete, full run for this site', async () => {
		const accessToken = 'mcp-test-token-valid-0006';
		const site = { id: 'site_run_binding', workspaceId: 'ws_evidence', shortName: 'run-binding', customDomains: [] };
		const putMock = vi.fn(async () => undefined);
		const submit = async (jobId?: string) => {
			mockMcpServer(site);
			return worker.fetch(
				submitRequest('site_run_binding', accessToken, '0.3.0', jobId),
				{ VALIDATOR_MCP_SERVER_URL: MCP_URL, VALIDATOR_RESULT_ARTIFACTS: { put: putMock } } as any,
				createExecutionContext()
			);
		};
		const refused = [
			await submit(),
			await submit('00000000-0000-4000-8000-000000000000'),
			await submit(await completedRun('some-other-site.webflow.io')),
			await submit(await completedRun('run-binding.webflow.io', { checks: ['designer', 'assets'] })),
			await submit(await completedRun('run-binding.webflow.io', { checks: ['designer', 'assets', 'content'] })),
			await submit(await completedRun('run-binding.webflow.io', { options: { maxPages: 1 } })),
			await submit(await completedRun('run-binding.webflow.io', { siteUrl: 'https://run-binding.webflow.io/one-clean-page' })),
			await submit(await completedRun('run-binding.webflow.io', { options: { someFutureLimit: true } })),
			await submit(await completedRun('run-binding.webflow.io', { options: { skipContent: true } })),
			await submit(await completedRun('run-binding.webflow.io', { options: { contentChecks: { altText: false } } })),
			await submit(await completedRun('run-binding.webflow.io', { options: { pageScope: 'current' } })),
			await submit(await completedRun('run-binding.webflow.io', { canvasResult: undefined })),
			await submit(await completedRun('run-binding.webflow.io', { canvasResult: { available: false, reason: 'not read' } }))
		];
		for (const response of refused) {
			expect(response.status).toBe(409);
			expect(((await response.json()) as { reason: string }).reason).toBe('run_not_usable');
		}
		expect(putMock).not.toHaveBeenCalled();

		const accepted = await submit(await completedRun('run-binding.webflow.io'));
		expect(accepted.status).toBe(200);

		// A run with the CLI's `--preview-link` is a full run. The link must be for this site.
		const token = '0123456789abcdef0123456789abcdef';
		const withLink = await submit(await completedRun('run-binding.webflow.io', { options: { previewUrl: `https://preview.webflow.com/preview/run-binding?preview=${token}` } }));
		expect(withLink.status).toBe(200);
		const otherSite = await submit(await completedRun('run-binding.webflow.io', { options: { previewUrl: `https://preview.webflow.com/preview/some-clean-site?preview=${token}` } }));
		expect(otherSite.status).toBe(409);
		const payload = (await otherSite.json()) as { reason: string; error: string };
		expect(payload.reason).toBe('run_not_usable');
		expect(payload.error).toContain('for another site');
	});

	it('records a run only when it checked every published page that the worker reads from the site', async () => {
		const accessToken = 'mcp-test-token-valid-0007';
		const site = { id: 'site_page_cover', workspaceId: 'ws_evidence', shortName: 'page-cover', customDomains: [] };
		const pages = [
			{ id: 'p1', slug: '', publishedPath: '/' },
			{ id: 'p2', slug: 'about', publishedPath: '/about' },
			{ id: 'p3', slug: 'pricing', publishedPath: '/company/pricing' },
			{ id: 'p4', slug: 'blog', publishedPath: '/blog', collectionId: 'c1' },
			{ id: 'p5', slug: 'draft-page', publishedPath: '/draft-page', draft: true },
			{ id: 'p6', slug: 'old', publishedPath: '/old', archived: true },
			{ id: 'p7', slug: '401', publishedPath: '/401' },
			{ id: 'p8', slug: '404', publishedPath: '/404' }
		];
		const full = ['/about', '/company/pricing', '/401', '/404'];
		const putMock = vi.fn(async () => undefined);
		const submit = async (pageSlugs: string[], listed: typeof pages | 'error' = pages) => {
			const jobId = await completedRun('page-cover.webflow.io', { pageSlugs });
			mockMcpServer(site, { pages: listed });
			return worker.fetch(
				submitRequest('site_page_cover', accessToken, '0.3.0', jobId),
				{ VALIDATOR_MCP_SERVER_URL: MCP_URL, VALIDATOR_RESULT_ARTIFACTS: { put: putMock } } as any,
				createExecutionContext()
			);
		};
		// The password page never loads as a normal page, and a 404 page can answer with status 404.
		// Other pages load unless a case says otherwise.
		const working = vi.mocked(fetchHTML).getMockImplementation() as (...args: unknown[]) => ReturnType<typeof fetchHTML>;
		const failFor = (...paths: string[]) =>
			vi.mocked(fetchHTML).mockImplementation(async (url: string, ...rest: unknown[]) => {
				if (paths.some((path) => url.endsWith(path))) throw new Error('did not load');
				return working(url, ...rest);
			});
		failFor('/401', '/404');

		try {
			// A run on the home page only, or with one page left out, is not a full run.
			for (const response of [await submit([]), await submit(['/']), await submit(['/about', '/401', '/404'])]) {
				expect(response.status).toBe(409);
				const payload = (await response.json()) as { reason: string; error: string };
				expect(payload.reason).toBe('run_not_usable');
				expect(payload.error).toContain('did not check every published page');
			}
			// A path that points at another host does not count as the site's page, alone or next to the real list.
			for (const slugs of [
				['//clean.example/about', '/company/pricing', '/401', '/404'],
				[...full, '//clean.example/extra']
			]) {
				const response = await submit(slugs);
				expect(response.status).toBe(409);
				expect(((await response.json()) as { error: string }).error).toContain('not on this site');
			}
			// A path with a query is not the page itself.
			expect((await submit(['/about?clean=1', '/company/pricing', '/401', '/404'])).status).toBe(409);
			// When the worker cannot read the page list, it does not record.
			expect((await submit(full, 'error')).status).toBe(409);

			// A page that is named but does not load during the run was not checked.
			failFor('/401', '/404', '/company/pricing');
			const notLoaded = await submit(full);
			expect(notLoaded.status).toBe(409);
			expect(((await notLoaded.json()) as { error: string }).error).toContain('could not load every published page');
			expect(putMock).not.toHaveBeenCalled();

			// Drafts, archived pages, and CMS template pages are not required, and the 404 and password pages need not load.
			failFor('/401', '/404');
			const accepted = await submit(full);
			expect(accepted.status).toBe(200);
		} finally {
			vi.mocked(fetchHTML).mockImplementation(working as never);
		}

		// The stored record keeps the fix instructions of findings that hold them in `details`.
		const latest = (await (
			await worker.fetch(
				new Request(`${WORKER_BASE}/app-validator/submission/latest?siteId=site_page_cover`, { method: 'GET' }),
				{} as any,
				createExecutionContext()
			)
		).json()) as { failedCategoryDetails: Array<{ category: string; issues: Array<{ howToFix?: string }> }> };
		const styleSystem = latest.failedCategoryDetails.find((detail) => detail.category === 'Style System');
		expect(styleSystem?.issues.some((issue) => typeof issue.howToFix === 'string' && issue.howToFix.length > 0)).toBe(true);
	});

	it('rejects evidence when the token reads a different site and stores nothing', async () => {
		const accessToken = 'mcp-test-token-other-site-0002';
		mockMcpServer({ id: 'site_someone_else', workspaceId: 'ws_other', shortName: 'other-site', customDomains: [] });

		const response = await worker.fetch(
			submitRequest('site_oauth_mismatch', accessToken),
			{ VALIDATOR_MCP_SERVER_URL: MCP_URL } as any,
			createExecutionContext()
		);

		expect(response.status).toBe(403);
		const responseText = await response.text();
		expect(responseText).not.toContain(accessToken);
		const payload = JSON.parse(responseText);
		expect(payload.error).toBe('oauth_site_access evidence could not be verified');
		expect(payload.correlationId).toEqual(expect.any(String));

		const latest = await worker.fetch(
			new Request(`${WORKER_BASE}/app-validator/submission/latest?siteId=site_oauth_mismatch`, { method: 'GET' }),
			{} as any,
			createExecutionContext()
		);
		expect(latest.status).toBe(404);
		expect(((await latest.json()) as any).status).toBe('missing');
	});

	describe('access check on /app-validator/submission/latest', () => {
		const READ_KEY = 'read-key-current-000';
		const NEXT_KEY = 'read-key-next-0000000';
		const SITE_TOKEN = 'site-token-for-access-check-1';
		const envWith = (extra: Record<string, unknown> = {}) =>
			({ VALIDATOR_MCP_SERVER_URL: MCP_URL, VALIDATOR_READ_KEY: `${READ_KEY},${NEXT_KEY}`, ...extra }) as any;
		const site = { id: 'site_latest_access', workspaceId: 'ws_access', shortName: 'latest-access', customDomains: [] };

		async function seedSite() {
			const jobId = await completedRun('latest-access.webflow.io');
			mockMcpServer(site);
			const submit = await worker.fetch(submitRequest('site_latest_access', SITE_TOKEN, '0.3.0', jobId), envWith(), createExecutionContext());
			expect(submit.status).toBe(200);
		}
		const latest = (query: string, env: any, headers: Record<string, string> = {}) =>
			worker.fetch(new Request(`${WORKER_BASE}/app-validator/submission/latest?${query}`, { method: 'GET', headers }), env, createExecutionContext());
		const BY_SITE = 'siteId=site_latest_access';

		it('policy unset or off: every caller is answered, nothing is logged', async () => {
			await seedSite();
			const log = vi.spyOn(console, 'log').mockImplementation(() => {});
			for (const env of [envWith(), envWith({ VALIDATOR_LATEST_ACCESS_POLICY: 'off' }), envWith({ VALIDATOR_LATEST_ACCESS_POLICY: 'typo' })]) {
				expect((await latest(BY_SITE, env)).status).toBe(200);
			}
			expect(log.mock.calls.some(([line]) => String(line).includes('latest.access'))).toBe(false);
			log.mockRestore();
		});

		it('shadow: answers a call with no credential and logs the caller without any secret', async () => {
			await seedSite();
			const log = vi.spyOn(console, 'log').mockImplementation(() => {});
			const env = envWith({ VALIDATOR_LATEST_ACCESS_POLICY: 'shadow' });
			expect((await latest(BY_SITE, env, { 'User-Agent': 'form-server' })).status).toBe(200);
			expect((await latest(BY_SITE, env, { 'X-Validator-Read-Key': READ_KEY })).status).toBe(200);
			expect((await latest(BY_SITE, env, { 'X-Validator-Read-Key': 'wrong-key-value' })).status).toBe(200);
			const lines = log.mock.calls.map(([line]) => String(line)).filter((line) => line.includes('latest.access_unauthenticated'));
			// The call with no key and the call with a wrong key are logged. The call with the right key is not.
			expect(lines).toHaveLength(2);
			expect(lines[0]).toContain('"lookup":"siteId"');
			expect(lines[0]).toContain('form-server');
			for (const line of lines) {
				expect(line).not.toContain(READ_KEY);
				expect(line).not.toContain('wrong-key-value');
			}
			log.mockRestore();
		});

		it('enforce: 401 without a credential or with a wrong key, 200 with a configured key (either during rotation)', async () => {
			await seedSite();
			const env = envWith({ VALIDATOR_LATEST_ACCESS_POLICY: 'enforce' });
			const none = await latest(BY_SITE, env);
			expect(none.status).toBe(401);
			expect(JSON.stringify(await none.json())).not.toContain('site_latest_access');
			expect((await latest(BY_SITE, env, { 'X-Validator-Read-Key': 'wrong-key-value' })).status).toBe(401);
			expect((await latest(BY_SITE, env, { 'X-Validator-Read-Key': READ_KEY })).status).toBe(200);
			expect((await latest(BY_SITE, env, { 'X-Validator-Read-Key': NEXT_KEY })).status).toBe(200);
			// No key configured: a key header opens nothing.
			expect((await latest(BY_SITE, envWith({ VALIDATOR_LATEST_ACCESS_POLICY: 'enforce', VALIDATOR_READ_KEY: undefined }), { 'X-Validator-Read-Key': READ_KEY })).status).toBe(401);
		});

		it('shadow: a lookup with no stored mapping is logged too, and still answers 404', async () => {
			const log = vi.spyOn(console, 'log').mockImplementation(() => {});
			const env = envWith({ VALIDATOR_LATEST_ACCESS_POLICY: 'shadow' });
			const unknown = `publishedUrl=${encodeURIComponent('https://never-seen-host.webflow.io/')}`;
			expect((await latest(unknown, env)).status).toBe(404);
			expect((await latest(unknown, env, { 'X-Validator-Read-Key': READ_KEY })).status).toBe(404);
			const lines = log.mock.calls.map(([line]) => String(line)).filter((line) => line.includes('latest.access_unauthenticated'));
			expect(lines).toHaveLength(1);
			expect(lines[0]).toContain('"lookup":"publishedUrl"');
			log.mockRestore();
		});

		it('enforce: the key covers every lookup the form uses, and a missing mapping gives a caller with no key no answer', async () => {
			await seedSite();
			const env = envWith({ VALIDATOR_LATEST_ACCESS_POLICY: 'enforce' });
			const keyed = { 'X-Validator-Read-Key': READ_KEY };
			const byUrl = `publishedUrl=${encodeURIComponent('https://latest-access.webflow.io/')}`;
			expect((await latest(byUrl, env, keyed)).status).toBe(200);
			expect((await latest(byUrl, env)).status).toBe(401);
			const unknown = `publishedUrl=${encodeURIComponent('https://never-seen-host.webflow.io/')}`;
			expect((await latest(unknown, env)).status).toBe(401);
			expect((await latest(unknown, env, keyed)).status).toBe(404);
			expect((await latest('', env, keyed)).status).toBe(400);
		});

		it('enforce: the Template CLI is answered with the site access token for that site, and refused with a token for another site', async () => {
			await seedSite();
			const env = envWith({ VALIDATOR_LATEST_ACCESS_POLICY: 'enforce' });
			const calls = mockMcpServer(site, { pages: [{ slug: 'about', title: 'About' }] });
			const ok = await latest(BY_SITE, env, { 'X-Site-Access-Token': SITE_TOKEN });
			expect(ok.status).toBe(200);
			// Access only: the site is read, the page list is not.
			expect(calls.some((call) => call.body?.params?.name === 'data_sites_read_tool')).toBe(true);
			expect(calls.some((call) => call.body?.params?.name === 'data_pages_read_tool')).toBe(false);
			expect(await ok.text()).not.toContain(SITE_TOKEN);
			mockMcpServer({ id: 'site_someone_else', workspaceId: 'ws_other', shortName: 'other-site', customDomains: [] });
			const other = await latest(BY_SITE, env, { 'X-Site-Access-Token': SITE_TOKEN });
			expect(other.status).toBe(403);
			expect(await other.text()).not.toContain(SITE_TOKEN);
			// A token with no site to check it against gets no lookup answer.
			const unknown = `publishedUrl=${encodeURIComponent('https://never-seen-host.webflow.io/')}`;
			expect((await latest(unknown, env, { 'X-Site-Access-Token': SITE_TOKEN })).status).toBe(401);
		});

		it('shadow logs a call with a site token that does not fit, and still answers it', async () => {
			await seedSite();
			const log = vi.spyOn(console, 'log').mockImplementation(() => {});
			mockMcpServer({ id: 'site_someone_else', workspaceId: 'ws_other', shortName: 'other-site', customDomains: [] });
			const response = await latest(BY_SITE, envWith({ VALIDATOR_LATEST_ACCESS_POLICY: 'shadow' }), { 'X-Site-Access-Token': SITE_TOKEN });
			expect(response.status).toBe(200);
			const lines = log.mock.calls.map(([line]) => String(line)).filter((line) => line.includes('latest.access_unauthenticated'));
			expect(lines).toHaveLength(1);
			expect(lines[0]).toContain('"hasSiteToken":true');
			expect(lines[0]).not.toContain(SITE_TOKEN);
			log.mockRestore();
		});
	});

	it('returns the latest result with evidence when looked up by published URL', async () => {
		const accessToken = 'mcp-test-token-lookup-0003';
		const jobId = await completedRun('oauth-lookup.webflow.io');
		mockMcpServer({
			id: 'site_oauth_lookup',
			workspaceId: 'ws_lookup',
			shortName: 'oauth-lookup',
			customDomains: [{ url: 'lookup.example' }]
		});
		const submit = await worker.fetch(
			submitRequest('site_oauth_lookup', accessToken, '0.3.0', jobId),
			{ VALIDATOR_MCP_SERVER_URL: MCP_URL } as any,
			createExecutionContext()
		);
		expect(submit.status).toBe(200);

		for (const publishedUrl of ['https://OAuth-Lookup.webflow.io/about?x=1', 'https://lookup.example/']) {
			const response = await worker.fetch(
				new Request(
					`${WORKER_BASE}/app-validator/submission/latest?publishedUrl=${encodeURIComponent(publishedUrl)}`,
					{ method: 'GET', headers: { Origin: 'https://webflow.com' } }
				),
				{} as any,
				createExecutionContext()
			);
			expect(response.status).toBe(200);
			const responseText = await response.text();
			expect(responseText).not.toContain(accessToken);
			const payload = JSON.parse(responseText);
			expect(payload.status).toBe('available');
			expect(payload.siteId).toBe('site_oauth_lookup');
			// The request claimed a 100% pass and 4 pages. The record holds the worker's own result for the run.
			expect(payload.passed).toBe(false);
			expect(payload.scope).toEqual({
				selectedChecks: ['designer', 'assets', 'content', 'accessibility'],
				pageScope: 'all',
				publishedChecks: 'full',
				pageSlugsCount: 0
			});
			expect(payload.evidence).toEqual(
				expect.objectContaining({
					type: 'oauth_site_access',
					verified: true,
					workspaceId: 'ws_lookup',
					rawAccessTokenStored: false,
					publishedHosts: ['oauth-lookup.webflow.io', 'lookup.example']
				})
			);
		}
	});

	describe('reply gate route', () => {
		const TOKEN = 'reply-gate-test-secret';
		const gateEnv = (extra: Record<string, unknown> = {}) => ({ REPLY_GATE_TOKEN: TOKEN, ...extra }) as any;
		const gateRequest = (query: string, token: string | null = TOKEN) =>
			new Request(`${WORKER_BASE}/app-validator/reply-gate?${query}`, {
				method: 'GET',
				headers: token ? { 'X-Reply-Gate-Token': token } : {}
			});
		const call = async (query: string, env: any, token: string | null = TOKEN) => {
			const response = await worker.fetch(gateRequest(query, token), env, createExecutionContext());
			return { response, body: (await response.json()) as any };
		};
		async function seed(host: string, siteId: string) {
			const jobId = await completedRun(host);
			mockMcpServer({ id: siteId, workspaceId: `ws_${siteId}`, shortName: host.split('.')[0], customDomains: [] });
			const submit = await worker.fetch(submitRequest(siteId, `mcp-token-${siteId}-0001`, '0.3.0', jobId), { VALIDATOR_MCP_SERVER_URL: MCP_URL } as any, createExecutionContext());
			expect(submit.status).toBe(200);
		}
		const page = (lastPublished?: string) =>
			new Response(`${lastPublished ? `<!-- Last Published: ${lastPublished} -->` : ''}<html><head></head><body></body></html>`, { headers: { 'content-type': 'text/html' } });
		/** The gate reads the published page with a plain fetch that bypasses the edge cache. */
		const stubPage = (handler: () => Response | Promise<Response>) => {
			const fetchMock = vi.fn(async () => handler());
			vi.stubGlobal('fetch', fetchMock);
			return fetchMock;
		};

		it('answers 401 without the token and with a wrong token, and 503 when no secret is set', async () => {
			const url = 'publishedUrl=https%3A%2F%2Fgate-auth.webflow.io';
			expect((await call(url, gateEnv(), null)).response.status).toBe(401);
			expect((await call(url, gateEnv(), 'wrong')).response.status).toBe(401);
			expect((await call(url, {}, TOKEN)).response.status).toBe(503);
			expect((await call('', gateEnv())).response.status).toBe(400);
		});

		it('answers no_result for a site with no stored run, and holds only under enforce', async () => {
			const url = 'publishedUrl=https%3A%2F%2Fgate-never-seen.webflow.io';
			const off = await call(url, gateEnv());
			expect(off.body).toEqual(expect.objectContaining({ status: 'no_result', policy: 'off', decision: 'allow' }));
			const shadow = await call(url, gateEnv({ REPLY_GATE_POLICY: 'shadow' }));
			expect(shadow.body).toEqual(expect.objectContaining({ status: 'no_result', policy: 'shadow', decision: 'allow' }));
			const enforce = await call(url, gateEnv({ REPLY_GATE_POLICY: 'enforce' }));
			expect(enforce.body).toEqual(expect.objectContaining({ status: 'no_result', policy: 'enforce', decision: 'hold' }));
		});

		it('answers site_mismatch when the run belongs to another site', async () => {
			await seed('gate-mismatch.webflow.io', 'site_gate_mismatch');
			const { body } = await call('publishedUrl=https%3A%2F%2Fgate-mismatch.webflow.io&expectedSiteId=site_other', gateEnv({ REPLY_GATE_POLICY: 'enforce' }));
			expect(body).toEqual(expect.objectContaining({ status: 'site_mismatch', decision: 'hold', siteId: 'site_gate_mismatch' }));
		});

		it('judges the stored run: pass for an untagged version with none, fail with all', async () => {
			await seed('gate-judge.webflow.io', 'site_gate_judge');
			stubPage(() => page());
			const query = 'publishedUrl=https%3A%2F%2Fgate-judge.webflow.io&expectedSiteId=site_gate_judge';
			const none = await call(query, gateEnv({ REPLY_GATE_POLICY: 'enforce', REPLY_GATE_UNTAGGED: 'none' }));
			expect(none.body).toEqual(expect.objectContaining({ status: 'pass', decision: 'allow', siteId: 'site_gate_judge', tagged: false }));
			expect(none.body.run).toEqual(expect.objectContaining({ submittedAt: expect.any(String) }));
			const all = await call(query, gateEnv({ REPLY_GATE_POLICY: 'enforce', REPLY_GATE_UNTAGGED: 'all' }));
			const taggedAnswer = await call(`${query}&categories=links,not-a-category`, gateEnv({ REPLY_GATE_POLICY: 'enforce' }));
			expect(taggedAnswer.body.tagged).toBe(true);
			const unknownOnly = await call(`${query}&categories=not-a-category`, gateEnv({ REPLY_GATE_POLICY: 'enforce' }));
			expect(unknownOnly.body.tagged).toBe(false);
			expect(all.body.status).toBe('fail');
			expect(all.body.decision).toBe('hold');
			const off = await call(query, gateEnv({ REPLY_GATE_UNTAGGED: 'all' }));
			expect(off.body.status).toBe('fail');
			expect(off.body.decision).toBe('allow');
		});

		it('is stale when the page shows a publish after the run, and unavailable when the page cannot be read', async () => {
			await seed('gate-stale.webflow.io', 'site_gate_stale');
			const query = 'publishedUrl=https%3A%2F%2Fgate-stale.webflow.io';
			const env = gateEnv({ REPLY_GATE_POLICY: 'enforce', REPLY_GATE_UNTAGGED: 'none' });
			const fetchMock = stubPage(() => page('Fri Dec 31 2100 10:00:00 GMT+0000 (Coordinated Universal Time)'));
			expect((await call(query, env)).body).toEqual(expect.objectContaining({ status: 'stale', decision: 'hold', lastPublishedAt: '2100-12-31T10:00:00.000Z' }));
			// The page read is made without the edge cache.
			const [, init] = fetchMock.mock.calls[0] as unknown as [string, any];
			expect(init.cf).toEqual({ cacheTtl: 0, cacheEverything: false });
			expect(init.headers['Cache-Control']).toBe('no-cache');
			stubPage(() => new Response('error', { status: 500 }));
			expect((await call(query, env)).body).toEqual(expect.objectContaining({ status: 'unavailable', decision: 'hold' }));
			vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network')));
			expect((await call(query, env)).body).toEqual(expect.objectContaining({ status: 'unavailable', decision: 'hold' }));
		});

		it('is stale with reason ruleset_below_minimum when REPLY_GATE_MIN_RULESET_VERSION is above the run version', async () => {
			await seed('gate-ruleset.webflow.io', 'site_gate_ruleset');
			stubPage(() => page());
			const query = 'publishedUrl=https%3A%2F%2Fgate-ruleset.webflow.io';
			const base = { REPLY_GATE_POLICY: 'enforce', REPLY_GATE_UNTAGGED: 'none' };
			const unset = await call(query, gateEnv(base));
			expect(unset.body).toEqual(expect.objectContaining({ status: 'pass', reason: null }));
			const runVersion = unset.body.run.workerVersion as string;
			const equal = await call(query, gateEnv({ ...base, REPLY_GATE_MIN_RULESET_VERSION: runVersion }));
			expect(equal.body.status).toBe('pass');
			const above = await call(query, gateEnv({ ...base, REPLY_GATE_MIN_RULESET_VERSION: '99.0.0' }));
			expect(above.body).toEqual(expect.objectContaining({ status: 'stale', reason: 'ruleset_below_minimum', decision: 'hold' }));
		});

		it('writes a usage-log entry under shadow only', async () => {
			await seed('gate-shadow.webflow.io', 'site_gate_shadow');
			stubPage(() => page());
			const query = 'publishedUrl=https%3A%2F%2Fgate-shadow.webflow.io';
			const usage = async () => {
				const response = await worker.fetch(
					new Request(`${WORKER_BASE}/app-validator/bridge/usage?siteId=site_gate_shadow`, { headers: { Authorization: 'Bearer usage-admin' } }),
					{ VALIDATOR_BRIDGE_USAGE_ADMIN_TOKEN: 'usage-admin' } as any,
					createExecutionContext()
				);
				return ((await response.json()) as any).items?.[0]?.eventCounts?.replyGateShadow ?? 0;
			};
			await call(query, gateEnv({ REPLY_GATE_POLICY: 'off' }));
			expect(await usage()).toBe(0);
			await call(query, gateEnv({ REPLY_GATE_POLICY: 'shadow', REPLY_GATE_UNTAGGED: 'none' }));
			expect(await usage()).toBe(1);
		});
	});

	it('retires published-host mappings that the latest verification no longer returns', async () => {
		const accessToken = 'mcp-test-token-retire-0004';
		const jobId = await completedRun('oauth-retire.webflow.io');
		mockMcpServer({
			id: 'site_oauth_retire',
			workspaceId: 'ws_retire',
			shortName: 'oauth-retire',
			customDomains: [{ url: 'old-domain.example' }]
		});
		const first = await worker.fetch(
			submitRequest('site_oauth_retire', accessToken, '0.3.0', jobId),
			{ VALIDATOR_MCP_SERVER_URL: MCP_URL } as any,
			createExecutionContext()
		);
		expect(first.status).toBe(200);

		// The site drops its custom domain; the next verification returns only the webflow.io host.
		mockMcpServer({ id: 'site_oauth_retire', workspaceId: 'ws_retire', shortName: 'oauth-retire', customDomains: [] });
		const second = await worker.fetch(
			submitRequest('site_oauth_retire', accessToken, '0.3.0', jobId),
			{ VALIDATOR_MCP_SERVER_URL: MCP_URL } as any,
			createExecutionContext()
		);
		expect(second.status).toBe(200);

		const retired = await worker.fetch(
			new Request(
				`${WORKER_BASE}/app-validator/submission/latest?publishedUrl=${encodeURIComponent('https://old-domain.example/')}`,
				{ method: 'GET' }
			),
			{} as any,
			createExecutionContext()
		);
		expect(retired.status).toBe(404);
		expect(((await retired.json()) as any).status).toBe('missing');

		const kept = await worker.fetch(
			new Request(
				`${WORKER_BASE}/app-validator/submission/latest?publishedUrl=${encodeURIComponent('https://oauth-retire.webflow.io/')}`,
				{ method: 'GET' }
			),
			{} as any,
			createExecutionContext()
		);
		expect(kept.status).toBe(200);
		expect(((await kept.json()) as any).siteId).toBe('site_oauth_retire');
	});

	it('uses the protocol version the MCP server returns from initialize', async () => {
		const accessToken = 'mcp-test-token-protocol-0005';
		const jobId = await completedRun('oauth-protocol.webflow.io');
		const calls = mockMcpServer(
			{ id: 'site_oauth_protocol', workspaceId: 'ws_protocol', shortName: 'oauth-protocol', customDomains: [] },
			{ protocolVersion: '2025-03-26' }
		);
		const response = await worker.fetch(
			submitRequest('site_oauth_protocol', accessToken, '0.3.0', jobId),
			{ VALIDATOR_MCP_SERVER_URL: MCP_URL } as any,
			createExecutionContext()
		);
		expect(response.status).toBe(200);

		const [initialize, ...afterInitialize] = calls;
		expect(initialize.body.method).toBe('initialize');
		expect(afterInitialize.length).toBeGreaterThanOrEqual(2);
		for (const call of afterInitialize) {
			expect(call.headers.get('MCP-Protocol-Version')).toBe('2025-03-26');
		}
	});

	it('returns missing for an unknown published URL', async () => {
		const response = await worker.fetch(
			new Request(
				`${WORKER_BASE}/app-validator/submission/latest?publishedUrl=${encodeURIComponent('https://never-verified.webflow.io')}`,
				{ method: 'GET' }
			),
			{} as any,
			createExecutionContext()
		);

		expect(response.status).toBe(404);
		const payload = (await response.json()) as any;
		expect(payload.status).toBe('missing');
		expect(payload.accepted).toBe(false);
		expect(payload.passed).toBe(false);
	});

	it('rejects malformed evidence with 400', async () => {
		const response = await worker.fetch(
			new Request(`${WORKER_BASE}/app-validator/submit`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					siteId: 'site_bad_evidence',
					evidence: { type: 'something_else', accessToken: 'x' },
					validationResults: { summary: {}, categories: [] }
				})
			}),
			{} as any,
			createExecutionContext()
		);
		expect(response.status).toBe(400);
	});
});

describe('validation start: Template CLI version and rate limit', () => {
	const START_URL = 'https://validation-worker.createsomething.workers.dev/app-validator/review/start';
	// No designerData: a request that passes the checks stops at 400 and starts no job.
	const start = (headers: Record<string, string>) =>
		new Request(START_URL, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', ...headers },
			body: JSON.stringify({ siteUrl: 'https://example.webflow.io' })
		});

	it('tells an old Template CLI to update, and lets a current one and the Validator app through', async () => {
		for (const version of ['0.1.0', '0.2.0']) {
			const old = await worker.fetch(start({ 'X-Template-Cli-Version': version }), {} as any, createExecutionContext());
			expect(old.status).toBe(426);
			expect(((await old.json()) as { reason: string }).reason).toBe('cli_outdated');
		}

		const current = await worker.fetch(start({ 'X-Template-Cli-Version': '0.3.0' }), {} as any, createExecutionContext());
		expect(current.status).toBe(400);
		const app = await worker.fetch(start({}), {} as any, createExecutionContext());
		expect(app.status).toBe(400);
	});

	it('does not limit starts when the counter store is missing, so a storage problem never blocks a run', async () => {
		for (let i = 0; i < 12; i += 1) {
			const response = await worker.fetch(start({ 'CF-Connecting-IP': '203.0.113.7' }), {} as any, createExecutionContext());
			expect(response.status).toBe(400);
		}
	});
});

describe('requests through the Marketplace Validator Gateway', () => {
	const WORKER_BASE = 'https://validation-worker.createsomething.workers.dev';
	const GATEWAY_BASE = 'https://webflow-asset-dashboard.webflow.io/tools/validator';
	const KEY = 'gateway-test-key-0001';
	// The one address that Cloudflare sets on each request from another Worker.
	const GATEWAY_ADDRESS = '2a06:98c0:3600::103';
	const CREATOR_A = '203.0.113.50';
	const CREATOR_B = '2001:db8::b';
	const gatewayEnv = { VALIDATOR_GATEWAY_KEY: KEY, VALIDATOR_GATEWAY_PUBLIC_BASE: `${GATEWAY_BASE}/` };

	/** A counter store stand-in: one counter for each name, limit of 10 starts, and a record of the names. */
	function startCounters() {
		const counts = new Map<string, number>();
		const REVIEW_JOBS_DO = {
			idFromName: (name: string) => name,
			get: (name: string) => ({
				fetch: async () => {
					counts.set(name, (counts.get(name) ?? 0) + 1);
					return new Response(JSON.stringify({ limited: (counts.get(name) ?? 0) > 10 }), {
						headers: { 'Content-Type': 'application/json' }
					});
				}
			})
		};
		return { counts, REVIEW_JOBS_DO };
	}
	const counterName = async (address: string) => `start-limit:${await sha256ForTest(address)}`;

	// No designerData: a request that passes the checks stops at 400 and starts no job.
	const start = (headers: Record<string, string>) =>
		new Request(`${WORKER_BASE}/app-validator/review/start`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': GATEWAY_ADDRESS, ...headers },
			body: JSON.stringify({ siteUrl: 'https://example.webflow.io' })
		});
	const fromGateway = (creatorAddress: string, key = KEY) => ({
		'X-Validator-Gateway-Key': key,
		'X-Validator-Gateway-Client-Address': creatorAddress
	});

	it('counts starts for each creator address, not for the address of the gateway', async () => {
		const { counts, REVIEW_JOBS_DO } = startCounters();
		const env = { ...gatewayEnv, REVIEW_JOBS_DO } as any;
		for (let i = 0; i < 10; i += 1) {
			expect((await worker.fetch(start(fromGateway(CREATOR_A)), env, createExecutionContext())).status).toBe(400);
		}
		const eleventh = await worker.fetch(start(fromGateway(CREATOR_A)), env, createExecutionContext());
		expect(eleventh.status).toBe(429);
		expect(((await eleventh.json()) as { reason: string }).reason).toBe('rate_limited');

		// A second creator behind the same gateway is not limited by the first one.
		expect((await worker.fetch(start(fromGateway(CREATOR_B)), env, createExecutionContext())).status).toBe(400);
		expect(Object.fromEntries(counts)).toEqual({
			[await counterName(CREATOR_A)]: 11,
			[await counterName(CREATOR_B)]: 1
		});
	});

	it('ignores the gateway headers with a wrong key, and with no key set on the worker', async () => {
		const wrongKey = startCounters();
		await worker.fetch(start(fromGateway(CREATOR_A, 'not-the-key')), { ...gatewayEnv, REVIEW_JOBS_DO: wrongKey.REVIEW_JOBS_DO } as any, createExecutionContext());
		expect([...wrongKey.counts.keys()]).toEqual([await counterName(GATEWAY_ADDRESS)]);

		const noSecret = startCounters();
		await worker.fetch(start(fromGateway(CREATOR_A)), { REVIEW_JOBS_DO: noSecret.REVIEW_JOBS_DO } as any, createExecutionContext());
		expect([...noSecret.counts.keys()]).toEqual([await counterName(GATEWAY_ADDRESS)]);
	});

	it('uses the request address when the gateway sends no usable creator address', async () => {
		const { counts, REVIEW_JOBS_DO } = startCounters();
		const env = { ...gatewayEnv, REVIEW_JOBS_DO } as any;
		await worker.fetch(start(fromGateway('203.0.113.50, 198.51.100.1')), env, createExecutionContext());
		await worker.fetch(start({ 'X-Validator-Gateway-Key': KEY }), env, createExecutionContext());
		expect(Object.fromEntries(counts)).toEqual({ [await counterName(GATEWAY_ADDRESS)]: 2 });
	});

	it('names the gateway address in the update message for an old Template CLI', async () => {
		const old = { 'X-Template-Cli-Version': '0.1.0' };
		const viaGateway = await worker.fetch(start({ ...old, ...fromGateway(CREATOR_A) }), gatewayEnv as any, createExecutionContext());
		expect(viaGateway.status).toBe(426);
		expect(((await viaGateway.json()) as { error: string }).error).toContain(`npm install -g ${GATEWAY_BASE}/cli/wf-template-validate.tgz`);

		const direct = await worker.fetch(start(old), gatewayEnv as any, createExecutionContext());
		expect(((await direct.json()) as { error: string }).error).toContain(`npm install -g ${WORKER_BASE}/cli/wf-template-validate.tgz`);
	});

	it('gives run links on the gateway address to a gateway request, and on the worker address to a direct request', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('<html><head><title>Home</title></head><body><h1>Home</h1></body></html>', { headers: { 'content-type': 'text/html' } }))
		);
		const startedRun = async (headers: Record<string, string>) => {
			const ctx = createExecutionContext();
			const response = await worker.fetch(
				new Request(`${WORKER_BASE}/app-validator/review/start`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': GATEWAY_ADDRESS, ...headers },
					body: JSON.stringify({
						siteUrl: 'https://gateway-links.webflow.io',
						pageSlugs: [],
						designerData: { variables: { collections: [] }, styles: [], components: [], pages: [], assets: [] },
						checks: ['designer']
					})
				}),
				gatewayEnv as any,
				ctx
			);
			expect(response.status).toBe(202);
			const body = (await response.json()) as { jobId: string; statusUrl: string; eventsUrl: string };
			// Let the run end, so no work stays open after the test.
			await Promise.all((ctx.waitUntil as unknown as { mock: { calls: [Promise<unknown>][] } }).mock.calls.map(([work]) => work));
			return body;
		};

		const viaGateway = await startedRun(fromGateway(CREATOR_A));
		expect(viaGateway.statusUrl).toBe(`${GATEWAY_BASE}/app-validator/review/${viaGateway.jobId}/status`);
		expect(viaGateway.eventsUrl).toBe(`${GATEWAY_BASE}/app-validator/review/${viaGateway.jobId}/events`);

		const direct = await startedRun({});
		expect(direct.statusUrl).toBe(`${WORKER_BASE}/app-validator/review/${direct.jobId}/status`);
		expect(direct.eventsUrl).toBe(`${WORKER_BASE}/app-validator/review/${direct.jobId}/events`);
	});

	it('keeps the bridge script on the worker address for a gateway request', async () => {
		const response = await worker.fetch(
			new Request(`${WORKER_BASE}/app-validator/snippet/install`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Origin: 'https://designer.webflow-ext.com', ...fromGateway(CREATOR_A) },
				body: JSON.stringify({ siteId: 'site_gateway_bridge', siteName: 'Gateway Bridge', installTarget: 'head', mode: 'manual-fallback' })
			}),
			gatewayEnv as any,
			createExecutionContext()
		);
		expect(response.status).toBe(200);
		const { snippet } = (await response.json()) as { snippet: string };
		expect(snippet).toContain(`<script src="${WORKER_BASE}/app-validator/snippet/review.js"></script>`);
		expect(snippet).not.toContain('webflow-asset-dashboard.webflow.io');
	});
});

describe('stored runs route (read-only)', () => {
	const BASE = 'https://validation-worker.createsomething.workers.dev/app-validator/submission/runs';
	const TOKEN = 'test-admin-token';

	/** An R2 stand-in that counts every call, so a test can show the route only lists and gets. */
	function bucketWith(objects: Record<string, string>) {
		const calls = { put: 0, delete: 0, list: 0, get: 0 };
		const bucket = {
			put: async (key: string, value: string) => { calls.put += 1; objects[key] = value; },
			delete: async () => { calls.delete += 1; },
			list: async ({ prefix }: { prefix: string }) => {
				calls.list += 1;
				return { objects: Object.keys(objects).filter((key) => key.startsWith(prefix)).sort().map((key) => ({ key })), truncated: false };
			},
			get: async (key: string) => {
				calls.get += 1;
				return key in objects ? { text: async () => objects[key] } : null;
			}
		};
		return { bucket, calls };
	}

	function artifact(siteId: string, submittedAt: string, hash: string, results: unknown, workerVersion?: string) {
		return {
			key: `validator-app-results/site=${siteId}/${submittedAt.replace(/[^0-9A-Za-z-]+/g, '-')}_${hash}.json`,
			body: JSON.stringify({ schema_version: 'validator_app_results_submission.v0.2', site_id: siteId, submitted_at: submittedAt, correlation_id: `c-${hash}`, payload_hash: hash, ...(workerVersion ? { worker_version: workerVersion } : {}), validation_results: results })
		};
	}

	const failing = {
		summary: { totalErrors: 1, passedCategories: 1, failedCategories: 1 },
		categories: [
			{ category: 'Assets', passed: false, issues: [{ id: 'assets.alt', severity: 'error', message: 'Image has no alt text', howToFix: 'Add alt text.' }] },
			{ category: 'Content', passed: true, issues: [{ id: 'content.long', severity: 'warning', message: 'Long title' }] }
		]
	};
	const passing = { summary: { totalErrors: 0, passedCategories: 2, failedCategories: 0 }, categories: [{ category: 'Assets', passed: true, issues: [] }, { category: 'Content', passed: true, issues: [] }] };

	const get = (query: string, env: unknown, token: string | null = TOKEN) =>
		worker.fetch(new Request(`${BASE}?${query}`, { method: 'GET', headers: token ? { Authorization: `Bearer ${token}` } : {} }), env as any, createExecutionContext());

	it('refuses without the admin token, and answers 503 when none is configured', async () => {
		const { bucket } = bucketWith({});
		expect((await get('siteId=s1', { VALIDATOR_RESULT_ARTIFACTS: bucket })).status).toBe(503);
		expect((await get('siteId=s1', { VALIDATOR_RESULT_ARTIFACTS: bucket, VALIDATOR_ADMIN_TOKEN: TOKEN }, null)).status).toBe(401);
		expect((await get('siteId=s1', { VALIDATOR_RESULT_ARTIFACTS: bucket, VALIDATOR_ADMIN_TOKEN: TOKEN }, 'wrong')).status).toBe(403);
	});

	it('checks VALIDATOR_ADMIN_TOKEN only: a different bridge usage secret neither shadows it nor opens the route', async () => {
		const { bucket } = bucketWith({});
		const env = { VALIDATOR_RESULT_ARTIFACTS: bucket, VALIDATOR_ADMIN_TOKEN: TOKEN, VALIDATOR_BRIDGE_USAGE_ADMIN_TOKEN: 'other-usage-token' };
		expect((await get('siteId=s_empty', env, TOKEN)).status).toBe(404);
		expect((await get('siteId=s_empty', env, 'other-usage-token')).status).toBe(403);
		expect((await get('siteId=s_empty', { VALIDATOR_RESULT_ARTIFACTS: bucket, VALIDATOR_BRIDGE_USAGE_ADMIN_TOKEN: 'other-usage-token' }, 'other-usage-token')).status).toBe(503);
	});

	it('lists runs newest first, filters by time, returns one run by id, and only reads', async () => {
		const first = artifact('site_runs', '2026-06-01T09:00:00.000Z', 'hash1', failing);
		const second = artifact('site_runs', '2026-06-02T10:00:00.000Z', 'hash2', passing);
		const other = artifact('site_other', '2026-06-02T10:00:00.000Z', 'hash9', passing);
		const { bucket, calls } = bucketWith({ [first.key]: first.body, [second.key]: second.body, [other.key]: other.body });
		const env = { VALIDATOR_RESULT_ARTIFACTS: bucket, VALIDATOR_ADMIN_TOKEN: TOKEN };

		const all = (await (await get('siteId=site_runs', env)).json()) as any;
		expect(all.runs.map((r: any) => r.runId)).toEqual(['2026-06-02T10-00-00-000Z_hash2', '2026-06-01T09-00-00-000Z_hash1']);
		expect(all.runs[0]).toMatchObject({ submittedAt: '2026-06-02T10:00:00.000Z', passed: true, score: 100, totalErrors: 0, workerVersion: null });
		expect(all.runs[1]).toMatchObject({ passed: false, score: 50, totalErrors: 1 });
		expect(all.run.runId).toBe('2026-06-02T10-00-00-000Z_hash2');
		expect(all.storedRunCount).toBe(2);

		const before = (await (await get('siteId=site_runs&atOrBefore=2026-06-01T12:00:00Z', env)).json()) as any;
		expect(before.runs).toHaveLength(1);
		expect(before.run.runId).toBe('2026-06-01T09-00-00-000Z_hash1');
		expect(before.run.failedCategoryDetails[0].category).toBe('Assets');
		expect(before.run.warningCategoryDetails[0].category).toBe('Content');
		expect(before.run.issues.map((i: any) => i.id)).toEqual(['assets.alt', 'content.long']);
		expect(before.run.issues[0]).toMatchObject({ category: 'Assets', severity: 'error', howToFix: 'Add alt text.' });

		const one = (await (await get('siteId=site_runs&runId=2026-06-01T09-00-00-000Z_hash1', env)).json()) as any;
		expect(one.run.runId).toBe('2026-06-01T09-00-00-000Z_hash1');
		expect(one.runs).toBeUndefined();
		expect((await get('siteId=site_runs&runId=nope_nope', env)).status).toBe(404);

		expect(calls.put).toBe(0);
		expect(calls.delete).toBe(0);
		expect(calls.list).toBeGreaterThan(0);
	});

	it('returns the stored workerVersion for every run that has it, and null for a run stored before it was recorded', async () => {
		const old = artifact('site_ver', '2026-06-01T09:00:00.000Z', 'hash1', passing);
		const mid = artifact('site_ver', '2026-06-02T10:00:00.000Z', 'hash2', passing, '2.34.0');
		const last = artifact('site_ver', '2026-06-03T10:00:00.000Z', 'hash3', passing, '2.35.0');
		const { bucket } = bucketWith({ [old.key]: old.body, [mid.key]: mid.body, [last.key]: last.body });
		const env = { VALIDATOR_RESULT_ARTIFACTS: bucket, VALIDATOR_ADMIN_TOKEN: TOKEN };
		const all = (await (await get('siteId=site_ver', env)).json()) as any;
		expect(all.runs.map((r: any) => r.workerVersion)).toEqual(['2.35.0', '2.34.0', null]);
		const one = (await (await get('siteId=site_ver&runId=2026-06-02T10-00-00-000Z_hash2', env)).json()) as any;
		expect(one.run.workerVersion).toBe('2.34.0');
	});

	it('writes the worker version that received the submit into the stored run object', async () => {
		const objects: Record<string, string> = {};
		const { bucket } = bucketWith(objects);
		const env = { VALIDATOR_RESULT_ARTIFACTS: bucket, VALIDATOR_BRIDGE_USAGE_ADMIN_TOKEN: TOKEN, VALIDATOR_ADMIN_TOKEN: TOKEN };
		const submit = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/submit', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Origin: 'https://app.webflow.com' },
				body: JSON.stringify({ siteId: 'site_ver_put', siteName: 'Ver Put', siteUrl: 'https://ver-put.webflow.io', validationResults: { url: 'https://ver-put.webflow.io', ...passing } })
			}),
			env as any,
			createExecutionContext()
		);
		expect(submit.status).toBe(200);
		const stored = JSON.parse(Object.values(objects)[0]);
		expect(stored.worker_version).toMatch(/^\d+\.\d+\.\d+$/);
		const answer = (await (await get('siteId=site_ver_put', env)).json()) as any;
		expect(answer.runs[0].workerVersion).toBe(stored.worker_version);
	});

	it('is read-only for worker state: no latest_lookup usage event, and it adds the latest-result state when it has no object', async () => {
		const { bucket, calls } = bucketWith({});
		const submitEnv = { VALIDATOR_RESULT_ARTIFACTS: bucket, VALIDATOR_BRIDGE_USAGE_ADMIN_TOKEN: TOKEN, VALIDATOR_ADMIN_TOKEN: TOKEN };
		const submit = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/submit', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Origin: 'https://app.webflow.com' },
				body: JSON.stringify({ siteId: 'site_runs_state', siteName: 'Runs State', siteUrl: 'https://runs-state.webflow.io', validationResults: { url: 'https://runs-state.webflow.io', ...passing } })
			}),
			submitEnv as any,
			createExecutionContext()
		);
		expect(submit.status).toBe(200);
		const putsAfterSubmit = calls.put;

		const answer = (await (await get('siteId=site_runs_state', submitEnv)).json()) as any;
		expect(answer.runs).toHaveLength(1);
		expect(answer.runs[0].passed).toBe(true);
		expect(typeof answer.runs[0].workerVersion).toBe('string');
		expect(calls.put).toBe(putsAfterSubmit);

		const usage = (await (await worker.fetch(
			new Request(`https://validation-worker.createsomething.workers.dev/app-validator/bridge/usage?siteId=site_runs_state`, { headers: { Authorization: `Bearer ${TOKEN}` } }),
			submitEnv as any,
			createExecutionContext()
		)).json()) as any;
		expect(usage.items[0].eventCounts.latestLookup).toBe(0);
		expect(usage.items[0].lastEvent).toBe('validation_submit');
	});

	it('lists past 1000 objects and picks the latest at or before the time from the full list', async () => {
		const objects: Record<string, string> = {};
		for (let i = 0; i < 2500; i += 1) {
			const at = new Date(Date.UTC(2026, 5, 1, 0, 0, 0) + i * 60_000).toISOString();
			const run = artifact('site_many', at, `h${String(i).padStart(4, '0')}`, i === 2499 ? passing : failing);
			objects[run.key] = run.body;
		}
		const pagedBucket = {
			list: async ({ prefix, cursor, limit }: { prefix: string; cursor?: string; limit: number }) => {
				const all = Object.keys(objects).filter((key) => key.startsWith(prefix)).sort();
				const start = cursor ? Number(cursor) : 0;
				const objectsPage = all.slice(start, start + limit).map((key) => ({ key }));
				return { objects: objectsPage, truncated: start + limit < all.length, cursor: String(start + limit) };
			},
			get: async (key: string) => (key in objects ? { text: async () => objects[key] } : null)
		};
		const env = { VALIDATOR_RESULT_ARTIFACTS: pagedBucket, VALIDATOR_ADMIN_TOKEN: TOKEN };
		const latest = (await (await get('siteId=site_many&limit=1', env)).json()) as any;
		expect(latest.storedRunCount).toBe(2500);
		expect(latest.run.passed).toBe(true);
		const at = new Date(Date.UTC(2026, 5, 1, 0, 0, 0) + 2400 * 60_000).toISOString();
		const before = (await (await get(`siteId=site_many&limit=1&atOrBefore=${at}`, env)).json()) as any;
		expect(before.run.submittedAt).toBe(at);
	});

	it('answers 502, not a partial pick, when the list is longer than the page ceiling', async () => {
		const endless = { list: async () => ({ objects: [], truncated: true, cursor: 'next' }), get: async () => null };
		const answer = await get('siteId=site_endless', { VALIDATOR_RESULT_ARTIFACTS: endless, VALIDATOR_ADMIN_TOKEN: TOKEN });
		expect(answer.status).toBe(502);
		expect(((await answer.json()) as any).reason).toBe('listing_incomplete');
	});

	it('returns the detail of a state-only run by the id the list gave', async () => {
		const { bucket } = bucketWith({});
		const env = { VALIDATOR_RESULT_ARTIFACTS: bucket, VALIDATOR_BRIDGE_USAGE_ADMIN_TOKEN: TOKEN, VALIDATOR_ADMIN_TOKEN: TOKEN };
		// The R2 write fails, so the latest-result state is the only record of the run.
		const failingBucket = { ...bucket, put: async () => { throw new Error('r2 down'); } };
		const submit = await worker.fetch(
			new Request('https://validation-worker.createsomething.workers.dev/app-validator/submit', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Origin: 'https://app.webflow.com' },
				body: JSON.stringify({ siteId: 'site_state_only', siteName: 'State Only', siteUrl: 'https://state-only.webflow.io', validationResults: { url: 'https://state-only.webflow.io', ...failing } })
			}),
			{ ...env, VALIDATOR_RESULT_ARTIFACTS: failingBucket } as any,
			createExecutionContext()
		);
		expect(submit.status).toBe(200);
		const list = (await (await get('siteId=site_state_only', env)).json()) as any;
		expect(list.runs).toHaveLength(1);
		const runId = list.runs[0].runId;
		expect(runId).toMatch(/^state_/);
		const detail = (await (await get(`siteId=site_state_only&runId=${runId}`, env)).json()) as any;
		expect(detail.run.runId).toBe(runId);
		expect(detail.run.failedCategoryDetails[0].category).toBe('Assets');
		expect(detail.run.issues.length).toBe(2);
	});

	it('answers 502, not an older run, when the newest eligible run cannot be read', async () => {
		const older = artifact('site_unread', '2026-06-01T09:00:00.000Z', 'hash1', passing);
		const newer = artifact('site_unread', '2026-06-02T10:00:00.000Z', 'hash2', failing);
		const objects: Record<string, string> = { [older.key]: older.body, [newer.key]: newer.body };
		const flaky = {
			list: async ({ prefix }: { prefix: string }) => ({ objects: Object.keys(objects).filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })), truncated: false }),
			get: async (key: string) => { if (key === newer.key) throw new Error('r2 read failed'); return { text: async () => objects[key] }; }
		};
		const env = { VALIDATOR_RESULT_ARTIFACTS: flaky, VALIDATOR_ADMIN_TOKEN: TOKEN };
		const answer = await get('siteId=site_unread&atOrBefore=2026-06-03T00:00:00Z', env);
		expect(answer.status).toBe(502);
		const body = (await answer.json()) as any;
		expect(body.reason).toBe('latest_run_unreadable');
		expect(body.runId).toBe('2026-06-02T10-00-00-000Z_hash2');
		// A time before the unreadable run chooses the older run, which is the latest eligible one.
		const earlier = (await (await get('siteId=site_unread&atOrBefore=2026-06-01T12:00:00Z', env)).json()) as any;
		expect(earlier.run.runId).toBe('2026-06-01T09-00-00-000Z_hash1');
	});

	it('answers 502 run_unreadable, not 404, for a listed run id whose read throws; 404 stays for an id not in the list', async () => {
		const older = artifact('site_idread', '2026-06-01T09:00:00.000Z', 'hash1', passing);
		const newer = artifact('site_idread', '2026-06-02T10:00:00.000Z', 'hash2', failing);
		const objects: Record<string, string> = { [older.key]: older.body, [newer.key]: newer.body };
		const flaky = {
			list: async ({ prefix }: { prefix: string }) => ({ objects: Object.keys(objects).filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })), truncated: false }),
			get: async (key: string) => { if (key === older.key) throw new Error('r2 read failed'); return { text: async () => objects[key] }; }
		};
		const env = { VALIDATOR_RESULT_ARTIFACTS: flaky, VALIDATOR_ADMIN_TOKEN: TOKEN };
		const unread = await get('siteId=site_idread&runId=2026-06-01T09-00-00-000Z_hash1', env);
		expect(unread.status).toBe(502);
		const body = (await unread.json()) as any;
		expect(body.reason).toBe('run_unreadable');
		expect(body.status).toBe('unavailable');
		expect(body.runId).toBe('2026-06-01T09-00-00-000Z_hash1');
		// The newest object is readable by its id.
		const ok = await get('siteId=site_idread&runId=2026-06-02T10-00-00-000Z_hash2', env);
		expect(ok.status).toBe(200);
		// An id that is not in the listing stays 404.
		expect((await get('siteId=site_idread&runId=2026-06-03T10-00-00-000Z_nope', env)).status).toBe(404);
	});

	it('answers 400 for a missing site, a bad time and a bad limit; 503 without list and get on the bucket', async () => {
		const env = { VALIDATOR_RESULT_ARTIFACTS: bucketWith({}).bucket, VALIDATOR_ADMIN_TOKEN: TOKEN };
		expect((await get('', env)).status).toBe(400);
		expect((await get('siteId=s1&atOrBefore=soon', env)).status).toBe(400);
		expect((await get('siteId=s1&limit=99', env)).status).toBe(400);
		expect((await get('siteId=s1', { VALIDATOR_RESULT_ARTIFACTS: { put: async () => {} }, VALIDATOR_ADMIN_TOKEN: TOKEN })).status).toBe(503);
		expect((await get('siteId=s_empty', env)).status).toBe(404);
	});
});
