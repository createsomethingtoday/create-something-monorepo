/**
 * SCA-180 (Jira SPS-4944): fill the listing fields that only Airtable holds on Template MRPs.
 *
 * The backfill (webflow/webflow, backfillTemplateMRPs.ts) copies what the Template collection
 * holds. The long description, sub-categories, tags and carousel images are in Airtable 👛Assets.
 * This script reads each Published Template asset and sends those values through
 * PUT https://webflow.com/admin/api/mrp/airtable (src/admin-mrp.ts has the route contract).
 *
 * For each row:
 *   1. Read the MRP. A PUT that carries only mrpId writes nothing and returns the document.
 *   2. Compare the Airtable values with the MRP and keep the fields that differ.
 *   3. dry-run: record those fields. wet-run: send one PUT with them, then compare the answer.
 * A row with no difference gets no write, so a second run changes nothing. An empty Airtable
 * value is never sent, so the script does not erase a value on the MRP.
 *
 * Not sent, on purpose:
 *   - thumbnailImage. The backfill copies it from the Template, and the route makes a new CDN copy on each send.
 *   - name, description, price, support, features, styles, status. The Template owns them and the backfill copies them.
 *   - Carousel images, unless --with-slider-images. Airtable attachment links expire, and the route stores a
 *     slider URL as sent (only the thumbnail gets a CDN copy). With the flag, an MRP that has no slider images
 *     gets the Airtable links; they stop working when Airtable expires them.
 *
 * Server side effects of each PUT that writes: the route saves the legacy Template and runs
 * syncMarketplaceProduct. The route allows 30 requests per 60 seconds per IP, so a full run is slow:
 * one read per row, and one more request for each row that changes.
 *
 * Environment: AIRTABLE_API_KEY, MARKETPLACE_ADMIN_API_KEY. Optional: AIRTABLE_BASE_ID.
 *
 * Usage:
 *   node --import tsx scripts/populate-template-mrp-metadata.ts --mode dry-run --limit 20 --report out/sca-180-dry-run.json
 *   node --import tsx scripts/populate-template-mrp-metadata.ts --mode wet-run --resume out/sca-180-dry-run.json
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { mrpRouteCheck, type MarketplaceAdminConfig, type MrpRouteCheckAnswer } from '../src/admin-mrp.js';
import {
  CONFIRMED_ASSET_FIELDS,
  CONFIRMED_WRITE_FIELD_IDS,
  DEFAULT_AIRTABLE_BASE_ID,
  DELIST_ASSET_FIELD_IDS,
  MARKETPLACE_STATUS_PUBLISHED,
  TABLE_IDS,
  TAG_FIELD_IDS,
} from '../src/schema.js';

/** 👛Assets fields, read by id. The ids that schema.ts does not have were read from the live base on 2026-12-15. */
const ASSET = {
  name: DELIST_ASSET_FIELD_IDS.name,
  mrpIdOverride: CONFIRMED_WRITE_FIELD_IDS.assets.mrpIdOverride,
  /** ℹ️MRP ID: rollup of the linked 🔄MRPs record. For a template it is the Template _id. */
  mrpId: 'fldFeWROxzwzCo84b',
  /** ℹ️Description (Long).html: a rich text field that holds HTML. */
  longDescription: 'fldiDg3clkRAaPWU9',
  /** ℹ️🪣Categories (Text): lookup of the linked category names. */
  categoryNames: 'fldBv3YTf6Bd5HDXN',
  /** ℹ️🏷️Tags (Primary; 🏗️ only): link to 🏷️Tags. */
  primaryTag: 'fldOERCPutLT9ihWX',
  /** ℹ️🏷️Tags (Multi): link to 🏷️Tags. */
  tags: 'fldhuNwvBBrydEN7k',
  /** 🖼️Carousel Images: attachments. */
  carouselImages: 'fldneaPyoRXBAVtS1',
  /** 🖼️Carousel Images Alt Text: one line for each image. */
  carouselAltText: 'fldJ2HQ8HgScYomuE',
} as const;

/**
 * TEMPLATE_SUBCATEGORIES_LIST of webflow/webflow (packages/systems/marketplace/types/coreMarketplaceTypes.ts,
 * dev a7212e6decaf, 2026-12-15). The MRP model accepts only these exact strings; one has a space at the end.
 * When the monolith list changes, change this copy too.
 */
