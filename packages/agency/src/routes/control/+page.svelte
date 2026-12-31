<script lang="ts">
  import PerformanceCampaignOpening from '$lib/components/AgencyMeasuredOpening.svelte';
  import AgencyWayfindingSign from '$lib/components/AgencyWayfindingSign.svelte';
  import AgencyWayfindingHero from '$lib/components/AgencyWayfindingHero.svelte';
  import AgencyWayfindingOpening from '$lib/components/AgencyWayfindingOpening.svelte';
  import {
    Button,
    PerformanceCardGrid,
    PerformanceConversionHandoff,
    PerformanceNarrativeStage,
    PerformanceThesisConditions,
    SEO,
    type PerformanceCardItem,
    type PerformanceCondition,
    type PerformanceNarrativeScene
  } from '@create-something/canon';
  import SystemContextArtifact from '$lib/components/SystemContextArtifact.svelte';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';
  import { getPublicProduct } from '$lib/data/productFamily';
  import { PUBLIC_PRICING } from '$lib/data/publicPricing';

  const mapProduct = getPublicProduct('map');

  const controlConditions: PerformanceCondition[] = [
    {
      label: 'Pressure',
      title: 'Watch it handle real work first.',
      detail: 'Every workflow runs under real conditions with a person in the chair before it handles routine tasks.',
      tone: 'pressure'
    },
    {
      label: 'Boundary',
      title: 'Lock the rules before the first run.',
      detail: 'We agree on the job, the tool permissions, and the exact reasons to stop before anything goes live.',
      tone: 'signal'
    },
    {
      label: 'Exception',
      title: 'Surprises stop the run.',
      detail: 'When an input falls outside the agreed rules, Control halts the run and alerts the named owner instead of guessing.',
      tone: 'risk'
    },
    {
      label: 'Settlement',
      title: 'Every run leaves a straight answer.',
      detail: 'You see whether the task finished, stopped, or rolled back, with a record and a human owner for the next step.',
      tone: 'growth'
    }
  ];

  const operatorSurfaces: PerformanceCardItem[] = [
    {
      eyebrow: 'Signal',
      title: 'Catch what changed',
      detail: 'Captures the source, owner, affected tool, and why the run called for a human.',
      href: '/products/signal',
      points: ['Operator Inbox', 'Source context', 'Named ownership']
    },
    {
      eyebrow: 'Decision',
      title: 'Call run, wait, or stop',
      detail: 'Shows what can proceed, what waits for human approval, and what stopped with a plain reason.',
      href: '/products/decision',
      points: ['Run / wait / stop', 'Approval state', 'Policy reason']
    },
    {
      eyebrow: 'Proof',
      title: 'Keep the receipt and the undo',
      detail:
        'Records the outcome, who approved it, and how to roll it back when a live run misfires.',
      href: '/products/proof',
      points: ['Audit trail', 'Recovery context', 'Workflow receipt']
    }
  ];

  const cadenceCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Monthly',
      title: `Managed live operations. ${PUBLIC_PRICING.managedControl.longLabel}`,
      detail:
        'Covers one standard-risk managed production environment. No per-agent fees. Control includes Map.',
      href: agencyCoreMessaging.workflowMappingSessionHref,
      points: ['Agreed runtime oversight', 'Agreed incident response', 'Monthly operating review']
    },
    {
      eyebrow: 'Yearly',
      title: 'Review the operating scope each year',
      detail:
        'Review risk, workload, and support boundaries before you renew the subscription.',
      href: agencyCoreMessaging.workflowMappingSessionHref,
      points: ['Control includes Map', 'Annual boundary review', 'Higher-risk operation is custom']
    }
  ];

  const controlScenes: PerformanceNarrativeScene[] = [
    {
      id: 'inclusion',
      label: 'Boundary',
      summary: 'Control includes Map',
      title: 'The blueprint stays bolted to the machine.',
      detail:
        'Most diagrams rot in a shared folder the week after launch. Control includes Map so the plan stays tied to live work, approvals, history, and recovery.',
      tone: 'allow',
      evidence: ['Standalone subscription', 'One governed workflow', 'One shared definition'],
      actions: [{ label: 'See Map', href: mapProduct.route }]
    },
    {
      id: 'surfaces',
      label: 'Operate',
      summary: 'Signal → decision → proof',
      title: 'Three views. No rummaging through logs.',
      detail: 'Signal catches incoming work. Decision holds actions that need a human call. Proof keeps the outcome and undo path. Control includes all three.',
      tone: 'review',
      receipts: ['source context', 'policy reason', 'workflow receipt']
    },
    {
      id: 'cadence',
      label: 'Cadence',
      summary: 'Pricing and usage',
      title: 'One management fee. Separate AI usage.',
      detail:
        'AI usage stays in your account when practical, or we meter and report it separately. At 75% of forecasted monthly coverage, we schedule a capacity review with no automatic charge. New workflows and integrations are scoped separately through Build.',
      tone: 'neutral'
    },
    {
      id: 'context',
      label: 'System context',
      summary: 'Dependencies, authority, change, and proof',
      title: 'See what is connected and what shifted.',
      detail:
        'Inspect every connected tool, who holds permission, and what changed recently. Stale or missing records stay visibly flagged for review instead of passing unnoticed.',
      tone: 'neutral',
      receipts: ['named owner', 'run / wait / stop', 'dated change', 'recovery path']
    }
  ];
