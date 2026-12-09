import { AirtableClientError } from './airtable.js';

/**
 * Server-side client for the key-authenticated Marketplace MRP write-back
 * route: PUT https://webflow.com/admin/api/mrp/airtable.
 *
 * Contract (entrypoints/server, webflow/webflow — updateMRPViaAirtable):
 * - Auth is `Authorization: Bearer <marketplace airtable API key>` only — no
 *   Okta session, no CSRF. The route exists to receive Airtable-automation
 *   calls, so it is safe to call from this worker's egress.
 * - Prod also requires `X-Requested-With: XMLHttpRequest`; without it the
 *   route returns the public HTML shell instead of JSON.
 * - Partial-update semantics: only fields present in the body are $set.
 * - `mrpId` is the MarketplaceResourceProfile _id; for TEMPLATE resources it
 *   equals the legacy Template _id shown at /admin/templates/<id>.
 * - Rate limit: 30 requests / 60s / IP. runValidators is on, so enum values
 *   must be exact.
 */

export interface MarketplaceAdminConfig {
  /** 128-char marketplace Airtable API key (worker secret). */
  apiKey?: string;
  /** Override for tests; defaults to https://webflow.com. */
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

/**
 * Body for POST /admin/api/mrp/airtable with resourceType TEMPLATE
 * (createNewMRPViaAirtable). Beyond the schema's required core fields, templates
 * also need price, support (email or url) and templateMetadata — enforced
 * server-side by validateMRPByType. price.value is in cents, like Template.cost.
 */
export interface MrpTemplateCreatePayload {
  name: string;
  displayName: string;
  description: string;
  resourceType: 'TEMPLATE';
  /** Site short name (the `<shortName>.webflow.io` slug). */
  siteSlug: string;
  price: { value: number; unit: 'USD' };
  support: { email?: string; url?: string };
  templateMetadata: {
    type: string;
    extDetailPageUrl?: string;
    extCategory?: string;
    extMainTag?: string;
  };
  thumbnailImage?: { url: string; altText: string };
}

export interface CreateMrpTemplateResult {
  /** New MRP _id — equals the legacy Template _id shown at /admin/templates/<id>. */
  templateId: string;
  adminUrl: string;
  /** Raw route response (the created MRP document). */
  response: unknown;
}

/** Sends one request to the MRP route. Shared by every caller so the key, headers and missing-key refusal live in one place. */
async function sendMrpRequest(
  config: MarketplaceAdminConfig,
  method: 'POST' | 'PUT',
  body: Record<string, unknown>,
): Promise<Response> {
  if (!config.apiKey) {
    throw new AirtableClientError(
      'MARKETPLACE_ADMIN_KEY_UNAVAILABLE',
      'The marketplace admin API key is not configured in this MCP runtime, so this Webflow write cannot run here.',
      503,
    );
  }

  const fetchFn = config.fetchFn ?? fetch;
  const baseUrl = (config.baseUrl ?? 'https://webflow.com').replace(/\/$/, '');
  return fetchFn(`${baseUrl}/admin/api/mrp/airtable`, {
    method,
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      // Required in prod: without it the route serves the public HTML shell.
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(body),
  });
}

async function callMrpRoute(
  config: MarketplaceAdminConfig,
  method: 'POST' | 'PUT',
  body: Record<string, unknown>,
  errorContext: Record<string, unknown>,
  failureCode: string,
): Promise<unknown> {
  const response = await sendMrpRequest(config, method, body);

  const rawText = await response.text();
  let parsed: unknown;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const message = typeof parsed === 'object' && parsed !== null ? String((parsed as { msg?: string; error?: string }).msg ?? (parsed as { error?: string }).error ?? '') : '';
    const code =
      response.status === 404
        ? 'MRP_NOT_FOUND'
        : response.status === 401 || response.status === 403
          ? 'MARKETPLACE_ADMIN_KEY_REJECTED'
          : response.status === 429
            ? 'MRP_ROUTE_RATE_LIMITED'
            : /already exists/i.test(message)
              ? 'TEMPLATE_ALREADY_EXISTS'
              : failureCode;
    throw new AirtableClientError(code, `${method} /admin/api/mrp/airtable failed with status ${response.status}.`, response.status, {
      ...errorContext,
      response: parsed ?? rawText.slice(0, 500),
    });
  }

