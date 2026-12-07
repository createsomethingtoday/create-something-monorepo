/**
 * Unused styles from the Designer's own site data (guideline design-systems-21).
 *
 * A Webflow preview link loads the site data without a sign-in. The Designer
 * computes its "Clean up" list from that data in the browser, so the same
 * data gives the same list without a Designer session.
 *
 * The site data has no public contract, so its path is not in this code. It
 * is the worker secret `PREVIEW_SITE_DATA_PATH`. Without the secret, and on
 * every failure, the functions here return `null`, and the caller then uses
 * the published-site check in `unused-styles.ts`.
 *
 * Measured against the Clean up panel on 100 submitted templates
 * (2026-11-19): 91 preview links loaded, 86 gave the same list, and 5 gave a
 * shorter list. No run named a style that the panel did not list. So a
 * finding is reliable, and an empty result is not proof of a clean site.
 *
 * Three causes of a shorter list are known and fixed (2026-11-30). The
 * Designer lists a class that only a deleted interaction names, a class
 * that only the default value of a component property has, and a second
 * style with the selector of a style that only an interaction names.
 *
 * The Designer list is not the count. `adjustUnusedStyles` takes off the
 * styles that the template's own script adds in the browser, names each one
 * with the rule that removed it, and keeps both lists.
 */

import type { ValidationIssue } from '../types';
import type { UnusedStyle, UnusedStylesResult } from './unused-styles';
import { auditDesignerAltText, describeImagesWithoutAlt } from './designer-alt-text';
import {
	createRuntimeClassFinder,
	customCodeInSiteData,
	DEFAULT_KEEP_STYLE_LIMIT,
	frameworkOfUtilityClasses,
	interactionClassChanges,
	keepStyleComments,
	scriptsInSiteData,
	withoutKeepStyleComments,
	type FrameworkClassPolicy,
	type ScriptSource,
	type UnusedStyleRule
} from './unused-style-adjustments';

/**
 * A site blocks when the counted list has more styles than this. The counted
 * list is the Designer list without the styles that a script or an
 * interaction adds, so one counted style is one style to delete (owner
 * decision 2026-11-30; the limit was 10 before). The published-page check in
 * `unused-styles.ts` keeps its own limit: its list is not the Designer list.
 */
export const DESIGNER_UNUSED_STYLES_BLOCK_THRESHOLD = 0;

/**
 * A combo class with the name of a Webflow element class (`w-input`,
 * `w-button`) gets the class name `_w-input`. No element can have that
 * class, so the style does nothing (measured 2026-11-30: 19 listed styles on
 * 3 sites, none on a published element).
 */
const isDefaultClassName = (name: string) => name.startsWith('_w-');

const PREVIEW_HOST = 'preview.webflow.com';
const SITE_DATA_TIMEOUT_MS = 20000;
const SITE_DATA_MAX_BYTES = 20 * 1024 * 1024;
// A headless-browser user agent gets a link-preview stub and not the data.
const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36';
const STYLE_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface StyleBlock {
	_id: string;
	data: {
		type?: string;
		name?: string;
		sel?: string;
		children?: string[];
		affects?: Record<string, unknown>;
	};
}

export interface PreviewLink {
	siteSlug: string;
	token: string;
}

/**
 * The site slug and preview token of a Webflow preview link. Only
 * `https://preview.webflow.com/preview/<slug>?preview=<token>` is accepted,
 * so the value from a client cannot point the worker at another host.
 */
export function parsePreviewLink(value: unknown): PreviewLink | null {
	if (typeof value !== 'string') return null;
	let url: URL;
	try {
		url = new URL(value.trim());
	} catch {
		return null;
	}
	if (url.protocol !== 'https:' || url.hostname !== PREVIEW_HOST || url.port || url.username || url.password) return null;
	const path = /^\/preview\/([a-z0-9][a-z0-9-]{0,99})\/?$/.exec(url.pathname);
	const token = url.searchParams.get('preview') || '';
	if (!path || !/^[0-9a-f]{32}$/.test(token)) return null;
	return { siteSlug: path[1], token };
}

/**
 * The site data request for a preview link, or `null` for a path template
 * this check does not accept. The host is always the Webflow preview host;
 * the template gives only the path and query, with `{site}` and `{token}`.
 */
export function previewSiteDataUrl(link: PreviewLink, pathTemplate: unknown): string | null {
	if (typeof pathTemplate !== 'string') return null;
	const template = pathTemplate.trim();
	if (!/^\/[^/\\]/.test(template) || !template.includes('{site}') || !template.includes('{token}')) return null;
	const url = new URL(`https://${PREVIEW_HOST}${template.replaceAll('{site}', link.siteSlug).replaceAll('{token}', link.token)}`);
	return url.hostname === PREVIEW_HOST ? url.href : null;
}

/** Why the site data did not load. Only `expired` means the link is dead. */
export type SiteDataFailure = 'expired' | 'rate_limited' | 'request_failed' | 'not_configured';

export type SiteDataAnswer = { ok: true; data: unknown } | { ok: false; cause: SiteDataFailure };

