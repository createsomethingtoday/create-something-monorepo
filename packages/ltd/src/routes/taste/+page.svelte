<script lang="ts">
  import type { PageData } from './$types';
  import ImageLightbox from '$lib/components/taste/ImageLightbox.svelte';
  import {
    Button,
    PerformanceCardGrid,
    PerformanceConversionHandoff,
    PerformanceMetadataRail,
    PerformanceNarrativeStage,
    PerformancePageSection,
    SEO,
    type PerformanceCardItem,
    type PerformanceCtaItem,
    type PerformanceMetadataGroup,
    type PerformanceNarrativeScene
  } from '@create-something/canon';

  let { data }: { data: PageData } = $props();

  // Lightbox state
  let selectedImageIndex = $state(-1);
  let isLightboxOpen = $derived(selectedImageIndex >= 0);

  function openLightbox(index: number) {
    selectedImageIndex = index;
  }

  function closeLightbox() {
    selectedImageIndex = -1;
  }

  function navigateLightbox(index: number) {
    selectedImageIndex = index;
  }

  const sourceGroups = $derived([
    {
      label: 'CREATE SOMETHING',
      channels: data.channels.filter((channel) => channel.isPrimary)
    },
    {
      label: 'External',
      channels: data.channels.filter((channel) => !channel.isPrimary)
    }
  ]);

  // Format date for display
  function formatDate(dateValue: string | number | null): string {
    if (dateValue === null) return 'Not recorded';
    const date =
      typeof dateValue === 'number'
        ? new Date(dateValue < 1_000_000_000_000 ? dateValue * 1000 : dateValue)
        : new Date(dateValue);
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  }

  const tasteMetadataGroups = $derived<PerformanceMetadataGroup[]>([
    {
      title: 'Current corpus',
      items: [
        { label: 'Examples', value: String(data.stats.examples) },
        { label: 'Resources', value: String(data.stats.resources) },
        { label: 'Last sync', value: formatDate(data.stats.lastSync) }
      ]
    },
    {
      title: 'Reading path',
      items: [
        {
          label: 'Next action',
          value: 'Inspect taste pattern',
          href: '/taste/insights'
        },
        {
          label: 'Source',
          value: 'Are.na channels',
          href: 'https://www.are.na/create-something'
        }
      ]
    }
  ]);

  const tasteEvidenceGroups = $derived<PerformanceMetadataGroup[]>([
    {
      title: 'Observed corpus',
      items: [
        { label: 'Examples', value: String(data.stats.examples) },
        { label: 'Resources', value: String(data.stats.resources) },
        { label: 'Last sync', value: formatDate(data.stats.lastSync) }
      ]
    },
    {
      title: 'System posture',
      items: [
        { label: 'Agent context', value: 'Active', href: '/llm.txt' },
        { label: 'Context API', value: 'Active', href: '/api/taste/context' },
        { label: 'Performance Lab', value: 'Required', href: '/standards' },
        { label: 'Rule updates', value: 'Human-reviewed' }
      ]
    }
  ]);

  const performanceLoopGroups: PerformanceMetadataGroup[] = [
    {
      title: 'Reference',
      items: [
        { label: 'House system', value: 'Performance Lab', href: '/standards' },
        { label: 'Local standard', value: 'Performance Lab UI', href: '/standards' }
      ]
    },
    {
      title: 'Review gate',
      items: [
        { label: 'Feed discovery', value: 'Proposal only' },
        { label: 'Review surface', value: 'Agent and mobile first' },
        { label: 'Copy rule', value: 'Plain, direct, takeaway first' },
        { label: 'Design rule', value: 'Light, legible, proof nearby' }
      ]
    }
  ];

  const sampleTasteSystemGroups: PerformanceMetadataGroup[] = [
    {
      title: 'Input',
      items: [
        { label: 'Client sources', value: 'product, brand, competitors' },
        { label: 'Corpus', value: 'references and examples' }
      ]
    },
    {
      title: 'Output',
      items: [
        { label: 'Principles', value: 'plain decision language' },
        { label: 'Standards', value: 'agent-ready context pack' },
        { label: 'Implementation', value: 'site, product, workflow' }
      ]
    }
  ];

  const tasteSystemCards: PerformanceCardItem[] = [
    {
      eyebrow: '01',
      icon: 'folder',
      title: 'Reference corpus',
      detail: 'Gather the visual, product, and workflow examples that already show what good looks like.'
    },
    {
      eyebrow: '02',
      icon: 'search',
      title: 'Taste principles',
      detail: 'Distill the references into repeatable calls on restraint, hierarchy, pacing, and proof.'
    },
    {
      eyebrow: '03',
      icon: 'document',
      title: 'Reusable standards',
      detail: 'Turn unwritten intuition into documents a designer, engineer, or model can follow without guessing.'
    },
    {
      eyebrow: '04',
      icon: 'settings',
      title: 'Implementation direction',
      detail: 'Apply those rules to live pages, product interfaces, copy, and daily delivery.'
    }
  ];

  const tasteEvidenceCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Surface',
      icon: 'folder',
      title: 'Gallery reads live sync',
      detail: '/taste renders synced D1 examples and resources from the arena-taste corpus.',
      href: '#taste-operating-story-sources'
    },
    {
      eyebrow: 'Context',
      icon: 'document',
      title: 'Corpus feeds agents',
      detail: '/llm.txt and /api/taste/context expose principles, source channels, and token mappings.',
      href: '/api/taste/context'
    },
    {
      eyebrow: 'Canon',
      icon: 'settings',
      title: 'References shape standards',
      detail: 'The context maps Rams, Swiss design, motion, and restraint into shared Canon rules.'
    },
    {
      eyebrow: 'Limit',
      icon: 'warning',
      title: 'Sync updates records, not rules',
      detail: 'Scheduled sync refreshes reference records. Operators still approve every change to Canon or product standards.'
    }
  ];

  const performanceLoopCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Observe',
      icon: 'search',
      title: 'Scan the feed for clear signals',
      detail: 'Use Are.na discovery to flag references with literal offers, calm layouts, visible proof, and clear actions.'
    },
    {
      eyebrow: 'Translate',
      icon: 'settings',
      title: 'Map patterns into Canon',
      detail: 'Translate working patterns into Canon tokens for light surfaces, crisp borders, compact navigation, and clear hierarchy.'
    },
    {
      eyebrow: 'Audit',
      icon: 'check',
      title: 'Review from a phone',
      detail: 'Approve, reject, or redirect a proposal from a phone while the agent holds the full diff.'
    },
    {
      eyebrow: 'Improve',
      icon: 'arrow-right',
      title: 'Ship only what passes',
      detail: 'Propose visual and copy edits from reviewed references, then promote changes through normal checks and human approval.'
    }
  ];

  const principleCards: PerformanceCardItem[] = [
    {
      title: 'Negative space',
      detail: 'Leave room around the work. Empty space does half the explaining.'
    },
    {
      title: 'Monochrome first',
      detail: 'Reserve color for state and signal, never habit.'
    },
    {
      title: 'Typography as structure',
      detail: 'Let size, weight, and spacing build the hierarchy before reaching for boxes.'
    },
    {
      title: 'Purposeful motion',
      detail: 'Move elements to clarify state, not for spectacle.'
    }
  ];

  const businessCtaItems: PerformanceCtaItem[] = [
    {
      label: 'Audit',
      icon: 'search',
      title: 'Gather the real signals',
      detail: 'Pull your strongest internal work, outside references, and competitor benchmarks into one inspectable corpus.'
    },
    {
      label: 'System',
      icon: 'document',
      title: 'Write down the judgment',
      detail: 'Turn the corpus into clear principles, source rules, and concrete review criteria.'
    },
    {
      label: 'Deploy',
      icon: 'arrow-right',
      title: 'Put it to work',
      detail: 'Feed the standards into your site, product UI, content, and daily agent context.'
    }
  ];

  const tasteScenes: PerformanceNarrativeScene[] = [
    {
      id: 'system',
      label: 'System',
      summary: 'Corpus to standard',
      title: 'Turn curation into an operating standard.',
      detail: 'Follow references from a pinned Are.na block to a team deliverable, live agent context, and human-reviewed updates.',
      tone: 'allow',
      evidence: ['Reference corpus', 'Agent context', 'Reviewed updates']
    },
    {
      id: 'sources',
      label: 'Sources',
      summary: 'Primary + external',
      title: 'Show where the judgment comes from.',
      detail: 'Public source channels keep every design call tied to human-curated work instead of unnamed preference.',
      tone: 'review',
      receipts: ['CREATE SOMETHING channels', 'External discovery channels']
    },
    {
      id: 'references',
      label: 'References',
      summary: 'Images + resources',
      title: 'Browse the full archive in context.',
      detail: 'Saved images and reading links stay one click away without burying the explanation under a wall of thumbnails.',
      tone: 'neutral',
      receipts: ['Curated images', 'Reading links', 'Source metadata']
    },
    {
      id: 'principles',
      label: 'Principles',
      summary: 'Derived judgment',
      title: 'Name what the corpus teaches.',
      detail: 'Turn a stack of examples into four clear rules for space, color, type, and motion.',
      tone: 'neutral',
      evidence: ['Negative space', 'Monochrome first', 'Typography as structure', 'Purposeful motion']
    }
  ];
