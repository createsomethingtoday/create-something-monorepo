// SCA-180 script (scripts/populate-template-mrp-metadata.ts) against a fake Airtable and a fake MRP route. No network.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  canonicalSubCategories,
  createPacer,
  diffAgainstMrp,
  parseCliOptions,
  run,
  sliderImagesFromRecord,
  TEMPLATE_SUBCATEGORIES,
  unescapeRichText,
  verifyWrite,
  type RunOptions,
} from '../scripts/populate-template-mrp-metadata.js';

const F = {
  name: 'fldUzJBor3Gnkykjc',
  override: 'fldNI0oPuODQcIZlo',
  mrpId: 'fldFeWROxzwzCo84b',
  longDesc: 'fldiDg3clkRAaPWU9',
  categories: 'fldBv3YTf6Bd5HDXN',
  primaryTag: 'fldOERCPutLT9ihWX',
  tags: 'fldhuNwvBBrydEN7k',
  carousel: 'fldneaPyoRXBAVtS1',
  carouselAlt: 'fldJ2HQ8HgScYomuE',
  tagName: 'fldOuS71K3MWxZ3U2',
};
const id = (n: number) => n.toString(16).padStart(24, '0');
const rec = (n: number) => `rec${String(n).padStart(14, '0')}`;

type Mrp = Record<string, any>;
type RouteCall = { headers: Record<string, string>; body: Record<string, any> };

function world() {
  const assets: Array<{ id: string; fields: Record<string, unknown> }> = [
    // 1: needs all three fields
    { id: rec(1), fields: { [F.name]: 'Needs update', [F.override]: id(1), [F.mrpId]: id(1), [F.longDesc]: '<p><a target="\\_blank">Hi</a></p>\n', [F.categories]: ['AI', 'Music Events & Festivals'], [F.primaryTag]: ['recTagRetail0000a'], [F.tags]: ['recTagTech000000a', 'recTagRetail0000a'] } },
    // 2: already equal
    { id: rec(2), fields: { [F.name]: 'Same', [F.mrpId]: id(2), [F.longDesc]: '<p>Same</p>', [F.categories]: ['Dentist'], [F.primaryTag]: ['recTagRetail0000a'] } },
    // 3: no MRP on the server
    { id: rec(3), fields: { [F.name]: 'No MRP', [F.mrpId]: id(3), [F.longDesc]: '<p>x</p>' } },
    // 4: category not in the list
    { id: rec(4), fields: { [F.name]: 'Bad category', [F.mrpId]: id(4), [F.categories]: ['Underwater Basket Weaving'] } },
    // 5: no MRP id in Airtable
    { id: rec(5), fields: { [F.name]: 'No id', [F.longDesc]: '<p>x</p>' } },
    // 6: id points to an app
    { id: rec(6), fields: { [F.name]: 'Is an app', [F.mrpId]: id(6), [F.longDesc]: '<p>x</p>' } },
    // 7: empty in Airtable, MRP has values: nothing to send, nothing erased
    { id: rec(7), fields: { [F.name]: 'Empty in Airtable', [F.mrpId]: id(7) } },
  ];
  const mrps = new Map<string, Mrp>([
    [id(1), { _id: id(1), resource: { type: 'TEMPLATE' }, subCategories: [], tags: ['Retail'], sliderImages: [], thumbnailImage: { url: 'https://cdn/x.png' }, templateMetadata: { longDescription: null } }],
    [id(2), { _id: id(2), resource: { type: 'TEMPLATE' }, subCategories: ['Dentist'], tags: ['Retail'], sliderImages: [], thumbnailImage: null, templateMetadata: { longDescription: '<p>Same</p>' } }],
    [id(6), { _id: id(6), resource: { type: 'INTEGRATION' } }],
    [id(7), { _id: id(7), resource: { type: 'TEMPLATE' }, subCategories: ['AI'], tags: ['Old'], thumbnailImage: { url: 'u' }, templateMetadata: { longDescription: '<p>keep</p>' } }],
  ]);
  const routeCalls: RouteCall[] = [];
  const airtableUrls: string[] = [];
  const sleeps: number[] = [];
  let clock = 1_800_000_000_000;
  let routeOverride: ((call: RouteCall, index: number) => { status: number; body: unknown } | undefined) | undefined;

  const fetchFn = (async (input: any, init: any = {}) => {
    const url = new URL(String(input));
    const json = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
    if (url.hostname === 'api.airtable.com') {
      airtableUrls.push(url.pathname + url.search);
      assert.equal(init.headers.Authorization, 'Bearer AT_KEY');
      const parts = url.pathname.split('/');
      const table = parts[3];
      if (table === 'tblb4969G7O75gVWV') {
        return json(200, { records: [{ id: 'recTagRetail0000a', fields: { [F.tagName]: 'Retail' } }, { id: 'recTagTech000000a', fields: { [F.tagName]: 'Technology' } }] });
      }
      if (parts[4]) return json(200, assets.find((a) => a.id === parts[4]));
      const formula = url.searchParams.get('filterByFormula') ?? '';
      assert.match(formula, /Template🏗️/);
      assert.match(formula, /3️⃣Published🚀/);
      const wanted = [...formula.matchAll(/RECORD_ID\(\) = '(rec\w+)'/g)].map((m) => m[1]);
      const pool = wanted.length ? assets.filter((a) => wanted.includes(a.id)) : assets;
      const start = Number(url.searchParams.get('offset') ?? 0);
      const page = pool.slice(start, start + 4); // small pages to exercise the offset loop
      return json(200, { records: page, ...(start + 4 < pool.length ? { offset: String(start + 4) } : {}) });
    }
    assert.equal(url.href, 'https://webflow.com/admin/api/mrp/airtable');
    assert.equal(init.method, 'PUT');
    const call: RouteCall = { headers: init.headers, body: JSON.parse(init.body) };
    routeCalls.push(call);
    const forced = routeOverride?.(call, routeCalls.length - 1);
    if (forced) return json(forced.status, forced.body);
    const doc = mrps.get(call.body.mrpId);
    if (!doc) return json(404, { msg: `MRP not found for id: ${call.body.mrpId}` });
    const { mrpId: _ignored, ...rest } = call.body;
    if (rest.templateMetadata) doc.templateMetadata = { ...doc.templateMetadata, ...rest.templateMetadata };
    for (const key of ['subCategories', 'tags', 'sliderImages']) if (rest[key]) doc[key] = rest[key];
    return json(200, doc);
  }) as typeof fetch;

  return {
    assets,
    mrps,
    routeCalls,
    airtableUrls,
    sleeps,
    setRoute(fn: typeof routeOverride) {
      routeOverride = fn;
    },
    deps: {
      airtableApiKey: 'AT_KEY',
      airtableBaseId: 'appTEST',
      adminApiKey: 'ADMIN_KEY',
      fetchFn,
      now: () => clock,
      sleep: async (ms: number) => {
        sleeps.push(ms);
        clock += ms;
      },
      log: () => undefined,
    },
  };
}

