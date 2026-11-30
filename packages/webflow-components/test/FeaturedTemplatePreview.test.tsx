import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  FeaturedTemplatePreview,
  deepActiveElement,
  resolveFeaturedPreviewViewport,
  shouldResetFeaturedPreviewLoad,
  type FeaturedTemplatePreviewItem,
} from '../src/components/marketplace/FeaturedTemplatePreview';

const featuredItem: FeaturedTemplatePreviewItem = {
  id: 'template-1',
  template_slug: 'leadcraft-website-template',
  name: 'LeadCraft',
  url: 'https://webflow.com/templates/html/leadcraft-website-template',
  website_url: 'https://leadcraft-template.webflow.io/',
  purchase_url: 'https://webflow.com/dashboard/marketplace-checkout/redirect?rtype=Template&rid=template-1',
  creator_name: 'Studio North',
  price: 79,
  is_free: false,
  reviewer_pick_reason:
    'Clear sections, product examples, and a prominent call to action help software teams explain what they sell and lead visitors to a trial or demo.',
};

test('renders the selected Featured item as an immersive published-site preview', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={featuredItem}
      index={0}
      total={2}
      hasPrevious={false}
      hasNext
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-modal="true"/);
  assert.match(html, /LeadCraft/);
  assert.match(html, /src="https:\/\/leadcraft-template\.webflow\.io\/"/);
  assert.doesNotMatch(html, /preview\.webflow\.com/);
});

test('offers device modes and the direct marketplace action', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={featuredItem}
      index={0}
      total={2}
      hasPrevious={false}
      hasNext
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.match(html, />Desktop</);
  assert.match(html, />Tablet</);
  assert.match(html, />Mobile</);
  assert.match(html, />Buy \$79 USD</);
  assert.match(html, /marketplace-checkout\/redirect/);
});

test('keeps the loaded iframe visible while resizing the same template across devices', () => {
  assert.equal(shouldResetFeaturedPreviewLoad('template-1', 'template-1'), false);
  assert.equal(shouldResetFeaturedPreviewLoad('template-1', 'template-2'), true);
});

test('uses the detail fallback and free action label when direct checkout is unavailable', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={{ ...featuredItem, purchase_url: null, is_free: true, price: 0 }}
      index={0}
      total={1}
      hasPrevious={false}
      hasNext={false}
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.match(html, />Use for free</);
  assert.match(html, /href="https:\/\/webflow\.com\/templates\/html\/leadcraft-website-template"/);
  assert.doesNotMatch(html, /marketplace-checkout\/redirect/);
});

test('shows the literal human reviewer rationale only when the CMS field has text', () => {
  const withFeedback = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={featuredItem}
      index={0}
      total={1}
      hasPrevious={false}
      hasNext={false}
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );
  assert.match(withFeedback, /Why this template stands out/);
  assert.match(
    withFeedback,
    /Clear sections, product examples, and a prominent call to action help software teams explain what they sell and lead visitors to a trial or demo\./
  );
  assert.doesNotMatch(withFeedback, /Featured template feedback/);

  const withoutFeedback = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={{ ...featuredItem, reviewer_pick_reason: '   ' }}
      index={0}
      total={1}
      hasPrevious={false}
      hasNext={false}
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );
  assert.doesNotMatch(withoutFeedback, /Why this template stands out/);
  assert.doesNotMatch(withoutFeedback, /Selected by Marketplace review/);
});

test('identifies the human Marketplace review and the Featured collection without obscuring the literal rationale', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={featuredItem}
      index={3}
      total={582}
      hasPrevious
      hasNext
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.match(html, /Human Marketplace review/);
  assert.match(html, /Why this template stands out/);
  assert.doesNotMatch(html, /Why our Marketplace team featured it/);
  assert.match(html, /4 of 582<span class="tmfeatured-sr"> featured templates<\/span>/);
  assert.match(html, />Open live preview/);
  assert.match(
    html,
    /Clear sections, product examples, and a prominent call to action help software teams explain what they sell and lead visitors to a trial or demo\./
  );
});

test('offers one set of ordered navigation outside the preview and explains the keyboard shortcut', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={featuredItem}
      index={1}
      total={3}
      hasPrevious
      hasNext
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.equal(html.match(/aria-label="Previous featured template"/g)?.length, 1);
  assert.equal(html.match(/aria-label="Next featured template"/g)?.length, 1);
  assert.doesNotMatch(html, /tmfeatured-edge-nav/);
  assert.match(html, /<nav class="tmfeatured-pager" aria-label="Featured template navigation">/);
  assert.match(html, /Use ← → keys to browse/);
  assert.match(html, /<span class="tmfeatured-pager-label">Previous<\/span>/);
  assert.match(html, /<span class="tmfeatured-pager-label">Next<\/span>/);
  assert.match(html, /aria-keyshortcuts="ArrowRight"/);
});

