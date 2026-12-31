<script lang="ts">
  import TaskOpening from '$lib/components/TaskOpening.svelte';
	import { SubtractiveTriadAnimation } from '@create-something/canon/domains/ltd';
	import {
		PerformanceNarrativeStage,
		SEO,
		type PerformanceNarrativeScene
	} from '@create-something/canon';

	const ethosScenes: PerformanceNarrativeScene[] = [
		{
			id: 'practice',
			label: 'Practice',
			summary: 'Three questions',
			title: 'Question the addition first.',
			detail:
				"Before adding another screen, rule, or helper script, run the filter. Unify duplicates, cut what doesn't pull its weight, and reconnect what drifted.",
			tone: 'allow',
			evidence: ['Have I built this before?', 'Does this earn its existence?', 'Does this serve the whole?']
		},
		{
			id: 'principle',
			label: 'Principle',
			summary: 'Less, but better',
			title: 'One habit at three scales.',
			detail: "Rams, Mies, and the Eameses weren't preaching empty rooms. They built a working test we still run on code, artifacts, and whole systems.",
			tone: 'review',
			evidence: ['Unify the implementation', 'Remove from the artifact', 'Reconnect the system']
		},
		{
			id: 'ecosystem',
			label: 'Standards',
			summary: 'Same bar, three jobs',
			title: 'Keep the bar steady across properties.',
			detail:
				"Research, experiments, and client builds do different jobs, so they shouldn't wear the same uniform. They still answer to the same test: useful work backed by proof.",
			tone: 'neutral',
			receipts: ['.io research', '.space practice', '.agency service']
		},
		{
			id: 'system',
			label: 'System',
			summary: 'Intention to feedback',
			title: 'Let the plumbing stay quiet.',
			detail: "Good infrastructure gets out of the user's way while staying inspectable underneath. When reality disagrees with our philosophy, we edit the philosophy.",
			tone: 'neutral',
			receipts: ['Explicit boundaries', 'Bounded agents', 'Production feedback']
		}
	];
</script>

<SEO
	title="Operating Ethos"
	description="How CREATE SOMETHING decides what stays, what gets cut, and what earns a place across code, writing, and systems."
	propertyName="ltd"
	breadcrumbs={[
		{ name: 'Home', url: 'https://createsomething.ltd' },
		{ name: 'Ethos', url: 'https://createsomething.ltd/ethos' }
	]}
/>

<!-- Header -->
<TaskOpening scene="subtract-route" caption="Most good decisions start by crossing one extra thing off the list.">
<div class="header-section px-6">
	<div class="max-w-4xl mx-auto text-center">
		<p class="eyebrow mb-4">Operating philosophy</p>
		<h1 class="mb-6">Cut what gets in the way.</h1>
		<p class="intro-text leading-relaxed">
			Most software piles up because adding feels productive and deleting feels awkward. We treat
			subtraction as the main work: keep what helps someone decide, act, or verify, and clear out
			the rest.
		</p>

	</div>
</div>
</TaskOpening>

<PerformanceNarrativeStage
	id="ethos-operating-story"
	eyebrow="Operating ethos"
	title="Unify, cut, reconnect, test."
	description="Four angles on one stubborn habit. Question every addition, check the craft behind it, carry it across all four properties, and let production results talk back."
	scenes={ethosScenes}
	ariaLabel="CREATE SOMETHING operating ethos"
