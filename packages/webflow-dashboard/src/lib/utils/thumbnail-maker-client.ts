/**
 * Browser side of the thumbnail maker: start a run, wait for it, and put the
 * two chosen files through the normal thumbnail upload. No Svelte here, so the
 * steps have tests.
 */

import type { ThumbnailJobFile, ThumbnailJobView } from '$lib/server/thumbnail-maker';

export type { ThumbnailJobFile, ThumbnailJobView };

export interface ThumbnailMakerFailure {
	code: string;
	retryAfterSeconds?: number;
}

type Fetch = typeof fetch;

const base = (assetId: string): string => `/api/assets/${encodeURIComponent(assetId)}/thumbnail-options`;

export const thumbnailOptionFileUrl = (assetId: string, jobId: string, name: string): string =>
	`${base(assetId)}/file?job=${encodeURIComponent(jobId)}&name=${encodeURIComponent(name)}`;

/** Whether the setting is on. Any failure reads as off: the page then shows nothing. */
export async function thumbnailMakerEnabled(assetId: string, fetcher: Fetch = fetch): Promise<boolean> {
	try {
		const response = await fetcher(base(assetId));
		if (!response.ok) return false;
		return ((await response.json()) as { enabled?: boolean }).enabled === true;
	} catch {
		return false;
	}
}

/**
 * The two settings. `known` is true only when the server answered: a failed
 * request (offline, an error status) is not "off", so the edit form does not
 * bring back its upload control for it.
 */
export async function thumbnailMakerSettings(assetId: string, fetcher: Fetch = fetch): Promise<{ enabled: boolean; autoStart: boolean; known: boolean }> {
	try {
		const response = await fetcher(base(assetId));
		if (!response.ok) return { enabled: false, autoStart: false, known: false };
		const body = (await response.json()) as { enabled?: boolean; autoStart?: boolean };
		return { enabled: body.enabled === true, autoStart: body.enabled === true && body.autoStart === true, known: true };
	} catch {
		return { enabled: false, autoStart: false, known: false };
	}
}

/** Refusals of the automatic start that a creator does not need to see: the page stays as it is, with the button. */
export const THUMBNAIL_AUTO_QUIET_CODES = ['DISABLED', 'NO_PUBLISHED_ADDRESS', 'NOT_FOUND', 'FORBIDDEN', 'UNAVAILABLE'];

/**
 * The automatic run of this listing: the run that is going or ready, or a new
 * one when there is none. The request has no body; the server decides. One
 * request, no repeat: a lost answer leaves the button.
 */
export async function autoStartThumbnailRun(assetId: string, fetcher: Fetch = fetch): Promise<{ job: ThumbnailJobView } | ThumbnailMakerFailure> {
	try {
		return await readJob(await fetcher(`${base(assetId)}/auto`, { method: 'POST' }));
	} catch {
		return { code: 'UNAVAILABLE' };
	}
}

async function readJob(response: Response): Promise<{ job: ThumbnailJobView } | ThumbnailMakerFailure> {
	const body = (await response.json().catch(() => null)) as { ok?: boolean; job?: ThumbnailJobView; code?: string; retryAfterSeconds?: number } | null;
	if (response.ok && body?.ok && body.job) return { job: body.job };
	return { code: body?.code ?? 'UNAVAILABLE', retryAfterSeconds: body?.retryAfterSeconds };
}

/** A new id for one press of the start button. */
export const newThumbnailAttempt = (): string => crypto.randomUUID();

/**
 * Starts a run. `attempt` is the id of this press of the button: the same id
 * sent again (a second click, a repeat after a lost answer) gives the same run
 * and takes no second count.
 */
export async function startThumbnailRun(assetId: string, fetcher: Fetch = fetch, attempt: string = newThumbnailAttempt()): Promise<{ job: ThumbnailJobView } | ThumbnailMakerFailure> {
	const send = () => fetcher(base(assetId), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ attempt }) });
	try {
		return await readJob(await send());
	} catch {
		// The request or its answer was lost. One repeat with the same id: if the first one started a run, this gives that run.
		try {
			return await readJob(await send());
		} catch {
			return { code: 'UNAVAILABLE' };
		}
	}
}

/**
 * How long the page asks for the state of one run. It covers the longest run that the job service allows:
 * 90 s of waiting for a browser, two more tries (6 s), 110 s for the launch and the capture, 15 s for the
 * cleanup (221 s), and a margin for the last answers.
 */
export const THUMBNAIL_RUN_WAIT_MS = 240_000;

/**
 * Asks for the state until the run is done or failed. A run that does not end
 * in `timeoutMs` reads as failed, so the page is never left waiting.
 */
export async function waitForThumbnailRun(
	assetId: string,
	jobId: string,
	options: { fetcher?: Fetch; intervalMs?: number; timeoutMs?: number; sleep?: (ms: number) => Promise<void>; now?: () => number; firstAt?: number } = {}
): Promise<{ job: ThumbnailJobView } | ThumbnailMakerFailure> {
	const fetcher = options.fetcher ?? fetch;
	const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
	const now = options.now ?? Date.now;
	const deadline = now() + (options.timeoutMs ?? THUMBNAIL_RUN_WAIT_MS);
	let first = true;
	while (now() < deadline) {
		// `firstAt` is the wait before the first question (a run that may be done already is asked at once).
		await sleep(first && options.firstAt !== undefined ? options.firstAt : (options.intervalMs ?? 2_500));
		first = false;
		let result: { job: ThumbnailJobView } | ThumbnailMakerFailure;
		try {
			result = await readJob(await fetcher(`${base(assetId)}?job=${encodeURIComponent(jobId)}`));
		} catch {
			continue; // one lost request does not end the wait
		}
		if (!('job' in result)) return result;
		if (result.job.status === 'done') return result;
		if (result.job.status === 'failed') return { code: result.job.error?.code ?? 'CAPTURE_FAILED' };
	}
	return { code: 'CAPTURE_FAILED' };
}

/**
 * Sends one chosen option file through the normal thumbnail upload
 * (POST /api/upload, type=thumbnail), which checks WebP, 750 x 995 and 300 KB
 * again. Returns the stored URL.
 */
export async function uploadThumbnailOption(assetId: string, jobId: string, file: ThumbnailJobFile, fetcher: Fetch = fetch): Promise<string> {
	const download = await fetcher(thumbnailOptionFileUrl(assetId, jobId, file.name));
	if (!download.ok) throw new Error('The option file is no longer stored.');
	const blob = await download.blob();
	const form = new FormData();
	form.append('file', new File([blob], file.name, { type: 'image/webp' }));
	form.append('type', 'thumbnail');
	form.append('width', '750');
	form.append('height', '995');
	const upload = await fetcher('/api/upload', { method: 'POST', body: form });
	if (!upload.ok) {
		const body = (await upload.json().catch(() => ({}))) as { message?: string };
		throw new Error(body.message || 'Upload failed');
	}
	return ((await upload.json()) as { url: string }).url;
}
