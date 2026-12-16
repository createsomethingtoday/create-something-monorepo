/**
 * The route for the submission form: POST /thumbnail-jobs/form.
 *
 * Why it exists. The form runs on Webflow Cloud, on another account, so it
 * cannot use the service binding that the dashboard uses. This route gives the
 * form the same three calls (start, status, file) over HTTPS, behind a shared
 * secret. The dashboard on Cloudflare Pages keeps the service binding. The
 * dashboard on Webflow Cloud has its own route: thumbnail-dashboard-route.ts.
 *
 * What a request must carry.
 * - Header `X-Thumbnail-Route-Key`: the route key. It is not the secret; it is
 *   made from the secret (HMAC, label "auth"). A wrong or missing key gets the
 *   answer of a path that does not exist: this handler returns null and the
 *   Worker goes on as if the route was not there.
 * - A JSON object of at most 16 KiB, read with that limit while it streams.
 * - `receipt`: the form's signed validation receipt, as the form made it. The
 *   site, the age and the Validator result are read here from the receipt.
 *   The request names no address that this code trusts: `url` must only be
 *   the site of the receipt.
 * - `tag`: the form's signature, made with a second key from the same secret
 *   (label "receipt"), over one envelope: the method, the path, the action, a
 *   digest of the receipt, the run and file that a read names, the attempt
 *   id of a start, and a life of at most 60 seconds. So
 *   a tag for a read cannot start a run, a tag for one run cannot read
 *   another, and an old tag does nothing. The form makes a tag only after it
 *   checked its own signature on the receipt.
 * - A start carries an attempt id. The same id gives the same run: a repeat,
 *   or a copy of the whole request, starts no second run and takes no count.
 *
 * What a request must not carry: anything else. A form run counts for the
 * site of the receipt only. The form has no sign-in, so it cannot say whose
 * run it is, and this route takes no account from it: a request with a field
 * that is not in the list above is refused, also with a right key and a right
 * tag. A later change of the form cannot bring an account count back without
 * a change here.
 *
 * What this code cannot check: the form's own signature on the receipt. That
 * needs the form's receipt secret, which stays in the form.
 *
 * Counts. A start takes one place of the route's allowance (60 in an hour for
 * all sites) only when the run is admitted; a start that is refused gives the
 * place back. Refused starts have their own count for each site: a site with
 * many refusals is answered at once, with no further work, and other sites
 * are not held back. Requests with a bad proof are counted too and logged.
 *
 * Off unless THUMBNAIL_FORM_ROUTE is "on" and THUMBNAIL_FORM_ROUTE_KEY holds at
 * least 32 bytes.
 *
 * Logs: one line for a request with a key, with "right" or "wrong". No key,
 * receipt, tag or address is logged.
 */

import type { ThumbnailJobStartResult, ThumbnailJobView, ThumbnailObjectCall } from './thumbnail-jobs-engine';

export const THUMBNAIL_FORM_ROUTE_PATH = '/thumbnail-jobs/form';
export const THUMBNAIL_FORM_ROUTE_KEY_HEADER = 'X-Thumbnail-Route-Key';

/** Every number that is a decision, in one place. */
export const THUMBNAIL_FORM_ROUTE_SETTINGS = {
	/** Admitted starts through the route in one window, for all sites together. A run holds a browser for at most 110 s. */
	startsPerWindow: 60,
	windowMs: 60 * 60 * 1000,
	/** Refused starts of one site in one window. After that the site is answered at once until the window moves on. */
	refusedPerSite: 20,
	/**
	 * Requests with a right key and a bad proof. They are counted in 12 buckets of 5 minutes. One log
	 * line is written when the count of the hour reaches badProofAlarm. The count stops at
	 * badProofCap: from then on a bad proof writes nothing.
	 */
	badProofAlarm: 50,
	badProofCap: 1000,
	badProofBucketMs: 5 * 60 * 1000,
	badProofBuckets: 12,
	/** The form's receipt lives 1 hour. A longer one is not the form's. */
	receiptTtlMs: 60 * 60 * 1000,
	maxFutureSkewMs: 5 * 60 * 1000,
	/** The longest life of one tag, and the clock difference that is accepted. */
	tagTtlMs: 60 * 1000,
	tagSkewMs: 60 * 1000,
	minSecretBytes: 32,
	maxBodyBytes: 16 * 1024
} as const;

