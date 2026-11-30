import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/utils/fetch-utils', async (importOriginal) => ({
	...(await importOriginal<typeof import('../src/utils/fetch-utils')>()),
	fetchHTML: vi.fn()
}));

import { fetchHTML } from '../src/utils/fetch-utils';
import { validateContent } from '../src/validators/content-validator';
import { generateVariableShareIssues, measureVariableShare, VARIABLE_SHARE_POLICY, variableShareBlockFromEnv, type VariableSharePolicy } from '../src/validators/variable-share';

// The start of each site stylesheet: Webflow's default styles, with their own colors and spaces.
const DEFAULTS = 'body{margin:0;color:#333;font-size:14px}.w-button{color:#fff;background-color:#3898ec;padding:9px 15px}.wf-layout-layout{display:grid}';
const VARIABLES = ':root{--ink:#1a1b1f;--brand:var(--blue);--blue:#2563eb;--space-16:16px;--line:1px;--h1:3rem}';
const sheet = (rules: string, variables = VARIABLES) => `${DEFAULTS}.w-layout-grid{grid-row-gap:16px;grid-column-gap:16px}${variables}${rules}`;

const kinds = (css: string) => {
	// No counted value gives no result, which is the same as 0 of 0 for each kind.
	const result = measureVariableShare(css);
	if (!result) return { color: '0/0', fontSize: '0/0', spacing: '0/0' };
	return Object.fromEntries(Object.entries(result.kinds).map(([kind, count]) => [kind, `${count.linked}/${count.linked + count.static}`]));
};