/**
 * True only when the preview page of the link answers HTTP 404, as it does for a
 * dead token (checked 2026-12-07: a token of zeros and a link with no token give
 * 404, a live link gives 200). Any other answer, and any failure of the request,
 * is "not known to be dead".
 */
async function previewPageIsDead(link: PreviewLink): Promise<boolean> {
	try {
		const response = await fetch(`https://${PREVIEW_HOST}/preview/${link.siteSlug}?preview=${link.token}`, {
			method: 'HEAD',
			headers: { 'user-agent': USER_AGENT },
			redirect: 'manual',
			signal: AbortSignal.timeout(SITE_DATA_TIMEOUT_MS)
		});
		return response.status === 404;
	} catch {
		return false;
	}
}

/**
 * The site data behind a preview link, with the cause when it does not load.
 * An expired preview link answers HTTP 404 (10 of 100 test links on
 * 2026-11-19, the same 10 on 2026-11-30). HTTP 429 is a rate limit on the
 * preview host, not a fault of the link.
 * @param pathTemplate The worker secret `PREVIEW_SITE_DATA_PATH`.
 */
export async function loadPreviewSiteData(link: PreviewLink, pathTemplate: unknown): Promise<SiteDataAnswer> {
	const url = previewSiteDataUrl(link, pathTemplate);
	if (!url) return { ok: false, cause: 'not_configured' };
	try {
		const response = await fetch(url, {
			headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
			// A redirect is not followed, so the request stays on the preview
			// host. Workers do not have `redirect: 'error'`.
			redirect: 'manual',
			signal: AbortSignal.timeout(SITE_DATA_TIMEOUT_MS)
		});
		// A redirect is not `ok`.
		if (!response.ok) {
			console.warn(`Unused styles: the Designer site data answered HTTP ${response.status}.`);
			// HTTP 404 means a dead link only when the preview page of the same link is dead too.
			// A link that opens, with a site data request that answers 404, is a fault of the
			// request (a changed path, for example), and it must not ask a creator for a new link.
			if (response.status === 404) return { ok: false, cause: (await previewPageIsDead(link)) ? 'expired' : 'request_failed' };
			return { ok: false, cause: response.status === 429 ? 'rate_limited' : 'request_failed' };
		}
		const text = await response.text();
		if (text.length > SITE_DATA_MAX_BYTES) {
			console.warn('Unused styles: the Designer site data is too large.');
			return { ok: false, cause: 'request_failed' };
		}
		return { ok: true, data: JSON.parse(text) };
	} catch (error) {
		// The message can hold the request URL, which has the preview token.
		console.warn(`Unused styles: the Designer site data request failed (${error instanceof Error ? error.name : 'unknown error'}).`);
		return { ok: false, cause: 'request_failed' };
	}
}

/**
 * The site data behind a preview link, or `null` when it does not load.
 * @param pathTemplate The worker secret `PREVIEW_SITE_DATA_PATH`.
 */
export async function fetchPreviewSiteData(link: PreviewLink, pathTemplate: unknown): Promise<unknown | null> {
	const answer = await loadPreviewSiteData(link, pathTemplate);
	return answer.ok ? answer.data : null;
}

