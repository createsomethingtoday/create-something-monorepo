/**
 * The share of color, font size and spacing values that use a Variable
 * (guideline design-systems-14).
 *
 * `styles.static-values-not-linked` lists a static value only when a Variable
 * has the same value. It does not say how much of the template uses
 * Variables. This measure does: it reads the published site stylesheet, which
 * holds each value that the creator set, at each breakpoint and in each state.
 *
 * What counts as one value: one longhand property in one style rule. A
 * shorthand (`padding: 8px 16px`) counts as the sides it sets, because the
 * Style panel has one input for each side.
 *
 * What is not counted:
 * - Webflow's own styles (the default stylesheet and rules on `w-` classes).
 * - A value that cannot be a Variable: zero, `auto`, `inherit`, `initial`,
 *   `unset`, `revert`, `none`, `normal`, `transparent`, `currentcolor`, a
 *   color with no opacity, and a font size keyword.
 * - A font size in `em` units: `1.5em`, and a function with an `em` part such
 *   as `max(14px, .875em)`, `clamp(1em, 2vw, 2em)` or `calc(1em + 2px)`. Such
 *   a size is a ratio of the size of the parent element (a relative type
 *   scale), so a Variable for each ratio is not the aim. `rem`, `px`, `%` and
 *   `vw` font sizes are counted. Spacing in `em` is counted.
 * - Variable definitions and Variable modes.
 *
 * A value uses a Variable when it holds `var(--…)`, also inside `calc()` or
 * `color-mix()`. The stylesheet has no component data: a style in a component
 * counts one time, the same as each other style. A combo class is its own
 * style rule and counts for its own values only.
 *
 * The share is a rough measure, and 100% is not the aim: the guidelines also
 * say "Avoid turning one-off or rarely used values into Variables". Measured
 * on 148 reviewed templates and 252 live templates (2026-11-30): the color
 * share and the font size share separate only the templates with very few
 * linked values, and the spacing share does not separate at all (approved
 * templates have spacing shares from 2% to 100%).
 *
 * The limits are decisions of the Marketplace owner (2026-11-30): a warning
 * for a color or font size share below 80%, a warning for a spacing share
 * below 50%, and a block for a color or font size share below 50%. Spacing
 * never blocks. The block is off in the code. The worker variable
 * `VARIABLE_SHARE_BLOCK` turns it on ("on") and off (each other value, or no
 * variable), so no code change is necessary to stop it.
 */

import type { ValidationIssue } from '../types';
import { parseColor } from './static-style-values';

export type ShareKind = 'color' | 'fontSize' | 'spacing';

export interface ShareCount {
	/** Values that use a Variable. */
	linked: number;
	/** Values that are static. */
	static: number;
	/** `linked / (linked + static)`, 0 to 1. `null` when no value was counted. */
	share: number | null;
}

export interface StaticStyle {
	/** The selector without states, for example ".button.is-dark". */
	style: string;
	static: number;
	/** Up to three examples, for example "padding-top: 12px". */
	examples: string[];
}

export interface VariableShareResult {
	kinds: Record<ShareKind, ShareCount>;
	total: ShareCount;
	/** Variables that the stylesheet defines. */
	variablesDefined: number;
	/** For each kind, the styles with the most static values, largest first. */
	topStaticStyles: Record<ShareKind, StaticStyle[]>;
}

/**
 * The policy for the result. With `block.enabled` false, the result is a
 * warning or a note. The Marketplace owner turns the block on.
 */
export interface VariableSharePolicy {
	/** A share of this kind below the number is a warning. `null`: the kind is reported only. */
	warnBelow: Record<ShareKind, number | null>;
	/**
	 * The block: with `enabled` true, a color share or a font size share below
	 * `below` is a blocking error (the lower of the two shares decides).
	 * Spacing is not part of the block.
	 */
	block: { enabled: boolean; below: number };
	/** A kind with fewer counted values than this is reported only. */
	minValues: number;
}

