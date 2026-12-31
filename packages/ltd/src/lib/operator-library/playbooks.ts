import {
	OPERATOR_PLAYBOOKS,
	type OperatorPlaybook
} from '@create-something/playbook-mcp/operator-playbooks';

type PlaybookEditorialCopy = Pick<OperatorPlaybook, 'summary' | 'whenToUse' | 'opposition'>;

const LTD_PLAYBOOK_COPY: Record<OperatorPlaybook['slug'], PlaybookEditorialCopy> = {
	'inbound-triage': {
		summary:
			"Turn an incomplete request into one named next step, so the next owner doesn't start from zero.",
		whenToUse:
			'Requests land in several inboxes, and everyone assumes someone else took them.',
		opposition: [
			{
				title: 'Ambiguity',
				detail: 'A request arrives marked urgent with no stated outcome, no source link, and nobody named to decide.'
			},
			{
				title: 'Lost handoff',
				detail: 'The work changes hands, and the next person has to reconstruct the story from chat fragments.'
			}
		]
	},
	'decision-brief': {
		summary:
			'Put the facts, trade-offs, and one clear recommendation on one page, so the person deciding stops chasing updates.',
		whenToUse:
			'Half the facts live in chat, the rest sit in spreadsheets, and the decision is still waiting.',
		opposition: [
			{
				title: 'Scattered signal',
				detail: 'The facts live in separate tools, so nobody trusts a summary until they verify the source.'
			},
			{
				title: 'No owner',
				detail: 'The team has three strong opinions and zero names on the sign-off line.'
			}
		]
	},
	'exception-handoff': {
		summary:
			'Pause uncertain work before it commits a mistake, hand a human the exact blocker, and leave a clean rollback.',
		whenToUse:
			'An agent or script hits an edge case where guessing would be fast, fluent, and expensive to unwind.',
		opposition: [
			{
				title: 'Mistrust',
				detail: 'Automation acts without showing what it read or why, so people stop trusting the next run too.'
			},
			{
				title: 'Unreachable AI',
				detail: 'The agent lacks approved access or authority, so the work stalls unless someone can step in cleanly.'
			}
		]
	},
	'solo-control-tower': {
		summary:
			"Run several work lanes at once without losing track of who decides, what's actually done, and what still needs approval.",
		whenToUse:
			'Agents, repos, browsers, and chats are all moving at once, and every status ping wants to be the source of truth.',
		opposition: [
			{
				title: 'Context drift',
				detail: 'Parallel lanes wander off from the original goal until the original constraints disappear from view.'
			},
			{
				title: 'False closeout',
				detail: 'A passing local check or open browser tab gets mistaken for actual production proof.'
			}
		]
	}
};

export type { OperatorPlaybook };

export const playbooks: OperatorPlaybook[] = OPERATOR_PLAYBOOKS.map((playbook) => ({
	...playbook,
	...LTD_PLAYBOOK_COPY[playbook.slug]
}));

export function getPlaybook(slug: string): OperatorPlaybook | undefined {
	return playbooks.find((playbook) => playbook.slug === slug);
}