export const TEMPLATE_SUBCATEGORIES: readonly string[] = [
  'Advocacy & Campaigns',
  'Agriculture',
  'AI',
  'Architecture',
  'Art & Design Blog',
  'Arts & Crafts Store',
  'Bakery',
  'Banking & Investment',
  'Bar & Nightclub',
  'Beauty & Wellness Store',
  'Blockchain, Cryptocurrency & NFTs',
  'Book',
  'Books & Publishers Store',
  'Business & Finance Blog',
  'Cafe & Coffee Shop',
  'Cars',
  'Catering & Delivery',
  'Charity & Fundraising',
  'Chiropractor & Physiotherapist',
  'Classes & Courses',
  'Cleaning',
  'Clinic & Pharmacy',
  'College / University',
  'Coming Soon',
  'Consulting & Coaching',
  'Creative Agency',
  'Creators & Influencers',
  'Dance',
  'Dentist',
  'Design Portfolio',
  'Digital Products Store',
  'Doctor',
  'Documentation',
  'Early Education',
  'Electronics Store',
  'Event Production',
  'Events, Conferences & Meetups',
  'Fashion & Clothing Store',
  'Film & TV',
  'Finance & Accounting',
  'Fitness & Gym',
  'Florist & Plants Store',
  'Food & Drinks Store',
  'Food & Recipe Blog',
  'Foundations & NGO',
  'Freelancers & Consultants',
  'Funeral & Memorial',
  'Gallery & Museum',
  'Gaming',
  'Health & Nutrition',
  'Home Construction',
  'Home Decor Store',
  'Home Services & Maintenance',
  'Hospital',
  'Hotels & Lodging',
  'Insurance',
  'Interior Design',
  'IT Company',
  'Jewelry & Accessories Store',
  'Job Portal',
  'Kids & Babies Store',
  'Landscaping & Gardening',
  'Law Firm & Attorney',
  'Lifestyle Blog',
  'Magazine',
  'Makeup & Cosmetics',
  'Marketing & Advertising',
  'Mobile App',
  'Music Events & Festivals ',
  'Music Industry & Promotion',
  'Musicians & Bands',
  'Nature & Conservation',
  'News',
  'Newsletter',
  'Online Education',
  'Outdoor & Adventure',
  'Personal Blog',
  'Pets & Animals Store',
  'Photography & Video Portfolio',
  'Podcast & Radio',
  'Political',
  'Property Management & HOA',
  'Public services',
  'Real Estate',
  'Recruiting',
  'Religious & Spiritual',
  'Renewable energy',
  'Residential Design',
  'Restaurant',
  'Resume & CV',
  'Salon & Barbershop',
  'Schools',
  'Software & SaaS',
  'Spa',
  'Sports',
  'Sports & Outdoors Store',
  'Startup',
  'Support/Help center',
  'Sustainability',
  'Tattoo',
  'Therapy & Psychology',
  'Transportation & Logistics',
  'Travel & Tourism',
  'Travel Blog',
  'UI Kit',
  'Veterinary',
  'Volunteer & Community',
  'Waitlist',
  'Weddings',
  'Winery',
];

const SUBCATEGORY_BY_KEY = new Map(TEMPLATE_SUBCATEGORIES.map((name) => [categoryKey(name), name]));
const MAX_SLIDER_IMAGES = 5;
const MRP_ID_PATTERN = /^[0-9a-f]{24}$/i;
const RECORD_ID_PATTERN = /^rec[A-Za-z0-9]{14}$/;
const REQUEST_TIMEOUT_MS = 30_000;
const DONE_OUTCOMES = new Set<RowOutcome>(['unchanged', 'updated']);

export type RunMode = 'dry-run' | 'wet-run';
export type FieldName = 'longDescription' | 'subCategories' | 'tags' | 'sliderImages';
export type RowOutcome = 'unchanged' | 'would_update' | 'updated' | 'failed';
export type FailureReason =
  | 'missing_mrp_id'
  | 'unknown_category'
  | 'mrp_not_found'
  | 'not_a_template_mrp'
  | 'route_rejected'
  | 'rate_limited'
  | 'route_error'
  | 'unexpected_answer'
  | 'verify_mismatch';

export interface AirtableRecord {
  id: string;
  fields: Record<string, unknown>;
}

export interface MrpDoc {
  resource?: { type?: string } | null;
  subCategories?: string[] | null;
  tags?: string[] | null;
  sliderImages?: Array<{ url?: string; altText?: string }> | null;
  thumbnailImage?: { url?: string } | null;
  templateMetadata?: { longDescription?: string | null } | null;
}

