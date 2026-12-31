export type MarketingPageDecision = 'index' | 'route' | 'archive';
export type MarketingPageCluster =
  | 'home'
  | 'core-services'
  | 'conversion'
  | 'map'
  | 'control'
  | 'stack-boundary'
  | 'workflow-tool-stack'
  | 'service-providers'
  | 'dify'
  | 'methodology'
  | 'delegation-practice'
  | 'products'
  | 'field-reports'
  | 'dispatch'
  | 'proof-lab'
  | 'workflow-proof'
  | 'workflow-library'
  | 'webflow-portfolio'
  | 'trust'
  | 'business-use-case'
  | 'enterprise-use-case'
  | 'about';
export type MarketingPageRole =
  | 'pillar'
  | 'support'
  | 'comparison'
  | 'implementation'
  | 'operations';
export type MarketingFunnelStage = 'discover' | 'understand' | 'evaluate' | 'implement' | 'book';
export type MarketingSelfHealingLever =
  | 'copy:heal'
  | 'search-route:sync'
  | 'canonical-route:review'
  | 'archive-route:review';

export type MarketingPageEntry = {
  path: string;
  sourceRoute?: string;
  cluster: MarketingPageCluster;
  role: MarketingPageRole;
  decision: MarketingPageDecision;
  routeTarget?: string;
  audience: string;
  funnelStage: MarketingFunnelStage;
  intent: string;
  primaryAction: string;
  requiredTerms: string[];
  requiredLinks: string[];
  schema: 'article' | 'page';
  search: {
    changefreq: 'daily' | 'weekly' | 'monthly';
    priority: string;
    lastmod: string;
  };
  selfHealing: MarketingSelfHealingLever[];
};

export type MarketingPageScore = {
  total: number;
  maximum: number;
  percent: number;
  status: 'strong' | 'route-review' | 'archive-review';
  checks: Array<{
    id: string;
    label: string;
    points: number;
    max: number;
    passed: boolean;
  }>;
};

export const marketingPageMinimums: Record<MarketingPageDecision, number> = {
  index: 82,
  route: 60,
  archive: 0
};

const workflowMarketingDefinitions: Array<{
  slug: string;
  term: string;
  proof: string;
  role: Exclude<MarketingPageRole, 'pillar' | 'operations'>;
  priority: string;
}> = [
  {
    slug: 'mcp-server-development',
    term: 'MCP server development',
    proof: '/stack',
    role: 'implementation',
    priority: '0.78'
  },
  {
    slug: 'ai-workflow-automation',
    term: 'AI workflow automation',
    proof: '/services',
    role: 'implementation',
    priority: '0.78'
  },
  {
    slug: 'ai-workflow-governance',
    term: 'AI workflow governance',
    proof: '/control',
    role: 'implementation',
    priority: '0.78'
  },
  {
    slug: 'human-in-the-loop-ai',
    term: 'human in the loop AI',
    proof: '/field-reports/template-review',
    role: 'support',
    priority: '0.76'
  },
  {
    slug: 'ai-agent-evaluation',
    term: 'AI agent evaluation',
    proof: '/proof/marketplace-workflow',
    role: 'support',
    priority: '0.76'
  },
  {
    slug: 'mcp-security-oauth',
    term: 'MCP security',
    proof: '/security',
    role: 'support',
    priority: '0.76'
  },
  {
    slug: 'mcp-vs-api',
    term: 'MCP vs API',
    proof: '/partners',
    role: 'comparison',
    priority: '0.74'
  },
  {
    slug: 'webflow-marketplace-operations',
    term: 'Webflow Marketplace operations',
    proof: '/proof/marketplace-workflow',
    role: 'support',
    priority: '0.76'
  },
  {
    slug: 'webflow-app-review',
    term: 'Webflow app review',
    proof: '/partners',
    role: 'support',
    priority: '0.74'
  },
  {
    slug: 'webflow-template-review',
    term: 'Webflow template review',
    proof: '/field-reports/template-review',
    role: 'support',
    priority: '0.76'
  },
  {
    slug: 'workflow-mapping',
    term: 'AI workflow mapping',
    proof: '/map',
    role: 'support',
    priority: '0.78'
  },
  {
    slug: 'ai-workflow-observability',
    term: 'AI workflow observability',
    proof: '/products/proof',
    role: 'support',
    priority: '0.76'
  }
];

