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
const SECRET_KEY_NAME = /^(password|passwd|pwd|passcode|passwort|pw|pin|secret|client[ _-]?secret|secret[ _-]?key|api[ _-]?key|apikey|(?:access|refresh)[ _-]?token|token|otp|2fa[ _-]?code|private[ _-]?key|test[ _-]?login)$/i;
/** `pass` alone is a word too ("pass: yes"), so it is a secret key only when an object or an array sits under it. */
const CONTAINER_KEY_NAME = /^pass$/i;
const LOGIN_KEY_NAME = /^login$/i;
const ENV_SECRET_WORD = /(SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY)/;
/** An environment-style name such as `STRIPE_SECRET_KEY`. Two linear tests, not one pattern with two open runs. */
const isEnvSecretName = (name: string) => /^[A-Z0-9_]+$/.test(name) && ENV_SECRET_WORD.test(name);

export const MASKED_VALUE = '[masked: a value is present]';

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

/**
 * A pattern mask for free text: it keeps the label and hides the value after it. It is a pattern
 * mask and it cannot find every credential in free text: a password with no label, a label this
 * list lacks, a secret split over lines or words, or one written in prose passes. Prose such as
 * "tokens in URLs" has no separator and never matches. For the second group of
 * labels the value must be 6 or more characters from the set below, so "token: see section 3"
 * stays; "token: refreshing" is masked. We kept the rule simple and chose to over-mask.
 * Every pattern is linear: a label match is followed by one separator and one value, a repeated
 * group holds only alternatives that start with different characters, and every open-ended run
 * is bounded or ends the match, so a long string of adversarial text costs a few passes.
 * Zero-width characters are stripped before matching, and the original text returns when nothing matched.
 */
