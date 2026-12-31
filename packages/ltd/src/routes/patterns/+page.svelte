<script lang="ts">
  import TaskOpening from '$lib/components/TaskOpening.svelte';
	import { SEO } from '@create-something/canon';
</script>

<SEO
	title="Operational Patterns"
	description="Reusable design and software patterns for picking constraints, cutting bloat, fixing breakdowns, and building tools that stay out of your way."
	propertyName="ltd"
	breadcrumbs={[
		{ name: 'Home', url: 'https://createsomething.ltd' },
		{ name: 'Patterns', url: 'https://createsomething.ltd/patterns' }
	]}
/>

<!-- Header -->
<TaskOpening scene="tool-fit" caption="Reach for the pattern that fits the constraint, not the heaviest tool on the shelf.">
<div class="pt-24 pb-16 px-6 border-b border-canon">
	<div class="max-w-4xl mx-auto text-center">
		<p class="text-sm-canon tracking-widest uppercase opacity-60-canon mb-4">The Canon</p>
		<h1 class="mb-6">Pick the constraint before you add the code.</h1>
		<p class="text-xl-canon opacity-70-canon leading-relaxed">
			Every team thinks it needs one more layer. Usually it needs a sharper constraint, a clean
			repair, or the nerve to delete a screen.
		</p>

	</div>
</div>
</TaskOpening>

<!-- Quick Start -->
<section class="py-16 px-6">
	<div class="max-w-5xl mx-auto">
		<h2 class="mb-8">Where to start</h2>

		<div class="space-y-6 text-base-canon opacity-70-canon leading-relaxed mb-12">
			<p>
				Three common messes, and the pattern that fits each:
			</p>

			<div class="grid grid-cols-1 md:grid-cols-3 gap-6">
				<div class="border border-canon p-6">
					<h3 class="text-lg-canon font-semibold mb-3">Starting from scratch?</h3>
					<p class="text-sm-canon opacity-60-canon mb-3">Draw the box first, then fill it. Blank canvases mostly invite bloat.</p>
					<a href="/patterns/constraint-as-liberation" class="text-sm-canon underline hover:opacity-70-canon">
						Constraint as Liberation →
					</a>
				</div>

				<div class="border border-canon p-6">
					<h3 class="text-lg-canon font-semibold mb-3">Something broke?</h3>
					<p class="text-sm-canon opacity-60-canon mb-3">Fix the leak, then write down why the pipe burst.</p>
					<a href="/patterns/breakdown-and-repair" class="text-sm-canon underline hover:opacity-70-canon">
						Breakdown and Repair →
					</a>
				</div>

				<div class="border border-canon p-6">
					<h3 class="text-lg-canon font-semibold mb-3">Drowning in complexity?</h3>
					<p class="text-sm-canon opacity-60-canon mb-3">Keep pulling parts off until the next cut breaks something real.</p>
					<a href="/patterns/iterative-reduction" class="text-sm-canon underline hover:opacity-70-canon">
						Iterative Reduction →
					</a>
				</div>
			</div>
		</div>
	</div>
</section>