export interface DesiredValues {
  mrpId: string | null;
  longDescription: string;
  subCategories: string[];
  unknownCategories: string[];
  tags: string[];
  unknownTagIds: string[];
  carouselCount: number;
}

export interface RunOptions {
  mode: RunMode;
  limit?: number;
  reportPath: string;
  resumePath?: string;
  recordIds: string[];
  routeRpm: number;
  withSliderImages: boolean;
  baseUrl?: string;
}

export interface RunDeps {
  airtableApiKey: string;
  airtableBaseId: string;
  adminApiKey: string;
  fetchFn?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  shouldStop?: () => boolean;
}

export interface RowResult {
  recordId: string;
  mrpId: string | null;
  outcome: RowOutcome;
  fields?: FieldName[];
}

export interface RowFailure {
  recordId: string;
  name: string;
  mrpId: string | null;
  stage: 'prepare' | 'read' | 'write' | 'verify';
  reason: FailureReason;
  detail: string;
}

export interface RowWarning {
  recordId: string;
  mrpId: string | null;
  code: 'missing_thumbnail' | 'unknown_tag_link' | 'slider_images_cut_to_5';
  detail: string;
}

export interface RunReport {
  issue: 'SCA-180';
  mode: RunMode;
  startedAt: string;
  finishedAt: string | null;
  /** False when the run stopped before the last row (interrupt or fatal error). */
  complete: boolean;
  fatal: string | null;
  options: { limit: number | null; withSliderImages: boolean; routeRpm: number; baseUrl: string; resumedFrom: string | null; recordIds: string[] };
  summary: {
    /** Published Template rows that Airtable returned for this run. */
    listed: number;
    /** False when --limit or --record-id cut the list, so `listed` is not the full Published count. */
    listComplete: boolean;
    skippedByResume: number;
    processed: number;
    unchanged: number;
    wouldUpdate: number;
    updated: number;
    failed: number;
    fieldCounts: Record<FieldName, number>;
    failuresByReason: Partial<Record<FailureReason, number>>;
    warningsByCode: Partial<Record<RowWarning['code'], number>>;
  };
  failures: RowFailure[];
  warnings: RowWarning[];
  rows: RowResult[];
}

class FatalRunError extends Error {}

function categoryKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function asString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return asString(value[0]);
  return '';
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return typeof value === 'string' && value.trim() ? [value] : [];
  return value.flatMap((item) => asStringArray(item));
}

