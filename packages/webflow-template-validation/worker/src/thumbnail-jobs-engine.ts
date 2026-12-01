/**
 * Thumbnail option jobs for creators (submission form and creator dashboard).
 *
 * One job = one capture of one published template page with the shared
 * thumbnail core (webflow-template-review-mcp/src/thumbnail-options*.ts): the
 * same options, checks and warnings as the reviewer tool and the CLI command.
 *
 * Who may call. There is no public route. The jobs are reached only through
 * the `ThumbnailJobsApi` entrypoint (src/index.ts) over a service binding, so
 * a creator's browser cannot call this Worker with an address of its choice.
 * The caller (the form's server or the dashboard's server) decides which
 * address a creator may capture: it reads the address from its own record and
 * checks that the creator owns it. This module applies the address rule again,
 * counts the runs (for the site and for the caller's owner key), runs the capture and keeps the result for a
 * short time.
 *
 * Where the state lives. Each job and each creator's run counter is one
 * Durable Object of the existing ReviewJobsDurableObject class, with keys that
 * start with `tj:`. The capture runs in the object's alarm (a Worker's
 * waitUntil stops after 30 seconds; a capture takes 15 to 40). The files stay
 * in the job object and a second alarm deletes the object's storage.
 */


import { PublishedSiteScreenshotError } from '../../../webflow-template-review-mcp/src/published-site-screenshots';
import {
	normalizeThumbnailOptionsInput,
	type ThumbnailFileCheck,
	type ThumbnailKind,
	type ThumbnailOptionName,
	type ThumbnailOptionsRequest,
	type ThumbnailOptionsResult,
	type ThumbnailWarning
} from '../../../webflow-template-review-mcp/src/thumbnail-options';

/** Every number that is a decision, in one place. */
export const THUMBNAIL_JOB_SETTINGS = {
	/**
	 * Runs in one window, over the form and the dashboard together (owner's
	 * decision, Nov 30: "5 in total"). Each run counts for the published site
	 * and for the caller's owner key. The site is the key that both places
	 * share: the form has no sign-in, so the validated site is all it knows;
	 * the dashboard also counts for the signed-in account. See limitKeysOf.
	 */
	runsPerCreator: 5,
	limitWindowMs: 60 * 60 * 1000,
	/** A creator has one run at a time. A run that did not report back frees the slot after this time. */
	busySlotMs: 150 * 1000,
	/** The result (state and files) is deleted this long after the run ends. */
	resultTtlMs: 60 * 60 * 1000,
	/** A job that is still "running" after this time is reported as failed. */
	staleRunMs: 150 * 1000,
	/** Bytes of one stored file chunk (a Durable Object value holds at most 128 KiB). */
	fileChunkBytes: 100 * 1000
} as const;

export type ThumbnailJobSource = 'form' | 'dashboard';
export type ThumbnailJobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface ThumbnailJobFile {
	name: string;
	option: ThumbnailOptionName;
	kind: ThumbnailKind;
	check: ThumbnailFileCheck;
	warnings: ThumbnailWarning[];
}

interface StoredJob {
	kind: 'thumbnail-job';
	jobId: string;
	ownerHash: string;
	/** Hashes of the keys whose run counters hold a slot for this job. A job stored before this field has only ownerHash. */
	limitHashes?: string[];
	source: ThumbnailJobSource;
	url: string;
	status: ThumbnailJobStatus;
	createdAt: number;
	startedAt: number | null;
	finishedAt: number | null;
	expiresAt: number | null;
	error: { code: string; message: string } | null;
	result: { final_url: string; page_title: string | null; duration_ms: number; files: ThumbnailJobFile[] } | null;
}

/** What the form and the dashboard get back. No address of another creator and no internal key is in it. */
export interface ThumbnailJobView {
	jobId: string;
	status: ThumbnailJobStatus;
	createdAt: number;
	finishedAt: number | null;
	expiresAt: number | null;
	error: { code: string; message: string } | null;
	result: StoredJob['result'];
}

export type ThumbnailJobStartResult =
	| { ok: true; job: ThumbnailJobView }
	| { ok: false; code: 'DISABLED' | 'ADDRESS_NOT_ALLOWED' | 'LIMIT_REACHED' | 'RUN_IN_PROGRESS' | 'UNAVAILABLE'; message: string; retryAfterSeconds?: number };

/** The part of DurableObjectStorage that the jobs use. Tests and the local run supply a memory version. */
export interface ThumbnailJobStorage {
	get<T = unknown>(key: string): Promise<T | undefined>;
	put(entries: Record<string, unknown>): Promise<void>;
	deleteAll(): Promise<void>;
	setAlarm(scheduledTime: number): Promise<void>;
}

