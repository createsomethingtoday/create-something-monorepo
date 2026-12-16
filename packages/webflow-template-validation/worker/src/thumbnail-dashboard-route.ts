/**
 * The route for the Asset Dashboard on Webflow Cloud: POST /thumbnail-jobs/dashboard.
 *
 * Why it exists. The dashboard on Cloudflare Pages uses the service binding
 * (entrypoint ThumbnailJobsApi). The dashboard on Webflow Cloud runs on another
 * account, and Webflow Cloud keeps no service binding, so it cannot. This route
 * gives that dashboard the same three calls (start, status, file) over HTTPS,
 * behind a shared secret. The binding stays as it is.
 *
 * What the caller is trusted for. As with the binding: the dashboard's server
 * has checked the sign-in and that the account owns the listing, and it read
 * the published address from its own record. This route cannot check those. It
 * checks that the request comes from a holder of the secret and that no part
 * of it was changed or kept for later. The job service checks the address
 * again and counts the runs for the account and for the site.
 *
 * What a request must carry.
 * - Header `X-Thumbnail-Route-Key`: the route key. It is not the secret; it is
 *   made from the secret (HMAC, label "auth"). A wrong or missing key gets the
 *   answer of a path that does not exist: this handler returns null.
 * - A JSON object of at most 4 KiB, read with that limit while it streams.
 * - `ownerKey`: the email of the signed-in account. A value that starts with
 *   `site:` is refused: that form of key belongs to the submission form.
 * - `tag`: a signature made with a second key from the same secret (label
 *   "sign") over one envelope: the method, the path, the action, a digest of
 *   the owner key, the address of a start, the run and the file that a read
 *   names, the attempt id, and a life of at most 60 seconds. So a tag for a
 *   read cannot start a run, a tag for one account cannot read the run of
 *   another, and an old tag does nothing.
 *
 * Counts. A start takes one place of the route's allowance (120 in an hour for
 * all accounts) only when the run is admitted; a start that is refused, or
 * that repeats an earlier one, gives the place back. A repeat of an admitted
 * start is answered before the allowance is asked, so it is answered also when
 * the allowance is full.
 *
 * Off unless THUMBNAIL_DASHBOARD_ROUTE is "on" and THUMBNAIL_DASHBOARD_ROUTE_KEY
 * holds at least 32 bytes.
 *
 * Logs: one line for a request with a key, with "right" or "wrong", and one
 * line for a bad proof. No key, tag, account or address is logged.
 */

import { constantTimeEqual } from './thumbnail-form-route';
import type { ThumbnailJobStartResult, ThumbnailJobView, ThumbnailObjectCall } from './thumbnail-jobs-engine';

export const THUMBNAIL_DASHBOARD_ROUTE_PATH = '/thumbnail-jobs/dashboard';
export const THUMBNAIL_DASHBOARD_ROUTE_KEY_HEADER = 'X-Thumbnail-Route-Key';

/** Every number that is a decision, in one place. */
export const THUMBNAIL_DASHBOARD_ROUTE_SETTINGS = {
	/** Admitted starts through the route in one window, for all accounts together. */
	startsPerWindow: 120,
	windowMs: 60 * 60 * 1000,
	/** The longest life of one tag, and the clock difference that is accepted. */
	tagTtlMs: 60 * 1000,
	tagSkewMs: 60 * 1000,
	minSecretBytes: 32,
	maxBodyBytes: 4 * 1024,
	maxOwnerKeyLength: 320,
	maxAddressLength: 2048
} as const;

/** Every field that a request may carry. Any other field is refused. */
export const THUMBNAIL_DASHBOARD_ROUTE_FIELDS: ReadonlySet<string> = new Set(['action', 'ownerKey', 'publishedUrl', 'attempt', 'jobId', 'name', 'issuedAt', 'expiresAt', 'tag']);

const ROUTE_LIMIT_OBJECT = 'thumbnail-dashboard-route-limit';
const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
const json = (value: unknown, status = 200): Response => new Response(JSON.stringify(value), { status, headers: JSON_HEADERS });
const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer): string => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

async function hmacHex(key: string, message: string): Promise<string> {
	const cryptoKey = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	return hex(await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message)));
}

