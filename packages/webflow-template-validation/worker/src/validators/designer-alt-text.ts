/**
 * Images with no alt text, from the Designer's own site data (guideline
 * accessibility-03).
 *
 * A published page cannot show this finding. An image with no alt text and an
 * image that is set to "Decorative" both publish an empty alt attribute, so
 * the published-page check (`missing-alt-text`) passes both. The Designer
 * keeps the setting of each image:
 *
 * - a custom description (the alt text itself),
 * - "Decorative" (a reserved value),
 * - the alt text of the asset (a reserved value; the text is on the asset).
 *
 * An image fails when its description is empty, or when it uses the alt text
 * of an asset that has none. An image whose picture comes from a CMS field
 * or a component property has no asset here and is not judged: its alt text
 * follows the picture that each item or each instance supplies.
 *
 * The site data of a preview link holds one page (the page the link opens,
 * which is the Home page) and every component. So this check reads the Home
 * page and the components on it. A component that the Home page does not use
 * is not read: the data does not show if another page uses it. An empty
 * result is not proof that the other pages are clean.
 */

import type { ValidationIssue } from '../types';

const INHERIT = '__wf_reserved_inherit';
const DECORATIVE = '__wf_reserved_decorative';
const MAX_LISTED = 25;
/** A component can hold a component. The depth limit stops a loop in broken data. */
const MAX_COMPONENT_DEPTH = 12;

interface SiteNode {
	_id?: unknown;
	type?: unknown;
	classes?: unknown;
	children?: unknown;
	data?: unknown;
	bind?: unknown;
}

export interface ImageWithoutAlt {
	/** Where the image is: "Home page" or "Component "Navbar"". */
	where: string;
	/** The file name of the image, as the Assets panel shows it. */
	file: string;
	/** The first class of the image element, to find it in the Designer. */
	className: string;
	/** `empty`: the description is empty. `asset`: the image uses the alt text of its asset, and the asset has none. */
	cause: 'empty' | 'asset';
}

