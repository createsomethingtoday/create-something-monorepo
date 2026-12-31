<script lang="ts">
</script>

<svelte:head>
	<title>Contact | CREATE SOMETHING .io</title>
	<meta name="description" content="Found a flaw in an experiment, want to compare build logs, or looking to collaborate on AI-native research? Email support@createsomething.io." />
	<meta name="keywords" content="contact, AI-native development, Claude Code, experiment collaboration, development research, technical inquiry" />
	<!-- Open Graph -->
	<meta property="og:title" content="Contact | CREATE SOMETHING .io" />
	<meta property="og:description" content="Questions about our tracked experiments, methodology, or research notes? Write to a human at support@createsomething.io." />
	<meta property="og:url" content="https://createsomething.io/contact" />
	<!-- Twitter -->
	<meta name="twitter:title" content="Contact CREATE SOMETHING .io" />
	<meta name="twitter:description" content="Questions, corrections, or research collaboration for CREATE SOMETHING .io." />
	<link rel="canonical" href="https://createsomething.io/contact" />
</svelte:head>


	<!-- Hero Section -->
	<section class="hero-section">
		<div class="max-w-4xl mx-auto">
			<div class="space-y-6 animate-reveal">
				<h1>
					Compare notes with us.
				</h1>

				<p class="hero-subtitle">
					Spotted a flaw in an experiment, want to check a metric, or testing a similar AI workflow? Send a note. A real person reads the inbox.
				</p>
			</div>
		</div>
	</section>

	<!-- Contact Options -->
	<section class="contact-section">
		<div class="max-w-4xl mx-auto">
			<div class="grid grid-cols-1 md:grid-cols-2 gap-8">
				<!-- Email -->
				<div
					class="contact-card animate-reveal"
					style="--delay: 1"
				>
					<div class="icon-container">
						<svg
							class="icon"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
							/>
						</svg>
					</div>
					<h3 class="card-title">Email</h3>
					<p class="card-description">
						Best for methodology questions, corrections, replication notes, or research collaborations. Do not send credentials or private customer data.
					</p>
					<a
						href="mailto:support@createsomething.io"
						class="contact-link"
					>
						support@createsomething.io
						<svg
							class="w-4 h-4"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M14 5l7 7m0 0l-7 7m7-7H3"
							/>
						</svg>
					</a>
				</div>

				<!-- Social -->
				<div
					class="contact-card animate-reveal"
					style="--delay: 2"
				>
					<div class="icon-container">
						<svg
							class="icon"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M17 8h2a2 2 0 012 2v6a2 2 0 01-2 2h-2v4l-4-4H9a1.994 1.994 0 01-1.414-.586m0 0L11 14h4a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2v4l.586-.586z"
							/>
						</svg>
					</div>
					<h3 class="card-title">Follow the research</h3>
					<p class="card-description">
						New tracked builds, published papers, and postmortems when an experiment goes sideways.
					</p>
					<div class="flex gap-4">
						<a
							href="https://www.linkedin.com/in/micahryanjohnson/"
							target="_blank"
							rel="noopener noreferrer"
							class="social-link"
						>
							LinkedIn
						</a>
						<a
							href="https://github.com/createsomethingtoday"
							target="_blank"
							rel="noopener noreferrer"
							class="social-link"
						>
							GitHub
						</a>
					</div>
				</div>
			</div>
		</div>
	</section>

<style>
	.hero-section {
		position: relative;
		padding: 6rem var(--space-performance-md) var(--space-performance-xl);
	}

	.hero-subtitle {
		font-size: var(--text-performance-body-lg);
		color: var(--color-performance-fg-secondary);
		line-height: var(--leading-performance-relaxed);
	}

	.contact-section {
		padding: var(--space-performance-xl) var(--space-performance-md);
	}

	.contact-card {
		padding: var(--space-performance-lg);
		border-radius: var(--radius-performance-scale-md);
		transition: border-color var(--duration-performance-standard) var(--ease-performance-standard);
	}

	.contact-card:hover {
		border-color: var(--color-performance-border-emphasis);
	}

	.icon-container {
		margin-bottom: var(--space-performance-sm);
	}

	.icon {
		width: 2rem;
		height: 2rem;
		color: var(--color-performance-fg-secondary);
	}

	.card-title {
		font-size: var(--text-performance-h3);
		font-weight: var(--font-performance-semibold);
		color: var(--color-performance-fg-primary);
		margin-bottom: var(--space-performance-xs);
	}

	.card-description {
		color: var(--color-performance-fg-tertiary);
		margin-bottom: var(--space-performance-sm);
	}

	.contact-link {
		color: var(--color-performance-fg-secondary);
		transition: color var(--duration-performance-standard) var(--ease-performance-standard);
		display: inline-flex;
		align-items: center;
		gap: var(--space-performance-xs);
	}

	.contact-link:hover {
		color: var(--color-performance-fg-primary);
	}

	.social-link {
		color: var(--color-performance-fg-secondary);
		transition: color var(--duration-performance-standard) var(--ease-performance-standard);
	}

	.social-link:hover {
		color: var(--color-performance-fg-primary);
	}

	.animate-reveal {
		opacity: 0;
		transform: translateY(20px);
		animation: reveal 0.5s cubic-bezier(0.4, 0, 0.2, 1) forwards;
		animation-delay: calc(var(--delay, 0) * 100ms);
	}

	@keyframes reveal {
		to {
			opacity: 1;
			transform: translateY(0);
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


