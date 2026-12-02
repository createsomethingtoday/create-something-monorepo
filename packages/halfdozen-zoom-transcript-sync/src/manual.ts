import { publicationPlan } from './publication-plan';
import { atOrAfter } from './rollout';
import type { TranscriptCandidate } from './types';
import { parseTranscript } from './zoom';

/**
 * Operator-supplied transcripts for meetings the configured Zoom account cannot
 * discover. They share the ledger, queue, Notion writer and readiness checks.
 * Only the transcript source differs: D1 instead of a Zoom download.
 */
export const MANUAL_KEY_PREFIX = 'manual-meeting:';
// D1 caps one string at 2,000,000 bytes. One row holds the whole body.
export const MANUAL_MAX_BYTES = 1024 * 1024;
// Inside Notion's title and URL property limits, so the writer never truncates or refuses them.
const TITLE_MAX = 200;
const SOURCE_URL_MAX = 1000;
export const MANUAL_SCHEMA = `CREATE TABLE IF NOT EXISTS manual_transcripts (
    dedup_key TEXT PRIMARY KEY, body TEXT NOT NULL, received_at TEXT NOT NULL
  )`;

export class ManualInputError extends Error {
  constructor(message: string, readonly status: 400 | 409 = 400) { super(message); }
}

export function isManualKey(canonicalMeetingKey: string): boolean {
  return canonicalMeetingKey.startsWith(MANUAL_KEY_PREFIX);
}

/** Validate at the door with the checks the queue consumer will apply later. */
export async function manualCandidate(
  input: unknown, cutoff: string,
): Promise<{ candidate: TranscriptCandidate; transcript: string }> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ManualInputError('Body must be a JSON object');
  const { title, startTime, sourceUrl, transcript } = input as Record<string, unknown>;

  const meetingTitle = typeof title === 'string' ? title.replace(/\s+/g, ' ').trim() : '';
  if (!meetingTitle || meetingTitle.length > TITLE_MAX || /[\u0000-\u001f\u007f]/.test(meetingTitle)) {
    throw new ManualInputError(`title is required: at most ${TITLE_MAX} characters, no control characters`);
  }

  // The rollout gate's strict instant format. A date alone fails closed.
  if (typeof startTime !== 'string' || !atOrAfter(startTime, '1970-01-01T00:00:00.000Z')) {
    throw new ManualInputError('startTime must be an ISO 8601 instant with a zone, for example 2026-01-31T15:00:00Z');
  }
  if (Date.parse(startTime) > Date.now()) throw new ManualInputError('startTime is in the future');
  if (!atOrAfter(startTime, cutoff)) throw new ManualInputError('startTime is outside the forward-only rollout boundary', 409);
  const start = new Date(startTime).toISOString();

  let source: URL;
  try { source = new URL(typeof sourceUrl === 'string' ? sourceUrl.trim() : ''); }
  catch { throw new ManualInputError('sourceUrl must be an https URL that identifies the meeting'); }
  if (source.protocol !== 'https:') throw new ManualInputError('sourceUrl must be an https URL that identifies the meeting');
  // The link is written to the ledger and to the page's Source URL. Keep secrets out of both.
  if (source.username || source.password || source.searchParams.has('pwd')) {
    throw new ManualInputError('sourceUrl must not carry credentials or a passcode (pwd)');
  }
  source.hash = '';
  if (source.href.length > SOURCE_URL_MAX) throw new ManualInputError(`sourceUrl is too long (at most ${SOURCE_URL_MAX} characters)`);

  if (typeof transcript !== 'string' || !transcript.trim()) throw new ManualInputError('transcript is required');
  if (new TextEncoder().encode(transcript).byteLength > MANUAL_MAX_BYTES) {
    throw new ManualInputError(`transcript exceeds the ${MANUAL_MAX_BYTES}-byte manual budget`);
  }
  // SQLite text can end at a NUL; refuse it so the stored original stays exact.
  if (transcript.includes('\u0000')) throw new ManualInputError('transcript contains a NUL character');
  const extension = transcript.trimStart().startsWith('WEBVTT') ? 'vtt' : 'txt';
  try {
    await publicationPlan(parseTranscript(transcript, extension), null, false);
  } catch (error) {
    throw new ManualInputError(`transcript cannot be published: ${error instanceof Error ? error.message : String(error)}`);
  }

  // Source link plus start instant is the identity. A repeat post corrects the same item.
  const canonicalMeetingKey = `${MANUAL_KEY_PREFIX}${encodeURIComponent(source.href)}:${encodeURIComponent(start)}`;
  return {
    transcript,
    candidate: {
      dedupKey: `${canonicalMeetingKey}::manual`,
      canonicalMeetingKey,
      meetingId: null,
      meetingUuid: null,
      meetingTitle,
      meetingDate: start.slice(0, 10),
      startTime: start,
      // The occurrence fragment stops title/date matching from adopting another meeting's page.
      sourceUrl: `${source.href}#occurrence=${encodeURIComponent(start)}`,
      originalSourceUrl: source.href,
      transcriptDownloadUrl: 'manual://d1/manual_transcripts',
      transcriptFileId: 'manual',
      transcriptFileType: 'MANUAL',
      transcriptFileExtension: extension,
      hostId: null,
    },
  };
}

export async function storeManualTranscript(db: D1Database, dedupKey: string, body: string): Promise<void> {
  await db.prepare(`INSERT INTO manual_transcripts (dedup_key, body, received_at) VALUES (?, ?, ?)
    ON CONFLICT(dedup_key) DO UPDATE SET body = excluded.body, received_at = excluded.received_at`)
    .bind(dedupKey, body, new Date().toISOString()).run();
}

export async function readManualTranscript(db: D1Database, dedupKey: string): Promise<string> {
  const row = await db.prepare('SELECT body FROM manual_transcripts WHERE dedup_key = ?')
    .bind(dedupKey).first<{ body: string }>();
  if (!row) throw new Error(`No stored manual transcript for ${dedupKey}`);
  return row.body;
}