  if (parsed === null && rawText.trimStart().startsWith('<')) {
    throw new AirtableClientError(
      'MRP_ROUTE_RETURNED_HTML',
      'The MRP route returned HTML instead of JSON — the write may not have been applied. Verify in Admin before retrying.',
      502,
      errorContext,
    );
  }

  return parsed;
}

/**
 * Creates the MRP + legacy Template for a site in one server-side call. The
 * route rejects a site that already has a Template ("already exists") and a
 * site with code components or Adobe Fonts.
 */
export async function createMrpTemplate(
  config: MarketplaceAdminConfig,
  payload: MrpTemplateCreatePayload,
): Promise<CreateMrpTemplateResult> {
  const response = await callMrpRoute(
    config,
    'POST',
    // The route requires visibility. It does not control template listings
    // (those come from the legacy Template + Marketplace CMS), so it is fixed
    // here and never surfaced to reviewers.
    { ...payload, visibility: 'PRIVATE' },
    { siteSlug: payload.siteSlug, name: payload.name },
    'MRP_CREATE_FAILED',
  );
  const templateId = typeof response === 'object' && response !== null ? String((response as { _id?: unknown })._id ?? '') : '';
  if (!/^[0-9a-f]{24}$/i.test(templateId)) {
    throw new AirtableClientError(
      'MRP_CREATE_RESPONSE_UNEXPECTED',
      'The MRP route returned 200 without a 24-hex _id. Check Admin for a partially created template before retrying.',
      502,
      { siteSlug: payload.siteSlug, response },
    );
  }
  return { templateId, adminUrl: `https://webflow.com/admin/templates/${templateId}`, response };
}

/**
 * Body for PUT /admin/api/mrp/airtable when finishing a template's Admin
 * fields (updateMRPViaAirtable). Partial update: only present fields are $set.
 * templateMetadata.extCategory/extMainTag land on the legacy Template only, so
 * readMrp does not return them. extMainTag has a 60 character limit on the route.
 */
export interface MrpTemplateUpdateFields {
  name?: string;
  displayName?: string;
  description?: string;
  price?: { value: number; unit: 'USD' };
  support?: { email?: string; url?: string };
  templateMetadata?: {
    type?: string;
    extDetailPageUrl?: string;
    extCategory?: string;
    extMainTag?: string;
  };
  thumbnailImage?: { url: string; altText: string };
}

export async function updateMrpTemplate(
  config: MarketplaceAdminConfig,
  mrpId: string,
  fields: MrpTemplateUpdateFields,
): Promise<unknown> {
  return callMrpRoute(config, 'PUT', { mrpId, ...fields }, { mrpId }, 'MRP_UPDATE_FAILED');
}

/**
 * Reads the stored MRP document back. The route has no GET; a PUT carrying
 * only mrpId changes nothing and returns the current document.
 */
export async function readMrp(config: MarketplaceAdminConfig, mrpId: string): Promise<Record<string, unknown> | null> {
  const response = await callMrpRoute(config, 'PUT', { mrpId }, { mrpId, readback: true }, 'MRP_READBACK_FAILED');
  return typeof response === 'object' && response !== null ? (response as Record<string, unknown>) : null;
}

const ROUTE_CHECK_TEXT_CAP = 4000;

export interface MrpRouteCheckAnswer {
  http_status: number;
  /** Parsed JSON, or the raw text capped at 4000 characters when the answer is not JSON. */
  body: unknown;
}

/**
 * Sends one request to the MRP route and returns the HTTP answer as data. A 400
 * or 404 is a result here, not an error: the route check reads what the route
 * says. Only the missing key refuses. Used by the owner-only route check.
 */
export async function mrpRouteCheck(
  config: MarketplaceAdminConfig,
  method: 'POST' | 'PUT',
  body: Record<string, unknown>,
): Promise<MrpRouteCheckAnswer> {
  const response = await sendMrpRequest(config, method, body);
  const rawText = await response.text();
  let parsed: unknown;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsed = rawText.slice(0, ROUTE_CHECK_TEXT_CAP);
  }
  return { http_status: response.status, body: parsed };
}
