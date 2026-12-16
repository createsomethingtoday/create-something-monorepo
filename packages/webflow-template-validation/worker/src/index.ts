/**
 * Webflow Way Validator - Unified Cloudflare Worker
 *
 * Endpoints:
 * - /api/validate: Designer validation
 * - /validate: Enhanced crawl validation
 * - /validate/assets: Batched asset validation
 * - /app-validator/review/*: Async validation with SSE progress
 * - /app-validator/snippet/*: Bridge install + token lifecycle
 */

import { validateAssets, validateAssetBatch } from './validators/asset-validator';
import {
	deriveCollectionMetadata,
	deriveEnhancedValidation,
	enhanceValidationResults,
	type CanvasAccessibilityResult
} from '../../shared/designer-enhancements';
import { normalizePagePath } from '../../shared/page-slugs';
import { validateContent } from './validators/content-validator';
import { checkUnusedStylesByPreviewLink, parsePreviewLink, unusedStylesPolicyFromEnv } from './validators/designer-unused-styles';
import { validateAccessibility } from './validators/accessibility-validator';
import { validateDesignerData } from './validators/designer-validator';
import { variableShareBlockFromEnv } from './validators/variable-share';
import { designerAltTextBlockFromEnv } from './validators/designer-alt-text';
import { validateInteractions, type CmsTemplateHint } from './validators/interactions-validator';
import { validateCustomCode } from './validators/custom-code-validator';
import { RENDERING_CATEGORY, summarizeRendering, type RenderingAnalysisResult } from './validators/rendering-validator';
import { validateRendering } from './utils/browser-rendering';
import { capturePolicyModeFrom } from '../../../webflow-template-review-mcp/src/capture-network-policy';
import type { BrowserWorker } from '@cloudflare/puppeteer';
import { fetchHTML } from './utils/fetch-utils';
import { Langfuse } from 'langfuse';
import {
	ValidationRequest,
	ValidationResponse,
	DesignerData,
	AssetBatchRequest,
	AssetBatchResponse,
	AssetAnalysisResult,
	ContentAnalysisResult,
	AccessibilityAnalysisResult,
	AccessibilityAudit,
	ReviewStartRequest,
	ReviewStartResponse,
	ReviewStatusResponse,
	SnippetInstallRequest,
	SnippetInstallResponse,
	SnippetStatusResponse,
	SnippetRotateTokenRequest,
	OauthSiteAccessEvidence,
	ValidationRunScope,
	ValidationSubmitRequest,
	ValidationSubmitResponse
} from './types';
import { READ_KEY_HEADER, SITE_TOKEN_HEADER, describeLatestCaller, parseLatestAccessPolicy, readKeyMatches } from './latest-access';
import { readRequestSource } from './gateway';
import { normalizePublishedHost, verifyOauthSiteAccess } from './utils/oauth-site-evidence';
import { readLastPublishedAt } from '../../shared/published-freshness';
import { parseCategories } from './reply-gate-categories';
import { compareVersions } from './version-compare';
import { STORED_CATEGORY_LIMIT, buildAnswer, evaluateReplyGate, parseMinRuleset, parsePolicy, parseUntagged, type ReplyGateAnswer } from './reply-gate';

const REVIEW_SNIPPET_VERSION = '0.3.0';
const WORKER_VERSION = '2.37.0';

/**
 * Oldest Template CLI that may record a result. Part of the rules run inside
 * the CLI, so an old install must update before its result counts. Raise this
 * when a CLI release changes what a pass means.
 */
const MIN_TEMPLATE_CLI_VERSION = '0.3.0';
const TEMPLATE_CLI_VERSION_HEADER = 'X-Template-Cli-Version';
const TEMPLATE_CLI_PACKAGE_PATH = '/cli/wf-template-validate.tgz';

/** Validation runs one network address may start in one window. */
const VALIDATION_START_LIMIT = 10;
const VALIDATION_START_WINDOW_MS = 60_000;

/** A Template CLI record must name a validation run that finished at most this long ago. */
const CLI_RECORD_MAX_JOB_AGE_MS = 30 * 60_000;
const STYLE_GUIDE_EXCLUDED_SLUGS = ['/style-guide', '/styleguide'];
/**
 * Webflow utility pages at fixed paths that the main content crawl may not
 * analyze: the 404 page, the password page, site search, and the ecommerce
 * flow pages. Measured on published templates: /404 answers 200 on some sites
 * and 404 on others, and the other pages never load as normal pages. The
 * worker audits /404 and /401 itself in its utility-page audit, which accepts
 * their error status. A run must still name these pages, but they need not be
 * in its list of analyzed pages.
 */
const UTILITY_PAGES_WITHOUT_CONTENT = ['/404', '/401', '/search', '/checkout', '/paypal-checkout', '/order-confirmation'];
const REVIEW_SNIPPET_MARKER = '__wf_review_snippet_v1';
const REVIEW_SNIPPET_ASSET_PATH = '/app-validator/snippet/review.js';
const REVIEW_JOB_RETENTION_MS = 30 * 60 * 1000;
const REVIEW_JOB_EVENT_LIMIT = 250;
const DEFAULT_LANGFUSE_HOST = 'https://us.cloud.langfuse.com';
const AIRTABLE_BASE_ID = 'appMoIgXMTTTNIc3p';
const AIRTABLE_TABLE_ID = 'tblRwzpWoLgE9MrUm';
const DEFAULT_SUBMISSION_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_SUBMISSION_MAX = 6;
const SUBMISSION_BURST_WINDOW_MS = 90 * 1000;
const SUBMISSION_BURST_THRESHOLD = 3;
const SUBMISSION_CLIENT_CHURN_THRESHOLD = 3;
const BRIDGE_USAGE_INDEX_STATE_KEY = 'bridge-usage-index';
const BRIDGE_USAGE_SCHEMA_VERSION = 'validator_bridge_usage_index.v0.1';
const BRIDGE_USAGE_MAX_RECORDS = 1000;
const BRIDGE_USAGE_DEFAULT_LIMIT = 50;
const BRIDGE_USAGE_MAX_LIMIT = 250;
const encoder = new TextEncoder();
let langfuseClient: Langfuse | null = null;
let langfuseClientKey: string | null = null;

const TERMINAL_STATUSES = new Set<ReviewStatusResponse['status']>([
	'completed',
	'failed',
	'cancelled'
]);

const ALLOWED_ORIGIN_PATTERNS = [
	/^https:\/\/([a-z0-9-]+\.)*webflow\.com$/i,
	/^https:\/\/([a-z0-9-]+\.)*webflow\.io$/i,
	/^https:\/\/([a-z0-9-]+\.)*webflow-ext\.com$/i,
	/^https?:\/\/localhost(?::\d+)?$/i,
	/^https?:\/\/127\.0\.0\.1(?::\d+)?$/i
];

interface TelemetryEvent {
	event: string;
	correlationId: string;
	level?: 'info' | 'error';
	payload?: Record<string, unknown>;
}

interface ReviewJobEvent {
	seq: number;
	type: string;
	payload: Record<string, unknown>;
	at: string;
}

interface ReviewJobState {
	jobId: string;
	correlationId: string;
	createdAt: string;
	startedAt: string;
	updatedAt: string;
	completedAt: string | null;
	status: ReviewStatusResponse['status'];
	progress: number;
	message: string;
	fallbackUsed: boolean;
	request: ReviewStartRequest;
	result: any | null;
	error: string | null;
	events: ReviewJobEvent[];
	seq: number;
	cancelRequested: boolean;
	/** Set while the browser check runs in the job's Durable Object alarm (stage 2). */
	pendingRendering?: { urls: string[]; result: any } | null;
	/** URLs the content crawl fetched and analyzed. A page that failed to load is not in this list. */
	analyzedUrls?: string[];
}

interface SnippetTokenRecord {
	siteId: string;
	siteName: string | null;
	bridgeToken: string;
	snippetVersion: string;
	installMethod: 'webflow-api' | 'manual-fallback';
	status: 'active' | 'pending_manual' | 'failed';
	installed: boolean;
	message?: string;
	updatedAt: string;
}

interface SubmissionAttemptRecord {
	at: string;
	origin: string | null;
	clientHash: string | null;
	userAgentHash: string | null;
	payloadHash: string;
	correlationId: string;
}

interface SubmissionRateLimitState {
	siteId: string;
	updatedAt: string;
	attempts: SubmissionAttemptRecord[];
}

interface ValidationResultArtifactPersistResult {
	persisted: boolean;
	key?: string;
	sha256?: string;
	byteSize?: number;
	reason?: 'r2_not_configured' | 'r2_write_failed';
}

interface ValidationSubmissionSummary {
	totalErrors: number;
	totalWarnings: number;
	totalInfo: number;
	passedCategories: number;
	failedCategories: number;
	totalCategories: number;
	score: number;
	passed: boolean;
}

interface ValidationCategoryIssueDetail {
	id?: string;
	severity: 'error' | 'warning' | 'info';
	message: string;
	howToFix?: string;
	location?: string;
	details?: {
		pages?: string[];
		duplicates?: string[][];
		/** Names the naming checks flagged (page-naming, page-slug-mismatch), kept so those checks can be audited. */
		samples?: string[];
		/** Page and element lines (the browser check), shown by the Validator app as "View N locations". */
		locations?: string[];
	};
}

interface ValidationCategoryDetail {
	category: string;
	passed: boolean;
	issues: ValidationCategoryIssueDetail[];
}

interface PublishedHostLookupRecord {
	publishedHostSha256: string;
	siteId: string;
	updatedAt: string;
}

interface ValidationResultRecord {
	schemaVersion: 'validator_app_submission_latest.v0.1';
	siteId: string;
	siteName: string | null;
	siteUrl?: string;
	submittedAt: string;
	correlationId: string;
	payloadHash: string;
	rawBridgeTokenStored: false;
	summary: ValidationSubmissionSummary;
	failedCategoryDetails?: ValidationCategoryDetail[];
	warningCategoryDetails?: ValidationCategoryDetail[];
	scope?: ValidationRunScope;
	evidence?: OauthSiteAccessEvidence | null;
	artifact: ValidationResultArtifactPersistResult;
	/** Version of the worker, and so of the rule set, that stored the result. Absent on records stored before 2.20.0. */
	workerVersion?: string;
}

type BridgeUsageEvent =
	| 'snippet_install'
	| 'snippet_status'
	| 'snippet_rotate'
	| 'validation_submit'
	| 'latest_lookup'
	| 'reply_gate_shadow';

interface BridgeUsageEventCounters {
	install: number;
	status: number;
	rotate: number;
	submit: number;
	latestLookup: number;
	/** Reply gate answers computed under REPLY_GATE_POLICY=shadow. Absent on records stored before 2.37.0. */
	replyGateShadow: number;
}

interface BridgeUsageLatestResultSnapshot {
	submittedAt: string;
	correlationId: string;
	payloadHash: string;
	passed: boolean;
	summary: ValidationSubmissionSummary;
	artifact: ValidationResultArtifactPersistResult;
}

interface BridgeUsageIndexRecord {
	schemaVersion: typeof BRIDGE_USAGE_SCHEMA_VERSION;
	siteId: string;
	siteName: string | null;
	siteUrl?: string;
	snippetVersion?: string;
	installMethod?: SnippetTokenRecord['installMethod'];
	status: SnippetTokenRecord['status'];
	installed: boolean;
	firstSeenAt: string;
	lastSeenAt: string;
	lastEvent: BridgeUsageEvent;
	lastInstallAt?: string;
	lastStatusCheckAt?: string;
	lastTokenRotatedAt?: string;
	lastSubmissionAt?: string;
	lastLatestLookupAt?: string;
	lastKnownMessage?: string;
	latestResult?: BridgeUsageLatestResultSnapshot;
	eventCounts: BridgeUsageEventCounters;
	rawBridgeTokenStored: false;
}

interface BridgeUsageIndexState {
	schemaVersion: typeof BRIDGE_USAGE_SCHEMA_VERSION;
	updatedAt: string;
	rawBridgeTokenStored: false;
	records: BridgeUsageIndexRecord[];
}

interface BridgeUsageIndexUpdate {
	event: BridgeUsageEvent;
	siteId: string;
	siteName?: string | null;
	siteUrl?: string;
	snippetVersion?: string;
	installMethod?: SnippetTokenRecord['installMethod'];
	status?: SnippetTokenRecord['status'];
	installed?: boolean;
	eventAt?: string;
	lastInstallAt?: string;
	lastStatusCheckAt?: string;
	lastTokenRotatedAt?: string;
	lastSubmissionAt?: string;
	lastLatestLookupAt?: string;
	lastKnownMessage?: string;
	latestResult?: BridgeUsageLatestResultSnapshot;
	correlationId?: string;
}

interface SnippetTokenLookupRecord {
	bridgeTokenSha256: string;
	siteId: string;
	updatedAt: string;
	rawBridgeTokenStored: false;
}

/** The read side of the result bucket. The runs route uses only `list` and `get`. */
interface R2ReadBucketLike {
	list(options: { prefix: string; cursor?: string; limit?: number }): Promise<{
		objects: Array<{ key: string }>;
		truncated: boolean;
		cursor?: string;
	}>;
	get(key: string): Promise<{ text(): Promise<string> } | null>;
}

interface R2BucketLike {
	put(
		key: string,
		value: string,
		options?: {
			httpMetadata?: { contentType?: string };
			customMetadata?: Record<string, string>;
		}
	): Promise<unknown>;
}

const reviewJobs = new Map<string, ReviewJobState>();
const snippetTokens = new Map<string, SnippetTokenRecord>();
const snippetTokenLookups = new Map<string, SnippetTokenLookupRecord>();
const submissionStates = new Map<string, SubmissionRateLimitState>();
const validationResultRecords = new Map<string, ValidationResultRecord>();
const publishedHostLookups = new Map<string, PublishedHostLookupRecord>();
const bridgeUsageRecords = new Map<string, BridgeUsageIndexRecord>();

/**
 * Each Durable Object stores one JSON record. This class uses key-value
 * storage, which caps a value at 128 KiB, and a job with Designer data and a
 * full result can exceed that, so the JSON text is split across keys. 60,000
 * characters stay under the cap even when every character is non-ASCII.
 */
const STATE_CHUNK_CHARS = 60_000;
const STATE_CHUNK_COUNT_KEY = 'state:chunks';

async function readStoredState(storage: DurableObjectStorage): Promise<unknown | undefined> {
	const legacy = await storage.get('state');
	if (legacy !== undefined) return legacy;
	const count = await storage.get<number>(STATE_CHUNK_COUNT_KEY);
	if (!count) return undefined;
	const keys = Array.from({ length: count }, (_, index) => `state:${index}`);
	const parts = await storage.get<string>(keys);
	let text = '';
	for (const key of keys) {
		const part = parts.get(key);
		if (typeof part !== 'string') return undefined;
		text += part;
	}
	return JSON.parse(text);
}

async function writeStoredState(storage: DurableObjectStorage, text: string): Promise<void> {
	const count = Math.max(1, Math.ceil(text.length / STATE_CHUNK_CHARS));
	const entries: Record<string, unknown> = { [STATE_CHUNK_COUNT_KEY]: count };
	for (let index = 0; index < count; index += 1) {
		entries[`state:${index}`] = text.slice(index * STATE_CHUNK_CHARS, (index + 1) * STATE_CHUNK_CHARS);
	}
	const previous = (await storage.get<number>(STATE_CHUNK_COUNT_KEY)) ?? 0;
	await storage.put(entries);
	const stale = ['state', ...Array.from({ length: Math.max(0, previous - count) }, (_, index) => `state:${count + index}`)];
	await storage.delete(stale);
}

async function deleteStoredState(storage: DurableObjectStorage): Promise<void> {
	const count = (await storage.get<number>(STATE_CHUNK_COUNT_KEY)) ?? 0;
	await storage.delete(['state', STATE_CHUNK_COUNT_KEY, ...Array.from({ length: count }, (_, index) => `state:${index}`)]);
}

// Thumbnail option jobs for creators: reached only through this entrypoint (service binding), never by URL.
export { ThumbnailJobsApi } from './thumbnail-jobs';
import { handleThumbnailObjectRequest, runThumbnailObjectAlarm, workerThumbnailDashboardRoute, workerThumbnailDeps, workerThumbnailFormRoute } from './thumbnail-jobs';

export class ReviewJobsDurableObject {
	private readonly state: DurableObjectState;
	private readonly env: unknown;

	constructor(state: DurableObjectState, env: unknown) {
		this.state = state;
		this.env = env;
	}

	/**
	 * Stage 2 of a review job: the browser check. It runs here rather than in
	 * the Worker's waitUntil, which Cloudflare cancels 30 seconds after the
	 * start request returns; an alarm may run for 15 minutes.
	 */
	async alarm(): Promise<void> {
		// A thumbnail job object (keys `tj:`) has its own alarm work. See src/thumbnail-jobs.ts.
		if (await runThumbnailObjectAlarm(this.state.storage, workerThumbnailDeps(this.env))) return;
		const stored = (await readStoredState(this.state.storage)) as ReviewJobState | undefined;
		if (!stored || !stored.pendingRendering) return;
		const finished = await completeRenderingStage(reviveReviewJobState(stored), this.env);
		// A cancel may have landed while the browser ran; it wins.
		const latest = (await readStoredState(this.state.storage)) as ReviewJobState | undefined;
		if (latest && TERMINAL_STATUSES.has(latest.status)) return;
		await writeStoredState(this.state.storage, JSON.stringify(pruneReviewJobState(finished)));
	}

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);

		const thumbnailResponse = await handleThumbnailObjectRequest(request, this.state.storage, workerThumbnailDeps(this.env));
		if (thumbnailResponse) return thumbnailResponse;

		if (url.pathname === '/render' && request.method === 'POST') {
			await this.state.storage.setAlarm(Date.now());
			return new Response(JSON.stringify({ ok: true }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			});
		}

		if (url.pathname === '/start-limit' && request.method === 'POST') {
			// Count and decide in one place. This object handles one storage step at a time, so
			// two starts at the same moment cannot both read the old count.
			const { limit, windowMs } = (await request.json()) as { limit: number; windowMs: number };
			const now = Date.now();
			const starts = ((await this.state.storage.get<number[]>('starts')) ?? []).filter((at) => now - at < windowMs);
			const limited = starts.length >= limit;
			if (!limited) starts.push(now);
			await this.state.storage.put('starts', starts);
			return new Response(JSON.stringify({ limited }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			});
		}

		if (url.pathname === '/state' && request.method === 'PUT') {
			await writeStoredState(this.state.storage, await request.text());
			return new Response(JSON.stringify({ ok: true }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			});
		}

		if (url.pathname === '/state' && request.method === 'GET') {
			const stored = await readStoredState(this.state.storage);
			if (!stored) {
				return new Response(JSON.stringify({ error: 'Not found' }), {
					status: 404,
					headers: { 'Content-Type': 'application/json' }
				});
			}
			return new Response(JSON.stringify(stored), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			});
		}

		if (url.pathname === '/state' && request.method === 'DELETE') {
			await deleteStoredState(this.state.storage);
			return new Response(JSON.stringify({ ok: true }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			});
		}

		return new Response(JSON.stringify({ error: 'Not found' }), {
			status: 404,
			headers: { 'Content-Type': 'application/json' }
		});
	}
}

