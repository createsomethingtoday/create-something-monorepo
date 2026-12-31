<script lang="ts">
  import TaskOpening from '$lib/components/TaskOpening.svelte';
	import { PrincipleCard } from '$lib/components';
	import { SEO } from '@create-something/canon';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// Group principles by master
	const principlesByMaster = $derived.by(() => {
		const grouped: Record<string, { name: string; slug: string; principles: any[] }> = {};

		data.principles.forEach((principle: any) => {
			if (!grouped[principle.master_id]) {
				grouped[principle.master_id] = {
					name: principle.master_name,
					slug: principle.master_slug,
					principles: []
				};
			}
			grouped[principle.master_id].principles.push(principle);
		});

		return Object.values(grouped);
	});
</script>

<SEO
	title="Decision Principles"
	description="Working principles from CREATE SOMETHING .ltd for choosing what to keep, cut, prove, and ship without restarting the debate."
	propertyName="ltd"
	breadcrumbs={[
		{ name: 'Home', url: 'https://createsomething.ltd' },
		{ name: 'Principles', url: 'https://createsomething.ltd/principles' }
	]}
/>

<!-- Header -->
<TaskOpening scene="subtract-route" caption="Take the spare route off the board once it stops helping.">
<div class="pt-24 pb-16 px-6 border-b border-canon">
	<div class="max-w-7xl mx-auto">
		<p class="type-sm tracking-widest uppercase opacity-60-canon mb-4">The Canon</p>
		<h1 class="mb-6">Judgment shouldn't reset every sprint.</h1>
		<p class="type-xl opacity-70-canon max-w-3xl leading-relaxed">
			Posters on a wall don't settle a code review. These principles are working rules borrowed from
			craftspeople who hated waste. Each one helps a team decide what to keep, cut, prove, or ship
			without starting the argument from scratch.
		</p>

	</div>
</div>
</TaskOpening>

<!-- Principles by Master -->
<section class="py-16 px-6">
	<div class="max-w-7xl mx-auto">
		{#if principlesByMaster.length > 0}
			{#each principlesByMaster as master, index}
				<div class="mb-16 {index > 0 ? 'pt-16 border-t border-canon' : ''}">
					<div class="mb-8">
						<a
							href="/masters/{master.slug}"
							class="inline-block group hover:opacity-70-canon transition-opacity"
						>
							<h2 class="type-3xl font-bold mb-2">{master.name}</h2>
							<p class="type-sm opacity-60-canon">
								{master.principles.length}
								{master.principles.length === 1 ? 'principle' : 'principles'} →
							</p>
						</a>
					</div>

					<div class="space-y-6">
						{#each master.principles as principle}
							<PrincipleCard {principle} />
						{/each}
					</div>
				</div>
			{/each}
		{:else}
			<div class="text-center py-24">
				<p class="type-lg opacity-60-canon">No principles are loaded yet.</p>
				<p class="type-sm opacity-40-canon mt-2">
					The catalog is still waiting on database seeding. Check back shortly.
				</p>
			</div>
		{/if}
	</div>
</section>

<style>
	/* Typography */
	.type-sm {
		font-size: var(--text-performance-body-sm);
	}

	.type-lg {
		font-size: var(--text-performance-body-lg);
	}

	.type-xl {
		font-size: var(--text-performance-h3);
	}

	.type-3xl {
		font-size: var(--text-performance-h1);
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
</style>
