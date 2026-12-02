/**
 * Marketplace Experts middleware.
 *
 * Read routes for the Certified Partners site and the Jotform project intake.
 * Replaces the Pipedream workflows (Pipedream Workflows ends 2027-03-31).
 *
 *   GET  /expert?expertId=   one partner record, allowed fields only
 *   GET  /project?uid=       the client project for a submission uid
 *   GET  /matches?uid=       the recommended partners for a submission uid
 *   POST /intake/<key>       Jotform webhook: one project submission to Airtable
 *   GET  /health             configuration state, names only
 *
 * A uid is the only thing that protects a project, as it was on Pipedream.
 * The request URL is therefore never logged.
 */

import {
	ConfigError,
	loadIntake,
	loadSchema,
	type Env,
	type Intake,
	type Schema,
	type UidRead
} from './config';
import { buildFields, isSpam, normalize, type Answers } from './intake';

const AIRTABLE = 'https://api.airtable.com/v0';
const READ_PATHS = new Set(['/expert', '/project', '/matches']);
const INTAKE_PREFIX = '/intake/';
const RECORD_ID = /^rec[A-Za-z0-9]{14}$/;
/** A uid goes into an Airtable formula. This set has no quote and no backslash. */
const UID = /^[A-Za-z0-9_-]{1,64}$/;
const SUBMISSION_ID = /^\d{6,32}$/;
const MAX_INTAKE_BYTES = 1_000_000;
const MIN_KEY_LENGTH = 24;
const CREATE_ATTEMPTS = 3;
/** After a 429, Airtable refuses each request for 30 seconds. */
const AIRTABLE_COOLDOWN_MS = 30_000;

interface AirtableRecord {
	id: string;
	createdTime?: string;
	fields: Record<string, unknown>;
}

interface Failure {
	status: number;
	type: string;
	message: string;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
	new Response(JSON.stringify(body), {
		status,
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'cache-control': 'no-store',
			...headers
		}
	});

const log = (event: string, detail: Record<string, unknown> = {}) =>
	console.log(JSON.stringify({ event, ...detail }));

const logError = (event: string, detail: Record<string, unknown> = {}) =>
	console.error(JSON.stringify({ event, ...detail }));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const transient = (status: number) => status === 429 || status >= 500;

function fail(error: unknown): Response {
	if (error instanceof ConfigError) {
		logError('config_error', { message: error.message });
		return json(503, { error: 'not_configured' });
	}
	logError('unhandled_error', { message: error instanceof Error ? error.message : String(error) });
	return json(500, { error: 'internal_error' });
}

/** One Airtable call. A network failure or a timeout comes back as a 504. */
async function airtable(env: Env, path: string, init: RequestInit = {}): Promise<Response> {
	if (!env.AIRTABLE_TOKEN) throw new ConfigError('AIRTABLE_TOKEN is not configured');
	try {
		return await fetch(`${AIRTABLE}/${path}`, {
			...init,
			headers: {
				authorization: `Bearer ${env.AIRTABLE_TOKEN}`,
				'content-type': 'application/json'
			},
			signal: AbortSignal.timeout(8000)
		});
	} catch {
		return json(504, { error: 'NETWORK_OR_TIMEOUT' });
	}
}

/** A read tries again one time after a server error. A 429 is not tried again: Airtable asks for 30 seconds. */
async function read(env: Env, path: string): Promise<Response> {
	const first = await airtable(env, path);
	if (first.status < 500) return first;
	await sleep(400);
	return airtable(env, path);
}

function upstream(route: string, response: Response): Response {
	logError('airtable_error', { route, status: response.status });
	return response.status === 429
		? json(503, { error: 'busy' }, { 'retry-after': '30' })
		: json(502, { error: 'upstream_error' });
}

const pick = (fields: Record<string, unknown> | undefined, allowed: string[]) =>
	Object.fromEntries(Object.entries(fields ?? {}).filter(([id]) => allowed.includes(id)));

const equals = (field: string, value: string) =>
	`{${field}}="${value.replace(/[\\"]/g, '\\$&')}"`;

async function expert(env: Env, schema: Schema, params: URLSearchParams): Promise<Response> {
	const id = params.get('expertId') ?? '';
	if (!RECORD_ID.test(id)) return json(400, { error: 'invalid_expert_id' });

	const response = await read(
		env,
		`${schema.baseId}/${schema.expert.tableId}/${id}?returnFieldsByFieldId=true`
	);
	if (response.status === 404) return json(404, { error: 'not_found' });
	if (!response.ok) return upstream('expert', response);

	const record = (await response.json()) as AirtableRecord;
	return json(200, { ...record, fields: pick(record.fields, schema.expert.fields) });
}

