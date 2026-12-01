/**
 * Rules that take a style off the count of the unused styles check. The
 * Designer's "Clean up" list stays as it is; these rules give a second,
 * adjusted list and name each style they remove.
 *
 * `script-adds-class`: the Designer cannot see a class that the template's
 * own script adds in the browser (`is-open`, `is-active`). The rule accepts
 * only a call that adds the class by its name. A class in a variable, or a
 * class that a script only reads or removes, stays on the list. For a combo
 * class, the same script must also name another class of the selector: a
 * script that adds `active` to one element says nothing about `.card.active`
 * (measured 2026-11-30: 1 of 21 removed styles was wrong without this). A
 * script that selects its element by id names no class: then the element
 * with that id must have the other classes. Element ids come from the
 * published pages of a full run and from the elements in the site data.
 *
 * `interaction-adds-class`: a Webflow interaction can add or toggle a class
 * on its target (`is-open` on `.lightbox`). The Designer counts the class
 * that the interaction adds as used, but it lists the combo style
 * `.lightbox.is-open`, because no element has both classes before the
 * interaction runs. The rule reads the interaction: the class it adds and the
 * classes of its target.
 *
 * `component-default-uses-class`: the default value of a component property
 * can be rich text with a class on a span. The Designer lists that class,
 * but the published page shows the text with it.
 *
 * `framework-utility-class`: a named list of framework utility classes. These
 * styles are in fact unused, so the rule is off unless the policy turns it on.
 *
 * `creator-stated`: no rule can see every script pattern (a class in a
 * variable, a helper function, an element that a script selects on a page
 * that the site data does not hold). The creator can state that code uses a
 * style with a marked comment in the custom code of the template:
 * `/* keep-style: .reel.is-pin *\/`. The check does not verify the
 * statement. So only a style on the Clean up list can be stated, the number
 * of stated styles has a limit, the value must be the full name of one
 * style (no wildcard), and the result names each stated style for the
 * reviewer.
 */

export type UnusedStyleRule = 'script-adds-class' | 'interaction-adds-class' | 'component-default-uses-class' | 'framework-utility-class' | 'creator-stated';

/** What to do with a framework utility class that the Designer lists. */
export type FrameworkClassPolicy = 'count' | 'remove';

export interface RuntimeClassEvidence {
	/** Where the script is: site or page custom code, or an embed. */
	where: string;
	/** The call that adds the class, cut short. */
	snippet: string;
	/** True when the script that adds the class also has this other class name. */
	names(otherClass: string): boolean;
	/** The element ids that a script that adds the class selects: `#hero` in a string, or `getElementById('hero')`. */
	ids(): string[];
	/** Each script that adds the class. Two classes that one script adds can be on one element. */
	scripts: string[];
}

export interface ScriptSource {
	where: string;
	code: string;
}

