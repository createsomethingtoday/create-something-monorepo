import { projectScene, sceneImage } from './scenes';
export const projectKinds = [
  'System',
  'Workflow',
  'Skill',
  'Plugin',
  'Tool',
  'Building block'
] as const;
export type ProjectKind = (typeof projectKinds)[number];
export interface WorkshopProject {
  slug: string;
  name: string;
  kind: ProjectKind;
  summary: string;
  source: string;
  usage: string;
  limit: string;
  related: string[];
  image: string;
  featured: boolean;
  distribution: 'Package' | 'Source' | 'Plugin';
  install?: string;
}
/** Curated public destinations; this is not the private discovery inventory. */
export const projects: WorkshopProject[] = [
  {
    slug: 'ground',
    name: 'Ground',
    kind: 'System',
    summary: 'Make your agent check the code before swearing something is unused.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/ground',
    usage:
      'Run code verification via the CLI, MCP server, or GitHub Action to check duplicate, dead-code, and orphan findings against evidence in your codebase.',
    limit:
      'Ground reports advisory findings only. Review every finding before you edit or delete code, and check the package documentation for supported platforms.',
    related: ['policy-os', 'triad-review'],
    image: sceneImage(projectScene('ground')),
    featured: true,
    distribution: 'Package',
    install: 'https://www.npmjs.com/package/@createsomething/ground-mcp'
  },
  {
    slug: 'workflow-compiler',
    name: 'Workflow Compiler',
    kind: 'Workflow',
    summary: 'Turn a recurring workflow into a plan you can check before anything runs.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/workflow-compiler',
    usage:
      'Define a recurring task, compile its boundaries, and run deterministic checks before connecting live execution. Ships with a paired Codex skill.',
    limit:
      'The compiler does not call external providers or grant access to the systems in your workflow.',
    related: ['workflow-runtime', 'policy-os'],
    image: sceneImage(projectScene('workflow-compiler')),
    featured: true,
    distribution: 'Package',
    install: 'https://www.npmjs.com/package/@createsomething/workflow-compiler'
  },
  {
    slug: 'three-tier-framework',
    name: 'Three-Tier Framework',
    kind: 'Skill',
    summary: 'Sort out what holds state, what does the work, and who makes the call.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/pi-three-tier-framework',
    usage:
      'Install the Pi package to separate a system into Database (state), Automation (execution), and Judgment (human decisions) before writing glue code. Includes the deep-module-design skill.',
    limit:
      'This package provides a design method and agent guidance. It does not operate or modify your systems.',
    related: ['deep-module-design', 'policy-os'],
    image: sceneImage(projectScene('three-tier-framework')),
    featured: true,
    distribution: 'Package',
    install: 'https://www.npmjs.com/package/@createsomething/pi-three-tier-framework'
  },
  {
    slug: 'policy-os',
    name: 'Policy OS starter',
    kind: 'Skill',
    summary: 'Give an agent a real scope, a test loop, and a clear stopping point.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/pi-policy-os',
    usage:
      'Add intent mapping, test-first slices, and structured debugging to Pi agents so they stop wandering mid-task.',
    limit:
      'This starter supplies workflow guidance and quality gates. Hosting and managed operation remain separate.',
    related: ['intent-mapping', 'debug-feedback-loop', 'tdd-vertical-slice'],
    image: sceneImage(projectScene('policy-os')),
    featured: true,
    distribution: 'Package',
    install: 'https://www.npmjs.com/package/@createsomething/pi-policy-os'
  },
  {
    slug: 'template-preflight',
    name: 'Webflow Template Preflight',
    kind: 'Tool',
    summary: 'Catch obvious template snags before a human reviewer has to.',
    source: 'https://github.com/createsomethingtoday/webflow-template-preflight',
    usage:
      'Run the creator checklist, Claude skill, and structural HTML checks to tidy up a Webflow template before submission.',
    limit:
      'Preflight checks support submission preparation. Passing local checks does not guarantee Webflow Marketplace acceptance.',
    related: [],
    image: sceneImage(projectScene('template-preflight')),
    featured: false,
    distribution: 'Source'
  },
  {
    slug: 'app-preflight',
    name: 'Webflow App Preflight',
    kind: 'Tool',
    summary: 'Inspect a Webflow app bundle and its runtime before you submit it.',
    source: 'https://github.com/createsomethingtoday/webflow-app-preflight',
    usage:
      'Walk through the public preflight checks to inspect your app bundle and validate server-owned runtime behavior before review.',
    limit:
      'You must supply the app source and its configuration. Final review and acceptance remain with Webflow.',
    related: ['template-preflight'],
    image: sceneImage(projectScene('app-preflight')),
    featured: false,
    distribution: 'Source'
  },
  {
    slug: 'canon-plugin',
    name: 'Canon',
    kind: 'Plugin',
    summary: 'Catch stray hex codes and rogue spacing before they multiply.',
    source: 'https://github.com/createsomethingtoday/claude-plugins',
    usage:
      'Audit CSS and design-token usage with the Canon methodology plugin before hardcoded styles creep into your components.',
    limit:
      'This entry is a Claude Code plugin. Follow the repository installation instructions and review the rules for your project.',
    related: [],
    image: sceneImage(projectScene('canon-plugin')),
    featured: false,
    distribution: 'Plugin'
  },
  {
    slug: 'triad-review',
    name: 'Hermeneutic Review',
    kind: 'Plugin',
    summary: 'A three-pass code review for cutting what nobody needed to add.',
    source: 'https://github.com/createsomethingtoday/claude-plugins',
    usage:
      'Run three focused passes on a diff: spot duplication, question every new abstraction, and check how the change fits the surrounding system.',
    limit:
      'This entry is a Claude Code plugin. Follow the repository installation instructions and review the rules for your project.',
    related: [],
    image: sceneImage(projectScene('triad-review')),
    featured: false,
    distribution: 'Plugin'
  },
  {
    slug: 'voice-validator',
    name: 'Voice Validator',
    kind: 'Plugin',
    summary: 'Flag vague claims, hollow jargon, and sentences that dodge the point.',
    source: 'https://github.com/createsomethingtoday/claude-plugins',
    usage:
      'Scan drafts for filler adjectives, unsupported boasts, and missing proof before anything lands in a repo or on a live page.',
    limit:
      'This entry is a Claude Code plugin. Follow the repository installation instructions and review the rules for your project.',
    related: [],
    image: sceneImage(projectScene('voice-validator')),
    featured: false,
    distribution: 'Plugin'
  },
  {
    slug: 'understanding-graphs',
    name: 'Understanding Graphs',
    kind: 'Plugin',
    summary: 'Map the dependencies that matter before you touch a fragile file.',
    source: 'https://github.com/createsomethingtoday/claude-plugins',
    usage:
      'Build a small, readable map of the modules and links you need to understand before changing a codebase.',
    limit:
      'This entry is a Claude Code plugin. Follow the repository installation instructions and review the rules for your project.',
    related: [],
    image: sceneImage(projectScene('understanding-graphs')),
    featured: false,
    distribution: 'Plugin'
  },
  {
    slug: 'intent-mapping',
    name: 'Intent Mapping',
    kind: 'Skill',
    summary: 'Settle the open questions before the agent writes four hundred lines.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/pi-policy-os/skills/intent-mapping',
    usage:
      'Turn a fuzzy request into a concrete goal, bounded scope, verification plan, and clear handoff before implementation starts.',
    limit:
      'This skill is part of a Pi package. Review its repository-specific instructions before you adapt it to another environment.',
    related: ['policy-os'],
    image: sceneImage(projectScene('intent-mapping')),
    featured: false,
    distribution: 'Source'
  },
  {
    slug: 'debug-feedback-loop',
    name: 'Debug Feedback Loop',
    kind: 'Skill',
    summary: 'Reproduce the bug first so nobody fixes the wrong thing twice.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/pi-policy-os/skills/debug-feedback-loop',
    usage:
      'Anchor an agent to an observable failing case so it checks each edit against real output instead of guessing.',
    limit:
      'This skill is part of a Pi package. Review its repository-specific instructions before you adapt it to another environment.',
    related: ['policy-os'],
    image: sceneImage(projectScene('debug-feedback-loop')),
    featured: false,
    distribution: 'Source'
  },
  {
    slug: 'tdd-vertical-slice',
    name: 'TDD Vertical Slice',
    kind: 'Skill',
    summary: 'Prove one thin slice works before rewiring the whole building.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/pi-policy-os/skills/tdd-vertical-slice',
    usage:
      'Build one small, user-visible behavior end to end with a failing test first, then expand only after it turns green.',
    limit:
      'This skill is part of a Pi package. Review its repository-specific instructions before you adapt it to another environment.',
    related: ['policy-os'],
    image: sceneImage(projectScene('tdd-vertical-slice')),
    featured: false,
    distribution: 'Source'
  },
  {
    slug: 'deep-module-design',
    name: 'Deep Module Design',
    kind: 'Skill',
    summary: 'Keep the interface small so the hard work stays tucked inside.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/pi-three-tier-framework/skills/deep-module-design',
    usage:
      'Review module boundaries, public interfaces, locality, and testability before splitting one clear file into six nervous wrappers.',
    limit:
      'This skill is part of a Pi package. Review its repository-specific instructions before you adapt it to another environment.',
    related: ['three-tier-framework'],
    image: sceneImage(projectScene('deep-module-design')),
    featured: false,
    distribution: 'Source'
  },
  {
    slug: 'ascii-renderer',
    name: 'ASCII Renderer',
    kind: 'Building block',
    summary: 'Turn images into crisp ASCII by matching glyph shapes, not brightness alone.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/ascii-renderer',
    usage:
      'Inspect the six-dimensional character matching and contrast pipeline, then plug it into terminal visuals or canvas experiments.',
    limit:
      'This entry is a source library. Review its attribution, dependencies, and examples before you integrate it.',
    related: [],
    image: sceneImage(projectScene('ascii-renderer')),
    featured: false,
    distribution: 'Source'
  },
  {
    slug: 'simulation',
    name: 'Simulation',
    kind: 'Building block',
    summary: 'Give a demo seeded, time-aware state so it behaves the same twice.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/simulation',
    usage:
      'Run the Rust/WASM simulation engine to produce repeatable demo states when live data would be noisy or unavailable.',
    limit: 'Synthetic demo output is not production evidence.',
    related: [],
    image: sceneImage(projectScene('simulation')),
    featured: false,
    distribution: 'Source'
  },
  {
    slug: 'spritz',
    name: 'Spritz',
    kind: 'Building block',
    summary: 'Show text one word at a time for pacing tests and motion reels.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/spritz',
    usage:
      'Add this reusable rapid-serial text component (RSVP) to reading interfaces, pacing experiments, or tight video sequences.',
    limit:
      'Evaluate this format for your audience. Rapid serial presentation does not establish reading speed or accessibility benefits.',
    related: [],
    image: sceneImage(projectScene('spritz')),
    featured: false,
    distribution: 'Source'
  },
  {
    slug: 'canon-tokens',
    name: 'Canon Tokens',
    kind: 'Building block',
    summary: 'Framework-free CSS tokens for spacing, color, and surfaces that agree with each other.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/canon-tokens',
    usage:
      'Read or borrow the raw CSS design tokens (custom properties) for spacing, color, and surface contrast without dragging in a component framework.',
    limit:
      'This entry is a source reference. Check color contrast in your rendered interface and verify packaging before installation.',
    related: [],
    image: sceneImage(projectScene('canon-tokens')),
    featured: false,
    distribution: 'Source'
  },
  {
    slug: 'tufte',
    name: 'Tufte',
    kind: 'Building block',
    summary: 'Charts and tables that put the numbers first and leave the confetti out.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/tufte',
    usage:
      'Inspect the data-visualization components and examples to build high-density displays without decorative clutter.',
    limit:
      'This entry is a source library. Review its workspace dependencies before you reuse it in another project.',
    related: [],
    image: sceneImage(projectScene('tufte')),
    featured: false,
    distribution: 'Source'
  },
  {
    slug: 'render-pipeline',
    name: 'Render Pipeline',
    kind: 'Building block',
    summary: 'Tie every rendered image or clip back to the exact recipe that made it.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/render-pipeline',
    usage:
      'Inspect render recipes, asset hashes, GLB checks, and output records to trace every frame back to its scene file.',
    limit:
      'Local rendering requires the documented tools and source assets that you have permission to use.',
    related: [],
    image: sceneImage(projectScene('render-pipeline')),
    featured: false,
    distribution: 'Source'
  },
  {
    slug: 'workflow-runtime',
    name: 'Workflow Runtime',
    kind: 'Building block',
    summary: 'Run compiled workflow plans through a deterministic core, step by step.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/workflow-runtime',
    usage:
      'Inspect the provider-neutral runtime beneath compiled workflows so every execution step stays auditable and repeatable.',
    limit:
      'This entry is a source module. External systems require their own adapters and credentials. Reference fixtures are not live results.',
    related: [],
    image: sceneImage(projectScene('workflow-runtime')),
    featured: false,
    distribution: 'Source'
  },
  {
    slug: 'mcp-core',
    name: 'MCP Core',
    kind: 'Building block',
    summary: 'Keep MCP tools and resources scoped to the right account.',
    source:
      'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/mcp-core',
    usage:
      'Inspect account context, authorization providers, scoped servers, and token-store adapters for building multi-tenant MCP servers.',
    limit:
      'This entry is a source module. Integration requires an explicit access policy and configured credentials. This module does not supply them.',
    related: [],
    image: sceneImage(projectScene('mcp-core')),
    featured: false,
    distribution: 'Source'
  }
];
export function filterProjects(query = '', kind = ''): WorkshopProject[] {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return projects.filter(
    (project) =>
      (!kind || project.kind === kind) &&
      terms.every((term) =>
        `${project.name} ${project.kind} ${project.summary} ${project.usage}`
          .toLowerCase()
          .includes(term)
      )
  );
}
export const workbenchTools = [
  {
    name: 'Code Playground',
    href: '/playground',
    description: 'Write the same task as XML tool calls and as plain code, then compare time and focus.'
  },
  {
    name: 'Praxis',
    href: '/praxis',
    description: 'Fix broken integration drills against a simulated API instead of skimming another diagram.'
  },
  {
    name: 'Motion Lab',
    href: '/motion',
    description: 'Point it at a public URL and pull apart its animation timing and easing.'
  },
  {
    name: 'Data Studio',
    href: '/data',
    description: 'Live NBA feeds, box scores, and historical snapshots tested under real cache and refresh cycles.'
  },
  {
    name: 'Discover',
    href: '/discover',
    description: 'Trace how six core concepts show up across CREATE SOMETHING properties.'
  }
];