export const VARIABLE_SHARE_POLICY: VariableSharePolicy = {
	warnBelow: { color: 0.8, fontSize: 0.8, spacing: 0.5 },
	block: { enabled: false, below: 0.5 },
	minValues: 20
};

/** The kinds that the block reads. */
const BLOCK_KINDS: ShareKind[] = ['color', 'fontSize'];
const KINDS: ShareKind[] = ['color', 'fontSize', 'spacing'];
const KIND_NAMES: Record<ShareKind, string> = { color: 'color', fontSize: 'font size', spacing: 'spacing' };

const MAX_LISTED_STYLES = 5;
const SIDES = ['top', 'right', 'bottom', 'left'] as const;
/** The last rule of Webflow's default stylesheet. The site's own rules follow it. */
const DEFAULTS_END = /\.wf-layout-layout\s*\{\s*display:\s*grid;?\s*\}/g;
const GLOBAL_KEYWORDS = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);
const NO_COLOR = new Set([...GLOBAL_KEYWORDS, 'transparent', 'currentcolor', 'none']);
const LINE_STYLES = new Set(['none', 'hidden', 'dotted', 'dashed', 'solid', 'double', 'groove', 'ridge', 'inset', 'outset', 'auto', 'wavy']);
const LINE_WIDTHS = new Set(['thin', 'medium', 'thick', 'from-font']);
const DECORATION_LINES = new Set(['underline', 'overline', 'line-through', 'blink']);
const NUMBER = /^[-+]?(\d*\.)?\d+([a-z%]*)$/i;
const USES_VARIABLE = /var\(\s*--/i;
/** A length in `em`: "1.5em", ".875em", also as a part of `max()` or `calc()`. Not `rem`. */
const EM_LENGTH = /(^|[^a-z0-9.])[-+]?(\d*\.)?\d+em\b/i;

const LONGHANDS: Record<string, ShareKind> = {
	color: 'color',
	'background-color': 'color',
	'outline-color': 'color',
	'text-decoration-color': 'color',
	'-webkit-text-stroke-color': 'color',
	'font-size': 'fontSize',
	'row-gap': 'spacing',
	'column-gap': 'spacing'
};
for (const side of SIDES) {
	LONGHANDS[`border-${side}-color`] = 'color';
	LONGHANDS[`margin-${side}`] = 'spacing';
	LONGHANDS[`padding-${side}`] = 'spacing';
}
const ALIASES: Record<string, string> = { 'grid-row-gap': 'row-gap', 'grid-column-gap': 'column-gap' };

interface Rule {
	selector: string;
	declarations: Array<[string, string]>;
}

/** Style rules in source order, also the rules inside @media, @supports, @container and @layer. */
function parseRules(css: string): Rule[] {
	const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
	const rules: Rule[] = [];
	// Block kinds: 'rules' holds rules (top level, @media), 'style' holds declarations, 'skip' is not read (@font-face, @keyframes).
	const stack: Array<'rules' | 'style' | 'skip'> = ['rules'];
	let current: Rule | null = null;
	let text = '';
	let depth = 0;
	let quote = '';
	const endDeclaration = () => {
		const colon = text.indexOf(':');
		if (current && colon > 0) current.declarations.push([text.slice(0, colon).trim().toLowerCase(), text.slice(colon + 1).trim()]);
		text = '';
	};
	for (let i = 0; i < source.length; i++) {
		const char = source[i];
		if (quote) {
			if (char === '\\') { text += char + (source[i + 1] ?? ''); i++; continue; }
			if (char === quote) quote = '';
			text += char;
			continue;
		}
		if (char === '"' || char === "'") { quote = char; text += char; continue; }
		// `url(data:…;base64,…)` holds a semicolon that does not end the declaration.
		if (char === '(') depth++;
		else if (char === ')') depth = Math.max(0, depth - 1);
		const kind = stack[stack.length - 1];
		if (char === '{' && depth === 0) {
			const head = text.trim();
			text = '';
			if (kind !== 'rules') { stack.push('skip'); continue; }
			if (head.startsWith('@')) {
				stack.push(/^@(?:media|supports|layer|container|document)\b/i.test(head) ? 'rules' : 'skip');
			} else {
				current = { selector: head, declarations: [] };
				rules.push(current);
				stack.push('style');
			}
			continue;
		}
		if (char === '}' && depth === 0) {
			if (kind === 'style') endDeclaration();
			if (stack.length > 1) stack.pop();
			if (kind === 'style') current = null;
			text = '';
			continue;
		}
		if (char === ';' && depth === 0) {
			if (kind === 'style') endDeclaration();
			else text = '';
			continue;
		}
		text += char;
	}
	return rules;
}

/** The parts of a value that white space divides, with `calc(1px + 2px)` as one part. `!important` is removed. */
function tokens(value: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let current = '';
	for (const char of value.replace(/!\s*important\s*$/i, '').trim()) {
		if (char === '(') depth++;
		else if (char === ')') depth = Math.max(0, depth - 1);
		if (/\s/.test(char) && depth === 0) {
			if (current) parts.push(current);
			current = '';
			continue;
		}
		current += char;
	}
	if (current) parts.push(current);
	return parts;
}

function splitSelectorList(selector: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let current = '';
	for (const char of selector) {
		if (char === '(' || char === '[') depth++;
		else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
		if (char === ',' && depth === 0) { parts.push(current); current = ''; continue; }
		current += char;
	}
	parts.push(current);
	return parts.map((part) => part.trim()).filter(Boolean);
}

/** The selector without pseudo-classes and pseudo-elements: one name for a style in all its states. */
function styleName(selector: string): string {
	let result = '';
	for (let i = 0; i < selector.length; i++) {
		if (selector[i] !== ':') { result += selector[i]; continue; }
		while (selector[i + 1] === ':') i++;
		while (i + 1 < selector.length && /[\w-]/.test(selector[i + 1])) i++;
		if (selector[i + 1] === '(') {
			let depth = 0;
			for (i += 1; i < selector.length; i++) {
				if (selector[i] === '(') depth++;
				else if (selector[i] === ')' && --depth === 0) break;
			}
		}
	}
	return result.replace(/\s+/g, ' ').trim();
}

function isPlatformClass(name: string): boolean {
	return name.startsWith('w-') || name.startsWith('wf-') || name.startsWith('-wfp-') || name.startsWith('gm-style');
}

/** A selector that names Webflow's own classes and no class of the site. Element selectors are the site's tag styles. */
function isPlatformSelector(selector: string): boolean {
	const classes = [...selector.replace(/\[[^\]]*\]/g, '').matchAll(/\.(-?[_a-zA-Z -￿\\][\w -￿\\-]*)/g)].map((match) => match[1]);
	return classes.length > 0 && classes.every(isPlatformClass);
}