async function sha256Hex(text: string): Promise<string> {
	return hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

/** The two keys that come from the one secret. The dashboard makes the same two. */
export async function thumbnailDashboardRouteKeys(secret: string): Promise<{ authKey: string; signKey: string }> {
	return {
		authKey: await hmacHex(secret, 'thumbnail-dashboard-route:auth:v1'),
		signKey: await hmacHex(secret, 'thumbnail-dashboard-route:sign:v1')
	};
}

export interface ThumbnailDashboardRouteEnvelope {
	action: 'start' | 'status' | 'file';
	ownerKey: string;
	publishedUrl: string;
	jobId: string;
	name: string;
	attempt: string;
	issuedAt: number;
	expiresAt: number;
}

/** The exact text that the tag signs. Both sides build it from the request itself. */
export async function thumbnailDashboardRouteEnvelopeText(envelope: ThumbnailDashboardRouteEnvelope): Promise<string> {
	return JSON.stringify([
		'thumbnail-dashboard-route:v1',
		'POST',
		THUMBNAIL_DASHBOARD_ROUTE_PATH,
		envelope.action,
		await sha256Hex(envelope.ownerKey),
		envelope.publishedUrl,
		envelope.jobId,
		envelope.name,
		envelope.attempt,
		envelope.issuedAt,
		envelope.expiresAt
	]);
}

export async function thumbnailDashboardRouteTag(signKey: string, envelope: ThumbnailDashboardRouteEnvelope): Promise<string> {
	return hmacHex(signKey, await thumbnailDashboardRouteEnvelopeText(envelope));
}

/** The secret when the route is on, else null. */
export function thumbnailDashboardRouteSecret(env: unknown): string | null {
	const settings = (env || {}) as { THUMBNAIL_DASHBOARD_ROUTE?: unknown; THUMBNAIL_DASHBOARD_ROUTE_KEY?: unknown };
	if (settings.THUMBNAIL_DASHBOARD_ROUTE !== 'on' || typeof settings.THUMBNAIL_DASHBOARD_ROUTE_KEY !== 'string') return null;
	const secret = settings.THUMBNAIL_DASHBOARD_ROUTE_KEY.trim();
	return encoder.encode(secret).byteLength >= THUMBNAIL_DASHBOARD_ROUTE_SETTINGS.minSecretBytes ? secret : null;
}

export interface ThumbnailDashboardRouteDeps {
	now: () => number;
	call: ThumbnailObjectCall;
	log: (line: string) => void;
	start(input: { source: 'dashboard'; ownerKey: string; publishedUrl: string; attemptId?: string }): Promise<ThumbnailJobStartResult>;
	/** The run of an earlier start with this attempt id, if there is one. It changes nothing and takes no count. */
	replay(input: { ownerKey: string; attemptId: string }): Promise<ThumbnailJobView | null>;
	status(input: { jobId: string; ownerKey: string }): Promise<ThumbnailJobView | null>;
	file(input: { jobId: string; ownerKey: string; name: string }): Promise<ArrayBuffer | null>;
}

/** True for a request that the route may answer: the path, the method, and the route on. No body is read. */
export function isThumbnailDashboardRouteRequest(request: Request, env: unknown): boolean {
	return new URL(request.url).pathname === THUMBNAIL_DASHBOARD_ROUTE_PATH && request.method === 'POST' && thumbnailDashboardRouteSecret(env) !== null;
}

/** The body as text, read with a byte limit while it streams. Null when it is larger. */
async function readBodyWithLimit(request: Request, maxBytes: number): Promise<string | null> {
	if (Number(request.headers.get('Content-Length') ?? '0') > maxBytes) return null;
	const reader = request.body?.getReader();
	if (!reader) return '';
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > maxBytes) {
			await reader.cancel().catch(() => undefined);
			return null;
		}
		chunks.push(value);
	}
	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return new TextDecoder().decode(bytes);
}

const ATTEMPT_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const JOB_ID_PATTERN = /^[0-9a-f-]{36}$/;
const FILE_NAME_PATTERN = /^[a-z0-9-]+\.webp$/;

/**
 * Handles the dashboard route. Returns null when the request is not for this
 * route, when the route is off, and when the key is wrong or missing: the
 * Worker then answers as it does for any path it does not know.
 */
