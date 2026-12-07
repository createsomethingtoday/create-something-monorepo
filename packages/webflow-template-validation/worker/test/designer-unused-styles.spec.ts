import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	adjustUnusedStyles,
	checkUnusedStylesByPreviewLink,
	expiredPreviewLinkIssue,
	fetchPreviewSiteData,
	findUnusedStylesInSiteData,
	generateDesignerUnusedStyleIssues,
	loadPreviewSiteData,
	parsePreviewLink,
	previewSiteDataUrl,
	unusedStylesPolicyFromEnv
} from '../src/validators/designer-unused-styles';
import { generateUnusedStyleIssues } from '../src/validators/unused-styles';

const TOKEN = '0123456789abcdef0123456789abcdef';
// A stand-in: the real path is the worker secret PREVIEW_SITE_DATA_PATH.
const PATH = '/site-data/{site}?preview={token}';
const LINK = { siteSlug: 'my-template', token: TOKEN };
const PAGE = 'page-home';
let nextId = 0;
const id = () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`;

function style(sel: string, extra: { children?: string[]; onPage?: boolean; id?: string } = {}) {
	return {
		_id: extra.id ?? id(),
		data: { type: 'class', name: sel, sel, comb: sel.lastIndexOf('.') > 0 ? '&' : '', children: extra.children ?? [], affects: extra.onPage ? { [PAGE]: 1 } : {} }
	};
}

function site(blocks: ReturnType<typeof style>[], rest: Record<string, unknown> = {}) {
	return { styles: { blocks: [{ _id: 'default-body', data: { type: 'tag', name: 'body', sel: 'body', children: [], affects: {} } }, ...blocks] }, pages: [{ _id: PAGE }], domNodes: [], symbols: [], ...rest };
}

const names = (data: unknown) => findUnusedStylesInSiteData(data)?.unused.map((entry) => entry.classes.join('.'));

describe('parsePreviewLink', () => {
	it('reads the site and token from a Webflow preview link', () => {
		expect(parsePreviewLink(`https://preview.webflow.com/preview/my-template?utm_medium=preview_link&preview=${TOKEN}&workflow=preview`)).toEqual({ siteSlug: 'my-template', token: TOKEN });
	});

	it('rejects every other host, scheme and shape', () => {
		for (const value of [
			`https://example.com/preview/my-template?preview=${TOKEN}`,
			`https://preview.webflow.com.example.com/preview/my-template?preview=${TOKEN}`,
			`http://preview.webflow.com/preview/my-template?preview=${TOKEN}`,
			`https://user@preview.webflow.com/preview/my-template?preview=${TOKEN}`,
			`https://preview.webflow.com/preview/my-template/../../api?preview=${TOKEN}`,
			'https://preview.webflow.com/preview/my-template?preview=short',
			'https://my-template.webflow.io/',
			'',
			undefined,
			42
		]) {
			expect(parsePreviewLink(value)).toBeNull();
		}
	});
});

describe('findUnusedStylesInSiteData', () => {
	it('lists a class that no page, element or component uses', () => {
		expect(names(site([style('.hero', { onPage: true }), style('.old')]))).toEqual(['old']);
	});

	it('counts a class on a component element as used', () => {
		const footer = style('.footer');
		expect(names(site([style('.hero', { onPage: true }), footer], { symbols: [{ _id: id(), classes: [footer._id] }] }))).toEqual([]);
	});

	it('counts a class that only an interaction target names as used', () => {
		const open = style('.is-open');
		expect(names(site([style('.hero', { onPage: true }), open], { interactions: { targets: [['wf:class', [open._id]]] } }))).toEqual([]);
	});

	it('lists a class that only a deleted interaction names', () => {
		const price = style('.pricing-price');
		const live = style('.is-shown');
		const data = site([style('.hero', { onPage: true }), price, live], {
			ix3Timelines: [
				{ id: 't-1', deleted: true, actions: [{ targets: [['wf:class', [price._id]]] }] },
				{ id: 't-2', deleted: false, actions: [{ targets: [['wf:class', [live._id]]] }] }
			],
			ix3Interactions: [{ id: 'i-1', deleted: true, triggers: [['wf:click', {}, ['wf:class', [price._id]]]] }]
		});
		expect(names(data)).toEqual(['pricing-price']);
	});

	it('lists a second style with the selector of a style that only an interaction names', () => {
		const target = style('.social-row');
		const data = site([style('.hero', { onPage: true }), target, style('.social-row')], { ix3Timelines: [{ id: 't-1', deleted: false, actions: [{ targets: [['wf:class', [target._id]]] }] }] });
		// The interaction keeps its own target in use. No element has the class.
		expect(names(data)).toEqual(['social-row']);
	});

	it('counts the parent of a combo class that only an interaction names as used', () => {
		const combo = style('.plus.is-open');
		const data = site([style('.hero', { onPage: true }), style('.plus', { children: [combo._id] }), combo], { interactions: { targets: [['wf:class', [combo._id]]] } });
		expect(names(data)).toEqual([]);
	});

	it('lists a class that only the default rich text of a component property has', () => {
		const sub = style('.footer-sub');
		const used = style('.footer');
		const data = site([style('.hero', { onPage: true }), sub, used], {
			symbols: [{
				_id: id(),
				classes: [used._id],
				dataType: JSON.stringify({ styleBlockIds: [sub._id] }),
				data: { sym: { root: true, defaultData: JSON.stringify({ styleBlockIds: [sub._id] }) } }
			}]
		});
		expect(names(data)).toEqual(['footer-sub']);
	});

	it('counts the parent of a used combo class as used', () => {
		const combo = style('.card.is-dark', { onPage: true });
		expect(names(site([style('.card', { children: [combo._id] }), combo]))).toEqual([]);
	});

	it('lists an unused combo class when its parent is used', () => {
		const combo = style('.card.is-dark');
		expect(names(site([style('.card', { children: [combo._id], onPage: true }), combo]))).toEqual(['card.is-dark']);
	});

	it('counts a global class as used when a used combo class has its name', () => {
		expect(names(site([style('.nav-link.gap-8', { onPage: true }), style('.gap-8')]))).toEqual([]);
	});

	it('counts a second style with the selector of a used style as used', () => {
		expect(names(site([style('.avatar-row', { onPage: true }), style('.avatar-row')]))).toEqual([]);
	});

	it('counts the same combo classes in a different order as used', () => {
		expect(names(site([style('.text.uppercase.white', { onPage: true }), style('.text.white.uppercase')]))).toEqual([]);
	});

	it('reads an older style whose ID is its class name', () => {
		const data = site([style('.hero', { onPage: true }), style('.utility-wrap', { id: 'utility-wrap' }), style('.wrap', { id: 'wrap' })], {
			interactions: { targets: [['wf:class', ['utility-wrap']]] }
		});
		expect(names(data)).toEqual(['wrap']);
	});

	it('gives no answer for data in an unknown shape', () => {
		expect(findUnusedStylesInSiteData(null)).toBeNull();
		expect(findUnusedStylesInSiteData({ styles: {} })).toBeNull();
		expect(findUnusedStylesInSiteData({ ...site([style('.hero', { onPage: true })]), pages: [] })).toBeNull();
		// No style in use at all: the usage data is missing, not the usage.
		expect(findUnusedStylesInSiteData(site([style('.a'), style('.b')]))).toBeNull();
	});
});

