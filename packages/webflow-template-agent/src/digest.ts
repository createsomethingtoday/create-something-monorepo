import { preflightModelKey } from './agent.js';
import type { Env } from './types.js';

// ── Telemetry digest + alerts (spec: docs/TEMPLATE_AGENT_TELEMETRY_SPEC.md) ──
// Scheduled handler over the webflow_template_agent_abuse Analytics Engine
// dataset. Two crons: an hourly alert scan and a daily digest (15:00 UTC).
//
// Shadow mode: when SLACK_WEBHOOK_URL is unset, alerts and digests are logged
// (visible via `wrangler tail` / Workers observability) instead of posted.
// Nothing here reads request bodies or user content — the dataset's PII
// allowlist (see telemetry.ts) means there is none to leak.

const DATASET = 'webflow_template_agent_abuse';
const SQL_ENDPOINT = 'https://api.cloudflare.com/client/v4/accounts';

export const ALERT_SCAN_CRON = '5 * * * *';
export const DAILY_DIGEST_CRON = '0 15 * * *';

interface EventCounts {
  [type: string]: number;
}

interface WindowStats {
  counts: EventCounts;
  /** USD spent on settled turns in the window. */
  settledUsd: number;
  /** Denial counts by reason (blob2), e.g. { daily_budget: 51 }. */
  denialReasons: Record<string, number>;
}

export interface AlertFinding {
  rule: string;
  /** Counts and status codes only: this text is published in the snapshot. */
  message: string;
  /** `outage` = visitors cannot complete a turn. Readers page a person for it. */
  severity: 'outage' | 'warning';
  /** KV cooldown key suffix; one post per key per cooldown window. */
  dedupeKey: string;
  cooldownSeconds: number;
}

// ── Analytics Engine SQL ──────────────────────────────────────────────────────

