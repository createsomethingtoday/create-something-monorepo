import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { McpAgent } from 'agents/mcp';
import { enableTelemetry } from '@create-something/mcp-core';

import { misconfiguredResponse } from '../src/auth.js';
import { deploymentInfo, type VersionMetadataBinding } from '../src/deployment-info.js';
import { invocationMetadata } from '../src/invocation-metadata.js';
import { AirtableClient } from '../src/airtable.js';
import {
  cloudflareAccessServePath,
  isCloudflareAccessMcpPath,
  resolveCloudflareAccessRequest,
} from '../src/cloudflare-access.js';
import { DEFAULT_AIRTABLE_BASE_ID, TABLE_IDS } from '../src/schema.js';
import { validationConfigFromEnv } from '../src/validation.js';
import {
  buildProtectedResourceMetadata,
  parseAllowedEmails,
  resolveIdentityOAuthRequest,
} from '../src/oauth-access.js';
import { registerPrompts, SERVER_INSTRUCTIONS } from '../src/prompts.js';
import { registerResources } from '../src/resources.js';
import { parseBooleanFlag, resolveRuntimePolicy } from '../src/runtime-policy.js';
import {
  applyCommunityQueueAdmins,
  applyFeaturedCoordinators,
  applyReviewerAuthEmailAliases,
  parseReviewerDirectory,
  getReviewerProfileForAccount,
  getReviewerProfileForEmail,
} from '../src/reviewer-directory.js';
import { registerTools } from '../src/tools.js';
import { parseZendeskGroupId, ZendeskClient } from '../src/zendesk.js';
import { buildPlagiarismCaseStore } from '../src/plagiarism-notices.js';
import { buildCreatorBanReader } from '../src/plagiarism-standing.js';
import { buildReviewCommentsClient } from '../src/review-comments.js';
import { handleThumbnailProxyRequest, THUMBNAIL_PROXY_PATH } from '../src/thumbnail-proxy.js';
import {
  buildScreenshotViewUrl,
  handleScreenshotViewRequest,
  SCREENSHOT_VIEW_PATH,
  SCREENSHOT_VIEW_TTL_SECONDS,
} from '../src/screenshot-view.js';
import {
  buildScreenshotGalleryUrl,
  handleScreenshotGalleryRequest,
  SCREENSHOT_GALLERY_PATH,
  type ScreenshotGalleryManifest,
} from '../src/screenshot-gallery.js';
import type { CommunityQueueBinding } from '../src/community-queue.js';
import type { CapturedScreenshot, PublishedScreenshotRef } from '../src/published-site-screenshots.js';
import { createBrowserRenderingScreenshotExecutor } from './screenshot-capture.js';
import {
  buildThumbnailOptionsGalleryUrl,
  handleThumbnailOptionsGalleryRequest,
  THUMBNAIL_OPTIONS_GALLERY_PATH,
} from '../src/thumbnail-options-gallery.js';
import type { ThumbnailGalleryManifest } from '../src/thumbnail-options.js';
import { createBrowserRenderingThumbnailExecutor } from './thumbnail-options-capture.js';
import { capturePolicyModeFrom } from '../src/capture-network-policy.js';
import { createHttpIdentityVerifier, parseIdentityGateSettings } from '../src/identity-gate.js';

