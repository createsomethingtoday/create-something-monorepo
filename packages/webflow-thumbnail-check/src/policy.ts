import type { Finding } from './parse';
import type { FindingKind, ThumbnailRole } from './prompt';

/**
 * off      - no model call, no stored result.
 * reviewer - the call runs and the result is stored; a creator sees nothing.
 * creator  - as reviewer, and the two reliable kinds are shown to the creator as a warning.
 */
export const POLICIES = ['off', 'reviewer', 'creator'] as const;
export type Policy = (typeof POLICIES)[number];

/** Anything that is not exactly "reviewer" or "creator" is off. */
export function readPolicy(value: string | null | undefined): Policy {
  const text = String(value ?? '').trim().toLowerCase();
  return text === 'reviewer' || text === 'creator' ? text : 'off';
}

/**
 * Kinds a creator can see. Two independent reads agreed on every hit of these
 * two kinds in the Nov 30 study. The other kinds are stored for the reviewer
 * only until they are measured on a set with real cases.
 */
export const CREATOR_KINDS: readonly FindingKind[] = ['added_label', 'multi_page'];

export const DEFAULT_THRESHOLDS = {
  /** A finding below this is dropped and not stored. */
  store: 0.5,
  /** A creator sees a reliable kind only at or above this. */
  creator: 0.8
} as const;

/**
 * Creator-facing text. DRAFT: the owner reviews it before the policy is set to "creator".
 * It never says that the upload failed, because the check never blocks.
 */
export const CREATOR_WARNING_TEXT: Record<'added_label' | 'multi_page', string> = {
  added_label:
    'This thumbnail seems to have text added on or around the screenshot (a template name, a category, "Webflow Template" or sales text). The guidelines ask for the screenshot alone, with no added labels. Your upload is saved. If this text is part of your site design, you can ignore this note.',
  multi_page:
    'This main thumbnail seems to show more than one page or screen. The guidelines ask for one clear view of the homepage or a key page. Your upload is saved. You can show a different page in the second (hover) thumbnail.'
};

export interface CreatorWarning {
  kind: 'added_label' | 'multi_page';
  message: string;
}

export function isRuleForRole(kind: FindingKind, role: ThumbnailRole): boolean {
  // Guideline -16 does not forbid several screens on the hover image.
  return !(kind === 'multi_page' && role === 'hover');
}

/** Findings kept in the stored result (all kinds, for the reviewer). */
export function storedFindings(
  findings: readonly Finding[],
  role: ThumbnailRole,
  minConfidence: number = DEFAULT_THRESHOLDS.store
): Finding[] {
  return findings.filter((f) => f.confidence >= minConfidence && isRuleForRole(f.kind, role));
}

/** Warnings a creator sees. Empty unless the policy is "creator". */
export function creatorWarnings(
  policy: Policy,
  findings: readonly Finding[],
  role: ThumbnailRole,
  minConfidence: number = DEFAULT_THRESHOLDS.creator
): CreatorWarning[] {
  if (policy !== 'creator') return [];
  const warnings: CreatorWarning[] = [];
  for (const kind of CREATOR_KINDS) {
    const hit = findings.find(
      (f) => f.kind === kind && f.confidence >= minConfidence && isRuleForRole(kind, role)
    );
    if (hit) {
      warnings.push({
        kind: kind as CreatorWarning['kind'],
        message: CREATOR_WARNING_TEXT[kind as CreatorWarning['kind']]
      });
    }
  }
  return warnings;
}
