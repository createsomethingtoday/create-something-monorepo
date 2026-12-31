<script lang="ts">
  import TaskOpening from '$lib/components/TaskOpening.svelte';
	import type { PageData } from './$types';
	import { PapersGrid, SEO } from '@create-something/canon';
	import type { Paper } from '@create-something/canon/types';
	import { isMotionExperiment } from '$lib/config/experimentFilters';

	let { data }: { data: PageData } = $props();
	const papers = $derived(data.papers);

	function getTestsPrinciples(experiment: unknown): string[] {
		if (typeof experiment !== 'object' || experiment === null) return [];
		const principles = (experiment as { tests_principles?: unknown }).tests_principles;
		return Array.isArray(principles) ? principles.filter((p): p is string => typeof p === 'string') : [];
	}

	// Search state
	let searchQuery = $state('');

	// Master filter state (filter by design methodology)
	type MasterFilter = 'all' | 'rams' | 'heidegger' | 'tufte' | 'ive' | 'canon';
	let masterFilter: MasterFilter = $state('all');

	// Sort state
	type SortOption = 'newest' | 'oldest' | 'featured';
	let sortBy: SortOption = $state('newest');

	// Master filter definitions - maps principle prefixes to masters
	const masterPrefixes: Record<Exclude<MasterFilter, 'all'>, string[]> = {
		rams: ['rams-principle'],
		heidegger: ['heidegger-'],
		tufte: ['tufte-'],
		ive: ['ive-motion', 'ive-'],
		canon: ['subtractive-triad', 'hermeneutic-workflow', 'being-modes']
	};

	// Check if an experiment matches the current master filter
	function matchesMasterFilter(experiment: typeof papers[0]): boolean {
		if (masterFilter === 'all') return true;
		if (masterFilter === 'ive' && isMotionExperiment(experiment)) return true;

		const principles = getTestsPrinciples(experiment);
		const prefixes = masterPrefixes[masterFilter];

		return principles.some((principle: string) =>
			prefixes.some((prefix) => principle.startsWith(prefix))
		);
	}

	// Check if an experiment matches the search query
	function matchesSearch(experiment: typeof papers[0]): boolean {
		if (!searchQuery.trim()) return true;

		const query = searchQuery.toLowerCase();
		const title = (experiment.title || '').toLowerCase();
		const description = (experiment.description || '').toLowerCase();
		const tags = Array.isArray(experiment.tags)
			? experiment.tags.map((t: string | { name: string }) =>
				typeof t === 'string' ? t.toLowerCase() : t.name.toLowerCase()
			).join(' ')
			: '';

		return title.includes(query) ||
			   description.includes(query) ||
			   tags.includes(query);
	}

	// Combined filter, search, and sort
	const filteredAndSortedPapers = $derived.by(() => {
		// First filter
		const filtered = papers.filter((p: typeof papers[number]) => matchesMasterFilter(p) && matchesSearch(p));

		// Then sort
		switch (sortBy) {
			case 'newest':
				return filtered.sort((a, b) => {
					const aDate = new Date(a.published_at || a.created_at || 0).getTime();
					const bDate = new Date(b.published_at || b.created_at || 0).getTime();
					return bDate - aDate;
				});
			case 'oldest':
				return filtered.sort((a, b) => {
					const aDate = new Date(a.published_at || a.created_at || 0).getTime();
					const bDate = new Date(b.published_at || b.created_at || 0).getTime();
					return aDate - bDate;
				});
			case 'featured':
				return filtered.sort((a, b) => {
					const aFeatured = a.featured ?? 0;
					const bFeatured = b.featured ?? 0;
					if (bFeatured !== aFeatured) return bFeatured - aFeatured;
					const aDate = new Date(a.published_at || a.created_at || 0).getTime();
					const bDate = new Date(b.published_at || b.created_at || 0).getTime();
					return bDate - aDate;
				});
			default:
				return filtered;
		}
	}) as Paper[];

	// Result count for display
	const resultCount = $derived(filteredAndSortedPapers.length);
	const isFiltered = $derived(searchQuery.trim() !== '' || masterFilter !== 'all');
</script>

<SEO
	title="Experiments"
	description="Tracked build experiments with logged hours, API bills, error counts, and where a human had to step in."
	keywords="experiments, AI-native development, Claude Code, tracked experiments, production systems"
	propertyName="io"
	breadcrumbs={[
		{ name: 'Home', url: 'https://createsomething.io' },
		{ name: 'Experiments', url: 'https://createsomething.io/experiments' }
	]}
/>