export default {
	async fetch(request, env, ctx): Promise<Response> {
		const url = new URL(request.url);
		const correlationId = getCorrelationId(request);

		if (url.pathname === REVIEW_SNIPPET_ASSET_PATH) {
			if (request.method === 'OPTIONS') {
				return new Response(null, {
					status: 204,
					headers: {
						'Access-Control-Allow-Origin': '*',
						'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
						'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Correlation-Id',
						'Access-Control-Max-Age': '86400'
					}
				});
			}

			if (!['GET', 'HEAD'].includes(request.method)) {
				return new Response('Method not allowed', {
					status: 405,
					headers: {
						Allow: 'GET, HEAD, OPTIONS',
						'Access-Control-Allow-Origin': '*'
					}
				});
			}

			return await handleReviewSnippetAsset(request, env as Env);
		}

		if (request.method === 'OPTIONS') {
			return handleCORSPreflight(request);
		}

		if (!isOriginAllowedForRequest(request)) {
			return jsonResponse(
				{ error: 'Origin not allowed', correlationId },
				403,
				request
			);
		}

		cleanupOldJobs();

		try {
			// The submission form's route to the thumbnail jobs. Null unless the route is on and the key is right.
			const thumbnailFormRoute = await workerThumbnailFormRoute(request, env);
			if (thumbnailFormRoute) return thumbnailFormRoute;

			// The Webflow Cloud dashboard's route to the thumbnail jobs. Null unless the route is on and the key is right.
			const thumbnailDashboardRoute = await workerThumbnailDashboardRoute(request, env);
			if (thumbnailDashboardRoute) return thumbnailDashboardRoute;

			const reviewStatusMatch = url.pathname.match(/^\/app-validator\/review\/([^/]+)\/status$/);
			const reviewCancelMatch = url.pathname.match(/^\/app-validator\/review\/([^/]+)\/cancel$/);
			const reviewEventsMatch = url.pathname.match(/^\/app-validator\/review\/([^/]+)\/events$/);

			if (url.pathname === '/app-validator/review/start') {
				if (request.method !== 'POST') return methodNotAllowed(request);
				const outdatedCli = await outdatedCliResponse(request, env, correlationId, { required: false });
				if (outdatedCli) return outdatedCli;
				if (await validationStartRateLimited(request, env)) return rateLimitedStartResponse(request, correlationId);
				return await handleReviewStart(request, env, ctx, correlationId);
			}

			if (reviewCancelMatch) {
				if (request.method !== 'POST') return methodNotAllowed(request);
				return await handleReviewCancel(request, env, reviewCancelMatch[1], correlationId);
			}

			if (reviewStatusMatch) {
				if (request.method !== 'GET') return methodNotAllowed(request);
				return await handleReviewStatus(request, env, reviewStatusMatch[1]);
			}

			if (reviewEventsMatch) {
				if (request.method !== 'GET') return methodNotAllowed(request);
				return await handleReviewEvents(request, env, reviewEventsMatch[1]);
			}

			if (url.pathname === '/app-validator/snippet/install') {
				if (request.method !== 'POST') return methodNotAllowed(request);
				return await handleSnippetInstall(request, env, ctx, correlationId);
			}

			if (url.pathname === '/app-validator/snippet/status') {
				if (request.method !== 'GET') return methodNotAllowed(request);
				return await handleSnippetStatus(request, env);
			}

			if (url.pathname === '/app-validator/snippet/rotate-token') {
				if (request.method !== 'POST') return methodNotAllowed(request);
				return await handleSnippetRotateToken(request, env, ctx, correlationId);
			}

			if (url.pathname === '/app-validator/submit') {
				if (request.method !== 'POST') return methodNotAllowed(request);
				return await handleValidationSubmit(request, env, ctx, correlationId);
			}

			if (url.pathname === '/app-validator/submission/latest') {
				if (request.method !== 'GET') return methodNotAllowed(request);
				return await handleValidationSubmissionLatest(request, env, correlationId);
			}

			if (url.pathname === '/app-validator/submission/runs') {
				if (request.method !== 'GET') return methodNotAllowed(request);
				return await handleValidationSubmissionRuns(request, env, correlationId);
			}

			if (url.pathname === '/app-validator/reply-gate') {
				if (request.method !== 'GET') return methodNotAllowed(request);
				return await handleReplyGate(request, env, correlationId);
			}

			if (url.pathname === '/app-validator/feedback') {
				if (request.method !== 'POST') return methodNotAllowed(request);
				return await handleIssueFeedback(request, env, correlationId);
			}

			if (url.pathname === '/app-validator/bridge/usage') {
				if (request.method !== 'GET') return methodNotAllowed(request);
				return await handleBridgeUsageList(request, env, correlationId);
			}

			switch (url.pathname) {
				case '/api/validate':
					if (request.method !== 'POST') return methodNotAllowed(request);
					return await handleDesignerValidation(request);

				case '/':
				case '/validate':
					if (request.method !== 'POST') return methodNotAllowed(request);
					if (await validationStartRateLimited(request, env)) return rateLimitedStartResponse(request, correlationId);
					return await handleEnhancedValidation(request, env);

				case '/validate/assets':
					if (request.method !== 'POST') return methodNotAllowed(request);
					return await handleBatchedAssetValidation(request);

				case '/unused-styles':
					if (request.method !== 'POST') return methodNotAllowed(request);
					if (await validationStartRateLimited(request, env)) return rateLimitedStartResponse(request, correlationId);
					return await handleUnusedStylesByPreviewLink(request, env);

				case '/health':
					return jsonResponse(
						{
							status: 'healthy',
							timestamp: new Date().toISOString(),
							version: WORKER_VERSION,
							endpoints: [
								'/api/validate',
								'/validate',
								'/validate/assets',
								'/unused-styles',
								'/app-validator/review/start',
								'/app-validator/review/:jobId/status',
								'/app-validator/review/:jobId/events',
								'/app-validator/snippet/install',
								'/app-validator/snippet/status',
								'/app-validator/snippet/rotate-token',
								REVIEW_SNIPPET_ASSET_PATH,
								'/app-validator/submit',
								'/app-validator/submission/latest',
								'/app-validator/reply-gate',
								'/app-validator/bridge/usage'
							]
						},
						200,
						request
					);

				default:
					return jsonResponse(
						{ error: 'Webflow Way Validator Worker - Not Found' },
						404,
						request
					);
			}
		} catch (error) {
			await emitTelemetry(env, {
				event: 'worker.error',
				correlationId,
				level: 'error',
				payload: {
					message: error instanceof Error ? error.message : String(error),
					path: url.pathname
				}
			});
			return jsonResponse(
				{
					error: 'Internal server error',
					message: error instanceof Error ? error.message : 'Unknown error',
					correlationId
				},
				500,
				request
			);
		}
	}
} satisfies ExportedHandler<Env>;

async function handleReviewStart(
	request: Request,
	env: unknown,
	ctx: ExecutionContext,
	correlationId: string
): Promise<Response> {
	const body = (await request.json()) as ReviewStartRequest;
	if (!body || !body.siteUrl || !body.designerData) {
		return jsonResponse(
			{ error: 'Missing required fields: siteUrl and designerData', correlationId },
			400,
			request
		);
	}

	const jobId = crypto.randomUUID();
	const now = new Date().toISOString();
	const normalizedCorrelationId = normalizeCorrelationId(body.correlationId || correlationId);

	const job: ReviewJobState = {
		jobId,
		correlationId: normalizedCorrelationId,
		createdAt: now,
		startedAt: now,
		updatedAt: now,
		completedAt: null,
		status: 'queued',
		progress: 0,
		message: 'Queued',
		fallbackUsed: false,
		request: {
			...body,
			pageSlugs: Array.isArray(body.pageSlugs) ? body.pageSlugs : [],
			correlationId: normalizedCorrelationId
		},
		result: null,
		error: null,
		events: [],
		seq: 0,
		cancelRequested: false
	};

	reviewJobs.set(jobId, job);
	pushJobEvent(job, 'queued', {
		jobId,
		status: job.status,
		progress: job.progress,
		message: job.message
	});
	await persistReviewJobState(env, job);

	await emitTelemetry(env, {
		event: 'review.start',
		correlationId: normalizedCorrelationId,
		payload: {
			jobId,
			siteUrl: body.siteUrl,
			pageCount: Array.isArray(body.pageSlugs) ? body.pageSlugs.length : 0,
			checks: body.checks || []
		}
	});

	ctx.waitUntil(runReviewJob(jobId, env));

	// A client that came through the gateway gets links on the gateway, so it stays on that address.
	const { linkBase } = await readRequestSource(request, env);
	const response: ReviewStartResponse = {
		jobId,
		statusUrl: `${linkBase}/app-validator/review/${jobId}/status`,
		eventsUrl: `${linkBase}/app-validator/review/${jobId}/events`,
		startedAt: now
	};

	return jsonResponse(response, 202, request);
}

async function handleReviewCancel(
	request: Request,
	env: unknown,
	jobId: string,
	correlationId: string
): Promise<Response> {
	const job = await getReviewJobState(env, jobId);
	if (!job) {
		return jsonResponse({ error: 'Job not found', correlationId }, 404, request);
	}

	if (TERMINAL_STATUSES.has(job.status)) {
		return jsonResponse(
			{
				jobId,
				status: job.status,
				message: 'Job is already terminal'
			},
			200,
			request
		);
	}

	job.cancelRequested = true;
	job.status = 'cancelled';
	job.message = 'Cancellation requested';
	job.updatedAt = new Date().toISOString();
	job.completedAt = job.updatedAt;

	pushJobEvent(job, 'cancelled', {
		jobId,
		status: job.status,
		progress: job.progress,
		message: job.message
	});
	await persistReviewJobState(env, job);

	await emitTelemetry(env, {
		event: 'review.cancel',
		correlationId: job.correlationId || correlationId,
		payload: { jobId }
	});

	return jsonResponse(
		{
			jobId,
			status: 'cancelled',
			message: 'Job cancelled'
		},
		200,
		request
	);
}

async function handleReviewStatus(
	request: Request,
	env: unknown,
	jobId: string
): Promise<Response> {
	const job = await getReviewJobState(env, jobId);
	if (!job) {
		return jsonResponse({ error: 'Job not found' }, 404, request);
	}

	return jsonResponse(toReviewStatus(job), 200, request);
}

async function handleReviewEvents(
	request: Request,
	env: unknown,
	jobId: string
): Promise<Response> {
	const job = await getReviewJobState(env, jobId);
	if (!job) {
		return jsonResponse({ error: 'Job not found' }, 404, request);
	}

	const stream = createJobEventStream(env, jobId, job);
	const headers = getCORSHeaders(request, {
		'Content-Type': 'text/event-stream; charset=utf-8',
		'Cache-Control': 'no-cache, no-transform',
		Connection: 'keep-alive',
		'X-Accel-Buffering': 'no'
	});

	return new Response(stream, { status: 200, headers });
}

async function handleSnippetInstall(
	request: Request,
	env: unknown,
	ctx: ExecutionContext,
	correlationId: string
): Promise<Response> {
	const body = (await request.json()) as SnippetInstallRequest;
	if (!body || !body.siteId) {
		return jsonResponse({ error: 'Missing required field: siteId', correlationId }, 400, request);
	}

	const existing = await getSnippetTokenState(env, body.siteId);
	const bridgeToken = existing?.bridgeToken || generateBridgeToken();
	const snippet = buildSnippetPayload(bridgeToken, request, body.siteId);

	const now = new Date().toISOString();
	const record: SnippetTokenRecord = {
		siteId: body.siteId,
		siteName: body.siteName || existing?.siteName || null,
		bridgeToken,
		snippetVersion: REVIEW_SNIPPET_VERSION,
		installMethod: 'manual-fallback',
		status: 'pending_manual',
		installed: false,
		updatedAt: now
	};

	ctx.waitUntil(
		emitTelemetry(env, {
			event: 'snippet.install.start',
			correlationId,
			payload: {
				siteId: body.siteId,
				mode: body.mode,
				installTarget: body.installTarget
			}
		})
	);

	if (body.mode === 'programmatic' || body.mode === 'webflow-api') {
		const programmatic = await attemptProgrammaticSnippetInstall(
			env,
			body.siteId,
			bridgeToken,
			snippet,
			correlationId,
			body.idToken
		);
		if (programmatic.ok) {
			record.installMethod = 'webflow-api';
			record.status = 'active';
			record.installed = true;
			record.message = programmatic.message;
		} else {
			record.message = programmatic.message;
		}
	} else {
		record.message =
			'Validator script ready. Paste it in Site Settings > Custom Code > Head code, publish, then re-check.';
	}

	await persistSnippetTokenState(env, record);
	await recordBridgeUsage(env, {
		event: 'snippet_install',
		siteId: record.siteId,
		siteName: record.siteName,
		snippetVersion: record.snippetVersion,
		installMethod: record.installMethod,
		status: record.status,
		installed: record.installed,
		eventAt: now,
		lastInstallAt: now,
		lastKnownMessage: record.message,
		correlationId
	});

	const response: SnippetInstallResponse & { snippet: string; siteId: string; updatedAt: string } = {
		installed: record.installed,
		bridgeToken: record.bridgeToken,
		snippetVersion: record.snippetVersion,
		installMethod: record.installMethod,
		status: record.status,
		message: record.message,
		snippet,
		siteId: record.siteId,
		updatedAt: record.updatedAt
	};

	ctx.waitUntil(
		emitTelemetry(env, {
			event: `snippet.install.${record.status}`,
			correlationId,
			payload: {
				siteId: body.siteId,
				installMethod: record.installMethod
			}
		})
	);

	return jsonResponse(response, 200, request);
}

async function handleSnippetStatus(request: Request, env: unknown): Promise<Response> {
	const url = new URL(request.url);
	const siteId = url.searchParams.get('siteId');
	const siteUrl = normalizeSiteUrl(url.searchParams.get('siteUrl'));
	if (!siteId) {
		return jsonResponse({ error: 'Missing required query param: siteId' }, 400, request);
	}

	let existing = await getSnippetTokenState(env, siteId);
	if (!existing) {
		const response: SnippetStatusResponse & { snippet: string } = {
			siteId,
			siteName: null,
			installed: false,
			bridgeToken: '',
			snippetVersion: REVIEW_SNIPPET_VERSION,
			installMethod: 'manual-fallback',
			status: 'pending_manual',
			message: 'Published review surface not installed yet.',
			updatedAt: new Date().toISOString(),
			snippet: buildSnippetPayload('__REPLACE_WITH_TOKEN__', request, siteId)
		};
		await recordBridgeUsage(env, {
			event: 'snippet_status',
			siteId,
			siteName: null,
			status: response.status,
			installed: response.installed,
			snippetVersion: response.snippetVersion,
			installMethod: response.installMethod,
			eventAt: response.updatedAt,
			lastStatusCheckAt: response.updatedAt,
			lastKnownMessage: response.message
		});
		return jsonResponse(response, 200, request);
	}

	if (existing.installMethod === 'manual-fallback' && siteUrl) {
		existing = await verifyManualSnippetStatus(env, existing, siteUrl);
	}

	const response: SnippetStatusResponse & { snippet: string } = {
		...existing,
		snippet: buildSnippetPayload(existing.bridgeToken, request, existing.siteId)
	};
	await recordBridgeUsage(env, {
		event: 'snippet_status',
		siteId: existing.siteId,
		siteName: existing.siteName,
		siteUrl: siteUrl || undefined,
		snippetVersion: existing.snippetVersion,
		installMethod: existing.installMethod,
		status: existing.status,
		installed: existing.installed,
		eventAt: existing.updatedAt,
		lastStatusCheckAt: existing.updatedAt,
		lastKnownMessage: existing.message
	});
	return jsonResponse(response, 200, request);
}

async function handleSnippetRotateToken(
	request: Request,
	env: unknown,
	ctx: ExecutionContext,
	correlationId: string
): Promise<Response> {
	const body = (await request.json()) as SnippetRotateTokenRequest;
	if (!body || !body.siteId) {
		return jsonResponse({ error: 'Missing required field: siteId', correlationId }, 400, request);
	}

	const existing = await getSnippetTokenState(env, body.siteId);
	const bridgeToken = generateBridgeToken();
	const now = new Date().toISOString();
	const snippet = buildSnippetPayload(bridgeToken, request, body.siteId);
	let record: SnippetTokenRecord = {
		siteId: body.siteId,
		siteName: body.siteName || existing?.siteName || null,
		bridgeToken,
		snippetVersion: REVIEW_SNIPPET_VERSION,
		installMethod: 'manual-fallback',
		status: 'pending_manual',
		installed: false,
		message: 'Token rotated. Publish the updated bridge and review surface, then re-check.',
		updatedAt: now
	};

	if (existing?.installMethod === 'webflow-api') {
		const programmatic = await attemptProgrammaticSnippetInstall(
			env,
			body.siteId,
			bridgeToken,
			snippet,
			correlationId
		);
		if (programmatic.ok) {
			record = {
				...record,
				installMethod: 'webflow-api',
				status: 'pending_manual',
				installed: false,
				message:
					'Token rotated and Validator script updated. Publish the site, then re-check the published script.'
			};
		} else {
			record = {
				...record,
				message: `${programmatic.message} Publish the updated bridge and review surface, then re-check.`
			};
		}
	}
	await persistSnippetTokenState(env, record);
	await recordBridgeUsage(env, {
		event: 'snippet_rotate',
		siteId: record.siteId,
		siteName: record.siteName,
		snippetVersion: record.snippetVersion,
		installMethod: record.installMethod,
		status: record.status,
		installed: record.installed,
		eventAt: now,
		lastTokenRotatedAt: now,
		lastKnownMessage: record.message,
		correlationId
	});

	ctx.waitUntil(
		emitTelemetry(env, {
			event: 'snippet.rotate_token',
			correlationId,
			payload: { siteId: body.siteId }
		})
	);

	return jsonResponse(
		{
			...record,
			snippet
		},
		200,
		request
	);
}