describe('generateUnusedStyleIssues with the Designer source', () => {
	it('names the Clean up list and keeps the block threshold', () => {
		const few = findUnusedStylesInSiteData(site([style('.hero', { onPage: true }), style('.old')]))!;
		const [warning] = generateUnusedStyleIssues(few, 0, 'designer');
		expect(warning).toMatchObject({ id: 'unused-styles', severity: 'warning', details: { unusedStyles: ['.old'], source: 'designer' } });
		expect(warning.description).toContain('Clean up');

		const many = findUnusedStylesInSiteData(site([style('.hero', { onPage: true }), ...Array.from({ length: 11 }, (_, i) => style(`.old-${i}`))]))!;
		expect(generateUnusedStyleIssues(many, 0, 'designer')[0].severity).toBe('error');
	});
});

describe('fetchPreviewSiteData', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('asks only the Webflow preview host and gives null for an expired link', async () => {
		const fetchMock = vi.fn(async () => new Response('Not found', { status: 404 }));
		vi.stubGlobal('fetch', fetchMock);
		expect(await fetchPreviewSiteData(LINK, PATH)).toBeNull();
		expect(fetchMock.mock.calls[0][0]).toBe(`https://preview.webflow.com/site-data/my-template?preview=${TOKEN}`);
	});

	it('does not ask anything without the path secret, or with a path that names a host', async () => {
		const fetchMock = vi.fn(async () => Response.json({}));
		vi.stubGlobal('fetch', fetchMock);
		for (const path of [undefined, '', '/site-data/{site}', 'https://example.com/{site}?preview={token}', '//example.com/{site}?preview={token}', '/\\example.com/{site}?preview={token}', '@example.com/{site}?preview={token}']) {
			expect(previewSiteDataUrl(LINK, path)).toBeNull();
			expect(await fetchPreviewSiteData(LINK, path)).toBeNull();
		}
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('uses only fetch options that Cloudflare Workers accept, and does not follow a redirect', async () => {
		const fetchMock = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://example.com/' } }));
		vi.stubGlobal('fetch', fetchMock);
		expect(await fetchPreviewSiteData(LINK, PATH)).toBeNull();
		expect(fetchMock).toHaveBeenCalledTimes(1);
		// Workers throw on `redirect: 'error'`.
		expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].redirect).toBe('manual');
	});

	it('gives null when the answer is not JSON', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => new Response('<html></html>', { status: 200 })));
		expect(await fetchPreviewSiteData(LINK, PATH)).toBeNull();
	});

	it('returns the parsed site data', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => Response.json({ styles: { blocks: [] } })));
		expect(await fetchPreviewSiteData(LINK, PATH)).toEqual({ styles: { blocks: [] } });
	});
});

describe('checkUnusedStylesByPreviewLink', () => {
	const PREVIEW = `https://preview.webflow.com/preview/my-template?preview=${TOKEN}`;
	const serve = (data: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(data), { status })));

	it('gives the list and blocks on any counted style', async () => {
		serve(site([style('.hero', { onPage: true }), ...Array.from({ length: 11 }, (_, index) => style(`.old-${index}`))]));
		const result = await checkUnusedStylesByPreviewLink(PREVIEW, PATH);
		expect(result).toMatchObject({ status: 'checked', count: 11, threshold: 0, blocking: true });
		expect(result.status === 'checked' && result.unusedStyles[0]).toBe('.old-0');
		serve(site([style('.hero', { onPage: true }), style('.old')]));
		expect(await checkUnusedStylesByPreviewLink(PREVIEW, PATH)).toMatchObject({ status: 'checked', count: 1, threshold: 0, blocking: true });
	});

	it('does not block on a clean site, or when every listed style is added by code', async () => {
		serve(site([style('.hero', { onPage: true })]));
		expect(await checkUnusedStylesByPreviewLink(PREVIEW, PATH)).toMatchObject({ status: 'checked', count: 0, blocking: false });
		serve(site([style('.nav', { onPage: true }), style('.nav.is-open')], { customCodeSitePostBody: '<script>document.querySelector(".nav").classList.add("is-open")</script>' }));
		expect(await checkUnusedStylesByPreviewLink(PREVIEW, PATH)).toMatchObject({ status: 'checked', designerCount: 1, count: 0, blocking: false });
	});

	it('adds the images with no alt text, with a block of its own', async () => {
		const images = {
			pageId: 'home',
			pages: [{ _id: 'home', title: 'Home' }],
			files: [{ _id: 'asset-1', origFileName: 'hero.avif' }],
			domNodes: [
				{ _id: 'n1', type: 'Image', classes: [], children: [], data: { attr: { alt: '__wf_reserved_inherit' }, img: { id: 'asset-1' } } },
				{ _id: 'n2', type: 'Image', classes: [], children: [], data: { attr: { alt: '__wf_reserved_decorative' }, img: { id: 'asset-1' } } }
			]
		};
		serve(site([style('.hero', { onPage: true })], images));
		const result = await checkUnusedStylesByPreviewLink(PREVIEW, PATH, undefined, true);
		// The unused styles do not block; the alt text does.
		expect(result).toMatchObject({ status: 'checked', count: 0, blocking: false });
		expect(result.status === 'checked' && result.altText).toEqual({
			pageTitle: 'Home',
			imagesChecked: 2,
			imagesWithoutAlt: 1,
			locations: ['Page "Home" — image (hero.avif) uses the alt text of its asset, and the asset has none'],
			blocking: true
		});

		serve(site([style('.hero', { onPage: true })], { ...images, domNodes: [images.domNodes[1]] }));
		const clean = await checkUnusedStylesByPreviewLink(PREVIEW, PATH, undefined, true);
		expect(clean.status === 'checked' && clean.altText).toMatchObject({ imagesWithoutAlt: 0, locations: [], blocking: false });

		// Without the worker's block setting the answer lists the images and does not block.
		serve(site([style('.hero', { onPage: true })], images));
		const listed = await checkUnusedStylesByPreviewLink(PREVIEW, PATH);
		expect(listed.status === 'checked' && listed.altText).toMatchObject({ imagesWithoutAlt: 1, blocking: false });
	});

	it('names the counted styles that have a Webflow element class name', async () => {
		serve(site([style('.field', { onPage: true }), style('.field._w-input'), style('.old')]));
		expect(await checkUnusedStylesByPreviewLink(PREVIEW, PATH)).toMatchObject({ status: 'checked', count: 2, defaultClassStyles: ['.field._w-input'], blocking: true });
	});

	it('gives no answer for a bad link, a worker with no path, and an expired link', async () => {
		const fetchMock = vi.fn(async () => new Response('', { status: 404 }));
		vi.stubGlobal('fetch', fetchMock);
		expect(await checkUnusedStylesByPreviewLink('https://example.com/preview/x?preview=' + TOKEN, PATH)).toEqual({ status: 'unavailable', reason: 'invalid_preview_link', blocking: false });
		expect(await checkUnusedStylesByPreviewLink(PREVIEW, undefined)).toEqual({ status: 'unavailable', reason: 'not_configured', blocking: false });
		expect(fetchMock).not.toHaveBeenCalled();
		expect(await checkUnusedStylesByPreviewLink(PREVIEW, PATH)).toEqual({ status: 'unavailable', reason: 'site_data_unavailable', cause: 'expired', blocking: false });
	});

	it('blocks on an expired link only when the policy asks for it, and never on a rate limit', async () => {
		const block = { expiredLink: 'block', frameworkClasses: 'count', publishedLimit: 10, keepStyleLimit: 3 } as const;
		vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
		expect(await checkUnusedStylesByPreviewLink(PREVIEW, PATH, block)).toEqual({ status: 'unavailable', reason: 'site_data_unavailable', cause: 'expired', blocking: true });
		vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 429 })));
		expect(await checkUnusedStylesByPreviewLink(PREVIEW, PATH, block)).toEqual({ status: 'unavailable', reason: 'site_data_unavailable', cause: 'rate_limited', blocking: false });
		serve({ styles: {} });
		expect(await checkUnusedStylesByPreviewLink(PREVIEW, PATH, block)).toEqual({ status: 'unavailable', reason: 'site_data_unavailable', cause: 'unknown_shape', blocking: false });
		// A link with no token is not a preview link: the policy covers it.
		expect(await checkUnusedStylesByPreviewLink('https://preview.webflow.com/preview/my-template', PATH, block)).toEqual({ status: 'unavailable', reason: 'invalid_preview_link', blocking: true });
		expect(await checkUnusedStylesByPreviewLink(PREVIEW, undefined, block)).toEqual({ status: 'unavailable', reason: 'not_configured', blocking: false });
	});

	it('keeps the Designer list and counts the adjusted list', async () => {
		const olds = Array.from({ length: 10 }, (_, index) => style(`.old-${index}`));
		serve(site([style('.nav', { onPage: true }), style('.nav.is-open'), style('.faq.is-open'), ...olds], {
			customCodeSitePostBody: '<script>document.querySelector(".nav").classList.toggle("is-open")</script>'
		}));
		const result = await checkUnusedStylesByPreviewLink(PREVIEW, PATH);
		// The script adds `is-open` to `.nav`, so 11 of the 12 listed styles
		// are counted; `.faq.is-open` stays, because `.faq` is unused.
		expect(result).toMatchObject({ status: 'checked', designerCount: 12, count: 11, blocking: true });
		expect(result.status === 'checked' && result.removedStyles).toEqual([
			{ style: '.nav.is-open', rule: 'script-adds-class', className: 'is-open', evidence: expect.stringMatching(/^site footer code: .*classList\.toggle\("is-open"\)$/) }
		]);
		expect(result.status === 'checked' && result.designerUnusedStyles).toContain('.nav.is-open');
		expect(result.status === 'checked' && result.unusedStyles).not.toContain('.nav.is-open');
	});
});