interface Env {
  MCP_OBJECT: DurableObjectNamespace;
  /** Cloudflare version metadata binding (wrangler.toml [version_metadata]). */
  CF_VERSION_METADATA?: VersionMetadataBinding;
  BROWSER?: Fetcher;
  SCREENSHOTS_KV?: KVNamespace;
  TELEMETRY_DB?: D1Database;
  MCP_ACCOUNT_ID?: string;
  MCP_API_KEY?: string;
  AIRTABLE_API_KEY?: string;
  AIRTABLE_BASE_ID?: string;
  REVIEWER_DIRECTORY_JSON?: string;
  REVIEWER_AUTH_EMAIL_ALIASES_JSON?: string;
  FEATURED_COORDINATOR_ACCOUNT_IDS?: string;
  /** Account IDs that may run every step of template_review_mrp_route_check (owner-only). Unset: nobody. */
  MRP_ROUTE_CHECK_ACCOUNT_IDS?: string;
  /** Account IDs that may run only the "fingerprint" step of template_review_mrp_route_check. Unset: nobody extra. */
  MRP_ROUTE_FINGERPRINT_ACCOUNT_IDS?: string;
  /** Identity-pass approval gate. Mode off | shadow | enforce (default off). */
  IDENTITY_GATE_MODE?: string;
  /** ISO date. Profiles made on or after it are gated. No value: the gate never applies. */
  IDENTITY_GATE_START_DATE?: string;
  /** allow_and_log | refuse (default refuse): what an approval does when the verification service errors or times out. */
  IDENTITY_GATE_SERVICE_DOWN?: string;
  /** Base URL of the creator verification service (HTTPS). Empty: the draft default in src/identity-gate.ts. */
  CREATOR_VERIFICATION_URL?: string;
  /** Bearer key for the verification service. Worker secret: wrangler secret put CREATOR_VERIFICATION_KEY. */
  CREATOR_VERIFICATION_KEY?: string;
  /** Directory account IDs that may write to the community response queue. */
  COMMUNITY_QUEUE_ADMIN_ACCOUNT_IDS?: string;
  /** Service binding to the creator MCP's private QueueApi entrypoint. */
  COMMUNITY_QUEUE?: CommunityQueueBinding;
  CS_IDENTITY_ISSUER?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  OAUTH_ALLOWED_EMAIL_DOMAIN?: string;
  OAUTH_ALLOWED_EMAILS?: string;
  WEBFLOW_TEMPLATE_VALIDATION_WORKER_URL?: string;
  GSAP_VALIDATION_WORKER_URL?: string;
  /** Secret. The validation worker's VALIDATOR_READ_KEY, for the latest-result lookup. Unset = no key is sent. */
  VALIDATOR_READ_KEY?: string;
  /** Secret. The GSAP worker's GSAP_CALLER_KEY, so its start limit does not count reviewer runs. Unset = no key is sent. */
  GSAP_CALLER_KEY?: string;
  TEMPLATE_REVIEW_VALIDATION_TIMEOUT_MS?: string;
  E2B_API_KEY?: string;
  E2B_BROWSER_TEMPLATE?: string;
  /** The network policy of the captures. Not set = enforce. "report" lets every request through and counts; "off" turns the policy off. */
  CAPTURE_NETWORK_POLICY?: string;
  TEMPLATE_REVIEW_ENVIRONMENT?: string;
  TEMPLATE_REVIEW_FORCE_READ_ONLY?: string;
  WORKER_PUBLIC_ORIGIN?: string;
  MARKETPLACE_ADMIN_API_KEY?: string;
  /** Zendesk API token (secret via `wrangler secret put`) — enables the ticket thread/search/status/follow-up tools. */
  ZENDESK_API_TOKEN?: string;
  /** Validator admin token (secret) — enables template_review_get_stored_validator_runs. */
  VALIDATOR_ADMIN_TOKEN?: string;
  VALIDATOR_RUNS_URL?: string;
  ZENDESK_API_EMAIL?: string;
  ZENDESK_SUBDOMAIN?: string;
  /** Zendesk group that owns Marketplace review tickets; search default + status-write boundary. */
  MARKETPLACE_ZENDESK_GROUP_ID?: string;
  /** Review comments service origin (repo webflow/marketplace-review-comments, Webflow Cloud). With REVIEW_COMMENTS_API_KEY, enables the review comment tools. */
  REVIEW_COMMENTS_URL?: string;
  /** This MCP's reviewer-scoped key from the comments Worker's CALLER_KEYS (secret). */
  REVIEW_COMMENTS_API_KEY?: string;
  /** "airtable" when the Airtable automation sends decision feedback for templates; unset = this MCP sends it. */
  REVIEW_COMMENTS_DECISIONS?: string;
  /** Airtable token for the plagiarism case base only (secret): records read and write on that base. Unset = AIRTABLE_API_KEY. */
  PLAGIARISM_CASES_API_KEY?: string;
  /** Airtable base of the plagiarism case table; unset = Asset Operations Scratch. The token of the case tools must reach it. */
  PLAGIARISM_CASES_BASE_ID?: string;
  /** Plagiarism case table; unset = "DMCA & Plagirism". */
  PLAGIARISM_CASES_TABLE_ID?: string;
  /** Synced template table that a case links, in the same base; unset = "🏗️Templates Sync". */
  PLAGIARISM_TEMPLATES_TABLE_ID?: string;
  /**
   * The date the plagiarism repeat rule took effect (YYYY-MM-DD). Unset = the rule is not in effect: a creator's
   * standing informs the reviewer and reports no action as due.
   */
  PLAGIARISM_REPEAT_RULE_FROM?: string;
  /** cms:write site token for the Marketplace site (secret) — enables delist/relist. Infisical dev /webflow/template-marketplace TEMPLATE_MARKETPLACE. */
  MARKETPLACE_CMS_TOKEN?: string;
}

