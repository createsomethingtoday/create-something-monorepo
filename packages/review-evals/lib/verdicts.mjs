// Shared by the live judge and offline replay. Historical judgments may omit reasons;
// identity coverage and verdict values have no historical opt-out.
export function validateDraftVerdicts(draft, verdicts, { requireReason = false } = {}) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('invalid draft');
  const text = !Object.hasOwn(draft, 'findings') && typeof draft.text === 'string';
  if (!text && !Array.isArray(draft.findings)) throw new Error('structured draft findings must be a list');
  if (!Array.isArray(verdicts)) throw new Error('draft verdicts must be a list');
  const ids = new Set();
  for (const finding of text ? [] : draft.findings) {
    if (typeof finding?.id !== 'string' || !finding.id.trim() || ids.has(finding.id)) throw new Error('invalid or duplicate draft finding identity');
    ids.add(finding.id);
  }
  const seen = new Set();
  for (const finding of verdicts) {
    if (!ids.has(finding?.id) || seen.has(finding.id)) throw new Error('unknown or duplicate draft verdict identity');
    if (!['matches_human', 'plausible_new', 'unsupported'].includes(finding.verdict)) throw new Error('invalid draft verdict');
    if (requireReason && typeof finding.reason !== 'string') throw new Error('draft verdict reason must be a string');
    seen.add(finding.id);
  }
  if (seen.size !== ids.size) throw new Error('missing draft finding verdict');
}
