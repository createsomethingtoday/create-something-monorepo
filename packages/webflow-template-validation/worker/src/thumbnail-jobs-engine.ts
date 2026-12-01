/**
 * Thumbnail option jobs for creators (submission form and creator dashboard).
 *
 * One job = one capture of one published template page with the shared
 * thumbnail core (webflow-template-review-mcp/src/thumbnail-options*.ts): the
 * same options, checks and warnings as the reviewer tool and the CLI command.
 *
 * Who may call. The dashboard's server reaches the jobs through the
 * `ThumbnailJobsApi` entrypoint over a service binding. The form's server
 * reaches them through the keyed route (thumbnail-form-route.ts). The caller
 * decides which address a creator may capture. This module applies the
 * address rule again, counts the runs (for the site and for the caller's
 * owner key), holds one place in the shared browser capacity for each run,
 * runs the capture and keeps the result for a short time.
 *
 * Where the state lives. Each job, each run counter and the capacity table is
 * one Durable Object of the existing ReviewJobsDurableObject class, with keys
 * that start with `tj:`. The capture runs in the object's alarm (a Worker's
 * waitUntil stops after 30 seconds; a capture takes 15 to 110). The files stay
 * in the job object. Every object deletes its own storage: a job 1 hour after
 * it ended, a counter when it holds nothing in its window.
 */

import { PublishedSiteScreenshotError } from '../../../webflow-template-review-mcp/src/published-site-screenshots';
import {
	THUMBNAIL_MAX_BYTES,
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
	fileChunkBytes: 100 * 1000,
	/**
	 * Browsers that thumbnail runs may hold at one time, for the form and the
	 * dashboard together. The account has 10; the rest stay for validation
	 * and for the reviewer tools.
	 */
	maxConcurrentRuns: 3,
	/** Runs that may wait for a browser. One more is refused at the start. */
	maxWaitingRuns: 6,
	/** A waiting run asks again after this time, and gives up after waitBudgetMs. */
	waitRetryMs: 3 * 1000,
	waitBudgetMs: 90 * 1000,
	/** One file, and all files of one run, in storage. A file over the limit is not stored and not served. */
	maxFileBytes: THUMBNAIL_MAX_BYTES,
	maxFilesPerRun: 8,
	/** The same start (one attempt id) gives the same run for this long. */
	idempotencyMs: 10 * 60 * 1000
} as const;

