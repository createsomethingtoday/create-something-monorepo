import { describe, expect, it } from 'vitest';

import { handleGradingRubric } from '../src/gradingRubric.js';
import { createTestEnv } from './support/worker.js';

const get = (query = '') => handleGradingRubric(new Request(`https://example.test/api/templates/grading-rubric${query}`), createTestEnv());

describe('grading rubric as Markdown', () => {
  it('serves the full rubric with every criterion and no markup', async () => {
    const response = get();
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
    expect(response.headers.get('Link')).toBe('<https://webflow.com/templates/grading-rubric>; rel="canonical"');
    const text = await response.text();
    expect(text.startsWith('# Webflow template grading rubric\n')).toBe(true);
    expect(text.match(/^### .+ \[[a-z-]+\]$/gm)).toHaveLength(10);
    expect(text).toContain('**Good (the standard)**');
    expect(text).toContain('[PageSpeed Insights](https://pagespeed.web.dev/)');
    expect(text).not.toMatch(/<\/?(a|br|p)\b/i);
  });

  it('serves one criterion', async () => {
    const response = get('?criterion=typography');
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(text).toContain('## Typography [typography]');
    expect(text).not.toContain('[accessibility]');
    expect(response.headers.get('Link')).toContain('#typography');
  });

  it('answers 404 with the list of criteria for an unknown id', async () => {
    const response = get('?criterion=<nope>');
    const text = await response.text();
    expect(response.status).toBe(404);
    expect(text).toContain('?criterion=typography');
    expect(text).not.toContain('<nope>');
  });
});
