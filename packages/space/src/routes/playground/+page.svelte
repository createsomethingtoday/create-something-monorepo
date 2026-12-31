<script lang="ts">
	/**
	 * Code Mode: The Zuhandenheit Experiment
	 *
	 * Experience Heidegger's tool-transparency distinction firsthand.
	 * Which mode lets the tool recede? Which forces tool-attention?
	 */

	import { onMount } from 'svelte';
	import { SEO } from '@create-something/canon';

	// Experiment state
	let currentTask = $state(0);
	let toolCallStartTime = $state<number | null>(null);
	let toolCallEndTime = $state<number | null>(null);
	let codeStartTime = $state<number | null>(null);
	let codeEndTime = $state<number | null>(null);
	let completed = $state(false);
	let showReflection = $state(false);

	// User inputs
	let toolCallAnswer = $state('');
	let codeAnswer = $state('');

	// Attention tracking
	let toolCallAttention = $state<'task' | 'tool' | null>(null);
	let codeModeAttention = $state<'task' | 'tool' | null>(null);

	// Tasks for comparison
	const tasks = [
		{
			description: 'Read a file and count how many functions it contains',
			hint: 'Picture how you would do this during normal work, not in a benchmark.'
		},
		{
			description: 'List all TypeScript files in the src directory',
			hint: 'Watch how many steps it takes to filter by extension.'
		},
		{
			description: 'Find files containing the word "export" and show file names',
			hint: 'Notice whether you are thinking about the search or the syntax.'
		}
	];

	const currentTaskData = $derived(tasks[currentTask]);

	// Timing calculations
	const toolCallDuration = $derived(
		toolCallStartTime && toolCallEndTime ? toolCallEndTime - toolCallStartTime : null
	);
	const codeDuration = $derived(
		codeStartTime && codeEndTime ? codeEndTime - codeStartTime : null
	);

	function startToolCall() {
		toolCallStartTime = Date.now();
		toolCallEndTime = null;
	}

	function completeToolCall() {
		if (toolCallStartTime) {
			toolCallEndTime = Date.now();
		}
	}

	function startCodeMode() {
		codeStartTime = Date.now();
		codeEndTime = null;
	}

	function completeCodeMode() {
		if (codeStartTime) {
			codeEndTime = Date.now();
			completed = true;
		}
	}

	function recordAttention(mode: 'tool' | 'code', focus: 'task' | 'tool') {
		if (mode === 'tool') {
			toolCallAttention = focus;
		} else {
			codeModeAttention = focus;
		}
	}

	function reset() {
		toolCallStartTime = null;
		toolCallEndTime = null;
		codeStartTime = null;
		codeEndTime = null;
		toolCallAnswer = '';
		codeAnswer = '';
		toolCallAttention = null;
		codeModeAttention = null;
		completed = false;
		showReflection = false;
	}

	function nextTask() {
		if (currentTask < tasks.length - 1) {
			currentTask++;
			reset();
		}
	}

	// Reference examples (shown after completion)
	const toolCallExample = `<invoke name="Read">
  <parameter name="file_path">/src/index.ts</parameter>
</invoke>

<!-- Wait for response... -->
<!-- Then process the content -->

<invoke name="Grep">
  <parameter name="pattern">function\\s+\\w+</parameter>
  <parameter name="path">/src/index.ts</parameter>
  <parameter name="output_mode">count</parameter>
</invoke>`;

	const codeExample = `const content = await fs.readFile('/src/index.ts', 'utf-8');
const lines = content.split('\\n');
const functions = lines.filter(line =>
  /function\\s+\\w+/.test(line)
);
console.log(\`Found \${functions.length} functions\`);`;
</script>

<SEO
	title="Code Mode: The Zuhandenheit Experiment"
	description="Write the same coding task as XML tool calls and as plain code. Time both runs and see which one lets the tool get out of your way."
	keywords="Heidegger, Zuhandenheit, Vorhandenheit, tool transparency, code mode, tool calling, phenomenology"
	propertyName="space"
	breadcrumbs={[
		{ name: 'Home', url: 'https://createsomething.space' },
		{ name: 'Playground', url: 'https://createsomething.space/playground' }
	]}
/>

