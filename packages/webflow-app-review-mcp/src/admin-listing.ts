/**
 * Console scripts for the Webflow Admin app edit page,
 * https://webflow.com/apps/detail/<slug>/edit.
 *
 * A reviewer copies the values of an approved Meta Update from Airtable into that page by hand.
 * These scripts do the copy. The MCP server makes no Webflow write here: it has no Admin
 * session. The reviewer pastes a script into the DevTools console of their own Admin session,
 * and the session, the confirmation and the final step all stay with the reviewer.
 *
 * Admin route contract (webflow/webflow, read on branch dev 2026-12-01):
 * - Read: GET /api/v1/marketplace/integration-apps/<slug> returns the listing, with `_id`,
 *   `description`, `features`, the images, both legal URLs, `integrationMetadata` and `support`.
 * - Write: PATCH /api/v1/marketplace/integration-apps/<slug>. It needs an Admin session and the
 *   X-XSRF-Token header. The edit page holds the token in __NEXT_DATA__.
 * - The route sets `privacyPolicyUrl` and `termsOfServiceUrl` from every body. A body that omits
 *   one saves it as empty, so the update script sends both on each write.
 * - A body with `integrationMetadata` replaces the whole object, and a body with `support`
 *   replaces both parts. The update script reads the listing first and sends each group complete.
 * - Limits: description 1 to 10000 characters, short description 1 to 100, 5 features at most.
 * - A promo video URL must match the route's YouTube rule. The route checks it on every body
 *   that has `integrationMetadata`, so a bad value on the listing blocks each metadata write.
 *
 * Images are out of scope. The Admin form uploads an image through a signed upload for the
 * listing's workspace, and the alt text is written onto the images the listing has now.
 */

export const ADMIN_LISTING_SCHEMA_VERSION = 'webflow_admin_app_listing.v0.1';

/** The listing fields these scripts read, compare and write. */
export const ADMIN_LISTING_FIELDS = [
  'description',
  'short_description',
  'features',
  'support',
  'website_url',
  'install_url',
  'promo_video_url',
  'privacy_policy_url',
  'terms_of_service_url',
  'thumbnail_alt_text',
  'screenshot_alt_text',
] as const;
export type AdminListingField = (typeof ADMIN_LISTING_FIELDS)[number];

export const ADMIN_LISTING_ACTIONS = ['verify', 'update', 'fill'] as const;
export type AdminListingAction = (typeof ADMIN_LISTING_ACTIONS)[number];

export const ADMIN_LISTING_LIMITS = {
  descriptionMax: 10000,
  shortDescriptionMax: 100,
  featuresMax: 5,
} as const;

export interface AdminListingSupport {
  email?: string;
  url?: string;
}

/** Listing values taken from the Airtable asset, in the form the Admin route stores them. */
export interface AdminListingValues {
  description?: string;
  short_description?: string;
  features?: string[];
  support?: AdminListingSupport;
  website_url?: string;
  install_url?: string;
  promo_video_url?: string;
  privacy_policy_url?: string;
  terms_of_service_url?: string;
  thumbnail_alt_text?: string;
  screenshot_alt_text?: string[];
}

/** The Airtable asset fields the listing values come from. */
export interface AdminListingAssetSource {
  descriptionLongHtml?: string;
  descriptionShort?: string;
  featuresText?: string;
  supportEmailOrUrl?: string;
  websiteUrl?: string;
  installUrl?: string;
  installUrlFormula?: string;
  promoVideoUrl?: string;
  privacyPolicyUrl?: string;
  termsAndConditionsUrl?: string;
  iconImageAltText?: string;
  carouselImageAltText?: string;
}

export interface AdminListingProblem {
  field: AdminListingField;
  message: string;
}

export interface DerivedAdminListing {
  values: AdminListingValues;
  /** Fields with no value on the asset. The scripts never clear a field, so they skip these. */
  empty: AdminListingField[];
  /** Values the Admin route refuses. The update tool does not make a script for these. */
  problems: AdminListingProblem[];
  /** Values the route accepts but a reviewer must look at. */
  notes: AdminListingProblem[];
}

const trimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** Airtable returns rich text with markdown escapes (`\_`, `\*`). The listing stores the plain text. */
export function removeMarkdownEscapes(value: unknown): string {
  return trimmed(value).replace(/\\([\\`*_{}[\]()#+\-.!~>|])/g, '$1');
}

/**
 * The submission form stores the long description as Quill editor HTML. The listing stores plain
 * HTML: bullet lists as <ul>, no editor spans or attributes, no empty spacer paragraphs.
 */
export function toListingHtml(value: unknown): string {
  let html = removeMarkdownEscapes(value);
  html = html.replace(/<span class="ql-ui"[^>]*><\/span>/g, '');
  html = html.replace(/<ol>([\s\S]*?)<\/ol>/g, (match, inner: string) =>
    /data-list="bullet"/.test(inner) && !/data-list="ordered"/.test(inner) ? `<ul>${inner}</ul>` : match,
  );
  html = html.replace(/<li(?:\s[^>]*)?>/g, '<li>');
  // Editor attributes are removed inside tags only, never in the text between them.
  html = html.replace(/<[a-zA-Z][^>]*>/g, (tag) => tag.replace(/\s(?:class|data-[\w-]+|contenteditable)="[^"]*"/g, ''));
  html = html.replace(/<p>(?:<br\s*\/?>|\s|&nbsp;)*<\/p>/g, '');
  html = html.replace(/\n{3,}/g, '\n\n');
  return html.trim();
}

/**
 * One feature for each line, with the list marker removed. A marker needs a space after it, so
 * "3.5x faster" and "**Bold**" keep their first characters.
 */
export function parseFeatureLines(value: unknown): string[] {
  return removeMarkdownEscapes(value)
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*]\s+|•\s*|\d+[.)]\s+)/, '').trim())
    .filter(Boolean);
}

/** One alt text for each line, with a leading "1." or "Asset 1:" label removed. */
export function parseAltTextLines(value: unknown): string[] {
  return removeMarkdownEscapes(value)
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:asset\s*#?\s*\d+\s*[:.)-]\s*|\d+[.)]\s+)/i, '').trim())
    .filter(Boolean);
}

const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
/** A "," or ";" in a URL that a second URL, a mailto link, or an email follows. */
const NEXT_CONTACT_PATTERN = /[,;]+(?=https?:\/\/|mailto:|[^\s@<>,;/]+@[^\s@<>,;/]+\.[^\s@<>,;/]+(?:[,;]|$))/i;

/**
 * The asset has one field for the support contact. It holds an email, a URL, or both
 * ("help@example.com, https://example.com/help"). The listing has one field for each.
 */
export function parseSupportContact(value: unknown): AdminListingSupport {
  const support: AdminListingSupport = {};
  // A URL has no space, so each part between spaces holds one contact or contacts joined by "," or ";".
  for (const token of trimmed(value).split(/\s+/).filter(Boolean)) {
    let rest = token;
    while (rest) {
      // A URL is checked first: a URL can hold an "@" and must not be read as an email.
      if (/^https?:\/\//i.test(rest)) {
        // A URL can hold "," and ";". Only a separator that starts a new contact ends the URL.
        const next = NEXT_CONTACT_PATTERN.exec(rest);
        const url = (next ? rest.slice(0, next.index) : rest).replace(/[,;]+$/, '');
        rest = next ? rest.slice(next.index + next[0].length) : '';
        if (!support.url && /^https?:\/\/\S+$/i.test(url)) support.url = url;
        continue;
      }
      const cut = rest.search(/[,;]/);
      const candidate = (cut === -1 ? rest : rest.slice(0, cut)).replace(/^mailto:/i, '');
      rest = cut === -1 ? '' : rest.slice(cut + 1);
      if (!support.email && EMAIL_PATTERN.test(candidate)) support.email = candidate;
    }
  }
  return support;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * The promo video rule of the Admin route (validateYoutubeLink in webflow/webflow, copied on
 * 2026-12-01). The route refuses a body whose promo video URL does not match, also when the
 * value is the one the listing has now.
 */
export const ROUTE_YOUTUBE_PATTERN =
  /^(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/(?:watch\?(?=.*v=\w+)(?:\S+)?|embed\/\w+|v\/\w+|\S+)|youtu\.be\/\w+)$/;

/** The route counts characters as code points, so an emoji is one character. */
const characterCount = (value: string): number => [...value].length;

/**
 * Turns the Airtable asset into listing values and checks each value against the limits of the
 * Admin route. A field with no value on the asset has no entry in `values`.
 */
export function deriveAdminListingValues(asset: AdminListingAssetSource): DerivedAdminListing {
  const values: AdminListingValues = {};
  const empty: AdminListingField[] = [];
  const problems: AdminListingProblem[] = [];
  const notes: AdminListingProblem[] = [];

  const description = toListingHtml(asset.descriptionLongHtml);
  if (description) {
    values.description = description;
    if (characterCount(description) > ADMIN_LISTING_LIMITS.descriptionMax) {
      problems.push({
        field: 'description',
        message: `The description has ${characterCount(description)} characters. The limit is ${ADMIN_LISTING_LIMITS.descriptionMax}.`,
      });
    }
  } else empty.push('description');

  const shortDescription = removeMarkdownEscapes(asset.descriptionShort);
  if (shortDescription) {
    values.short_description = shortDescription;
    if (characterCount(shortDescription) > ADMIN_LISTING_LIMITS.shortDescriptionMax) {
      problems.push({
        field: 'short_description',
        message: `The short description has ${characterCount(shortDescription)} characters. The limit is ${ADMIN_LISTING_LIMITS.shortDescriptionMax}.`,
      });
    }
  } else empty.push('short_description');

  const features = parseFeatureLines(asset.featuresText);
  if (features.length) {
    values.features = features;
    if (features.length > ADMIN_LISTING_LIMITS.featuresMax) {
      problems.push({
        field: 'features',
        message: `The asset has ${features.length} features. A listing holds ${ADMIN_LISTING_LIMITS.featuresMax} at most.`,
      });
    }
  } else empty.push('features');

  const supportText = trimmed(asset.supportEmailOrUrl);
  if (supportText) {
    const support = parseSupportContact(supportText);
    if (support.email || support.url) values.support = support;
    else {
      problems.push({ field: 'support', message: 'The support value is not an email and not an http or https URL.' });
    }
  } else empty.push('support');

  const urlFields: Array<[AdminListingField & keyof AdminListingValues, string, boolean]> = [
    ['website_url', trimmed(asset.websiteUrl), true],
    ['install_url', trimmed(asset.installUrl) || trimmed(asset.installUrlFormula), true],
    ['privacy_policy_url', trimmed(asset.privacyPolicyUrl), false],
    ['terms_of_service_url', trimmed(asset.termsAndConditionsUrl), false],
  ];
  for (const [field, value, routeChecksFormat] of urlFields) {
    if (!value) {
      empty.push(field);
      continue;
    }
    (values as Record<string, unknown>)[field] = value;
    if (!isHttpUrl(value)) {
      // The route checks the URL format of the website and install URLs only.
      (routeChecksFormat ? problems : notes).push({ field, message: `"${value}" is not an http or https URL.` });
    }
  }

  const promoVideoUrl = trimmed(asset.promoVideoUrl);
  if (promoVideoUrl) {
    values.promo_video_url = promoVideoUrl;
    if (!ROUTE_YOUTUBE_PATTERN.test(promoVideoUrl)) {
      problems.push({ field: 'promo_video_url', message: `"${promoVideoUrl}" is not a YouTube link in a form the route accepts.` });
    }
  } else empty.push('promo_video_url');

  const thumbnailAltText = removeMarkdownEscapes(asset.iconImageAltText);
  if (thumbnailAltText) values.thumbnail_alt_text = thumbnailAltText;
  else empty.push('thumbnail_alt_text');

  const screenshotAltText = parseAltTextLines(asset.carouselImageAltText);
  if (screenshotAltText.length) values.screenshot_alt_text = screenshotAltText;
  else empty.push('screenshot_alt_text');

  return { values, empty, problems, notes };
}

export interface AdminListingScriptInput {
  /** Current slug of the listing, from the live listing read. */
  slug: string;
  /** Listing profile (MRP) ID. Each script stops when the listing it reads has another ID. */
  mrpId: string;
  /** Fields the update and fill scripts may change. The verify script compares all fields. */
  fields: AdminListingField[];
  values: AdminListingValues;
}

export function adminListingEditUrl(slug: string): string {
  return `https://webflow.com/apps/detail/${encodeURIComponent(slug)}/edit`;
}

/**
 * Code that all three scripts share. It is plain browser JavaScript with no dependency, so it
 * runs in the console of a current browser. String.raw keeps each backslash as written.
 */
const SCRIPT_CORE = String.raw`
  const TOOL = 'App Review Admin listing';
  const say = (message, ...rest) => console.log(TOOL + ': ' + message, ...rest);
  const caution = (message, ...rest) => console.warn(TOOL + ': ' + message, ...rest);
  const fail = (message, ...rest) => console.error(TOOL + ': ' + message, ...rest);
  const text = (value) => (value === undefined || value === null ? '' : String(value));
  const norm = (value) => text(value).replace(/\s+/g, ' ').trim();
  const sameText = (a, b) => norm(a) === norm(b);
  const sameList = (a, b) => a.length === b.length && a.every((value, index) => sameText(value, b[index]));
  const listingPath = '/api/v1/marketplace/integration-apps/' + encodeURIComponent(input.slug);

  const onEditPage = () => {
    const match = location.pathname.match(/^\/apps\/detail\/([^/]+)\/edit\/?$/);
    return location.origin === 'https://webflow.com' && Boolean(match) && decodeURIComponent(match[1]) === input.slug;
  };

  const readListing = async () => {
    const response = await fetch(listingPath, { headers: { Accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) {
      fail('could not read the listing (status ' + response.status + '). Sign in to Webflow Admin and run the script again.');
      return null;
    }
    const listing = await response.json().catch(() => null);
    if (!listing || typeof listing !== 'object') {
      fail('the listing response was not JSON.');
      return null;
    }
    if (text(listing._id) !== input.mrpId) {
      fail('this listing has the ID ' + text(listing._id) + ', but the Airtable asset points to ' + input.mrpId + '. Run the prepare tool again.');
      return null;
    }
    return listing;
  };

  const liveOf = (listing) => {
    const meta = listing.integrationMetadata || {};
    const support = listing.support || {};
    return {
      description: text(listing.description),
      short_description: text(meta.shortDescription),
      features: (listing.features || []).map(text),
      support: { email: text(support.email), url: text(support.url) },
      website_url: text(meta.websiteUrl),
      install_url: text(meta.installUrl),
      promo_video_url: text(meta.promoVideoUrl),
      privacy_policy_url: text(listing.privacyPolicyUrl),
      terms_of_service_url: text(listing.termsOfServiceUrl),
      thumbnail_alt_text: text((listing.thumbnailImage || {}).altText),
      screenshot_alt_text: (listing.sliderImages || []).map((image) => text(image && image.altText)),
    };
  };

  const targetOf = (field, live) => {
    const value = input.values[field];
    if (value === undefined) return undefined;
    if (field === 'support') return { email: value.email || live.support.email, url: value.url || live.support.url };
    return value;
  };

  const isSame = (field, liveValue, target) => {
    if (field === 'features' || field === 'screenshot_alt_text') return sameList(liveValue, target);
    if (field === 'support') return sameText(liveValue.email, target.email) && sameText(liveValue.url, target.url);
    return sameText(liveValue, target);
  };

  const show = (field, value) => {
    const flat = field === 'support' ? [value.email, value.url].filter(Boolean).join(' | ') : Array.isArray(value) ? value.join(' | ') : text(value);
    return flat.length > 160 ? flat.slice(0, 157) + '...' : flat;
  };

  const compare = (listing) => {
    const live = liveOf(listing);
    return input.allFields.map((field) => {
      const target = targetOf(field, live);
      let state = 'differs';
      if (target === undefined) state = 'no value in Airtable';
      else if (isSame(field, live[field], target)) state = 'same';
      else if (field === 'screenshot_alt_text' && live.screenshot_alt_text.length !== target.length) {
        state = 'blocked: the listing has ' + live.screenshot_alt_text.length + ' screenshots and Airtable has ' + target.length + ' alt text lines';
      } else if (field === 'thumbnail_alt_text' && !text((listing.thumbnailImage || {}).url)) {
        state = 'blocked: the listing has no thumbnail image';
      }
      return { field, state, live: live[field], target, selected: input.fields.includes(field) };
    });
  };

  const tableOf = (results) =>
    results.map((result) => ({
      field: result.field,
      live: show(result.field, result.live),
      airtable: result.target === undefined ? '' : show(result.field, result.target),
      state: result.state,
    }));
`;

const VERIFY_BODY = String.raw`
  if (location.origin !== 'https://webflow.com') {
    fail('run this in the DevTools console on ' + input.adminUrl + '.');
    return;
  }
  const listing = await readListing();
  if (!listing) return;
  const results = compare(listing);
  console.table(tableOf(results));
  const differing = results.filter((result) => result.state !== 'same' && result.state !== 'no value in Airtable');
  if (differing.length) {
    caution(differing.length + ' of ' + results.length + ' fields differ from Airtable: ' + differing.map((result) => result.field).join(', ') + '.');
  } else {
    say('each field that has a value in Airtable matches the listing "' + text(listing.name) + '".');
  }
  say('reference state:', { _id: listing._id, slug: listing.slug, status: listing.status, visibility: listing.visibility, screenshots: (listing.sliderImages || []).length, updatedOn: listing.updatedOn });
  caution('this script only read the listing. Nothing was written.');
`;

const UPDATE_BODY = String.raw`
  if (!onEditPage()) {
    fail('run this in the DevTools console on ' + input.adminUrl + '. Nothing was sent.');
    return;
  }
  let csrf = '';
  try {
    const pageData = JSON.parse(document.getElementById('__NEXT_DATA__').textContent);
    csrf = text(pageData.props.pageProps.sessionContext.csrfToken);
  } catch (error) {
    csrf = '';
  }
  if (!csrf) {
    fail('no CSRF token on this page. Sign in to Webflow Admin, load the page again and run the script again. Nothing was sent.');
    return;
  }
  const listing = await readListing();
  if (!listing) return;
  const results = compare(listing);
  console.table(tableOf(results));
  const selected = results.filter((result) => result.selected);
  const blocked = selected.filter((result) => result.state.indexOf('blocked') === 0);
  if (blocked.length) {
    fail('these fields cannot be written: ' + blocked.map((result) => result.field + ' (' + result.state + ')').join('; ') + '. Correct them in the form first. Nothing was sent.');
    return;
  }
  const candidates = selected.filter((result) => result.state === 'differs');
  if (!candidates.length) {
    say('the selected fields already match Airtable. Nothing was sent.');
    return;
  }
  const full = (field, value) => (field === 'support' ? [value.email, value.url].filter(Boolean).join(' | ') : Array.isArray(value) ? value.join('\n') : text(value));
  const accepted = candidates.filter((result) => {
    const before = full(result.field, result.live);
    const after = full(result.field, result.target);
    console.log(TOOL + ': ' + result.field + ' - live now:\n' + before);
    console.log(TOOL + ': ' + result.field + ' - new value:\n' + after);
    const cut = before.length > 160 || after.length > 160 ? '\n\nThe dialog shows the first 160 characters. The full text is in the console.' : '';
    return confirm('Change "' + result.field + '" on ' + input.slug + '?\n\nLive now:\n' + show(result.field, result.live) + '\n\nNew value:\n' + show(result.field, result.target) + cut);
  });
  if (!accepted.length) {
    caution('no field was accepted. Nothing was sent.');
    return;
  }

  const live = liveOf(listing);
  const next = {};
  for (const result of accepted) next[result.field] = result.target;
  const has = (field) => Object.prototype.hasOwnProperty.call(next, field);
  const body = {
    privacyPolicyUrl: has('privacy_policy_url') ? next.privacy_policy_url : live.privacy_policy_url,
    termsOfServiceUrl: has('terms_of_service_url') ? next.terms_of_service_url : live.terms_of_service_url,
  };
  if (has('description')) body.description = next.description;
  if (has('features')) body.features = next.features;
  if (has('thumbnail_alt_text')) body.thumbnailImage = { url: listing.thumbnailImage.url, altText: next.thumbnail_alt_text };
  if (has('screenshot_alt_text')) {
    body.sliderImages = listing.sliderImages.map((image, index) => ({ url: image.url, altText: next.screenshot_alt_text[index] }));
  }
  if (has('support')) {
    body.support = {};
    if (next.support.email) body.support.email = next.support.email;
    if (next.support.url) body.support.url = next.support.url;
  }
  const metaKeys = { short_description: 'shortDescription', website_url: 'websiteUrl', install_url: 'installUrl', promo_video_url: 'promoVideoUrl' };
  if (Object.keys(metaKeys).some(has)) {
    const meta = Object.assign({}, listing.integrationMetadata || {});
    for (const field of Object.keys(metaKeys)) if (has(field)) meta[metaKeys[field]] = next[field];
    const complete = {};
    for (const key of ['websiteUrl', 'installUrl', 'shortDescription']) if (text(meta[key])) complete[key] = meta[key];
    complete.categories = Array.isArray(meta.categories) ? meta.categories : [];
    if (typeof meta.customOrder === 'number' && isFinite(meta.customOrder)) complete.customOrder = meta.customOrder;
    complete.tags = Array.isArray(meta.tags) ? meta.tags : [];
    complete.promoVideoUrl = text(meta.promoVideoUrl);
    if (meta.appIntents && typeof meta.appIntents === 'object' && Object.keys(meta.appIntents).length) complete.appIntents = meta.appIntents;
    if (complete.promoVideoUrl && !new RegExp(input.youtubePattern).test(complete.promoVideoUrl)) {
      fail('the promo video URL "' + complete.promoVideoUrl + '" is not a YouTube link, and the route refuses each change to the short description, website, install or promo video URL while it is there. Correct it in the form first. Nothing was sent.');
      return;
    }
    body.integrationMetadata = complete;
  }

  const names = accepted.map((result) => result.field).join(', ');
  if (!confirm('Send ' + accepted.length + ' change(s) to ' + input.slug + ' now?\n\n' + names + '\n\nAll other fields stay as they are.')) {
    caution('the update was cancelled. Nothing was sent.');
    return;
  }
  const snapshot = (item) => JSON.stringify([liveOf(item), item.integrationMetadata || null, item.thumbnailImage || null, item.sliderImages || null]);
  const fresh = await readListing();
  if (!fresh || snapshot(fresh) !== snapshot(listing)) {
    fail('the listing changed while the dialogs were open. Nothing was sent. Run the script again.');
    return;
  }
  const response = await fetch(listingPath, {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-XSRF-Token': csrf },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    fail('the update failed with status ' + response.status + '. Run the verify script before you try again.', await response.text().catch(() => ''));
    return;
  }

  const after = await readListing();
  if (!after) {
    fail('the update was sent, but the listing could not be read again. Run the verify script.');
    return;
  }
  const afterLive = liveOf(after);
  const kept = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
  const beforeMeta = listing.integrationMetadata || {};
  const afterMeta = after.integrationMetadata || {};
  const checks = accepted.map((result) => ({ field: result.field, result: isSame(result.field, afterLive[result.field], result.target) ? 'saved' : 'NOT SAVED' }));
  for (const field of input.allFields) {
    if (!has(field)) checks.push({ field, result: isSame(field, afterLive[field], live[field]) ? 'unchanged' : 'CHANGED' });
  }
  for (const key of ['categories', 'tags', 'customOrder', 'appIntents']) {
    const before = key === 'appIntents' ? beforeMeta[key] || {} : beforeMeta[key];
    const now = key === 'appIntents' ? afterMeta[key] || {} : afterMeta[key];
    checks.push({ field: 'integrationMetadata.' + key, result: kept(before, now) ? 'unchanged' : 'CHANGED' });
  }
  console.table(checks);
  const wrong = checks.filter((check) => check.result === 'NOT SAVED' || check.result === 'CHANGED');
  if (wrong.length) {
    fail('the listing does not match the expected result for: ' + wrong.map((check) => check.field).join(', ') + '. Open the form and correct it.');
  } else {
    say('updated ' + names + ' on ' + input.slug + '. All other fields are unchanged.');
  }
`;

const FILL_BODY = String.raw`
  if (!onEditPage()) {
    fail('run this in the DevTools console on ' + input.adminUrl + '.');
    return;
  }
  const listing = await readListing();
  if (!listing) return;
  const results = compare(listing);
  const byName = (name) => document.querySelector('[name="' + name + '"]');
  const setValue = (element, value) => {
    const prototype = element.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const fillAll = (pairs) => {
    const missing = pairs.filter((pair) => !byName(pair[0])).map((pair) => pair[0]);
    if (missing.length) return 'skipped: no form input named ' + missing.join(', ');
    for (const pair of pairs) setValue(byName(pair[0]), pair[1]);
    return 'filled';
  };
  const inputNames = {
    description: 'description',
    short_description: 'integrationMetadata.shortDescription',
    website_url: 'integrationMetadata.websiteUrl',
    install_url: 'integrationMetadata.installUrl',
    promo_video_url: 'integrationMetadata.promoVideoUrl',
    privacy_policy_url: 'privacyPolicyUrl',
    terms_of_service_url: 'termsOfServiceUrl',
    thumbnail_alt_text: 'thumbnailImage.altText',
  };
  const featureInputs = () => Array.from(document.querySelectorAll('[name^="features."]'));
  const fillFeatures = async (features) => {
    if (featureInputs().length > features.length) {
      return 'skipped: the form has ' + featureInputs().length + ' feature rows and Airtable has ' + features.length + '. Remove the extra rows, then run the script again';
    }
    const addButton = Array.from(document.querySelectorAll('button')).find((button) => norm(button.textContent) === 'Add feature');
    for (let guard = 0; featureInputs().length < features.length && guard < 10; guard += 1) {
      if (!addButton) return 'skipped: no "Add feature" button in the form';
      addButton.click();
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    if (featureInputs().length !== features.length) return 'skipped: the form did not add the feature rows';
    return fillAll(features.map((feature, index) => ['features.' + index, feature]));
  };
  const pairsOf = (result) => {
    if (result.field === 'features') return result.target.map((feature, index) => ['features.' + index, feature]);
    if (result.field === 'support') return [['support.email', result.target.email], ['support.url', result.target.url]];
    if (result.field === 'screenshot_alt_text') return result.target.map((altText, index) => ['sliderImages.' + index + '.altText', altText]);
    return [[inputNames[result.field], result.target]];
  };
  // Save sends the form, not the listing. The form can hold an edit that is not saved, or the
  // values of a page that is not current, so a field that matches on the listing is also checked here.
  const formHolds = (result) => {
    if (result.field === 'features' && featureInputs().length !== result.target.length) return false;
    return pairsOf(result).every((pair) => {
      const element = byName(pair[0]);
      return Boolean(element) && sameText(element.value, pair[1]);
    });
  };

  const report = [];
  const corrected = [];
  for (const result of results) {
    if (!result.selected) continue;
    let outcome = result.state;
    const formDiffers = result.state === 'same' && !formHolds(result);
    if (result.state === 'differs' || formDiffers) {
      outcome = result.field === 'features' ? await fillFeatures(result.target) : fillAll(pairsOf(result));
      if (formDiffers && outcome === 'filled') corrected.push(result.field);
    }
    report.push({ field: result.field, live: show(result.field, result.live), airtable: result.target === undefined ? '' : show(result.field, result.target), result: outcome });
  }
  console.table(report);
  const filled = report.filter((row) => row.result === 'filled');
  if (corrected.length) {
    caution('the form held a value that the listing does not have for: ' + corrected.join(', ') + '. The cause is an edit that is not saved or a page that is not current. The script put the Airtable value in the form.');
  }
  if (filled.length) {
    caution('filled ' + filled.length + ' field(s) in the form: ' + filled.map((row) => row.field).join(', ') + '. This script sent nothing. Check each value, then click Save.');
  } else {
    say('no field was filled. This script sent nothing.');
  }
`;

const SCRIPT_BODIES: Record<AdminListingAction, string> = {
  verify: VERIFY_BODY,
  update: UPDATE_BODY,
  fill: FILL_BODY,
};

const LINE_SEPARATOR = String.fromCharCode(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);

/** Builds the console script for one action. The data is embedded as JSON, never as code. */
export function buildAdminListingScript(action: AdminListingAction, input: AdminListingScriptInput): string {
  const data = JSON.stringify(
    {
      slug: input.slug,
      mrpId: input.mrpId,
      adminUrl: adminListingEditUrl(input.slug),
      allFields: [...ADMIN_LISTING_FIELDS],
      fields: action === 'verify' ? [...ADMIN_LISTING_FIELDS] : input.fields,
      values: input.values,
      youtubePattern: ROUTE_YOUTUBE_PATTERN.source,
    },
    null,
    2,
  )
    // JSON allows these two line separators inside a string; older JavaScript engines do not.
    .split(LINE_SEPARATOR)
    .join('\\u2028')
    .split(PARAGRAPH_SEPARATOR)
    .join('\\u2029');
  return `(async () => {\n  const input = ${data};\n${SCRIPT_CORE}${SCRIPT_BODIES[action]}})();`;
}

const BOUNDARY: Record<AdminListingAction, string[]> = {
  verify: [
    'This MCP tool makes no Webflow or Airtable write. It only makes a script.',
    'The script reads the listing in the reviewer\'s Admin session and prints a comparison. It writes nothing.',
  ],
  update: [
    'This MCP tool makes no Webflow or Airtable write. It only makes a script.',
    'The script DOES write to the live listing when the reviewer runs it, accepts a field and accepts the final confirmation.',
    'It writes only the accepted fields. It reads the listing first and sends both legal URLs, the full integrationMetadata and the full support pair, because the Admin route replaces them.',
    'It stops with no write when the page is not the edit page of this listing, the CSRF token is missing, the listing ID differs from the asset, a selected field is blocked, or the listing changed while the dialogs were open.',
    'It never clears a field and never changes an image, the name, the slug, the status or the visibility.',
  ],
  fill: [
    'This MCP tool makes no Webflow or Airtable write. It only makes a script.',
    'The script puts values in the inputs of the Admin edit form. It sends nothing: the reviewer checks the form and clicks Save.',
    'It never clears a field and never changes an image, the name, the slug, the status or the visibility.',
  ],
};

export interface AdminListingBundle {
  schema_version: typeof ADMIN_LISTING_SCHEMA_VERSION;
  action: AdminListingAction;
  admin_url: string;
  listing: { mrp_id: string; slug: string; status: string | null; visibility: string | null; is_live: boolean };
  /** Fields the script compares (verify) or may change (update, fill). */
  fields: AdminListingField[];
  /** The Airtable values for those fields, as the listing stores them. */
  values: AdminListingValues;
  /** Fields left out, with the reason. */
  skipped: Array<{ field: AdminListingField; reason: string }>;
  warnings: string[];
  execute_boundary: string[];
  how_to_run: string[];
  console_script: string;
}

export interface AdminListingBundleInput {
  action: AdminListingAction;
  listing: { mrpId: string; slug: string; status: string | null; visibility: string | null; isLive: boolean };
  asset: AdminListingAssetSource & { marketplaceStatus?: string };
  /** Fields the caller asked for. All fields when omitted. */
  requestedFields?: AdminListingField[];
}

/**
 * Thrown when the update tool is asked to write a value the Admin route refuses, or when no
 * requested field has a value on the asset. The tool layer turns it into a tool error.
 */
export class AdminListingError extends Error {
  constructor(
    public readonly code: 'ADMIN_LISTING_VALUES_INVALID' | 'ADMIN_LISTING_NO_VALUES',
    message: string,
    public readonly details: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AdminListingError';
  }
}

export function buildAdminListingBundle(input: AdminListingBundleInput): AdminListingBundle {
  const derived = deriveAdminListingValues(input.asset);
  const requested = input.action === 'verify' ? [...ADMIN_LISTING_FIELDS] : [...new Set(input.requestedFields ?? ADMIN_LISTING_FIELDS)];
  const skipped: AdminListingBundle['skipped'] = [];
  const fields: AdminListingField[] = [];
  for (const field of ADMIN_LISTING_FIELDS) {
    if (!requested.includes(field)) continue;
    const problem = derived.problems.find((item) => item.field === field);
    if (derived.empty.includes(field)) skipped.push({ field, reason: 'No value on the Airtable asset. The script leaves the listing value as it is.' });
    else if (problem && derived.values[field] === undefined) skipped.push({ field, reason: problem.message });
    else fields.push(field);
  }

  const selectedProblems = derived.problems.filter((problem) => requested.includes(problem.field));
  if (input.action === 'update' && selectedProblems.length) {
    throw new AdminListingError(
      'ADMIN_LISTING_VALUES_INVALID',
      'The Admin route refuses one or more of these values. Correct them on the Airtable asset, or leave the field out of `fields`.',
      { problems: selectedProblems },
    );
  }
  if (input.action !== 'verify' && !fields.length) {
    throw new AdminListingError('ADMIN_LISTING_NO_VALUES', 'None of the requested fields has a value on the Airtable asset.', { skipped });
  }

  const values: AdminListingValues = {};
  for (const field of fields) (values as Record<string, unknown>)[field] = derived.values[field];

  const warnings: string[] = [];
  if (!input.listing.isLive) {
    warnings.push(`The listing is ${input.listing.status ?? 'no status'} and ${input.listing.visibility ?? 'no visibility'}, so it does not show in the Marketplace.`);
  }
  if (input.asset.marketplaceStatus && !input.asset.marketplaceStatus.includes('Published')) {
    warnings.push(`The Airtable Marketplace Status is "${input.asset.marketplaceStatus}". This is not an update of a published app.`);
  }
  for (const item of [...(input.action === 'update' ? [] : selectedProblems), ...derived.notes]) {
    if (requested.includes(item.field)) warnings.push(`${item.field}: ${item.message}`);
  }

  const adminUrl = adminListingEditUrl(input.listing.slug);
  return {
    schema_version: ADMIN_LISTING_SCHEMA_VERSION,
    action: input.action,
    admin_url: adminUrl,
    listing: {
      mrp_id: input.listing.mrpId,
      slug: input.listing.slug,
      status: input.listing.status,
      visibility: input.listing.visibility,
      is_live: input.listing.isLive,
    },
    fields,
    values,
    skipped,
    warnings,
    execute_boundary: BOUNDARY[input.action],
    how_to_run: [
      `Open ${adminUrl} while signed in to Webflow Admin.`,
      'Open the DevTools console, paste the whole console_script and press Enter.',
      input.action === 'update'
        ? 'Read the comparison table. Accept or refuse each field, then accept the final confirmation to send.'
        : input.action === 'fill'
          ? 'Read the result table, check the form values, then click Save in the form.'
          : 'Read the comparison table.',
    ],
    console_script: buildAdminListingScript(input.action, { slug: input.listing.slug, mrpId: input.listing.mrpId, fields, values }),
  };
}
