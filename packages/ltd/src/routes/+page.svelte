<script lang="ts">
  import '$lib/open-shelf.css';
  import { canonTaskScenes } from '$lib/canon-task-scenes';
  const libraryArt = canonTaskScenes['operating-library'];
	import {
		PerformanceCardGrid,
		SEO,
		NewsletterSignup,
		PropertyFunnel,
		type PerformanceCardItem
	} from '@create-something/canon';
	import { playbooks } from '$lib/operator-library/playbooks';

	const oppositionCards: PerformanceCardItem[] = [
		{
			eyebrow: '01 · Clarity',
			icon: 'search',
			title: 'Guesswork',
			detail:
				"Nobody wrote down what 'done' looks like, so the team and the model invent their own versions."
		},
		{
			eyebrow: '02 · Access',
			icon: 'settings',
			title: 'Locked drawers',
			detail:
				"The context or permission needed to act sits in someone's inbox, or outside what the tool is allowed to touch."
		},
		{
			eyebrow: '03 · Trust',
			icon: 'document',
			title: 'Unlogged runs',
			detail:
				'Something fired overnight, and nobody can tell why it ran, who signed off, or how to put it back.'
		}
	];
</script>

<SEO
	title="The Operating Library for AI Work"
	description="Playbooks, decision principles, and operational standards for AI work with a named owner, a clear boundary, and a record you can check."
	keywords="AI workflow playbooks, operator runbooks, AI readiness, workflow proof, controlled delegation"
	ogImage="/og-image.png"
	propertyName="ltd"
/>

<div class="open-shelf" data-ltd-revision="open-shelf-a-cre-2463-v1">
<section class="open-shelf-hero" aria-labelledby="library-title">
<div class="ltd-operator-hero" aria-labelledby="library-title">
	<div class="ltd-operator-hero__intro">
		<p class="ltd-operator-hero__eyebrow">CREATE SOMETHING .ltd / The operating library</p>
		<h1 id="library-title">Good rules outlast clever prompts.</h1>
		<p>Start with one recurring workflow nobody enjoys explaining twice. Leave with a playbook that names what AI can run, where a person steps in, and what record proves what ran.</p>
		<div class="ltd-operator-hero__actions">
			<a class="open-shelf-primary" href="/playbooks">Pick a playbook <span aria-hidden="true">↗</span></a>
			<a class="open-shelf-secondary" href="/readiness">Check a workflow <span aria-hidden="true">→</span></a>
		</div>
	</div>
</div>
<figure class="open-shelf-scene">
  <img src={libraryArt.src} srcset={libraryArt.srcset} sizes="(min-width: 1051px) 43vw, (min-width: 900px) 44vw, (min-width: 768px) 540px, 88vw" width={libraryArt.width} height={libraryArt.height} alt="Soft felt Canon holds an operating-rule folder beside a warm wooden library cabinet." loading="eager" fetchpriority="high" decoding="async" />
  <figcaption>Concept illustration</figcaption>
</figure>
</section>

<div class="opening-proof">
<ul class="ltd-operator-hero__proof" aria-label="The operating sequence">
		<li><span>01 / Pick</span><strong>One workflow</strong></li>
		<li><span>02 / Name</span><strong>One owner</strong></li>
		<li><span>03 / Draw</span><strong>One boundary</strong></li>
		<li><span>04 / File</span><strong>One receipt</strong></li>
	</ul>
</div>

