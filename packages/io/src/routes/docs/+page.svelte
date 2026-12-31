<script lang="ts">
  import TaskOpening from '$lib/components/TaskOpening.svelte';
	const tools = [
		{
			name: 'Ground',
			tagline: 'Count the uses before calling code dead',
			description: 'An MCP server that requires proof first. It blocks dead-code and orphan claims until references are counted, and catches duplicate functions and design drift.',
			href: '/docs/ground',
			npm: '@createsomething/ground-mcp',
			features: ['Duplicate function detection', 'Reference-checked dead code', 'Orphan module checks', 'Design token drift']
		},
		{
			name: 'Loom (Archived)',
			tagline: 'Retired coordination prototype (replaced by Linear)',
			description: 'Historical documentation for our earlier MCP task-coordination experiment. Active task tracking now lives in Linear; this archive stays online for migration reference.',
			href: '/docs/loom',
			npm: '@createsomething/loom-mcp (archived)',
			features: ['Historical reference only', 'Session checkpoint patterns', 'Replaced by Linear', 'Read-only archive']
		}
	];
</script>

<svelte:head>
	<title>Tool documentation | CREATE SOMETHING .io</title>
	<meta name="description" content="Docs for Ground (evidence-checked code analysis) and the retired Loom archive. MCP documentation for Claude Code, Cursor, Windsurf, and other coding tools." />
	<meta name="keywords" content="MCP, Model Context Protocol, AI coding, Claude Code, Cursor, Windsurf, code analysis, agent coordination, documentation" />
</svelte:head>

<div class="docs-index">
	<TaskOpening illustration="reference-index" scene="modular-port" caption="Checking the pinout on a tool connector.">
<div class="hero io-reference-opening">
<div class="io-reference-copy">
		<h1>Documentation</h1>
		<p class="tagline">Small, sharp tools for coding agents</p>
		<p class="description">
			MCP servers and CLIs for Claude Code, Cursor, Windsurf, Copilot, and other MCP clients. Built to make coding models check their work before they rewrite half your repo.
		</p>
	</div>

