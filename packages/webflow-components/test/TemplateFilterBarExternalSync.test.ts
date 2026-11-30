import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildScopedCategoryHref,
  buildScopedSubcategoryHref,
  subscribeTemplateFilterBarExternalChanges,
} from '../src/components/filter/TemplateFilterBar';
import type { LocalFilters } from '../src/components/filter/TemplateFilterBar';

test('Template Filter Bar synchronizes external WebMCP filter changes without refresh', () => {
  const win = new EventTarget();
  const doc = new EventTarget();
  const observed: string[] = [];
  const unsubscribe = subscribeTemplateFilterBarExternalChanges(win, doc, (event) => {
    observed.push(event.type);
  });

  win.dispatchEvent(
    new CustomEvent('templateFiltersChanged', {
      detail: {
        source: 'TemplateChat',
        categoryGroupSlug: 'portfolio-and-agency-websites',
        styles: ['minimal-websites'],
      },
    }),
  );

  assert.deepEqual(observed, ['templateFiltersChanged']);

  // The bar already owns its local state for its own events; responding again
  // would create a re-entrant update loop.
  doc.dispatchEvent(
    new CustomEvent('templateFiltersChanged', {
      detail: { source: 'TemplateFilterBar', styles: ['minimal-websites'] },
    }),
  );
  assert.deepEqual(observed, ['templateFiltersChanged']);

  unsubscribe();
  win.dispatchEvent(new Event('popstate'));
  doc.dispatchEvent(new Event('categoryFilterUpdated'));
  assert.deepEqual(observed, ['templateFiltersChanged']);
});

const ACTIVE_FILTERS: LocalFilters = {
  q: 'saas dark',
  styles: ['minimal-websites'],
  tags: ['agency'],
  types: ['template'],
  freeOnly: true,
  sort: 'newest',
};
const NO_FILTERS: LocalFilters = { q: '', styles: [], tags: [], types: [], freeOnly: false, sort: 'popular' };

test('Category pill fallback hrefs keep the active filters', () => {
  const href = buildScopedCategoryHref('portfolio', ACTIVE_FILTERS, 'popular');
  const params = new URLSearchParams(href.replace(/^\?/, ''));
  assert.equal(params.get('category'), 'portfolio');
  assert.equal(params.get('q'), 'saas dark');
  assert.equal(params.get('sort'), 'newest');
  assert.equal(params.get('free_only'), 'true');
  assert.deepEqual(params.getAll('styles'), ['minimal-websites']);
  assert.deepEqual(params.getAll('tags'), ['agency']);
  assert.deepEqual(params.getAll('types'), ['template']);

  const sub = new URLSearchParams(
    buildScopedSubcategoryHref('studios', { categoryGroupSlug: 'portfolio' }, ACTIVE_FILTERS, 'popular').replace(/^\?/, ''),
  );
  assert.equal(sub.get('category'), 'portfolio');
  assert.equal(sub.get('subcategory'), 'studios');
  assert.equal(sub.get('q'), 'saas dark');
  assert.equal(sub.get('free_only'), 'true');
});

test('Category pill fallback hrefs stay deterministic and omit default filters', () => {
  assert.equal(buildScopedCategoryHref('portfolio', NO_FILTERS, 'popular'), '?category=portfolio');
  assert.equal(buildScopedCategoryHref(null, NO_FILTERS, 'popular'), '');
  assert.equal(
    buildScopedSubcategoryHref(null, { categoryGroupSlug: 'portfolio' }, NO_FILTERS, 'popular'),
    '?category=portfolio',
  );
  // The default sort is left out of the href.
  assert.equal(buildScopedCategoryHref('portfolio', { ...NO_FILTERS, sort: 'newest' }, 'newest'), '?category=portfolio');
  // No window access: same input gives the same output on server and client.
  assert.equal(
    buildScopedCategoryHref('portfolio', ACTIVE_FILTERS, 'popular'),
    buildScopedCategoryHref('portfolio', ACTIVE_FILTERS, 'popular'),
  );
});