/** Every field that a request may carry. Any other field is refused: the route takes no account, and no other key to count for, from the form. */
export const THUMBNAIL_FORM_ROUTE_FIELDS: ReadonlySet<string> = new Set(['action', 'url', 'receipt', 'tag', 'issuedAt', 'expiresAt', 'attempt', 'jobId', 'name']);

const RECEIPT_VERSION = 1;
const ROUTE_LIMIT_OBJECT = 'thumbnail-form-route-limit';
const BAD_PROOF_OBJECT = 'thumbnail-form-route-bad-proof';
const refusedObjectName = (siteHash: string): string => `thumbnail-form-route-refused:${siteHash}`;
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

/** The two keys that come from the one secret. The form makes the same two. */
export async function thumbnailFormRouteKeys(secret: string): Promise<{ authKey: string; receiptKey: string }> {
	return {
		authKey: await hmacHex(secret, 'thumbnail-form-route:auth:v1'),
		receiptKey: await hmacHex(secret, 'thumbnail-form-route:receipt:v1')
	};
}

export interface ThumbnailFormRouteEnvelope {
	action: 'start' | 'status' | 'file';
	receipt: string;
	jobId: string;
	name: string;
	attempt: string;
	issuedAt: number;
	expiresAt: number;
}

/** The exact text that the tag signs. Both sides build it from the request itself. */
export async function thumbnailFormRouteEnvelopeText(envelope: ThumbnailFormRouteEnvelope): Promise<string> {
	return JSON.stringify([
		'thumbnail-form-route:v3',
		'POST',
		THUMBNAIL_FORM_ROUTE_PATH,
		envelope.action,
		await sha256Hex(envelope.receipt),
		envelope.jobId,
		envelope.name,
		envelope.attempt,
		envelope.issuedAt,
		envelope.expiresAt
	]);
}

export async function thumbnailFormRouteTag(receiptKey: string, envelope: ThumbnailFormRouteEnvelope): Promise<string> {
	return hmacHex(receiptKey, await thumbnailFormRouteEnvelopeText(envelope));
}

/** Same time for a right and a wrong value of any length: both sides are hashed first, then every byte is compared. */
export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
	const [left, right] = await Promise.all([crypto.subtle.digest('SHA-256', encoder.encode(a)), crypto.subtle.digest('SHA-256', encoder.encode(b))]);
	const x = new Uint8Array(left);
	const y = new Uint8Array(right);
	let difference = 0;
	for (let index = 0; index < x.length; index += 1) difference |= x[index] ^ y[index];
	return difference === 0;
}

/** The secret when the route is on, else null. */
export function thumbnailFormRouteSecret(env: unknown): string | null {
	const settings = (env || {}) as { THUMBNAIL_FORM_ROUTE?: unknown; THUMBNAIL_FORM_ROUTE_KEY?: unknown };
	if (settings.THUMBNAIL_FORM_ROUTE !== 'on' || typeof settings.THUMBNAIL_FORM_ROUTE_KEY !== 'string') return null;
	const secret = settings.THUMBNAIL_FORM_ROUTE_KEY.trim();
	return encoder.encode(secret).byteLength >= THUMBNAIL_FORM_ROUTE_SETTINGS.minSecretBytes ? secret : null;
}

