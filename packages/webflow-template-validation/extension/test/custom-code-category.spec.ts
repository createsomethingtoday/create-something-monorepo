import { describe, expect, it } from 'vitest';
import { customCodeCategory } from '../src/custom-code-category';

describe('customCodeCategory', () => {
  it('gives the worker custom code result its own category, failed when it holds an error', () => {
    const issues = [
      { id: 'custom-code-external-script-not-allowed', severity: 'error', message: 'm' },
      { id: 'custom-code-html-embed-script', severity: 'warning', message: 'w' }
    ];
    expect(customCodeCategory({ issues, stats: { analysisComplete: true } })).toEqual({
      category: 'Custom Code & Site Settings',
      passed: false,
      issues,
      stats: { analysisComplete: true }
    });
  });

  it('passes with warnings only, and gives nothing when the worker sent no custom code result', () => {
    expect(customCodeCategory({ issues: [{ severity: 'warning' }], stats: {} })?.passed).toBe(true);
    expect(customCodeCategory(undefined)).toBeNull();
    expect(customCodeCategory({})).toBeNull();
  });
});