describe('measureVariableShare', () => {
	it('counts linked and static values for each kind', () => {
		const css = sheet(
			'.hero{color:var(--ink);background-color:#fff;font-size:var(--h1);margin-top:var(--space-16);margin-bottom:40px}' +
			'.card{color:#111;font-size:18px}'
		);
		expect(kinds(css)).toEqual({ color: '1/3', fontSize: '1/2', spacing: '1/2' });
		expect(measureVariableShare(css)!.total).toEqual({ linked: 3, static: 4, share: 3 / 7 });
		expect(measureVariableShare(css)!.variablesDefined).toBe(6);
	});

	it('does not count Webflow default styles or rules on platform classes', () => {
		const css = sheet('.w-nav-link{color:#222;padding:20px}.w-dropdown-toggle.w--open{color:#000}.nav-link.w--current{color:#f00}h1{font-size:40px}');
		// Only the site class with a state and the tag style count.
		expect(kinds(css)).toEqual({ color: '0/1', fontSize: '0/1', spacing: '0/0' });
	});

	it('does not count values that cannot be a Variable', () => {
		const css = sheet(
			'.a{color:inherit;background-color:transparent;border-top-color:currentColor;outline-color:#0000;font-size:inherit;' +
			'margin-top:0;margin-right:auto;margin-bottom:0px;padding-top:0%;row-gap:normal;column-gap:12px}'
		);
		expect(kinds(css)).toEqual({ color: '0/0', fontSize: '0/0', spacing: '0/1' });
	});

	it('counts a shorthand as the sides it sets', () => {
		expect(kinds(sheet('.a{padding:8px 16px}'))).toEqual({ color: '0/0', fontSize: '0/0', spacing: '0/4' });
		expect(kinds(sheet('.a{margin:0 auto 24px}'))).toEqual({ color: '0/0', fontSize: '0/0', spacing: '0/1' });
		expect(kinds(sheet('.a{padding:var(--space-16) 0}'))).toEqual({ color: '0/0', fontSize: '0/0', spacing: '2/2' });
		expect(kinds(sheet('.a{gap:var(--space-16) 8px}'))).toEqual({ color: '0/0', fontSize: '0/0', spacing: '1/2' });
		expect(kinds(sheet('.a{border-color:#000 var(--ink)}'))).toEqual({ color: '2/4', fontSize: '0/0', spacing: '0/0' });
	});

	it('reads the color of a border, outline or text decoration shorthand', () => {
		expect(kinds(sheet('.a{border:1px solid #e5e5e5}')).color).toBe('0/4');
		expect(kinds(sheet('.a{border-bottom:1px solid var(--ink)}')).color).toBe('1/1');
		// The Variable is the width, so the shorthand has no color.
		expect(kinds(sheet('.a{border:var(--line) solid}')).color).toBe('0/0');
		expect(kinds(sheet('.a{border:var(--line) solid var(--brand)}')).color).toBe('4/4');
		expect(kinds(sheet('.a{border:0}.b{border:none}')).color).toBe('0/0');
		expect(kinds(sheet('.a{outline:2px solid #2563eb}.b{text-decoration:underline}.c{text-decoration:underline var(--ink)}')).color).toBe('1/2');
		expect(kinds(sheet('.a{background:var(--ink)}.b{background:#fff}.c{background:url(a.png) no-repeat}.d{background:linear-gradient(150deg,#2743e3,#1e34c0)}.e{background:none}')).color).toBe('1/2');
	});

	it('counts one longhand one time in a rule, with both names of a gap', () => {
		expect(kinds(sheet('.a{grid-row-gap:16px;row-gap:16px;grid-column-gap:16px;column-gap:16px}')).spacing).toBe('0/2');
		expect(kinds(sheet('.a{padding:10px;padding-top:var(--space-16)}')).spacing).toBe('1/4');
	});

	it('counts a Variable inside a function as linked, and a function with no Variable as static', () => {
		const css = sheet('.a{font-size:calc(var(--h1) * 2);color:color-mix(in srgb,var(--ink) 50%,transparent);margin-top:calc(100% - 20px);font-size:clamp(1rem,2vw,3rem)!important}');
		expect(kinds(css)).toEqual({ color: '1/1', fontSize: '0/1', spacing: '0/1' });
	});

	it('does not count a font size in em units, also inside a function', () => {
		const css = sheet(
			'.a{font-size:1.5em}.b{font-size:.875em}.c{font-size:max(14px,.6875em)}.d{font-size:clamp(1em,2vw,2em)}.e{font-size:calc(1em + 2px)}' +
			'.f{font-size:1.5rem}.g{font-size:18px}.h{font-size:120%}.i{font-size:4vw}.j{font-size:clamp(1rem,2vw,3rem)}.k{font-size:var(--h1)}'
		);
		// rem, px, % and vw are counted. The five em sizes are left out.
		expect(kinds(css).fontSize).toBe('1/6');
		expect(measureVariableShare(css)!.topStaticStyles.fontSize.map((style) => style.style)).toEqual(['.f', '.g', '.h', '.i', '.j']);
	});

	it('counts a Variable in an em expression as linked, and spacing in em as static', () => {
		expect(kinds(sheet('.a{font-size:calc(var(--h1) + 1em);margin-top:1.5em;padding-left:2rem}'))).toEqual({ color: '0/0', fontSize: '1/1', spacing: '0/2' });
	});

	it('counts each breakpoint and each state, and reads no @font-face or @keyframes', () => {
		const css = sheet(
			'@font-face{font-family:Inter;src:url(data:font/woff2;base64,AAAA)}@keyframes spin{0%{color:#000}to{color:#fff}}' +
			'.title{font-size:var(--h1)}.title:hover{color:#f00}@media screen and (max-width:991px){.title{font-size:32px}}@media screen and (max-width:479px){.title{font-size:24px}}'
		);
		expect(kinds(css)).toEqual({ color: '0/1', fontSize: '1/3', spacing: '0/0' });
	});

	it('does not count Variable definitions and modes', () => {
		const css = sheet('.card{color:var(--ink)}', ':root{--ink:#1a1b1f;--space:16px}.dark-mode{--ink:#fff}@media screen and (max-width:479px){:root{--space:8px}}');
		expect(kinds(css)).toEqual({ color: '1/1', fontSize: '0/0', spacing: '0/0' });
	});

	it('names the styles with the most static values for each kind, with states and breakpoints as one style', () => {
		const css = sheet(
			'.button{color:#fff;background-color:#111;padding:12px 12px 12px 12px}.button:hover{background-color:#333}' +
			'@media screen and (max-width:479px){.button.is-small{font-size:12px}.button{font-size:14px}}.card{color:var(--ink);font-size:13px}.link{color:#00f}'
		);
		const top = measureVariableShare(css)!.topStaticStyles;
		expect(top.color).toEqual([
			{ style: '.button', static: 3, examples: ['color: #fff', 'background-color: #111', 'background-color: #333'] },
			{ style: '.link', static: 1, examples: ['color: #00f'] }
		]);
		// Four equal sides are one example with the shorthand name.
		expect(top.spacing).toEqual([{ style: '.button', static: 4, examples: ['padding: 12px'] }]);
		expect(top.fontSize.map((style) => style.style)).toEqual(['.button.is-small', '.button', '.card']);
	});

	it('lists five styles at most', () => {
		const css = sheet(Array.from({ length: 8 }, (_, i) => `.s${i}{color:#00${i}}`).join(''));
		expect(measureVariableShare(css)!.topStaticStyles.color).toHaveLength(5);
	});

	it('reads a stylesheet that is not minified', () => {
		const css = `${DEFAULTS.replace('.wf-layout-layout{display:grid}', '.wf-layout-layout {\n  display: grid;\n}')}\n\n:root {\n  --ink: #1a1b1f;\n}\n\n.hero {\n  color: var(--ink);\n  padding: 10px 20px;\n}\n`;
		expect(kinds(css)).toEqual({ color: '1/1', fontSize: '0/0', spacing: '0/4' });
	});

	it('gives no result for text that is not a Webflow site stylesheet, or a site with no values', () => {
		expect(measureVariableShare('.hero{color:#000}')).toBeNull();
		expect(measureVariableShare(`${DEFAULTS}.w-layout-grid{grid-row-gap:16px}`)).toBeNull();
		expect(measureVariableShare(undefined as unknown as string)).toBeNull();
	});

	it('counts a site with no Variables as a share of zero', () => {
		const result = measureVariableShare(sheet('.hero{color:#000;font-size:20px}', ''))!;
		expect(result.total).toEqual({ linked: 0, static: 2, share: 0 });
		expect(result.variablesDefined).toBe(0);
	});
});

