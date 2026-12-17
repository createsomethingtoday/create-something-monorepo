import { AirtableClientError } from './airtable.js';
import { readSubmissionGateStatus, type SubmissionGateReport } from './submission-gate.js';

export const DEFAULT_WEBFLOW_VALIDATION_WORKER_URL = 'https://validation-worker.createsomething.workers.dev/validate';
export const DEFAULT_GSAP_VALIDATION_WORKER_URL = 'https://gsap-validation-worker.createsomething.workers.dev/validateGsap';

export const PUBLISHED_SITE_VALIDATION_CHECKS = ['webflow_way', 'gsap_custom_code'] as const;

export type PublishedSiteValidationCheck = (typeof PUBLISHED_SITE_VALIDATION_CHECKS)[number];

export interface ValidationToolConfig {
  webflowValidationWorkerUrl?: string;
  gsapValidationWorkerUrl?: string;
  /** Lookup of the stored Validator result, for the submission gate status. */
  validatorResultUrl?: string;
  /** Shared read key (the validation worker's VALIDATOR_READ_KEY). Optional until the worker enforces the access check. */
  validatorReadKey?: string;
  /** Shared caller key (the GSAP worker's GSAP_CALLER_KEY). Sent only to the GSAP worker, so its start limit does not count reviewer runs, which all leave from one address. Not set = no key is sent. */
  gsapCallerKey?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}

/** The validation settings both entry points (stdio and Workers) read from their environment. One place, so neither forgets one. */
export function validationConfigFromEnv(env: Record<string, string | undefined>): Pick<ValidationToolConfig, 'webflowValidationWorkerUrl' | 'gsapValidationWorkerUrl' | 'validatorReadKey' | 'gsapCallerKey' | 'timeoutMs'> {
  return {
    webflowValidationWorkerUrl: env.WEBFLOW_TEMPLATE_VALIDATION_WORKER_URL,
    gsapValidationWorkerUrl: env.GSAP_VALIDATION_WORKER_URL,
    validatorReadKey: env.VALIDATOR_READ_KEY,
    gsapCallerKey: env.GSAP_CALLER_KEY,
    timeoutMs: env.TEMPLATE_REVIEW_VALIDATION_TIMEOUT_MS ? Number(env.TEMPLATE_REVIEW_VALIDATION_TIMEOUT_MS) : undefined,
  };
}

export interface PublishedSiteValidationInput {
  published_url: string;
  page_slugs?: string[];
  checks?: PublishedSiteValidationCheck[];
  max_pages?: number;
  include_raw?: boolean;
  /**
   * The template's Webflow preview link, read from the asset record by the
   * server. A caller never passes it. The validation worker uses it only for
   * the unused styles check, and accepts only a preview.webflow.com link.
   */
  preview_url?: string;
}