export type ThumbnailJobSettings = typeof THUMBNAIL_JOB_SETTINGS;
export type ThumbnailJobSource = 'form' | 'dashboard';
export type ThumbnailJobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface ThumbnailJobFile {
	name: string;
	option: ThumbnailOptionName;
	kind: ThumbnailKind;
	check: ThumbnailFileCheck;
	warnings: ThumbnailWarning[];
	/** False for a file that failed its check or a byte limit: its data was not kept and cannot be read. */
	stored?: boolean;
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
	| { ok: true; job: ThumbnailJobView; /** True when this start was a repeat of an earlier one and gave that run. */ replayed?: boolean }
	| { ok: false; code: 'DISABLED' | 'ADDRESS_NOT_ALLOWED' | 'LIMIT_REACHED' | 'RUN_IN_PROGRESS' | 'UNAVAILABLE'; message: string; retryAfterSeconds?: number };

/** The part of DurableObjectStorage that the jobs use. Tests and the local run supply a memory version. */
export interface ThumbnailJobStorage {
	get<T = unknown>(key: string): Promise<T | undefined>;
	put(entries: Record<string, unknown>): Promise<void>;
	deleteAll(): Promise<void>;
	setAlarm(scheduledTime: number): Promise<void>;
}

/** Calls another object of the namespace by name (job object, run counter, capacity table). */
export type ThumbnailObjectCall = (name: string, path: string, init?: { method?: string; body?: unknown }) => Promise<Response>;

export interface ThumbnailJobDeps {
	now: () => number;
	call: ThumbnailObjectCall;
	/** Runs the capture. The Worker uses Browser Rendering; a local run uses a local Chrome. */
	capture: (request: ThumbnailOptionsRequest) => Promise<ThumbnailOptionsResult>;
	newJobId: () => string;
	settings: ThumbnailJobSettings;
	/** The key for the hashes of owner keys. Null turns the jobs off. */
	hashKey: string | null;
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const json = (value: unknown, status = 200): Response => new Response(JSON.stringify(value), { status, headers: JSON_HEADERS });
const encoder = new TextEncoder();
const toHex = (bytes: ArrayBuffer): string => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

const STATE_KEY = 'tj:state';
const LIMIT_KEY = 'tj:limit';
const ROUTE_KEY = 'tj:route';
const CAPACITY_KEY = 'tj:capacity';
const IDEMPOTENCY_KEY = 'tj:idem';
const fileCountKey = (name: string): string => `tj:file:${name}:chunks`;
const fileChunkKey = (name: string, index: number): string => `tj:file:${name}:${index}`;

const MIN_HASH_KEY_BYTES = 32;

/**
 * The key for owner hashes, made from a Worker secret: THUMBNAIL_HASH_KEY, or
 * the form route's secret when that one is not set. A stored hash then cannot
 * be matched against a known email by someone who can read the storage but
 * not the secret. No secret: null.
 */
export async function thumbnailHashKey(env: unknown): Promise<string | null> {
	const settings = (env || {}) as { THUMBNAIL_HASH_KEY?: unknown; THUMBNAIL_FORM_ROUTE_KEY?: unknown };
	for (const candidate of [settings.THUMBNAIL_HASH_KEY, settings.THUMBNAIL_FORM_ROUTE_KEY]) {
		if (typeof candidate !== 'string') continue;
		const secret = candidate.trim();
		if (encoder.encode(secret).byteLength < MIN_HASH_KEY_BYTES) continue;
		const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
		return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode('thumbnail-jobs:hash:v1')));
	}
	return null;
}

/** The setting of the Worker: jobs run only when THUMBNAIL_JOBS is "on". Off by default. */
export function thumbnailJobsEnabled(env: unknown): boolean {
	return (env as { THUMBNAIL_JOBS?: string } | undefined)?.THUMBNAIL_JOBS === 'on';
}

/** The keyed hash of an owner key (an account email, or `site:<host>`). */
export async function thumbnailOwnerHash(ownerKey: string, hashKey: string): Promise<string> {
	const key = await crypto.subtle.importKey('raw', encoder.encode(hashKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(ownerKey.trim().toLowerCase())));
}

