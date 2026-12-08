import { describe, expect, it } from 'vitest';
import { auditDesignerAltText, auditDesignerAltTextOtherPages, designerAltTextBlockFromEnv, generateDesignerAltTextIssues, generateDesignerAltTextOtherPagesIssues } from '../src/validators/designer-alt-text';

const HOME = 'p'.repeat(24);
const INHERIT = '__wf_reserved_inherit';
const DECORATIVE = '__wf_reserved_decorative';

let next = 0;
const id = () => `node-${++next}`;

/** An image element as the Designer stores it. `asset` is the id of its file, or null for a bound picture. */
function image(alt: string | undefined, asset: string | null = 'with-alt', className = 'style-photo') {
	return {
		_id: id(),
		type: 'Image',
		tag: 'img',
		classes: [className],
		children: [],
		data: { attr: { src: 'https://cdn.example.com/a.webp', ...(alt === undefined ? {} : { alt }) }, ...(asset ? { img: { id: asset } } : {}) }
	};
}

function siteData(domNodes: unknown[], symbols: unknown[] = []) {
	return {
		pageId: HOME,
		pages: [{ _id: HOME, title: 'Home', slug: '' }, { _id: 'q'.repeat(24), title: 'About', slug: 'about' }],
		files: [
			{ _id: 'with-alt', origFileName: 'team.webp', alt: 'The team at a table' },
			{ _id: 'no-alt', origFileName: 'hero.avif', alt: '' },
			{ _id: 'no-alt-key', origFileName: 'arrow.svg' }
		],
		styles: { blocks: [{ _id: 'style-photo', data: { type: 'class', name: 'photo' } }, { _id: 'style-logo', data: { type: 'class', name: 'footer-logo' } }] },
		domNodes,
		symbols
	};
}

describe('Designer alt text', () => {
	it('passes a custom description, a decorative image, and an image that uses the alt text of its asset', () => {
		const result = auditDesignerAltText(siteData([image('A red door'), image(DECORATIVE, 'no-alt'), image(INHERIT, 'with-alt')]))!;
		expect(result.imagesChecked).toBe(3);
		expect(result.missing).toEqual([]);
		expect(generateDesignerAltTextIssues(result)).toEqual([]);
	});

	it('reports an empty description, and an image that uses the alt text of an asset with none', () => {
		const result = auditDesignerAltText(siteData([image('', 'with-alt'), image('   ', 'with-alt'), image(INHERIT, 'no-alt'), image(INHERIT, 'no-alt-key')]))!;
		expect(result.missing).toEqual([
			{ where: 'Page "Home"', file: 'team.webp', className: 'photo', cause: 'empty' },
			{ where: 'Page "Home"', file: 'team.webp', className: 'photo', cause: 'empty' },
			{ where: 'Page "Home"', file: 'hero.avif', className: 'photo', cause: 'asset' },
			{ where: 'Page "Home"', file: 'arrow.svg', className: 'photo', cause: 'asset' }
		]);
	});

	it('does not judge an image whose picture or alt text comes from a CMS field or a component property', () => {
		const bound = { ...image(undefined, null), bind: { type: 'Record', val: { attr: { type: 'Record', val: {} } } } };
		const boundPicture = { ...image(INHERIT, null), bind: { type: 'Record', val: {} } };
		const result = auditDesignerAltText(siteData([bound, boundPicture, image('', null)]))!;
		expect(result.imagesChecked).toBe(0);
		expect(result.missing).toEqual([]);
	});

	it('does not judge an image with an asset when a CMS field or a component property supplies its alt text or its picture', () => {
		const altBound = { ...image(INHERIT, 'no-alt'), bind: { type: 'Record', val: { attr: { type: 'Record', val: { alt: { type: 'Call' } } } } } };
		const pictureBound = { ...image('', 'no-alt'), bind: { type: 'Record', val: { attr: { type: 'Record', val: { src: { type: 'Call' } } } } } };
		// A binding of another setting (here the visibility) leaves the alt text as the element has it.
		const otherBound = { ...image(INHERIT, 'no-alt'), bind: { type: 'Record', val: { visibility: { type: 'Call' } } } };
		const result = auditDesignerAltText(siteData([altBound, pictureBound, otherBound]))!;
		expect(result.imagesChecked).toBe(1);
		expect(result.missing).toHaveLength(1);
	});

	it('reads a component on the page one time, and a component inside it', () => {
		const logo = image(INHERIT, 'no-alt', 'style-logo');
		const badge = image('', 'with-alt');
		const innerRoot = { _id: 'inner-root', type: 'Block', children: [badge._id], data: { sym: { root: true, name: 'Badge' } } };
		const innerPlace = { _id: id(), type: 'Symbol', children: [], data: { sym: { inst: 'inner-root' } } };
		const footerRoot = { _id: 'footer-root', type: 'Block', children: [logo._id, innerPlace._id], data: { sym: { root: true, name: 'Footer' } } };
		const place = () => ({ _id: id(), type: 'Symbol', children: [], data: { sym: { inst: 'footer-root' } } });
		const result = auditDesignerAltText(siteData([place(), place()], [footerRoot, logo, innerPlace, innerRoot, badge]))!;
		expect(result.componentsRead).toBe(2);
		expect(result.missing).toEqual([
			{ where: 'Component "Footer"', file: 'hero.avif', className: 'footer-logo', cause: 'asset' },
			{ where: 'Component "Badge"', file: 'team.webp', className: 'photo', cause: 'empty' }
		]);
	});

	it('does not read a component that the page does not use', () => {
		const logo = image(INHERIT, 'no-alt');
		const unused = { _id: 'unused-root', type: 'Block', children: [logo._id], data: { sym: { root: true, name: 'Old banner' } } };
		const result = auditDesignerAltText(siteData([image('A red door')], [unused, logo]))!;
		expect(result.componentsRead).toBe(0);
		expect(result.missing).toEqual([]);
	});

	it('stops on a component that holds itself', () => {
		const loopPlace = { _id: 'loop-place', type: 'Symbol', children: [], data: { sym: { inst: 'loop-root' } } };
		const loopRoot = { _id: 'loop-root', type: 'Block', children: ['loop-place'], data: { sym: { root: true, name: 'Loop' } } };
		const result = auditDesignerAltText(siteData([{ _id: id(), type: 'Symbol', children: [], data: { sym: { inst: 'loop-root' } } }], [loopRoot, loopPlace]))!;
		expect(result.componentsRead).toBe(1);
	});

	it('gives no answer for data in a shape it does not know', () => {
		expect(auditDesignerAltText(null)).toBeNull();
		expect(auditDesignerAltText({ pages: [] })).toBeNull();
		expect(auditDesignerAltText({ domNodes: [] })).toBeNull();
	});

	it('writes one blocking finding that names where each image is', () => {
		const many = Array.from({ length: 27 }, () => image(INHERIT, 'no-alt'));
		const result = auditDesignerAltText(siteData([image('', 'with-alt'), ...many]))!;
		const [issue] = generateDesignerAltTextIssues(result, true);
		expect(issue.id).toBe('missing-alt-text-designer');
		expect(issue.severity).toBe('error');
		// The worker variable turns the block on. Without it the finding is a warning.
		expect(generateDesignerAltTextIssues(result)[0].severity).toBe('warning');
		expect([designerAltTextBlockFromEnv({ ALT_TEXT_DESIGNER_BLOCK: 'on' }), designerAltTextBlockFromEnv({ ALT_TEXT_DESIGNER_BLOCK: 'off' }), designerAltTextBlockFromEnv({}), designerAltTextBlockFromEnv(undefined)]).toEqual([true, false, false, false]);
		expect(issue.message).toBe('28 image(s) have no alt text and are not set as decorative');
		expect(issue.description).toContain('the page "Home"');
		const locations = issue.details?.locations as string[];
		expect(locations[0]).toBe('Page "Home" — image "photo" (team.webp) has an empty description');
		expect(locations[1]).toBe('Page "Home" — image "photo" (hero.avif) uses the alt text of its asset, and the asset has none');
		expect(locations).toHaveLength(26);
		expect(locations[25]).toBe('and 3 more');
	});
});

