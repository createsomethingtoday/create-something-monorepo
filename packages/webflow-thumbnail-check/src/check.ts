import { callModel, DEFAULT_BASE_URL, ModelCallError } from './openrouter';
import { parseModelAnswer, type Finding } from './parse';
import {
  creatorWarnings,
  readPolicy,
  storedFindings,
  type CreatorWarning,
  type Policy
} from './policy';
import { PROMPT_VERSION, type ThumbnailRole } from './prompt';

/** The part of KVNamespace this service uses. */
export interface CheckStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface CheckEnv {
  THUMBNAIL_CHECK_POLICY?: string;
  /** API base URL of the model call. Default: OpenRouter. Only https is accepted. */
  THUMBNAIL_CHECK_BASE_URL?: string;
  /** The model id as the API at the base URL names it (OpenRouter: "openai/gpt-5-mini"). */
  THUMBNAIL_CHECK_MODEL?: string;
  /** "low" by default. "none" sends no reasoning field (for a model that does not reason). */
  THUMBNAIL_CHECK_REASONING_EFFORT?: string;
  THUMBNAIL_CHECK_TIMEOUT_MS?: string;
  THUMBNAIL_CHECK_MAX_IMAGE_BYTES?: string;
  THUMBNAIL_CHECK_MAX_CALLS_PER_DAY?: string;
  THUMBNAIL_CHECK_RESULT_TTL_DAYS?: string;
  OPENROUTER_API_KEY?: string;
  THUMBNAIL_CHECKS?: CheckStore;
}

export const DEFAULTS = {
  /**
   * Owner decision of 2026-11-30 after the measurement: gpt-5-mini with low
   * reasoning, through OpenRouter. The two smaller OpenAI models gave too many
   * false notes.
   */
  baseUrl: DEFAULT_BASE_URL,
  model: 'openai/gpt-5-mini',
  reasoningEffort: 'low',
  /**
   * Time budget of the model call. After it the check stops with no finding and
   * the upload continues. Measured with this model on the same 897 public thumbnails:
   * - OpenAI API, direct, 2026-11-30: median 4.4 s, 95% within 6.4 s, 99% within
   *   7.7 s. At 8 s, 892 of 897 calls finish (99.4%).
   * - Through OpenRouter (the service path), 2026-12-01: median 6.0 s, 95% within
   *   8.6 s, 99% within 10.4 s. At 8 s, 818 of 897 calls finish (91.2%); at 10 s,
   *   887 (98.9%); at 12 s, 895 (99.8%). The two runs were on different days, so
   *   part of the difference can be the provider's load.
   * Owner decision of 2026-12-01: 12 s (the callers wait at most 14 s).
   */
  timeoutMs: 12000,
  /** A thumbnail is at most 300 KB by the upload rule. A larger image is not sent. */
  maxImageBytes: 1024 * 1024,
  /** Spend guard: model calls for each UTC day. Over it, the check is skipped. */
  maxCallsPerDay: 2000,
  /** How long a stored result stays. */
  resultTtlDays: 180
} as const;

export interface CheckInput {
  bytes: ArrayBuffer;
  role: ThumbnailRole;
  templateName?: string | null;
  category?: string | null;
  /** "form" or "dashboard"; stored and logged. */
  source?: string | null;
}

export type CheckOutcome =
  | 'off'
  | 'checked'
  | 'cached'
  | 'skipped_not_webp'
  | 'skipped_too_large'
  | 'skipped_no_key'
  | 'skipped_no_store'
  | 'skipped_daily_cap'
  | 'error_timeout'
  | 'error_model'
  | 'error_empty_answer'
  | 'error_parse';

export interface StoredResult {
  sha256: string;
  promptVersion: string;
  model: string;
  role: ThumbnailRole;
  source: string | null;
  checkedAt: string;
  ms: number;
  costUsd: number | null;
  /** All kinds at or above the store threshold. For the reviewer. */
  findings: Finding[];
}

export interface CheckResponse {
  policy: Policy;
  outcome: CheckOutcome;
  sha256: string | null;
  /** Creator-facing warnings. Empty unless the policy is "creator". */
  warnings: CreatorWarning[];
}

export interface CheckDeps {
  fetchImpl?: typeof fetch;
  log?: (event: Record<string, unknown>) => void;
  now?: () => number;
}

