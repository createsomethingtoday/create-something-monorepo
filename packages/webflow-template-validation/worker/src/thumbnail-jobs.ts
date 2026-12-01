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
	readThumbnailJob,
	readThumbnailJobFile,
	startThumbnailJob,
	type ThumbnailJobDeps,
	type ThumbnailJobStartInput,
	type ThumbnailJobStartResult,
	type ThumbnailJobView,
	type ThumbnailObjectCall
} from './thumbnail-jobs-engine';

import { handleThumbnailFormRoute } from './thumbnail-form-route';

export * from './thumbnail-jobs-engine';
export * from './thumbnail-form-route';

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

/** Capture on the Worker's Browser Rendering binding: one browser session for one run. */
export function browserRenderingThumbnailCapture(env: unknown): ThumbnailJobDeps['capture'] {
	return async (request) => {
		const binding = (env as { BROWSER?: BrowserWorker } | undefined)?.BROWSER;
		if (!binding) throw new PublishedSiteScreenshotError('BROWSER_BINDING_MISSING', 'The browser service is not configured.', 503);
		const browser = await puppeteer.launch(binding);
		try {
			return await withThumbnailRunLimit(() => captureThumbnailOptions(browser as unknown as ThumbnailBrowser, request));
		} finally {
			await browser.close().catch(() => undefined);
		}
	};
}

export function workerThumbnailDeps(env: unknown): ThumbnailJobDeps {
	return {
		now: () => Date.now(),
		call: thumbnailObjectCall(env),
		capture: browserRenderingThumbnailCapture(env),
		newJobId: () => crypto.randomUUID(),
		settings: THUMBNAIL_JOB_SETTINGS
	};
}

/**
 * The only way in. The form's server and the dashboard's server reach this
 * class through a service binding with `entrypoint: "ThumbnailJobsApi"`. It has
 * no URL, so nothing on the public internet can call it.
 */
export class ThumbnailJobsApi extends WorkerEntrypoint<unknown> {
	start(input: ThumbnailJobStartInput): Promise<ThumbnailJobStartResult> {
		return startThumbnailJob(this.env, input, workerThumbnailDeps(this.env));
	}

	status(input: { jobId: string; ownerKey: string }): Promise<ThumbnailJobView | null> {
		return readThumbnailJob(input, workerThumbnailDeps(this.env));
	}

	file(input: { jobId: string; ownerKey: string; name: string }): Promise<ArrayBuffer | null> {
		return readThumbnailJobFile(input, workerThumbnailDeps(this.env));
	}
}

/**
 * The route for the submission form (src/thumbnail-form-route.ts). Returns
 * null for every request that is not a right call of that route; the Worker
 * then answers as it does for a path it does not know.
 */
export function workerThumbnailFormRoute(request: Request, env: unknown): Promise<Response | null> {
	const deps = workerThumbnailDeps(env);
	return handleThumbnailFormRoute(request, env, {
		now: deps.now,
		call: deps.call,
		log: (line) => console.log(line),
		start: (input) => startThumbnailJob(env, input, deps),
		status: (input) => readThumbnailJob(input, deps),
		file: (input) => readThumbnailJobFile(input, deps)
	});
}
