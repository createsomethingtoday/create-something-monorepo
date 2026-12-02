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

/**
 * A pattern mask for free text: it keeps the label and hides the value after it. It cannot find
 * every credential in free text (a password with no label, or a label this list lacks, passes).
 * Prose such as "tokens in URLs" has no separator and never matches. For the second group of
 * labels the value must be 6 or more characters from the set below, so "token: see section 3"
 * stays; "token: refreshing" is masked. We kept the rule simple and chose to over-mask.
 */
const LABEL_START = '(?<![A-Za-z0-9])';
const SEPARATOR = '(["\']?\\s*[:=]\\s*)';
const PASSWORD_TEXT = new RegExp(
  `${LABEL_START}(password|passwd|pwd|passcode|pass|pin)${SEPARATOR}("[^"]*"|'[^']*'|\\S+)`,
  'gi',
);
const SECRET_TEXT = new RegExp(
  `${LABEL_START}(api[ _-]?key|apikey|client[ _-]?secret|secret|access[ _-]?token|token|otp|2fa[ _-]?code)${SEPARATOR}[A-Za-z0-9_\\-.~+/=]{6,}`,
  'gi',
);

export function maskCredentialText(text: string): string {
  const keepLabel = (_match: string, label: string, separator: string) => `${label}${separator}[masked]`;
  return text.replace(PASSWORD_TEXT, keepLabel).replace(SECRET_TEXT, keepLabel);
}

export function maskCredentials<T>(value: T): T {
  return walk(value) as T;
}

function walk(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(walk);
  if (typeof value === 'string') return maskCredentialText(value);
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
