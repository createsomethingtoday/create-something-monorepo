import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { AirtableClient } from '../src/airtable.js';
import {
  blockDisplayClasses,
  compileSearchPattern,
  decodeHtmlEntities,
  extractHeadings,
  extractImages,
  extractMetaTags,
  extractPageTitle,
  extractVisibleText,
  fetchPublishedPageText,
  MAX_BLOCK_CLASS_CSS_CHARS,
  MAX_BLOCK_CLASS_STYLESHEET_CHARS,
  MAX_BLOCK_CLASS_VARIANTS,
  searchPage,
} from '../src/published-page-text.js';
import { PublishedSiteStylesheetError } from '../src/published-site-stylesheet.js';
import { registerTools, WRITE_TOOL_NAMES } from '../src/tools.js';

const PAGE_URL = 'https://example-template.webflow.io/about';

const PAGE_HTML = `<!DOCTYPE html><!-- Last Published: today --><html lang="en"><head>
<title>About &amp; Team | Example</title>
<meta content="We build calm websites &mdash; fast." name="description"/>
<meta content="About | Example" property="og:title"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<link rel="canonical" href="https://example-template.webflow.io/about"/>
<style>.hidden-in-head { display: none; }</style>
<script>var headScript = "Lorem ipsum in a script";</script>
</head><body>
<div class="nav"><a href="/" class="brand w-nav-brand"><img src="https://cdn.prod.website-files.com/68a1/logo%20mark.svg" alt="Example logo"/></a>
<a href="/pricing">Pricing</a><a href="#">Blog</a><a>No target</a></div>
<h1>About the <span>team</span></h1>
<p>We are 12 people.<br/>Lorem ipsum dolor sit amet.</p>
<h3>Our&nbsp;values</h3>
<ul><li>Calm &#8212; always</li><li>Fast &#x2764;</li></ul>
<img src="https://cdn.prod.website-files.com/68a1/team.jpg?v=2" alt="">
<img src="/images/office.png">
<img alt="Lorem placeholder image" data-src="https://cdn.prod.website-files.com/68a1/hero.webp">
<svg><title>Icon title that is not copy</title><path d="M0 0"/></svg>
<noscript><p>Enable scripts</p></noscript>
<script>document.write("lorem from a script")</script>
<div class="footer"><a href="https://webflow.com/templates">Made in Webflow</a> &copy; 2026</div>
</body></html>`;

function fetcherFor(routes: Record<string, { status?: number; body?: string; headers?: Record<string, string> }>, calls: Array<{ url: string; redirect?: string }> = []) {
  const fetcher: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, redirect: init?.redirect });
    const route = routes[url];
    if (!route) return new Response('not found', { status: 404 });
    return new Response(route.status && route.status >= 300 && route.status < 400 ? null : (route.body ?? ''), {
      status: route.status ?? 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', ...(route.headers ?? {}) },
    });
  };
  return { fetcher, calls };
}

test('decodeHtmlEntities decodes named and numeric references and leaves an unknown name as written', () => {
  assert.equal(decodeHtmlEntities('A &amp; B &#8212; C &#x2764; &nbsp;D &unknownname; &copy;'), 'A & B — C ❤  D &unknownname; ©');
});

test('extractVisibleText keeps link targets, breaks lines on blocks, and drops script, style, svg and noscript', () => {
  const { text, linkCount } = extractVisibleText(PAGE_HTML);
  const lines = text.split('\n');
  assert.ok(lines.includes('[A:/pricing] Pricing'));
  assert.ok(lines.includes('[A:#] Blog'), 'a placeholder link target is visible');
  assert.ok(lines.includes('About the team'));
  assert.ok(lines.includes('We are 12 people.'));
  assert.ok(lines.includes('Lorem ipsum dolor sit amet.'));
  assert.ok(lines.includes('Our values'));
  assert.ok(lines.includes('Calm — always'));
  assert.ok(lines.some((line) => line.startsWith('[A:https://webflow.com/templates] Made in Webflow')));
  assert.equal(linkCount, 4, 'an anchor with no href is not a link target');
  for (const hidden of ['headScript', 'from a script', 'Icon title', 'Enable scripts', 'hidden-in-head', 'About & Team']) {
    assert.equal(text.includes(hidden), false, hidden);
  }
});

