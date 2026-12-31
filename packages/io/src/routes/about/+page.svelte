<script lang="ts">
  import TaskOpening from '$lib/components/TaskOpening.svelte';
	const quickLinks = [
		{ label: 'Home', href: '/' },
		{ label: 'All Experiments', href: '/experiments' },
		{ label: 'Methodology', href: '/methodology' },
		{ label: 'About', href: '/about' }
	];
</script>

<svelte:head>
	<title>About | CREATE SOMETHING .io</title>
	<meta name="description" content="Micah Johnson runs CREATE SOMETHING .io, documenting tracked AI-native builds, measured API costs, and what holds up in automation infrastructure." />
	<meta name="keywords" content="systems thinking, system architecture, mental models, complexity, design patterns, automation, resilient systems, Micah Johnson" />
	<!-- Open Graph -->
	<meta property="og:title" content="About | CREATE SOMETHING .io" />
	<meta property="og:description" content="Tracked experiments, measured costs, and build notes from Micah Johnson on automation infrastructure and AI-native development." />
	<meta property="og:url" content="https://createsomething.io/about" />
	<!-- Twitter -->
	<meta name="twitter:title" content="About CREATE SOMETHING .io" />
	<meta name="twitter:description" content="Tracked experiments, measured API costs, and systems architecture notes from Micah Johnson." />
	<link rel="canonical" href="https://createsomething.io/about" />
</svelte:head>

<!-- Hero Section -->
	<TaskOpening scene="review-nook" caption="Canon keeps a working sheet available for the next review.">
  <div>
<h1>
					Hi, I'm Micah Johnson.
				</h1>
<p class="intro-highlight">
							10 years building systems. 47 tracked experiments. 155 scripts pared down to 13.
							I log what holds up in AI-native builds, with measured numbers instead of hype.
						</p>
  </div>
</TaskOpening>

<section class="hero-section">
		<div class="max-w-4xl mx-auto">
			<div class="space-y-8 animate-reveal">



				<div class="space-y-8">
					<!-- Lead with outcomes -->
					<div class="space-y-6 leading-relaxed intro-text">


					<p>
						By day, independently of CREATE SOMETHING, I architect systems on the <a href="https://webflow.com" class="text-link">Webflow</a> Marketplace team, building developer tools for thousands of creators. By night, I build <a href="https://workway.co" class="text-link" target="_blank" rel="noopener noreferrer">WORKWAY</a>, an open marketplace for TypeScript workflows running on Cloudflare's edge. Automation infrastructure is the thread I keep pulling.
					</p>

						<p>
							I'm also co-founder of <a href="https://halfdozen.co" class="text-link" target="_blank" rel="noopener noreferrer">Half Dozen</a>, where we build operating software for live events. Venues, promoters, and agencies run on tight schedules, which makes sloppy system design hard to hide.
						</p>
					</div>

					<!-- What I'm testing -->
					<div class="philosophy-card">
						<h3 class="card-title">What I'm testing</h3>
						<p class="card-text">
							Can you build real automation infrastructure alongside an AI coding partner without fooling yourself about the math? CREATE SOMETHING logs every run so I don't have to trust memory. The records include 6-hour builds against 20-hour estimates, $18.50 API costs for full features, and a 92% script reduction through systematic pruning. Whatever survives testing feeds into <a href="https://workway.co" class="text-link">WORKWAY</a> and <a href="https://createsomething.agency" class="text-link">.agency</a>.
						</p>
					</div>

					<!-- Background -->
					<div class="space-y-4 background-text">
						<p>
							Texas A&M grad, with a UI/UX certification from Boulder Digital Arts. My Webflow path took a few detours. I started in support, built an internal learning system for onboarding, became a manager, and helped scale it across APAC. The Marketplace team noticed and asked me to build their template submission system. I left, returned as a contractor for that same system, rejoined full-time, helped launch Webflow University 2.0, and moved into system architecture. The habit stayed the same the whole way: notice where people get stuck, then build a calmer system underneath.
						</p>
						<p>
							Based in Kennedale, Texas. If you want to trade build notes or talk through a strange system, find me on <a href="https://www.linkedin.com/in/micahryanjohnson/" class="text-link" target="_blank" rel="noopener noreferrer">LinkedIn</a>.
						</p>
					</div>
				</div>
			</div>
		</div>
	</section>


	<!-- Mission Section -->
	<section class="section-border">
		<div class="max-w-4xl mx-auto">
			<div class="space-y-6 animate-reveal" style="--delay: 2">
				<h2>
					What you'll find here
				</h2>

				<p class="section-text">
					Experiments you can rerun yourself, plus papers that show their work. Each write-up logs what we built, how long it took, what it cost, and where the build broke. No theory without a test run. No claims without logs.
				</p>
			</div>
		</div>
	</section>

	<!-- Topics Section -->
	<section class="section-border">
		<div class="max-w-4xl mx-auto">
			<div class="space-y-8">
				<h2>
					Research areas
				</h2>

				<div class="grid grid-cols-1 md:grid-cols-2 gap-6">
					{#each [
						{
							title: 'Automation infrastructure',
							description: 'The wiring between human intent and working software. What keeps automation helpful in the background, and what turns it into a noisy chore.'
						},
						{
							title: 'AI-native development',
							description: 'Working with Claude Code, Cursor, and agent loops in the open. Measuring what saves hours and what eats them back in cleanup.'
						},
						{
							title: 'System architecture',
							description: 'Cloudflare Workers, edge runtimes, and multi-tenant platforms. The unglamorous plumbing underneath WORKWAY and .agency.'
						},
						{
							title: 'Research methodology',
							description: 'How we instrument builds, count human interventions, and decide whether an experiment proved anything.'
						}
					] as topic, index}
						<div
							class="topic-card animate-reveal"
							style="--delay: {index + 3}"
						>
							<h3 class="topic-title">
								{topic.title}
							</h3>
							<p class="topic-description">
								{topic.description}
							</p>
						</div>
					{/each}
				</div>
			</div>
		</div>
	</section>