</script>

<SEO
  title="Taste pattern"
  description="Visual references, source channels, and derived principles that turn CREATE SOMETHING taste from a shrug into an inspectable standard."
  keywords="minimalist design, visual references, design inspiration, Dieter Rams, Swiss design, Canon, Are.na curation"
  propertyName="ltd"
  breadcrumbs={[
    { name: 'Home', url: 'https://createsomething.ltd' },
    { name: 'Taste', url: 'https://createsomething.ltd/taste' }
  ]}
/>

<PerformancePageSection
  class="taste-hero"
  variant="hero"
  layout="split"
  titleLevel="h1"
  eyebrow="Visual reference"
  title="Make taste inspectable."
  description="Most teams talk about taste like weather. We collect references on Are.na, list the source channels, and write down the rules so humans and agents can argue from evidence."
>
  {#snippet actions()}
    <Button href="/taste/insights">Inspect the pattern</Button>
    <Button href="#taste-operating-story-sources" variant="secondary">View sources</Button>
  {/snippet}

  {#snippet aside()}
    <PerformanceMetadataRail
      eyebrow="Proof rail"
      title="Taste reference state"
      description="Tracked like a bibliography, not a private hunch."
      groups={tasteMetadataGroups}
      tags={['human curation', 'source channels', 'derived principles']}
      ariaLabel="Taste reference metadata"
    />
  {/snippet}
</PerformancePageSection>

<PerformanceNarrativeStage
  id="taste-operating-story"
  eyebrow="Taste system"
  title="Collect. Inspect. Translate."
  description="Follow the chain in one place: where references come from, what sits in the archive, and which rules we derive."
  scenes={tasteScenes}
  ariaLabel="Taste system evidence path"
>
  {#snippet artifact(scene: PerformanceNarrativeScene)}
    <div class="taste-scene-artifact">
      {#if scene.id === 'system'}
<PerformancePageSection
  id="taste-system"
  variant="white"
  layout="split"
  eyebrow="Taste system"
  title="Turn taste into standards a team can use."
  description="A folder of screenshots won't keep generated UI on brand. TASTE turns curated references into written standards, creative direction, and machine-readable context for product work."
>
  {#snippet actions()}
    <Button href="https://createsomething.agency/practice?source=ltd&intent=taste-system">Build a taste system</Button>
    <Button href="#taste-operating-story-sources" variant="secondary">Inspect the corpus</Button>
  {/snippet}

  {#snippet aside()}
    <PerformanceMetadataRail
      eyebrow="Deliverable"
      title="Taste system report"
      description="Readable by founders, designers, and models."
      groups={sampleTasteSystemGroups}
      tags={['reference corpus', 'decision standards', 'implementation']}
      ariaLabel="Taste system deliverable metadata"
    />
  {/snippet}

  {#snippet after()}
    <PerformanceCardGrid
      items={tasteSystemCards}
      columns={4}
      density="compact"
      ariaLabel="Taste system workflow"
    />
  {/snippet}
</PerformancePageSection>

<PerformancePageSection
  id="taste-evidence"
  variant="soft"
  layout="split"
  eyebrow="Operating evidence"
  title="What TASTE actually runs today."
  description="TASTE feeds this public gallery, the agent context endpoints, and the Canon vocabulary. Scheduled sync refreshes references from Are.na, but it does not rewrite standards or ship code without human review."
>
  {#snippet actions()}
    <Button href="/llm.txt">Read agent context</Button>
    <Button href="/api/taste/context" variant="secondary">Inspect context API</Button>
  {/snippet}

  {#snippet aside()}
    <PerformanceMetadataRail
      eyebrow="Observed"
      title="Current system state"
      description="Live counts and verified limits from the current corpus."
      groups={tasteEvidenceGroups}
      tags={['active context', 'scheduled sync', 'human-reviewed']}
      ariaLabel="Taste system evidence metadata"
    />
  {/snippet}

  {#snippet after()}
    <PerformanceCardGrid
      items={tasteEvidenceCards}
      columns={4}
      density="compact"
      ariaLabel="Taste operating evidence"
    />
  {/snippet}
</PerformancePageSection>

<PerformancePageSection
  id="performance-loop"
  variant="white"
  layout="split"
  eyebrow="Review loop"
  title="Keep Performance Lab sharp."
  description="Inspiration boards gather dust unless they meet live pages. This review loop compares CREATE SOMETHING pages against Performance Lab, maps useful patterns into Canon, and routes proposed edits through human approval."
>
  {#snippet actions()}
    <Button href="/standards">Read the standard</Button>
    <Button href="/taste/insights" variant="secondary">Inspect signals</Button>
  {/snippet}

  {#snippet aside()}
    <PerformanceMetadataRail
      eyebrow="Review loop"
      title="Performance Lab benchmark"
      description="How references become reviewed edits for pages, products, and agent output."
      groups={performanceLoopGroups}
      tags={['performance language', 'owned canon', 'reviewed corrections']}
      ariaLabel="Performance Lab loop metadata"
    />
  {/snippet}

  {#snippet after()}
    <PerformanceCardGrid
      items={performanceLoopCards}
      columns={4}
      density="compact"
      ariaLabel="Performance Lab continuous improvement loop"
    />
  {/snippet}
</PerformancePageSection>

      {:else if scene.id === 'sources'}

<!-- Source Channels -->
<section class="channels-section" id="source-channels">
  <div class="max-w-7xl mx-auto px-6">
    <h2 class="section-title">Source Channels</h2>

    <div class="channels-grid">
      {#each sourceGroups as group}
        <div class="channel-group">
          <h3 class="group-label">{group.label}</h3>
          {#each group.channels as channel}
          <a
            href={channel.isPrimary
              ? `https://www.are.na/create-something/${channel.slug}`
              : `https://www.are.na/search/${channel.slug}`}
            target="_blank"
            rel="noopener"
            class="channel-card"
            class:primary={channel.isPrimary}
          >
            <span class="channel-name">{channel.name}</span>
            <span class="channel-desc">{channel.description}</span>
          </a>
          {/each}
        </div>
      {/each}
    </div>
  </div>
</section>

      {:else if scene.id === 'references'}

<!-- Visual Examples Gallery -->
{#if data.examples && data.examples.length > 0}
  <section class="gallery-section">
    <div class="max-w-7xl mx-auto px-6">
      <h2 class="section-title">Visual References</h2>
      <p class="section-subtitle">{data.examples.length} curated images pulled from Are.na</p>

      <div class="masonry-grid">
        {#each data.examples as example, index}
          <button
            class="example-card"
            onclick={() => openLightbox(index)}
            aria-label={example.title ? `Open ${example.title} reference` : 'Open visual reference'}
          >
            {#if example.image_url}
              <img
                src={example.image_url}
                alt={example.title || 'Visual reference'}
                class="example-img"
                loading="lazy"
              />
            {/if}
            <div class="example-overlay">
              <div class="example-info">
                {#if example.title}
                  <p class="example-title">{example.title}</p>
                {/if}
                {#if example.year}
                  <p class="example-year">{example.year}</p>
                {/if}
              </div>
            </div>
          </button>
        {/each}
      </div>
    </div>
  </section>
{/if}

<!-- Resources -->
{#if data.resources && data.resources.length > 0}
  <section class="resources-section">
    <div class="max-w-4xl mx-auto px-6">
      <h2 class="section-title">Resources</h2>
      <p class="section-subtitle">Links, essays, and references that earned a spot on the shelf</p>

      <div class="resources-list">
        {#each data.resources as resource}
          <div class="resource-card">
            <div class="resource-content">
              {#if resource.type}
                <span class="resource-type">{resource.type}</span>
              {/if}
              <h4 class="resource-title">{resource.title}</h4>
              {#if resource.description}
                <p class="resource-desc">{resource.description}</p>
              {/if}
            </div>
            {#if resource.url}
              <a href={resource.url} target="_blank" rel="noopener" class="resource-link">
                Visit source
              </a>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  </section>
{/if}

      {:else}

<PerformancePageSection
  variant="soft"
  eyebrow="Derived principles"
  title="What the corpus teaches."
  description="Taste isn't copying your favorite screenshot. References point at the rule; your own build has to earn it."
>
  {#snippet after()}
    <PerformanceCardGrid
      items={principleCards}
      columns={4}
      density="compact"
      ariaLabel="Derived taste principles"
    />
  {/snippet}
</PerformancePageSection>

      {/if}
    </div>
  {/snippet}
</PerformanceNarrativeStage>

<PerformanceConversionHandoff
  eyebrow="Taste system sprint"
  title="Build a taste system your team and models can follow."
  description="Turn scattered bookmarks into written rules for pages, product interfaces, copy, and AI-assisted work."
  steps={businessCtaItems}
  handoff={{ owner: 'Design owner', authority: 'Approved taste corpus', proof: 'References + implementation criteria', state: 'review' }}
>
  {#snippet actions()}
    <Button href="https://createsomething.agency/practice?source=ltd&intent=taste-system">Start a taste system</Button>
    <Button href="https://www.are.na/create-something" variant="secondary">Browse the source channel</Button>
  {/snippet}
</PerformanceConversionHandoff>

<!-- Image Lightbox -->
{#if data.examples && data.examples.length > 0}
  <ImageLightbox
    images={data.examples}
    currentIndex={selectedImageIndex}
    isOpen={isLightboxOpen}
    onClose={closeLightbox}
    onNavigate={navigateLightbox}
  />
{/if}

<style>
  .taste-scene-artifact {
    min-width: 0;
    overflow: hidden;
  }

  /* Channels */
  .channels-section {
    padding: var(--space-performance-lg) 0;
    scroll-margin-top: 5.25rem;
  }

  .section-title {
    font-size: var(--text-performance-h2);
    font-weight: 700;
    margin-bottom: var(--space-performance-md);
  }

  .channels-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-performance-lg);
  }

  @media (max-width: 768px) {
    .channels-grid {
      grid-template-columns: 1fr;
    }
  }

  .channel-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-performance-sm);
  }

  .group-label {
    font-size: var(--text-performance-caption);
    text-transform: uppercase;
    letter-spacing: 0;
    color: var(--color-performance-fg-muted);
    margin-bottom: var(--space-performance-xs);
  }

  .channel-card {
    display: flex;
    flex-direction: column;
    min-height: 5.25rem;
    padding: var(--space-performance-sm);
    border: 1px solid var(--color-performance-line, #d7d7d2);
    border-radius: var(--radius-performance-sm, 4px);
    background: var(--color-performance-panel, #ffffff);
    transition:
      border-color var(--duration-performance-micro) var(--ease-performance-standard),
      background var(--duration-performance-micro) var(--ease-performance-standard);
    text-decoration: none;
  }

  .channel-card:hover {
    border-color: var(--color-performance-border-emphasis);
    background: var(--color-performance-paper, #f3f3f0);
  }

  .channel-card.primary {
    border-color: var(--color-performance-border-emphasis);
  }

  .channel-name {
    font-size: var(--text-performance-body);
    font-weight: 500;
    color: var(--color-performance-fg-primary);
    overflow-wrap: anywhere;
  }

  .channel-desc {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
    margin-top: 0.25rem;
    overflow-wrap: anywhere;
  }

  /* Gallery */
  .gallery-section {
    padding: var(--space-performance-lg) 0;
  }

  .section-subtitle {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
    margin-bottom: var(--space-performance-md);
  }

  .masonry-grid {
    column-count: 2;
    column-gap: 1rem;
  }

  @media (min-width: 768px) {
    .masonry-grid {
      column-count: 3;
    }
  }

  @media (min-width: 1024px) {
    .masonry-grid {
      column-count: 4;
    }
  }

  .example-card {
    position: relative;
    overflow: hidden;
    border: 1px solid var(--color-performance-line, #d7d7d2);
    border-radius: var(--radius-performance-sm, 4px);
    background: var(--color-performance-panel, #ffffff);
    margin-bottom: 1rem;
    break-inside: avoid;
    /* Reset button styles */
    padding: 0;
    font: inherit;
    color: inherit;
    cursor: pointer;
    text-align: left;
    width: 100%;
    display: block;
    transition: border-color var(--duration-performance-micro) var(--ease-performance-standard);
  }

  .example-card:focus-visible {
    outline: 2px solid var(--color-performance-focus);
    outline-offset: 2px;
  }

  .example-img {
    width: 100%;
    height: auto;
    display: block;
    transition: transform var(--duration-performance-standard) var(--ease-performance-standard);
  }

  .example-card:hover .example-img {
    transform: scale(1.05);
  }

  .example-overlay {
    position: absolute;
    inset: 0;
    background: rgba(10, 14, 25, 0.68);
    opacity: 0;
    transition: opacity var(--duration-performance-standard) var(--ease-performance-standard);
  }

  .example-card:hover .example-overlay {
    opacity: 1;
  }

  .example-info {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    padding: var(--space-performance-sm);
  }

  .example-title {
    font-size: var(--text-performance-body-sm);
    font-weight: 500;
    color: var(--color-performance-fg-primary);
    display: -webkit-box;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .example-year {
    font-size: var(--text-performance-caption);
    color: var(--color-performance-fg-tertiary);
    margin-top: 0.25rem;
  }

  /* Resources */
  .resources-section {
    padding: var(--space-performance-lg) 0;
  }

  .resources-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-performance-sm);
  }

  .resource-card {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-performance-sm);
    padding: var(--space-performance-sm);
    border: 1px solid var(--color-performance-line, #d7d7d2);
    border-radius: var(--radius-performance-sm, 4px);
    background: var(--color-performance-panel, #ffffff);
  }

  .resource-content {
    flex: 1;
    min-width: 0;
  }

  .resource-type {
    font-size: var(--text-performance-caption);
    text-transform: uppercase;
    letter-spacing: 0;
    color: var(--color-performance-fg-muted);
    display: block;
    margin-bottom: 0.25rem;
  }

  .resource-title {
    font-size: var(--text-performance-body-lg);
    font-weight: 600;
    color: var(--color-performance-fg-primary);
    margin-bottom: 0.25rem;
    overflow-wrap: anywhere;
  }

  .resource-desc {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
    overflow-wrap: anywhere;
  }

  .resource-link {
    font-size: var(--text-performance-body-sm);
    font-weight: 500;
    color: var(--color-performance-fg-primary);
    text-decoration: none;
    white-space: nowrap;
    transition: color var(--duration-performance-micro) var(--ease-performance-standard);
  }

  .resource-link:hover {
    color: var(--color-performance-signal, #315cff);
  }

  @media (max-width: 640px) {
    :global(.taste-hero .clear-page-section__actions) {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.55rem;
    }

    :global(.taste-hero .clear-page-section__actions .btn) {
      width: auto;
      min-width: 0;
      padding-inline: 0.65rem;
      font-size: 0.9rem;
      white-space: normal;
    }

    .channels-section,
    .gallery-section,
    .resources-section {
      padding: var(--space-performance-md) 0;
    }

    .section-title {
      font-size: clamp(1.65rem, 11vw, var(--text-performance-h2));
      line-height: 1.08;
    }

    .masonry-grid {
      column-count: 1;
    }

    .resource-card {
      display: grid;
      gap: var(--space-performance-xs);
    }

    .resource-link {
      width: fit-content;
      white-space: normal;
    }
  }
</style>