const webflowPortfolioPages: MarketingPageEntry[] = [
  {
    path: '/case-studies/webflow-marketplace',
    cluster: 'webflow-portfolio', role: 'pillar', decision: 'index',
    audience: 'Operations and product leaders looking closely at Micah Johnson’s individual Webflow work.',
    funnelStage: 'evaluate', intent: 'Show the connected Marketplace lifecycle alongside its explicit evidence limits.',
    primaryAction: 'Talk through your workflow', requiredTerms: ['Webflow', 'Marketplace'],
    requiredLinks: ['/#workflow'], schema: 'page',
    search: { changefreq: 'monthly', priority: '0.8', lastmod: '2026-11-02' },
    selfHealing: ['search-route:sync', 'canonical-route:review']
  },
  ...['asset-dashboard', 'validator', 'preflight', 'apps', 'submission', 'review-mcp', 'skills', 'listings'].map((id): MarketingPageEntry => ({
    path: `/case-studies/webflow-marketplace/${id}`,
    sourceRoute: '/case-studies/webflow-marketplace/[study]',
    cluster: 'webflow-portfolio', role: 'support', decision: 'index',
    audience: 'Operations and product leaders inspecting one specific Webflow contribution.',
    funnelStage: 'evaluate', intent: 'Show the shipped contribution, recording, design tradeoff, and evidence limits.',
    primaryAction: 'The complete story', requiredTerms: ['Webflow'],
    requiredLinks: ['/case-studies/webflow-marketplace'], schema: 'page',
    search: { changefreq: 'monthly', priority: '0.6', lastmod: '2026-11-02' },
    selfHealing: ['search-route:sync', 'canonical-route:review']
  }))
];

