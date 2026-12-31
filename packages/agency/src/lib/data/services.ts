/**
 * Products and Services Data
 *
 * Full MCP portfolio and delivery positioning for the /products page.
 * Categories: featured, developer-tools, framework, integration, client.
 */

export type ProductCategory = 'featured' | 'developer-tools' | 'framework' | 'integration' | 'client';

export interface Product {
	id: string;
	title: string;
	description: string;
	pricing: string;
	timeline: string;
	stripeProductId?: string;
	stripePriceId?: string;
	/** Short phrase displayed under the title */
	tagline?: string;
	/** Badge text, e.g. "Free & Open Source" */
	badge?: string;
	/** Category for grouping on the products page */
	category?: ProductCategory;
	/** Link destination — detail page path or external URL */
	href?: string;
	/** npm package name for installable products */
	npmPackage?: string;
	/** Client name for portfolio items */
	client?: string;
	/** Integration platforms for portfolio items */
	integrations?: string[];
}

export const products: Product[] = [
	// ─── Featured ────────────────────────────────────────────────
	{
		id: 'loom',
		title: 'Loom Archive',
		tagline: 'What taught us agents need a shared task log',
		description:
			'Archived MCP coordination work that proved agents wander without explicit owners, checkpoints, and recovery steps. Our active repository work now tracks tasks in Linear.',
		badge: 'Historical Proof',
		category: 'featured',
		href: '/products/loom',
		npmPackage: '@createsomething/loom-mcp',
		pricing: 'Archived',
		timeline: 'Linear-first coordination'
	},
	{
		id: 'ground',
		title: 'Ground',
		tagline: 'Code checks that ask for proof before the lecture',
		description:
			'Forces coding agents to inspect TypeScript, JavaScript, and SvelteKit files before claiming anything is duplicated, dead, or orphaned.',
		badge: 'Free & Open Source',
		category: 'featured',
		href: '/products/ground',
		npmPackage: '@createsomething/ground-mcp',
		pricing: 'Free',
		timeline: 'Instant setup'
	},

	// ─── Developer Tools ─────────────────────────────────────────
	{
		id: 'triad-audit',
		title: 'Triad Audit',
		tagline: 'Three blunt questions for an overgrown codebase',
		description:
			'Checks for duplication (DRY), excess (Rams), and orphaned pieces (Heidegger), then points to what to unify, cut, or reconnect.',
		badge: 'Free & Open Source',
		category: 'developer-tools',
		href: 'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/triad-audit',
		npmPackage: '@createsomething/triad-audit',
		pricing: 'Free',
		timeline: 'Instant setup'
	},
	{
		id: 'learn',
		title: 'Learn',
		tagline: 'Practice the Subtractive Triad inside Claude Code',
		description:
			'An interactive MCP server for working through CREATE SOMETHING lessons, hands-on exercises, and code reflections instead of reading slide decks.',
		badge: 'Free & Open Source',
		category: 'developer-tools',
		href: 'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/learn',
		npmPackage: '@createsomething/learn',
		pricing: 'Free',
		timeline: 'Instant setup'
	},
	{
		id: 'seeing',
		title: 'Seeing',
		tagline: 'A Gemini CLI extension for catching clutter early',
		description:
			'Flags duplication, excess, and broken connections before you start rewriting files. Ships as a lightweight Gemini extension.',
		badge: 'Free & Open Source',
		category: 'developer-tools',
		href: 'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/seeing',
		npmPackage: '@createsomething/seeing',
		pricing: 'Free',
		timeline: 'Instant setup'
	},

	// ─── Framework & Infrastructure ──────────────────────────────
	{
		id: 'three-tier-framework',
		title: 'Three-Tier Framework',
		tagline: 'Database, Automation, and Judgment as an MCP server',
		description:
			'Packages our framework as Resources, Tools, and Prompts so agents can review architectures, trace bugs, and map boundaries consistently.',
		badge: 'Open Source',
		category: 'framework',
		href: 'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/three-tier-framework-mcp',
		pricing: 'Free',
		timeline: 'Instant setup'
	},
	{
		id: 'substrate',
		title: 'Substrate',
		tagline: 'An agent-native data layer on Cloudflare',
		description:
			'MCP-managed workspaces backed by D1 and R2. Agents read and write structured records and files directly instead of clicking around another dashboard.',
		badge: 'Open Source',
		category: 'framework',
		href: 'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/substrate-mcp',
		pricing: 'Free',
		timeline: 'Requires Cloudflare setup'
	},

	// ─── Integration MCPs ────────────────────────────────────────
	{
		id: 'schedule',
		title: 'Schedule',
		tagline: 'Shared scheduling with backfill, forecast, and conflict checks',
		description:
			'Handles calendar updates, conflict detection, backfill, and forecasting in deterministic code. Runs as a Cloudflare Worker with SSE transport for AI clients.',
		badge: 'Open Source',
		category: 'integration',
		href: 'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/schedule-mcp',
		pricing: 'Free',
		timeline: 'Requires Cloudflare setup'
	},
	{
		id: 'webflow-site-analyzer',
		title: 'Webflow Site Analyzer',
		tagline: 'SEO, structure, and performance checks for Webflow sites',
		description:
			'Inspects Webflow pages for SEO gaps, structural snags, performance bottlenecks, and Designer metadata. Beats checking twenty browser tabs by hand.',
		badge: 'Open Source',
		category: 'integration',
		href: 'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/webflow-site-analyzer-mcp',
		pricing: 'Free',
		timeline: 'Requires Webflow access'
	},
	{
		id: 'webflow-marketplace',
		title: 'Webflow Marketplace',
		tagline: 'Template similarity checks and marketplace asset analysis',
		description:
			'MCP server for Webflow Marketplace review work. Runs MinHash, LSH, and PageRank similarity checks alongside asset and framework detection.',
		badge: 'Open Source',
		category: 'integration',
		href: 'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/webflow-mcp',
		pricing: 'Free',
		timeline: 'Requires Webflow access'
	},
	{
		id: 'community',
		title: 'Community',
		tagline: 'Drafted community replies that wait for a human',
		description:
			'Watches channels, drafts replies, and queues them for human approval before anything posts. Keeps your voice online without letting a bot freelance.',
		badge: 'Open Source',
		category: 'integration',
		href: 'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/community-mcp',
		pricing: 'Free',
		timeline: 'Instant setup'
	},
	{
		id: 'social',
		title: 'Social',
		tagline: 'LinkedIn scheduling and review through MCP',
		description:
			'Manages a LinkedIn calendar through MCP so you can draft, schedule, and review posts without leaving your working tools.',
		badge: 'Open Source',
		category: 'integration',
		href: 'https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/social-mcp',
		pricing: 'Free',
		timeline: 'Instant setup'
	},

	// ─── Client Portfolio ────────────────────────────────────────
	{
		id: 'halfdozen',
		title: 'Half Dozen Sync Suite',
		tagline: 'Syncing Gmail, YouTube, and Zoom Clips into Notion',
		description:
			'Three custom MCP servers moving Gmail threads, YouTube playlist transcripts, and Zoom Clips into Notion with contact matching, browser automation, and email notices. Delivered with Codex setup, policy, and runbook.',
		badge: 'Custom Build',
		category: 'client',
		client: 'Half Dozen',
		integrations: ['Gmail', 'YouTube', 'Zoom', 'Notion', 'Steel.dev'],
		pricing: 'Custom',
		timeline: 'Custom project'
	},
	{
		id: 'outerfields',
		title: 'Outerfields PCN',
		tagline: 'Guided platform documentation for builders',
		description:
			'Custom MCP server for the OUTERFIELDS Premium Content Network covering component lookup, pattern guidance, deployment steps, and architecture notes. Delivered with Codex setup, policy, and runbook.',
		badge: 'Custom Build',
		category: 'client',
		client: 'Outerfields',
		integrations: ['Cloudflare Workers', 'MCP Remote'],
		pricing: 'Custom',
		timeline: 'Custom project'
	}
];

/**
 * Get products by category
 */
export function getProductsByCategory(category: ProductCategory): Product[] {
	return products.filter((p) => p.category === category);
}

/**
 * Get a product by its slug/id
 */
export function getOfferingBySlug(slug: string): Product | undefined {
	return products.find((p) => p.id === slug);
}