const PREVIEW_LINK = /^https:\/\/preview\.webflow\.com\/preview\/[a-z0-9][a-z0-9-]*\/?\?(?:[^#]*&)?preview=[0-9a-f]{32}(?:[&#]|$)/;

/**
 * The asset's preview link, when the asset is the template at `publishedUrl`.
 * An asset record for another site, or a value that is not a Webflow preview
 * link, gives `undefined`, and the validation runs without it.
 */
export function previewLinkForValidation(asset: { websiteUrl?: string; previewSiteUrl?: string } | null | undefined, publishedUrl: string): string | undefined {
  const host = (value: string | undefined) => {
    try {
      return new URL(value ?? '').hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      return undefined;
    }
  };
  const preview = asset?.previewSiteUrl?.trim();
  if (!preview || !PREVIEW_LINK.test(preview)) return undefined;
  const publishedHost = host(publishedUrl);
  return publishedHost && host(asset?.websiteUrl) === publishedHost ? preview : undefined;
}

type JsonRecord = Record<string, unknown>;

const DEFAULT_MAX_PAGES = 25;
const DEFAULT_TIMEOUT_MS = 45_000;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function booleanValue(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function compactIssue(value: unknown) {
  const issue = asRecord(value);
  if (!issue) return null;
  return {
    ...(stringValue(issue.id) ? { id: stringValue(issue.id) } : {}),
    ...(stringValue(issue.category) ? { category: stringValue(issue.category) } : {}),
    ...(stringValue(issue.severity) ? { severity: stringValue(issue.severity) } : {}),
    ...(stringValue(issue.message) ? { message: stringValue(issue.message) } : {}),
    ...(stringValue(issue.description) ? { description: stringValue(issue.description) } : {}),
    ...(stringValue(issue.howToFix) ? { howToFix: stringValue(issue.howToFix) } : {}),
    ...(issue.details !== undefined ? { details: issue.details } : {}),
  };
}

function compactFlaggedCode(value: unknown) {
  const issue = asRecord(value);
  if (!issue) return null;
  return {
    ...(stringValue(issue.message) ? { message: stringValue(issue.message) } : {}),
    ...(stringValue(issue.policy) ? { policy: stringValue(issue.policy) } : {}),
    ...(Array.isArray(issue.flaggedCode) ? { flaggedCode: issue.flaggedCode.slice(0, 5) } : {}),
  };
}

function sum(values: Array<number | undefined>) {
  return values.reduce<number>((total, value) => total + (value ?? 0), 0);
}

export function normalizePublicHttpsUrl(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new AirtableClientError('INVALID_PUBLISHED_URL', 'Provide a valid published URL.', 400, {
      published_url: value,
    });
  }

  if (parsed.protocol !== 'https:') {
    throw new AirtableClientError('INVALID_PUBLISHED_URL', 'Published-site validation requires an https URL.', 400, {
      published_url: value,
    });
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname === '::1' ||
    hostname.endsWith('.local') ||
    /^127\./.test(hostname) ||
    /^10\./.test(hostname) ||
    /^192\.168\./.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)
  ) {
    throw new AirtableClientError('INVALID_PUBLISHED_URL', 'Published-site validation only accepts public https URLs.', 400, {
      published_url: value,
    });
  }

  parsed.hash = '';
  return parsed.toString();
}

function normalizeChecks(checks?: PublishedSiteValidationCheck[]): PublishedSiteValidationCheck[] {
  if (!checks || checks.length === 0) return [...PUBLISHED_SITE_VALIDATION_CHECKS];
  return [...new Set(checks)];
}

function validationErrorPayload(error: unknown) {
  if (error instanceof AirtableClientError) {
    return {
      code: error.code,
      message: error.message,
      status: error.status ?? 500,
      details: error.details,
    };
  }
  if (error instanceof Error) {
    return {
      code: error.name === 'AbortError' ? 'VALIDATION_TIMEOUT' : 'VALIDATION_FAILED',
      message: error.name === 'AbortError' ? 'Published-site validation timed out.' : error.message,
      status: 500,
    };
  }
  return {
    code: 'VALIDATION_FAILED',
    message: String(error),
    status: 500,
  };
}

async function postJson(
  endpoint: string,
  payload: JsonRecord,
  timeoutMs: number,
  fetcher: typeof fetch,
  extraHeaders: Record<string, string> = {},
): Promise<JsonRecord> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...extraHeaders,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const text = await response.text();
    let data: unknown = null;
    try {
      data = text ? (JSON.parse(text) as unknown) : null;
    } catch {
      data = null;
    }
    const record = asRecord(data);

    if (!response.ok) {
      throw new AirtableClientError('VALIDATION_WORKER_HTTP_ERROR', `Validation worker returned HTTP ${response.status}.`, response.status, {
        endpoint,
        response: record ?? text,
      });
    }

    if (!record) {
      throw new AirtableClientError('VALIDATION_WORKER_INVALID_RESPONSE', 'Validation worker returned a non-JSON response.', 502, {
        endpoint,
      });
    }

    return record;
  } finally {
    clearTimeout(timeout);
  }
}

