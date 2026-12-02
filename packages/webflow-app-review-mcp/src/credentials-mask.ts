import { FIELD_IDS } from './schema.js';

/**
 * Every key under which a developer's test credentials can leave this server: the mapped output
 * key (`credentials` on the asset) and the Airtable field id of that field. Compared in lower case.
 */
export const CREDENTIAL_KEYS: readonly string[] = [
  'credentials',
  FIELD_IDS.assets.credentials,
];

const CREDENTIAL_KEY_SET = new Set(CREDENTIAL_KEYS.map((key) => key.toLowerCase()));

export const MASKED_VALUE = '[masked: a value is present]';

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

export function maskCredentials<T>(value: T): T {
  return walk(value) as T;
}

function walk(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(walk);
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    out[key] = CREDENTIAL_KEY_SET.has(key.toLowerCase()) ? (isEmpty(child) ? null : MASKED_VALUE) : walk(child);
  }
  return out;
}

export interface TextResult {
  content?: Array<{ type: string; text?: string }>;
  [key: string]: unknown;
}

/**
 * Masks the JSON text items of an MCP tool result. Every tool in this server answers through
 * asSuccess/asError, which always produce JSON. Text that is not JSON passes unchanged because
 * a raw credential value cannot be found in free text; profiles.test.ts fails if a tool returns it.
 */
export function maskToolResult<T extends TextResult>(result: T): T {
  if (!Array.isArray(result.content)) return result;
  return {
    ...result,
    content: result.content.map((item) => {
      if (item.type !== 'text' || typeof item.text !== 'string') return item;
      try {
        return { ...item, text: JSON.stringify(maskCredentials(JSON.parse(item.text)), null, item.text.includes('\n') ? 2 : undefined) };
      } catch {
        return item;
      }
    }),
  };
}
