import type {
  PerformancePageArchetype,
  PerformancePageContract,
  PerformancePageRegistryGroup
} from '../../packages/canon/src/lib/components/performance/page-contract.ts';

export const performancePageRegistry: PerformancePageRegistryGroup[] = [
  group('agency-dental-ai-agents', 'agency', ['dental-ai-agents'], 'migrated',
    contract('commercial', 'Decide whether one dental front-desk workflow fits a scoped OpenAI integration.',
      'A captured working fictional demonstration and an illustrative request sequence show source reads, confirmation, synthetic records and measurement limits.',
      'Book a mapping session for one front-desk workflow')),

  group('agency-openai-dots', 'agency', ['openai-dots'], 'pending',
    contract('learning', 'Understand personal dots and choose one useful task to try.',
      'An explicitly illustrative Gather, Make, and Hand back example explains continuity and human review; official sources establish capability boundaries.',
      'Book a mapping session or map one useful task')),

  group('agency-scopefield', 'agency', ['scopefield'], 'pending',
    contract('landing', 'Decide whether to try the Scopefield Mac public beta.',
      'A labeled conceptual isometric story explains the browser/workspace direction; explicit beta facts and linked release notes establish current capability and limits.',
      'Download Scopefield for Apple Silicon after reviewing requirements and limitations')),
  group('agency-dfw-tech-support', 'agency', ['dfw-tech-support'], 'pending',
    contract('commercial', 'Decide whether one software or workflow problem fits remote support.',
      'A labeled recovery process and published engineering report explain scope and evidence limits.',
      'Describe the support problem')),
  group('agency-airtable-workflow-consulting', 'agency', ['airtable-workflow-consulting'], 'pending',
    contract('commercial', 'Decide whether an Airtable operational workflow needs a scoped implementation.',
      'The published review evaluation demonstrates bounded evidence preparation and human decision ownership.',
      'Discuss the Airtable workflow')),

  group(
    'agency-dispatch',
    'agency',
    ['dispatch'],
    'pending',
    contract(
      'editorial',
      'Understand the publication schedule and its evidence.',
      'The planned editions name the work and source behind each story.',
      'Follow a relevant edition'
    )
  ),
  group(
    'io-newsletters',
    'io',
    ['newsletters'],
    'pending',
    contract(
      'index',
      'Choose a published newsletter edition.',
      'The archive lists editions and their reading destinations.',
      'Read an edition'
    )
  ),
  group(
    'io-newsletter-detail',
    'io',
    ['newsletters/[slug]'],
    'pending',
    contract(
      'editorial',
      'Read the edition and choose a useful next step.',
      'The edition includes its argument and supporting resources.',
      'Open a relevant resource'
    )
  ),
  group(
    'io-newsletter-analytics',
    'io',
    ['admin/newsletter-analytics'],
    'pending',
    contract(
      'tool',
      'Inspect newsletter delivery and reader activity.',
      'The protected dashboard exposes delivery, activity, and measurement limits.',
      'Review the next publication decision'
    )
  ),
  group(
    'agency-home',
    'agency',
    ['/'],
    'migrated',
    contract(
      'landing',
      'Decide whether AI-native technical support can help one task and the team that uses it.',
      'Micah Johnson’s individual Webflow Marketplace portfolio connects preparation, intake, review, asset management and discovery through recorded interfaces and labeled offline replays, with clear personal-work attribution; labeled conceptual scenes explain learning, connection and reviewed operation, while explicit membership capacity preserves cost and responsibility boundaries.',
      'Talk through the workflow'
    )
  ),
  group(
    'agency-webflow-portfolio',
    'agency',
    ['case-studies/webflow-marketplace', 'case-studies/webflow-marketplace/[study]'],
    'migrated',
    contract(
      'editorial',
      'Inspect Micah Johnson’s individual work across the Webflow Marketplace lifecycle.',
      'Real recorded interfaces and labeled offline replays place the contribution, design decisions and evidence limits beside each study.',
      'Explore another study or discuss a workflow'
    )
  ),
  group(
    'agency-technical-review',
    'agency',
    ['technical-review'],
    'pending',
    contract('commercial', 'Decide whether one existing customer workflow needs technical review.', 'A clearly labeled sample report explains review scope and exclusions.', 'Discuss the existing project')
  ),
  group(
    'agency-commercial',
    'agency',
    [
      'about',
      'agent-foundation',
      'agent-readiness',
      'ai-workflow-control',
      'ai-workflow-recovery',
      'cloudflare',
      'contact',
      'control',
      'for-service-providers',
      'marketplace-review-automation',
      'partners',
      'security',
      'services',
      'stack',
      'workflow-compiler-integration',
      'use-cases/business',
      'use-cases/enterprise'
    ],
    'migrated',
    contract(
      'commercial',
      'Decide whether the operating boundary and engagement fit.',
      'A scoped workflow boundary, operating artifact, or field result demonstrates fit.',
      'Choose the next bounded commitment'
    )
  ),
  group(
    'agency-commercial-detail',
    'agency',
    [
      'bearer-token-policy',
      'field-reports/template-review',
      'field-reports/upstream-contributions',
      'methodology',
      'practice',
      'proof/marketplace-workflow'
    ],
    'migrated',
    contract(
      'editorial',
      'Assess the operating argument and decide whether to apply its boundary.',
      'The field report, implementation artifact, or policy evidence supports the argument.',
      'Apply the proven boundary to one workflow'
    )
  ),
  group(
    'agency-delivery-index',
    'agency',
    ['delivery'],
    'migrated',
    contract(
      'index',
      'Choose the delivery record that needs review.',
      'The collection exposes client-safe state, outcome, and a direct review destination.',
      'Open one delivery record'
    )
  ),
  group(
    'agency-delivery-tool',
    'agency',
    ['delivery/abundance'],
    'pending',
    contract(
      'tool',
      'Review the delivery state and resolve the next client-safe question.',
      'The delivery surface separates public artifacts, private evidence, agent guidance, and owner decisions.',
      'Ask, inspect, or hand off the next governed decision'
    )
  ),
  group(
    'agency-public-index',
    'agency',
    ['arcs', 'experiments', 'field-reports', 'products', 'workflows'],
    'migrated',
    contract(
      'index',
      'Choose the most useful proof or product path to inspect.',
      'The browsable collection exposes current artifacts, states, and destinations.',
      'Inspect one relevant item'
    )
  ),
  group(
    'agency-public-detail',
    'agency',
    [
      'experiments/[slug]',
      'arc/[slug]',
      'products/decision',
      'products/ground',
      'products/loom',
      'products/proof',
      'products/signal',
      'workflows/[slug]'
    ],
    'migrated',
    contract(
      'editorial',
      'Understand the product or experiment boundary and decide where it applies.',
      'A route-owned product contract or experiment result makes the boundary inspectable.',
      'Continue to the related operating path'
    )
  ),
  group(
    'agency-public-tools',
    'agency',
    [
      'arc/app-review-governance',
      'basketball-systems-lab',
      'book',
      'dashboard',
      'map',
      'map/share/[token]',
      'map/subscribe',
      'map/workspace',
      'map/workspace/[mapId]',
      'map/workspace/[mapId]/handoff/[handoffId]',
      'mcp-access',
      'mcp-access/tools',
      'prospects'
    ],
    'pending',
    contract(
      'tool',
      'Complete the current workflow task with visible ownership and state.',
      'The work surface exposes source state, policy, readiness, and receipt.',
      'Commit or hand off the next governed action'
    )
  ),
  group(
    'agency-account',
    'agency',
    ['account', 'login'],
    'pending',
    contract(
      'tool',
      'Complete the identity or account task and return to owned work.',
      'The session and access state explain what is available and why.',
      'Continue to the authorized surface'
    )
  ),
  group(
    'agency-admin',
    'agency',
    [
      'admin/capture',
      'admin/community',
      'admin/funnel',
      'admin/funnel/leads/new',
      'admin/funnel/record',
      'admin/governance',
      'admin/map',
      'admin/security',
      'admin/security/audit',
      'admin/security/bearer-tokens',
      'admin/security/commercial',
      'admin/security/contracts',
      'admin/security/partners',
      'admin/security/seeds',
      'admin/subscriber-reengagement',
      'admin/social'
    ],
    'pending',
    contract(
      'tool',
      'Resolve the current administrative decision without losing source, owner, or proof.',
      'The operator workspace exposes record state, policy, and the resulting receipt.',
      'Apply or hand off the governed change'
    )
  ),
  group(
    'agency-legal',
    'agency',
    ['privacy', 'terms'],
    'migrated',
    contract(
      'editorial',
      'Understand the governing policy before using the service.',
      'The published policy text is the authoritative evidence.',
      'Return to the relevant service path'
    )
  ),
  exclusion(
    'agency-auth-callbacks',
    'agency',
    ['auth/callback', 'auth/cross-domain'],
    'callback',
    'Completes identity exchange state and routes the visitor back to the requesting product surface.'
  ),
  exclusion(
    'agency-notion-redirect',
    'agency',
    ['notion'],
    'redirect',
    'Retains a compatibility route that redirects retired Notion positioning to the owned stack page.'
  ),
  exclusion(
    'agency-dify-redirect',
    'agency',
    ['dify'],
    'redirect',
    'Preserves an edge compatibility route that redirects retired Dify positioning to the owned stack page.'
  ),
  exclusion(
    'agency-dify-archive-redirects',
    'agency',
    [
      'dify/agent-eval-gates',
      'dify/mcp-control-plane',
      'dify/ship-dify-app-with-mcp-tools',
      'dify/template-marketplace-proof'
    ],
    'redirect',
    'Retains checked-in historical implementation context behind live compatibility routes that redirect the retired Dify cluster to the owned stack page.'
  ),

  group(
    'ltd-home',
    'ltd',
    ['/'],
    'migrated',
    contract(
      'landing',
      'Choose one recurring workflow and its first operating playbook.',
      'The library makes the owner, boundary, approved work, and receipt visible before the work runs.',
      'Open a playbook or assess workflow readiness'
    )
  ),
  group(
    'ltd-playbook-library',
    'ltd',
    ['playbooks'],
    'migrated',
    contract(
      'index',
      'Choose the playbook that matches the work moment.',
      'Each card exposes the operating outcome, approved work, and receipt to keep.',
      'Open one playbook in context'
    )
  ),
  group(
    'ltd-playbook-details',
    'ltd',
    ['playbooks/[slug]'],
    'migrated',
    contract(
      'editorial',
      'Understand the operating decision and run it without losing the boundary.',
      'The owner, approved work, wait point, receipt, runbook, and opposition are inspectable.',
      'Assess readiness or return to the library'
    )
  ),
  group(
    'ltd-readiness',
    'ltd',
    ['readiness'],
    'migrated',
    contract(
      'tool',
      'Assess whether one workflow is ready to run with trust.',
      'The check identifies ambiguity, missing access, unnamed ownership, mistrust, and absent proof.',
      'Open the recommended playbook'
    )
  ),
  group(
    'ltd-editorial',
    'ltd',
    ['ethos', 'experiments/the-circle-closes', 'standards', 'taste', 'voice'],
    'migrated',
    contract(
      'editorial',
      'Understand the governing principle and decide how it changes the work.',
      'Canon sources, examples, and explicit standards support the principle.',
      'Apply the principle or inspect its source'
    )
  ),
  group(
    'ltd-canon-indexes',
    'ltd',
    ['canon', 'masters', 'patterns', 'presentations', 'principles'],
    'pending',
    contract(
      'index',
      'Choose the canon, master, pattern, or presentation most relevant to the current decision.',
      'The collection exposes provenance, status, and a direct destination.',
      'Open one source in context'
    )
  ),
  group(
    'ltd-public-tools',
    'ltd',
    ['brand', 'taste/insights'],
    'pending',
    contract(
      'tool',
      'Inspect the current brand or taste system state and decide what to use next.',
      'The asset library or analytics surface exposes source material, state, and direct actions.',
      'Use the relevant asset, source, or recovery path'
    )
  ),
  group(
    'ltd-canon-details',
    'ltd',
    ['canon/[...path]', 'masters/[slug]', 'patterns/[slug]'],
    'pending',
    contract(
      'editorial',
      'Interpret one canon source and decide how to use it.',
      'The source text, lineage, and applied example make the interpretation inspectable.',
      'Continue to the related canon path'
    )
  ),
  group(
    'ltd-presentations',
    'ltd',
    [
      'presentations/[slug]/script',
      'presentations/abundance-system',
      'presentations/beads-continuity',
      'presentations/canon-design',
      'presentations/claude-code-partner',
      'presentations/cloudflare-edge',
      'presentations/deployment-dwelling',
      'presentations/developer-onboarding',
      'presentations/heidegger-canon',
      'presentations/hub',
      'presentations/user-onboarding',
      'presentations/workway'
    ],
    'pending',
    contract(
      'editorial',
      'Follow the presentation argument and decide which practice it supports.',
      'The ordered slides or script connect the thesis to concrete examples.',
      'Use or continue the presentation'
    )
  ),
  group(
    'ltd-account',
    'ltd',
    ['account', 'login'],
    'pending',
    contract(
      'tool',
      'Complete the identity or account task and return to Canon work.',
      'The session and access state explain what is available and why.',
      'Continue to the authorized surface'
    )
  ),
  group(
    'ltd-legal',
    'ltd',
    ['privacy', 'terms'],
    'pending',
    contract(
      'editorial',
      'Understand the governing policy before using the property.',
      'The published policy text is the authoritative evidence.',
      'Return to the relevant canon path'
    )
  ),
  exclusion(
    'ltd-auth-callbacks',
    'ltd',
    ['auth/callback', 'auth/cross-domain'],
    'callback',
    'Completes identity exchange state and routes the visitor back to the requesting Canon surface.'
  ),

  group(
    'io-home',
    'io',
    ['/'],
    'migrated',
    contract(
      'landing',
      'Choose the research question worth validating next.',
      'The indexed research stage pairs each decision with featured work and methods.',
      'Continue into the research practice'
    )
  ),
  group(
    'io-orientation',
    'io',
    ['about', 'contact', 'docs', 'docs/ground', 'docs/loom', 'methodology'],
    'pending',
    contract(
      'editorial',
      'Understand the research or tool boundary and decide where to continue.',
      'Methods, documentation, and concrete examples support the boundary.',
      'Continue to the relevant research or tool'
    )
  ),
  group(
    'io-catalogs',
    'io',
    ['agents', 'categories', 'experiments', 'mcp', 'papers', 'plugins'],
    'pending',
    contract(
      'index',
      'Choose the most relevant research artifact, agent, experiment, or plugin.',
      'The collection exposes status, metadata, and direct destinations.',
      'Inspect one item in context'
    )
  ),
  group(
    'io-catalog-details',
    'io',
    ['agents/[slug]', 'category/[slug]', 'mcp/[slug]', 'plugins/[slug]'],
    'pending',
    contract(
      'editorial',
      'Assess the artifact boundary and decide whether it fits the current work.',
      'The artifact contract, metadata, and examples make fit inspectable.',
      'Continue to the related artifact or method'
    )
  ),
  group(
    'io-papers',
    'io',
    [
      'papers/[slug]',
      'papers/agent-sdk-gemini-tools-integration',
      'papers/agent-sdk-model-routing-optimization',
      'papers/analyzer-mcp-review-architecture',
      'papers/animation-spec-architecture',
      'papers/autonomous-harness-architecture',
      'papers/beads-cross-session-memory',
      'papers/beads-integration-patterns',
      'papers/code-mode-hermeneutic-analysis',
      'papers/codex-orchestration',
      'papers/cumulative-state-antipattern',
      'papers/dual-agent-routing-experiment',
      'papers/ethos-transfer-agentic-engineering',
      'papers/ground-case-study',
      'papers/ground-evidence-based-claims',
      'papers/haiku-optimization',
      'papers/haiku-ultrathink-validation',
      'papers/harness-agent-sdk-migration',
      'papers/hermeneutic-debugging',
      'papers/hermeneutic-spiral-ux',
      'papers/hermeneutic-triad-review',
      'papers/intellectual-genealogy',
      'papers/kickstand-triad-audit',
      'papers/norvig-partnership',
      'papers/observability-infrastructure',
      'papers/open-weight-models-mcp-guidance',
      'papers/ralph-implementation',
      'papers/ralph-vs-gastown',
      'papers/recursive-language-models',
      'papers/spec-driven-development',
      'papers/subtractive-form-design',
      'papers/subtractive-studio',
      'papers/teaching-modalities-experiment',
      'papers/three-tier-framework',
      'papers/threshold-dwelling',
      'papers/tufte-mobile-optimization',
      'papers/understanding-graphs',
      'papers/webflow-dashboard-refactor',
      'papers/webflow-template-review-webmcp',
      'papers/workers-vs-python-sdk-plagiarism-detection',
      'papers/wrap-pattern'
    ],
    'pending',
    contract(
      'editorial',
      'Understand the paper thesis and decide whether its evidence changes the practice.',
      'The paper body, sources, experiment, or implementation evidence supports the thesis.',
      'Continue to related research or apply the finding'
    )
  ),
  group(
    'io-insights',
    'io',
    ['insights/cumulative-state-antipattern', 'insights/tool-betrayal'],
    'migrated',
    contract(
      'editorial',
      'Recognize the operating failure and decide how to change the practice.',
      'A concrete failure pattern and its evidence support the intervention.',
      'Apply the intervention or read the deeper research'
    )
  ),
  group(
    'io-experiment-reports',
    'io',
    [
      'experiments/[slug]',
      'experiments/agentic-visualization',
      'experiments/awwwards-patterns',
      'experiments/hybrid-scheduling',
      'experiments/ic-mvp-pipeline',
      'experiments/kinetic-typography',
      'experiments/text-revelation'
    ],
    'migrated',
    contract(
      'editorial',
      'Understand what the experiment tested and what its result supports.',
      'The result, evidence test, limit, and complete research record remain available.',
      'Open the full record or continue to the related experiment'
    )
  ),
  group(
    'io-experiment-tools',
    'io',
    [
      'experiments/agent-operations',
      'experiments/ai-native-filtering',
      'experiments/ascii-renderer',
      'experiments/canvas-interactivity',
      'experiments/data-patterns',
      'experiments/diagrams',
      'experiments/living-arena',
      'experiments/living-arena-gpu',
      'experiments/render-preview',
      'experiments/render-studio',
      'experiments/spritz',
      'visualizations/arena-scale'
    ],
    'migrated',
    contract(
      'tool',
      'Exercise one visible experiment and decide what its result supports.',
      'The work surface, result, evidence test, and limit stay together.',
      'Continue to the related research or next test'
    )
  ),
  group(
    'io-public-tools',
    'io',
    ['graph', 'status'],
    'pending',
    contract(
      'tool',
      'Inspect the current system state and decide what to investigate next.',
      'The graph or status surface exposes source state, health, and evidence.',
      'Open the relevant record or recovery path'
    )
  ),
  group(
    'io-subscription',
    'io',
    ['check-in', 'confirm', 'subscribe', 'unsubscribe'],
    'pending',
    contract(
      'commercial',
      'Complete the publication subscription decision with clear state.',
      'The current subscription state and destination confirm the result.',
      'Continue to the publication or update the subscription'
    )
  ),
  group(
    'io-account',
    'io',
    ['account', 'login'],
    'pending',
    contract(
      'tool',
      'Complete the identity or account task and return to research work.',
      'The session and access state explain what is available and why.',
      'Continue to the authorized surface'
    )
  ),
  group(
    'io-admin',
    'io',
    [
      'admin',
      'admin/agent-drafts',
      'admin/analytics',
      'admin/experiments',
      'admin/login',
      'admin/observability',
      'admin/submissions',
      'admin/subscribers',
      'admin/tufte-dashboard'
    ],
    'pending',
    contract(
      'tool',
      'Resolve the current research administration decision with visible source and state.',
      'The operator workspace exposes records, policy, observability, and resulting state.',
      'Apply or hand off the governed change'
    )
  ),
  group(
    'io-legal',
    'io',
    ['privacy', 'terms'],
    'pending',
    contract(
      'editorial',
      'Understand the governing policy before using the property.',
      'The published policy text is the authoritative evidence.',
      'Return to the relevant research path'
    )
  ),
  exclusion(
    'io-auth-callbacks',
    'io',
    ['auth/callback', 'auth/cross-domain'],
    'callback',
    'Completes identity exchange state and routes the visitor back to the requesting research surface.'
  ),

  group(
    'learn-home',
    'lms',
    ['/'],
    'migrated',
    contract(
      'landing',
      'Choose the learning path that builds the next workflow capability.',
      'The indexed course stage preserves every lesson, proof object, and destination.',
      'Begin or continue one path'
    )
  ),
  group(
    'learn-path-index',
    'lms',
    ['paths'],
    'pending',
    contract(
      'index',
      "Choose the path that matches the learner's current capability.",
      'The path collection exposes objectives, sequence, duration, and progress.',
      'Open one learning path'
    )
  ),
  group(
    'learn-paths',
    'lms',
    ['paths/[id]', 'paths/[id]/[lesson]', 'seeing', 'seeing/[lesson]'],
    'pending',
    contract(
      'learning',
      'Complete the current learning objective and decide what to practice next.',
      'The lesson sequence, exercise, and completion state demonstrate progress.',
      'Continue to the next lesson or practice'
    )
  ),
  group(
    'learn-progress',
    'lms',
    ['progress'],
    'pending',
    contract(
      'tool',
      'Inspect learning state and choose the next incomplete objective.',
      'The progress record exposes completed work and remaining sequence.',
      'Resume the next lesson'
    )
  ),
  group(
    'learn-account',
    'lms',
    ['account', 'auth/magic', 'login', 'signup'],
    'pending',
    contract(
      'tool',
      'Complete the identity or account task and return to learning.',
      'The session and enrollment state explain what is available and why.',
      'Continue to the authorized learning surface'
    )
  ),
  group(
    'learn-legal',
    'lms',
    ['privacy'],
    'pending',
    contract(
      'editorial',
      'Understand the learning property privacy boundary.',
      'The published policy text is the authoritative evidence.',
      'Return to the relevant learning path'
    )
  ),

  group(
    'space-home',
    'space',
    ['/'],
    'migrated',
    contract(
      'landing',
      'Find a useful public tool or reusable method.',
      'Selected projects link to public source and explain their use and boundaries.',
      'Explore one project or open the Workbench'
    )
  ),
  group(
    'space-workshop-index',
    'space',
    ['projects'],
    'migrated',
    contract(
      'index',
      'Choose a relevant tool, skill, plugin, or building block.',
      'The searchable collection exposes source distribution and practical purpose.',
      'Open one project'
    )
  ),
  group(
    'space-workshop-detail',
    'space',
    ['projects/[slug]'],
    'migrated',
    contract(
      'editorial',
      'Decide whether this project fits the work.',
      'Usage, limits, and public source make the project inspectable.',
      'Open the source or installation instructions'
    )
  ),
  group(
    'space-workshop-about',
    'space',
    ['about'],
    'migrated',
    contract(
      'editorial',
      'Understand how to use and contribute to the workshop.',
      'The publishing boundary distinguishes packages, source, and commissioned work.',
      'Explore projects'
    )
  ),
  group(
    'space-workbench',
    'space',
    ['workbench'],
    'migrated',
    contract(
      'landing',
      'Choose a familiar interactive tool.',
      'The retained tool collection exposes existing routes.',
      'Open one tool'
    )
  ),
  group(
    'space-indexes',
    'space',
    ['data', 'discover'],
    'pending',
    contract(
      'index',
      'Choose the dataset or concept most useful to explore.',
      'The collection exposes the available studies, states, and destinations.',
      'Open one study'
    )
  ),
  group(
    'space-editorial',
    'space',
    ['discover/[concept]', 'praxis'],
    'pending',
    contract(
      'editorial',
      'Understand the experiment concept and decide how it changes practice.',
      'The concept, example, and observed behavior support the interpretation.',
      'Continue to a related experiment'
    )
  ),
  group(
    'space-nba-tools',
    'space',
    [
      'data/nba',
      'data/nba/clutch',
      'data/nba/defensive-impact',
      'data/nba/duo-synergy',
      'data/nba/league-insights',
      'data/nba/overtime',
      'data/nba/pace',
      'data/nba/shot-network'
    ],
    'pending',
    contract(
      'tool',
      'Inspect the selected basketball state and decide what the data supports.',
      'The live data view, filters, and resulting metrics expose the evidence.',
      'Continue to the next relevant comparison'
    )
  ),
  group(
    'space-experiment-tools',
    'space',
    ['motion', 'playground'],
    'pending',
    contract(
      'tool',
      'Exercise the experiment and decide what its resulting state proves.',
      'The work surface, controls, and resulting state expose the experiment evidence.',
      'Continue to the next test or related concept'
    )
  ),
  group(
    'space-workway-tools',
    'space',
    ['workway/threshold-dwelling'],
    'pending',
    contract(
      'tool',
      'Inspect the local spatial package and decide what its proposal evidence supports.',
      'The tabletop, massing, chapter, and decision receipts expose the current package state.',
      'Continue to the next local spatial verification'
    )
  ),

  group(
    'ona-agent-index',
    'ona-agents',
    ['agents'],
    'pending',
    contract(
      'index',
      'Choose the agent whose owned boundary matches the current work.',
      'The agent collection exposes purpose, owner, readiness, and destination.',
      'Inspect one agent'
    )
  ),
  group(
    'ona-agent-detail',
    'ona-agents',
    ['agents/[agentId]'],
    'pending',
    contract(
      'tool',
      'Inspect or operate one agent with visible authority and proof.',
      'The agent surface exposes state, policy, inputs, output, and receipt.',
      'Run, stop, or hand off the governed action'
    )
  ),
  group(
    'ona-sign-in',
    'ona-agents',
    ['sign-in'],
    'pending',
    contract(
      'tool',
      'Complete sign-in and return to the authorized agent surface.',
      'The access state explains the allowed next destination.',
      'Continue to the authorized agent'
    )
  )
];

