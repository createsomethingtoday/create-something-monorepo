<script lang="ts">
  import AgencyHeroFrame from '$lib/components/AgencyHeroFrame.svelte';
  import {
    Button,
    PerformanceCardGrid,
    PerformanceConversionHandoff,
    PerformanceNarrativeStage,
    PerformancePageSection,
    SEO,
    type PerformanceCardItem,
    type PerformanceCtaItem,
    type PerformanceNarrativeScene
  } from '@create-something/canon';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';

  const statusCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Primary',
      icon: 'settings',
      title: 'PowerUP Consult',
      detail: 'We design, build, tune, and support Cloudflare workflows with clear handoff controls.'
    },
    {
      eyebrow: 'Account',
      icon: 'users',
      title: 'Self-Serve Agency',
      detail:
        'Clean client account ownership, tenant separation, and billing boundaries when you need them.'
    },
    {
      eyebrow: 'Later',
      icon: 'warning',
      title: 'Technology Alliance',
      detail: 'Saved for after a public integration, docs, working demo, support path, and real usage exist.'
    }
  ];

  const proofCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Operating model',
      icon: 'folder',
      title: 'Cloudflare Runtime Stack',
      detail:
        'Workers, Pages, D1, and queues handle hosting, storage, and background runs. We enable only the pieces your workflow needs.'
    },
    {
      eyebrow: 'Implementation proof',
      icon: 'settings',
      title: 'Remote MCP Fleet',
      detail:
        'An MCP server lets AI reach approved tools. We verify access tokens on every call and keep each customer’s data separate.'
    },
    {
      eyebrow: 'Control proof',
      icon: 'check',
      title: 'Control routes',
      detail:
        'Action previews, approval checks, blocked states, and evidence logs sit in front of any risky write.'
    },
    {
      eyebrow: 'Delivery proof',
      icon: 'document',
      title: 'Client Review Surfaces',
      detail:
        'Pages and Workers host live previews, operator views, and rollback notes so teams review real behavior before shipping.'
    }
  ];

  const faqItems = [
    {
      question: 'Why run workflow systems on Cloudflare?',
      answer:
        'Cloudflare provides application hosting, D1 data storage, and background task queues in one account. We connect only the services the agreed workflow requires.'
    },
    {
      question: 'What does CREATE SOMETHING build around Cloudflare?',
      answer:
        'CREATE SOMETHING adds scoped tool surfaces, bearer-token checks, approval gates, durable records, and rollback-ready handoff evidence.'
    },
    {
      question: 'When is Cloudflare the right fit for a workflow?',
      answer:
        'Use Cloudflare when a workflow needs owned runtime routes, clear account boundaries, fast review previews, and evidence attached to every run.'
    }
  ];

  const runtimeFlow: PerformanceCardItem[] = [
    {
      eyebrow: '01 Route',
      icon: 'arrow-right',
      title: 'Cloudflare route',
      detail: 'Expose the workflow as a Worker, Pages route, or review page with a named owner.'
    },
    {
      eyebrow: '02 Gate',
      icon: 'check',
      title: 'Control check',
      detail:
        'Mark the action allowed, approval-needed, blocked, or recoverable before anything runs.'
    },
    {
      eyebrow: '03 State',
      icon: 'folder',
      title: 'Durable record',
      detail:
        'Save request state, approvals, retries, and evidence in D1 or another durable store.'
    },
    {
      eyebrow: '04 Act',
      icon: 'settings',
      title: 'Tool or API call',
      detail:
        'Call only scoped tools or APIs with tenant, account, and token limits intact.'
    },
    {
      eyebrow: '05 Prove',
      icon: 'document',
      title: 'Handoff evidence',
      detail: 'Return a readable result, rollback note, runbook update, or clear escalation path.'
    }
  ];

  const ecosystemCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Intelligence',
      icon: 'settings',
      title: 'OpenAI',
      detail: 'Model reasoning and coding tools, kept behind contracts your team can move.',
      href: '/stack'
    },
    {
      eyebrow: 'Owned operating layer',
      icon: 'document',
      title: 'Substrate',
      detail:
        'Source records, human review, decisions, and receipts stay inside the owned operating layer.',
      href: '/products'
    },
    {
      eyebrow: 'Vendor boundary',
      icon: 'check',
      title: 'Stack',
      detail:
        'Plain ownership lines across Substrate, OpenAI, Cloudflare, your tools, billing, tokens, and public proof.',
      href: '/stack'
    }
  ];

  const cloudflareScenes: PerformanceNarrativeScene[] = [
    {
      id: 'proof',
      label: 'Proof',
      summary: 'Routes, tools, evidence',
      title: 'Hosting your team can inspect and roll back.',
      detail:
        'Cloudflare runs the workflow. We write down account ownership, permissions, stored records, and the exact steps to undo a bad release before anything goes live.',
      tone: 'allow',
      receipts: ['Workers + Pages', 'scoped MCP tools', 'control routes', 'review surfaces']
    },
    {
      id: 'flow',
      label: 'Flow',
      summary: 'Route → gate → prove',
      title: 'Trace one job from request to receipt.',
      detail:
        'No hand-waving in the middle. Watch how a task arrives, which check it clears, what gets saved, and what proof comes back.',
      tone: 'review',
      evidence: ['Route', 'Control gate', 'Durable state', 'Scoped action', 'Handoff evidence']
    },
    {
      id: 'ecosystem',
      label: 'Boundary',
      summary: 'One runtime role',
      title: 'One vendor role, not the whole stack.',
      detail:
        'Cloudflare hosts the runtime, nothing more. Keeping AI models, records, and hosting in separate boxes makes the system easier to audit, move, or recover.',
      tone: 'neutral',
      actions: [
        { label: 'See what you keep', href: '/stack' },
        { label: 'Inspect the products', href: '/products' },
        { label: 'See connected tools', href: '/partners' }
      ]
    }
  ];

  const ctaItems: PerformanceCtaItem[] = [
    {
      label: 'Route',
      icon: 'arrow-right',
      title: 'Expose the workflow',
      detail: 'Worker, Pages route, or review page with one named owner.'
    },
    {
      label: 'Gate',
      icon: 'check',
      title: 'Classify the action',
      detail: 'Allowed, approval-needed, blocked, or recoverable before code runs.'
    },
    {
      label: 'Prove',
      icon: 'document',
      title: 'Attach the receipt',
      detail: 'Return the runbook, deploy note, rollback steps, and inspectable evidence.'
    }
  ];