describe('loadPreviewSiteData', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('names the cause when the site data does not load', async () => {
		for (const [status, cause] of [[404, 'expired'], [429, 'rate_limited'], [500, 'request_failed'], [302, 'request_failed']] as const) {
			vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status })));
			expect(await loadPreviewSiteData(LINK, PATH)).toEqual({ ok: false, cause });
		}
		vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network'); }));
		expect(await loadPreviewSiteData(LINK, PATH)).toEqual({ ok: false, cause: 'request_failed' });
		expect(await loadPreviewSiteData(LINK, undefined)).toEqual({ ok: false, cause: 'not_configured' });
	});

	it('calls a 404 of the site data expired only when the preview page of the link is dead too', async () => {
		const answer = (siteData: number, page: number | 'throw') => vi.fn(async (url: string, init?: RequestInit) => {
			if (init?.method === 'HEAD') {
				if (page === 'throw') throw new Error('network');
				return new Response(null, { status: page });
			}
			expect(url).toContain('/site-data/');
			return new Response('Not found', { status: siteData });
		});
		// Both dead: expired.
		vi.stubGlobal('fetch', answer(404, 404));
		expect(await loadPreviewSiteData(LINK, PATH)).toEqual({ ok: false, cause: 'expired' });
		// The page opens (Waymark: HTTP 200 for the bare and the UTM link) and the site data does not: not the creator's link.
		const fetchMock = answer(404, 200);
		vi.stubGlobal('fetch', fetchMock);
		expect(await loadPreviewSiteData(LINK, PATH)).toEqual({ ok: false, cause: 'request_failed' });
		const head = fetchMock.mock.calls.find((call) => (call[1] as RequestInit | undefined)?.method === 'HEAD')!;
		expect(head[0]).toBe(`https://preview.webflow.com/preview/my-template?preview=${TOKEN}`);
		// Unknown page answer or a failed probe: do not call the link dead.
		vi.stubGlobal('fetch', answer(404, 500));
		expect(await loadPreviewSiteData(LINK, PATH)).toEqual({ ok: false, cause: 'request_failed' });
		vi.stubGlobal('fetch', answer(404, 'throw'));
		expect(await loadPreviewSiteData(LINK, PATH)).toEqual({ ok: false, cause: 'request_failed' });
		// A policy of block never blocks on a link that opens.
		vi.stubGlobal('fetch', answer(404, 200));
		const block = { expiredLink: 'block', frameworkClasses: 'count', publishedLimit: 10, keepStyleLimit: 3 } as const;
		expect(await checkUnusedStylesByPreviewLink(`https://preview.webflow.com/preview/my-template?utm_source=x&preview=${TOKEN}`, PATH, block)).toEqual({ status: 'unavailable', reason: 'site_data_unavailable', cause: 'request_failed', blocking: false });
	});
});

