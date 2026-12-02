import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

import {
  ADMIN_LISTING_FIELDS,
  ROUTE_YOUTUBE_PATTERN,
  type AdminListingAction,
  type AdminListingField,
  type AdminListingValues,
  buildAdminListingBundle,
  buildAdminListingScript,
  deriveAdminListingValues,
  parseAltTextLines,
  parseFeatureLines,
  parseSupportContact,
  toListingHtml,
} from './admin-listing.js';
import type { AirtableClient } from './airtable.js';
import { createMemoryAuditStore } from './audit.js';
import { registerTools } from './tools.js';

const MRP_ID = '0123456789abcdef01234567';
const APP_ID = 'fedcba9876543210fedcba98';
const SLUG = 'example-app';
const EDIT_PATH = `/apps/detail/${SLUG}/edit`;

type Listing = Record<string, any>;

/** The listing as the Admin read route returns it. */
function liveListing(overrides: Listing = {}): Listing {
  return {
    _id: MRP_ID,
    name: 'Example App',
    slug: SLUG,
    status: 'APPROVED',
    visibility: 'PUBLIC',
    description: '<p>Old description</p>',
    features: ['Old feature one', 'Old feature two'],
    thumbnailImage: { url: 'https://cdn.example.com/icon.png', altText: 'Old icon alt' },
    sliderImages: [
      { url: 'https://cdn.example.com/one.png', altText: 'Old one' },
      { url: 'https://cdn.example.com/two.png', altText: 'Old two' },
      { url: 'https://cdn.example.com/three.png', altText: 'Old three' },
    ],
    privacyPolicyUrl: 'https://example.com/privacy',
    termsOfServiceUrl: 'https://example.com/terms',
    integrationMetadata: {
      websiteUrl: 'https://example.com',
      installUrl: 'https://example.com/install',
      shortDescription: 'Old short description',
      categories: ['Analytics', 'Forms'],
      customOrder: 7,
      tags: ['featured'],
      promoVideoUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
      appIntents: { image: ['manage'] },
    },
    support: { email: 'help@example.com', url: 'https://example.com/help' },
    updatedOn: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

/**
 * The Admin update route, as read in webflow/webflow on 2026-12-01. It refuses a body that breaks
 * the request schema. It sets both legal URLs from every body, and it replaces
 * integrationMetadata and support as whole objects.
 */
function applyAdminPatch(listing: Listing, body: Listing): { status: number; listing: Listing } {
  const meta = body.integrationMetadata;
  const invalid =
    (body.description !== undefined && (body.description.length < 1 || body.description.length > 10000)) ||
    (body.features !== undefined && body.features.length > 5) ||
    (body.sliderImages !== undefined && body.sliderImages.length > 5) ||
    (meta !== undefined &&
      ((meta.shortDescription !== undefined && (meta.shortDescription.length < 1 || meta.shortDescription.length > 100)) ||
        (meta.websiteUrl !== undefined && !/^https?:\/\//.test(meta.websiteUrl)) ||
        (meta.installUrl !== undefined && !/^https?:\/\//.test(meta.installUrl)) ||
        (Boolean(meta.promoVideoUrl) && !ROUTE_YOUTUBE_PATTERN.test(meta.promoVideoUrl))));
  if (invalid) return { status: 400, listing };

  const next: Listing = { ...listing };
  if (body.description) next.description = body.description.trim();
  if (body.features) next.features = body.features;
  if (body.thumbnailImage) next.thumbnailImage = body.thumbnailImage;
  if (body.sliderImages) next.sliderImages = body.sliderImages;
  next.privacyPolicyUrl = body.privacyPolicyUrl ?? '';
  next.termsOfServiceUrl = body.termsOfServiceUrl ?? '';
  if (meta) {
    next.integrationMetadata = {
      websiteUrl: meta.websiteUrl ?? '',
      installUrl: meta.installUrl ?? '',
      shortDescription: meta.shortDescription ?? '',
      categories: meta.categories ?? [],
      customOrder: meta.customOrder,
      tags: meta.tags || [],
      promoVideoUrl: meta.promoVideoUrl || '',
      appIntents: meta.appIntents || {},
    };
  }
  if (body.support) next.support = { email: body.support.email ?? '', url: body.support.url ?? '' };
  return { status: 200, listing: next };
}

class FakeElement {
  _value = '';
  events: string[] = [];
  constructor(
    public name: string,
    public tagName: string,
    value = '',
  ) {
    this._value = value;
  }
  /** The script reads an input as a page script does. It writes through the prototype setter. */
  get value() {
    return this._value;
  }
  dispatchEvent(event: { type: string }) {
    this.events.push(event.type);
    return true;
  }
}

interface RunOptions {
  origin?: string;
  pathname?: string;
  listing?: Listing | null;
  csrfToken?: string | null;
  /** Answers to confirm(), in order. A missing answer is "OK". */
  confirms?: boolean[];
  /** Names of the inputs in the Admin edit form. */
  formInputs?: string[];
  /** Values that form inputs hold at the start. An input with no entry holds "form value". */
  formValues?: Record<string, string>;
  addFeatureButton?: boolean;
  patchStatus?: number;
  /** A change that another person saves after the script's first read. */
  editAfterFirstRead?: Listing;
}

/** Runs a generated script against a stub browser and a stub Admin route. */
async function runScript(script: string, options: RunOptions = {}) {
  let listing = options.listing === undefined ? liveListing() : options.listing;
  const requests: Array<{ method: string; url: string; headers: Record<string, string>; body?: Listing }> = [];
  const out = { log: [] as string[], warn: [] as string[], error: [] as string[], tables: [] as Array<Array<Record<string, string>>> };
  const confirms: string[] = [];
  const answers = [...(options.confirms ?? [])];
  const elements = new Map<string, FakeElement>();
  for (const name of options.formInputs ?? []) {
    elements.set(name, new FakeElement(name, name === 'description' ? 'TEXTAREA' : 'INPUT', options.formValues?.[name] ?? 'form value'));
  }

  const valueAccessor = {
    get(this: FakeElement) {
      return this._value;
    },
    set(this: FakeElement, value: string) {
      this._value = value;
    },
  };
  class HTMLInputElement {}
  class HTMLTextAreaElement {}
  Object.defineProperty(HTMLInputElement.prototype, 'value', valueAccessor);
  Object.defineProperty(HTMLTextAreaElement.prototype, 'value', valueAccessor);

  const addFeature = {
    textContent: ' Add feature ',
    click() {
      const index = [...elements.keys()].filter((name) => name.startsWith('features.')).length;
      elements.set(`features.${index}`, new FakeElement(`features.${index}`, 'INPUT'));
    },
  };
  const line = (args: unknown[]) => args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' ');

  const context = vm.createContext({
    location: { origin: options.origin ?? 'https://webflow.com', pathname: options.pathname ?? EDIT_PATH },
    console: {
      log: (...args: unknown[]) => out.log.push(line(args)),
      warn: (...args: unknown[]) => out.warn.push(line(args)),
      error: (...args: unknown[]) => out.error.push(line(args)),
      table: (rows: Array<Record<string, string>>) => out.tables.push(JSON.parse(JSON.stringify(rows))),
    },
    confirm: (message: string) => {
      confirms.push(message);
      return answers.length ? answers.shift() : true;
    },
    setTimeout,
    Event: class {
      constructor(public type: string) {}
    },
    window: { HTMLInputElement, HTMLTextAreaElement },
    document: {
      getElementById: (id: string) =>
        id === '__NEXT_DATA__' && options.csrfToken !== null
          ? { textContent: JSON.stringify({ props: { pageProps: { sessionContext: { csrfToken: options.csrfToken ?? 'csrf-token' } } } }) }
          : null,
      querySelector: (selector: string) => elements.get(/^\[name="(.+)"\]$/.exec(selector)?.[1] ?? '') ?? null,
      querySelectorAll: (selector: string) => {
        if (selector === 'button') return options.addFeatureButton === false ? [] : [addFeature];
        const prefix = /^\[name\^="(.+)"\]$/.exec(selector)?.[1];
        return prefix ? [...elements.values()].filter((element) => element.name.startsWith(prefix)) : [];
      },
    },
    fetch: async (url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
      const method = init.method ?? 'GET';
      const body = init.body ? (JSON.parse(init.body) as Listing) : undefined;
      requests.push({ method, url, headers: init.headers ?? {}, body });
      const respond = (status: number, payload: unknown) => ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => payload,
        text: async () => JSON.stringify(payload),
      });
      if (listing === null) return respond(404, {});
      if (method === 'GET' && options.editAfterFirstRead && requests.filter((request) => request.method === 'GET').length === 2) {
        listing = { ...listing, ...options.editAfterFirstRead };
      }
      if (method === 'PATCH') {
        if (options.patchStatus) return respond(options.patchStatus, { msg: 'refused' });
        const result = applyAdminPatch(listing, body ?? {});
        listing = result.listing;
        return respond(result.status, result.status === 200 ? { id: MRP_ID, slug: SLUG } : { msg: 'ValidationError' });
      }
      return respond(200, listing);
    },
  });

  await vm.runInContext(script, context);
  return {
    ...out,
    confirms,
    requests,
    patches: requests.filter((request) => request.method === 'PATCH'),
    listing,
    elements,
    all: [...out.log, ...out.warn, ...out.error].join('\n'),
  };
}

function scriptFor(action: AdminListingAction, values: AdminListingValues, fields?: AdminListingField[]) {
  return buildAdminListingScript(action, {
    slug: SLUG,
    mrpId: MRP_ID,
    fields: fields ?? (Object.keys(values) as AdminListingField[]),
    values,
  });
}

describe('Airtable values', () => {
  it('turns editor HTML into the plain HTML that a listing stores', () => {
    const quill =
      '<p>Fast\\_forms for teams.</p><p><br></p><ol><li data-list="bullet"><span class="ql-ui" contenteditable="false"></span>One</li><li data-list="bullet"><span class="ql-ui" contenteditable="false"></span>Two</li></ol><ol><li data-list="ordered"><span class="ql-ui" contenteditable="false"></span>First</li></ol><p class="ql-align-center">End</p>';

    expect(toListingHtml(quill)).toBe('<p>Fast_forms for teams.</p><ul><li>One</li><li>Two</li></ul><ol><li>First</li></ol><p>End</p>');
  });

  it('reads one feature and one alt text for each line', () => {
    expect(parseFeatureLines('- Sync forms\n2. Export data\n\n• Team\\_roles\n')).toEqual(['Sync forms', 'Export data', 'Team_roles']);
    expect(parseAltTextLines('Asset 1: Dashboard view\n2) Settings panel\nPlain line')).toEqual(['Dashboard view', 'Settings panel', 'Plain line']);
  });

  it('splits a support value into an email and a URL', () => {
    expect(parseSupportContact('help@example.com')).toEqual({ email: 'help@example.com' });
    expect(parseSupportContact('https://example.com/help')).toEqual({ url: 'https://example.com/help' });
    expect(parseSupportContact('help@example.com, https://example.com/help')).toEqual({
      email: 'help@example.com',
      url: 'https://example.com/help',
    });
    expect(parseSupportContact('call us')).toEqual({});
  });

  it('lists the fields with no value and the values that the Admin route refuses', () => {
    const derived = deriveAdminListingValues({
      descriptionLongHtml: '<p>New</p>',
      descriptionShort: 'x'.repeat(101),
      featuresText: '1\n2\n3\n4\n5\n6',
      supportEmailOrUrl: 'call us',
      websiteUrl: 'www.example.com',
      privacyPolicyUrl: 'example.com/privacy',
      promoVideoUrl: 'https://vimeo.com/1',
    });

    expect(derived.values.description).toBe('<p>New</p>');
    expect(derived.empty).toEqual(['install_url', 'terms_of_service_url', 'thumbnail_alt_text', 'screenshot_alt_text']);
    expect(derived.problems.map((problem) => problem.field)).toEqual(['short_description', 'features', 'support', 'website_url', 'promo_video_url']);
    expect(derived.notes.map((note) => note.field)).toEqual(['privacy_policy_url']);
  });

  it('keeps text that only looks like a list marker or an editor attribute', () => {
    expect(parseFeatureLines('3.5x faster sync\n**Bold** start\n-5% cost\n•No space bullet')).toEqual([
      '3.5x faster sync',
      '**Bold** start',
      '-5% cost',
      'No space bullet',
    ]);
    expect(parseAltTextLines('2.5D chart view')).toEqual(['2.5D chart view']);
    expect(toListingHtml('<p>Set class="hero" on the block.</p><a class="ql-link" href="https://example.com">Link</a><li class="x">One</li>')).toBe(
      '<p>Set class="hero" on the block.</p><a href="https://example.com">Link</a><li>One</li>',
    );
  });

  it('reads a URL that holds an "@" as a URL', () => {
    expect(parseSupportContact('https://example.com/@team/help')).toEqual({ url: 'https://example.com/@team/help' });
  });

  it('keeps a comma or a semicolon that is part of a support URL', () => {
    expect(parseSupportContact('https://example.com/help;lang=en')).toEqual({ url: 'https://example.com/help;lang=en' });
    expect(parseSupportContact('https://example.com/help?topics=forms,automation')).toEqual({
      url: 'https://example.com/help?topics=forms,automation',
    });
    expect(parseSupportContact('help@example.com; https://example.com/help?topics=forms,automation')).toEqual({
      email: 'help@example.com',
      url: 'https://example.com/help?topics=forms,automation',
    });
  });

  it('splits contacts that a comma or a semicolon joins with no space', () => {
    const both = { email: 'help@example.com', url: 'https://example.com/help' };
    expect(parseSupportContact('https://example.com/help, help@example.com')).toEqual(both);
    expect(parseSupportContact('https://example.com/help;help@example.com')).toEqual(both);
    expect(parseSupportContact('mailto:help@example.com,https://example.com/help')).toEqual(both);
    expect(parseSupportContact('https://example.com/help,https://example.com/other')).toEqual({ url: 'https://example.com/help' });
  });

  it('counts an emoji as one character, as the route does', () => {
    const emoji = String.fromCodePoint(0x1f680);

    expect(deriveAdminListingValues({ descriptionShort: emoji.repeat(100) }).problems).toEqual([]);
    expect(deriveAdminListingValues({ descriptionShort: emoji.repeat(101) }).problems).toHaveLength(1);
  });

  it('accepts a promo video only in a form that the route accepts', () => {
    const problemsFor = (promoVideoUrl: string) => deriveAdminListingValues({ promoVideoUrl }).problems.map((problem) => problem.field);

    expect(problemsFor('https://www.youtube.com/watch?v=abcdefghijk')).toEqual([]);
    expect(problemsFor('https://youtu.be/abcdefghijk')).toEqual([]);
    expect(problemsFor('https://youtu.be/abcdefghijk?si=share')).toEqual(['promo_video_url']);
    expect(problemsFor('https://vimeo.com/1')).toEqual(['promo_video_url']);
  });

  it('uses the install URL formula when the asset has no direct install URL', () => {
    expect(deriveAdminListingValues({ installUrlFormula: 'https://example.com/formula' }).values.install_url).toBe('https://example.com/formula');
    expect(
      deriveAdminListingValues({ installUrl: 'https://example.com/direct', installUrlFormula: 'https://example.com/formula' }).values.install_url,
    ).toBe('https://example.com/direct');
  });
});

describe('verify script', () => {
  it('prints the state of each field and sends no write', async () => {
    const run = await runScript(
      scriptFor('verify', { description: '<p>Old   description</p>', short_description: 'New short description', features: ['Old feature one'] }),
      { pathname: '/admin' },
    );

    expect(run.patches).toEqual([]);
    expect(run.requests).toHaveLength(1);
    const states = Object.fromEntries(run.tables[0]!.map((row) => [row.field, row.state]));
    expect(states).toMatchObject({
      description: 'same',
      short_description: 'differs',
      features: 'differs',
      support: 'no value in Airtable',
    });
    expect(run.tables[0]).toHaveLength(ADMIN_LISTING_FIELDS.length);
    expect(run.warn.join('\n')).toContain('2 of 11 fields differ from Airtable: short_description, features.');
    expect(run.warn.join('\n')).toContain('Nothing was written.');
  });

  it('stops when the listing is not the one the asset points to', async () => {
    const run = await runScript(scriptFor('verify', { description: '<p>New</p>' }), { listing: liveListing({ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa' }) });

    expect(run.tables).toEqual([]);
    expect(run.error.join('\n')).toContain('the Airtable asset points to ' + MRP_ID);
  });

  it('does not run off webflow.com', async () => {
    const run = await runScript(scriptFor('verify', { description: '<p>New</p>' }), { origin: 'https://example.com' });

    expect(run.requests).toEqual([]);
  });
});

describe('update script', () => {
  it('sends the full integrationMetadata when one of its fields changes, so the route clears nothing', async () => {
    const before = liveListing();
    const run = await runScript(scriptFor('update', { short_description: 'New short description' }));

    expect(run.patches).toHaveLength(1);
    expect(run.patches[0]!.headers['X-XSRF-Token']).toBe('csrf-token');
    expect(run.patches[0]!.body).toEqual({
      privacyPolicyUrl: 'https://example.com/privacy',
      termsOfServiceUrl: 'https://example.com/terms',
      integrationMetadata: { ...before.integrationMetadata, shortDescription: 'New short description' },
    });
    expect(run.listing).toEqual({ ...before, integrationMetadata: { ...before.integrationMetadata, shortDescription: 'New short description' } });
    expect(run.error).toEqual([]);
    expect(run.log.join('\n')).toContain('updated short_description on example-app. All other fields are unchanged.');
    const checks = Object.fromEntries(run.tables[1]!.map((row) => [row.field, row.result]));
    expect(checks.short_description).toBe('saved');
    expect(Object.values(checks).filter((value) => value !== 'saved')).toEqual(Array(14).fill('unchanged'));
  });

  it('sends both legal URLs with a change that does not touch them', async () => {
    const before = liveListing();
    const run = await runScript(scriptFor('update', { description: '<p>New description</p>' }));

    expect(run.patches[0]!.body).toEqual({
      description: '<p>New description</p>',
      privacyPolicyUrl: 'https://example.com/privacy',
      termsOfServiceUrl: 'https://example.com/terms',
    });
    expect(run.listing).toEqual({ ...before, description: '<p>New description</p>' });
  });

  it('keeps the support URL when Airtable holds only an email', async () => {
    const run = await runScript(scriptFor('update', { support: { email: 'new@example.com' } }));

    expect(run.patches[0]!.body!.support).toEqual({ email: 'new@example.com', url: 'https://example.com/help' });
    expect(run.listing!.support).toEqual({ email: 'new@example.com', url: 'https://example.com/help' });
  });

  it('leaves empty metadata values out of the body, because the route refuses an empty URL', async () => {
    const listing = liveListing({
      integrationMetadata: { websiteUrl: '', installUrl: '', shortDescription: 'Old', categories: [], tags: [], promoVideoUrl: '', appIntents: {} },
    });
    const run = await runScript(scriptFor('update', { short_description: 'New' }), { listing });

    expect(run.patches[0]!.body!.integrationMetadata).toEqual({ shortDescription: 'New', categories: [], tags: [], promoVideoUrl: '' });
    expect(run.error).toEqual([]);
    expect(run.listing!.integrationMetadata.shortDescription).toBe('New');
  });

  it('writes new alt text onto the images that the listing has now', async () => {
    const run = await runScript(scriptFor('update', { thumbnail_alt_text: 'New icon alt', screenshot_alt_text: ['New one', 'New two', 'New three'] }));

    expect(run.patches[0]!.body!.thumbnailImage).toEqual({ url: 'https://cdn.example.com/icon.png', altText: 'New icon alt' });
    expect(run.patches[0]!.body!.sliderImages).toEqual([
      { url: 'https://cdn.example.com/one.png', altText: 'New one' },
      { url: 'https://cdn.example.com/two.png', altText: 'New two' },
      { url: 'https://cdn.example.com/three.png', altText: 'New three' },
    ]);
  });

  it('writes only the selected fields, and only the ones the reviewer accepts', async () => {
    const values = { description: '<p>New description</p>', short_description: 'New short description', features: ['New feature'] };
    const run = await runScript(scriptFor('update', values, ['description', 'features']), { confirms: [false, true, true] });

    expect(run.confirms).toHaveLength(3);
    expect(run.confirms[0]).toContain('Change "description"');
    expect(run.confirms[2]).toContain('Send 1 change(s) to example-app now?');
    expect(Object.keys(run.patches[0]!.body!).sort()).toEqual(['features', 'privacyPolicyUrl', 'termsOfServiceUrl']);
    expect(run.listing!.description).toBe('<p>Old description</p>');
    expect(run.listing!.integrationMetadata.shortDescription).toBe('Old short description');
  });

  it.each([
    ['the page is the edit page of another listing', { pathname: '/apps/detail/other-app/edit' }, 0],
    ['the page is not on webflow.com', { origin: 'https://example.com' }, 0],
    ['the page has no CSRF token', { csrfToken: null }, 0],
    ['the listing ID differs from the asset', { listing: liveListing({ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa' }) }, 1],
    ['the reviewer refuses the field', { confirms: [false] }, 1],
    ['the reviewer refuses the final confirmation', { confirms: [true, false] }, 1],
  ] as Array<[string, RunOptions, number]>)('sends nothing when %s', async (_name, options, reads) => {
    const run = await runScript(scriptFor('update', { description: '<p>New description</p>' }), options);

    expect(run.patches).toEqual([]);
    expect(run.requests).toHaveLength(reads);
    expect(run.all).toMatch(/Nothing was sent|Run the prepare tool again/);
  });

  it('sends nothing when the selected fields already match', async () => {
    const run = await runScript(scriptFor('update', { description: '<p>Old description</p>' }));

    expect(run.patches).toEqual([]);
    expect(run.confirms).toEqual([]);
    expect(run.log.join('\n')).toContain('already match Airtable');
  });

  it('sends nothing when the alt text lines do not match the number of screenshots', async () => {
    const run = await runScript(scriptFor('update', { description: '<p>New description</p>', screenshot_alt_text: ['One', 'Two'] }));

    expect(run.patches).toEqual([]);
    expect(run.confirms).toEqual([]);
    expect(run.error.join('\n')).toContain('the listing has 3 screenshots and Airtable has 2 alt text lines');
  });

  it('sends nothing when another person changed the listing while the dialogs were open', async () => {
    const run = await runScript(scriptFor('update', { description: '<p>New description</p>' }), {
      editAfterFirstRead: { termsOfServiceUrl: 'https://example.com/terms-v2' },
    });

    expect(run.patches).toEqual([]);
    expect(run.error.join('\n')).toContain('the listing changed while the dialogs were open. Nothing was sent.');
    expect(run.listing!.termsOfServiceUrl).toBe('https://example.com/terms-v2');
  });

  it('sends nothing when the listing holds a promo video that the route refuses', async () => {
    const listing = liveListing();
    listing.integrationMetadata.promoVideoUrl = 'https://vimeo.com/1';
    const run = await runScript(scriptFor('update', { short_description: 'New short description' }), { listing });

    expect(run.patches).toEqual([]);
    expect(run.error.join('\n')).toContain('is not a YouTube link');
    expect(run.error.join('\n')).toContain('Nothing was sent.');
  });

  it('prints the full text of a long value before it asks', async () => {
    const description = `<p>${'Long text. '.repeat(40)}End of the new description.</p>`;
    const run = await runScript(scriptFor('update', { description }));

    expect(run.confirms[0]).toContain('The full text is in the console.');
    expect(run.confirms[0]).not.toContain('End of the new description.');
    expect(run.log.join('\n')).toContain('description - new value:\n' + description);
    expect(run.log.join('\n')).toContain('description - live now:\n<p>Old description</p>');
  });

  it('reports a refused update and does not claim success', async () => {
    const run = await runScript(scriptFor('update', { description: '<p>New description</p>' }), { patchStatus: 400 });

    expect(run.error.join('\n')).toContain('the update failed with status 400');
    expect(run.log.join('\n')).not.toContain('updated');
    expect(run.listing!.description).toBe('<p>Old description</p>');
  });

  it('carries text with quotes, backticks and markup as data', async () => {
    const description = '<p>"Quotes" `ticks` ${not.code} </script> \\ back' + String.fromCharCode(0x2028) + 'slash</p>';
    const run = await runScript(scriptFor('update', { description }));

    expect(run.patches[0]!.body!.description).toBe(description);
  });
});

describe('fill script', () => {
  const FORM = [
    'description',
    'integrationMetadata.shortDescription',
    'integrationMetadata.websiteUrl',
    'support.email',
    'support.url',
    'thumbnailImage.altText',
    'features.0',
    'features.1',
  ];

  it('puts the values in the form inputs and sends nothing', async () => {
    const run = await runScript(
      scriptFor('fill', {
        description: '<p>New description</p>',
        short_description: 'New short description',
        support: { email: 'new@example.com' },
        features: ['One', 'Two', 'Three'],
      }),
      { formInputs: FORM },
    );

    expect(run.requests.map((request) => request.method)).toEqual(['GET']);
    expect(run.elements.get('description')!._value).toBe('<p>New description</p>');
    expect(run.elements.get('description')!.events).toEqual(['input', 'change']);
    expect(run.elements.get('integrationMetadata.shortDescription')!._value).toBe('New short description');
    expect(run.elements.get('support.email')!._value).toBe('new@example.com');
    expect(run.elements.get('support.url')!._value).toBe('https://example.com/help');
    expect(['features.0', 'features.1', 'features.2'].map((name) => run.elements.get(name)!._value)).toEqual(['One', 'Two', 'Three']);
    expect(run.elements.get('integrationMetadata.websiteUrl')!._value).toBe('form value');
    expect(run.warn.join('\n')).toContain('This script sent nothing. Check each value, then click Save.');
  });

  it('leaves the features when the form has more rows than Airtable', async () => {
    const run = await runScript(scriptFor('fill', { features: ['Only one'] }), { formInputs: FORM });

    expect(run.elements.get('features.0')!._value).toBe('form value');
    expect(run.tables[0]![0]!.result).toContain('Remove the extra rows');
  });

  it('reports a field whose input is not in the form', async () => {
    const run = await runScript(scriptFor('fill', { privacy_policy_url: 'https://example.com/new-privacy' }), { formInputs: FORM });

    expect(run.tables[0]![0]!.result).toBe('skipped: no form input named privacyPolicyUrl');
    expect(run.log.join('\n')).toContain('no field was filled');
  });

  it('corrects a form input that differs from Airtable when the listing already matches', async () => {
    // The listing and Airtable agree, but the form holds "form value": an edit that is not saved.
    const run = await runScript(scriptFor('fill', { short_description: 'Old short description', features: ['Old feature one', 'Old feature two'] }), {
      formInputs: FORM,
    });

    expect(run.requests.map((request) => request.method)).toEqual(['GET']);
    expect(run.elements.get('integrationMetadata.shortDescription')!._value).toBe('Old short description');
    expect(['features.0', 'features.1'].map((name) => run.elements.get(name)!._value)).toEqual(['Old feature one', 'Old feature two']);
    expect(run.tables[0]!.map((row) => row.result)).toEqual(['filled', 'filled']);
    expect(run.warn.join('\n')).toContain('the form held a value that the listing does not have for: short_description, features');
  });

  it('leaves a form input that already holds the Airtable value', async () => {
    const first = await runScript(scriptFor('fill', { short_description: 'Old short description' }), { formInputs: FORM });
    expect(first.elements.get('integrationMetadata.shortDescription')!.events).toEqual(['input', 'change']);

    const run = await runScript(scriptFor('fill', { short_description: 'Old short description' }), {
      formInputs: FORM,
      formValues: { 'integrationMetadata.shortDescription': 'Old short description' },
    });
    expect(run.elements.get('integrationMetadata.shortDescription')!.events).toEqual([]);
    expect(run.tables[0]![0]!.result).toBe('same');
    expect(run.log.join('\n')).toContain('no field was filled');
  });

  it('does not run on the edit page of another listing', async () => {
    const run = await runScript(scriptFor('fill', { description: '<p>New</p>' }), { formInputs: FORM, pathname: '/apps/detail/other-app/edit' });

    expect(run.requests).toEqual([]);
    expect(run.elements.get('description')!._value).toBe('form value');
  });
});

describe('bundle', () => {
  const listing = { mrpId: MRP_ID, slug: SLUG, status: 'APPROVED', visibility: 'PUBLIC', isLive: true };

  it('refuses to make an update script for a value that the Admin route refuses', () => {
    const asset = { descriptionLongHtml: '<p>New</p>', featuresText: '1\n2\n3\n4\n5\n6' };

    expect(() => buildAdminListingBundle({ action: 'update', listing, asset })).toThrowError(/Admin route refuses/);
    expect(buildAdminListingBundle({ action: 'update', listing, asset, requestedFields: ['description'] }).fields).toEqual(['description']);
    expect(buildAdminListingBundle({ action: 'fill', listing, asset }).warnings).toEqual(['features: The asset has 6 features. A listing holds 5 at most.']);
  });

  it('skips a requested field that has no value on the asset', () => {
    const bundle = buildAdminListingBundle({
      action: 'update',
      listing,
      asset: { descriptionLongHtml: '<p>New</p>' },
      requestedFields: ['description', 'features'],
    });

    expect(bundle.fields).toEqual(['description']);
    expect(bundle.skipped).toEqual([{ field: 'features', reason: 'No value on the Airtable asset. The script leaves the listing value as it is.' }]);
    expect(() =>
      buildAdminListingBundle({ action: 'update', listing, asset: { descriptionLongHtml: '<p>New</p>' }, requestedFields: ['features'] }),
    ).toThrowError(/None of the requested fields/);
  });

  it('warns when the listing or the asset is not live', () => {
    const bundle = buildAdminListingBundle({
      action: 'verify',
      listing: { ...listing, visibility: 'PRIVATE', isLive: false },
      asset: { descriptionLongHtml: '<p>New</p>', marketplaceStatus: 'Rejected' },
    });

    expect(bundle.warnings).toEqual([
      'The listing is APPROVED and PRIVATE, so it does not show in the Marketplace.',
      'The Airtable Marketplace Status is "Rejected". This is not an update of a published app.',
    ]);
  });
});

type ToolHandler = (args: Record<string, unknown>) => Promise<{ content: Array<{ text: string }> }>;

function setupTools(options: { asset?: Record<string, unknown>; document?: Record<string, unknown>; apiKey?: string | null; bot?: boolean } = {}) {
  const handlers = new Map<string, ToolHandler>();
  const server = {
    tool(name: string, _description: string, _schema: unknown, handler: ToolHandler) {
      handlers.set(name, handler);
    },
  } as unknown as McpServer;
  const client = {
    getAssetById: vi.fn().mockResolvedValue({
      assetId: 'recAsset',
      appName: 'Example App',
      listingProfileIds: [MRP_ID],
      marketplaceStatus: 'Published',
      descriptionLongHtml: '<p>New description</p>',
      descriptionShort: 'New short description',
      ...options.asset,
    }),
  } as unknown as AirtableClient;
  const bodies: Array<Record<string, unknown>> = [];
  const fetchFn = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return new Response(
      JSON.stringify({
        _id: MRP_ID,
        status: 'APPROVED',
        visibility: 'PUBLIC',
        name: 'example app',
        displayName: 'Example App',
        slug: SLUG,
        resource: { type: 'INTEGRATION', id: APP_ID },
        ...options.document,
      }),
      { status: 200 },
    );
  }) as unknown as typeof fetch;
  registerTools(
    server,
    () => client,
    () => null,
    () => null,
    () => null,
    () => ({ apiKey: options.apiKey === null ? undefined : 'k', fetchFn }),
    () => ({}),
    options.bot ? { profile: 'bot-draft', identity: 'service-token', actor: 'bot:reviewbot#bot-draft', audit: createMemoryAuditStore() } : {},
  );
  const call = async (name: string, args: Record<string, unknown>) =>
    JSON.parse((await handlers.get(name)!(args)).content[0]!.text) as {
      ok: boolean;
      data?: Record<string, any>;
      error?: { code: string; message: string; status: number; details?: Record<string, any> };
    };
  return { call, bodies, handlers };
}

describe('Admin listing tools under a bot profile', () => {
  it('returns the script when the mask changes nothing in it', async () => {
    const { call } = setupTools({ bot: true });
    const r = await call('app_review_prepare_admin_listing_verify', { asset_id: 'recAsset' });
    expect(r.data?.console_script).toEqual(expect.any(String));
  });

  it('returns no script, and SCRIPT_HOLDS_CREDENTIAL, when the mask would change the script text', async () => {
    const secret = ['hunter', '2xyz9'].join('');
    const { call } = setupTools({ bot: true, asset: { descriptionShort: `Demo login password: ${secret}` } });
    const result = await call('app_review_prepare_admin_listing_verify', { asset_id: 'recAsset' });
    expect(result).toMatchObject({ ok: false, error: { code: 'SCRIPT_HOLDS_CREDENTIAL' } });
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('does not register the scripts that change a listing for a bot profile', () => {
    const { handlers } = setupTools({ bot: true });
    expect(handlers.has('app_review_prepare_admin_listing_verify')).toBe(true);
    expect(handlers.has('app_review_prepare_admin_listing_fill')).toBe(false);
    expect(handlers.has('app_review_prepare_admin_listing_update_execute')).toBe(false);
  });

  it('gives the reviewer profile the same script as before, unmasked', async () => {
    const secret = ['hunter', '2xyz9'].join('');
    const { call } = setupTools({ asset: { descriptionShort: `Demo login password: ${secret}` } });
    expect((await call('app_review_prepare_admin_listing_verify', { asset_id: 'recAsset' })).ok).toBe(true);
  });
});

describe('Admin listing tools', () => {
  it('makes an update script for the listing of the asset, and reads the route with no write', async () => {
    const { call, bodies } = setupTools();

    const result = await call('app_review_prepare_admin_listing_update_execute', { asset_id: 'recAsset', fields: ['short_description'] });

    expect(result.ok).toBe(true);
    expect(bodies).toEqual([{ mrpId: MRP_ID }]);
    expect(result.data).toMatchObject({
      schema_version: 'webflow_admin_app_listing.v0.1',
      action: 'update',
      admin_url: 'https://webflow.com/apps/detail/example-app/edit',
      listing: { mrp_id: MRP_ID, slug: SLUG, is_live: true },
      fields: ['short_description'],
      values: { short_description: 'New short description' },
      warnings: [],
    });

    const run = await runScript(result.data!.console_script as string);
    expect(run.listing!.integrationMetadata.shortDescription).toBe('New short description');
    expect(run.listing!.description).toBe('<p>Old description</p>');
  });

  it('makes a verify script and a fill script that send no write', async () => {
    const { call } = setupTools();

    const verify = await call('app_review_prepare_admin_listing_verify', { asset_id: 'recAsset' });
    const fill = await call('app_review_prepare_admin_listing_fill', { asset_id: 'recAsset' });

    expect(verify.data!.fields).toEqual(['description', 'short_description']);
    expect(fill.data!.fields).toEqual(['description', 'short_description']);
    for (const script of [verify.data!.console_script, fill.data!.console_script] as string[]) {
      expect(script).not.toContain("method: 'PATCH'");
      expect((await runScript(script, { formInputs: ['description'] })).patches).toEqual([]);
    }
  });

  it('refuses a listing that does not belong to the asset', async () => {
    const { call } = setupTools({ document: { resource: { type: 'TEMPLATE', id: APP_ID } } });

    const result = await call('app_review_prepare_admin_listing_update_execute', { asset_id: 'recAsset' });

    expect(result.error?.code).toBe('LIVE_LISTING_ASSET_MISMATCH');
  });

  it('returns the problems when a value breaks a limit of the Admin route', async () => {
    const { call } = setupTools({ asset: { descriptionShort: 'x'.repeat(101) } });

    const result = await call('app_review_prepare_admin_listing_update_execute', { asset_id: 'recAsset' });

    expect(result.error).toMatchObject({ code: 'ADMIN_LISTING_VALUES_INVALID', status: 422 });
    expect(result.error!.details!.problems).toEqual([
      { field: 'short_description', message: 'The short description has 101 characters. The limit is 100.' },
    ]);
  });

  it('is off when the Marketplace key is not set', async () => {
    const { call } = setupTools({ apiKey: null });

    const result = await call('app_review_prepare_admin_listing_verify', { asset_id: 'recAsset' });

    expect(result.error?.code).toBe('MARKETPLACE_ADMIN_KEY_UNAVAILABLE');
  });
});