/** The site of a receipt that is in date and passed the Validator check, else null. */
export function siteOfReceipt(receipt: string, nowMs: number): string | null {
	const [encodedPayload, encodedSignature, extra] = receipt.split('.');
	if (!encodedPayload || !encodedSignature || extra !== undefined || !/^[A-Za-z0-9_-]+$/.test(encodedPayload)) return null;
	let claims: Record<string, unknown>;
	try {
		const padded = encodedPayload.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(encodedPayload.length / 4) * 4, '=');
		claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(padded), (char) => char.charCodeAt(0)))) as Record<string, unknown>;
	} catch {
		return null;
	}
	const { issuedAt, expiresAt, normalizedUrl } = claims as { issuedAt?: unknown; expiresAt?: unknown; normalizedUrl?: unknown };
	if (claims.version !== RECEIPT_VERSION || claims.validatorPassed !== true) return null;
	if (!Number.isInteger(issuedAt) || !Number.isInteger(expiresAt) || typeof normalizedUrl !== 'string') return null;
	const issued = issuedAt as number;
	const expires = expiresAt as number;
	if (issued > nowMs + THUMBNAIL_FORM_ROUTE_SETTINGS.maxFutureSkewMs || expires <= nowMs || expires <= issued) return null;
	if (expires - issued > THUMBNAIL_FORM_ROUTE_SETTINGS.receiptTtlMs) return null;
	let url: URL;
	try {
		url = new URL(normalizedUrl);
	} catch {
		return null;
	}
	const host = url.hostname.toLowerCase();
	if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
	if (!host.endsWith('.webflow.io') || host.split('.').length < 3) return null;
	return host;
}

export interface ThumbnailFormRouteDeps {
	now: () => number;
	call: ThumbnailObjectCall;
	log: (line: string) => void;
	/** The keyed hash of a site, for the name of its refusal count. */
	siteHash: (host: string) => Promise<string>;
	start(input: { source: 'form'; ownerKey: string; publishedUrl: string; attemptId: string }): Promise<ThumbnailJobStartResult>;
	/** The run of an earlier start with this attempt id (the job, or "pending"), or null. It takes no count. */
	replay(input: { ownerKey: string; attemptId: string }): Promise<ThumbnailJobView | null>;
	status(input: { jobId: string; ownerKey: string }): Promise<ThumbnailJobView | null>;
	file(input: { jobId: string; ownerKey: string; name: string }): Promise<ArrayBuffer | null>;
}

