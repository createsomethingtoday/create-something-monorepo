import { describe, expect, it, vi } from 'vitest';
import { cmsCountWouldBlock, logCmsCountWouldBlock } from '../src/validators/cms-count-would-block';
import { auditReviewerStandards } from '../src/validators/reviewer-standards';
import { cmsItemCountBlockFromEnv, generateReviewNoteIssues, uncheckedInternalTargets, type ReviewNoteContext } from '../src/validators/review-note-checks';

const SITE = 'https://example-template.webflow.io';
const SITE_ID = 'a'.repeat(24);
const NAV = '<div class="navbar w-nav"><nav class="w-nav-menu"><a href="/">Home</a><a href="/about">About</a></nav></div>';
const FOOTER = '<footer class="footer"><a href="/licenses">Licenses</a> Powered by <a href="https://webflow.com">Webflow</a></footer>';
const NOW = new Date('2026-11-25T12:00:00Z');

function page(path: string, body: string, head = '', htmlAttributes = '') {
	const html = `<!DOCTYPE html><html data-wf-site="${SITE_ID}"${htmlAttributes}><head><title>t</title>${head}</head><body>${body}</body></html>`;
	return auditReviewerStandards(html, new URL(path, SITE).href)!;
}

/** A CMS item page, as the platform marks it. */
function itemPage(path: string, body: string) {
	return page(path, body, '', ` data-wf-collection="${'e'.repeat(24)}" data-wf-item-slug="${path.split('/').pop()}"`);
}

function issues(audits: ReturnType<typeof page>[], context: ReviewNoteContext = {}) {
	return generateReviewNoteIssues(audits, { now: NOW, ...context });
}

const issueOf = (id: string, audits: ReturnType<typeof page>[], context: ReviewNoteContext = {}) => issues(audits, context).find((issue) => issue.id === id);

function detail(id: string, audits: ReturnType<typeof page>[], context: ReviewNoteContext = {}) {
	return issues(audits, context).find((issue) => issue.id === id)?.details?.pages as Array<{ url: string; detail: string }> | undefined;
}

