<script lang="ts">
  import AgencyHeroFrame from '$lib/components/AgencyHeroFrame.svelte';
  import {
    Button,
    PerformanceCardGrid,
    PerformanceConversionHandoff,
    PerformancePageSection,
    SEO,
    type PerformanceCardItem,
    type PerformanceCtaItem
  } from '@create-something/canon';
  import IntegrationCatalog from '$lib/components/IntegrationCatalog.svelte';
  import IntegrationCompatibilityRail from '$lib/components/IntegrationCompatibilityRail.svelte';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';

  const fitCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Owned substrate',
      icon: 'folder',
      title: 'Substrate keeps the work record.',
      detail:
        'Substrate is our database and work view. It keeps records, tasks, approvals, and results in one inspectable place.',
      href: '/products',
      points: ['Operating state', 'Human review', 'Receipts']
    },
    {
      eyebrow: 'Agent environment',
      icon: 'check',
      title: 'OpenAI handles reasoning and code.',
      detail:
        'We use OpenAI models and coding tools under agreed permissions and tests. Those same tool contracts let us evaluate Claude, open-weight and custom models when a task calls for it.',
      href: '/stack',
      points: ['Reasoning layer', 'Agent delivery', 'Portable contracts']
    },
    {
      eyebrow: 'Runtime',
      icon: 'folder',
      title: 'Cloudflare runs the live route.',
      detail:
        'Cloudflare provides hosting, storage, and background tasks. We document who holds the account and how to roll back a release.',
      href: '/cloudflare',
      points: ['Workers and Pages', 'Durable state', 'Rollback path']
    }
  ];

  const deliverables: PerformanceCardItem[] = [
    {
      eyebrow: 'Map',
      icon: 'document',
      title: 'Workflow map',
      detail: 'The real handoff, named owner, connected tools, allowed actions, and where risk begins.'
    },
    {
      eyebrow: 'Boundary',
      icon: 'settings',
      title: 'Tool boundary',
      detail: 'Which tool may read, draft, route, wait, stop, or ask a person before writing.'
    },
    {
      eyebrow: 'Control',
      icon: 'check',
      title: 'Approval path',
      detail: 'What runs on its own, what pauses for a human call, and what stops with a reason.'
    },
    {
      eyebrow: 'Proof',
      icon: 'arrow-right',
      title: 'Evidence trail',
      detail: 'A runbook, receipt, rollback note, and review screen your team can inspect next month.'
    }
  ];

  const ctaItems: PerformanceCtaItem[] = [
    {
      label: 'Agent environment',
      icon: 'check',
      title: 'OpenAI',
      detail: 'Primary reasoning and agent delivery.'
    },
    {
      label: 'Runtime',
      icon: 'folder',
      title: 'Cloudflare',
      detail: 'Owned runtime route and durable state.'
    }
  ];

  const faqItems = [
    {
      question: 'What is the workflow tool stack?',
      answer:
        'CREATE SOMETHING maintains the system layer for agreed support. Cloudflare provides infrastructure and OpenAI provides intelligence. Substrate keeps workflow records, approvals, and results together. Ownership follows the agreed service scope.'
    },
    {
      question: 'Why not lead with vendor badges?',
      answer:
        'Start with the task and the tools it needs. The directory lists available connectors. A listing does not mean an account is connected or that access is approved.'
    },
    {
      question: 'How does this help a team pick the right path?',
      answer:
        'We agree on the task first. Then we choose the tools, data storage, and hosting it requires, with explicit permissions for each.'
    }
  ];
</script>

<SEO
  title="Connected Tools | CREATE SOMETHING .agency"
  description="Technical support for the tools your team opens every day. See how Substrate, OpenAI, and Cloudflare divide the work, plus every available connector."
  keywords="workflow tool stack, AI workflow systems, Substrate database, OpenAI agents, Cloudflare workflow runtime, MCP tool boundary"
  ogImage="/og-image.png"
  propertyName="agency"
  {faqItems}
/>

<AgencyHeroFrame>
<PerformancePageSection
  variant="hero"
  layout="stack"
  titleLevel="h1"
  expression="editorial"
  eyebrow="Tools we support"
  title="Connect the tools the job needs."
  description="Skip the logo wall. Bring the task and the software already open on your team's screens. We diagnose what's sticking, check which connectors fit, and agree on access before touching a single account."
>
  {#snippet actions()}
    <Button href={agencyCoreMessaging.selfMapHref}>
      {agencyCoreMessaging.selfMapLabel}
    </Button>
    <Button href={agencyCoreMessaging.workflowMappingSessionHref} variant="secondary">
      {agencyCoreMessaging.bookMappingSessionLabel}
    </Button>
  {/snippet}
</PerformancePageSection>
</AgencyHeroFrame>

<PerformancePageSection
  id="tool-fit"
  variant="white"
  eyebrow="Tool fit"
  title="Three roles, cleanly divided."
  description="CREATE SOMETHING maintains the system layer for agreed support. Cloudflare provides infrastructure and OpenAI provides intelligence. Your materials and agreed deliverables remain distinct from our reusable tools."
>
  {#snippet after()}
    <PerformanceCardGrid items={fitCards} columns={3} ariaLabel="Workflow tool fit" />
    <p class="dots-guide-link">Curious how a personal agent behaves in practice? <a href="/openai-dots">Follow Canon through our OpenAI dots guide</a> from first prompt to human sign-off.</p>
    <p class="dots-guide-link">Want an industry example? <a href="/dental-ai-agents">See how OpenAI can assist a dental front desk</a> with approved answers, confirmation steps, and visible records.</p>
    <IntegrationCompatibilityRail surface="partners" />
    <IntegrationCatalog />
  {/snippet}
</PerformancePageSection>

<PerformancePageSection
  id="tool-deliverables"
  variant="soft"
  eyebrow="What you keep"
  title="What gets written down before launch."
  description="Before anything runs, you get a plain blueprint showing each step, who approves it, where it stops, and what evidence stays behind."
>
  {#snippet after()}
    <PerformanceCardGrid
      items={deliverables}
      columns={4}
      ariaLabel="Workflow tool stack deliverables"
    />
  {/snippet}
</PerformancePageSection>

<PerformanceConversionHandoff
  expression="editorial"
  eyebrow="Map the workflow"
  title="Pick the problem before you shop for tools."
  description="We'll inspect the task with the person who runs it, agree on the fix, and test it in the open. Delivering workflows for clients? Read our service-provider guide."
  steps={ctaItems}
  handoff={{
    owner: 'Workflow owner',
    authority: 'Named tool boundary',
    proof: 'Shared workflow receipt',
    state: 'review'
  }}
>
  {#snippet actions()}
    <Button href={agencyCoreMessaging.selfMapHref}>
      {agencyCoreMessaging.selfMapLabel}
    </Button>
    <Button href={agencyCoreMessaging.workflowMappingSessionHref} variant="secondary">
      {agencyCoreMessaging.bookMappingSessionLabel}
    </Button>
    <Button href="/for-service-providers" variant="secondary">Deliver workflows for clients</Button>
  {/snippet}
</PerformanceConversionHandoff>

<style>
  .dots-guide-link {margin-block:24px; max-width:65ch; line-height:1.7; color:var(--color-performance-muted);}
  .dots-guide-link a {color:var(--color-performance-ink); text-decoration:underline; text-underline-offset:4px;}
</style>
