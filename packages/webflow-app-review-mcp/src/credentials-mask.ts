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

/**
 * Airtable field names can carry an emoji prefix and spaces. After those and zero-width characters
 * are stripped, a key that reads "credential(s)", optionally with a "test" prefix or a "note"
 * suffix, is a credentials key (`testCredentials`, `test_credentials`, `credentialsNote`).
 */
const CREDENTIAL_KEY_NAME = /^(test[ _-]?)?credentials?([ _-]?note)?$/i;
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;
const KEY_DECORATION = /[\p{Extended_Pictographic}\uFE0E\uFE0F\u200B-\u200D\u2060\uFEFF]/gu;

function isCredentialKey(key: string): boolean {
  return CREDENTIAL_KEY_SET.has(key.toLowerCase()) || CREDENTIAL_KEY_NAME.test(key.replace(KEY_DECORATION, '').trim());
}

/** A key that is itself a secret label: a string under it is a secret, as in `{ "password": "..." }`. */
const SECRET_KEY_NAME = /^(password|passwd|pwd|passcode|passwort|pw|pin|secret|client[ _-]?secret|secret[ _-]?key|api[ _-]?key|apikey|access[ _-]?token|token|otp|2fa[ _-]?code)$/i;
const LOGIN_KEY_NAME = /^login$/i;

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
 * Every pattern is linear: a label match is followed by one separator and one value, and no
 * group repeats another group, so a long string of adversarial text costs one pass.
 * Zero-width characters are stripped before matching, and the original text returns when nothing matched.
 */
const LABEL_START = '(?<![A-Za-z0-9])';
const SEPARATOR = '(["\']?\\s*[:=\uFF1A]\\s*)';
// "password is X" and "password - X" only for the labels that are rarely prose on their own.
const WORD_SEPARATOR = '(["\']?\\s*[:=\uFF1A]\\s*|\\s+is\\s+|\\s+-\\s+)';
// A value that is already masked stays as it is, so masking twice does not break JSON.
const VALUE = '(?!["\']?\\[masked)("[^"]*"|\'[^\']*\'|\\S+)';
const PAIR_TAIL = '(?:\\s+/\\s+\\S+)?';
const PASSWORD_TEXT = new RegExp(
  `${LABEL_START}(password|passwort|passwd|pwd|passcode)${WORD_SEPARATOR}${VALUE}${PAIR_TAIL}`,
  'gi',
);
const SHORT_PASSWORD_TEXT = new RegExp(`${LABEL_START}(pass|pin|pw|credentials|creds)${SEPARATOR}${VALUE}${PAIR_TAIL}`, 'gi');
const SECRET_TEXT = new RegExp(
  `${LABEL_START}(api[ _-]?key|apikey|client[ _-]?secret|secret[ _-]?key|secret|access[ _-]?token|token|otp|2fa[ _-]?code)${SEPARATOR}[A-Za-z0-9_\\-.~+/=]{6,}`,
  'gi',
);
// "login: user / secret": the user name stays, the part after the slash goes.
const LOGIN_TEXT = new RegExp(`${LABEL_START}(login)${SEPARATOR}([^\\s/]+\\s*/\\s*)\\S+`, 'gi');

export function maskCredentialText(text: string): string {
  const clean = text.replace(ZERO_WIDTH, '');
  const keepLabel = (_match: string, label: string, separator: string) => `${label}${separator}[masked]`;
  const masked = clean
    .replace(PASSWORD_TEXT, keepLabel)
    .replace(SHORT_PASSWORD_TEXT, keepLabel)
    .replace(SECRET_TEXT, keepLabel)
    .replace(LOGIN_TEXT, (_match, label: string, separator: string, user: string) => `${label}${separator}${user}[masked]`);
  return masked === clean ? text : masked;
}

/** Deeper than any real answer: the part below is hidden as one value. */
const MAX_DEPTH = 64;

export function maskCredentials<T>(value: T): T {
  return walk(value, 0) as T;
}

/** A string that is itself JSON is parsed, masked and written again; any other string gets the text mask. */
function maskString(text: string, depth: number): string {
  const trimmed = text.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(text);
      const masked = maskCredentialText(JSON.stringify(walk(parsed, depth + 1)));
      // Text that holds nothing to hide keeps its own spacing.
      return masked === JSON.stringify(parsed) ? text : masked;
    } catch {
      // Not JSON, or too deep to walk: the text mask below is the fallback.
    }
  }
  return maskCredentialText(text);
}

function walk(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return MASKED_VALUE;
  if (Array.isArray(value)) return value.map((child) => walk(child, depth + 1));
  if (typeof value === 'string') return maskString(value, depth);
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    const name = key.replace(KEY_DECORATION, '').trim();
    if (isCredentialKey(key)) out[key] = isEmpty(child) ? null : MASKED_VALUE;
    else if (typeof child === 'string' && child !== '' && SECRET_KEY_NAME.test(name)) out[key] = MASKED_VALUE;
    else if (typeof child === 'string' && LOGIN_KEY_NAME.test(name)) out[key] = walk(maskCredentialText(`login: ${child}`).slice('login: '.length), depth + 1);
    else out[key] = walk(child, depth + 1);
  }
  return out;
}

export interface TextResult {
  content?: Array<{ type: string; text?: string; [key: string]: unknown }>;
  structuredContent?: unknown;
  [key: string]: unknown;
}

/** One text item: JSON is masked by key and by value and keeps its spacing; any other text gets the text mask. */
export function maskTextItem(text: string): string {
  try {
    return JSON.stringify(maskCredentials(JSON.parse(text)), null, text.includes('\n') ? 2 : undefined);
  } catch {
    return maskCredentialText(text);
  }
}

/**
 * Masks a tool result: every text item (JSON by key and value, other text by pattern), the text of
 * an embedded resource, and `structuredContent`. Items that carry no text pass unchanged.
 */
export function maskToolResult<T extends TextResult>(result: T): T {
  const out: TextResult = { ...result };
  if (result.structuredContent !== undefined) out.structuredContent = maskCredentials(result.structuredContent);
  if (Array.isArray(result.content)) {
    out.content = result.content.map((item) => {
      if (item.type === 'text' && typeof item.text === 'string') return { ...item, text: maskTextItem(item.text) };
      const embedded = item.resource as { text?: unknown } | undefined;
      if (item.type === 'resource' && embedded && typeof embedded.text === 'string') {
        return { ...item, resource: { ...embedded, text: maskTextItem(embedded.text) } };
      }
      return item;
    });
  }
  return out as T;
}

/** Masks the text of every part of a resource answer. */
export function maskResourceResult<T extends { contents?: Array<{ text?: unknown; [key: string]: unknown }> }>(result: T): T {
  if (!Array.isArray(result.contents)) return result;
  return {
    ...result,
    contents: result.contents.map((part) => (typeof part.text === 'string' ? { ...part, text: maskTextItem(part.text) } : part)),
  };
}