function summarizeWebflowWayValidation(data: JsonRecord, includeRaw: boolean) {
  const analysis = asRecord(data.analysis) ?? {};
  const categories = ['assets', 'content', 'accessibility', 'interactions'].map((key) => {
    const category = asRecord(analysis[key]) ?? {};
    const issues = asArray(category.issues).map(compactIssue).filter(Boolean).slice(0, 25);
    const stats = asRecord(category.stats) ?? {};
    const pages = asArray(category.pages);
    const assets = asArray(category.assets);

    return {
      key,
      issueCount: asArray(category.issues).length,
      errorCount: asArray(category.issues).filter((issue) => asRecord(issue)?.severity === 'error').length,
      warningCount: asArray(category.issues).filter((issue) => asRecord(issue)?.severity === 'warning').length,
      stats,
      ...(pages.length > 0 ? { pagesAnalyzed: pages.length } : {}),
      ...(assets.length > 0 ? { assetsAnalyzed: assets.length } : {}),
      sampleIssues: issues,
    };
  });

  return {
    ok: true,
    source: 'webflow-template-validation-worker',
    unusedStylesEvidence: unusedStylesEvidence(analysis),
    coverage: ['content', 'assets', 'accessibility', 'legacy_ix2_interactions'],
    summary: asRecord(data.summary) ?? {},
    categories,
    ...(includeRaw ? { raw: data } : {}),
  };
}

function summarizeGsapValidation(data: JsonRecord, includeRaw: boolean) {
  const pageResults = asArray(data.pageResults).map((page) => asRecord(page)).filter((page): page is JsonRecord => Boolean(page));
  const siteResults = asRecord(data.siteResults);
  const crawlStats = asRecord(data.crawlStats);
  const pageCount = numberValue(siteResults?.pageCount) ?? numberValue(data.totalPagesFound) ?? pageResults.length;
  const analyzedCount = numberValue(siteResults?.analyzedCount) ?? numberValue(data.validatedPages) ?? pageResults.filter((page) => page.success !== false).length;
  const passedCount = numberValue(siteResults?.passedCount) ?? numberValue(data.passedPages) ?? pageResults.filter((page) => page.success !== false && page.passed === true).length;
  const failedCount =
    numberValue(siteResults?.failedCount) ??
    numberValue(data.failedPages) ??
    pageResults.filter((page) => page.success === false || page.passed === false).length;
  const incomplete = booleanValue(siteResults?.incomplete) ?? booleanValue(data.crawlIncomplete) ?? booleanValue(crawlStats?.partial) ?? false;

  const pageSummaries = pageResults.slice(0, 25).map((page) => {
    const summary = asRecord(page.summary) ?? {};
    const details = asRecord(page.details) ?? {};
    const flaggedCode = asArray(details.flaggedCode).map(compactFlaggedCode).filter(Boolean).slice(0, 10);
    const securityRisks = asArray(details.securityRisks).map(compactFlaggedCode).filter(Boolean).slice(0, 10);
    return {
      url: stringValue(page.url),
      title: stringValue(page.title),
      success: page.success !== false,
      passed: booleanValue(page.passed),
      error: stringValue(page.error),
      summary: {
        scriptCount: numberValue(summary.scriptCount),
        styleCount: numberValue(summary.styleCount),
        externalScriptCount: numberValue(summary.externalScriptCount),
        validGsapCount: numberValue(summary.validGsapCount),
        allowedCustomCodeCount: numberValue(summary.allowedCustomCodeCount),
        flaggedCodeCount: numberValue(summary.flaggedCodeCount) ?? numberValue(page.flaggedCodeCount),
        securityRiskCount: numberValue(summary.securityRiskCount),
        legacyIx2Detected: booleanValue(summary.legacyIx2Detected),
        legacyIx2Count: numberValue(summary.legacyIx2Count),
        unicornStudioDetected: booleanValue(summary.unicornStudioDetected),
        unicornStudioCount: numberValue(summary.unicornStudioCount),
      },
      flaggedCode,
      securityRisks,
    };
  });

  const flaggedCodeCount = sum(pageSummaries.map((page) => page.summary.flaggedCodeCount));
  const securityRiskCount = sum(pageSummaries.map((page) => page.summary.securityRiskCount));
  const legacyIx2Count = sum(pageSummaries.map((page) => page.summary.legacyIx2Count));
  const unicornStudioCount = sum(pageSummaries.map((page) => page.summary.unicornStudioCount));

  return {
    ok: true,
    source: 'gsap-validation-worker',
    coverage: ['custom_code', 'gsap_usage', 'legacy_ix2_interactions', 'unicorn_studio_embeds', 'security_risk_patterns'],
    passed: data.passed === true,
    siteResults: {
      pageCount,
      analyzedCount,
      passedCount,
      failedCount,
      incomplete,
      passRate: numberValue(siteResults?.passRate) ?? numberValue(data.passRate),
    },
    detections: {
      gsapDetected: pageSummaries.some((page) => (page.summary.validGsapCount ?? 0) > 0),
      flaggedCodeCount,
      securityRiskCount,
      legacyIx2Detected: pageSummaries.some((page) => page.summary.legacyIx2Detected === true) || legacyIx2Count > 0,
      legacyIx2Count,
      unicornStudioDetected: pageSummaries.some((page) => page.summary.unicornStudioDetected === true) || unicornStudioCount > 0,
      unicornStudioCount,
    },
    pages: pageSummaries,
    ...(stringValue(data.error) ? { error: stringValue(data.error) } : {}),
    ...(includeRaw ? { raw: data } : {}),
  };
}