const reportDirs: string[] = [];
test.after(() => Promise.all(reportDirs.map((dir) => rm(dir, { recursive: true, force: true }))));

async function options(mode: RunOptions['mode'], extra: Partial<RunOptions> = {}): Promise<RunOptions> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sca180-'));
  reportDirs.push(dir);
  return { mode, reportPath: path.join(dir, 'nested', 'report.json'), recordIds: [], routeRpm: 28, withSliderImages: false, ...extra };
}

const writes = (calls: RouteCall[]) => calls.filter((c) => Object.keys(c.body).length > 1);

test('pure helpers', () => {
  assert.equal(TEMPLATE_SUBCATEGORIES.length, 110);
  assert.equal(unescapeRichText('<a target="\\_blank">a\\*b</a>\n'), '<a target="_blank">a*b</a>');
  assert.equal(unescapeRichText(undefined), '');
  assert.deepEqual(canonicalSubCategories(['ai', ' Music Events & Festivals', 'Nope', 'AI']), { known: ['AI', 'Music Events & Festivals '], unknown: ['Nope'] });

  const desired = { mrpId: id(1), longDescription: '<p>x</p>', subCategories: ['AI', 'Dentist'], unknownCategories: [], tags: ['A', 'B'], unknownTagIds: [], carouselCount: 2 };
  const same = { templateMetadata: { longDescription: '<p>x</p>' }, subCategories: ['Dentist', 'AI'], tags: ['A', 'B'], sliderImages: [] };
  assert.deepEqual(diffAgainstMrp(desired, same, { withSliderImages: false }), { changes: {}, fields: [], wantsSliderImages: false });
  assert.deepEqual(diffAgainstMrp(desired, same, { withSliderImages: true }).fields, ['sliderImages']);
  assert.deepEqual(diffAgainstMrp(desired, { ...same, sliderImages: [{ url: 'u' }] }, { withSliderImages: true }).fields, []);
  assert.deepEqual(diffAgainstMrp(desired, { ...same, tags: ['B', 'A'] }, { withSliderImages: false }).changes, { tags: ['A', 'B'] });
  const empty = { ...desired, longDescription: '', subCategories: [], tags: [], carouselCount: 0 };
  assert.deepEqual(diffAgainstMrp(empty, same, { withSliderImages: true }).fields, []);

  assert.deepEqual(verifyWrite({ tags: ['A'], templateMetadata: { longDescription: 'x' } }, { tags: ['A'], templateMetadata: { longDescription: 'y' } }), ['longDescription']);
  assert.deepEqual(verifyWrite({ subCategories: ['AI'] }, { subCategories: ['AI'] }), []);

  const slider = sliderImagesFromRecord({ id: 'r', fields: { [F.carousel]: [1, 2, 3, 4, 5, 6].map((n) => ({ url: `https://a/${n}` })), [F.carouselAlt]: '1. Home\nAsset #2: About\n\nThird' } });
  assert.equal(slider.total, 6);
  assert.deepEqual(slider.images.map((i) => i.altText), ['Home', 'About', 'Third', '', '']);
});