function isZero(token: string): boolean {
	const match = NUMBER.exec(token);
	return !!match && Number.parseFloat(token) === 0;
}

function isLength(token: string): boolean {
	return NUMBER.test(token) || /^(calc|clamp|min|max)\(/i.test(token);
}

/** The value of each Variable, with links to other Variables followed. */
function variableValues(rules: Rule[]): Map<string, string> {
	const raw = new Map<string, string>();
	for (const rule of rules) {
		for (const [property, value] of rule.declarations) {
			if (property.startsWith('--') && !raw.has(property)) raw.set(property, value);
		}
	}
	const resolve = (value: string, depth = 0): string => {
		const match = /^var\(\s*(--[^,)\s]+)\s*(?:,[^]*)?\)$/.exec(value.trim());
		const next = match ? raw.get(match[1].toLowerCase()) : undefined;
		return next !== undefined && depth < 6 ? resolve(next, depth + 1) : value.trim();
	};
	return new Map([...raw].map(([name, value]) => [name, resolve(value)]));
}

type Entry = { kind: ShareKind; value: string };

const SHORTHAND_SIDES: Record<string, string[]> = {
	margin: SIDES.map((side) => `margin-${side}`),
	padding: SIDES.map((side) => `padding-${side}`),
	'border-color': SIDES.map((side) => `border-${side}-color`),
	gap: ['row-gap', 'column-gap']
};
const SHORTHAND_OF: Record<string, string> = Object.fromEntries(Object.entries(SHORTHAND_SIDES).flatMap(([shorthand, sides]) => sides.map((side) => [side, shorthand])));