/** True for a request that the route may answer: the path, the method, and the route on. No body is read. */
export function isThumbnailFormRouteRequest(request: Request, env: unknown): boolean {
	return new URL(request.url).pathname === THUMBNAIL_FORM_ROUTE_PATH && request.method === 'POST' && thumbnailFormRouteSecret(env) !== null;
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
 * Handles the form route. Returns null when the request is not for this route,
 * when the route is off, and when the key is wrong or missing: the Worker then
 * answers as it does for any path it does not know.
 */
export async function handleThumbnailFormRoute(request: Request, env: unknown, deps: ThumbnailFormRouteDeps): Promise<Response | null> {
	if (!isThumbnailFormRouteRequest(request, env)) return null;
	const secret = thumbnailFormRouteSecret(env) as string;
	const presented = request.headers.get(THUMBNAIL_FORM_ROUTE_KEY_HEADER);
	const keys = await thumbnailFormRouteKeys(secret);
	// The compare always runs, also with no header, so "missing" and "wrong" take the same path. No body is read before it.
	const keyIsRight = await constantTimeEqual(presented ?? '', keys.authKey);
	deps.log(`thumbnail form route: key ${keyIsRight ? 'right' : 'wrong'}`);
	if (!keyIsRight) return null;

	const settings = THUMBNAIL_FORM_ROUTE_SETTINGS;
	const count = (name: string, limit: number, id: string) =>
		deps.call(name, '/thumbnail-route/take', { method: 'POST', body: { id, limit, windowMs: settings.windowMs } }).then((response) => response.json() as Promise<{ ok: boolean; count: number; retryAfterSeconds?: number }>);

	// The media type, then the body with its byte limit, then the shape. Nothing is parsed before these pass.
	if (!/^application\/json\b/i.test(request.headers.get('Content-Type') ?? '')) return json({ ok: false, code: 'BAD_REQUEST', message: 'The request must be JSON.' }, 415);
	const text = await readBodyWithLimit(request, settings.maxBodyBytes);
	if (text === null) return json({ ok: false, code: 'BAD_REQUEST', message: 'The request is too large.' }, 413);
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return json({ ok: false, code: 'BAD_REQUEST', message: 'The request is not JSON.' }, 400);
	}
	if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return json({ ok: false, code: 'BAD_REQUEST', message: 'The request is not a JSON object.' }, 400);
	const body = parsed as Record<string, unknown>;
	const action = body.action;
	if (action !== 'start' && action !== 'status' && action !== 'file') return json({ ok: false, code: 'BAD_REQUEST', message: 'Unknown action.' }, 400);

	// Only the fields of the route. A request that names accounts, or anything else, is refused before the proof is looked at.
	if (Object.keys(body).some((field) => !THUMBNAIL_FORM_ROUTE_FIELDS.has(field))) return json({ ok: false, code: 'BAD_REQUEST', message: 'The request has a field that this route does not take.' }, 400);

	// A field of the route with a wrong type is refused. It is not read as "not there".
	const textFields = ['url', 'receipt', 'tag', 'attempt', 'jobId', 'name'] as const;
	if (textFields.some((field) => field in body && typeof body[field] !== 'string') || (['issuedAt', 'expiresAt'] as const).some((field) => field in body && !Number.isInteger(body[field]))) {
		return json({ ok: false, code: 'BAD_REQUEST', message: 'A field of the request has a wrong type.' }, 400);
	}

	const refusedProof = async (): Promise<Response> => {
		// A bad proof with a right key has its own count, in a fixed number of time buckets. It takes nothing from the
		// start allowance, and after the cap it writes nothing.
		const counted = await deps
			.call(BAD_PROOF_OBJECT, '/thumbnail-route/tally', { method: 'POST', body: { bucketMs: settings.badProofBucketMs, buckets: settings.badProofBuckets, cap: settings.badProofCap, threshold: settings.badProofAlarm } })
			.then((response) => response.json() as Promise<{ count: number; crossed: boolean }>)
			.catch(() => null);
		if (counted?.crossed) deps.log(`thumbnail form route: ${settings.badProofAlarm} requests with a bad proof in one window`);
		return json({ ok: false, code: 'VALIDATION_STALE', message: 'The validation receipt is not valid for this site.' }, 409);
	};

	// The envelope: every field that the action uses is under the tag.
	const receipt = typeof body.receipt === 'string' ? body.receipt : '';
	const jobId = typeof body.jobId === 'string' ? body.jobId : '';
	const name = typeof body.name === 'string' ? body.name : '';
	const attempt = typeof body.attempt === 'string' ? body.attempt : '';
	const issuedAt = body.issuedAt;
	const expiresAt = body.expiresAt;
	if (!receipt || !Number.isInteger(issuedAt) || !Number.isInteger(expiresAt)) return refusedProof();
	const envelope: ThumbnailFormRouteEnvelope = { action, receipt, jobId, name, attempt, issuedAt: issuedAt as number, expiresAt: expiresAt as number };
	const tagIsRight = await constantTimeEqual(typeof body.tag === 'string' ? body.tag : '', await thumbnailFormRouteTag(keys.receiptKey, envelope));
	if (!tagIsRight) return refusedProof();
	const now = deps.now();
	if (envelope.expiresAt <= now || envelope.issuedAt > now + settings.tagSkewMs || envelope.expiresAt <= envelope.issuedAt || envelope.expiresAt - envelope.issuedAt > settings.tagTtlMs) return refusedProof();
	// Each action has its own fields. A read carries no attempt; a start carries no run and no file.
	if (action === 'start' ? !ATTEMPT_PATTERN.test(attempt) || jobId !== '' || name !== '' : attempt !== '' || !JOB_ID_PATTERN.test(jobId)) return refusedProof();
	if (action === 'file' ? !FILE_NAME_PATTERN.test(name) : name !== '') return refusedProof();

	const host = siteOfReceipt(receipt, now);
	if (!host) return refusedProof();
	// The request may name the site, and then it must be the site of the receipt. The receipt decides.
	let namedHost: string | null = null;
	try {
		namedHost = typeof body.url === 'string' ? new URL(body.url).hostname.toLowerCase() : null;
	} catch {
		namedHost = null;
	}
	if (namedHost !== host) return refusedProof();

	const ownerKey = `site:${host}`;
	if (action === 'status') {
		const job = await deps.status({ jobId, ownerKey });
		return job ? json({ ok: true, job }) : json({ ok: false, code: 'EXPIRED', message: 'These options are no longer stored.' }, 404);
	}
	if (action === 'file') {
		const bytes = await deps.file({ jobId, ownerKey, name });
		if (!bytes) return json({ ok: false, code: 'EXPIRED', message: 'These options are no longer stored.' }, 404);
		return new Response(bytes, { status: 200, headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
	}

	// A start. A repeat of an earlier start (the same attempt id) gets that run, or "pending", before any gate:
	// a full gate must not turn a repeat into a refusal. It takes no count and no place.
	const earlier = await deps.replay({ ownerKey, attemptId: attempt }).catch(() => null);
	if (earlier) return json({ ok: true, job: earlier }, 202);

	// First the site's own count of refused starts: a site that is refused again and again is answered here.
	const refusedName = refusedObjectName(await deps.siteHash(host));
	const refusedSoFar = (await (await deps.call(refusedName, '/thumbnail-route/count', { method: 'POST', body: { windowMs: settings.windowMs } })).json()) as { count: number; retryAfterSeconds: number };
	if (refusedSoFar.count >= settings.refusedPerSite) {
		return json({ ok: false, code: 'RUN_IN_PROGRESS', message: 'Too many refused starts for this site. Wait, then try again.', retryAfterSeconds: refusedSoFar.retryAfterSeconds }, 429);
	}
	// One place of the route's allowance is held while the run is admitted, and given back when it is not.
	const reservation = crypto.randomUUID();
	const allowance = await count(ROUTE_LIMIT_OBJECT, settings.startsPerWindow, reservation);
	if (!allowance.ok) return json({ ok: false, code: 'ROUTE_LIMIT_REACHED', message: 'The route reached its limit of starts.', retryAfterSeconds: allowance.retryAfterSeconds }, 429);
	const giveBack = () => deps.call(ROUTE_LIMIT_OBJECT, '/thumbnail-route/cancel', { method: 'POST', body: { id: reservation } }).catch(() => undefined);
	let started: ThumbnailJobStartResult;
	try {
		started = await deps.start({ source: 'form', ownerKey, publishedUrl: `https://${host}/`, attemptId: attempt });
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
	// Only a refusal that belongs to the site counts for the site: its limit, or a run of it in progress.
	if (started.code === 'LIMIT_REACHED' || started.code === 'RUN_IN_PROGRESS') await count(refusedName, Number.MAX_SAFE_INTEGER, crypto.randomUUID()).catch(() => undefined);
	if (started.code === 'UNAVAILABLE') return json({ ok: false, code: 'ROUTE_BUSY', message: started.message, retryAfterSeconds: started.retryAfterSeconds }, 429);
	const status = started.code === 'LIMIT_REACHED' || started.code === 'RUN_IN_PROGRESS' ? 429 : started.code === 'DISABLED' ? 404 : 400;
	return json(started, status);
}