test('extractHeadings, extractImages and extractMetaTags read the page parts', () => {
  assert.deepEqual(extractHeadings(PAGE_HTML), [
    { level: 1, text: 'About the team' },
    { level: 3, text: 'Our values' },
  ]);
  assert.deepEqual(extractImages(PAGE_HTML), [
    { file: 'logo mark.svg', alt: 'Example logo' },
    { file: 'team.jpg', alt: '' },
    { file: 'office.png', alt: null },
    { file: 'hero.webp', alt: 'Lorem placeholder image' },
  ]);
  assert.deepEqual(extractMetaTags(PAGE_HTML).meta, [
    { key: 'description', content: 'We build calm websites — fast.' },
    { key: 'og:title', content: 'About | Example' },
    { key: 'viewport', content: 'width=device-width, initial-scale=1' },
    { key: 'canonical', content: 'https://example-template.webflow.io/about' },
  ]);
});

test('fetchPublishedPageText returns the text, headings, meta tags and images of the page', async () => {
  const { fetcher, calls } = fetcherFor({ [PAGE_URL]: { body: PAGE_HTML } });
  const result = await fetchPublishedPageText({ published_url: `${PAGE_URL}#team` }, { fetcher });

  assert.deepEqual(calls, [{ url: PAGE_URL, redirect: 'manual' }]);
  assert.equal(result.final_url, PAGE_URL);
  assert.equal(result.title, 'About & Team | Example');
  assert.equal(result.lang, 'en');
  assert.equal(result.headings_total, 2);
  assert.equal(result.images_total, 4);
  assert.equal(result.images_without_alt_attribute, 1);
  assert.equal(result.images_with_empty_alt, 1);
  assert.equal(result.link_count, 4);
  assert.equal(result.search, null);
  assert.equal(result.text_truncated, false);
  assert.equal(result.next_offset, null);
  assert.equal(result.text_total_chars, result.text!.length);
  assert.match(result.notes[0]!, /no script run/);
});

test('search matches the visible text and the alt text, and leaves the page text out', async () => {
  const { fetcher } = fetcherFor({ [PAGE_URL]: { body: PAGE_HTML } });
  const result = await fetchPublishedPageText({ published_url: PAGE_URL, search: 'lorem|placeholder' }, { fetcher });

  assert.equal('text' in result, false, 'a search answer is the hits');
  assert.equal(result.search?.text_hits, 1, 'the script text is not visible text');
  assert.match(result.search!.text_contexts[0]!.context, /We are 12 people\. Lorem ipsum dolor sit amet\./);
  assert.equal(result.search?.alt_hits, 2);
  assert.deepEqual(result.search?.alt_matches, [{ file: 'hero.webp', alt: 'Lorem placeholder image' }]);

  const sensitive = await fetchPublishedPageText({ published_url: PAGE_URL, search: 'lorem', case_sensitive: true, include_text: true }, { fetcher });
  assert.equal(sensitive.search?.text_hits, 0);
  assert.equal(sensitive.search?.alt_hits, 0);
  assert.equal(typeof sensitive.text, 'string', 'include_text=true returns the text with the hits');

  // A link target is part of the text, so a search finds a placeholder link.
  const links = await fetchPublishedPageText({ published_url: PAGE_URL, search: '\\[A:#\\]' }, { fetcher });
  assert.equal(links.search?.text_hits, 1);
});

test('the text is paged with max_chars and offset', async () => {
  const { fetcher } = fetcherFor({ [PAGE_URL]: { body: `<html><body><p>${'word '.repeat(400)}</p></body></html>` } });
  const first = await fetchPublishedPageText({ published_url: PAGE_URL, max_chars: 500 }, { fetcher });
  assert.equal(first.text_chars_returned, 500);
  assert.equal(first.text_truncated, true);
  assert.equal(first.next_offset, 500);
  const last = await fetchPublishedPageText({ published_url: PAGE_URL, max_chars: 200_000, offset: first.next_offset! }, { fetcher });
  assert.equal(last.text_truncated, false);
  assert.equal(first.text_total_chars, 500 + last.text_chars_returned!);
});

test('only a published *.webflow.io address is fetched', async () => {
  const { fetcher, calls } = fetcherFor({});
  for (const bad of [
    'https://example.com/',
    'http://example-template.webflow.io/',
    'https://webflow.io/',
    'https://preview.webflow.com/preview/example-template',
    'https://example-template.webflow.io.example.com/',
    'https://cdn.prod.website-files.com/68a1/page.html',
    'https://127.0.0.1/',
  ]) {
    await assert.rejects(
      fetchPublishedPageText({ published_url: bad }, { fetcher }),
      (error: unknown) => error instanceof PublishedSiteStylesheetError && error.code === 'INVALID_PUBLISHED_URL',
      bad,
    );
  }
  assert.equal(calls.length, 0, 'a refused address costs no network call');
});

