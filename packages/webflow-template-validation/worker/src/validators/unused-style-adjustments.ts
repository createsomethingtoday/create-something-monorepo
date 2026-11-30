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
 * (measured 2026-11-30: 1 of 21 removed styles was wrong without this).
 *
 * `framework-utility-class`: a named list of framework utility classes. These
 * styles are in fact unused, so the rule is off unless the policy turns it on.
 */

export type UnusedStyleRule = 'script-adds-class' | 'framework-utility-class';

/** What to do with a framework utility class that the Designer lists. */
export type FrameworkClassPolicy = 'count' | 'remove';

export interface RuntimeClassEvidence {
	/** Where the script is: site or page custom code, or an embed. */
	where: string;
	/** The call that adds the class, cut short. */
	snippet: string;
	/** True when the script that adds the class also has this other class name. */
	names(otherClass: string): boolean;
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
			const patterns = [
				new RegExp(`classList\\s*\\.\\s*(?:add|toggle|replace)\\s*\\([^)]{0,200}?${inString}`),
				new RegExp(`\\.(?:addClass|toggleClass)\\s*\\([^)]{0,200}?${inString}`),
				new RegExp(`className\\s*\\+?=(?!=)[^;\\n]{0,200}?${inString}`),
				new RegExp(`setAttribute\\(\\s*["']class["']\\s*,[^)]{0,200}?${inString}`),
				// GSAP: className: "+=is-open"
				new RegExp(`className\\s*:\\s*["'\`][+-]?=?[^"'\`\\n]{0,200}?${whole}`),
				// Markup that the script writes: class="card is-open"
				new RegExp(`class=\\\\?["'][^"'<>\\n]{0,200}?${whole}`)
			];
			search: for (const script of holders) {
				for (const pattern of patterns) {
					const match = pattern.exec(script.code);
					if (!match) continue;
					const start = Math.max(0, match.index - SNIPPET_BEFORE);
					const snippet = script.code.slice(start, match.index + match[0].length + SNIPPET_AFTER).replace(/\s+/g, ' ').trim();
					const code = script.code;
					found = { where: script.where, snippet, names: (otherClass) => new RegExp(`(?<![\\w-])${escapeRegExp(otherClass)}(?![\\w-])`).test(code) };
					break search;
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