/** The four sides that a `margin`, `padding` or `border-color` value sets. */
function sides(parts: string[]): string[] | null {
	if (parts.length < 1 || parts.length > 4) return null;
	const [top, right = top, bottom = top, left = right] = parts;
	return [top, right, bottom, left];
}

/**
 * The longhand values that one declaration sets, for the three kinds.
 * `isColor` says if a `var()` part of a shorthand is a color or a width.
 */
function longhands(property: string, value: string, isColor: (token: string) => boolean): Array<[string, string]> {
	const name = ALIASES[property] ?? property;
	const parts = tokens(value);
	if (parts.length === 0) return [];
	if (LONGHANDS[name]) return [[name, parts.join(' ')]];

	if (name === 'margin' || name === 'padding') {
		const four = sides(parts);
		return four ? SIDES.map((side, index) => [`${name}-${side}`, four[index]] as [string, string]) : [];
	}
	if (name === 'border-color') {
		const four = sides(parts);
		return four ? SIDES.map((side, index) => [`border-${side}-color`, four[index]] as [string, string]) : [];
	}
	if (name === 'gap' || name === 'grid-gap') {
		return parts.length <= 2 ? [['row-gap', parts[0]], ['column-gap', parts[1] ?? parts[0]]] : [];
	}
	if (name === 'background') {
		return parts.length === 1 && isColor(parts[0]) ? [['background-color', parts[0]]] : [];
	}

	// Line shorthands: the color is the part that is not a width and not a line style.
	const line = /^(border|outline|text-decoration)(?:-(top|right|bottom|left))?$/.exec(name);
	if (!line) return [];
	const color = parts.find((part) => {
		const low = part.toLowerCase();
		if (LINE_STYLES.has(low) || LINE_WIDTHS.has(low) || DECORATION_LINES.has(low) || isLength(low)) return false;
		return USES_VARIABLE.test(low) ? isColor(part) : true;
	});
	if (!color) return [];
	if (line[1] === 'border') {
		return (line[2] ? [line[2]] : [...SIDES]).map((side) => [`border-${side}-color`, color] as [string, string]);
	}
	return line[2] ? [] : [[`${line[1]}-color`, color]];
}

/** `null`: the value cannot be a Variable, so it is not counted. */
function judge(kind: ShareKind, value: string): 'linked' | 'static' | null {
	const low = value.toLowerCase();
	if (USES_VARIABLE.test(low)) return 'linked';
	if (kind === 'color') {
		if (NO_COLOR.has(low)) return null;
		const rgba = parseColor(low);
		return rgba && rgba[3] === 0 ? null : 'static';
	}
	// A font size or a space: a number with a unit, or a function of numbers.
	if (isZero(low) || !isLength(low)) return null;
	// A font size in em is a ratio of the parent size, and not a value for a Variable.
	if (kind === 'fontSize' && EM_LENGTH.test(low)) return null;
	return 'static';
}

function shareOf(count: { linked: number; static: number }): ShareCount {
	const all = count.linked + count.static;
	return { ...count, share: all === 0 ? null : count.linked / all };
}

/**
 * The share of color, font size and spacing values that use a Variable, from
 * the text of the published site stylesheet. `null`: the text is not a
 * Webflow site stylesheet, or the site has no value of these three kinds.
 */
