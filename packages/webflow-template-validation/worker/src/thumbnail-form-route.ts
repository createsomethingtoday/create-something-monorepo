/**
 * The route for the submission form: POST /thumbnail-jobs/form.
 *
 * Why it exists. The form runs on Webflow Cloud, on another account, so it
 * cannot use the service binding that the dashboard uses. This route gives the
 * form the same three calls (start, status, file) over HTTPS, behind a shared
 * secret. The dashboard has no route: it keeps the service binding.
 *
 * What a request must carry.
 * - Header `X-Thumbnail-Route-Key`: the route key. It is not the secret; it is
 *   made from the secret (HMAC, label "auth"). A wrong or missing key gets the
 *   answer of a path that does not exist: this handler returns null and the
 *   Worker goes on as if the route was not there.
 * - `receipt`: the form's signed validation receipt, as the form made it. The
 *   site, the age and the Validator result are read here from the receipt.
 *   The request names no address that this code trusts: `url` must only be
 *   the site of the receipt.
 * - `tag`: the form's signature over the receipt and the owner accounts, made
 *   with a second key from the same secret (label "receipt"). The form makes a
 *   tag only after it checked its own signature on the receipt. So the header
 *   key alone starts nothing: a party that saw the header (a proxy log) still
 *   cannot make a tag.
 *
 * What this code cannot check: the form's own signature on the receipt. That
 * needs the form's receipt secret, which stays in the form.
 *
 * Off unless THUMBNAIL_FORM_ROUTE is "on" and THUMBNAIL_FORM_ROUTE_KEY holds at
 * least 32 bytes. Starts through the route have their own count, apart from
 * the count for a site or an account.
 *
 * Logs: one line for a request with a key header, with "right" or "wrong".
 * No key, receipt, tag or address is logged.
 */

import type { ThumbnailJobStartResult, ThumbnailJobView, ThumbnailObjectCall } from './thumbnail-jobs-engine';

export const THUMBNAIL_FORM_ROUTE_PATH = '/thumbnail-jobs/form';
export const THUMBNAIL_FORM_ROUTE_KEY_HEADER = 'X-Thumbnail-Route-Key';

/** Every number that is a decision, in one place. */
export const THUMBNAIL_FORM_ROUTE_SETTINGS = {
	/** Starts through the route in one window, for all sites together. A start is at most 40 s of browser time. */
	startsPerWindow: 60,
	windowMs: 60 * 60 * 1000,
	/** The form's receipt lives 1 hour. A longer one is not the form's. */
	receiptTtlMs: 60 * 60 * 1000,
	maxFutureSkewMs: 5 * 60 * 1000,
	minSecretBytes: 32,
	maxBodyBytes: 16 * 1024,
	/** Owner accounts of one listing that a run also counts for. */
	maxOwnerAccounts: 3
} as const;

const RECEIPT_VERSION = 1;
const ROUTE_LIMIT_OBJECT = 'thumbnail-form-route-limit';
const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
const json = (value: unknown, status = 200): Response => new Response(JSON.stringify(value), { status, headers: JSON_HEADERS });
const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer): string => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

async function hmacHex(key: string, message: string): Promise<string> {
	const cryptoKey = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	return hex(await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message)));
}

/** The two keys that come from the one secret. The form makes the same two. */
export async function thumbnailFormRouteKeys(secret: string): Promise<{ authKey: string; receiptKey: string }> {
	return {
		authKey: await hmacHex(secret, 'thumbnail-form-route:auth:v1'),
		receiptKey: await hmacHex(secret, 'thumbnail-form-route:receipt:v1')
	};
}

/** The owner accounts as both sides write them into the tag. */
export function normalizeOwnerAccounts(value: unknown): string[] | null {
	if (value === undefined || value === null) return [];
	if (!Array.isArray(value) || value.length > THUMBNAIL_FORM_ROUTE_SETTINGS.maxOwnerAccounts) return null;
	const accounts: string[] = [];
	for (const entry of value) {
		if (typeof entry !== 'string') return null;
		const email = entry.trim().toLowerCase();
		// An account key is an email. "site:..." can never be one, so a caller cannot name another site's counter here.
		if (email.length > 254 || !/^[^\s@:]+@[^\s@:]+\.[^\s@:]+$/.test(email)) return null;
		accounts.push(email);
	}
	return [...new Set(accounts)].sort();
}

export async function thumbnailFormRouteTag(receiptKey: string, receipt: string, ownerAccounts: string[]): Promise<string> {
	return hmacHex(receiptKey, `${receipt}\n${ownerAccounts.join(',')}`);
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
	start(input: { source: 'form'; ownerKey: string; publishedUrl: string; alsoCountFor: string[] }): Promise<ThumbnailJobStartResult>;
	status(input: { jobId: string; ownerKey: string }): Promise<ThumbnailJobView | null>;
	file(input: { jobId: string; ownerKey: string; name: string }): Promise<ArrayBuffer | null>;
}