/** Class names in a selector: `.card.is-dark` gives `card` and `is-dark`. */
function selectorClasses(selector: string | undefined): string[] {
	return [...(selector || '').matchAll(/\.((?:\\.|[^.\s:\[>+~,])+)/g)].map((match) => match[1]);
}

function unescapeClass(name: string): string {
	return name.replace(/\\(.)/g, '$1');
}

/** A deleted interaction or timeline stays in the site data with `deleted: true`. */
function withoutDeleted(list: unknown): unknown {
	return Array.isArray(list) ? list.filter((entry) => !(entry && typeof entry === 'object' && (entry as { deleted?: unknown }).deleted === true)) : list;
}

/**
 * Component elements without the default values of the component's
 * properties. A default value can hold rich text with a class on a span. It
 * is text, not an element, and the Designer does not count that class as
 * used (measured 2026-11-30).
 */
function withoutPropertyDefaults(symbols: unknown): unknown {
	if (!Array.isArray(symbols)) return symbols;
	return symbols.map((node) => {
		if (!node || typeof node !== 'object') return node;
		const { dataType: _dataType, ...element } = node as Record<string, unknown>;
		const data = element.data as { sym?: Record<string, unknown> } | undefined;
		if (!data || typeof data !== 'object' || !data.sym || typeof data.sym !== 'object') return element;
		const { defaultData: _defaultData, ...sym } = data.sym;
		return { ...element, data: { ...data, sym } };
	});
}

/** IDs of the styles that the default value of a component property names. */
function propertyDefaultStyleIds(symbols: unknown): Set<string> {
	const ids = new Set<string>();
	for (const node of Array.isArray(symbols) ? (symbols as Record<string, unknown>[]) : []) {
		if (!node || typeof node !== 'object') continue;
		const defaults = [node.dataType, (node.data as { sym?: { defaultData?: unknown } } | undefined)?.sym?.defaultData];
		for (const value of defaults) {
			if (value === undefined || value === null) continue;
			for (const id of (typeof value === 'string' ? value : JSON.stringify(value)).match(STYLE_ID) || []) ids.add(id);
		}
	}
	return ids;
}

interface SiteStyles {
	record: Record<string, unknown>;
	stylesChecked: number;
	/** Every class style of the site. */
	styles: StyleBlock[];
	/** The styles on the Clean up list. */
	unused: StyleBlock[];
	/** Class names of each selector that an element matches. */
	usedClassSets: Set<string>[];
}

function readSiteStyles(siteData: unknown): SiteStyles | null {
	if (!siteData || typeof siteData !== 'object') return null;
	const record = siteData as Record<string, unknown>;
	const blocks = (record.styles as { blocks?: unknown } | undefined)?.blocks;
	if (!Array.isArray(blocks)) return null;
	// Without elements or pages, every style would look unused.
	if (!Array.isArray(record.pages) || record.pages.length === 0) return null;

	const styles: StyleBlock[] = [];
	for (const block of blocks as StyleBlock[]) {
		if (!block || typeof block._id !== 'string' || !block.data || typeof block.data !== 'object') return null;
		if (block.data.type === 'class') styles.push(block);
	}
	if (styles.length === 0) return null;

	const { styles: _styles, ...rest } = record;
	const idsIn = (value: unknown) => {
		const text = JSON.stringify(value) || '';
		const ids = new Set(text.match(STYLE_ID) || []);
		// Most style IDs are UUIDs. An older style has its class name as its
		// ID, and that is searched for as a whole JSON string.
		return (id: string) => ids.has(id) || (!UUID.test(id) && text.includes(JSON.stringify(id)));
	};
	// An interaction names a style as its target. The Designer does not count
	// a class that only a deleted interaction names (measured 2026-11-30:
	// listed on each site that had the case).
	const { interactions, baseInteractions, ix3Interactions, ix3Timelines, symbols, ...elements } = rest;
	const onElement = idsIn({ ...elements, symbols: withoutPropertyDefaults(symbols) });
	const inInteraction = idsIn({ interactions, baseInteractions, ix3Interactions: withoutDeleted(ix3Interactions), ix3Timelines: withoutDeleted(ix3Timelines) });
	const usedOnPage = (style: StyleBlock) => Object.keys(style.data.affects || {}).length > 0;

	const directIds = new Set<string>();
	const usedClassSets: Set<string>[] = [];
	for (const style of styles) {
		const onAnElement = usedOnPage(style) || onElement(style._id);
		if (!onAnElement && !inInteraction(style._id)) continue;
		directIds.add(style._id);
		// A style that only an interaction names is in use, but no element
		// has its classes. It keeps its parent styles in use, and no other
		// style (measured 2026-11-30: the Designer lists a second style with
		// the selector of such a style, and does not list its parent).
		if (onAnElement) usedClassSets.push(new Set(selectorClasses(style.data.sel)));
	}
	// No style in use at all means the data is not what this check expects.
	if (directIds.size === 0) return null;
	const parentOf = new Map<string, string>();
	for (const style of styles) {
		for (const child of Array.isArray(style.data.children) ? style.data.children : []) parentOf.set(child, style._id);
	}
	for (const id of [...directIds]) {
		let parent = parentOf.get(id);
		for (let depth = 0; parent !== undefined && depth < 20 && !directIds.has(parent); depth++) {
			directIds.add(parent);
			parent = parentOf.get(parent);
		}
	}

	const unused: StyleBlock[] = [];
	for (const style of styles) {
		if (directIds.has(style._id)) continue;
		const classes = selectorClasses(style.data.sel);
		if (classes.length === 0) continue;
		if (usedClassSets.some((used) => classes.every((name) => used.has(name)))) continue;
		unused.push(style);
	}
	return { record, stylesChecked: styles.length, styles, unused, usedClassSets };
}

function toUnusedStyle(style: StyleBlock): UnusedStyle {
	const classes = selectorClasses(style.data.sel);
	return { name: classes.join(' '), classes: classes.map(unescapeClass), isCombo: classes.length > 1 };
}

const byName = (a: UnusedStyle, b: UnusedStyle) => a.name.localeCompare(b.name);

/**
 * The styles that the Designer's Clean up panel lists, or `null` when the
 * data does not have the expected shape.
 *
 * A class style is in direct use when a page uses it (`affects`), or when
 * its ID is in the site data outside the style list: on an element, in a
 * component, or as the target of an interaction that is not deleted. The
 * parent of a style in direct use is in use. A style is also in use when an
 * element that has a style in direct use matches its selector. That covers
 * two styles with one selector, and the same combo classes in a different
 * order.
 */
export function findUnusedStylesInSiteData(siteData: unknown): UnusedStylesResult | null {
	const site = readSiteStyles(siteData);
	if (!site) return null;
	return { unused: site.unused.map(toUnusedStyle).sort(byName), stylesChecked: site.stylesChecked };
}

/** A style on the Designer list that the count leaves out, and why. */
export interface RemovedUnusedStyle {
	/** The style as the Designer names it: `.nav.is-open`. */
	style: string;
	rule: UnusedStyleRule;
	/** The class that the rule matched. */
	className: string;
	/** For `script-adds-class`: where the script is, and the call. For a framework class: the framework. For `creator-stated`: where the comment is. */
	evidence: string;
}

/** Why a keep-style comment did not take its style off the count. */
export type KeepStyleRefusal = 'not-one-style' | 'not-on-clean-up-list' | 'already-not-counted' | 'known-unused' | 'over-limit';

/** The keep-style comments of the creator, and what the check did with each. */
export interface CreatorStatedStyles {
	/** The largest number of stated styles. `0`: the comment is off. */
	limit: number;
	/** Stated styles that left the count. The check did not verify them. */
	accepted: string[];
	notAccepted: { value: string; reason: KeepStyleRefusal }[];
}

export interface AdjustedUnusedStyles {
	/** The Clean up list, as the Designer gives it. */
	designer: UnusedStyle[];
	/** The Clean up list without the removed styles. The count comes from this list. */
	adjusted: UnusedStyle[];
	removed: RemovedUnusedStyle[];
	/** Styles on the adjusted list that are framework utility classes. Empty when the policy removes them. */
	frameworkUtility: string[];
	/** Styles on the adjusted list that have a `_w-` class. They are counted: the style does nothing. */
	defaultClass: string[];
	/** The keep-style comments in the custom code of the template. */
	creatorStated: CreatorStatedStyles;
	stylesChecked: number;
}

export interface AdjustOptions {
	/**
	 * Script text from the published pages. The site data has the site and
	 * page custom code, but a code embed on a page that is not loaded is only
	 * on the published page.
	 */
	publishedScripts?: string[];
	/**
	 * The class list of each published element that has an `id`, by that id.
	 * A script can select its element by id (`#reel`) and name no class. Only
	 * a full run has the published pages.
	 */
	publishedElementIds?: Map<string, string[][]>;
	/** Default `count`: a framework utility class stays in the count. */
	frameworkClasses?: FrameworkClassPolicy;
	/** The largest number of styles that keep-style comments can state. Default 2; `0` turns the comment off. */
	keepStyleLimit?: number;
}

const selectorOf = (style: UnusedStyle) => style.classes.map((name) => `.${name}`).join('');

/**
 * The Clean up list and the adjusted list for one site, or `null` when the
 * data does not have the expected shape.
 *
 * A style leaves the count when a script of the template adds one of its
 * classes by name, the same script names another class of its selector, and
 * the other classes of the selector are on an element. `.nav.is-open` leaves
 * when a script that works on `.nav` calls `classList.add('is-open')` and
 * `.nav` is in use. A style whose base class is also unused stays.
 *
 * A style that no rule removes can leave the count by a keep-style comment
 * of the creator (rule `creator-stated`, see `unused-style-adjustments.ts`).
 *
 * The adjusted list is a part of the Designer list: no rule adds a style.
 */
export function adjustUnusedStyles(siteData: unknown, options: AdjustOptions = {}): AdjustedUnusedStyles | null {
	const site = readSiteStyles(siteData);
	if (!site) return null;
	const scripts: ScriptSource[] = [
		...scriptsInSiteData(site.record),
		...(options.publishedScripts || []).map((code) => ({ where: 'script on a published page', code }))
	].map((script) => ({ ...script, code: withoutKeepStyleComments(script.code) }));
	const addedByScript = createRuntimeClassFinder(scripts);
	const removeFramework = options.frameworkClasses === 'remove';

	const classesById = new Map(site.styles.map((style) => [style._id, selectorClasses(style.data.sel).map(unescapeClass)]));
	const elements = new Map<string, string[]>();
	// Elements by their HTML id: the published pages, and the elements that the site data holds.
	const elementsByHtmlId = new Map<string, string[][]>([...(options.publishedElementIds || [])].map(([htmlId, lists]) => [htmlId, [...lists]]));
	for (const key of ['symbols', 'domNodes'] as const) {
		for (const node of Array.isArray(site.record[key]) ? (site.record[key] as { _id?: unknown; classes?: unknown; data?: { attr?: { id?: unknown } } }[]) : []) {
			if (node && typeof node._id === 'string' && Array.isArray(node.classes)) {
				const classes = node.classes.flatMap((id) => (typeof id === 'string' ? classesById.get(id) || [] : []));
				elements.set(node._id, classes);
				const htmlId = node.data?.attr?.id;
				if (typeof htmlId === 'string' && htmlId && classes.length > 0) elementsByHtmlId.set(htmlId, [...(elementsByHtmlId.get(htmlId) || []), classes]);
			}
		}
	}
	/** The id of an element that the script selects and that has all these classes. One element must have them all. */
	const selectedById = (ids: string[], classes: string[]) => ids.find((id) => (elementsByHtmlId.get(id) || []).some((onElement) => classes.every((name) => onElement.includes(name))));
	const addedByInteraction = interactionClassChanges(site.record, {
		classesOf: (id) => [...(classesById.get(id) || [])],
		classesOnElement: (id) => elements.get(id) || null
	});
	const inPropertyDefault = propertyDefaultStyleIds(site.record.symbols);
	// The text also needs the parent styles of a combo class that it has.
	const parentOfStyle = new Map<string, string>();
	for (const style of site.styles) {
		for (const child of Array.isArray(style.data.children) ? style.data.children : []) parentOfStyle.set(child, style._id);
	}
	for (const id of [...inPropertyDefault]) {
		let parent = parentOfStyle.get(id);
		for (let depth = 0; parent !== undefined && depth < 20 && !inPropertyDefault.has(parent); depth++) {
			inPropertyDefault.add(parent);
			parent = parentOfStyle.get(parent);
		}
	}

	const designer: UnusedStyle[] = [];
	const adjusted: UnusedStyle[] = [];
	const removed: RemovedUnusedStyle[] = [];
	const frameworkUtility: string[] = [];
	const keepLimit = options.keepStyleLimit ?? DEFAULT_KEEP_STYLE_LIMIT;
	// The comment can be in the site data, or in a script of a published page (an embed on a page that is not loaded).
	const keepComments = keepLimit > 0
		? keepStyleComments([...customCodeInSiteData(site.record), ...(options.publishedScripts || []).map((code) => ({ where: 'script on a published page', code }))])
		: [];
	const statedNames = new Set(keepComments.flatMap((comment) => (comment.style ? [comment.style] : [])));
	/** Stated styles that no rule removed, by name. Two styles can have one name. */
	const statedStyles = new Map<string, UnusedStyle[]>();
	const knownUnused = new Set<string>();
	const count = (style: UnusedStyle) => {
		const framework = frameworkOfUtilityClasses(style.classes);
		if (framework && removeFramework) {
			removed.push({ style: selectorOf(style), rule: 'framework-utility-class', className: style.classes[style.classes.length - 1], evidence: framework });
			return;
		}
		if (framework) frameworkUtility.push(selectorOf(style));
		adjusted.push(style);
	};
	for (const block of site.unused) {
		const style = toUnusedStyle(block);
		designer.push(style);
		const rawClasses = selectorClasses(block.data.sel);
		const added = style.classes.map((name) => addedByScript(name));
		// The classes that no script adds must be on an element already, and
		// the script must name one of them: it then works on that element.
		const fixed = rawClasses.filter((_, index) => !added[index]);
		const fixedNames = style.classes.filter((_, index) => !added[index]);
		// When scripts add every class of the selector, one script must add
		// them all: two scripts that each add one class to another element
		// do not make the combination.
		const oneScriptAddsAll = fixedNames.length === 0 && added[0] !== null && added[0].scripts.some((code) => added.every((evidence) => evidence !== null && evidence.scripts.includes(code)));
		let byId: string | undefined;
		const hit = added.findIndex((evidence) => {
			if (evidence === null) return false;
			if (fixedNames.length === 0) return oneScriptAddsAll;
			if (fixedNames.some((name) => evidence.names(name))) return true;
			// The script names no class of the element: it can select it by id.
			byId = selectedById(evidence.ids(), fixedNames);
			return byId !== undefined;
		});
		if (hit >= 0) {
			if (fixed.length === 0 || site.usedClassSets.some((used) => fixed.every((name) => used.has(name)))) {
				const evidence = added[hit]!;
				removed.push({
					style: selectorOf(style),
					rule: 'script-adds-class',
					className: style.classes[hit],
					evidence: `${evidence.where}: ${evidence.snippet}${byId ? ` (the script selects #${byId}, an element with the other classes)` : ''}`
				});
				continue;
			}
		}
		// An interaction adds one class of the selector to an element that
		// has all the other classes.
		const change = addedByInteraction.find((entry) => style.classes.includes(entry.added) && style.classes.every((name) => name === entry.added || entry.targetClasses.has(name)));
		if (change) {
			const target = [...change.targetClasses].map((name) => `.${name}`).join('');
			removed.push({ style: selectorOf(style), rule: 'interaction-adds-class', className: change.added, evidence: `an interaction adds ${change.added} to ${target}` });
			continue;
		}
		if (inPropertyDefault.has(block._id)) {
			removed.push({ style: selectorOf(style), rule: 'component-default-uses-class', className: style.classes[style.classes.length - 1], evidence: 'the default text of a component property has this class' });
			continue;
		}
		if (statedNames.has(selectorOf(style))) {
			// No element can have a `_w-` class, so no code adds this style.
			if (style.classes.some(isDefaultClassName)) {
				knownUnused.add(selectorOf(style));
			} else if (removeFramework && frameworkOfUtilityClasses(style.classes)) {
				// The framework rule takes this style off the count, so the comment uses no place of the limit.
			} else {
				statedStyles.set(selectorOf(style), [...(statedStyles.get(selectorOf(style)) || []), style]);
				continue;
			}
		}
		count(style);
	}
	// The comments in their order: the first ones up to the limit are accepted.
	const creatorStated: CreatorStatedStyles = { limit: keepLimit, accepted: [], notAccepted: [] };
	const notCountedByRule = new Set(removed.map((entry) => entry.style));
	for (const comment of keepComments) {
		const styles = comment.style ? statedStyles.get(comment.style) : undefined;
		if (styles && creatorStated.accepted.length < keepLimit) {
			creatorStated.accepted.push(comment.style!);
			for (const style of styles) {
				removed.push({ style: selectorOf(style), rule: 'creator-stated', className: style.classes[style.classes.length - 1], evidence: `the creator stated this style with a keep-style comment (${comment.where}); the check did not verify it` });
			}
			continue;
		}
		for (const style of styles || []) count(style);
		creatorStated.notAccepted.push({
			value: comment.value,
			reason: styles ? 'over-limit' : comment.style === null ? 'not-one-style' : knownUnused.has(comment.style) ? 'known-unused' : notCountedByRule.has(comment.style) ? 'already-not-counted' : 'not-on-clean-up-list'
		});
	}
	designer.sort(byName);
	adjusted.sort(byName);
	removed.sort((a, b) => a.style.localeCompare(b.style));
	frameworkUtility.sort();
	const defaultClass = adjusted.filter((style) => style.classes.some(isDefaultClassName)).map(selectorOf);
	return { designer, adjusted, removed, frameworkUtility, defaultClass, creatorStated, stylesChecked: site.stylesChecked };
}

/** What a run does when the preview link is expired. `note` is the behavior before 2026-11-30. */
export type ExpiredLinkPolicy = 'note' | 'block';

export interface UnusedStylesPolicy {
	expiredLink: ExpiredLinkPolicy;
	frameworkClasses: FrameworkClassPolicy;
	/**
	 * The limit of the check of the published pages (a run with no preview
	 * link): more styles than this is an error. That list is not the
	 * Designer list, so it has its own limit.
	 */
	publishedLimit: number;
	/**
	 * The largest number of styles that a creator can state with keep-style
	 * comments. `0` turns the comment off.
	 */
	keepStyleLimit: number;
}

/** The limit of the published-page check when no setting gives one. */
export const DEFAULT_PUBLISHED_UNUSED_STYLES_LIMIT = 10;

export const DEFAULT_UNUSED_STYLES_POLICY: UnusedStylesPolicy = { expiredLink: 'note', frameworkClasses: 'count', publishedLimit: DEFAULT_PUBLISHED_UNUSED_STYLES_LIMIT, keepStyleLimit: DEFAULT_KEEP_STYLE_LIMIT };

/**
 * The policy from the worker settings `UNUSED_STYLES_EXPIRED_LINK_POLICY`
 * (`note` or `block`), `UNUSED_STYLES_FRAMEWORK_CLASSES` (`count` or
 * `remove`) and `UNUSED_STYLES_PUBLISHED_LIMIT` (a whole number from 0 to
 * 1000; `0` blocks on any style) and `UNUSED_STYLES_KEEP_COMMENT_LIMIT` (a
 * whole number from 0 to 50; `0` turns the keep-style comment off). Any other
 * value, and no value, gives the default.
 */
export function unusedStylesPolicyFromEnv(env: unknown): UnusedStylesPolicy {
	const settings = (env || {}) as { UNUSED_STYLES_EXPIRED_LINK_POLICY?: unknown; UNUSED_STYLES_FRAMEWORK_CLASSES?: unknown; UNUSED_STYLES_PUBLISHED_LIMIT?: unknown; UNUSED_STYLES_KEEP_COMMENT_LIMIT?: unknown };
	const wholeNumber = (value: unknown) => (typeof value === 'string' && /^\d{1,4}$/.test(value.trim()) ? Number(value.trim()) : NaN);
	const limit = wholeNumber(settings.UNUSED_STYLES_PUBLISHED_LIMIT);
	const keepLimit = wholeNumber(settings.UNUSED_STYLES_KEEP_COMMENT_LIMIT);
	return {
		expiredLink: settings.UNUSED_STYLES_EXPIRED_LINK_POLICY === 'block' ? 'block' : 'note',
		frameworkClasses: settings.UNUSED_STYLES_FRAMEWORK_CLASSES === 'remove' ? 'remove' : 'count',
		publishedLimit: limit >= 0 && limit <= 1000 ? limit : DEFAULT_PUBLISHED_UNUSED_STYLES_LIMIT,
		keepStyleLimit: keepLimit >= 0 && keepLimit <= 50 ? keepLimit : DEFAULT_KEEP_STYLE_LIMIT
	};
}

/** The alt text answer of the preview-link check. */
export interface PreviewLinkAltText {
	/** Title of the page that was read. */
	pageTitle: string;
	imagesChecked: number;
	imagesWithoutAlt: number;
	/** One line for each image, to find it in the Designer. */
	locations: string[];
	blocking: boolean;
}

function altTextOfSiteData(siteData: unknown, block: boolean): PreviewLinkAltText | undefined {
	try {
		const result = auditDesignerAltText(siteData);
		if (!result) return undefined;
		return { pageTitle: result.pageTitle, imagesChecked: result.imagesChecked, imagesWithoutAlt: result.missing.length, locations: describeImagesWithoutAlt(result.missing), blocking: block && result.missing.length > 0 };
	} catch {
		return undefined;
	}
}

/** The answer of the preview-link check for a caller with no site crawl. */
export type PreviewLinkUnusedStyles =
	| {
		status: 'checked';
		/** Number of styles on the adjusted list. The block reads this number. */
		count: number;
		/** The adjusted list. */
		unusedStyles: string[];
		/** The Clean up list, as the Designer gives it. */
		designerCount: number;
		designerUnusedStyles: string[];
		removedStyles: RemovedUnusedStyle[];
		frameworkUtilityStyles: string[];
		/** Counted styles with a `_w-` class: a combo class with the name of a Webflow element class. */
		defaultClassStyles: string[];
		/** The keep-style comments of the creator. `removedStyles` has each accepted style with the rule `creator-stated`. */
		creatorStated: CreatorStatedStyles;
		stylesChecked: number;
		threshold: number;
		blocking: boolean;
		/**
		 * Images with no alt text that are not set as decorative, from the same site data (the Home page and the
		 * components on it). Absent when the data has no page in the shape that check knows. Its `blocking` is
		 * separate from the `blocking` of the unused styles, and it is true only when the worker variable
		 * `ALT_TEXT_DESIGNER_BLOCK` turns the block on.
		 */
		altText?: PreviewLinkAltText;
	}
	| {
		status: 'unavailable';
		reason: 'invalid_preview_link' | 'not_configured' | 'site_data_unavailable';
		/** Why the site data did not load. Only `expired` means the link is dead. */
		cause?: SiteDataFailure | 'unknown_shape';
		/** True only when the policy is `block`, for an expired link or for a link that is not a preview link. */
		blocking: boolean;
	};

/**
 * The Clean up list for a preview link, with no crawl of the published site.
 * The submission form has the preview link and no Designer session, so it
 * asks this. `unavailable` is "no answer", not "clean": the caller must not
 * block on it, unless `blocking` is true (an expired link or a link that is
 * not a preview link, and the policy asks for a new link).
 */
export async function checkUnusedStylesByPreviewLink(previewUrl: unknown, pathTemplate: unknown, policy: UnusedStylesPolicy = DEFAULT_UNUSED_STYLES_POLICY, altTextBlock = false): Promise<PreviewLinkUnusedStyles> {
	const link = parsePreviewLink(previewUrl);
	// Not a preview link at all (for example the address of the Designer,
	// with no `preview=` token): nobody can open the site with it, so the
	// policy for an expired link covers it too.
	if (!link) return { status: 'unavailable', reason: 'invalid_preview_link', blocking: policy.expiredLink === 'block' };
	if (!pathTemplate) return { status: 'unavailable', reason: 'not_configured', blocking: false };
	const answer = await loadPreviewSiteData(link, pathTemplate);
	if (!answer.ok) {
		if (answer.cause === 'not_configured') return { status: 'unavailable', reason: 'not_configured', blocking: false };
		return { status: 'unavailable', reason: 'site_data_unavailable', cause: answer.cause, blocking: answer.cause === 'expired' && policy.expiredLink === 'block' };
	}
	const result = adjustUnusedStyles(answer.data, { frameworkClasses: policy.frameworkClasses, keepStyleLimit: policy.keepStyleLimit });
	if (!result) return { status: 'unavailable', reason: 'site_data_unavailable', cause: 'unknown_shape', blocking: false };
	const unusedStyles = result.adjusted.map(selectorOf);
	const altText = altTextOfSiteData(answer.data, altTextBlock);
	return {
		status: 'checked',
		count: unusedStyles.length,
		unusedStyles,
		designerCount: result.designer.length,
		designerUnusedStyles: result.designer.map(selectorOf),
		removedStyles: result.removed,
		frameworkUtilityStyles: result.frameworkUtility,
		defaultClassStyles: result.defaultClass,
		creatorStated: result.creatorStated,
		stylesChecked: result.stylesChecked,
		threshold: DESIGNER_UNUSED_STYLES_BLOCK_THRESHOLD,
		blocking: unusedStyles.length > DESIGNER_UNUSED_STYLES_BLOCK_THRESHOLD,
		...(altText ? { altText } : {})
	};
}

const MAX_LISTED = 40;

function listed(names: string[]): string {
	const shown = names.slice(0, MAX_LISTED);
	const more = names.length - shown.length;
	return `${shown.join(', ')}${more > 0 ? `, and ${more} more` : ''}`;
}

/**
 * The finding for the Designer source. The count and the severity come from
 * the adjusted list. `details` keeps both lists and each removed style with
 * its rule, so a reviewer can see what the count left out.
 */
export function generateDesignerUnusedStyleIssues(result: AdjustedUnusedStyles): ValidationIssue[] {
	const names = result.adjusted.map(selectorOf);
	const removedBy = (...rules: RemovedUnusedStyle['rule'][]) => result.removed.filter((entry) => rules.includes(entry.rule)).map((entry) => entry.style);
	const byCode = removedBy('script-adds-class', 'interaction-adds-class');
	const byDefault = removedBy('component-default-uses-class');
	const byFramework = removedBy('framework-utility-class');
	const byCreator = removedBy('creator-stated');
	const { limit: keepLimit, notAccepted } = result.creatorStated;
	const refusal = {
		'not-one-style': 'the value must be the full name of one style',
		'not-on-clean-up-list': 'the Clean up list does not have this style',
		'known-unused': 'no code can add this style',
		'over-limit': `more than ${keepLimit} styles are stated`
	} as const;
	const refused = notAccepted.flatMap((entry) => (entry.reason === 'already-not-counted' ? [] : [`"${entry.value}" (${refusal[entry.reason]})`]));
	const notCounted = [
		byCode.length > 0 ? `${byCode.length} style(s) on the Clean up list are not counted, because a script or an interaction of the template adds the class in the browser: ${listed(byCode)}.` : '',
		byDefault.length > 0 ? `${byDefault.length} style(s) on the Clean up list are not counted, because the default text of a component property uses the class: ${listed(byDefault)}.` : '',
		byFramework.length > 0 ? `${byFramework.length} framework utility style(s) on the Clean up list are not counted: ${listed(byFramework)}.` : '',
		byCreator.length > 0 ? `${byCreator.length} style(s) on the Clean up list are not counted, because a keep-style comment in the custom code states that code of the template uses the style: ${listed(byCreator)}. The check did not verify this. A reviewer checks each stated style.` : '',
		refused.length > 0 ? `${refused.length} keep-style comment(s) were not accepted: ${listed(refused)}.` : ''
	].filter(Boolean).join(' ');
	const keep = byCode.length + byDefault.length + byCreator.length > 0;
	const howToState = keepLimit > 0
		? ` If code of your template adds one of these styles in the browser, you can state it: write one comment for each style in the custom code of the site, inside a <script> or <style> tag, for example /* keep-style: .card.is-open */. Use the full name of the style from this list. You can state at most ${keepLimit} styles, and a reviewer checks each one.`
		: '';
	const details = {
		unusedStyles: names,
		designerUnusedStyles: result.designer.map(selectorOf),
		removedStyles: result.removed,
		frameworkUtilityStyles: result.frameworkUtility,
		defaultClassStyles: result.defaultClass,
		creatorStated: result.creatorStated,
		stylesChecked: result.stylesChecked,
		source: 'designer'
	};
	if (names.length === 0) {
		if (result.removed.length === 0) return [];
		return [{
			id: 'unused-styles-not-counted',
			category: 'Content & Accessibility',
			severity: 'info',
			message: `${result.removed.length} style(s) on the Clean up list are not counted as unused`,
			description: `The Designer's "Clean up" list has ${result.designer.length} style(s). ${notCounted} Do not delete these styles.`,
			details
		}];
	}
	const defaultClassNote = result.defaultClass.length > 0
		? ` ${result.defaultClass.length} of these styles ${result.defaultClass.length === 1 ? 'has' : 'have'} a class that starts with "_w-" (${listed(result.defaultClass.slice(0, 3))}). A combo class with the name of a Webflow element class (w-input, w-button, w-form, w-select) gets that name. No element can have it, so the style does nothing: it is safe to delete.`
		: '';
	return [{
		id: 'unused-styles',
		category: 'Content & Accessibility',
		severity: names.length > DESIGNER_UNUSED_STYLES_BLOCK_THRESHOLD ? 'error' : 'warning',
		message: `${names.length} style(s) are not used on any element`,
		description: `A template must have no unused styles. The Designer's "Clean up" list has these classes and combo classes, and no element on a page or in a component uses them: ${listed(names)}.${defaultClassNote}${notCounted ? ` ${notCounted}` : ''}`,
		howToFix: `Open the Style selectors panel, select "Clean up", and delete the unused styles.${keep ? ' Clean up also lists the styles that are not counted. Keep those: clear their check boxes before you delete.' : ''} Then run the Validator again.${howToState}`,
		details
	}];
}

/**
 * The finding for a preview link that the check cannot use, when the policy
 * asks for a new link.
 * @param notALink The link is not a preview link (it has no token). The default is an expired link.
 */
export function expiredPreviewLinkIssue(notALink = false): ValidationIssue {
	if (notALink) {
		return {
			id: 'unused-styles-preview-link-invalid',
			category: 'Content & Accessibility',
			severity: 'error',
			message: 'The preview link sent with this run is not a Webflow preview link, so the unused styles check could not read the Designer',
			description: 'The value sent with this run was not read as a preview link. A preview link starts with https://preview.webflow.com/preview/ and has "preview=" followed by 32 letters a to f or digits. The site name in the path uses only lowercase letters, digits, and hyphens. Other parameters, such as UTM parameters, are allowed. The unused styles check reads the Designer\'s "Clean up" list through that link.',
			howToFix: 'In the Designer, select Share, copy the preview link without changes, and paste it in the Validator. Then run the Validator again.'
		};
	}
	return {
		id: 'unused-styles-preview-link-expired',
		category: 'Content & Accessibility',
		severity: 'error',
		message: 'The preview link is expired, so the unused styles check could not read the Designer',
		description: 'The Webflow preview link of this template does not load. The unused styles check reads the Designer\'s "Clean up" list through that link.',
		howToFix: 'In the Designer, select Share, copy a new preview link, and send it with the submission. Then run the Validator again.'
	};
}
