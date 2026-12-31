<script lang="ts">
  import { SkipToContent } from '@create-something/canon/components';
	import { Navigation, Footer, Analytics, ModeIndicator, LayoutSEO } from '@create-something/canon';
	import { UnifiedSearch } from '@create-something/canon/navigation';
	import { onNavigate, goto, invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import '../app.css';
	import { siteNavigation } from '$lib/site-navigation';
	import '$lib/public-surface.css';
	import '$lib/operator-public.css';

	let { children, data } = $props();
	let mobileNavigationOpen = $state(false);

	// Handle logout
	async function handleLogout() {
		await fetch('/api/auth/logout', { method: 'POST' });
		await invalidateAll();
		goto('/');
	}

	// View Transitions API - Hermeneutic Navigation
	// .ltd: Contemplative (500ms)
	onNavigate((navigation) => {
		if (!document.startViewTransition) return;
		if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

		return new Promise((resolve) => {
			document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
		});
	});

	// Handle cross-property entry animations
	onMount(() => {
		const transitionFrom = sessionStorage.getItem('cs-transition-from');
		if (transitionFrom) {
			sessionStorage.removeItem('cs-transition-from');
			sessionStorage.removeItem('cs-transition-to');
			sessionStorage.removeItem('cs-transition-time');
			if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
				document.body.classList.add('transitioning-in');
				setTimeout(() => document.body.classList.remove('transitioning-in'), 500);
			}
		}
	});

	const navLinks = siteNavigation;

	const quickLinks = [
		{ label: 'Playbooks', href: '/playbooks' },
		{ label: 'Readiness', href: '/readiness' },
		{ label: 'Canon', href: '/canon' },
		{ label: 'Principles', href: '/principles' },
		{ label: 'Standards', href: '/standards' },
		{ label: 'Masters', href: '/masters' },
		{ label: 'Patterns', href: '/patterns' }
	];

	// Quick access items for unified search
	const quickAccessItems = [
		{ id: 'nav-playbooks', label: 'Playbooks', description: 'Who decides, what runs, and how to undo it', href: '/playbooks', icon: '▶️', keywords: ['workflow', 'runbook', 'operator', 'handoff'] },
		{ id: 'nav-readiness', label: 'Readiness', description: 'Five-question check before you hand a task to AI', href: '/readiness', icon: '✓', keywords: ['assessment', 'owner', 'proof', 'trust'] },
		{ id: 'nav-canon', label: 'Canon', description: 'The rules and reasoning behind the operating library', href: '/canon', icon: '📜', keywords: ['philosophy', 'foundation', 'truth'] },
		{ id: 'nav-masters', label: 'Masters', description: 'The designers, architects, and thinkers behind our rules', href: '/masters', icon: '🎓', keywords: ['teachers', 'wisdom', 'dieter'] },
		{ id: 'nav-principles', label: 'Principles', description: 'Reusable rules for what stays and what gets cut', href: '/principles', icon: '⚖️', keywords: ['rules', 'guidelines', 'values'] },
		{ id: 'nav-patterns', label: 'Patterns', description: 'Constraints, repairs, and ways to keep tools quiet', href: '/patterns', icon: '🔷', keywords: ['components', 'templates', 'recipes'] },
		{ id: 'nav-standards', label: 'Standards', description: 'Pre-ship checks a page or workflow has to pass', href: '/standards', icon: '📏', keywords: ['specs', 'requirements'] },
		{ id: 'nav-space', label: 'Go to .space', description: 'Open workshop for testing live experiments', href: 'https://createsomething.space', icon: '🧪', keywords: ['explore', 'try', 'interactive'] },
		{ id: 'nav-io', label: 'Go to .io', description: 'Field notes, benchmarks, and claims tested in public', href: 'https://createsomething.io', icon: '📖', keywords: ['papers', 'research', 'learn'] },
		{ id: 'nav-agency', label: 'Go to .agency', description: 'Custom AI workflows and technical support for real teams', href: 'https://createsomething.agency', icon: '🔨', keywords: ['services', 'hire', 'work'] },
	];

	// Canon documentation pages have their own layout with DocSidebar.
	// The footer does not earn its existence there: the sidebar already
	// provides navigation, and documentation is a dwelling for study,
	// not marketing. Weniger, aber besser.
	const isPublicLibraryRoute = $derived(
		!/^\/(?:login|account|auth|api|experiments|presentations)(?:\/|$)/.test(data?.pathname || '/')
	);
	const isCanonRoute = $derived((data?.pathname || '/').startsWith('/canon'));
</script>

<LayoutSEO property="ltd" />

<Analytics property="ltd" userId={data.user?.id} userOptedOut={data.user?.analytics_opt_out ?? false} />

<!-- Unified Search - Cmd/Ctrl+K to open -->
<div class:ltd-header-search={isPublicLibraryRoute && !isCanonRoute} data-theme={isPublicLibraryRoute && !isCanonRoute ? 'dark' : undefined}>
<UnifiedSearch
	currentProperty="ltd"
	localItems={quickAccessItems}
	showMobileButton={!mobileNavigationOpen}
	deferMobileButtonUntilCampaignExit={isPublicLibraryRoute && !isCanonRoute ? false : data?.pathname === '/'}
/>

</div>

<div class="min-h-screen flex flex-col ltd-clear-shell property-performance" class:ltd-public-library={isPublicLibraryRoute} class:ltd-operator-public={isPublicLibraryRoute} data-theme={isPublicLibraryRoute ? 'dark' : undefined}>
	<SkipToContent />
	{#if !isCanonRoute}
		<Navigation
			logo="CREATE SOMETHING"
			logoSuffix=".ltd"
			logoAsset={{
				src: '/brand/create-something-horizontal-white.svg',
				mobileSrc: '/brand/create-something-mark-white.svg',
				label: 'CREATE SOMETHING .ltd'
			}}
			links={navLinks}
			currentPath={data?.pathname || '/'}
			user={data.user}
			onLogout={handleLogout}
			showLogin={true}
			loginHref="/login"
			accountHref="/account"
			visualStyle="performance"
			onMobileMenuChange={(open) => (mobileNavigationOpen = open)}
		/>
	{/if}

	<main id="main-content" class="flex-1" tabindex="-1">
		{@render children()}
	</main>

	{#if !isCanonRoute}
		<Footer
			mode="ltd"
			showNewsletter={false}
			aboutText="The operating library for CREATE SOMETHING. Playbooks, standards, and design rules for AI work that stays inspectable in production."
			quickLinks={quickLinks}
			showSocial={true}
			isAuthenticated={!!data.user}
			visualStyle="performance"
			brandAsset={{
				src: '/brand/create-something-horizontal-white.svg',
				label: 'CREATE SOMETHING .ltd'
			}}
		/>

		<ModeIndicator current="ltd" />
	{/if}
</div>