<!-- ASCII Art Hero -->
<section class="relative pt-24 pb-8 px-6">
	<div class="max-w-6xl mx-auto">
		<div class="ascii-container overflow-hidden">
			<div class="aspect-[21/9] flex items-center justify-center p-8">
				<pre class="ascii-art select-none">{`
    +-------------------------------------------------+
    |   CODE MODE: THE ZUHANDENHEIT EXPERIMENT        |
    |                                                 |
    |   Tool Calling          Code Mode               |
    |   (Vorhandenheit)       (Zuhandenheit)          |
    |                                                 |
    |   <invoke...>           const x = await ...     |
    |     Attention           Attention               |
    |     ↓                   ↓                       |
    |   [THE TOOL]            [THE TASK]              |
    |                                                 |
    |   Where does your attention go?                 |
    +-------------------------------------------------+
`}</pre>
			</div>
		</div>
	</div>
</section>

<!-- Hero -->
<section class="relative pb-12 px-6">
	<div class="max-w-6xl mx-auto text-center space-y-4">
		<h1 class="hero-title">Code Mode</h1>
		<p class="hero-subtitle italic">The Zuhandenheit Experiment: testing tool transparency on an API problem</p>
		<p class="hero-description max-w-3xl mx-auto">
			Do the same small task twice. First with XML tool calls, then with familiar code. Watch where your attention sticks, because that friction is the whole experiment.
		</p>
	</div>
</section>