/** Calls another object of the namespace by name (job object or run counter). */
export type ThumbnailObjectCall = (name: string, path: string, init?: { method?: string; body?: unknown }) => Promise<Response>;

export interface ThumbnailJobDeps {
	now: () => number;
	call: ThumbnailObjectCall;
	/** Runs the capture. The Worker uses Browser Rendering; a local run uses a local Chrome. */
	capture: (request: ThumbnailOptionsRequest) => Promise<ThumbnailOptionsResult>;
	newJobId: () => string;
	settings: typeof THUMBNAIL_JOB_SETTINGS;
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const json = (value: unknown, status = 200): Response => new Response(JSON.stringify(value), { status, headers: JSON_HEADERS });

const STATE_KEY = 'tj:state';
const LIMIT_KEY = 'tj:limit';
const ROUTE_KEY = 'tj:route';
const fileCountKey = (name: string): string => `tj:file:${name}:chunks`;
const fileChunkKey = (name: string, index: number): string => `tj:file:${name}:${index}`;

/** The setting of the Worker: jobs run only when THUMBNAIL_JOBS is "on". Off by default. */
export function thumbnailJobsEnabled(env: unknown): boolean {
	return (env as { THUMBNAIL_JOBS?: string } | undefined)?.THUMBNAIL_JOBS === 'on';
}

export async function thumbnailOwnerHash(ownerKey: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ownerKey.trim().toLowerCase()));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function thumbnailJobView(job: StoredJob, now: number, settings: typeof THUMBNAIL_JOB_SETTINGS = THUMBNAIL_JOB_SETTINGS): ThumbnailJobView {
	const stale = (job.status === 'running' || job.status === 'queued') && now - (job.startedAt ?? job.createdAt) > settings.staleRunMs;
	return {
		jobId: job.jobId,
		status: stale ? 'failed' : job.status,
		createdAt: job.createdAt,
		finishedAt: job.finishedAt,
		expiresAt: job.expiresAt,
		error: stale ? { code: 'RUN_INTERRUPTED', message: 'The run stopped before it finished.' } : job.error,
		result: job.result
	};
}

// ---------- the run counter of one creator ----------

interface LimitState {
	starts: number[];
	active: { jobId: string; at: number } | null;
}

/** Counts and decides in one storage step of one object, so two starts at the same moment cannot both pass. */
export async function takeThumbnailRunSlot(
	storage: ThumbnailJobStorage,
	jobId: string,
	now: number,
	settings: typeof THUMBNAIL_JOB_SETTINGS = THUMBNAIL_JOB_SETTINGS
): Promise<{ ok: true; remaining: number } | { ok: false; reason: 'limit' | 'busy'; retryAfterSeconds: number }> {
	const stored = (await storage.get<LimitState>(LIMIT_KEY)) ?? { starts: [], active: null };
	const starts = stored.starts.filter((at) => now - at < settings.limitWindowMs);
	const active = stored.active && now - stored.active.at < settings.busySlotMs ? stored.active : null;
	if (active) {
		await storage.put({ [LIMIT_KEY]: { starts, active } });
		return { ok: false, reason: 'busy', retryAfterSeconds: Math.ceil((settings.busySlotMs - (now - active.at)) / 1000) };
	}
	if (starts.length >= settings.runsPerCreator) {
		await storage.put({ [LIMIT_KEY]: { starts, active: null } });
		return { ok: false, reason: 'limit', retryAfterSeconds: Math.ceil((settings.limitWindowMs - (now - starts[0])) / 1000) };
	}
	starts.push(now);
	await storage.put({ [LIMIT_KEY]: { starts, active: { jobId, at: now } } });
	return { ok: true, remaining: settings.runsPerCreator - starts.length };
}

/** Gives a slot back whole: the run did not start, so it does not count. */
export async function cancelThumbnailRunSlot(storage: ThumbnailJobStorage, jobId: string): Promise<void> {
	const stored = await storage.get<LimitState>(LIMIT_KEY);
	if (stored?.active?.jobId !== jobId) return;
	const starts = [...stored.starts];
	const index = starts.lastIndexOf(stored.active.at);
	if (index >= 0) starts.splice(index, 1);
	await storage.put({ [LIMIT_KEY]: { starts, active: null } });
}

/**
 * The keys that one run counts for. The site key is made here, from the
 * address that is captured, so the form and the dashboard cannot name it
 * differently: a run of one site counts once for that site in both places.
 * The form's owner key is the same site key; the dashboard's is the account.
 */