test('a redirect inside the published site is followed; a redirect to another host is not', async () => {
  const inside = fetcherFor({
    'https://example-template.webflow.io/old': { status: 301, headers: { Location: '/about' } },
    [PAGE_URL]: { body: PAGE_HTML },
  });
  const moved = await fetchPublishedPageText({ published_url: 'https://example-template.webflow.io/old' }, { fetcher: inside.fetcher });
  assert.equal(moved.final_url, PAGE_URL);
  assert.ok(moved.notes.some((note) => note.includes(`redirected to ${PAGE_URL}`)));

  for (const location of ['https://example.com/landing', 'http://example-template.webflow.io/about', 'https://169.254.169.254/latest/meta-data']) {
    const outside = fetcherFor({ 'https://example-template.webflow.io/old': { status: 302, headers: { Location: location } } });
    await assert.rejects(
      fetchPublishedPageText({ published_url: 'https://example-template.webflow.io/old' }, { fetcher: outside.fetcher }),
      (error: unknown) => error instanceof PublishedSiteStylesheetError && error.code === 'REDIRECT_OFF_PUBLISHED_HOST',
      location,
    );
    assert.equal(outside.calls.length, 1, `the redirect to ${location} was not fetched`);
  }

  const loop = fetcherFor({ 'https://example-template.webflow.io/loop': { status: 302, headers: { Location: '/loop' } } });
  await assert.rejects(
    fetchPublishedPageText({ published_url: 'https://example-template.webflow.io/loop' }, { fetcher: loop.fetcher }),
    (error: unknown) => error instanceof PublishedSiteStylesheetError && error.code === 'TOO_MANY_REDIRECTS',
  );
});

test('a page that is not found is an error with the status', async () => {
  const { fetcher } = fetcherFor({});
  await assert.rejects(
    fetchPublishedPageText({ published_url: 'https://example-template.webflow.io/missing' }, { fetcher }),
    (error: unknown) => error instanceof PublishedSiteStylesheetError && error.code === 'PUBLISHED_SITE_HTTP_ERROR' && error.status === 404,
  );
});

test('a search pattern that is not valid, or that can run for a very long time, is refused before the fetch', async () => {
  const { fetcher, calls } = fetcherFor({ [PAGE_URL]: { body: PAGE_HTML } });
  for (const pattern of ['(unclosed', '(a+)+$', '(\\w*)*x', '(?:a|b+){2,}', '(a|aa)+$', '[]|(a|aa)+$', '[^]|(a|aa)+$', '[]a?a?a?b', '(a|a)(a|a)b', 'a?a?a?b', '\\d+\\s*px', '(?=a)b', '(?<n>a)', '(a)\\1', 'a{1,500}', 'a+|b+|c+|d+|e+', 'x'.repeat(201)]) {
    await assert.rejects(
      fetchPublishedPageText({ published_url: PAGE_URL, search: pattern }, { fetcher }),
      (error: unknown) => error instanceof PublishedSiteStylesheetError && error.code === 'INVALID_SEARCH_PATTERN',
      pattern,
    );
  }
  assert.equal(calls.length, 0);
  assert.ok(compileSearchPattern('lorem\\s+ipsum|\\bTODO\\b|(?:coming soon)', false) instanceof RegExp);
});

test('template_review_get_published_page_text is a read-only tool that read-only sessions see', async () => {
  const names: string[] = [];
  const handlers = new Map<string, (args: Record<string, unknown>) => Promise<{ content: Array<{ text?: string }>; isError?: boolean }>>();
  const annotations = new Map<string, Record<string, unknown>>();
  const server = {
    registerTool() {},
    tool(name: string, ...args: unknown[]) {
      names.push(name);
      handlers.set(name, args.at(-1) as never);
      if (args.length >= 4) annotations.set(name, args.at(-2) as Record<string, unknown>);
    },
  } as unknown as McpServer;
  const { fetcher } = fetcherFor({ [PAGE_URL]: { body: PAGE_HTML } });
  registerTools(server, () => ({}) as AirtableClient, () => null, { fetcher }, { allowWrites: false });

  const tool = 'template_review_get_published_page_text';
  assert.ok(names.includes(tool));
  assert.equal(WRITE_TOOL_NAMES.has(tool), false);
  assert.equal(annotations.get(tool)?.readOnlyHint, true);

  const ok = JSON.parse((await handlers.get(tool)!({ published_url: PAGE_URL, search: 'lorem' })).content[0]!.text!) as { ok: boolean; data: { search: { text_hits: number }; headings: unknown[] } };
  assert.equal(ok.ok, true);
  assert.equal(ok.data.search.text_hits, 1);
  assert.equal(ok.data.headings.length, 2);

  const refused = await handlers.get(tool)!({ published_url: 'https://example.com/' });
  assert.equal(refused.isError, true);
  assert.equal((JSON.parse(refused.content[0]!.text!) as { error: { code: string } }).error.code, 'INVALID_PUBLISHED_URL');
});