<!-- Good Patterns -->
<section class="py-16 px-6 border-t border-canon">
	<div class="max-w-5xl mx-auto">
		<h2 class="mb-12">All patterns</h2>

		<div class="grid grid-cols-1 md:grid-cols-2 gap-8">
			<!-- Pattern: Constraint as Liberation -->
			<a href="/patterns/constraint-as-liberation" class="block border border-canon p-6 hover:border-hover transition-colors">
				<h3 class="text-lg-canon font-semibold mb-3">Constraint as Liberation</h3>
				<p class="text-sm-canon opacity-60-canon mb-4">
					Limits save you from reinventing every corner. Rams had ten rules, Mies had steel and glass, and the Eameses bent plywood.
				</p>
				<div class="text-xs-canon opacity-40-canon font-mono">
					<p class="mb-1">✓ Small color palette</p>
					<p class="mb-1">✓ Tight component set</p>
					<p>✓ Fixed grid system</p>
				</div>
			</a>

			<!-- Pattern: Functional Transparency -->
			<a href="/patterns/functional-transparency" class="block border border-canon p-6 hover:border-hover transition-colors">
				<h3 class="text-lg-canon font-semibold mb-3">Functional Transparency</h3>
				<p class="text-sm-canon opacity-60-canon mb-4">
					You shouldn't need a tour guide to see how a tool works. No black boxes, no hidden wiring.
				</p>
				<div class="text-xs-canon opacity-40-canon font-mono">
					<p class="mb-1">✓ Visible structure (like Eames chairs)</p>
					<p class="mb-1">✓ Readable APIs</p>
					<p>✓ Clear dependency graphs</p>
				</div>
			</a>

			<!-- Pattern: Iterative Reduction -->
			<a href="/patterns/iterative-reduction" class="block border border-canon p-6 hover:border-hover transition-colors">
				<h3 class="text-lg-canon font-semibold mb-3">Iterative Reduction</h3>
				<p class="text-sm-canon opacity-60-canon mb-4">
					First drafts are almost always too loud. Rams revised his work dozens of times, mostly with an eraser.
				</p>
				<div class="text-xs-canon opacity-40-canon font-mono">
					<p class="mb-1">✓ Ship, measure, trim</p>
					<p class="mb-1">✓ Retire features nobody touches</p>
					<p>✓ Refactor toward clarity</p>
				</div>
			</a>

			<!-- Pattern: Universal Utility -->
			<a href="/patterns/universal-utility" class="block border border-canon p-6 hover:border-hover transition-colors">
				<h3 class="text-lg-canon font-semibold mb-3">Universal Utility</h3>
				<p class="text-sm-canon opacity-60-canon mb-4">
					The Eameses aimed for "the best for the most for the least." Useful tools don't require a secret handshake.
				</p>
				<div class="text-xs-canon opacity-40-canon font-mono">
					<p class="mb-1">✓ Built for keyboard and assistive tools</p>
					<p class="mb-1">✓ Progressive enhancement</p>
					<p>✓ Sensible zero-config defaults</p>
				</div>
			</a>

			<!-- Pattern: Timeless Materials -->
			<a href="/patterns/timeless-materials" class="block border border-canon p-6 hover:border-hover transition-colors">
				<h3 class="text-lg-canon font-semibold mb-3">Timeless Materials</h3>
				<p class="text-sm-canon opacity-60-canon mb-4">
					Pick materials that survive the hype cycle. Mies chose steel because it lasts. In software, boring standards usually win.
				</p>
				<div class="text-xs-canon opacity-40-canon font-mono">
					<p class="mb-1">✓ Web standards over framework churn</p>
					<p class="mb-1">✓ SQL before specialized stores</p>
					<p>✓ Plain HTTP over bespoke protocols</p>
				</div>
			</a>

			<!-- Pattern: Negative Space -->
			<a href="/patterns/negative-space" class="block border border-canon p-6 hover:border-hover transition-colors">
				<h3 class="text-lg-canon font-semibold mb-3">Negative Space</h3>
				<p class="text-sm-canon opacity-60-canon mb-4">
					What you leave out does half the work. Margins on a page, rests in music, features you deliberately leave unbuilt.
				</p>
				<div class="text-xs-canon opacity-40-canon font-mono">
					<p class="mb-1">✓ Generous margins and padding</p>
					<p class="mb-1">✓ Quiet UI with clear hierarchy</p>
					<p>✓ Functions that do one job</p>
				</div>
			</a>

			<!-- Pattern: Tool Complementarity -->
			<a href="/patterns/tool-complementarity" class="block border border-canon p-6 hover:border-hover transition-colors">
				<h3 class="text-lg-canon font-semibold mb-3">Tool Complementarity</h3>
				<p class="text-sm-canon opacity-60-canon mb-4">
					Two tools fighting over the same job double the upkeep. Give each one a clear boundary so it stays out of the way. Heidegger called that Zuhandenheit.
				</p>
				<div class="text-xs-canon opacity-40-canon font-mono">
					<p class="mb-1">✓ Clear lines between tools</p>
					<p class="mb-1">✓ Explicit handoffs, not overlap</p>
					<p>✓ Separate build and run jobs</p>
				</div>
			</a>

			<!-- Pattern: Dwelling in Tools -->
			<a href="/patterns/dwelling-in-tools" class="block border border-canon p-6 hover:border-hover transition-colors">
				<h3 class="text-lg-canon font-semibold mb-3">Dwelling in Tools</h3>
				<p class="text-sm-canon opacity-60-canon mb-4">
					Good tools disappear into the habit of using them. A carpenter thinks about the joint, not the hammer handle.
				</p>
				<div class="text-xs-canon opacity-40-canon font-mono">
					<p class="mb-1">✓ Workflows that stay predictable</p>
					<p class="mb-1">✓ Configure once, stop fiddling</p>
					<p>✓ Cut friction before adding shortcuts</p>
				</div>
			</a>

			<!-- Pattern: Principled Defaults -->
			<a href="/patterns/principled-defaults" class="block border border-canon p-6 hover:border-hover transition-colors">
				<h3 class="text-lg-canon font-semibold mb-3">Principled Defaults</h3>
				<p class="text-sm-canon opacity-60-canon mb-4">
					Every default should have a reason you can write down. "20px looked fine in a screenshot" is a hunch pretending to be a spec.
				</p>
				<div class="text-xs-canon opacity-40-canon font-mono">
					<p class="mb-1">✓ Spacing from the golden ratio (1.618rem)</p>
					<p class="mb-1">✓ Colors tied to meaning, not mood</p>
					<p>✓ Type sizes backed by legibility</p>
				</div>
			</a>

			<!-- Pattern: Subtractive Triad Audit -->
			<a href="/patterns/subtractive-triad-audit" class="block border border-canon p-6 hover:border-hover transition-colors">
				<h3 class="text-lg-canon font-semibold mb-3">Subtractive Triad Audit</h3>
				<p class="text-sm-canon opacity-60-canon mb-4">
					Three questions, asked in order, before you add anything new. DRY for code, Rams for the artifact, Heidegger for the whole system.
				</p>
				<div class="text-xs-canon opacity-40-canon font-mono">
					<p class="mb-1">✓ "Have I built this before?" → Unify</p>
					<p class="mb-1">✓ "Does this earn its existence?" → Remove</p>
					<p>✓ "Does this serve the whole?" → Reconnect</p>
				</div>
			</a>

			<!-- Pattern: Hermeneutic Spiral -->
			<a href="/patterns/hermeneutic-spiral" class="block border border-canon p-6 hover:border-hover transition-colors">
				<h3 class="text-lg-canon font-semibold mb-3">Hermeneutic Spiral</h3>
				<p class="text-sm-canon opacity-60-canon mb-4">
					Good systems remember what they already learned instead of greeting returning users like strangers. Each pass deepens the context.
				</p>
				<div class="text-xs-canon opacity-40-canon font-mono">
					<p class="mb-1">✓ Keep prior context, ask only what's new</p>
					<p class="mb-1">✓ Incremental intake over repeated forms</p>
					<p>✓ Returning work starts where you left off</p>
				</div>
			</a>

			<!-- Pattern: Code Mode -->
			<a href="/patterns/code-mode" class="block border border-canon p-6 hover:border-hover transition-colors">
				<h3 class="text-lg-canon font-semibold mb-3">Code Mode</h3>
				<p class="text-sm-canon opacity-60-canon mb-4">
					Tools feel natural when you call them like ordinary code instead of wrestling giant JSON schemas. Familiar grammar lets the plumbing fade out.
				</p>
				<div class="text-xs-canon opacity-40-canon font-mono">
					<p class="mb-1">✓ Call tools like normal libraries</p>
					<p class="mb-1">✓ Familiar syntax over schema gymnastics</p>
					<p>✓ Compose steps directly in code</p>
				</div>
			</a>

			<!-- Pattern: Crystallization -->
			<a href="/patterns/crystallization" class="block border border-canon p-6 hover:border-hover transition-colors">
				<h3 class="text-lg-canon font-semibold mb-3">Crystallization</h3>
				<p class="text-sm-canon opacity-60-canon mb-4">
					Turn hard-won judgment into written rules and configs an agent can follow. Taste travels further in a config file than in a pep talk.
				</p>
				<div class="text-xs-canon opacity-40-canon font-mono">
					<p class="mb-1">✓ Config files over unwritten habits</p>
					<p class="mb-1">✓ Humans set limits, agents work inside them</p>
					<p>✓ Judgment becomes inspectable infrastructure</p>
				</div>
			</a>
		</div>
	</div>