describe('Review-note checks', () => {
	it('reports nothing on a clean site', () => {
		const home = page('/', `${NAV}<a href="/about" class="button w-button">Read more</a>${FOOTER}`);
		const licenses = page('/licenses', `${NAV}<p>Photos: Unsplash license. Fonts: Open Font License.</p>${FOOTER}`);
		expect(issues([home, licenses], { missingPaths: [], notFoundTargets: [] })).toEqual([]);
	});

	it('blocks on eleven checks, and warns on the checks that a published page cannot settle or that the team does not block on', () => {
		const OTHER = 'd'.repeat(24);
		const list = Array.from({ length: 8 }, (_, i) => `<div class="w-dyn-item"><a href="/blog/item-${i}">Item ${i}</a></div>`).join('');
		const home = page(
			'/',
			`${NAV}<a href="#" class="button w-button">Get started</a><a href="#" class="social-link" aria-label="Instagram"></a><a href="${SITE}/about">About</a><a href="https://another-template.webflow.io/x">Other</a>` +
				`<a href="/services/gone">Gone</a><video autoplay muted></video><img src="https://cdn.prod.website-files.com/${OTHER}/a.webp" alt="A"/>${list}` +
				`<footer class="footer"><a href="https://webflow.com/templates">Powered by Webflow</a></footer>` +
				`<script src="https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/gsap.min.js"></script>`
		);
		const licenses = page('/licenses', '<p>Icons: Flaticon. Images: Lummi.</p>');
		const changelog = page('/changelog', '<p>December 23, 2026</p>');
		const result = issues([home, licenses, changelog], { missingPaths: ['/instructions'], notFoundTargets: ['/services/gone'] });
		const ids = (severity: string) => result.filter((issue) => issue.severity === severity).map((issue) => issue.id).sort();

		expect(ids('error')).toEqual([
			'assets-other-project',
			'changelog-future-date',
			'gsap-interactions-instructions-page',
			'licenses-ai-not-identified',
			'licenses-asset-type-not-listed',
			'licenses-flaticon-attribution',
			'links-internal-not-found',
			'links-other-webflow-site',
			'links-own-domain-absolute',
			'links-placeholder-href',
			'powered-by-webflow-target'
		]);
		expect(ids('warning')).toEqual(['cms-collection-over-item-limit', 'links-placeholder-social']);
		expect(result).toHaveLength(13);
		expect(result.every((issue) => issue.category === 'Content & Accessibility')).toBe(true);
	});

	describe('links-placeholder-href', () => {
		it('groups "#" links by where they are', () => {
			const home = page(
				'/',
				`<div class="w-nav"><a href="#">Pricing</a></div><a href="#" class="cta-button w-inline-block">Book a call</a>` +
					`<a href="#" class="card-link w-inline-block">Case study</a><footer class="footer"><a href="#" class="footer-social-link" aria-label="Instagram"></a><a href="#">Careers</a></footer>`
			);
			const [entry] = detail('links-placeholder-href', [home])!;
			expect(entry.detail).toContain('1 navigation link(s)');
			expect(entry.detail).toContain('1 button link(s)');
			expect(entry.detail).toContain('1 other link(s)');
			expect(entry.detail).toContain('1 footer link(s)');
			expect(entry.detail).not.toContain('social');
			expect(detail('links-placeholder-social', [home])![0].detail).toBe('1 social link(s): "Instagram"');
		});

		it('blocks on a "#" link, and only warns when the "#" links are social icons', () => {
			const social =
				'<footer class="footer"><a href="#" class="footer-social-link" aria-label="Instagram"></a>' +
				'<a href="#" class="icon-link w-inline-block"><img src="https://cdn.example.com/linkedin.svg" alt="" class="social-icon"/></a><a href="#">X (Twitter)</a></footer>';
			const onlySocial = issues([page('/', NAV + social)]);
			expect(onlySocial.map((issue) => [issue.id, issue.severity])).toEqual([['links-placeholder-social', 'warning']]);

			const both = issues([page('/', `${NAV}<a href="#" class="button w-button">Get started</a>${social}`)]);
			expect(both.map((issue) => [issue.id, issue.severity])).toEqual([
				['links-placeholder-href', 'error'],
				['links-placeholder-social', 'warning']
			]);
			expect(both[0].details?.pages).toEqual([{ url: `${SITE}/`, detail: '1 button link(s): "Get started"' }]);
			expect(both[0].howToFix).toContain('role="button"');
		});

		it('reads the network of an inline SVG icon from its title or its symbol', () => {
			const icons =
				'<footer class="footer"><a href="#" class="icon-link w-inline-block"><svg role="img" viewBox="0 0 24 24"><title>Instagram</title><path d="M0 0h24v24H0z"/></svg></a>' +
				'<a href="#" class="icon-link w-inline-block"><svg viewBox="0 0 24 24"><use href="#icon-linkedin"></use></svg></a></footer>';
			expect(issues([page('/', NAV + icons)]).map((issue) => [issue.id, issue.severity])).toEqual([['links-placeholder-social', 'warning']]);
			const community = '<footer class="footer"><a href="#" class="icon-link" aria-label="Discord"><svg viewBox="0 0 24 24"></svg></a><a href="#" class="icon-link" aria-label="Reddit"></a></footer>';
			expect(issues([page('/', NAV + community)]).map((issue) => [issue.id, issue.severity])).toEqual([['links-placeholder-social', 'warning']]);
			// An SVG icon with no network name is still a link that goes nowhere.
			const plain = '<a href="#" class="icon-link w-inline-block"><svg viewBox="0 0 24 24"><title>Arrow right</title><path d="M0 0h24v24H0z"/></svg></a>';
			expect(issues([page('/', NAV + plain + FOOTER)]).map((issue) => issue.id)).toEqual(['links-placeholder-href']);
		});

		it('reads the network X from a label or a file name, not from a class', () => {
			const x = '<footer class="footer"><a href="#" class="icon-link w-inline-block"><img src="https://cdn.example.com/6ab0_x.svg" alt=""/></a><a href="#" class="icon-link" aria-label="X"></a></footer>';
			expect(issues([page('/', NAV + x)]).map((issue) => issue.id)).toEqual(['links-placeholder-social']);
			const axis = '<a href="#" class="overflow-x-hidden card-link w-inline-block">Case study</a>';
			expect(issues([page('/', NAV + axis + FOOTER)]).map((issue) => issue.id)).toEqual(['links-placeholder-href']);
		});

		it('does not count a link that the creator marks as a control with role="button"', () => {
			const home = page('/', '<a href="#" role="button" class="chat-launcher w-inline-block">Contact Support</a><a href="#" class="chat-launcher w-inline-block">Contact Support</a>');
			expect(detail('links-placeholder-href', [home])).toEqual([{ url: `${SITE}/`, detail: '1 other link(s): "Contact Support"' }]);
		});

		it('does not count controls, hidden links or a link back to the top', () => {
			const controls = [
				'<a href="#" class="w-inline-block w-lightbox">Open</a>',
				'<a href="#" data-w-tab="Tab 1" class="w-inline-block w-tab-link">Plan</a>',
				'<a href="#" data-wf-target="[[&quot;x&quot;]]" class="w-inline-block">Details</a>',
				'<a href="#" role="button" class="w-inline-block">Details</a>',
				'<a href="#" aria-controls="menu" class="w-inline-block">Details</a>',
				'<a href="#" class="w-commerce-commercecartopenlink">Cart</a>',
				'<a href="#" class="mobile-menu-button w-inline-block"></a>',
				'<a href="#" class="w-inline-block">Close</a>',
				'<a href="#" data-modal-open="intro" class="button w-button">Book an intro call</a>',
				'<a href="#" class="team-arrow w-inline-block"><img src="https://cdn.example.com/arrow.svg" alt=""/></a>',
				'<a href="#" class="w-inline-block">Add to cart</a>',
				'<a href="#" class="w-inline-block">Back to top</a>',
				'<div class="w-condition-invisible"><a href="#">Hidden by a condition</a></div>',
				'<a href="#" aria-hidden="true">Decoration</a>'
			].join('');
			expect(detail('links-placeholder-href', [page('/', NAV + controls + FOOTER)])).toBeUndefined();
		});

		it('does not count an icon link that names its action in its class or in the alt text of its icon', () => {
			const controls = [
				'<a href="#" class="back-to-top w-inline-block"><img src="https://cdn.example.com/a.svg" alt=""/></a>',
				'<a href="#" class="scroll-top-link w-inline-block"><img src="https://cdn.example.com/a.svg" alt=""/></a>',
				'<a href="#" class="video-thumb w-inline-block"><img src="https://cdn.example.com/p.svg" alt="Play"/></a>',
				'<a href="#" class="utility-link w-inline-block"><img src="https://cdn.example.com/up.svg" alt="Back to top"/></a>',
				'<a href="#" class="utility-link w-inline-block"><svg viewBox="0 0 24 24"><title>Back to top</title><path d="M0 0h24v24H0z"/></svg></a>'
			].join('');
			expect(detail('links-placeholder-href', [page('/', NAV + controls + FOOTER)])).toBeUndefined();
			// A class that only holds the word "top" is not a link to the top of the page.
			expect(detail('links-placeholder-href', [page('/', '<a href="#" class="top-bar-link w-inline-block">Sale</a>')])).toBeDefined();
		});

		it('counts a link with text and an arrow icon, and a link with a Webflow variant attribute', () => {
			const home = page('/', '<a href="#" class="link-arrow w-inline-block"><div>Learn more</div></a><a href="#" data-wf--button--variant="dark" class="button w-inline-block">Start</a>');
			expect(detail('links-placeholder-href', [home])![0].detail).toContain('"Learn more", "Start"');
		});

		it('does not read the Style Guide, where links are samples', () => {
			expect(detail('links-placeholder-href', [page('/style-guide', '<a href="#" class="button w-button">Button</a>')])).toBeUndefined();
		});

		it('does not count a link to a section of the page', () => {
			expect(detail('links-placeholder-href', [page('/', '<a href="#pricing" class="button w-button">Pricing</a>')])).toBeUndefined();
		});
	});

	describe('links-own-domain-absolute and links-other-webflow-site', () => {
		it('reports a link that holds the full address of the template site', () => {
			const home = page('/', `${NAV}<a href="${SITE}/contact">Contact</a><a href="/pricing">Pricing</a>${FOOTER}`);
			expect(detail('links-own-domain-absolute', [home])![0].detail).toBe(`${SITE}/contact`);
		});

		it('reports a link to a different webflow.io site', () => {
			const home = page('/', `${NAV}<a href="https://another-template.webflow.io/services">Services</a>${FOOTER}`);
			expect(detail('links-other-webflow-site', [home])![0].detail).toBe('another-template.webflow.io');
		});

		it('does not report a webflow.io link on the Licenses or the Instructions page, where sources and guides are named', () => {
			const licenses = page('/licenses', '<p>Icons: <a href="https://icon-set.webflow.io">Icon Set</a>, free license.</p>');
			const instructions = page('/instructions', '<p>Guide: <a href="https://a-guide.webflow.io">how to edit</a>.</p>');
			expect(detail('links-other-webflow-site', [licenses, instructions])).toBeUndefined();
		});

		it('allows a footer credit to the creator in the other words creators use', () => {
			for (const credit of [
				'© 2026 Example by <a href="https://studio-name.webflow.io">Studio Name</a>.',
				'<a href="https://studio-name.webflow.io">© All rights reserved by Studio Name</a>',
				'Template by <a href="https://studio-name.webflow.io">Studio Name</a>',
				'Copyright <a href="https://studio-name.webflow.io">Studio Name</a>',
				'© 2025 Copyright - Example | Designed by “<a href="https://studio-name.webflow.io">Studio Name</a>”'
			]) {
				const home = page('/', `${NAV}<footer class="footer"><div>${credit}</div> Powered by <a href="https://webflow.com">Webflow</a></footer>`);
				expect(detail('links-other-webflow-site', [home]), credit).toBeUndefined();
			}
		});

		it('does not read a navigation link next to a copyright line as the credit', () => {
			const home = page('/', `${NAV}<footer class="footer"><span>© 2026 Example Inc. All rights reserved.</span><a href="https://another-template.webflow.io/about">About</a></footer>`);
			expect(detail('links-other-webflow-site', [home])![0].detail).toBe('another-template.webflow.io');
		});

		it('reads a credit whose link is wrapped in another element', () => {
			const home = page('/', `${NAV}<footer class="footer"><div>Designed by <span><a href="https://studio-name.webflow.io">Studio Name</a></span></div> Powered by <a href="https://webflow.com">Webflow</a></footer>`);
			expect(detail('links-other-webflow-site', [home])).toBeUndefined();
		});

		it('still reports a footer navigation link that opens another webflow.io site', () => {
			const home = page('/', `${NAV}<footer class="footer"><div class="footer-links"><a href="https://another-template.webflow.io/">Home</a><a href="/about">About</a></div></footer>`);
			expect(detail('links-other-webflow-site', [home])![0].detail).toBe('another-template.webflow.io');
		});

		it('allows the one "Designed by" credit in the footer to open the creator\'s site', () => {
			const home = page('/', `${NAV}<footer class="footer"><div>Designed &amp; Developed by <a href="https://studio-name.webflow.io">Studio Name</a></div> Powered by <a href="https://webflow.com">Webflow</a></footer>`);
			expect(detail('links-other-webflow-site', [home])).toBeUndefined();
		});
	});

	describe('links-internal-not-found', () => {
		it('lists the internal targets a run did not read, without the error pages', () => {
			const home = page('/', `${NAV}<a href="/services/design">Design</a><a href="/404">404</a><a href="/401">Password</a><a href="https://example.com/x">Out</a>${FOOTER}`);
			const about = page('/about', NAV + FOOTER);
			expect(uncheckedInternalTargets([home, about], 10)).toEqual(['/licenses', '/services/design']);
			expect(uncheckedInternalTargets([home, about], 1)).toEqual(['/licenses']);
		});

		it('does not list a path that would resolve to another host', () => {
			const home = page('/', `${NAV}<a href="${SITE}//other-host.example/p">Odd</a>${FOOTER}`);
			expect(uncheckedInternalTargets([home, page('/about', NAV + FOOTER)], 10)).toEqual(['/licenses']);
		});

		it('does not list targets that are not pages: platform sample search results, files and CDN paths', () => {
			const search = page(
				'/search',
				`${NAV}<a href="/sample-result" class="search-result-item w-inline-block">You're viewing sample results.</a>` +
					`<a href="/sitemap.xml">Sitemap</a><a href="/blog/rss.xml">RSS</a><a href="/cdn-cgi/l/email-protection#abc">Email</a><a href="/services/design">Design</a>${FOOTER}`
			);
			expect(uncheckedInternalTargets([search], 10)).toEqual(['/', '/about', '/licenses', '/services/design']);
			expect(detail('links-internal-not-found', [search], { notFoundTargets: ['/sample-result', '/sitemap.xml'] })).toBeUndefined();
		});

		it('reports a target the site answered with 404, and the pages that link to it', () => {
			const home = page('/', `${NAV}<a href="/services/design">Design</a>${FOOTER}`);
			const [entry] = detail('links-internal-not-found', [home], { notFoundTargets: ['/services/design'] })!;
			expect(entry.url).toBe(`${SITE}/services/design`);
			expect(entry.detail).toBe('linked from /');
		});
	});

	describe('cms-collection-over-item-limit', () => {
		const list = (collection: string, count: number) =>
			`<div class="w-dyn-list"><div class="w-dyn-items">${Array.from({ length: count }, (_, i) => `<div class="w-dyn-item"><a href="/${collection}/item-${i}">Item ${i}</a></div>`).join('')}</div></div>`;

		it('reports a collection with more than 7 different items on the site', () => {
			const home = page('/', NAV + list('blog', 5) + FOOTER);
			const blog = page('/blog', NAV + list('blog', 8) + FOOTER);
			const [entry] = detail('cms-collection-over-item-limit', [home, blog])!;
			expect(entry.url).toBe(`${SITE}/blog`);
			expect(entry.detail).toBe('at least 8 items');
		});

		it('does not report a collection that sorts or labels other content', () => {
			const blog = page('/blog', NAV + list('blog-tag', 9) + list('categories', 12) + list('author', 8) + FOOTER);
			expect(detail('cms-collection-over-item-limit', [blog])).toBeUndefined();
		});

		it('is a warning with the setting off or absent, and an error with it on', () => {
			const blog = page('/blog', NAV + list('blog', 8) + FOOTER);
			const severity = (context: ReviewNoteContext) => issues([blog], context).find((issue) => issue.id === 'cms-collection-over-item-limit')?.severity;
			expect([severity({}), severity({ cmsItemCountBlock: false }), severity({ cmsItemCountBlock: true })]).toEqual(['warning', 'warning', 'error']);
		});

		it('names no other check as blocking when the setting is on', () => {
			const blog = page('/blog', NAV + list('blog', 8) + FOOTER);
			expect(issues([blog], { cmsItemCountBlock: true }).filter((issue) => issue.severity === 'error').map((issue) => issue.id)).toEqual(['cms-collection-over-item-limit']);
		});

		it('tells the creator to rename a helper collection, in both severities', () => {
			const blog = page('/blog', NAV + list('blog', 8) + FOOTER);
			for (const cmsItemCountBlock of [false, true]) {
				const issue = issues([blog], { cmsItemCountBlock }).find((i) => i.id === 'cms-collection-over-item-limit')!;
				expect(issue.howToFix).toBe("Reduce this collection to 7 items or fewer. If it is a helper collection (for example tags, categories, authors or schedule entries), give its URL slug a name that says so, for example tags or categories. If you change the Collection URL after you publish your site, set 301 redirects from the old URLs to the new ones.");
				expect(issue.howToFix).not.toMatch(/reviewer|submission notes/i);
				expect(issue.message).toBe('1 CMS collection(s) show more than 7 items');
				expect(issue.description).toBe('A main content collection ships with 3 to 7 items (guideline cms-and-ecommerce-09). The count is the number of different items linked on the published site, so the collection holds at least this many.');
				expect(issue.howToFix).not.toMatch(/ignore/i);
				expect(issue.description).toContain('3 to 7 items');
			}
		});

		it('with the setting on: helper names are excluded, 7 items pass, 8 items block', () => {
			const severities = (body: string) => issues([page('/blog', NAV + body + FOOTER)], { cmsItemCountBlock: true }).filter((issue) => issue.id === 'cms-collection-over-item-limit').map((issue) => issue.severity);
			expect(severities(list('blog-tag', 9) + list('categories', 12) + list('authors', 8) + list('topic', 20))).toEqual([]);
			expect(severities(list('blog', 7))).toEqual([]);
			expect(severities(list('blog', 8))).toEqual(['error']);
		});

		it('off: a warning with wouldBlock and one log call with the issue ID and correlation ID only; on: an error, no wouldBlock, no log call', async () => {
			const blog = page('/blog', NAV + list('blog', 8) + FOOTER);
			const find = (cmsItemCountBlock: boolean) => issues([blog], { cmsItemCountBlock }).filter((i) => i.id === 'cms-collection-over-item-limit');
			const [off] = find(false);
			expect(off.severity).toBe('warning');
			expect(off.details).toMatchObject({ wouldBlock: true, collections: ['blog'] });
			const emit = vi.fn(async () => undefined);
			await logCmsCountWouldBlock(find(false), 'corr-1', emit);
			expect(emit).toHaveBeenCalledTimes(1);
			expect(emit).toHaveBeenCalledWith({ event: 'validator.would_block', correlationId: 'corr-1', payload: { issueId: 'cms-collection-over-item-limit' } });

			const [on] = find(true);
			expect(on.severity).toBe('error');
			expect(on.details).not.toHaveProperty('wouldBlock');
			const none = vi.fn(async () => undefined);
			await logCmsCountWouldBlock(find(true), 'corr-2', none);
			expect(none).not.toHaveBeenCalled();
			expect(cmsCountWouldBlock(find(true))).toBe(false);
		});

		it('off, 7 items or a helper collection: no wouldBlock and no log call', async () => {
			const found = issues([page('/blog', NAV + list('blog', 7) + list('tags', 9) + FOOTER)], { cmsItemCountBlock: false });
			expect(cmsCountWouldBlock(found)).toBe(false);
			const emit = vi.fn(async () => undefined);
			await logCmsCountWouldBlock(found, 'corr-3', emit);
			expect(emit).not.toHaveBeenCalled();
		});

		describe('fixtures (setting on)', () => {
			const severities = (...audits: ReturnType<typeof page>[]) => issues(audits, { cmsItemCountBlock: true }).filter((i) => i.id === 'cms-collection-over-item-limit').map((i) => i.severity);

			it('8 items on a main collection blocks', () => {
				expect(severities(page('/', NAV + list('projects', 8) + FOOTER))).toEqual(['error']);
			});

			it('7 items on a main collection does not block', () => {
				expect(severities(page('/', NAV + list('projects', 7) + FOOTER))).toEqual([]);
			});

			it('8 items in a collection named "tags" does not block', () => {
				expect(severities(page('/', NAV + list('tags', 8) + FOOTER))).toEqual([]);
			});

			it('one item linked under two paths counts once', () => {
				const first7 = list('projects', 7);
				const body = (extra: string) => page('/', NAV + first7 + extra + FOOTER);
				// Item 0 again: a trailing slash, an absolute address, a query and a hash, another letter case, and a second page.
				const again = ['/projects/item-0/', `${SITE}/projects/item-0`, '/projects/item-0?ref=x#top', '/Projects/Item-0']
					.map((href) => `<div class="w-dyn-item"><a href="${href}">Item 0</a></div>`).join('');
				expect(severities(body(again))).toEqual([]);
				expect(severities(body(''), page('/about', NAV + list('projects', 7) + FOOTER))).toEqual([]);
			});
		});

		it('reads the variable: only "on" turns the block on', () => {
			expect([cmsItemCountBlockFromEnv({ CMS_ITEM_COUNT_BLOCK: 'on' }), cmsItemCountBlockFromEnv({ CMS_ITEM_COUNT_BLOCK: 'off' }), cmsItemCountBlockFromEnv({}), cmsItemCountBlockFromEnv(undefined)]).toEqual([true, false, false, false]);
		});

		it('accepts 7 items, and does not count static links', () => {
			const home = page('/', `${NAV}${list('blog', 7)}${Array.from({ length: 9 }, (_, i) => `<a href="/services/s-${i}">S</a>`).join('')}${FOOTER}`);
			expect(detail('cms-collection-over-item-limit', [home])).toBeUndefined();
		});
	});

	describe('changelog-future-date', () => {
		it('reports a date later than tomorrow, in the usual formats', () => {
			for (const written of ['December 23, 2026', 'Dec 23, 2026', '23 December 2026', '2026-12-23', 'Nov 27, 2026']) {
				const changelog = page('/changelog', `<h2>v1.0</h2><p>${written}</p><p>First release.</p>`);
				expect(detail('changelog-future-date', [changelog])?.[0].detail, written).toBe(`"${written}"`);
			}
		});

		it('accepts today, tomorrow and past dates, and reads only the Changelog page', () => {
			const changelog = page('/changelog', '<p>November 25, 2026</p><p>Nov 26, 2026</p><p>2026-10-01</p>');
			const blog = page('/blog', '<p>Join us on December 23, 2026</p>');
			expect(detail('changelog-future-date', [changelog, blog])).toBeUndefined();
		});
	});

	describe('powered-by-webflow-target', () => {
		const home = (footer: string) => page('/', `${NAV}<footer class="footer">${footer}</footer>`);

		it('reports a credit that opens another page of webflow.com or another address', () => {
			expect(detail('powered-by-webflow-target', [home('<a href="https://webflow.com/templates">Powered by Webflow</a>')])![0].detail).toContain('webflow.com/templates');
			expect(detail('powered-by-webflow-target', [home('Powered by <a href="https://www.webflow.co">Webflow</a>')])![0].detail).toContain('www.webflow.co');
		});

		it('reports a footer whose only webflow.com link is a designer profile', () => {
			expect(detail('powered-by-webflow-target', [home('Designed by <a href="https://webflow.com/templates/designers/studio">Studio</a> - Powered by Webflow')])).toBeDefined();
		});

		it('accepts a footer with a credit to the home page and a second Webflow link', () => {
			expect(detail('powered-by-webflow-target', [home('<a href="https://www.webflow.com">Webflow</a> <a href="https://webflow.com/templates/html/example">Example - Webflow template</a>')])).toBeUndefined();
		});

		it('accepts a credit to the home page, with a profile link next to it and with a tracking query', () => {
			expect(detail('powered-by-webflow-target', [home('Designed by <a href="https://webflow.com/templates/designers/studio">Studio</a>. Powered by <a href="https://webflow.com/?utm_source=template">Webflow</a>')])).toBeUndefined();
			expect(detail('powered-by-webflow-target', [home('<a href="https://www.webflow.com/">Powered by Webflow</a>')])).toBeUndefined();
		});
	});

	describe('gsap-interactions-instructions-page', () => {
		const gsap = '<script src="https://cdn.jsdelivr.net/npm/gsap@3.13.0/dist/gsap.min.js" type="text/javascript"></script>';
		const native = '<script src="https://cdn.prod.website-files.com/gsap/3.13.0/gsap.min.js" type="text/javascript"></script>';

		it('reports a site that loads GSAP and has no Instructions page', () => {
			expect(detail('gsap-interactions-instructions-page', [page('/', NAV + FOOTER + gsap)], { missingPaths: ['/instructions'] })).toBeDefined();
		});

		it('names the exact address, because a page in a folder does not count', () => {
			const inFolder = page('/info/instructions', '<h1>How to edit</h1>');
			const issue = issues([page('/', NAV + FOOTER + gsap), inFolder], { missingPaths: ['/instructions'] }).find((entry) => entry.id === 'gsap-interactions-instructions-page')!;
			expect(issue.message).toBe('The site loads its own GSAP script, but there is no Instructions page at /instructions');
			expect(issue.howToFix).toContain('move it to the root slug /instructions');
		});

		it('says nothing when the page exists, when its status is unknown, or when the blocking check already reports inline GSAP', () => {
			const home = page('/', NAV + FOOTER + gsap);
			expect(detail('gsap-interactions-instructions-page', [home, page('/instructions', '<h1>How to edit</h1>')], { missingPaths: [] })).toBeUndefined();
			expect(detail('gsap-interactions-instructions-page', [home])).toBeUndefined();
			const inline = page('/', `${NAV}${FOOTER}${gsap}<script>gsap.to('.hero', { opacity: 1 });</script>`);
			expect(detail('gsap-interactions-instructions-page', [inline], { missingPaths: ['/instructions'] })).toBeUndefined();
		});

		it('does not fire for the GSAP that Webflow Interactions load, but fires for a GSAP script from elsewhere', () => {
			const missing = { missingPaths: ['/instructions'] };
			expect(detail('gsap-interactions-instructions-page', [page('/', NAV + FOOTER + native)], missing)).toBeUndefined();
			const protocolRelative = '<script src="//cdn.prod.website-files.com/gsap/3.13.0/gsap.min.js"></script>';
			expect(detail('gsap-interactions-instructions-page', [page('/', NAV + FOOTER + protocolRelative)], missing)).toBeUndefined();
			// A GSAP file in the project's own asset folder is not Webflow's path, so it still counts as custom code.
			const ownFolder = `<script src="https://cdn.prod.website-files.com/${'a'.repeat(24)}/gsap.min.js"></script>`;
			expect(detail('gsap-interactions-instructions-page', [page('/', NAV + FOOTER + ownFolder)], missing)).toBeDefined();
			expect(detail('gsap-interactions-instructions-page', [page('/', NAV + FOOTER + gsap)], missing)).toBeDefined();
		});

		it('does not read a file that only has "gsap" inside another word', () => {
			const home = page('/', `${NAV}${FOOTER}<script src="https://cdn.example.com/js/logsapp.js"></script>`);
			expect(detail('gsap-interactions-instructions-page', [home], { missingPaths: ['/instructions'] })).toBeUndefined();
		});
	});

	describe('Licenses page text', () => {
		const video = '<div class="hero w-background-video"><video autoplay muted></video></div>';
		const lottie = '<div data-animation-type="lottie" data-src="https://cdn.example.com/a.json"></div>';

		it('reports a video or a Lottie animation that the Licenses page does not name', () => {
			const home = page('/', NAV + video + lottie + FOOTER);
			const licenses = page('/licenses', '<p>Photos: Unsplash license. Fonts: Open Font License.</p>');
			expect(detail('licenses-asset-type-not-listed', [home, licenses])![0].detail).toContain('video, Lottie animation');
		});

		it('accepts the other words creators use for a video or an animation', () => {
			const home = page('/', NAV + video + lottie + FOOTER);
			for (const sentence of ['Background: stock mp4 from Pexels. Icons: animated by Icons8.', 'Hero loop: Pexels. Motion: LottieFiles.', 'Reel from Coverr. Animations: LottieFiles.']) {
				expect(detail('licenses-asset-type-not-listed', [home, page('/licenses', `<p>${sentence}</p>`)]), sentence).toBeUndefined();
			}
		});


		it('accepts a Licenses page that names them', () => {
			const home = page('/', NAV + video + lottie + FOOTER);
			const licenses = page('/licenses', '<p>Hero footage: Pexels license. Animations: LottieFiles Simple License.</p>');
			expect(detail('licenses-asset-type-not-listed', [home, licenses])).toBeUndefined();
		});

		it('reads the content of the Licenses page, not its navbar or footer', () => {
			const home = page('/', NAV + video + FOOTER);
			const licenses = page('/licenses', '<div class="w-nav"><a href="/videos">Video library</a></div><p>Photos: Unsplash license.</p><footer class="footer">Designed by Studio. All icons from Flaticon.</footer>');
			expect(detail('licenses-asset-type-not-listed', [home, licenses])![0].detail).toContain('video');
			expect(detail('licenses-flaticon-attribution', [home, licenses])).toBeUndefined();
		});

		it('reports Flaticon with no attribution and no Premium license', () => {
			expect(detail('licenses-flaticon-attribution', [page('/licenses', '<p>All icons are from Flaticon.</p>')])).toBeDefined();
			expect(detail('licenses-flaticon-attribution', [page('/licenses', '<p>Icons from Flaticon, used under a Flaticon Premium license.</p>')])).toBeUndefined();
			expect(detail('licenses-flaticon-attribution', [page('/licenses', '<p>Icons made by Sample Author from www.flaticon.com</p>')])).toBeUndefined();
			expect(detail('licenses-flaticon-attribution', [page('/licenses', '<p>Flaticon free license, attribution below.</p>')])).toBeUndefined();
			expect(detail('licenses-flaticon-attribution', [page('/licenses', '<p>Flaticon icons, each author is credited on this page.</p>')])).toBeUndefined();
			expect(detail('licenses-flaticon-attribution', [page('/licenses', '<p>Flaticon, used with a paid subscription.</p>')])).toBeUndefined();
		});

		it('reports an AI image source that the page does not identify as AI', () => {
			expect(detail('licenses-ai-not-identified', [page('/licenses', '<p>All images are sourced from Lummi and Unsplash.</p>')])![0].detail).toContain('"Lummi"');
			expect(detail('licenses-ai-not-identified', [page('/licenses', '<p>Images: Lummi.ai - License | Pexels - License</p>')])).toBeDefined();
		});

		it('blocks on a missing asset type and on a source of AI images with no AI label', () => {
			const home = page('/', NAV + video + FOOTER);
			const licenses = page('/licenses', '<p>Photos: Lummi and Unsplash. Fonts: Open Font License.</p>');
			expect(issues([home, licenses]).map((issue) => [issue.id, issue.severity])).toEqual([
				['licenses-asset-type-not-listed', 'error'],
				['licenses-ai-not-identified', 'error']
			]);
		});

		it('only warns when the name of the source does not show that the template holds AI images', () => {
			const unclear = (sentence: string) => issues([page('/licenses', `<p>${sentence}</p>`)]).map((issue) => [issue.id, issue.severity]);
			for (const sentence of [
				// Magnific holds stock assets and AI-generated images.
				'Images: magnific.com and unsplash.com. Icons: Magnific Premium License.',
				// A general tool can be named for the copy, and a video tool makes no images.
				'Copy: written with ChatGPT. Photos: Unsplash.',
				'Images: Unsplash and ChatGPT.',
				'Videos: Kling.',
				// Firefly is also the name of a font.
				'Fonts: Firefly Sans. Photos: Unsplash.'
			]) {
				expect(unclear(sentence), sentence).toEqual([['licenses-ai-source-unclear', 'warning']]);
			}
			expect(detail('licenses-ai-source-unclear', [page('/licenses', '<p>Images: Magnific and Unsplash.</p>')])![0].detail).toContain('"Magnific"');
		});

		it('only warns when the page mentions AI in words the check does not know', () => {
			for (const sentence of [
				'Images: Lummi (AI). Fonts: Google.',
				'Images: Lummi (ai).',
				'Images: Lummi (Ai).',
				'Illustrations: AI illustrations from Midjourney.',
				'Download the images for free from Unsplash and Lummi AI.'
			]) {
				const result = issues([page('/licenses', `<p>${sentence}</p>`)]);
				// The new warning (a named AI image source, no statement of which images) comes with the old one, so counts stay comparable.
				expect(result.map((issue) => [issue.id, issue.severity]), sentence).toEqual([['licenses-ai-source-unclear', 'warning'], ['licenses-ai-images-not-identified', 'warning']]);
			}
		});

		it('does not read the end of an address as a mention of AI', () => {
			for (const sentence of ['Images: lummi.ai and unsplash.com.', 'Images: https://www.lummi.ai/ and https://leonardo.ai/', 'Photos: Lummi. Contact: hello@studio.ai. Main paid plan.']) {
				expect(issues([page('/licenses', `<p>${sentence}</p>`)]).map((issue) => [issue.id, issue.severity]), sentence).toEqual([['licenses-ai-not-identified', 'error']]);
			}
		});

		it('reports a source of AI images one time, as the finding that blocks', () => {
			expect(issues([page('/licenses', '<p>Images: Lummi, Magnific and ChatGPT by OpenAI.</p>')]).map((issue) => issue.id)).toEqual(['licenses-ai-not-identified']);
			expect(issues([page('/licenses', '<p>Images: Magnific. The hero images are AI-generated with Magnific.</p>')])).toEqual([]);
		});

		it('accepts a page that says the images are AI-generated, in the words creators use', () => {
			for (const sentence of [
				'Hero images are AI-generated with Lummi.',
				'Photography was generated with Lummi.',
				'Every sample image was made by the template author with Nano Banana.',
				'The portraits are AI images from Midjourney.'
			]) {
				expect(detail('licenses-ai-not-identified', [page('/licenses', `<p>${sentence}</p>`)]), sentence).toBeUndefined();
			}
		});

		it('does not read a font or a brand name as an AI image source', () => {
			expect(detail('licenses-ai-not-identified', [page('/licenses', '<p>Fonts: Sora and Flux Grotesk, Open Font License. OpenAI is a trademark of OpenAI.</p>')])).toBeUndefined();
		});
	});

	describe('assets-other-project', () => {
		const img = (prefix: string) => `<img src="https://cdn.prod.website-files.com/${prefix}/${prefix}_photo.webp" alt="Photo"/>`;
		const CMS = 'c'.repeat(24);
		const OTHER = 'd'.repeat(24);

		it('reports an asset folder that is neither the site nor the CMS database', () => {
			const home = page('/', `${NAV}${img(SITE_ID)}<div class="w-dyn-item">${img(CMS)}</div>${img(OTHER)}${FOOTER}`);
			const result = detail('assets-other-project', [home])!;
			expect(result).toHaveLength(1);
			expect(result[0].detail).toContain(`cdn.prod.website-files.com/${OTHER}/`);
		});

		it('accepts a folder that only CMS item pages use: an image bound to the item, with no list that shows it', () => {
			const blog = page('/blog', `${NAV}<div class="w-dyn-item"><a href="/blog/first-post">First post</a></div>${img(SITE_ID)}${FOOTER}`);
			const post = page('/blog/first-post', `${NAV}${img(SITE_ID)}${img(CMS)}${FOOTER}`);
			expect(detail('assets-other-project', [blog, post])).toBeUndefined();
		});

		it('accepts a CMS image on an item page that is read alone, as a current-page run does', () => {
			expect(detail('assets-other-project', [itemPage('/blog/first-post', `${NAV}${img(SITE_ID)}${img(CMS)}${FOOTER}`)])).toBeUndefined();
		});

		it('still reports another project\'s folder when a static page uses it too, on a run that reads item pages by their mark', () => {
			const home = page('/', `${NAV}${img(OTHER)}${FOOTER}`);
			const post = itemPage('/blog/first-post', `${NAV}${img(OTHER)}${img(CMS)}${FOOTER}`);
			const result = detail('assets-other-project', [home, post])!;
			expect(result).toHaveLength(1);
			expect(result[0].detail).toContain(OTHER);
		});

		it('reports another project\'s folder that item pages and static pages both use, for example in a shared component', () => {
			const blog = page('/blog', `${NAV}<div class="w-dyn-item"><a href="/blog/first-post">First post</a></div>${img(OTHER)}${FOOTER}`);
			const post = page('/blog/first-post', `${NAV}${img(OTHER)}${img(CMS)}${FOOTER}`);
			const result = detail('assets-other-project', [blog, post])!;
			expect(result).toHaveLength(1);
			expect(result[0].detail).toContain(OTHER);
		});

		it('accepts CMS images shown outside a list when another page shows that folder in a list, and the platform video control', () => {
			const home = page('/', `${NAV}${img(SITE_ID)}${img(CMS)}${img('6022af993a6b2191db3ed10c')}${FOOTER}`);
			const blog = page('/blog', `<div class="w-dyn-item">${img(CMS)}</div>`);
			expect(detail('assets-other-project', [home, blog])).toBeUndefined();
		});
	});
});

