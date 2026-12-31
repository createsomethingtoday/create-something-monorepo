<script lang="ts">
  import TaskOpening from '$lib/components/TaskOpening.svelte';
	import {
		Button,
		PerformanceCardGrid,
		SEO,
		type PerformanceCardItem
	} from '@create-something/canon';
	import { playbooks } from '$lib/operator-library/playbooks';

	const playbookCards: PerformanceCardItem[] = playbooks.map((playbook) => ({
		eyebrow: playbook.label,
		icon: 'check',
		title: playbook.title,
		detail: playbook.summary,
		points: [playbook.approvedWork, `Proof: ${playbook.proof}`],
		href: `/playbooks/${playbook.slug}`
	}));
</script>

<SEO
	title="Operator Playbooks"
	description="Operator playbooks for real AI work without the guesswork. Name the owner, draw the line, and keep proof of what ran."
	keywords="AI workflow playbooks, operator runbooks, AI readiness, workflow proof, controlled delegation"
	propertyName="ltd"
	breadcrumbs={[
		{ name: 'Home', url: 'https://createsomething.ltd' },
		{ name: 'Playbooks', url: 'https://createsomething.ltd/playbooks' }
	]}
/>

<TaskOpening scene="review-nook" caption="People and agents work better when both read from the same index card.">
<div class="ltd-operator-hero" aria-labelledby="playbooks-title">
	<div class="ltd-operator-hero__intro">
		<p class="ltd-operator-hero__eyebrow">CREATE SOMETHING .ltd / Operator playbooks</p>
		<h1 id="playbooks-title">Write the rules before you hand off the work.</h1>
		<p>Calling a bot "autonomous" doesn't tell it when to stop. Each playbook puts the rules in plain view: what can run, what waits for a human, and what proves the work happened.</p>
		<div class="ltd-operator-hero__actions">
			<Button href="/readiness">Check a workflow</Button>
			<Button href="/canon" variant="secondary">Read the Canon</Button>
		</div>
	</div>


	<ul class="ltd-operator-hero__proof" aria-label="The operating sequence">
		<li><span>01 / Pick</span><strong>One workflow</strong></li>
		<li><span>02 / Name</span><strong>One owner</strong></li>
		<li><span>03 / Draw</span><strong>One boundary</strong></li>
		<li><span>04 / File</span><strong>One receipt</strong></li>
	</ul>
</div>
</TaskOpening>

<section class="playbook-index" aria-labelledby="playbook-library-title">
	<div class="playbook-index__heading">
		<p class="playbook-index__eyebrow">The library</p>
		<h2 id="playbook-library-title">Pick the snag that keeps eating your week.</h2>
		<p>
			No dusty binders or checkbox rituals. Each playbook names who decides, and its runbook covers
			the live steps, checks, stop points, and recovery path.
		</p>
	</div>

	<PerformanceCardGrid items={playbookCards} columns={2} ariaLabel="Operator playbooks" />
</section>

<section class="playbook-note" aria-labelledby="playbook-note-title">
	<p class="playbook-note__eyebrow">Why handoffs stall</p>
	<h2 id="playbook-note-title">Unwritten rules fail at the worst hour.</h2>
	<p>
		Unclear goals, stranded records, silent runs, and missing sign-offs aren't rare accidents.
		They're what happens when a workflow lives only in someone's head. Each playbook writes those
		calls down before the handoff breaks.
	</p>
	<a href="/readiness">Test a workflow with the readiness check <span aria-hidden="true">→</span></a>
</section>

<style>
	.playbook-index,
	.playbook-note {
		padding: clamp(3.5rem, 8vw, 7rem) clamp(1rem, 5vw, 5rem);
	}

	.playbook-index {
		background: var(--color-performance-panel, #fff);
	}

	.playbook-index__heading {
		max-width: 48rem;
		margin-bottom: clamp(1.8rem, 4vw, 3.5rem);
	}

	.playbook-index__eyebrow,
	.playbook-note__eyebrow {
		margin: 0 0 0.8rem;
		color: var(--color-performance-muted, #5e6268);
		font-family: var(--font-performance-mono);
		font-size: 0.75rem;
		font-weight: var(--font-performance-semibold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.playbook-index h2,
	.playbook-note h2 {
		margin: 0;
		font-size: clamp(2rem, 4.1vw, 4rem);
		font-weight: var(--font-performance-medium);
		letter-spacing: -0.055em;
		line-height: 0.98;
		text-wrap: balance;
	}

	.playbook-index__heading > p:last-child,
	.playbook-note > p:not(.playbook-note__eyebrow) {
		max-width: 41rem;
		margin: 1.2rem 0 0;
		color: var(--color-performance-muted, #5e6268);
		font-size: clamp(1rem, 1.65vw, 1.2rem);
		line-height: 1.55;
	}

	.playbook-note {
		border-top: 1px solid var(--color-performance-line, #d7d7d2);
		background: var(--color-performance-ink, #090909);
		color: var(--color-performance-panel, #fff);
	}

	.playbook-note > p:not(.playbook-note__eyebrow) {
		color: rgba(255, 255, 255, 0.72);
	}

	.playbook-note a {
		display: inline-flex;
		gap: 0.5rem;
		margin-top: 1.75rem;
		color: inherit;
		font-weight: var(--font-performance-semibold);
		text-decoration-thickness: 1px;
		text-underline-offset: 0.25em;
	}

	@media (max-width: 47.99rem) {
		:global(.clear-card-grid--3) {
			grid-template-columns: 1fr;
		}
	}
</style>
