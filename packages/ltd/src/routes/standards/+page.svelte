<script lang="ts">
  import TaskOpening from '$lib/components/TaskOpening.svelte';
	import {
		PerformancePageSection,
		PerformanceNarrativeStage,
		PerformanceThesisConditions,
		SEO,
		type PerformanceCondition,
		type PerformanceNarrativeScene
	} from '@create-something/canon';

	const standardReadiness: PerformanceCondition[] = [
		{
			label: 'Clarity',
			title: 'Visible',
			detail: 'The first viewport states the offer, the audience, the evidence, and the next action.',
			tone: 'signal'
		},
		{
			label: 'Proof',
			title: 'Attached',
			detail: 'Every material claim links to an artifact, test result, source, or operating boundary.',
			tone: 'growth'
		},
		{
			label: 'Pressure',
			title: 'Checked',
			detail: 'Verify mobile layouts, failure paths, permissions, and recovery states before release.',
			tone: 'pressure'
		}
		];

	const standardsScenes: PerformanceNarrativeScene[] = [
		{
			id: 'foundation',
			label: 'Foundation',
			summary: 'Universal + platform',
			title: 'Set the baseline before building.',
			detail: 'Universal standards and platform conviction decide what stays true before a single component or vendor claim enters the repo.',
			tone: 'allow',
			evidence: ['Justification', 'Clarity', 'Honesty', 'Owned boundary', 'Tested exit']
		},
		{
			id: 'interface',
			label: 'Interface',
			summary: 'Performance Lab UI',
			title: 'Put claim, proof, and action side by side.',
			detail: 'Keep the hierarchy readable, place evidence beside the claim, and test failure states before anything ships.',
			tone: 'review',
			evidence: ['First-screen clarity', 'Proof artifacts', 'Readable hierarchy', 'Restrained visual system']
		},
		{
			id: 'ecosystem',
			label: 'Properties',
			summary: 'Research to service',
			title: 'Same standard, different jobs.',
			detail: 'Research, practice, and client delivery serve different readers. Each property gets a concrete bar instead of a watered-down slogan.',
			tone: 'neutral',
			receipts: ['.io research', '.space practice', '.agency delivery']
		},
		{
			id: 'implementation',
			label: 'Ship',
			summary: 'Architecture + checklist',
			title: 'Turn principles into a release check.',
			detail: 'The CSS token boundary and final checklist turn taste into yes-or-no questions another engineer can verify.',
			tone: 'neutral',
			receipts: ['Canon tokens', 'Layout primitives', 'Pre-ship evaluation']
		}
	];
</script>

<SEO
	title="Operational Standards"
	description="The yardstick CREATE SOMETHING uses before a page, workflow, or client build ships. Plain rules, attached proof, and zero guesswork."
	propertyName="ltd"
	breadcrumbs={[
		{ name: 'Home', url: 'https://createsomething.ltd' },
		{ name: 'Standards', url: 'https://createsomething.ltd/standards' }
	]}
/>

<TaskOpening scene="preserve-sequence" caption="Keep the rule right beside the evidence that holds it up.">
<div class="library-standard-opening">
<PerformancePageSection
	variant="hero"
	titleLevel="h1"
	eyebrow="The Canon"
	title="Make standards visible."
	description="Unwritten standards stay personal preferences. Here are the concrete rules we use to check pages, workflows, experiments, and client builds before they ship."
	ariaLabel="The Canon standards opening"
/>


</div>
</TaskOpening>

<PerformanceNarrativeStage
	id="standards-operating-story"
	eyebrow="Operational standards"
	title="Write the rule. Test the edge. Ship it."
	description="Four checkpoints that replace hunches with observable checks. Start with the baseline rules, inspect the interface, match the property bar, and run the pre-ship checklist."
	scenes={standardsScenes}
	ariaLabel="CREATE SOMETHING operational standards"
