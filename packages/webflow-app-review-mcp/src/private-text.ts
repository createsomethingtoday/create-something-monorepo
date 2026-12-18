import { FIELD_IDS } from './schema.js';
import type { TextResult } from './credentials-mask.js';

/**
 * Text that a developer writes only for the review team. A bot profile never gets this text. It gets
 * a flag that says text is present. A pattern mask cannot find every way to type a login, so these
 * fields do not go through a mask at all.
 *
 * Two places hold such text:
 * - the notes field of the asset (the mapped key `notes` and the Airtable field id of that field);
 * - the scopes field of the asset (the mapped key `scopesText` and the Airtable field id of that field):
 *   the developer's reason for each scope, written on the submission form for the review team;
 * - a comment whose author is not on the review team: a Zendesk comment whose author role is not
 *   `agent` or `admin`, and a review comment whose author role is not `reviewer`. The file names and
 *   the addresses of its attachments go too. A comment with no readable author counts.
 * - an internal note on a ticket (a Zendesk comment that is not public). A person on the review team
 *   can paste there what a developer sent on another channel.
 *
 * What stays: published listing text (descriptions, the feature list, alt text), text that the review
 * team writes, and URLs. The credentials mask reads all of them. The credentials field is masked
 * whole by key in the credentials mask.
 */
export const PRIVATE_TEXT_KEYS: readonly string[] = ['notes', FIELD_IDS.assets.notes, 'scopesText', FIELD_IDS.assets.scopesText];

const PRIVATE_KEY_SET = new Set(PRIVATE_TEXT_KEYS.map((key) => key.toLowerCase()));
// Airtable field names can carry an emoji prefix and characters that show nothing.
const KEY_DECORATION = /[\p{Extended_Pictographic}\p{Cf}͏︀-️]/gu;
// `notes`, `creatorNotes`, `developer_notes`, `notesToReviewer`, `notes for the review team`. Not `hold_notes`,
// `decision_notes` or `note`: the review team writes those.
const PRIVATE_KEY_NAME = /^(?:(?:creator|developer|submission|testing|test)[ _-]?)?notes(?:[ _-]?(?:to|for)[ _-]?(?:the[ _-]?)?review(?:er|ers)?(?:[ _-]?team)?)?$/i;
const STAFF_ROLE = /^(?:agent|admin)$/i;
// A hint for the reader of the flag, not a control: the text is withheld with or without these words.
const SIGN_IN_WORDS = /(?<![a-z])(?:log[ -]?[io]n|sign[ -]?[io]n|pass(?:word|code|phrase)?s?|pwd?|credentials?|creds|user ?name|account|otp|2fa|token|api[ _-]?key|secret)(?![a-z])/i;
const MAX_DEPTH = 40;

export const WITHHELD_PREFIX = '[withheld from a bot profile:';

/** The flag that takes the place of the text: its length, and whether it holds a sign-in word. */
export function withheldFlag(text: string): string {
  return `${WITHHELD_PREFIX} text is present, ${text.length} characters, sign-in words ${SIGN_IN_WORDS.test(text) ? 'yes' : 'no'}]`;
}

function isPrivateKey(key: string): boolean {
  return PRIVATE_KEY_SET.has(key.toLowerCase()) || PRIVATE_KEY_NAME.test(key.replace(KEY_DECORATION, '').trim());
}

// The exact flag, and nothing more. Text that only starts like a flag is text: it is withheld.
const WITHHELD_FLAG = /^\[withheld from a bot profile: text is present, \d{1,12} characters, sign-in words (?:yes|no)\]$/;

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && !WITHHELD_FLAG.test(value);
}

/**
 * True when the record is a comment that a bot must not read: one that the review team did not write, or an
 * internal note. A record is a comment when it has a text key (`body`, `html_body`, `content`, ...) and an `authorRole`
 * or `author` key. A comment with no readable role counts. A record with a text key and neither author key is not a
 * comment (a request echo, a docs page).
 */
function isOutsideComment(record: Record<string, unknown>): boolean {
  if (!Object.keys(record).some((key) => COMMENT_TEXT_KEY.test(plainKey(key)))) return false;
  const roleKey = Object.keys(record).find((key) => plainKey(key) === 'authorrole');
  if (roleKey !== undefined) {
    const role = record[roleKey];
    return !(typeof role === 'string' && role.trim().toLowerCase() === 'reviewer');
  }
  if (!('author' in record)) return false;
  if (record.isPublic === false) return true;
  const author = record.author;
  if (author === null || typeof author !== 'object' || Array.isArray(author)) return true;
  const role = (author as Record<string, unknown>).role;
  return !(typeof role === 'string' && STAFF_ROLE.test(role.trim()));
}