<section class="operator-library" aria-labelledby="start-title">
	<div class="operator-library__heading">
		<p class="operator-library__eyebrow">Start with real work</p>
		<h2 id="start-title">Shared rules beat workplace folklore.</h2>
		<p>
			A playbook sets the house rules: the goal, the human owner, the allowed work, the pause
			point, and the receipt. A runbook turns those rules into live steps, checks, exceptions, and
			recovery when a run breaks.
		</p>
	</div>

	<div class="open-shelf-cards" aria-label="Start with a playbook">
    {#each playbooks as playbook}
      <a class="open-shelf-card" href={`/playbooks/${playbook.slug}`}>
        <span class="open-shelf-card__label">{playbook.label}</span>
        <h3>{playbook.title}</h3>
        <p>{playbook.summary}</p>
        <dl>
          <div><dt>Approved work</dt><dd>{playbook.approvedWork}</dd></div>
          <div><dt>Receipt</dt><dd>{playbook.proof}</dd></div>
        </dl>
        <span class="open-shelf-card__arrow" aria-hidden="true">↗</span>
      </a>
    {/each}
  </div>
</section>

<section class="opposition" aria-labelledby="opposition-title">
	<div class="opposition__heading">
		<p class="opposition__eyebrow">What we build against</p>
		<h2 id="opposition-title">Most AI trouble starts as fuzzy work.</h2>
		<p>
			Teams rarely stall because the model lacks imagination. They stall when nobody wrote down
			the goal, who holds access, or how to undo a bad guess.
		</p>
		<a href="/readiness">Spot the gaps in your workflow <span aria-hidden="true">→</span></a>
	</div>
	<PerformanceCardGrid items={oppositionCards} columns={3} ariaLabel="Workflow opposition" />
</section>

<section class="library-loop" aria-labelledby="library-loop-title">
	<div>
		<p class="library-loop__eyebrow">Built for repeat visits</p>
		<h2 id="library-loop-title">Keep the working rules within arm's reach.</h2>
	</div>
	<div class="library-loop__steps">
		<article>
			<span>01</span>
			<h3>Pick the friction</h3>
			<p>Start with the recurring handoff that keeps turning into a side conversation.</p>
		</article>
		<article>
			<span>02</span>
			<h3>Bound the work</h3>
			<p>Spell out who owns it, what can run alone, where it waits, and how to roll it back.</p>
		</article>
		<article>
			<span>03</span>
			<h3>File the receipt</h3>
			<p>Leave a plain record the next person on shift can read, verify, and sharpen.</p>
		</article>
	</div>
</section>

<section class="ltd-continuation" aria-label="Continue the operating loop">
	<PropertyFunnel
		current="ltd"
		heading="Move from written rules to working systems."
		description=".ltd holds the operating rules and principles. .io tests our claims in public, .space lets you try the mechanics hands-on, and .agency steps in when a workflow needs a dedicated build partner."
		density="compact"
	/>

	<NewsletterSignup
		eyebrow="Operator notes"
		headline="A short note when a rule earns its shelf space."
		description="New playbooks, readiness checks, and Canon updates for people who run the systems. Sent only when something holds up."
		actionLabel="Get the next operator note."
		submitLabel="Send me the notes"
		note="No weekly filler. Only rules, runbooks, and receipt patterns worth keeping."
		source="ltd-operator-library"
	/>
</section>

</div>

<style>
	.opposition {
		border-top: 1px solid var(--color-performance-line, #d7d7d2);
		background: var(--color-performance-ink, #090909);
		color: var(--color-performance-panel, #fff);
	}

	.opposition__eyebrow,
	.opposition__heading > p:not(.opposition__eyebrow) {
		color: rgba(255, 255, 255, 0.68);
	}

	.opposition__heading a {
		display: inline-flex;
		gap: 0.5rem;
		margin-top: 1.75rem;
		color: inherit;
		font-weight: var(--font-performance-semibold);
		text-decoration-thickness: 1px;
		text-underline-offset: 0.25em;
	}

	.opposition :global(.clear-card-grid__card) {
		border-color: rgba(255, 255, 255, 0.2);
		background: rgba(255, 255, 255, 0.04);
		color: var(--color-performance-panel, #fff);
	}

	.opposition :global(.clear-card-grid__card strong),
	.opposition :global(.clear-card-grid__card p),
	.opposition :global(.clear-card-grid__eyebrow) {
		color: inherit;
	}

	.opposition :global(.clear-card-grid__icon) {
		border-color: rgba(255, 255, 255, 0.24);
		background: transparent;
		color: inherit;
	}

	.library-loop {
		display: grid;
		grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
		gap: clamp(2rem, 7vw, 10rem);
		border-top: 1px solid var(--color-performance-line, #d7d7d2);
		background: var(--color-performance-paper, #f3f3f0);
	}

	.library-loop__steps {
		border-top: 1px solid var(--color-performance-line, #d7d7d2);
	}

	.library-loop__steps article {
		display: grid;
		grid-template-columns: 3rem minmax(0, 1fr);
		column-gap: 1rem;
		padding: 1.25rem 0;
		border-bottom: 1px solid var(--color-performance-line, #d7d7d2);
	}

	.library-loop__steps span {
		grid-row: span 2;
		color: var(--color-performance-signal, #3267d6);
		font-family: var(--font-performance-mono);
		font-size: 0.8rem;
	}

	.library-loop h3 {
		margin: 0;
		font-size: 1.12rem;
		font-weight: var(--font-performance-semibold);
	}

	.library-loop__steps p {
		margin: 0.4rem 0 0;
		color: var(--color-performance-muted, #5e6268);
		line-height: 1.48;
	}

	.ltd-continuation {
		background: var(--color-performance-panel, #fff);
	}

	.ltd-continuation :global(.newsletter-section) {
		padding-block: clamp(2.75rem, 5vw, 4rem);
	}

	@media (max-width: 47.99rem) {
		.library-loop,
		:global(.clear-card-grid--3) {
			grid-template-columns: 1fr;
		}
	}
</style>