async function handleValidationSubmit(
	request: Request,
	env: unknown,
	ctx: ExecutionContext,
	correlationId: string
): Promise<Response> {
	const body = (await request.json()) as ValidationSubmitRequest;
	const siteId = normalizeSiteId(body?.siteId);
	if (!siteId) {
		return jsonResponse({ error: 'Missing required field: siteId', correlationId }, 400, request);
	}

	if (!body || !body.validationResults || typeof body.validationResults !== 'object') {
		return jsonResponse(
			{ error: 'Missing required field: validationResults', correlationId },
			400,
			request
		);
	}

	const evidenceInput = body.evidence;
	if (
		evidenceInput !== undefined &&
		(!evidenceInput ||
			typeof evidenceInput !== 'object' ||
			evidenceInput.type !== 'oauth_site_access' ||
			typeof evidenceInput.accessToken !== 'string' ||
			evidenceInput.accessToken.trim() === '')
	) {
		return jsonResponse(
			{
				error: "Invalid evidence: expected { type: 'oauth_site_access', accessToken: string }",
				correlationId
			},
			400,
			request
		);
	}
	const evidenceAccessToken = evidenceInput?.accessToken?.trim();
	if (evidenceAccessToken) {
		// Only the Template CLI sends this evidence, so it must name a current version.
		const outdatedCli = await outdatedCliResponse(request, env, correlationId, { required: true });
		if (outdatedCli) return outdatedCli;
	}

	const submittedAt = new Date().toISOString();
	const siteName =
		typeof body.siteName === 'string' && body.siteName.trim() !== ''
			? body.siteName.trim()
			: null;
	const siteUrl =
		typeof body.siteUrl === 'string' && body.siteUrl.trim() !== ''
			? body.siteUrl.trim()
			: undefined;
	const sanitizedResults = sanitizeValidationResults(body.validationResults);
	// Kept out of sanitizedResults so the payload hash still identifies the findings, not the run speed.
	const clientTimings = sanitizeRunTimings(body.validationResults.timings);
	const payloadHash =
		(await hashTelemetryValue(JSON.stringify(sanitizedResults))) || `inline_${siteId}`;
	const clientHash = await getRequestClientHash(request, env);
	const limitConfig = getSubmissionLimitConfig(env);
	const currentState = await getSubmissionState(env, siteId);
	const currentWindow = pruneSubmissionAttempts(
		currentState?.attempts || [],
		limitConfig.windowMs,
		Date.now()
	);
	const retryAfterSeconds =
		currentWindow.length >= limitConfig.maxSubmissions
			? getRetryAfterSeconds(currentWindow[0]?.at, limitConfig.windowMs, Date.now())
			: undefined;

	if (currentWindow.length >= limitConfig.maxSubmissions) {
		const rateLimitedResponse: ValidationSubmitResponse = {
			success: false,
			accepted: false,
			persisted: false,
			siteId,
			siteName,
			message: 'Submission rate limit exceeded for this site.',
			submittedAt,
			reason: 'rate_limited',
			limit: {
				windowMs: limitConfig.windowMs,
				maxSubmissions: limitConfig.maxSubmissions,
				remaining: 0,
				resetAt: new Date(
					Date.parse(currentWindow[0].at) + limitConfig.windowMs
				).toISOString(),
				retryAfterSeconds
			},
			anomaly: {
				flagged: true,
				reasons: ['rate_limit_exceeded']
			}
		};

		ctx.waitUntil(
			emitTelemetry(env, {
				event: 'submission.rate_limited',
				correlationId,
				level: 'error',
				payload: {
					siteId,
					siteUrl,
					origin: request.headers.get('Origin'),
					clientHash,
					attemptsInWindow: currentWindow.length,
					windowMs: limitConfig.windowMs,
					maxSubmissions: limitConfig.maxSubmissions
				}
			})
		);

		return jsonResponse(rateLimitedResponse, 429, request, {
			'Retry-After': String(retryAfterSeconds || 0)
		});
	}

	let evidence: OauthSiteAccessEvidence | null = null;
	let verifiedPagePaths: string[] | null = null;
	if (evidenceAccessToken) {
		const verification = await verifyOauthSiteAccess(env, siteId, evidenceAccessToken);
		if (!verification.ok) {
			ctx.waitUntil(
				emitTelemetry(env, {
					event: 'submission.evidence_rejected',
					correlationId,
					level: 'error',
					payload: {
						siteId,
						siteUrl,
						evidenceType: 'oauth_site_access',
						reason: verification.reason
					}
				})
			);
			return jsonResponse(
				{ error: 'oauth_site_access evidence could not be verified', correlationId },
				403,
				request
			);
		}
		verifiedPagePaths = verification.pagePaths;
		evidence = {
			type: 'oauth_site_access',
			verified: true,
			verifiedAt: new Date().toISOString(),
			workspaceId: verification.workspaceId,
			accessTokenSha256: await sha256Hex(evidenceAccessToken),
			rawAccessTokenStored: false,
			publishedHosts: verification.publishedHosts
		};
	}

	// A Template CLI record holds the worker's own result for the named run, not the result the client sent.
	let resultsToRecord = sanitizedResults;
	if (evidence) {
		const bound = await serverResultForCliRecord(env, body as { jobId?: unknown }, evidence.publishedHosts, verifiedPagePaths);
		if (!bound.ok) {
			return jsonResponse({ error: bound.error, reason: 'run_not_usable', correlationId }, 409, request);
		}
		resultsToRecord = sanitizeValidationResults(bound.results);
	}

	const nextAttempt: SubmissionAttemptRecord = {
		at: submittedAt,
		origin: request.headers.get('Origin'),
		clientHash,
		userAgentHash: await hashTelemetryValue(request.headers.get('User-Agent')),
		payloadHash,
		correlationId
	};

	const nextState: SubmissionRateLimitState = {
		siteId,
		updatedAt: submittedAt,
		attempts: [...currentWindow, nextAttempt]
	};
	await persistSubmissionState(env, nextState);

	const anomalyReasons = detectSubmissionAnomalies(nextState.attempts);
	if (anomalyReasons.length > 0) {
		ctx.waitUntil(
			emitTelemetry(env, {
				event: 'submission.anomaly_detected',
				correlationId,
				level: 'error',
				payload: {
					siteId,
					siteUrl,
					reasons: anomalyReasons,
					origin: nextAttempt.origin,
					clientHash: nextAttempt.clientHash,
					attemptsInWindow: nextState.attempts.length
				}
			})
		);
	}

	const persistResult = await persistValidationSubmission(env, {
		siteId,
		siteName,
		siteUrl,
		validationResults: resultsToRecord
	});
	const artifactResult = await persistValidationResultArtifact(env, {
		siteId,
		siteName,
		siteUrl,
		submittedAt,
		correlationId,
		payloadHash,
		evidence,
		clientTimings,
		validationResults: resultsToRecord
	});
	const latestResult: ValidationResultRecord = {
		schemaVersion: 'validator_app_submission_latest.v0.1',
		siteId,
		siteName,
		siteUrl,
		submittedAt,
		correlationId,
		payloadHash,
		rawBridgeTokenStored: false,
		summary: summarizeValidationSubmission(resultsToRecord),
		failedCategoryDetails: getFailedCategoryDetails(resultsToRecord),
		warningCategoryDetails: getWarningCategoryDetails(resultsToRecord),
		scope: sanitizeValidationScope(resultsToRecord.scope),
		evidence,
		artifact: artifactResult,
		workerVersion: WORKER_VERSION
	};
	const previousResult = await getValidationResultState(env, siteId);
	await persistValidationResultState(env, latestResult);
	if (evidence) {
		await persistPublishedHostLookups(env, siteId, evidence.publishedHosts, submittedAt, previousResult?.evidence?.publishedHosts ?? []);
	}
	const knownSnippetState = await getSnippetTokenState(env, siteId);
	await recordBridgeUsage(env, {
		event: 'validation_submit',
		siteId,
		siteName,
		siteUrl,
		status: knownSnippetState?.status,
		installed: knownSnippetState?.installed,
		snippetVersion: knownSnippetState?.snippetVersion,
		installMethod: knownSnippetState?.installMethod,
		eventAt: submittedAt,
		lastSubmissionAt: submittedAt,
		latestResult: snapshotLatestResultForBridgeUsage(latestResult),
		correlationId
	});

	const remaining = Math.max(limitConfig.maxSubmissions - nextState.attempts.length, 0);
	const response: ValidationSubmitResponse = {
		success: true,
		accepted: true,
		persisted: persistResult.persisted,
		siteId,
		siteName,
		message: persistResult.message,
		submittedAt,
		recordId: persistResult.recordId,
		reason: persistResult.reason,
		limit: {
			windowMs: limitConfig.windowMs,
			maxSubmissions: limitConfig.maxSubmissions,
			remaining,
			resetAt: new Date(
				Date.parse(nextState.attempts[0]?.at || submittedAt) + limitConfig.windowMs
			).toISOString()
		},
		anomaly: {
			flagged: anomalyReasons.length > 0,
			reasons: anomalyReasons
		},
		artifact: artifactResult,
		evidence
	};

	ctx.waitUntil(
		emitTelemetry(env, {
			event: persistResult.persisted ? 'submission.persisted' : 'submission.accepted',
			correlationId,
			payload: {
				siteId,
				siteUrl,
				siteName,
				recordId: persistResult.recordId,
				persisted: persistResult.persisted,
				reason: persistResult.reason,
				artifactPersisted: artifactResult.persisted,
				artifactKey: artifactResult.key,
				artifactReason: artifactResult.reason,
				evidenceType: evidence?.type,
				evidenceVerified: evidence ? true : undefined,
				clientTimings,
				pageSlugsCount: resultsToRecord.scope?.pageSlugsCount,
				remaining,
				anomalyReasons
			}
		})
	);

	return jsonResponse(response, 200, request);
}

const FEEDBACK_MAX_BODY_BYTES = 8 * 1024;

/**
 * Creator-reported false positives. Each report is logged as a structured
 * event (queryable in Workers observability) and archived to R2 when the
 * artifact bucket is bound, so validator bugs surface as data instead of
 * support tickets.
 */
async function handleIssueFeedback(
	request: Request,
	env: unknown,
	correlationId: string
): Promise<Response> {
	const rawBody = await request.text();
	if (rawBody.length > FEEDBACK_MAX_BODY_BYTES) {
		return jsonResponse({ error: 'Feedback payload too large' }, 413, request);
	}

	let body: {
		issueId?: string;
		category?: string;
		message?: string;
		pageUrl?: string;
		siteId?: string;
		siteUrl?: string;
		runCorrelationId?: string;
		note?: string;
	};
	try {
		body = JSON.parse(rawBody);
	} catch {
		return jsonResponse({ error: 'Invalid JSON body' }, 400, request);
	}

	if (!body.issueId || typeof body.issueId !== 'string') {
		return jsonResponse({ error: 'Missing required field: issueId' }, 400, request);
	}

	const clean = (value: unknown, max: number): string | undefined =>
		typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, max) : undefined;

	const feedback = {
		event: 'issue.feedback',
		level: 'info',
		correlationId,
		timestamp: new Date().toISOString(),
		issueId: clean(body.issueId, 120),
		category: clean(body.category, 120),
		message: clean(body.message, 500),
		pageUrl: clean(body.pageUrl, 500),
		siteId: clean(body.siteId, 120),
		siteUrl: clean(body.siteUrl, 500),
		runCorrelationId: clean(body.runCorrelationId, 120),
		note: clean(body.note, 1000)
	};

	console.log(JSON.stringify(feedback));

	const bucket = getValidationResultArtifactBucket(env);
	if (bucket) {
		try {
			const key = `feedback/${new Date().toISOString().slice(0, 10)}/${correlationId}.json`;
			await bucket.put(key, JSON.stringify(feedback, null, 2), {
				httpMetadata: { contentType: 'application/json' }
			});
		} catch (error) {
			console.warn('Feedback artifact write failed:', error);
		}
	}

	return jsonResponse({ received: true, correlationId }, 200, request);
}

function latestAccessRefused(request: Request, correlationId: string, status: 401 | 403): Response {
	return jsonResponse(
		{
			error:
				status === 401
					? 'Missing credentials for the latest Validator result.'
					: 'The site access token does not give access to this site.',
			correlationId
		},
		status,
		request
	);
}

async function handleValidationSubmissionLatest(
	request: Request,
	env: unknown,
	correlationId: string
): Promise<Response> {
	const url = new URL(request.url);
	const siteIdParam = normalizeSiteId(url.searchParams.get('siteId'));
	const bridgeTokenSha256 = normalizeSha256(url.searchParams.get('bridgeTokenSha256'));
	const publishedHost = normalizePublishedHost(url.searchParams.get('publishedUrl'));
	let siteId = siteIdParam;

	// Access check (VALIDATOR_LATEST_ACCESS_POLICY, default off). A read key is checked before any lookup.
	// A site access token is checked below, once the site is known.
	const accessPolicy = parseLatestAccessPolicy(readEnvString(env, 'VALIDATOR_LATEST_ACCESS_POLICY'));
	const siteToken = (request.headers.get(SITE_TOKEN_HEADER) || '').trim();
	const lookupKind = siteIdParam ? 'siteId' : bridgeTokenSha256 ? 'bridgeTokenSha256' : publishedHost ? 'publishedUrl' : 'none';
	let authorizedBy: 'read_key' | 'site_token' | null = null;
	if (accessPolicy !== 'off') {
		if (await readKeyMatches(request.headers.get(READ_KEY_HEADER), readEnvString(env, 'VALIDATOR_READ_KEY'))) {
			authorizedBy = 'read_key';
		} else if (!siteToken && accessPolicy === 'enforce') {
			return latestAccessRefused(request, correlationId, 401);
		}
	}

	if (!siteId && bridgeTokenSha256) {
		const lookup = await getSnippetTokenLookupState(env, bridgeTokenSha256);
		siteId = lookup?.siteId || null;
	}

	if (!siteId && !bridgeTokenSha256 && publishedHost) {
		const lookup = await getPublishedHostLookupState(env, publishedHost);
		siteId = lookup?.siteId || null;
	}

	if (!siteId && !bridgeTokenSha256 && !publishedHost) {
		return jsonResponse(
			{
				error: 'Missing required query param: siteId, bridgeTokenSha256, or publishedUrl',
				correlationId
			},
			400,
			request
		);
	}

	// No site to check a token against. Under shadow the call is logged here, because the missing-mapping answer below returns first.
	if (!siteId && accessPolicy === 'shadow' && !authorizedBy) {
		await emitTelemetry(env, {
			event: 'latest.access_unauthenticated',
			correlationId,
			payload: { siteId: null, ...describeLatestCaller(request, lookupKind) }
		});
	}
	// No site to check a token against: under enforce a caller with no read key gets no lookup answer.
	if (!siteId && accessPolicy === 'enforce' && !authorizedBy) return latestAccessRefused(request, correlationId, 401);

	if (!siteId) {
		return jsonResponse(
			{
				status: 'missing',
				accepted: false,
				passed: false,
				message: bridgeTokenSha256
					? 'No Validator app site mapping was found for this bridge token.'
					: 'No verified Validator site mapping was found for this published URL.',
				correlationId,
				rawBridgeTokenStored: false
			},
			404,
			request
		);
	}

	if (accessPolicy !== 'off' && !authorizedBy && siteToken) {
		const verification = await verifyOauthSiteAccess(env, siteId, siteToken, { accessOnly: true }).catch(() => ({ ok: false as const }));
		if (verification.ok) authorizedBy = 'site_token';
	}
	if (accessPolicy !== 'off' && !authorizedBy) {
		await emitTelemetry(env, {
			event: accessPolicy === 'enforce' ? 'latest.access_refused' : 'latest.access_unauthenticated',
			correlationId,
			payload: { siteId, ...describeLatestCaller(request, lookupKind) }
		});
		if (accessPolicy === 'enforce') return latestAccessRefused(request, correlationId, siteToken ? 403 : 401);
	}

	const record = await getValidationResultState(env, siteId);
	if (!record) {
		return jsonResponse(
			{
				status: 'missing',
				accepted: false,
				passed: false,
				siteId,
				message: 'No Validator app result has been submitted for this site yet.',
				correlationId,
				rawBridgeTokenStored: false
			},
			404,
			request
		);
	}

	const lookupAt = new Date().toISOString();
	await recordBridgeUsage(env, {
		event: 'latest_lookup',
		siteId: record.siteId,
		siteName: record.siteName,
		siteUrl: record.siteUrl,
		eventAt: lookupAt,
		lastLatestLookupAt: lookupAt,
		latestResult: snapshotLatestResultForBridgeUsage(record),
		correlationId
	});

	return jsonResponse(
		{
			status: 'available',
			accepted: true,
			passed: record.summary.passed,
			siteId: record.siteId,
			siteName: record.siteName,
			siteUrl: record.siteUrl,
			submittedAt: record.submittedAt,
			correlationId: record.correlationId,
			payloadHash: record.payloadHash,
			rawBridgeTokenStored: false,
			summary: record.summary,
			failedCategoryDetails: record.failedCategoryDetails || [],
			warningCategoryDetails: record.warningCategoryDetails || [],
			scope: record.scope,
			evidence: record.evidence ?? null,
			artifact: record.artifact,
			workerVersion: record.workerVersion
		},
		200,
		request
	);
}

const RUNS_DEFAULT_LIMIT = 10;
const RUNS_MAX_LIMIT = 25;
/** Most list pages read for one site (one object per run). Past it the route answers 502 rather than choose a run from a partial list. */
const RUNS_MAX_LIST_PAGES = 50;
const RUNS_LIST_PAGE = 1000;
const RUN_KEY_PATTERN = /\/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z_([A-Za-z0-9]+)\.json$/;

function getValidationResultArtifactReadBucket(env: unknown): R2ReadBucketLike | null {
	const candidate = env as { VALIDATOR_RESULT_ARTIFACTS?: Partial<R2ReadBucketLike>; VALIDATION_RESULT_ARTIFACTS?: Partial<R2ReadBucketLike> } | undefined;
	for (const bucket of [candidate?.VALIDATOR_RESULT_ARTIFACTS, candidate?.VALIDATION_RESULT_ARTIFACTS]) {
		if (bucket && typeof bucket.list === 'function' && typeof bucket.get === 'function') return bucket as R2ReadBucketLike;
	}
	return null;
}

/** The run id is the object name without ".json": `<safe timestamp>_<payload hash>`. Unique per object. */
function runIdFromKey(key: string): string | null {
	const match = RUN_KEY_PATTERN.exec(key);
	return match ? key.slice(key.lastIndexOf('/') + 1, -'.json'.length) : null;
}

/** The submit time that the object name carries, as an ISO string; null when the name has another shape. */
function submittedAtFromKey(key: string): string | null {
	const match = RUN_KEY_PATTERN.exec(key);
	return match ? `${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z` : null;
}

function flattenCategoryIssues(details: ValidationCategoryDetail[]) {
	return details.flatMap((detail) => detail.issues.map((issue) => ({ category: detail.category, ...issue })));
}

/** One stored run, read from its R2 object. Null when the object is not a Validator submission. */
function runFromArtifact(key: string, body: string) {
	let artifact: Record<string, unknown>;
	try {
		artifact = JSON.parse(body) as Record<string, unknown>;
	} catch {
		return null;
	}
	const results = artifact?.validation_results as ValidationSubmitRequest['validationResults'] | undefined;
	if (!results || typeof results !== 'object') return null;
	const runId = runIdFromKey(key);
	if (!runId) return null;
	const summary = summarizeValidationSubmission(results);
	const submittedAt = typeof artifact.submitted_at === 'string' ? artifact.submitted_at : submittedAtFromKey(key);
	return {
		runId,
		submittedAt,
		payloadHash: typeof artifact.payload_hash === 'string' ? artifact.payload_hash : null,
		correlationId: typeof artifact.correlation_id === 'string' ? artifact.correlation_id : null,
		passed: summary.passed,
		score: summary.score,
		totalErrors: summary.totalErrors,
		summary,
		failedCategoryDetails: getFailedCategoryDetails(results),
		warningCategoryDetails: getWarningCategoryDetails(results),
		scope: sanitizeValidationScope(results.scope) ?? null,
		workerVersion: typeof artifact.worker_version === 'string' ? artifact.worker_version : null
	};
}

/**
 * Read-only list of the stored Validator runs of one site, and the detail of one run.
 *
 * Reads only: the R2 objects `validator-app-results/site=<siteId>/<time>_<hash>.json` (written since 2026-05-27) and
 * the latest-result state. It records no bridge usage event (the `latest` route does), starts no run, and writes
 * nothing to R2 or state. An object stored since 2.35.0 holds `worker_version` (the version that received the submit), and
 * `workerVersion` is that value. For an older object it is known only for the run that is also the latest-result state. Admin token required (VALIDATOR_ADMIN_TOKEN only, the secret the MCP sends; a separate bridge usage secret does not open this route): the answer holds every
 * stored finding of a site, which `latest` shows for one run only.
 */
async function handleValidationSubmissionRuns(request: Request, env: unknown, correlationId: string): Promise<Response> {
	const auth = authorizeBridgeUsageRequest(request, env, 'VALIDATOR_ADMIN_TOKEN');
	if (!auth.authorized) {
		return jsonResponse({ error: auth.message, correlationId }, auth.status, request);
	}
	const url = new URL(request.url);
	let siteId = normalizeSiteId(url.searchParams.get('siteId'));
	const publishedHost = normalizePublishedHost(url.searchParams.get('publishedUrl'));
	if (!siteId && !publishedHost) {
		return jsonResponse({ error: 'Missing required query param: siteId or publishedUrl', correlationId }, 400, request);
	}
	if (!siteId && publishedHost) {
		siteId = (await getPublishedHostLookupState(env, publishedHost))?.siteId || null;
		if (!siteId) {
			return jsonResponse({ status: 'missing', message: 'No verified Validator site mapping was found for this published URL.', correlationId }, 404, request);
		}
	}
	const atOrBefore = url.searchParams.get('atOrBefore');
	const atOrBeforeMs = atOrBefore === null || atOrBefore === '' ? null : Date.parse(atOrBefore);
	if (atOrBeforeMs !== null && !Number.isFinite(atOrBeforeMs)) {
		return jsonResponse({ error: 'atOrBefore must be a date-time such as 2026-06-01T12:00:00Z', correlationId }, 400, request);
	}
	const limitParam = url.searchParams.get('limit');
	const limit = limitParam === null ? RUNS_DEFAULT_LIMIT : Number(limitParam);
	if (!Number.isInteger(limit) || limit < 1 || limit > RUNS_MAX_LIMIT) {
		return jsonResponse({ error: `limit must be a whole number from 1 to ${RUNS_MAX_LIMIT}`, correlationId }, 400, request);
	}
	const runIdParam = url.searchParams.get('runId');

	const bucket = getValidationResultArtifactReadBucket(env);
	if (!bucket) {
		return jsonResponse({ error: 'The result bucket is not bound with list and get access.', reason: 'r2_not_configured', correlationId }, 503, request);
	}

	// R2 lists in key order, and the key starts with the submit time: oldest first.
	const prefix = `validator-app-results/site=${encodeURIComponent(siteId as string)}/`;
	const keys: string[] = [];
	let cursor: string | undefined;
	try {
		for (let pages = 0; ; pages += 1) {
			if (pages >= RUNS_MAX_LIST_PAGES) {
				return jsonResponse({ error: `The site holds more than ${RUNS_MAX_LIST_PAGES * RUNS_LIST_PAGE} stored objects; the route does not choose a run from a partial list.`, reason: 'listing_incomplete', correlationId }, 502, request);
			}
			const page = await bucket.list({ prefix, cursor, limit: RUNS_LIST_PAGE });
			for (const object of page.objects) keys.push(object.key);
			cursor = page.truncated ? page.cursor : undefined;
			if (!cursor) break;
		}
	} catch (error) {
		return jsonResponse({ error: 'The result bucket list failed.', reason: 'r2_list_failed', message: error instanceof Error ? error.message : String(error), correlationId }, 502, request);
	}

	const named = keys
		.map((key) => ({ key, runId: runIdFromKey(key), at: submittedAtFromKey(key) }))
		.filter((entry): entry is { key: string; runId: string; at: string } => entry.runId !== null && entry.at !== null)
		.sort((a, b) => (a.at === b.at ? a.key.localeCompare(b.key) : a.at.localeCompare(b.at)));
	const latestState = await getValidationResultState(env, siteId as string);
	const latestRunId = (() => {
		const key = latestState?.artifact?.key;
		return typeof key === 'string' ? runIdFromKey(key) : null;
	})();
	const withinTime = atOrBeforeMs === null ? named : named.filter((entry) => Date.parse(entry.at) <= atOrBeforeMs);

	const readRun = async (key: string) => {
		const object = await bucket.get(key);
		return object ? runFromArtifact(key, await object.text()) : null;
	};
	const withVersion = <T extends { runId: string; workerVersion: string | null }>(run: T) => ({
		...run,
		workerVersion:
			run.workerVersion ?? (latestState && run.runId === latestRunId && typeof latestState.workerVersion === 'string' ? latestState.workerVersion : null)
	});

	// The latest-result state is a run of its own when no R2 object holds it (before 2026-05-27, or a failed artifact write).
	const stateRunId = latestRunId;
	const stateInList = named.some((entry) => entry.runId === stateRunId);
	const stateRun = latestState && !stateInList && typeof latestState.submittedAt === 'string'
		? {
			runId: stateRunId ?? `state_${latestState.payloadHash}`,
			submittedAt: latestState.submittedAt,
			payloadHash: latestState.payloadHash,
			correlationId: latestState.correlationId,
			passed: latestState.summary.passed,
			score: latestState.summary.score,
			totalErrors: latestState.summary.totalErrors,
			summary: latestState.summary,
			failedCategoryDetails: latestState.failedCategoryDetails ?? [],
			warningCategoryDetails: latestState.warningCategoryDetails ?? [],
			scope: latestState.scope ?? null,
			workerVersion: typeof latestState.workerVersion === 'string' ? latestState.workerVersion : null
		}
		: null;

	// A run chosen by id: its detail. The time filter does not apply to an id. Every id the list gives resolves here.
	if (runIdParam) {
		const entry = named.find((candidate) => candidate.runId === runIdParam);
		const stored = entry ? await readRun(entry.key).catch(() => null) : null;
		if (entry && !stored) {
			// The id is in the listing, so the run exists: its object cannot be read now. Not a 404; the caller must not read it as "no such run".
			return jsonResponse(
				{ error: 'This stored run is listed but its object could not be read. Try again.', reason: 'run_unreadable', status: 'unavailable', runId: runIdParam, siteId, correlationId },
				502,
				request
			);
		}
		const run = stored ? withVersion(stored) : stateRun && stateRun.runId === runIdParam ? stateRun : null;
		if (!run) {
			return jsonResponse({ status: 'missing', message: 'No stored run has this runId for this site.', siteId, correlationId }, 404, request);
		}
		return jsonResponse({ status: 'available', siteId, run: { ...run, issues: flattenCategoryIssues([...run.failedCategoryDetails, ...run.warningCategoryDetails]) }, correlationId }, 200, request);
	}

	const newest = withinTime.slice(-limit).reverse();
	const runs: Array<ReturnType<typeof withVersion<NonNullable<ReturnType<typeof runFromArtifact>>>>> = [];
	let unreadable = 0;
	for (const entry of newest) {
		const run = await readRun(entry.key).catch(() => null);
		if (run) runs.push(withVersion(run));
		else unreadable += 1;
	}
	const stateEligible = stateRun !== null && (atOrBeforeMs === null || Date.parse(stateRun.submittedAt) <= atOrBeforeMs);
	// The newest eligible run must be the one that is chosen. If its object cannot be read, never answer with an older run.
	const newestEntry = newest[0];
	if (newestEntry && !runs.some((run) => run.runId === newestEntry.runId) && !(stateEligible && stateRun && stateRun.submittedAt >= newestEntry.at)) {
		return jsonResponse(
			{ error: 'The newest stored run for this request could not be read, so no older run is returned in its place. Try again.', reason: 'latest_run_unreadable', runId: newestEntry.runId, siteId, correlationId },
			502,
			request
		);
	}
	if (stateEligible && stateRun) {
		runs.push(stateRun);
		runs.sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)));
	}
	const listed = runs.slice(0, limit);
	const chosen = listed[0] ?? null;
	return jsonResponse(
		{
			status: listed.length > 0 ? 'available' : 'missing',
			siteId,
			storedRunCount: named.length + (stateRun ? 1 : 0),
			unreadable,
			runs: listed.map(({ failedCategoryDetails: _f, warningCategoryDetails: _w, scope: _s, summary: _m, ...row }) => row),
			run: chosen ? { ...chosen, issues: flattenCategoryIssues([...chosen.failedCategoryDetails, ...chosen.warningCategoryDetails]) } : null,
			correlationId
		},
		listed.length > 0 ? 200 : 404,
		request
	);
}