/** A key name with no case and no separator: `html_body`, `htmlBody` and `HTML Body` are one name. */
const plainKey = (key: string): string => key.replace(/[_\s-]/g, '').toLowerCase();

/** A key under which a comment holds its text: `body`, `bodyHtml`, `html_body`, `plain_body`, `content`, `text`, ... */
const COMMENT_TEXT_KEY = /body|html|plain|content|text|comment|message|description|note/;

/** The keys of a comment that hold no text of its author. Every other key of a withheld comment becomes a flag. */
const COMMENT_KEPT_KEYS = new Set([
  'id', 'createdat', 'editedat', 'releasedat', 'ispublic', 'visibility', 'resolution', 'author', 'authorrole', 'authoremail',
  'parentid', 'assetref', 'versionref', 'rubricref', 'attachments',
  // The compact row of app_review_search_comments: ids, the kind and the send time hold no text of the author.
  'versionid', 'assetid', 'kind', 'sentat',
]);

/** One record of the Admin listing check (`{ field, message }`). The server writes it, so it is not private text. */
function isCheckNote(record: Record<string, unknown>): boolean {
  const keys = Object.keys(record);
  return keys.length === 2 && typeof record.field === 'string' && typeof record.message === 'string';
}

/** Every text inside a private value becomes a flag: a string, a list, or a record with the text under any key. */
function withholdDeep(value: unknown, depth: number): unknown {
  if (hasText(value)) return withheldFlag(value);
  if (depth > MAX_DEPTH) return value === null || typeof value !== 'object' ? value : withheldFlag(JSON.stringify(value));
  if (Array.isArray(value)) return value.map((item) => withholdDeep(item, depth + 1));
  if (value === null || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  if (isCheckNote(record)) return walk(record, depth + 1);
  return Object.fromEntries(Object.entries(record).map(([key, child]) => [key, withholdDeep(child, depth + 1)]));
}

function walk(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return value;
  if (Array.isArray(value)) return value.map((child) => walk(child, depth + 1));
  if (typeof value === 'string') {
    // A string that is itself JSON is read as JSON, so a record inside a string is treated like any other record.
    const trimmed = value.trimStart();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const parsed: unknown = JSON.parse(value);
        const changed = walk(parsed, depth + 1);
        return JSON.stringify(changed) === JSON.stringify(parsed) ? value : JSON.stringify(changed);
      } catch {
        return value;
      }
    }
    return value;
  }
  if (value === null || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  const outside = isOutsideComment(record);
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(record)) {
    // A private key: a text, a list of texts (a lookup field) or a record that holds the text. The records of an Admin
    // listing check stay.
    if (isPrivateKey(key)) out[key] = withholdDeep(child, depth + 1);
    else if (outside && key === 'attachments' && Array.isArray(child)) {
      out[key] = child.map((item) =>
        item !== null && typeof item === 'object' ? { ...(item as Record<string, unknown>), fileName: null, url: null } : null,
      );
    }
    // A withheld comment keeps only the keys that hold no text of its author. The text can be under `body`, `html_body`,
    // `plain_body` or a key that this file does not know.
    else if (outside && !COMMENT_KEPT_KEYS.has(plainKey(key))) out[key] = withholdDeep(child, depth + 1);
    else out[key] = walk(child, depth + 1);
  }
  return out;
}

/** The value with each private text replaced by its flag. A value with no private text comes back with equal content. */
export function withholdPrivateText<T>(value: T): T {
  return walk(value, 0) as T;
}

function withholdTextItem(text: string): string {
  try {
    // A byte order mark before the JSON does not stop the read.
    const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    const changed = withholdPrivateText(parsed);
    return JSON.stringify(changed) === JSON.stringify(parsed) ? text : JSON.stringify(changed, null, text.includes('\n') ? 2 : undefined);
  } catch {
    // Text that is not JSON has no keys to read. The credentials mask reads it next.
    return text;
  }
}

/** A tool result for a bot profile: private text is replaced in each text item, in an embedded resource and in `structuredContent`. */
export function withholdToolResult<T extends TextResult>(result: T): T {
  const out: TextResult = { ...result };
  if (result.structuredContent !== undefined) out.structuredContent = withholdPrivateText(result.structuredContent);
  if (Array.isArray(result.content)) {
    out.content = result.content.map((item) => {
      if (item.type === 'text' && typeof item.text === 'string') return { ...item, text: withholdTextItem(item.text) };
      const embedded = item.resource as { text?: unknown } | undefined;
      if (item.type === 'resource' && embedded && typeof embedded.text === 'string') {
        return { ...item, resource: { ...embedded, text: withholdTextItem(embedded.text) } };
      }
      return item;
    });
  }
  return out as T;
}
