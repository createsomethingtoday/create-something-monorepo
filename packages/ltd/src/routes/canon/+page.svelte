<script lang="ts">
	import { PerformanceCampaignOpening, SEO } from '@create-something/canon';
</script>

<SEO
	title="Canon"
	description="Colors, typography, components, and interaction patterns used across CREATE SOMETHING. Built to be copied into real code, not admired from a distance."
	propertyName="ltd"
	breadcrumbs={[
		{ name: 'Home', url: 'https://createsomething.ltd' },
		{ name: 'Canon', url: 'https://createsomething.ltd/canon' }
	]}
/>

<!-- Decorative workshop scene; all essential content remains HTML. -->
<div class="docs-opening">
 <PerformanceCampaignOpening
  eyebrow="Design system"
  title="Canon"
  lede="The parts we actually use, minus the 40-page mood board. Colors, type, components, and the reasons each one stayed."
  background={{
   src: '/canon-next/approved-v1/welcome-bench.webp',
   mobileSrc: '/canon-next/approved-v1/review-nook.webp',
   aspectRatio: 1672 / 941,
   mobileAspectRatio: 1122 / 1402
  }}
 />
</div>

<!-- Philosophy Quote -->
<section class="philosophy-quote">
	<blockquote>
		<p>"Weniger, aber besser"</p>
		<cite>— Dieter Rams (Less, but better)</cite>
	</blockquote>
</section>

<!-- Quick Access Grid -->
<section class="quick-access">
	<h2 class="section-title">Inside Canon</h2>

	<div class="card-grid">
		<!-- Foundations -->
		<a href="/canon/foundations/colors" class="feature-card">
			<div class="card-icon">
				<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<circle cx="12" cy="12" r="10" />
					<circle cx="12" cy="12" r="4" />
				</svg>
			</div>
			<h3>Foundations</h3>
			<p>Start here. Colors, type, spacing, and motion tokens you can copy straight into a stylesheet.</p>
		</a>

		<!-- Components -->
		<a href="/canon/components" class="feature-card">
			<div class="card-icon">
				<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<rect x="3" y="3" width="7" height="7" rx="1" />
					<rect x="14" y="3" width="7" height="7" rx="1" />
					<rect x="3" y="14" width="7" height="7" rx="1" />
					<rect x="14" y="14" width="7" height="7" rx="1" />
				</svg>
			</div>
			<h3>Components</h3>
			<p>Buttons, cards, navigation, and forms with working code. Built for daily mileage, not a design-award reel.</p>
		</a>

		<!-- Patterns -->
		<a href="/canon/patterns" class="feature-card">
			<div class="card-icon">
				<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<path d="M12 2L2 7l10 5 10-5-10-5z" />
					<path d="M2 17l10 5 10-5" />
					<path d="M2 12l10 5 10-5" />
				</svg>
			</div>
			<h3>Patterns</h3>
			<p>How forms, loading states, and navigation behave when a network stalls or someone submits twice.</p>
		</a>

		<!-- Philosophy -->
		<a href="/canon/foundations/philosophy" class="feature-card">
			<div class="card-icon">
				<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<circle cx="12" cy="12" r="10" />
					<path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
					<path d="M2 12h20" />
				</svg>
			</div>
			<h3>Philosophy</h3>
			<p>What stayed, what got cut, and the short list of principles that settled the argument.</p>
		</a>
	</div>
</section>

<!-- Principles Section -->
<section class="principles">
	<h2 class="section-title">How we decide what stays</h2>
	<p class="section-description">
		Design systems love collecting spare parts nobody uses. Before anything enters Canon, it has to survive three questions.
	</p>

	<div class="triad-grid">
		<div class="triad-item">
			<span class="triad-label">First</span>
			<h3>Does it already exist?</h3>
			<p class="triad-question">If we've built its cousin somewhere else, we merge them into one part.</p>
			<p class="triad-action">→ Unify</p>
		</div>

		<div class="triad-item">
			<span class="triad-label">Second</span>
			<h3>Does it earn its place?</h3>
			<p class="triad-question">Every piece needs a real job. Ornament that only flatters the designer goes back in the scrap bin.</p>
			<p class="triad-action">→ Remove</p>
		</div>

		<div class="triad-item">
			<span class="triad-label">Third</span>
			<h3>Does it fit the whole?</h3>
			<p class="triad-question">A clever component that fights its neighbors is still a bad component. If it doesn't fit, we rework it.</p>
			<p class="triad-action">→ Reconnect</p>
		</div>
	</div>