describe('adjustUnusedStyles', () => {
	const base = () => [style('.hero', { onPage: true }), style('.nav', { onPage: true })];
	const removedBy = (data: unknown, options?: Parameters<typeof adjustUnusedStyles>[1]) => adjustUnusedStyles(data, options)!.removed.map((entry) => `${entry.style} ${entry.rule}`);

	it('removes a style when a script of the template adds its class by name', () => {
		for (const call of [
			'el.classList.add("is-open")',
			"el.classList.toggle('is-open', open)",
			'$(el).addClass("nav is-open")',
			'el.className += " is-open"',
			'el.setAttribute("class", "nav is-open")',
			'gsap.to(el, { className: "+=is-open" })',
			'box.innerHTML = \'<div class="nav is-open"></div>\''
		]) {
			const code = `const el = document.querySelector(".nav"); ${call}`;
			const data = site([...base(), style('.nav.is-open')], { customCodeSitePostBody: `<script>${code}</script>` });
			expect(removedBy(data), code).toEqual(['.nav.is-open script-adds-class']);
			expect(adjustUnusedStyles(data)!.adjusted).toEqual([]);
		}
	});

	it('keeps a style when the script only reads, removes or compares the class', () => {
		for (const call of [
			'el.classList.remove("is-open")',
			'if (el.classList.contains("is-open")) run()',
			'document.querySelector(".nav.is-open")',
			'if (el.className === "is-open") run()',
			'const OPEN = "is-open"; el.classList.add(OPEN)',
			'const prefix = (name) => "js-" + name; el.classList.add(prefix("is-open"))',
			'$(el).addClass(prefix("is-open"))',
			'el.classList.add("is-open-wide")'
		]) {
			const code = `const el = document.querySelector(".nav"); ${call}`;
			const data = site([...base(), style('.nav.is-open')], { customCodeSitePostBody: `<script>${code}</script>` });
			expect(removedBy(data), code).toEqual([]);
		}
	});

	it('keeps a combo class when the script that adds the class does not name its base class', () => {
		// The script adds `active` to the list wrapper, not to the card.
		const code = 'document.querySelector(".list").classList.toggle("active"); document.querySelector(".nav-card_body")';
		const data = site([...base(), style('.nav.active'), style('.nav-card.active')], { customCodeSitePostBody: `<script>${code}</script>` });
		expect(removedBy(data)).toEqual([]);
	});

	it('keeps a style when the call only removes the class: replace(old, new) and toggle(name, false)', () => {
		for (const call of ['el.classList.replace("is-open", "is-closed")', 'el.classList.toggle("is-open", false)', 'el.classList.toggle("is-open",!1)', '$(el).toggleClass("is-open", false)']) {
			const data = site([...base(), style('.nav.is-open')], { customCodeSitePostBody: `<script>const el = document.querySelector(".nav"); ${call}</script>` });
			expect(removedBy(data), call).toEqual([]);
		}
		// The second class of replace() is added, and a later call that adds the class counts.
		const replaced = site([...base(), style('.nav.is-closed')], { customCodeSitePostBody: '<script>document.querySelector(".nav").classList.replace("is-open", "is-closed")</script>' });
		expect(removedBy(replaced)).toEqual(['.nav.is-closed script-adds-class']);
		const both = site([...base(), style('.nav.is-open')], { customCodeSitePostBody: '<script>const el = document.querySelector(".nav"); el.classList.toggle("is-open", false); el.classList.toggle("is-open", true)</script>' });
		expect(removedBy(both)).toEqual(['.nav.is-open script-adds-class']);
	});

	it('reads each script that adds the class, not only the first one', () => {
		const data = site([...base(), style('.nav.is-open')], {
			customCodeSiteHead: '<script>document.querySelector(".menu").classList.add("is-open")</script>',
			customCodeSitePostBody: '<script>document.querySelector(".nav").classList.add("is-open")</script>'
		});
		expect(removedBy(data)).toEqual(['.nav.is-open script-adds-class']);
	});

	it('removes a combo class when the script selects its element by id and that element has the other classes', () => {
		const reel = style('.reel', { onPage: true });
		const code = 'var el = document.querySelector("#stage"); el.classList.add("is-pin")';
		const data = site([...base(), reel, style('.reel.is-pin')], { customCodeSitePostBody: `<script>${code}</script>` });
		// Without the published pages, nothing says which element has the id.
		expect(removedBy(data)).toEqual([]);
		// A full run has the element ids of the published pages.
		const full = adjustUnusedStyles(data, { publishedElementIds: new Map([['stage', [['reel', 'section']]]]) })!;
		expect(full.removed).toMatchObject([{ style: '.reel.is-pin', rule: 'script-adds-class', className: 'is-pin' }]);
		expect(full.removed[0].evidence).toContain('the script selects #stage');
		// getElementById is read too.
		const byGet = site([...base(), reel, style('.reel.is-pin')], { customCodeSitePostBody: '<script>document.getElementById("stage").classList.add("is-pin")</script>' });
		expect(removedBy(byGet, { publishedElementIds: new Map([['stage', [['reel']]]]) })).toEqual(['.reel.is-pin script-adds-class']);
		// The element with the id has other classes: the style stays.
		expect(removedBy(data, { publishedElementIds: new Map([['stage', [['other']]]]) })).toEqual([]);
		// No element has the id (a hex color in a string looks like an id).
		const color = site([...base(), reel, style('.reel.is-pin')], { customCodeSitePostBody: '<script>el.style.color = "#stage"; el.classList.add("is-pin")</script>' });
		expect(removedBy(color, { publishedElementIds: new Map([['hero', [['reel']]]]) })).toEqual([]);
	});

	it('reads an id only when the selector selects the element with that id', () => {
		const card = style('.card', { onPage: true });
		const ids = { publishedElementIds: new Map([['hero', [['card']]]]) };
		const withCode = (code: string) => site([...base(), card, style('.card.is-open')], { customCodeSitePostBody: `<script>${code}</script>` });
		// A link to #hero is not the element #hero.
		expect(removedBy(withCode(`document.querySelector('a[href="#hero"]').classList.add("is-open")`), ids)).toEqual([]);
		// An element inside #hero is not the element #hero.
		expect(removedBy(withCode('document.querySelector("#hero .title").classList.add("is-open")'), ids)).toEqual([]);
		expect(removedBy(withCode('document.querySelector("#hero > span").classList.add("is-open")'), ids)).toEqual([]);
		// The element itself, also with a tag, in a list, or below another element.
		for (const selector of ['#hero', 'div#hero', '.x, #hero', 'main #hero', "section[data-x='a b'] #hero"]) {
			expect(removedBy(withCode(`document.querySelector("${selector}").classList.add("is-open")`), ids), selector).toEqual(['.card.is-open script-adds-class']);
		}
	});

	it('reads an id only from a whole string (CRE-2659)', () => {
		const card = style('.card', { onPage: true });
		const ids = { publishedElementIds: new Map([['hero', [['card']]]]) };
		const withCode = (code: string) => site([...base(), card, style('.card.is-open')], { customCodeSitePostBody: `<script>${code}</script>` });
		for (const code of [
			'document.getElementById("hero" + "-label").classList.add("is-open")',
			'document.getElementById("hero" + suffix).classList.add("is-open")',
			'document.querySelector("#hero" + "-label").classList.add("is-open")',
			'document.querySelector(prefix + "#hero").classList.add("is-open")',
			'document.querySelector(`#hero${suffix}`).classList.add("is-open")'
		]) {
			expect(removedBy(withCode(code), ids), code).toEqual([]);
		}
		expect(removedBy(withCode('document.getElementById( "hero" ).classList.add("is-open")'), ids)).toEqual(['.card.is-open script-adds-class']);
	});

	it('needs one element with the id to have all the other classes', () => {
		const a = style('.a', { onPage: true });
		const ab = style('.a.b', { onPage: true });
		const data = site([...base(), a, ab, style('.a.b.is-open')], { customCodeSitePostBody: '<script>document.getElementById("shared").classList.add("is-open")</script>' });
		// Two pages use the id for two elements: no element has `a` and `b`.
		expect(removedBy(data, { publishedElementIds: new Map([['shared', [['a'], ['b']]]]) })).toEqual([]);
		expect(removedBy(data, { publishedElementIds: new Map([['shared', [['a'], ['b', 'a']]]]) })).toEqual(['.a.b.is-open script-adds-class']);
		// The same for the elements in the site data.
		const b = style('.b', { onPage: true });
		const twoNodes = site([...base(), a, b, ab, style('.a.b.is-open')], {
			domNodes: [{ _id: id(), classes: [a._id], data: { attr: { id: 'shared' } } }, { _id: id(), classes: [b._id], data: { attr: { id: 'shared' } } }],
			customCodeSitePostBody: '<script>document.getElementById("shared").classList.add("is-open")</script>'
		});
		expect(removedBy(twoNodes)).toEqual([]);
	});

	it('reads the id of an element that the site data holds', () => {
		const reel = style('.reel');
		const data = site([...base(), reel, style('.reel.is-pin')], {
			domNodes: [{ _id: id(), classes: [reel._id], data: { attr: { id: 'stage' } } }],
			customCodeSitePostBody: '<script>document.getElementById("stage").classList.add("is-pin")</script>'
		});
		expect(removedBy(data)).toEqual(['.reel.is-pin script-adds-class']);
	});

	it('keeps a combo class when two scripts each add one of its classes to another element', () => {
		const data = site([style('.hero', { onPage: true }), style('.nav.is-open')], {
			customCodeSiteHead: '<script>document.querySelector("#nav").classList.add("nav")</script>',
			customCodeSitePostBody: '<script>document.querySelector("#menu").classList.add("is-open")</script>'
		});
		expect(removedBy(data)).toEqual([]);
		// One script that adds both classes makes the combination.
		const one = site([style('.hero', { onPage: true }), style('.nav.is-open')], { customCodeSitePostBody: '<script>el.classList.add("nav"); el.classList.add("is-open")</script>' });
		expect(removedBy(one)).toEqual(['.nav.is-open script-adds-class']);
	});

	it('keeps a combo class when its base class is not on an element', () => {
		const data = site([...base(), style('.faq.is-open'), style('.is-open')], { customCodeSitePostBody: '<script>document.querySelector(".faq").classList.add("is-open")</script>' });
		// `.is-open` alone needs no other class. `.faq` is on no element.
		expect(removedBy(data)).toEqual(['.is-open script-adds-class']);
		expect(adjustUnusedStyles(data)!.adjusted.map((entry) => entry.name)).toEqual(['faq is-open']);
	});

	it('reads page code, component embeds and published scripts, and not JSON blocks', () => {
		const open = () => style('.nav.is-open');
		const call = '<script>document.querySelector(".nav").classList.add("is-open")</script>';
		expect(removedBy(site([...base(), open()], { pages: [{ _id: PAGE, postBody: call }] }))).toHaveLength(1);
		expect(removedBy(site([...base(), open()], { symbols: [{ _id: id(), classes: [], data: { embed: { meta: { html: call } } } }] }))).toHaveLength(1);
		expect(removedBy(site([...base(), open()]), { publishedScripts: ['document.querySelector(".nav").classList.add("is-open")'] })).toHaveLength(1);
		expect(removedBy(site([...base(), open()], { customCodeSiteHead: '<script type="application/json">{"x":"classList.add(\\"is-open\\")"}</script>' }))).toEqual([]);
		expect(removedBy(site([...base(), open()]))).toEqual([]);
	});

	it('tags a framework utility style and removes it only when the policy says so', () => {
		const data = site([...base(), style('.margin-bottom.margin-small'), style('.text-size-large'), style('.old')]);
		const counted = adjustUnusedStyles(data)!;
		expect(counted.removed).toEqual([]);
		expect(counted.frameworkUtility).toEqual(['.margin-bottom.margin-small', '.text-size-large']);
		expect(counted.adjusted).toHaveLength(3);
		const removed = adjustUnusedStyles(data, { frameworkClasses: 'remove' })!;
		expect(removed.removed.map((entry) => `${entry.style} ${entry.rule} ${entry.evidence}`)).toEqual([
			'.margin-bottom.margin-small framework-utility-class client-first',
			'.text-size-large framework-utility-class client-first'
		]);
		expect(removed.adjusted.map((entry) => entry.name)).toEqual(['old']);
	});

	it('never adds a style: the adjusted list is a part of the Designer list', () => {
		const data = site([...base(), style('.nav.is-open'), style('.old'), style('.margin-small')], { customCodeSitePostBody: '<script>document.querySelector(".nav").classList.add("is-open")</script>' });
		const result = adjustUnusedStyles(data, { frameworkClasses: 'remove' })!;
		const designer = result.designer.map((entry) => entry.name);
		expect(designer).toEqual(findUnusedStylesInSiteData(data)!.unused.map((entry) => entry.name));
		for (const entry of result.adjusted) expect(designer).toContain(entry.name);
		expect(result.adjusted.length + result.removed.length).toBe(designer.length);
	});
});