test('keeps a control that cannot act focusable, so key events never lose their target', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={featuredItem}
      index={0}
      total={1}
      hasPrevious={false}
      hasNext={false}
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.match(html, /aria-label="Previous featured template"[^>]*aria-disabled="true"/);
  assert.match(html, /aria-label="Next featured template"[^>]*aria-disabled="true"/);
  assert.doesNotMatch(html, /<button[^>]* disabled=""/);
});

test('keeps browsing in reach on small windows and drops the device switch where it cannot change the width', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={featuredItem}
      index={1}
      total={3}
      hasPrevious
      hasNext
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.match(html, /@media \(max-width: 991px\)[\s\S]*\.tmfeatured-pager \{ position: fixed;[^}]*bottom: 0;/);
  assert.match(html, /@media \(max-width: 767px\)[\s\S]*\.tmfeatured-devices \{ display: none; \}/);
  assert.match(html, /@media \(max-width: 1139px\)[\s\S]*\.tmfeatured-nav-hint \{ display: none; \}/);
});

test('gives each device mode the viewport it names and scales it to the stage', () => {
  // 1440 px window: the stage has 1008 px for the frame.
  assert.deepEqual(resolveFeaturedPreviewViewport('desktop', 1008, 770), { width: 1280, height: 978, scale: 1008 / 1280 });
  assert.deepEqual(resolveFeaturedPreviewViewport('tablet', 1008, 770), { width: 768, height: 770, scale: 1 });
  assert.deepEqual(resolveFeaturedPreviewViewport('mobile', 1008, 900), { width: 390, height: 844, scale: 1 });
  // A wide stage gives Desktop every pixel it has, never less than 1280.
  assert.deepEqual(resolveFeaturedPreviewViewport('desktop', 1500, 900), { width: 1500, height: 900, scale: 1 });
  // A narrow stage scales Tablet down, so the template still sees 768 px.
  assert.equal(resolveFeaturedPreviewViewport('tablet', 592, 600).width, 768);
  assert.equal(resolveFeaturedPreviewViewport('tablet', 592, 600).scale, 592 / 768);
  // Small windows give the template the width they have.
  assert.deepEqual(resolveFeaturedPreviewViewport('fit', 370.6, 580), { width: 370, height: 580, scale: 1 });
});

test('finds the opener inside open shadow roots, so focus returns to the card', () => {
  const card = { shadowRoot: null };
  const island = { shadowRoot: { activeElement: card } };
  assert.equal(deepActiveElement({ activeElement: island as unknown as Element }), card);
  assert.equal(deepActiveElement({ activeElement: null }), null);
});

test('marks every new-tab action the same way and announces the open template', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={featuredItem}
      index={3}
      total={582}
      hasPrevious
      hasNext
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.match(html, /data-primary="true"[^>]*aria-label="Buy \$79 USD \(opens in a new tab\)"/);
  assert.equal(html.match(/<span class="tmfeatured-action-new-tab" aria-hidden="true">↗<\/span>/g)?.length, 3);
  assert.match(html, /<p class="tmfeatured-sr" aria-live="polite">LeadCraft by Studio North, 4 of 582 featured templates<\/p>/);
  assert.equal(html.match(/LeadCraft<\/h1>/g)?.length, 1);
});

test('keeps the live preview link with the frame, at the same weight as View details', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={featuredItem}
      index={0}
      total={1}
      hasPrevious={false}
      hasNext={false}
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.match(html, /<div class="tmfeatured-caption">[\s\S]*class="tmfeatured-action tmfeatured-action-open-site" data-compact="true"[^>]*>Open live preview/);
  assert.match(html, /class="tmfeatured-action tmfeatured-action-details" data-compact="true"/);
  assert.equal(html.match(/<(?:a|button)[^>]*data-primary="true"/g)?.length, 1);
});