type RequestProps = {
  accountId?: string;
  email?: string;
  name?: string | null;
  scopes?: string[];
  authMode?: 'legacy' | 'oauth';
};

export class WebflowTemplateReviewMCP extends McpAgent<Env, unknown, RequestProps> {
  server = new McpServer(
    {
      name: 'webflow-template-review-mcp',
      version: '1.0.0',
    },
    { instructions: SERVER_INSTRUCTIONS },
  );

  async init() {
    if (this.env.TELEMETRY_DB) {
      enableTelemetry(
        this.server,
        this.env.TELEMETRY_DB as unknown as Parameters<typeof enableTelemetry>[1],
        'webflow-template-review-mcp',
        () => this.props?.accountId ?? this.env.MCP_ACCOUNT_ID?.trim() ?? 'operator',
        undefined,
        { invocationMetadata: (info) => invocationMetadata(info, deploymentInfo(this.env.CF_VERSION_METADATA).version_id) },
      );
    }

    const getClient = () => {
      if (!this.env.AIRTABLE_API_KEY) {
        throw new Error('Missing AIRTABLE_API_KEY environment variable.');
      }
      return new AirtableClient({
        apiKey: this.env.AIRTABLE_API_KEY,
        baseId: this.env.AIRTABLE_BASE_ID ?? DEFAULT_AIRTABLE_BASE_ID,
      });
    };

    const reviewerDirectory = resolveReviewerDirectory(this.env);
    const getReviewer = () => {
      if (this.props?.authMode === 'oauth') {
        return getReviewerProfileForEmail(reviewerDirectory, this.props?.email ?? null);
      }
      return getReviewerProfileForAccount(reviewerDirectory, this.props?.accountId ?? null);
    };

    const zendesk = buildZendesk(this.env);
    const reviewComments = buildReviewCommentsClient(this.env.REVIEW_COMMENTS_URL, this.env.REVIEW_COMMENTS_API_KEY);

    const runtimePolicy = resolveRuntimePolicy({
      authMode: this.props?.authMode,
      scopes: this.props?.scopes,
      forceReadOnly: parseBooleanFlag(this.env.TEMPLATE_REVIEW_FORCE_READ_ONLY),
    });

    registerResources(this.server, getClient, getReviewer);
    registerTools(
      this.server,
      getClient,
      getReviewer,
      {
        ...validationConfigFromEnv(this.env),
        storedRuns: { runsUrl: this.env.VALIDATOR_RUNS_URL, adminToken: this.env.VALIDATOR_ADMIN_TOKEN },
        sandboxExecution: {
          apiKey: this.env.E2B_API_KEY,
          template: this.env.E2B_BROWSER_TEMPLATE,
        },
        adminExecute: {
          publicOrigin: this.env.WORKER_PUBLIC_ORIGIN,
          thumbnailProxySecret: this.env.AIRTABLE_API_KEY,
        },
        marketplaceAdmin: {
          apiKey: this.env.MARKETPLACE_ADMIN_API_KEY,
        },
        mrpRouteCheck: { accountIds: this.env.MRP_ROUTE_CHECK_ACCOUNT_IDS, fingerprintAccountIds: this.env.MRP_ROUTE_FINGERPRINT_ACCOUNT_IDS },
        identityGate: {
          settings: parseIdentityGateSettings(this.env),
          verifier: createHttpIdentityVerifier({ baseUrl: this.env.CREATOR_VERIFICATION_URL, secret: this.env.CREATOR_VERIFICATION_KEY }),
        },
        getZendeskClient: () => zendesk,
        getReviewCommentsClient: () => reviewComments,
        getDeployment: () => deploymentInfo(this.env.CF_VERSION_METADATA),
        decisionFeedbackByAutomation: this.env.REVIEW_COMMENTS_DECISIONS === 'airtable',
        marketplaceCms: { siteToken: this.env.MARKETPLACE_CMS_TOKEN },
        communityQueue: { getBinding: () => this.env.COMMUNITY_QUEUE ?? null },
        getPlagiarismCaseStore: () =>
          buildPlagiarismCaseStore({
            apiKey: this.env.AIRTABLE_API_KEY,
            casesApiKey: this.env.PLAGIARISM_CASES_API_KEY,
            baseId: this.env.PLAGIARISM_CASES_BASE_ID,
            tableId: this.env.PLAGIARISM_CASES_TABLE_ID,
            templatesTableId: this.env.PLAGIARISM_TEMPLATES_TABLE_ID,
          }),
        getCreatorBans: () => buildCreatorBanReader({ apiKey: this.env.AIRTABLE_API_KEY }),
        plagiarismRepeatRuleFrom: this.env.PLAGIARISM_REPEAT_RULE_FROM,
        ...(this.env.BROWSER
          ? {
              screenshotCapture: {
                executor: createBrowserRenderingScreenshotExecutor(
                  this.env.BROWSER as unknown as Parameters<typeof createBrowserRenderingScreenshotExecutor>[0],
                  capturePolicyModeFrom(this.env.CAPTURE_NETWORK_POLICY),
                ),
                publishScreenshot: createScreenshotPublisher(this.env),
                publishGallery: createGalleryPublisher(this.env),
              },
              thumbnailOptions: {
                executor: createBrowserRenderingThumbnailExecutor(
                  this.env.BROWSER as unknown as Parameters<typeof createBrowserRenderingThumbnailExecutor>[0],
                  capturePolicyModeFrom(this.env.CAPTURE_NETWORK_POLICY),
                ),
                publishFile: createScreenshotPublisher(this.env),
                publishGallery: createThumbnailGalleryPublisher(this.env),
              },
            }
          : {}),
      },
      {
        allowWrites: runtimePolicy.allowWrites,
        ...(runtimePolicy.queueReadOnly ? { allowedToolNames: new Set(['template_review_list_queue']) } : {}),
      },
    );
    registerPrompts(this.server);
  }
}