describe('Designer alt text on the other pages of the site data', () => {
	const ABOUT = 'q'.repeat(24);
	const withPages = (aboutNodes: unknown[] | undefined) => {
		const data = siteData([image('A red door')]) as any;
		data.pages = [{ _id: HOME, title: 'Home', slug: '' }, { _id: ABOUT, title: 'About', slug: 'about', ...(aboutNodes ? { domNodes: aboutNodes } : {}) }, { _id: 'r'.repeat(24), title: 'Contact', slug: 'contact' }];
		return data;
	};

	it('reads a page other than Home that the data holds, and names the page in each finding', () => {
		const result = auditDesignerAltTextOtherPages(withPages([image('', 'with-alt'), image(DECORATIVE, 'no-alt'), image('Team photo')]))!;
		expect(result).toMatchObject({ pagesListed: 2, pagesRead: 1, imagesChecked: 3 });
		expect(result.missing).toEqual([{ where: 'Page "About"', file: 'team.webp', className: 'photo', cause: 'empty' }]);
		const [issue] = generateDesignerAltTextOtherPagesIssues(result);
		expect(issue.id).toBe('missing-alt-text-designer-all-pages');
		expect(issue.severity).toBe('warning');
		expect(issue.description).toContain('read 1 of 2 other page(s)');
	});

	it('leaves the Home check as it is: the Home page is not read twice', () => {
		const data = withPages([image('Team photo')]);
		data.domNodes = [image('', 'with-alt')];
		expect(auditDesignerAltText(data)!.missing).toHaveLength(1);
		expect(auditDesignerAltTextOtherPages(data)!.missing).toEqual([]);
		expect(generateDesignerAltTextOtherPagesIssues(auditDesignerAltTextOtherPages(data)!)).toEqual([]);
	});

	it('gives no answer when the data holds the elements of the Home page only', () => {
		expect(auditDesignerAltTextOtherPages(withPages(undefined))).toBeNull();
		expect(auditDesignerAltTextOtherPages(null)).toBeNull();
	});
});