test('surfaces concise decision details and preserves the full template detail path', () => {
  const detailedItem = Object.assign({}, featuredItem, {
    description_short: 'A conversion-focused launch template for growing software teams.',
    template_type: 'Multi Page',
    category_groups: [{ name: 'Business', slug: 'business', url: 'https://webflow.com/templates/category/business' }],
    child_categories: [{ name: 'SaaS', slug: 'saas', url: 'https://webflow.com/templates/subcategory/saas' }],
    styles: [{ name: 'Modern', slug: 'modern' }],
    tags: [{ name: 'Lead generation', slug: 'lead-generation' }],
  });
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={detailedItem}
      index={0}
      total={1}
      hasPrevious={false}
      hasNext={false}
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.match(html, /Template details/);
  assert.match(html, /A conversion-focused launch template for growing software teams\./);
  assert.match(html, /Multi Page/);
  assert.match(html, /SaaS/);
  assert.match(html, /Modern/);
  assert.doesNotMatch(html, /Lead generation/);
  assert.match(html, /Subcategories/);
  assert.match(html, />View details/);
  assert.match(html, /href="https:\/\/webflow\.com\/templates\/html\/leadcraft-website-template"/);
  assert.match(html, /aria-label="View LeadCraft template details \(opens in a new tab\)"/);
  assert.match(html, /<h1[^>]*>LeadCraft<\/h1>/);
  assert.match(html, /<h2[^>]*>Why this template stands out<\/h2>/);
});

test('keeps View details available when a live preview cannot be framed', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={{ ...featuredItem, website_url: 'https://custom-domain.example/' }}
      index={0}
      total={1}
      hasPrevious={false}
      hasNext={false}
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.match(html, /Live preview unavailable/);
  assert.match(html, />View details /);
  assert.match(html, /href="https:\/\/webflow\.com\/templates\/html\/leadcraft-website-template"/);
});

test('rejects unsafe preview and Marketplace URLs before they reach rendered attributes', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={{
        ...featuredItem,
        url: 'javascript:alert("detail")',
        website_url: 'javascript:parent.alert("preview")',
        purchase_url: 'https://checkout.example.com/steal',
      }}
      index={0}
      total={1}
      hasPrevious={false}
      hasNext={false}
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.doesNotMatch(html, /javascript:/i);
  assert.doesNotMatch(html, /checkout\.example\.com/);
  assert.doesNotMatch(html, /<iframe/);
  assert.match(html, /Live preview unavailable/);
});

test('keeps the cross-origin preview outside the modal keyboard order', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={featuredItem}
      index={0}
      total={1}
      hasPrevious={false}
      hasNext={false}
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.match(html, /<iframe[^>]*tabindex="-1"/);
  assert.match(html, /<iframe[^>]*sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"/);
  assert.match(html, /<iframe[^>]*referrerPolicy="no-referrer"/);
});

test('keeps keyboard users in the modal and offers the full preview in a new tab', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={featuredItem}
      index={0}
      total={1}
      hasPrevious={false}
      hasNext={false}
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.match(html, /<iframe[^>]*tabindex="-1"/);
  assert.match(html, /sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"/);
  assert.doesNotMatch(html, /allow-same-origin/);
  assert.doesNotMatch(html, /Enable keyboard preview/);
  assert.doesNotMatch(html, /Return to modal controls/);
  assert.match(
    html,
    /<a[^>]*target="_blank"[^>]*aria-label="Open LeadCraft live preview \(opens in a new tab\)"/,
  );
});

test('turns a next-page failure into an announced retry action', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={featuredItem}
      index={23}
      total={582}
      hasPrevious
      hasNext
      navigationError="Unable to load more Featured templates."
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.match(html, /role="alert"/);
  assert.match(html, /Unable to load more Featured templates\./);
  assert.match(html, />Try again</);
});

test('keeps a very long review whole in the document and only clamps how much is shown', () => {
  const longReview = Array.from({ length: 12 }, () => featuredItem.reviewer_pick_reason).join(' ');
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={{ ...featuredItem, reviewer_pick_reason: longReview }}
      index={0}
      total={1}
      hasPrevious={false}
      hasNext={false}
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.ok(html.includes(`data-clamped="true">${longReview}</p>`));
  assert.match(html, /\.tmfeatured-feedback-text\[data-clamped="true"\] \{[^}]*-webkit-line-clamp: 12;/);
});

test('starts in the loading state and does not show the load-limit state early', () => {
  const html = renderToStaticMarkup(
    <FeaturedTemplatePreview
      item={featuredItem}
      index={0}
      total={1}
      hasPrevious={false}
      hasNext={false}
      onClose={() => undefined}
      onNavigate={() => undefined}
    />,
  );

  assert.match(html, /<div class="tmfeatured-loading">/);
  assert.match(html, /Loading live preview/);
  assert.doesNotMatch(html, /did not load in time/);
});