async function byUid(
	env: Env,
	baseId: string,
	target: UidRead,
	route: string,
	params: URLSearchParams
): Promise<Response> {
	const uid = params.get('uid') ?? '';
	if (!UID.test(uid)) return json(400, { error: 'invalid_uid' });

	const query = new URLSearchParams({
		filterByFormula: equals(target.uidField, uid),
		returnFieldsByFieldId: 'true'
	});
	if (target.viewId) query.set('view', target.viewId);

	const response = await read(env, `${baseId}/${target.tableId}?${query}`);
	if (!response.ok) return upstream(route, response);

	const body = (await response.json()) as { records?: AirtableRecord[] };
	const records = (body.records ?? []).map((record) => ({
		...record,
		fields: pick(record.fields, target.fields)
	}));
	return json(200, { ...body, records });
}

async function readRoute(request: Request, env: Env, url: URL): Promise<Response> {
	if (request.method !== 'GET') {
		return json(405, { error: 'method_not_allowed' }, { allow: 'GET, OPTIONS' });
	}
	if (env.RATE_LIMITER) {
		const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
		const { success } = await env.RATE_LIMITER.limit({ key: `${url.pathname}:${ip}` });
		if (!success) return json(429, { error: 'rate_limited' }, { 'retry-after': '10' });
	}

	const schema = loadSchema(env);
	if (url.pathname === '/expert') return expert(env, schema, url.searchParams);
	if (url.pathname === '/project') {
		return byUid(env, schema.baseId, schema.project, 'project', url.searchParams);
	}
	return byUid(env, schema.baseId, schema.matches, 'matches', url.searchParams);
}

/** Only a page on an allowed origin can read. This stops other sites, not a script: the uid is the access control. */
async function handleRead(request: Request, env: Env, url: URL): Promise<Response> {
	const origin = request.headers.get('origin') ?? '';
	const allowed = (env.ALLOWED_ORIGINS ?? '')
		.split(',')
		.map((item) => item.trim())
		.filter(Boolean);
	if (!allowed.includes(origin)) return json(403, { error: 'origin_not_allowed' });

	const cors = { 'access-control-allow-origin': origin, vary: 'Origin' };
	if (request.method === 'OPTIONS') {
		return new Response(null, {
			status: 204,
			headers: {
				...cors,
				'access-control-allow-methods': 'GET, OPTIONS',
				'access-control-allow-headers': 'content-type',
				'access-control-max-age': '86400'
			}
		});
	}

	const response = await readRoute(request, env, url).catch(fail);
	for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
	return response;
}

function webhookKey(env: Env): string {
	const key = env.JOTFORM_WEBHOOK_KEY ?? '';
	if (key.length < MIN_KEY_LENGTH) {
		throw new ConfigError(
			`JOTFORM_WEBHOOK_KEY is not configured or has fewer than ${MIN_KEY_LENGTH} characters`
		);
	}
	return key;
}

/** Compares two secrets in constant time. */
async function sameSecret(a: string, b: string): Promise<boolean> {
	const encoder = new TextEncoder();
	const [x, y] = await Promise.all(
		[a, b].map(async (value) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))))
	);
	let difference = 0;
	for (let index = 0; index < x.length; index += 1) difference |= x[index] ^ y[index];
	return difference === 0;
}

async function failure(response: Response): Promise<Failure> {
	let type = 'UNKNOWN';
	let message = '';
	try {
		const body = (await response.json()) as {
			error?: string | { type?: string; message?: string };
		};
		if (typeof body.error === 'string') type = body.error;
		else if (body.error) {
			type = body.error.type ?? type;
			message = body.error.message ?? '';
		}
	} catch {
		// The body is not JSON.
	}
	return { status: response.status, type: type.slice(0, 80), message: message.slice(0, 200) };
}

/**
 * Writes the project record one time for a Jotform submission id.
 * Each attempt first looks for the record, so a later delivery of the webhook
 * does not change a record that is there. The write is an upsert on the
 * submission id: when a create got through behind a timeout, or a second
 * delivery arrives at the same time, Airtable matches the record and makes
 * no duplicate.
 */
async function createOnce(
	env: Env,
	schema: Schema,
	intake: Intake,
	submissionId: string,
	fields: Record<string, unknown>
): Promise<{ created: boolean } | Failure> {
	const table = `${schema.baseId}/${schema.project.tableId}`;
	const lookup = new URLSearchParams({
		filterByFormula: equals(intake.submissionIdField, submissionId),
		maxRecords: '1'
	});
	lookup.append('fields[]', intake.submissionIdField);
	const upsert = JSON.stringify({
		performUpsert: { fieldsToMergeOn: [intake.submissionIdField] },
		records: [{ fields }],
		typecast: intake.typecast ?? false
	});

	let last: Failure = { status: 0, type: 'NOT_ATTEMPTED', message: '' };
	let cooledDown = false;
	let wait = 0;
	for (let attempt = 0; attempt < CREATE_ATTEMPTS; attempt += 1) {
		if (wait) await sleep(wait);

		let response = await airtable(env, `${table}?${lookup}`);
		if (response.ok) {
			const { records = [] } = (await response.json()) as { records?: unknown[] };
			// Found on a later attempt: the earlier write got through.
			if (records.length) return { created: attempt > 0 };

			response = await airtable(env, table, { method: 'PATCH', body: upsert });
			if (response.ok) {
				const { createdRecords = [] } = (await response.json()) as { createdRecords?: string[] };
				return { created: createdRecords.length > 0 };
			}
		}

		last = await failure(response);
		if (!transient(last.status)) return last;
		if (last.status === 429) {
			// A request during the cooldown fails. Wait one time; a second 429 stops the write.
			if (cooledDown) return last;
			cooledDown = true;
			wait = AIRTABLE_COOLDOWN_MS;
		} else {
			wait = 1000 * 3 ** attempt;
		}
	}
	return last;
}