async function aeQuery(env: Env, sql: string, fetcher: typeof fetch): Promise<Array<Record<string, string>>> {
  const accountId = env.CF_ACCOUNT_ID ?? '9645bd52e640b8a4f40a3a55ff1dd75a';
  const response = await fetcher(`${SQL_ENDPOINT}/${accountId}/analytics_engine/sql`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.CF_ANALYTICS_API_TOKEN ?? ''}` },
    body: `${sql} FORMAT JSON`,
  });
  if (!response.ok) {
    throw new Error(`Analytics Engine SQL failed: ${response.status}`);
  }
  const payload = (await response.json()) as { data?: Array<Record<string, string>> };
  return payload.data ?? [];
}

export async function fetchWindowStats(env: Env, hours: number, fetcher: typeof fetch): Promise<WindowStats> {
  // AE SQL quirks (verified against the live dataset): every projection needs
  // an explicit alias, and counts must be weighted by _sample_interval.
  const rows = await aeQuery(
    env,
    `SELECT blob1 AS type, blob2 AS reason, SUM(_sample_interval) AS n, SUM(double1 * _sample_interval) AS micro_usd FROM ${DATASET} WHERE timestamp > NOW() - INTERVAL '${hours}' HOUR GROUP BY type, reason`,
    fetcher,
  );

  const stats: WindowStats = { counts: {}, settledUsd: 0, denialReasons: {} };
  for (const row of rows) {
    const type = row.type ?? '';
    const n = Number(row.n ?? 0);
    stats.counts[type] = (stats.counts[type] ?? 0) + n;
    if (type === 'turn_settled') stats.settledUsd += Number(row.micro_usd ?? 0) / 1e6;
    if (type === 'turn_denied' && row.reason) {
      stats.denialReasons[row.reason] = (stats.denialReasons[row.reason] ?? 0) + n;
    }
  }
  return stats;
}

// ── Alert rules (A1–A5; thresholds calibrated in the spec) ───────────────────

export function evaluateAlerts(last24h: WindowStats, last6h: WindowStats, last1h: WindowStats, env: Env): AlertFinding[] {
  const findings: AlertFinding[] = [];
  const dailyBudgetUsd = Number(env.DAILY_BUDGET_MICRO_USD ?? '40000000') / 1e6;

  const turns24 = (last24h.counts.turn_settled ?? 0) + (last24h.counts.turn_failed ?? 0);
  if (turns24 === 0) {
    findings.push({
      rule: 'A1 zero-traffic',
      message: 'No agent turns in the trailing 24h — chat down, removed from page, or session mint broken.',
      severity: 'outage',
      dedupeKey: 'a1',
      cooldownSeconds: 24 * 3600,
    });
  }

  const settled6 = last6h.counts.turn_settled ?? 0;
  const failed6 = last6h.counts.turn_failed ?? 0;
  const total6 = settled6 + failed6;
  if (total6 >= 5 && failed6 / total6 > 0.2) {
    findings.push({
      rule: 'A2 error-rate',
      message: `Turn failure rate ${Math.round((failed6 / total6) * 100)}% over 6h (${failed6}/${total6}).`,
      severity: 'warning',
      dedupeKey: 'a2',
      cooldownSeconds: 6 * 3600,
    });
  }

  for (const [reason, count] of Object.entries(last1h.denialReasons)) {
    if (count > 0) {
      findings.push({
        rule: 'A3 turn-denials',
        message: `${count} turn(s) denied in the last hour (reason: ${reason}) — users are being refused.`,
        severity: 'warning',
        dedupeKey: `a3:${reason}`,
        cooldownSeconds: 6 * 3600,
      });
    }
  }

  if (last24h.settledUsd > dailyBudgetUsd * 0.8) {
    findings.push({
      rule: 'A4 spend',
      message: `Trailing-24h spend $${last24h.settledUsd.toFixed(2)} exceeds 80% of the $${dailyBudgetUsd.toFixed(0)}/day budget.`,
      severity: 'warning',
      dedupeKey: 'a4',
      cooldownSeconds: 24 * 3600,
    });
  }

  const rejected1h = last1h.counts.session_rejected ?? 0;
  if (rejected1h > 50) {
    findings.push({
      rule: 'A5 session-rejections',
      message: `${rejected1h} session rejections in the last hour — bot pressure or Turnstile misconfiguration.`,
      severity: 'warning',
      dedupeKey: 'a5',
      cooldownSeconds: 6 * 3600,
    });
  }

  // The 2026-10-30 outage: every turn failed or was denied for two weeks while
  // visitors kept arriving. A2 can miss that in a quiet 6h window.
  const settled24 = last24h.counts.turn_settled ?? 0;
  const failed24 = last24h.counts.turn_failed ?? 0;
  const denied24 = Object.values(last24h.denialReasons).reduce((a, b) => a + b, 0);
  if (settled24 === 0 && failed24 + denied24 >= 3) {
    findings.push({
      rule: 'A7 no-completed-turns',
      message: `No turn completed in the trailing 24h, but ${failed24} failed and ${denied24} were denied. The finder is down for visitors.`,
      severity: 'outage',
      dedupeKey: 'a7',
      cooldownSeconds: 6 * 3600,
    });
  }

  return findings;
}

// A8: the model API refuses the Worker's key (revoked, or its credit is used),
// so no turn can start. Found with OpenRouter's free key route, without waiting
// for a visitor. The request shape is checked at deploy, where it can change.
// The reason goes to the log only.
export async function preflightFinding(env: Env, fetcher: typeof fetch): Promise<AlertFinding | null> {
  const preflight = await preflightModelKey(env, fetcher);
  if (preflight.state !== 'rejected') return null;
  console.log(`[telemetry] request preflight rejected: ${preflight.status} ${preflight.detail ?? ''}`);
  return {
    rule: 'A8 request-preflight',
    message: `The model API rejects the finder's request (HTTP ${preflight.status}). No turn can start until this is fixed.`,
    severity: 'outage',
    dedupeKey: 'a8',
    cooldownSeconds: 6 * 3600,
  };
}

// ── Digest ────────────────────────────────────────────────────────────────────

