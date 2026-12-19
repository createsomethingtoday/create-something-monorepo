import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getFileBasedExperiment } from '$lib/config/fileBasedExperiments';
import { transformExperimentToPaper } from '@create-something/canon';

// Load all experiment content markdown files at build time
const contentFiles = import.meta.glob('/content/experiments/*.md', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;

/**
 * Strip YAML frontmatter from markdown content.
 * Frontmatter is delimited by --- at the start of the file.
 */
function stripFrontmatter(raw: string): string {
	const trimmed = raw.trimStart();
	if (!trimmed.startsWith('---')) return trimmed;
	const endIndex = trimmed.indexOf('---', 3);
	if (endIndex === -1) return trimmed;
	return trimmed.slice(endIndex + 3).trimStart();
}

/**
 * Get markdown content for a file-based experiment by slug.
 */
function getExperimentContent(slug: string): string | null {
	const key = `/content/experiments/${slug}.md`;
	const raw = contentFiles[key];
	if (!raw) return null;
	return stripFrontmatter(raw);
}

// Cross-property experiments: experiments that live on other properties
// Redirect to the canonical location
const CROSS_PROPERTY_REDIRECTS: Record<string, string> = {
	'minimal-capture': 'https://createsomething.space/experiments/minimal-capture',
	'motion-ontology': 'https://createsomething.space/experiments/motion-ontology'
};

// File-based experiments that have dedicated route files (with custom interactive content)
const FILE_BASED_WITH_ROUTES = new Set([
	'agentic-visualization',
	'ai-native-filtering',
	'data-patterns',
	'ascii-renderer',
	'canvas-interactivity',
	'ic-mvp-pipeline',
	'kinetic-typography',
	'living-arena',
	'living-arena-gpu',
	'render-preview',
	'render-studio',
	'spritz',
	'text-revelation'
]);

export const load: PageServerLoad = async ({ params }) => {
	const { slug } = params;

	// Redirect cross-property experiments to their canonical location
	if (Object.hasOwn(CROSS_PROPERTY_REDIRECTS, slug)) {
		throw redirect(301, CROSS_PROPERTY_REDIRECTS[slug]);
	}

	// Webflow Cloud owns journal documents. Pages only serves registered
	// experiments here, with dedicated interactive routes handled separately.
	const experiment = getFileBasedExperiment(slug);
	if (!experiment || FILE_BASED_WITH_ROUTES.has(slug)) {
		throw error(404, 'Experiment not found');
	}

	const paper = transformExperimentToPaper(experiment);
	const content = getExperimentContent(slug);
	return {
		paper: content ? { ...paper, content } : paper,
		relatedPapers: []
	};
};
