/**
 * Thumbnail maker for the listing edit page: "make options from my published site".
 *
 * The creator never sends an address. The server reads the listing's own
 * published address from Airtable and checks that the signed-in creator owns
 * the listing; only then it asks the thumbnail job service to capture it.
 *
 * The job service is the `ThumbnailJobsApi` entrypoint of the validation
 * worker, reached through the service binding THUMBNAIL_JOBS. It has no public
 * URL. It applies the address rule again, counts the runs and keeps the result
 * for about 1 hour. A run counts for the signed-in account and for the site;
 * the site count is shared with the submission form (5 runs in total).
 *
 * Off by default: nothing shows and every route refuses unless THUMBNAIL_MAKER
 * is "on" and the binding exists.
 */

import type { Asset } from './airtable';

export interface ThumbnailJobFile {
	name: string;
	option: string;
	kind: 'main' | 'hover';
	check: { format: string; width: number | null; height: number | null; bytes: number; ok: boolean; problems: string[] };
	warnings: Array<{ code: string; message: string }>;
}

export interface ThumbnailJobView {
	jobId: string;
	status: 'queued' | 'running' | 'done' | 'failed';
	createdAt: number;
	finishedAt: number | null;
	expiresAt: number | null;
	error: { code: string; message: string } | null;
	result: { final_url: string; page_title: string | null; duration_ms: number; files: ThumbnailJobFile[] } | null;
}

export type ThumbnailJobStart =
	| { ok: true; job: ThumbnailJobView }
	| { ok: false; code: string; message: string; retryAfterSeconds?: number };

/** The service binding to the validation worker's ThumbnailJobsApi entrypoint. */
export interface ThumbnailJobsBinding {
	start(input: { source: 'dashboard'; ownerKey: string; publishedUrl: string; attemptId?: string }): Promise<ThumbnailJobStart>;
	status(input: { jobId: string; ownerKey: string }): Promise<ThumbnailJobView | null>;
	file(input: { jobId: string; ownerKey: string; name: string }): Promise<ArrayBuffer | null>;
}

export interface ThumbnailMakerEnv {
	THUMBNAIL_MAKER?: string;
	THUMBNAIL_JOBS?: ThumbnailJobsBinding;
}

/** The jobs binding when the setting is on, else null. */
export function getThumbnailJobs(env: ThumbnailMakerEnv | undefined): ThumbnailJobsBinding | null {
	if (env?.THUMBNAIL_MAKER !== 'on' || !env.THUMBNAIL_JOBS) return null;
	return env.THUMBNAIL_JOBS;
}

/**
 * The published address of a listing that the maker may open: a template (not
 * an app or a library) whose website address is https://<site>.webflow.io.
 * The job service checks the address again.
 */
export function publishedAddressOfAsset(asset: Pick<Asset, 'type' | 'websiteUrl'>): string | null {
	if (asset.type !== 'Template' || !asset.websiteUrl) return null;
	let url: URL;
	try {
		url = new URL(asset.websiteUrl.trim());
	} catch {
		return null;
	}
	const host = url.hostname.toLowerCase();
	if (url.protocol !== 'https:' || !host.endsWith('.webflow.io') || host.split('.').length < 3) return null;
	if (url.username || url.password || url.port) return null;
	// The home page of the published site: the thumbnail shows the home page.
	return `https://${host}/`;
}

export type ThumbnailMakerResponse = { status: number; body: Record<string, unknown> };

const refused = (status: number, code: string, message: string, extra: Record<string, unknown> = {}): ThumbnailMakerResponse => ({
	status,
	body: { ok: false, code, message, ...extra }
});

export interface AssetLookup {
	getAssetForOwner(assetId: string, email: string): Promise<{ asset: Asset | null; isOwner: boolean }>;
}

const ATTEMPT_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The largest body of a start: `{ "attempt": "<uuid>" }` is 50 bytes. */
export const THUMBNAIL_START_MAX_BODY_BYTES = 256;

/**
 * The `attempt` of a start request, read with a byte limit while the body
 * streams: no more than the limit is ever held. No body (an older page) gives
 * no attempt. A body over the limit gives `tooLarge`, and the caller starts
 * nothing. A small body that is not JSON gives no attempt.
 */