describe('Licenses and form label checks (owner ruling of December 8, 2026)', () => {
	const intro = '<p>All graphical assets in this template are licensed for personal and commercial use. If you\'d like to use a specific asset, please check the license below.</p>';
	const photos = '<p>Photos: Unsplash license.</p>';
	const licensesOf = (body: string) => page('/licenses', `${NAV}${intro}${body}${FOOTER}`);

	describe('form-labels-missing (error, every crawled page)', () => {
		const form = (fields: string) => `<form class="w-form" name="wf-form-Contact" data-name="Contact">${fields}<input type="submit" value="Send"/></form>`;
		const input = (attrs: string) => `<input class="w-input" type="text" ${attrs}/>`;

		it('reports two name fields that have only a placeholder, on the contact page and not on the home page', () => {
			const contact = page('/contact', NAV + form(input('id="first" name="First" placeholder="First Name"') + input('id="last" name="Last" placeholder="Last Name"')) + FOOTER);
			const home = page('/', NAV + FOOTER);
			const found = issueOf('form-labels-missing', [home, contact])!;
			expect(found.severity).toBe('error');
			expect(found.category).toBe('Accessibility & WCAG');
			expect(found.details?.pages).toEqual([{ url: `${SITE}/contact`, detail: '2 input(s) without a label: text input "First Name", text input "Last Name"' }]);
		});

		it('reports labels whose "for" value is not the id of their input', () => {
			const markup = form(
				'<label for="name">Email address</label>' + input('id="Email" name="Email"') + '<label for="name">Company</label>' + input('id="Company" name="Company"')
			);
			expect(detail('form-labels-missing', [page('/contact', NAV + markup + FOOTER)])![0].detail).toContain('2 input(s)');
		});

		it('reports a message field with no label', () => {
			const markup = form('<label for="n">Name</label>' + input('id="n"') + '<textarea id="msg" name="Message" placeholder="Your message"></textarea>');
			expect(detail('form-labels-missing', [page('/contact', NAV + markup + FOOTER)])![0].detail).toBe('1 input(s) without a label: textarea "Your message"');
		});

		it('does not read the password page input or the reCAPTCHA response field, which are platform markup', () => {
			const password = '<div class="w-password-page w-form"><form class="w-password-page"><input class="w-password-page w-input" type="password" placeholder="Enter your password"/></form></div>';
			const captcha = form('<textarea id="g-recaptcha-response" name="g-recaptcha-response"></textarea>');
			expect(issueOf('form-labels-missing', [page('/401', password), page('/contact', NAV + captcha + FOOTER)])).toBeUndefined();
		});

		it('does not count a wrapping label whose "for" points to another input', () => {
			const markup = form('<label for="name">Email<input class="w-input" type="email" id="email"/></label>');
			expect(detail('form-labels-missing', [page('/contact', NAV + markup + FOOTER)])![0].detail).toContain('1 input(s)');
		});

		it('lets a wrapping label name only its first control', () => {
			const markup = form('<label>Full name<input class="w-input" type="text" id="first"/><input class="w-input" type="text" id="last"/></label>');
			expect(detail('form-labels-missing', [page('/contact', NAV + markup + FOOTER)])![0].detail).toBe('1 input(s) without a label: text input "last"');
		});

		it('passes a form whose inputs have a linked label, a wrapping label or an aria-label', () => {
			const markup = form(
				'<label for="n">Name</label>' + input('id="n"') + '<label class="w-checkbox"><input type="checkbox" name="agree"/><span>I agree</span></label>' +
					'<textarea id="msg" aria-label="Message"></textarea><input type="hidden" name="source" value="x"/>'
			);
			expect(issueOf('form-labels-missing', [page('/contact', NAV + markup + FOOTER)])).toBeUndefined();
		});
	});

	describe('licenses-asset-type-not-listed: video (error)', () => {
		const lightbox = '<a class="w-inline-block w-lightbox" href="#"><img src="/p.jpg" alt="Play"/><script type="application/json" class="w-json">{"items":[{"type":"video","url":"https://www.youtube.com/watch?v=abc"}],"group":"films"}</script></a>';
		const embed = '<div class="w-video w-embed"><iframe src="https://www.youtube.com/embed/abc" title="Film"></iframe></div>';
		const vimeo = '<iframe src="https://player.vimeo.com/video/123" title="Film"></iframe>';

		it('counts a YouTube embed, a Vimeo embed and a lightbox video as a video of the template', () => {
			for (const markup of [lightbox, embed, vimeo]) {
				expect(detail('licenses-asset-type-not-listed', [page('/', NAV + markup + FOOTER), licensesOf(photos)])![0].detail).toContain('video');
			}
		});

		it('does not count a lightbox that opens images', () => {
			const images = '<a class="w-lightbox" href="#"><script class="w-json">{"items":[{"type":"image","url":"/a.jpg"}]}</script></a>';
			expect(issueOf('licenses-asset-type-not-listed', [page('/', NAV + images + FOOTER), licensesOf(photos)])).toBeUndefined();
		});

		it('is not met by the word "video" in the introduction or in an entry that is about something else', () => {
			const home = page('/', NAV + embed + FOOTER);
			const elsewhere = licensesOf('<p>Photos: Unsplash license. Videos and photos are listed on this page.</p>'.replace('. Videos', '</p><p>Videos'));
			expect(issueOf('licenses-asset-type-not-listed', [home, elsewhere])).toBeDefined();
			expect(issueOf('licenses-asset-type-not-listed', [home, licensesOf('<p>Our video team made nothing here.</p><p>Photos: Unsplash license.</p>')])).toBeDefined();
			expect(issueOf('licenses-asset-type-not-listed', [home, page('/licenses', `${NAV}<p>All photos and video footage in this template are licensed for personal and commercial use.</p>${FOOTER}`)])).toBeDefined();
		});

		it('is met by an entry that names the video and gives its source, as a paragraph, a list item, a row or a heading section', () => {
			const home = page('/', NAV + embed + FOOTER);
			for (const body of [
				'<p>Videos: YouTube, license link on each video.</p>',
				'<ul><li>Photos: Unsplash license</li><li>Hero video: <a href="https://www.pexels.com/license/">Pexels</a></li></ul>',
				'<div class="row"><div class="cell">Video</div><div class="cell"><a href="https://www.pexels.com/license/">Pexels License</a></div></div>',
				'<div><h3>Videos</h3><div><a href="https://www.pexels.com/license/">Pexels License</a></div></div>',
				'<div><h2><strong>Videos</strong></h2><p><a href="https://www.pexels.com/license/">Pexels License</a></p></div>'
			]) {
				expect(issueOf('licenses-asset-type-not-listed', [home, licensesOf(body)]), body).toBeUndefined();
			}
		});

		it('keeps the error severity and the existing id', () => {
			expect(issueOf('licenses-asset-type-not-listed', [page('/', NAV + lightbox + FOOTER), licensesOf(photos)])!.severity).toBe('error');
		});
	});

	describe('licenses-ai-images-not-identified (warning)', () => {
		it('warns when an AI image source is named and AI is mentioned without saying which images', () => {
			const found = issueOf('licenses-ai-images-not-identified', [licensesOf('<p>Images: Lummi (AI). Fonts: Google.</p>')])!;
			expect(found.severity).toBe('warning');
			expect(found.details?.pages).toEqual([{ url: `${SITE}/licenses`, detail: '"Lummi" is named; the page does not say which images are AI-generated' }]);
		});

		it('leaves the error to the existing check when the page does not mention AI at all', () => {
			const result = issues([licensesOf('<p>Images: Lummi and Unsplash.</p>')]).map((issue) => [issue.id, issue.severity]);
			expect(result).toEqual([['licenses-ai-not-identified', 'error']]);
		});

		it('passes a page that says which images are AI-generated, and does not read an ambiguous source as an AI image source', () => {
			expect(issueOf('licenses-ai-images-not-identified', [licensesOf('<p>Hero and team images: generated with Lummi.</p>')])).toBeUndefined();
			expect(issueOf('licenses-ai-images-not-identified', [licensesOf('<p>Images: Magnific and Unsplash. AI images are marked.</p>')])).toBeUndefined();
		});
	});

	describe('licenses-icons-logos-not-listed (warning)', () => {
		const icon = '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M0 0h16v16H0z"/></svg>';
		const strip = (count: number, cls = 'client-logo') => `<div class="logo-row">${Array.from({ length: count }, (_, i) => `<img class="${cls}" src="/l${i}.png" alt="Brand ${i}"/>`).join('')}</div>`;

		it('warns for inline SVG icons when the page has no icons entry', () => {
			const found = issueOf('licenses-icons-logos-not-listed', [page('/', NAV + `<a href="/about">${icon}</a>` + FOOTER), licensesOf(photos)])!;
			expect(found.severity).toBe('warning');
			expect(found.details?.pages).toEqual([{ url: `${SITE}/licenses`, detail: 'used in the template, with no icons or logos entry on the page: SVG icons' }]);
		});

		it('warns for a row of three logos and for a marquee of images', () => {
			expect(detail('licenses-icons-logos-not-listed', [page('/', NAV + '<p>Trusted by teams</p>' + strip(5) + FOOTER), licensesOf(photos)])![0].detail).toContain('a logo strip');
			const marquee = `<div class="marquee-track">${Array.from({ length: 4 }, (_, i) => `<img src="/m${i}.png" alt="x"/>`).join('')}</div>`;
			expect(detail('licenses-icons-logos-not-listed', [page('/', NAV + marquee + FOOTER), licensesOf(photos)])![0].detail).toContain('a logo strip');
		});

		it('does not count two logos, or logos in the navbar or the footer', () => {
			expect(issueOf('licenses-icons-logos-not-listed', [page('/', NAV + strip(2) + FOOTER), licensesOf(photos)])).toBeUndefined();
			expect(issueOf('licenses-icons-logos-not-listed', [page('/', `${NAV}<footer class="footer">${strip(4)}<a href="/licenses">Licenses</a></footer>`), licensesOf(photos)])).toBeUndefined();
		});

		it('passes a page with an icons entry or a logos entry', () => {
			const home = page('/', NAV + icon + strip(4) + FOOTER);
			for (const body of ['<p>Icons: Phosphor, MIT license.</p>', '<ul><li>Logos: Logoipsum placeholder logos, free license</li></ul>', '<p>Icons and logos: drawn by the author for this template.</p>']) {
				expect(issueOf('licenses-icons-logos-not-listed', [home, licensesOf(body)]), body).toBeUndefined();
			}
		});
	});
});