>
	{#snippet artifact(scene: PerformanceNarrativeScene)}
		<div class="standards-scene-artifact">
			{#if scene.id === 'foundation'}
<PerformanceThesisConditions
	eyebrow="Operational standard"
	title="Standards have to survive contact."
	description="A release passes only when the rule is visible, proof sits beside the claim, and the team checks the failure path."
	conditions={standardReadiness}
	ariaLabel="Performance Lab interface standards"
/>

<!-- Core Standards -->
<section class="py-16 px-6">
	<div class="max-w-3xl mx-auto">
		<h2 class="mb-8">Universal Standards</h2>

		<div class="space-y-8">
			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">1. Justification</h3>
				<p class="opacity-70-canon leading-relaxed">
					Every element earns its seat. If it doesn't help someone understand, decide, or act, take it off the page. Ornament usually hides a fuzzy idea.
				</p>
			</div>

			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">2. Clarity</h3>
				<p class="opacity-70-canon leading-relaxed">
					A reader shouldn't need our house glossary to tell what a page does. State the purpose on first glance, and write code that reads plainly on its own.
				</p>
			</div>

			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">3. Honesty</h3>
				<p class="opacity-70-canon leading-relaxed">
					Numbers match reality, claims point to verifiable evidence, and failures stay in the log right next to the wins.
				</p>
			</div>

			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">4. Longevity</h3>
				<p class="opacity-70-canon leading-relaxed">
					Build for years, not one hype cycle. Good tools and clear prose hold up long after this month's buzzwords expire.
				</p>
			</div>

			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">5. Unobtrusiveness</h3>
				<p class="opacity-70-canon leading-relaxed">
					Tools serve the person doing the work, never the builder's ego. The best interface gets out of the way, and the best code explains itself.
				</p>
			</div>
		</div>
	</div>
</section>

<!-- Platform Conviction Standard -->
<section class="py-16 px-6 border-t border-canon">
	<div class="max-w-3xl mx-auto">
		<h2 class="mb-8">Platform Conviction Standard</h2>
		<p class="opacity-70-canon leading-relaxed mb-8">
			A platform claim meets Canon standards only when it names a deliberate current choice and
			proves that the organization still owns the surrounding system. Apply
			<a href="/canon/concepts/conviction-without-dependence">Conviction Without Dependence</a>
			before you publish vendor-specific language.
		</p>

		<div class="space-y-8">
			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">1. Current Default</h3>
				<p class="opacity-70-canon leading-relaxed">
					Name the model or agent environment in current use and cite the evidence that supports that
					choice. Do not treat the supplier as the company category.
				</p>
			</div>

			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">2. Owned Boundary</h3>
				<p class="opacity-70-canon leading-relaxed">
					Show which data, MCP contracts, harness behavior, skills, prompts, policy, evals, receipts, and
					recovery artifacts remain under organizational control.
				</p>
			</div>

			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">3. Tested Exit</h3>
				<p class="opacity-70-canon leading-relaxed">
					Document model routing, fallback, and rollback. Portability remains unproven until the same
					policy and golden tasks evaluate another hosted, open-weight, or custom model.
				</p>
			</div>

			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">4. Relationship Accuracy</h3>
				<p class="opacity-70-canon leading-relaxed">
					Describe ordinary product use as product use. Do not claim partnership, certification,
					affiliation, resale, or endorsement without documentary authorization.
				</p>
			</div>
		</div>

		<div class="mt-8 border border-canon p-6 space-y-3">
			<label class="flex items-start gap-3 cursor-pointer">
				<input type="checkbox" class="mt-1" disabled />
				<span>The page names the current platform without replacing the actual offer.</span>
			</label>
			<label class="flex items-start gap-3 cursor-pointer">
				<input type="checkbox" class="mt-1" disabled />
				<span>The owned system is concrete enough for an operator to inspect and move.</span>
			</label>
			<label class="flex items-start gap-3 cursor-pointer">
				<input type="checkbox" class="mt-1" disabled />
				<span>Routing, fallback, eval, and rollback evidence exists in the record.</span>
			</label>
			<label class="flex items-start gap-3 cursor-pointer">
				<input type="checkbox" class="mt-1" disabled />
				<span>No vendor relationship is stated or implied beyond documented authority.</span>
			</label>
		</div>
	</div>
</section>
			{:else if scene.id === 'interface'}

<!-- Clear Communication UI Standards -->
<section class="py-16 px-6 border-t border-canon">
	<div class="max-w-3xl mx-auto">
		<h2 class="mb-8">Performance Lab UI</h2>
		<p class="opacity-70-canon leading-relaxed mb-8">
			CREATE SOMETHING Performance Lab is our active design reference: light operational surfaces,
			focused dark proof rooms, compact navigation, crisp borders, readable hierarchy, visible
			evidence, and direct next steps.
		</p>

		<div class="space-y-8">
			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">1. First-Screen Clarity</h3>
				<p class="opacity-70-canon leading-relaxed">
					The first viewport answers four questions: what this is, who it helps, what backs it up, and what to do next. Never make a reader decode internal vocabulary before seeing the work.
				</p>
			</div>

			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">2. Proof Artifacts</h3>
				<p class="opacity-70-canon leading-relaxed">
					Place a concrete artifact beside every major claim: workflow state, approval record, command output, delivery page, screenshot, run log, rollback note, or named system boundary.
				</p>
			</div>

			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">3. Readable Hierarchy</h3>
				<p class="opacity-70-canon leading-relaxed">
					Give each view one primary claim, one supporting paragraph, visible actions, and compact proof. Small panels take smaller type. Reserve headline scale for actual page leads.
				</p>
			</div>

			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">4. Restrained Visual System</h3>
				<p class="opacity-70-canon leading-relaxed">
					Favor legible surfaces, clear contrast, steady spacing, and clean borders. Visual effects must help the reader understand the page, not add mood lighting.
				</p>
			</div>

			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">5. No Decorative Complexity</h3>
				<p class="opacity-70-canon leading-relaxed">
					Cut abstract filler panels, empty visual weight, and hidden motion states that slow reading down. If an element does not name work, show evidence, or aid a decision, remove it.
				</p>
			</div>
		</div>

		<div class="mt-8 border border-canon p-6 space-y-3">
			<label class="flex items-start gap-3 cursor-pointer">
				<input type="checkbox" class="mt-1" disabled />
				<span>The first viewport states the offer, audience, evidence, and next action.</span>
			</label>
			<label class="flex items-start gap-3 cursor-pointer">
				<input type="checkbox" class="mt-1" disabled />
				<span>The concrete workflow appears before abstract framework language.</span>
			</label>
			<label class="flex items-start gap-3 cursor-pointer">
				<input type="checkbox" class="mt-1" disabled />
				<span>Every major claim sits beside proof or an operational example.</span>
			</label>
			<label class="flex items-start gap-3 cursor-pointer">
				<input type="checkbox" class="mt-1" disabled />
				<span>Text, buttons, and proof panels do not overlap on mobile or desktop.</span>
			</label>
			<label class="flex items-start gap-3 cursor-pointer">
				<input type="checkbox" class="mt-1" disabled />
				<span>Visual effects stay restrained so the reader sees the work first.</span>
			</label>
		</div>
	</div>
</section>
			{:else if scene.id === 'ecosystem'}

<!-- Domain-Specific Standards -->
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
						<span>Every paper proves its utility. <strong>State what a builder can do with the finding</strong>, not why the topic sounded clever.</span>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span>Results stay <strong>reproducible</strong>. Include the steps, state the sample limits, and report the metrics that failed alongside the ones that worked.</span>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span>Write for the reader's time. <strong>Define technical terms before using them</strong>, and skip academic filler.</span>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span>Cite the governing .ltd rule when it shaped the test. <strong>Keep the chain from principle to evidence intact.</strong></span>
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
						<span>Each workbench experiment demonstrates <strong>one transferable habit</strong>, not an isolated syntax stunt.</span>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span>Keep the interface out of the way. <strong>Show expected output and recovery steps</strong> instead of visual flourish.</span>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span>Judge the build by whether a reader finishes and grasps why it worked. <strong>Skip vanity engagement stats.</strong></span>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span>Point back to .io for the underlying study and .ltd for the rule. <strong>Every tool needs a manual.</strong></span>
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
						<span>Client systems meet the same bar we hold ourselves to. <strong>No shortcuts at handoff.</strong></span>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span>Build for the real workflow bottleneck. <strong>Refuse scope padding disguised as polish.</strong></span>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span>Hand over readable code, working checks, and plain recovery docs. <strong>Leave a codebase the next team can run on day one.</strong></span>
					</li>
					<li class="flex items-start gap-3">
						<span class="opacity-40-canon mt-1">—</span>
						<span>Every case study names the .ltd standards applied and the boundaries tested. <strong>Publish the test limits beside the result.</strong></span>
					</li>
				</ul>
			</div>
		</div>
	</div>
</section>
			{:else}

<!-- CSS Architecture Standard -->
<section class="py-16 px-6 border-t border-canon">
	<div class="max-w-3xl mx-auto">
		<h2 class="mb-8">CSS Architecture</h2>

		<div class="space-y-6 text-lg-canon opacity-80-canon leading-relaxed">
			<p>
				<strong>Tailwind for layout, Canon for look and feel.</strong> Utility classes handle structure well, while our tokens own color, type, spacing, and borders.
			</p>

			<p>
				Canon defines those visual choices as CSS custom properties in <code class="text-sm-canon bg-surface px-2 py-1">app.css</code>. Letting Tailwind's styling utilities run alongside them creates two sources of truth that immediately start arguing in the stylesheet.
			</p>
		</div>

		<!-- Mobile Card Layout -->
		<div class="responsive-table-cards mt-8">
			<div class="responsive-table-card">
				<div class="responsive-table-card-header">
					<span class="responsive-table-card-title">Layout</span>
				</div>
				<div class="responsive-table-card-body">
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Tailwind</span>
						<span class="responsive-table-card-value text-success">✓ Use</span>
					</div>
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Canon</span>
						<span class="responsive-table-card-value opacity-50-canon">Not defined</span>
					</div>
				</div>
			</div>
			<div class="responsive-table-card">
				<div class="responsive-table-card-header">
					<span class="responsive-table-card-title">Border Radius</span>
				</div>
				<div class="responsive-table-card-body">
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Tailwind</span>
						<span class="responsive-table-card-value text-error">✗ Avoid</span>
					</div>
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Canon</span>
						<span class="responsive-table-card-value text-success">var(--radius-performance-scale-*)</span>
					</div>
				</div>
			</div>
			<div class="responsive-table-card">
				<div class="responsive-table-card-header">
					<span class="responsive-table-card-title">Colors</span>
				</div>
				<div class="responsive-table-card-body">
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Tailwind</span>
						<span class="responsive-table-card-value text-error">✗ Avoid</span>
					</div>
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Canon</span>
						<span class="responsive-table-card-value text-success">var(--color-performance-*)</span>
					</div>
				</div>
			</div>
			<div class="responsive-table-card">
				<div class="responsive-table-card-header">
					<span class="responsive-table-card-title">Spacing</span>
				</div>
				<div class="responsive-table-card-body">
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Tailwind</span>
						<span class="responsive-table-card-value text-warning">~ Acceptable</span>
					</div>
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Canon</span>
						<span class="responsive-table-card-value text-success">var(--space-performance-*)</span>
					</div>
				</div>
			</div>
			<div class="responsive-table-card">
				<div class="responsive-table-card-header">
					<span class="responsive-table-card-title">Typography</span>
				</div>
				<div class="responsive-table-card-body">
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Tailwind</span>
						<span class="responsive-table-card-value text-error">✗ Avoid</span>
					</div>
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Canon</span>
						<span class="responsive-table-card-value text-success">var(--text-performance-*)</span>
					</div>
				</div>
			</div>
			<div class="responsive-table-card">
				<div class="responsive-table-card-header">
					<span class="responsive-table-card-title">Shadows</span>
				</div>
				<div class="responsive-table-card-body">
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Tailwind</span>
						<span class="responsive-table-card-value text-error">✗ Avoid</span>
					</div>
					<div class="responsive-table-card-row">
						<span class="responsive-table-card-label">Canon</span>
						<span class="responsive-table-card-value text-success">var(--shadow-performance-*)</span>
					</div>
				</div>
			</div>
		</div>

		<!-- Desktop Table Layout -->
		<div class="responsive-table-wrapper mt-8 border border-canon">
			<table class="responsive-table">
				<thead class="border-b border-canon">
					<tr>
						<th>Category</th>
						<th>Tailwind</th>
						<th>Canon</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-canon">
					<tr>
						<td class="font-medium">Layout</td>
						<td class="text-success">✓ Use</td>
						<td class="opacity-50-canon">Not defined</td>
					</tr>
					<tr>
						<td class="font-medium">Border Radius</td>
						<td class="text-error">✗ Avoid</td>
						<td class="text-success">var(--radius-performance-scale-*)</td>
					</tr>
					<tr>
						<td class="font-medium">Colors</td>
						<td class="text-error">✗ Avoid</td>
						<td class="text-success">var(--color-performance-*)</td>
					</tr>
					<tr>
						<td class="font-medium">Spacing</td>
						<td class="text-warning">~ Acceptable</td>
						<td class="text-success">var(--space-performance-*)</td>
					</tr>
					<tr>
						<td class="font-medium">Typography</td>
						<td class="text-error">✗ Avoid</td>
						<td class="text-success">var(--text-performance-*)</td>
					</tr>
					<tr>
						<td class="font-medium">Shadows</td>
						<td class="text-error">✗ Avoid</td>
						<td class="text-success">var(--shadow-performance-*)</td>
					</tr>
				</tbody>
			</table>
		</div>

		<div class="mt-8 space-y-6">
			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">Layout Utilities (Keep)</h3>
				<p class="opacity-70-canon leading-relaxed mb-3">
					Tailwind's layout utilities stay because Flexbox and Grid are structural primitives, not brand decisions.
				</p>
				<code class="text-sm-canon opacity-60-canon font-mono">flex, grid, items-center, justify-between, relative, absolute, w-full, gap-*</code>
			</div>

			<div class="border-l-2 border-emphasis pl-6">
				<h3 class="text-xl-canon font-semibold mb-3">Design Utilities (Migrate)</h3>
				<p class="opacity-70-canon leading-relaxed mb-3">
					Color, type, border, and shadow utilities conflict with Canon tokens. Use the CSS custom properties instead so every surface stays consistent.
				</p>
				<code class="text-sm-canon opacity-60-canon font-mono">rounded-*, bg-*, text-*, border-*, shadow-* → var(--*)</code>
			</div>
		</div>

		<div class="mt-8 p-6 border border-canon bg-surface-subtle">
			<p class="text-sm-canon font-mono opacity-60-canon mb-4">The Principle:</p>
			<p class="text-lg-canon italic opacity-80-canon">
				"Tailwind handles the scaffolding. Canon handles the finish. When they collide, Canon wins."
			</p>
		</div>
	</div>
</section>

<!-- Evaluation Checklist -->
<section class="py-16 px-6 border-t border-canon">
	<div class="max-w-3xl mx-auto">
		<h2 class="mb-8">Evaluation Checklist</h2>

		<div class="space-y-6 text-base-canon opacity-70-canon">
			<p>Before you ship any work, check every line:</p>

			<div class="border border-canon p-6 space-y-3">
				<label class="flex items-start gap-3 cursor-pointer">
					<input type="checkbox" class="mt-1" disabled />
					<span>Does every element perform a necessary function?</span>
				</label>
				<label class="flex items-start gap-3 cursor-pointer">
					<input type="checkbox" class="mt-1" disabled />
					<span>Will someone outside the project understand this on first read?</span>
				</label>
				<label class="flex items-start gap-3 cursor-pointer">
					<input type="checkbox" class="mt-1" disabled />
					<span>Is every metric and claim accurate and verifiable?</span>
				</label>
				<label class="flex items-start gap-3 cursor-pointer">
					<input type="checkbox" class="mt-1" disabled />
					<span>Will this work still hold up in five years?</span>
				</label>
				<label class="flex items-start gap-3 cursor-pointer">
					<input type="checkbox" class="mt-1" disabled />
					<span>Does the change align with at least one Canon principle?</span>
				</label>
				<label class="flex items-start gap-3 cursor-pointer">
					<input type="checkbox" class="mt-1" disabled />
					<span>Do visual values use Canon tokens instead of Tailwind design utilities?</span>
				</label>
			</div>

			<p class="text-sm-canon opacity-60-canon italic pt-4">
				If any answer is "no," fix the gap before you ship.
			</p>
		</div>
	</div>
</section>
			{/if}
		</div>
	{/snippet}
</PerformanceNarrativeStage>

<style>
	.standards-scene-artifact {
		min-width: 0;
		overflow: hidden;
	}

	/* Typography */
	.text-xs-canon {
		font-size: var(--text-performance-caption);
	}

	.text-sm-canon {
		font-size: var(--text-performance-body-sm);
	}

	.text-base-canon {
		font-size: var(--text-performance-body);
	}

	.text-lg-canon {
		font-size: var(--text-performance-body-lg);
	}

	.text-xl-canon {
		font-size: var(--text-performance-h3);
	}

	.text-2xl-canon {
		font-size: var(--text-performance-h2);
	}

	/* Opacity as color tokens */
	.opacity-40-canon {
		color: var(--color-performance-fg-muted);
	}

	.opacity-50-canon {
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

	/* Borders */
	.border-canon {
		border-color: var(--color-performance-border-default);
	}

	/* Backgrounds */
	.bg-surface-subtle {
		background: var(--color-performance-bg-subtle);
	}

	/* Semantic colors - using Canon tokens */
	.text-success {
		color: var(--color-performance-success);
	}

	.text-error {
		color: var(--color-performance-error);
	}

	.text-warning {
		color: var(--color-performance-warning);
	}

	/* Universal element styles */
	section {
		border-color: var(--color-performance-border-default);
	}
</style>