<!-- The Experiment -->
<section class="px-6 pb-16">
	<div class="max-w-6xl mx-auto space-y-8">
		<!-- Context -->
		<div class="content-card p-6 space-y-4">
			<h2 class="section-title">What to watch for</h2>
			<p class="body-text leading-relaxed">
				Heidegger split tool use into two states. You don't need to pronounce them to feel the difference:
			</p>
			<div class="grid md:grid-cols-2 gap-4 mt-4">
				<div class="mode-card mode-ready-to-hand">
					<h3 class="mode-title">Ready-to-hand (Zuhandenheit)</h3>
					<p class="mode-description">
						A good hammer disappears once you start swinging. Your mind stays on the nail, not the handle. That's what quiet tooling feels like.
					</p>
				</div>
				<div class="mode-card mode-present-at-hand">
					<h3 class="mode-title">Present-at-hand (Vorhandenheit)</h3>
					<p class="mode-description">
						The hammer head loosens, and suddenly you're staring at the hammer. The tool pulls your attention off the job and onto its own machinery.
					</p>
				</div>
			</div>
		</div>

		<!-- Task Description -->
		<div class="task-card p-6">
			<div class="flex items-center justify-between mb-4">
				<h2 class="section-title">Your task (#{currentTask + 1} of {tasks.length})</h2>
				<span class="task-badge">EXPERIMENT</span>
			</div>
			<p class="task-description">{currentTaskData.description}</p>
			<p class="task-hint">{currentTaskData.hint}</p>
		</div>

		<!-- Side-by-Side Comparison -->
		<div class="grid lg:grid-cols-2 gap-6">
			<!-- Tool Calling Mode -->
			<div class="editor-card">
				<div class="editor-header">
					<h3 class="editor-title">Tool Calling Mode</h3>
					<span class="mode-label mode-label-vorhanden">Vorhandenheit</span>
				</div>

				<div class="editor-description">
					<p class="body-copy-sm">
						Write out the tool calls needed to finish the task using XML-like syntax:
					</p>
					<pre class="example-code">{`<invoke name="Read">
  <parameter name="file_path">...</parameter>
</invoke>`}</pre>
				</div>

				<div class="editor-controls">
					{#if !toolCallStartTime}
						<button onclick={startToolCall} class="start-button"> Start Tool Calling </button>
					{:else if toolCallStartTime && !toolCallEndTime}
						<div class="space-y-4">
							<textarea
								bind:value={toolCallAnswer}
								placeholder="Write your tool calls here..."
								class="code-textarea"
								rows="12"
							></textarea>

							<!-- Attention Tracker -->
							<div class="attention-tracker">
								<p class="caption-text mb-2">Where's your attention right now?</p>
								<div class="flex gap-2">
									<button
										onclick={() => recordAttention('tool', 'task')}
										class="attention-button"
										class:active={toolCallAttention === 'task'}
									>
										On the task
									</button>
									<button
										onclick={() => recordAttention('tool', 'tool')}
										class="attention-button"
										class:active={toolCallAttention === 'tool'}
									>
										On the tools
									</button>
								</div>
							</div>

							<button onclick={completeToolCall} class="complete-button">
								Finish Tool Calling
							</button>
						</div>
					{:else}
						<div class="completed-state">
							<div class="completion-time">
								Completed in <span class="time-value">{toolCallDuration}ms</span>
							</div>
							<div class="attention-result">
								Attention was on: <span class="attention-value"
									>{toolCallAttention === 'task' ? 'the task' : 'the tools'}</span
								>
							</div>
						</div>
					{/if}
				</div>
			</div>

			<!-- Code Mode -->
			<div class="editor-card">
				<div class="editor-header">
					<h3 class="editor-title">Code Mode</h3>
					<span class="mode-label mode-label-zuhanden">Zuhandenheit</span>
				</div>

				<div class="editor-description">
					<p class="body-copy-sm">
						Now do the same job in ordinary code with standard library calls:
					</p>
					<pre class="example-code">{`const content = await fs.readFile(...);
const result = content.filter(...);`}</pre>
				</div>

				<div class="editor-controls">
					{#if !codeStartTime}
						<button
							onclick={startCodeMode}
							disabled={!toolCallEndTime}
							class="start-button"
							class:disabled={!toolCallEndTime}
						>
							{toolCallEndTime ? 'Start Code Mode' : 'Finish Tool Calling first'}
						</button>
					{:else if codeStartTime && !codeEndTime}
						<div class="space-y-4">
							<textarea
								bind:value={codeAnswer}
								placeholder="Write your code here..."
								class="code-textarea"
								rows="12"
							></textarea>

							<!-- Attention Tracker -->
							<div class="attention-tracker">
								<p class="caption-text mb-2">Where's your attention right now?</p>
								<div class="flex gap-2">
									<button
										onclick={() => recordAttention('code', 'task')}
										class="attention-button"
										class:active={codeModeAttention === 'task'}
									>
										On the task
									</button>
									<button
										onclick={() => recordAttention('code', 'tool')}
										class="attention-button"
										class:active={codeModeAttention === 'tool'}
									>
										On the tools
									</button>
								</div>
							</div>

							<button onclick={completeCodeMode} class="complete-button"> Finish Code Mode </button>
						</div>
					{:else}
						<div class="completed-state">
							<div class="completion-time">
								Completed in <span class="time-value">{codeDuration}ms</span>
							</div>
							<div class="attention-result">
								Attention was on: <span class="attention-value"
									>{codeModeAttention === 'task' ? 'the task' : 'the tools'}</span
								>
							</div>
						</div>
					{/if}
				</div>
			</div>
		</div>

		<!-- Results -->
		{#if completed}
			<div class="results-card p-6 space-y-6">
				<h2 class="section-title">Results: what showed up?</h2>

				<!-- Timing Comparison -->
				<div class="comparison-grid">
					<div class="metric-card">
						<div class="metric-label">Tool Calling time</div>
						<div class="metric-value metric-value-warning">{toolCallDuration}ms</div>
					</div>
					<div class="metric-card">
						<div class="metric-label">Code Mode time</div>
						<div class="metric-value metric-value-success">{codeDuration}ms</div>
					</div>
					<div class="metric-card">
						<div class="metric-label">Difference</div>
						<div
							class="metric-value"
							class:metric-value-success={toolCallDuration && codeDuration && codeDuration < toolCallDuration}
						>
							{toolCallDuration && codeDuration
								? `${Math.abs(codeDuration - toolCallDuration)}ms ${codeDuration < toolCallDuration ? 'faster' : 'slower'}`
								: '—'}
						</div>
					</div>
				</div>

				<!-- Attention Analysis -->
				<div class="attention-analysis">
					<h3 class="subsection-title">Where your attention went</h3>
					<div class="grid md:grid-cols-2 gap-4">
						<div class="attention-summary">
							<div class="attention-mode">Tool Calling:</div>
							<div class="attention-focus attention-focus-warning">
								{toolCallAttention === 'task'
									? 'On the task (XML syntax faded into the background for you)'
									: 'On the tools (classic Vorhandenheit)'}
							</div>
						</div>
						<div class="attention-summary">
							<div class="attention-mode">Code Mode:</div>
							<div class="attention-focus attention-focus-success">
								{codeModeAttention === 'task'
									? 'On the task (the tool receded)'
									: 'On the tools (the syntax still needed attention)'}
							</div>
						</div>
					</div>
				</div>

				<!-- Reflection Prompts -->
				<div class="reflection-section">
					<button
						onclick={() => (showReflection = !showReflection)}
						class="reflection-toggle"
					>
						{showReflection ? 'Hide' : 'Show'} reflection prompts
					</button>

					{#if showReflection}
						<div class="reflection-content">
							<h3 class="subsection-title">Questions to check against your run</h3>
							<ul class="reflection-list">
								<li>
									In Tool Calling mode, did you pause to recall <em>how to spell the tool wrapper</em>
									before solving the problem?
								</li>
								<li>
									In Code Mode, did reading the file <em>fade into muscle memory</em>?
								</li>
								<li>
									Which side kept you thinking about <em>the goal</em> instead of
									<em>the ceremony</em>?
								</li>
								<li>Where did the tool <em>vanish into use</em>, and where did it <em>insist on being noticed</em>?</li>
								<li>
									If you had to chain three steps (read, filter, count), which side would you actually
									want at 4 p.m.?
								</li>
							</ul>

							<div class="heidegger-quote">
								<p class="quote-text">
									"The less we just stare at the hammer-Thing, and the more we seize hold of it and
									use it, the more primordial does our relationship to it become."
								</p>
								<p class="quote-attribution">— Heidegger, Being and Time</p>
							</div>
						</div>
					{/if}
				</div>

				<!-- Reference Examples -->
				<div class="examples-section">
					<h3 class="subsection-title">Two ways to write it</h3>
					<div class="grid md:grid-cols-2 gap-4">
						<div class="example-box">
							<div class="example-label">Tool Calling approach</div>
							<pre class="example-code-block">{toolCallExample}</pre>
						</div>
						<div class="example-box">
							<div class="example-label">Code Mode approach</div>
							<pre class="example-code-block">{codeExample}</pre>
						</div>
					</div>
				</div>

				<!-- Actions -->
				<div class="actions-row">
					<button onclick={reset} class="action-button action-button-secondary"> Run it again </button>
					{#if currentTask < tasks.length - 1}
						<button onclick={nextTask} class="action-button action-button-primary">
							Next task →
						</button>
					{/if}
				</div>
			</div>
		{/if}

		<!-- Paper Link -->
		<div class="paper-link-card p-6">
			<div class="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
				<div class="space-y-2">
					<h3 class="paper-link-title">Want the full argument behind this?</h3>
					<p class="paper-link-description">
						We wrote up the full analysis on .io, including why awkward tool syntax trips up AI models the same way it trips up people.
					</p>
				</div>
				<a
					href="https://createsomething.io/papers/code-mode-hermeneutic-analysis"
					target="_blank"
					rel="noopener noreferrer"
					class="paper-cta"
				>
					Read the paper on .io →
				</a>
			</div>
		</div>
	</div>
</section>

<style>
	/* ASCII Container */
	.ascii-container {
		background: var(--color-performance-bg-pure);
		border-radius: var(--radius-performance-scale-lg);
	}

	.ascii-art {
		color: var(--color-performance-fg-secondary);
		font-size: clamp(0.6rem, 1.5vw, 0.9rem);
		font-family: var(--font-performance-mono);
		line-height: 1.3;
	}

	/* Hero */
	.hero-title {
		font-size: var(--text-performance-h1);
		font-weight: 700;
		color: var(--color-performance-fg-primary);
	}

	.hero-subtitle {
		font-size: var(--text-performance-body-lg);
		color: var(--color-performance-fg-secondary);
	}

	.hero-description {
		color: var(--color-performance-fg-muted);
	}

	/* Cards */
	.content-card {
		background: var(--color-performance-hover);
		border-radius: var(--radius-performance-scale-xl);
	}

	.task-card {
		background: var(--color-performance-info-muted);
		border: 1px solid var(--color-performance-info-border);
		border-radius: var(--radius-performance-scale-xl);
	}

	.editor-card {
		background: var(--color-performance-bg-surface);
		border-radius: var(--radius-performance-scale-xl);
		padding: var(--space-performance-md);
	}

	.results-card {
		background: var(--color-performance-hover);
		border: 1px solid var(--color-performance-border-emphasis);
		border-radius: var(--radius-performance-scale-xl);
	}

	.paper-link-card {
		background: var(--color-performance-bg-surface);
		border: 1px solid var(--color-performance-border-emphasis);
		border-radius: var(--radius-performance-scale-xl);
	}

	/* Typography */
	.section-title {
		font-size: var(--text-performance-h2);
		font-weight: 700;
		color: var(--color-performance-fg-primary);
	}

	.subsection-title {
		font-size: var(--text-performance-h3);
		font-weight: 600;
		color: var(--color-performance-fg-primary);
	}

	.body-text {
		color: var(--color-performance-fg-secondary);
	}

	.body-copy-sm {
		color: var(--color-performance-fg-secondary);
		font-size: var(--text-performance-body-sm);
	}

	.caption-text {
		color: var(--color-performance-fg-muted);
		font-size: var(--text-performance-body-sm);
	}

	/* Mode Cards */
	.mode-card {
		padding: var(--space-performance-md);
		border-radius: var(--radius-performance-scale-lg);
		border: 1px solid;
	}

	.mode-ready-to-hand {
		background: var(--color-performance-success-muted);
		border-color: var(--color-performance-success-border);
	}

	.mode-present-at-hand {
		background: var(--color-performance-warning-muted);
		border-color: var(--color-performance-warning-border);
	}

	.mode-title {
		font-size: var(--text-performance-body-lg);
		font-weight: 600;
		margin-bottom: var(--space-performance-sm);
	}

	.mode-ready-to-hand .mode-title {
		color: var(--color-performance-success);
	}

	.mode-present-at-hand .mode-title {
		color: var(--color-performance-warning);
	}

	.mode-description {
		color: var(--color-performance-fg-secondary);
		font-size: var(--text-performance-body-sm);
	}

	/* Task */
	.task-badge {
		font-size: var(--text-performance-caption);
		color: var(--color-performance-info);
		background: var(--color-performance-info-muted);
		padding: 0.25rem 0.5rem;
		border-radius: var(--radius-performance-scale-sm);
	}

	.task-description {
		font-size: var(--text-performance-body-lg);
		color: var(--color-performance-fg-primary);
		font-weight: 500;
		margin-bottom: var(--space-performance-sm);
	}

	.task-hint {
		color: var(--color-performance-fg-muted);
		font-size: var(--text-performance-body-sm);
		font-style: italic;
	}

	/* Editor */
	.editor-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: var(--space-performance-md);
		padding-bottom: var(--space-performance-sm);
	}

	.editor-title {
		font-size: var(--text-performance-h3);
		font-weight: 600;
		color: var(--color-performance-fg-primary);
	}

	.mode-label {
		font-size: var(--text-performance-caption);
		padding: 0.25rem 0.5rem;
		border-radius: var(--radius-performance-scale-sm);
		font-weight: 500;
	}

	.mode-label-vorhanden {
		background: var(--color-performance-warning-muted);
		color: var(--color-performance-warning);
	}

	.mode-label-zuhanden {
		background: var(--color-performance-success-muted);
		color: var(--color-performance-success);
	}

	.editor-description {
		margin-bottom: var(--space-performance-md);
	}

	.example-code {
		background: var(--color-performance-bg-pure);
		color: var(--color-performance-fg-tertiary);
		padding: var(--space-performance-sm);
		border-radius: var(--radius-performance-scale-sm);
		font-size: var(--text-performance-body-sm);
		font-family: var(--font-performance-mono);
		margin-top: var(--space-performance-sm);
		overflow-x: auto;
	}

	.editor-controls {
		margin-top: var(--space-performance-md);
	}

	/* Buttons */
	.start-button {
		width: 100%;
		padding: var(--space-performance-sm) var(--space-performance-md);
		background: var(--color-performance-fg-primary);
		color: var(--color-performance-bg-pure);
		border: none;
		border-radius: var(--radius-performance-scale-md);
		font-weight: 500;
		cursor: pointer;
		transition: opacity var(--duration-performance-micro) var(--ease-performance-standard);
	}

	.start-button:hover:not(.disabled) {
		opacity: 0.9;
	}

	.start-button.disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.complete-button {
		width: 100%;
		padding: var(--space-performance-sm) var(--space-performance-md);
		background: var(--color-performance-success-muted);
		color: var(--color-performance-success);
		border: 1px solid var(--color-performance-success-border);
		border-radius: var(--radius-performance-scale-md);
		font-weight: 500;
		cursor: pointer;
		transition: all var(--duration-performance-micro) var(--ease-performance-standard);
	}

	.complete-button:hover {
		background: var(--color-performance-success-border);
	}

	/* Code Textarea */
	.code-textarea {
		width: 100%;
		padding: var(--space-performance-sm);
		background: var(--color-performance-bg-pure);
		border-radius: var(--radius-performance-scale-md);
		color: var(--color-performance-fg-primary);
		font-family: var(--font-performance-mono);
		font-size: var(--text-performance-body-sm);
		resize: vertical;
	}

	.code-textarea::placeholder {
		color: var(--color-performance-fg-subtle);
	}

	.code-textarea:focus {
		outline: none;
		border-color: var(--color-performance-border-emphasis);
	}

	/* Attention Tracker */
	.attention-tracker {
		padding: var(--space-performance-sm);
		background: var(--color-performance-bg-pure);
		border-radius: var(--radius-performance-scale-md);
	}

	.attention-button {
		padding: 0.5rem 1rem;
		background: var(--color-performance-hover);
		color: var(--color-performance-fg-secondary);
		border-radius: var(--radius-performance-scale-sm);
		font-size: var(--text-performance-body-sm);
		cursor: pointer;
		transition: all var(--duration-performance-micro) var(--ease-performance-standard);
	}

	.attention-button:hover {
		border-color: var(--color-performance-border-emphasis);
	}

	.attention-button.active {
		background: var(--color-performance-info-muted);
		border-color: var(--color-performance-info-border);
		color: var(--color-performance-info);
	}

	/* Completed State */
	.completed-state {
		padding: var(--space-performance-md);
		background: var(--color-performance-bg-pure);
		border-radius: var(--radius-performance-scale-md);
		text-align: center;
	}

	.completion-time {
		font-size: var(--text-performance-body-lg);
		color: var(--color-performance-fg-primary);
		margin-bottom: var(--space-performance-sm);
	}

	.time-value {
		font-weight: 700;
		color: var(--color-performance-info);
	}

	.attention-result {
		color: var(--color-performance-fg-secondary);
		font-size: var(--text-performance-body-sm);
	}

	.attention-value {
		font-weight: 600;
		color: var(--color-performance-fg-primary);
	}

	/* Results */
	.comparison-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: var(--space-performance-md);
	}

	.metric-card {
		padding: var(--space-performance-md);
		background: var(--color-performance-bg-pure);
		border-radius: var(--radius-performance-scale-md);
		text-align: center;
	}

	.metric-label {
		font-size: var(--text-performance-body-sm);
		color: var(--color-performance-fg-muted);
		margin-bottom: var(--space-performance-xs);
	}

	.metric-value {
		font-size: var(--text-performance-h2);
		font-weight: 700;
		color: var(--color-performance-fg-primary);
	}

	.metric-value-success {
		color: var(--color-performance-success);
	}

	.metric-value-warning {
		color: var(--color-performance-warning);
	}

	/* Attention Analysis */
	.attention-analysis {
		padding: var(--space-performance-md);
		background: var(--color-performance-bg-pure);
		border-radius: var(--radius-performance-scale-md);
	}

	.attention-summary {
		padding: var(--space-performance-sm);
		background: var(--color-performance-hover);
		border-radius: var(--radius-performance-scale-sm);
	}

	.attention-mode {
		font-size: var(--text-performance-body-sm);
		color: var(--color-performance-fg-muted);
		margin-bottom: 0.25rem;
	}

	.attention-focus {
		font-weight: 600;
	}

	.attention-focus-success {
		color: var(--color-performance-success);
	}

	.attention-focus-warning {
		color: var(--color-performance-warning);
	}

	/* Reflection */
	.reflection-section {
		padding: var(--space-performance-md);
		background: var(--color-performance-bg-pure);
		border-radius: var(--radius-performance-scale-md);
	}

	.reflection-toggle {
		padding: var(--space-performance-sm) var(--space-performance-md);
		background: var(--color-performance-hover);
		border-radius: var(--radius-performance-scale-md);
		color: var(--color-performance-fg-primary);
		cursor: pointer;
		font-weight: 500;
		transition: all var(--duration-performance-micro) var(--ease-performance-standard);
	}

	.reflection-toggle:hover {
		border-color: var(--color-performance-border-emphasis);
	}

	.reflection-content {
		margin-top: var(--space-performance-md);
		padding-top: var(--space-performance-md);
	}

	.reflection-list {
		list-style: disc;
		padding-left: var(--space-performance-lg);
		color: var(--color-performance-fg-secondary);
		font-size: var(--text-performance-body-sm);
	}

	.reflection-list li {
		margin-bottom: var(--space-performance-sm);
	}

	.heidegger-quote {
		margin-top: var(--space-performance-lg);
		padding: var(--space-performance-md);
		background: var(--color-performance-hover);
		border-left: 4px solid var(--color-performance-border-emphasis);
		border-radius: var(--radius-performance-scale-sm);
	}

	.quote-text {
		font-style: italic;
		color: var(--color-performance-fg-secondary);
		margin-bottom: var(--space-performance-sm);
	}

	.quote-attribution {
		font-size: var(--text-performance-body-sm);
		color: var(--color-performance-fg-muted);
	}

	/* Examples */
	.examples-section {
		padding: var(--space-performance-md);
		background: var(--color-performance-bg-pure);
		border-radius: var(--radius-performance-scale-md);
	}

	.example-box {
		background: var(--color-performance-hover);
		padding: var(--space-performance-sm);
		border-radius: var(--radius-performance-scale-md);
	}

	.example-label {
		font-size: var(--text-performance-body-sm);
		color: var(--color-performance-fg-muted);
		margin-bottom: var(--space-performance-xs);
	}

	.example-code-block {
		background: var(--color-performance-bg-pure);
		color: var(--color-performance-fg-secondary);
		padding: var(--space-performance-sm);
		border-radius: var(--radius-performance-scale-sm);
		font-size: var(--text-performance-body-sm);
		font-family: var(--font-performance-mono);
		overflow-x: auto;
	}

	/* Actions */
	.actions-row {
		display: flex;
		gap: var(--space-performance-sm);
		justify-content: flex-end;
	}

	.action-button {
		padding: var(--space-performance-sm) var(--space-performance-lg);
		border-radius: var(--radius-performance-scale-md);
		font-weight: 500;
		cursor: pointer;
		transition: all var(--duration-performance-micro) var(--ease-performance-standard);
	}

	.action-button-primary {
		background: var(--color-performance-fg-primary);
		color: var(--color-performance-bg-pure);
		border: none;
	}

	.action-button-primary:hover {
		opacity: 0.9;
	}

	.action-button-secondary {
		background: var(--color-performance-hover);
		color: var(--color-performance-fg-primary);
	}

	.action-button-secondary:hover {
		border-color: var(--color-performance-border-emphasis);
	}

	/* Paper Link */
	.paper-link-title {
		font-size: var(--text-performance-h3);
		font-weight: 600;
		color: var(--color-performance-fg-primary);
	}

	.paper-link-description {
		color: var(--color-performance-fg-secondary);
		font-size: var(--text-performance-body-sm);
	}

	.paper-cta {
		padding: var(--space-performance-sm) var(--space-performance-lg);
		background: var(--color-performance-info-muted);
		color: var(--color-performance-info);
		border: 1px solid var(--color-performance-info-border);
		border-radius: var(--radius-performance-scale-md);
		font-weight: 500;
		text-decoration: none;
		white-space: nowrap;
		transition: all var(--duration-performance-micro) var(--ease-performance-standard);
	}

	.paper-cta:hover {
		background: var(--color-performance-info-border);
	}
</style>
