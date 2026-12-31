<script lang="ts">
  import AgencyHeroFrame from '$lib/components/AgencyHeroFrame.svelte';
  import {
    Button,
    PerformanceCardGrid,
    PerformanceConversionHandoff,
    PerformanceNarrativeStage,
    PerformancePageSection,
    PerformanceProofStrip,
    PerformanceWorkflowMiniArtifact,
    type PerformanceCardItem,
    type PerformanceCtaItem,
    type PerformanceNarrativeScene,
    type PerformanceProofItem
  } from '@create-something/canon';
  import type { GovernanceProduct } from '@create-something/canon/governance';
  import SyntheticWorkflowExample from '$lib/components/SyntheticWorkflowExample.svelte';
  import WorkflowSignalIcon from '$lib/components/WorkflowSignalIcon.svelte';
  import AgencyWayfindingGroup from '$lib/components/AgencyWayfindingGroup.svelte';
  import AgencyWayfindingSign from '$lib/components/AgencyWayfindingSign.svelte';

  type ProofStateIconName = 'objects' | 'actions' | 'states' | 'receipts';
  type ProductProofItem = PerformanceProofItem & { icon: ProofStateIconName };

  interface RelatedLink {
    label: string;
    href: string;
  }

  interface Props {
    product: GovernanceProduct;
    title: string;
    description: string;
    heroCards: PerformanceCardItem[];
    pathItems: ProductProofItem[];
    detailCards: PerformanceCardItem[];
    relatedCards: PerformanceCardItem[];
    ctaItems: PerformanceCtaItem[];
    primaryAction: string;
    primaryHref: string;
    secondaryAction: string;
    secondaryHref: string;
    relatedLinks: RelatedLink[];
  }

  let {
    product,
    title,
    description,
    heroCards,
    pathItems,
    detailCards,
    relatedCards,
    ctaItems,
    primaryAction,
    primaryHref,
    secondaryAction,
    secondaryHref,
    relatedLinks
  }: Props = $props();

  function proofStateIcon(icon: string | undefined): ProofStateIconName {
    if (icon === 'objects' || icon === 'actions' || icon === 'states' || icon === 'receipts') {
      return icon;
    }

    return 'receipts';
  }

  function miniArtifactKind(productId: string): 'signal' | 'decision' | 'proof' | undefined {
    if (productId === 'signal' || productId === 'decision' || productId === 'proof') {
      return productId;
    }

    return undefined;
  }

  function surfaceHeadline(current: GovernanceProduct): string {
    if (current.surface === 'proof-graph') {
      return `${current.name} keeps the proof graph.`;
    }

    return `${current.name} runs the ${current.surface.replace('-', ' ')}.`;
  }

  const productScenes: PerformanceNarrativeScene[] = $derived([
    {
      id: 'surface',
      label: 'Surface and path',
      summary: 'Where it sits',
      title: surfaceHeadline(product),
      detail: product.description,
      tone: 'neutral',
      evidence: pathItems.map((item) => `${item.value}: ${item.label}`),
      receipts: [`Surface: ${product.surface}`, `${pathItems.length} connected states`]
    },
    {
      id: 'contract',
      label: 'Production contract',
      summary: 'Live contract',
      title: 'What belongs to this view.',
      detail: `When a workflow runs live, ${product.name} handles ${product.owns.join(', ')}.`,
      tone: 'review',
      evidence: detailCards.map((item) => item.title),
      receipts: product.owns
    },
    {
      id: 'connected-loop',
      label: 'Connected loop',
      summary: 'How it connects',
      title: 'A lone dashboard tab helps nobody.',
      detail:
        'Map ties incoming changes, human approvals, and finished records to the same workflow.',
      tone: 'allow',
      evidence: relatedCards.map((item) => item.title),
      receipts: relatedLinks.map((link) => link.label),
      actions: relatedLinks
    }
  ]);
</script>