function intSetting(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function isWebP(bytes: ArrayBuffer): boolean {
  if (bytes.byteLength < 12) return false;
  const b = new Uint8Array(bytes, 0, 12);
  return (
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  );
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < view.length; i += 0x8000) {
    binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function resultKey(model: string, sha256: string): string {
  return `r:${PROMPT_VERSION}:${model}:${sha256}`;
}

/** The newest stored result for an image hash, for the reviewer read. */
export function latestKey(sha256: string): string {
  return `latest:${sha256}`;
}

/**
 * Checks one thumbnail. It never throws and never blocks: each failure gives
 * an outcome, no warning, and one log line. The log line has no image data,
 * no template name and no key.
 */
export async function checkThumbnail(
  env: CheckEnv,
  input: CheckInput,
  deps: CheckDeps = {}
): Promise<CheckResponse> {
  const policy = readPolicy(env.THUMBNAIL_CHECK_POLICY);
  const log = deps.log ?? ((event) => console.log(JSON.stringify(event)));
  const now = deps.now ?? Date.now;
  const started = now();
  const source = input.source ? String(input.source).slice(0, 20) : null;
  let sha256: string | null = null;

  const done = (outcome: CheckOutcome, warnings: CreatorWarning[] = [], extra = {}) => {
    if (outcome !== 'off') {
      log({
        event: 'thumbnail_check',
        outcome,
        policy,
        role: input.role,
        source,
        sha256: sha256 ? sha256.slice(0, 12) : null,
        bytes: input.bytes.byteLength,
        ms: now() - started,
        warnings: warnings.map((w) => w.kind),
        ...extra
      });
    }
    return { policy, outcome, sha256, warnings };
  };

  // Off: no hash, no read of the store, no model call, no log line.
  if (policy === 'off') return done('off');

  try {
    if (!isWebP(input.bytes)) return done('skipped_not_webp');
    const maxBytes = intSetting(env.THUMBNAIL_CHECK_MAX_IMAGE_BYTES, DEFAULTS.maxImageBytes);
    if (input.bytes.byteLength > maxBytes) return done('skipped_too_large');

    const store = env.THUMBNAIL_CHECKS;
    if (!store) return done('skipped_no_store');

    const model = env.THUMBNAIL_CHECK_MODEL?.trim() || DEFAULTS.model;
    sha256 = await sha256Hex(input.bytes);
    const key = resultKey(model, sha256);

    const cachedText = await store.get(key);
    if (cachedText) {
      const cached = JSON.parse(cachedText) as StoredResult;
      return done('cached', creatorWarnings(policy, cached.findings, input.role));
    }

    const apiKey = env.OPENROUTER_API_KEY?.trim();
    if (!apiKey) return done('skipped_no_key');

    // Spend guard. KV is not atomic, so this is a soft limit.
    const dayKey = `calls:${new Date(now()).toISOString().slice(0, 10)}`;
    const calls = Number.parseInt((await store.get(dayKey)) ?? '0', 10) || 0;
    const cap = intSetting(env.THUMBNAIL_CHECK_MAX_CALLS_PER_DAY, DEFAULTS.maxCallsPerDay);
    if (calls >= cap) return done('skipped_daily_cap');
    await store.put(dayKey, String(calls + 1), { expirationTtl: 3 * 86400 });

    const timeoutMs = intSetting(env.THUMBNAIL_CHECK_TIMEOUT_MS, DEFAULTS.timeoutMs);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let answer;
    try {
      answer = await callModel({
        apiKey,
        baseUrl: env.THUMBNAIL_CHECK_BASE_URL?.trim() || DEFAULTS.baseUrl,
        model,
        imageBase64: toBase64(input.bytes),
        mimeType: 'image/webp',
        role: input.role,
        templateName: input.templateName,
        category: input.category,
        reasoningEffort: env.THUMBNAIL_CHECK_REASONING_EFFORT?.trim() || DEFAULTS.reasoningEffort,
        signal: controller.signal,
        fetchImpl: deps.fetchImpl
      });
    } catch (error) {
      if (controller.signal.aborted) return done('error_timeout', [], { model });
      // An empty answer is a failed check. It is never read as "the image is clean":
      // nothing is stored, no note goes to the creator, and the log names it.
      if (error instanceof ModelCallError && error.reason === 'empty_answer') {
        return done('error_empty_answer', [], { model, reason: 'empty answer' });
      }
      const reason = error instanceof ModelCallError ? error.message : 'fetch_failed';
      return done('error_model', [], { model, reason });
    } finally {
      clearTimeout(timer);
    }

    const parsed = parseModelAnswer(answer.text);
    if (!parsed.ok) {
      return parsed.error === 'empty'
        ? done('error_empty_answer', [], { model, reason: 'empty answer' })
        : done('error_parse', [], { model, reason: parsed.error });
    }

    const result: StoredResult = {
      sha256,
      promptVersion: PROMPT_VERSION,
      model,
      role: input.role,
      source,
      checkedAt: new Date(now()).toISOString(),
      ms: now() - started,
      costUsd: answer.costUsd,
      findings: storedFindings(parsed.findings, input.role)
    };
    const ttl = intSetting(env.THUMBNAIL_CHECK_RESULT_TTL_DAYS, DEFAULTS.resultTtlDays) * 86400;
    const text = JSON.stringify(result);
    await store.put(key, text, { expirationTtl: ttl });
    await store.put(latestKey(sha256), text, { expirationTtl: ttl });

    return done('checked', creatorWarnings(policy, result.findings, input.role), {
      model,
      kinds: result.findings.map((f) => f.kind),
      costUsd: answer.costUsd
    });
  } catch {
    // The store failed or something else did. The upload still continues.
    return done('error_model', [], { reason: 'internal' });
  }
}
