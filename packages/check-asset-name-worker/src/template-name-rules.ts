/**
 * Template name rules: two tests on a template name, as pure functions.
 *
 * 1. Category test: the name holds a Marketplace category or tag word
 *    (guideline "No Keyword Gaming" and "misspelled search terms").
 * 2. Near-name test: the name is one edit away from a live template name
 *    (guideline "Distinctiveness").
 *
 * Each finding has a `kind`. The caller decides which kinds count and what a
 * finding does (a note for the reviewer, or a block): this module has no policy.
 * The caller also supplies the labels and the live names; this module has no list.
 */

import { REAL_WORDS_NEAR_LABEL_WORDS } from './real-words-near-label-words';

export type CategoryFindingKind =
  /** A full label as a whole word or phrase: "Horizon Agency" (Agency). */
  | 'label'
  /** One word of a label with more than one word, as a whole word: "Linden Clinic" (Clinic & Pharmacy). */
  | 'word'
  /** A label word as one part of a joined name: "NorthChurch", "ResumeQ". */
  | 'joined-word'
  /** A part of the name is a label word cut short: "PharmaGo" (pharma, from pharmacy). */
  | 'truncated'
  /** A label word starts a longer coined word: "Lawency" (law). */
  | 'prefix'
  /**
   * A word of the name is one edit away from a label word: "Agencey" (agency).
   * A different real word is not reported: "Clarity" (charity), "Hearth" (health).
   */
  | 'misspelled';

export type NearNameKind =
  /** Two adjacent letters exchanged: "Kryon" and "Kyron". */
  | 'swap'
  /** One edit, and the two names read the same: "Ripplee" and "Ripple", "Arcline" and "Arqline". */
  | 'same-sound'
  /** One letter replaced by a letter with a different sound: "Hirova" and "Mirova". */
  | 'substitution'
  /** One letter added or removed, with a different sound: "Bentro" and "Bento". */
  | 'insertion';

export interface CategoryFinding {
  rule: 'category-word';
  kind: CategoryFindingKind;
  /** The part of the name that matched, in lower case. */
  part: string;
  /** The label or label word it matched. */
  word: string;
}

export interface NearNameFinding {
  rule: 'near-name';
  kind: NearNameKind;
  /** The live template name. */
  name: string;
}

export type TemplateNameRuleFinding = CategoryFinding | NearNameFinding;

const STOP_WORDS = new Set(['and', 'the', 'for', 'of', 'in', 'to', 'a']);

/**
 * Words of multi-word labels that are too general to be a category word alone
 * ("One Page", "Real Estate", "IT company", "Early Education", "Help center").
 * On the live Marketplace names each of these gave more false hits than true ones.
 * A full label is not affected: "Real Estate" still matches as a label.
 */
const GENERIC_LABEL_WORDS = new Set([
  'one',
  'real',
  'it',
  'early',
  'help',
  'multi',
  'center',
  'production',
  'under'
]);

const MIN_TRUNCATED_PART = 5;
const MIN_PREFIX_WORD = 3;
const MIN_MISSPELLED_WORD = 5;