test('pacer keeps every 60 second window at or under the route limit', async () => {
  let clock = 0;
  const stamps: number[] = [];
  const pace = createPacer(28, () => clock, async (ms) => void (clock += ms));
  for (let i = 0; i < 200; i += 1) {
    await pace();
    stamps.push(clock);
  }
  for (const start of stamps) assert.ok(stamps.filter((t) => t >= start && t < start + 60_000).length <= 30);
});

test('dry-run reads only, and reports each failure by record id', async () => {
  const w = world();
  const opts = await options('dry-run');
  const report = await run(opts, w.deps);
  assert.equal(report.fatal, null);
  assert.equal(report.complete, true);
  assert.equal(writes(w.routeCalls).length, 0, 'a dry run sends no write');
  assert.ok(w.routeCalls.every((c) => c.headers['X-Requested-With'] === 'XMLHttpRequest' && c.headers.Authorization === 'Bearer ADMIN_KEY'));
  assert.deepEqual({ ...report.summary, failuresByReason: undefined, warningsByCode: undefined }, {
    listed: 7, listComplete: true, skippedByResume: 0, processed: 7, unchanged: 2, wouldUpdate: 1, updated: 0, failed: 4,
    fieldCounts: { longDescription: 1, subCategories: 1, tags: 1, sliderImages: 0 }, failuresByReason: undefined, warningsByCode: undefined,
  });
  assert.deepEqual(report.summary.failuresByReason, { mrp_not_found: 1, unknown_category: 1, missing_mrp_id: 1, not_a_template_mrp: 1 });
  assert.deepEqual(report.failures.map((f) => [f.recordId, f.stage, f.reason]), [
    [rec(3), 'read', 'mrp_not_found'], [rec(4), 'prepare', 'unknown_category'], [rec(5), 'prepare', 'missing_mrp_id'], [rec(6), 'read', 'not_a_template_mrp'],
  ]);
  assert.deepEqual(report.warnings.map((x) => [x.recordId, x.code]), [[rec(2), 'missing_thumbnail']]);
  assert.equal(w.routeCalls.length, 5, 'rows 4 and 5 fail before a route call');
  assert.deepEqual(JSON.parse(await readFile(opts.reportPath, 'utf8')).summary, report.summary);
  assert.ok(!JSON.stringify(report).includes('ADMIN_KEY') && !JSON.stringify(report).includes('AT_KEY'));
  assert.ok(!w.airtableUrls.some((u) => u.includes(F.carousel)), 'attachments are not requested without the flag');
});

test('wet-run writes only the differing fields, and a second run writes nothing', async () => {
  const w = world();
  const first = await run(await options('wet-run'), w.deps);
  assert.equal(first.summary.updated, 1);
  assert.deepEqual(writes(w.routeCalls).map((c) => c.body), [{
    mrpId: id(1),
    templateMetadata: { longDescription: '<p><a target="_blank">Hi</a></p>' },
    subCategories: ['AI', 'Music Events & Festivals '],
    tags: ['Retail', 'Technology'],
  }]);
  assert.deepEqual(w.mrps.get(id(7)), { _id: id(7), resource: { type: 'TEMPLATE' }, subCategories: ['AI'], tags: ['Old'], thumbnailImage: { url: 'u' }, templateMetadata: { longDescription: '<p>keep</p>' } });

  const before = w.routeCalls.length;
  const second = await run(await options('wet-run'), w.deps);
  assert.equal(writes(w.routeCalls.slice(before)).length, 0, 'idempotent');
  assert.equal(second.summary.updated, 0);
  assert.equal(second.summary.unchanged, 3);
  assert.equal(second.summary.failed, 4);
});