async function runWebflowWayValidation(
  publishedUrl: string,
  pageSlugs: string[] | undefined,
  maxPages: number,
  includeRaw: boolean,
  config: Required<Pick<ValidationToolConfig, 'webflowValidationWorkerUrl' | 'timeoutMs' | 'fetcher'>>,
  previewUrl?: string,
) {
  const data = await postJson(
    config.webflowValidationWorkerUrl,
    {
      siteUrl: publishedUrl,
      designerData: {
        components: [],
        styles: [],
        pages: [],
        assets: [],
      },
      ...(pageSlugs && pageSlugs.length > 0 ? { pageSlugs } : {}),
      options: {
        maxPages,
        ...(previewUrl ? { previewUrl } : {}),
      },
    },
    config.timeoutMs,
    config.fetcher,
  );

  return summarizeWebflowWayValidation(data, includeRaw);
}

async function runGsapValidation(
  publishedUrl: string,
  maxPages: number,
  includeRaw: boolean,
  config: Required<Pick<ValidationToolConfig, 'gsapValidationWorkerUrl' | 'timeoutMs' | 'fetcher'>> & Pick<ValidationToolConfig, 'gsapCallerKey'>,
) {
  const data = await postJson(
    config.gsapValidationWorkerUrl,
    {
      url: publishedUrl,
      maxDepth: 10,
      maxPages,
    },
    config.timeoutMs,
    config.fetcher,
    config.gsapCallerKey ? { 'X-Gsap-Caller-Key': config.gsapCallerKey } : {},
  );

  return summarizeGsapValidation(data, includeRaw);
}

export interface UnusedStylesEvidence {
  kind: 'finding' | 'not_counted_note' | 'preview_link_unusable' | 'none';
  /** The worker's own message for a preview link it could not use. */
  message?: string;
}

/**
 * What the worker result shows about the unused styles check. The worker returns no execution flag: it adds an
 * issue only when the Designer list has a style to report (unused-styles) or a style it leaves out
 * (unused-styles-not-counted), both with details.source "designer", or a note that the preview link is unusable.
 * A clean list adds nothing, which looks the same as a check that did not run.
 */