function buildZendesk(env: Env): ZendeskClient | null {
  if (!env.ZENDESK_API_TOKEN || !env.ZENDESK_API_EMAIL) return null;
  return new ZendeskClient({
    subdomain: env.ZENDESK_SUBDOMAIN ?? 'webflow2579',
    email: env.ZENDESK_API_EMAIL,
    apiToken: env.ZENDESK_API_TOKEN,
    marketplaceGroupId: parseZendeskGroupId(env.MARKETPLACE_ZENDESK_GROUP_ID),
  });
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept, Mcp-Session-Id',
};

const JSON_HEADERS = { 'Content-Type': 'application/json', ...CORS_HEADERS };

function isMcpPath(pathname: string): boolean {
  return (
    pathname === '/mcp' || pathname.startsWith('/mcp/') || pathname === '/sse' || pathname.startsWith('/sse/')
  );
}

function isLegacyBearer(request: Request, env: Env): boolean {
  if (!env.MCP_API_KEY) return false;
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return false;
  return authHeader.slice('Bearer '.length).trim() === env.MCP_API_KEY;
}

function allowedDomain(env: Env): string {
  return (env.OAUTH_ALLOWED_EMAIL_DOMAIN ?? 'webflow.com').trim().toLowerCase();
}

function resolveReviewerDirectory(
  env: Pick<
    Env,
    | 'REVIEWER_DIRECTORY_JSON'
    | 'REVIEWER_AUTH_EMAIL_ALIASES_JSON'
    | 'FEATURED_COORDINATOR_ACCOUNT_IDS'
    | 'COMMUNITY_QUEUE_ADMIN_ACCOUNT_IDS'
  >,
) {
  return applyCommunityQueueAdmins(
    applyFeaturedCoordinators(
      applyReviewerAuthEmailAliases(
        parseReviewerDirectory(env.REVIEWER_DIRECTORY_JSON),
        env.REVIEWER_AUTH_EMAIL_ALIASES_JSON,
      ),
      env.FEATURED_COORDINATOR_ACCOUNT_IDS,
    ),
    env.COMMUNITY_QUEUE_ADMIN_ACCOUNT_IDS,
  );
}