export function buildDigest(last24h: WindowStats, prev7dDailyAvg: WindowStats, env: Env): string {
  const dailyBudgetUsd = Number(env.DAILY_BUDGET_MICRO_USD ?? '40000000') / 1e6;
  const turns = last24h.counts.turn_settled ?? 0;
  const failed = last24h.counts.turn_failed ?? 0;
  const denied = Object.values(last24h.denialReasons).reduce((a, b) => a + b, 0);
  const avgTurns = (prev7dDailyAvg.counts.turn_settled ?? 0) / 7;
  const delta = avgTurns > 0 ? Math.round(((turns - avgTurns) / avgTurns) * 100) : 0;
  const errorRate = turns + failed > 0 ? ((failed / (turns + failed)) * 100).toFixed(1) : '0.0';

  const lines = [
    `*Template Chat* — trailing 24h (vs 7-day avg)`,
    `Turns: ${turns} (${delta >= 0 ? '+' : ''}${delta}%) · Sessions minted: ${last24h.counts.session_minted ?? 0} · Denied: ${denied}${denied > 0 ? ` (${Object.entries(last24h.denialReasons).map(([r, n]) => `${r}: ${n}`).join(', ')})` : ''}`,
    `Errors: ${failed} (${errorRate}%)`,
    `Spend: $${last24h.settledUsd.toFixed(2)} of $${dailyBudgetUsd.toFixed(0)}`,
    `⚠ Client-side Amplitude tracking degraded since 2026-07-21 — server-side numbers above are authoritative.`,
  ];
  return lines.join('\n');
}

// ── Delivery ──────────────────────────────────────────────────────────────────

