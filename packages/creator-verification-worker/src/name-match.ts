/**
 * Name rule: the typed legal name must contain the first and the last name from the ID.
 * Case, accents, punctuation, word order and middle names do not matter.
 * Nothing here is stored or logged.
 */

export type NameMatch = 'match' | 'mismatch' | 'unavailable';

export function nameTokens(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  return value
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * `idFirst` and `idLast` are the verified outputs from Stripe.
 * - Neither one given: Stripe could not read a name (scripts it cannot read): "unavailable".
 * - One missing: "mismatch".
 * - First name: its first word must be in the typed name (the rest are middle names).
 * - Last name: every word of it must be in the typed name.
 */
export function matchLegalName(typed: unknown, idFirst: unknown, idLast: unknown): NameMatch {
  const first = nameTokens(idFirst);
  const last = nameTokens(idLast);
  if (first.length === 0 && last.length === 0) return 'unavailable';
  if (first.length === 0 || last.length === 0) return 'mismatch';
  const typedSet = new Set(nameTokens(typed));
  if (!typedSet.has(first[0]) || !last.every((token) => typedSet.has(token))) return 'mismatch';
  return 'match';
}
