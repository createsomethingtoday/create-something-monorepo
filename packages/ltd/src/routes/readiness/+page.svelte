<script lang="ts">
  import TaskOpening from '$lib/components/TaskOpening.svelte';
	import { Button, SEO } from '@create-something/canon';
	import {
		assessWorkflowReadiness,
		readinessDimensions,
		type ReadinessAnswers
	} from '$lib/operator-library/readiness';

	let answers = $state<Partial<ReadinessAnswers>>({});

	const answeredCount = $derived(
		readinessDimensions.filter((dimension) => answers[dimension.id] !== undefined).length
	);
	const isComplete = $derived(answeredCount === readinessDimensions.length);
	const assessment = $derived(
		isComplete ? assessWorkflowReadiness(answers as ReadinessAnswers) : undefined
	);

	function setAnswer(id: keyof ReadinessAnswers, answer: boolean) {
		answers = { ...answers, [id]: answer };
	}

	function resetAssessment() {
		answers = {};
	}
</script>

<SEO
	title="Workflow readiness"
	description="Five quick questions to test whether a recurring workflow is ready for AI, or whether you're about to automate a misunderstanding."
	keywords="AI workflow readiness, AI governance assessment, operator playbook, workflow proof"
	propertyName="ltd"
	breadcrumbs={[
		{ name: 'Home', url: 'https://createsomething.ltd' },
		{ name: 'Readiness', url: 'https://createsomething.ltd/readiness' }
	]}
/>

<div class="readiness-page">
	<TaskOpening scene="separate-gates" caption="Access and sign-off are two separate gates. Passing one doesn't open the other.">
<div class="readiness-page__hero">
		<div class="readiness-page__intro">
		<p>CREATE SOMETHING .ltd · Workflow readiness</p>
		<h1>Check the footing before you automate the work.</h1>
		<p>
			Answer five yes-or-no questions about one recurring task. Nothing leaves your browser, and
			nobody asks for your email. You'll see what needs a human rule before an agent touches the
			work.
		</p>
		</div>

	</div>