export function unusedStylesEvidence(analysis: JsonRecord): UnusedStylesEvidence {
  const issues = Object.values(analysis).flatMap((category) => asArray(asRecord(category)?.issues)).map(asRecord).filter((issue): issue is JsonRecord => Boolean(issue));
  const designerIssue = (id: string) => issues.find((issue) => issue.id === id && asRecord(issue.details)?.source === 'designer');
  if (designerIssue('unused-styles')) return { kind: 'finding' };
  if (designerIssue('unused-styles-not-counted')) return { kind: 'not_counted_note' };
  const unusable = issues.find((issue) => issue.id === 'unused-styles-preview-link-expired' || issue.id === 'unused-styles-preview-link-invalid');
  if (unusable) return { kind: 'preview_link_unusable', ...(stringValue(unusable.message) ? { message: stringValue(unusable.message) } : {}) };
  return { kind: 'none' };
}

/**
 * The explicit "unused styles check ran" answer of a validation run. ran is true only when the worker result
 * shows that the check executed; otherwise ran is false and status says why (not_requested, no_preview_link,
 * worker_failed, preview_link_unusable) or not_confirmed (a successful run with no evidence: the preview link
 * may have expired, the Designer data may not have loaded, or the list was clean and the worker reports nothing).
 */
export function unusedStylesCheckState(
  previewUrl: string | undefined,
  checks: readonly string[],
  results: Partial<Record<string, unknown>>,
): { ran: boolean; status: 'ran' | 'not_confirmed' | 'not_requested' | 'no_preview_link' | 'worker_failed' | 'preview_link_unusable'; reason: string } {
  if (!previewUrl) return { ran: false, status: 'no_preview_link', reason: 'No preview link was passed, so the Designer data behind it was not read. Pass asset_id so the server can read the preview link on the asset record.' };
  if (!checks.includes('webflow_way')) return { ran: false, status: 'not_requested', reason: 'The webflow_way check was not requested; the unused styles check is part of it.' };
  const webflowWay = results.webflow_way as { ok?: boolean; error?: unknown; unusedStylesEvidence?: UnusedStylesEvidence } | undefined;
  if (!webflowWay || webflowWay.ok === false || webflowWay.error !== undefined) return { ran: false, status: 'worker_failed', reason: 'The webflow_way check failed, so the unused styles check did not complete.' };
  const evidence = webflowWay.unusedStylesEvidence;
  if (evidence?.kind === 'finding') return { ran: true, status: 'ran', reason: 'The worker result has an unused styles finding that comes from the Designer data.' };
  if (evidence?.kind === 'not_counted_note') return { ran: true, status: 'ran', reason: 'The worker result lists Designer styles that it does not count as unused, so the check executed and no style is counted.' };
  if (evidence?.kind === 'preview_link_unusable') return { ran: false, status: 'preview_link_unusable', reason: evidence.message ?? 'The worker could not use the preview link.' };
  return {
    ran: false,
    status: 'not_confirmed',
    reason: 'Not confirmed: the webflow_way run succeeded, but its result has no unused styles evidence. The preview link may have expired or the Designer data may not have loaded, or the list was empty (the worker reports nothing for an empty list). Do not read this as a clean site.',
  };
}