/**
 * Stores a capture in KV and mints the signed link a reviewer can open in a
 * browser (claude.ai does not render MCP image content for the human).
 * Returns null when storage or signing prerequisites are absent so the tool
 * still works inline-only.
 */
function createScreenshotPublisher(
  env: Pick<Env, 'SCREENSHOTS_KV' | 'WORKER_PUBLIC_ORIGIN' | 'AIRTABLE_API_KEY'>,
): (screenshot: Pick<CapturedScreenshot, 'data'> & { mime_type: string }) => Promise<PublishedScreenshotRef | null> {
  return async (screenshot) => {
    const kv = env.SCREENSHOTS_KV;
    const origin = env.WORKER_PUBLIC_ORIGIN?.trim();
    const secret = env.AIRTABLE_API_KEY;
    if (!kv || !origin || !secret) return null;
    const id = crypto.randomUUID();
    const bytes = Uint8Array.from(atob(screenshot.data), (char) => char.charCodeAt(0));
    await kv.put(`shot:${id}`, bytes.buffer as ArrayBuffer, {
      expirationTtl: SCREENSHOT_VIEW_TTL_SECONDS,
      metadata: { mimeType: screenshot.mime_type },
    });
    return { id, view_url: await buildScreenshotViewUrl({ origin, secret, id }) };
  };
}

/**
 * Stores the gallery manifest and mints the one signed link that renders
 * every capture on a single page. Same TTL as the screenshot bytes.
 */
function createGalleryPublisher(
  env: Pick<Env, 'SCREENSHOTS_KV' | 'WORKER_PUBLIC_ORIGIN' | 'AIRTABLE_API_KEY'>,
): (manifest: ScreenshotGalleryManifest) => Promise<string | null> {
  return async (manifest) => {
    const kv = env.SCREENSHOTS_KV;
    const origin = env.WORKER_PUBLIC_ORIGIN?.trim();
    const secret = env.AIRTABLE_API_KEY;
    if (!kv || !origin || !secret || manifest.screenshots.length === 0) return null;
    const id = crypto.randomUUID();
    await kv.put(`gallery:${id}`, JSON.stringify(manifest), {
      expirationTtl: SCREENSHOT_VIEW_TTL_SECONDS,
    });
    return buildScreenshotGalleryUrl({ origin, secret, id });
  };
}

/** Stores the thumbnail options manifest and mints the one signed gallery link. Same TTL as the files. */
function createThumbnailGalleryPublisher(
  env: Pick<Env, 'SCREENSHOTS_KV' | 'WORKER_PUBLIC_ORIGIN' | 'AIRTABLE_API_KEY'>,
): (manifest: ThumbnailGalleryManifest) => Promise<string | null> {
  return async (manifest) => {
    const kv = env.SCREENSHOTS_KV;
    const origin = env.WORKER_PUBLIC_ORIGIN?.trim();
    const secret = env.AIRTABLE_API_KEY;
    if (!kv || !origin || !secret || manifest.files.length === 0) return null;
    const id = crypto.randomUUID();
    await kv.put(`thumbs:${id}`, JSON.stringify(manifest), { expirationTtl: SCREENSHOT_VIEW_TTL_SECONDS });
    return buildThumbnailOptionsGalleryUrl({ origin, secret, id });
  };
}