test('a pattern with a quantifier runs on short pieces, and a pattern with none runs on the full text', () => {
  const text = `Price from $49 each\n${'word '.repeat(100)}lorem\nipsum`;
  const literal = searchPage(compileSearchPattern('lorem ipsum', false), text, [], 'lorem ipsum', false);
  assert.equal(literal.text_hits, 1, 'a pattern with no quantifier finds a hit across a line end');
  assert.deepEqual(literal.notes, []);

  const bounded = searchPage(compileSearchPattern('\\$\\d+', false), text, [], '\\$\\d+', false);
  assert.equal(bounded.text_hits, 1);
  assert.match(bounded.text_contexts[0]!.context, /Price from \$49 each/);
  assert.match(bounded.notes[0]!, /pieces of 300 characters/);
  assert.equal(searchPage(compileSearchPattern('lorem\\s+ipsum', false), text, [], 'lorem\\s+ipsum', false).text_hits, 0, 'the limit is stated in notes');

  // The worst allowed pattern on the largest text that is searched must finish quickly.
  const hard = `${'a'.repeat(299)}\n`.repeat(700);
  const started = performance.now();
  const slow = searchPage(compileSearchPattern('a*b|a+c|[ab]*d|.*e', false), hard, [], 'a*b|a+c|[ab]*d|.*e', false);
  assert.equal(slow.text_hits, 0);
  assert.ok(performance.now() - started < 5000, 'the search has a time limit that comes from the syntax limits');
  assert.match(slow.notes[1]!, /first 200000 characters/);
});

test('the HTML limit applies while the body is read', async () => {
  let pulled = 0;
  let cancelled = false;
  const chunk = new TextEncoder().encode(`<p>${'x'.repeat(1_000_000)}</p>`);
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled += 1;
      controller.enqueue(chunk);
    },
    cancel() {
      cancelled = true;
    },
  });
  const fetcher = (async () => new Response(body, { status: 200, headers: { 'content-type': 'text/html' } })) as typeof fetch;
  const result = await fetchPublishedPageText({ published_url: 'https://northwind-template.webflow.io/' }, { fetcher });
  assert.equal(cancelled, true, 'the endless body is cancelled');
  assert.ok(pulled <= 6, `the read stops near the limit (${pulled} chunks)`);
  assert.ok(result.notes.some((note) => /only the first part was read/.test(note)));
});

test('a broad pattern keeps only the contexts that the answer holds', () => {
  const text = Array.from({ length: 5000 }, (_, index) => `item ${index}`).join(' ');
  const result = searchPage(compileSearchPattern('item', false), text, [], 'item', false);
  assert.equal(result.text_hits, 5000);
  assert.equal(result.text_contexts.length, 40);
  assert.equal(result.text_contexts_left_out + result.text_contexts.reduce((sum, entry) => sum + entry.count, 0), 5000);
  assert.match(result.notes.at(-1)!, /first 40 distinct contexts/);
});

test('a search that stops inside the last line says that the text was cut', () => {
  const text = `${'x'.repeat(200_001)}lorem`;
  const result = searchPage(compileSearchPattern('lorem+', false), text, [], 'lorem+', false);
  assert.equal(result.text_hits, 0);
  assert.ok(result.notes.some((note) => /first 200000 characters/.test(note)));
});

test('the hits in a long alt text are counted', () => {
  const image = { file: 'hero.webp', src: 'https://cdn.example.com/hero.webp', alt: 'a'.repeat(50_000), decorative: false };
  const result = searchPage(compileSearchPattern('a', false), '', [image as never], 'a', false);
  assert.equal(result.alt_hits, 50_000);
  assert.equal(result.alt_matches.length, 1);
  assert.equal(result.alt_matches[0]!.alt.length, 301, 'a long alt text is cut in the answer');
});

