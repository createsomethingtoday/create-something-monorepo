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
	/**
	 * A creator has one run at a time. The lease of a site or an account is held by one job. From the
	 * moment the job gets its browser it lasts this long; a job that did not report back frees it then.
	 * While the job waits for a browser the lease lasts for the whole wait (waitLeaseMs below).
	 */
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
	/** The lease of a site or an account while its job waits: the whole wait, two more tries and a margin. */
	waitLeaseMs: (90 + 2 * 3 + 9) * 1000,
	/**
	 * How long a place in the browser capacity stays taken by a run that did not report back: the run
	 * (110 s), the bound of the cleanup (15 s), the time after which the browser service ends a
	 * session that gets no command (60 s, set at the launch), and a margin (15 s).
	 */
	capacityLeaseMs: (110 + 15 + 60 + 15) * 1000,
	/** The cleanup after a run (close the browser, read the list of sessions) has this much time. */
	cleanupBoundMs: 15 * 1000,
	/**
	 * A browser session whose end was not confirmed keeps its place in the capacity for this long
	 * from the moment the cleanup gave up: the idle time of the browser service (60 s) and a margin.
	 */
	uncertainSessionHoldMs: 75 * 1000,
	/** One file, and all files of one run, in storage. A file over the limit is not stored and not served. */
	maxFileBytes: THUMBNAIL_MAX_BYTES,
	maxFilesPerRun: 8,
	/** The same start (one attempt id) gives the same run for this long. */
	idempotencyMs: 10 * 60 * 1000,
	/** A start claim that stays "pending" this long was left by a start that did not end. The next repeat takes it over, under the same job id. */
	pendingClaimMs: 30 * 1000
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
	/**
	 * Runs the capture. The Worker uses Browser Rendering; a local run uses a local Chrome. The
	 * capture writes into `session` whether the end of its browser session was confirmed.
	 */
	capture: (request: ThumbnailOptionsRequest, session?: ThumbnailCaptureSession) => Promise<ThumbnailOptionsResult>;
	newJobId: () => string;
	settings: ThumbnailJobSettings;
	/** The key for the hashes of owner keys. Null turns the jobs off. */
	hashKey: string | null;
}

/**
 * What the capture knows about its browser session when it returns or throws. `confirmed`: the
 * session is closed and the service no longer lists it. `unconfirmed`: the close did not end in its
 * time, or the session could not be named or is still listed. An unconfirmed session keeps its place
 * in the capacity until the stated safe time.
 */
export interface ThumbnailCaptureSession {
	end: 'confirmed' | 'unconfirmed';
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
const TALLY_KEY = 'tj:tally';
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
	/** The lease of this key: the job that holds it, the time of its start, and the time until it holds. A record with no `until` is from older code. */
	active: { jobId: string; at: number; until?: number } | null;
}

const leaseHolds = (active: LimitState['active'], now: number, settings: ThumbnailJobSettings): boolean => active !== null && now < (active.until ?? active.at + settings.busySlotMs);