/** Constant-time string comparison for the reply gate secret. */
function secretsMatch(provided: string, expected: string): boolean {
	const a = new TextEncoder().encode(provided);
	const b = new TextEncoder().encode(expected);
	let diff = a.length ^ b.length;
	for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
	return diff === 0;
}

/**
 * Reads the home page of the published site for its "Last Published" time. Null when the page cannot be read.
 * The read is not cached: fetchHTML caches for 60 s at the edge, and a republish in that window must show.
 */
async function readPublishedAt(publishedUrl: string): Promise<{ lastPublishedAt?: string } | null> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 10_000);
	try {
		const response = await fetch(new URL('/', publishedUrl).href, {
			signal: controller.signal,
			headers: { 'User-Agent': 'WebflowWayValidator/1.0', 'Cache-Control': 'no-cache' },
			cf: { cacheTtl: 0, cacheEverything: false }
		} as RequestInit);
		if (!response.ok) return null;
		return { lastPublishedAt: readLastPublishedAt(await response.text()) };
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

/**
 * GET /app-validator/reply-gate: may a creator's reply return a version to the
 * review queue? Reads the stored latest run only. It starts no validation and
 * writes nothing except, under REPLY_GATE_POLICY=shadow, one usage-log entry.
 */
async function handleReplyGate(request: Request, env: unknown, correlationId: string): Promise<Response> {
	const configuredToken = readEnvString(env, 'REPLY_GATE_TOKEN');
	if (!configuredToken) {
		return jsonResponse({ error: 'The reply gate is not configured.', correlationId }, 503, request);
	}
	const provided = (request.headers.get('X-Reply-Gate-Token') || '').trim();
	if (!provided || !secretsMatch(provided, configuredToken)) {
		return jsonResponse({ error: 'Missing or invalid reply gate token.', correlationId }, 401, request);
	}

	const url = new URL(request.url);
	const policy = parsePolicy(readEnvString(env, 'REPLY_GATE_POLICY'));
	const untagged = parseUntagged(readEnvString(env, 'REPLY_GATE_UNTAGGED'));
	const minRulesetVersion = parseMinRuleset(readEnvString(env, 'REPLY_GATE_MIN_RULESET_VERSION'));
	const publishedUrl = url.searchParams.get('publishedUrl')?.trim() || '';
	const publishedHost = normalizePublishedHost(publishedUrl);
	if (!publishedHost) {
		return jsonResponse({ error: 'Missing or invalid query param: publishedUrl', correlationId }, 400, request);
	}
	const expectedSiteId = normalizeSiteId(url.searchParams.get('expectedSiteId'));
	const categories = parseCategories(url.searchParams.get('categories'));

	const answer = await computeReplyGate(env, {
		publishedUrl: /^[a-z][a-z0-9+.-]*:\/\//i.test(publishedUrl) ? publishedUrl : `https://${publishedUrl}`,
		publishedHost,
		expectedSiteId,
		categories,
		policy,
		untagged,
		minRulesetVersion
	});

	if (policy === 'shadow') await logReplyGateShadow(env, answer, correlationId, categories.length > 0);
	// tagged: the version has valid reviewer categories. The caller picks its text from it.
	return jsonResponse({ ...answer, tagged: categories.length > 0, correlationId }, 200, request);
}

async function computeReplyGate(
	env: unknown,
	input: {
		publishedUrl: string;
		publishedHost: string;
		expectedSiteId: string | null;
		categories: ReturnType<typeof parseCategories>;
		policy: ReturnType<typeof parsePolicy>;
		untagged: ReturnType<typeof parseUntagged>;
		minRulesetVersion: string | null;
	}
): Promise<ReplyGateAnswer> {
	const { policy } = input;
	try {
		// Same lookup as /app-validator/submission/latest by published URL.
		const lookup = await getPublishedHostLookupState(env, input.publishedHost);
		const siteId = lookup?.siteId || null;
		if (!siteId) return buildAnswer(policy, 'no_result');
		if (input.expectedSiteId && input.expectedSiteId !== siteId) return buildAnswer(policy, 'site_mismatch', { siteId });

		const record = await getValidationResultState(env, siteId);
		if (!record) return buildAnswer(policy, 'no_result', { siteId });

		const page = await readPublishedAt(input.publishedUrl);
		if (!page) return buildAnswer(policy, 'unavailable', { siteId });

		return evaluateReplyGate({
			run: record,
			policy,
			untagged: input.untagged,
			categories: input.categories,
			minRulesetVersion: input.minRulesetVersion,
			lastPublishedAt: page.lastPublishedAt
		});
	} catch {
		return buildAnswer(policy, 'unavailable');
	}
}

/** Shadow policy: records what enforce would have done, in the usage log. Never throws. */
async function logReplyGateShadow(env: unknown, answer: ReplyGateAnswer, correlationId: string, tagged: boolean): Promise<void> {
	const wouldHold = answer.status !== 'pass';
	const message = `reply gate shadow: would ${wouldHold ? 'hold' : 'allow'} (${answer.status}, ${tagged ? 'tagged' : 'untagged'}, ${answer.blocking.length} blocking)`;
	if (answer.siteId) {
		await recordBridgeUsage(env, { event: 'reply_gate_shadow', siteId: answer.siteId, lastKnownMessage: message, correlationId });
		return;
	}
	await emitTelemetry(env, { event: 'reply_gate.shadow', correlationId, payload: { status: answer.status, wouldHold } });
}

async function handleBridgeUsageList(
	request: Request,
	env: unknown,
	correlationId: string
): Promise<Response> {
	const auth = authorizeBridgeUsageRequest(request, env);
	if (!auth.authorized) {
		return jsonResponse(
			{
				status: auth.status === 503 ? 'unconfigured' : 'unauthorized',
				accepted: false,
				message: auth.message,
				correlationId,
				rawBridgeTokenStored: false
			},
			auth.status,
			request
		);
	}

	const url = new URL(request.url);
	const filters = parseBridgeUsageFilters(url);
	if ('error' in filters) {
		return jsonResponse({ error: filters.error, correlationId }, 400, request);
	}

	const state = await getBridgeUsageIndexState(env);
	const filtered = state.records
		.filter((record) => {
			if (filters.siteId && record.siteId !== filters.siteId) return false;
			if (filters.status && record.status !== filters.status) return false;
			if (typeof filters.installed === 'boolean' && record.installed !== filters.installed) return false;
			if (typeof filters.hasLatestResult === 'boolean' && Boolean(record.latestResult) !== filters.hasLatestResult) return false;
			if (filters.sinceMs) {
				const lastSeen = Date.parse(record.lastSeenAt);
				if (!Number.isFinite(lastSeen) || lastSeen < filters.sinceMs) return false;
			}
			if (filters.query) {
				const haystack = [
					record.siteId,
					record.siteName || '',
					record.siteUrl || '',
					record.lastKnownMessage || ''
				].join(' ').toLowerCase();
				if (!haystack.includes(filters.query)) return false;
			}
			return true;
		})
		.sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));

	const items = filtered.slice(0, filters.limit).map(sanitizeBridgeUsageRecordForResponse);

	return jsonResponse(
		{
			schemaVersion: BRIDGE_USAGE_SCHEMA_VERSION,
			status: 'available',
			accepted: true,
			count: items.length,
			totalMatched: filtered.length,
			limit: filters.limit,
			filters: {
				siteId: filters.siteId,
				status: filters.status,
				installed: filters.installed,
				hasLatestResult: filters.hasLatestResult,
				since: filters.since,
				query: filters.query
			},
			updatedAt: state.updatedAt,
			rawBridgeTokenStored: false,
			items
		},
		200,
		request
	);
}

async function runReviewJob(jobId: string, env: unknown): Promise<void> {
	// handleReviewStart created the job in this isolate; read storage only as a fallback.
	const job = reviewJobs.get(jobId) ?? (await getReviewJobState(env, jobId));
	if (!job) return;

	const startedAtMs = Date.now();
	// Each step first checks storage for a cancel, then saves its progress.
	// A cancel request saves a separate copy of the job, so checking only this
	// object would miss it and the next save would overwrite it.
	const advance = async (progress: number, message: string) => {
		if (await reviewJobCancelled(env, job)) throw new Error('Job cancelled');
		updateJobProgress(job, progress, 'running', message);
		await persistReviewJobState(env, job);
	};
	try {
		await advance(5, 'Initializing validation pipeline');
		await emitTelemetry(env, {
			event: 'review.progress',
			correlationId: job.correlationId,
			payload: { jobId, progress: 5, message: job.message }
		});

		const checks = normalizeChecks(job.request.checks);
		const runDesigner = checks.designer;
		const runAssets = checks.assets;
		const runContent = checks.content;
		const runAccessibility = checks.accessibility;
		const designerData = job.request.designerData as DesignerData;
		const requestedOptions =
			job.request && typeof job.request.options === 'object' && job.request.options
				? job.request.options
				: {};

		let designerResult: any | null = null;
		let enhancedResult: ValidationResponse | null = null;

		if (runDesigner) {
			await advance(20, 'Running Designer validation');
			designerResult = await performDesignerValidation(designerData, job.request.siteUrl);
		}

		await advance(55, 'Running crawl validation');
		enhancedResult = await performEnhancedValidation({
			siteUrl: job.request.siteUrl,
			designerData,
			pageSlugs: Array.isArray(job.request.pageSlugs) ? job.request.pageSlugs : [],
			options: {
				...requestedOptions,
				skipAssets: !runAssets,
				skipContent: !runContent,
				skipAccessibility: !runAccessibility
			}
		}, env);

		await advance(65, 'Merging validation result sets');
		const merged = mergeReviewResults(job.request.siteUrl, designerResult, enhancedResult);

		// The browser check renders the pages the content crawl analyzed, so it
		// runs with the content check and covers the same scope. It takes longer
		// than waitUntil allows, so the job's Durable Object finishes the job.
		if (runContent) {
			const crawledUrls = enhancedResult?.analysis?.content?.pages?.map((page) => page.url) ?? [];
			job.analyzedUrls = crawledUrls;
			if (await reviewJobCancelled(env, job)) throw new Error('Job cancelled');
			job.pendingRendering = { urls: crawledUrls.length > 0 ? crawledUrls : [job.request.siteUrl], result: merged };
			updateJobProgress(job, 70, 'running', 'Loading pages in a browser');
			await persistReviewJobState(env, job);
			if (await scheduleRenderingStage(env, job.jobId)) return;
			job.pendingRendering = null;
			await finishReviewJob(
				env,
				job,
				withRenderingCategory(
					merged,
					summarizeRendering([], { pagesRequested: crawledUrls.length, unavailableReason: 'The browser check could not be scheduled.' })
				)
			);
			return;
		}

		if (await reviewJobCancelled(env, job)) throw new Error('Job cancelled');
		await finishReviewJob(env, job, merged);
	} catch (error) {
		job.status = job.cancelRequested ? 'cancelled' : 'failed';
		job.error = error instanceof Error ? error.message : String(error);
		job.message = job.cancelRequested ? 'Job cancelled' : 'Validation failed';
		job.updatedAt = new Date().toISOString();
		job.completedAt = job.updatedAt;
		pushJobEvent(job, 'error', {
			jobId: job.jobId,
			status: job.status,
			progress: job.progress,
			message: job.message,
			error: job.error
		});
		await persistReviewJobState(env, job);

		await emitTelemetry(env, {
			event: 'review.error',
			correlationId: job.correlationId,
			level: 'error',
			payload: {
				jobId: job.jobId,
				durationMs: Date.now() - startedAtMs,
				error: job.error
			}
		});
	}
}

/**
 * Mark a job complete with its final result. Used by both stages; the
 * Durable Object alarm stores the job itself, so it passes persist: false.
 */
async function finishReviewJob(env: unknown, job: ReviewJobState, result: any, persist = true): Promise<void> {
	job.status = 'completed';
	job.progress = 100;
	job.message = 'Validation complete';
	job.updatedAt = new Date().toISOString();
	job.completedAt = job.updatedAt;
	job.result = result;
	pushJobEvent(job, 'complete', {
		jobId: job.jobId,
		status: job.status,
		progress: job.progress,
		message: job.message
	});
	if (persist) await persistReviewJobState(env, job);

	await emitTelemetry(env, {
		event: 'review.complete',
		correlationId: job.correlationId,
		payload: {
			jobId: job.jobId,
			durationMs: Date.now() - Date.parse(job.startedAt),
			totalCategories: Array.isArray(result?.categories) ? result.categories.length : 0,
			fallbackUsed: job.fallbackUsed
		}
	});
}

async function scheduleRenderingStage(env: unknown, jobId: string): Promise<boolean> {
	const ns = getDurableNamespace(env);
	if (!ns) return false;
	try {
		const stub = ns.get(ns.idFromName(`job:${jobId}`));
		const response = await stub.fetch('https://internal/render', { method: 'POST' });
		return response.ok;
	} catch {
		return false;
	}
}

/** How long stage 2 may spend loading pages before it reports the rest as not rendered. */
const RENDERING_STAGE_BUDGET_MS = 4 * 60 * 1000;

/**
 * Stage 2: run the browser check and complete the job. Returns the updated
 * job; the caller (the Durable Object alarm) stores it. Never throws, because
 * a throwing alarm is retried.
 */
async function completeRenderingStage(job: ReviewJobState, env: unknown): Promise<ReviewJobState> {
	const pending = job.pendingRendering;
	if (!pending || TERMINAL_STATUSES.has(job.status)) return job;
	job.pendingRendering = null;
	try {
		const rendering = await validateRendering(
			(env as { BROWSER?: BrowserWorker } | undefined)?.BROWSER,
			pending.urls,
			{
				deadline: Date.now() + RENDERING_STAGE_BUDGET_MS,
				// Not set = enforce. See src/utils/browser-rendering.ts and wrangler.jsonc.
				policyMode: capturePolicyModeFrom((env as { CAPTURE_NETWORK_POLICY?: unknown } | undefined)?.CAPTURE_NETWORK_POLICY)
			}
		);
		await finishReviewJob(env, job, withRenderingCategory(pending.result, rendering), false);
	} catch (error) {
		job.status = 'failed';
		job.error = error instanceof Error ? error.message : String(error);
		job.message = 'Validation failed';
		job.updatedAt = new Date().toISOString();
		job.completedAt = job.updatedAt;
		pushJobEvent(job, 'error', { jobId: job.jobId, status: job.status, progress: job.progress, message: job.message, error: job.error });
	}
	return job;
}

/** Add the Browser Rendering category to a merged result and recount the summary. */
function withRenderingCategory(result: any, rendering: RenderingAnalysisResult): any {
	const categories = [
		...(Array.isArray(result?.categories) ? result.categories : []),
		{
			category: RENDERING_CATEGORY,
			passed: rendering.issues.every((issue) => issue.severity !== 'error'),
			issues: rendering.issues,
			stats: rendering.stats
		}
	];
	return { ...result, categories, summary: { ...(result?.summary ?? {}), ...summarizeSummaryFromCategories(categories) } };
}

async function handleDesignerValidation(request: Request): Promise<Response> {
	try {
		const body = (await request.json()) as { designerData: DesignerData; siteUrl?: string };
		if (!body.designerData) {
			return jsonResponse({ error: 'Missing required field: designerData' }, 400, request);
		}

		const result = await performDesignerValidation(body.designerData, body.siteUrl);
		return jsonResponse(result, 200, request);
	} catch (error) {
		return jsonResponse(
			{
				error: 'Designer validation failed',
				message: error instanceof Error ? error.message : 'Unknown error'
			},
			500,
			request
		);
	}
}

async function handleEnhancedValidation(request: Request, env?: unknown): Promise<Response> {
	try {
		const body = (await request.json()) as ValidationRequest;
		if (!body.siteUrl || !body.designerData) {
			return jsonResponse(
				{ error: 'Missing required fields: siteUrl and designerData' },
				400,
				request
			);
		}

		const result = await performEnhancedValidation(body, env);
		return jsonResponse(result, 200, request);
	} catch (error) {
		return jsonResponse(
			{
				error: 'Enhanced validation failed',
				message: error instanceof Error ? error.message : 'Unknown error'
			},
			500,
			request
		);
	}
}

async function performDesignerValidation(
	designerData: DesignerData,
	siteUrl?: string
): Promise<{ url: string | null; success: boolean; timestamp: string; categories: any[]; summary: any }> {
	const result = await validateDesignerData(designerData);
	return {
		url: siteUrl || null,
		success: true,
		timestamp: new Date().toISOString(),
		categories: result.categories,
		summary: result.summary
	};
}

/**
 * `POST /unused-styles` with `{ previewUrl }`: the Designer's Clean up list
 * for a preview link, and the adjusted list that gives the count. The
 * answer never echoes the link or its token.
 */
async function handleUnusedStylesByPreviewLink(request: Request, env?: unknown): Promise<Response> {
	let body: { previewUrl?: unknown } | null = null;
	try {
		body = (await request.json()) as { previewUrl?: unknown } | null;
	} catch {
		// An unreadable body is the same as no link.
	}
	const result = await checkUnusedStylesByPreviewLink(body?.previewUrl, previewSiteDataPathFromEnv(env), unusedStylesPolicyFromEnv(env), designerAltTextBlockFromEnv(env));
	return jsonResponse(result, result.status === 'unavailable' && result.reason === 'invalid_preview_link' ? 400 : 200, request);
}