function group(
  id: string,
  property: string,
  routes: string[],
  status: 'pending' | 'migrated',
  pageContract: Omit<PerformancePageContract, 'id'>
): PerformancePageRegistryGroup {
  return {
    id,
    property,
    sources: routeSources(property, routes),
    status,
    contract: pageContract
  };
}

function exclusion(
  id: string,
  property: string,
  routes: string[],
  kind: 'callback' | 'redirect' | 'machine',
  reason: string
): PerformancePageRegistryGroup {
  return {
    id,
    property,
    sources: routeSources(property, routes),
    status: 'technical-exclusion',
    exclusion: { kind, reason }
  };
}

function routeSources(property: string, routes: string[]) {
  return routes.map((route) =>
    route === '/'
      ? `packages/${property}/src/routes/+page.svelte`
      : `packages/${property}/src/routes/${route}/+page.svelte`
  );
}

function contract(
  archetype: PerformancePageArchetype,
  decision: string,
  proof: string,
  handoff: string
): Omit<PerformancePageContract, 'id'> {
  const chapters = chapterSpine(archetype);
  return {
    archetype,
    decision,
    chapters,
    primaryProof: { chapterId: chapters[1]?.id ?? chapters[0].id, description: proof },
    handoff: { chapterId: chapters.at(-1)?.id ?? chapters[0].id, action: handoff }
  };
}

