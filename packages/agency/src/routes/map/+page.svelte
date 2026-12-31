<script lang="ts">
  import AgencyHeroFrame from '$lib/components/AgencyHeroFrame.svelte';
  import { PencilLine } from 'lucide-svelte';
  import { IsometricIllustration, Button, PerformanceConversionHandoff, PerformancePageSection, SEO } from '@create-something/canon';
  import AgencyMapHero from '$lib/components/AgencyMapHero.svelte';
  import WorkflowSignalBand from '$lib/components/WorkflowSignalBand.svelte';
  import { page } from '$app/stores';
  import { PUBLIC_PRICING } from '$lib/data/publicPricing';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';

  const initialIntegrationName = $derived($page.url.searchParams.get('source') === 'integration-catalog' ? $page.url.searchParams.get('integration_name') : null);
  const drawHref = 'https://draw.createsomething.agency/';
  let embeddedCanvasOpen = $state(false);
  const mappingSteps = [
    { kind: 'map' as const, label: '01 / Sketch', title: 'Name the actual work.', detail: 'Write down the job, the people doing it, and what done looks like. Skip the org-chart version.' },
    { kind: 'handoff' as const, label: '02 / Connect', title: 'Trace every handoff.', detail: 'Link the tools and steps in order. Mark where files go missing or work stalls in an inbox.' },
    { kind: 'approve' as const, label: '03 / Review', title: 'Draw the approval lines.', detail: 'Mark what AI may do, where a person must approve, and how you check the output.' }
  ];
</script>

<SEO
  title="CREATE SOMETHING Map | Draw the Workflow Before Automating"
  description="Map the real steps, tools, and human approvals before automating. Use Draw, our freeform canvas, to expose hidden handoffs and stop points."
  keywords="workflow mapping, CREATE SOMETHING Draw, mapping session, workflow design"
  propertyName="agency"
/>

<main class="map-page">
  <AgencyHeroFrame showPlate={false}>