function previewSiteDataPathFromEnv(env: unknown): string | undefined {
	const value = (env as { PREVIEW_SITE_DATA_PATH?: unknown } | null | undefined)?.PREVIEW_SITE_DATA_PATH;
	return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

async function performEnhancedValidation(body: ValidationRequest, env?: unknown): Promise<ValidationResponse> {
	const options = body.options || {};
	const cmsTemplateHints = extractCmsTemplateHints(body.designerData);

	const assetPromise = options.skipAssets
		? Promise.resolve(createEmptyAssetAnalysis())
		: validateAssets(body.siteUrl, body.designerData);

	const contentPromise = options.skipContent
		? Promise.resolve(createEmptyContentAnalysis())
		: validateContent(body.siteUrl, body.pageSlugs, {
			...options,
			// A run without Designer data sends a stub with pages only.
			pageListComplete: Array.isArray(body.designerData?.styles) && body.designerData.styles.length > 0,
			// Only the worker's own secret names the site data path.
			previewSiteDataPath: previewSiteDataPathFromEnv(env),
			unusedStylesPolicy: unusedStylesPolicyFromEnv(env),
			// Only the worker's own variable turns the block on. A request cannot set it.
			variableShareBlock: variableShareBlockFromEnv(env),
			designerAltTextBlock: designerAltTextBlockFromEnv(env)
		});

	const accessibilityPromise = options.skipAccessibility
		? Promise.resolve(createEmptyAccessibilityAnalysis())
		: validateAccessibility(body.siteUrl);

	const interactionsPromise = validateInteractions(body.siteUrl, body.pageSlugs, {
		maxPages: options.maxPages,
		cmsTemplateHints
	});
	const customCodePromise = validateCustomCode(body.siteUrl);

	const [assetAnalysis, rawContentAnalysis, rawAccessibilityAnalysis, interactionsAnalysis, customCodeAnalysis] = await Promise.all([
		assetPromise,
		contentPromise,
		accessibilityPromise,
		interactionsPromise,
		customCodePromise
	]);

	// The form label finding is an accessibility check: a run that turns accessibility off does not report it from the crawl either.
	const contentAnalysis = options.skipAccessibility
		? { ...rawContentAnalysis, issues: rawContentAnalysis.issues.filter((issue) => issue.id !== 'form-labels-missing') }
		: rawContentAnalysis;
	// The content crawl reports unlabeled form inputs on every page (check form-labels-missing). The home-page issue of the
	// accessibility check stays unless the content crawl audited the home page, so a run with the content check off, or one
	// whose crawl failed, still reports the home page.
	const contentAuditedHome = !options.skipContent && (contentAnalysis.pages ?? []).some((page) => {
		try {
			return new URL(page.url).pathname.replace(/\/+$/, '') === '';
		} catch {
			return false;
		}
	});
	const accessibilityAnalysis = contentAuditedHome
		? { ...rawAccessibilityAnalysis, issues: rawAccessibilityAnalysis.issues.filter((issue) => issue.id !== 'form-labels-missing') }
		: rawAccessibilityAnalysis;

	return {
		siteUrl: body.siteUrl,
		workerVersion: WORKER_VERSION,
		timestamp: new Date().toISOString(),
		analysis: {
			assets: assetAnalysis,
			content: contentAnalysis,
			accessibility: accessibilityAnalysis,
			interactions: interactionsAnalysis,
			customCode: customCodeAnalysis
		},
		summary: {
			totalIssues:
				assetAnalysis.issues.length +
				contentAnalysis.issues.length +
				accessibilityAnalysis.issues.length +
				interactionsAnalysis.issues.length +
				customCodeAnalysis.issues.length,
			criticalErrors: countCriticalErrors([
				assetAnalysis,
				contentAnalysis,
				accessibilityAnalysis,
				interactionsAnalysis,
				customCodeAnalysis
			]),
			coverageImprovement: '+27 percentage points'
		}
	};
}

function mergeReviewResults(
	siteUrl: string,
	designerResult: any | null,
	enhancedResult: ValidationResponse | null
): any {
	if (!designerResult && !enhancedResult) {
		return {
			url: siteUrl,
			success: false,
			categories: [],
			summary: {
				errors: 0,
				warnings: 0,
				infos: 0,
				passedCategories: 0,
				failedCategories: 0,
				totalErrors: 0,
				totalWarnings: 0,
				totalInfo: 0
			}
		};
	}

	if (!designerResult && enhancedResult) {
		const categories = [];
		if (enhancedResult.analysis?.assets) {
			categories.push({
				category: 'Assets & Images',
				passed: enhancedResult.analysis.assets.issues.filter((i: any) => i.severity === 'error').length === 0,
				issues: enhancedResult.analysis.assets.issues,
				stats: enhancedResult.analysis.assets.stats
			});
		}
		if (enhancedResult.analysis?.content) {
			categories.push({
				category: 'Content & Accessibility',
				passed: enhancedResult.analysis.content.issues.filter((i: any) => i.severity === 'error').length === 0,
				issues: enhancedResult.analysis.content.issues,
				stats: enhancedResult.analysis.content.stats
			});
		}
		if (enhancedResult.analysis?.accessibility) {
			const surfacedAccessibilityIssues = getSurfacedAccessibilityIssues(
				enhancedResult.analysis.accessibility,
				Boolean(enhancedResult.analysis?.content)
			);
			if (surfacedAccessibilityIssues.length > 0) {
				categories.push({
					category: 'Accessibility & WCAG',
					passed: surfacedAccessibilityIssues.filter((i: any) => i.severity === 'error').length === 0,
					issues: surfacedAccessibilityIssues,
					stats: enhancedResult.analysis.accessibility.stats
				});
			}
		}
		if (enhancedResult.analysis?.interactions) {
			categories.push({
				category: 'Interactions and GSAP',
				passed: enhancedResult.analysis.interactions.issues.filter((i: any) => i.severity === 'error').length === 0,
				issues: enhancedResult.analysis.interactions.issues,
				stats: enhancedResult.analysis.interactions.stats
			});
		}
		if (enhancedResult.analysis?.customCode) {
			categories.push({
				category: 'Custom Code & Site Settings',
				passed: enhancedResult.analysis.customCode.issues.filter((i: any) => i.severity === 'error').length === 0,
				issues: enhancedResult.analysis.customCode.issues,
				stats: enhancedResult.analysis.customCode.stats
			});
		}
		const summary = summarizeSummaryFromCategories(categories);
		return {
			url: siteUrl,
			success: true,
			categories,
			summary
		};
	}

	const merged = {
		...designerResult,
		url: siteUrl,
		success: true,
		categories: Array.isArray(designerResult.categories) ? [...designerResult.categories] : []
	};

	if (enhancedResult?.analysis?.assets) {
		merged.categories.push({
			category: 'Assets & Images',
			passed: enhancedResult.analysis.assets.issues.filter((i: any) => i.severity === 'error').length === 0,
			issues: enhancedResult.analysis.assets.issues,
			stats: enhancedResult.analysis.assets.stats
		});
	}

	if (enhancedResult?.analysis?.content) {
		merged.categories.push({
			category: 'Content & Accessibility',
			passed: enhancedResult.analysis.content.issues.filter((i: any) => i.severity === 'error').length === 0,
			issues: enhancedResult.analysis.content.issues,
			stats: enhancedResult.analysis.content.stats
		});
	}

	if (enhancedResult?.analysis?.accessibility) {
		const surfacedAccessibilityIssues = getSurfacedAccessibilityIssues(
			enhancedResult.analysis.accessibility,
			Boolean(enhancedResult.analysis?.content)
		);
		if (surfacedAccessibilityIssues.length > 0) {
			merged.categories.push({
				category: 'Accessibility & WCAG',
				passed: surfacedAccessibilityIssues.filter((i: any) => i.severity === 'error').length === 0,
				issues: surfacedAccessibilityIssues,
				stats: enhancedResult.analysis.accessibility.stats
			});
		}
	}

	if (enhancedResult?.analysis?.interactions) {
		merged.categories.push({
			category: 'Interactions and GSAP',
			passed: enhancedResult.analysis.interactions.issues.filter((i: any) => i.severity === 'error').length === 0,
			issues: enhancedResult.analysis.interactions.issues,
			stats: enhancedResult.analysis.interactions.stats
		});
	}

	if (enhancedResult?.analysis?.customCode) {
		merged.categories.push({
			category: 'Custom Code & Site Settings',
			passed: enhancedResult.analysis.customCode.issues.filter((i: any) => i.severity === 'error').length === 0,
			issues: enhancedResult.analysis.customCode.issues,
			stats: enhancedResult.analysis.customCode.stats
		});
	}

	const summary = summarizeSummaryFromCategories(merged.categories);
	merged.summary = summary;
	return merged;
}

function summarizeSummaryFromCategories(categories: Array<{ passed: boolean; issues: Array<{ severity: string }> }>) {
	const issues = categories.flatMap((category) =>
		Array.isArray(category.issues) ? category.issues : []
	);
	const totalErrors = issues.filter((issue) => issue.severity === 'error').length;
	const totalWarnings = issues.filter((issue) => issue.severity === 'warning').length;
	const totalInfo = issues.filter((issue) => issue.severity === 'info').length;
	const passedCategories = categories.filter((category) => category.passed).length;
	const failedCategories = Math.max(0, categories.length - passedCategories);
	return {
		errors: totalErrors,
		warnings: totalWarnings,
		infos: totalInfo,
		totalErrors,
		totalWarnings,
		totalInfo,
		passedCategories,
		failedCategories
	};
}

function getSurfacedAccessibilityIssues(
	accessibilityAnalysis: { issues?: Array<{ id: string; severity: string }> } | undefined,
	contentAnalysisIncluded: boolean
) {
	const issues = Array.isArray(accessibilityAnalysis?.issues)
		? accessibilityAnalysis.issues.filter((issue) => issue.id !== 'color-contrast-violations')
		: [];
	if (!contentAnalysisIncluded) {
		return issues;
	}

	const duplicateIssueIds = new Set(['missing-alt-text-critical', 'heading-structure-errors']);
	return issues.filter((issue) => !duplicateIssueIds.has(issue.id));
}

function normalizeChecks(checks: string[] | undefined): {
	designer: boolean;
	assets: boolean;
	content: boolean;
	accessibility: boolean;
} {
	if (!Array.isArray(checks) || checks.length === 0) {
		return {
			designer: true,
			assets: true,
			content: true,
			accessibility: true
		};
	}

	const normalized = new Set(checks.map((check) => String(check).toLowerCase()));
	return {
		designer: normalized.has('designer'),
		assets: normalized.has('assets') || normalized.has('asset'),
		content: normalized.has('content'),
		accessibility: normalized.has('accessibility')
	};
}

function createJobEventStream(
	env: unknown,
	jobId: string,
	initialJob: ReviewJobState
): ReadableStream<Uint8Array> {
	let cancelled = false;
	return new ReadableStream<Uint8Array>({
		start(controller) {
			let lastSeq = 0;
			let heartbeatCount = 0;

			const poll = async () => {
				if (cancelled) return;

				const liveJob = (await getReviewJobState(env, jobId)) || initialJob;
				if (!liveJob) {
					sendSseEvent(controller, 'error', { error: 'Job not found', jobId });
					controller.close();
					cancelled = true;
					return;
				}

				if (lastSeq === 0) {
					sendSseEvent(controller, 'status', toReviewStatus(liveJob));
				}

				const newEvents = liveJob.events.filter((event) => event.seq > lastSeq);
				for (const event of newEvents) {
					sendSseEvent(controller, event.type, event.payload);
					lastSeq = Math.max(lastSeq, event.seq);
				}

				if (TERMINAL_STATUSES.has(liveJob.status)) {
					controller.close();
					cancelled = true;
					return;
				}

				heartbeatCount += 1;
				if (heartbeatCount % 5 === 0) {
					sendSseEvent(controller, 'heartbeat', { jobId, ts: Date.now() });
				}

				setTimeout(() => {
					void poll();
				}, 1000);
			};

			void poll();
		},
		cancel() {
			cancelled = true;
		}
	});
}

function pushJobEvent(
	job: ReviewJobState,
	type: string,
	payload: Record<string, unknown>
): void {
	job.seq += 1;
	job.updatedAt = new Date().toISOString();
	const event: ReviewJobEvent = {
		seq: job.seq,
		type,
		payload,
		at: job.updatedAt
	};
	job.events.push(event);
	if (job.events.length > REVIEW_JOB_EVENT_LIMIT) {
		job.events.splice(0, job.events.length - REVIEW_JOB_EVENT_LIMIT);
	}
}

function updateJobProgress(
	job: ReviewJobState,
	progress: number,
	status: ReviewStatusResponse['status'],
	message: string
): void {
	job.progress = Math.max(0, Math.min(100, progress));
	job.status = status;
	job.message = message;
	pushJobEvent(job, 'progress', {
		jobId: job.jobId,
		status: job.status,
		progress: job.progress,
		message: job.message
	});
}

function toReviewStatus(job: ReviewJobState): ReviewStatusResponse {
	return {
		jobId: job.jobId,
		status: job.status,
		progress: job.progress,
		message: job.message,
		startedAt: job.startedAt,
		updatedAt: job.updatedAt,
		completedAt: job.completedAt,
		correlationId: job.correlationId,
		fallbackUsed: job.fallbackUsed,
		error: job.error || undefined,
		result: job.result ?? undefined
	};
}

function sendSseEvent(
	controller: ReadableStreamDefaultController<Uint8Array>,
	type: string,
	data: unknown
): void {
	const payload = JSON.stringify(data);
	controller.enqueue(encoder.encode(`event: ${type}\ndata: ${payload}\n\n`));
}

function cleanupOldJobs(): void {
	const threshold = Date.now() - REVIEW_JOB_RETENTION_MS;
	for (const [jobId, job] of reviewJobs.entries()) {
		const updatedAt = Date.parse(job.updatedAt);
		if (Number.isFinite(updatedAt) && updatedAt < threshold) {
			reviewJobs.delete(jobId);
		}
	}
}

async function getReviewJobState(
	env: unknown,
	jobId: string
): Promise<ReviewJobState | null> {
	// A running job may be finished by its Durable Object alarm, which this
	// isolate's memory never sees, so only a terminal job is served from memory.
	const inMemory = reviewJobs.get(jobId);
	if (inMemory && TERMINAL_STATUSES.has(inMemory.status)) return inMemory;

	const persisted = await readDurableState(env, `job:${jobId}`);
	if (!persisted) return inMemory ?? null;

	const restored = reviveReviewJobState(persisted as ReviewJobState);
	reviewJobs.set(jobId, restored);
	return restored;
}

/** True when this job or its stored copy has a cancel request; marks this job too. */
async function reviewJobCancelled(env: unknown, job: ReviewJobState): Promise<boolean> {
	if (job.cancelRequested) return true;
	const stored = (await readDurableState(env, `job:${job.jobId}`)) as Partial<ReviewJobState> | null;
	if (stored?.cancelRequested || stored?.status === 'cancelled') job.cancelRequested = true;
	return job.cancelRequested;
}

async function persistReviewJobState(env: unknown, job: ReviewJobState): Promise<void> {
	reviewJobs.set(job.jobId, job);
	await writeDurableState(env, `job:${job.jobId}`, pruneReviewJobState(job));
}

async function getSnippetTokenState(
	env: unknown,
	siteId: string
): Promise<SnippetTokenRecord | null> {
	const inMemory = snippetTokens.get(siteId);
	if (inMemory) return inMemory;

	const persisted = await readDurableState(env, `snippet:${siteId}`);
	if (!persisted) return null;

	const record = persisted as SnippetTokenRecord;
	snippetTokens.set(siteId, record);
	return record;
}

async function persistSnippetTokenState(
	env: unknown,
	record: SnippetTokenRecord
): Promise<void> {
	snippetTokens.set(record.siteId, record);
	await writeDurableState(env, `snippet:${record.siteId}`, record);

	if (record.bridgeToken) {
		const bridgeTokenSha256 = await sha256Hex(record.bridgeToken);
		const lookup: SnippetTokenLookupRecord = {
			bridgeTokenSha256,
			siteId: record.siteId,
			updatedAt: record.updatedAt,
			rawBridgeTokenStored: false
		};
		snippetTokenLookups.set(bridgeTokenSha256, lookup);
		await writeDurableState(env, `snippet-token:${bridgeTokenSha256}`, lookup);
	}
}

async function getSnippetTokenLookupState(
	env: unknown,
	bridgeTokenSha256: string
): Promise<SnippetTokenLookupRecord | null> {
	const inMemory = snippetTokenLookups.get(bridgeTokenSha256);
	if (inMemory) return inMemory;

	const persisted = await readDurableState(env, `snippet-token:${bridgeTokenSha256}`);
	if (!persisted) return null;

	const record = persisted as SnippetTokenLookupRecord;
	snippetTokenLookups.set(bridgeTokenSha256, record);
	return record;
}

async function getPublishedHostLookupState(
	env: unknown,
	publishedHost: string
): Promise<PublishedHostLookupRecord | null> {
	const publishedHostSha256 = await sha256Hex(publishedHost);
	const inMemory = publishedHostLookups.get(publishedHostSha256);
	if (inMemory) return inMemory;

	const persisted = await readDurableState(env, `published-host:${publishedHostSha256}`);
	if (!persisted) return null;

	const record = persisted as PublishedHostLookupRecord;
	publishedHostLookups.set(publishedHostSha256, record);
	return record;
}

/**
 * Write the host → site mappings for the latest verified host set and retire
 * mappings from the previous verification that are no longer in it, so a
 * renamed or removed domain cannot keep resolving to this site's record.
 */
async function persistPublishedHostLookups(
	env: unknown,
	siteId: string,
	publishedHosts: string[],
	updatedAt: string,
	previousHosts: string[] = []
): Promise<void> {
	for (const publishedHost of publishedHosts) {
		const publishedHostSha256 = await sha256Hex(publishedHost);
		const lookup: PublishedHostLookupRecord = { publishedHostSha256, siteId, updatedAt };
		publishedHostLookups.set(publishedHostSha256, lookup);
		await writeDurableState(env, `published-host:${publishedHostSha256}`, lookup);
	}
	const current = new Set(publishedHosts);
	for (const staleHost of previousHosts.filter((host) => !current.has(host))) {
		const publishedHostSha256 = await sha256Hex(staleHost);
		const existing = await getPublishedHostLookupState(env, staleHost);
		// Only retire a mapping this site still owns; another site may have claimed the host since.
		if (existing && existing.siteId !== siteId) continue;
		publishedHostLookups.delete(publishedHostSha256);
		await deleteDurableState(env, `published-host:${publishedHostSha256}`);
	}
}

async function getSubmissionState(
	env: unknown,
	siteId: string
): Promise<SubmissionRateLimitState | null> {
	const inMemory = submissionStates.get(siteId);
	if (inMemory) return inMemory;

	const persisted = await readDurableState(env, `submission:${siteId}`);
	if (!persisted) return null;

	const record = reviveSubmissionState(persisted as SubmissionRateLimitState);
	submissionStates.set(siteId, record);
	return record;
}

async function persistSubmissionState(
	env: unknown,
	record: SubmissionRateLimitState
): Promise<void> {
	const normalized = reviveSubmissionState(record);
	submissionStates.set(record.siteId, normalized);
	await writeDurableState(env, `submission:${record.siteId}`, normalized);
}

async function getValidationResultState(
	env: unknown,
	siteId: string
): Promise<ValidationResultRecord | null> {
	const inMemory = validationResultRecords.get(siteId);
	if (inMemory) return inMemory;

	const persisted = await readDurableState(env, `validation-result:${siteId}`);
	if (!persisted) return null;

	const record = persisted as ValidationResultRecord;
	validationResultRecords.set(siteId, record);
	return record;
}

async function persistValidationResultState(
	env: unknown,
	record: ValidationResultRecord
): Promise<void> {
	validationResultRecords.set(record.siteId, record);
	await writeDurableState(env, `validation-result:${record.siteId}`, record);
}

async function getBridgeUsageIndexState(env: unknown): Promise<BridgeUsageIndexState> {
	const persisted = await readDurableState(env, BRIDGE_USAGE_INDEX_STATE_KEY);
	if (persisted) {
		const restored = reviveBridgeUsageIndexState(persisted);
		bridgeUsageRecords.clear();
		for (const record of restored.records) {
			bridgeUsageRecords.set(record.siteId, record);
		}
		return restored;
	}

	const records = Array.from(bridgeUsageRecords.values()).sort(sortBridgeUsageRecords);
	return {
		schemaVersion: BRIDGE_USAGE_SCHEMA_VERSION,
		updatedAt: records[0]?.lastSeenAt || new Date(0).toISOString(),
		rawBridgeTokenStored: false,
		records
	};
}

async function persistBridgeUsageIndexState(
	env: unknown,
	state: BridgeUsageIndexState
): Promise<void> {
	bridgeUsageRecords.clear();
	for (const record of state.records) {
		bridgeUsageRecords.set(record.siteId, record);
	}
	await writeDurableState(env, BRIDGE_USAGE_INDEX_STATE_KEY, state);
}

async function recordBridgeUsage(env: unknown, update: BridgeUsageIndexUpdate): Promise<void> {
	try {
		const siteId = normalizeSiteId(update.siteId);
		if (!siteId) return;

		const eventAt = normalizeIsoTimestamp(update.eventAt) || new Date().toISOString();
		const state = await getBridgeUsageIndexState(env);
		const bySite = new Map(state.records.map((record) => [record.siteId, record]));
		const existing = bySite.get(siteId);
		const eventCounts = incrementBridgeUsageEventCount(existing?.eventCounts, update.event);
		const siteUrl = normalizeSiteUrl(update.siteUrl || null) || existing?.siteUrl;
		const next: BridgeUsageIndexRecord = {
			schemaVersion: BRIDGE_USAGE_SCHEMA_VERSION,
			siteId,
			siteName: update.siteName !== undefined ? update.siteName : existing?.siteName || null,
			siteUrl,
			snippetVersion: update.snippetVersion || existing?.snippetVersion,
			installMethod: update.installMethod || existing?.installMethod,
			status: update.status || existing?.status || 'pending_manual',
			installed: typeof update.installed === 'boolean' ? update.installed : existing?.installed || false,
			firstSeenAt: existing?.firstSeenAt || eventAt,
			lastSeenAt: eventAt,
			lastEvent: update.event,
			lastInstallAt: update.lastInstallAt || existing?.lastInstallAt,
			lastStatusCheckAt: update.lastStatusCheckAt || existing?.lastStatusCheckAt,
			lastTokenRotatedAt: update.lastTokenRotatedAt || existing?.lastTokenRotatedAt,
			lastSubmissionAt: update.lastSubmissionAt || existing?.lastSubmissionAt,
			lastLatestLookupAt: update.lastLatestLookupAt || existing?.lastLatestLookupAt,
			lastKnownMessage: sanitizeBridgeUsageMessage(update.lastKnownMessage) || existing?.lastKnownMessage,
			latestResult: update.latestResult || existing?.latestResult,
			eventCounts,
			rawBridgeTokenStored: false
		};

		bySite.set(siteId, next);
		const records = Array.from(bySite.values())
			.sort(sortBridgeUsageRecords)
			.slice(0, BRIDGE_USAGE_MAX_RECORDS);
		await persistBridgeUsageIndexState(env, {
			schemaVersion: BRIDGE_USAGE_SCHEMA_VERSION,
			updatedAt: eventAt,
			rawBridgeTokenStored: false,
			records
		});
	} catch (error) {
		await emitTelemetry(env, {
			event: 'bridge_usage.persist_failed',
			correlationId: normalizeCorrelationId(update.correlationId || `bridge_usage_${update.siteId}`),
			level: 'error',
			payload: {
				siteId: update.siteId,
				usageEvent: update.event,
				message: error instanceof Error ? error.message : String(error)
			}
		});
	}
}

function snapshotLatestResultForBridgeUsage(record: ValidationResultRecord): BridgeUsageLatestResultSnapshot {
	return {
		submittedAt: record.submittedAt,
		correlationId: record.correlationId,
		payloadHash: record.payloadHash,
		passed: record.summary.passed,
		summary: record.summary,
		artifact: record.artifact
	};
}

function reviveBridgeUsageIndexState(raw: unknown): BridgeUsageIndexState {
	const maybeState = raw as Partial<BridgeUsageIndexState> | null;
	const records = Array.isArray(maybeState?.records)
		? maybeState.records
			.map(reviveBridgeUsageRecord)
			.filter((record): record is BridgeUsageIndexRecord => Boolean(record))
			.sort(sortBridgeUsageRecords)
			.slice(0, BRIDGE_USAGE_MAX_RECORDS)
		: [];
	return {
		schemaVersion: BRIDGE_USAGE_SCHEMA_VERSION,
		updatedAt: normalizeIsoTimestamp(maybeState?.updatedAt) || records[0]?.lastSeenAt || new Date(0).toISOString(),
		rawBridgeTokenStored: false,
		records
	};
}

function reviveBridgeUsageRecord(raw: unknown): BridgeUsageIndexRecord | null {
	const value = raw as Partial<BridgeUsageIndexRecord> | null;
	const siteId = normalizeSiteId(value?.siteId);
	if (!siteId) return null;
	const lastSeenAt = normalizeIsoTimestamp(value?.lastSeenAt) || new Date(0).toISOString();
	const firstSeenAt = normalizeIsoTimestamp(value?.firstSeenAt) || lastSeenAt;
	const status = value?.status === 'active' || value?.status === 'failed' || value?.status === 'pending_manual'
		? value.status
		: 'pending_manual';
	const lastEvent = isBridgeUsageEvent(value?.lastEvent) ? value.lastEvent : 'snippet_status';

	return {
		schemaVersion: BRIDGE_USAGE_SCHEMA_VERSION,
		siteId,
		siteName: typeof value?.siteName === 'string' ? value.siteName : null,
		siteUrl: typeof value?.siteUrl === 'string' ? value.siteUrl : undefined,
		snippetVersion: typeof value?.snippetVersion === 'string' ? value.snippetVersion : undefined,
		installMethod: value?.installMethod === 'webflow-api' || value?.installMethod === 'manual-fallback'
			? value.installMethod
			: undefined,
		status,
		installed: Boolean(value?.installed),
		firstSeenAt,
		lastSeenAt,
		lastEvent,
		lastInstallAt: normalizeIsoTimestamp(value?.lastInstallAt) || undefined,
		lastStatusCheckAt: normalizeIsoTimestamp(value?.lastStatusCheckAt) || undefined,
		lastTokenRotatedAt: normalizeIsoTimestamp(value?.lastTokenRotatedAt) || undefined,
		lastSubmissionAt: normalizeIsoTimestamp(value?.lastSubmissionAt) || undefined,
		lastLatestLookupAt: normalizeIsoTimestamp(value?.lastLatestLookupAt) || undefined,
		lastKnownMessage: sanitizeBridgeUsageMessage(value?.lastKnownMessage),
		latestResult: reviveBridgeUsageLatestResult(value?.latestResult),
		eventCounts: reviveBridgeUsageEventCounts(value?.eventCounts),
		rawBridgeTokenStored: false
	};
}

function reviveBridgeUsageLatestResult(raw: unknown): BridgeUsageLatestResultSnapshot | undefined {
	const value = raw as Partial<BridgeUsageLatestResultSnapshot> | null;
	const submittedAt = normalizeIsoTimestamp(value?.submittedAt);
	if (!submittedAt || !value?.summary) return undefined;
	return {
		submittedAt,
		correlationId: typeof value.correlationId === 'string' ? value.correlationId : '',
		payloadHash: typeof value.payloadHash === 'string' ? value.payloadHash : '',
		passed: Boolean(value.passed),
		summary: value.summary as ValidationSubmissionSummary,
		artifact: value.artifact || { persisted: false, reason: 'r2_not_configured' }
	};
}

function reviveBridgeUsageEventCounts(raw: unknown): BridgeUsageEventCounters {
	const value = raw as Partial<BridgeUsageEventCounters> | null;
	return {
		install: toNonNegativeInteger(value?.install),
		status: toNonNegativeInteger(value?.status),
		rotate: toNonNegativeInteger(value?.rotate),
		submit: toNonNegativeInteger(value?.submit),
		latestLookup: toNonNegativeInteger(value?.latestLookup),
		replyGateShadow: toNonNegativeInteger(value?.replyGateShadow)
	};
}

function incrementBridgeUsageEventCount(
	raw: BridgeUsageEventCounters | undefined,
	event: BridgeUsageEvent
): BridgeUsageEventCounters {
	const counts = reviveBridgeUsageEventCounts(raw);
	switch (event) {
		case 'snippet_install':
			counts.install++;
			break;
		case 'snippet_status':
			counts.status++;
			break;
		case 'snippet_rotate':
			counts.rotate++;
			break;
		case 'validation_submit':
			counts.submit++;
			break;
		case 'latest_lookup':
			counts.latestLookup++;
			break;
		case 'reply_gate_shadow':
			counts.replyGateShadow++;
			break;
	}
	return counts;
}

function parseBridgeUsageFilters(url: URL): {
	limit: number;
	siteId?: string;
	status?: SnippetTokenRecord['status'];
	installed?: boolean;
	hasLatestResult?: boolean;
	since?: string;
	sinceMs?: number;
	query?: string;
} | { error: string } {
	const limitRaw = url.searchParams.get('limit');
	const limit = limitRaw
		? Math.min(Math.max(Number.parseInt(limitRaw, 10) || BRIDGE_USAGE_DEFAULT_LIMIT, 1), BRIDGE_USAGE_MAX_LIMIT)
		: BRIDGE_USAGE_DEFAULT_LIMIT;
	const siteId = normalizeSiteId(url.searchParams.get('siteId')) || undefined;
	const statusRaw = url.searchParams.get('status');
	const status = statusRaw && statusRaw !== 'any'
		? statusRaw === 'active' || statusRaw === 'pending_manual' || statusRaw === 'failed'
			? statusRaw
			: null
		: undefined;
	if (statusRaw && statusRaw !== 'any' && !status) return { error: 'Invalid status filter.' };

	const installed = parseBooleanFilter(url.searchParams.get('installed'));
	if (installed === 'invalid') return { error: 'Invalid installed filter. Use true or false.' };
	const hasLatestResult = parseBooleanFilter(url.searchParams.get('hasLatestResult'));
	if (hasLatestResult === 'invalid') return { error: 'Invalid hasLatestResult filter. Use true or false.' };

	const since = url.searchParams.get('since') || undefined;
	const sinceMs = since ? Date.parse(since) : undefined;
	if (since && !Number.isFinite(sinceMs)) return { error: 'Invalid since filter. Use an ISO timestamp.' };

	const query = url.searchParams.get('q')?.trim().toLowerCase() || undefined;
	return {
		limit,
		siteId,
		status: status || undefined,
		installed: installed === undefined ? undefined : installed,
		hasLatestResult: hasLatestResult === undefined ? undefined : hasLatestResult,
		since,
		sinceMs,
		query
	};
}

function parseBooleanFilter(value: string | null): boolean | undefined | 'invalid' {
	if (value === null || value === '') return undefined;
	if (/^(true|1|yes)$/i.test(value)) return true;
	if (/^(false|0|no)$/i.test(value)) return false;
	return 'invalid';
}

function authorizeBridgeUsageRequest(
	request: Request,
	env: unknown,
	/** The one secret to check. Default: the bridge usage secret, else the Validator admin secret. */
	only?: 'VALIDATOR_ADMIN_TOKEN'
): { authorized: true } | { authorized: false; status: number; message: string } {
	const configuredToken = only
		? readEnvString(env, only)
		: readEnvString(env, 'VALIDATOR_BRIDGE_USAGE_ADMIN_TOKEN') || readEnvString(env, 'VALIDATOR_ADMIN_TOKEN');
	if (!configuredToken) {
		return {
			authorized: false,
			status: 503,
			message: only
				? `Not configured. Set ${only}.`
				: 'Bridge usage listing is not configured. Set VALIDATOR_BRIDGE_USAGE_ADMIN_TOKEN or VALIDATOR_ADMIN_TOKEN.'
		};
	}

	const authHeader = request.headers.get('Authorization') || '';
	const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
	const providedToken = bearerMatch?.[1] || request.headers.get('X-Validator-Admin-Token') || '';
	if (!providedToken) {
		return { authorized: false, status: 401, message: 'Missing bridge usage admin token.' };
	}
	if (providedToken !== configuredToken) {
		return { authorized: false, status: 403, message: 'Invalid bridge usage admin token.' };
	}
	return { authorized: true };
}

function sanitizeBridgeUsageRecordForResponse(record: BridgeUsageIndexRecord) {
	return {
		...record,
		rawBridgeTokenStored: false
	};
}

function isBridgeUsageEvent(value: unknown): value is BridgeUsageEvent {
	return value === 'snippet_install' ||
		value === 'snippet_status' ||
		value === 'snippet_rotate' ||
		value === 'validation_submit' ||
		value === 'latest_lookup' ||
		value === 'reply_gate_shadow';
}

function sortBridgeUsageRecords(a: BridgeUsageIndexRecord, b: BridgeUsageIndexRecord): number {
	return Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt);
}