function chapterSpine(archetype: PerformancePageArchetype): PerformancePageContract['chapters'] {
  switch (archetype) {
    case 'landing':
      return [
        { id: 'opening', role: 'opening', purpose: 'Create one operating question.' },
        { id: 'focused-proof', role: 'proof', purpose: 'Resolve the question with focused proof.' },
        { id: 'handoff', role: 'handoff', purpose: 'Offer the earned next action.' }
      ];
    case 'commercial':
      return [
        { id: 'fit', role: 'opening', purpose: 'Name the decision and fit boundary.' },
        { id: 'boundary-proof', role: 'conditions', purpose: 'Show the boundary and its proof.' },
        { id: 'commitment', role: 'handoff', purpose: 'Offer one bounded commitment.' }
      ];
    case 'editorial':
      return [
        { id: 'thesis', role: 'orientation', purpose: 'State one thesis or question.' },
        { id: 'evidence-body', role: 'body', purpose: 'Develop the thesis through evidence.' },
        { id: 'continuation', role: 'handoff', purpose: 'Offer one relevant continuation.' }
      ];
    case 'index':
      return [
        {
          id: 'orientation',
          role: 'orientation',
          purpose: 'Explain how to choose from the collection.'
        },
        { id: 'collection', role: 'collection', purpose: 'Browse and inspect the collection.' },
        { id: 'continuation', role: 'handoff', purpose: 'Continue with one selected item.' }
      ];
    case 'learning':
      return [
        { id: 'objective', role: 'orientation', purpose: 'Name the current learning objective.' },
        { id: 'learning-sequence', role: 'sequence', purpose: 'Teach and exercise the objective.' },
        {
          id: 'progression',
          role: 'handoff',
          purpose: 'Record progress and name the next practice.'
        }
      ];
    case 'tool':
      return [
        { id: 'task-state', role: 'orientation', purpose: 'Name the current task and state.' },
        {
          id: 'workspace',
          role: 'workspace',
          purpose: 'Complete the task with visible controls and evidence.'
        },
        {
          id: 'decision-receipt',
          role: 'handoff',
          purpose: 'Commit, stop, or hand off with a receipt.'
        }
      ];
  }
}