describe('adjustUnusedStyles: classes that an interaction or a component default uses', () => {
	const classChange = (operation: string, selectors: string[]) => ({ 'wf:class': { class: { operation, selectors } } });

	it('removes a combo class when an interaction adds its class to an element with the other classes', () => {
		const lightbox = style('.lightbox', { onPage: true });
		const open = style('.accordion.is-open', { onPage: true });
		const data = site([lightbox, style('.accordion', { onPage: true }), open, style('.lightbox.is-open'), style('.card.is-open')], {
			ix3Timelines: [{ id: 't-1', deleted: false, actions: [{ targets: [['wf:class', [lightbox._id], {}]], properties: classChange('addClass', [open._id]) }] }]
		});
		const result = adjustUnusedStyles(data)!;
		// The interaction adds `is-open`, the own class of `.accordion.is-open`, to `.lightbox`.
		expect(result.removed).toEqual([{ style: '.lightbox.is-open', rule: 'interaction-adds-class', className: 'is-open', evidence: 'an interaction adds is-open to .lightbox' }]);
		expect(result.adjusted.map((entry) => entry.name)).toEqual(['card is-open']);
	});

	it('reads a selector target, an element target and the trigger element, and no deleted or remove-only interaction', () => {
		const dark = style('.is-dark', { onPage: true });
		const pane = style('.pane', { onPage: true });
		const row = style('.row', { onPage: true });
		const tab = style('.tab', { onPage: true });
		const gone = style('.gone', { onPage: true });
		const blocks = [dark, pane, row, tab, gone, style('.pane.is-dark'), style('.row.is-dark'), style('.tab.is-dark'), style('.gone.is-dark'), style('.hero.is-dark'), style('.hero', { onPage: true })];
		const element = id();
		const data = site(blocks, {
			domNodes: [{ _id: element, classes: [row._id] }],
			ix3Interactions: [{ id: 'i-1', deleted: false, timelineIds: ['t-3'], triggers: [['wf:click', {}, ['wf:class', [tab._id], {}]]] }],
			ix3Timelines: [
				{ id: 't-1', deleted: false, actions: [{ targets: [['wf:selector', '.list .pane:nth-child(2)', {}]], properties: classChange('toggleClass', [dark._id]) }] },
				{ id: 't-2', deleted: false, actions: [{ targets: [['wf:inst', ['page-1', element], {}]], properties: classChange('addClass', [dark._id]) }] },
				{ id: 't-3', deleted: false, actions: [{ targets: [['wf:trigger-only', '', {}]], properties: classChange('addClass', [dark._id]) }] },
				{ id: 't-4', deleted: true, actions: [{ targets: [['wf:class', [gone._id], {}]], properties: classChange('addClass', [dark._id]) }] },
				{ id: 't-5', deleted: false, actions: [{ targets: [['wf:class', [gone._id], {}]], properties: classChange('removeClass', [dark._id]) }, { targets: [['wf:attribute', '[data-x]', {}]], properties: classChange('addClass', [dark._id]) }] }
			]
		});
		const result = adjustUnusedStyles(data)!;
		expect(result.removed.map((entry) => `${entry.style} ${entry.rule}`)).toEqual(['.pane.is-dark interaction-adds-class', '.row.is-dark interaction-adds-class', '.tab.is-dark interaction-adds-class']);
		expect(result.adjusted.map((entry) => entry.name)).toEqual(['gone is-dark', 'hero is-dark']);
	});

	it('reads each part of a selector list as its own interaction target', () => {
		const dark = style('.is-dark', { onPage: true });
		const data = site([style('.hero', { onPage: true }), dark, style('.pane', { onPage: true }), style('.tab', { onPage: true }), style('.pane.tab.is-dark'), style('.pane.is-dark'), style('.tab.is-dark')], {
			ix3Timelines: [{ id: 't-1', deleted: false, actions: [{ targets: [['wf:selector', '.pane, .list .tab', {}]], properties: classChange('addClass', [dark._id]) }] }]
		});
		const result = adjustUnusedStyles(data)!;
		expect(result.removed.map((entry) => entry.style)).toEqual(['.pane.is-dark', '.tab.is-dark']);
		expect(result.adjusted.map((entry) => entry.name)).toEqual(['pane tab is-dark']);
	});

	it('does not read a class inside :not() as a class of the interaction target', () => {
		const dark = style('.is-dark', { onPage: true });
		const data = site([style('.hero', { onPage: true }), dark, style('.pane', { onPage: true }), style('.pane.disabled.is-dark'), style('.pane.is-dark'), style('.tab.is-dark'), style('.tab', { onPage: true })], {
			ix3Timelines: [
				{ id: 't-1', deleted: false, actions: [{ targets: [['wf:selector', '.pane:not(.disabled)', {}]], properties: classChange('addClass', [dark._id]) }] },
				{ id: 't-2', deleted: false, actions: [{ targets: [['wf:selector', '.list:has(.tab)', {}]], properties: classChange('addClass', [dark._id]) }] },
				// An attribute value with a dot is not a class of the target.
				{ id: 't-3', deleted: false, actions: [{ targets: [['wf:selector', '.pane[data-target=".disabled"]', {}]], properties: classChange('addClass', [dark._id]) }] }
			]
		});
		const result = adjustUnusedStyles(data)!;
		expect(result.removed.map((entry) => entry.style)).toEqual(['.pane.is-dark']);
		expect(result.adjusted.map((entry) => entry.name)).toEqual(['pane disabled is-dark', 'tab is-dark']);
	});

	it('removes the parent of a combo class that the default text of a component property has', () => {
		const combo = style('.footer-sub.is-small');
		const parent = style('.footer-sub', { children: [combo._id] });
		const used = style('.footer');
		const data = site([style('.hero', { onPage: true }), parent, combo, used, style('.old')], {
			symbols: [{ _id: id(), classes: [used._id], data: { sym: { root: true, defaultData: JSON.stringify({ styleBlockIds: [combo._id] }) } } }]
		});
		const result = adjustUnusedStyles(data)!;
		expect(result.removed.map((entry) => `${entry.style} ${entry.rule}`)).toEqual(['.footer-sub component-default-uses-class', '.footer-sub.is-small component-default-uses-class']);
		expect(result.adjusted.map((entry) => entry.name)).toEqual(['old']);
	});

	it('removes a class that the default text of a component property has', () => {
		const sub = style('.footer-sub');
		const used = style('.footer');
		const data = site([style('.hero', { onPage: true }), sub, used, style('.old')], {
			symbols: [{ _id: id(), classes: [used._id], data: { sym: { root: true, defaultData: JSON.stringify({ styleBlockIds: [sub._id] }) } } }]
		});
		const result = adjustUnusedStyles(data)!;
		// The Designer lists it, and the count leaves it out.
		expect(result.designer.map((entry) => entry.name)).toEqual(['footer-sub', 'old']);
		expect(result.removed).toMatchObject([{ style: '.footer-sub', rule: 'component-default-uses-class' }]);
		expect(result.adjusted.map((entry) => entry.name)).toEqual(['old']);
	});
});

