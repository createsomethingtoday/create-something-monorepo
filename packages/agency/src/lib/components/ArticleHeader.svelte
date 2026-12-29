<script lang="ts">
	import { TrackedExperimentBadge } from '@create-something/canon/interactive';
	import type { Paper } from '$lib/types/paper';

	interface Props {
		paper: Paper;
	}

	let { paper }: Props = $props();

	const categoryDisplayNames: Record<string, string> = {
		automation: 'Automation',
		webflow: 'Webflow',
		development: 'Development',
	};

	const categoryDisplayName = $derived(categoryDisplayNames[paper.category] || paper.category);

	const difficultyColors: Record<string, { text: string; bg: string }> = {
		Beginner: { text: 'difficulty-beginner-text', bg: 'difficulty-beginner-bg' },
		Intermediate: { text: 'difficulty-intermediate-text', bg: 'difficulty-intermediate-bg' },
		Advanced: { text: 'difficulty-advanced-text', bg: 'difficulty-advanced-bg' },
	};

	const difficultyColorClasses = $derived(
		difficultyColors[paper.difficulty_level || ''] || {
			text: 'difficulty-default-text',
			bg: 'difficulty-default-bg'
		}
	);

	const formatDate = (dateString: string | undefined = undefined) => {
		if (!dateString) return '';
		const date = new Date(dateString);
		return date.toLocaleDateString('en-US', {
			year: 'numeric',
			month: 'long',
			day: 'numeric'
		});
	};
</script>

<header class="article-header w-full max-w-5xl mx-auto px-6 py-12 animate-reveal">
	<!-- ASCII Art Hero -->
	<div class="ascii-hero mb-8">
		<div class="ascii-hero-inner aspect-[21/9] flex items-center justify-center p-8">
			{#if paper.ascii_art}
				<pre class="ascii-art">{paper.ascii_art}</pre>
			{:else}
				<pre class="ascii-placeholder">{`
  ╔═══════════════════════════════════════════════════════════╗
  ║                                                           ║
  ║                     [ASCII ART HERO]                      ║
  ║                      PLACEHOLDER                          ║
  ║                                                           ║
  ╚═══════════════════════════════════════════════════════════╝
`}</pre>
			{/if}
		</div>
	</div>

	<!-- Category Tag -->
	<div class="mb-6 animate-slide-in" style="--delay: 2">
		<span class="category-tag inline-block px-4 py-2 uppercase tracking-wider">
			{categoryDisplayName}
		</span>
	</div>

	<!-- Title -->
	<h1 class="article-title mb-6 leading-tight animate-reveal" style="--delay: 3">
		{paper.title}
	</h1>

	<!-- Excerpt -->
	{#if paper.excerpt_long}
		<p class="article-excerpt mb-8 leading-relaxed max-w-3xl animate-reveal" style="--delay: 4">
			{paper.excerpt_long}
		</p>
	{/if}

	<!-- Metadata Row -->
	<div class="metadata-row flex flex-wrap items-center gap-6 pt-6 animate-reveal" style="--delay: 5">
		<!-- Published Date -->
		{#if paper.published_at || paper.date}
			<div class="metadata-item flex items-center gap-2">
				<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="1.5">
					<path stroke-linecap="round" stroke-linejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
				</svg>
				<span>{formatDate(paper.published_at ?? paper.date ?? undefined)}</span>
			</div>
		{/if}

		<!-- Reading Time -->
		<div class="metadata-item flex items-center gap-2">
			<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="1.5">
				<path stroke-linecap="round" stroke-linejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
			</svg>
			<span>{paper.reading_time} min read</span>
		</div>

		<!-- Difficulty -->
		{#if paper.difficulty_level}
			<div class="metadata-item flex items-center gap-2">
				<div class="difficulty-dot w-2 h-2 {difficultyColorClasses.bg}"></div>
				<span class={difficultyColorClasses.text}>
					{paper.difficulty_level}
				</span>
			</div>
		{/if}

		<!-- Technical Focus Tags -->
		{#if paper.technical_focus}
			<div class="metadata-item flex items-center gap-2">
				<span class="tags-label">Tags:</span>
				<div class="flex gap-2">
					{#each paper.technical_focus.split(',').slice(0, 3) as tech}
						<span class="tech-tag px-2 py-1">
							{tech.trim()}
						</span>
					{/each}
				</div>
			</div>
		{/if}
	</div>

	<!-- Tracked Experiment Badge -->
	<div class="mt-8 animate-reveal" style="--delay: 6">
		<TrackedExperimentBadge {paper} showFullStats={true} />
	</div>
</header>

<style>
	.article-header {
		background: transparent;
	}

	.ascii-hero {
		background: var(--color-performance-bg-pure);
		border-radius: var(--radius-performance-scale-lg);
		overflow: hidden;
	}

	.ascii-art {
		color: var(--color-performance-success);
		font-size: clamp(0.7rem, 1.5vw, 0.9rem);
		line-height: 1.2;
		font-family: var(--font-performance-mono);
		user-select: none;
		opacity: 0.9;
	}

	.ascii-placeholder {
		color: var(--color-performance-fg-muted);
		font-size: 0.8rem;
		line-height: 1.4;
		font-family: var(--font-performance-mono);
		user-select: none;
	}

	.category-tag {
		background: var(--color-performance-hover);
		border-radius: var(--radius-performance-scale-sm);
		font-size: var(--text-performance-body-sm);
		font-weight: 500;
		color: var(--color-performance-fg-secondary);
	}

	.article-title {
		font-size: var(--text-performance-display);
		font-weight: 700;
		color: var(--color-performance-fg-primary);
	}

	.article-excerpt {
		font-size: var(--text-performance-body-lg);
		color: var(--color-performance-fg-muted);
	}

	.metadata-item {
		font-size: var(--text-performance-body-sm);
		color: var(--color-performance-fg-tertiary);
	}

	.difficulty-dot {
		border-radius: var(--radius-performance-scale-full);
	}

	.difficulty-beginner-bg {
		background: var(--color-performance-success);
	}

	.difficulty-beginner-text {
		color: var(--color-performance-success);
	}

	.difficulty-intermediate-bg {
		background: var(--color-performance-warning);
	}

	.difficulty-intermediate-text {
		color: var(--color-performance-warning);
	}

	.difficulty-advanced-bg {
		background: var(--color-performance-error);
	}

	.difficulty-advanced-text {
		color: var(--color-performance-error);
	}

	.difficulty-default-bg {
		background: var(--color-performance-fg-primary);
	}

	.difficulty-default-text {
		color: var(--color-performance-fg-primary);
	}

	.tags-label {
		color: var(--color-performance-fg-muted);
	}

	.tech-tag {
		font-size: var(--text-performance-caption);
		background: var(--color-performance-hover);
		border-radius: var(--radius-performance-scale-sm);
		color: var(--color-performance-fg-tertiary);
	}

	.animate-reveal {
		opacity: 0;
		transform: translateY(12px);
		animation: reveal 0.5s cubic-bezier(0.4, 0, 0.2, 1) forwards;
		animation-delay: calc(var(--delay, 0) * 100ms);
	}

	.animate-slide-in {
		opacity: 0;
		transform: translateX(-12px);
		animation: slide-in 0.5s cubic-bezier(0.4, 0, 0.2, 1) forwards;
		animation-delay: calc(var(--delay, 0) * 100ms);
	}

	@keyframes reveal {
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	@keyframes slide-in {
		to {
			opacity: 1;
			transform: translateX(0);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.animate-reveal,
		.animate-slide-in {
			animation: none;
			opacity: 1;
			transform: none;
		}
	}
</style>
