import { CONFIRMED_VERSION_FIELDS, TABLE_IDS } from './schema.js';

/**
 * The options of the single and multiple select fields, read from the Airtable base schema at run time.
 * They are never kept in this package: the base is the only source, so a choice added or removed there is
 * seen here after the cache expires. If the token cannot read the schema, the answer says so and nothing
 * is refused on that ground.
 */
export interface SelectChoice {
  id: string;
  name: string;
}

export interface SelectFieldChoices {
  table: 'assets' | 'versions' | 'releases';
  field: string;
  field_id: string;
  type: 'singleSelect' | 'multipleSelects';
  choices: SelectChoice[];
}

/** `missing_scope` only when Airtable's own error says a scope is missing; a refusal with another error is `airtable_<error type>`. */
export type SelectChoicesUnavailableReason = 'missing_scope' | 'request_failed' | 'unexpected_response' | 'field_not_found' | `airtable_${string}`;

/** The error Airtable sent, cleaned of anything that looks like a credential. */
export interface AirtableErrorDetail {
  type: string | null;
  message: string | null;
}

export type SelectChoicesResult =
  | { status: 'ok'; read_at: string; cached: boolean; fields: SelectFieldChoices[] }
  | { status: 'unavailable'; reason: SelectChoicesUnavailableReason; message: string; http_status?: number; airtable_error?: AirtableErrorDetail };

export type RejectReasonCheck =
  | { status: 'valid' }
  | { status: 'invalid'; valid_values: string[] }
  | { status: 'unavailable'; reason: SelectChoicesUnavailableReason; message: string; airtable_error?: AirtableErrorDetail };

const TABLE_KEYS: Record<string, SelectFieldChoices['table']> = {
  [TABLE_IDS.assets]: 'assets',
  [TABLE_IDS.assetVersions]: 'versions',
  [TABLE_IDS.assetReleases]: 'releases',
};

export const SELECT_CHOICES_TTL_MS = 10 * 60 * 1000;

const cache = new Map<string, { at: number; fields: SelectFieldChoices[] }>();

export function clearSelectChoicesCache(): void {
  cache.clear();
}

export function readCachedSelectChoices(baseId: string, now: number): SelectFieldChoices[] | null {
  const hit = cache.get(baseId);
  return hit && now - hit.at < SELECT_CHOICES_TTL_MS ? hit.fields : null;
}

export function storeSelectChoices(baseId: string, now: number, fields: SelectFieldChoices[]): void {
  cache.set(baseId, { at: now, fields });
}

/** The select fields of the three template tables, from an Airtable `meta/bases/{id}/tables` body; null when the body has no tables list. */
export function parseSelectChoices(body: unknown): SelectFieldChoices[] | null {
  const tables = (body as { tables?: unknown } | null)?.tables;
  if (!Array.isArray(tables)) return null;
  const fields: SelectFieldChoices[] = [];
  for (const table of tables as Array<{ id?: string; fields?: unknown }>) {
    const key = table.id ? TABLE_KEYS[table.id] : undefined;
    if (!key || !Array.isArray(table.fields)) continue;
    for (const field of table.fields as Array<{ id?: string; name?: string; type?: string; options?: { choices?: Array<{ id?: string; name?: string }> } }>) {
      if ((field.type !== 'singleSelect' && field.type !== 'multipleSelects') || !field.id || !field.name) continue;
      const choices = (field.options?.choices ?? []).filter((choice): choice is SelectChoice => typeof choice.id === 'string' && typeof choice.name === 'string').map((choice) => ({ id: choice.id, name: choice.name }));
      fields.push({ table: key, field: field.name, field_id: field.id, type: field.type, choices });
    }
  }
  return fields;
}

export const MISSING_SCOPE_MESSAGE =
  'Airtable refused the base schema read and its error names a missing scope, so the select choices are unavailable. The token this server uses needs the schema.bases:read scope on the base; until it has it, read the choices from the field in Airtable.';

const MAX_ERROR_TEXT = 300;

function cleanErrorText(value: unknown, secrets: readonly string[]): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  let text = value.trim();
  for (const secret of secrets) if (secret.length >= 8) text = text.split(secret).join('[redacted]');
  text = text.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').replace(/\bpat[A-Za-z0-9]{8,}(?:\.[A-Za-z0-9]{16,})?/g, '[redacted]');
  return text.length > MAX_ERROR_TEXT ? `${text.slice(0, MAX_ERROR_TEXT)}…` : text;
}

/** The error type and message of an Airtable error body (`{error: {type, message}}` or `{error: "TYPE"}`). */
export function readAirtableError(body: unknown, secrets: readonly string[] = []): AirtableErrorDetail {
  const error = (body as { error?: unknown } | null)?.error;
  if (typeof error === 'string') return { type: cleanErrorText(error, secrets), message: null };
  const detail = (error ?? {}) as { type?: unknown; message?: unknown };
  return { type: cleanErrorText(detail.type, secrets), message: cleanErrorText(detail.message, secrets) };
}

/** True only when Airtable's own error text says a scope is missing. A bare 401 or 403 does not. */
export function errorNamesMissingScope(detail: AirtableErrorDetail): boolean {
  return /schema\.bases:read|\bscopes?\b/i.test(`${detail.type ?? ''} ${detail.message ?? ''}`);
}

function reasonForType(status: number, type: string | null): SelectChoicesUnavailableReason {
  const slug = (type ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
  return `airtable_${slug || `http_${status}`}`;
}

/** The unavailable answer for a refused (401/403) schema read: missing_scope only when Airtable says so. */
export function refusedSelectChoices(status: number, detail: AirtableErrorDetail): Extract<SelectChoicesResult, { status: 'unavailable' }> {
  if (errorNamesMissingScope(detail)) {
    return { status: 'unavailable', reason: 'missing_scope', message: MISSING_SCOPE_MESSAGE, http_status: status, airtable_error: detail };
  }
  const what = [detail.type, detail.message].filter(Boolean).join(': ');
  return {
    status: 'unavailable',
    reason: reasonForType(status, detail.type),
    message: `Airtable refused the base schema read (HTTP ${status}${what ? `, ${what}` : ''}), so the select choices are unavailable. Airtable's error does not say that a scope is missing, so the cause is not known from this answer. Read the choices from the field in Airtable.`,
    http_status: status,
    airtable_error: detail,
  };
}

/** Compares a reject_reason with the live choices. An unavailable read never counts as invalid. */
export function checkRejectReason(result: SelectChoicesResult, value: string): RejectReasonCheck {
  if (result.status === 'unavailable') return { status: 'unavailable', reason: result.reason, message: result.message, ...(result.airtable_error ? { airtable_error: result.airtable_error } : {}) };
  const field = result.fields.find((entry) => entry.table === 'versions' && entry.field === CONFIRMED_VERSION_FIELDS.rejectReason);
  if (!field) {
    return { status: 'unavailable', reason: 'field_not_found', message: 'The base schema has no select field with the Rejection Reason name, so the choices are unavailable. Read them from the field in Airtable.' };
  }
  const valid_values = field.choices.map((choice) => choice.name);
  return valid_values.includes(value) ? { status: 'valid' } : { status: 'invalid', valid_values };
}