describe('generateDesignerUnusedStyleIssues', () => {
	it('explains a counted style that has a Webflow element class name', () => {
		const [issue] = generateDesignerUnusedStyleIssues(adjustUnusedStyles(site([style('.field', { onPage: true }), style('.field._w-input')]))!);
		expect(issue).toMatchObject({ id: 'unused-styles', severity: 'error', details: { defaultClassStyles: ['.field._w-input'] } });
		expect(issue.description).toContain('starts with "_w-"');
		expect(issue.description).toContain('safe to delete');
	});

	const script = { customCodeSitePostBody: '<script>document.querySelector(".nav").classList.add("is-open")</script>' };

	it('counts the adjusted list and keeps both lists in the details', () => {
		const data = site([style('.nav', { onPage: true }), style('.nav.is-open'), ...Array.from({ length: 10 }, (_, index) => style(`.old-${index}`))], script);
		const [issue] = generateDesignerUnusedStyleIssues(adjustUnusedStyles(data)!);
		// 11 on the Designer list, 10 counted. Any counted style is an error.
		expect(issue).toMatchObject({ id: 'unused-styles', severity: 'error', message: '10 style(s) are not used on any element' });
		expect(issue.howToFix).toContain('Keep those');
		expect(issue.details!.designerUnusedStyles).toHaveLength(11);
		expect(issue.details!.unusedStyles).toHaveLength(10);
		expect(issue.details!.removedStyles).toMatchObject([{ style: '.nav.is-open', rule: 'script-adds-class' }]);
		expect(issue.description).toContain('.nav.is-open');
	});

	it('gives a note and no finding when a script adds every listed style', () => {
		const issues = generateDesignerUnusedStyleIssues(adjustUnusedStyles(site([style('.nav', { onPage: true }), style('.nav.is-open')], script))!);
		expect(issues).toMatchObject([{ id: 'unused-styles-not-counted', severity: 'info', details: { unusedStyles: [], designerUnusedStyles: ['.nav.is-open'] } }]);
		expect(generateDesignerUnusedStyleIssues(adjustUnusedStyles(site([style('.nav', { onPage: true })]))!)).toEqual([]);
	});
});