<!-- Hero Section -->
<TaskOpening scene="bounded-sandbox" caption="Running the mechanism inside a sandbox until the failure modes show up.">
<div class="hero-section research-index-header">
	<div class="research-index-inner">
		<div class="research-index-heading">
			<h1 class="hero-title">Experiments</h1>
			<p class="hero-subtitle" role="status" aria-live="polite" aria-atomic="true">
				{#if isFiltered}
					{resultCount} of {papers.length} experiments
				{:else}
					{papers.length} tracked experiments. Logged hours, API bills, and the bugs we didn't edit out.
				{/if}
			</p>
		</div>



		<!-- Search & Filter Controls -->
		<div class="controls-container">
			<!-- Search Input -->
			<div class="research-control-row">
				<div class="relative research-search">
					<label for="experiments-search" class="sr-only">Search experiments</label>
					<input
						id="experiments-search"
						type="text"
						bind:value={searchQuery}
						placeholder="Search experiments, tools, or tags..."
						class="search-input"
					/>
					<svg
						class="search-icon"
						fill="none"
						stroke="currentColor"
						viewBox="0 0 24 24"
					>
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
						/>
					</svg>
						{#if searchQuery}
							<button
								onclick={() => searchQuery = ''}
								class="search-clear"
								aria-label="Clear search"
							>
							<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
							</svg>
						</button>
					{/if}
				</div>
			</div>

			<!-- Filter by Design Methodology -->
			<div class="research-control-row">
				<div class="research-filters" role="group" aria-label="Filter experiments by design method">
					<button
						onclick={() => masterFilter = 'all'}
						aria-pressed={masterFilter === 'all'}
						class="filter-chip {masterFilter === 'all' ? 'active' : ''}"
					>
						All
					</button>
					<button
						onclick={() => masterFilter = 'rams'}
						aria-pressed={masterFilter === 'rams'}
						class="filter-chip {masterFilter === 'rams' ? 'active' : ''}"
						title="Dieter Rams: less, but better"
					>
						Minimalism
					</button>
					<button
						onclick={() => masterFilter = 'heidegger'}
						aria-pressed={masterFilter === 'heidegger'}
						class="filter-chip {masterFilter === 'heidegger' ? 'active' : ''}"
						title="Tool transparency: software that gets out of the way"
					>
						Tool design
					</button>
					<button
						onclick={() => masterFilter = 'tufte'}
						aria-pressed={masterFilter === 'tufte'}
						class="filter-chip {masterFilter === 'tufte' ? 'active' : ''}"
						title="Edward Tufte: dense, honest data display"
					>
						Data viz
					</button>
					<button
						onclick={() => masterFilter = 'ive'}
						aria-pressed={masterFilter === 'ive'}
						class="filter-chip {masterFilter === 'ive' ? 'active' : ''}"
						title="Jony Ive: purposeful motion and physical feedback"
					>
						Motion
					</button>
					<button
						onclick={() => masterFilter = 'canon'}
						aria-pressed={masterFilter === 'canon'}
						class="filter-chip {masterFilter === 'canon' ? 'active' : ''}"
						title="CREATE SOMETHING Canon patterns"
					>
						Canon
					</button>
				</div>
			</div>

			<!-- Sort Control -->
			<div class="research-control-row">
				<div class="sort-control" role="group" aria-label="Sort experiments">
					<button
						onclick={() => sortBy = 'newest'}
						aria-pressed={sortBy === 'newest'}
						class="sort-button {sortBy === 'newest' ? 'active' : ''}"
					>
						Newest
					</button>
					<button
						onclick={() => sortBy = 'oldest'}
						aria-pressed={sortBy === 'oldest'}
						class="sort-button {sortBy === 'oldest' ? 'active' : ''}"
					>
						Oldest
					</button>
					<button
						onclick={() => sortBy = 'featured'}
						aria-pressed={sortBy === 'featured'}
						class="sort-button {sortBy === 'featured' ? 'active' : ''}"
					>
						Featured
					</button>
				</div>
			</div>
		</div>
	</div>
</div>
</TaskOpening>

<!-- Experiments Grid -->
{#if resultCount > 0}
	<PapersGrid papers={filteredAndSortedPapers} title="" subtitle="" />
{:else}
	<div class="empty-state">
		<p class="empty-message">
			No logged experiments match that filter. Try another search term, or reset to see the full run log.
		</p>
		<button
			onclick={() => { searchQuery = ''; masterFilter = 'all'; }}
			class="clear-button"
		>
			Clear filters
		</button>
	</div>
{/if}

<style>
  .filter-chip, .sort-button { min-height: 44px; }
	/* Hero Section */
	.hero-section {
		position: relative;
		padding: var(--space-performance-xl) var(--space-performance-md) var(--space-performance-lg);
	}

	.hero-title {
		font-size: var(--text-performance-h1);
		font-weight: var(--font-performance-bold);
		color: var(--color-performance-fg-primary);
	}

	.hero-subtitle {
		font-size: var(--text-performance-body-lg);
		color: var(--color-performance-fg-tertiary);
	}

	/* Controls */
	.controls-container {
		margin-top: var(--space-performance-lg);
		display: flex;
		flex-direction: column;
		gap: var(--space-performance-sm);
	}

	.search-input {
		width: 100%;
		padding: var(--space-performance-sm) var(--space-performance-sm) var(--space-performance-sm) 2.5rem;
		background: var(--color-performance-bg-surface);
		border-radius: var(--radius-performance-scale-md);
		color: var(--color-performance-fg-primary);
		transition: border-color var(--duration-performance-standard) var(--ease-performance-standard);
	}

	.search-input::placeholder {
		color: var(--color-performance-fg-muted);
	}

	.search-input:focus {
		outline: none;
		border-color: var(--color-performance-border-emphasis);
	}

	.search-icon {
		position: absolute;
		left: var(--space-performance-sm);
		top: 50%;
		transform: translateY(-50%);
		width: 1rem;
		height: 1rem;
		color: var(--color-performance-fg-muted);
	}

	.search-clear {
		position: absolute;
		right: var(--space-performance-sm);
		top: 50%;
		transform: translateY(-50%);
		color: var(--color-performance-fg-muted);
		transition: color var(--duration-performance-standard) var(--ease-performance-standard);
	}

	.search-clear:hover {
		color: var(--color-performance-fg-secondary);
	}

	/* Filter Chips */
	.filter-chip {
		padding: 0.375rem var(--space-performance-sm);
		font-size: var(--text-performance-body-sm);
		border-radius: var(--radius-performance-scale-full);
		transition: all var(--duration-performance-standard) var(--ease-performance-standard);
		background: var(--color-performance-bg-surface);
		color: var(--color-performance-fg-tertiary);
	}

	.filter-chip:hover {
		color: var(--color-performance-fg-primary);
		background: var(--color-performance-hover);
	}

	.filter-chip.active {
		background: var(--color-performance-fg-primary);
		color: var(--color-performance-bg-pure);
		border-color: var(--color-performance-fg-primary);
	}

	/* Sort Control */
	.sort-control {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.25rem;
		background: var(--color-performance-bg-surface);
		border-radius: var(--radius-performance-scale-md);
	}

	.sort-button {
		padding: var(--space-performance-xs) var(--space-performance-sm);
		font-size: var(--text-performance-body-sm);
		font-weight: var(--font-performance-medium);
		border-radius: var(--radius-performance-scale-sm);
		transition: all var(--duration-performance-standard) var(--ease-performance-standard);
		color: var(--color-performance-fg-secondary);
	}

	.sort-button:hover {
		color: var(--color-performance-fg-primary);
		background: var(--color-performance-hover);
	}

	.sort-button.active {
		background: var(--color-performance-fg-primary);
		color: var(--color-performance-bg-pure);
	}

	/* Empty State */
	.empty-state {
		text-align: center;
		padding: var(--space-performance-2xl) var(--space-performance-md);
	}

	.empty-message {
		color: var(--color-performance-fg-tertiary);
		font-size: var(--text-performance-body-lg);
		margin-bottom: var(--space-performance-md);
	}

	.clear-button {
		margin-top: var(--space-performance-sm);
		padding: var(--space-performance-xs) var(--space-performance-sm);
		font-size: var(--text-performance-body-sm);
		color: var(--color-performance-fg-secondary);
		border: 1px solid var(--color-performance-border-emphasis);
		border-radius: var(--radius-performance-scale-md);
		background: transparent;
		transition: all var(--duration-performance-standard) var(--ease-performance-standard);
	}

	.clear-button:hover {
		color: var(--color-performance-fg-primary);
		background: var(--color-performance-bg-surface);
	}

	@media (max-width: 640px) {
		.hero-section {
			padding: var(--space-performance-lg) var(--space-performance-md) var(--space-performance-sm);
		}

		.hero-title {
			font-size: clamp(2rem, 10vw, 2.65rem);
			line-height: 1.05;
		}

		.hero-subtitle {
			max-width: 19rem;
			margin-inline: auto;
			font-size: var(--text-performance-body);
			line-height: 1.5;
		}

		.controls-container {
			margin-top: var(--space-performance-md);
			gap: 0.85rem;
		}

		.search-input {
			min-height: 2.75rem;
			padding-right: 2.75rem;
		}

		.search-clear {
			right: 0.18rem;
			width: 2.5rem;
			height: 2.5rem;
			display: inline-flex;
			align-items: center;
			justify-content: center;
		}

		.filter-chip {
			min-height: 2.75rem;
			display: inline-flex;
			align-items: center;
			justify-content: center;
			padding-inline: 0.9rem;
			line-height: 1.2;
		}

		.sort-control {
			width: min(100%, 22rem);
		}

		.sort-button {
			flex: 1 1 0;
			min-height: 2.75rem;
			min-width: 0;
			padding-inline: 0.55rem;
		}

		:global(.papers-section) {
			padding-top: var(--space-performance-md);
		}
	}

	/* Screen reader only - visually hidden but accessible */
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}
</style>

<!-- Footer -->