function uniqueInOrder(values: string[]): string[] {
  return [...new Set(values)];
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function sameSet(a: string[], b: string[]): boolean {
  return sameList([...new Set(a)].sort(), [...new Set(b)].sort());
}

/**
 * Airtable returns a rich text field as Markdown, so HTML kept in one comes back with
 * backslashes before Markdown characters ("\_blank"). This removes them. Same rule as the
 * deployed "Meta Update auto-publish" automation of the base.
 */
export function unescapeRichText(value: unknown): string {
  return asString(value)
    .replace(/\\([\\`*_{}[\]()#+\-.!~>|])/g, '$1')
    .trim();
}

/** Maps Airtable category names to the exact strings the MRP model accepts. */
export function canonicalSubCategories(names: string[]): { known: string[]; unknown: string[] } {
  const known: string[] = [];
  const unknown: string[] = [];
  for (const name of names) {
    const match = SUBCATEGORY_BY_KEY.get(categoryKey(name));
    if (match) known.push(match);
    else unknown.push(name);
  }
  return { known: uniqueInOrder(known), unknown: uniqueInOrder(unknown) };
}

/** The values a row asks for. The primary tag goes first; the route keeps the order. */
export function desiredFromRecord(record: AirtableRecord, tagNames: Map<string, string>): DesiredValues {
  const fields = record.fields;
  const mrpId = (asString(fields[ASSET.mrpIdOverride]).trim() || asString(fields[ASSET.mrpId]).trim()).toLowerCase();
  const categories = canonicalSubCategories(asStringArray(fields[ASSET.categoryNames]));
  const tagIds = uniqueInOrder([...asStringArray(fields[ASSET.primaryTag]), ...asStringArray(fields[ASSET.tags])]);
  const tags: string[] = [];
  const unknownTagIds: string[] = [];
  for (const id of tagIds) {
    const name = tagNames.get(id)?.trim();
    if (name) tags.push(name);
    else unknownTagIds.push(id);
  }
  const carousel = fields[ASSET.carouselImages];
  return {
    mrpId: MRP_ID_PATTERN.test(mrpId) ? mrpId : null,
    longDescription: unescapeRichText(fields[ASSET.longDescription]),
    subCategories: categories.known,
    unknownCategories: categories.unknown,
    tags: uniqueInOrder(tags),
    unknownTagIds,
    carouselCount: Array.isArray(carousel) ? carousel.length : 0,
  };
}

/** The route body fields that differ from the MRP. Slider images are only a flag here: their links are read just before the write. */
export function diffAgainstMrp(
  desired: DesiredValues,
  mrp: MrpDoc,
  options: { withSliderImages: boolean },
): { changes: Record<string, unknown>; fields: FieldName[]; wantsSliderImages: boolean } {
  const changes: Record<string, unknown> = {};
  const fields: FieldName[] = [];
  if (desired.longDescription && (mrp.templateMetadata?.longDescription ?? '') !== desired.longDescription) {
    changes.templateMetadata = { longDescription: desired.longDescription };
    fields.push('longDescription');
  }
  if (desired.subCategories.length > 0 && !sameSet(desired.subCategories, mrp.subCategories ?? [])) {
    changes.subCategories = desired.subCategories;
    fields.push('subCategories');
  }
  if (desired.tags.length > 0 && !sameList(desired.tags, mrp.tags ?? [])) {
    changes.tags = desired.tags;
    fields.push('tags');
  }
  const wantsSliderImages = options.withSliderImages && desired.carouselCount > 0 && (mrp.sliderImages ?? []).length === 0;
  if (wantsSliderImages) fields.push('sliderImages');
  return { changes, fields, wantsSliderImages };
}

/** Fields of the route answer that do not hold what was sent. */
export function verifyWrite(sent: Record<string, unknown>, after: MrpDoc): FieldName[] {
  const mismatched: FieldName[] = [];
  const sentMetadata = sent.templateMetadata as { longDescription?: string } | undefined;
  if (sentMetadata && after.templateMetadata?.longDescription !== sentMetadata.longDescription) mismatched.push('longDescription');
  if (Array.isArray(sent.subCategories) && !sameSet(sent.subCategories as string[], after.subCategories ?? [])) mismatched.push('subCategories');
  if (Array.isArray(sent.tags) && !sameList(sent.tags as string[], after.tags ?? [])) mismatched.push('tags');
  if (Array.isArray(sent.sliderImages) && (after.sliderImages ?? []).length !== sent.sliderImages.length) mismatched.push('sliderImages');
  return mismatched;
}

/** Slider images for the route: at most 5, with the alt text line of the same position. */
export function sliderImagesFromRecord(record: AirtableRecord): { images: Array<{ url: string; altText: string }>; total: number } {
  const attachments = Array.isArray(record.fields[ASSET.carouselImages]) ? (record.fields[ASSET.carouselImages] as Array<{ url?: unknown }>) : [];
  const altLines = asString(record.fields[ASSET.carouselAltText])
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:asset\s*#?\s*\d+\s*[:.)-]|\d+[.)])\s*/i, '').trim())
    .filter(Boolean);
  const urls = attachments.map((attachment) => (typeof attachment?.url === 'string' ? attachment.url : '')).filter(Boolean);
  return {
    images: urls.slice(0, MAX_SLIDER_IMAGES).map((url, index) => ({ url, altText: altLines[index] ?? '' })),
    total: urls.length,
  };
}

/** Spaces calls evenly. At 28 per minute no 60 second window holds more than 30 calls. */
export function createPacer(perMinute: number, now: () => number, sleep: (ms: number) => Promise<void>): () => Promise<void> {
  const intervalMs = Math.ceil(60_000 / perMinute);
  let nextAt = 0;
  return async () => {
    const current = now();
    const wait = Math.max(0, nextAt - current);
    nextAt = Math.max(current, nextAt) + intervalMs;
    if (wait > 0) await sleep(wait);
  };
}

function unwrapMrp(body: unknown): MrpDoc | null {
  if (typeof body !== 'object' || body === null) return null;
  const inner = (body as { mrp?: unknown }).mrp;
  return (typeof inner === 'object' && inner !== null ? inner : body) as MrpDoc;
}

function answerDetail(answer: MrpRouteCheckAnswer): string {
  const text = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body ?? null);
  return `HTTP ${answer.http_status}: ${text.slice(0, 300)}`;
}

interface RunContext {
  options: RunOptions;
  deps: Required<Pick<RunDeps, 'now' | 'sleep' | 'log'>> & RunDeps;
  fetchFn: typeof fetch;
  admin: MarketplaceAdminConfig;
  pace: () => Promise<void>;
  tagNames: Map<string, string>;
}

async function airtableGet(ctx: RunContext, pathAndQuery: string): Promise<Record<string, unknown>> {
  for (let attempt = 1; ; attempt += 1) {
    const response = await ctx.fetchFn(`https://api.airtable.com/v0/${ctx.deps.airtableBaseId}/${pathAndQuery}`, {
      headers: { Authorization: `Bearer ${ctx.deps.airtableApiKey}` },
    });
    // Airtable allows 5 requests per second per base and asks for a 30 second wait after a 429.
    if (response.status === 429 && attempt < 5) {
      await ctx.deps.sleep(30_000);
      continue;
    }
    const text = await response.text();
    if (!response.ok) throw new FatalRunError(`Airtable answered HTTP ${response.status}: ${text.slice(0, 300)}`);
    await ctx.deps.sleep(250);
    return JSON.parse(text) as Record<string, unknown>;
  }
}

function assetFieldIds(withSliderImages: boolean): string[] {
  const ids: string[] = [ASSET.name, ASSET.mrpIdOverride, ASSET.mrpId, ASSET.longDescription, ASSET.categoryNames, ASSET.primaryTag, ASSET.tags];
  return withSliderImages ? [...ids, ASSET.carouselImages, ASSET.carouselAltText] : ids;
}

async function loadTagNames(ctx: RunContext): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  let offset: string | undefined;
  do {
    const params = new URLSearchParams({ pageSize: '100', returnFieldsByFieldId: 'true' });
    params.append('fields[]', TAG_FIELD_IDS.name);
    if (offset) params.set('offset', offset);
    const page = await airtableGet(ctx, `${TABLE_IDS.tags}?${params}`);
    for (const record of (page.records as AirtableRecord[] | undefined) ?? []) names.set(record.id, asString(record.fields[TAG_FIELD_IDS.name]));
    offset = typeof page.offset === 'string' ? page.offset : undefined;
  } while (offset);
  return names;
}