test('a pattern with a quantifier searches each piece of a long alt text', () => {
  const image = { file: 'hero.webp', src: 'https://cdn.example.com/hero.webp', alt: `${'x'.repeat(301)}lorem`, decorative: false };
  const result = searchPage(compileSearchPattern('lorem+', false), '', [image as never], 'lorem+', false);
  assert.equal(result.alt_hits, 1);
  assert.match(result.notes[0]!, /each alt text in pieces of 300 characters/);
});

test('a word that is split across inline tags stays one word, and a > in a quoted attribute does not end the tag', () => {
  const html = '<body><p>Lo<span>rem</span> ipsum<strong>!</strong></p><div>one</div>two<img src="hero.jpg" alt="Revenue > expenses"><h2>Big <em>new</em>s</h2><p>open <a title="a > b" href="/x">link</a></p><p>cut <a href="/y</p></body>';
  const { text, linkCount } = extractVisibleText(html);
  assert.deepEqual(text.split('\n'), ['Lorem ipsum!', 'one', 'two', 'Big news', 'open [A:/x] link', 'cut']);
  assert.equal(linkCount, 1);
  assert.deepEqual(extractImages(html), [{ file: 'hero.jpg', alt: 'Revenue > expenses' }]);
  assert.deepEqual(extractHeadings(html), [{ level: 2, text: 'Big news' }]);
  assert.deepEqual(extractMetaTags('<head><meta name="description" content="a > b"></head>').meta, [{ key: 'description', content: 'a > b' }]);
});

test('attribute text inside another quoted value is not read as an attribute', () => {
  const html = `<body><img src="hero.jpg" data-caption="example alt='Lorem ipsum'" alt="Team photo"><img data-caption="missing alt text" src=two.png><img ALT src='three.png'><img alt = "A &amp; B" alt="second" src="four.png"/></body>`;
  assert.deepEqual(extractImages(html), [
    { file: 'hero.jpg', alt: 'Team photo' },
    { file: 'two.png', alt: null },
    { file: 'three.png', alt: '' },
    { file: 'four.png', alt: 'A & B' },
  ]);
});

test('HTML with many start tags that have no end tag is read in one pass', () => {
  const started = performance.now();
  for (const part of ['<script>', '<!--', '<h1>', '<title>', '<head>', '<style x="', '<a <a "']) {
    const html = `<body><p>kept</p>${part.repeat(100_000)}`;
    assert.match(extractVisibleText(html).text, /^kept/);
    extractHeadings(html);
    extractImages(html);
    extractMetaTags(html);
    extractPageTitle(html);
  }
  assert.ok(performance.now() - started < 5000, `the extract took ${Math.round(performance.now() - started)} ms`);

  // The normal cases keep their result.
  const page = '<head><title>My <b>page</b></title><meta name="description" content="d"></head><body><!-- c --><h1>One</h1><script>var a = "<h2>no</h2>";</script><h2>Two</h2><h3>open<p>text</p><svg><text>no</text></svg>end';
  assert.equal(extractPageTitle(page), 'My page');
  assert.deepEqual(extractHeadings(page), [{ level: 1, text: 'One' }, { level: 2, text: 'Two' }]);
  assert.deepEqual(extractMetaTags(page).meta, [{ key: 'description', content: 'd' }]);
  assert.deepEqual(extractVisibleText(page).text.split('\n'), ['One', 'Two', 'open', 'text', 'end']);
});

test('a custom element whose name starts with svg, template or h1 is not read as that element', () => {
  const html = '<body-wrap></body-wrap><body><svg-icon></svg-icon><template-card>card</template-card><h1-fancy>x</h1-fancy><h1>About us</h1><p>Lorem ipsum</p><svg/><p>after</p></body>';
  assert.deepEqual(extractVisibleText(html).text.split('\n'), ['cardx', 'About us', 'Lorem ipsum']);
  assert.deepEqual(extractHeadings(html), [{ level: 1, text: 'About us' }]);
});

test('a tag-like string inside a quoted attribute is not an element', () => {
  const html = `<body><div data-example="<script>" title='<!-- <style>'></div><h1>About us</h1><p data-x="<svg>">Lorem ipsum</p><script>var a = "</p>";</script><p>end</p></body>`;
  assert.deepEqual(extractVisibleText(html).text.split('\n'), ['About us', 'Lorem ipsum', 'end']);
  assert.deepEqual(extractHeadings(html), [{ level: 1, text: 'About us' }]);
});