/** Counts and decides in one storage step of one object, so two starts at the same moment cannot both pass. */
export async function takeThumbnailRunSlot(
	storage: ThumbnailJobStorage,
	jobId: string,
	now: number,
	settings: ThumbnailJobSettings = THUMBNAIL_JOB_SETTINGS
): Promise<{ ok: true; remaining: number } | { ok: false; reason: 'limit' | 'busy'; retryAfterSeconds: number }> {
	const stored = (await storage.get<LimitState>(LIMIT_KEY)) ?? { starts: [], active: null };
	const starts = stored.starts.filter((at) => now - at < settings.limitWindowMs);
	const active = leaseHolds(stored.active, now, settings) ? stored.active : null;
	// The counter deletes itself when its window is empty (runThumbnailObjectAlarm).
	await storage.setAlarm(now + settings.limitWindowMs + 1000);
	if (active) {
		await storage.put({ [LIMIT_KEY]: { starts, active } });
		return { ok: false, reason: 'busy', retryAfterSeconds: Math.ceil(((active.until ?? active.at + settings.busySlotMs) - now) / 1000) };
	}
	if (starts.length >= settings.runsPerCreator) {
		await storage.put({ [LIMIT_KEY]: { starts, active: null } });
		return { ok: false, reason: 'limit', retryAfterSeconds: Math.ceil((settings.limitWindowMs - (now - starts[0])) / 1000) };
	}
	starts.push(now);
	// The lease covers the wait for a browser. The job renews it when it gets its browser (renewThumbnailRunSlot).
	await storage.put({ [LIMIT_KEY]: { starts, active: { jobId, at: now, until: now + settings.waitLeaseMs } } });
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

/**
 * The job got its browser: its lease now covers the run. Only the job that holds the lease can renew
 * it. A job that lost its lease (its time passed and another job took the key) gets `false` and
 * must not run.
 */
export async function renewThumbnailRunSlot(storage: ThumbnailJobStorage, jobId: string, now: number, settings: ThumbnailJobSettings = THUMBNAIL_JOB_SETTINGS): Promise<{ ok: boolean }> {
	const stored = await storage.get<LimitState>(LIMIT_KEY);
	if (stored?.active?.jobId !== jobId) return { ok: false };
	await storage.put({ [LIMIT_KEY]: { starts: stored.starts, active: { ...stored.active, until: now + settings.busySlotMs } } });
	return { ok: true };
}

/** Ends the lease. Only the job that holds it can: the call of another job changes nothing. */
export async function releaseThumbnailRunSlot(storage: ThumbnailJobStorage, jobId: string): Promise<void> {
	const stored = await storage.get<LimitState>(LIMIT_KEY);
	if (stored?.active?.jobId === jobId) await storage.put({ [LIMIT_KEY]: { starts: stored.starts, active: null } });
}

// ---------- the shared browser capacity ----------

interface CapacityEntry {
	jobId: string;
	at: number;
	/** Active entries: the place is taken until this time. A record with no `until` is from older code. */
	until?: number;
	/** True for a place that is kept for a browser session whose end was not confirmed. No job runs in it. */
	held?: boolean;
}
interface CapacityState {
	active: CapacityEntry[];
	waiting: CapacityEntry[];
}

async function readCapacity(storage: ThumbnailJobStorage, now: number, settings: ThumbnailJobSettings): Promise<CapacityState> {
	const stored = (await storage.get<CapacityState>(CAPACITY_KEY)) ?? { active: [], waiting: [] };
	return {
		// A run that never reported back gives its place up only after its browser session cannot be alive any more.
		active: stored.active.filter((entry) => now < (entry.until ?? entry.at + settings.capacityLeaseMs)),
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
	await storage.setAlarm(now + settings.capacityLeaseMs + settings.waitBudgetMs);
	if (state.active.length < settings.maxConcurrentRuns && state.waiting.length === 0) {
		state.active.push({ jobId, at: now, until: now + settings.capacityLeaseMs });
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
		active.until = now + settings.capacityLeaseMs;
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
		state.active.push({ jobId, at: now, until: now + settings.capacityLeaseMs });
		await storage.put({ [CAPACITY_KEY]: state });
		return { ok: true };
	}
	await storage.put({ [CAPACITY_KEY]: state });
	return { ok: false, lost: false };
}

/**
 * The run ended, but the end of its browser session was not confirmed. Its place stays taken, by no
 * job, until the stated safe time. So the count of live browsers stays under the limit also when a
 * browser outlives its run.
 */
export async function holdThumbnailCapacity(storage: ThumbnailJobStorage, jobId: string, now: number, settings: ThumbnailJobSettings = THUMBNAIL_JOB_SETTINGS): Promise<void> {
	const state = await readCapacity(storage, now, settings);
	const held: CapacityEntry = { jobId: `held:${jobId}`, at: now, until: now + settings.uncertainSessionHoldMs, held: true };
	await storage.put({
		[CAPACITY_KEY]: { active: [...state.active.filter((entry) => entry.jobId !== jobId && entry.jobId !== held.jobId), held], waiting: state.waiting.filter((entry) => entry.jobId !== jobId) }
	});
	await storage.setAlarm(now + settings.capacityLeaseMs + settings.waitBudgetMs);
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

/** A count in time buckets: at most `buckets` keys, each a number. The size does not grow with the requests. */
interface TallyState {
	counts: Record<string, number>;
	/** The bucket in which the threshold was reported, or null. */
	flagged: number | null;
}

/** The record of one attempt id. `pending`: its start has not made the job yet. `committed`: the job exists, and the job's own state is the state of this id. A record with no `state` is from older code. */
interface ClaimState {
	jobId: string;
	at: number;
	token?: string;
	state?: 'pending' | 'committed';
	pendingAt?: number;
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
	if (url.pathname === '/thumbnail-route/tally' && request.method === 'POST') {
		// A count in a fixed number of time buckets. It stops at `cap`: from then on nothing is written.
		// `crossed` is true one time in a window, for the request that brings the count to `threshold`.
		const { bucketMs, buckets, cap, threshold } = (await request.json()) as { bucketMs: number; buckets: number; cap: number; threshold: number };
		const index = Math.floor(now / bucketMs);
		const stored = (await storage.get<TallyState>(TALLY_KEY)) ?? { counts: {}, flagged: null };
		const counts: Record<string, number> = {};
		for (const [key, value] of Object.entries(stored.counts)) if (Number(key) > index - buckets) counts[key] = value;
		const before = Object.values(counts).reduce((sum, value) => sum + value, 0);
		if (before >= cap) return json({ count: cap, crossed: false, saturated: true });
		counts[String(index)] = (counts[String(index)] ?? 0) + 1;
		const flaggedInWindow = stored.flagged !== null && stored.flagged > index - buckets;
		const crossed = before + 1 >= threshold && !flaggedInWindow;
		await storage.put({ [TALLY_KEY]: { counts, flagged: crossed ? index : flaggedInWindow ? stored.flagged : null } });
		await storage.setAlarm(now + bucketMs * buckets + 1000);
		return json({ count: before + 1, crossed, saturated: false });
	}
	if (url.pathname === '/thumbnail-idem/claim' && request.method === 'POST') {
		// One record for one attempt id. The first start writes it as "pending" with its job id and its own token.
		// A repeat reads it: the job id never changes. A pending record whose start did not end is taken over, under the same job id.
		const { jobId, token } = (await request.json()) as { jobId: string; token: string };
		const stored = await storage.get<ClaimState>(IDEMPOTENCY_KEY);
		if (stored && now - stored.at < deps.settings.idempotencyMs) {
			if (stored.state === 'pending' && now - (stored.pendingAt ?? stored.at) >= deps.settings.pendingClaimMs) {
				await storage.put({ [IDEMPOTENCY_KEY]: { ...stored, token, pendingAt: now } });
				return json({ jobId: stored.jobId, fresh: true, takenOver: true, at: stored.at });
			}
			return json({ jobId: stored.jobId, fresh: false, state: stored.state ?? 'committed', at: stored.at });
		}
		await storage.put({ [IDEMPOTENCY_KEY]: { jobId, token, state: 'pending', at: now, pendingAt: now } });
		await storage.setAlarm(now + deps.settings.idempotencyMs + 1000);
		return json({ jobId, fresh: true, takenOver: false, at: now });
	}
	if (url.pathname === '/thumbnail-idem/commit' && request.method === 'POST') {
		// The job exists now. Only the holder of the pending record can say so.
		const { token } = (await request.json()) as { token: string };
		const stored = await storage.get<ClaimState>(IDEMPOTENCY_KEY);
		if (stored?.state === 'pending' && stored.token === token) await storage.put({ [IDEMPOTENCY_KEY]: { ...stored, state: 'committed' } });
		return json({ ok: true });
	}
	if (url.pathname === '/thumbnail-idem/clear' && request.method === 'POST') {
		// The start was refused, so the same press can start later. Only the holder of the pending record can clear it.
		const { token } = (await request.json()) as { token: string };
		const stored = await storage.get<ClaimState>(IDEMPOTENCY_KEY);
		if (stored?.state === 'pending' && stored.token === token) await storage.deleteAll();
		return json({ ok: true });
	}
	if (url.pathname === '/thumbnail-idem/state' && request.method === 'GET') {
		const stored = await storage.get<ClaimState>(IDEMPOTENCY_KEY);
		return stored && now - stored.at < deps.settings.idempotencyMs ? json({ jobId: stored.jobId, state: stored.state ?? 'committed', at: stored.at }) : json({ error: 'Not found' }, 404);
	}
	if (url.pathname === '/thumbnail-capacity/hold' && request.method === 'POST') {
		const { jobId } = (await request.json()) as { jobId: string };
		await holdThumbnailCapacity(storage, jobId, now, deps.settings);
		return json({ ok: true });
	}
	if (url.pathname === '/thumbnail-limit/renew' && request.method === 'POST') {
		const { jobId } = (await request.json()) as { jobId: string };
		return json(await renewThumbnailRunSlot(storage, jobId, now, deps.settings));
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
		const active = leaseHolds(limit.active, now, settings) ? limit.active : null;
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
	const tally = await storage.get<TallyState>(TALLY_KEY);
	if (tally) {
		// The window of a tally is given with each request; the longest one is the limit window.
		await storage.deleteAll();
		return true;
	}
	const attempt = await storage.get<ClaimState>(IDEMPOTENCY_KEY);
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
			await storage.setAlarm(now + settings.capacityLeaseMs + settings.waitBudgetMs);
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

	const finish = async (update: Partial<StoredJob>, sessionEnd: ThumbnailCaptureSession['end'] = 'confirmed'): Promise<void> => {
		// The slots go back before the job reads as ended: a caller that sees "done" or "failed" can start the next run at once.
		// The place in the browser capacity goes back only when the browser session is known to be closed. If not, it is
		// kept, by no job, until the stated safe time.
		await Promise.all([
			...(job.limitHashes ?? [job.ownerHash]).map((hash) =>
				deps.call(limitObjectName(hash), '/thumbnail-limit/release', { method: 'POST', body: { jobId: job.jobId } }).catch(() => undefined)
			),
			deps.call(THUMBNAIL_CAPACITY_OBJECT, sessionEnd === 'confirmed' ? '/thumbnail-capacity/leave' : '/thumbnail-capacity/hold', { method: 'POST', body: { jobId: job.jobId } }).catch(() => undefined)
		]);
		const finishedAt = deps.now();
		const expiresAt = finishedAt + deps.settings.resultTtlMs;
		await storage.put({ [STATE_KEY]: { ...job, ...update, finishedAt, expiresAt } });
		await storage.setAlarm(expiresAt);
	};

	if (job.status === 'running') {
		// The alarm ran again after it was cut off. The run is not repeated: a creator starts a new one.
		// Nobody closed the browser of that run, so its place is kept until the service has ended the idle session.
		await finish({ status: 'failed', error: { code: 'RUN_INTERRUPTED', message: 'The run stopped before it finished.' } }, 'unconfirmed');
		return true;
	}

	// A queued run starts its browser only with a place in the shared capacity, and only inside its waiting time:
	// the leases of its site and account were made for that time.
	const waitedTooLong = deps.now() - job.createdAt > deps.settings.waitBudgetMs + deps.settings.waitRetryMs;
	let place: { ok: true } | { ok: false; lost: boolean };
	if (waitedTooLong) {
		await finish({ status: 'failed', error: { code: 'CAPACITY_TIMEOUT', message: 'No browser was free in time. Try again in a moment.' } });
		return true;
	}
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

	// The job has its browser place. Its leases (site, account) now cover the run. A lease that this job no longer
	// holds stops the run here, before a browser starts: another run of that site or account may be in progress.
	const renewed = await Promise.all(
		(job.limitHashes ?? [job.ownerHash]).map((hash) =>
			deps
				.call(limitObjectName(hash), '/thumbnail-limit/renew', { method: 'POST', body: { jobId: job.jobId } })
				.then((response) => response.json() as Promise<{ ok: boolean }>)
				.catch(() => ({ ok: false }))
		)
	);
	if (renewed.some((lease) => !lease.ok)) {
		await finish({ status: 'failed', error: { code: 'RUN_INTERRUPTED', message: 'The run stopped before it started. Try again.' } });
		return true;
	}

	job.status = 'running';
	job.startedAt = deps.now();
	await storage.put({ [STATE_KEY]: job });
	// Until the capture says that its browser session ended, the end is not confirmed.
	const session: ThumbnailCaptureSession = { end: 'confirmed' };
	try {
		const captured = await deps.capture(normalizeThumbnailOptionsInput({ published_url: job.url }), session);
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
		}, session.end);
	} catch (error) {
		await finish({ status: 'failed', error: failureOf(error), result: null }, session.end);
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
	// One attempt id has one record with one job id. Only the start that holds the pending record makes the job or clears the record.
	const attemptName = await attemptObjectName(input.ownerKey, input.attemptId, hashKey);
	const token = crypto.randomUUID();
	const forgetAttempt = async (): Promise<void> => {
		if (attemptName) await post(attemptName, '/thumbnail-idem/clear', { token }).catch(() => undefined);
	};
	if (attemptName) {
		try {
			const claim = (await (await post(attemptName, '/thumbnail-idem/claim', { jobId, token })).json()) as { jobId: string; fresh: boolean; takenOver?: boolean; state?: 'pending' | 'committed'; at: number };
			const earlier = claim.fresh && !claim.takenOver ? null : await readOwnedJob({ jobId: claim.jobId, ownerKey: input.ownerKey }, deps);
			if (earlier) {
				// The job of this id exists (also when the start that made it did not say so).
				if (claim.fresh) await post(attemptName, '/thumbnail-idem/commit', { token }).catch(() => undefined);
				return { ok: true, job: thumbnailJobView(earlier, deps.now(), deps.settings), replayed: true };
			}
			if (!claim.fresh) {
				// Another start holds this id and has not made the job yet: the answer is "pending", under the one job id.
				if (claim.state === 'pending') return { ok: true, job: pendingJobView(claim.jobId, claim.at), replayed: true };
				// The job of this id is gone (its result time passed). The id is used up; a new press has a new id.
				return { ok: false, code: 'UNAVAILABLE', message: 'This start was used before. Press start again.' };
			}
			// This start holds the record. The job id is the one in the record.
			jobId = claim.jobId;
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
		if (attemptName) await post(attemptName, '/thumbnail-idem/commit', { token }).catch(() => undefined);
		return { ok: true, job: thumbnailJobView(job, deps.now(), deps.settings) };
	} catch {
		await giveBack();
		return { ok: false, code: 'UNAVAILABLE', message: 'The run could not start.' };
	}
}

const JOB_ID_PATTERN = /^[0-9a-f-]{36}$/;

/** The name of the record of one attempt id of one owner key, or null for no id or an id that is not one. */
async function attemptObjectName(ownerKey: string, attemptId: string | undefined, hashKey: string): Promise<string | null> {
	return attemptId && ATTEMPT_PATTERN.test(attemptId) ? idempotencyObjectName(await thumbnailOwnerHash(`${ownerKey}\n${attemptId}`, hashKey)) : null;
}

/** What a repeat gets while the first start has not made the job yet. */
function pendingJobView(jobId: string, at: number): ThumbnailJobView {
	return { jobId, status: 'queued', createdAt: at, finishedAt: null, expiresAt: null, error: null, result: null };
}

/**
 * The run of an earlier start with this attempt id, if there is one: the job, or "pending" while the
 * first start has not made it. It changes nothing and takes no count, so a caller can ask before
 * its own gates. Null: no earlier start (or its job is gone).
 */
export async function findThumbnailJobByAttempt(
	env: unknown,
	input: { ownerKey: string; attemptId: string },
	deps: Pick<ThumbnailJobDeps, 'now' | 'call' | 'settings' | 'hashKey'>
): Promise<ThumbnailJobView | null> {
	if (!thumbnailJobsEnabled(env) || !deps.hashKey || !input.ownerKey?.trim()) return null;
	const attemptName = await attemptObjectName(input.ownerKey, input.attemptId, deps.hashKey);
	if (!attemptName) return null;
	const response = await deps.call(attemptName, '/thumbnail-idem/state');
	if (!response.ok) return null;
	const claim = (await response.json()) as { jobId: string; state: 'pending' | 'committed'; at: number };
	const job = await readOwnedJob({ jobId: claim.jobId, ownerKey: input.ownerKey }, deps);
	if (job) return thumbnailJobView(job, deps.now(), deps.settings);
	return claim.state === 'pending' ? pendingJobView(claim.jobId, claim.at) : null;
}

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
