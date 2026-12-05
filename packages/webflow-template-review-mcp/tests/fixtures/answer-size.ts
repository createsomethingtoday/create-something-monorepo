/**
 * Synthetic records for the answer-size tests. No value here comes from Airtable: the ids, names and texts
 * are made up. The shape follows `mapVersion` (each mapped field, plus `rawFields` with the same texts a second
 * time under the Airtable field names of `schema.ts`), and the text lengths are set so that the full answers
 * have about the sizes that were measured on real sessions (20 to 28 KB for each tool).
 */

import type { TemplateReviewAsset, TemplateReviewVersion } from '../../src/airtable.js';
import { CONFIRMED_VERSION_FIELDS } from '../../src/schema.js';

const sentence = 'The hero heading on the pricing page wraps to four lines at 478 px and covers the button under it. ';

function paragraph(chars: number): string {
  return sentence.repeat(Math.ceil(chars / sentence.length)).slice(0, chars);
}

function checklist(items: number): string {
  return Array.from({ length: items }, (_, index) => `[${index % 3 === 0 ? ' ' : 'x'}] Step ${index + 1}: check the page settings, the links and the style guide page`).join('\n');
}

export const FIXTURE_VERSION_ID = 'recAAAAAAAAAAAAAA';
export const FIXTURE_ASSET_ID = 'recBBBBBBBBBBBBBB';
export const FIXTURE_FEEDBACK = `1) ${paragraph(900)}\n2) ${paragraph(900)}\n3) ${paragraph(700)}`;

export function fixtureVersion(overrides: Partial<TemplateReviewVersion> = {}): TemplateReviewVersion {
  const texts = {
    reviewFeedback: FIXTURE_FEEDBACK,
    agentReviewFeedback: paragraph(4200),
    reviewChecklist: checklist(24),
    publishingChecklist: checklist(9),
  };
  const reviewOwner = { id: 'usr_eval_reviewer', email: 'reviewer@example.com', name: 'Eval Reviewer' };
  // Lookup and formula fields of the record: short values, many of them.
  const lookups = Object.fromEntries(Array.from({ length: 70 }, (_, index) => [`Lookup field ${index + 1}`, index % 4 === 0 ? [`value ${index}`, `second value ${index}`] : `value ${index}`]));
  return {
    versionId: FIXTURE_VERSION_ID,
    assetId: FIXTURE_ASSET_ID,
    releaseId: 'recCCCCCCCCCCCCCC',
    reviewOwner,
    reviewStatus: '🏃🏾In Review',
    qualityRating: 'Good',
    improvementAreas: ['Responsiveness', 'Content'],
    creatorTrustLevel: 2,
    ...texts,
    releaseDate: '2026-01-14',
    versionNumber: 2,
    createdAt: '2026-01-05T15:04:05.000Z',
    createdBy: 'Example Creator',
    zendeskTicketId: '100001',
    zendeskSubject: 'Template review: Northwind',
    rawFields: {
      ...lookups,
      [CONFIRMED_VERSION_FIELDS.reviewOwner]: reviewOwner,
      [CONFIRMED_VERSION_FIELDS.reviewStatus]: '🏃🏾In Review',
      [CONFIRMED_VERSION_FIELDS.reviewFeedback]: texts.reviewFeedback,
      [CONFIRMED_VERSION_FIELDS.agentReviewFeedback]: texts.agentReviewFeedback,
      [CONFIRMED_VERSION_FIELDS.reviewChecklist]: texts.reviewChecklist,
      [CONFIRMED_VERSION_FIELDS.publishingChecklist]: texts.publishingChecklist,
      'Description (lookup)': [paragraph(1400)],
    },
    ...overrides,
  };
}

export function fixtureAsset(overrides: Partial<TemplateReviewAsset> = {}): TemplateReviewAsset {
  return {
    assetId: FIXTURE_ASSET_ID,
    templateName: 'Northwind',
    latestReviewStatus: '🏃🏾In Review',
    latestReviewFeedback: FIXTURE_FEEDBACK,
    websiteUrl: 'https://northwind-template.webflow.io/',
    previewSiteUrl: 'https://preview.webflow.com/preview/northwind-template?utm_medium=preview_link',
    marketplaceStatus: '3️⃣Published🚀',
    creatorEmail: 'creator@example.com',
    creatorName: 'Example Creator',
    description: paragraph(600),
    descriptionShort: paragraph(140),
    descriptionLongHtml: `<p>${paragraph(1600)}</p>`,
    categoryNames: ['Business', 'Agency'],
    mrpId: '0123456789abcdef01234567',
    thumbnailImageUrl: 'https://cdn.example.com/thumbnail.webp',
    carouselImageUrls: ['https://cdn.example.com/one.webp', 'https://cdn.example.com/two.webp'],
    priceString: '$79',
    ...overrides,
  };
}

/** A validation answer in the shape that `runPublishedSiteValidation` returns, for a site with 30 pages. */
export function fixtureValidation(): Record<string, unknown> {
  const issue = (index: number) => ({
    id: `issue-${index}`,
    severity: index % 3 === 0 ? 'error' : 'warning',
    message: `Image ${index} has no alt text and is not marked as decorative on the page that holds it.`,
    page: `/page-${index}`,
    selector: `.section-${index} .image-wrap img`,
  });
  const category = (key: string) => ({
    key,
    issueCount: 40,
    errorCount: 14,
    warningCount: 26,
    stats: { pages: 30, checked: 420 },
    pagesAnalyzed: 30,
    sampleIssues: Array.from({ length: 25 }, (_, index) => issue(index)),
  });
  const page = (index: number) => ({
    url: `https://northwind-template.webflow.io/page-${index}`,
    title: `Page ${index}`,
    success: true,
    passed: index >= 4,
    summary: { scriptCount: 6, styleCount: 2, externalScriptCount: 3, validGsapCount: 1, allowedCustomCodeCount: 1, flaggedCodeCount: index < 4 ? 5 : 0, securityRiskCount: 0, legacyIx2Detected: false, legacyIx2Count: 0 },
    flaggedCode: index < 4 ? Array.from({ length: 5 }, (_, item) => ({ reason: 'Custom script that is not GSAP', snippet: `document.querySelectorAll('.card-${item}').forEach((card) => card.classList.add('is-visible'))` })) : [],
    securityRisks: [],
  });
  return {
    publishedUrl: 'https://northwind-template.webflow.io/',
    maxPages: 30,
    checksRequested: ['webflow_way', 'gsap'],
    evidenceQuality: 'Partial published-site validator evidence.',
    rubricCoverage: 'partial_published_site_validation',
    submissionGate: { state: 'current', checkedAt: '2026-01-05T15:04:05.000Z' },
    caveats: ['No Airtable writes or review status changes are performed.'],
    results: {
      webflow_way: { ok: true, source: 'webflow-template-validation-worker', coverage: ['content', 'assets'], summary: { errors: 56, warnings: 104 }, categories: ['assets', 'content', 'accessibility', 'interactions'].map(category) },
      gsap: {
        ok: true,
        source: 'gsap-validation-worker',
        passed: false,
        siteResults: { pageCount: 25, analyzedCount: 25, passedCount: 21, failedCount: 4, incomplete: false, passRate: 0.84 },
        detections: { gsapDetected: true, flaggedCodeCount: 20, securityRiskCount: 0 },
        pages: Array.from({ length: 25 }, (_, index) => page(index)),
      },
    },
  };
}
