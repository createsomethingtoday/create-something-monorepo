/**
 * Request bodies for the owner-only MRP route check
 * (template_review_mrp_route_check). Constant fields are fixed here; only the
 * name, site slug and support email come from the caller.
 */

export type MrpRouteCheckStep = 'fingerprint' | 'create' | 'archive';

export interface MrpRouteCheckRequest {
  method: 'POST' | 'PUT';
  body: Record<string, unknown>;
}

interface CreateInput {
  name: string;
  siteSlug: string;
  supportEmail: string;
}

function createBody({ name, siteSlug, supportEmail }: CreateInput, extCategory: string): Record<string, unknown> {
  return {
    name,
    displayName: name,
    description: 'Internal validation, do not publish',
    resourceType: 'TEMPLATE',
    siteSlug,
    visibility: 'PRIVATE',
    status: 'DRAFT',
    price: { value: 0, unit: 'USD' },
    support: { email: supportEmail },
    templateMetadata: { type: 'basic', extCategory, extMainTag: 'validation' },
  };
}

/** Fingerprint: an invalid category the route must reject. No thumbnail, so a new route answers 400 naming extCategory. */
export function buildFingerprintRequest(input: CreateInput): MrpRouteCheckRequest {
  return { method: 'POST', body: createBody(input, 'not-a-category') };
}

/** Create: a valid DRAFT, PRIVATE record. This one writes. */
export function buildCreateRequest(input: CreateInput): MrpRouteCheckRequest {
  return {
    method: 'POST',
    body: {
      ...createBody(input, 'Technology'),
      thumbnailImage: { url: 'https://placehold.co/800x1040.png', altText: 'validation' },
    },
  };
}

export function buildArchiveRequest(mrpId: string): MrpRouteCheckRequest {
  return { method: 'PUT', body: { mrpId, status: 'ARCHIVED' } };
}
