import type { FeaturedTemplatePreviewItem } from '../../src/components/marketplace/FeaturedTemplatePreview';

// Public Marketplace listings, so the harness frames real template sites.
// `?featured=real` uses the first three; `?featured=states` uses the rest.
function listing(
  slug: string,
  name: string,
  creator: string,
  price: number,
  fields: Partial<FeaturedTemplatePreviewItem>,
): FeaturedTemplatePreviewItem {
  return {
    id: `fixture-${slug}`,
    template_slug: `${slug}-website-template`,
    name,
    url: `https://webflow.com/templates/html/${slug}-website-template`,
    website_url: `https://${slug}.webflow.io/`,
    purchase_url: `https://webflow.com/dashboard/marketplace-checkout/redirect?rtype=Template&rid=fixture-${slug}`,
    creator_name: creator,
    price,
    is_free: price === 0,
    reviewer_pick_reason: null,
    template_type: 'Multi Page',
    styles: [{ name: 'Light', slug: 'light' }, { name: 'Modern', slug: 'modern' }],
    ...fields,
  };
}

const UPODES_REVIEW =
  'Upodes gives consultants and advisory firms a confident, modern site. A deep green hero, oversized headline type and a looping case-study video set a premium tone from the first screen. Partner logos, a step-by-step process, insights and an FAQ build trust as visitors scroll, and clear Book A Consultation calls to action keep the focus on turning that trust into booked meetings.';

export const realFeaturedItems: FeaturedTemplatePreviewItem[] = [
  listing('tinyloom', 'Tinyloom', 'Radiant Templates', 79, {
    reviewer_pick_reason:
      'Tinyloom brings real design polish to the niche early-education category. Organic shapes, doodle accents and color-coded pastel cards give it a warm, child-friendly identity without feeling cluttered. Built for preschools, daycare centers and kindergartens, it covers programs, teachers, fees and admissions, with three homepage variants and clear calls to action that guide parents from first impression to enrollment.',
    description_short:
      'Tinyloom is a playful kindergarten Webflow template for preschools, playschools, and daycare centers. Showcase learning programs, classroom activities, teacher profiles, school facilities, and admission details.',
    child_categories: [{ name: 'Schools', slug: 'schools' }, { name: 'Early Education', slug: 'early-education' }],
  }),
  listing('choroo', 'Choroo', 'Brandbes', 59, {
    reviewer_pick_reason:
      'Choroo is serious but not dull. A mixture of classy and fun creates a unique feeling that mirrors the creativity behind the products on display, and its eye-catching sections shine among other ecommerce templates. Warm cream tones and bold product cards with badges, ratings and color swatches keep the shopping experience playful and polished. It is built for furniture and home-decor brands, with room categories, curated collections and full Webflow Ecommerce pages backed by real design polish.',
    description_short:
      'Choroo is a modern furniture website template built for stylish online furniture businesses. It helps brands present products with clean layouts and strong visual storytelling. You can build a polished furniture store without starting from scratch.',
    child_categories: [{ name: 'Home Decor Store', slug: 'home-decor-store' }, { name: 'Interior Design', slug: 'interior-design' }],
  }),
  listing('upodes', 'Upodes', 'Amziro', 79, {
    reviewer_pick_reason: UPODES_REVIEW,
    description_short:
      'Upodes is a Marketing Agency Webflow Template for creative studios, digital marketing agencies, branding firms, and growth-focused service businesses. Fully responsive, CMS-powered, and designed to help you launch a modern website.',
    child_categories: [{ name: 'Marketing & Advertising', slug: 'marketing-advertising' }, { name: 'Creative Agency', slug: 'creative-agency' }],
    styles: [{ name: 'Dark', slug: 'dark' }, { name: 'Modern', slug: 'modern' }],
  }),
];

export const stateFeaturedItems: FeaturedTemplatePreviewItem[] = [
  listing('upodes', 'Long review fixture', 'Amziro', 79, {
    id: 'fixture-long-review',
    reviewer_pick_reason: `${UPODES_REVIEW} ${UPODES_REVIEW} ${UPODES_REVIEW}`,
    description_short: realFeaturedItems[2].description_short,
    child_categories: realFeaturedItems[2].child_categories,
  }),
  listing('tinyloom', 'Free fixture with no review', 'Radiant Templates', 0, {
    id: 'fixture-free-no-review',
    purchase_url: null,
    description_short: realFeaturedItems[0].description_short,
    child_categories: realFeaturedItems[0].child_categories,
  }),
  listing('choroo', 'Preview that never loads', 'Brandbes', 59, {
    id: 'fixture-never-loads',
    website_url: '/preview/never-loads',
    reviewer_pick_reason: realFeaturedItems[1].reviewer_pick_reason,
  }),
];
