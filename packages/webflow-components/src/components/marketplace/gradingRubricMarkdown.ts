import { RUBRIC_GROUPS, RUBRIC_LEVELS, type RubricCriterion, type RubricParagraph } from './gradingRubricContent';

// Markdown form of the grading rubric, for agents and other text readers. The page
// renders the rubric in a shadow root, which most fetch tools do not read.
// No React here: the template-search Worker imports this file for its Markdown route.

export const RUBRIC_PAGE_URL = 'https://webflow.com/templates/grading-rubric';
/** The public address of the Markdown route (the templates-api proxy). */
export const RUBRIC_MARKDOWN_URL = 'https://templates.webflow.com/templates-api/api/templates/grading-rubric';
const GUIDELINES_MARKDOWN_URL = 'https://templates.webflow.com/templates-api/api/templates/guidelines?format=md';

export const RUBRIC_CRITERIA: RubricCriterion[] = RUBRIC_GROUPS.flatMap((group) => group.criteria);

export const findRubricCriterion = (id: string): RubricCriterion | null => RUBRIC_CRITERIA.find((criterion) => criterion.id === id) ?? null;

const escapeText = (value: string): string => value.replace(/[\\*_[\]<]/g, '\\$&');

function paragraphMarkdown(paragraph: RubricParagraph): string {
  return paragraph
    .map((run) => (typeof run === 'string' ? escapeText(run) : `[${escapeText(run.text.trim())}](${run.href.replace(/\(/g, '%28').replace(/\)/g, '%29')})`))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function criterionMarkdown(criterion: RubricCriterion, heading: string): string {
  const levels = RUBRIC_LEVELS.map((level) =>
    [`**${level.name}${level.standard ? ' (the standard)' : ''}**`, ...criterion.levels[level.key].map(paragraphMarkdown)].join('\n\n'),
  );
  return [`${heading} ${criterion.name} [${criterion.id}]`, ...levels].join('\n\n');
}

const LEVELS_MARKDOWN = [
  'A reviewer grades each criterion at one of three levels:',
  '',
  ...RUBRIC_LEVELS.map((level) => `- **${level.name}**: ${level.note}`),
].join('\n');

/** The full rubric, or one criterion when `criterionId` names one. An unknown id gives the full rubric. */
export function rubricMarkdown(criterionId = ''): string {
  const one = criterionId ? findRubricCriterion(criterionId) : null;
  const intro = [
    '# Webflow template grading rubric',
    '',
    `How the Webflow Marketplace review team grades the quality of a template submission. Page: ${RUBRIC_PAGE_URL}`,
    '',
    LEVELS_MARKDOWN,
    '',
    `The rubric grades quality. The rules that a template must follow are in the submission guidelines: ${GUIDELINES_MARKDOWN_URL}`,
    '',
    `Each criterion heading ends with its id in brackets. Link to a criterion with \`${RUBRIC_PAGE_URL}#<id>\`. One criterion as Markdown: \`${RUBRIC_MARKDOWN_URL}?criterion=<id>\`.`,
  ].join('\n');
  if (one) {
    return `${[intro, `This is one criterion. All criteria: ${RUBRIC_MARKDOWN_URL}`, criterionMarkdown(one, '##')].join('\n\n')}\n`;
  }
  const index = ['Criteria:', '', ...RUBRIC_CRITERIA.map((criterion) => `- ${criterion.name} [${criterion.id}]`)].join('\n');
  const groups = RUBRIC_GROUPS.map((group) => [`## ${group.name}`, ...group.criteria.map((criterion) => criterionMarkdown(criterion, '###'))].join('\n\n'));
  return `${[intro, index, ...groups].join('\n\n')}\n`;
}