export function limitKeysOf(ownerKey: string, capturedUrl: string, alsoCountFor: string[] = []): string[] {
	const site = `site:${new URL(capturedUrl).hostname.toLowerCase()}`;
	const others = alsoCountFor.map((key) => key.trim().toLowerCase()).filter(Boolean);
	return [...new Set([ownerKey.trim().toLowerCase(), site, ...others])];
}

export async function releaseThumbnailRunSlot(storage: ThumbnailJobStorage, jobId: string): Promise<void> {
	const stored = await storage.get<LimitState>(LIMIT_KEY);
	if (stored?.active?.jobId === jobId) await storage.put({ [LIMIT_KEY]: { starts: stored.starts, active: null } });
}

// ---------- files of one job ----------

async function writeJobFile(storage: ThumbnailJobStorage, name: string, bytes: Uint8Array, chunkBytes: number): Promise<void> {
	const count = Math.max(1, Math.ceil(bytes.length / chunkBytes));
	const entries: Record<string, unknown> = { [fileCountKey(name)]: count };
	for (let index = 0; index < count; index += 1) entries[fileChunkKey(name, index)] = bytes.slice(index * chunkBytes, (index + 1) * chunkBytes);
	await storage.put(entries);
}

async function readJobFile(storage: ThumbnailJobStorage, name: string): Promise<Uint8Array | null> {
	const count = await storage.get<number>(fileCountKey(name));
	if (!count) return null;
	const parts: Uint8Array[] = [];
	for (let index = 0; index < count; index += 1) {
		const part = await storage.get<Uint8Array | ArrayBuffer>(fileChunkKey(name, index));
		if (!part) return null;
		parts.push(part instanceof Uint8Array ? part : new Uint8Array(part));
	}
	const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
	let offset = 0;
	for (const part of parts) {
		bytes.set(part, offset);
		offset += part.length;
	}
	return bytes;
}

const limitObjectName = (ownerHash: string): string => `thumbnail-limit:${ownerHash}`;
const jobObjectName = (jobId: string): string => `thumbnail-job:${jobId}`;

// ---------- inside one object: requests and the alarm ----------

/**
 * Handles the thumbnail routes of one object. Returns null for every other
 * path, so the object's existing routes are not touched.
 */
export async function handleThumbnailObjectRequest(request: Request, storage: ThumbnailJobStorage, deps: Pick<ThumbnailJobDeps, 'now' | 'settings'>): Promise<Response | null> {
	const url = new URL(request.url);
	if (!url.pathname.startsWith('/thumbnail-')) return null;

	if (url.pathname === '/thumbnail-limit/take' && request.method === 'POST') {
		const { jobId } = (await request.json()) as { jobId: string };
		return json(await takeThumbnailRunSlot(storage, jobId, deps.now(), deps.settings));
	}
	if (url.pathname === '/thumbnail-route/take' && request.method === 'POST') {
		// The start count of the form route: one object, one storage step, so two starts at one moment cannot both pass.
		const { limit, windowMs } = (await request.json()) as { limit: number; windowMs: number };
		const now = deps.now();
		const starts = ((await storage.get<number[]>(ROUTE_KEY)) ?? []).filter((at) => now - at < windowMs);
		if (starts.length >= limit) {
			await storage.put({ [ROUTE_KEY]: starts });
			return json({ ok: false, retryAfterSeconds: Math.ceil((windowMs - (now - starts[0])) / 1000) });
		}
		starts.push(now);
		await storage.put({ [ROUTE_KEY]: starts });
		return json({ ok: true });
	}
	if (url.pathname === '/thumbnail-limit/cancel' && request.method === 'POST') {
		const { jobId } = (await request.json()) as { jobId: string };
		await cancelThumbnailRunSlot(storage, jobId);
		return json({ ok: true });
	}
	if (url.pathname === '/thumbnail-limit/release' && request.method === 'POST') {
		const { jobId } = (await request.json()) as { jobId: string };
		await releaseThumbnailRunSlot(storage, jobId);
		return json({ ok: true });
	}
	if (url.pathname === '/thumbnail-job/start' && request.method === 'POST') {
		const job = (await request.json()) as StoredJob;
		if (await storage.get(STATE_KEY)) return json({ error: 'exists' }, 409);
		await storage.put({ [STATE_KEY]: job });
		await storage.setAlarm(deps.now());
		return json({ ok: true });
	}
	if (url.pathname === '/thumbnail-job/state' && request.method === 'GET') {
		const job = await storage.get<StoredJob>(STATE_KEY);
		return job ? json(job) : json({ error: 'Not found' }, 404);
	}
	if (url.pathname === '/thumbnail-job/file' && request.method === 'GET') {
		const job = await storage.get<StoredJob>(STATE_KEY);
		const name = url.searchParams.get('name') ?? '';
		// Only a file name that this job made is read: the name never builds a key by itself.
		if (!job || job.status !== 'done' || !job.result?.files.some((file) => file.name === name)) return json({ error: 'Not found' }, 404);
		const bytes = await readJobFile(storage, name);
		if (!bytes) return json({ error: 'Not found' }, 404);
		return new Response(bytes.buffer as ArrayBuffer, { status: 200, headers: { 'Content-Type': 'image/webp' } });
	}
	return json({ error: 'Not found' }, 404);
}