export async function readThumbnailStartAttempt(request: Request, maxBytes: number = THUMBNAIL_START_MAX_BODY_BYTES): Promise<{ tooLarge: false; attempt: unknown } | { tooLarge: true }> {
	if (Number(request.headers.get('Content-Length') ?? '0') > maxBytes) {
		await request.body?.cancel().catch(() => undefined);
		return { tooLarge: true };
	}
	const reader = request.body?.getReader();
	if (!reader) return { tooLarge: false, attempt: undefined };
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > maxBytes) {
			// The read stops here. The rest of the body is not taken.
			await reader.cancel().catch(() => undefined);
			return { tooLarge: true };
		}
		chunks.push(value);
	}
	if (total === 0) return { tooLarge: false, attempt: undefined };
	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	try {
		const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { attempt?: unknown } | null;
		return { tooLarge: false, attempt: parsed && typeof parsed === 'object' ? parsed.attempt : undefined };
	} catch {
		return { tooLarge: false, attempt: undefined };
	}
}

/** Starts a run for a listing of the signed-in creator. */
export async function startThumbnailOptions(input: {
	assetId: string;
	email: string;
	airtable: AssetLookup;
	jobs: ThumbnailJobsBinding | null;
	/** The id of one press of the start button, made by the page. A repeat with the same id gives the same run. */
	attempt?: unknown;
}): Promise<ThumbnailMakerResponse> {
	if (!input.jobs) return refused(404, 'DISABLED', 'Thumbnail options are turned off.');
	const { asset, isOwner } = await input.airtable.getAssetForOwner(input.assetId, input.email);
	if (!asset) return refused(404, 'NOT_FOUND', 'Asset not found');
	if (!isOwner) return refused(403, 'FORBIDDEN', 'You do not have permission to use this asset');
	const publishedUrl = publishedAddressOfAsset(asset);
	if (!publishedUrl) return refused(400, 'NO_PUBLISHED_ADDRESS', 'This listing has no published webflow.io address.');
	let started: ThumbnailJobStart;
	try {
		// Only an id in the form of a UUID goes on. Any other value starts a run with no id, as before.
		const attemptId = typeof input.attempt === 'string' && ATTEMPT_PATTERN.test(input.attempt) ? input.attempt : undefined;
		started = await input.jobs.start({ source: 'dashboard', ownerKey: input.email, publishedUrl, ...(attemptId ? { attemptId } : {}) });
	} catch {
		return refused(502, 'UNAVAILABLE', 'The thumbnail service did not answer.');
	}
	if (!started.ok) {
		const status = started.code === 'LIMIT_REACHED' || started.code === 'RUN_IN_PROGRESS' ? 429 : started.code === 'DISABLED' ? 404 : 400;
		return refused(status, started.code, started.message, started.retryAfterSeconds ? { retryAfterSeconds: started.retryAfterSeconds } : {});
	}
	return { status: 202, body: { ok: true, job: started.job } };
}

/** Reads a run. A run of another creator, or a deleted run, reads as "expired". */
export async function readThumbnailOptions(input: { jobId: string; email: string; jobs: ThumbnailJobsBinding | null }): Promise<ThumbnailMakerResponse> {
	if (!input.jobs) return refused(404, 'DISABLED', 'Thumbnail options are turned off.');
	let job: ThumbnailJobView | null;
	try {
		job = await input.jobs.status({ jobId: input.jobId, ownerKey: input.email });
	} catch {
		return refused(502, 'UNAVAILABLE', 'The thumbnail service did not answer.');
	}
	if (!job) return refused(404, 'EXPIRED', 'These options are no longer stored.');
	return { status: 200, body: { ok: true, job } };
}

/** The bytes of one option file of the creator's own run. */
export async function readThumbnailOptionFile(input: {
	jobId: string;
	name: string;
	email: string;
	jobs: ThumbnailJobsBinding | null;
}): Promise<ArrayBuffer | null> {
	if (!input.jobs || !/^[a-z0-9-]+\.webp$/.test(input.name)) return null;
	try {
		return await input.jobs.file({ jobId: input.jobId, ownerKey: input.email, name: input.name });
	} catch {
		return null;
	}
}
