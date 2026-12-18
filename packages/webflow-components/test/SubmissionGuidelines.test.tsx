import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SubmissionGuidelines } from '../src/components/marketplace/SubmissionGuidelines';
import {
  fetchGuidelines,
  filterGuidelines,
  groupGuidelineBlocks,
  hashId,
  highlightHtml,
  prepareGuidelines,
  resolveGuidelinesApiBase,
  sanitizeGuidelineHtml,
  searchTerms,
  sectionScrollTarget,
  type GuidelineBlock,
  type GuidelinesDocument,
} from '../src/components/marketplace/submissionGuidelinesData';

const block = (id: string, kind: GuidelineBlock['kind'], html: string, extra: Partial<GuidelineBlock> = {}): GuidelineBlock => ({
  id,
  kind,
  html,
  text: html.replace(/<[^>]+>/g, ''),
  requirementLevel: null,
  validatorChecks: [],
  ...extra,
});

const DOC: GuidelinesDocument = {
  version: 'abc123',
  sections: [
    {
      id: 'start-here',
      name: 'Start Here',
      order: 1,
      blocks: [
        block('start-here-01', 'heading-2', '<h2>Start Here 👋</h2>'),
        block('start-here-02', 'paragraph', '<p>Welcome to <strong>review</strong>.</p>'),
        block('start-here-03', 'heading-3', '<h3>Original work</h3>'),
        block('start-here-04', 'bullet', '<ul><li>Submit only work that you made.</li></ul>', { requirementLevel: 'Required' }),
      ],
    },
    {
      id: 'required-pages',
      name: 'Required Pages',
      order: 2,
      blocks: [
        block('required-pages-01', 'heading-2', '<h2>Required Pages</h2>'),
        block('required-pages-02', 'bullet', '<ul><li><strong>Page Naming</strong><ul role="list"><li>Title Case</li></ul></li></ul>'),
        block('required-pages-03', 'bullet', '<ul><li>Add noindex to <a href="https://webflow.com/x" target="_blank">Licenses</a></li></ul>', {
          requirementLevel: 'Required',
          validatorChecks: ['licenses-noindex'],
        }),
        block('required-pages-04', 'bullet', '<ul><li>Add an Instructions page for complex interactions</li></ul>', { requirementLevel: 'Conditional' }),
        block('required-pages-05', 'numbered', '<ol><li>Step one</li></ol>'),
      ],
    },
  ],
};

const render = (props: Partial<React.ComponentProps<typeof SubmissionGuidelines>> = {}) =>
  renderToStaticMarkup(<SubmissionGuidelines initialDocument={DOC} syncUrlHash={false} {...props} />);

test('merges adjacent bullets into one list and keeps numbered items separate', () => {
  const groups = groupGuidelineBlocks(DOC.sections[1].blocks);
  assert.deepEqual(
    groups.map((g) => (g.type === 'list' ? `${g.ordered ? 'ol' : 'ul'}:${g.blocks.length}` : g.type)),
    ['heading', 'ul:3', 'ol:1'],
  );
});

test('renders all the sections in one document with rule anchors, nested lists and safe links', () => {
  const html = render();
  assert.match(html, /data-guidelines-version="abc123"/);
  assert.match(html, /<section id="start-here" class="sguide-section"/);
  assert.match(html, /<section id="required-pages" class="sguide-section"/);
  assert.match(html, /<div id="start-here-02" class="sguide-block sguide-para"[^>]*>.*?<p class="sguide-body">Welcome to <strong>review<\/strong>\.<\/p>/);
  assert.match(html, /<h2 id="required-pages-01">Required Pages<\/h2>/);
  assert.match(html, /<li id="required-pages-02" class="sguide-block sguide-item"[^>]*>.*?<div class="sguide-body"><strong>Page Naming<\/strong><ul><li>Title Case<\/li><\/ul><\/div><\/li>/);
  assert.match(html, /<a href="https:\/\/webflow.com\/x" target="_blank" rel="noopener noreferrer">Licenses<\/a>/);
  assert.match(html, /<ol class="sguide-list" role="list"><li id="required-pages-05" class="sguide-block sguide-item" data-block="" data-n="1"/);
  assert.doesNotMatch(html, /role="tab"/);
});

test('gives each rule a copy link control and marks the section in view in the index', () => {
  const html = render({ defaultSection: 'required-pages' });
  assert.match(html, /<a class="sguide-toc-link" href="#required-pages" aria-current="location">/);
  assert.doesNotMatch(html, /href="#start-here" aria-current/);
  assert.match(html, /aria-label="Copy link to rule: Add noindex to Licenses"/);
  assert.match(html, /aria-label="Copy link to section: Required Pages"/);
});

test('marks the first section when the default section is unknown', () => {
  assert.match(render({ defaultSection: 'nope' }), /<a class="sguide-toc-link" href="#start-here" aria-current="location">/);
});