<AgencyMapHero />
</AgencyHeroFrame>
  <WorkflowSignalBand proofHref="/#built-work" />

  <PerformancePageSection
    id="canvas"
    variant="white"
    eyebrow="Draw / Working canvas"
    title="Pin the real workflow to the board."
    description="Draw is a freeform canvas developed by CREATE SOMETHING. Drop in notes, boxes, and arrows until the quiet workarounds show up beside the official steps. Sketch by hand or connect an agent through Draw."
  >
    {#snippet after()}
      {#if initialIntegrationName}
        <p class="mapping-boundary">Mapping context: {initialIntegrationName}. Add its role and handoffs to your drawing. Account access requires a separate agreement.</p>
      {/if}
      <p class="mapping-boundary">{PUBLIC_PRICING.map.publicStarterLabel} · Open Draw in a full tab, or use the embedded canvas below. We publish separate account workspace pricing at launch. Opening the workspace does not start a subscription.</p>

      <div class="draw-workbench">
        <div class="draw-toolbar">
          <span class="draw-label"><PencilLine size={18} aria-hidden="true" /> CREATE SOMETHING / DRAW</span>
          <span class="draw-label">Browser-local draft</span>
        </div>
        <div class="draw-entry">
          <div><h3>Spread the drawing out.</h3><p>Open the full tab on smaller screens, or sketch right here. Keep the steps, tools, and approvals in one view.</p></div>
          <div class="draw-entry-actions"><a class="draw-open" href={drawHref} target="_blank" rel="noreferrer">Open full canvas ↗</a><button type="button" aria-expanded={embeddedCanvasOpen} aria-controls="embedded-draw" onclick={() => { embeddedCanvasOpen = !embeddedCanvasOpen; }}>{embeddedCanvasOpen ? 'Hide embedded canvas' : 'Sketch right here'}</button></div>
        </div>
        {#if embeddedCanvasOpen}
          <iframe id="embedded-draw" src="https://draw.createsomething.agency/?embed=agency" title="Draw — CREATE SOMETHING workflow mapping canvas" allow="clipboard-write"></iframe>
        {/if}
        <p class="draw-note">Draw saves drafts only in this browser. Export a copy to keep your work. Publishing a view-only link is a separate step inside Draw. If the embedded canvas does not load or save, open <a href={drawHref} target="_blank" rel="noreferrer">Draw in its own tab</a>.</p>
      </div>
      <details class="mapping-guide"><summary>Three steps to map a workflow without overthinking it</summary>
      <ol class="mapping-steps" aria-label="How we map a workflow">
        {#each mappingSteps as step}
          <li>
            <div class="step-label"><IsometricIllustration kind={step.kind} size={80} /><span>{step.label}</span></div>
            <h3>{step.title}</h3>
            <p>{step.detail}</p>
          </li>
        {/each}
      </ol>
      </details>
      <p class="mapping-boundary">Start with workflow context: name the systems, the workflow owner, and the approvals. Bring the drawing as booking context when you <a href="/book">book a mapping session</a>. We use it to inspect the real bottleneck and agree on the next step. Keep passwords, API keys, and private customer records out of any public draft.</p>
    {/snippet}
  </PerformancePageSection>

  <PerformanceConversionHandoff
    expression="editorial"
    eyebrow="From sketch to scope"
    title="Bring the rough map. We will sort the next step."
    description={`Bring an export or a view-only Draw link to a mapping session. We trace the handoffs, approvals, and scope before anyone writes code. The separate saved Map workspace adds version history and review: ${PUBLIC_PRICING.map.workspaceLabel}.`}
    density="compact"
    handoff={{ owner: 'Workflow owner', authority: 'Human approval', proof: 'Workflow map', state: 'review' }}
  >
    {#snippet actions()}
      <Button href={agencyCoreMessaging.workflowMappingSessionHref}>{agencyCoreMessaging.bookMappingSessionLabel}</Button>
      <Button href="/map/workspace" variant="secondary">Open saved Map workspace</Button>
    {/snippet}
  </PerformanceConversionHandoff>
</main>

<style>
  .map-page :global(.clear-page-section) { padding-block: clamp(2.5rem, 6vw, 6rem); }
  .map-page :global(.clear-page-section__inner) { width: 86%; max-width: none; }
  .map-page :global(.clear-page-section h2) { font: var(--font-performance-medium) clamp(1.8rem, 3vw, 3rem)/1.1 var(--font-performance-interface); max-width: 24ch; }
  .map-page :global(.performance-conversion-handoff) { padding: clamp(2.5rem, 6vw, 6rem) 7vw; gap: var(--space-performance-xl); grid-template-columns: minmax(0, 1.1fr) minmax(0, .9fr); }
  .map-page :global(.performance-conversion-handoff .performance-conversion-handoff__copy),
  .map-page :global(.performance-conversion-handoff .performance-conversion-handoff__boundary) { padding: 0; min-height: auto; }
  .map-page :global(.performance-conversion-handoff h2) { font: var(--font-performance-medium) clamp(1.8rem, 3vw, 3rem)/1.1 var(--font-performance-interface); max-width: 24ch; }
  .map-page :global(.performance-conversion-handoff .performance-conversion-handoff__boundary) {
    align-self: start;
    align-content: start;
    padding: var(--space-performance-md);
    gap: 0;
    border: 1px solid var(--color-performance-shell-border-strong);
    border-radius: var(--radius-performance-scale-lg);
    background: var(--color-performance-shell-surface);
    color: var(--color-performance-fg-primary);
  }
  .map-page :global(.performance-conversion-handoff__boundary dl) { border-top: 0; }
  .map-page :global(.performance-conversion-handoff__boundary dl > div) {
    padding-block: var(--space-performance-md);
    border-color: var(--color-performance-shell-border-default);
  }
  .map-page :global(.performance-conversion-handoff__boundary dl > div:first-child) { padding-top: 0; }
  .map-page :global(.performance-conversion-handoff__boundary dl > div:last-child) { padding-bottom: 0; border-bottom: 0; }
  .map-page :global(.performance-conversion-handoff__boundary dt) { color: var(--color-performance-fg-secondary); }
  .map-page :global(.performance-conversion-handoff__boundary dd) { color: var(--color-performance-fg-primary); }

  @media (max-width: 720px) { .map-page :global(.performance-conversion-handoff) { grid-template-columns: 1fr; gap: var(--space-performance-lg); } }

  .mapping-guide { margin-block: var(--space-performance-md); }
  .mapping-guide summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; }
  .mapping-guide summary:focus-visible { outline: 2px solid var(--color-performance-focus); outline-offset: 4px; }
  .mapping-steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); list-style: none; padding: 0; margin: 0 0 var(--space-performance-lg); border-block: 1px solid var(--color-performance-line); }
  .mapping-steps li { padding: var(--space-performance-md); }
  .mapping-steps li + li { border-left: 1px solid var(--color-performance-line); }
  .step-label { display: flex; align-items: center; gap: var(--space-performance-sm); font: var(--text-performance-caption) var(--font-performance-mono); text-transform: uppercase; }
  .mapping-steps h3 { margin: var(--space-performance-md) 0 var(--space-performance-sm); font-size: var(--text-performance-body); }
  .mapping-steps p { margin: 0; line-height: 1.6; }
  .draw-workbench { border: 1px solid var(--color-performance-line); background: var(--color-performance-paper); }
  .draw-entry { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-performance-lg); align-items: center; padding: var(--space-performance-lg); color: var(--color-performance-ink); }
  .draw-entry h3 { margin: 0 0 var(--space-performance-sm); font-size: var(--text-performance-body); }
  .draw-entry p { max-width: 42ch; margin: 0; line-height: 1.6; }
  .draw-entry-actions { display: grid; gap: var(--space-performance-sm); }
  .draw-open { display: flex; align-items: center; justify-content: center; min-height: 44px; padding: var(--space-performance-sm); background: var(--color-performance-ink); color: var(--color-performance-paper); border: 1px solid var(--color-performance-ink); text-decoration: none; }
  .draw-entry-actions button { min-height: 44px; padding: var(--space-performance-sm); background: transparent; color: inherit; border: 1px solid var(--color-performance-line); font: inherit; cursor: pointer; }
  .draw-entry-actions button:focus-visible { outline: 2px solid currentColor; outline-offset: 4px; }
  .draw-toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--space-performance-sm); padding: var(--space-performance-sm) var(--space-performance-md); color: var(--color-performance-ink); border-bottom: 1px solid var(--color-performance-line); }
  .draw-label { display: inline-flex; align-items: center; gap: var(--space-performance-sm); font: var(--text-performance-caption) var(--font-performance-mono); }
  .draw-workbench iframe { display: block; width: 100%; height: clamp(600px, 78vh, 900px); border: 0; background: var(--color-performance-ink); }
  .draw-note { margin: 0; padding: var(--space-performance-md); font-size: var(--text-performance-caption); line-height: 1.6; color: var(--color-performance-ink); border-top: 1px solid var(--color-performance-line); }
  .mapping-boundary { max-width: 70ch; margin: var(--space-performance-md) 0; font-size: var(--text-performance-caption); line-height: 1.6; }
  a { color: inherit; text-underline-offset: .25em; }
  a:focus-visible { outline: 2px solid currentColor; outline-offset: 4px; }
  @media (max-width: 760px) {
    .draw-entry { grid-template-columns: 1fr; padding: var(--space-performance-md); }
    .mapping-steps { grid-template-columns: 1fr; }
    .mapping-steps li + li { border-left: 0; border-top: 1px solid var(--color-performance-line); }
    .draw-workbench iframe { height: 680px; }
  }
</style>
