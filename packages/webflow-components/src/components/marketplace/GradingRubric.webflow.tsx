import { declareComponent } from '@webflow/react';
import { props } from '@webflow/data-types';
import { GradingRubric } from './GradingRubric';

export default declareComponent(GradingRubric, {
  name: 'Grading Rubric',
  description:
    'Template grading rubric as one document: the three levels with Good marked as the standard, an index of the criteria, and a link to each criterion.',
  group: 'Marketplace',
  props: {
    heading: props.Text({
      name: 'Heading',
      defaultValue: 'How we evaluate quality for template submissions',
      tooltip: 'Page title above the three levels. Leave it empty when the page has its own title.',
    }),
    showLevels: props.Boolean({
      name: 'Show Levels',
      defaultValue: true,
      tooltip: 'Show the header that explains Satisfactory, Good and Exceptional.',
    }),
    showExamples: props.Boolean({
      name: 'Show Examples',
      defaultValue: true,
      tooltip: 'Show the links to Featured templates and to the submission guidelines below the rubric.',
    }),
    syncUrlHash: props.Boolean({
      name: 'Sync URL Hash',
      defaultValue: true,
      tooltip: 'Open at the criterion in the URL hash, so one criterion can be linked.',
    }),
    agentTools: props.Boolean({
      name: 'Agent Tools',
      defaultValue: true,
      tooltip: 'Offer the rubric to AI agents in the browser as a read-only WebMCP tool.',
    }),
    markdownUrl: props.Text({
      name: 'Markdown URL',
      defaultValue: 'https://templates.webflow.com/templates-api/api/templates/grading-rubric',
      tooltip: 'Address of the Markdown version, for the "View as Markdown" link. Leave it empty to hide the link.',
    }),
  },
});