function normalizeIsoTimestamp(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	const parsed = Date.parse(value);
	if (!Number.isFinite(parsed)) return undefined;
	return new Date(parsed).toISOString();
}

function sanitizeBridgeUsageMessage(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	const trimmed = value.replace(/\s+/g, ' ').trim();
	if (!trimmed) return undefined;
	return trimmed.length > 300 ? `${trimmed.slice(0, 297)}...` : trimmed;
}

function toNonNegativeInteger(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value) && value > 0
		? Math.floor(value)
		: 0;
}

function pruneReviewJobState(job: ReviewJobState): ReviewJobState {
	return {
		...job,
		events: Array.isArray(job.events) ? job.events.slice(-REVIEW_JOB_EVENT_LIMIT) : []
	};
}

function reviveReviewJobState(raw: ReviewJobState): ReviewJobState {
	return {
		...raw,
		events: Array.isArray(raw.events) ? raw.events : [],
		seq: Number.isFinite(raw.seq) ? raw.seq : 0,
		cancelRequested: Boolean(raw.cancelRequested)
	};
}

function reviveSubmissionState(raw: SubmissionRateLimitState): SubmissionRateLimitState {
	return {
		siteId: raw.siteId,
		updatedAt:
			typeof raw.updatedAt === 'string' && raw.updatedAt !== ''
				? raw.updatedAt
				: new Date().toISOString(),
		attempts: Array.isArray(raw.attempts) ? raw.attempts : []
	};
}

function getDurableNamespace(env: unknown): DurableObjectNamespace | null {
	const candidate = (env as { REVIEW_JOBS_DO?: DurableObjectNamespace } | undefined)
		?.REVIEW_JOBS_DO;
	return candidate ?? null;
}

async function readDurableState(env: unknown, name: string): Promise<unknown | null> {
	const ns = getDurableNamespace(env);
	if (!ns) return null;
	try {
		const stub = ns.get(ns.idFromName(name));
		const response = await stub.fetch('https://internal/state', { method: 'GET' });
		if (response.status === 404) return null;
		if (!response.ok) return null;
		return await response.json();
	} catch {
		return null;
	}
}

async function deleteDurableState(env: unknown, name: string): Promise<void> {
	const ns = getDurableNamespace(env);
	if (!ns) return;
	try {
		const stub = ns.get(ns.idFromName(name));
		await stub.fetch('https://internal/state', { method: 'DELETE' });
	} catch {
		// A failed retire leaves a stale mapping; the next verification retries it.
	}
}

async function writeDurableState(
	env: unknown,
	name: string,
	value: unknown
): Promise<void> {
	const ns = getDurableNamespace(env);
	if (!ns) return;
	const stub = ns.get(ns.idFromName(name));
	await stub.fetch('https://internal/state', {
		method: 'PUT',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(value)
	});
}

const TELEMETRY_SECRET_KEYS = new Set(['accesstoken', 'access_token', 'authorization', 'bridgetoken']);

function redactTelemetryPayload(value: unknown, depth = 0): unknown {
	if (depth > 6 || !value || typeof value !== 'object') return value;
	if (Array.isArray(value)) return value.map((item) => redactTelemetryPayload(item, depth + 1));
	return Object.fromEntries(
		Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
			key,
			TELEMETRY_SECRET_KEYS.has(key.toLowerCase()) ? '[redacted]' : redactTelemetryPayload(entry, depth + 1)
		])
	);
}

async function emitTelemetry(env: unknown, event: TelemetryEvent): Promise<void> {
	const payload = {
		event: event.event,
		correlationId: event.correlationId,
		level: event.level || 'info',
		timestamp: new Date().toISOString(),
		...(redactTelemetryPayload(event.payload) as Record<string, unknown>)
	};
	const line = JSON.stringify(payload);
	if (event.level === 'error') {
		console.error(line);
	} else {
		console.log(line);
	}
	await emitLangfuseTrace(env, payload).catch(() => undefined);
}

async function emitLangfuseTrace(
	env: unknown,
	payload: Record<string, unknown>
): Promise<void> {
	const publicKey = readEnvString(env, 'LANGFUSE_PUBLIC_KEY');
	const secretKey = readEnvString(env, 'LANGFUSE_SECRET_KEY');
	if (!publicKey || !secretKey) return;

	const host =
		readEnvString(env, 'LANGFUSE_BASE_URL') ??
		readEnvString(env, 'LANGFUSE_HOST') ??
		DEFAULT_LANGFUSE_HOST;
	const projectName = readEnvString(env, 'LANGFUSE_PROJECT_NAME') ?? 'webflow-validation-worker';
	const nextKey = `${publicKey}::${secretKey}::${host}::${projectName}`;

	if (!langfuseClient || langfuseClientKey !== nextKey) {
		langfuseClient = new Langfuse({
			publicKey,
			secretKey,
			baseUrl: host,
			flushAt: 1,
			flushInterval: 250
		});
		langfuseClientKey = nextKey;
	}

	const trace = langfuseClient.trace({
		name: 'webflow-validation-worker:event',
		input: payload,
		metadata: {
			correlationId: payload.correlationId,
			projectName,
			source: 'webflow-validation-worker'
		},
		tags: ['webflow', 'validation', String(payload.event ?? 'event')]
	});
	trace
		.span({
			name: String(payload.event ?? 'validation-event'),
			input: payload,
			metadata: {
				correlationId: payload.correlationId,
				level: payload.level,
				source: 'webflow-validation-worker'
			},
			level: payload.level === 'error' ? 'ERROR' : 'DEFAULT'
		})
		.end();
	await langfuseClient.flushAsync();
}

function normalizeSiteUrl(value: string | null): string | null {
	if (!value) return null;
	const trimmed = value.trim();
	if (trimmed === '') return null;

	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
		return parsed.toString();
	} catch {
		return null;
	}
}

async function verifyManualSnippetStatus(
	env: unknown,
	record: SnippetTokenRecord,
	siteUrl: string
): Promise<SnippetTokenRecord> {
	try {
		const htmlResult = await fetchHTML(siteUrl);
		const hasMarker = htmlResult.html.includes(REVIEW_SNIPPET_MARKER);
		const hasToken = htmlResult.html.includes(record.bridgeToken);
		const hasReviewScript = htmlResult.html.includes(REVIEW_SNIPPET_ASSET_PATH);

		if (hasMarker && hasToken && hasReviewScript) {
			const verifiedRecord: SnippetTokenRecord = {
				...record,
				status: 'active',
				installed: true,
				message:
					'Published review surface verified on the published site. Agents can use published-site audits; interactive reviewers still complete Designer-only checks.',
				updatedAt: new Date().toISOString()
			};
			await persistSnippetTokenState(env, verifiedRecord);
			await emitTelemetry(env, {
				event: 'snippet.verify_manual.success',
				correlationId: normalizeCorrelationId(`snippet_${record.siteId}`),
				payload: { siteId: record.siteId, siteUrl }
			});
			return verifiedRecord;
		}

		const pendingRecord: SnippetTokenRecord = {
			...record,
			status: 'pending_manual',
			installed: false,
			message:
				hasMarker && hasToken
					? 'Bridge token detected, but the published review script is missing. Publish the full bridge + review surface snippet and re-check.'
					: 'Manual snippet not detected on the published site yet. Publish the full bridge + review surface snippet and re-check.',
			updatedAt: new Date().toISOString()
		};
		await persistSnippetTokenState(env, pendingRecord);
		return pendingRecord;
	} catch (error) {
		const pendingRecord: SnippetTokenRecord = {
			...record,
			status: 'pending_manual',
			installed: false,
			message: `Could not verify the published site yet: ${
				error instanceof Error ? error.message : String(error)
			}`,
			updatedAt: new Date().toISOString()
		};
		await persistSnippetTokenState(env, pendingRecord);
		await emitTelemetry(env, {
			event: 'snippet.verify_manual.failed',
			correlationId: normalizeCorrelationId(`snippet_${record.siteId}`),
			level: 'error',
			payload: {
				siteId: record.siteId,
				siteUrl,
				message: error instanceof Error ? error.message : String(error)
			}
		});
		return pendingRecord;
	}
}

function normalizeSiteId(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	if (trimmed === '' || trimmed.length > 128) return null;
	if (/\s/.test(trimmed)) return null;
	return trimmed;
}

function normalizeSha256(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const normalized = value.trim().toLowerCase();
	return /^[a-f0-9]{64}$/.test(normalized) ? normalized : null;
}