function failureOf(error: unknown): { code: string; message: string } {
	if (error instanceof PublishedSiteScreenshotError) return { code: error.code, message: error.message };
	return { code: 'CAPTURE_FAILED', message: 'The page could not be captured.' };
}

/**
 * The alarm of one object. Returns false when the object is not a thumbnail
 * job, so the caller runs its own alarm work. A thumbnail job has two alarms:
 * the first runs the capture, the second deletes the result.
 */
export async function runThumbnailObjectAlarm(storage: ThumbnailJobStorage, deps: Pick<ThumbnailJobDeps, 'now' | 'call' | 'capture' | 'settings'>): Promise<boolean> {
	const job = await storage.get<StoredJob>(STATE_KEY);
	if (!job || job.kind !== 'thumbnail-job') return false;

	if (job.status === 'done' || job.status === 'failed') {
		if (job.expiresAt !== null && deps.now() >= job.expiresAt) await storage.deleteAll();
		else if (job.expiresAt !== null) await storage.setAlarm(job.expiresAt);
		return true;
	}

	const finish = async (update: Partial<StoredJob>): Promise<void> => {
		// The slots go back before the job reads as ended: a caller that sees "done" or "failed" can start the next run at once.
		await Promise.all(
			(job.limitHashes ?? [job.ownerHash]).map((hash) =>
				deps.call(limitObjectName(hash), '/thumbnail-limit/release', { method: 'POST', body: { jobId: job.jobId } }).catch(() => undefined)
			)
		);
		const finishedAt = deps.now();
		const expiresAt = finishedAt + deps.settings.resultTtlMs;
		await storage.put({ [STATE_KEY]: { ...job, ...update, finishedAt, expiresAt } });
		await storage.setAlarm(expiresAt);
	};

	if (job.status === 'running') {
		// The alarm ran again after it was cut off. The run is not repeated: a creator starts a new one.
		await finish({ status: 'failed', error: { code: 'RUN_INTERRUPTED', message: 'The run stopped before it finished.' } });
		return true;
	}

	job.status = 'running';
	job.startedAt = deps.now();
	await storage.put({ [STATE_KEY]: job });
	try {
		const captured = await deps.capture(normalizeThumbnailOptionsInput({ published_url: job.url }));
		const files: ThumbnailJobFile[] = [];
		for (const file of captured.files) {
			const bytes = Uint8Array.from(atob(file.data), (char) => char.charCodeAt(0));
			await writeJobFile(storage, file.file_name, bytes, deps.settings.fileChunkBytes);
			files.push({ name: file.file_name, option: file.option, kind: file.kind, check: file.check, warnings: file.warnings });
		}
		await finish({
			status: 'done',
			error: null,
			result: { final_url: captured.final_url, page_title: captured.page_title, duration_ms: captured.capture.duration_ms, files }
		});
	} catch (error) {
		await finish({ status: 'failed', error: failureOf(error), result: null });
	}
	return true;
}

// ---------- the service: what the entrypoint calls ----------

export interface ThumbnailJobStartInput {
	source: ThumbnailJobSource;
	/** The creator, as the caller knows them (the account email). Stored only as a hash. */
	ownerKey: string;
	/** The published address that the caller read from its own record and checked for ownership. */
	publishedUrl: string;
	/**
	 * More keys that this run counts for. The form route gives the owner
	 * accounts of the site's listing, so a form run and a dashboard run of one
	 * creator share the account's count. A run is still read with ownerKey only.
	 */
	alsoCountFor?: string[];
}