</script>

<SEO
  title="Cloudflare Workflow Runtime | CREATE SOMETHING .agency"
  description="Technical support for Cloudflare workflows on Workers, Pages, and D1. We isolate failures, wire scoped permissions, and document how to undo a release."
  keywords="Cloudflare workflow runtime, Cloudflare Workers, scoped tools, D1, workflow control, AI workflow infrastructure"
  ogImage="/og/cloudflare-lane.png"
  propertyName="agency"
  {faqItems}
/>

<AgencyHeroFrame>
<PerformancePageSection
  variant="hero"
  layout="split"
  titleLevel="h1"
  expression="editorial"
  eyebrow="Cloudflare Workflow Runtime"
  title="Cloudflare hosting with an obvious off-switch."
  description="AI demos love unowned hosts until a job stalls and no team can find the login. Cloudflare hosts the app, stores records in D1, and queues background work in one account. Within agreed support, we diagnose faults, enforce your access rules, and document how to undo a release."
>
  {#snippet actions()}
    <Button href={agencyCoreMessaging.workflowMappingSessionHref}>
      {agencyCoreMessaging.bookMappingSessionLabel}
    </Button>
    <Button href="/partners" variant="secondary">See connected tools</Button>
  {/snippet}

  {#snippet aside()}
    <PerformanceCardGrid
      items={statusCards}
      columns={1}
      density="compact"
      ariaLabel="Cloudflare workflow runtime status"
    />
  {/snippet}
</PerformancePageSection>
</AgencyHeroFrame>

<PerformanceNarrativeStage
  id="cloudflare-runtime-story"
  eyebrow="One runtime story"
  title="Hosting, storage, and background work under one roof."
  description="Fewer hosts mean fewer places for a job to vanish. See which services run the workflow, how each request gets checked, and who owns the accounts."
  scenes={cloudflareScenes}
  ariaLabel="Cloudflare runtime story"
>
  {#snippet artifact(scene: PerformanceNarrativeScene)}
    {#if scene.id === 'proof'}
      <PerformanceCardGrid items={proofCards} columns={4} ariaLabel="Cloudflare runtime proof" />
    {:else if scene.id === 'flow'}
      <PerformanceCardGrid items={runtimeFlow} columns={4} ariaLabel="Cloudflare runtime flow" />
    {:else}
      <PerformanceCardGrid
        items={ecosystemCards}
        columns={3}
        ariaLabel="Cloudflare ecosystem roles"
      />
      <p class="boundary-note">
        Public claims remain conservative: we show readiness, proof, and client-safe evidence
        without implying official authorization before formal acceptance.
      </p>
    {/if}
  {/snippet}
</PerformanceNarrativeStage>

<PerformanceConversionHandoff
  expression="editorial"
  eyebrow="Map the runtime"
  title="Bring the workflow that deserves a calmer host."
  description="We map the task, account ownership, permissions, and rollback path before a single Worker goes live on Cloudflare."
  steps={ctaItems}
  handoff={{
    owner: 'Runtime owner',
    authority: 'Controlled Cloudflare route',
    proof: 'Deploy note + rollback path',
    state: 'review'
  }}
>
  {#snippet actions()}
    <Button href={agencyCoreMessaging.workflowMappingSessionHref}>
      {agencyCoreMessaging.bookMappingSessionLabel}
    </Button>
    <Button href="/stack" variant="secondary">See what you keep</Button>
  {/snippet}
</PerformanceConversionHandoff>

<style>
  .boundary-note {
    max-width: 52rem;
    margin: 1rem 0 0;
    color: var(--color-performance-muted, #5e6268);
    line-height: 1.55;
  }
</style>
