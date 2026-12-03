/**
 * The automatic start for the listing edit form.
 *
 * The edit form has no validation step. The automatic run starts when the
 * edit form opens for a listing of the signed-in creator that has a published
 * webflow.io address, so the options are there when the creator reaches the
 * thumbnail fields.
 *
 * It is the same start as a press of the button (startThumbnailOptions): the
 * server reads the listing's own address, checks the owner, and the run counts
 * against the same limit (5 runs in an hour; a failed run counts).
 *
 * No second run: the server remembers the automatic run of one listing and one
 * account for one hour. While that run is going, is ready, or has failed, a new
 * opening of the edit form gets that run and starts nothing. When its result is
 * gone (after about 1 hour), the next opening starts a new run. Two openings at
 * the same moment send the same start id, which is one run for the job service.
 *
 * Off by default: THUMBNAIL_AUTO_START must be "on", and the maker must be on.
 *
 * A run that nobody looks at is not kept longer: the job service deletes its
 * result at its normal time, and the memory here ends with it.
 */

import { startThumbnailOptions, type AssetLookup, type ThumbnailJobView, type ThumbnailJobsBinding, type ThumbnailMakerEnv, type ThumbnailMakerResponse } from './thumbnail-maker';

/** The part of a KV namespace that the memory uses. */
export interface ThumbnailAutoMemory {
	get(key: string): Promise<string | null>;
	put(key: string, value: string, options: { expirationTtl: number }): Promise<void>;
}

/** How long the server remembers the automatic run of a listing: the life of a result in the job service. */
export const THUMBNAIL_AUTO_MEMORY_SECONDS = 60 * 60;
/** Two starts in this time have the same id (the job service gives the same run for the same id for 10 minutes). */
const START_ID_WINDOW_MS = 10 * 60 * 1000;

export function thumbnailAutoStartOn(env: (ThumbnailMakerEnv & { THUMBNAIL_AUTO_START?: string }) | undefined): boolean {
	return env?.THUMBNAIL_AUTO_START === 'on' && env.THUMBNAIL_MAKER === 'on' && Boolean(env.THUMBNAIL_JOBS);
}

async function sha256Hex(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The memory key of one listing and one account. It holds neither of them in readable form. */
export async function thumbnailAutoMemoryKey(assetId: string, email: string): Promise<string> {
	return `thumbnail-auto:v1:${await sha256Hex(`${email.trim().toLowerCase()}\n${assetId}`)}`;
}

/** A UUID-shaped start id for one listing, one account and one 10-minute window. */
export async function thumbnailAutoAttemptId(assetId: string, email: string, now: number): Promise<string> {
	const hex = await sha256Hex(`thumbnail-auto-start:v1\n${email.trim().toLowerCase()}\n${assetId}\n${Math.floor(now / START_ID_WINDOW_MS)}`);
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export async function autoStartThumbnailOptions(input: {
	assetId: string;
	email: string;
	airtable: AssetLookup;
	jobs: ThumbnailJobsBinding | null;
	/** True only when THUMBNAIL_AUTO_START is "on". */
	enabled: boolean;
	memory?: ThumbnailAutoMemory | null;
	now?: () => number;
}): Promise<ThumbnailMakerResponse> {
	if (!input.enabled || !input.jobs) return { status: 404, body: { ok: false, code: 'DISABLED', message: 'The automatic start is turned off.' } };
	const key = await thumbnailAutoMemoryKey(input.assetId, input.email);
	let remembered: string | null = null;
	try {
		remembered = (await input.memory?.get(key)) ?? null;
	} catch {
		remembered = null;
	}
	if (remembered && /^[0-9a-f-]{36}$/.test(remembered)) {
		// The run is read with the account: a run of another creator reads as gone.
		let job: ThumbnailJobView | null = null;
		try {
			job = await input.jobs.status({ jobId: remembered, ownerKey: input.email });
		} catch {
			return { status: 502, body: { ok: false, code: 'UNAVAILABLE', message: 'The thumbnail service did not answer.' } };
		}
		// Going, ready or failed: this is the automatic run of this hour. Nothing new starts.
		if (job) return { status: 200, body: { ok: true, job, reused: true } };
	}
	const attempt = await thumbnailAutoAttemptId(input.assetId, input.email, (input.now ?? Date.now)());
	const started = await startThumbnailOptions({ assetId: input.assetId, email: input.email, airtable: input.airtable, jobs: input.jobs, attempt });
	const job = started.body.job as ThumbnailJobView | undefined;
	if (started.status === 202 && job?.jobId) {
		try {
			await input.memory?.put(key, job.jobId, { expirationTtl: THUMBNAIL_AUTO_MEMORY_SECONDS });
		} catch {
			// Without the memory the start id still makes two openings in 10 minutes one run.
		}
	}
	return started;
}