// The two headings of https://daystead.webflow.io/ as the server sends them: the second line of each heading is a
// span that the site stylesheet shows as a block. There is no <br> in the markup.
const BLOCK_SPAN_CSS_URL = 'https://cdn.prod.website-files.com/68a1/css/example-template.webflow.shared.2dc36301c.min.css';
const BLOCK_SPAN_CSS =
  '.hero-accent{font-style:italic;margin-top:-.58vw;display:block}.estimate-accent{color:var(--color--lavender);display:block}' +
  '.link-arrow{display:inline-block}.tag.is-row{display:flex}@media screen and (max-width:991px){.hero-accent{font-size:12.4vw}.note:hover{display:block}}';
const BLOCK_SPAN_HTML = `<html><head><title>Home</title><link href="${BLOCK_SPAN_CSS_URL}" rel="stylesheet" type="text/css"/></head><body>
<h1 class="hero-heading">Sun on the roof.<span class="hero-accent">Power after dark.</span></h1>
<h2 class="estimate-title">What could you<span class="estimate-accent">run after sunset?</span></h2>
<p>Plan my system <span class="link-arrow">↗</span> Day<span class="note">stead</span> a<span class="tag is-row">b</span>c d<span class="tag">e</span></p>
</body></html>`;

test('blockDisplayClasses reads the classes that the CSS shows as a block', () => {
  const classes = blockDisplayClasses(BLOCK_SPAN_CSS);
  assert.deepEqual([...classes.keys()].sort(), ['estimate-accent', 'hero-accent', 'tag']);
  assert.deepEqual(classes.get('tag'), [['tag', 'is-row']]);
});

test('an inline element that the CSS shows as a block does not join the words on each side of it', () => {
  const classes = blockDisplayClasses(BLOCK_SPAN_CSS);
  assert.deepEqual(extractHeadings(BLOCK_SPAN_HTML, classes), [
    { level: 1, text: 'Sun on the roof. Power after dark.' },
    { level: 2, text: 'What could you run after sunset?' },
  ]);
  assert.deepEqual(extractVisibleText(BLOCK_SPAN_HTML, classes).text.split('\n'), [
    'Sun on the roof.',
    'Power after dark.',
    'What could you',
    'run after sunset?',
    'Plan my system ↗ Daystead a',
    'b',
    'c de',
  ]);
  // Without the CSS the markup alone does not say that the span is a block.
  assert.deepEqual(extractHeadings(BLOCK_SPAN_HTML)[0], { level: 1, text: 'Sun on the roof.Power after dark.' });
  // A display in the style attribute needs no stylesheet.
  assert.deepEqual(extractHeadings('<body><h2>What could you<span style="color:red; display: block">run after sunset?</span></h2></body>'), [{ level: 2, text: 'What could you run after sunset?' }]);
});

test('a <br> is a space in a heading and a line break in the text', () => {
  const html = '<body><h1>Sun on the roof.<br>Power after dark.</h1><h2>What could you<br/>run after sunset?</h2><p>one<br />two</p></body>';
  assert.deepEqual(extractHeadings(html), [
    { level: 1, text: 'Sun on the roof. Power after dark.' },
    { level: 2, text: 'What could you run after sunset?' },
  ]);
  assert.deepEqual(extractVisibleText(html).text.split('\n'), ['Sun on the roof.', 'Power after dark.', 'What could you', 'run after sunset?', 'one', 'two']);
});

test('fetchPublishedPageText reads the Webflow stylesheet of the page for the block elements', async () => {
  const pageUrl = 'https://example-template.webflow.io/';
  const calls: Array<{ url: string; redirect?: string }> = [];
  const { fetcher } = fetcherFor({ [pageUrl]: { body: BLOCK_SPAN_HTML }, [BLOCK_SPAN_CSS_URL]: { body: BLOCK_SPAN_CSS, headers: { 'Content-Type': 'text/css' } } }, calls);
  const result = await fetchPublishedPageText({ published_url: pageUrl, search: 'roof\\. Power' }, { fetcher });
  assert.deepEqual(result.headings.map((heading) => heading.text), ['Sun on the roof. Power after dark.', 'What could you run after sunset?']);
  assert.equal(result.search?.text_hits, 1);
  assert.deepEqual(calls.map((call) => call.url), [pageUrl, BLOCK_SPAN_CSS_URL]);
  assert.equal(calls[1]?.redirect, 'manual');
  assert.equal(result.notes.some((note) => note.includes('stylesheet')), false);

  // A stylesheet that cannot be read is not an error: the text is as before, and a note says so.
  const { fetcher: noCss } = fetcherFor({ [pageUrl]: { body: BLOCK_SPAN_HTML } });
  const joined = await fetchPublishedPageText({ published_url: pageUrl }, { fetcher: noCss });
  assert.equal(joined.headings[0]?.text, 'Sun on the roof.Power after dark.');
  assert.ok(joined.notes.some((note) => note.includes('stylesheet') && note.includes('HTTP 404')));

  // A stylesheet on another host is not fetched.
  const otherCalls: Array<{ url: string; redirect?: string }> = [];
  const { fetcher: other } = fetcherFor({ [pageUrl]: { body: '<head><link rel="stylesheet" href="https://fonts.example.com/a.css"></head><body><h1>Hi</h1></body>' } }, otherCalls);
  await fetchPublishedPageText({ published_url: pageUrl }, { fetcher: other });
  assert.deepEqual(otherCalls.map((call) => call.url), [pageUrl]);
});

