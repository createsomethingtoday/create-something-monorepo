/**
 * The Custom Code & Site Settings category of the worker's /api/validate answer (`analysis.customCode`), in the shape of
 * the other merged categories. The App merged only assets, content, accessibility and interactions before 1.3.15, so the
 * custom-code-* errors never reached a submitted run.
 */
export interface MergedCustomCodeCategory {
  category: 'Custom Code & Site Settings';
  passed: boolean;
  issues: any[];
  stats: Record<string, any> | undefined;
}

export function customCodeCategory(customCode: any): MergedCustomCodeCategory | null {
  if (!customCode || !Array.isArray(customCode.issues)) return null;
  return {
    category: 'Custom Code & Site Settings',
    passed: !customCode.issues.some((issue: any) => issue?.severity === 'error'),
    issues: customCode.issues,
    stats: customCode.stats
  };
}