export async function startThumbnailJob(env: unknown, input: ThumbnailJobStartInput, deps: Pick<ThumbnailJobDeps, 'now' | 'call' | 'newJobId' | 'settings'>): Promise<ThumbnailJobStartResult> {
	if (!thumbnailJobsEnabled(env)) return { ok: false, code: 'DISABLED', message: 'Thumbnail options are turned off.' };
	if (input.source !== 'form' && input.source !== 'dashboard') return { ok: false, code: 'UNAVAILABLE', message: 'Unknown caller.' };
	if (!input.ownerKey?.trim()) return { ok: false, code: 'UNAVAILABLE', message: 'The caller named no creator.' };
	let request: ThumbnailOptionsRequest;
	try {
		request = normalizeThumbnailOptionsInput({ published_url: input.publishedUrl });
	} catch {
		return { ok: false, code: 'ADDRESS_NOT_ALLOWED', message: 'The address is not a published https://<site>.webflow.io site.' };
	}
	const ownerHash = await thumbnailOwnerHash(input.ownerKey);
	const jobId = deps.newJobId();
	// One slot in each counter (account and site), always in the same order. A refusal gives back the slots already taken.
	const limitHashes = (await Promise.all(limitKeysOf(input.ownerKey, request.url, input.alsoCountFor).map(thumbnailOwnerHash))).sort();
	const giveBack = async (hashes: string[]): Promise<void> => {
		for (const hash of hashes) await deps.call(limitObjectName(hash), '/thumbnail-limit/cancel', { method: 'POST', body: { jobId } }).catch(() => undefined);
	};
	const taken: string[] = [];
	for (const hash of limitHashes) {
		const slot = (await (await deps.call(limitObjectName(hash), '/thumbnail-limit/take', { method: 'POST', body: { jobId } })).json()) as Awaited<ReturnType<typeof takeThumbnailRunSlot>>;
		if (!slot.ok) {
			await giveBack(taken);
			return slot.reason === 'busy'
				? { ok: false, code: 'RUN_IN_PROGRESS', message: 'A run of this creator is in progress.', retryAfterSeconds: slot.retryAfterSeconds }
				: { ok: false, code: 'LIMIT_REACHED', message: 'The creator reached the limit of runs.', retryAfterSeconds: slot.retryAfterSeconds };
		}
		taken.push(hash);
	}
	const job: StoredJob = {
		kind: 'thumbnail-job',
		jobId,
		ownerHash,
		limitHashes,
		source: input.source,
		url: request.url,
		status: 'queued',
		createdAt: deps.now(),
		startedAt: null,
		finishedAt: null,
		expiresAt: null,
		error: null,
		result: null
	};
	const started = await deps.call(jobObjectName(jobId), '/thumbnail-job/start', { method: 'POST', body: job });
	if (!started.ok) {
		await giveBack(taken);
		return { ok: false, code: 'UNAVAILABLE', message: 'The run could not start.' };
	}
	return { ok: true, job: thumbnailJobView(job, deps.now(), deps.settings) };
}

const JOB_ID_PATTERN = /^[0-9a-f-]{36}$/;

async function readOwnedJob(input: { jobId: string; ownerKey: string }, deps: Pick<ThumbnailJobDeps, 'call'>): Promise<StoredJob | null> {
	if (!JOB_ID_PATTERN.test(input.jobId ?? '') || !input.ownerKey?.trim()) return null;
	const response = await deps.call(jobObjectName(input.jobId), '/thumbnail-job/state');
	if (!response.ok) return null;
	const job = (await response.json()) as StoredJob;
	// A job is readable only by the creator who started it. Another creator gets "not found", not "forbidden".
	return job.ownerHash === (await thumbnailOwnerHash(input.ownerKey)) ? job : null;
}

/** The state of a job, or null when it does not exist, is deleted, or belongs to another creator. */
export async function readThumbnailJob(input: { jobId: string; ownerKey: string }, deps: Pick<ThumbnailJobDeps, 'now' | 'call' | 'settings'>): Promise<ThumbnailJobView | null> {
	const job = await readOwnedJob(input, deps);
	return job ? thumbnailJobView(job, deps.now(), deps.settings) : null;
}

/** The bytes of one file of a finished job, under the same ownership rule. */
export async function readThumbnailJobFile(input: { jobId: string; ownerKey: string; name: string }, deps: Pick<ThumbnailJobDeps, 'call'>): Promise<ArrayBuffer | null> {
	const job = await readOwnedJob(input, deps);
	if (!job) return null;
	const response = await deps.call(jobObjectName(input.jobId), `/thumbnail-job/file?name=${encodeURIComponent(input.name)}`);
	return response.ok ? response.arrayBuffer() : null;
}