const MAX_SCRIPT_CHARS = 2_000_000;
const SNIPPET_BEFORE = 30;
const SNIPPET_AFTER = 30;
/** A script that changes a class list in any way. */
const CHANGES_CLASSES = /classList\s*\.\s*(?:add|toggle|replace)\b|\.(?:addClass|toggleClass)\s*\(|className\s*(?:\+?=|:)|setAttribute\(\s*["']class["']|class=\\?["']/;

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A string in script text: the quote, then the text to the same quote on the same line. */
const STRING_LITERAL = /(["'`])((?:\\.|(?!\1)[^\\\n]){1,300})\1/g;

/**
 * The ids of the elements that a selector selects: an id in the last
 * compound of each part of the selector list. `#hero` and `div#hero.on`
 * select the element with the id. `a[href="#hero"]` selects a link, and
 * `#hero .card` selects an element inside: neither selects `#hero`.
 */
export function idsThatSelectorTargets(selector: string): string[] {
	const ids: string[] = [];
	// An attribute value can hold a `#`, a space or a comma.
	for (const part of selector.replace(/\[[^\]]*\]/g, '').split(',')) {
		const last = part.trim().split(/[\s>+~]+/).pop() || '';
		for (const match of last.matchAll(/#([A-Za-z][\w-]*)/g)) ids.push(match[1]);
	}
	return ids;
}

/** Script bodies in a piece of HTML. JSON blocks cannot change a class list. */
export function scriptsInHtml(html: unknown, where: string): ScriptSource[] {
	if (typeof html !== 'string' || !html.includes('<script')) return [];
	const scripts: ScriptSource[] = [];
	for (const match of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)) {
		if (/type=["']?[^"'>]*json/i.test(match[1]) || !match[2].trim()) continue;
		scripts.push({ where, code: match[2] });
	}
	return scripts;
}

/**
 * The custom code that the Designer's site data holds: site head and footer
 * code, page head and footer code, and code embeds in components and on the
 * loaded page. Embeds on the other pages are not in the site data.
 */
export function scriptsInSiteData(siteData: Record<string, unknown>): ScriptSource[] {
	const scripts: ScriptSource[] = [
		...scriptsInHtml(siteData.customCodeSiteHead, 'site head code'),
		...scriptsInHtml(siteData.customCodeSitePostBody, 'site footer code')
	];
	for (const page of Array.isArray(siteData.pages) ? (siteData.pages as Record<string, unknown>[]) : []) {
		if (!page || typeof page !== 'object') continue;
		scripts.push(...scriptsInHtml(page.head, 'page head code'), ...scriptsInHtml(page.postBody, 'page footer code'));
	}
	const walk = (value: unknown, where: string, depth: number): void => {
		if (typeof value === 'string') {
			scripts.push(...scriptsInHtml(value, where));
		} else if (value && typeof value === 'object' && depth < 8) {
			for (const child of Object.values(value)) walk(child, where, depth + 1);
		}
	};
	for (const [key, where] of [['symbols', 'code embed in a component'], ['domNodes', 'code embed on a page']] as const) {
		for (const node of Array.isArray(siteData[key]) ? (siteData[key] as { data?: unknown }[]) : []) walk(node?.data, where, 0);
	}
	return scripts;
}

/**
 * The largest number of styles that a creator can state with keep-style
 * comments on one site. Measured 2026-11-30 on 286 sites: the rules missed a
 * style that code adds on 4 sites, at most 2 styles on one site. The limit
 * covers each measured case.
 */
export const DEFAULT_KEEP_STYLE_LIMIT = 2;

/** One `keep-style` comment in the custom code. */
export interface KeepStyleComment {
	/** The text after `keep-style:`, cut short. */
	value: string;
	/** The style, `.reel.is-pin`, or `null` when the value is not the name of one style. */
	style: string | null;
	/** Where the comment is: site or page custom code, or an embed. */
	where: string;
}

const KEEP_STYLE_COMMENT = /\/\*\s*keep-style\s*:([^\n]{0,300}?)\*\//gi;
/** One class or one combo class, written in full: `.card` or `.card.is-open`. No wildcard, no list, no descendant. */
const ONE_STYLE = /^(?:\.[^\s.*,>+~:()\[\]{}"'`<&;\\]+)+$/;
const MAX_KEEP_STYLE_COMMENTS = 200;

/**
 * The `keep-style` comments in a list of code texts, in the order of the
 * texts. One style is given once.
 */
export function keepStyleComments(sources: ScriptSource[]): KeepStyleComment[] {
	const comments: KeepStyleComment[] = [];
	const seen = new Set<string>();
	for (const source of sources) {
		if (typeof source.code !== 'string' || !/keep-style/i.test(source.code)) continue;
		for (const match of source.code.matchAll(KEEP_STYLE_COMMENT)) {
			// The full value names the style. Only the text for the result is cut short.
			const full = match[1].trim();
			if (seen.has(full) || comments.length >= MAX_KEEP_STYLE_COMMENTS) continue;
			seen.add(full);
			comments.push({ value: full.slice(0, 120), style: ONE_STYLE.test(full) ? full : null, where: source.where });
		}
	}
	return comments;
}

/**
 * Script text without the keep-style comments. A comment names the classes
 * of its style, and a name in a comment is not a script that works on the
 * element.
 */
export function withoutKeepStyleComments(code: string): string {
	return /keep-style/i.test(code) ? code.replace(KEEP_STYLE_COMMENT, '') : code;
}

/**
 * Every custom code text that the Designer's site data holds, whole: site
 * head and footer code, page head and footer code, and the text of code
 * embeds. A keep-style comment can be in a `<script>` or in a `<style>`.
 */
export function customCodeInSiteData(siteData: Record<string, unknown>): ScriptSource[] {
	const texts: ScriptSource[] = [];
	const add = (value: unknown, where: string) => {
		if (typeof value === 'string' && /keep-style/i.test(value)) texts.push({ where, code: value });
	};
	add(siteData.customCodeSiteHead, 'site head code');
	add(siteData.customCodeSitePostBody, 'site footer code');
	for (const page of Array.isArray(siteData.pages) ? (siteData.pages as Record<string, unknown>[]) : []) {
		if (!page || typeof page !== 'object') continue;
		add(page.head, 'page head code');
		add(page.postBody, 'page footer code');
	}
	const walk = (value: unknown, where: string, depth: number): void => {
		if (typeof value === 'string') add(value, where);
		else if (value && typeof value === 'object' && depth < 8) {
			for (const child of Object.values(value)) walk(child, where, depth + 1);
		}
	};
	for (const [key, where] of [['symbols', 'code embed in a component'], ['domNodes', 'code embed on a page']] as const) {
		for (const node of Array.isArray(siteData[key]) ? (siteData[key] as { data?: unknown }[]) : []) walk(node?.data, where, 0);
	}
	return texts;
}

/**
 * Finds the classes that a script adds by name.
 * @param scripts Script text. Text that changes no class list is ignored.
 */
export function createRuntimeClassFinder(scripts: ScriptSource[]): (className: string) => RuntimeClassEvidence | null {
	const sources: ScriptSource[] = [];
	let budget = MAX_SCRIPT_CHARS;
	for (const script of scripts) {
		if (!script.code || script.code.length > budget || !CHANGES_CLASSES.test(script.code)) continue;
		budget -= script.code.length;
		sources.push(script);
	}
	const cache = new Map<string, RuntimeClassEvidence | null>();
	return (className: string) => {
		if (cache.has(className)) return cache.get(className)!;
		let found: RuntimeClassEvidence | null = null;
		const holders = sources.filter((script) => script.code.includes(className));
		if (holders.length > 0) {
			const name = escapeRegExp(className);
			// The class as one whole word of a string: 'is-open' or "nav is-open".
			const inString = `["'\`](?:[^"'\`\\n]*\\s)?${name}(?:\\s[^"'\`\\n]*)?["'\`]`;
			const whole = `(?<![\\w-])${name}(?![\\w-])`;
			// The class must be a string argument of the call itself: in
			// add(prefix("is-open")) the string is the argument of another function.
			const patterns = [
				new RegExp(`classList\\s*\\.\\s*(?:add|toggle)\\s*\\([^()]{0,200}?${inString}`, 'g'),
				// replace(old, new) adds only its second class.
				new RegExp(`classList\\s*\\.\\s*replace\\s*\\([^(),]{0,200},[^()]{0,200}?${inString}`, 'g'),
				new RegExp(`\\.(?:addClass|toggleClass)\\s*\\([^()]{0,200}?${inString}`, 'g'),
				new RegExp(`className\\s*\\+?=(?!=)[^;\\n]{0,200}?${inString}`, 'g'),
				new RegExp(`setAttribute\\(\\s*["']class["']\\s*,[^()]{0,200}?${inString}`, 'g'),
				// GSAP: className: "+=is-open"
				new RegExp(`className\\s*:\\s*["'\`][+-]?=?[^"'\`\\n]{0,200}?${whole}`, 'g'),
				// Markup that the script writes: class="card is-open"
				new RegExp(`class=\\\\?["'][^"'<>\\n]{0,200}?${whole}`, 'g')
			];
			// Each script that adds the class. A second script can add the same
			// class to another element, so the caller asks all of them.
			const adding: string[] = [];
			for (const script of holders) {
				let first: RegExpExecArray | null = null;
				for (const pattern of patterns) {
					pattern.lastIndex = 0;
					for (let match = pattern.exec(script.code); match; match = pattern.exec(script.code)) {
						// toggle('is-open', false) only removes the class.
						if (/^\s*,\s*(?:false|!1|0)\s*\)/.test(script.code.slice(match.index + match[0].length, match.index + match[0].length + 16))) continue;
						first = match;
						break;
					}
					if (first) break;
				}
				if (!first) continue;
				adding.push(script.code);
				if (!found) {
					const start = Math.max(0, first.index - SNIPPET_BEFORE);
					const snippet = script.code.slice(start, first.index + first[0].length + SNIPPET_AFTER).replace(/\s+/g, ' ').trim();
					found = {
						where: script.where,
						snippet,
						scripts: adding,
						names: (otherClass) => {
							const other = new RegExp(`(?<![\\w-])${escapeRegExp(otherClass)}(?![\\w-])`);
							return adding.some((code) => other.test(code));
						},
						ids: () => {
							const ids = new Set<string>();
							for (const code of adding) {
								// The whole argument must be one string: `"hero" + suffix` is another id.
								for (const match of code.matchAll(/getElementById\(\s*["'`]([A-Za-z][\w-]*)["'`]\s*\)/g)) ids.add(match[1]);
								// `#hero` in a selector string. A hex color gives an id that no element has.
								for (const match of code.matchAll(STRING_LITERAL)) {
									if (!match[2].includes('#') || match[2].includes('${')) continue;
									// A string that is joined to another one is a part of a selector.
									const before = code.slice(Math.max(0, match.index - 20), match.index).trimEnd();
									const after = code.slice(match.index + match[0].length, match.index + match[0].length + 20).trimStart();
									if (before.endsWith('+') || after.startsWith('+')) continue;
									for (const id of idsThatSelectorTargets(match[2])) ids.add(id);
								}
							}
							return [...ids];
						}
					};
				}
			}
		}
		cache.set(className, found);
		return found;
	};
}

const SIZE = '(?:0|none|tiny|xxsmall|xsmall|small|regular|medium|large|xlarge|xxlarge|huge|xhuge|xxhuge|custom[1-3])';
const SIDE = '(?:top|bottom|left|right|vertical|horizontal)';

/**
 * Framework utility classes, by framework. A style is a framework utility
 * style when each class in its selector is on one list. The list has only
 * utility classes that the framework's starter project ships.
 */
export const FRAMEWORK_UTILITY_CLASSES: Record<string, RegExp[]> = {
	'client-first': [
		new RegExp(`^(?:margin|padding)-${SIDE}$`),
		new RegExp(`^(?:margin|padding|spacer)-${SIZE}$`),
		/^padding-global$/,
		/^padding-section-(?:small|medium|large)$/,
		/^spacing-clean$/,
		/^text-size-(?:tiny|small|regular|medium|large)$/,
		/^text-weight-(?:light|normal|medium|semibold|bold|xbold)$/,
		/^text-style-(?:allcaps|italic|link|muted|nowrap|quote|strikethrough|2lines|3lines)$/,
		/^text-align-(?:left|center|right)$/,
		/^text-color-(?:primary|secondary|alternate|white|black|grey)$/,
		/^background-color-(?:primary|secondary|tertiary|alternate|white|black|grey)$/,
		/^heading-style-h[1-6]$/,
		/^max-width-(?:xxsmall|xsmall|small|medium|large|xlarge|xxlarge|full|full-tablet|full-mobile-landscape|full-mobile-portrait)$/,
		/^container-(?:small|medium|large)$/,
		/^align-center$/,
		/^hide(?:-tablet|-mobile-landscape|-mobile-portrait)?$/,
		/^display-inlineflex$/,
		/^overflow-(?:hidden|auto|visible|scroll)$/,
		/^z-index-[12]$/,
		/^pointer-events-(?:auto|none)$/,
		/^layer$/,
		/^icon-height-(?:small|medium|large)$/,
		/^icon-1x1-(?:small|medium|large)$/,
		/^aspect-ratio-(?:square|portrait|landscape|widescreen)$/,
		/^fs-styleguide_[\w-]+$/
	]
};

/** The framework whose utility list has every one of these classes. */
export function frameworkOfUtilityClasses(classes: string[]): string | null {
	if (classes.length === 0) return null;
	for (const [framework, patterns] of Object.entries(FRAMEWORK_UTILITY_CLASSES)) {
		if (classes.every((name) => patterns.some((pattern) => pattern.test(name)))) return framework;
	}
	return null;
}

/** A class that an interaction adds, and the classes of one target it adds it to. */
export interface InteractionClassChange {
	added: string;
	targetClasses: Set<string>;
}

interface StyleLookup {
	/** Class names of a style's selector, by style ID. */
	classesOf(styleId: string): string[];
	/** Class names on an element, by element ID. */
	classesOnElement(elementId: string): string[] | null;
}

type TargetEntry = [kind?: unknown, value?: unknown, ...rest: unknown[]];

/** Class names in the last part of a CSS selector: `.list .pane.is-big:hover` gives `pane` and `is-big`. */
function classesOfLastCompound(selector: string): string[] {
	// A class inside :not() is one the element must not have, and :nth-child()
	// names a position. Another pseudo-class with an argument (:is, :where,
	// :has) is not read: no answer.
	// An attribute value can hold a dot (`[data-target=".x"]`): it is not a class.
	const positive = selector.replace(/\[[^\]]*\]/g, '').replace(/:(?:not|nth-[a-z-]+)\([^()]*\)/g, '');
	if (/[()]/.test(positive)) return [];
	const last = positive.trim().split(/[\s>+~]+/).pop() || '';
	return [...last.matchAll(/\.((?:\\.|[\w-])+)/g)].map((match) => match[1].replace(/\\(.)/g, '$1'));
}

/** The classes of the elements that one interaction target names, or `null` when the data does not say. */
function targetClassSets(target: unknown, lookup: StyleLookup): Set<string>[] | null {
	if (!Array.isArray(target)) return null;
	const [kind, value] = target as TargetEntry;
	if (kind === 'wf:class' && Array.isArray(value) && value.length > 0) {
		// The IDs are the styles of one element: a class and its combo classes.
		const classes = new Set<string>();
		for (const id of value) if (typeof id === 'string') for (const name of lookup.classesOf(id)) classes.add(name);
		return classes.size > 0 ? [classes] : null;
	}
	if (kind === 'wf:selector' && typeof value === 'string') {
		// `.pane, .tab` names two kinds of element: one class set for each.
		const sets = value.split(',').map((part) => classesOfLastCompound(part)).filter((classes) => classes.length > 0).map((classes) => new Set(classes));
		return sets.length > 0 ? sets : null;
	}
	if (kind === 'wf:inst' && Array.isArray(value)) {
		const elementId = value[value.length - 1];
		const classes = typeof elementId === 'string' ? lookup.classesOnElement(elementId) : null;
		return classes && classes.length > 0 ? [new Set(classes)] : null;
	}
	return null;
}

/**
 * Each class that an interaction of the site adds or toggles, with the
 * classes of the element it works on. A deleted interaction is not read. A
 * target that the data does not describe (an attribute, "any element") gives
 * no entry, so its styles stay on the list.
 */
export function interactionClassChanges(siteData: Record<string, unknown>, lookup: StyleLookup): InteractionClassChange[] {
	const changes: InteractionClassChange[] = [];
	const live = (list: unknown) => (Array.isArray(list) ? (list as Record<string, unknown>[]).filter((entry) => entry && typeof entry === 'object' && entry.deleted !== true) : []);
	// "The trigger element" as a target: the targets of the triggers of each interaction that plays the timeline.
	const triggerTargets = new Map<string, unknown[]>();
	for (const interaction of live(siteData.ix3Interactions)) {
		const targets = (Array.isArray(interaction.triggers) ? interaction.triggers : []).map((trigger) => (Array.isArray(trigger) ? trigger[2] : null)).filter(Boolean);
		for (const id of Array.isArray(interaction.timelineIds) ? interaction.timelineIds : []) {
			if (typeof id === 'string') triggerTargets.set(id, [...(triggerTargets.get(id) || []), ...targets]);
		}
	}
	for (const timeline of live(siteData.ix3Timelines)) {
		for (const action of Array.isArray(timeline.actions) ? (timeline.actions as Record<string, unknown>[]) : []) {
			const change = ((action?.properties as Record<string, unknown> | undefined)?.['wf:class'] as { class?: { operation?: unknown; selectors?: unknown } } | undefined)?.class;
			if (!change || (change.operation !== 'addClass' && change.operation !== 'toggleClass') || !Array.isArray(change.selectors)) continue;
			// The interaction adds the style's own class: the last class of its selector.
			const added = change.selectors.map((id) => (typeof id === 'string' ? lookup.classesOf(id).pop() : undefined)).filter((name): name is string => Boolean(name));
			if (added.length === 0) continue;
			const targets: unknown[] = [];
			for (const target of Array.isArray(action.targets) ? action.targets : []) {
				if (Array.isArray(target) && target[0] === 'wf:trigger-only') targets.push(...(typeof timeline.id === 'string' ? triggerTargets.get(timeline.id) || [] : []));
				else targets.push(target);
			}
			for (const target of targets) {
				for (const targetClasses of targetClassSets(target, lookup) || []) {
					for (const name of added) changes.push({ added: name, targetClasses });
				}
			}
		}
	}
	return changes;
}
