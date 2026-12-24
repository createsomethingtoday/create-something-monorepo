/// <reference types="@sveltejs/adapter-cloudflare" />

declare global {
	namespace App {
		interface Platform {
			env: {
				DB: D1Database;
				SESSIONS: KVNamespace;
				UPLOADS: R2Bucket;
				AIRTABLE_API_KEY: string;
				AIRTABLE_BASE_ID: string;
        MARKETPLACE_INSIGHTS_SNAPSHOT_TABLE_ID?: string;
				CRON_SECRET?: string;
				/** Credential of the marketplace-insights-cron Worker for /api/cron/insights and /api/cron/snapshot. */
				SCHEDULER_CRON_SECRET?: string;
				ADMIN_EMAILS?: string;
				CSRF_TRUSTED_ORIGINS?: string;
				SUBMISSION_STATUS_API_URL?: string;
				/** First-party view beacon (packages/webflow-template-views). */
				TEMPLATE_VIEWS_STATS_URL?: string;
				TEMPLATE_VIEWS_STATS_API_KEY?: string;
				ENVIRONMENT?: string;
				DEBUG_LOGS?: string;
				/** Shared caller key of the GSAP validation worker (header X-Gsap-Caller-Key). Unset = no key is sent. */
				GSAP_CALLER_KEY?: string;
				DEBUG_AIRTABLE?: string;
				KNOCK_API_KEY?: string;
				KNOCK_LOGIN_WORKFLOW_KEY?: string;
				KNOCK_LOGIN_ENABLED?: string;
				/** Creator storefront (packages/creator-storefront). All four fail closed when absent. */
				CREATOR_STOREFRONT_ENABLED?: string;
				CREATOR_STOREFRONT_SERVICE_URL?: string;
				CREATOR_STOREFRONT_OWNER_KEY?: string;
				CREATOR_STOREFRONT_ALLOWED_EMAILS?: string;
				/** Review comments service (repo webflow/marketplace-review-comments). URL or key unset = feature off. */
				REVIEW_COMMENTS_URL?: string;
				/** This dashboard's creator-role key for that Worker. */
				REVIEW_COMMENTS_API_KEY?: string;
				/** Asset types whose reviews use comments, comma-separated ("App"). Unset = every type. */
				REVIEW_COMMENTS_ASSET_TYPES?: string;
				/** Reply gate (validation worker GET /app-validator/reply-gate). Policy unset or "off" = nothing changes; "shadow" = call and log; "enforce" = hold a reply until the Validator passes. */
				REPLY_GATE_POLICY?: string;
				REPLY_GATE_URL?: string;
				/** Secret. Shared with the validation worker's REPLY_GATE_TOKEN. */
				REPLY_GATE_TOKEN?: string;
				/** Asset record IDs, comma-separated. Held like "enforce" while REPLY_GATE_POLICY is "shadow". */
				REPLY_GATE_ENFORCE_ASSETS?: string;
				/** Asset Versions field ID with the site ID of the first submission. Empty = not used. */
				FIRST_SUBMITTED_SITE_ID_FIELD_ID?: string;
				/** Thumbnail maker on the listing edit page. "on" shows it; anything else (and no binding) = off. */
				THUMBNAIL_MAKER?: string;
				/** "on": the edit form of a listing starts a thumbnail run when it opens. Unset = off. */
				THUMBNAIL_AUTO_START?: string;
				/** Service binding to the validation worker's ThumbnailJobsApi entrypoint. */
				THUMBNAIL_JOBS?: import('$lib/server/thumbnail-maker').ThumbnailJobsBinding;
			};
			context: {
				waitUntil(promise: Promise<unknown>): void;
			};
			caches: CacheStorage & { default: Cache };
		}
		interface Locals {
			user?: {
				email: string;
			};
		}
		// interface Error {}
		// interface PageData {}
		// interface PageState {}
	}
}

export {};