export function measureVariableShare(css: string): VariableShareResult | null {
	if (typeof css !== 'string') return null;
	let start = -1;
	for (const match of css.matchAll(DEFAULTS_END)) start = match.index! + match[0].length;
	if (start < 0) return null;

	const rules = parseRules(css.slice(start));
	const values = variableValues(rules);
	const isColor = (token: string): boolean => {
		const low = token.toLowerCase();
		const name = /^var\(\s*(--[^,)\s]+)/.exec(low)?.[1];
		const resolved = name ? values.get(name) : low;
		// A Variable with no definition in the stylesheet: not known, so not a color.
		if (resolved === undefined) return false;
		return parseColor(resolved.toLowerCase()) !== null || /^(color-mix|oklch|oklab|lab|lch|hwb|color)\(/i.test(resolved);
	};

	const counts: Record<ShareKind, { linked: number; static: number }> = {
		color: { linked: 0, static: 0 },
		fontSize: { linked: 0, static: 0 },
		spacing: { linked: 0, static: 0 }
	};
	const byStyle: Record<ShareKind, Map<string, { static: number; examples: string[] }>> = { color: new Map(), fontSize: new Map(), spacing: new Map() };

	for (const rule of rules) {
		const selectors = splitSelectorList(rule.selector);
		if (selectors.length === 0 || selectors.every(isPlatformSelector)) continue;
		// A later declaration of the same longhand replaces the earlier one.
		const entries = new Map<string, Entry>();
		for (const [property, value] of rule.declarations) {
			if (property.startsWith('--')) continue;
			for (const [longhand, part] of longhands(property, value, isColor)) {
				entries.set(longhand, { kind: LONGHANDS[longhand], value: part });
			}
		}
		const statics = new Map<string, Entry>();
		for (const [longhand, entry] of entries) {
			const result = judge(entry.kind, entry.value);
			if (!result) continue;
			counts[entry.kind][result]++;
			if (result === 'static') statics.set(longhand, entry);
		}
		if (statics.size === 0) continue;
		const name = styleName(selectors.find((selector) => !isPlatformSelector(selector)) ?? selectors[0]);
		const listed = new Set<string>();
		for (const [longhand, entry] of statics) {
			const style = byStyle[entry.kind].get(name) ?? { static: 0, examples: [] };
			style.static++;
			byStyle[entry.kind].set(name, style);
			// Four equal sides are one input in the Style panel, so the example has the shorthand name.
			const shorthand = SHORTHAND_OF[longhand];
			const whole = shorthand !== undefined && SHORTHAND_SIDES[shorthand].every((side) => statics.get(side)?.value === entry.value);
			const example = `${whole ? shorthand : longhand}: ${entry.value}`;
			if (listed.has(example)) continue;
			listed.add(example);
			if (style.examples.length < 3 && !style.examples.includes(example)) style.examples.push(example);
		}
	}

	const total = shareOf({
		linked: counts.color.linked + counts.fontSize.linked + counts.spacing.linked,
		static: counts.color.static + counts.fontSize.static + counts.spacing.static
	});
	if (total.share === null) return null;
	return {
		kinds: { color: shareOf(counts.color), fontSize: shareOf(counts.fontSize), spacing: shareOf(counts.spacing) },
		total,
		variablesDefined: values.size,
		topStaticStyles: {
			color: topStyles(byStyle.color),
			fontSize: topStyles(byStyle.fontSize),
			spacing: topStyles(byStyle.spacing)
		}
	};
}

function topStyles(styles: Map<string, { static: number; examples: string[] }>): StaticStyle[] {
	return [...styles]
		.map(([style, data]) => ({ style, ...data }))
		.sort((a, b) => b.static - a.static)
		.slice(0, MAX_LISTED_STYLES);
}

const percent = (count: ShareCount): string => (count.share === null ? 'no values' : `${Math.round(count.share * 100)}% (${count.linked} of ${count.linked + count.static})`);

/**
 * One issue with the share for each kind. A kind below its limit makes the
 * issue a warning, and the issue then names the styles with the most static
 * values of that kind. With the block on, a color or font size share below
 * the block limit makes the issue a blocking error.
 */
export function generateVariableShareIssues(result: VariableShareResult | null, policy: VariableSharePolicy = VARIABLE_SHARE_POLICY): ValidationIssue[] {
	if (!result || result.total.share === null) return [];
	const isBelow = (kind: ShareKind, limit: number | null): boolean => {
		const count = result.kinds[kind];
		return limit !== null && count.share !== null && count.linked + count.static >= policy.minValues && count.share < limit;
	};
	const blocked = policy.block.enabled ? BLOCK_KINDS.filter((kind) => isBelow(kind, policy.block.below)) : [];
	const warned = KINDS.filter((kind) => isBelow(kind, policy.warnBelow[kind]));
	// A block names only the kinds that block. The other low kinds are in the description.
	const named = blocked.length > 0 ? blocked : warned;
	const low = KINDS.filter((kind) => blocked.includes(kind) || warned.includes(kind));
	const severity: ValidationIssue['severity'] = blocked.length > 0 ? 'error' : warned.length > 0 ? 'warning' : 'info';
	const shares = `Color ${percent(result.kinds.color)}, font size ${percent(result.kinds.fontSize)}, spacing ${percent(result.kinds.spacing)}`;
	const styles = low.map((kind) => {
		const list = result.topStaticStyles[kind].map((style) => `${style.style} (${style.static}: ${style.examples.join(', ')})`);
		return ` Styles with the most static ${KIND_NAMES[kind]} values: ${list.join('; ')}.`;
	});
	const names = named.map((kind) => KIND_NAMES[kind]);
	const kindList = names.length > 2 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join(' and ');
	const shareList = named.map((kind) => `${Math.round(result.kinds[kind].share! * 100)}%`).join(', ');
	const minimum = `${Math.round(policy.block.below * 100)}%`;
	const issue: ValidationIssue = {
		id: 'styles.variable-share',
		category: 'Content & Accessibility',
		severity,
		message:
			blocked.length > 0
				? `Too few ${kindList} values use a Variable (${shareList}; the minimum is ${minimum})`
				: warned.length > 0
					? `Few ${kindList} values use a Variable (${shareList})`
					: `${Math.round(result.total.share * 100)}% of color, font size and spacing values use a Variable`,
		description: `Share of values that use a Variable: ${shares}. The count is from the published stylesheet, at all breakpoints. Zero, auto and transparent values are not counted.${styles.join('')}`,
		details: {
			kinds: result.kinds,
			total: result.total,
			variablesDefined: result.variablesDefined,
			topStaticStyles: result.topStaticStyles,
			lowKinds: low,
			blockingKinds: blocked,
			warnBelow: policy.warnBelow,
			block: policy.block,
			source: 'published'
		}
	};
	if (blocked.length > 0) {
		issue.howToFix = `In the Style panel, link the static ${kindList} values in the listed styles to a Variable, until ${minimum} or more of the ${kindList} values use a Variable. Start with values that the template uses more than one time. Publish the site and run the Validator again.`;
	} else if (warned.length > 0) {
		issue.howToFix = 'In the Style panel, link the static values in the listed styles to a Variable. Start with values that the template uses more than one time. A value that the template uses one time can stay static. Publish the site and run the Validator again.';
	}
	return [issue];
}

/**
 * The share issue for a published site, from the site stylesheets that the
 * crawl found. A site has one site stylesheet; with more than one, the first
 * with site styles is read. A stylesheet that does not load gives no issue.
 * `blockEnabled` comes from the worker variable `VARIABLE_SHARE_BLOCK`.
 */
export async function auditVariableShare(stylesheetUrls: Iterable<string>, blockEnabled = false, basePolicy: VariableSharePolicy = VARIABLE_SHARE_POLICY): Promise<ValidationIssue[]> {
	const policy: VariableSharePolicy = { ...basePolicy, block: { ...basePolicy.block, enabled: blockEnabled } };
	try {
		for (const url of stylesheetUrls) {
			const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
			if (!response.ok) continue;
			const result = measureVariableShare(await response.text());
			if (result) return generateVariableShareIssues(result, policy);
		}
	} catch (error) {
		console.warn('Variable share check skipped:', error);
	}
	return [];
}

/** The block is on only when the worker variable `VARIABLE_SHARE_BLOCK` is "on". */
export function variableShareBlockFromEnv(env: unknown): boolean {
	const value = (env as { VARIABLE_SHARE_BLOCK?: unknown } | null | undefined)?.VARIABLE_SHARE_BLOCK;
	return typeof value === 'string' && value.trim().toLowerCase() === 'on';
}