</section>

<!-- Reference Implementation -->
<section class="py-16 px-6 border-t border-canon">
	<div class="max-w-5xl mx-auto">
		<h2 class="mb-6">Reference implementation</h2>
		<p class="text-base-canon opacity-60-canon mb-12 max-w-3xl">
			What five patterns look like in a real config file: a terminal setup trimmed to what gets used.
		</p>

		<div class="border border-canon p-8">
			<div class="flex items-start justify-between mb-6">
				<div>
					<h3 class="text-xl-canon font-semibold mb-2">Terminal as Dwelling</h3>
					<p class="text-sm-canon opacity-50-canon">WezTerm + Shell Configuration</p>
				</div>
				<div class="text-xs-canon opacity-40-canon font-mono text-right">
					<p>Patterns applied: 5</p>
					<p>Elements removed: 2</p>
					<p>Values derived: 4</p>
				</div>
			</div>

			<div class="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
				<!-- What was derived -->
				<div>
					<h4 class="text-sm-canon font-semibold mb-4 opacity-70-canon">Derived from Canon</h4>
					<div class="space-y-3 text-xs-canon font-mono opacity-50-canon">
						<div class="flex justify-between">
							<span>font_size</span>
							<span>15pt ← canonical body (16-20px)</span>
						</div>
						<div class="flex justify-between">
							<span>line_height</span>
							<span>1.5 ← canonical body (1.5-1.6)</span>
						</div>
						<div class="flex justify-between">
							<span>padding</span>
							<span>26px ← golden ratio (--space-performance-md)</span>
						</div>
						<div class="flex justify-between">
							<span>colors</span>
							<span>muted ← functional, not iOS</span>
						</div>
					</div>
				</div>

				<!-- What was removed -->
				<div>
					<h4 class="text-sm-canon font-semibold mb-4 opacity-70-canon">Removed (failed justification)</h4>
					<div class="space-y-3 text-xs-canon font-mono opacity-50-canon">
						<div class="flex justify-between">
							<span class="line-through">Claude launcher</span>
							<span>feature creep</span>
						</div>
						<div class="flex justify-between">
							<span class="line-through">Resize keybindings</span>
							<span>system conflict</span>
						</div>
					</div>
				</div>
			</div>

			<!-- Patterns demonstrated -->
			<div class="border-t border-canon pt-6">
				<h4 class="text-sm-canon font-semibold mb-4 opacity-70-canon">Patterns demonstrated</h4>
				<div class="flex flex-wrap gap-2">
					<span class="text-xs-canon px-3 py-1 border border-emphasis">Dwelling in Tools</span>
					<span class="text-xs-canon px-3 py-1 border border-emphasis">Principled Defaults</span>
					<span class="text-xs-canon px-3 py-1 border border-emphasis">Iterative Reduction</span>
					<span class="text-xs-canon px-3 py-1 border border-emphasis">Constraint as Liberation</span>
					<span class="text-xs-canon px-3 py-1 border border-emphasis">Functional Transparency</span>
				</div>
			</div>

			<!-- The hermeneutic test -->
			<div class="border-t border-canon pt-6 mt-6">
				<h4 class="text-sm-canon font-semibold mb-4 opacity-70-canon">Hermeneutic verification</h4>
				<div class="text-xs-canon opacity-50-canon space-y-2">
					<p><strong>Part → Whole:</strong> Does this config match the CREATE SOMETHING standard? Yes. Monochrome palette, derived spacing, no ornamental themes.</p>
					<p><strong>Whole → Part:</strong> Does every number trace back to the Canon? Yes. Type, padding, and color all come from .ltd tokens.</p>
					<p><strong>Result:</strong> The terminal stops asking for maintenance and lets you get back to work.</p>
				</div>
			</div>

			<!-- Source -->
			<div class="border-t border-canon pt-6 mt-6">
				<h4 class="text-sm-canon font-semibold mb-4 opacity-70-canon">Source</h4>
				<a
					href="https://github.com/createsomethingtoday/create-something-monorepo/tree/main/terminal"
					target="_blank"
					rel="noopener noreferrer"
					class="text-xs-canon font-mono opacity-50-canon hover:opacity-100 transition-opacity"
				>
					/terminal/wezterm.lua · shell-config.zsh
				</a>
			</div>
		</div>
	</div>