describe('adjustUnusedStyles: a style that the creator states with a keep-style comment', () => {
	const reel = () => [style('.hero', { onPage: true }), style('.reel', { onPage: true }), style('.reel.is-pin'), style('.old')];
	const code = (text: string) => ({ customCodeSitePostBody: text });
	const stated = (data: unknown, options?: Parameters<typeof adjustUnusedStyles>[1]) => {
		const result = adjustUnusedStyles(data, options)!;
		return { counted: result.adjusted.map((entry) => entry.classes.map((name) => `.${name}`).join('')), removed: result.removed.map((entry) => `${entry.style} ${entry.rule}`), ...result.creatorStated };
	};

	it('takes a stated style off the count, with its own rule and the place of the comment', () => {
		const data = site(reel(), code('<script>/* keep-style: .reel.is-pin */\nvar el = pick(); el.classList.add(cls)</script>'));
		expect(stated(data)).toEqual({ counted: ['.old'], removed: ['.reel.is-pin creator-stated'], limit: 2, accepted: ['.reel.is-pin'], notAccepted: [] });
		expect(adjustUnusedStyles(data)!.removed[0]).toMatchObject({ className: 'is-pin', evidence: expect.stringContaining('site footer code') });
		// The Designer list does not change.
		expect(adjustUnusedStyles(data)!.designer).toHaveLength(2);
	});

	it('reads the comment in each place of the custom code, also in a style tag and in a published script', () => {
		for (const rest of [
			{ customCodeSiteHead: '<style>/*keep-style:.reel.is-pin*/</style>' },
			{ pages: [{ _id: PAGE, head: '<script>/* keep-style: .reel.is-pin */</script>' }] },
			{ pages: [{ _id: PAGE, postBody: '<script>\n/*   KEEP-STYLE:   .reel.is-pin   */\n</script>' }] },
			{ domNodes: [{ _id: id(), classes: [], data: { embed: { meta: { html: '<script>/* keep-style: .reel.is-pin */</script>' } } } }] },
			{ symbols: [{ _id: id(), classes: [], data: { embed: { meta: { html: '<script>/* keep-style: .reel.is-pin */</script>' } } } }] }
		]) {
			expect(stated(site(reel(), rest)).accepted, JSON.stringify(rest)).toEqual(['.reel.is-pin']);
		}
		expect(stated(site(reel()), { publishedScripts: ['/* keep-style: .reel.is-pin */ run()'] }).accepted).toEqual(['.reel.is-pin']);
		// No comment: nothing changes.
		expect(stated(site(reel()))).toEqual({ counted: ['.old', '.reel.is-pin'], removed: [], limit: 2, accepted: [], notAccepted: [] });
		// A line comment or plain text is not the marked comment.
		expect(stated(site(reel(), code('<script>// keep-style: .reel.is-pin\nvar s = "keep-style: .reel.is-pin"</script>'))).accepted).toEqual([]);
	});

	it('accepts only a style that the Clean up list has', () => {
		const data = site(reel(), code('<script>/* keep-style: .hero */ /* keep-style: .reel */ /* keep-style: .not-a-class */ /* keep-style: .reel.is-pin */</script>'));
		expect(stated(data)).toMatchObject({
			counted: ['.old'],
			accepted: ['.reel.is-pin'],
			notAccepted: [
				{ value: '.hero', reason: 'not-on-clean-up-list' },
				{ value: '.reel', reason: 'not-on-clean-up-list' },
				{ value: '.not-a-class', reason: 'not-on-clean-up-list' }
			]
		});
	});

	it('does not accept a wildcard, a list, a part of a name or a descendant selector', () => {
		for (const value of ['*', '.*', '.reel.*', '.reel*', '.is-*', '.reel.is-pin, .old', '.reel .is-pin', '.reel.is-pin .old', 'reel.is-pin', '.is-pin', '[class]', '.reel:not(.x)', '.reel.is-pin{}', '']) {
			const result = stated(site(reel(), code(`<script>/* keep-style: ${value} */</script>`)));
			expect(result.accepted, value).toEqual([]);
			expect(result.counted, value).toEqual(['.old', '.reel.is-pin']);
		}
		expect(stated(site(reel(), code('<script>/* keep-style: .reel.* */</script>'))).notAccepted).toEqual([{ value: '.reel.*', reason: 'not-one-style' }]);
		// `.is-pin` is a part of the name of a listed style, and not a style on the list.
		expect(stated(site(reel(), code('<script>/* keep-style: .is-pin */</script>'))).notAccepted).toEqual([{ value: '.is-pin', reason: 'not-on-clean-up-list' }]);
	});

	it('accepts the first stated styles up to the limit and counts the others', () => {
		const olds = Array.from({ length: 5 }, (_, index) => style(`.old-${index}`));
		const comments = olds.map((_, index) => `/* keep-style: .old-${index} */`).join('\n');
		const data = site([style('.hero', { onPage: true }), ...olds], code(`<script>${comments}</script>`));
		expect(stated(data)).toMatchObject({
			counted: ['.old-2', '.old-3', '.old-4'],
			accepted: ['.old-0', '.old-1'],
			notAccepted: [{ value: '.old-2', reason: 'over-limit' }, { value: '.old-3', reason: 'over-limit' }, { value: '.old-4', reason: 'over-limit' }]
		});
		// One style stated two times is one style.
		const twice = site([style('.hero', { onPage: true }), ...olds], code('<script>/* keep-style: .old-0 */ /* keep-style: .old-0 */ /* keep-style: .old-1 */</script>'));
		expect(stated(twice)).toMatchObject({ accepted: ['.old-0', '.old-1'], notAccepted: [] });
		// The limit is a setting. 0 turns the comment off.
		expect(stated(data, { keepStyleLimit: 5 }).counted).toEqual([]);
		expect(stated(data, { keepStyleLimit: 0 })).toMatchObject({ counted: ['.old-0', '.old-1', '.old-2', '.old-3', '.old-4'], limit: 0, accepted: [], notAccepted: [] });
	});

	it('does not accept a style with a "_w-" class: no code can add it', () => {
		const data = site([style('.field', { onPage: true }), style('.field._w-input'), style('.old')], code('<script>/* keep-style: .field._w-input */ /* keep-style: .old */</script>'));
		const result = stated(data);
		expect(result.accepted).toEqual(['.old']);
		expect(result.counted).toContain('.field._w-input');
		expect(result.notAccepted).toContainEqual({ value: '.field._w-input', reason: 'known-unused' });
	});

	it('does not read a keep-style comment as script code', () => {
		// The comment names `reel` in the script that adds `is-pin`. That is not a script that works on `.reel`.
		const data = site(reel(), code('<script>/* keep-style: .reel.is-pin */\nvar el = document.querySelector("#stage"); el.classList.add("is-pin")</script>'));
		expect(stated(data)).toMatchObject({ removed: ['.reel.is-pin creator-stated'], accepted: ['.reel.is-pin'] });
		// The same text in a comment that is not marked stays as it was before the keep-style comment.
		const plain = site(reel(), code('<script>/* reel */ el.classList.add("is-pin")</script>'));
		expect(stated(plain).removed).toEqual(['.reel.is-pin script-adds-class']);
	});

	it('does not use the limit for a style that a rule takes off the count', () => {
		const data = site([style('.nav', { onPage: true }), style('.nav.is-open'), style('.old')], code('<script>/* keep-style: .nav.is-open */ /* keep-style: .old */\ndocument.querySelector(".nav").classList.add("is-open")</script>'));
		expect(stated(data)).toEqual({ counted: [], removed: ['.nav.is-open script-adds-class', '.old creator-stated'], limit: 2, accepted: ['.old'], notAccepted: [{ value: '.nav.is-open', reason: 'already-not-counted' }] });
	});

	it('does not use the limit for a framework utility style that the framework setting takes off the count', () => {
		const data = site([style('.hero', { onPage: true }), style('.text-size-large'), style('.old-a'), style('.old-b')], code('<script>/* keep-style: .text-size-large */ /* keep-style: .old-a */ /* keep-style: .old-b */</script>'));
		expect(stated(data, { frameworkClasses: 'remove' })).toMatchObject({ counted: [], accepted: ['.old-a', '.old-b'], notAccepted: [{ value: '.text-size-large', reason: 'already-not-counted' }] });
		// The setting of today counts a framework style, so a comment for it uses a place.
		expect(stated(data)).toMatchObject({ counted: ['.old-b'], accepted: ['.text-size-large', '.old-a'], notAccepted: [{ value: '.old-b', reason: 'over-limit' }] });
	});

	it('reads the full value of a long comment: only the text in the result is cut short', () => {
		const short = `.${'a'.repeat(119)}`;
		const long = `.${'a'.repeat(130)}`;
		const styles = [style('.hero', { onPage: true }), style(short), style(long)];
		// A name of more than 120 characters is the name of that style, not of the style with the first 120.
		expect(stated(site(styles, code(`<script>/* keep-style: ${long} */</script>`)))).toMatchObject({ counted: [short], accepted: [long], notAccepted: [] });
		// A wildcard after 120 characters is still a wildcard.
		expect(stated(site(styles, code(`<script>/* keep-style: ${short}.* */</script>`)))).toMatchObject({ counted: [short, long], accepted: [], notAccepted: [{ value: short, reason: 'not-one-style' }] });
	});

	it('accepts a stated style that is in fact unused: the check does not verify the statement', () => {
		// Known cost. The result names the style and the rule, so a reviewer sees it.
		const data = site(reel(), code('<script>/* keep-style: .old */</script>'));
		expect(stated(data)).toMatchObject({ counted: ['.reel.is-pin'], removed: ['.old creator-stated'], accepted: ['.old'] });
		const [issue] = generateDesignerUnusedStyleIssues(adjustUnusedStyles(data)!);
		expect(issue.description).toContain('a keep-style comment in the custom code states that code of the template uses the style: .old. The check did not verify this.');
		expect(issue.details!.removedStyles).toMatchObject([{ style: '.old', rule: 'creator-stated', evidence: expect.stringContaining('the creator stated this style') }]);
		expect(issue.details!.creatorStated).toMatchObject({ accepted: ['.old'] });
	});

	it('tells the creator how to state a style, and which comments were not accepted', () => {
		const [plain] = generateDesignerUnusedStyleIssues(adjustUnusedStyles(site(reel()))!);
		expect(plain.howToFix).toContain('/* keep-style: .card.is-open */');
		expect(plain.howToFix).toContain('at most 2 styles');
		const [off] = generateDesignerUnusedStyleIssues(adjustUnusedStyles(site(reel()), { keepStyleLimit: 0 })!);
		expect(off.howToFix).not.toContain('keep-style');
		const [refused] = generateDesignerUnusedStyleIssues(adjustUnusedStyles(site(reel(), code('<script>/* keep-style: .reel.* */ /* keep-style: .gone */</script>')))!);
		expect(refused.description).toContain('2 keep-style comment(s) were not accepted: ".reel.*" (the value must be the full name of one style), ".gone" (the Clean up list does not have this style).');
		// Every listed style is stated: a note, with the stated styles named.
		const issues = generateDesignerUnusedStyleIssues(adjustUnusedStyles(site(reel(), code('<script>/* keep-style: .reel.is-pin */ /* keep-style: .old */</script>')))!);
		expect(issues).toMatchObject([{ id: 'unused-styles-not-counted', severity: 'info', details: { unusedStyles: [], creatorStated: { accepted: ['.reel.is-pin', '.old'] } } }]);
		expect(issues[0].description).toContain('A reviewer checks each stated style.');
	});
});