/** Published Template rows. The text fields do not expire, so the whole list is read before the first route call. */
async function listRows(ctx: RunContext, done: Set<string>): Promise<{ rows: AirtableRecord[]; listed: number; skippedByResume: number; listComplete: boolean }> {
  const { limit, recordIds, withSliderImages } = ctx.options;
  const clauses = [`{${CONFIRMED_ASSET_FIELDS.type}} = 'Template🏗️'`, `{${CONFIRMED_ASSET_FIELDS.marketplaceStatus}} = '${MARKETPLACE_STATUS_PUBLISHED}'`];
  if (recordIds.length > 0) clauses.push(`OR(${recordIds.map((id) => `RECORD_ID() = '${id}'`).join(', ')})`);
  const rows: AirtableRecord[] = [];
  let listed = 0;
  let skippedByResume = 0;
  let offset: string | undefined;
  do {
    const params = new URLSearchParams({ pageSize: '100', returnFieldsByFieldId: 'true', filterByFormula: `AND(${clauses.join(', ')})` });
    for (const id of assetFieldIds(withSliderImages)) params.append('fields[]', id);
    if (offset) params.set('offset', offset);
    const page = await airtableGet(ctx, `${TABLE_IDS.assets}?${params}`);
    for (const record of (page.records as AirtableRecord[] | undefined) ?? []) {
      listed += 1;
      if (done.has(record.id)) skippedByResume += 1;
      else rows.push(record);
    }
    offset = typeof page.offset === 'string' ? page.offset : undefined;
  } while (offset && (limit === undefined || rows.length < limit));
  return {
    rows: limit === undefined ? rows : rows.slice(0, limit),
    listed,
    skippedByResume,
    listComplete: offset === undefined && recordIds.length === 0 && (limit === undefined || rows.length <= limit),
  };
}

