/**
 * Thumbnail option jobs: the wiring for this Worker. The rules and the job
 * steps are in thumbnail-jobs-engine.ts, which has no Worker import and runs
 * in tests and in a local run as it is.
 */

import { WorkerEntrypoint } from 'cloudflare:workers';
import puppeteer, { type BrowserWorker } from '@cloudflare/puppeteer';

import { PublishedSiteScreenshotError } from '../../../webflow-template-review-mcp/src/published-site-screenshots';
import { captureThumbnailOptions, withThumbnailRunLimit, type ThumbnailBrowser } from '../../../webflow-template-review-mcp/src/thumbnail-options-capture';
import {
	THUMBNAIL_JOB_SETTINGS,
	thumbnailHashKey,
	thumbnailOwnerHash,
	readThumbnailJob,
	readThumbnailJobFile,
	startThumbnailJob,
	type ThumbnailJobDeps,
	type ThumbnailJobStartInput,
	type ThumbnailJobStartResult,
	type ThumbnailJobView,
	type ThumbnailObjectCall
} from './thumbnail-jobs-engine';

import { handleThumbnailFormRoute, isThumbnailFormRouteRequest } from './thumbnail-form-route';
import { capturePolicyModeFrom, type CaptureConnection } from '../../../webflow-template-review-mcp/src/capture-network-policy';

export * from './thumbnail-jobs-engine';
export * from './thumbnail-form-route';

/** This Worker's browser is the hosted one: it answers through the service's own proxy. The capture policy must be told so; it cannot find it out. */
export const HOSTED_BROWSER: CaptureConnection = 'hosted-proxy';

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const json = (value: unknown, status = 200): Response => new Response(JSON.stringify(value), { status, headers: JSON_HEADERS });


/** Calls objects of the Worker's Durable Object namespace by name. */
export function thumbnailObjectCall(env: unknown): ThumbnailObjectCall {
	return async (name, path, init) => {
		const namespace = (env as { REVIEW_JOBS_DO?: DurableObjectNamespace } | undefined)?.REVIEW_JOBS_DO;
		if (!namespace) return json({ error: 'No job storage' }, 503);
		const stub = namespace.get(namespace.idFromName(name));
		return stub.fetch(`https://internal${path}`, {
			method: init?.method ?? 'GET',
			...(init?.body === undefined ? {} : { headers: JSON_HEADERS, body: JSON.stringify(init.body) })
		});
	};
}

/**
 * Capture on the Worker's Browser Rendering binding: one browser session for
 * one run. One time budget covers the whole session: the start of the browser,
 * the capture and the close. A browser that starts after the budget is closed
 * at once.
 */
export function browserRenderingThumbnailCapture(env: unknown): ThumbnailJobDeps['capture'] {
	return async (request) => {
		const binding = (env as { BROWSER?: BrowserWorker } | undefined)?.BROWSER;
		if (!binding) throw new PublishedSiteScreenshotError('BROWSER_BINDING_MISSING', 'The browser service is not configured.', 503);
		const policyMode = capturePolicyModeFrom((env as { CAPTURE_NETWORK_POLICY?: unknown } | undefined)?.CAPTURE_NETWORK_POLICY);
		let abandoned = false;
		const launching = puppeteer.launch(binding);
		// When the budget ends first, the browser is closed as soon as it exists.
		void launching.then((late) => (abandoned ? late.close().catch(() => undefined) : undefined)).catch(() => undefined);
		try {
			return await withThumbnailRunLimit(async () => captureThumbnailOptions((await launching) as unknown as ThumbnailBrowser, request, policyMode, HOSTED_BROWSER));
		} finally {
			abandoned = true;
			await launching.then((browser) => browser.close()).catch(() => undefined);
		}
	};
}

export function workerThumbnailDeps(env: unknown, hashKey: string | null = null): ThumbnailJobDeps {
	return {
		now: () => Date.now(),
		call: thumbnailObjectCall(env),
		capture: browserRenderingThumbnailCapture(env),
		newJobId: () => crypto.randomUUID(),
		settings: THUMBNAIL_JOB_SETTINGS,
		hashKey
	};
}

/**
 * The only way in. The form's server and the dashboard's server reach this
 * class through a service binding with `entrypoint: "ThumbnailJobsApi"`. It has
 * no URL, so nothing on the public internet can call it.
 */
export class ThumbnailJobsApi extends WorkerEntrypoint<unknown> {
	private async deps(): Promise<ThumbnailJobDeps> {
		return workerThumbnailDeps(this.env, await thumbnailHashKey(this.env));
	}

	async start(input: ThumbnailJobStartInput): Promise<ThumbnailJobStartResult> {
		// The entrypoint takes what the dashboard's flow needs and nothing more: no extra count keys.
		const clean: ThumbnailJobStartInput = { source: input?.source, ownerKey: input?.ownerKey, publishedUrl: input?.publishedUrl, attemptId: input?.attemptId };
		const started = await startThumbnailJob(this.env, clean, await this.deps());
		return started.ok ? { ok: true, job: started.job } : started;
	}

	async status(input: { jobId: string; ownerKey: string }): Promise<ThumbnailJobView | null> {
		return readThumbnailJob(input, await this.deps());
	}

	async file(input: { jobId: string; ownerKey: string; name: string }): Promise<ArrayBuffer | null> {
		return readThumbnailJobFile(input, await this.deps());
	}
}

/**
 * The route for the submission form (src/thumbnail-form-route.ts). Returns
 * null for every request that is not a right call of that route; the Worker
 * then answers as it does for a path it does not know.
 */
export async function workerThumbnailFormRoute(request: Request, env: unknown): Promise<Response | null> {
	// The cheap checks first: a request for another path costs no hash and no object call.
	if (!isThumbnailFormRouteRequest(request, env)) return null;
	const deps = workerThumbnailDeps(env, await thumbnailHashKey(env));
	return handleThumbnailFormRoute(request, env, {
		now: deps.now,
		call: deps.call,
		log: (line) => console.log(line),
		siteHash: (host) => (deps.hashKey ? thumbnailOwnerHash(`site:${host}`, deps.hashKey) : Promise.resolve(host)),
		start: (input) => startThumbnailJob(env, input, deps),
		status: (input) => readThumbnailJob(input, deps),
		file: (input) => readThumbnailJobFile(input, deps)
	});
}