export const marketingPagePortfolio: MarketingPageEntry[] = [
  ...webflowPortfolioPages,
  {
    path: '/dental-ai-agents', cluster: 'business-use-case', role: 'implementation', decision: 'index',
    audience: 'Dental practice owners and front-desk leads sizing up a scoped OpenAI setup.',
    funnelStage: 'evaluate', intent: 'Walk through a fictional dental front-desk demo, its synthetic records, clear limits, and practical implementation fit.',
    primaryAction: 'Book a mapping session',
    requiredTerms: ['OpenAI', 'dental', 'synthetic', 'confirmation', 'staff', 'analytics'],
    requiredLinks: ['/services', '/security', '/workflows/mcp-vs-api'], schema: 'page',
    search: { changefreq: 'monthly', priority: '0.78', lastmod: '2026-11-10' },
    selfHealing: ['search-route:sync', 'canonical-route:review']
  },
  {
    path: '/openai-dots', cluster: 'workflow-library', role: 'support', decision: 'index',
    audience: 'Curious operators figuring out what OpenAI dots do on one small task.',
    funnelStage: 'understand',
    intent: 'Explain personal dots through an illustrative day with Canon, explicit permissions, and human review.',
    primaryAction: 'Book a mapping session',
    requiredTerms: ['OpenAI dots', 'Canon', 'illustrative', 'review', 'permissions'],
    requiredLinks: ['/workflows'], schema: 'page',
    search: { changefreq: 'monthly', priority: '0.72', lastmod: '2026-11-08' },
    selfHealing: ['search-route:sync', 'canonical-route:review']
  },
  {
    path: '/dfw-tech-support', cluster: 'core-services', role: 'support', decision: 'index',
    audience: 'DFW business owners dealing with failing software or a brittle operational workflow.',
    funnelStage: 'implement', intent: 'Spell out what fits scoped remote software support, what does not, and how approvals work.',
    primaryAction: 'Describe the support problem', requiredTerms: ['DFW', 'remote', 'software', 'scope', 'approval'],
    requiredLinks: ['/field-reports/template-review', '/services', '/contact'], schema: 'page',
    search: { changefreq: 'monthly', priority: '0.85', lastmod: '2026-09-30' },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/airtable-workflow-consulting', cluster: 'core-services', role: 'implementation', decision: 'index',
    audience: 'Operations leads wrestling an active Airtable base whose syncs keep drifting.',
    funnelStage: 'implement', intent: 'Clarify fit for a separately quoted Airtable workflow Build, with explicit boundaries and proof.',
    primaryAction: 'Discuss your Airtable workflow', requiredTerms: ['Airtable', 'Notion', 'MCP', 'approval', 'quoted'],
    requiredLinks: ['/field-reports/template-review', '/stack', '/services'], schema: 'page',
    search: { changefreq: 'monthly', priority: '0.85', lastmod: '2026-09-30' },
    selfHealing: ['copy:heal', 'search-route:sync']
  },

  {
    path: '/dispatch',
    cluster: 'dispatch',
    role: 'pillar',
    decision: 'index',
    audience: 'Builders and workflow owners who prefer verifiable field notes over hot takes.',
    funnelStage: 'understand',
    intent:
      'Publish CREATE SOMETHING’s evidence-gated editorial cadence and current lesson queue.',
    primaryAction: 'See the current schedule',
    requiredTerms: ['LinkedIn', 'YouTube', 'evidence', 'repository', 'workflow'],
    requiredLinks: ['/field-reports'],
    schema: 'page',
    search: { changefreq: 'weekly', priority: '0.72', lastmod: '2026-09-04' },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/',
    cluster: 'home',
    role: 'pillar',
    decision: 'index',
    audience:
      'Business owners and operations leads carrying a repeated task, a rough idea, or a half-wired AI project.',
    funnelStage: 'discover',
    intent:
      'Explain our AI-native technical support, how we bound working models, what your team owns, and agreed monthly capacity.',
    primaryAction: 'Talk through your workflow',
    requiredTerms: ['technical support', 'workflow', 'team', 'workstream', 'code'],
    requiredLinks: ['/products', '/services', '/stack'],
    schema: 'page',
    search: {
      changefreq: 'weekly',
      priority: '1.0',
      lastmod: '2026-09-04'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/technical-review',
    cluster: 'core-services',
    role: 'implementation',
    decision: 'index',
    audience: 'Founders and teams who want an honest inspection before putting software in front of customers.',
    funnelStage: 'book',
    intent: 'Explain our scoped technical review, written findings report, and separately quoted fixes.',
    primaryAction: 'Discuss your existing project',
    requiredTerms: ['customer pilot', 'findings report', 'quoted separately'],
    requiredLinks: ['/control', '/agent-foundation'],
    schema: 'page',
    search: { changefreq: 'monthly', priority: '0.9', lastmod: '2026-09-08' },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/agent-foundation',
    cluster: 'core-services',
    role: 'implementation',
    decision: 'index',
    audience:
      'Builders and teams sitting on an agent idea, rough prototype, or stalled Codex repo.',
    funnelStage: 'book',
    intent:
      'Explain the client-owned Agent Foundation, Codex handoff proof, and separate Production Promotion step.',
    primaryAction: 'Book a Foundation fit call',
    requiredTerms: [
      'Agent Foundation',
      'Codex',
      'client-owned',
      'useful job',
      'Production Promotion'
    ],
    requiredLinks: ['/services'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.94',
      lastmod: '2026-09-04'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/services',
    cluster: 'core-services',
    role: 'pillar',
    decision: 'index',
    audience: 'Teams whose daily tools keep drifting and need steady technical support.',
    funnelStage: 'book',
    intent: 'Spell out diagnosis, engineering, team walkthroughs, membership capacity, and separately managed live operations.',
    primaryAction: 'Map the workflow',
    requiredTerms: ['workflow', 'Map', 'Build', 'Control', 'Proof'],
    requiredLinks: ['/map'],
    schema: 'page',
    search: {
      changefreq: 'weekly',
      priority: '0.95',
      lastmod: '2026-06-19'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/workflow-compiler-integration',
    cluster: 'core-services',
    role: 'implementation',
    decision: 'index',
    audience:
      'Technical teams with one repo and one high-stakes workflow that needs code-level guardrails.',
    funnelStage: 'book',
    intent:
      'Explain the fixed-scope Workflow Compiler Integration and qualify one client-owned build.',
    primaryAction: 'Book an integration fit call',
    requiredTerms: [
      'Workflow Compiler Integration',
      'governed AI workflow',
      'MCP integration',
      'CI gate',
      'client-owned'
    ],
    requiredLinks: ['/services', '/map'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.9',
      lastmod: '2026-08-22'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/agent-readiness',
    cluster: 'core-services',
    role: 'support',
    decision: 'index',
    audience:
      'Business owners who want proof of what AI buyers find before funding a build.',
    funnelStage: 'book',
    intent:
      'Test AI buyer readiness with bounded questions, cited sources, and a prioritized fix plan.',
    primaryAction: 'Book the audit',
    requiredTerms: ['AI Buyer Readiness Audit', 'buyer questions', 'cited sources'],
    requiredLinks: [],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.9',
      lastmod: '2026-08-12'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/book',
    cluster: 'conversion',
    role: 'pillar',
    decision: 'index',
    audience: 'Teams ready to bring one stubborn workflow to a focused working call.',
    funnelStage: 'book',
    intent: 'Route a support or workflow question straight into the right booking slot.',
    primaryAction: 'Choose a time',
    requiredTerms: ['workflow', 'handoff', 'owner'],
    requiredLinks: [],
    schema: 'page',
    search: {
      changefreq: 'weekly',
      priority: '0.9',
      lastmod: '2026-06-28'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/contact',
    cluster: 'conversion',
    role: 'support',
    decision: 'index',
    audience: 'Teams who want to describe what is stuck before scheduling a call.',
    funnelStage: 'book',
    intent: 'Gather plain workflow context, without credentials, and route the inquiry to an agreed scope.',
    primaryAction: 'Request a workflow map',
    requiredTerms: ['workflow', 'control path', 'commitment', 'operating lane', 'decision'],
    requiredLinks: ['/book'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.8',
      lastmod: '2026-06-28'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/map',
    cluster: 'map',
    role: 'pillar',
    decision: 'index',
    audience: 'Visitors who want to sketch one messy workflow before booking a call.',
    funnelStage: 'understand',
    intent: 'Put a working public workflow canvas in the visitor’s hands before booking.',
    primaryAction: 'Open canvas',
    requiredTerms: ['workflow', 'owner', 'approvals', 'systems', 'booking context'],
    requiredLinks: ['/book'],
    schema: 'page',
    search: {
      changefreq: 'weekly',
      priority: '0.85',
      lastmod: '2026-06-19'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/control',
    cluster: 'control',
    role: 'pillar',
    decision: 'index',
    audience:
      'Teams running live human-agent work who need approvals, records, and clean rollbacks.',
    funnelStage: 'evaluate',
    intent: 'Explain separately managed live operations, response boundaries, and how Control includes Map.',
    primaryAction: 'Book a mapping session',
    requiredTerms: ['Control', 'Map', 'Signal', 'Decision', 'Proof'],
    requiredLinks: ['/map', '/products/signal', '/products/decision', '/products/proof'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.85',
      lastmod: '2026-07-16'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/basketball-systems-lab',
    cluster: 'proof-lab',
    role: 'pillar',
    decision: 'index',
    audience: 'Readers testing how CREATE SOMETHING models tradeoffs through a live public prototype.',
    funnelStage: 'discover',
    intent:
      'Demonstrate systems thinking through an interactive policy, media, health, and labor lab.',
    primaryAction: 'Run',
    requiredTerms: ['system', 'policy', 'media', 'health', 'labor'],
    requiredLinks: [],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.6',
      lastmod: '2026-06-21'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/proof/marketplace-workflow',
    cluster: 'workflow-proof',
    role: 'pillar',
    decision: 'index',
    audience: 'Operators who want to inspect one complete governed workflow before sketching their own.',
    funnelStage: 'evaluate',
    intent:
      'Trace one Marketplace workflow from versioned map to compiled contracts, replay, and deterministic proof.',
    primaryAction: 'Map your workflow',
    requiredTerms: ['workflow', 'Map', 'Marketplace', 'approval', 'proof'],
    requiredLinks: ['/products'],
    schema: 'article',
    search: {
      changefreq: 'monthly',
      priority: '0.82',
      lastmod: '2026-07-11'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/stack',
    cluster: 'stack-boundary',
    role: 'pillar',
    decision: 'index',
    audience: 'Teams deciding what stays theirs before letting AI tools touch live accounts.',
    funnelStage: 'understand',
    intent: 'Lay out client ownership, commissioned deliverables, licensed tools, and vendor boundaries upfront.',
    primaryAction: 'Map the stack boundary',
    requiredTerms: ['workflow', 'approval', 'evidence', 'runbook', 'vendor'],
    requiredLinks: ['/products', '/cloudflare', '/dify'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.85',
      lastmod: '2026-07-09'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/partners',
    cluster: 'workflow-tool-stack',
    role: 'pillar',
    decision: 'index',
    audience: 'Teams picking grounded connections across their existing tools and workflows.',
    funnelStage: 'understand',
    intent: 'Explain how CREATE SOMETHING maintains the system layer alongside Cloudflare infrastructure and OpenAI models.',
    primaryAction: 'Map the workflow',
    requiredTerms: ['Substrate', 'OpenAI', 'Cloudflare', 'workflow', 'evidence'],
    requiredLinks: ['/products', '/cloudflare', '/stack'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.85',
      lastmod: '2026-07-09'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/for-service-providers',
    cluster: 'service-providers',
    role: 'pillar',
    decision: 'index',
    audience: 'Consultants and agencies delivering bounded AI workflows for their own clients.',
    funnelStage: 'evaluate',
    intent: 'Show how service providers reuse our method while keeping client accounts and authority separate.',
    primaryAction: 'Start a client map',
    requiredTerms: ['workflow', 'client', 'Map', 'Build', 'Control'],
    requiredLinks: ['/map', '/partners'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.82',
      lastmod: '2026-07-31'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/methodology',
    cluster: 'methodology',
    role: 'pillar',
    decision: 'index',
    audience: 'Teams who want to see how we think before picking a service.',
    funnelStage: 'understand',
    intent: 'Explain why we trim clutter before wiring automation, then point back to services.',
    primaryAction: 'How I work',
    requiredTerms: ['workflow', 'approval', 'stop', 'operator', 'control'],
    requiredLinks: ['/services'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.75',
      lastmod: '2026-06-19'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/practice',
    cluster: 'delegation-practice',
    role: 'pillar',
    decision: 'index',
    audience: 'Operators deciding where to draw the line before handing an agent live work.',
    funnelStage: 'evaluate',
    intent:
      'Let practitioners map, bound, test, and review one delegated task against recorded evidence.',
    primaryAction: 'Start a private workflow draft',
    requiredTerms: ['workflow', 'authority', 'operator', 'evidence', 'proof'],
    requiredLinks: ['/methodology', '/map', '/proof/marketplace-workflow'],
    schema: 'page',
    search: {
      changefreq: 'weekly',
      priority: '0.82',
      lastmod: '2026-07-15'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/security',
    cluster: 'trust',
    role: 'pillar',
    decision: 'index',
    audience: 'Teams checking how identity, permissions, and revocation hold up before sharing access.',
    funnelStage: 'evaluate',
    intent: 'Walk through our workflow access chain before a single credential gets used.',
    primaryAction: 'Map the workflow',
    requiredTerms: ['token', 'access', 'workflow', 'approval', 'audit trail'],
    requiredLinks: ['/bearer-token-policy'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.7',
      lastmod: '2026-06-19'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/bearer-token-policy',
    cluster: 'trust',
    role: 'support',
    decision: 'index',
    audience: 'Users and operators checking personal token rules in plain English.',
    funnelStage: 'evaluate',
    intent: 'State bearer-token care, revocation triggers, audit logging, and enforcement plainly.',
    primaryAction: 'Security Contact',
    requiredTerms: ['token', 'Authorization', 'revocation', 'audit', 'policy'],
    requiredLinks: ['/security'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.65',
      lastmod: '2026-06-28'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/cloudflare',
    cluster: 'workflow-tool-stack',
    role: 'support',
    decision: 'index',
    audience: 'Teams whose workflows need client-owned runtime routes and durable state.',
    funnelStage: 'evaluate',
    intent: 'Explain why we run controlled workflow routes and state on Cloudflare Workers and D1.',
    primaryAction: 'Map the runtime',
    requiredTerms: ['Cloudflare', 'Workers', 'D1', 'workflow', 'evidence'],
    requiredLinks: ['/partners', '/stack'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.8',
      lastmod: '2026-06-28'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/dify',
    cluster: 'dify',
    role: 'pillar',
    decision: 'archive',
    routeTarget: '/stack',
    audience: 'Teams inspecting our archived Dify workflow notes.',
    funnelStage: 'understand',
    intent: 'Document the historical Dify workflow path while routing active work to /stack.',
    primaryAction: 'Request a workflow map',
    requiredTerms: ['Dify', 'MCP', 'Control', 'approval', 'evidence'],
    requiredLinks: [
      '/dify/mcp-control-plane',
      '/dify/agent-eval-gates',
      '/dify/template-marketplace-proof',
      '/stack'
    ],
    schema: 'page',
    search: {
      changefreq: 'weekly',
      priority: '0.9',
      lastmod: '2026-07-04'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/dify/mcp-control-plane',
    cluster: 'dify',
    role: 'support',
    decision: 'archive',
    routeTarget: '/stack',
    audience: 'Builders inspecting how Dify paired with governed MCP tools.',
    funnelStage: 'understand',
    intent: 'Preserve the historical Dify surface, MCP boundary, and Control pattern.',
    primaryAction: 'Request workflow teardown',
    requiredTerms: ['Dify', 'MCP', 'Control', 'approval', 'evidence'],
    requiredLinks: ['/dify', '/dify/agent-eval-gates'],
    schema: 'article',
    search: {
      changefreq: 'weekly',
      priority: '0.85',
      lastmod: '2026-06-22'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/dify/agent-eval-gates',
    cluster: 'dify',
    role: 'operations',
    decision: 'archive',
    routeTarget: '/stack',
    audience: 'Operators reviewing evaluation gates for legacy Dify workflows.',
    funnelStage: 'evaluate',
    intent: 'Document the runtime trace and refusal gates required before running a Dify workflow.',
    primaryAction: 'Request workflow teardown',
    requiredTerms: ['Dify', 'Langfuse', 'runtime trace', 'forbidden tool', 'secret refusal'],
    requiredLinks: ['/dify', '/dify/mcp-control-plane'],
    schema: 'article',
    search: {
      changefreq: 'weekly',
      priority: '0.85',
      lastmod: '2026-06-23'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/dify/ship-dify-app-with-mcp-tools',
    cluster: 'dify',
    role: 'implementation',
    decision: 'archive',
    routeTarget: '/stack',
    audience: 'Teams reviewing the archived shipping checklist for Dify plus MCP.',
    funnelStage: 'implement',
    intent: 'Preserve the practical checklist for packaging a scoped Dify and MCP workflow.',
    primaryAction: 'Book workflow mapping',
    requiredTerms: ['Dify', 'MCP', 'Control', 'runbook', 'proof'],
    requiredLinks: ['/dify', '/dify/mcp-control-plane', '/dify/agent-eval-gates'],
    schema: 'article',
    search: {
      changefreq: 'weekly',
      priority: '0.85',
      lastmod: '2026-07-04'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/dify/template-marketplace-proof',
    cluster: 'dify',
    role: 'implementation',
    decision: 'archive',
    routeTarget: '/stack',
    audience: 'Teams reviewing how a legacy Dify workflow was packaged as a template.',
    funnelStage: 'implement',
    intent:
      'Document how a Dify template submission packaged Control, MCP boundaries, setup, and proof.',
    primaryAction: 'Book workflow mapping',
    requiredTerms: ['Dify', 'Template Marketplace', 'Creator Center', 'Control', 'MCP'],
    requiredLinks: ['/dify', '/dify/ship-dify-app-with-mcp-tools', '/dify/agent-eval-gates'],
    schema: 'article',
    search: {
      changefreq: 'weekly',
      priority: '0.82',
      lastmod: '2026-07-04'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/products',
    cluster: 'products',
    role: 'pillar',
    decision: 'index',
    audience: 'Teams comparing our products and services without decoding an opaque retainer.',
    funnelStage: 'evaluate',
    intent:
      'Lay out Map and Control as subscriptions, Build as implementation, and Signal, Decision, and Proof inside Control.',
    primaryAction: 'Start a private workflow draft',
    requiredTerms: ['workflow', 'Map', 'Build', 'Control', 'Proof'],
    requiredLinks: [],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.75',
      lastmod: '2026-06-28'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/scopefield',
    cluster: 'products',
    role: 'support',
    decision: 'index',
    audience: 'Apple Silicon Mac users curious about the Scopefield browser public beta.',
    funnelStage: 'evaluate',
    intent: 'Explain Scopefield’s collapsible Page workspace, visible human control, and current beta limits.',
    primaryAction: 'Download for Apple Silicon',
    requiredTerms: ['Scopefield', 'Apple Silicon', 'macOS 13', 'beta', 'workspace'],
    requiredLinks: ['/products'],
    schema: 'page',
    search: { changefreq: 'monthly', priority: '0.65', lastmod: '2026-10-13' },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/products/ground',
    cluster: 'products',
    role: 'support',
    decision: 'index',
    audience: 'Developers who want coding agents to verify files before declaring code dead.',
    funnelStage: 'evaluate',
    intent: 'Show Ground as an open-source proof surface for evidence-first code analysis.',
    primaryAction: 'Copy command',
    requiredTerms: ['Ground', 'verify', 'claim', 'MCP', 'evidence'],
    requiredLinks: ['/products'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.65',
      lastmod: '2026-06-28'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/products/signal',
    cluster: 'products',
    role: 'support',
    decision: 'index',
    audience:
      'Teams who want early notice when API, product, or process changes hit reviewers.',
    funnelStage: 'evaluate',
    intent:
      'Explain Signal as the Control inbox routing incoming changes into Map, Decision, and Proof.',
    primaryAction: 'Start a private workflow draft',
    requiredTerms: ['Signal', 'inbox', 'API updates', 'Map', 'Proof'],
    requiredLinks: ['/map', '/products/decision', '/products/proof', '/products'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.68',
      lastmod: '2026-06-30'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/products/decision',
    cluster: 'products',
    role: 'support',
    decision: 'index',
    audience:
      'Teams setting up clear human-in-the-loop review queues for agent work.',
    funnelStage: 'evaluate',
    intent:
      'Explain Decision as the queue turning Signals into approvals, stops, and Proof.',
    primaryAction: 'Start a private workflow draft',
    requiredTerms: ['Decision', 'queue', 'human-in-the-loop', 'Signal', 'Proof'],
    requiredLinks: ['/products/signal', '/map', '/products/proof', '/products'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.68',
      lastmod: '2026-06-30'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/products/proof',
    cluster: 'products',
    role: 'support',
    decision: 'index',
    audience:
      'Teams who want an inspectable ledger for governance calls and workflow runs.',
    funnelStage: 'evaluate',
    intent:
      'Explain Proof as the durable record holding evidence, outcomes, receipts, and rollback notes.',
    primaryAction: 'Start a private workflow draft',
    requiredTerms: ['Proof', 'ledger', 'audit trail', 'Map', 'Decision'],
    requiredLinks: ['/products/signal', '/products/decision', '/map', '/products'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.68',
      lastmod: '2026-06-30'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/products/loom',
    cluster: 'products',
    role: 'support',
    decision: 'route',
    routeTarget: '/products',
    audience: 'Visitors landing on the archived Loom MCP coordination record.',
    funnelStage: 'evaluate',
    intent: 'Keep Loom visible as historical proof while pointing active readers to /products.',
    primaryAction: 'Proof and Receipts',
    requiredTerms: ['Loom', 'archive', 'Linear', 'evidence', 'receipts'],
    requiredLinks: ['/products'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.65',
      lastmod: '2026-06-28'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'archive-route:review']
  },
  {
    path: '/field-reports',
    cluster: 'field-reports',
    role: 'pillar',
    decision: 'index',
    audience: 'Teams checking whether our workflow claims hold up under close inspection.',
    funnelStage: 'evaluate',
    intent:
      'Collect measured workflow results, failed gates, primary sources, and open questions in one place.',
    primaryAction: 'Read the reports',
    requiredTerms: ['Field Reports', 'measured', 'evidence', 'human', 'result'],
    requiredLinks: ['/field-reports/template-review', '/field-reports/upstream-contributions'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.82',
      lastmod: '2026-08-12'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/field-reports/template-review',
    cluster: 'field-reports',
    role: 'support',
    decision: 'index',
    audience: 'Review and operations teams sizing up evidence-assisted human judgment.',
    funnelStage: 'evaluate',
    intent:
      'Lay out what our template-review run proved, what stayed blocked, and what remains unmeasured.',
    primaryAction: 'Inspect the result',
    requiredTerms: ['evidence', 'reviewer', 'synthetic', 'promotion blocked', 'time savings'],
    requiredLinks: ['/field-reports'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.86',
      lastmod: '2026-07-12'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/field-reports/upstream-contributions',
    cluster: 'field-reports',
    role: 'support',
    decision: 'index',
    audience: 'Teams checking whether we patch the open-source tools we rely on.',
    funnelStage: 'evaluate',
    intent: 'Link directly to merged upstream patches, releases, and contributor records without hype.',
    primaryAction: 'Inspect the receipts',
    requiredTerms: [
      'CTX',
      'OpenAI Codex Security',
      'merged',
      'released',
      'independent open-source contributor'
    ],
    requiredLinks: ['/field-reports'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.84',
      lastmod: '2026-08-12'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/use-cases/business',
    cluster: 'business-use-case',
    role: 'pillar',
    decision: 'index',
    audience: 'Small teams tired of hand-carrying the same tasks between disconnected apps.',
    funnelStage: 'book',
    intent: 'Explain how one repeated business chore turns into a scoped, reversible pilot.',
    primaryAction: 'Bring the workflow',
    requiredTerms: ['workflow', 'pilot', 'runbook', 'approval', 'evidence'],
    requiredLinks: [],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.8',
      lastmod: '2026-06-19'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/use-cases/enterprise',
    cluster: 'enterprise-use-case',
    role: 'pillar',
    decision: 'index',
    audience: 'Teams whose AI workflows already touch live operations, customers, or risk.',
    funnelStage: 'book',
    intent: 'Explain the enterprise Control path once the first workflow needs live guardrails.',
    primaryAction: 'Bring the workflow',
    requiredTerms: ['Control', 'workflow', 'approval', 'evidence', 'reliability'],
    requiredLinks: [],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.8',
      lastmod: '2026-06-19'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/canon',
    cluster: 'about',
    role: 'support',
    decision: 'index',
    audience: 'Readers curious about the needle-felted character wandering the Agency workshop.',
    funnelStage: 'discover',
    intent: 'Tell Canon’s story through the wool, graphite sketches, gestures, and small repairs that shaped it.',
    primaryAction: 'Start with the hop',
    requiredTerms: ['Canon', 'felt', 'notebook', 'hop'],
    requiredLinks: ['/about', '/practice#practice-workbench'],
    schema: 'article',
    search: { changefreq: 'monthly', priority: '0.6', lastmod: '2026-11-24' },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  {
    path: '/about',
    cluster: 'about',
    role: 'pillar',
    decision: 'index',
    audience: 'Readers who want to know who answers the phone at CREATE SOMETHING .agency.',
    funnelStage: 'evaluate',
    intent: 'Introduce Micah Johnson and the hands-on diagnosis, engineering, and teaching behind the shop.',
    primaryAction: 'Talk through your workflow',
    requiredTerms: ['workflow', 'people', 'approval', 'instructions', 'trust'],
    requiredLinks: ['/services'],
    schema: 'page',
    search: {
      changefreq: 'monthly',
      priority: '0.7',
      lastmod: '2026-06-19'
    },
    selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
  },
  {
    path: '/workflows',
    cluster: 'workflow-library',
    role: 'pillar',
    decision: 'index',
    audience: 'Operators looking for straight answers on AI workflows and MCP without vendor fog.',
    funnelStage: 'discover',
    intent: 'Match one practical operating question to a clear guide and an owned proof surface.',
    primaryAction: 'Browse the guides',
    requiredTerms: ['workflow', 'guides', 'MCP', 'proof'],
    requiredLinks: ['/map'],
    schema: 'page',
    search: {
      changefreq: 'weekly',
      priority: '0.88',
      lastmod: '2026-08-09'
    },
    selfHealing: ['copy:heal', 'search-route:sync']
  },
  ...workflowMarketingDefinitions.map(
    (guide): MarketingPageEntry => ({
      path: `/workflows/${guide.slug}`,
      sourceRoute: '/workflows/[slug]',
      cluster: 'workflow-library',
      role: guide.role,
      decision: 'index',
      audience: 'Operators working through one concrete AI workflow, MCP, or review boundary.',
      funnelStage: 'understand',
      intent: `Answer the ${guide.term} question with plain steps, clear limits, and inspectable proof.`,
      primaryAction: 'Start a private workflow draft',
      requiredTerms: ['workflow', guide.term],
      requiredLinks: ['/workflows', guide.proof],
      schema: 'article',
      search: {
        changefreq: 'monthly',
        priority: guide.priority,
        lastmod: '2026-08-09'
      },
      selfHealing: ['copy:heal', 'search-route:sync', 'canonical-route:review']
    })
  )
];

export function scoreMarketingPage(
  entry: MarketingPageEntry,
  source: string,
  options: { plainLanguagePassed?: boolean } = {}
): MarketingPageScore {
  const plainLanguagePassed = options.plainLanguagePassed ?? true;
  const checks = [
    {
      id: 'route-job',
      label: 'Page has a defined funnel job',
      points: entry.intent && entry.audience && entry.funnelStage ? 12 : 0,
      max: 12,
      passed: Boolean(entry.intent && entry.audience && entry.funnelStage)
    },
    {
      id: 'seo',
      label: 'Page declares SEO title and description',
      points: hasSeoProp(source, 'title') && hasSeoProp(source, 'description') ? 14 : 0,
      max: 14,
      passed: hasSeoProp(source, 'title') && hasSeoProp(source, 'description')
    },
    {
      id: 'schema',
      label: `Page uses ${entry.schema} schema`,
      points:
        entry.schema === 'article'
          ? /ogType="article"/.test(source) && /publishedTime=/.test(source)
            ? 12
            : 0
          : /<SEO[\s\S]*?>/.test(source)
            ? 12
            : 0,
      max: 12,
      passed:
        entry.schema === 'article'
          ? /ogType="article"/.test(source) && /publishedTime=/.test(source)
          : /<SEO[\s\S]*?>/.test(source)
    },
    {
      id: 'primary-action',
      label: 'Page includes a direct next action',
      points:
        source.includes('agencyCoreMessaging') || source.includes(entry.primaryAction) ? 14 : 0,
      max: 14,
      passed: source.includes('agencyCoreMessaging') || source.includes(entry.primaryAction)
    },
    {
      id: 'routing',
      label: 'Page routes to related cluster pages',
      points: entry.requiredLinks.every(
        (link) => source.includes(`"${link}"`) || source.includes(`href: '${link}'`)
      )
        ? 14
        : 0,
      max: 14,
      passed: entry.requiredLinks.every(
        (link) => source.includes(`"${link}"`) || source.includes(`href: '${link}'`)
      )
    },
    {
      id: 'terms',
      label: 'Page contains required intent terms',
      points: entry.requiredTerms.every((term) => source.toLowerCase().includes(term.toLowerCase()))
        ? 14
        : 0,
      max: 14,
      passed: entry.requiredTerms.every((term) => source.toLowerCase().includes(term.toLowerCase()))
    },
    {
      id: 'plain-language',
      label: 'Page avoids known internal marketing language',
      points: plainLanguagePassed ? 12 : 0,
      max: 12,
      passed: plainLanguagePassed
    },
    {
      id: 'route-decision',
      label: 'Indexable pages have search metadata',
      points:
        entry.decision === 'index' &&
        entry.search.changefreq &&
        entry.search.priority &&
        entry.search.lastmod
          ? 8
          : entry.decision !== 'index' && entry.routeTarget
            ? 8
            : 0,
      max: 8,
      passed:
        (entry.decision === 'index' &&
          Boolean(entry.search.changefreq && entry.search.priority && entry.search.lastmod)) ||
        (entry.decision !== 'index' && Boolean(entry.routeTarget))
    }
  ];

  const total = checks.reduce((sum, check) => sum + check.points, 0);
  const maximum = checks.reduce((sum, check) => sum + check.max, 0);
  const percent = Math.round((total / maximum) * 100);

  return {
    total,
    maximum,
    percent,
    status:
      percent >= marketingPageMinimums.index
        ? 'strong'
        : percent >= marketingPageMinimums.route
          ? 'route-review'
          : 'archive-review',
    checks
  };
}

function hasSeoProp(source: string, propName: string): boolean {
  return new RegExp(`<SEO[\\s\\S]*?(?:\\{${propName}\\}|${propName}=)`).test(source);
}