export function thumbnailJobView(job: StoredJob, now: number, settings: ThumbnailJobSettings = THUMBNAIL_JOB_SETTINGS): ThumbnailJobView {
	const waited = job.status === 'queued' && now - job.createdAt > settings.waitBudgetMs + settings.staleRunMs;
	const stale = waited || (job.status === 'running' && now - (job.startedAt ?? job.createdAt) > settings.staleRunMs);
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

/** True for a job whose result time has passed. Such a job is not read, whether or not its delete alarm ran yet. */
function isExpired(job: StoredJob, now: number): boolean {
	return job.expiresAt !== null && now >= job.expiresAt;
}

// ---------- the run counter of one key ----------

interface LimitState {
	starts: number[];
	active: { jobId: string; at: number } | null;
}

/** Counts and decides in one storage step of one object, so two starts at the same moment cannot both pass. */
export async function takeThumbnailRunSlot(
	storage: ThumbnailJobStorage,
	jobId: string,
	now: number,
	settings: ThumbnailJobSettings = THUMBNAIL_JOB_SETTINGS
): Promise<{ ok: true; remaining: number } | { ok: false; reason: 'limit' | 'busy'; retryAfterSeconds: number }> {
	const stored = (await storage.get<LimitState>(LIMIT_KEY)) ?? { starts: [], active: null };
	const starts = stored.starts.filter((at) => now - at < settings.limitWindowMs);
	const active = stored.active && now - stored.active.at < settings.busySlotMs ? stored.active : null;
	// The counter deletes itself when its window is empty (runThumbnailObjectAlarm).
	await storage.setAlarm(now + settings.limitWindowMs + 1000);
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
 * The form's owner key is the same site key, so a form run counts for the
 * site and for nothing else. The dashboard's owner key is the signed-in
 * account. No caller can name a further key.
 */
export function limitKeysOf(ownerKey: string, capturedUrl: string): string[] {
	const site = `site:${new URL(capturedUrl).hostname.toLowerCase()}`;
	return [...new Set([ownerKey.trim().toLowerCase(), site])];
}

export async function releaseThumbnailRunSlot(storage: ThumbnailJobStorage, jobId: string): Promise<void> {
	const stored = await storage.get<LimitState>(LIMIT_KEY);
	if (stored?.active?.jobId === jobId) await storage.put({ [LIMIT_KEY]: { starts: stored.starts, active: null } });
}

// ---------- the shared browser capacity ----------

interface CapacityEntry {
	jobId: string;
	at: number;
}
interface CapacityState {
	active: CapacityEntry[];
	waiting: CapacityEntry[];
}

async function readCapacity(storage: ThumbnailJobStorage, now: number, settings: ThumbnailJobSettings): Promise<CapacityState> {
	const stored = (await storage.get<CapacityState>(CAPACITY_KEY)) ?? { active: [], waiting: [] };
	return {
		// A run that never reported back gives its place up after the session budget.
		active: stored.active.filter((entry) => now - entry.at < settings.busySlotMs),
		waiting: stored.waiting.filter((entry) => now - entry.at < settings.waitBudgetMs + settings.waitRetryMs * 2)
	};
}

/**
 * A place for a new run: a browser now, a place in the line, or no place.
 * One object decides for all runs, so the count of browsers at one time holds
 * for the form and the dashboard together.
 */
export async function enterThumbnailCapacity(
	storage: ThumbnailJobStorage,
	jobId: string,
	now: number,
	settings: ThumbnailJobSettings = THUMBNAIL_JOB_SETTINGS
): Promise<{ ok: true; run: boolean } | { ok: false; retryAfterSeconds: number }> {
	const state = await readCapacity(storage, now, settings);
	await storage.setAlarm(now + settings.busySlotMs + settings.waitBudgetMs);
	if (state.active.length < settings.maxConcurrentRuns && state.waiting.length === 0) {
		state.active.push({ jobId, at: now });
		await storage.put({ [CAPACITY_KEY]: state });
		return { ok: true, run: true };
	}
	if (state.waiting.length < settings.maxWaitingRuns) {
		state.waiting.push({ jobId, at: now });
		await storage.put({ [CAPACITY_KEY]: state });
		return { ok: true, run: false };
	}
	await storage.put({ [CAPACITY_KEY]: state });
	return { ok: false, retryAfterSeconds: Math.ceil(settings.waitBudgetMs / 1000) };
}

/** A waiting run asks for its browser. The line is first come, first served. */
export async function acquireThumbnailCapacity(
	storage: ThumbnailJobStorage,
	jobId: string,
	now: number,
	settings: ThumbnailJobSettings = THUMBNAIL_JOB_SETTINGS
): Promise<{ ok: true } | { ok: false; lost: boolean }> {
	const state = await readCapacity(storage, now, settings);
	const active = state.active.find((entry) => entry.jobId === jobId);
	if (active) {
		// The session budget starts when the browser can start, not when the run entered.
		active.at = now;
		await storage.put({ [CAPACITY_KEY]: state });
		return { ok: true };
	}
	const position = state.waiting.findIndex((entry) => entry.jobId === jobId);
	if (position < 0) {
		await storage.put({ [CAPACITY_KEY]: state });
		return { ok: false, lost: true };
	}
	if (position === 0 && state.active.length < settings.maxConcurrentRuns) {
		state.waiting.shift();
		state.active.push({ jobId, at: now });
		await storage.put({ [CAPACITY_KEY]: state });
		return { ok: true };
	}
	await storage.put({ [CAPACITY_KEY]: state });
	return { ok: false, lost: false };
}

export async function leaveThumbnailCapacity(storage: ThumbnailJobStorage, jobId: string, now: number, settings: ThumbnailJobSettings = THUMBNAIL_JOB_SETTINGS): Promise<void> {
	const state = await readCapacity(storage, now, settings);
	await storage.put({
		[CAPACITY_KEY]: { active: state.active.filter((entry) => entry.jobId !== jobId), waiting: state.waiting.filter((entry) => entry.jobId !== jobId) }
	});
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

const limitObjectName = (hash: string): string => `thumbnail-limit:${hash}`;
const jobObjectName = (jobId: string): string => `thumbnail-job:${jobId}`;
const idempotencyObjectName = (hash: string): string => `thumbnail-idem:${hash}`;
export const THUMBNAIL_CAPACITY_OBJECT = 'thumbnail-capacity';

// ---------- inside one object: requests and the alarm ----------

interface TimedEntry {
	id: string;
	at: number;
}

/**
 * Handles the thumbnail routes of one object. Returns null for every other
 * path, so the object's existing routes are not touched.
 */
export async function handleThumbnailObjectRequest(request: Request, storage: ThumbnailJobStorage, deps: Pick<ThumbnailJobDeps, 'now' | 'settings'>): Promise<Response | null> {
	const url = new URL(request.url);
	if (!url.pathname.startsWith('/thumbnail-')) return null;
	const now = deps.now();

	if (url.pathname === '/thumbnail-route/take' && request.method === 'POST') {
		// A count with a window: the start allowance of the form route, and its count of refused attempts.
		// One object, one storage step, so two requests at one moment cannot both pass. An entry can be
		// given back by its id (a start that was not admitted).
		const { id, limit, windowMs } = (await request.json()) as { id: string; limit: number; windowMs: number };
		const entries = ((await storage.get<TimedEntry[]>(ROUTE_KEY)) ?? []).filter((entry) => now - entry.at < windowMs);
		await storage.setAlarm(now + windowMs + 1000);
		if (entries.length >= limit) {
			await storage.put({ [ROUTE_KEY]: entries });
			return json({ ok: false, count: entries.length, retryAfterSeconds: Math.ceil((windowMs - (now - entries[0].at)) / 1000) });
		}
		entries.push({ id, at: now });
		await storage.put({ [ROUTE_KEY]: entries });
		return json({ ok: true, count: entries.length });
	}
	if (url.pathname === '/thumbnail-route/cancel' && request.method === 'POST') {
		const { id } = (await request.json()) as { id: string };
		const entries = (await storage.get<TimedEntry[]>(ROUTE_KEY)) ?? [];
		await storage.put({ [ROUTE_KEY]: entries.filter((entry) => entry.id !== id) });
		return json({ ok: true });
	}
	if (url.pathname === '/thumbnail-route/count' && request.method === 'POST') {
		const { windowMs } = (await request.json()) as { windowMs: number };
		const entries = ((await storage.get<TimedEntry[]>(ROUTE_KEY)) ?? []).filter((entry) => now - entry.at < windowMs);
		return json({ count: entries.length, retryAfterSeconds: entries.length ? Math.ceil((windowMs - (now - entries[0].at)) / 1000) : 0 });
	}
	if (url.pathname === '/thumbnail-idem/claim' && request.method === 'POST') {
		// The first start with an attempt id stores its job id. A repeat gets that job id back.
		const { jobId } = (await request.json()) as { jobId: string };
		const stored = await storage.get<{ jobId: string; at: number }>(IDEMPOTENCY_KEY);
		if (stored && now - stored.at < deps.settings.idempotencyMs) return json({ jobId: stored.jobId, fresh: false });
		await storage.put({ [IDEMPOTENCY_KEY]: { jobId, at: now } });
		await storage.setAlarm(now + deps.settings.idempotencyMs + 1000);
		return json({ jobId, fresh: true });
	}
	if (url.pathname === '/thumbnail-idem/clear' && request.method === 'POST') {
		const { jobId } = (await request.json()) as { jobId: string };
		const stored = await storage.get<{ jobId: string; at: number }>(IDEMPOTENCY_KEY);
		if (stored?.jobId === jobId) await storage.deleteAll();
		return json({ ok: true });
	}
	if (url.pathname === '/thumbnail-capacity/enter' && request.method === 'POST') {
		const { jobId } = (await request.json()) as { jobId: string };
		return json(await enterThumbnailCapacity(storage, jobId, now, deps.settings));
	}
	if (url.pathname === '/thumbnail-capacity/acquire' && request.method === 'POST') {
		const { jobId } = (await request.json()) as { jobId: string };
		return json(await acquireThumbnailCapacity(storage, jobId, now, deps.settings));
	}
	if (url.pathname === '/thumbnail-capacity/leave' && request.method === 'POST') {
		const { jobId } = (await request.json()) as { jobId: string };
		await leaveThumbnailCapacity(storage, jobId, now, deps.settings);
		return json({ ok: true });
	}
	if (url.pathname === '/thumbnail-limit/take' && request.method === 'POST') {
		const { jobId } = (await request.json()) as { jobId: string };
		return json(await takeThumbnailRunSlot(storage, jobId, now, deps.settings));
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
		await storage.setAlarm(now);
		return json({ ok: true });
	}
	if (url.pathname === '/thumbnail-job/state' && request.method === 'GET') {
		const job = await storage.get<StoredJob>(STATE_KEY);
		// A result past its time reads as gone, also when its delete alarm is late.
		return job && !isExpired(job, now) ? json(job) : json({ error: 'Not found' }, 404);
	}
	if (url.pathname === '/thumbnail-job/file' && request.method === 'GET') {
		const job = await storage.get<StoredJob>(STATE_KEY);
		const name = url.searchParams.get('name') ?? '';
		// Only a file that this job made, stored and passed its check is read: the name never builds a key by itself.
		const file = job && job.status === 'done' && !isExpired(job, now) ? job.result?.files.find((entry) => entry.name === name) : undefined;
		if (!file || file.stored === false || !file.check.ok) return json({ error: 'Not found' }, 404);
		const bytes = await readJobFile(storage, name);
		if (!bytes || bytes.length > deps.settings.maxFileBytes) return json({ error: 'Not found' }, 404);
		return new Response(bytes.buffer as ArrayBuffer, { status: 200, headers: { 'Content-Type': 'image/webp' } });
	}
	return json({ error: 'Not found' }, 404);
}

function failureOf(error: unknown): { code: string; message: string } {
	if (error instanceof PublishedSiteScreenshotError) return { code: error.code, message: error.message };
	return { code: 'CAPTURE_FAILED', message: 'The page could not be captured.' };
}

/**
 * The alarm of a counter, the capacity table or an attempt record: the object
 * deletes its storage when it holds nothing that is still in its window, and
 * asks to be woken again when it does. Returns false for an object with no
 * such key.
 */
async function runThumbnailCounterAlarm(storage: ThumbnailJobStorage, deps: Pick<ThumbnailJobDeps, 'now' | 'settings'>): Promise<boolean> {
	const now = deps.now();
	const settings = deps.settings;
	const limit = await storage.get<LimitState>(LIMIT_KEY);
	if (limit) {
		const starts = limit.starts.filter((at) => now - at < settings.limitWindowMs);
		const active = limit.active && now - limit.active.at < settings.busySlotMs ? limit.active : null;
		if (starts.length === 0 && !active) await storage.deleteAll();
		else await storage.setAlarm(Math.max(...starts, active?.at ?? 0) + settings.limitWindowMs + 1000);
		return true;
	}
	const entries = await storage.get<TimedEntry[]>(ROUTE_KEY);
	if (entries) {
		// The window of a route count is given with each request; the longest one is the limit window.
		const recent = entries.filter((entry) => now - entry.at < settings.limitWindowMs);
		if (recent.length === 0) await storage.deleteAll();
		else await storage.setAlarm(Math.max(...recent.map((entry) => entry.at)) + settings.limitWindowMs + 1000);
		return true;
	}
	const attempt = await storage.get<{ jobId: string; at: number }>(IDEMPOTENCY_KEY);
	if (attempt) {
		if (now - attempt.at >= settings.idempotencyMs) await storage.deleteAll();
		else await storage.setAlarm(attempt.at + settings.idempotencyMs + 1000);
		return true;
	}
	if (await storage.get(CAPACITY_KEY)) {
		const state = await readCapacity(storage, now, settings);
		if (state.active.length === 0 && state.waiting.length === 0) await storage.deleteAll();
		else {
			await storage.put({ [CAPACITY_KEY]: state });
			await storage.setAlarm(now + settings.busySlotMs + settings.waitBudgetMs);
		}
		return true;
	}
	return false;
}

/**
 * The alarm of one object. Returns false when the object holds no thumbnail
 * data, so the caller runs its own alarm work. A thumbnail job has these
 * alarms: wait for a browser (when the capacity is full), run the capture,
 * delete the result.
 */
export async function runThumbnailObjectAlarm(storage: ThumbnailJobStorage, deps: Pick<ThumbnailJobDeps, 'now' | 'call' | 'capture' | 'settings'>): Promise<boolean> {
	const job = await storage.get<StoredJob>(STATE_KEY);
	if (!job || job.kind !== 'thumbnail-job') return runThumbnailCounterAlarm(storage, deps);

	if (job.status === 'done' || job.status === 'failed') {
		if (job.expiresAt !== null && deps.now() >= job.expiresAt) await storage.deleteAll();
		else if (job.expiresAt !== null) await storage.setAlarm(job.expiresAt);
		return true;
	}

	const finish = async (update: Partial<StoredJob>): Promise<void> => {
		// The slots go back before the job reads as ended: a caller that sees "done" or "failed" can start the next run at once.
		await Promise.all([
			...(job.limitHashes ?? [job.ownerHash]).map((hash) =>
				deps.call(limitObjectName(hash), '/thumbnail-limit/release', { method: 'POST', body: { jobId: job.jobId } }).catch(() => undefined)
			),
			deps.call(THUMBNAIL_CAPACITY_OBJECT, '/thumbnail-capacity/leave', { method: 'POST', body: { jobId: job.jobId } }).catch(() => undefined)
		]);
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

	// A queued run starts its browser only with a place in the shared capacity.
	let place: { ok: true } | { ok: false; lost: boolean };
	try {
		place = (await (await deps.call(THUMBNAIL_CAPACITY_OBJECT, '/thumbnail-capacity/acquire', { method: 'POST', body: { jobId: job.jobId } })).json()) as typeof place;
	} catch {
		place = { ok: false, lost: false };
	}
	if (!place.ok) {
		if (place.lost || deps.now() - job.createdAt > deps.settings.waitBudgetMs) {
			await finish({ status: 'failed', error: { code: 'CAPACITY_TIMEOUT', message: 'No browser was free in time. Try again in a moment.' } });
		} else {
			await storage.setAlarm(deps.now() + deps.settings.waitRetryMs);
		}
		return true;
	}

	job.status = 'running';
	job.startedAt = deps.now();
	await storage.put({ [STATE_KEY]: job });
	try {
		const captured = await deps.capture(normalizeThumbnailOptionsInput({ published_url: job.url }));
		const files: ThumbnailJobFile[] = [];
		let storedBytes = 0;
		for (const file of captured.files.slice(0, deps.settings.maxFilesPerRun)) {
			const entry: ThumbnailJobFile = { name: file.file_name, option: file.option, kind: file.kind, check: file.check, warnings: file.warnings, stored: false };
			// The byte limits are checked on the bytes themselves, before anything is written. The picker shows only stored files.
			const estimate = Math.floor((file.data.length * 3) / 4);
			if (file.check.ok && estimate <= deps.settings.maxFileBytes + 2) {
				const bytes = Uint8Array.from(atob(file.data), (char) => char.charCodeAt(0));
				if (bytes.length <= deps.settings.maxFileBytes && storedBytes + bytes.length <= deps.settings.maxFileBytes * deps.settings.maxFilesPerRun) {
					await writeJobFile(storage, file.file_name, bytes, deps.settings.fileChunkBytes);
					storedBytes += bytes.length;
					entry.stored = true;
				}
			}
			files.push(entry);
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
	/** The dashboard: the signed-in account email. The form: `site:<host>` of the captured site, and nothing else. Stored only as a keyed hash. */
	ownerKey: string;
	/** The published address that the caller read from its own record and checked for ownership. */
	publishedUrl: string;
	/** The id of one press of the start button. The same id from the same owner gives the same run, with no new count. */
	attemptId?: string;
}

const ATTEMPT_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function startThumbnailJob(env: unknown, input: ThumbnailJobStartInput, deps: Pick<ThumbnailJobDeps, 'now' | 'call' | 'newJobId' | 'settings' | 'hashKey'>): Promise<ThumbnailJobStartResult> {
	if (!thumbnailJobsEnabled(env) || !deps.hashKey) return { ok: false, code: 'DISABLED', message: 'Thumbnail options are turned off.' };
	const hashKey = deps.hashKey;
	if (input.source !== 'form' && input.source !== 'dashboard') return { ok: false, code: 'UNAVAILABLE', message: 'Unknown caller.' };
	if (!input.ownerKey?.trim()) return { ok: false, code: 'UNAVAILABLE', message: 'The caller named no creator.' };
	let request: ThumbnailOptionsRequest;
	try {
		request = normalizeThumbnailOptionsInput({ published_url: input.publishedUrl });
	} catch {
		return { ok: false, code: 'ADDRESS_NOT_ALLOWED', message: 'The address is not a published https://<site>.webflow.io site.' };
	}
	// A form run has no signed-in account. Its only key is the site that is captured: it can change no account's count.
	const limitKeys = limitKeysOf(input.ownerKey, request.url);
	if (input.source === 'form' && limitKeys.length !== 1) return { ok: false, code: 'UNAVAILABLE', message: 'A form run counts for its site only.' };
	const ownerHash = await thumbnailOwnerHash(input.ownerKey, hashKey);
	let jobId = deps.newJobId();
	const post = (name: string, path: string, body: unknown) => deps.call(name, path, { method: 'POST', body });

	// A repeat of one press of the button gives the run of the first press: no new count, no new browser.
	const attemptName = input.attemptId && ATTEMPT_PATTERN.test(input.attemptId) ? idempotencyObjectName(await thumbnailOwnerHash(`${input.ownerKey}\n${input.attemptId}`, hashKey)) : null;
	const forgetAttempt = async (): Promise<void> => {
		if (attemptName) await post(attemptName, '/thumbnail-idem/clear', { jobId }).catch(() => undefined);
	};
	if (attemptName) {
		try {
			const claim = (await (await post(attemptName, '/thumbnail-idem/claim', { jobId })).json()) as { jobId: string; fresh: boolean };
			if (!claim.fresh) {
				const earlier = await readOwnedJob({ jobId: claim.jobId, ownerKey: input.ownerKey }, deps);
				if (earlier) return { ok: true, job: thumbnailJobView(earlier, deps.now(), deps.settings), replayed: true };
				// The earlier run is gone (deleted, or it never started). This press starts a new one under the same record.
				jobId = claim.jobId === jobId ? jobId : deps.newJobId();
			}
		} catch {
			return { ok: false, code: 'UNAVAILABLE', message: 'The run could not start.' };
		}
	}

	// One slot in each counter (account and site), always in the same order. A refusal, or an error, gives back the slots already taken.
	const limitHashes = (await Promise.all(limitKeys.map((key) => thumbnailOwnerHash(key, hashKey)))).sort();
	const taken: string[] = [];
	let inCapacity = false;
	const giveBack = async (): Promise<void> => {
		for (const hash of taken) await post(limitObjectName(hash), '/thumbnail-limit/cancel', { jobId }).catch(() => undefined);
		if (inCapacity) await post(THUMBNAIL_CAPACITY_OBJECT, '/thumbnail-capacity/leave', { jobId }).catch(() => undefined);
		await forgetAttempt();
	};
	try {
		for (const hash of limitHashes) {
			const slot = (await (await post(limitObjectName(hash), '/thumbnail-limit/take', { jobId })).json()) as Awaited<ReturnType<typeof takeThumbnailRunSlot>>;
			if (!slot.ok) {
				await giveBack();
				return slot.reason === 'busy'
					? { ok: false, code: 'RUN_IN_PROGRESS', message: 'A run of this creator is in progress.', retryAfterSeconds: slot.retryAfterSeconds }
					: { ok: false, code: 'LIMIT_REACHED', message: 'The creator reached the limit of runs.', retryAfterSeconds: slot.retryAfterSeconds };
			}
			taken.push(hash);
		}
		// A place in the shared browser capacity: now, or in the line. No place: the run is not admitted and does not count.
		const place = (await (await post(THUMBNAIL_CAPACITY_OBJECT, '/thumbnail-capacity/enter', { jobId })).json()) as Awaited<ReturnType<typeof enterThumbnailCapacity>>;
		if (!place.ok) {
			await giveBack();
			return { ok: false, code: 'UNAVAILABLE', message: 'All browsers are in use. Try again in a moment.', retryAfterSeconds: place.retryAfterSeconds };
		}
		inCapacity = true;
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
		const started = await post(jobObjectName(jobId), '/thumbnail-job/start', job);
		if (!started.ok) {
			await giveBack();
			return { ok: false, code: 'UNAVAILABLE', message: 'The run could not start.' };
		}
		return { ok: true, job: thumbnailJobView(job, deps.now(), deps.settings) };
	} catch {
		await giveBack();
		return { ok: false, code: 'UNAVAILABLE', message: 'The run could not start.' };
	}
}

const JOB_ID_PATTERN = /^[0-9a-f-]{36}$/;

async function readOwnedJob(input: { jobId: string; ownerKey: string }, deps: Pick<ThumbnailJobDeps, 'call' | 'hashKey' | 'now'>): Promise<StoredJob | null> {
	if (!deps.hashKey || !JOB_ID_PATTERN.test(input.jobId ?? '') || !input.ownerKey?.trim()) return null;
	const response = await deps.call(jobObjectName(input.jobId), '/thumbnail-job/state');
	if (!response.ok) return null;
	const job = (await response.json()) as StoredJob;
	if (isExpired(job, deps.now())) return null;
	// A job is readable only by the creator who started it. Another creator gets "not found", not "forbidden".
	return job.ownerHash === (await thumbnailOwnerHash(input.ownerKey, deps.hashKey)) ? job : null;
}

/** The state of a job, or null when it does not exist, is deleted, is past its time, or belongs to another creator. */
export async function readThumbnailJob(input: { jobId: string; ownerKey: string }, deps: Pick<ThumbnailJobDeps, 'now' | 'call' | 'settings' | 'hashKey'>): Promise<ThumbnailJobView | null> {
	const job = await readOwnedJob(input, deps);
	return job ? thumbnailJobView(job, deps.now(), deps.settings) : null;
}

/** The bytes of one stored file of a finished job, under the same ownership and time rule. */
export async function readThumbnailJobFile(input: { jobId: string; ownerKey: string; name: string }, deps: Pick<ThumbnailJobDeps, 'call' | 'hashKey' | 'now' | 'settings'>): Promise<ArrayBuffer | null> {
	const job = await readOwnedJob(input, deps);
	if (!job) return null;
	const response = await deps.call(jobObjectName(input.jobId), `/thumbnail-job/file?name=${encodeURIComponent(input.name)}`);
	if (!response.ok) return null;
	const bytes = await response.arrayBuffer();
	return bytes.byteLength <= deps.settings.maxFileBytes ? bytes : null;
}