export async function handleThumbnailDashboardRoute(request: Request, env: unknown, deps: ThumbnailDashboardRouteDeps): Promise<Response | null> {
	if (!isThumbnailDashboardRouteRequest(request, env)) return null;
	const secret = thumbnailDashboardRouteSecret(env) as string;
	const presented = request.headers.get(THUMBNAIL_DASHBOARD_ROUTE_KEY_HEADER);
	const keys = await thumbnailDashboardRouteKeys(secret);
	// The compare always runs, also with no header, so "missing" and "wrong" take the same path. No body is read before it.
	const keyIsRight = await constantTimeEqual(presented ?? '', keys.authKey);
	deps.log(`thumbnail dashboard route: key ${keyIsRight ? 'right' : 'wrong'}`);
	if (!keyIsRight) return null;

	const settings = THUMBNAIL_DASHBOARD_ROUTE_SETTINGS;
	const bad = (message: string, status = 400): Response => json({ ok: false, code: 'BAD_REQUEST', message }, status);

	// The media type, then the body with its byte limit, then the shape. Nothing is parsed before these pass.
	if (!/^application\/json\b/i.test(request.headers.get('Content-Type') ?? '')) return bad('The request must be JSON.', 415);
	const text = await readBodyWithLimit(request, settings.maxBodyBytes);
	if (text === null) return bad('The request is too large.', 413);
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return bad('The request is not JSON.');
	}
	if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return bad('The request is not a JSON object.');
	const body = parsed as Record<string, unknown>;
	const action = body.action;
	if (action !== 'start' && action !== 'status' && action !== 'file') return bad('Unknown action.');
	if (Object.keys(body).some((field) => !THUMBNAIL_DASHBOARD_ROUTE_FIELDS.has(field))) return bad('The request has a field that this route does not take.');
	const textFields = ['ownerKey', 'publishedUrl', 'attempt', 'jobId', 'name', 'tag'] as const;
	if (textFields.some((field) => field in body && typeof body[field] !== 'string') || (['issuedAt', 'expiresAt'] as const).some((field) => field in body && !Number.isInteger(body[field]))) {
		return bad('A field of the request has a wrong type.');
	}

	const refusedProof = (): Response => {
		deps.log('thumbnail dashboard route: bad proof');
		return json({ ok: false, code: 'FORBIDDEN', message: 'The request is not valid.' }, 403);
	};

	// The envelope: every field that the action uses is under the tag.
	const text_ = (field: string): string => (typeof body[field] === 'string' ? (body[field] as string) : '');
	const ownerKey = text_('ownerKey');
	const publishedUrl = text_('publishedUrl');
	const jobId = text_('jobId');
	const name = text_('name');
	const attempt = text_('attempt');
	const issuedAt = body.issuedAt;
	const expiresAt = body.expiresAt;
	if (!Number.isInteger(issuedAt) || !Number.isInteger(expiresAt)) return refusedProof();
	const envelope: ThumbnailDashboardRouteEnvelope = { action, ownerKey, publishedUrl, jobId, name, attempt, issuedAt: issuedAt as number, expiresAt: expiresAt as number };
	const tagIsRight = await constantTimeEqual(text_('tag'), await thumbnailDashboardRouteTag(keys.signKey, envelope));
	if (!tagIsRight) return refusedProof();
	const now = deps.now();
	if (envelope.expiresAt <= now || envelope.issuedAt > now + settings.tagSkewMs || envelope.expiresAt <= envelope.issuedAt || envelope.expiresAt - envelope.issuedAt > settings.tagTtlMs) return refusedProof();

	// The owner key is an account. The `site:` form belongs to the submission form's route.
	if (!ownerKey || ownerKey.length > settings.maxOwnerKeyLength || !ownerKey.includes('@') || /^site:/i.test(ownerKey.trim())) return refusedProof();
	// Each action has its own fields. A read carries no address and no attempt; a start carries no run and no file.
	if (action === 'start') {
		if (!publishedUrl || publishedUrl.length > settings.maxAddressLength || jobId !== '' || name !== '') return refusedProof();
		if (attempt !== '' && !ATTEMPT_PATTERN.test(attempt)) return refusedProof();
	} else {
		if (publishedUrl !== '' || attempt !== '' || !JOB_ID_PATTERN.test(jobId)) return refusedProof();
		if (action === 'file' ? !FILE_NAME_PATTERN.test(name) : name !== '') return refusedProof();
	}

	if (action === 'status') {
		const job = await deps.status({ jobId, ownerKey });
		return job ? json({ ok: true, job }) : json({ ok: false, code: 'EXPIRED', message: 'These options are no longer stored.' }, 404);
	}
	if (action === 'file') {
		const bytes = await deps.file({ jobId, ownerKey, name });
		if (!bytes) return json({ ok: false, code: 'EXPIRED', message: 'These options are no longer stored.' }, 404);
		return new Response(bytes, { status: 200, headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
	}

	// A repeat of an earlier start (the answer was lost, the page asks again) gets its run before the
	// allowance is asked: a full allowance must not stop a creator from reading a run that exists.
	if (attempt) {
		const earlier = await deps.replay({ ownerKey, attemptId: attempt }).catch(() => null);
		if (earlier) return json({ ok: true, job: earlier }, 202);
	}

	// A start. One place of the route's allowance is held while the run is admitted, and given back when it is not.
	const reservation = crypto.randomUUID();
	const allowance = (await (await deps.call(ROUTE_LIMIT_OBJECT, '/thumbnail-route/take', { method: 'POST', body: { id: reservation, limit: settings.startsPerWindow, windowMs: settings.windowMs } })).json()) as { ok: boolean; retryAfterSeconds?: number };
	if (!allowance.ok) return json({ ok: false, code: 'UNAVAILABLE', message: 'The route reached its limit of starts.', retryAfterSeconds: allowance.retryAfterSeconds }, 429);
	const giveBack = () => deps.call(ROUTE_LIMIT_OBJECT, '/thumbnail-route/cancel', { method: 'POST', body: { id: reservation } }).catch(() => undefined);
	let started: ThumbnailJobStartResult;
	try {
		started = await deps.start({ source: 'dashboard', ownerKey, publishedUrl, ...(attempt ? { attemptId: attempt } : {}) });
	} catch {
		await giveBack();
		return json({ ok: false, code: 'UNAVAILABLE', message: 'The run could not start.' }, 503);
	}
	if (started.ok) {
		// A repeat of an earlier start is the same run: it holds no second place.
		if (started.replayed) await giveBack();
		return json({ ok: true, job: started.job }, 202);
	}
	await giveBack();
	const status = started.code === 'LIMIT_REACHED' || started.code === 'RUN_IN_PROGRESS' || started.code === 'UNAVAILABLE' ? 429 : started.code === 'DISABLED' ? 404 : 400;
	return json(started, status);
}