export async function runPublishedSiteValidation(input: PublishedSiteValidationInput, config: ValidationToolConfig = {}) {
  const publishedUrl = normalizePublicHttpsUrl(input.published_url);
  const checks = normalizeChecks(input.checks);
  const maxPages = input.max_pages ?? DEFAULT_MAX_PAGES;
  const includeRaw = input.include_raw === true;
  const fetcher = config.fetcher ?? fetch;
  const timeoutMs = typeof config.timeoutMs === 'number' && Number.isFinite(config.timeoutMs) && config.timeoutMs > 0 ? config.timeoutMs : DEFAULT_TIMEOUT_MS;

  const webflowValidationWorkerUrl = config.webflowValidationWorkerUrl ?? DEFAULT_WEBFLOW_VALIDATION_WORKER_URL;
  const gsapValidationWorkerUrl = config.gsapValidationWorkerUrl ?? DEFAULT_GSAP_VALIDATION_WORKER_URL;

  const results: Partial<Record<PublishedSiteValidationCheck, unknown>> = {};
  let submissionGate: SubmissionGateReport | undefined;

  await Promise.all([
    readSubmissionGateStatus(publishedUrl, { validatorResultUrl: config.validatorResultUrl, validatorReadKey: config.validatorReadKey, fetcher }).then((report) => {
      submissionGate = report;
    }),
    ...checks.map(async (check) => {
      try {
        if (check === 'webflow_way') {
          results[check] = await runWebflowWayValidation(publishedUrl, input.page_slugs, maxPages, includeRaw, {
            webflowValidationWorkerUrl,
            timeoutMs,
            fetcher,
          }, input.preview_url);
          return;
        }
        results[check] = await runGsapValidation(publishedUrl, maxPages, includeRaw, {
          gsapValidationWorkerUrl,
          gsapCallerKey: config.gsapCallerKey,
          timeoutMs,
          fetcher,
        });
      } catch (error) {
        results[check] = {
          ok: false,
          source: check === 'webflow_way' ? 'webflow-template-validation-worker' : 'gsap-validation-worker',
          error: validationErrorPayload(error),
        };
      }
    }),
  ]);

  return {
    publishedUrl,
    maxPages,
    checksRequested: checks,
    evidenceQuality: 'Partial published-site validator evidence. Useful for review triage and concrete feedback, not a final Designer/manual decision.',
    rubricCoverage: 'partial_published_site_validation',
    // Read this first: a stale, failed or missing pass means the template did not pass the gate in the state under review.
    submissionGate,
    // Whether the unused styles check was part of this run. It needs the preview link of the asset record; a run
    // without it did not check unused styles, which is not the same as no unused styles.
    unusedStylesCheck: unusedStylesCheckState(input.preview_url, checks, results),
    caveats: [
      input.preview_url
        ? 'The unused styles finding (id unused-styles) comes from the Designer site data behind the preview link on the asset record. Any counted style is an error. The count leaves out the styles that a script or an interaction of the template adds in the browser (is-open, is-active) and a class that the default text of a component property uses: details.designerUnusedStyles is the Designer "Clean up" list, details.unusedStyles is the counted list, and details.removedStyles names each style that is not counted, with the rule and the script call. A style with the rule creator-stated is one that the creator stated with a keep-style comment in the custom code; the check did not verify it, so name each one to the reviewer (details.creatorStated has the accepted and the refused comments). A finding with id unused-styles-not-counted is a note, not a defect. The Designer list here can be shorter than the list in the Designer. No other check uses Designer or Preview data. No unused styles finding is not proof of a clean site.'
        : 'No Designer API data, Preview URL, or Designer-only checks are used. Unused styles are not checked: pass asset_id so the server can read the preview link on the asset record.',
      'No Airtable writes or review status changes are performed.',
      'Accessibility coverage is limited to validator-detectable published-site signals; visual contrast and manual keyboard review still need reviewer judgment.',
      'Lorem/placeholder findings are review evidence, not automatic blockers; request changes only when the evidence points to authored customer-facing placeholder content.',
      'Alt-text findings should be treated as actionable only for editable content images/icons; generated Webflow video fallback/poster assets and intentionally decorative empty-alt images are not creator-fixable missing-alt failures.',
      'A missing or 404 /sitemap.xml is not a template requirement: unhosted *.webflow.io demos have no Site plan, so Webflow does not serve the auto-generated sitemap. Do not cite it as a finding.',
      'GSAP/custom-code validation currently requires a public .webflow.io published URL.',
    ],
    results,
  };
}