export interface DesignerAltTextResult {
	/** Title of the page that was read. */
	pageTitle: string;
	/** Image elements with a setting that this check can judge. */
	imagesChecked: number;
	/** Components on the page that were read. */
	componentsRead: number;
	missing: ImageWithoutAlt[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The component a node starts or places: `root` for the first node of a component, `inst` for a place where it is used. */
function componentRef(node: SiteNode): { root: boolean; name: string; inst: string } {
	const sym = isRecord(node.data) && isRecord(node.data.sym) ? node.data.sym : null;
	return { root: sym?.root === true, name: text(sym?.name), inst: text(sym?.inst) };
}

/** True when a CMS field or a component property supplies the picture or the alt text of an image element. */
function bindsPictureOrAlt(node: SiteNode): boolean {
	const bound = isRecord(node.bind) && isRecord(node.bind.val) && isRecord(node.bind.val.attr) && isRecord(node.bind.val.attr.val) ? node.bind.val.attr.val : null;
	return !!bound && ('alt' in bound || 'src' in bound);
}

/**
 * The images with no alt text on the page of the site data and in the
 * components on that page, or `null` when the data is not in the shape this
 * check knows.
 */
export function auditDesignerAltText(siteData: unknown, onlyPage?: { title: string; domNodes: unknown[] }): DesignerAltTextResult | null {
	const nodesOfPage = onlyPage ? onlyPage.domNodes : isRecord(siteData) ? siteData.domNodes : null;
	if (!isRecord(siteData) || !Array.isArray(nodesOfPage) || nodesOfPage.length === 0) return null;
	const pageNodes = nodesOfPage as SiteNode[];
	const componentNodes = new Map<string, SiteNode>();
	for (const node of Array.isArray(siteData.symbols) ? (siteData.symbols as SiteNode[]) : []) {
		if (isRecord(node) && typeof node._id === 'string') componentNodes.set(node._id, node);
	}

	const assetAlt = new Map<string, string>();
	const assetName = new Map<string, string>();
	for (const file of Array.isArray(siteData.files) ? siteData.files : []) {
		if (!isRecord(file) || typeof file._id !== 'string') continue;
		assetAlt.set(file._id, text(file.alt).trim());
		assetName.set(file._id, text(file.origFileName) || text(file.fileName));
	}

	const className = new Map<string, string>();
	const blocks = isRecord(siteData.styles) ? siteData.styles.blocks : null;
	for (const block of Array.isArray(blocks) ? blocks : []) {
		if (isRecord(block) && typeof block._id === 'string' && isRecord(block.data)) className.set(block._id, text(block.data.name));
	}

	const pages = Array.isArray(siteData.pages) ? siteData.pages : [];
	const page = pages.find((entry) => isRecord(entry) && entry._id === siteData.pageId);
	const pageTitle = onlyPage ? onlyPage.title : (isRecord(page) && text(page.title)) || 'Home';

	const missing: ImageWithoutAlt[] = [];
	let imagesChecked = 0;
	const judge = (node: SiteNode, where: string) => {
		if (node.type !== 'Image' || !isRecord(node.data)) return;
		const attr = isRecord(node.data.attr) ? node.data.attr : {};
		const assetId = isRecord(node.data.img) ? text(node.data.img.id) : '';
		// No setting or no asset here: the picture or its alt text comes from a CMS field or a component property.
		if (typeof attr.alt !== 'string' || !assetId || bindsPictureOrAlt(node)) return;
		imagesChecked++;
		const alt = attr.alt.trim();
		if (alt === DECORATIVE) return;
		const cause = alt === '' ? 'empty' : alt === INHERIT && !assetAlt.get(assetId) ? 'asset' : null;
		if (!cause) return;
		const firstClass = Array.isArray(node.classes) ? text(node.classes[0]) : '';
		missing.push({ where, file: assetName.get(assetId) ?? '', className: className.get(firstClass) ?? '', cause });
	};

	// Each component is read one time, however many times the page uses it.
	const read = new Set<string>();
	const readComponent = (rootId: string, depth: number) => {
		if (read.has(rootId) || depth > MAX_COMPONENT_DEPTH) return;
		const root = componentNodes.get(rootId);
		if (!root || !componentRef(root).root) return;
		read.add(rootId);
		const where = `Component "${componentRef(root).name || 'no name'}"`;
		const seen = new Set<string>();
		const walk = (id: string) => {
			const node = componentNodes.get(id);
			if (!node || seen.has(id)) return;
			seen.add(id);
			judge(node, where);
			const inner = componentRef(node).inst;
			if (inner && id !== rootId) readComponent(inner, depth + 1);
			for (const child of Array.isArray(node.children) ? node.children : []) if (typeof child === 'string') walk(child);
		};
		walk(rootId);
	};

	for (const node of pageNodes) {
		if (!isRecord(node)) continue;
		judge(node, `Page "${pageTitle}"`);
		const placed = componentRef(node).inst;
		if (placed) readComponent(placed, 0);
	}

	return { pageTitle, imagesChecked, componentsRead: read.size, missing };
}

/** One line for each image, to find it in the Designer. A long list ends with the number of images it leaves out. */
export function describeImagesWithoutAlt(missing: ImageWithoutAlt[]): string[] {
	const describe = (image: ImageWithoutAlt) => {
		const element = image.className ? `image "${image.className}"` : 'image';
		const file = image.file ? ` (${image.file})` : '';
		const cause = image.cause === 'asset' ? 'uses the alt text of its asset, and the asset has none' : 'has an empty description';
		return `${image.where} — ${element}${file} ${cause}`;
	};
	const listed = missing.slice(0, MAX_LISTED).map(describe);
	const more = missing.length - listed.length;
	return more > 0 ? [...listed, `and ${more} more`] : listed;
}

/** The finding blocks only when the worker variable `ALT_TEXT_DESIGNER_BLOCK` is "on". With each other value, or no value, it is a warning. */
export function designerAltTextBlockFromEnv(env: unknown): boolean {
	return (env as { ALT_TEXT_DESIGNER_BLOCK?: unknown } | null | undefined)?.ALT_TEXT_DESIGNER_BLOCK === 'on';
}

/**
 * One finding that lists the images, or nothing when every image that was read has alt text or is decorative.
 * @param block The finding is an error. Only the worker sets it, from its variable.
 */
export function generateDesignerAltTextIssues(result: DesignerAltTextResult, block = false): ValidationIssue[] {
	if (result.missing.length === 0) return [];
	return [
		{
			id: 'missing-alt-text-designer',
			category: 'Content & Accessibility',
			severity: block ? 'error' : 'warning',
			message: `${result.missing.length} image(s) have no alt text and are not set as decorative`,
			description:
				`In the Designer, these images have no alt text, and their setting is not "Decorative". A published page does not show the difference, because both publish an empty alt attribute. ` +
				`This check read the page "${result.pageTitle}" and the ${result.componentsRead} component(s) on it (${result.imagesChecked} images). Use the Audit panel in the Designer to check the other pages.`,
			howToFix:
				'Select the image and open its settings. Write alt text that describes the image, or set the alt text to "Decorative" for an image that adds no information. ' +
				'An image that uses the alt text of its asset needs alt text on the asset in the Assets panel. Then publish the site.',
			details: {
				imagesWithoutAlt: result.missing.length,
				imagesChecked: result.imagesChecked,
				locations: describeImagesWithoutAlt(result.missing)
			}
		}
	];
}

/** The pages of the site data, other than the page that `auditDesignerAltText` reads, that hold their own element list. */
export function otherPagesInSiteData(siteData: unknown): Array<{ title: string; domNodes: unknown[] }> {
	if (!isRecord(siteData) || !Array.isArray(siteData.pages)) return [];
	const out: Array<{ title: string; domNodes: unknown[] }> = [];
	for (const entry of siteData.pages) {
		if (!isRecord(entry) || entry._id === siteData.pageId || !Array.isArray(entry.domNodes) || entry.domNodes.length === 0) continue;
		out.push({ title: text(entry.title) || text(entry.slug) || 'no title', domNodes: entry.domNodes });
	}
	return out;
}

export interface DesignerAltTextOtherPagesResult {
	/** Pages that the site data lists, and pages whose elements it holds. */
	pagesListed: number;
	pagesRead: number;
	imagesChecked: number;
	missing: ImageWithoutAlt[];
}

/**
 * The same judgement as `auditDesignerAltText`, for every page of the site data other than the one that check reads
 * (the Home page), when the data holds the elements of that page. A page that the data lists with no elements is not
 * read, and the finding says how many pages it read out of how many it lists. `null` when the data holds no such page.
 */
export function auditDesignerAltTextOtherPages(siteData: unknown): DesignerAltTextOtherPagesResult | null {
	const others = otherPagesInSiteData(siteData);
	if (others.length === 0) return null;
	const missing: ImageWithoutAlt[] = [];
	let imagesChecked = 0;
	let pagesRead = 0;
	for (const page of others) {
		const result = auditDesignerAltText(siteData, page);
		if (!result) continue;
		pagesRead++;
		imagesChecked += result.imagesChecked;
		missing.push(...result.missing);
	}
	return pagesRead === 0 ? null : { pagesListed: Array.isArray((siteData as { pages?: unknown[] }).pages) ? (siteData as { pages: unknown[] }).pages.length - 1 : others.length, pagesRead, imagesChecked, missing };
}

/** A warning that lists the images with no alt text on the other pages of the site data, or nothing. It never blocks. */
export function generateDesignerAltTextOtherPagesIssues(result: DesignerAltTextOtherPagesResult): ValidationIssue[] {
	if (result.missing.length === 0) return [];
	return [
		{
			id: 'missing-alt-text-designer-all-pages',
			category: 'Content & Accessibility',
			severity: 'warning',
			message: `${result.missing.length} image(s) on other pages have no alt text and are not set as decorative`,
			description:
				`In the Designer, these images on pages other than the Home page have no alt text, and their setting is not "Decorative". A published page does not show the difference, because both publish an empty alt attribute. ` +
				`This check read ${result.pagesRead} of ${result.pagesListed} other page(s) in the Designer data (${result.imagesChecked} images).`,
			howToFix:
				'Select the image and open its settings. Write alt text that describes the image, or set the alt text to "Decorative" for an image that adds no information. ' +
				'An image that uses the alt text of its asset needs alt text on the asset in the Assets panel. Then publish the site.',
			details: {
				imagesWithoutAlt: result.missing.length,
				imagesChecked: result.imagesChecked,
				locations: describeImagesWithoutAlt(result.missing)
			}
		}
	];
}