function unauthorized(origin: string, message: string, resourcePath = '/mcp'): Response {
  const resourceMetadata = resourcePath === '/mcp'
    ? `${origin}/.well-known/oauth-protected-resource`
    : `${origin}/.well-known/oauth-protected-resource${resourcePath}`;
  return new Response(JSON.stringify({ ok: false, error: { code: 'UNAUTHORIZED', message } }), {
    status: 401,
    headers: {
      ...JSON_HEADERS,
      'WWW-Authenticate': `Bearer resource_metadata="${resourceMetadata}"`,
    },
  });
}

function forbidden(message: string): Response {
  return new Response(JSON.stringify({ ok: false, error: { code: 'FORBIDDEN', message } }), {
    status: 403,
    headers: JSON_HEADERS,
  });
}

function identityIssuer(env: Env): string {
  return env.CS_IDENTITY_ISSUER?.trim().replace(/\/+$/, '') ?? '';
}

async function authenticateWithIdentity(
  request: Request,
  env: Env,
  origin: string,
): Promise<{ props: RequestProps } | Response> {
  const issuer = identityIssuer(env);
  if (!issuer) {
    return misconfiguredResponse('CREATE SOMETHING Identity is not configured (CS_IDENTITY_ISSUER missing).');
  }

  const result = await resolveIdentityOAuthRequest({
    request,
    issuer,
    expectedResource: `${origin}/mcp`,
    allowedDomain: allowedDomain(env),
    allowedEmails: parseAllowedEmails(env.OAUTH_ALLOWED_EMAILS),
    directory: resolveReviewerDirectory(env),
    fetch,
  });
  if (result.ok === false) {
    if (result.status === 401) return unauthorized(origin, result.message);
    if (result.status === 403) return forbidden(result.message);
    return misconfiguredResponse(result.message);
  }

  return {
    props: {
      authMode: 'oauth',
      accountId: result.accountId,
      email: result.email,
      name: result.name,
      scopes: result.scopes,
    },
  };
}

async function authenticateWithCloudflareAccess(
  request: Request,
  env: Env,
  origin: string,
): Promise<{ props: RequestProps } | Response> {
  const result = await resolveCloudflareAccessRequest({
    request,
    teamDomain: env.CF_ACCESS_TEAM_DOMAIN ?? '',
    audience: env.CF_ACCESS_AUD ?? '',
    allowedDomain: allowedDomain(env),
    allowedEmails: parseAllowedEmails(env.OAUTH_ALLOWED_EMAILS),
    directory: resolveReviewerDirectory(env),
  });
  if (result.ok === false) {
    if (result.status === 401) return unauthorized(origin, result.message, '/access/mcp');
    if (result.status === 403) return forbidden(result.message);
    return misconfiguredResponse(result.message);
  }

  return {
    props: {
      authMode: 'oauth',
      accountId: result.accountId,
      email: result.email,
      name: result.name,
      scopes: result.scopes,
    },
  };
}