</section>

<!-- Anti-Patterns -->
<section class="py-16 px-6 border-t border-canon">
	<div class="max-w-5xl mx-auto">
		<h2 class="mb-12">Anti-patterns to avoid</h2>

		<div class="space-y-6">
			<!-- Anti-Pattern: Feature Creep -->
			<div class="border border-error bg-error-subtle p-6">
				<div class="flex items-start gap-4">
					<span class="text-2xl-canon">⚠</span>
					<div class="flex-1">
						<h3 class="text-lg-canon font-semibold mb-2">Feature Creep</h3>
						<p class="text-sm-canon opacity-70-canon mb-3">
							Shipping features because the sprint ended early, not because anyone asked. Every knob you add is a knob someone has to maintain.
						</p>
						<div class="text-xs-canon opacity-50-canon">
							<strong>Instead:</strong> Start with the core job. Make every new piece prove it belongs.
						</div>
					</div>
				</div>
			</div>

			<!-- Anti-Pattern: Decorative Complexity -->
			<div class="border border-error bg-error-subtle p-6">
				<div class="flex items-start gap-4">
					<span class="text-2xl-canon">⚠</span>
					<div class="flex-1">
						<h3 class="text-lg-canon font-semibold mb-2">Decorative Complexity</h3>
						<p class="text-sm-canon opacity-70-canon mb-3">
							Ornament built to impress other designers, not help the person trying to finish a task. Motion without meaning, gradients for "visual interest."
						</p>
						<div class="text-xs-canon opacity-50-canon">
							<strong>Instead:</strong> Every visual element should clarify or assist. If it only poses, cut it.
						</div>
					</div>
				</div>
			</div>

			<!-- Anti-Pattern: Trend Chasing -->
			<div class="border border-error bg-error-subtle p-6">
				<div class="flex items-start gap-4">
					<span class="text-2xl-canon">⚠</span>
					<div class="flex-1">
						<h3 class="text-lg-canon font-semibold mb-2">Trend Chasing</h3>
						<p class="text-sm-canon opacity-70-canon mb-3">
							Rewriting a working stack because a new framework had a loud weekend on social media. Trends expire faster than the migration tickets.
						</p>
						<div class="text-xs-canon opacity-50-canon">
							<strong>Instead:</strong> Bet on stable interfaces and low migration costs before chasing the latest rewrite.
						</div>
					</div>
				</div>
			</div>

			<!-- Anti-Pattern: Premature Abstraction -->
			<div class="border border-error bg-error-subtle p-6">
				<div class="flex items-start gap-4">
					<span class="text-2xl-canon">⚠</span>
					<div class="flex-1">
						<h3 class="text-lg-canon font-semibold mb-2">Premature Abstraction</h3>
						<p class="text-sm-canon opacity-70-canon mb-3">
							Building a grand reusable engine for three hypothetical futures before you even have two real examples.
						</p>
						<div class="text-xs-canon opacity-50-canon">
							<strong>Instead:</strong> Wait until the same pattern shows up three times. Then abstract.
						</div>
					</div>
				</div>
			</div>

			<!-- Anti-Pattern: Metric Vanity -->
			<div class="border border-error bg-error-subtle p-6">
				<div class="flex items-start gap-4">
					<span class="text-2xl-canon">⚠</span>
					<div class="flex-1">
						<h3 class="text-lg-canon font-semibold mb-2">Metric Vanity</h3>
						<p class="text-sm-canon opacity-70-canon mb-3">
							Chasing clicks, time-on-page, or vanity counters while the actual task stays painful. People aren't engagement fuel.
						</p>
						<div class="text-xs-canon opacity-50-canon">
							<strong>Instead:</strong> Measure whether the work got done, errors dropped, and the handoff held.
						</div>
					</div>
				</div>
			</div>

			<!-- Anti-Pattern: Dishonest Documentation -->
			<div class="border border-error bg-error-subtle p-6">
				<div class="flex items-start gap-4">
					<span class="text-2xl-canon">⚠</span>
					<div class="flex-1">
						<h3 class="text-lg-canon font-semibold mb-2">Dishonest Documentation</h3>
						<p class="text-sm-canon opacity-70-canon mb-3">
							Hiding the sharp edges, cherry-picking the happy path, and passing off a brochure as a field report.
						</p>
						<div class="text-xs-canon opacity-50-canon">
							<strong>Instead:</strong> Document what failed right next to what worked, and show how you checked it.
						</div>
					</div>
				</div>
			</div>

			<!-- Anti-Pattern: Tool Redundancy -->
			<div class="border border-error bg-error-subtle p-6">
				<div class="flex items-start gap-4">
					<span class="text-2xl-canon">⚠</span>
					<div class="flex-1">
						<h3 class="text-lg-canon font-semibold mb-2">Tool Redundancy</h3>
						<p class="text-sm-canon opacity-70-canon mb-3">
							Paying for three tools that all claim to own the same job, so every new hire guesses wrong on day one.
						</p>
						<div class="text-xs-canon opacity-50-canon">
							<strong>Instead:</strong> Give each tool one clear territory, write the handoff, and cancel the duplicates.
						</div>
					</div>
				</div>
			</div>
		</div>
	</div>