test('429 waits one window and retries; a key refusal stops the run', async () => {
  const w = world();
  w.setRoute((_call, index) => (index === 0 ? { status: 429, body: 'Too many requests.' } : undefined));
  const report = await run(await options('dry-run', { recordIds: [rec(1)] }), w.deps);
  assert.equal(report.summary.wouldUpdate, 1);
  assert.ok(w.sleeps.includes(61_000));
  assert.equal(report.summary.listComplete, false);

  const refused = world();
  refused.setRoute(() => ({ status: 401, body: { msg: 'nope' } }));
  const stopped = await run(await options('wet-run'), refused.deps);
  assert.equal(stopped.complete, false);
  assert.match(stopped.fatal ?? '', /rejected the admin key/);
  assert.equal(refused.routeCalls.length, 1);
});

test('a write the route rejects or changes is a listed failure', async () => {
  const w = world();
  w.setRoute((call) => (Object.keys(call.body).length > 1 ? { status: 400, body: { msg: 'Validation failed' } } : undefined));
  const rejected = await run(await options('wet-run', { recordIds: [rec(1)] }), w.deps);
  assert.deepEqual(rejected.failures.map((f) => [f.stage, f.reason]), [['write', 'route_rejected']]);

  const w2 = world();
  w2.setRoute((call) => (Object.keys(call.body).length > 1 ? { status: 200, body: { ...w2.mrps.get(id(1)), tags: ['Retail'] } } : undefined));
  const drift = await run(await options('wet-run', { recordIds: [rec(1)] }), w2.deps);
  assert.deepEqual(drift.failures.map((f) => [f.stage, f.reason]), [['verify', 'verify_mismatch']]);
  assert.match(drift.failures[0].detail, /longDescription, subCategories, tags/);
});

test('limit, resume and slider images', async () => {
  const w = world();
  const limited = await run(await options('dry-run', { limit: 2 }), w.deps);
  assert.equal(limited.summary.processed, 2);
  assert.equal(limited.summary.listComplete, false);

  const w2 = world();
  const prior = await options('wet-run');
  await run(prior, w2.deps);
  const before = w2.routeCalls.length;
  const resumed = await run(await options('wet-run', { resumePath: prior.reportPath }), w2.deps);
  assert.equal(resumed.summary.skippedByResume, 3, 'updated and unchanged rows are skipped');
  assert.equal(resumed.summary.processed, 4);
  assert.equal(w2.routeCalls.length - before, 2, 'only the two rows that failed at the read stage call the route again');

  const w3 = world();
  w3.assets[1].fields[F.carousel] = [1, 2, 3, 4, 5, 6].map((n) => ({ url: `https://v5.airtableusercontent.com/${n}` }));
  w3.assets[1].fields[F.carouselAlt] = 'One\nTwo';
  const slider = await run(await options('wet-run', { withSliderImages: true, recordIds: [rec(2)] }), w3.deps);
  assert.deepEqual(slider.rows, [{ recordId: rec(2), mrpId: id(2), outcome: 'updated', fields: ['sliderImages'] }]);
  const sent = writes(w3.routeCalls)[0].body;
  assert.deepEqual(Object.keys(sent), ['mrpId', 'sliderImages']);
  assert.equal(sent.sliderImages.length, 5);
  assert.deepEqual(sent.sliderImages[1], { url: 'https://v5.airtableusercontent.com/2', altText: 'Two' });
  assert.deepEqual(slider.warnings.map((x) => x.code), ['missing_thumbnail', 'slider_images_cut_to_5']);
  const again = await run(await options('wet-run', { withSliderImages: true, recordIds: [rec(2)] }), w3.deps);
  assert.equal(again.summary.unchanged, 1, 'an MRP that has slider images is left as it is');
});

test('command line options', () => {
  const defaults = parseCliOptions([], Date.UTC(2026, 11, 15, 10, 30, 0));
  assert.equal(defaults?.mode, 'dry-run');
  assert.equal(defaults?.routeRpm, 28);
  assert.equal(defaults?.withSliderImages, false);
  assert.match(defaults?.reportPath ?? '', /sca-180-dry-run-20261215T103000\.json$/);
  assert.equal(parseCliOptions(['--help'], 0), null);
  assert.equal(parseCliOptions(['--mode', 'wet-run', '--limit', '20'], 0)?.limit, 20);
  assert.throws(() => parseCliOptions(['--mode', 'live'], 0), /dry-run or wet-run/);
  assert.throws(() => parseCliOptions(['--route-rpm', '31'], 0), /1 to 30/);
  assert.throws(() => parseCliOptions(['--limit', '0'], 0), /whole number/);
  assert.throws(() => parseCliOptions(['--record-id', "rec'); DROP"], 0), /not an Airtable record id/);
});