test('shows the CMS rule tags and the filter counts, and hides both when the tags are off', () => {
  const html = render();
  assert.match(html, /class="sguide-tag sguide-tag-required"/);
  assert.match(html, /class="sguide-tag sguide-tag-conditional"/);
  assert.match(html, /class="sguide-tag sguide-tag-validator"/);
  assert.match(html, /aria-label="Required, 2 rules"[^>]*>.*?<span class="sguide-filter-count">2<\/span>/);
  assert.match(html, /<span class="sguide-filter-count">1<\/span>/);
  const plain = render({ showRuleTags: false });
  assert.doesNotMatch(plain, /class="sguide-tag /);
  assert.doesNotMatch(plain, /class="sguide-filter"/);
  assert.match(plain, /<li id="required-pages-03"/);
});

test('leaves the page scroll to the page when the pointer is over the desktop index', () => {
  const html = render();
  const base = html.slice(0, html.indexOf('@media (max-width: 991px)'));
  assert.doesNotMatch(base, /overscroll-behavior/);
});

test('shows a loading state before the guidelines arrive', () => {
  const html = renderToStaticMarkup(<SubmissionGuidelines apiBase="https://templates.webflow.com/templates-api" />);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /role="status"[^>]*>Loading the submission guidelines/);
});

test('prepares the document one time: counts, sub-headings and the section of each block', () => {
  const prepared = prepareGuidelines(DOC);
  assert.deepEqual(prepared.counts, { required: 2, validator: 1 });
  assert.equal(prepared.sectionOfBlock.get('required-pages-03'), 'required-pages');
  assert.deepEqual(prepared.sections[0].subheadings, [{ id: 'start-here-03', text: 'Original work' }]);
  assert.equal(prepared.sections[0].titleId, 'start-here-01');
});

test('filters by words, by Required and by Validator, and keeps the headings above a result', () => {
  const prepared = prepareGuidelines(DOC);
  const words = filterGuidelines(prepared, { terms: searchTerms('NoIndex licenses'), required: false, validator: false });
  assert.equal(words.total, 1);
  assert.deepEqual([...words.visible], ['required-pages-03', 'required-pages-01']);
  // A heading that holds the words keeps all the blocks below it.
  const heading = filterGuidelines(prepared, { terms: searchTerms('original work'), required: false, validator: false });
  assert.deepEqual([...heading.perSection], [['start-here', 1]]);
  // Required does not include a Conditional rule.
  const required = filterGuidelines(prepared, { terms: [], required: true, validator: false });
  assert.equal(required.total, 2);
  assert.equal(required.visible.has('required-pages-04'), false);
  const validator = filterGuidelines(prepared, { terms: [], required: true, validator: true });
  assert.deepEqual([...validator.perSection], [['required-pages', 1]]);
  // One character does not filter.
  assert.deepEqual(searchTerms(' a '), []);
});

test('marks the search words in text only, not in tags or entities', () => {
  assert.equal(
    highlightHtml('<a href="https://webflow.com/amp">AMP &amp; more amp</a>', ['amp']),
    '<a href="https://webflow.com/amp"><mark>AMP</mark> &amp; more <mark>amp</mark></a>',
  );
});

test('strips scripts, event handlers, and unsafe links', () => {
  const dirty = '<p onclick="x()">Hi<script>alert(1)</script> <a href="javascript:alert(1)">bad</a> <img src=x onerror=y></p>';
  assert.equal(sanitizeGuidelineHtml(dirty), '<p>Hi <a>bad</a> </p>');
});

test('rewrites the Worker origin to the proxy and fetches the guidelines route', async () => {
  assert.equal(resolveGuidelinesApiBase('https://webflow-template-search.webflow-inc.workers.dev'), 'https://templates.webflow.com/templates-api');
  assert.equal(resolveGuidelinesApiBase('https://example.webflow.io/templates-api/'), 'https://example.webflow.io/templates-api');
  const calls: string[] = [];
  const doc = await fetchGuidelines('', (async (url: RequestInfo | URL) => {
    calls.push(String(url));
    return new Response(JSON.stringify(DOC), { status: 200 });
  }) as typeof fetch);
  assert.equal(calls[0], 'https://templates.webflow.com/templates-api/api/templates/guidelines');
  assert.equal(doc.sections.length, 2);
  await assert.rejects(fetchGuidelines('', (async () => new Response('{}', { status: 503 })) as typeof fetch));
});

test('returns to the top of the guidelines only when it has scrolled above the nav', () => {
  // Top still in view below the nav: stay put.
  assert.equal(sectionScrollTarget(200, 0), null);
  assert.equal(sectionScrollTarget(96, 500), null);
  // Scrolled 1,800 px past the top: land 96 px below the page top of the component.
  assert.equal(sectionScrollTarget(-1800, 2400), 504);
  // Never a negative scroll position.
  assert.equal(sectionScrollTarget(-10, 20), 0);
});

test('reads a URL hash as an id and a malformed escape as no id', () => {
  assert.equal(hashId('#required-pages-03'), 'required-pages-03');
  assert.equal(hashId(''), '');
  assert.equal(hashId('#100%'), '');
});
