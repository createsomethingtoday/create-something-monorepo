<script lang="ts">
  import { SkipToContent } from '@create-something/canon/components';
  import '../app.css';
  import '$lib/styles/research.css';
  import '$lib/styles/operator.css';
  import '$lib/styles/io-journal.css';
  import { onMount } from 'svelte';
  import { afterNavigate, onNavigate, goto, invalidateAll } from '$app/navigation';
  import { Navigation, Footer, Analytics, ModeIndicator, LayoutSEO } from '@create-something/canon';
  import { UnifiedSearch } from '@create-something/canon/navigation';
  import { getIoFooterHandoff } from '$lib/config/footerHandoff';
  import { isIoResearchSurface } from '$lib/config/researchSurface';
  import { isWebflowDocument } from '$lib/config/webflowDocuments';
  import { page } from '$app/stores';
  import { newsletterMetadata } from '$lib/newsletter/measurement';

  // View Transitions API - Hermeneutic Navigation
  // "Navigation should feel like dwelling, not jumping"
  onNavigate((navigation) => {
    // Progressive enhancement: skip if API not available
    if (!document.startViewTransition) return;

    // Respect reduced motion preference
    if (typeof window !== 'undefined') {
      const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReducedMotion) return;
    }

    // Set mode-specific duration (300ms for .io - analytical)
    document.documentElement.style.setProperty('--duration-performance-view-transition', '300ms');

    return new Promise((resolve) => {
      document.startViewTransition(async () => {
        resolve();
        await navigation.complete;
      });
    });
  });

  // Let the edge select Webflow-owned documents instead of the retained SPA router.
  // Capture runs before SvelteKit's document click handler; browser defaults and hashes remain intact.
  onMount(() => {
    const markDocumentNavigation = (event: MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin === window.location.origin && isWebflowDocument(destination.pathname) &&
          !(destination.pathname === window.location.pathname && destination.hash)) {
        anchor.setAttribute('data-sveltekit-reload', '');
      }
    };
    document.addEventListener('click', markDocumentNavigation, true);
    return () => document.removeEventListener('click', markDocumentNavigation, true);
  });

  // Handle cross-property entry animations
  onMount(() => {
    // Check if arriving from another CREATE Something property
    const transitionFrom = sessionStorage.getItem('cs-transition-from');
    if (transitionFrom) {
      sessionStorage.removeItem('cs-transition-from');
      sessionStorage.removeItem('cs-transition-to');
      sessionStorage.removeItem('cs-transition-time');

      // Play entry animation
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        document.body.classList.add('transitioning-in');
        setTimeout(() => {
          document.body.classList.remove('transitioning-in');
        }, 500);
      }
    }
  });

  let { children, data } = $props();
  let mobileNavigationOpen = $state(false);
  const isResearchSurface = $derived(isIoResearchSurface($page.url.pathname, $page.route.id));
  const footerHandoff = $derived(getIoFooterHandoff($page.url.pathname));

  // Handle logout
  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    await invalidateAll();
    goto('/');
  }

  const navLinks = [
    { label: 'Experiments', href: '/experiments' },
    { label: 'Papers', href: '/papers' },
    { label: 'Methodology', href: '/methodology' },
    { label: 'About', href: '/about' }
  ];

  // Quick access items for unified search
  const quickAccessItems = [
    {
      id: 'nav-papers',
      label: 'Papers',
      description: 'Papers with methods, evidence, and limits',
      href: '/papers',
      icon: '📖',
      keywords: ['read', 'research', 'learn']
    },
    {
      id: 'nav-experiments',
      label: 'Experiments',
      description: 'Tracked builds with logged hours, costs, and bugs',
      href: '/experiments',
      icon: '🧪',
      keywords: ['try', 'data', 'results']
    },
    {
      id: 'nav-methodology',
      label: 'Methodology',
      description: 'How we log work so claims can be checked',
      href: '/methodology',
      icon: '📐',
      keywords: ['process', 'approach']
    },
    {
      id: 'nav-categories',
      label: 'Categories',
      description: 'Papers and experiments sorted by subject',
      href: '/categories',
      icon: '🏷️',
      keywords: ['topics', 'browse']
    },
    {
      id: 'nav-newsletters',
      label: 'Newsletter archive',
      description: 'Field notes archive and email signup',
      href: '/newsletters',
      icon: '✉️',
      keywords: ['newsletter', 'field notes', 'archive', 'subscribe']
    },
    {
      id: 'nav-space',
      label: 'Go to .space',
      description: 'Open workshop for testing live builds',
      href: 'https://createsomething.space',
      icon: '🧪',
      keywords: ['explore', 'try', 'interactive']
    },
    {
      id: 'nav-agency',
      label: 'Go to .agency',
      description: 'Custom AI workflows built with human sign-off',
      href: 'https://createsomething.agency',
      icon: '🔨',
      keywords: ['services', 'hire', 'work']
    },
    {
      id: 'nav-ltd',
      label: 'Go to .ltd',
      description: 'Operating principles, standards, and patterns',
      href: 'https://createsomething.ltd',
      icon: '📜',
      keywords: ['canon', 'principles', 'foundation']
    }
  ];

  // Handle hash scrolling
  function scrollToHash(hash: string) {
    if (!hash) return;

    // Try multiple times with increasing delays to ensure component is rendered
    const attemptScroll = (attempts = 0, maxAttempts = 5) => {
      const element = document.querySelector(hash);
      if (element) {
        // Account for fixed navigation height (approximately 72px)
        const navHeight = document.querySelector('nav')?.getBoundingClientRect().height ?? 72;
        const elementPosition = element.getBoundingClientRect().top + window.pageYOffset;
        const offsetPosition = elementPosition - navHeight;

        window.scrollTo({
          top: offsetPosition,
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
        });
      } else if (attempts < maxAttempts) {
        setTimeout(() => attemptScroll(attempts + 1, maxAttempts), 100 * (attempts + 1));
      }
    };

    attemptScroll();
  }

  // Scroll to hash on mount (for direct links)
  onMount(() => {
    if (window.location.hash) {
      setTimeout(() => scrollToHash(window.location.hash), 100);
    }
  });

  // Scroll to hash after navigation
  afterNavigate(({ to }) => {
    if (to?.url.hash) {
      setTimeout(() => scrollToHash(to.url.hash), 100);
    }
  });