test('a > in a quoted attribute of a heading tag does not end the tag (CRE-2700)', () => {
  assert.deepEqual(extractHeadings('<body><h2 data-label="a > b" class="x">Title</h2><h3 title=\'1 > 0\'>Next</h3></body>'), [
    { level: 2, text: 'Title' },
    { level: 3, text: 'Next' },
  ]);
});

test('blockDisplayClasses reads a long part of the CSS that has no brace one time', () => {
  // A comment with no brace, such as a source map comment at the end of the file. A scan that starts again at
  // each character of it takes minutes for this size.
  const css = `.a{display:block}/*${'x'.repeat(1_500_000)}*/@media (min-width:1px){.b{display:grid}}${' y'.repeat(700_000)}`;
  const started = Date.now();
  assert.deepEqual([...blockDisplayClasses(css).keys()], ['a', 'b']);
  assert.ok(Date.now() - started < 2_000, `took ${Date.now() - started}ms`);
});

test('the style elements of the page are read in one pass, and their classes count', async () => {
  const pageUrl = 'https://example-template.webflow.io/';
  const styled = '<head><style media="all">.accent{display:block}</style></head><body><style>.late{display:grid}</style><h1>One<span class="accent">two</span></h1><h2>a<b class="late">b</b></h2></body>';
  const { fetcher } = fetcherFor({ [pageUrl]: { body: styled } });
  const result = await fetchPublishedPageText({ published_url: pageUrl }, { fetcher });
  assert.deepEqual(result.headings.map((heading) => heading.text), ['One two', 'a b']);

  // Many style start tags and no end tag. A search for the end from each start tag reads the rest of the page
  // again each time.
  for (const [shape, piece, count] of [['a start tag with no >', '<style ', 40_000], ['a start tag with no end tag', '<style>.x{color:red}', 14_000]] as const) {
    const unclosed = `<body><h1>Title</h1>${piece.repeat(count)}</body>`;
    const { fetcher: slow } = fetcherFor({ [pageUrl]: { body: unclosed } });
    const started = Date.now();
    const page = await fetchPublishedPageText({ published_url: pageUrl }, { fetcher: slow });
    const took = Date.now() - started;
    assert.deepEqual(page.headings, [{ level: 1, text: 'Title' }]);
    assert.ok(took < 400, `${shape}: took ${took}ms for ${unclosed.length} characters`);
  }
});

// Each scan on the path of the tool takes time in proportion to the size of the input. Each test below gives one
// scan the input that made it read the same text again and again.
const LIMIT_PAGE_URL = 'https://example-template.webflow.io/';
async function timedPageText(html: string, routes: Record<string, { status?: number; body?: string; headers?: Record<string, string> }> = {}, config: Record<string, unknown> = {}) {
  const { fetcher } = fetcherFor({ [LIMIT_PAGE_URL]: { body: html }, ...routes });
  const started = Date.now();
  const result = await fetchPublishedPageText({ published_url: LIMIT_PAGE_URL }, { fetcher, ...config });
  return { result, took: Date.now() - started };
}

test('link start tags with no > are read in one pass', async () => {
  // No > after the link start tags: a > later in the page ends the first of them and hides the fault.
  const html = `<body><h1>Title</h1></body>${'<link '.repeat(40_000)}`;
  const { result, took } = await timedPageText(html);
  assert.equal(result.status, 200);
  assert.ok(took < 400, `took ${took}ms for ${html.length} characters`);
});

test('html start tags with no > are read in one pass', async () => {
  const html = `<body><h1>Title</h1></body>${'<html '.repeat(40_000)}`;
  const { result, took } = await timedPageText(html);
  assert.equal(result.lang, null);
  assert.ok(took < 400, `took ${took}ms for ${html.length} characters`);
  // The first html start tag is the one that is read, and a > in a quoted value does not end it.
  assert.equal((await timedPageText('<html data-x="a > b" lang="pt-BR"><body></body></html>')).result.lang, 'pt-BR');
});

