import { describe, expect, it } from 'vitest';
import { cmsCollectionSlug, cmsOgImageBlockFromEnv, validateDesignerData, type CmsOgImageContext } from '../src/validators/designer-validator';

const HOME = {
	id: 'home', name: 'Home', slug: '', type: 'Page', isHomePage: true, publishPath: '/',
	seo: { title: 'Acme - Webflow HTML website template', description: 'H'.repeat(155), openGraphImage: 'https://example.com/og.jpg' }
};

let count = 0;
/** A CMS template page. `slug` is the collection slug; `collectionName` can differ from it. */
const template = (slug: string, collectionName: string, openGraphImage = '', publishPath: string | null = `/${slug}/:slug`) => {
	count += 1;
	return {
		id: `c${count}`, name: `${collectionName} template`, slug, type: 'Page', isCmsTemplate: true, collectionName, publishPath,
		seo: { title: `T${count} - Acme - Webflow HTML website template`, description: `D${count} `.padEnd(155, 'd'), openGraphImage }
	};
};

const seo = async (pages: unknown[], cms?: CmsOgImageContext) => {
	const result = await validateDesignerData({ variables: { collections: [] }, components: [], styles: [], pages, assets: [] } as any, cms);
	return result.categories.find((c) => c.category === 'SEO Metadata')!;
};
const og = (category: Awaited<ReturnType<typeof seo>>) => category.issues.filter((i) => i.id.startsWith('seo.missing-og-image-cms'));

describe('CMS Open Graph image block', () => {
	const pages = [HOME, template('blog-posts', 'Posts'), template('authors', 'Authors')];

	it('off: the finding stays today\'s warning, with the crawl or without it', async () => {
		for (const cms of [undefined, { block: false, linkedCollections: ['blog-posts'] }, { block: false, linkedCollections: null }]) {
			const issues = og(await seo(pages, cms));
			expect(issues).toHaveLength(1);
			expect(issues[0]).toMatchObject({ id: 'seo.missing-og-image-cms', severity: 'warning', message: '2 CMS template page(s) have no Open Graph image selection.' });
		}
	});

	it('on: an error for a linked collection, a warning for an unlinked one', async () => {
		const category = await seo(pages, { block: true, linkedCollections: ['blog-posts'] });
		const [error, warning] = og(category);
		expect(error).toMatchObject({ id: 'seo.missing-og-image-cms', severity: 'error', message: '1 CMS template page(s) that visitors can open have no Open Graph image.' });
		expect(error.howToFix).toBe('Bind the Open Graph image to an image field of the collection on each of these CMS template pages: Posts template (/blog-posts/:slug). Pages of a collection that no page links to are not counted.');
		expect(warning).toMatchObject({ id: 'seo.missing-og-image-cms-unlinked', severity: 'warning' });
		expect(warning.details?.pages).toEqual(['Authors template (/authors/:slug)']);
		expect(category.passed).toBe(false);
	});

	it('on: no collection is linked, so the category passes with a warning', async () => {
		const category = await seo(pages, { block: true, linkedCollections: [] });
		expect(og(category).map((i) => i.severity)).toEqual(['warning']);
		expect(category.passed).toBe(true);
	});

	it('on: a page that has the image is not listed', async () => {
		const category = await seo([HOME, template('blog-posts', 'Posts', 'https://example.com/x.jpg')], { block: true, linkedCollections: ['blog-posts'] });
		expect(og(category)).toHaveLength(0);
	});

	it('on, Designer-only run: a warning that says the published site was not checked', async () => {
		const category = await seo(pages, { block: true, linkedCollections: null });
		const issues = og(category);
		expect(issues).toHaveLength(1);
		expect(issues[0].severity).toBe('warning');
		expect(issues[0].message).toContain('The published site was not checked');
		expect(category.passed).toBe(true);
	});

	it('maps a collection whose slug differs from its name by the slug, not the name', async () => {
		const page = template('journal', 'Blog Posts');
		expect(cmsCollectionSlug(page as any)).toBe('journal');
		expect(og(await seo([HOME, page], { block: true, linkedCollections: ['journal'] }))[0].severity).toBe('error');
		// The name "Blog Posts" would slugify to "blog-posts": a link to that slug is another collection.
		expect(og(await seo([HOME, page], { block: true, linkedCollections: ['blog-posts'] }))[0].severity).toBe('warning');
	});

	it('falls back to the page slug and then the collection name', () => {
		expect(cmsCollectionSlug(template('news', 'News', '', null) as any)).toBe('news');
		expect(cmsCollectionSlug({ ...template('', 'Case Studies', '', null) } as any)).toBe('case-studies');
		expect(cmsCollectionSlug({ id: 'x', name: 'x', slug: '', type: 'Page' } as any)).toBeNull();
	});

	it('strips the Designer\'s detail_ prefix before the join', async () => {
		const page = template('detail_blog-posts', 'Posts', '', null);
		expect(cmsCollectionSlug(page as any)).toBe('blog-posts');
		expect(cmsCollectionSlug(template('x', 'Posts', '', '/detail_blog-posts') as any)).toBe('blog-posts');
		expect(og(await seo([HOME, page], { block: true, linkedCollections: ['blog-posts'] }))[0].severity).toBe('error');
	});

	it('matches case-insensitively and never blocks a page with no collection slug', async () => {
		expect(og(await seo([HOME, template('Blog', 'Blog')], { block: true, linkedCollections: ['blog'] }))[0].severity).toBe('error');
	});

	it('reads the variable: only "on" turns the block on', () => {
		expect([cmsOgImageBlockFromEnv({ CMS_OG_IMAGE_BLOCK: 'on' }), cmsOgImageBlockFromEnv({ CMS_OG_IMAGE_BLOCK: 'off' }), cmsOgImageBlockFromEnv({}), cmsOgImageBlockFromEnv(undefined)]).toEqual([true, false, false, false]);
	});
});