</div>
</TaskOpening>

	<section class="tools-grid">
		{#each tools as tool}
			<a href={tool.href} class="tool-card">
				<h2>{tool.name}</h2>
				<p class="tool-tagline">{tool.tagline}</p>
				<p class="tool-description">{tool.description}</p>
				<code class="npm-package">{tool.npm}</code>
				<ul class="features">
					{#each tool.features as feature}
						<li>{feature}</li>
					{/each}
				</ul>
			</a>
		{/each}
	</section>

	<section class="quick-install">
		<h2>Quick install</h2>
		<div class="install-grid">
			<div class="install-option">
				<h3>Ground</h3>
				<pre><code>npx @createsomething/ground-mcp</code></pre>
			</div>
			<div class="install-option">
				<h3>Loom (Retired archive)</h3>
				<pre><code># Retired — active work now uses Linear (see /docs/loom)</code></pre>
			</div>
		</div>
	</section>

	<section class="supported-tools">
		<h2>Supported clients</h2>
		<p>Works with any client that supports the Model Context Protocol:</p>
		<ul class="tool-list">
			<li>Claude Code (CLI)</li>
			<li>Claude Desktop</li>
			<li>Cursor</li>
			<li>Windsurf</li>
			<li>VS Code + Copilot</li>
			<li>Codex CLI</li>
			<li>Gemini</li>
		</ul>
	</section>
</div>

<style>
	.docs-index {
		max-width: 1200px;
		margin: 0 auto;
		padding: clamp(20px, 4vw, 48px);
	}

	.docs-index :global(.io-journal-opening) {
		width: 100%;
	}

	.hero {
		text-align: center;
		margin-bottom: var(--space-performance-xl);
	}

	.hero h1 {
		font-size: var(--text-performance-display);
		color: var(--color-performance-fg-primary);
		margin-bottom: var(--space-performance-sm);
	}

	.tagline {
		font-size: var(--text-performance-h3);
		color: var(--color-performance-fg-secondary);
		margin-bottom: var(--space-performance-sm);
	}

	.description {
		font-size: var(--text-performance-body-lg);
		color: var(--color-performance-fg-tertiary);
		max-width: 600px;
		margin: 0 auto;
	}

	.tools-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
		gap: var(--space-performance-lg);
		margin-bottom: var(--space-performance-xl);
	}

	.tool-card {
		min-width: 0;
		background: var(--color-performance-bg-surface);
		border-radius: var(--radius-performance-scale-lg);
		padding: clamp(20px, 3vw, 32px);
		text-decoration: none;
		transition: all var(--duration-performance-micro) var(--ease-performance-standard);
	}

	.tool-card:hover {
		border-color: var(--color-border-hover);
		transform: translateY(-2px);
	}

	.tool-card h2 {
		font-size: var(--text-performance-h2);
		color: var(--color-performance-fg-primary);
		margin-bottom: var(--space-performance-xs);
	}

	.tool-tagline {
		font-size: var(--text-performance-body-lg);
		color: var(--color-performance-fg-secondary);
		margin-bottom: var(--space-performance-sm);
	}

	.tool-description {
		font-size: var(--text-performance-body);
		color: var(--color-performance-fg-tertiary);
		margin-bottom: var(--space-performance-md);
	}

	.npm-package {
		max-width: 100%;
		overflow-wrap: anywhere;
		display: inline-block;
		background: var(--color-performance-bg-subtle);
		padding: var(--space-performance-xs) var(--space-performance-sm);
		border-radius: var(--radius-performance-scale-sm);
		font-size: var(--text-performance-body-sm);
		color: var(--color-performance-fg-secondary);
		margin-bottom: var(--space-performance-md);
	}

	.features {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.features li {
		font-size: var(--text-performance-body-sm);
		color: var(--color-performance-fg-muted);
		padding-left: var(--space-performance-md);
		position: relative;
		margin-bottom: var(--space-performance-xs);
	}

	.features li::before {
		content: '→';
		position: absolute;
		left: 0;
		color: var(--color-performance-fg-muted);
	}

	.quick-install {
		border-radius: var(--radius-performance-scale-lg);
		padding: clamp(0px, 2vw, 24px);
		margin-bottom: var(--space-performance-xl);
	}

	.quick-install h2 {
		font-size: var(--text-performance-h3);
		color: var(--color-performance-fg-primary);
		margin-bottom: var(--space-performance-md);
	}

	.install-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
		gap: var(--space-performance-md);
	}

	.install-option h3 {
		font-size: var(--text-performance-body-lg);
		color: var(--color-performance-fg-secondary);
		margin-bottom: var(--space-performance-xs);
	}

	.install-option {
		min-width: 0;
	}

	.install-option pre {
		max-width: 100%;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		background: var(--color-performance-bg-pure);
		padding: var(--space-performance-sm);
		border-radius: var(--radius-performance-scale-sm);
		overflow-x: auto;
	}

	.install-option code {
		white-space: inherit;
		font-size: var(--text-performance-body-sm);
		color: var(--color-performance-fg-primary);
	}

	.supported-tools h2 {
		font-size: var(--text-performance-h3);
		color: var(--color-performance-fg-primary);
		margin-bottom: var(--space-performance-sm);
	}

	.supported-tools p {
		color: var(--color-performance-fg-tertiary);
		margin-bottom: var(--space-performance-md);
	}

	.tool-list {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-performance-sm);
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.tool-list li {
		background: var(--color-performance-bg-subtle);
		padding: var(--space-performance-xs) var(--space-performance-sm);
		border-radius: var(--radius-performance-scale-sm);
		font-size: var(--text-performance-body-sm);
		color: var(--color-performance-fg-secondary);
	}
</style>
