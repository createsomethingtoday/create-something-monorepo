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
	findThumbnailJobByAttempt,
	readThumbnailJobFile,
	startThumbnailJob,
	type ThumbnailJobDeps,
	type ThumbnailJobStartInput,
	type ThumbnailJobStartResult,
	type ThumbnailJobView,
	type ThumbnailObjectCall
} from './thumbnail-jobs-engine';

import { handleThumbnailFormRoute, isThumbnailFormRouteRequest } from './thumbnail-form-route';
import { handleThumbnailDashboardRoute, isThumbnailDashboardRouteRequest } from './thumbnail-dashboard-route';
import { type CaptureConnection } from '../../../webflow-template-review-mcp/src/capture-network-policy';

export * from './thumbnail-jobs-engine';
export * from './thumbnail-form-route';
export * from './thumbnail-dashboard-route';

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

/** What this module uses of the hosted browser library. Tests give stand-ins. */
export interface HostedBrowserApi {
	launch(binding: BrowserWorker, options: { keep_alive: number }): Promise<{ close(): Promise<void>; sessionId?(): string }>;
	sessions(binding: BrowserWorker): Promise<Array<{ sessionId: string }>>;
}

/** The browser service ends a session that gets no command for this long. Set at each launch, so the safe time of the capacity does not rest on a default. */
export const HOSTED_SESSION_IDLE_MS = 60_000;

/**
 * Ends the browser session of one run, in a bounded time, and says whether the end is confirmed.
 *
 * What the hosted browser lets this code confirm: `close()` came back, and the service's list of
 * active sessions no longer has the session's id. That is "confirmed".
 * What it does not: a launch that has not come back gives no session id, so nothing can be closed or
 * looked up; a `close()` or a list that does not answer in the bound; a session that is still
 * listed. Each of these is "unconfirmed". The service then ends the session by itself when it got no
 * command for HOSTED_SESSION_IDLE_MS; the capacity keeps the place until that time has passed
 * (uncertainSessionHoldMs). There is no call that cancels a launch that is under way.
 */
export async function endHostedBrowserSession(
	launching: Promise<{ close(): Promise<void>; sessionId?(): string }>,
	binding: BrowserWorker,
	api: Pick<HostedBrowserApi, 'sessions'>,
	boundMs: number
): Promise<'confirmed' | 'unconfirmed'> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const bound = new Promise<'unconfirmed'>((resolve) => {
		timer = setTimeout(() => resolve('unconfirmed'), boundMs);
	});
	const ended = (async (): Promise<'confirmed' | 'unconfirmed'> => {
		const browser = await launching;
		const sessionId = browser.sessionId?.();
		await browser.close();
		if (!sessionId) return 'unconfirmed';
		// The list can name a session for a moment after its close. Look a few times inside the bound.
		for (let look = 0; look < 4; look += 1) {
			if (!(await api.sessions(binding)).some((session) => session.sessionId === sessionId)) return 'confirmed';
			await new Promise((resolve) => setTimeout(resolve, 1000));
		}
		return 'unconfirmed';
	})().catch(() => 'unconfirmed' as const);
	try {
		return await Promise.race([ended, bound]);
	} finally {
		if (timer) clearTimeout(timer);
	}
}

/**
 * Capture on the Worker's Browser Rendering binding: one browser session for
 * one run. One time budget covers the launch and the capture. The cleanup
 * after it has its own bound, and tells the job whether the end of the session
 * is confirmed (endHostedBrowserSession). A browser that starts after the
 * budget is closed at once.
 *
 * The network policy is always enforced here. The Worker's setting
 * CAPTURE_NETWORK_POLICY is a rollback switch for the reviewer tools and the
 * validation rendering; it does not reach a capture for a creator. A capture
 * of a creator's page for a creator never runs in report mode or with the
 * policy off. To stop creator captures, turn THUMBNAIL_JOBS off.
 */
export function browserRenderingThumbnailCapture(env: unknown, api: HostedBrowserApi = puppeteer as unknown as HostedBrowserApi, cleanupBoundMs: number = THUMBNAIL_JOB_SETTINGS.cleanupBoundMs): ThumbnailJobDeps['capture'] {
	return async (request, session) => {
		const binding = (env as { BROWSER?: BrowserWorker } | undefined)?.BROWSER;
		if (!binding) throw new PublishedSiteScreenshotError('BROWSER_BINDING_MISSING', 'The browser service is not configured.', 503);
		// From here a browser session may exist. Its end is not confirmed until the cleanup says so.
		if (session) session.end = 'unconfirmed';
		let abandoned = false;
		const launching = api.launch(binding, { keep_alive: HOSTED_SESSION_IDLE_MS });
		// When the budget ends first, the browser is closed as soon as it exists.
		void launching.then((late) => (abandoned ? late.close().catch(() => undefined) : undefined)).catch(() => undefined);
		try {
			return await withThumbnailRunLimit(async () => captureThumbnailOptions((await launching) as unknown as ThumbnailBrowser, request, 'enforce', HOSTED_BROWSER));
		} finally {
			abandoned = true;
			const end = await endHostedBrowserSession(launching, binding, api, cleanupBoundMs);
			if (session) session.end = end;
			console.log(`thumbnail job: browser session end ${end}`);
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
		replay: (input) => findThumbnailJobByAttempt(env, input, deps),
		status: (input) => readThumbnailJob(input, deps),
		file: (input) => readThumbnailJobFile(input, deps)
	});
}

/**
 * The route for the Asset Dashboard on Webflow Cloud (src/thumbnail-dashboard-route.ts).
 * Returns null for every request that is not a right call of that route; the
 * Worker then answers as it does for a path it does not know.
 */
export async function workerThumbnailDashboardRoute(request: Request, env: unknown): Promise<Response | null> {
	// The cheap checks first: a request for another path costs no hash and no object call.
	if (!isThumbnailDashboardRouteRequest(request, env)) return null;
	const deps = workerThumbnailDeps(env, await thumbnailHashKey(env));
	return handleThumbnailDashboardRoute(request, env, {
		now: deps.now,
		call: deps.call,
		log: (line) => console.log(line),
		start: (input) => startThumbnailJob(env, input, deps),
		replay: (input) => findThumbnailJobByAttempt(env, input, deps),
		status: (input) => readThumbnailJob(input, deps),
		file: (input) => readThumbnailJobFile(input, deps)
	});
}
