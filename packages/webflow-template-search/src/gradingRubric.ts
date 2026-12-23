import {
  findRubricCriterion,
  RUBRIC_CRITERIA,
  RUBRIC_MARKDOWN_URL,
  RUBRIC_PAGE_URL,
  rubricMarkdown,
} from '../../webflow-components/src/components/marketplace/gradingRubricMarkdown';
import { textResponse } from './http.js';
import type { Env } from './types.js';

// The template grading rubric as Markdown, for agents and other text readers
// (/api/templates/grading-rubric, one criterion with ?criterion=<id>). The page renders
// the rubric in a shadow root, which most fetch tools do not read. The text has one
// source: the component's content file.

const TYPE = 'text/markdown; charset=utf-8';

export function handleGradingRubric(request: Request, env: Env): Response {
  const criterionId = (new URL(request.url).searchParams.get('criterion') ?? '').trim();
  if (criterionId && !findRubricCriterion(criterionId)) {
    const body = [
      '# Unknown criterion',
      '',
      `The grading rubric has no criterion "${criterionId.slice(0, 80).replace(/[^\w-]/g, '')}".`,
      '',
      'Criteria:',
      '',
      ...RUBRIC_CRITERIA.map((criterion) => `- [${criterion.name}](${RUBRIC_MARKDOWN_URL}?criterion=${criterion.id})`),
      '',
    ].join('\n');
    return textResponse(request, env, body, TYPE, 404, { 'Cache-Control': 'no-store' });
  }
  return textResponse(request, env, rubricMarkdown(criterionId), TYPE, 200, {
    'Cache-Control': 'public, max-age=300',
    Link: `<${RUBRIC_PAGE_URL}${criterionId ? `#${criterionId}` : ''}>; rel="canonical"`,
  });
}