describe('checkUnusedStylesByPreviewLink with a keep-style comment', () => {
	const PREVIEW = `https://preview.webflow.com/preview/my-template?preview=${TOKEN}`;

	it('gives the stated styles on the form route, which has the site data only', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(site([style('.reel', { onPage: true }), style('.reel.is-pin')], { pages: [{ _id: PAGE, postBody: '<script>/* keep-style: .reel.is-pin */</script>' }] })))));
		const result = await checkUnusedStylesByPreviewLink(PREVIEW, PATH);
		expect(result).toMatchObject({ status: 'checked', designerCount: 1, count: 0, blocking: false, creatorStated: { limit: 2, accepted: ['.reel.is-pin'], notAccepted: [] } });
		expect(result.status === 'checked' && result.removedStyles).toMatchObject([{ style: '.reel.is-pin', rule: 'creator-stated' }]);
		// The setting turns the comment off.
		const off = await checkUnusedStylesByPreviewLink(PREVIEW, PATH, { expiredLink: 'note', frameworkClasses: 'count', publishedLimit: 10, keepStyleLimit: 0 });
		expect(off).toMatchObject({ status: 'checked', count: 1, blocking: true, creatorStated: { limit: 0, accepted: [] } });
	});
});

describe('unusedStylesPolicyFromEnv', () => {
	it('keeps the behavior of today unless a setting asks for a change', () => {
		expect(unusedStylesPolicyFromEnv(undefined)).toEqual({ expiredLink: 'note', frameworkClasses: 'count', publishedLimit: 10, keepStyleLimit: 2 });
		expect(unusedStylesPolicyFromEnv({ UNUSED_STYLES_EXPIRED_LINK_POLICY: 'yes', UNUSED_STYLES_FRAMEWORK_CLASSES: 1, UNUSED_STYLES_PUBLISHED_LIMIT: 'any', UNUSED_STYLES_KEEP_COMMENT_LIMIT: 'all' })).toEqual({ expiredLink: 'note', frameworkClasses: 'count', publishedLimit: 10, keepStyleLimit: 2 });
		expect(unusedStylesPolicyFromEnv({ UNUSED_STYLES_EXPIRED_LINK_POLICY: 'block', UNUSED_STYLES_FRAMEWORK_CLASSES: 'remove', UNUSED_STYLES_PUBLISHED_LIMIT: '0', UNUSED_STYLES_KEEP_COMMENT_LIMIT: '0' })).toEqual({ expiredLink: 'block', frameworkClasses: 'remove', publishedLimit: 0, keepStyleLimit: 0 });
		expect(unusedStylesPolicyFromEnv({ UNUSED_STYLES_KEEP_COMMENT_LIMIT: '51' }).keepStyleLimit).toBe(2);
		expect(unusedStylesPolicyFromEnv({ UNUSED_STYLES_KEEP_COMMENT_LIMIT: '5' }).keepStyleLimit).toBe(5);
		expect(unusedStylesPolicyFromEnv({ UNUSED_STYLES_PUBLISHED_LIMIT: '-1' }).publishedLimit).toBe(10);
		expect(unusedStylesPolicyFromEnv({ UNUSED_STYLES_PUBLISHED_LIMIT: 3 }).publishedLimit).toBe(10);
		expect(expiredPreviewLinkIssue()).toMatchObject({ id: 'unused-styles-preview-link-expired', severity: 'error' });
	});

	it('gives an expired link and a value that is not a link two ids and two texts', () => {
		const expired = expiredPreviewLinkIssue();
		const invalid = expiredPreviewLinkIssue(true);
		expect(invalid.id).toBe('unused-styles-preview-link-invalid');
		expect(invalid.id).not.toBe(expired.id);
		expect(invalid.message).not.toBe(expired.message);
		expect(expired.message).toContain('expired');
		expect(invalid.message).not.toContain('expired');
	});

	it('reads the Waymark links and a link with UTM parameters, and a new link after an expired one', () => {
		const waymark = 'https://preview.webflow.com/preview/waymark-template?preview=45b08c2fc25bbf8101fcdb4951196152';
		const waymarkUtm = 'https://preview.webflow.com/preview/waymark-template?utm_source=x&utm_medium=y&utm_campaign=z&preview=45b08c2fc25bbf8101fcdb4951196152';
		const stillNorthNew = 'https://preview.webflow.com/preview/still-north?utm_medium=preview_link&preview=0123456789abcdef0123456789abcdef&workflow=preview';
		expect(parsePreviewLink(waymark)).toEqual({ siteSlug: 'waymark-template', token: '45b08c2fc25bbf8101fcdb4951196152' });
		expect(parsePreviewLink(waymarkUtm)).toEqual({ siteSlug: 'waymark-template', token: '45b08c2fc25bbf8101fcdb4951196152' });
		expect(parsePreviewLink(stillNorthNew)).toEqual({ siteSlug: 'still-north', token: '0123456789abcdef0123456789abcdef' });
	});
});