/** A site with `linked` and `fixed` values of each kind: [color, font size, spacing]. */
function site(linked: [number, number, number], fixed: [number, number, number]): string {
	const names = ['color', 'font-size', 'margin-top'];
	const values = [['var(--ink)', '#123456'], ['var(--h1)', '20px'], ['var(--space-16)', '24px']];
	let rules = '';
	names.forEach((property, kind) => {
		for (let i = 0; i < linked[kind]; i++) rules += `.l${kind}-${i}{${property}:${values[kind][0]}}`;
		for (let i = 0; i < fixed[kind]; i++) rules += `.f${kind}-${i}{${property}:${values[kind][1]}}`;
	});
	return sheet(rules);
}

describe('generateVariableShareIssues', () => {
	const issue = (css: string, policy?: VariableSharePolicy) => generateVariableShareIssues(measureVariableShare(css), policy)[0];
	const BLOCK_ON: VariableSharePolicy = { ...VARIABLE_SHARE_POLICY, block: { ...VARIABLE_SHARE_POLICY.block, enabled: true } };

	it('is a note when each share is at or above its limit', () => {
		const result = issue(site([16, 16, 15], [4, 4, 15]));
		expect(result).toMatchObject({ id: 'styles.variable-share', severity: 'info', category: 'Content & Accessibility' });
		expect(result.message).toBe('67% of color, font size and spacing values use a Variable');
		expect(result.description).toContain('Color 80% (16 of 20), font size 80% (16 of 20), spacing 50% (15 of 30)');
		expect(result.description).not.toContain('Styles with the most');
		expect(result.howToFix).toBeUndefined();
		expect(result.details?.lowKinds).toEqual([]);
	});

	it('is a warning that names the styles when a color or font size share is below 80%', () => {
		const result = issue(site([15, 20, 20], [5, 0, 0]));
		expect(result.severity).toBe('warning');
		expect(result.message).toBe('Few color values use a Variable (75%)');
		expect(result.description).toContain('Styles with the most static color values: .f0-0 (1: color: #123456); ');
		expect(result.description).not.toContain('static font size values');
		expect(result.howToFix).toContain('link the static values in the listed styles to a Variable');
		expect(result.details).toMatchObject({ lowKinds: ['color'], blockingKinds: [], source: 'published', block: { enabled: false, below: 0.5 } });
	});

	it('is a warning when the spacing share is below 50%', () => {
		const result = issue(site([20, 20, 14], [0, 0, 16]));
		expect(result).toMatchObject({ severity: 'warning', message: 'Few spacing values use a Variable (47%)' });
		expect(result.description).toContain('Styles with the most static spacing values: .f2-0 (1: margin-top: 24px); ');
		expect(issue(site([20, 20, 15], [0, 0, 15])).severity).toBe('info');
	});

	it('names each kind that is below its limit', () => {
		expect(issue(site([1, 1, 0], [19, 19, 30])).message).toBe('Few color, font size and spacing values use a Variable (5%, 5%, 0%)');
	});

	it('does not warn for a kind with fewer than 20 values', () => {
		expect(issue(site([0, 20, 0], [19, 0, 0])).severity).toBe('info');
		expect(issue(site([0, 20, 0], [20, 0, 0])).severity).toBe('warning');
	});

	it('never blocks with the default policy, also at a share of zero', () => {
		expect(issue(site([0, 0, 0], [50, 50, 50])).severity).toBe('warning');
		expect(VARIABLE_SHARE_POLICY.block).toEqual({ enabled: false, below: 0.5 });
		expect(VARIABLE_SHARE_POLICY.warnBelow).toEqual({ color: 0.8, fontSize: 0.8, spacing: 0.5 });
	});

	it('blocks a color or font size share below 50% when the block is on', () => {
		const color = issue(site([9, 20, 20], [11, 0, 0]), BLOCK_ON);
		expect(color).toMatchObject({ severity: 'error', message: 'Too few color values use a Variable (45%; the minimum is 50%)' });
		expect(color.howToFix).toContain('until 50% or more of the color values use a Variable');
		expect(color.details?.blockingKinds).toEqual(['color']);
		expect(issue(site([20, 9, 20], [0, 11, 0]), BLOCK_ON).message).toBe('Too few font size values use a Variable (45%; the minimum is 50%)');
		expect(issue(site([9, 0, 20], [11, 20, 0]), BLOCK_ON).message).toBe('Too few color and font size values use a Variable (45%, 0%; the minimum is 50%)');
	});

	it('does not block at 50% or above, and a low kind with a block names the blocking kind only', () => {
		expect(issue(site([10, 20, 20], [10, 0, 0]), BLOCK_ON).severity).toBe('warning');
		const mixed = issue(site([9, 15, 20], [11, 5, 0]), BLOCK_ON);
		expect(mixed.message).toBe('Too few color values use a Variable (45%; the minimum is 50%)');
		// The font size share is below the warning limit, so its styles are listed too.
		expect(mixed.details?.lowKinds).toEqual(['color', 'fontSize']);
		expect(mixed.description).toContain('static font size values');
	});

	it('never blocks for spacing, and never for a kind with fewer than 20 values', () => {
		expect(issue(site([20, 20, 0], [0, 0, 50]), BLOCK_ON).severity).toBe('warning');
		expect(issue(site([0, 20, 20], [19, 0, 0]), BLOCK_ON).severity).toBe('info');
	});

	it('gives no issue without a result', () => {
		expect(generateVariableShareIssues(null)).toEqual([]);
	});
});