function protectedResourceResponse(env: Env, origin: string, resourcePath: string): Response {
  const authorizationServer = identityIssuer(env);
  if (!authorizationServer) {
    return misconfiguredResponse('CS_IDENTITY_ISSUER is missing; cannot advertise the authorization server.');
  }
  const runtimePolicy = resolveRuntimePolicy({
    forceReadOnly: parseBooleanFlag(env.TEMPLATE_REVIEW_FORCE_READ_ONLY),
  });
  return new Response(
    JSON.stringify(buildProtectedResourceMetadata({
      resourceOrigin: origin,
      resourcePath,
      authorizationServer,
      scopesSupported: runtimePolicy.scopesSupported,
    }), null, 2),
    { headers: JSON_HEADERS },
  );
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    // RFC 9728 discovery for MCP clients (claude.ai fetches this after a 401).
    if (url.pathname === '/.well-known/oauth-protected-resource') {
      return protectedResourceResponse(env, url.origin, '/mcp');
    }
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource/')) {
      const resourcePath = url.pathname.slice('/.well-known/oauth-protected-resource'.length);
      // Cloudflare Access owns discovery for the dedicated Managed OAuth
      // resource. Reaching this origin branch means the edge application is
      // absent or mis-scoped; never advertise the Identity server for it.
      if (isCloudflareAccessMcpPath(resourcePath)) {
        return new Response('Not found', { status: 404, headers: CORS_HEADERS });
      }
      return protectedResourceResponse(env, url.origin, resourcePath);
    }

    if (isCloudflareAccessMcpPath(url.pathname)) {
      const basePath = cloudflareAccessServePath(url.pathname);
      const serve = basePath === '/access/sse'
        ? WebflowTemplateReviewMCP.serveSSE('/access/sse')
        : WebflowTemplateReviewMCP.serve('/access/mcp');
      const result = await authenticateWithCloudflareAccess(request, env, url.origin);
      if (result instanceof Response) return result;
      return serve.fetch(request, env, { ...ctx, props: result.props });
    }

    if (isMcpPath(url.pathname)) {
      const basePath = url.pathname.startsWith('/sse') ? '/sse' : '/mcp';
      const serve = basePath === '/sse'
        ? WebflowTemplateReviewMCP.serveSSE('/sse')
        : WebflowTemplateReviewMCP.serve('/mcp');

      // Legacy hub-bridge path: shared MCP_API_KEY bearer with identity
      // supplied by the trusted bridge via x-mcp-account-id.
      if (isLegacyBearer(request, env)) {
        const accountId = request.headers.get('x-mcp-account-id') ?? request.headers.get('x-hub-account-id');
        return serve.fetch(request, env, {
          ...ctx,
          props: {
            authMode: 'legacy' as const,
            ...(accountId ? { accountId } : {}),
          },
        });
      }

      // Everyone else authenticates through CREATE SOMETHING Identity.
      const result = await authenticateWithIdentity(request, env, url.origin);
      if (result instanceof Response) return result;
      return serve.fetch(request, env, { ...ctx, props: result.props });
    }

    // Signed image proxy for Admin execute scripts: re-resolves Airtable
    // attachment bytes fresh (Airtable URLs expire ~2h) with permissive CORS
    // so scripts running on https://webflow.com can fetch them. HMAC-gated —
    // only URLs minted by the prepare tools verify. See src/thumbnail-proxy.ts.
    // Signed, short-lived screenshot links for human reviewers. HMAC-gated —
    // only URLs minted by the capture tool verify. See src/screenshot-view.ts.
    if (url.pathname === SCREENSHOT_VIEW_PATH) {
      if (request.method !== 'GET') {
        return new Response('Method not allowed', { status: 405, headers: CORS_HEADERS });
      }
      return handleScreenshotViewRequest(url, {
        secret: env.AIRTABLE_API_KEY,
        getScreenshot: async (id) => {
          const kv = env.SCREENSHOTS_KV;
          if (!kv) return null;
          const stored = await kv.getWithMetadata<{ mimeType?: string }>(`shot:${id}`, 'arrayBuffer');
          if (!stored.value) return null;
          return { bytes: stored.value, mimeType: stored.metadata?.mimeType ?? 'image/jpeg' };
        },
      });
    }

    // Single-page gallery over a set of stored captures. HMAC-gated — only
    // URLs minted by the capture tool verify. See src/screenshot-gallery.ts.
    if (url.pathname === SCREENSHOT_GALLERY_PATH) {
      if (request.method !== 'GET') {
        return new Response('Method not allowed', { status: 405, headers: CORS_HEADERS });
      }
      const secret = env.AIRTABLE_API_KEY;
      return handleScreenshotGalleryRequest(url, {
        secret,
        getManifest: async (id) => {
          const kv = env.SCREENSHOTS_KV;
          if (!kv) return null;
          const raw = await kv.get(`gallery:${id}`);
          if (!raw) return null;
          try {
            return JSON.parse(raw) as ScreenshotGalleryManifest;
          } catch {
            return null;
          }
        },
        buildImageUrl: (screenshotId) =>
          buildScreenshotViewUrl({
            origin: env.WORKER_PUBLIC_ORIGIN?.trim() || url.origin,
            secret: secret ?? '',
            id: screenshotId,
          }),
      });
    }

    // One page with every thumbnail option of a run. HMAC-gated, about 1 hour.
    // See src/thumbnail-options-gallery.ts.
    if (url.pathname === THUMBNAIL_OPTIONS_GALLERY_PATH) {
      if (request.method !== 'GET') {
        return new Response('Method not allowed', { status: 405, headers: CORS_HEADERS });
      }
      return handleThumbnailOptionsGalleryRequest(url, {
        secret: env.AIRTABLE_API_KEY,
        origin: env.WORKER_PUBLIC_ORIGIN?.trim() || url.origin,
        getManifest: async (id) => {
          const kv = env.SCREENSHOTS_KV;
          if (!kv) return null;
          const raw = await kv.get(`thumbs:${id}`);
          if (!raw) return null;
          try {
            return JSON.parse(raw) as ThumbnailGalleryManifest;
          } catch {
            return null;
          }
        },
      });
    }

    if (url.pathname === THUMBNAIL_PROXY_PATH) {
      if (request.method !== 'GET') {
        return new Response('Method not allowed', { status: 405, headers: CORS_HEADERS });
      }
      const airtableApiKey = env.AIRTABLE_API_KEY;
      const client = airtableApiKey
        ? new AirtableClient({ apiKey: airtableApiKey, baseId: env.AIRTABLE_BASE_ID ?? DEFAULT_AIRTABLE_BASE_ID })
        : null;
      return handleThumbnailProxyRequest(url, {
        secret: airtableApiKey,
        getThumbnails: (assetId) =>
          client ? client.getAssetThumbnails(assetId) : Promise.resolve(null),
      });
    }

    if (url.pathname === '/' || url.pathname === '/health') {
      const runtimePolicy = resolveRuntimePolicy({
        forceReadOnly: parseBooleanFlag(env.TEMPLATE_REVIEW_FORCE_READ_ONLY),
      });
      return new Response(
        JSON.stringify(
          {
            name: 'webflow-template-review-mcp',
            version: '1.0.0',
            description:
              'Webflow Template Review MCP — Airtable-scoped review workflows for template Assets + Asset Versions',
            environment: env.TEMPLATE_REVIEW_ENVIRONMENT?.trim() || 'production',
            deployment: deploymentInfo(env.CF_VERSION_METADATA),
            readOnly: !runtimePolicy.allowWrites,
            auth: {
              modes: {
                oauth: {
                  flow: 'OAuth 2.1 + PKCE with Dynamic Client Registration (CREATE SOMETHING Identity)',
                  authorizationServer: identityIssuer(env) || null,
                  configured: Boolean(identityIssuer(env)),
                  discovery: '/.well-known/oauth-protected-resource',
                  scopes: runtimePolicy.scopesSupported,
                },
                cloudflareAccess: {
                  flow: 'Cloudflare Access Managed OAuth with a signed application assertion',
                  endpoint: '/access/mcp',
                  teamDomain: env.CF_ACCESS_TEAM_DOMAIN?.trim().replace(/\/+$/, '') || null,
                  audienceConfigured: Boolean(env.CF_ACCESS_AUD?.trim()),
                  configured: Boolean(env.CF_ACCESS_TEAM_DOMAIN?.trim() && env.CF_ACCESS_AUD?.trim()),
                  scopes: runtimePolicy.scopesSupported,
                },
                legacy: {
                  flow: 'Shared bearer token (hub bridges only)',
                  header: 'Authorization: Bearer <MCP_API_KEY>',
                  configured: Boolean(env.MCP_API_KEY),
                },
              },
            },
            endpoints: { mcp: '/mcp', sse: '/sse', managedOAuthMcp: '/access/mcp' },
            scope: 'templates-only',
            tables: TABLE_IDS,
          },
          null,
          2,
        ),
        { headers: JSON_HEADERS },
      );
    }

    return new Response('Not found', { status: 404, headers: CORS_HEADERS });
  },
};