<style>
	.hero-section {
		position: relative;
		padding: 6rem var(--space-performance-md) var(--space-performance-xl);
	}

	.intro-text {
		font-size: var(--text-performance-body-lg);
		color: var(--color-performance-fg-secondary);
	}

	.intro-highlight {
		font-size: var(--text-performance-h3);
		color: var(--color-performance-fg-primary);
		font-weight: var(--font-performance-medium);
	}

	.text-link {
		color: var(--color-performance-fg-primary);
		transition: opacity var(--duration-performance-standard) var(--ease-performance-standard);
	}

	.text-link:hover {
		text-decoration: underline;
	}

	.philosophy-card {
		padding: var(--space-performance-md);
		background: var(--color-performance-bg-surface);
		border-radius: var(--radius-performance-scale-md);
		display: flex;
		flex-direction: column;
		gap: var(--space-performance-sm);
	}

	.card-title {
		font-size: var(--text-performance-h3);
		font-weight: var(--font-performance-semibold);
		color: var(--color-performance-fg-primary);
	}

	.card-text {
		color: var(--color-performance-fg-secondary);
		line-height: var(--leading-performance-relaxed);
	}

	.background-text {
		color: var(--color-performance-fg-tertiary);
		font-size: var(--text-performance-body);
	}

	.section-border {
		padding: var(--space-performance-xl) var(--space-performance-md);
	}


	.section-text {
		font-size: var(--text-performance-body-lg);
		color: var(--color-performance-fg-secondary);
		line-height: var(--leading-performance-relaxed);
	}

	.topic-card {
		padding: var(--space-performance-md);
		border-radius: var(--radius-performance-scale-md);
	}

	.topic-title {
		font-size: var(--text-performance-h3);
		font-weight: var(--font-performance-semibold);
		color: var(--color-performance-fg-primary);
		margin-bottom: var(--space-performance-xs);
	}

	.topic-description {
		color: var(--color-performance-fg-tertiary);
	}

	.animate-reveal {
		opacity: 0;
		transform: translate3d(0, 20px, 0); /* GPU-accelerated */
		animation: reveal var(--duration-performance-complex) var(--ease-performance-standard) forwards;
		animation-delay: calc(var(--delay, 0) * var(--cascade-performance-step));
		will-change: transform, opacity;
	}

	@keyframes reveal {
		to {
			opacity: 1;
			transform: translate3d(0, 0, 0);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.animate-reveal {
			animation: none;
			opacity: 1;
			transform: none;
		}
	}
</style>

<!-- Footer -->