function sanitizeValidationResults(
	validationResults: ValidationSubmitRequest['validationResults']
): ValidationSubmitRequest['validationResults'] {
	const rawSummary =
		validationResults && typeof validationResults.summary === 'object'
			? (validationResults.summary as Record<string, unknown>)
			: {};
	const summary = {
		errors: readSummaryCount(rawSummary, ['errors']),
		warnings: readSummaryCount(rawSummary, ['warnings']),
		infos: readSummaryCount(rawSummary, ['infos']),
		totalErrors: readSummaryCount(rawSummary, ['totalErrors', 'errors']),
		totalWarnings: readSummaryCount(rawSummary, ['totalWarnings', 'warnings']),
		totalInfo: readSummaryCount(rawSummary, ['totalInfo', 'infos']),
		passedCategories: readSummaryCount(rawSummary, ['passedCategories']),
		failedCategories: readSummaryCount(rawSummary, ['failedCategories'])
	};
	const categories = Array.isArray(validationResults?.categories)
		? validationResults.categories.map((category) => ({
					category:
						typeof category?.category === 'string' ? category.category : 'Uncategorized',
					passed: Boolean(category?.passed),
					issues: Array.isArray(category?.issues)
						? category.issues
								.map(sanitizeValidationIssue)
								.filter((issue): issue is ValidationCategoryIssueDetail => issue !== null)
						: [],
					...sanitizeCategoryStats((category as { stats?: unknown } | undefined)?.stats)
			  }))
		: [];

	return {
		url:
			typeof validationResults?.url === 'string' && validationResults.url.trim() !== ''
				? validationResults.url.trim()
				: undefined,
		summary,
		categories,
		scope: sanitizeValidationScope(validationResults?.scope)
	};
}

const CATEGORY_STATS_KEY_LIMIT = 40;
const CATEGORY_STATS_STRING_MAX_LENGTH = 200;

/**
 * Keep a category's flat stats (numbers, booleans, short strings, short string
 * lists) so stored runs can answer questions the issue messages cannot, such as
 * whether any variable mode is bound to a breakpoint. Nested objects are dropped.
 */
function sanitizeCategoryStats(value: unknown): { stats?: Record<string, unknown> } {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
	const stats: Record<string, unknown> = {};
	for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
		if (Object.keys(stats).length >= CATEGORY_STATS_KEY_LIMIT) break;
		if (key.length > 64) continue;
		if (typeof raw === 'boolean' || (typeof raw === 'number' && Number.isFinite(raw))) stats[key] = raw;
		else if (typeof raw === 'string') stats[key] = raw.slice(0, CATEGORY_STATS_STRING_MAX_LENGTH);
		else if (Array.isArray(raw) && raw.every((item) => typeof item === 'string')) {
			stats[key] = raw.slice(0, ISSUE_DETAIL_PAGE_LIMIT).map((item) => item.slice(0, CATEGORY_STATS_STRING_MAX_LENGTH));
		}
	}
	return Object.keys(stats).length > 0 ? { stats } : {};
}

const ISSUE_ID_MAX_LENGTH = 128;
const ISSUE_MESSAGE_MAX_LENGTH = 4000;
const ISSUE_FIX_MAX_LENGTH = 4000;
const ISSUE_LOCATION_MAX_LENGTH = 1000;
const ISSUE_DETAIL_LABEL_MAX_LENGTH = 1000;
const ISSUE_DETAIL_PAGE_LIMIT = 10;
const ISSUE_DETAIL_DUPLICATE_GROUP_LIMIT = 5;
const ISSUE_DETAIL_DUPLICATE_MEMBER_LIMIT = 6;

function sanitizeBoundedString(value: unknown, maxLength: number): string | undefined {
	if (typeof value !== 'string') return undefined;
	const trimmed = value.trim();
	if (trimmed === '') return undefined;
	return trimmed.slice(0, maxLength);
}

/** Reviewer-standard issues list pages as { url, detail }; keep both as one label. */
function labelText(value: unknown): unknown {
	if (!value || typeof value !== 'object') return value;
	const { url, detail } = value as { url?: unknown; detail?: unknown };
	return [url, detail].filter((part) => typeof part === 'string' && part.trim() !== '').join(' — ');
}

function sanitizeLabelList(value: unknown): string[] {
	return Array.isArray(value)
		? value
				.map((label) => sanitizeBoundedString(labelText(label), ISSUE_DETAIL_LABEL_MAX_LENGTH))
				.filter((label): label is string => Boolean(label))
				.slice(0, ISSUE_DETAIL_PAGE_LIMIT)
		: [];
}

function sanitizeIssueDetails(value: unknown): ValidationCategoryIssueDetail['details'] | undefined {
	if (!value || typeof value !== 'object') return undefined;
	const details = value as Record<string, unknown>;
	const pages = sanitizeLabelList(details.pages);
	const samples = sanitizeLabelList(details.samples);
	const locations = sanitizeLabelList(details.locations);
	const duplicates = Array.isArray(details.duplicates)
		? details.duplicates
				.filter((group): group is unknown[] => Array.isArray(group))
				.map((group) =>
					group
						.map((page) => sanitizeBoundedString(page, ISSUE_DETAIL_LABEL_MAX_LENGTH))
						.filter((page): page is string => Boolean(page))
						.slice(0, ISSUE_DETAIL_DUPLICATE_MEMBER_LIMIT)
				)
				.filter((group) => group.length > 0)
				.slice(0, ISSUE_DETAIL_DUPLICATE_GROUP_LIMIT)
		: [];

	if (pages.length === 0 && duplicates.length === 0 && samples.length === 0 && locations.length === 0) return undefined;
	return {
		...(pages.length > 0 ? { pages } : {}),
		...(duplicates.length > 0 ? { duplicates } : {}),
		...(samples.length > 0 ? { samples } : {}),
		...(locations.length > 0 ? { locations } : {})
	};
}

function sanitizeValidationIssue(value: unknown): ValidationCategoryIssueDetail | null {
	if (!value || typeof value !== 'object') return null;
	const issue = value as Record<string, unknown>;
	const message = sanitizeBoundedString(issue.message, ISSUE_MESSAGE_MAX_LENGTH);
	if (!message) return null;
	const severity =
		issue.severity === 'error' || issue.severity === 'warning' || issue.severity === 'info'
			? issue.severity
			: 'info';
	const id = sanitizeBoundedString(issue.id, ISSUE_ID_MAX_LENGTH);
	const howToFix = sanitizeBoundedString(issue.howToFix, ISSUE_FIX_MAX_LENGTH);
	const location = sanitizeBoundedString(issue.location, ISSUE_LOCATION_MAX_LENGTH);
	const details = sanitizeIssueDetails(issue.details);

	return {
		...(id ? { id } : {}),
		severity,
		message,
		...(howToFix ? { howToFix } : {}),
		...(location ? { location } : {}),
		...(details ? { details } : {})
	};
}

interface ClientRunTimings {
	steps: Record<string, number>;
	counts: Record<string, number>;
}

const RUN_TIMING_KEY = /^[A-Za-z][A-Za-z0-9]{0,31}$/;
const RUN_TIMING_KEY_LIMIT = 20;
const RUN_TIMING_MAX_MS = 60 * 60 * 1000;
const RUN_TIMING_MAX_COUNT = 1_000_000;

function sanitizeNumberMap(value: unknown, max: number): Record<string, number> {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
	const entries = Object.entries(value as Record<string, unknown>)
		.filter((entry): entry is [string, number] => RUN_TIMING_KEY.test(entry[0]) && typeof entry[1] === 'number' && Number.isFinite(entry[1]))
		.slice(0, RUN_TIMING_KEY_LIMIT)
		.map(([key, number]) => [key, Math.min(max, Math.max(0, Math.round(number)))] as const);
	return Object.fromEntries(entries);
}

/** Designer-side run times sent by the extension. Numbers only, bounded, never used for a decision. */
function sanitizeRunTimings(value: unknown): ClientRunTimings | undefined {
	if (!value || typeof value !== 'object') return undefined;
	const { steps, counts } = value as { steps?: unknown; counts?: unknown };
	const cleanSteps = sanitizeNumberMap(steps, RUN_TIMING_MAX_MS);
	if (Object.keys(cleanSteps).length === 0) return undefined;
	return { steps: cleanSteps, counts: sanitizeNumberMap(counts, RUN_TIMING_MAX_COUNT) };
}

function sanitizeValidationScope(
	scope: ValidationSubmitRequest['validationResults']['scope']
): ValidationRunScope | undefined {
	if (!scope || typeof scope !== 'object') return undefined;
	const selectedChecks = Array.isArray(scope.selectedChecks)
		? scope.selectedChecks
				.filter((check): check is string => typeof check === 'string' && check.trim() !== '')
				.map((check) => check.trim().toLowerCase())
				.slice(0, 10)
		: [];
	return {
		selectedChecks,
		pageScope: scope.pageScope === 'current' ? 'current' : 'all',
		publishedChecks: scope.publishedChecks === 'designer-only' ? 'designer-only' : 'full',
		pageSlugsCount:
			typeof scope.pageSlugsCount === 'number' && Number.isFinite(scope.pageSlugsCount)
				? Math.max(0, Math.floor(scope.pageSlugsCount))
				: 0
	};
}

function getCategoryDetails(
	validationResults: ValidationSubmitRequest['validationResults'],
	predicate: (category: NonNullable<ValidationSubmitRequest['validationResults']['categories']>[number]) => boolean
): ValidationCategoryDetail[] {
	const categories = Array.isArray(validationResults.categories)
		? validationResults.categories
		: [];

	return categories
		.filter(predicate)
		.map((category) => ({
			category:
				typeof category.category === 'string' && category.category.trim() !== ''
					? category.category.trim()
					: 'Uncategorized',
			passed: category.passed === true,
			issues: Array.isArray(category.issues)
				? category.issues
						.map(sanitizeValidationIssue)
						.filter((issue): issue is ValidationCategoryIssueDetail => issue !== null)
				: []
		}))
		.slice(0, STORED_CATEGORY_LIMIT);
}

function getFailedCategoryDetails(
	validationResults: ValidationSubmitRequest['validationResults']
): ValidationCategoryDetail[] {
	return getCategoryDetails(
		validationResults,
		(category) =>
			category.passed !== true ||
			(Array.isArray(category.issues) &&
				category.issues.some((issue) => issue.severity === 'error'))
	);
}

function getWarningCategoryDetails(
	validationResults: ValidationSubmitRequest['validationResults']
): ValidationCategoryDetail[] {
	return getCategoryDetails(
		validationResults,
		(category) =>
			category.passed === true &&
			Array.isArray(category.issues) &&
			category.issues.some((issue) => issue.severity === 'warning')
	);
}

function summarizeValidationSubmission(
	validationResults: ValidationSubmitRequest['validationResults']
): ValidationSubmissionSummary {
	const summary =
		validationResults.summary && typeof validationResults.summary === 'object'
			? validationResults.summary
			: {};
	const categories = Array.isArray(validationResults.categories)
		? validationResults.categories
		: [];
	const categoryErrors = categories.reduce((total, category) => {
		const issues = Array.isArray(category.issues) ? category.issues : [];
		return total + issues.filter((issue) => issue.severity === 'error').length;
	}, 0);
	const categoryPassed = categories.filter((category) => category.passed === true).length;
	const categoryFailed = categories.filter((category) => category.passed !== true).length;
	const summaryErrors = readSummaryCount(summary, ['totalErrors', 'errors']);
	const totalErrors = Math.max(summaryErrors, categoryErrors);
	const totalWarnings = readSummaryCount(summary, ['totalWarnings', 'warnings']);
	const totalInfo = readSummaryCount(summary, ['totalInfo', 'infos']);
	const summaryPassedCategories = readSummaryCount(summary, ['passedCategories']);
	const summaryFailedCategories = readSummaryCount(summary, ['failedCategories']);
	const passedCategories =
		summaryPassedCategories > 0 || summaryFailedCategories > 0
			? summaryPassedCategories
			: categoryPassed;
	const failedCategories =
		summaryPassedCategories > 0 || summaryFailedCategories > 0
			? summaryFailedCategories
			: categoryFailed;
	const totalCategories =
		passedCategories + failedCategories > 0
			? passedCategories + failedCategories
			: categories.length;
	const score = totalCategories > 0 ? Math.round((passedCategories / totalCategories) * 100) : 0;

	return {
		totalErrors,
		totalWarnings,
		totalInfo,
		passedCategories,
		failedCategories,
		totalCategories,
		score,
		passed: totalCategories > 0 && score === 100 && failedCategories === 0 && totalErrors === 0
	};
}

function formatValidationResults(
	validationResults: ValidationSubmitRequest['validationResults']
): string {
	const summary = validationResults.summary || {};
	const categories = Array.isArray(validationResults.categories)
		? validationResults.categories
		: [];

	const totalErrors = readSummaryCount(summary, ['totalErrors', 'errors']);
	const totalWarnings = readSummaryCount(summary, ['totalWarnings', 'warnings']);
	const passedCategories = readSummaryCount(summary, ['passedCategories']);
	const failedCategoriesCount = readSummaryCount(summary, ['failedCategories']);
	const urlLine = validationResults.url ? `**URL:** ${validationResults.url}\n` : '';

	let formatted = `# Validation Results\n\n`;
	formatted += `**Submitted:** ${new Date().toLocaleString()}\n`;
	if (urlLine) {
		formatted += `${urlLine}`;
	}
	formatted += `\n## Summary\n`;
	formatted += `- Errors: ${totalErrors}\n`;
	formatted += `- Warnings: ${totalWarnings}\n`;
	formatted += `- Categories Passed: ${passedCategories}/${passedCategories + failedCategoriesCount}\n\n`;

	const failedCategories = categories.filter(
		(category) =>
			!category.passed ||
			(category.issues || []).some((issue) => issue.severity === 'error')
	);

	if (failedCategories.length === 0) {
		formatted += `## All validations passed! ✓\n`;
		return formatted;
	}

	formatted += `## Issues by Category\n\n`;
	for (const category of failedCategories) {
		const issues = Array.isArray(category.issues) ? category.issues : [];
		const errors = issues.filter((issue) => issue.severity === 'error');
		const warnings = issues.filter((issue) => issue.severity === 'warning');
		if (errors.length === 0 && warnings.length === 0) continue;

		formatted += `### ${category.category || 'Uncategorized'}\n`;
		if (errors.length > 0) {
			formatted += `**Errors:**\n`;
			for (const issue of errors) {
				formatted += `- ${issue.message}\n`;
			}
			formatted += `\n`;
		}
		if (warnings.length > 0) {
			formatted += `**Warnings:**\n`;
			for (const issue of warnings) {
				formatted += `- ${issue.message}\n`;
			}
			formatted += `\n`;
		}
	}

	return formatted;
}

function readSummaryCount(summary: Record<string, unknown>, keys: string[]): number {
	for (const key of keys) {
		const value = summary[key];
		if (typeof value === 'number' && Number.isFinite(value)) {
			return value;
		}
	}
	return 0;
}

