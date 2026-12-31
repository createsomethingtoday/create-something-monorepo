const source = 'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/';

/** Public artifacts only. Source availability does not assert deployment or Marketplace approval. */
export const builtWork = [
  {
    id: 'ground',
    category: 'Developer tooling',
    title: 'Ground',
    description:
      'Before an agent deletes code or flags a duplicate, Ground makes it inspect the files and bring back the receipt.',
    artifact: 'CLI + MCP server',
    links: [{ label: 'See how Ground works', href: '/products/ground' }]
  },
  {
    id: 'mcps',
    category: 'Agent integrations',
    title: 'MCP servers that earn their tool access',
    description:
      'Tool connectors for reading and updating structured records. Our scheduling MCP handles conflict detection, backfill, and forecasting instead of doing calendar math in chat.',
    artifact: 'Scheduling MCP source',
    links: [{ label: 'Inspect the scheduling MCP', href: source + 'packages/schedule-mcp' }]
  },
  {
    id: 'review',
    category: 'Review systems',
    title: 'Collect the evidence, keep the reviewer',
    description:
      'Template-review workflows that gather the facts before a person reviews the submission. Our field report lays out what held up, what broke, and why people still make the call.',
    artifact: 'Published evaluation',
    links: [{ label: 'Read the field report', href: '/field-reports/template-review' }]
  },
  {
    id: 'marketplace',
    category: 'Marketplace frontends',
    title: 'A dashboard for the people shipping assets',
    description:
      'The Webflow Asset Dashboard brings asset management, editing, analytics, and submission status into one creator-facing workspace.',
    artifact: 'Dashboard implementation',
    links: [{ label: 'Inspect the dashboard source', href: source + 'packages/webflow-dashboard' }]
  },
  {
    id: 'forms',
    category: 'Dynamic forms',
    title: 'Catch broken submissions at the door',
    description:
      'A two-step marketplace submission form with published-URL checks and image uploads. It flags missing pieces before they land on a reviewer’s desk.',
    artifact: 'Form + validation implementation',
    links: [
      {
        label: 'Inspect the submission form',
        href: source + 'apps/marketplace-template-submission-cloud'
      }
    ]
  },
  {
    id: 'skills',
    category: 'Agent skills',
    title: 'Written methods instead of prompt luck',
    description:
      'Packaged debugging and design skills so agents stop guessing from scratch. They classify the system, trace the failure, and map the integration step by step.',
    artifact: 'Three-Tier Framework skills',
    links: [
      { label: 'Inspect the skill package', href: source + 'packages/pi-three-tier-framework' }
    ]
  },
  {
    id: 'webflow',
    category: 'Webflow apps & components',
    title: 'Checks inside the tools people already open',
    description:
      'Validation works best inside the editor people already have open. We pair a Webflow Designer check app with reusable React components for forms, navigation, and approval gates.',
    artifact: 'Designer extension + component source',
    links: [
      { label: 'Inspect the validator app', href: source + 'packages/webflow-template-validation' },
      { label: 'Browse Webflow components', href: source + 'packages/webflow-components' }
    ]
  }
] as const;