</TaskOpening>

	<section class="readiness-page__assessment" aria-labelledby="assessment-title">
		<div class="readiness-page__progress" aria-live="polite">
			<span>Readiness check</span>
			<strong>{answeredCount} / {readinessDimensions.length}</strong>
		</div>
		<h2 id="assessment-title">Can this workflow carry its own weight?</h2>

		<div class="readiness-page__questions">
			{#each readinessDimensions as dimension, index}
				<fieldset>
					<legend><span>0{index + 1}</span>{dimension.question}</legend>
					<div>
						<button
							type="button"
							class:readiness-page__answer--selected={answers[dimension.id] === true}
							aria-pressed={answers[dimension.id] === true}
							onclick={() => setAnswer(dimension.id, true)}
						>Yes</button
						>
						<button
							type="button"
							class:readiness-page__answer--selected={answers[dimension.id] === false}
							aria-pressed={answers[dimension.id] === false}
							onclick={() => setAnswer(dimension.id, false)}
						>No</button
						>
					</div>
				</fieldset>
			{/each}
		</div>
	</section>

	{#if assessment}
		<section class="readiness-page__result" data-state={assessment.state} aria-live="polite">
			<p>State · {assessment.state}</p>
			{#if assessment.state === 'ready'}
				<h2>This workflow has clear footing.</h2>
				<p>All five checks passed. Pick the playbook that matches the task, then document the owner, pause point, and record format.</p>
			{:else if assessment.state === 'review'}
				<h2>{assessment.gaps.length === 1 ? 'One boundary needs a human decision.' : 'Two boundaries need a human decision.'}</h2>
				<p>Close the {assessment.gaps.length === 1 ? 'gap' : 'gaps'} below first, then run this check again before automating the task.</p>
			{:else}
				<h2>Do not automate this workflow yet.</h2>
				<p>{assessment.gaps.length} operating rules are missing. Start with the first gap below, and keep a person running the task until you name the rest.</p>
			{/if}

			{#if assessment.gaps.length}
				<ul>
					{#each assessment.gaps as gap}
						<li><strong>{gap.gap}</strong><span>{gap.detail}</span></li>
					{/each}
				</ul>
			{/if}

			<div class="readiness-page__result-actions">
				<Button href={assessment.nextAction.href}>{assessment.nextAction.label}</Button>
				<Button variant="secondary" onclick={resetAssessment}>Check another workflow</Button>
			</div>
		</section>
	{:else}
		<section class="readiness-page__next" aria-label="What happens next">
			<p>Finish all five questions to see the readiness state, the gaps to fix, and the playbook to open first.</p>
		</section>
	{/if}
</div>

<style>
	.readiness-page {
		min-height: 100%;
		background: var(--color-performance-panel, #fff);
		color: var(--color-performance-ink, #090909);
	}

	.readiness-page__hero,
	.readiness-page__assessment,
	.readiness-page__result,
	.readiness-page__next {
		padding: clamp(2rem, 6vw, 6rem) clamp(1rem, 8vw, 10rem);
	}

	.readiness-page__hero {
		background: var(--color-performance-ink, #090909);
		color: var(--color-performance-panel, #fff);
	}

	.readiness-page__intro > p:first-child,
	.readiness-page__progress,
	.readiness-page__result > p:first-child {
		margin: 0;
		font-family: var(--font-performance-mono);
		font-size: 0.75rem;
		font-weight: var(--font-performance-semibold);
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.readiness-page h1,
	.readiness-page h2 {
		margin: 0;
		font-weight: var(--font-performance-medium);
		letter-spacing: -0.055em;
		line-height: 0.98;
		text-wrap: balance;
	}

	.readiness-page h1 {
		max-width: 58rem;
		margin-top: 1rem;
		font-size: clamp(3.4rem, 8vw, 7.6rem);
	}

	.readiness-page h2 {
		max-width: 50rem;
		font-size: clamp(2rem, 4.5vw, 4.4rem);
	}

	.readiness-page__intro > p:last-child {
		max-width: 43rem;
		margin: 1.5rem 0 0;
		color: rgba(255, 255, 255, 0.72);
		font-size: clamp(1rem, 1.8vw, 1.3rem);
		line-height: 1.5;
	}

	.readiness-page__assessment {
		border-top: 1px solid var(--color-performance-line, #d7d7d2);
	}

	.readiness-page__progress {
		display: flex;
		justify-content: space-between;
		max-width: 58rem;
		margin-bottom: 1.2rem;
		color: var(--color-performance-muted, #5e6268);
	}

	.readiness-page__questions {
		max-width: 58rem;
		margin-top: 2.5rem;
		border-top: 1px solid var(--color-performance-line, #d7d7d2);
	}

	.readiness-page fieldset {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 1.5rem;
		align-items: center;
		margin: 0;
		padding: 1.25rem 0;
		border: 0;
		border-bottom: 1px solid var(--color-performance-line, #d7d7d2);
	}

	.readiness-page legend {
		font-size: clamp(1rem, 1.7vw, 1.28rem);
		line-height: 1.35;
	}

	.readiness-page legend span {
		display: inline-block;
		width: 2.7rem;
		color: var(--color-performance-signal, #3267d6);
		font-family: var(--font-performance-mono);
		font-size: 0.76rem;
	}

	.readiness-page fieldset > div {
		display: flex;
		gap: 0.45rem;
	}

	.readiness-page__questions button {
		min-width: 4.25rem;
		min-height: 2.75rem;
		border: 1px solid var(--color-performance-line-strong, #9c9c96);
		border-radius: 0;
		background: var(--color-performance-panel, #fff);
		color: var(--color-performance-ink, #090909);
		font: inherit;
		font-size: 0.9rem;
		font-weight: var(--font-performance-semibold);
		cursor: pointer;
	}

	.readiness-page__questions button:hover,
	.readiness-page__questions .readiness-page__answer--selected {
		border-color: var(--color-performance-ink, #090909);
		background: var(--color-performance-ink, #090909);
		color: var(--color-performance-panel, #fff);
	}

	.readiness-page__result {
		border-top: 1px solid var(--color-performance-line, #d7d7d2);
		border-left: 4px solid var(--color-performance-review);
		background: var(--color-performance-bg-elevated);
	}

	.readiness-page__result[data-state='ready'] {
		border-left-color: var(--color-performance-success);
		background: var(--color-performance-bg-elevated);
	}

	.readiness-page__result[data-state='blocked'] {
		border-left-color: var(--color-performance-error);
		background: var(--color-performance-bg-elevated);
	}

	.readiness-page__result > p:first-child {
		margin-bottom: 1rem;
		color: var(--color-performance-muted, #5e6268);
	}

	.readiness-page__result > p:not(:first-child),
	.readiness-page__next p {
		max-width: 43rem;
		margin: 1.25rem 0 0;
		color: var(--color-performance-muted, #5e6268);
		font-size: 1.1rem;
		line-height: 1.5;
	}

	.readiness-page__result ul {
		display: grid;
		gap: 0;
		max-width: 58rem;
		margin: 2rem 0 0;
		padding: 0;
		border-top: 1px solid var(--color-performance-line);
		list-style: none;
	}

	.readiness-page__result li {
		display: grid;
		grid-template-columns: minmax(0, 0.7fr) minmax(0, 1.3fr);
		gap: 1.5rem;
		padding: 1rem 0;
		border-bottom: 1px solid var(--color-performance-line);
	}

	.readiness-page__result li strong {
		font-size: 1rem;
	}

	.readiness-page__result li span {
		color: var(--color-performance-muted, #5e6268);
		line-height: 1.45;
	}

	.readiness-page__result-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: 2rem;
	}

	.readiness-page__next {
		border-top: 1px solid var(--color-performance-line, #d7d7d2);
		background: var(--color-performance-paper, #f3f3f0);
	}

	.readiness-page__next p {
		margin: 0;
	}

	@media (max-width: 47.99rem) {
		.readiness-page fieldset,
		.readiness-page__result li {
			grid-template-columns: 1fr;
			gap: 1rem;
		}
	}
</style>
