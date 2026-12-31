<script lang="ts">
  import { SkipToContent } from '@create-something/canon/components';
  import '../app.css';
  import { Navigation, Footer, Analytics, ModeIndicator, LayoutSEO } from '@create-something/canon';
  import { projects } from '$lib/workshop/catalog';
  import { UnifiedSearch } from '@create-something/canon/navigation';
  import { page } from '$app/stores';
  import { onMount } from 'svelte';
  import { afterNavigate, onNavigate } from '$app/navigation';

  let { children } = $props();
  let mobileNavigationOpen = $state(false);
  import '$lib/workshop/workshop.css';
  const workshopShell = $derived(
    ['/', '/projects', '/about', '/workbench'].includes($page.url.pathname) ||
      $page.url.pathname.startsWith('/projects/')
  );
  const isWorkWayLocalPreview = $derived($page.url.pathname === '/workway/threshold-dwelling');

  // View Transitions API - Hermeneutic Navigation
  // .space: Experimental (300ms)
  onNavigate((navigation) => {
    if (!document.startViewTransition) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;

    return new Promise((resolve) => {
      document.startViewTransition(async () => {
        resolve();
        await navigation.complete;
      });
    });
  });

  const navLinks = [
    { label: 'Projects', href: '/projects' },
    { label: 'Workbench', href: '/workbench' },
    { label: 'About', href: '/about' }
  ];

  // Quick access items for unified search
  const quickAccessItems = [
    {
      id: 'nav-projects',
      label: 'All projects',
      description: 'Tools, workflows, skills, plugins, and building blocks you can inspect',
      href: '/projects',
      icon: '>',
      keywords: ['catalog', 'skills', 'plugins', 'building blocks']
    },
    {
      id: 'nav-workbench',
      label: 'Workbench',
      description: 'Interactive tools: Playground, Praxis, Motion Lab, Data Studio, and Discover',
      href: '/workbench',
      icon: '>',
      keywords: ['tools', 'practice']
    },
    ...projects.map((project) => ({
      id: `project-${project.slug}`,
      label: project.name,
      description: project.summary,
      href: `/projects/${project.slug}`,
      icon: '>',
      keywords: [project.kind, project.usage]
    })),
    {
      id: 'nav-playground',
      label: 'Code Playground',
      description: 'Time XML tool calls against plain code and watch where your attention goes',
      href: '/playground',
      icon: '>',
      keywords: ['code', 'code mode', 'xml', 'tool calling', 'zuhandenheit']
    },
    {
      id: 'nav-praxis',
      label: 'Praxis',
      description: 'Fix five flawed integrations against a simulated API runner',
      href: '/praxis',
      icon: '>',
      keywords: ['practice', 'learn', 'patterns']
    },
    {
      id: 'nav-motion',
      label: 'Motion Lab',
      description: 'Inspect CSS timing and easing from any public URL',
      href: '/motion',
      icon: '>',
      keywords: ['animation', 'css', 'motion', 'analyze']
    },
    {
      id: 'nav-data',
      label: 'Data Studio',
      description: 'Live NBA dashboards backed by Worker caches and rate limits',
      href: '/data',
      icon: '>',
      keywords: ['data', 'dashboard', 'nba', 'live']
    },
    {
      id: 'nav-discover',
      label: 'Discover concepts',
      description: 'Trace six working ideas across all four CREATE SOMETHING domains',
      href: '/discover',
      icon: '>',
      keywords: ['discover', 'concepts', 'hermeneutic', 'map']
    },
    {
      id: 'nav-ltd',
      label: 'Go to .ltd',
      description: 'Operating library: playbooks, design canon, and decision standards',
      href: 'https://createsomething.ltd',
      icon: '>',
      keywords: ['canon', 'standards', 'playbooks', 'principles']
    },
    {
      id: 'nav-io',
      label: 'Go to .io',
      description: 'Research papers, benchmarks, and field notes with methods and limits',
      href: 'https://createsomething.io',
      icon: '>',
      keywords: ['papers', 'research', 'read']
    },
    {
      id: 'nav-agency',
      label: 'Go to .agency',
      description: 'Custom AI workflows and production builds where humans keep final sign-off',
      href: 'https://createsomething.agency',
      icon: '>',
      keywords: ['services', 'hire', 'build']
    }
  ];

  // Handle hash scrolling
  function scrollToHash(hash: string) {
    if (!hash) return;

    const element = document.querySelector(hash);
    if (element) {
      element.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start'
      });
    }
  }

  // Scroll to hash on mount (for direct links) + cross-property entry
  onMount(() => {
    // Cross-property entry animation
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

<LayoutSEO property="space" />

{#if isWorkWayLocalPreview}
  <main id="main-content" class="workway-local-shell">
    {@render children()}
  </main>
{:else}
  <Analytics property="space" />

  <!-- Unified Search - Cmd/Ctrl+K to open -->
  <div class:space-header-search={workshopShell} data-theme={workshopShell ? 'dark' : undefined}>
  <UnifiedSearch
    currentProperty="space"
    searchApiUrl="/api/workshop"
    placeholder="Search projects, bench tools, or concepts..."
    localItems={quickAccessItems}
    showMobileButton={!mobileNavigationOpen}
    deferMobileButtonUntilCampaignExit={workshopShell ? false : ['/', '/workbench'].includes($page.url.pathname)}
  />

  </div>

  <div
    class="layout property-performance"
    class:workshop-shell={workshopShell}
    data-theme="dark"
  >
    <SkipToContent />
    <Navigation
      logo="CREATE SOMETHING"
      logoSuffix=".space"
      logoAsset={{
        src: '/brand/create-something-horizontal-black.svg',
        mobileSrc: '/brand/create-something-mark-black.svg',
        label: 'CREATE SOMETHING .space'
      }}
      links={navLinks}
      currentPath={$page.url.pathname}
      fixed={true}
      ctaLabel="GitHub"
      ctaHref="https://github.com/createsomethingtoday"
      showLogin={false}
      visualStyle="performance"
      onMobileMenuChange={(open) => (mobileNavigationOpen = open)}
    />

    <main id="main-content" class="content" tabindex="-1">
      {@render children()}
    </main>

    <Footer
      mode="space"
      showNewsletter={false}
      aboutText="The public workshop for CREATE SOMETHING. Open-source tools, integration drills, and reusable parts straight off our own bench."
      quickLinks={[
        { label: 'Projects', href: '/projects' },
        { label: 'Skills', href: '/projects?type=Skill' },
        { label: 'Building blocks', href: '/projects?type=Building+block' },
        { label: 'Workbench', href: '/workbench' }
      ]}
      showSocial={true}
      visualStyle="performance"
      brandAsset={{
        src: '/brand/create-something-footer-white.svg',
        label: 'CREATE SOMETHING .space'
      }}
    />

    {#if !['/', '/projects', '/about'].includes($page.url.pathname) && !$page.url.pathname.startsWith('/projects/')}
      <ModeIndicator current="space" />
    {/if}
  </div>
{/if}

<style>
  .layout {
    min-height: 100vh;
    background: var(--color-performance-paper);
  }

  .content {
    padding-top: var(--height-performance-header);
  }

  .workway-local-shell {
    min-height: 100vh;
  }
</style>