</section>

<!-- Token Preview -->
<section class="token-preview">
	<h2 class="section-title">A scale you don't have to eyeball</h2>
	<p class="section-description">
		Yes, we picked the golden ratio (1.618) for our spacing scale. Earnest on paper, calm on screen, and it stops anyone from inventing 19px margins mid-sprint.
	</p>

	<div class="token-examples">
		<div class="token-group">
			<h4>Spacing scale</h4>
			<div class="spacing-demo">
				<div class="space-box space-xs"><span>xs</span></div>
				<div class="space-box space-sm"><span>sm</span></div>
				<div class="space-box space-md"><span>md</span></div>
				<div class="space-box space-lg"><span>lg</span></div>
				<div class="space-box space-xl"><span>xl</span></div>
			</div>
		</div>

		<div class="token-group">
			<h4>Color hierarchy</h4>
			<div class="color-demo">
				<div class="color-swatch bg-pure"></div>
				<div class="color-swatch bg-elevated"></div>
				<div class="color-swatch bg-surface"></div>
				<div class="color-swatch bg-subtle"></div>
			</div>
		</div>
	</div>
</section>

<style>
	.docs-opening {
  margin-bottom: var(--space-performance-lg);
  border: 1px solid var(--color-performance-line);
 }

 /* The portrait has no quiet copy wall above its face. Preserve the entire
    authored task below the HTML within the same background opening. */
 @media (max-width: 47.99rem) {
  .docs-opening :global(.canon-scene-lead__art) { grid-area: 2 / 1; z-index: 0; }
  .docs-opening :global(.canon-scene-lead__art::after) { background: none; }
  .docs-opening :global(.canon-scene-lead__copy) { min-height: 0; }
  .docs-opening :global(.canon-scene-lead__reserved) { display: none; }
 }

	/* Philosophy Quote */
	.philosophy-quote {
		padding: var(--space-performance-md) 0;
		margin-bottom: var(--space-performance-lg);
		border-block: 1px solid var(--color-performance-line);
	}

	.philosophy-quote blockquote {
		text-align: center;
		margin: 0;
	}

	.philosophy-quote p {
		font-size: var(--text-performance-h2);
		font-style: italic;
		color: var(--color-performance-fg-primary);
		margin-bottom: var(--space-performance-sm);
	}

	.philosophy-quote cite {
		font-size: var(--text-performance-body-sm);
		color: var(--color-performance-fg-muted);
		font-style: normal;
	}

	/* Sections */
	.section-title {
		font-size: var(--text-performance-h2);
		font-weight: var(--font-performance-semibold);
		color: var(--color-performance-fg-primary);
		margin-bottom: var(--space-performance-sm);
	}

	.section-description {
		font-size: var(--text-performance-body);
		color: var(--color-performance-fg-secondary);
		margin-bottom: var(--space-performance-lg);
	}

	/* Quick Access Grid */
	.quick-access {
		margin-bottom: var(--space-performance-xl);
	}

	.card-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
		gap: var(--space-performance-md);
	}

	.feature-card {
		display: block;
		padding: clamp(1.25rem, 3vw, var(--space-performance-lg));
		background: var(--color-performance-bg-surface);
		border-radius: var(--radius-performance-scale-lg);
		text-decoration: none;
		border: 1px solid var(--color-performance-line);
		transition: border-color var(--duration-performance-micro) var(--ease-performance-standard);
		position: relative;
	}

	.feature-card:focus-visible {
  outline: 2px solid var(--color-performance-fg-primary);
  outline-offset: 4px;
 }

	.feature-card:hover {
		border-color: var(--color-performance-border-emphasis);
	}

	.card-icon {
		width: 48px;
		height: 48px;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--color-performance-bg-subtle);
		border-radius: var(--radius-performance-scale-md);
		color: var(--color-performance-fg-secondary);
		margin-bottom: var(--space-performance-md);
	}

	.feature-card h3 {
		font-size: var(--text-performance-h3);
		font-weight: var(--font-performance-semibold);
		color: var(--color-performance-fg-primary);
		margin-bottom: var(--space-performance-xs);
	}

	.feature-card p {
		font-size: var(--text-performance-body-sm);
		color: var(--color-performance-fg-secondary);
		line-height: var(--leading-performance-relaxed);
		margin: 0;
	}

	/* Principles */
	.principles {
		margin-bottom: var(--space-performance-xl);
		padding: clamp(1.25rem, 4vw, var(--space-performance-xl));
		background: var(--color-performance-bg-surface);
		border-radius: var(--radius-performance-scale-lg);
	}

	.triad-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
		gap: var(--space-performance-md);
	}

	.triad-item {
		padding: var(--space-performance-md);
		border-left: 2px solid var(--color-performance-border-emphasis);
	}

	.triad-label {
		font-size: var(--text-performance-caption);
		text-transform: uppercase;
		letter-spacing: var(--tracking-performance-wider);
		color: var(--color-performance-fg-muted);
	}

	.triad-item h3 {
		font-size: var(--text-performance-h3);
		font-weight: var(--font-performance-semibold);
		color: var(--color-performance-fg-primary);
		margin: var(--space-performance-xs) 0;
	}

	.triad-question {
		font-size: var(--text-performance-body-sm);
		color: var(--color-performance-fg-secondary);
		font-style: italic;
		margin-bottom: var(--space-performance-xs);
	}

	.triad-action {
		font-size: var(--text-performance-body-sm);
		color: var(--color-performance-fg-muted);
		margin: 0;
	}

	/* Token Preview */
	.token-preview {
		margin-bottom: var(--space-performance-xl);
	}

	.token-examples {
		display: grid;
		gap: var(--space-performance-lg);
	}

	.token-group h4 {
		font-size: var(--text-performance-body-sm);
		font-weight: var(--font-performance-semibold);
		color: var(--color-performance-fg-secondary);
		margin-bottom: var(--space-performance-sm);
		text-transform: uppercase;
		letter-spacing: var(--tracking-performance-wide);
	}

	/* Spacing Demo */
	.spacing-demo {
		display: flex;
		align-items: flex-end;
		gap: var(--space-performance-xs);
	}

	.space-box {
		background: var(--color-performance-bg-surface);
		border-radius: var(--radius-performance-scale-sm);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.space-box span {
		font-size: var(--text-performance-caption);
		color: var(--color-performance-fg-muted);
		font-family: var(--font-performance-mono);
	}

	.space-xs { width: var(--space-performance-xs); height: var(--space-performance-xs); }
	.space-sm { width: var(--space-performance-sm); height: var(--space-performance-sm); }
	.space-md { width: var(--space-performance-md); height: var(--space-performance-md); }
	.space-lg { width: var(--space-performance-lg); height: var(--space-performance-lg); }
	.space-xl { width: var(--space-performance-xl); height: var(--space-performance-xl); }

	/* Color Demo */
	.color-demo {
		display: flex;
		gap: 2px;
		border-radius: var(--radius-performance-scale-md);
		overflow: hidden;
	}

	.color-swatch {
		flex: 1;
		height: 48px;
	}

	.bg-pure { background: var(--color-performance-bg-pure); }
	.bg-elevated { background: var(--color-performance-bg-elevated); }
	.bg-surface { background: var(--color-performance-bg-surface); }
	.bg-subtle { background: var(--color-performance-bg-subtle); }
</style>