async function alert(env: Env, text: string): Promise<void> {
	if (!env.ALERT_WEBHOOK_URL) return;
	try {
		await fetch(env.ALERT_WEBHOOK_URL, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ text }),
			signal: AbortSignal.timeout(5000)
		});
	} catch {
		logError('alert_failed');
	}
}

/** Writes the submission, then logs the result and sends the alert for a failure. */
async function deliver(
	env: Env,
	schema: Schema,
	intake: Intake,
	context: { submissionId: string; formId: string | null },
	fields: Record<string, unknown>
): Promise<Response> {
	const result = await createOnce(env, schema, intake, context.submissionId, fields);
	if ('created' in result) {
		const status = result.created ? 'created' : 'duplicate';
		log(`intake_${status}`, context);
		return json(200, { status });
	}

	logError('intake_failed', { ...context, ...result });
	await alert(
		env,
		`Experts intake failed for Jotform submission ${context.submissionId}: Airtable ${result.status} ${result.type}. ` +
			'The lead is in the Jotform inbox and not in Airtable.'
	);
	return json(502, { error: 'upstream_error' });
}

async function handleIntake(
	request: Request,
	env: Env,
	ctx: ExecutionContext,
	key: string
): Promise<Response> {
	if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' }, { allow: 'POST' });
	// A wrong key gets the same answer as an unknown path.
	if (!(await sameSecret(key, webhookKey(env)))) return json(404, { error: 'not_found' });
	if (Number(request.headers.get('content-length') ?? 0) > MAX_INTAKE_BYTES) {
		return json(413, { error: 'too_large' });
	}

	const intake = loadIntake(env);
	const schema = loadSchema(env);

	let submissionId: unknown;
	let formId: unknown;
	let parsed: unknown;
	try {
		const form = await request.formData();
		submissionId = form.get('submissionID');
		formId = form.get('formID');
		parsed = JSON.parse(String(form.get('rawRequest')));
	} catch {
		return json(400, { error: 'invalid_body' });
	}
	if (
		typeof submissionId !== 'string' ||
		!SUBMISSION_ID.test(submissionId) ||
		!parsed ||
		typeof parsed !== 'object' ||
		Array.isArray(parsed)
	) {
		return json(400, { error: 'invalid_body' });
	}
	if (intake.formId && formId !== intake.formId) return json(403, { error: 'wrong_form' });

	const context = {
		submissionId,
		formId: typeof formId === 'string' && /^\d+$/.test(formId) ? formId : null
	};
	const answers = normalize(parsed as Answers, intake);
	if (isSpam(answers, intake)) {
		log('intake_spam', context);
		return json(200, { status: 'skipped' });
	}

	const fields = buildFields(answers, submissionId, intake);
	if (env.INTAKE_MODE !== 'live') {
		log('intake_dry_run', { ...context, fieldCount: Object.keys(fields).length });
		return json(200, { status: 'dry_run' });
	}

	// A rate limit makes the write wait 30 seconds. With waitUntil, the write, the log line
	// and the alert finish also when Jotform closes the connection first.
	const delivery = deliver(env, schema, intake, context, fields);
	ctx.waitUntil(delivery.catch(() => undefined));
	return delivery;
}

function health(env: Env): Response {
	const problems: string[] = [];
	for (const check of [() => loadSchema(env), () => loadIntake(env), () => webhookKey(env)]) {
		try {
			check();
		} catch (error) {
			problems.push(error instanceof Error ? error.message : String(error));
		}
	}
	if (!env.AIRTABLE_TOKEN) problems.push('AIRTABLE_TOKEN is not configured');
	if (!env.ALLOWED_ORIGINS) problems.push('ALLOWED_ORIGINS is not configured');

	return json(problems.length ? 503 : 200, {
		ready: !problems.length,
		intakeMode: env.INTAKE_MODE === 'live' ? 'live' : 'dry-run',
		problems
	});
}

export default {
	async fetch(request, env, ctx): Promise<Response> {
		const url = new URL(request.url);
		try {
			if (url.pathname === '/health') return health(env);
			if (READ_PATHS.has(url.pathname)) return await handleRead(request, env, url);
			if (url.pathname.startsWith(INTAKE_PREFIX)) {
				return await handleIntake(request, env, ctx, url.pathname.slice(INTAKE_PREFIX.length));
			}
			return json(404, { error: 'not_found' });
		} catch (error) {
			return fail(error);
		}
	}
} satisfies ExportedHandler<Env>;
