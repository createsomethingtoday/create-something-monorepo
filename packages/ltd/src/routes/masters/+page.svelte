<script lang="ts">
	import { MasterCard } from '$lib/components';
	import { SEO } from '@create-something/canon';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<SEO
	title="Masters"
	description="The industrial designers, architects, statistician, and phenomenologist whose working rules still shape how CREATE SOMETHING builds."
	propertyName="ltd"
	breadcrumbs={[
		{ name: 'Home', url: 'https://createsomething.ltd' },
		{ name: 'Masters', url: 'https://createsomething.ltd/masters' }
	]}
/>

<!-- Header -->
<section class="pt-24 pb-16 px-6 border-b border-canon">
	<div class="max-w-7xl mx-auto">
		<p class="text-sm-canon tracking-widest uppercase opacity-60-canon mb-4">The Canon</p>
		<h1 class="page-title mb-6">Masters</h1>
		<p class="text-xl-canon opacity-70-canon max-w-3xl leading-relaxed">
			Restraint isn't our invention. The designers, architects, and thinkers collected here spent
			decades proving that cutting one unnecessary part beats adding ten new ones.
		</p>
	</div>
</section>

<!-- Masters Grid -->
<section class="py-16 px-6">
	<div class="max-w-7xl mx-auto">
		{#if data.masters && data.masters.length > 0}
			<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 highlight-grid">
				{#each data.masters as master, index}
					<div class="highlight-item" style="--index: {index}">
						<MasterCard {master} />
					</div>
				{/each}
			</div>
		{:else}
			<div class="text-center py-24">
				<p class="text-lg-canon opacity-60-canon">Nobody is on the roster yet.</p>
				<p class="text-sm-canon opacity-40-canon mt-2">This environment hasn't loaded the masters catalog yet.</p>
			</div>
		{/if}
	</div>
</section>

<style>
	/* Page Title - Uses --text-performance-h1 for page titles
	 * Pattern: Hero headlines use --text-performance-display, page titles use --text-performance-h1
	 * This ensures consistency across all properties
	 */
	.page-title {
		font-size: var(--text-performance-h1);
		font-weight: var(--font-performance-bold);
		line-height: var(--leading-performance-tight);
		letter-spacing: var(--tracking-performance-tight);
		color: var(--color-performance-fg-primary);
	}

	/* Typography */
	.text-sm-canon {
		font-size: var(--text-performance-body-sm);
	}

	.text-lg-canon {
		font-size: var(--text-performance-body-lg);
	}

	.text-xl-canon {
		font-size: var(--text-performance-h3);
	}

	/* Opacity as color tokens */
	.opacity-40-canon {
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

	/* Universal element styles */
	section {
		border-color: var(--color-performance-border-default);
	}
</style>
