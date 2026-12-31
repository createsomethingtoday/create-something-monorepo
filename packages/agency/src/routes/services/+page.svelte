<script lang="ts">
  import PerformanceCampaignOpening from '$lib/components/AgencyMeasuredOpening.svelte';
  import { nativeDisclosure } from '$lib/motion/evidenceDisclosure';
  import AgencyWayfindingHero from '$lib/components/AgencyWayfindingHero.svelte';
  import AgencyWayfindingOpening from '$lib/components/AgencyWayfindingOpening.svelte';
  import AgencyRecordedWork from '$lib/components/AgencyRecordedWork.svelte';
  import BuiltWork from '$lib/components/BuiltWork.svelte';
  import MembershipOffer from '$lib/components/MembershipOffer.svelte';
  import ProjectReviewEntry from '$lib/components/ProjectReviewEntry.svelte';
  import { Button, PerformancePageSection, SEO } from '@create-something/canon';
  import AgencyPerformanceReadback from '$lib/components/AgencyPerformanceReadback.svelte';
  import ServicesMapPreview from '$lib/components/ServicesMapPreview.svelte';
  import ServicesProductPath from '$lib/components/ServicesProductPath.svelte';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';
  import { getPublicProduct } from '$lib/data/productFamily';
  import { PUBLIC_PRICING } from '$lib/data/publicPricing';

  const mapProduct = getPublicProduct('map');
  const buildProduct = getPublicProduct('build');
  const controlProduct = getPublicProduct('control');

  const services = [
    { name: 'AI-native technical support membership', description: 'Recurring diagnosis, engineering improvements and learning support within an agreed scope.', type: 'Membership', price: PUBLIC_PRICING.membership.monthlyUsd, priceDescription: `${PUBLIC_PRICING.membership.label}; ${PUBLIC_PRICING.membership.terms}` },
    {
      name: mapProduct.name,
      description: mapProduct.customerJob,
      type: 'Standalone product',
      price: 0,
      priceDescription: `${PUBLIC_PRICING.map.publicStarterLabel}; ${PUBLIC_PRICING.map.workspaceLabel}`
    },
    {
      name: buildProduct.name,
      description: buildProduct.customerJob,
      type: 'Implementation service',
      priceDescription: 'Scoped build'
    },
    {
      name: controlProduct.name,
      description: controlProduct.customerJob,
      type: 'Managed AI Operations',
      price: PUBLIC_PRICING.managedControl.startingMonthlyUsd,
      priceDescription: `${PUBLIC_PRICING.managedControl.label}; after launch; Control includes Map`
    },
    {
      name: 'Enterprise Extension',
      description:
        'Scoped systems for regulated, high-volume, or multi-tool workflows that need clear approvals and reliable recovery.',
      type: 'Project + Managed',
      priceDescription: 'Scoped implementation'
    }
  ];

  const faqItems = [
    {
      question: 'What is your primary service?',
      answer:
        'We provide AI-native technical support: diagnosis, engineering improvements and help using what we deliver. We work between check-ins, show what changed and agree on the next step. Focused is $900/month for one workstream and one milestone, with two check-ins and two remote work sessions available when useful. Team is $2,500/month for up to two workstreams and two milestones, with two check-ins and four remote sessions available. Remote sessions are an option for onboarding, pairing or troubleshooting. Larger Builds, managed Control and project costs are separate.'
    },
    {
      question: 'Are agents part of the workforce?',
      answer:
        'Agents help with defined tasks, but Control is not a replacement employee. You pay to manage the agreed live system, with no per-agent fees.'
    },
    {
      question: 'How are AI usage and new workflows billed?',
      answer:
        'AI usage stays in your account when practical or is separately metered and reported. At 75% of forecasted monthly coverage, we schedule a capacity review rather than an automatic charge. New workflows and integrations are separately scoped through CREATE SOMETHING Build.'
    },
    {
      question: 'Do we need to understand MCP first?',
      answer:
        'No. Bring the task and the tools already open on your screen. We explain the technical choices in plain English before we build.'
    },
    {
      question: 'Do clients own the implementation?',
      answer:
        'You retain your materials and approval authority. After full payment, you own commissioned code, workflows and documentation, except reusable provider tools licensed for continued use.'
    }
  ];
