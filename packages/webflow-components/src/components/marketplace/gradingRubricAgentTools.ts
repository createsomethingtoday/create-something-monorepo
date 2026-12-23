import { findRubricCriterion, RUBRIC_CRITERIA, rubricMarkdown } from './gradingRubricMarkdown';
import type { MarketplaceAgentTool } from './webMcp';

/** Read-only WebMCP tool for the grading rubric page. */
export function createRubricAgentTools(): MarketplaceAgentTool[] {
  return [
    {
      name: 'get_template_grading_rubric',
      description:
        'Read the Webflow template grading rubric as Markdown: what Satisfactory, Good and Exceptional mean for each of the 10 criteria (for example typography, responsive design, accessibility). Good is the standard a template must meet. Give a criterion id for one criterion, or leave it out for the full rubric (about 11 KB). Use it to grade a template before submission.',
      inputSchema: {
        type: 'object',
        properties: {
          criterion: { type: 'string', enum: RUBRIC_CRITERIA.map((criterion) => criterion.id), description: 'Criterion id. Leave out for the full rubric.' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      execute: async (input) => {
        const id = typeof input.criterion === 'string' ? input.criterion.trim() : '';
        if (id && !findRubricCriterion(id)) throw new Error(`Unknown criterion "${id}". Criteria: ${RUBRIC_CRITERIA.map((criterion) => criterion.id).join(', ')}`);
        return rubricMarkdown(id);
      },
    },
  ];
}