</section>

<!-- Pattern Recognition -->
<section class="py-16 px-6 border-t border-canon">
	<div class="max-w-3xl mx-auto">
		<h2 class="mb-8">Spotting these patterns in your own work</h2>

		<div class="space-y-6 text-base-canon opacity-70-canon leading-relaxed">
			<p>
				None of the masters invented these patterns in a vacuum. They noticed what kept holding up after decades of real work. You'll spot the same things on your own desk.
			</p>

			<p>
				When you delete a feature and the product immediately gets easier to use, that's <strong>Iterative Reduction</strong>.
			</p>

			<p>
				When a tight rule saves you from a two-hour debate over padding, that's <strong>Constraint as Liberation</strong>.
			</p>

			<p>
				When a teammate reads your code and doesn't need a fifteen-minute walkthrough, that's <strong>Functional Transparency</strong>.
			</p>

			<p>
				When nobody asks "wait, which tool does this live in?" because each one has a clear job, that's <strong>Tool Complementarity</strong>.
			</p>

			<p>
				When someone comes back next week and doesn't have to re-explain the whole history, that's the <strong>Hermeneutic Spiral</strong>.
			</p>

			<p>
				When you wire a tool through plain code and stop thinking about wrapper schemas altogether, that's <strong>Code Mode</strong>.
			</p>

			<p>
				When you write your team's judgment into a config file and agents stay inside those rails without daily reminders, that's <strong>Crystallization</strong>.
			</p>

			<div class="mt-12 p-6 border border-canon">
				<p class="text-sm-canon opacity-60-canon italic">
					"The ability to simplify means to eliminate the unnecessary so that the necessary may speak."
				</p>
				<p class="text-xs-canon opacity-40-canon mt-2">— Hans Hofmann</p>
			</div>
		</div>
	</div>
</section>

<style>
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

	/* Borders */
	.border-canon {
		border-color: var(--color-performance-border-default);
	}

	.border-emphasis {
		border-color: var(--color-performance-border-emphasis);
	}


	/* Semantic colors */
	.bg-error-subtle {
		background: var(--color-performance-error-muted);
	}

	.border-error {
		border-color: var(--color-performance-error-border);
	}

	/* Universal element styles */
	section {
		border-color: var(--color-performance-border-default);
	}
</style>