/** One paced route call. A 429 always waits one window and tries again. A read also tries again after a server or network error; a write does not, because its result is not known. */
async function callRoute(ctx: RunContext, body: Record<string, unknown>, stage: 'read' | 'write'): Promise<MrpRouteCheckAnswer> {
  for (let attempt = 1; ; attempt += 1) {
    await ctx.pace();
    let answer: MrpRouteCheckAnswer;
    try {
      answer = await mrpRouteCheck(ctx.admin, 'PUT', body);
    } catch (error) {
      if (stage === 'read' && attempt < 3) {
        await ctx.deps.sleep(5_000 * attempt);
        continue;
      }
      const note = stage === 'write' ? 'no answer; the write may have been applied' : 'no answer';
      return { http_status: 0, body: `${note}: ${error instanceof Error ? error.message : String(error)}` };
    }
    if (answer.http_status === 401 || answer.http_status === 403) throw new FatalRunError(`The route rejected the admin key (HTTP ${answer.http_status}).`);
    if (answer.http_status === 200 && typeof answer.body === 'string' && answer.body.trimStart().startsWith('<')) {
      throw new FatalRunError('The route returned HTML, not JSON. Check the base URL.');
    }
    if (answer.http_status === 429 && attempt < 5) {
      await ctx.deps.sleep(61_000);
      continue;
    }
    if (answer.http_status >= 500 && stage === 'read' && attempt < 3) {
      await ctx.deps.sleep(5_000 * attempt);
      continue;
    }
    return answer;
  }
}

function failureReason(answer: MrpRouteCheckAnswer): FailureReason {
  if (answer.http_status === 404) return 'mrp_not_found';
  if (answer.http_status === 400) return 'route_rejected';
  if (answer.http_status === 429) return 'rate_limited';
  return 'route_error';
}

async function processRow(ctx: RunContext, record: AirtableRecord, report: RunReport): Promise<RowResult> {
  const desired = desiredFromRecord(record, ctx.tagNames);
  const name = asString(record.fields[ASSET.name]);
  const mrpId = desired.mrpId;
  const fail = (stage: RowFailure['stage'], reason: FailureReason, detail: string): RowResult => {
    report.failures.push({ recordId: record.id, name, mrpId, stage, reason, detail });
    return { recordId: record.id, mrpId, outcome: 'failed' };
  };
  const warn = (code: RowWarning['code'], detail: string) => report.warnings.push({ recordId: record.id, mrpId, code, detail });

  if (!mrpId) return fail('prepare', 'missing_mrp_id', 'The row has no 24 character MRP id (override or rollup).');
  if (desired.unknownCategories.length > 0) return fail('prepare', 'unknown_category', `Not in the MRP sub-category list: ${desired.unknownCategories.join(' | ')}`);
  if (desired.unknownTagIds.length > 0) warn('unknown_tag_link', `No 🏷️Tags record for: ${desired.unknownTagIds.join(', ')}`);

  const read = await callRoute(ctx, { mrpId }, 'read');
  if (read.http_status !== 200) return fail('read', failureReason(read), answerDetail(read));
  const mrp = unwrapMrp(read.body);
  if (!mrp) return fail('read', 'unexpected_answer', answerDetail(read));
  if (mrp.resource?.type !== 'TEMPLATE') return fail('read', 'not_a_template_mrp', `resource.type is ${String(mrp.resource?.type)}`);
  if (!mrp.thumbnailImage?.url) warn('missing_thumbnail', 'The MRP has no thumbnail image. This script does not send one.');

  const diff = diffAgainstMrp(desired, mrp, ctx.options);
  if (diff.fields.length === 0) return { recordId: record.id, mrpId, outcome: 'unchanged' };
  if (ctx.options.mode === 'dry-run') return { recordId: record.id, mrpId, outcome: 'would_update', fields: diff.fields };

  const body: Record<string, unknown> = { mrpId, ...diff.changes };
  if (diff.wantsSliderImages) {
    // Attachment links expire, so read this row again just before the write.
    const params = new URLSearchParams({ returnFieldsByFieldId: 'true' });
    const fresh = (await airtableGet(ctx, `${TABLE_IDS.assets}/${record.id}?${params}`)) as unknown as AirtableRecord;
    const slider = sliderImagesFromRecord(fresh);
    if (slider.total > MAX_SLIDER_IMAGES) warn('slider_images_cut_to_5', `Airtable has ${slider.total} carousel images; the route takes 5.`);
    if (slider.images.length > 0) body.sliderImages = slider.images;
  }
  const sentFields = diff.fields.filter((field) => field !== 'sliderImages' || body.sliderImages !== undefined);
  if (sentFields.length === 0) return { recordId: record.id, mrpId, outcome: 'unchanged' };

  const write = await callRoute(ctx, body, 'write');
  if (write.http_status !== 200) return fail('write', failureReason(write), answerDetail(write));
  const after = unwrapMrp(write.body);
  if (!after) return fail('verify', 'unexpected_answer', `The write was sent. ${answerDetail(write)}`);
  const mismatched = verifyWrite(body, after);
  if (mismatched.length > 0) return fail('verify', 'verify_mismatch', `The write was sent, but the answer differs for: ${mismatched.join(', ')}`);
  return { recordId: record.id, mrpId, outcome: 'updated', fields: sentFields };
}