describe('Variable share in the content crawl', () => {
	const SITE = 'https://example-template.webflow.io';
	const SHEET = 'https://cdn.prod.website-files.com/0123456789abcdef01234567/css/site.webflow.shared.abc.css';
	const HTML = `<!doctype html><html><head><title>Page</title><link href="${SHEET}" rel="stylesheet"/></head><body><div class="hero"></div></body></html>`;

	function serve(css: string, status = 200) {
		vi.mocked(fetchHTML).mockImplementation(async (url: string) => {
			if (new URL(url).pathname !== '/') throw new Error('HTTP 404: Not Found');
			return { html: HTML, status: 200, headers: { 'content-type': 'text/html' }, size: HTML.length, loadTime: 0 };
		});
		vi.stubGlobal('fetch', vi.fn(async () => new Response(css, { status })));
	}
	const shareIssue = async () => (await validateContent(SITE, [])).issues.find((issue) => issue.id === 'styles.variable-share');

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('reports the share from the site stylesheet', async () => {
		serve(site([2, 20, 5], [28, 0, 5]));
		const issue = await shareIssue();
		expect(issue).toMatchObject({ severity: 'warning', message: 'Few color values use a Variable (7%)' });
		expect(issue?.details?.kinds.spacing).toEqual({ linked: 5, static: 5, share: 0.5 });
	});

	it('does not block without the worker variable, and a request cannot turn the block on', async () => {
		serve(site([2, 20, 20], [28, 0, 0]));
		const fromRequest = await validateContent(SITE, [], { variableShareBlock: 'on' } as never);
		expect(fromRequest.issues.find((issue) => issue.id === 'styles.variable-share')?.severity).toBe('warning');
		expect((await shareIssue())?.severity).toBe('warning');
	});

	it('blocks when the worker turns the block on', async () => {
		serve(site([2, 20, 20], [28, 0, 0]));
		const result = await validateContent(SITE, [], { variableShareBlock: true });
		expect(result.issues.find((issue) => issue.id === 'styles.variable-share')).toMatchObject({
			severity: 'error',
			message: 'Too few color values use a Variable (7%; the minimum is 50%)'
		});
	});

	it('reads the worker variable: only "on" turns the block on', () => {
		expect(variableShareBlockFromEnv({ VARIABLE_SHARE_BLOCK: 'on' })).toBe(true);
		expect(variableShareBlockFromEnv({ VARIABLE_SHARE_BLOCK: ' ON ' })).toBe(true);
		for (const env of [{ VARIABLE_SHARE_BLOCK: 'off' }, { VARIABLE_SHARE_BLOCK: 'true' }, { VARIABLE_SHARE_BLOCK: true }, {}, undefined, null]) {
			expect(variableShareBlockFromEnv(env)).toBe(false);
		}
	});

	it('reports nothing when the stylesheet does not load', async () => {
		serve('', 500);
		expect(await shareIssue()).toBeUndefined();
	});
});