</script>

<SEO
  title="AI-native Technical Support | Scoped Fixes and Handoff"
  description="Recurring technical support for brittle tools and drifting AI workflows. We isolate the failure, ship the agreed fix, and walk your team through it."
  keywords="AI workflow systems, workflow mapping, AI interaction design, governed AI workflow, workflow pilot, production automation, agent reliability"
  ogImage="/og-image.png"
  propertyName="agency"
  {services}
  {faqItems}
/>

<div class="services-performance property-performance">
  <div class="services-opening">
  <AgencyWayfindingOpening>
  <PerformanceCampaignOpening
    eyebrow="AI-native technical support"
    expression="editorial"
    title="Bring a workflow, software problem or existing product."
    lede="Expired logins, brittle syncs, and agents inventing their own shortcuts eat whole workweeks. We'll trace the fault, build the agreed fix, and show your team how to run it."
    density="compact"
    artifactMobilePlacement="flow"
    proof={[
      { label: 'Owner', value: 'Named' },
      { label: 'Protected action', value: 'Held' },
      { label: 'Evidence', value: 'Attached' }
    ]}
  >
    {#snippet actions()}
      <Button href={agencyCoreMessaging.membershipInquiryHref}>
        {agencyCoreMessaging.membershipInquiryLabel}
      </Button>
      <Button href={agencyCoreMessaging.servicesMappingSessionHref} variant="secondary">
        {agencyCoreMessaging.bookMappingSessionLabel}
      </Button>
    {/snippet}

  </PerformanceCampaignOpening>
  </AgencyWayfindingOpening>
  </div>

  <AgencyRecordedWork id="service-recorded-work" title="Shipped work, not staged mockups." />

  <PerformancePageSection
    id="support-scope"
    eyebrow="Membership and scope"
    title="Agree on the work before anyone touches the tools."
    variant="white"
    layout="split"
    density="compact"
    ariaLabel="Technical support pricing, scope and ownership"
  >
    <p>
      We do the engineering between check-ins, show what changed, and agree on the next step.
      Compare the plans and full membership terms below.
    </p>
    <p>
      Delivered code follows your agreement; reusable provider tools are licensed for continued use.
      Your team keeps approval authority.
    </p>
    {#snippet aside()}
      <p>
        Managed Control starts at $900/month for agreed live operations under a separate agreement.
        Larger Builds and project costs are separate.
      </p>
    {/snippet}
  </PerformancePageSection>

  <details class="service-work-library" use:nativeDisclosure>
    <summary>Inspect more builds and delivery stages <span aria-hidden="true">+</span></summary>
    <div data-disclosure-body><BuiltWork /></div>
  </details>

  <MembershipOffer />

  <ProjectReviewEntry />

  <details class="service-path-library" use:nativeDisclosure><summary>Compare Map, Build, and Control <span aria-hidden="true">+</span></summary><div data-disclosure-body><AgencyWayfindingHero route="services" /><ServicesProductPath /></div></details>
  <PerformancePageSection
    id="remote-support"
    eyebrow="Remote support"
    title="Fix it right where it broke."
    description="Some bugs only show up on your machine. When a login, local agent, or integration stalls your day, we'll troubleshoot it together on your Mac."
    variant="white"
    layout="split"
    density="compact"
    ariaLabel="Remote support for client workflows"
  >
    <p>
      Remote support is available when needed within an agreed client engagement.
      Ask your CREATE SOMETHING contact to arrange a session. We confirm the task with you before connecting.
    </p>
    <p>
      Our current setup kit supports Apple Silicon Macs.
      Support scope and response times follow your agreement.
      We do not enable unattended access as part of this setup.
    </p>
    {#snippet aside()}
      <ol class="support-steps">
        <li>
          <h3>Set up once</h3>
          <p>We send a Mac setup kit. You install RustDesk and grant the screen-sharing permissions yourself.</p>
        </li>
        <li>
          <h3>Approve the session</h3>
          <p>Share a one-time password when we agree to connect. You approve account sign-ins and any new permissions.</p>
        </li>
        <li>
          <h3>Verify and close</h3>
          <p>We test the fix together and record what changed. Quit RustDesk when the session ends.</p>
        </li>
      </ol>
    {/snippet}
  </PerformancePageSection>

  <AgencyPerformanceReadback embedded={true} wayfinding />

  <ServicesMapPreview />
</div>

<style>
  .service-work-library, .service-path-library { border-block: 1px solid var(--color-performance-shell-border-default); }
  .service-work-library > summary, .service-path-library > summary { display: flex; align-items: center; justify-content: space-between; gap: var(--space-performance-md); min-height: 64px; padding: var(--space-performance-md) 6vw; cursor: pointer; font: var(--text-performance-body-sm)/1.5 var(--font-performance-interface); }
  .service-work-library > summary > span, .service-path-library > summary > span { display: inline-block; transition: transform var(--duration-performance-micro) var(--ease-performance-standard); }
  .service-work-library[open]:not(:global(.is-closing)) > summary > span, .service-path-library[open]:not(:global(.is-closing)) > summary > span { transform: rotate(45deg); }
  @media (prefers-reduced-motion: reduce) { .service-work-library > summary > span, .service-path-library > summary > span { transition: none; } }
  .service-work-library > summary:focus-visible, .service-path-library > summary:focus-visible { outline: 2px solid currentColor; outline-offset: -4px; }

  .services-opening :global(.performance-campaign-opening[data-density='compact']) { min-height: 0; }
  .services-opening :global(.performance-campaign-opening[data-expression='editorial'][data-density='compact'] .performance-campaign-opening__content) { padding-bottom: var(--space-performance-xl); }

  @media (min-width: 64rem) {
    .services-opening :global(.performance-campaign-opening[data-expression='editorial'][data-density='compact']) {
      grid-template-columns: minmax(0, 49fr) minmax(0, 44fr);
      grid-template-rows: auto auto;
      column-gap: 7%;
      padding: 8.5rem 5% var(--space-performance-xl);
    }
    .services-opening :global(.performance-campaign-opening[data-expression='editorial'][data-density='compact'] .performance-campaign-opening__content) {
      display: contents;
    }
    .services-opening :global(.performance-campaign-opening[data-expression='editorial'][data-density='compact'] .performance-campaign-opening__content header) {
      grid-column: 1;
      grid-row: 1;
      width: 100%;
      align-self: center;
    }
    .services-opening :global(.performance-campaign-opening[data-expression='editorial'][data-density='compact'] .performance-campaign-opening__artifact) {
      position: relative;
      inset: auto;
      grid-column: 2;
      grid-row: 1;
      width: 100%;
      height: auto;
      min-height: 0;
      align-self: center;
    }
    .services-opening :global(.performance-campaign-opening[data-expression='editorial'][data-density='compact'] .performance-campaign-opening__proof) {
      grid-column: 1 / -1;
      grid-row: 2;
      margin-top: var(--space-performance-xl);
    }
  }

  .services-performance {
    background: var(--color-performance-paper, #f3f3f0);
  }
  .support-steps {
    display: grid;
    gap: 1.5rem;
    margin: 0;
    padding-left: 1.5rem;
  }

  .support-steps li {
    padding-left: 0.5rem;
  }

  .support-steps h3 {
    margin: 0 0 0.5rem;
    font-size: 1.125rem;
    font-weight: var(--font-performance-semibold);
  }

  .support-steps p {
    margin: 0;
    color: var(--color-performance-muted);
    line-height: 1.6;
  }
</style>