function addToSummary(report: RunReport, result: RowResult): void {
  const summary = report.summary;
  summary.processed += 1;
  if (result.outcome === 'unchanged') summary.unchanged += 1;
  if (result.outcome === 'would_update') summary.wouldUpdate += 1;
  if (result.outcome === 'updated') summary.updated += 1;
  if (result.outcome === 'failed') summary.failed += 1;
  for (const field of result.fields ?? []) summary.fieldCounts[field] += 1;
}

function countBy<T extends string>(values: T[]): Partial<Record<T, number>> {
  const counts: Partial<Record<T, number>> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

async function writeReport(reportPath: string, report: RunReport): Promise<void> {
  report.summary.failuresByReason = countBy(report.failures.map((failure) => failure.reason));
  report.summary.warningsByCode = countBy(report.warnings.map((warning) => warning.code));
  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(`${reportPath}.tmp`, `${JSON.stringify(report, null, 2)}\n`);
  await rename(`${reportPath}.tmp`, reportPath);
}

/** Record ids that an earlier report shows as done (unchanged or updated). Rows that failed or were only planned run again. */
async function loadDoneRecordIds(resumePath: string | undefined): Promise<Set<string>> {
  if (!resumePath) return new Set();
  const previous = JSON.parse(await readFile(resumePath, 'utf8')) as Partial<RunReport>;
  return new Set((previous.rows ?? []).filter((row) => DONE_OUTCOMES.has(row.outcome)).map((row) => row.recordId));
}

export async function run(options: RunOptions, deps: RunDeps): Promise<RunReport> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const log = deps.log ?? ((line: string) => console.log(line));
  const baseFetch = deps.fetchFn ?? fetch;
  const fetchFn: typeof fetch = (input, init) => baseFetch(input, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const ctx: RunContext = {
    options,
    deps: { ...deps, now, sleep, log },
    fetchFn,
    admin: { apiKey: deps.adminApiKey, baseUrl: options.baseUrl, fetchFn },
    pace: createPacer(options.routeRpm, now, sleep),
    tagNames: new Map(),
  };
  const report: RunReport = {
    issue: 'SCA-180',
    mode: options.mode,
    startedAt: new Date(now()).toISOString(),
    finishedAt: null,
    complete: false,
    fatal: null,
    options: {
      limit: options.limit ?? null,
      withSliderImages: options.withSliderImages,
      routeRpm: options.routeRpm,
      baseUrl: options.baseUrl ?? 'https://webflow.com',
      resumedFrom: options.resumePath ?? null,
      recordIds: options.recordIds,
    },
    summary: {
      listed: 0,
      listComplete: false,
      skippedByResume: 0,
      processed: 0,
      unchanged: 0,
      wouldUpdate: 0,
      updated: 0,
      failed: 0,
      fieldCounts: { longDescription: 0, subCategories: 0, tags: 0, sliderImages: 0 },
      failuresByReason: {},
      warningsByCode: {},
    },
    failures: [],
    warnings: [],
    rows: [],
  };

  try {
    const done = await loadDoneRecordIds(options.resumePath);
    ctx.tagNames = await loadTagNames(ctx);
    const list = await listRows(ctx, done);
    report.summary.listed = list.listed;
    report.summary.listComplete = list.listComplete;
    report.summary.skippedByResume = list.skippedByResume;
    const perRow = options.mode === 'wet-run' ? '1 to 2 requests' : '1 request';
    log(`${options.mode}: ${list.rows.length} rows to process (${list.listed} listed, ${list.skippedByResume} done in the resume report).`);
    log(`Route pace: ${options.routeRpm} requests per minute, ${perRow} per row. Minimum time: about ${Math.ceil(list.rows.length / options.routeRpm)} minutes.`);

    let stopped = false;
    for (const [index, record] of list.rows.entries()) {
      if (deps.shouldStop?.()) {
        stopped = true;
        break;
      }
      const result = await processRow(ctx, record, report);
      report.rows.push(result);
      addToSummary(report, result);
      if (result.outcome === 'failed') {
        const failure = report.failures[report.failures.length - 1];
        log(`  failed ${record.id} (${failure.stage}): ${failure.reason}`);
      }
      if ((index + 1) % 20 === 0) {
        const s = report.summary;
        log(`  ${index + 1}/${list.rows.length}: unchanged ${s.unchanged}, ${options.mode === 'wet-run' ? `updated ${s.updated}` : `would update ${s.wouldUpdate}`}, failed ${s.failed}`);
        await writeReport(options.reportPath, report);
      }
    }
    report.complete = !stopped;
  } catch (error) {
    report.fatal = error instanceof Error ? error.message : String(error);
  }
  report.finishedAt = new Date(now()).toISOString();
  await writeReport(options.reportPath, report);
  return report;
}

const USAGE = `Usage: node --import tsx scripts/populate-template-mrp-metadata.ts [options]

  --mode dry-run|wet-run   dry-run (default) reads and reports. wet-run sends the PUT for each row that differs.
  --limit <n>              Process at most n rows.
  --record-id <rec…>       Process only this 👛Assets record. Repeat for more records.
  --report <path>          JSON report. Default: sca-180-<mode>-<time>.json in the current folder.
  --resume <report.json>   Skip the rows that an earlier report shows as unchanged or updated.
  --route-rpm <n>          Route requests per minute, 1 to 30. Default 28 (the route limit is 30 per IP).
  --with-slider-images     Also send carousel images to MRPs that have none. Airtable links expire: see the file header.
  --base-url <url>         Route origin. Default https://webflow.com.

Environment: AIRTABLE_API_KEY, MARKETPLACE_ADMIN_API_KEY. Optional: AIRTABLE_BASE_ID.`;

function envOrThrow(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function positiveInteger(flag: string, value: string | undefined, max?: number): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || (max !== undefined && parsed > max)) {
    throw new Error(`${flag} must be a whole number from 1${max === undefined ? '' : ` to ${max}`}.`);
  }
  return parsed;
}