<AgencyHeroFrame>
<PerformancePageSection
  variant="hero"
  layout="split"
  titleLevel="h1"
  expression="editorial"
  eyebrow={product.name}
  {title}
  {description}
>
  {#snippet actions()}
    <Button href={primaryHref}>{primaryAction}</Button>
    <Button href={secondaryHref} variant="secondary">{secondaryAction}</Button>
  {/snippet}

  {#snippet aside()}
    {@const exampleKind = miniArtifactKind(product.id)}
    {#if exampleKind}<SyntheticWorkflowExample kind={exampleKind} />{:else}
      <PerformanceCardGrid items={heroCards} columns={1} density="compact" ariaLabel={`${product.name} operating cards`} />
    {/if}
  {/snippet}
</PerformancePageSection>
</AgencyHeroFrame>

<PerformanceNarrativeStage
  id={`${product.id}-operating-boundary`}
  eyebrow={`${product.name} in practice`}
  title="One view. Three clear answers."
  description="What this view handles, what it owns in production, and how it connects to the rest of Control."
  scenes={productScenes}
  ariaLabel={`${product.name} operating boundary`}
>
  {#snippet artifact(_scene, index)}
    {#if index === 0}
      {@const artifactKind = miniArtifactKind(product.id)}
      {#if artifactKind}
        <div class="governance-product-artifact">
          <PerformanceWorkflowMiniArtifact
            kind={artifactKind}
            ariaLabel={`${product.name} workflow mini artifact`}
          />
        </div>
      {/if}

      <PerformanceProofStrip items={pathItems} ariaLabel={`${product.name} composition path`}>
        {#snippet icon(item)}
          <WorkflowSignalIcon name={proofStateIcon(item.icon)} />
        {/snippet}
      </PerformanceProofStrip>
    {:else if index === 1}
      <PerformanceCardGrid
        items={detailCards}
        columns={3}
        density="compact"
        ariaLabel={`${product.name} production contract`}
      />
    {:else}
      <PerformanceCardGrid
        items={relatedCards}
        columns={3}
        density="compact"
        ariaLabel="Related governance product surfaces"
      />
    {/if}
  {/snippet}
</PerformanceNarrativeStage>

<div class="control-wayfinding">
  <div class="control-wayfinding__inner">
    <AgencyWayfindingGroup label={`${product.name} service context`}>
      <AgencyWayfindingSign
        kind="control"
        label="See all of Control"
        detail="How Signal, Decision, and Proof share the same live workflow."
        href="/control"
      />
    </AgencyWayfindingGroup>
  </div>
</div>

<PerformanceConversionHandoff
  expression="editorial"
  eyebrow={`Put ${product.name} to work`}
  title="Connect this view to one real workflow."
  description="Start with one live task your team still checks by hand. Name who approves it and what record stays afterward."
  steps={ctaItems}
  handoff={{
    owner: `${product.name} operator`,
    authority: `${product.name} production contract`,
    proof: 'Connected workflow receipt',
    state: 'review'
  }}
>
  {#snippet actions()}
    <Button href={primaryHref}>{primaryAction}</Button>
    <Button href={secondaryHref} variant="secondary">{secondaryAction}</Button>
  {/snippet}
</PerformanceConversionHandoff>

<style>
  .control-wayfinding {
    box-sizing: border-box;
    padding: var(--space-performance-lg) var(--space-performance-md);
    background: var(--color-performance-panel, #ffffff);
    color: var(--color-performance-ink, #090909);
  }
  .control-wayfinding__inner {
    width: min(var(--content-width-performance, 85rem), 100%);
    margin-inline: auto;
  }
  .control-wayfinding__inner :global(.agency-wayfinding-group) { max-width: 42rem; }
  .governance-product-artifact {
    display: grid;
    justify-items: center;
    margin-bottom: 0.95rem;
    padding: 1.1rem;
    border: 1px solid var(--color-performance-line, #d7d7d2);
    border-radius: var(--radius-performance-sm, 4px);
    background: var(--color-performance-panel, #ffffff);
  }
</style>
