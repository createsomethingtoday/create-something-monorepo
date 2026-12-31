/**
 * The Circle Closes - Data Loader
 *
 * Loads live data for the hermeneutic circle experiment:
 * - Triad audit scores (self-audit)
 * - Circle state (connections and gaps between properties)
 * - Evidence (practice testing principles)
 */

import type { PageServerLoad } from './$types';

interface AuditData {
	scores: {
		dry: number;
		rams: number;
		heidegger: number;
		overall: number;
	};
	summary: {
		criticalCount: number;
		highCount: number;
		mediumCount: number;
		lowCount: number;
		totalViolations: number;
	};
	storedAt?: number;
	commitHash?: string;
	isSelfAudit?: boolean;
}

interface CircleNode {
	domain: 'ltd' | 'io' | 'space' | 'agency';
	count: number;
	active: boolean;
	label: string;
	sublabel: string;
}

interface CircleEdge {
	from: 'ltd' | 'io' | 'space' | 'agency';
	to: 'ltd' | 'io' | 'space' | 'agency';
	strength: number;
}

interface CircleState {
	nodes: CircleNode[];
	edges: CircleEdge[];
	lastUpdated: number;
}

interface PrincipleEvidence {
	principleId: string;
	principleTitle: string;
	masterName: string;
	experiments: {
		slug: string;
		title: string;
		domain: 'io' | 'space' | 'agency';
	}[];
	evidenceCount: number;
	status: 'corroborating' | 'refuting' | 'insufficient';
}

interface EvidenceState {
	evidence: {
		principleId: string;
		principleTitle: string;
		masterId: string;
		masterName: string;
		experiments: {
			slug: string;
			title: string;
			domain: 'io' | 'space' | 'agency';
		}[];
		evidenceCount: number;
	}[];
	summary: {
		totalPrinciples: number;
		principlesWithEvidence: number;
		totalExperiments: number;
		coveragePercent: number;
	};
}

export const load: PageServerLoad = async ({ platform, fetch }) => {
	const kv = platform?.env?.CIRCLE_DATA;
	const db = platform?.env?.DB;

	// Initialize with empty/loading states
	let auditData: AuditData | null = null;
	let selfAuditData: AuditData | null = null;
	let circleState: CircleState | null = null;
	let evidence: PrincipleEvidence[] = [];

	try {
		// Load audit data from KV
		if (kv) {
			const [auditRaw, selfAuditRaw] = await Promise.all([
				kv.get('audit:latest', 'json'),
				kv.get('audit:self:latest', 'json')
			]);
			auditData = auditRaw as AuditData | null;
			selfAuditData = selfAuditRaw as AuditData | null;
		}

		// Load circle state from API (which handles caching)
		const circleResponse = await fetch('/api/circle');
		if (circleResponse.ok) {
			circleState = await circleResponse.json();
		}

		// Load evidence from local API (which aggregates canon_references)
		try {
			const evidenceResponse = await fetch('/api/evidence');
			if (evidenceResponse.ok) {
				const evidenceState: EvidenceState = await evidenceResponse.json();
				// Transform to PrincipleEvidence format
				evidence = evidenceState.evidence.map((e) => ({
					principleId: e.principleId,
					principleTitle: e.principleTitle,
					masterName: e.masterName,
					experiments: e.experiments,
					evidenceCount: e.evidenceCount,
					// Status based on evidence count
					status:
						e.evidenceCount >= 2
							? 'corroborating'
							: e.evidenceCount === 1
								? 'insufficient'
								: 'insufficient'
				}));
			}
		} catch {
			// Fall back to mock data for development
			evidence = getMockEvidence();
		}
	} catch (error) {
		console.error('Failed to load circle data:', error);
	}

	// Experiment metadata
	const experiment = {
		id: 'the-circle-closes',
		slug: 'the-circle-closes',
		title: 'The Circle Closes',
		subtitle: 'Testing our own standards in public',
		description:
			'Three live checks on the hermeneutic circle: grading our own code, mapping links across all four properties, and logging whether practice backs up the Canon.',
		excerpt_short: 'The hermeneutic circle tested against live code',
		excerpt_long:
			'This experiment connects three live checks. The codebase grades itself against its own rules, maps links and gaps across all four properties, and logs whether practice backs up the Canon.',
		category: 'meta',
		tags: ['Hermeneutics', 'Heidegger', 'Self-Reference', 'The Circle'],
		reading_time_minutes: 7,
		difficulty: 'advanced',
		created_at: '2025-11-28',
		updated_at: '2025-11-28'
	};

	return {
		experiment,
		auditData,
		selfAuditData,
		circleState,
		evidence
	};
};

// Mock evidence for development/fallback
function getMockEvidence(): PrincipleEvidence[] {
	return [
		{
			principleId: 'rams-principle-10',
			principleTitle: 'Good design is as little design as possible',
			masterName: 'Dieter Rams',
			experiments: [
				{
					slug: 'motion-ontology',
					title: 'Motion Ontology',
					domain: 'space'
				},
				{
					slug: 'minimal-capture',
					title: 'Minimal Capture',
					domain: 'space'
				}
			],
			evidenceCount: 2,
			status: 'corroborating'
		},
		{
			principleId: 'rams-principle-5',
			principleTitle: 'Good design is unobtrusive',
			masterName: 'Dieter Rams',
			experiments: [
				{
					slug: 'motion-ontology',
					title: 'Motion Ontology',
					domain: 'space'
				}
			],
			evidenceCount: 1,
			status: 'insufficient'
		},
		{
			principleId: 'heidegger-hermeneutic-circle',
			principleTitle: 'The Hermeneutic Circle',
			masterName: 'Martin Heidegger',
			experiments: [
				{
					slug: 'praxis',
					title: 'Integration Praxis',
					domain: 'space'
				},
				{
					slug: 'understanding-graphs',
					title: 'Understanding Graphs',
					domain: 'io'
				}
			],
			evidenceCount: 2,
			status: 'corroborating'
		}
	];
}