test('many compound selectors with one first class do not make the class reader slow', () => {
  const css = Array.from({ length: 20_000 }, (_unused, index) => `.base.v${index}{display:block}`).join('');
  let started = Date.now();
  const classes = blockDisplayClasses(css);
  assert.ok(Date.now() - started < 300, `many selectors: took ${Date.now() - started}ms for ${css.length} characters`);
  assert.equal(classes.get('base')?.length, MAX_BLOCK_CLASS_VARIANTS);

  // One selector with very many classes, two times.
  const long = `${'.a'.repeat(60_000)}{display:block}`;
  started = Date.now();
  blockDisplayClasses(long + long);
  assert.ok(Date.now() - started < 300, `long selector: took ${Date.now() - started}ms`);
});

test('an element with very many classes is checked in one pass', () => {
  const names = Array.from({ length: 20_000 }, (_unused, index) => `c${index}`);
  const classes = blockDisplayClasses(names.map((name) => `.${name}.not-on-the-element{display:block}`).join(''));
  const html = `<body><h1>One<span class="${names.join(' ')}">two</span></h1></body>`;
  const started = Date.now();
  assert.deepEqual(extractHeadings(html, classes), [{ level: 1, text: 'Onetwo' }]);
  assert.ok(Date.now() - started < 300, `took ${Date.now() - started}ms for ${html.length} characters`);
});

test('the stylesheet read has a size limit and a time budget, and each limit is a note', async () => {
  const head = (count: number) => Array.from({ length: count }, (_unused, index) => `<link rel="stylesheet" href="https://cdn.prod.website-files.com/68a1/css/s${index}.css">`).join('');
  const body = '<body><h1>One<span class="accent">two</span></h1></body>';
  const cssUrl = (index: number) => `https://cdn.prod.website-files.com/68a1/css/s${index}.css`;
  const rule = '.accent{display:block}';

  // Size of one stylesheet: the rule after the limit is not read.
  const big = await timedPageText(`<head>${head(1)}</head>${body}`, { [cssUrl(0)]: { body: `${'/*x*/'.repeat(MAX_BLOCK_CLASS_STYLESHEET_CHARS / 5)}${rule}` } });
  assert.equal(big.result.headings[0]?.text, 'Onetwo');
  assert.ok(big.result.notes.some((note) => note.includes(`only the first ${MAX_BLOCK_CLASS_STYLESHEET_CHARS} characters`)), big.result.notes.join(' | '));

  // Total size: each stylesheet is under its own limit, and the last one is past the total.
  const filler = '/*x*/'.repeat((MAX_BLOCK_CLASS_STYLESHEET_CHARS - 100) / 5);
  const sheets = Math.ceil(MAX_BLOCK_CLASS_CSS_CHARS / filler.length) + 1;
  const routes = Object.fromEntries(Array.from({ length: sheets }, (_unused, index) => [cssUrl(index), { body: index === sheets - 1 ? rule : filler }]));
  const total = await timedPageText(`<head>${head(sheets)}</head>${body}`, routes);
  assert.equal(total.result.headings[0]?.text, 'Onetwo');
  assert.ok(total.result.notes.some((note) => note.includes(`limit of ${MAX_BLOCK_CLASS_CSS_CHARS} characters`)), total.result.notes.join(' | '));

  // Time: a stylesheet that does not answer inside the budget is left out, and the page text comes back.
  const slowFetcher: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url === LIMIT_PAGE_URL) return new Response(`<head>${head(1)}</head>${body}`, { headers: { 'Content-Type': 'text/html' } });
    return new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(new Response(rule)), 5_000);
      init?.signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      });
    });
  };
  const started = Date.now();
  const slow = await fetchPublishedPageText({ published_url: LIMIT_PAGE_URL }, { fetcher: slowFetcher, budgetMs: 150 });
  assert.ok(Date.now() - started < 2_000, `took ${Date.now() - started}ms`);
  assert.equal(slow.headings[0]?.text, 'Onetwo');
  assert.ok(slow.notes.some((note) => note.includes('time budget')), slow.notes.join(' | '));

  // Time in the reader itself: it stops at the next check when the budget is over.
  const stopped = blockDisplayClasses(`${'.x{color:red}'.repeat(5_000)}${rule}`, { stopAt: Date.now() - 1 });
  assert.equal(stopped.has('accent'), false);
});