const LABEL_START = '(?<![A-Za-z0-9])';
// Markdown and HTML around a label or a value: **bold**, __bold__, `code`, <b>, </strong>.
const TAG = '<\\/?(?:b|i|u|em|strong|code|pre|tt|kbd|span|p|br|div|mark|small|font|td|th|li)\\s?\\/?>';
const MARK = `(?:[*_\`]|${TAG})`;
const SEPARATOR = `((?:${MARK}|["']|\\s)*[:=：](?:${MARK}|\\s)*)`;
// "password is X" and "password - X" only for the labels that are rarely prose on their own.
const WORD_SEPARATOR = `((?:${MARK}|["']|\\s)*[:=：](?:${MARK}|\\s)*|\\s+is\\s+|\\s+-\\s+)`;
// A value that is already masked stays as it is, so masking twice does not break JSON.
// The value never starts with a character the gap before it could take, so a shorter gap finds no other value.
const VALUE = `(?![*_\`]|${TAG})(?!["']?\\[masked)("[^"]*"|'[^']*'|\\S+)`;
const PAIR_TAIL = '(?:\\s+/\\s+\\S+)?';
const PASSWORD_TEXT = new RegExp(
  `${LABEL_START}(password|passwort|passwd|pwd|passcode)${WORD_SEPARATOR}${VALUE}${PAIR_TAIL}`,
  'gi',
);
const SHORT_PASSWORD_TEXT = new RegExp(`${LABEL_START}(pass|pin|pw|credentials|creds)${SEPARATOR}${VALUE}${PAIR_TAIL}`, 'gi');
const SECRET_TEXT = new RegExp(
  `${LABEL_START}(api[ _-]?key|apikey|client[ _-]?secret|secret[ _-]?key|secret|access[ _-]?token|token|otp|2fa[ _-]?code)${SEPARATOR}(?!\\[masked)[A-Za-z0-9_\\-.~+/=]{6,}`,
  'gi',
);
// "login: user / secret" and "login: user:secret": the user name stays, the part after the separator goes.
const LOGIN_TEXT = new RegExp(`${LABEL_START}(login)${SEPARATOR}([^\\s/:]+\\s*(?:/|:(?!//))\\s*)(?!\\[masked)\\S+`, 'gi');
// "password for demo is X", "password for the test account: X": up to 5 words after "for".
const PASSWORD_FOR_TEXT = new RegExp(
  `${LABEL_START}(password|passwort|passwd|pwd|passcode)(\\s+for(?:\\s+[A-Za-z0-9_.'-]{1,30}){1,5}(?:\\s*[:=：]\\s*|\\s+is\\s+))${VALUE}${PAIR_TAIL}`,
  'gi',
);
// "pass is X", and "pw X" only for a token of 6 or more characters that holds a digit or a symbol.
const PASS_IS_TEXT = new RegExp(`${LABEL_START}(pass)(\\s+is\\s+)(?!\\[masked)(\\S{4,})`, 'gi');
const PW_SPACE_TEXT = new RegExp(`${LABEL_START}(pwd|pw)( )(?!\\[masked)(?=\\S*[^\\sA-Za-z])(\\S{6,})`, 'gi');
// STRIPE_SECRET_KEY=X, API_TOKEN: X. The name is read as one run and judged by a second test in the replacer.
const ENV_TEXT = new RegExp(`(?<![A-Za-z0-9_])([A-Z0-9_]{4,})${SEPARATOR}${VALUE}`, 'g');
// https://user:X@host
const URL_USERINFO_TEXT = /(\b[A-Za-z][A-Za-z0-9+.-]{1,15}:\/\/[^\s:@/]{1,100}:)(?!\[masked)[^\s@/]{1,200}(?=@)/g;
// Authorization: Bearer X, Authorization: Basic X. The scheme stays. A scheme followed by a mask is left alone.
const AUTHORIZATION_TEXT = new RegExp(
  `${LABEL_START}(Authorization${SEPARATOR}(?:(?:Basic|Bearer|Digest|Token)\\s+)?)(?!\\[masked)(?!(?:Basic|Bearer|Digest|Token)\\s+["']?\\[masked)\\S+`,
  'gi',
);
const BEARER_TEXT = /(?<![A-Za-z0-9])(Bearer\s+)(?!\[masked)[A-Za-z0-9._~+/=-]{16,}/gi;
// Values with no label: a JSON Web Token, and tokens that begin with a known prefix.
const JWT_TEXT = /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const PREFIX_TOKEN_TEXT =
  /(?<![A-Za-z0-9])(?:sk-[A-Za-z0-9_-]{8,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{8,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[bpar]-[A-Za-z0-9-]{10,}|AKIA[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{35})/g;
// A private key block: the body is bounded, so a header with no end costs a bounded read.
const PRIVATE_KEY_TEXT = /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[A-Za-z0-9+/=\s]{0,10000}(?:-----END [A-Z ]{0,30}PRIVATE KEY-----)?/g;
// | Password | X |  (a table row; the value is the cell after the label cell)
const TABLE_LABEL = '(?:password|passwort|passwd|pwd|passcode|pass|pw|pin|otp|secret|token|api[ _-]?key|apikey|client[ _-]?secret|secret[ _-]?key|access[ _-]?token|credentials?|creds)';
const TABLE_TEXT = new RegExp(`(\\|(?:[ \\t]|${MARK})*${TABLE_LABEL}(?:[ \\t]|${MARK})*\\|(?:[ \\t]|${MARK})*)(?!\\[masked)([^|\\n \\t][^|\\n]{0,500})`, 'gi');

const MASK = '[masked]';
const LINE_LABEL = /^[ \t*_`#>|-]*(?:password|passwort|passwd|pwd|passcode|pw|pin|secret|token|api[ _-]?key)[ \t*_`:]*$/i;
const LINE_TOKEN = /^([ \t]*)(\S{1,200})([ \t]*)$/;
const LINE_INTRO = /\b(?:login|credentials?|account|test user)\b/i;
const LINE_PAIR = /^([ \t]*(?:[-*•][ \t]+)?[^\s/:]{1,60}[ \t]*(?:\/|:(?!\/\/))[ \t]*)(\S{1,200})([ \t]*)$/;
const MAX_LINE = 300;

/**
 * Two shapes that need the line before: a label alone on its line with the value alone on the next,
 * and a `user / X` or `user:X` line after a line that says login, credentials, account or test user.
 * One pass over the lines, and a line longer than MAX_LINE is skipped.
 */
function maskLines(text: string): string {
  if (!text.includes('\n')) return text;
  const lines = text.split('\n');
  for (let i = 1; i < lines.length; i += 1) {
    const prev = lines[i - 1]!.replace(/\r$/, '');
    const line = lines[i]!.replace(/\r$/, '');
    if (prev.length > MAX_LINE || line.length > MAX_LINE || line.includes(MASK)) continue;
    const cr = lines[i]!.endsWith('\r') ? '\r' : '';
    const alone = LINE_LABEL.test(prev) ? LINE_TOKEN.exec(line) : null;
    if (alone) {
      lines[i] = `${alone[1]}${MASK}${alone[3]}${cr}`;
      continue;
    }
    const pair = LINE_INTRO.test(prev) ? LINE_PAIR.exec(line) : null;
    if (pair) lines[i] = `${pair[1]}${MASK}${pair[3]}${cr}`;
  }
  return lines.join('\n');
}

export function maskCredentialText(text: string): string {
  const clean = text.replace(ZERO_WIDTH, '');
  const keepLabel = (_match: string, label: string, separator: string) => `${label}${separator}${MASK}`;
  const masked = maskLines(
    clean
      .replace(PRIVATE_KEY_TEXT, MASK)
      .replace(JWT_TEXT, MASK)
      .replace(PREFIX_TOKEN_TEXT, MASK)
      .replace(URL_USERINFO_TEXT, (_match, head: string) => `${head}${MASK}`)
      .replace(AUTHORIZATION_TEXT, (_match, head: string) => `${head}${MASK}`)
      .replace(BEARER_TEXT, (_match, label: string) => `${label}${MASK}`)
      .replace(PASSWORD_FOR_TEXT, keepLabel)
      .replace(PASSWORD_TEXT, keepLabel)
      .replace(SHORT_PASSWORD_TEXT, keepLabel)
      .replace(SECRET_TEXT, keepLabel)
      .replace(PASS_IS_TEXT, keepLabel)
      .replace(PW_SPACE_TEXT, keepLabel)
      .replace(ENV_TEXT, (match: string, name: string, separator: string, value: string) =>
        // Like the label lists above: a short value after a secret-type name stays, "SECRET_KEY: abc12".
        isEnvSecretName(name) && (value.length >= 6 || /PASS(WOR)?D/.test(name)) ? `${name}${separator}${MASK}` : match,
      )
      .replace(TABLE_TEXT, (_match, head: string, cell: string) => `${head}${MASK}${cell.slice(cell.trimEnd().length)}`)
      .replace(LOGIN_TEXT, (_match, label: string, separator: string, user: string) => `${label}${separator}${user}${MASK}`),
  );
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

/** Every string under a credential key goes, whatever the shape below it; numbers and flags stay. */
function maskAllStrings(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return MASKED_VALUE;
  if (Array.isArray(value)) return value.map((child) => maskAllStrings(child, depth + 1));
  if (typeof value === 'string') return value === '' ? value : MASKED_VALUE;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, maskAllStrings(child, depth + 1)]));
}

function walk(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return MASKED_VALUE;
  if (Array.isArray(value)) return value.map((child) => walk(child, depth + 1));
  if (typeof value === 'string') return maskString(value, depth);
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    const name = key.replace(KEY_DECORATION, '').trim();
    const secretKey = SECRET_KEY_NAME.test(name) || isEnvSecretName(name);
    const container = child !== null && typeof child === 'object';
    if (isCredentialKey(key)) out[key] = isEmpty(child) ? null : MASKED_VALUE;
    else if (container && (secretKey || CONTAINER_KEY_NAME.test(name) || LOGIN_KEY_NAME.test(name))) out[key] = maskAllStrings(child, depth + 1);
    else if (typeof child === 'string' && child !== '' && secretKey) out[key] = MASKED_VALUE;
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