</script>

<SEO
  title="CREATE SOMETHING Control | Managed Live Operations"
  description={`Post-launch oversight for live AI workflows. ${PUBLIC_PRICING.managedControl.longLabel}, with no per-agent fees, separate AI usage, human approvals, and recovery records. Supported public source stays ${PUBLIC_PRICING.publicSource.label}. Control includes Map.`}
  keywords="AI workflow control, governed execution, human approval workflow, agent audit trail, workflow recovery"
  propertyName="agency"
/>

<main class="control-page">
  <AgencyWayfindingOpening>
  <PerformanceCampaignOpening
    eyebrow="CREATE SOMETHING Control"
    expression="editorial"
    title="Keep your AI systems behaving after launch."
    lede={`Staging demos behave right up until launch week. Control provides ongoing technical support for one agreed live environment after launch. We monitor it, respond to incidents, and maintain approvals and recovery records. ${PUBLIC_PRICING.managedControl.longLabel}. Control includes Map. Focused technical support at $900/month, new Builds, and AI usage are separate.`}
    density="compact"
    artifactMobilePlacement="flow"
    proof={[
      { label: 'Signal', value: 'Watch' },
      { label: 'Decision', value: 'Route' },
      { label: 'Proof', value: 'Record' }
    ]}
  >
    {#snippet actions()}
      <Button href={agencyCoreMessaging.workflowMappingSessionHref}>
        {agencyCoreMessaging.bookMappingSessionLabel}
      </Button>
      <Button href={mapProduct.route} variant="secondary">See included Map</Button>
    {/snippet}
    {#snippet artifact()}
      <AgencyWayfindingHero route="control" />
    {/snippet}
  </PerformanceCampaignOpening>
  </AgencyWayfindingOpening>
  <aside class="review-boundary">
    <div class="review-boundary__inner">
      <p><strong>Not in production yet?</strong> Start with a <a href="/technical-review">technical review</a> to spot what needs fixing before a pilot. Reviews and implementation are quoted separately. The $900/month starting price for Control covers agreed post-launch operations, not open-ended builds. <a href="/services#membership">Focused and Team support</a> are separate memberships for diagnosis, engineering improvements, and team learning.</p>
      <AgencyWayfindingSign kind="control" label="See how Control runs day to day" detail="Watch incoming work, hold approvals, and keep the undo path." href="#control-operating-story" direction="down" />
    </div>
  </aside>

  <PerformanceThesisConditions
    eyebrow="Operating principle"
    title="Write the stop rules before the agent starts."
    description="Permission rules should never be negotiated mid-incident. We record what the system may do, who approves exceptions, and how to roll back a failed run."
    conditions={controlConditions}
    ariaLabel="Control operating principle"
  />

  <PerformanceNarrativeStage
    id="control-operating-story"
    eyebrow="One governed product"
    title="See what needs a decision and what already ran."
    description="We keep the operating context current between reviews. Inspect incoming work, approve protected steps, and audit results inside your agreed response and scope boundaries."
    scenes={controlScenes}
    ariaLabel="Control operating story"
  >
    {#snippet artifact(scene: PerformanceNarrativeScene)}
      {#if scene.id === 'inclusion'}
        <aside class="control-loop" aria-label="CREATE SOMETHING Control operating loop">
          <div>
            <span>01</span><strong>Signal</strong>
            <p>Catch incoming change.</p>
          </div>
          <div>
            <span>02</span><strong>Decision</strong>
            <p>Route run, wait, or stop.</p>
          </div>
          <div>
            <span>03</span><strong>Proof</strong>
            <p>Log result and undo.</p>
          </div>
          <footer><span>Included map</span><strong>{mapProduct.name}</strong></footer>
        </aside>
      {:else if scene.id === 'surfaces'}
        <PerformanceCardGrid
          items={operatorSurfaces}
          columns={3}
          ariaLabel="Control operator surfaces"
        />
      {:else if scene.id === 'cadence'}
        <PerformanceCardGrid
          items={cadenceCards}
          columns={2}
          ariaLabel="Control subscription cadences"
        />
      {:else}
        <SystemContextArtifact />
      {/if}
    {/snippet}
  </PerformanceNarrativeStage>

  <aside class="route-handoff" aria-label="Control next steps">
    <div class="route-handoff__inner">
      <p class="route-handoff__current">Current path · Control · post-launch operations</p>
      <p class="route-handoff__context">Bring the live workflow you want monitored to a mapping session. Control includes Map. New workflows and integrations require a separate Build scope.</p>
      <a class="route-handoff__return" href="/products#choose-product"><span aria-hidden="true">←</span> Compare all paths</a>
      <div class="route-handoff__links">
        <AgencyWayfindingSign kind="map" label="See the included Map" href="/map" detail="Keep the workflow plan attached to live work." />
        <AgencyWayfindingSign kind="build" label="Explore Agent Foundation" href="/agent-foundation" detail="Scope a separate Build for a new workflow or integration." />
      </div>
    </div>
  </aside>

  <PerformanceConversionHandoff
    expression="editorial"
    eyebrow="Next boundary"
    title="Bring the workflow that already makes you nervous."
    description="Bring a live workflow that needs monitoring, approvals, and a recovery plan. Need a new workflow or integration instead? We quote that separately through Build."
    handoff={{
      owner: 'Workflow operator',
      authority: 'Named approval boundary',
      proof: 'Map + run + receipt',
      state: 'ready'
    }}
  >
    {#snippet actions()}
      <Button href={agencyCoreMessaging.workflowMappingSessionHref}>
        {agencyCoreMessaging.bookMappingSessionLabel}
      </Button>
      <Button href="/products" variant="secondary">Compare Map and Control</Button>
    {/snippet}
  </PerformanceConversionHandoff>
</main>

<style>
  .route-handoff {
    padding: var(--space-performance-lg) 0;
    color: var(--color-performance-ink);
    background: var(--color-performance-paper);
    border-block: 1px solid var(--color-performance-line);
  }
  .route-handoff__inner { width: 90%; margin-inline: auto; }
  .route-handoff__current { margin: 0 0 var(--space-performance-sm); font-size: var(--text-performance-caption); font-family: var(--font-performance-mono); }
  .route-handoff__context { max-width: 70ch; margin: 0 0 var(--space-performance-md); line-height: 1.6; }
  .route-handoff__return { display: inline-flex; align-items: center; gap: var(--space-performance-sm); min-height: 44px; margin-bottom: var(--space-performance-sm); color: inherit; text-underline-offset: .25em; }
  .route-handoff__return:focus-visible { outline: 2px solid currentColor; outline-offset: 4px; }
  .route-handoff__links { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-performance-sm); }
  @media (max-width: 760px) { .route-handoff__links { grid-template-columns: 1fr; } }

  .review-boundary { padding-block: 2rem; color: var(--color-performance-ink); background: var(--color-performance-paper); }
  .review-boundary__inner { width: 90%; margin-inline: auto; }
  .review-boundary p { max-width: 70ch; line-height: 1.65; }
  .review-boundary a { color: inherit; text-decoration: underline; }
  .control-loop {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    border: 1px solid var(--color-performance-line, #d7d7d2);
    border-radius: var(--radius-performance-sm, 4px);
    background: var(--color-performance-panel, #fff);
    overflow: hidden;
  }

  .control-loop > div {
    display: grid;
    gap: 0.45rem;
    min-height: 9rem;
    padding: 1rem;
    border-right: 1px solid var(--color-performance-line, #d7d7d2);
  }

  .control-loop > div:nth-child(3) {
    border-right: 0;
  }

  .control-loop span {
    color: var(--color-performance-muted, #5e6268);
    font-family: var(--font-performance-mono);
    font-size: 0.72rem;
    text-transform: uppercase;
  }

  .control-loop strong {
    font-size: 1.05rem;
  }

  .control-loop p {
    margin: 0;
    color: var(--color-performance-muted, #5e6268);
  }

  .control-loop footer {
    display: flex;
    grid-column: 1 / -1;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.85rem 1rem;
    border-top: 1px solid var(--color-performance-line, #d7d7d2);
    background: var(--color-performance-paper, #f3f3f0);
  }

  @media (max-width: 640px) {
    .control-loop {
      grid-template-columns: 1fr;
    }
    .control-loop > div {
      min-height: auto;
      border-right: 0;
      border-bottom: 1px solid var(--color-performance-line, #d7d7d2);
    }
    .control-loop > div:nth-child(3) {
      border-bottom: 0;
    }
    .control-loop footer {
      grid-column: auto;
      flex-direction: column;
    }
  }
</style>