function escapeAirtableFormulaString(value: string): string {
	return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function getSubmissionLimitConfig(env: unknown): {
	windowMs: number;
	maxSubmissions: number;
} {
	return {
		windowMs: readEnvNumber(env, 'VALIDATION_SUBMIT_WINDOW_MS') || DEFAULT_SUBMISSION_WINDOW_MS,
		maxSubmissions:
			readEnvNumber(env, 'VALIDATION_SUBMIT_MAX_PER_WINDOW') || DEFAULT_SUBMISSION_MAX
	};
}

function pruneSubmissionAttempts(
	attempts: SubmissionAttemptRecord[],
	windowMs: number,
	nowMs: number
): SubmissionAttemptRecord[] {
	return attempts.filter((attempt) => {
		const atMs = Date.parse(attempt.at);
		return Number.isFinite(atMs) && atMs >= nowMs - windowMs;
	});
}

function getRetryAfterSeconds(
	oldestAttemptAt: string | undefined,
	windowMs: number,
	nowMs: number
): number {
	if (!oldestAttemptAt) return Math.ceil(windowMs / 1000);
	const oldestMs = Date.parse(oldestAttemptAt);
	if (!Number.isFinite(oldestMs)) return Math.ceil(windowMs / 1000);
	return Math.max(1, Math.ceil((oldestMs + windowMs - nowMs) / 1000));
}

function detectSubmissionAnomalies(attempts: SubmissionAttemptRecord[]): string[] {
	const reasons: string[] = [];
	const uniqueClients = new Set(
		attempts.map((attempt) => attempt.clientHash).filter((value): value is string => Boolean(value))
	);
	if (uniqueClients.size >= SUBMISSION_CLIENT_CHURN_THRESHOLD) {
		reasons.push('high_client_churn');
	}

	const recentBurst = pruneSubmissionAttempts(attempts, SUBMISSION_BURST_WINDOW_MS, Date.now());
	if (recentBurst.length >= SUBMISSION_BURST_THRESHOLD) {
		reasons.push('rapid_resubmission');
	}

	return reasons;
}

async function getRequestClientHash(request: Request, env: unknown): Promise<string | null> {
	const forwardedFor =
		(await readRequestSource(request, env)).clientAddress ||
		request.headers.get('X-Forwarded-For') ||
		request.headers.get('True-Client-IP');
	return await hashTelemetryValue(forwardedFor);
}

async function hashTelemetryValue(value: string | null): Promise<string | null> {
	if (!value || value.trim() === '') return null;
	const encoded = encoder.encode(value.trim());
	const digest = await crypto.subtle.digest('SHA-256', encoded);
	const bytes = Array.from(new Uint8Array(digest));
	return bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

async function persistValidationSubmission(
	env: unknown,
	input: {
		siteId: string;
		siteName: string | null;
		siteUrl?: string;
		validationResults: ValidationSubmitRequest['validationResults'];
	}
): Promise<{
		persisted: boolean;
		recordId?: string;
		reason?: ValidationSubmitResponse['reason'];
		message: string;
	}> {
	const airtableApiKey = readEnvString(env, 'AIRTABLE_API_KEY');
	if (!airtableApiKey) {
		return {
			persisted: false,
			reason: 'airtable_not_configured',
			message: 'Submission accepted, but Airtable persistence is not configured.'
		};
	}

	const searchParams = new URLSearchParams({
		filterByFormula: `{ℹ️UID}='${escapeAirtableFormulaString(input.siteId)}'`
	});
	const searchUrl = `https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/${AIRTABLE_TABLE_ID}?${searchParams.toString()}`;
	const searchResponse = await fetch(searchUrl, {
		method: 'GET',
		headers: {
			Authorization: `Bearer ${airtableApiKey}`
		}
	});

	if (!searchResponse.ok) {
		const errorText = await searchResponse.text().catch(() => '');
		throw new Error(`Failed to search Airtable for template (${searchResponse.status}) ${errorText}`);
	}

	const searchData = (await searchResponse.json()) as {
		records?: Array<{ id: string }>;
	};
	const recordId = searchData.records?.[0]?.id;
	if (!recordId) {
		return {
			persisted: false,
			reason: 'record_not_found',
			message: 'Submission accepted, but no Airtable record exists for this site.'
		};
	}

	const formattedResults = formatValidationResults(input.validationResults);
	const updateResponse = await fetch(
		`https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/${AIRTABLE_TABLE_ID}/${recordId}`,
		{
			method: 'PATCH',
			headers: {
				Authorization: `Bearer ${airtableApiKey}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({
				fields: {
					'ℹ️Validation notes': formattedResults
				}
			})
		}
	);

	if (!updateResponse.ok) {
		const errorText = await updateResponse.text().catch(() => '');
		throw new Error(`Failed to update Airtable validation notes (${updateResponse.status}) ${errorText}`);
	}

	return {
		persisted: true,
		recordId,
		message: 'Validation results persisted to Airtable.'
	};
}

function getValidationResultArtifactBucket(env: unknown): R2BucketLike | null {
	const candidate = (env as { VALIDATOR_RESULT_ARTIFACTS?: R2BucketLike; VALIDATION_RESULT_ARTIFACTS?: R2BucketLike } | undefined);
	if (candidate?.VALIDATOR_RESULT_ARTIFACTS?.put) return candidate.VALIDATOR_RESULT_ARTIFACTS;
	if (candidate?.VALIDATION_RESULT_ARTIFACTS?.put) return candidate.VALIDATION_RESULT_ARTIFACTS;
	return null;
}

async function sha256Hex(value: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
	return Array.from(new Uint8Array(digest))
		.map((byte) => byte.toString(16).padStart(2, '0'))
		.join('');
}

function artifactSafeTimestamp(value: string): string {
	return value.replace(/[^0-9A-Za-z-]+/g, '-').replace(/-+$/g, '');
}

async function persistValidationResultArtifact(
	env: unknown,
	input: {
		siteId: string;
		siteName: string | null;
		siteUrl?: string;
		submittedAt: string;
		correlationId: string;
		payloadHash: string;
		evidence: OauthSiteAccessEvidence | null;
		clientTimings?: ClientRunTimings;
		validationResults: ValidationSubmitRequest['validationResults'];
	}
): Promise<ValidationResultArtifactPersistResult> {
	const bucket = getValidationResultArtifactBucket(env);
	if (!bucket) return { persisted: false, reason: 'r2_not_configured' };

	const artifact = {
		schema_version: 'validator_app_results_submission.v0.2',
		source_lane: 'validator_app_supplemental_results',
		site_id: input.siteId,
		site_name: input.siteName,
		site_url: input.siteUrl,
		submitted_at: input.submittedAt,
		correlation_id: input.correlationId,
		payload_hash: input.payloadHash,
		raw_bridge_token_stored: false,
		// The worker version that received this submit. Runs stored before 2.35.0 have no value.
		worker_version: WORKER_VERSION,
		evidence: input.evidence,
		...(input.clientTimings ? { client_timings: input.clientTimings } : {}),
		validation_results: input.validationResults
	};
	const body = JSON.stringify(artifact, null, 2);
	const sha256 = await sha256Hex(body);
	const key = [
		'validator-app-results',
		`site=${encodeURIComponent(input.siteId)}`,
		`${artifactSafeTimestamp(input.submittedAt)}_${input.payloadHash}.json`
	].join('/');

	try {
		await bucket.put(key, body, {
			httpMetadata: { contentType: 'application/json' },
			customMetadata: {
				siteId: input.siteId,
				sha256,
				submittedAt: input.submittedAt,
				correlationId: input.correlationId
			}
		});
		return {
			persisted: true,
			key,
			sha256,
			byteSize: encoder.encode(body).byteLength
		};
	} catch (error) {
		await emitTelemetry(env, {
			event: 'submission.artifact_persist_failed',
			correlationId: input.correlationId,
			level: 'error',
			payload: {
				siteId: input.siteId,
				siteUrl: input.siteUrl,
				message: error instanceof Error ? error.message : String(error)
			}
		});
		return { persisted: false, reason: 'r2_write_failed' };
	}
}

async function attemptProgrammaticSnippetInstall(
	env: unknown,
	siteId: string,
	bridgeToken: string,
	snippet: string,
	correlationId: string,
	idToken?: string
): Promise<{ ok: boolean; message: string }> {
	void env;
	void siteId;
	void bridgeToken;
	void snippet;
	void correlationId;
	void idToken;

	return {
		ok: false,
		message:
			'Automatic custom-code install is not enabled for this Validator. Copy the script into Site Settings > Custom Code > Head code, publish, then re-check.'
	};
}

function buildSnippetPayload(token: string, request: Request, siteId?: string): string {
	const reviewScriptUrl = getReviewSnippetUrl(request);
	return `<script>
${buildReviewBridgeConfigSource(token, reviewScriptUrl, siteId)}
</script>
<script src="${reviewScriptUrl}"></script>`;
}

function buildReviewBridgeConfigSource(token: string, reviewScriptUrl: string, siteId?: string): string {
	const siteIdLine = siteId ? `  siteId: ${JSON.stringify(siteId)},\n` : '';
	return `window.__WF_REVIEW_BRIDGE = {
${siteIdLine}  version: ${JSON.stringify(REVIEW_SNIPPET_VERSION)},
  marker: ${JSON.stringify(REVIEW_SNIPPET_MARKER)},
  bridgeToken: ${JSON.stringify(token)},
  reviewSurface: "published-review",
  reviewScriptUrl: ${JSON.stringify(reviewScriptUrl)}
};`;
}

function generateBridgeToken(): string {
	const raw = crypto.randomUUID().replace(/-/g, '');
	return `wfbt_${raw}`;
}

// Always this worker's own host, also for a gateway request. The submission form, the GSAP worker
// and the Template Review MCP accept the bridge script by this host; change them first.
function getReviewSnippetUrl(request: Request): string {
	return `${new URL(request.url).origin}${REVIEW_SNIPPET_ASSET_PATH}`;
}

async function handleReviewSnippetAsset(request: Request, env: Env): Promise<Response> {
	const assetResponse = await env.ASSETS.fetch(request);
	const headers = new Headers(assetResponse.headers);
	headers.set('Access-Control-Allow-Origin', '*');
	headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
	headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Correlation-Id');
	headers.set('Cache-Control', headers.get('Cache-Control') || 'public, max-age=300');

	return new Response(assetResponse.body, {
		status: assetResponse.status,
		statusText: assetResponse.statusText,
		headers
	});
}

function normalizeCorrelationId(value: string | undefined): string {
	if (!value) return `corr_${crypto.randomUUID()}`;
	return String(value).slice(0, 128);
}

function getCorrelationId(request: Request): string {
	const headerValue =
		request.headers.get('x-correlation-id') ||
		request.headers.get('x-request-id') ||
		request.headers.get('cf-ray');
	return normalizeCorrelationId(headerValue || undefined);
}

function readEnvString(env: unknown, key: string): string | undefined {
	const value = (env as Record<string, unknown> | undefined)?.[key];
	if (typeof value !== 'string' || value.trim() === '') return undefined;
	return value.trim();
}

function readEnvNumber(env: unknown, key: string): number | undefined {
	const raw = readEnvString(env, key);
	if (!raw) return undefined;
	const parsed = Number.parseInt(raw, 10);
	if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
	return parsed;
}

function isOriginAllowedForRequest(request: Request): boolean {
	const origin = request.headers.get('Origin');
	if (!origin) return true;
	return isAllowedOrigin(origin);
}

function isAllowedOrigin(origin: string): boolean {
	return ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin));
}

function handleCORSPreflight(request: Request): Response {
	if (!isOriginAllowedForRequest(request)) {
		return new Response('Origin not allowed', { status: 403 });
	}
	return new Response(null, {
		status: 200,
		headers: getCORSHeaders(request)
	});
}

function jsonResponse(
	body: unknown,
	status: number,
	request: Request,
	extraHeaders?: Record<string, string>
): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: getCORSHeaders(request, extraHeaders)
	});
}

/**
 * A 426 response when the request names a Template CLI version below the
 * minimum. With `required`, a request that names no version (or a malformed
 * one) gets it too. Null when the request may continue.
 */
async function outdatedCliResponse(
	request: Request,
	env: unknown,
	correlationId: string,
	options: { required: boolean }
): Promise<Response | null> {
	const sent = request.headers.get(TEMPLATE_CLI_VERSION_HEADER)?.trim();
	if (!sent && !options.required) return null;
	const order = sent ? compareVersions(sent, MIN_TEMPLATE_CLI_VERSION) : null;
	if (order !== null && order >= 0) return null;
	const installUrl = `${(await readRequestSource(request, env)).linkBase}${TEMPLATE_CLI_PACKAGE_PATH}`;
	return jsonResponse(
		{
			error: `This Template CLI version is too old. Update it, then run again: npm install -g ${installUrl}`,
			reason: 'cli_outdated',
			minimumVersion: MIN_TEMPLATE_CLI_VERSION,
			correlationId
		},
		426,
		request
	);
}

/**
 * True when this network address started too many validation runs in the last
 * minute. Each run can start a browser session, and these routes need no
 * login. Requests with no client address (a service binding) are not limited,
 * and a failure of the counter never blocks a run. For a request through the
 * gateway, the address is the creator's address (see src/gateway.ts).
 */
async function validationStartRateLimited(request: Request, env: unknown): Promise<boolean> {
	const address = (await readRequestSource(request, env)).clientAddress;
	const ns = getDurableNamespace(env);
	if (!address || !ns) return false;
	try {
		// One Durable Object per address counts and decides in a single step, so every isolate
		// sees the same number and starts at the same moment cannot slip past the limit.
		// (The Cloudflare rate limit binding let about 45 starts through against a limit of 10.)
		const stub = ns.get(ns.idFromName(`start-limit:${await sha256Hex(address)}`));
		const response = await stub.fetch('https://internal/start-limit', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ limit: VALIDATION_START_LIMIT, windowMs: VALIDATION_START_WINDOW_MS })
		});
		if (!response.ok) return false;
		return ((await response.json()) as { limited?: boolean }).limited === true;
	} catch {
		return false;
	}
}

function rateLimitedStartResponse(request: Request, correlationId: string): Response {
	return jsonResponse(
		{
			error: 'Too many validation runs from this network in one minute. Wait one minute, then run again.',
			reason: 'rate_limited',
			correlationId
		},
		429,
		request,
		{ 'Retry-After': '60' }
	);
}

/**
 * The result to record for a Template CLI submission. The worker does not
 * trust the result the CLI sends. It takes the result of its own validation
 * run, applies the Designer enhancements that the clients apply, and records
 * that. The run must be complete, recent, full in scope, and for a published
 * address of the site that the token can read.
 */
async function serverResultForCliRecord(
	env: unknown,
	body: { jobId?: unknown },
	publishedHosts: string[],
	pagePaths: string[] | null
): Promise<{ ok: true; results: ValidationSubmitRequest['validationResults'] } | { ok: false; error: string }> {
	const again = 'Run `wf-template-validate validate` again.';
	const jobId = typeof body.jobId === 'string' ? body.jobId.trim() : '';
	if (!jobId) return { ok: false, error: `This record names no validation run. ${again}` };

	const job = await getReviewJobState(env, jobId);
	if (!job || job.status !== 'completed' || !job.result) {
		return { ok: false, error: `The validation run for this record was not found or did not finish. ${again}` };
	}
	const completedAt = job.completedAt ? Date.parse(job.completedAt) : Number.NaN;
	if (!Number.isFinite(completedAt) || Date.now() - completedAt > CLI_RECORD_MAX_JOB_AGE_MS) {
		return { ok: false, error: `The validation run for this record is too old. ${again}` };
	}

	let host = '';
	let startsAtHome = false;
	try {
		const runUrl = new URL(job.request.siteUrl);
		host = runUrl.hostname.toLowerCase();
		// The run's first page is the site URL. It must be the home page, or the real home page is never checked.
		startsAtHome = runUrl.protocol === 'https:' && runUrl.pathname === '/' && runUrl.search === '';
	} catch {
		// handled below
	}
	if (!host || !publishedHosts.includes(host)) {
		return { ok: false, error: 'The validation run was for a URL that is not a published address of this site. Validate the site at its own address.' };
	}
	if (!startsAtHome) {
		return { ok: false, error: `The validation run did not start at the site's home page. Validate the home URL, for example https://${host}/.` };
	}

	const checks = Array.isArray(job.request.checks) ? job.request.checks.map(String) : [];
	const options = (job.request.options ?? {}) as Record<string, unknown>;
	const contentChecks = (options.contentChecks ?? {}) as Record<string, unknown>;
	const excluded = Array.isArray(options.excludePageSlugs) ? options.excludePageSlugs : [];
	// Only these options may be present, each at its full-run value. An option that limits the
	// run (maxPages today, or one added later) makes the run not recordable.
	// `previewUrl` (CLI `--preview-link`) does not limit the run: it gives the unused styles
	// check the Designer's list in place of the published pages.
	const knownOptions = ['skipAssets', 'skipContent', 'skipAccessibility', 'skipPerformance', 'excludePageSlugs', 'pageScope', 'currentPageSlug', 'contentChecks', 'previewUrl'];
	const fullScope =
		['designer', 'assets', 'content', 'accessibility'].every((check) => checks.includes(check)) &&
		Object.keys(options).every((key) => knownOptions.includes(key)) &&
		!options.skipAssets &&
		!options.skipContent &&
		!options.skipAccessibility &&
		!options.skipPerformance &&
		(options.pageScope ?? 'all') === 'all' &&
		Object.values(contentChecks).every((value) => value !== false) &&
		excluded.every((slug) => STYLE_GUIDE_EXCLUDED_SLUGS.includes(String(slug)));
	if (!fullScope) {
		return { ok: false, error: `The validation run did not include every check on every page. ${again}` };
	}

	// A preview link for another site would put that site's Designer data in this site's record.
	const previewLink = parsePreviewLink(options.previewUrl);
	if (previewLink && !publishedHosts.includes(`${previewLink.siteSlug}.webflow.io`)) {
		return { ok: false, error: 'The preview link of the validation run is for another site. Run `wf-template-validate validate` again with the preview link of this site, or without `--preview-link`.' };
	}

	// The run must have checked every published page. The list comes from the worker's own
	// read of the site, so a client cannot pass a shorter page list and still get a full record.
	if (!pagePaths) {
		return { ok: false, error: `The worker could not read the site's page list from Webflow. ${again}` };
	}
	// Resolve each page the way the crawl does (content-validator discoverAdditionalPages), so the
	// comparison is about the URLs that were fetched. A page on another host makes the run unusable.
	const siteOrigin = new URL(job.request.siteUrl).origin;
	const checked = new Set<string>();
	for (const slug of Array.isArray(job.request.pageSlugs) ? job.request.pageSlugs : []) {
		const text = String(slug);
		let resolved: URL;
		try {
			resolved = new URL(text.startsWith('/') ? text : `/${text}`, job.request.siteUrl);
		} catch {
			continue;
		}
		if (resolved.origin !== siteOrigin) {
			return { ok: false, error: `The validation run named a page that is not on this site. ${again}` };
		}
		// A path with a query does not count: only the plain page URL is the page.
		if (resolved.search === '') checked.add(normalizePagePath(resolved.pathname));
	}
	const missing = pagePaths.filter((path) => !checked.has(path));
	if (missing.length > 0) {
		return {
			ok: false,
			error: `The validation run did not check every published page (${missing.length} missing, for example ${missing[0]}). ${again}`
		};
	}

	// Naming a page is not enough: the crawl leaves out a page that fails to load. Every required
	// page (and the home page) must be in the list of pages the crawl analyzed. The exceptions are
	// the style guide, which the content crawl may skip, and the utility pages without content.
	const analyzed = new Set<string>();
	for (const url of Array.isArray(job.analyzedUrls) ? job.analyzedUrls : []) {
		try {
			const parsed = new URL(url);
			if (parsed.origin === siteOrigin) analyzed.add(normalizePagePath(parsed.pathname));
		} catch {
			// not a URL: it does not count
		}
	}
	const skippable = excluded.map((slug) => normalizePagePath(String(slug)));
	const notAnalyzed = ['/', ...pagePaths].filter(
		(path) => !skippable.includes(path) && !UTILITY_PAGES_WITHOUT_CONTENT.includes(path) && !analyzed.has(path)
	);
	if (notAnalyzed.length > 0) {
		return {
			ok: false,
			error: `The validation run could not load every published page (${notAnalyzed.length} not loaded, for example ${notAnalyzed[0]}). Check that the page loads, then run \`wf-template-validate validate\` again.`
		};
	}

	const canvas = (job.request as { canvasResult?: CanvasAccessibilityResult }).canvasResult;
	if (!canvas || typeof canvas !== 'object' || canvas.available !== true) {
		return { ok: false, error: `The validation run has no canvas check data. ${again}` };
	}

	try {
		const results = structuredClone(job.result);
		const designerData = job.request.designerData as Parameters<typeof deriveEnhancedValidation>[0] & {
			enhancedValidation?: unknown;
		};
		const data = designerData.enhancedValidation
			? designerData
			: {
					...designerData,
					collectionMetadata: deriveCollectionMetadata(designerData),
					enhancedValidation: deriveEnhancedValidation(designerData)
				};
		enhanceValidationResults(results, data as Parameters<typeof enhanceValidationResults>[1], canvas);
		// Some findings keep the fix and the location inside `details`. The stored record reads the
		// top-level fields, so lift them, as the CLI did when it built the record itself.
		for (const category of Array.isArray(results.categories) ? results.categories : []) {
			for (const issue of Array.isArray(category.issues) ? category.issues : []) {
				issue.howToFix = issue.howToFix || issue.details?.howToFix;
				issue.location = issue.location || issue.details?.location;
			}
		}
		results.scope = {
			selectedChecks: checks,
			pageScope: 'all',
			publishedChecks: 'full',
			pageSlugsCount: Array.isArray(job.request.pageSlugs) ? job.request.pageSlugs.length : 0
		};
		return { ok: true, results };
	} catch {
		return { ok: false, error: `The validation run holds Designer data that could not be checked. ${again}` };
	}
}

function methodNotAllowed(request: Request): Response {
	return jsonResponse({ error: 'Method not allowed' }, 405, request);
}

function getCORSHeaders(
	request: Request,
	extraHeaders?: Record<string, string>
): Record<string, string> {
	const origin = request.headers.get('Origin');
	const requestedHeaders = request.headers.get('Access-Control-Request-Headers');
	const allowOrigin = origin && isAllowedOrigin(origin) ? origin : '*';
	return {
		'Content-Type': 'application/json',
		'Access-Control-Allow-Origin': allowOrigin,
		'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
		'Access-Control-Allow-Headers':
			requestedHeaders && requestedHeaders.trim() !== ''
				? requestedHeaders
				: 'Content-Type, Authorization, X-Correlation-Id, X-Validator-Admin-Token',
		'Access-Control-Max-Age': '86400',
		Vary: 'Origin',
		...extraHeaders
	};
}

function extractCmsTemplateHints(designerData: DesignerData): CmsTemplateHint[] {
	const pages = Array.isArray(designerData?.pages) ? designerData.pages : [];
	const hints = new Map<string, CmsTemplateHint>();

	for (const page of pages) {
		const candidates = [page.slug, page.path, page.publishPath]
			.filter((value): value is string => typeof value === 'string' && value.trim() !== '');
		const hasTemplateMetadata = Boolean(page.isCmsTemplate || page.collectionId || page.collectionName);
		const templateSlug = candidates.find(isInternalCmsTemplateSlug) || (hasTemplateMetadata ? candidates[0] : undefined);
		if (!templateSlug) continue;

		const normalizedTemplateSlug = normalizeCmsTemplateSlug(templateSlug);
		hints.set(normalizedTemplateSlug, {
			templateSlug: normalizedTemplateSlug,
			publishPath: page.publishPath || null,
			collectionId: page.collectionId || null,
			collectionName: page.collectionName || null
		});
	}

	return Array.from(hints.values());
}

const WEBFLOW_ECOMMERCE_TEMPLATE_ROOTS = new Set(['/product', '/sku', '/category']);

function isInternalCmsTemplateSlug(value: string): boolean {
	const pathname = getPathname(value);
	const normalizedPathname = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
	return /^\/detail_[^/]+\/?$/i.test(pathname) || WEBFLOW_ECOMMERCE_TEMPLATE_ROOTS.has(normalizedPathname.toLowerCase());
}

function normalizeCmsTemplateSlug(value: string): string {
	const pathname = getPathname(value);
	return pathname || value.trim();
}

function getPathname(value: string): string {
	const trimmed = value.trim();
	if (trimmed === '') return '';

	try {
		const path = trimmed.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `/${trimmed}`;
		return new URL(path, 'https://example.com').pathname;
	} catch {
		const withoutQuery = trimmed.split(/[?#]/, 1)[0] || '';
		return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
	}
}

function createEmptyAssetAnalysis(): AssetAnalysisResult {
	return {
		issues: [],
		stats: {
			totalAssets: 0,
			oversizedAssets: 0,
			unoptimizedAssets: 0,
			unusedAssets: 0,
			licensingIssues: 0,
			totalPageWeight: 0
		},
		assets: []
	};
}

function createEmptyContentAnalysis(): ContentAnalysisResult {
	return {
		issues: [],
		stats: {
			totalPages: 0,
			pagesWithLoremIpsum: 0,
			headingHierarchyErrors: 0,
			altTextCoverage: 100,
			seoComplianceScore: 0,
			pagesWithSEOIssues: 0,
			averageContentScore: 0,
			pagesWithContentIssues: 0,
			totalLinks: 0,
			totalBrokenLinks: 0,
			averageLinksPerPage: 0
		},
		pages: []
	};
}

function createEmptyAccessibilityAudit(): AccessibilityAudit {
	return {
		altTextCoverage: {
			totalImages: 0,
			imagesWithAlt: 0,
			imagesWithoutAlt: [],
			coveragePercentage: 100
		},
		headingStructure: {
			isValid: true,
			errors: []
		},
		formLabels: {
			totalInputs: 0,
			inputsWithLabels: 0,
			unlabeledInputs: []
		},
		focusManagement: {
			focusableElements: 0,
			elementsWithoutFocusStyles: 0,
			tabOrderIssues: []
		}
	};
}

function createEmptyAccessibilityAnalysis(): AccessibilityAnalysisResult {
	return {
		issues: [],
		stats: {
			missingAltText: 0,
			headingStructureErrors: 0,
			wcagComplianceScore: 0
		},
		audit: createEmptyAccessibilityAudit()
	};
}

function countCriticalErrors(analyses: Array<{ issues: Array<{ severity: string }> }>): number {
	return analyses.reduce((count, analysis) => {
		return count + analysis.issues.filter((issue) => issue.severity === 'error').length;
	}, 0);
}

async function handleBatchedAssetValidation(request: Request): Promise<Response> {
	try {
		const body = (await request.json()) as AssetBatchRequest;
		if (!body.assets || !body.siteUrl) {
			return jsonResponse(
				{ error: 'Missing required fields: assets and siteUrl' },
				400,
				request
			);
		}

		const result = await validateAssetBatch(body.assets, body.siteUrl);
		const response: AssetBatchResponse = {
			results: result.analyzedAssets,
			issues: result.issues,
			processedCount: result.processedCount,
			totalAssets: body.totalAssets,
			isComplete: result.remainingAssets.length === 0,
			remainingAssets:
				result.remainingAssets.length > 0 ? result.remainingAssets : undefined
		};

		return jsonResponse(response, 200, request);
	} catch (error) {
		return jsonResponse(
			{
				error: 'Batched asset validation failed',
				message: error instanceof Error ? error.message : 'Unknown error'
			},
			500,
			request
		);
	}
}