</script>

<LayoutSEO property="io" />

<Analytics
  property="io"
  globalMetadata={newsletterMetadata($page.url)}
  userId={data.user?.id}
  userOptedOut={data.user?.analytics_opt_out ?? false}
/>

{#if $page.url.pathname === '/newsletters/signup-form'}
  <main class="io-journal newsletter-form-document" id="main-content">{@render children()}</main>
{:else if $page.url.pathname.startsWith('/admin')}
  <div class="io-journal io-journal-admin">{@render children()}</div>
{:else}
  <div
    class="layout-root property-performance io-journal"
    class:io-research-shell={isResearchSurface}
    data-theme="light"
  >
    <!-- Unified Search - Cmd/Ctrl+K to open -->
    <UnifiedSearch
      currentProperty="io"
      localItems={quickAccessItems}
      showMobileButton={!$page.url.pathname.startsWith('/papers') &&
        !$page.url.pathname.startsWith('/experiments') &&
        !mobileNavigationOpen}
      deferMobileButtonUntilCampaignExit={false}
    />

    <SkipToContent />
    <Navigation
      logo="CREATE SOMETHING"
      logoSuffix=".io"
      logoAsset={{
        src: '/brand/create-something-horizontal-black.svg',
        mobileSrc: '/brand/create-something-mark-black.svg',
        label: 'CREATE SOMETHING .io'
      }}
      links={navLinks}
      currentPath={$page.url.pathname}
      fixed={true}
      ctaLabel="Contact"
      ctaHref="/contact"
      user={data.user}
      onLogout={handleLogout}
      showLogin={true}
      loginHref="/login"
      accountHref="/account"
      visualStyle="editorial"
      onMobileMenuChange={(open) => (mobileNavigationOpen = open)}
    />

    <!-- Add top padding to account for fixed navigation -->
    <main id="main-content" class="main-content" tabindex="-1">
      {@render children()}
    </main>

    <div data-footer-handoff={footerHandoff.kind}>
      <Footer
        mode="io"
        showNewsletter={footerHandoff.showNewsletter}
        turnstileSiteKey={data.turnstileSiteKey}
        newsletterTitle="Get the field notes by email"
        newsletterDescription="New papers, tracked experiments, and the catches worth knowing before you ship."
        aboutText="CREATE SOMETHING .io is our public lab notebook. Tracked builds, code-analysis tools, and measured results from running AI against live Cloudflare infrastructure."
        quickLinks={[
          { label: 'Experiments', href: '/experiments' },
          { label: 'Methodology', href: '/methodology' },
          { label: 'Categories', href: '/categories' },
          { label: 'About', href: '/about' },
          { label: 'Newsletters', href: '/newsletters' },
          { label: 'Contact', href: '/contact' }
        ]}
        footerCta={footerHandoff.showCommercialCta
          ? {
              title: 'Want to test one of these patterns on your own stack?',
              label: 'Bring the workflow to .agency',
              href: 'https://createsomething.agency/practice?source=io&intent=research-to-practice',
              description: 'Take the paper, the open question, and your constraints into a scoped working session.'
            }
          : undefined}
        showSocial={true}
        isAuthenticated={!!data.user}
        visualStyle="editorial"
        brandAsset={{
          src: '/brand/create-something-footer-white.svg',
          label: 'CREATE SOMETHING .io'
        }}
      />
    </div>

    <!-- Mode of Being Indicator - Hermeneutic Circle Position -->
    <ModeIndicator current="io" />
  </div>
{/if}

<style>
  .layout-root {
    min-height: 100vh;
    background: var(--color-performance-paper, #f3f3f0);
  }

  .main-content {
    /* Reserve the fixed navigation; each route owns its internal section spacing. */
    padding-top: var(--height-performance-header);
  }
</style>