async function deliver(env: Env, text: string, fetcher: typeof fetch): Promise<void> {
  if (!env.SLACK_WEBHOOK_URL) {
    // Shadow mode: observable via `wrangler tail` and Workers Logs.
    console.log(`[telemetry shadow] ${text}`);
    return;
  }
  await fetcher(env.SLACK_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
}

async function underCooldown(env: Env, key: string): Promise<boolean> {
  const value = await env.ALERT_STATE?.get(`alert:${key}`);
  return typeof value === 'string';
}

async function markFired(env: Env, key: string, ttlSeconds: number): Promise<void> {
  // KV minimum TTL is 60s.
  await env.ALERT_STATE?.put(`alert:${key}`, new Date().toISOString(), { expirationTtl: Math.max(60, ttlSeconds) });
}

// ── Read-only summary (for the Slack digest routine) ─────────────────────────
// Aggregate numbers only — same PII posture as the dataset itself. Consumed by
// the scheduled Claude routine that posts the daily digest to Slack, which
// cannot hold Cloudflare credentials of its own.

export interface TelemetrySummary {
  generated_at: string;
  window_24h: {
    turns_settled: number;
    turns_failed: number;
    turns_denied: Record<string, number>;
    sessions_minted: number;
    sessions_rejected: number;
    spend_usd: number;
  };
  window_7d: {
    turns_settled: number;
    turns_failed: number;
    spend_usd: number;
  };
  daily_budget_usd: number;
  /** Findings active when the summary was built. Empty = nothing to report. */
  alerts: Array<Pick<AlertFinding, 'rule' | 'message' | 'severity'>>;
}

export async function buildSummary(env: Env, now: Date, fetcher: typeof fetch): Promise<TelemetrySummary> {
  const [last24h, last7d, last6h, last1h, preflight] = await Promise.all([
    fetchWindowStats(env, 24, fetcher),
    fetchWindowStats(env, 7 * 24, fetcher),
    fetchWindowStats(env, 6, fetcher),
    fetchWindowStats(env, 1, fetcher),
    preflightFinding(env, fetcher),
  ]);
  const findings = [...evaluateAlerts(last24h, last6h, last1h, env), ...(preflight ? [preflight] : [])];
  return summaryFrom(last24h, last7d, now, env, findings);
}

export function summaryFrom(
  last24h: WindowStats,
  last7d: WindowStats,
  now: Date,
  env: Env,
  findings: AlertFinding[] = [],
): TelemetrySummary {
  return {
    generated_at: now.toISOString(),
    window_24h: {
      turns_settled: last24h.counts.turn_settled ?? 0,
      turns_failed: last24h.counts.turn_failed ?? 0,
      turns_denied: last24h.denialReasons,
      sessions_minted: last24h.counts.session_minted ?? 0,
      sessions_rejected: last24h.counts.session_rejected ?? 0,
      spend_usd: Number(last24h.settledUsd.toFixed(4)),
    },
    window_7d: {
      turns_settled: last7d.counts.turn_settled ?? 0,
      turns_failed: last7d.counts.turn_failed ?? 0,
      spend_usd: Number(last7d.settledUsd.toFixed(4)),
    },
    daily_budget_usd: Number(env.DAILY_BUDGET_MICRO_USD ?? '40000000') / 1e6,
    alerts: findings.map(({ rule, message, severity }) => ({ rule, message, severity })),
  };
}

// Optional aggregate snapshot for readers without Analytics Engine access.
// GitHub failure must not delay the existing hourly alert path.
const SNAPSHOT_PATH = 'summary.json';
const DEFAULT_SNAPSHOT_REPO = 'createsomethingtoday/template-chat-telemetry';

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function publishSnapshot(
  env: Env,
  summary: TelemetrySummary,
  fetcher: typeof fetch,
): Promise<boolean> {
  if (!env.GITHUB_SNAPSHOT_TOKEN) {
    console.log('[telemetry] GITHUB_SNAPSHOT_TOKEN not configured; skipping snapshot publish.');
    return false;
  }
  const repo = env.GITHUB_SNAPSHOT_REPO ?? DEFAULT_SNAPSHOT_REPO;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error('Invalid snapshot repository');
  }
  const endpoint = `https://api.github.com/repos/${repo}/contents/${SNAPSHOT_PATH}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${env.GITHUB_SNAPSHOT_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'webflow-template-agent-telemetry',
  };

  // Updating an existing file requires its current blob sha; a 404 means the
  // file does not exist yet, which is a create rather than an error.
  const head = await fetcher(endpoint, { headers, signal: AbortSignal.timeout(10_000) });
  if (!head.ok && head.status !== 404) throw new Error(`Snapshot read failed: ${head.status}`);
  const sha = head.ok ? ((await head.json()) as { sha?: string }).sha : undefined;
  if (head.ok && (typeof sha !== 'string' || !sha.trim())) {
    throw new Error('Snapshot read omitted blob SHA');
  }

  const response = await fetcher(endpoint, {
    method: 'PUT',
    signal: AbortSignal.timeout(10_000),
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `telemetry snapshot ${summary.generated_at}`,
      content: toBase64(`${JSON.stringify(summary)}\n`),
      ...(sha ? { sha } : {}),
    }),
  });
  if (!response.ok) {
    throw new Error(`Snapshot publish failed: ${response.status}`);
  }
  return true;
}

// Constant-time comparison so the read key can't be probed byte-by-byte.
export function keysEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ── Scheduled entry point ─────────────────────────────────────────────────────

export async function runScheduled(event: ScheduledController, env: Env, fetcher: typeof fetch = fetch): Promise<void> {
  if (!env.CF_ANALYTICS_API_TOKEN) {
    console.log('[telemetry] CF_ANALYTICS_API_TOKEN not configured; skipping scheduled telemetry.');
    return;
  }

  if (event.cron === DAILY_DIGEST_CRON) {
    const [last24h, last7d] = await Promise.all([
      fetchWindowStats(env, 24, fetcher),
      fetchWindowStats(env, 7 * 24, fetcher),
    ]);
    await deliver(env, buildDigest(last24h, last7d, env), fetcher);
    return;
  }

  // Complete the existing alert scan before optional snapshot work.
  const [last24h, last6h, last1h] = await Promise.all([
    fetchWindowStats(env, 24, fetcher),
    fetchWindowStats(env, 6, fetcher),
    fetchWindowStats(env, 1, fetcher),
  ]);
  const findings = evaluateAlerts(last24h, last6h, last1h, env);
  const report = async (finding: AlertFinding) => {
    if (await underCooldown(env, finding.dedupeKey)) return;
    await deliver(env, `:rotating_light: *${finding.rule}* — ${finding.message}`, fetcher);
    await markFired(env, finding.dedupeKey, finding.cooldownSeconds);
  };
  for (const finding of findings) await report(finding);

  // After the dataset alerts, so a slow model API cannot delay them.
  const preflight = await preflightFinding(env, fetcher);
  if (preflight) {
    findings.push(preflight);
    await report(preflight);
  }

  if (!env.GITHUB_SNAPSHOT_TOKEN) return;
  try {
    const snapshotFetcher: typeof fetch = (input, init) =>
      fetcher(input, { ...init, signal: AbortSignal.timeout(10_000) });
    const last7d = await fetchWindowStats(env, 7 * 24, snapshotFetcher);
    await publishSnapshot(env, summaryFrom(last24h, last7d, new Date(), env, findings), fetcher);
  } catch (error) {
    console.log(`[telemetry] snapshot publish failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
