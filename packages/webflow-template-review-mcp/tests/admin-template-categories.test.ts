import assert from 'node:assert/strict';
import test from 'node:test';

import { derivePrimaryTag, prepareAdminTemplateFill, WEBFLOW_ADMIN_TEMPLATE_CATEGORIES } from '../src/admin-template-fill.js';

/**
 * Snapshot of 2026-12-09: HTTP status of https://webflow.com/templates/category/<slug>-websites
 * (no redirect follow) for every Admin category value the tools send, plus Sport, which is removed.
 */
const CATEGORY_PAGE_SNAPSHOT_2026_12_09: Record<string, number> = {
  Design: 301,
  Business: 301,
  Technology: 200,
  Blog: 301,
  Marketing: 200,
  'Photography & Video': 200,
  Entertainment: 301,
  'Food & Drink': 200,
  Travel: 200,
  Education: 200,
  Medical: 200,
  Nonprofit: 301,
  'Beauty & Wellness': 301,
  Fashion: 301,
  Other: 301,
  Sport: 404,
};

const SLUG_RULE_EXAMPLES: Record<string, string> = {
  'Photography & Video': 'photography-and-video-websites',
  'Food & Drink': 'food-and-drink-websites',
  'Beauty & Wellness': 'beauty-and-wellness-websites',
  Technology: 'technology-websites',
};

function categorySlug(category: string): string {
  return `${category.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-websites`;
}

function fillFor(asset: Record<string, unknown>) {
  const context = {
    versionId: 'rec_version',
    templateName: 'Fixture',
    canAssign: false,
    canReview: true,
    canPublish: false,
    isAssignedToCurrentReviewer: true,
    version: { versionId: 'rec_version', rawFields: {} },
    asset: { categoryNames: [], categoryCmsSlugs: [], categoryGroupDisplayNames: [], ...asset },
  };
  return prepareAdminTemplateFill(context as never, { includeScript: false, includeBookmarklet: false }).form_data.admin_form;
}

test('every Admin category value has a live page in the 2026-12-09 snapshot (200 or redirect)', () => {
  assert.equal(WEBFLOW_ADMIN_TEMPLATE_CATEGORIES.length, 15);
  for (const category of WEBFLOW_ADMIN_TEMPLATE_CATEGORIES) {
    const status = CATEGORY_PAGE_SNAPSHOT_2026_12_09[category];
    assert.ok(status === 200 || (status >= 301 && status <= 308), `${category} (${categorySlug(category)}) gave ${status}`);
  }
});

test('Sport is not sent: its page gave 404', () => {
  assert.equal(CATEGORY_PAGE_SNAPSHOT_2026_12_09.Sport, 404);
  assert.ok(!(WEBFLOW_ADMIN_TEMPLATE_CATEGORIES as readonly string[]).includes('Sport'));
  assert.notEqual(fillFor({ categoryNames: ['Sport'] }).extCategory, 'Sport');
});

test('the category slug rule turns "&" into "and"', () => {
  for (const [category, slug] of Object.entries(SLUG_RULE_EXAMPLES)) assert.equal(categorySlug(category), slug);
});

for (const category of WEBFLOW_ADMIN_TEMPLATE_CATEGORIES) {
  test(`extCategory "${category}" is sent as written when the asset category matches it`, () => {
    assert.equal(fillFor({ categoryNames: [category] }).extCategory, category);
  });
}

test('primary tag: "Creative Agency" stays "Creative Agency"', () => {
  assert.equal(fillFor({ categoryNames: ['Creative Agency'] }).extMainTag, 'Creative Agency');
  assert.equal(derivePrimaryTag(['Creative Agency'], [], []), 'Creative Agency');
});

test('primary tag: the Admin category prefix is cut, and Portfolio is not forced', () => {
  assert.equal(fillFor({ categoryNames: ['Design Portfolio'] }).extMainTag, 'Portfolio');
  assert.equal(fillFor({ categoryNames: ['Technology Startup'] }).extMainTag, 'Startup');
  assert.equal(derivePrimaryTag(['Design Studio'], [], []), 'Studio');
  assert.equal(derivePrimaryTag(['Portfolio Showcase'], [], []), 'Portfolio Showcase');
});

test('primary tag: Agency does not win over an earlier candidate', () => {
  assert.equal(derivePrimaryTag(['Design Portfolio', 'Creative Agency'], [], []), 'Portfolio');
  assert.equal(derivePrimaryTag(['Software & SaaS', 'Creative Agency'], [], []), 'Software & SaaS');
  assert.equal(derivePrimaryTag(['Agency'], [], []), 'Agency');
});

test('primary tag: a name that starts with an Admin category loses that prefix', () => {
  assert.equal(derivePrimaryTag(['Food & Drink Restaurant'], [], []), 'Restaurant');
  assert.equal(derivePrimaryTag(['Food and Drink Restaurant'], [], []), 'Restaurant');
});

test('primary tag: the 60 character limit still applies', () => {
  const long = 'Sustainable Minimalist Architecture Interior Studios Collective Showcase Pages';
  const form = fillFor({ categoryNames: [long] }) as { extMainTag: string };
  assert.ok(form.extMainTag.length <= 60);
  assert.ok(long.startsWith(form.extMainTag));
  assert.equal(fillFor({ categoryNames: ['Creative Agency'.padEnd(60, 'x')] }).extMainTag?.length, 60);
});