export function parseCliOptions(argv: string[], nowMs: number): RunOptions | null {
  const { values } = parseArgs({
    args: argv,
    options: {
      mode: { type: 'string', default: 'dry-run' },
      limit: { type: 'string' },
      'record-id': { type: 'string', multiple: true },
      report: { type: 'string' },
      resume: { type: 'string' },
      'route-rpm': { type: 'string' },
      'with-slider-images': { type: 'boolean', default: false },
      'base-url': { type: 'string' },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) return null;
  if (values.mode !== 'dry-run' && values.mode !== 'wet-run') throw new Error('--mode must be dry-run or wet-run.');
  const recordIds = values['record-id'] ?? [];
  const badId = recordIds.find((id) => !RECORD_ID_PATTERN.test(id));
  if (badId) throw new Error(`--record-id is not an Airtable record id: ${badId}`);
  const stamp = new Date(nowMs).toISOString().replace(/[-:]/g, '').slice(0, 15);
  return {
    mode: values.mode,
    limit: positiveInteger('--limit', values.limit),
    reportPath: path.resolve(values.report ?? `sca-180-${values.mode}-${stamp}.json`),
    resumePath: values.resume ? path.resolve(values.resume) : undefined,
    recordIds,
    routeRpm: positiveInteger('--route-rpm', values['route-rpm'], 30) ?? 28,
    withSliderImages: values['with-slider-images'],
    baseUrl: values['base-url'],
  };
}

async function main(): Promise<void> {
  const options = parseCliOptions(process.argv.slice(2), Date.now());
  if (!options) {
    console.log(USAGE);
    return;
  }
  let interrupted = false;
  process.once('SIGINT', () => {
    interrupted = true;
    console.log('Interrupt: the run stops after the current row and writes the report.');
  });
  const report = await run(options, {
    airtableApiKey: envOrThrow('AIRTABLE_API_KEY'),
    airtableBaseId: process.env.AIRTABLE_BASE_ID?.trim() || DEFAULT_AIRTABLE_BASE_ID,
    adminApiKey: envOrThrow('MARKETPLACE_ADMIN_API_KEY'),
    shouldStop: () => interrupted,
  });
  const s = report.summary;
  console.log(
    `${report.mode} ${report.complete ? 'complete' : 'NOT complete'}: processed ${s.processed}, unchanged ${s.unchanged}, ` +
      `${report.mode === 'wet-run' ? `updated ${s.updated}` : `would update ${s.wouldUpdate}`}, failed ${s.failed}.`,
  );
  if (report.fatal) console.error(`Stopped: ${report.fatal}`);
  console.log(`Report: ${options.reportPath}`);
  if (!report.complete) process.exitCode = report.fatal ? 1 : 130;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(USAGE);
    process.exitCode = 2;
  });
}
