import { declareComponent } from '@webflow/react';
import { props } from '@webflow/data-types';
import { SubmissionGuidelines } from './SubmissionGuidelines';

export default declareComponent(SubmissionGuidelines, {
  name: 'Submission Guidelines',
  description:
    'Template submission guidelines from the Marketplace CMS (Submission Guidelines collection) as one document, with a section index, search and a link to each rule.',
  group: 'Marketplace',
  props: {
    apiBase: props.Text({
      name: 'API Base',
      defaultValue: 'https://templates.webflow.com/templates-api',
      tooltip: 'templates-api proxy base, no trailing slash. Worker origins are rewritten to it (webflow.com CSP only allows *.webflow.com).',
    }),
    defaultSection: props.Text({
      name: 'Default Section',
      defaultValue: '',
      tooltip: 'Section id to scroll to on load when the URL has no hash, for example "required-pages". Empty leaves the page at the first section.',
    }),
    syncUrlHash: props.Boolean({
      name: 'Sync URL Hash',
      defaultValue: true,
      tooltip: 'Keep the section in view in the URL so sections and single rules can be linked.',
    }),
    showRuleTags: props.Boolean({
      name: 'Show Rule Tags',
      defaultValue: true,
      tooltip: 'Show the Required, Conditional and Validator tags from the CMS, and the filters that use them.',
    }),
    agentTools: props.Boolean({
      name: 'Agent Tools',
      defaultValue: true,
      tooltip: 'Offer read-only WebMCP tools to AI agents in the visitor\'s browser: search the rules, and read them as Markdown. No effect in browsers without WebMCP.',
    }),
  },
});