>
	{#snippet artifact(scene: PerformanceNarrativeScene)}
		<div class="ethos-scene-artifact">
			{#if scene.id === 'practice'}
<!-- What This Means in Practice -->
<section class="py-16 px-6">
	<div class="max-w-3xl mx-auto">
		<h2 class="mb-8">What This Means in Practice</h2>

		<div class="space-y-6 text-lg-canon opacity-80-canon leading-relaxed">
			<p>
				Before adding a feature, a paragraph, or another widget, ask three plain questions:
			</p>

			<div class="border border-canon p-6 my-8">
				<div class="space-y-4">
					<div class="flex items-start gap-3">
						<span class="opacity-40-canon">1.</span>
						<span><strong>Have I built this before?</strong> If yes, unify it.</span>
					</div>
					<div class="flex items-start gap-3">
						<span class="opacity-40-canon">2.</span>
						<span><strong>Does this earn its existence?</strong> If not, remove it.</span>
					</div>
					<div class="flex items-start gap-3">
						<span class="opacity-40-canon">3.</span>
						<span><strong>Does this serve the whole?</strong> If not, reconnect or remove it.</span>
					</div>
				</div>
			</div>

			<p>
				This isn't minimalism for a tidy screenshot. It's a defense against our own habit of piling
				on one more layer when the real fix is taking two away. Every line of code, copy, and UI has
				to pay rent.
			</p>
		</div>
	</div>
</section>
			{:else if scene.id === 'principle'}

<!-- Core Philosophy -->
<section class="py-16 px-6 border-t border-canon">
	<div class="max-w-3xl mx-auto">
		<h2 class="mb-8">The Principle: Less, But Better</h2>

		<div class="space-y-6 text-lg-canon opacity-80-canon leading-relaxed">
			<p>
				Dieter Rams asked, "Is my design good design?" That question gets uncomfortable fast when
				you point it at a bloated dashboard or a forty-line prompt. We ask it anyway.
			</p>

			<p>
				Mies van der Rohe showed that "less is more" works in steel and glass. In software, it
				means earning every moving part instead of hiding weak thinking behind extra toggles.
			</p>

			<p>
				Charles and Ray Eames aimed for "the best for the most for the least." We build tools that
				respect the person running them, without ceremony and without spare parts left rattling in
				the box.
			</p>
		</div>
	</div>
</section>

<!-- The Subtractive Triad -->
<section class="py-16 px-6 border-t border-canon">
	<div class="max-w-3xl mx-auto">
		<h2 class="mb-8">The Subtractive Triad</h2>

		<div class="triad-intro space-y-6 leading-relaxed">
			<p>
				<strong>Creation is the discipline of removing what obscures.</strong> That one rule shows
				up at three scales, and each scale asks its own blunt question:
			</p>
		</div>

		<!-- Mobile Card Layout -->
		<div class="responsive-table-cards mt-8">
			<div class="responsive-table-card">
				<div class="responsive-table-card-header">
					<span class="responsive-table-card-title">Implementation</span>
					<span class="responsive-table-card-badge">Unify</span>
				</div>
				<div class="responsive-table-card-body">
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Discipline</span>
						<span class="responsive-table-card-value">DRY</span>
					</div>
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Question</span>
						<span class="responsive-table-card-value triad-question">"Have I built this before?"</span>
					</div>
				</div>
			</div>
			<div class="responsive-table-card">
				<div class="responsive-table-card-header">
					<span class="responsive-table-card-title">Artifact</span>
					<span class="responsive-table-card-badge">Remove</span>
				</div>
				<div class="responsive-table-card-body">
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Discipline</span>
						<span class="responsive-table-card-value">Rams</span>
					</div>
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Question</span>
						<span class="responsive-table-card-value triad-question">"Does this earn its existence?"</span>
					</div>
				</div>
			</div>
			<div class="responsive-table-card">
				<div class="responsive-table-card-header">
					<span class="responsive-table-card-title">System</span>
					<span class="responsive-table-card-badge">Reconnect</span>
				</div>
				<div class="responsive-table-card-body">
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Discipline</span>
						<span class="responsive-table-card-value">Heidegger</span>
					</div>
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Question</span>
						<span class="responsive-table-card-value triad-question">"Does this serve the whole?"</span>
					</div>
				</div>
			</div>
		</div>

		<!-- Desktop Table Layout -->
		<div class="responsive-table-wrapper mt-8 border border-canon">
			<table class="responsive-table">
				<thead class="border-b border-canon">
					<tr>
						<th>Level</th>
						<th>Discipline</th>
						<th>Question</th>
						<th>Action</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-canon">
					<tr>
						<td class="font-medium">Implementation</td>
						<td>DRY</td>
						<td>"Have I built this before?"</td>
						<td>Unify</td>
					</tr>
					<tr>
						<td class="font-medium">Artifact</td>
						<td>Rams</td>
						<td>"Does this earn its existence?"</td>
						<td>Remove</td>
					</tr>
					<tr>
						<td class="font-medium">System</td>
						<td>Heidegger</td>
						<td>"Does this serve the whole?"</td>
						<td>Reconnect</td>
					</tr>
				</tbody>
			</table>
		</div>

		<div class="mt-8 space-y-6 text-lg-canon opacity-80-canon leading-relaxed">
			<p>
				Putting a software acronym beside Dieter Rams and Martin Heidegger looks slightly earnest at
				first glance. The pairing holds up because all three enforce the same cut: strip away what
				distracts until only the working structure stays.
			</p>

			<p>
				Run the questions in order on any decision. If you've built it before, unify it. If it
				doesn't earn its place, remove it. If it drifted from the whole, reconnect it or let it go.
			</p>
		</div>

		<!-- Visual Demonstration -->
		<div class="mt-12">
			<p class="text-sm-canon uppercase tracking-widest opacity-40-canon mb-4">Visual Demonstration</p>
			<SubtractiveTriadAnimation />
			<p class="mt-4 text-sm-canon opacity-50-canon italic">
				Inspired by Gabriel Santos (Stone Story RPG): "I start with the full pyramid and I erase it
				layer by layer."
			</p>
		</div>
	</div>
</section>
			{:else if scene.id === 'ecosystem'}

<!-- Standards for Each Domain -->
<section class="py-16 px-6 border-t border-canon">
	<div class="max-w-5xl mx-auto">
		<h2 class="mb-12 text-center">Standards Across the Ecosystem</h2>

		<div class="space-y-12">
			<!-- .io Standards -->
			<div class="border border-canon p-8">
				<div class="mb-6">
					<span class="text-xs-canon font-mono opacity-40-canon">.io</span>
					<h3 class="text-2xl-canon font-semibold mt-2">Research Standards</h3>
				</div>

				<ul class="space-y-4 text-base-canon opacity-70-canon">
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span
							>Every paper answers one blunt question: <strong>Is this useful?</strong> Interesting
							isn't enough, and novelty wears off fast.</span
						>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span
							>Findings stay <strong>reproducible</strong>. Show the method, keep the caveats, and
							leave vanity metrics out.</span
						>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span
							>Writing serves the reader. <strong>Clarity over cleverness</strong>, plain terms over
							house jargon.</span
						>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span
							>When a .ltd principle shapes the test, cite it. <strong
								>Keep the work tied to the rule behind it.</strong
							></span
						>
					</li>
				</ul>
			</div>

			<!-- .space Standards -->
			<div class="border border-canon p-8">
				<div class="mb-6">
					<span class="text-xs-canon font-mono opacity-40-canon">.space</span>
					<h3 class="text-2xl-canon font-semibold mt-2">Practice Standards</h3>
				</div>

				<ul class="space-y-4 text-base-canon opacity-70-canon">
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span
							>Every experiment teaches <strong>a principle</strong>, not a one-off party trick.</span
						>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span
							>Interfaces stay spare. <strong>Zero ornament</strong>, only feedback the person at
							the bench can use.</span
						>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span
							>Success is finishing the exercise, not piling up clicks. <strong
								>Measure understanding, not time trapped on page.</strong
							></span
						>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span
							>Link to .io for the evidence and .ltd for the reasoning. <strong
								>Tinkering without context turns into trivia.</strong
							></span
						>
					</li>
				</ul>
			</div>

			<!-- .agency Standards -->
			<div class="border border-canon p-8">
				<div class="mb-6">
					<span class="text-xs-canon font-mono opacity-40-canon">.agency</span>
					<h3 class="text-2xl-canon font-semibold mt-2">Service Standards</h3>
				</div>

				<ul class="space-y-4 text-base-canon opacity-70-canon">
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span
							>Client work answers to the same Canon as our own tools. <strong
								>No demo-day shortcuts.</strong
							></span
						>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span
							>Shipped work solves a real bottleneck. <strong
								>Never extra features stacked to pad a scope.</strong
							></span
						>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span
							>Documentation is complete and code stays readable. <strong
								>The next maintainer is a user, too.</strong
							></span
						>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span
							>Case studies name which .ltd principles shaped the build. <strong
								>Show the work, not a highlight reel.</strong
							></span
						>
					</li>
				</ul>
			</div>
		</div>
	</div>
</section>
			{:else}

<!-- The Automation Layer -->
<section class="py-16 px-6 border-t border-canon">
	<div class="max-w-3xl mx-auto">
		<h2 class="mb-8">The Automation Layer</h2>

		<div class="space-y-6 text-lg-canon opacity-80-canon leading-relaxed">
			<p>
				<strong>Automation infrastructure</strong> should stay quiet enough that you forget it's
				humming. Heidegger called that stance <em>Gelassenheit</em>, or releasement: a tool that
				disappears into the task instead of demanding applause. You think about the work, not the
				wiring behind it.
			</p>

			<p>
				That's the line we try to walk between human intention and machine execution. The wrong kind
				of automation turns everything into a dashboard factory (what Heidegger warned against as
				<em>Gestell</em>). The useful kind handles predictable routine, flags what looks odd, and
				waits for a person before anything risky moves.
			</p>

			<p>
				<a href="https://workway.co" class="underline hover:opacity-80">WORKWAY</a> is where this
				philosophy hits TypeScript and Cloudflare's edge. The SDK handles the routine boilerplate,
				the marketplace curates what holds up, and the machinery stays out of the way until you need
				to inspect it.
			</p>

			<div class="mt-12 p-8 border border-canon">
				<pre class="text-sm-canon opacity-60-canon font-mono leading-relaxed overflow-x-auto">
THE AUTOMATION LAYER

Human Intention
    ↓ written down as
Explicit Boundaries
    ↓ carried out by
Bounded Agents
    ↓ running on
Edge Infrastructure
    ↓ leaving behind
Inspectable Outcomes
				</pre>
			</div>
		</div>
	</div>
</section>

<!-- The Hermeneutic Circle -->
<section class="py-16 px-6 border-t border-canon">
	<div class="max-w-3xl mx-auto">
		<h2 class="mb-8">The Hermeneutic Circle</h2>

		<div class="space-y-6 text-lg-canon opacity-80-canon leading-relaxed">
			<p>
				.ltd sets the working lens for the rest of the house. Without shared standards, research
				(.io) drifts into opinion, practice (.space) turns into toys, and client builds (.agency)
				reinvent every rule from scratch.
			</p>

			<p>
				The loop also runs backward, which keeps us honest. If a lofty principle cracks in
				production, production wins and the principle gets rewritten. A canon that never argues with
				reality is a museum, not a workshop.
			</p>

			<div class="mt-12 p-8 border border-canon">
				<pre class="text-sm-canon opacity-60-canon font-mono leading-relaxed overflow-x-auto">
.ltd (STANDARDS)
    ↓ provides criteria
.io (RESEARCH)
    ↓ validated through
.space (PRACTICE)
    ↓ applied to clients
.agency (SERVICES)
    ↓ feeds back to
.ltd (ethos evolves)
				</pre>
			</div>
		</div>
	</div>
</section>
			{/if}
		</div>
	{/snippet}
</PerformanceNarrativeStage>

<style>
	.header-section {
		padding-top: var(--space-performance-xl);
		padding-bottom: var(--space-performance-xl);
	}

	.ethos-scene-artifact {
		min-width: 0;
		overflow: hidden;
	}

	.eyebrow {
		font-size: var(--text-performance-body-sm);
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--color-performance-fg-tertiary);
	}

	.intro-text {
		font-size: var(--text-performance-body-lg);
		color: var(--color-performance-fg-secondary);
	}

	.text-sm-canon {
		font-size: var(--text-performance-body-sm);
	}

	.text-lg-canon {
		font-size: var(--text-performance-body-lg);
	}

	.text-xs-canon {
		font-size: var(--text-performance-caption);
	}

	.text-base-canon {
		font-size: var(--text-performance-body);
	}

	.text-2xl-canon {
		font-size: var(--text-performance-h2);
	}

	.opacity-40-canon {
		color: var(--color-performance-fg-muted);
	}

	.opacity-60-canon {
		color: var(--color-performance-fg-tertiary);
	}

	.opacity-70-canon {
		color: var(--color-performance-fg-secondary);
	}

	.opacity-80-canon {
		color: var(--color-performance-fg-secondary);
	}

	.border-canon {
		border-color: var(--color-performance-border-default);
	}

	section {
		border-color: var(--color-performance-border-default);
	}

	/* Custom styling for triad question (italic) */
	.triad-question {
		font-style: italic;
	}

	.triad-intro {
		font-size: var(--text-performance-body-lg);
		color: var(--color-performance-fg-secondary);
	}
</style>