// Group 2 (December 8, 2026). Each fixture is written from the markup that a reviewer described in a stored run, and no page text beyond that.
describe('Review-note checks, group 2', () => {
	const OTHER = 'd'.repeat(24);
	const ids = (audits: ReturnType<typeof page>[], context: ReviewNoteContext = {}) => issues(audits, context).map((issue) => issue.id);

	describe('links-placeholder-href: "#" followed by an address, and the 404 page', () => {
		it('flags the "Get the tickets" button whose link is "#" in front of a gumroad.com address (Cordelia Vane)', () => {
			const home = page('/', `${NAV}<a href="#https://gumroad.com/l/tickets" class="button w-button">Get the tickets</a><a href="#https://www.skyscanner.net/" class="button w-button">Get the tickets</a>${FOOTER}`);
			expect(detail('links-placeholder-href', [home])).toEqual([{ url: `${SITE}/`, detail: expect.stringContaining('2 button link(s)') }]);
		});

		it('flags the "Back to home" button of the 404 page whose link is "#" (Biorythm)', () => {
			const notFound = page('/404', `${NAV}<a href="#" class="button w-button">Back to home</a>${FOOTER}`);
			expect(detail('links-placeholder-href', [notFound])).toHaveLength(1);
		});

		it('flags About, Experience and Contact Me with "#" on the 404 page, and does not read the utility pages (Rowland)', () => {
			const links = '<a href="#" class="nav-link">About</a><a href="#" class="nav-link">Experience</a><a href="#" class="nav-link">Contact Me</a>';
			const notFound = page('/404', `<div class="navbar w-nav"><nav class="w-nav-menu">${links}</nav></div>${FOOTER}`);
			const licenses = page('/licenses', `<div class="navbar w-nav"><nav class="w-nav-menu">${links}</nav></div>${FOOTER}`);
			const changelog = page('/changelog', `<div class="navbar w-nav"><nav class="w-nav-menu">${links}</nav></div>${FOOTER}`);
			const password = page('/401', `<a href="#" class="button w-button">Back to home</a>`);
			expect(detail('links-placeholder-href', [notFound])?.[0].detail).toContain('3 navigation link(s)');
			expect(detail('links-placeholder-href', [licenses, changelog, password])).toBeUndefined();
		});

		it('passes the correct pages: a real address after no "#", links to the home page, and a "#section" link', () => {
			const home = page('/', `${NAV}<a href="https://gumroad.com/l/tickets" class="button w-button">Get the tickets</a><a href="/#about" class="button w-button">About</a>${FOOTER}`);
			const notFound = page('/404', `${NAV}<a href="/" class="button w-button">Back to home</a>${FOOTER}`);
			expect(ids([home, notFound])).not.toContain('links-placeholder-href');
		});
	});

	describe('assets-other-project: the favicon, the webclip and the Lottie file', () => {
		it('flags three favicon files from another project (Hukum)', () => {
			const head = [48, 180, 192].map((size, i) => `<link rel="${i === 0 ? 'shortcut icon' : i === 1 ? 'apple-touch-icon' : 'icon'}" href="https://cdn.prod.website-files.com/${OTHER}/f${size}.png" type="image/png"/>`).join('');
			const home = page('/', `${NAV}${FOOTER}`, head);
			expect(detail('assets-other-project', [home])?.[0].detail).toBe(`3 asset reference(s) in cdn.prod.website-files.com/${OTHER}/`);
		});

		it('flags a Lottie file of another project in the menu icon (Trailnote)', () => {
			const home = page('/', `<div class="navbar w-nav"><div data-animation-type="lottie" data-src="https://cdn.prod.website-files.com/${OTHER}/menu.json" data-w-id="x"></div><nav class="w-nav-menu"><a href="/">Home</a></nav></div>${FOOTER}`);
			expect(detail('assets-other-project', [home])).toHaveLength(1);
		});

		it('passes the favicon and the Lottie file of this project, and Webflow\'s own asset', () => {
			const head = `<link rel="icon" href="https://cdn.prod.website-files.com/${SITE_ID}/favicon.png"/><link rel="apple-touch-icon" href="https://cdn.prod.website-files.com/${SITE_ID}/webclip.png"/><link rel="stylesheet" href="https://cdn.prod.website-files.com/${OTHER}/site.css"/>`;
			const home = page('/', `<div data-animation-type="lottie" data-src="https://cdn.prod.website-files.com/${SITE_ID}/menu.json"></div>${NAV}${FOOTER}`, head);
			expect(ids([home])).not.toContain('assets-other-project');
		});
	});

	describe('instructions-library-not-named', () => {
		const LENIS_HEAD = '<link rel="stylesheet" href="https://unpkg.com/lenis@1.3.4/dist/lenis.css"/>';
		const LENIS_BODY = '<script src="https://unpkg.com/lenis@1.3.4/dist/lenis.min.js"></script>';

		it('warns when Lenis loads and the Instructions page says "No custom code is required" (Rofora, Acadify)', () => {
			const home = page('/', `${NAV}${FOOTER}${LENIS_BODY}`, LENIS_HEAD);
			const instructions = page('/instructions', `${NAV}<p>No custom code is required.</p>${FOOTER}`);
			const [issue] = issues([home, instructions]).filter((i) => i.id === 'instructions-library-not-named');
			expect(issue.severity).toBe('warning');
			expect(issue.details?.pages).toEqual([{ url: `${SITE}/`, detail: 'Lenis is loaded; the Instructions page does not name it' }]);
		});

		it('warns for a Lenis script that runs inline, and for a stylesheet alone (Kelvaro)', () => {
			const inline = page('/', `${NAV}${FOOTER}<script>const lenis = new Lenis({ lerp: 0.1 });</script>`);
			const sheet = page('/', `${NAV}${FOOTER}`, LENIS_HEAD);
			const instructions = page('/instructions', `${NAV}<p>Fonts and colors.</p>${FOOTER}`);
			expect(ids([inline, instructions])).toContain('instructions-library-not-named');
			expect(ids([sheet, instructions])).toContain('instructions-library-not-named');
		});

		it('warns for the other known libraries, and when the site has no Instructions page', () => {
			const home = page('/', `${NAV}${FOOTER}<script src="https://cdn.jsdelivr.net/npm/swiper@11/swiper-bundle.min.js"></script><script>new Splide(".x").mount();</script>`);
			const names = (issues([home], { missingPaths: ['/instructions'] }).find((i) => i.id === 'instructions-library-not-named')?.details?.pages as Array<{ detail: string }>).map((p) => p.detail);
			expect(names).toEqual([
				'Swiper is loaded; there is no Instructions page at /instructions',
				'Splide is loaded; there is no Instructions page at /instructions'
			]);
		});

		it('passes when the Instructions page names the library, and when no library loads', () => {
			const home = page('/', `${NAV}${FOOTER}${LENIS_BODY}`, LENIS_HEAD);
			const named = page('/instructions', `${NAV}<h2>Smooth scroll</h2><p>The site uses Lenis. The code is in Site settings, Custom code. Delete it to turn it off.</p>${FOOTER}`);
			const plain = page('/', `${NAV}${FOOTER}`);
			expect(ids([home, named])).not.toContain('instructions-library-not-named');
			expect(ids([plain, page('/instructions', `${NAV}<p>No custom code is required.</p>${FOOTER}`)])).not.toContain('instructions-library-not-named');
		});

		it('says nothing when the Instructions page was not read and is not known to be missing', () => {
			const home = page('/', `${NAV}${FOOTER}${LENIS_BODY}`);
			expect(ids([home])).not.toContain('instructions-library-not-named');
		});
	});

	describe('self-promotion-wording', () => {
		it('warns for a sales page: "Trusted by 2,000+ customers", an offer to send or sell the Figma file, and a Figma preview link (Syntra-Tec)', () => {
			const overview = page('/overview', `${NAV}<h2>Trusted by 2,000+ customers</h2><p>Ask us by email and we send or sell the Figma file.</p><a href="https://www.figma.com/design/abc123/Preview">Figma preview</a>${FOOTER}`);
			const [issue] = issues([overview]).filter((i) => i.id === 'self-promotion-wording');
			expect(issue.severity).toBe('warning');
			const text = (issue.details?.pages as Array<{ detail: string }>)[0].detail;
			expect(text).toContain('link to www.figma.com/design/abc123/Preview');
			expect(text).toContain('send or sell the Figma file');
			expect(text).toContain('Trusted by 2,000+ customers');
		});

		it('warns for other offers and sales words', () => {
			for (const sentence of ['Buy the Figma file for $49.', 'The Figma file is available by email.', 'Request Figma file.', 'Buy this template now.', 'Trusted by over 1000+ companies']) {
				expect(ids([page('/', `${NAV}<p>${sentence}</p>${FOOTER}`)]), sentence).toContain('self-promotion-wording');
			}
		});

		it('does not read a discount, a promo code or a "happy clients" counter: pricing and shop templates show them as sample content', () => {
			expect(ids([page('/pricing', `${NAV}<p>Save 20% off on the yearly plan. 1K+ Happy Customers. Use the promo code LAUNCH.</p>${FOOTER}`)])).not.toContain('self-promotion-wording');
		});

		it('passes a correct page: plain copy, a link to Figma\'s legal terms, and Licenses, Changelog and Instructions pages that name Figma', () => {
			const home = page('/', `${NAV}<p>Our customers rate us. Design that fits your team.</p><a href="https://www.figma.com/legal/ai-terms/">Terms</a>${FOOTER}`);
			const licenses = page('/licenses', `${NAV}<p>The Figma file is available by email. Trusted by 2,000+ customers.</p><a href="https://www.figma.com/design/x">Figma</a>${FOOTER}`);
			const instructions = page('/instructions', `${NAV}<p>Buy the Figma file for $49.</p>${FOOTER}`);
			expect(ids([home, licenses, instructions])).not.toContain('self-promotion-wording');
		});
	});
});