/**
 * Handles the form route. Returns null when the request is not for this route,
 * when the route is off, and when the key is wrong or missing: the Worker then
 * answers as it does for any path it does not know.
 */
export async function handleThumbnailFormRoute(request: Request, env: unknown, deps: ThumbnailFormRouteDeps): Promise<Response | null> {
	if (new URL(request.url).pathname !== THUMBNAIL_FORM_ROUTE_PATH || request.method !== 'POST') return null;
	const secret = thumbnailFormRouteSecret(env);
	if (!secret) return null;
	const presented = request.headers.get(THUMBNAIL_FORM_ROUTE_KEY_HEADER);
	const keys = await thumbnailFormRouteKeys(secret);
	// The compare always runs, also with no header, so "missing" and "wrong" take the same path.
	const keyIsRight = await constantTimeEqual(presented ?? '', keys.authKey);
	deps.log(`thumbnail form route: key ${keyIsRight ? 'right' : 'wrong'}`);
	if (!keyIsRight) return null;

	const text = await request.text();
	if (encoder.encode(text).byteLength > THUMBNAIL_FORM_ROUTE_SETTINGS.maxBodyBytes) return json({ ok: false, code: 'BAD_REQUEST', message: 'The request is too large.' }, 400);
	let body: Record<string, unknown>;
	try {
		body = JSON.parse(text) as Record<string, unknown>;
	} catch {
		return json({ ok: false, code: 'BAD_REQUEST', message: 'The request is not JSON.' }, 400);
	}
	const action = body.action;
	if (action !== 'start' && action !== 'status' && action !== 'file') return json({ ok: false, code: 'BAD_REQUEST', message: 'Unknown action.' }, 400);

	// The start count of the route, before any other work: it also bounds a caller that sends bad receipts.
	if (action === 'start') {
		const taken = (await (
			await deps.call(ROUTE_LIMIT_OBJECT, '/thumbnail-route/take', {
				method: 'POST',
				body: { limit: THUMBNAIL_FORM_ROUTE_SETTINGS.startsPerWindow, windowMs: THUMBNAIL_FORM_ROUTE_SETTINGS.windowMs }
			})
		).json()) as { ok: boolean; retryAfterSeconds?: number };
		if (!taken.ok) return json({ ok: false, code: 'ROUTE_LIMIT_REACHED', message: 'The route reached its limit of starts.', retryAfterSeconds: taken.retryAfterSeconds }, 429);
	}

	const receipt = typeof body.receipt === 'string' ? body.receipt : '';
	const ownerAccounts = normalizeOwnerAccounts(body.ownerAccounts);
	const refusedReceipt = json({ ok: false, code: 'VALIDATION_STALE', message: 'The validation receipt is not valid for this site.' }, 409);
	if (!receipt || !ownerAccounts) return refusedReceipt;
	const tagIsRight = await constantTimeEqual(typeof body.tag === 'string' ? body.tag : '', await thumbnailFormRouteTag(keys.receiptKey, receipt, ownerAccounts));
	if (!tagIsRight) return refusedReceipt;
	const host = siteOfReceipt(receipt, deps.now());
	if (!host) return refusedReceipt;
	// The request may name the site, and then it must be the site of the receipt. The receipt decides.
	let namedHost: string | null = null;
	try {
		namedHost = typeof body.url === 'string' ? new URL(body.url).hostname.toLowerCase() : null;
	} catch {
		namedHost = null;
	}
	if (namedHost !== host) return refusedReceipt;

	const ownerKey = `site:${host}`;
	if (action === 'start') {
		const started = await deps.start({ source: 'form', ownerKey, publishedUrl: `https://${host}/`, alsoCountFor: ownerAccounts });
		if (started.ok) return json(started, 202);
		const status = started.code === 'LIMIT_REACHED' || started.code === 'RUN_IN_PROGRESS' ? 429 : started.code === 'DISABLED' ? 404 : 400;
		return json(started, status);
	}
	const jobId = typeof body.jobId === 'string' ? body.jobId : '';
	if (action === 'status') {
		const job = await deps.status({ jobId, ownerKey });
		return job ? json({ ok: true, job }) : json({ ok: false, code: 'EXPIRED', message: 'These options are no longer stored.' }, 404);
	}
	const name = typeof body.name === 'string' ? body.name : '';
	const bytes = /^[a-z0-9-]+\.webp$/.test(name) ? await deps.file({ jobId, ownerKey, name }) : null;
	if (!bytes) return json({ ok: false, code: 'EXPIRED', message: 'These options are no longer stored.' }, 404);
	return new Response(bytes, { status: 200, headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