function fold(value: string): string {
  return value.normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Lower case, no accents, letters and digits only. "Forma Arc" and "FormaArc" collapse to the same text. */
export function collapseName(name: string): string {
  return fold(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

/** The words of a name as typed: split on anything that is not a letter or a digit. */
export function wholeWords(name: string): string[] {
  return fold(name)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** The parts of a joined name: "PharmaGo" gives pharma + go, "SaaSTech" gives saa + s + tech. */
export function nameParts(name: string): string[] {
  return fold(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Za-z])([0-9])/g, '$1 $2')
    .replace(/([0-9])([A-Za-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * 0 when equal, 1 when one edit apart (one letter replaced, added or removed,
 * or two adjacent letters exchanged), 2 for anything further.
 */
export function editDistanceUpToOne(a: string, b: string): 0 | 1 | 2 {
  return a === b ? 0 : singleEditKind(a, b) ? 1 : 2;
}

function singleEditKind(a: string, b: string): 'swap' | 'substitution' | 'insertion' | null {
  if (a === b || Math.abs(a.length - b.length) > 1) return null;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;

  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return 'substitution';
    const swapped =
      i + 1 < a.length &&
      a[i] === b[i + 1] &&
      a[i + 1] === b[i] &&
      a.slice(i + 2) === b.slice(i + 2);
    return swapped ? 'swap' : null;
  }

  const [shorter, longer] = a.length < b.length ? [a, b] : [b, a];
  return shorter.slice(i) === longer.slice(i + 1) ? 'insertion' : null;
}

/** Spellings that read the same give the same key: "Ripplee" and "Ripple", "Arcline" and "Arqline". */
export function soundKey(name: string): string {
  return collapseName(name)
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/[cq]/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/z/g, 's')
    .replace(/y/g, 'i')
    .replace(/(.)\1+/g, '$1');
}

interface LabelIndex {
  patterns: Array<{ label: string; pattern: RegExp }>;
  words: string[];
  wordSet: Set<string>;
}

const labelIndexCache = new WeakMap<readonly string[], LabelIndex>();

function buildLabelIndex(labels: readonly string[]): LabelIndex {
  const cached = labelIndexCache.get(labels);
  if (cached) return cached;

  const unique = [...new Set(labels.map((label) => label.trim()).filter(Boolean))];
  // Whole word or whole phrase, with a plain plural ("Portfolios", "Businesses"),
  // the same match the submission form uses. "Other" does not match "Otherset".
  const patterns = unique.map((label) => ({
    label,
    pattern: new RegExp(
      `(?<![\\p{L}\\p{N}])${label.split(/\s+/).map(escapeRegExp).join('\\s+')}(?:e?s)?(?![\\p{L}\\p{N}])`,
      'iu'
    )
  }));
  const words = [
    ...new Set(
      unique
        .flatMap((label) => fold(label).toLowerCase().split(/[^a-z0-9]+/))
        .filter((word) => word.length >= 2 && !STOP_WORDS.has(word) && !GENERIC_LABEL_WORDS.has(word))
    )
  ];
  const wordSet = new Set(words.flatMap((word) => [word, `${word}s`, `${word}es`]));
  const index = { patterns, words, wordSet };
  labelIndexCache.set(labels, index);
  return index;
}

/**
 * Category and tag words in a name. `labels` are the Marketplace category and
 * tag names as shown to creators ("Clinic & Pharmacy", "Law Firm", "Agency").
 * One finding for each kind and match; a part found as a whole word is not
 * reported again as a joined part.
 */
export function findCategoryWords(name: string, labels: readonly string[]): CategoryFinding[] {
  const trimmed = name.trim();
  if (!trimmed || labels.length === 0) return [];

  const { patterns, words, wordSet } = buildLabelIndex(labels);
  const findings: CategoryFinding[] = [];
  const add = (kind: CategoryFindingKind, part: string, word: string) => {
    if (!findings.some((f) => f.kind === kind && f.part === part && f.word === word)) {
      findings.push({ rule: 'category-word', kind, part, word });
    }
  };

  for (const { label, pattern } of patterns) {
    const match = pattern.exec(trimmed);
    if (match) add('label', match[0].toLowerCase(), label);
  }
  const labelFound = findings.length > 0;

  const whole = wholeWords(trimmed);
  const parts = nameParts(trimmed);

  if (!labelFound) {
    for (const token of whole) if (wordSet.has(token)) add('word', token, token);
  }
  if (!findings.some((f) => f.kind === 'word') && !labelFound) {
    for (const part of parts) if (wordSet.has(part)) add('joined-word', part, part);
  }

  for (const part of parts) {
    if (part.length < MIN_TRUNCATED_PART || wordSet.has(part)) continue;
    for (const word of words) {
      if (word.length > part.length && word.startsWith(part)) add('truncated', part, word);
    }
  }

  for (const token of whole) {
    if (wordSet.has(token)) continue;
    for (const word of words) {
      if (word.length >= MIN_PREFIX_WORD && token.length > word.length && token.startsWith(word)) {
        add('prefix', token, word);
      }
      if (
        token.length >= MIN_MISSPELLED_WORD &&
        word.length >= MIN_MISSPELLED_WORD &&
        !REAL_WORDS_NEAR_LABEL_WORDS.has(token) &&
        editDistanceUpToOne(token, word) === 1
      ) {
        add('misspelled', token, word);
      }
    }
  }

  return findings;
}

/**
 * Live names that are one edit away from `name`. Case, spaces, punctuation and
 * accents do not count: a name that collapses to the same text is the same
 * name (the availability check owns that case) and is not reported here.
 */
export function findNearNames(name: string, liveNames: readonly string[]): NearNameFinding[] {
  const collapsed = collapseName(name);
  if (!collapsed) return [];
  const key = soundKey(name);
  const findings: NearNameFinding[] = [];
  const seen = new Set<string>();

  for (const liveName of liveNames) {
    const other = collapseName(liveName);
    const edit = singleEditKind(collapsed, other);
    if (!edit || seen.has(other)) continue;
    seen.add(other);
    const kind: NearNameKind =
      edit === 'swap' ? 'swap' : soundKey(liveName) === key ? 'same-sound' : edit;
    findings.push({ rule: 'near-name', kind, name: liveName.trim() });
  }

  return findings;
}

/**
 * True when `candidate` can be one edit away from `name`: the length differs by
 * at most one letter and the first or the last letters are the same. One edit
 * leaves the text before it or the text after it unchanged, and one of the two
 * is at least half of the name. `buildNearNameCandidateFormula` asks Airtable
 * for the same thing, so the two must stay in step.
 */
export function isNearNameCandidate(name: string, candidate: string): boolean {
  const a = airtableCollapse(name);
  const b = airtableCollapse(candidate);
  const keep = sharedLength(a.length);
  if (!a || a === b || Math.abs(a.length - b.length) > 1) return false;
  return keep === 0 || b.slice(0, keep) === a.slice(0, keep) || b.slice(-keep) === a.slice(-keep);
}

/** How many first or last letters a candidate must share with a name of this length. */
export function sharedLength(length: number): number {
  return Math.max(0, Math.floor((length - 1) / 2));
}

const AIRTABLE_SEPARATORS = [' ', '-', '_', '.'] as const;

/** The collapse an Airtable formula can do: lower case, with the separators removed. Accents stay. */
export function airtableCollapse(name: string): string {
  return AIRTABLE_SEPARATORS.reduce(
    (text, separator) => text.split(separator).join(''),
    name.trim().toLowerCase()
  );
}

function escapeAirtableString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * The Airtable formula for the live names that can be one edit away from
 * `name`. Live means Published or Scheduled. Returns null for an empty name.
 */
export function buildNearNameCandidateFormula(name: string): string | null {
  const collapsed = airtableCollapse(name);
  if (!collapsed) return null;

  const field = `LOWER(${AIRTABLE_SEPARATORS.reduce(
    (expression, separator) => `SUBSTITUTE(${expression}, '${separator}', '')`,
    'TRIM({Name})'
  )})`;
  const keep = sharedLength(collapsed.length);
  const conditions = [
    `OR(FIND('Published', {🚀Marketplace Status}) > 0, FIND('Scheduled', {🚀Marketplace Status}) > 0)`,
    `FIND('Template', {⚙️🆎Type (Text)}) > 0`,
    `LEN(${field}) >= ${collapsed.length - 1}`,
    `LEN(${field}) <= ${collapsed.length + 1}`,
    `${field} != '${escapeAirtableString(collapsed)}'`
  ];
  if (keep > 0) {
    conditions.push(
      `OR(LEFT(${field}, ${keep}) = '${escapeAirtableString(collapsed.slice(0, keep))}', RIGHT(${field}, ${keep}) = '${escapeAirtableString(collapsed.slice(-keep))}')`
    );
  }

  return `AND(${conditions.join(', ')})`;
}

/** Both tests. `liveNames` can be the full list or the candidates from the formula above. */
export function checkTemplateNameRules(
  name: string,
  options: { labels?: readonly string[]; liveNames?: readonly string[] }
): TemplateNameRuleFinding[] {
  return [
    ...findCategoryWords(name, options.labels ?? []),
    ...findNearNames(name, options.liveNames ?? [])
  ];
}
