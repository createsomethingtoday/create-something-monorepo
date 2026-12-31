<script lang="ts">
  import PerformanceCampaignOpening from '$lib/components/AgencyMeasuredOpening.svelte';
  import CatoProjectTour from '$lib/components/CatoProjectTour.svelte';
  import AgencyRecordedWork from '$lib/components/AgencyRecordedWork.svelte';
  import {
    IsometricIllustration,
    Button,
    PerformanceConversionHandoff,
    PerformanceNarrativeStage,
    SEO,
    type PerformanceNarrativeScene
  } from '@create-something/canon';
  import {
    listGovernanceProducts,
    type GovernanceProduct
  } from '@create-something/canon/governance';
  import { products, type Product } from '$lib/data/services';
  import AgencyPerformanceReadback from '$lib/components/AgencyPerformanceReadback.svelte';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';
  import { PUBLIC_PRODUCT_SEQUENCE, getPublicProduct } from '$lib/data/productFamily';
  import { filmStories } from '$lib/data/filmStories';
  import { PUBLIC_PRICING } from '$lib/data/publicPricing';
  import AgencyWayfindingSign from '$lib/components/AgencyWayfindingSign.svelte';
  import AgencyPathChoices from '$lib/components/AgencyPathChoices.svelte';

  // Approved concept art belongs only to this opening; recorded work remains evidence.
  const productsHero = {
    src: '/images/canon-agency-v1/products-hero-20261116.webp',
    aspectRatio: 1670 / 941,
    position: 'right bottom',
    description: 'Concept illustration: felt Canon presents three pale oak workflow modules for mapping, building and operating agreed work.'
  };

  type ProductSurfaceKind = 'signal' | 'decision' | 'proof';

  const familyProducts = PUBLIC_PRODUCT_SEQUENCE.map(getPublicProduct);
  const featured = products.filter((product) => product.category === 'featured');
  const governanceProducts = listGovernanceProducts();
  const productSurfaceItems: Array<{
    kind?: ProductSurfaceKind;
    label: string;
    title: string;
    detail: string;
    href: string;
  }> = governanceProducts
    .filter((product) => product.id !== 'atlas')
    .map((product) => ({
      kind: miniArtifactKind(product),
      label: product.name,
      title: surfaceTitle(product),
      detail: product.description,
      href: `/products/${product.id}`
    }));

  const productScenes: PerformanceNarrativeScene[] = [
    {
      id: 'map',
      label: 'Map the workflow',
      summary: 'Define',
      title: 'Write down the unspoken steps first.',
      detail: `Before anyone writes a prompt, map who actually touches the work. Map starts with a ${PUBLIC_PRICING.map.publicStarterLabel}. Its separate account workspace adds versions, review, sharing, export, and Build handoff (${PUBLIC_PRICING.map.workspaceLabel}).`,
      tone: 'neutral',
      evidence: [
        'Living typed definition',
        'Useful before or after build',
        'Included with Control'
      ],
      receipts: [PUBLIC_PRICING.map.publicStarterLabel, getPublicProduct('map').accessLabel],
      actions: [{ label: 'Explore Map', href: getPublicProduct('map').route }]
    },
    {
      id: 'build',
      label: 'Build the approved system',
      summary: 'Connect',
      title: 'Ship the agreed plan as software you own.',
      detail:
        'Build turns an approved map into working code, connected tools, permission gates, tests, and documentation your team keeps.',
      tone: 'review',
      evidence: ['Approved definition', 'Connected implementation', 'Operating handoff'],
      receipts: ['Scoped service', getPublicProduct('build').accessLabel],
      actions: [{ label: 'Explore Build', href: getPublicProduct('build').route }]
    },
    {
      id: 'control',
      label: 'Control live operation',
      summary: 'Operate',
      title: 'Watch the live run. Hold the risky calls.',
      detail:
        'Control is our governed operating product for post-launch work. Control includes Map and keeps delegated runs inside clear authority, approval, evidence, and recovery limits.',
      tone: 'allow',
      evidence: ['Signal catches change', 'Decision holds approvals', 'Proof keeps the undo'],
      receipts: ['Map included', getPublicProduct('control').accessLabel],
      actions: [{ label: 'Explore Control', href: getPublicProduct('control').route }]
    }
  ];

  const faqItems = [
    {
      question: 'What counts as proof?',
      answer:
        'Proof means real delivery records, working tools, and client builds rather than slideware. Each record shows what arrived, who decided, what changed, what stayed private, and what still needs a human owner.'
    },
    {
      question: 'Why are Ground and Loom MCP on this page?',
      answer:
        'Ground refuses to let an agent claim code is duplicate or dead until it checks the files. Loom MCP shows how we tracked checkpoints and handoffs on long agent runs before moving coordination to Linear.'
    },
    {
      question: 'How does proof turn into a client workflow?',
      answer:
        'Paid work brings those same habits to your tools. You get narrow permissions, explicit approval states, blocked-run receipts, and a view your team can audit.'
    }
  ];

  function productCard(product: Product) {
    return {
      label: product.badge ?? product.category ?? 'Proof',
      title: product.title,
      detail: product.description,
      href: product.href ?? '/field-reports',
      receipt: product.npmPackage ?? product.timeline
    };
  }

  function miniArtifactKind(product: GovernanceProduct): ProductSurfaceKind | undefined {
    if (product.id === 'signal' || product.id === 'decision' || product.id === 'proof') {
      return product.id;
    }
    return undefined;
  }

  function surfaceTitle(product: GovernanceProduct): string {
    if (product.id === 'signal') return 'Catch incoming change';
    if (product.id === 'decision') return 'Route human judgment';
    return 'Keep the record';
  }

  function familyPoints(index: number) {
    if (index === 0)
      return [
        PUBLIC_PRICING.map.publicStarterLabel,
        PUBLIC_PRICING.map.workspaceLabel,
        'Included with Control'
      ];
    if (index === 1) return ['Scoped implementation', 'Owned system', 'Verified handoff'];
    return ['Inbox / Map / Proof', 'Human approvals', 'Recurring review'];
  }
</script>

<SEO
  title="Services & tools | CREATE SOMETHING .agency"
  description="Three clear ways to work with us instead of an opaque retainer. Sketch workflows with Map, ship agreed software with Build, and manage live runs with Control."
  keywords="workflow mapping subscription, AI workflow control, governed execution, workflow implementation service, operator surfaces"
  ogImage="/og-image.png"
  propertyName="agency"
  {faqItems}
/>

<div id="products-opening" class="products-opening">
<PerformanceCampaignOpening
  background={productsHero}
  eyebrow="Services & tools"
  expression="editorial"
  title="Three ways to work together."
  lede="Most AI projects start by wiring cables and hoping the fuse holds. Map draws the circuit first. Build ships the agreed software. Control oversees the live system with approvals and records. Deliverable ownership follows your agreement, and reusable provider tools remain licensed for continued use. Your team keeps approval authority."
  density="compact"
>
  {#snippet actions()}
    <Button href="#capabilities">Inspect the work</Button>
  {/snippet}
</PerformanceCampaignOpening>

</div>

<AgencyRecordedWork id="product-recorded-work" title="Start with the actual work." />

<div class="products-paths"><AgencyPathChoices label="Choose a product path" /></div>
<section id="capabilities" class="capabilities" aria-labelledby="capabilities-title">
  <p>Apps, workflows & agents</p><h2 id="capabilities-title">Look inside what your team actually keeps.</h2>
  <p>Real builds and clearly labeled storyboards sit below so you can judge the work directly. For your Build, we agree upfront on the code, instructions, tests, and handoff your team will own. We also define what agents may do and where a person approves. Production launch is agreed separately.</p>
  <details class="capacity-note"><summary>Membership capacity and separate costs</summary><p>Membership covers agreed improvements between check-ins. Focused is {PUBLIC_PRICING.membership.focused.label} for one workstream and one milestone each billing month. Team is {PUBLIC_PRICING.membership.team.label} for up to two workstreams and two milestones. Both include two 30-minute check-ins each month. Focused includes two 60-minute remote sessions; Team includes four. Use remote sessions for onboarding, pairing, or troubleshooting. Larger Builds, managed Control, and project costs are separate.</p></details>
  <CatoProjectTour />
  {#each filmStories as story}
    <article><div><h3>{story.name}</h3><p>{story.desc}</p><p class="deliverable">What you keep: {story.deliver}</p><p class="evidence-status">{story.status}</p><p class="evidence-proof">{story.proof}</p></div>
      <div class="capability-links"><a href={story.id === 'webflow' ? '#cato-tour' : `/?film=${story.id}#work`}>{story.id === 'webflow' ? 'Explore the annotated tour →' : 'Watch the story →'}</a><a href={story.source}>{story.sourceLabel} ↗</a><a href={agencyCoreMessaging.membershipInquiryHref}>Discuss this work →</a></div>
    </article>
  {/each}
  <AgencyWayfindingSign kind="map" label="Compare Map, Build, and Control" href="#choose-product" direction="down" />
</section>

<PerformanceNarrativeStage
  id="choose-product"
  eyebrow="Ways to work together"
  title="How we work together."
  description="Technical support membership covers scoped improvements and team learning. Map and Control are subscriptions. Build is quoted for the agreed project. Control includes Map plus the views for incoming work, approvals, and results."
  scenes={productScenes}
  ariaLabel="Choose a CREATE SOMETHING product path"
>
  {#snippet artifact(_scene, index)}
    {@const product = familyProducts[index]}
    <article class="product-choice" data-product={product.id}>
      <div class="product-choice__identity">
        <span
          >{product.kind === 'subscription'
            ? product.id === 'map'
              ? 'Public starter + account workspace'
              : 'Standalone subscription'
            : 'Implementation service'}</span
        >
        <strong>{product.name}</strong>
        <p>{product.customerJob}</p>
        <small>{product.accessLabel}</small>
        {#if product.id === 'map'}
          <p><strong>Availability:</strong> Try the browser-local starter now. We publish separate account workspace pricing at launch. Opening the workspace does not start a subscription.</p>
        {:else if product.id === 'build'}
          <p><strong>Requirements:</strong> Build is scoped and quoted separately. Agree on the workflow, deliverables, and acceptance checks before work begins. Production launch is agreed separately.</p>
        {:else}
          <p><strong>Requirements:</strong> Managed Control starts after launch for one agreed live environment. Scope, access, response times, and activation require a separate agreement.</p>
        {/if}
      </div>
      <ul>
        {#each familyPoints(index) as point}<li>{point}</li>{/each}
      </ul>
    </article>

    {#if product.id === 'control'}
      <div class="control-surfaces" aria-label="Operator surfaces included in Control">
        {#each productSurfaceItems as item}
          <a href={item.href}>
            <span>{item.label}</span>
            {#if item.kind}
              <div class="control-surface-icon" data-icon={item.kind}>
                <IsometricIllustration kind={item.kind === 'decision' ? 'approve' : item.kind === 'proof' ? 'verify' : 'operate'} size="100%" />
              </div>
            {/if}
            <strong>{item.title}</strong>
            <p>{item.detail}</p>
          </a>
        {/each}
      </div>
    {/if}
  {/snippet}
</PerformanceNarrativeStage>

<AgencyPerformanceReadback embedded={true} wayfinding />

<section class="product-proof-shelf" aria-labelledby="product-proof-title">
  <div class="product-proof-shelf__heading">
    <div>
      <span>Technical proof</span>
      <h2 id="product-proof-title">Tools we run on our own work.</h2>
    </div>
    <p>
      These open and archived tools are evidence, not extra products to buy. Ground forces agents to
      check real files before claiming code is dead or duplicated. The Loom archive records how we
      logged checkpoints on long runs. Same shop habits, built into Map, Build, and Control.
    </p>
  </div>
  <div class="public-pricing-contract" aria-label="Public source and managed Control pricing">
    <a href={PUBLIC_PRICING.publicSource.contractUrl}>
      <span>Supported public source</span>
      <strong>{PUBLIC_PRICING.publicSource.label}</strong>
      <small>Allowlisted source distribution and two Pi packages</small>
    </a>
    <a href="/control">
      <span>Managed Control</span>
      <strong>{PUBLIC_PRICING.managedControl.label}</strong>
      <small>One standard-risk managed production environment after launch</small>
    </a>
  </div>
  <div class="proof-chooser" aria-label="Public product proof">
    <a href="/scopefield">
      <span>Mac public beta</span>
      <strong>Scopefield</strong>
      <p>A Mac browser with a collapsible Page workspace built around explicit human control, not invisible automation.</p>
      <small>Apple Silicon · macOS 13+ · Review beta limits</small>
    </a>
    {#each featured.map(productCard) as item}
      <a href={item.href}>
        <span>{item.label}</span>
        <strong>{item.title}</strong>
        <p>{item.detail}</p>
        <small>{item.receipt}</small>
      </a>
    {/each}
  </div>
</section>

<PerformanceConversionHandoff
  expression="editorial"
  eyebrow="Pick one stubborn task"
  title="Start with the job someone still double-checks by hand."
  description="Use Map to sketch it, Build to ship it, or Control to run it live with human approvals and records. Control includes Map."
  handoff={{
    owner: 'Workflow owner',
    authority: 'Human approval',
    proof: 'Map + state + receipt',
    state: 'ready'
  }}
>
  {#snippet actions()}
    <Button href={agencyCoreMessaging.selfMapHref}>{agencyCoreMessaging.selfMapLabel}</Button>
    <Button href={agencyCoreMessaging.workflowMappingSessionHref} variant="secondary">
      {agencyCoreMessaging.bookMappingSessionLabel}
    </Button>
  {/snippet}
</PerformanceConversionHandoff>

<style>
  .capacity-note { margin-block: var(--space-performance-md); border-block: 1px solid var(--color-performance-shell-border-default); }
  .capacity-note summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; font-size: var(--text-performance-body-sm); }
  .capacity-note summary:focus-visible { outline: 2px solid currentColor; outline-offset: 4px; }
  .capacity-note p { line-height: 1.65; font-size: var(--text-performance-body-sm); margin-block: var(--space-performance-md); }

  #capabilities { scroll-margin-top: 6rem; }
  .products-opening { background: var(--color-performance-mode-campaign-surface); color: var(--color-performance-mode-campaign-ink); }
  .products-paths { padding: 0 max(1.25rem, 5vw) var(--space-performance-sm); }
  /* Route-only framing: preserve the approved master and keep live copy clear. */
  #products-opening :global(.performance-campaign-opening),
  #products-opening :global(.canon-scene-lead) {
    --color-performance-paper: #000;
    --color-performance-ink: #f5f5f3;
    --color-performance-muted: #dededb;
    background: #000;
    color: #f5f5f3;
  }
  #products-opening :global(.canon-scene-lead__copy) {
    width: 40%;
    padding: clamp(2rem, 4vw, 4rem) 0 2rem 5vw;
  }
  #products-opening :global(.canon-scene-lead__art::after) { display: none; }
  #products-opening :global(.canon-scene-lead__reserved) { height: 12vw; }
  @media (max-width: 1024px) {
    #products-opening :global(.canon-scene-lead__copy) {
      width: 100%;
      min-height: 0;
      padding: 2rem 5vw 0;
    }
    #products-opening :global(.canon-scene-lead__art) {
      grid-area: 2 / 1;
      height: 65cqw;
      z-index: 0;
    }
    #products-opening :global(.canon-scene-lead__reserved) { height: 65cqw; }
    #products-opening :global(.canon-background-scene) {
      background-size: auto 100%;
      background-position: right bottom;
    }
  }
  @media (max-width: 600px) {
    #products-opening :global(.canon-scene-lead__art),
    #products-opening :global(.canon-scene-lead__reserved) { height: 88cqw; }
  }

.capabilities{padding:80px 7vw;color:var(--color-performance-ink);background:var(--color-performance-paper)}.capabilities>p{max-width:720px;line-height:1.65}.capabilities h2{font:400 clamp(38px,4vw,64px)/1.1 var(--font-performance-editorial)}.capabilities article{display:grid;grid-template-columns:2fr 1fr;gap:5vw;padding:32px 0;border-top:1px solid var(--color-performance-line);margin-top:24px}.capabilities h3{font-size:25px;margin:0 0 14px}.capabilities article p{max-width:650px;line-height:1.65}.capability-links{display:flex;flex-direction:column;justify-content:center;gap:20px}.capability-links a{color:inherit;text-underline-offset:5px}.deliverable{font-size:14px}.evidence-status{margin-top:20px;font:var(--text-performance-operator-label) var(--font-performance-mono);text-transform:uppercase;color:var(--color-performance-muted)}.evidence-proof{font-size:14px;color:var(--color-performance-muted)}@media(max-width:700px){.capabilities article{grid-template-columns:1fr;gap:16px}}

  .product-choice,
  .control-surfaces,
  .proof-chooser {
    min-width: 0;
  }

  .product-choice {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(12rem, 0.65fr);
    gap: 1rem;
    padding: 1rem;
    border: 1px solid var(--color-performance-line, #d7d7d2);
    background: var(--color-performance-panel, #fff);
  }

  .product-choice__identity {
    display: grid;
    gap: 0.5rem;
  }

  .product-choice span,
  .product-choice small,
  .control-surfaces span,
  .proof-chooser span,
  .proof-chooser small {
    font-family: var(--font-performance-mono);
    font-size: 0.68rem;
    text-transform: uppercase;
  }

  .product-choice strong {
    font-family: var(--font-performance-display);
    font-size: clamp(1.45rem, 2vw, 2rem);
    font-weight: var(--font-performance-display-weight);
    letter-spacing: var(--tracking-performance-display);
  }

  .product-choice small {
    width: fit-content;
    padding-top: 0.55rem;
    border-top: 1px solid var(--color-performance-line, #d7d7d2);
    color: var(--color-performance-muted, #5e6268);
  }

  .product-choice p,
  .control-surfaces p,
  .proof-chooser p {
    margin: 0;
    color: var(--color-performance-muted, #5e6268);
    line-height: 1.45;
  }

  .product-choice ul {
    display: grid;
    align-content: start;
    gap: 0.45rem;
    margin: 0;
    padding-left: 1rem;
    color: var(--color-performance-muted, #5e6268);
    font-size: 0.85rem;
  }

  .control-surfaces,
  .proof-chooser {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    border: 1px solid var(--color-performance-line, #d7d7d2);
    border-top: 0;
  }

  .product-proof-shelf {
    padding: clamp(3.5rem, 7vw, 6rem) clamp(1.25rem, 5vw, 6rem);
    border-block: 1px solid var(--color-performance-line, #d7d7d2);
    background: var(--color-performance-panel, #fff);
  }

  .product-proof-shelf__heading,
  .product-proof-shelf > .public-pricing-contract,
  .product-proof-shelf > .proof-chooser {
    width: min(var(--content-width-performance, 85rem), 100%);
    margin-inline: auto;
  }

  .product-proof-shelf__heading {
    display: grid;
    grid-template-columns: minmax(0, 1.1fr) minmax(20rem, 0.9fr);
    align-items: end;
    gap: clamp(2rem, 6vw, 7rem);
    margin-bottom: clamp(2rem, 4vw, 3.5rem);
  }

  .product-proof-shelf__heading span {
    color: var(--color-performance-signal, #0f62fe);
    font-family: var(--font-performance-mono);
    font-size: 0.72rem;
    font-weight: var(--font-performance-semibold, 650);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .product-proof-shelf__heading h2 {
    max-width: 15ch;
    margin: 0.65rem 0 0;
    font-size: clamp(2.5rem, 5vw, 5rem);
    font-weight: var(--font-performance-regular, 400);
    letter-spacing: -0.05em;
    line-height: 0.96;
  }

  .product-proof-shelf__heading p {
    max-width: 40rem;
    margin: 0;
    color: var(--color-performance-muted, #5e6268);
    font-size: clamp(1rem, 1.35vw, 1.2rem);
    line-height: 1.55;
  }

  .public-pricing-contract {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    margin-bottom: 1px;
    border: 1px solid var(--color-performance-line, #d7d7d2);
    background: var(--color-performance-line, #d7d7d2);
  }

  .public-pricing-contract a {
    display: grid;
    gap: 0.55rem;
    padding: clamp(1.25rem, 2.5vw, 2rem);
    background: var(--color-performance-panel, #fff);
    color: var(--color-performance-ink, #090909);
    text-decoration: none;
  }

  .public-pricing-contract a + a {
    border-left: 1px solid var(--color-performance-line, #d7d7d2);
  }

  .public-pricing-contract a:hover {
    background: var(--color-performance-paper, #f3f3f0);
  }

  .public-pricing-contract a:focus-visible {
    outline: 3px solid var(--color-performance-signal, #0057b8);
    outline-offset: -3px;
  }

  .public-pricing-contract span,
  .public-pricing-contract small {
    font-family: var(--font-performance-mono);
    font-size: 0.68rem;
    text-transform: uppercase;
  }

  .public-pricing-contract strong {
    font-family: var(--font-performance-display);
    font-size: clamp(1.75rem, 3vw, 3rem);
    font-weight: var(--font-performance-display-weight);
  }

  .public-pricing-contract small {
    color: var(--color-performance-muted, #5e6268);
    line-height: 1.45;
  }

  .proof-chooser {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    border-top: 1px solid var(--color-performance-line, #d7d7d2);
  }

  .control-surfaces a,
  .proof-chooser a {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.9rem;
    color: inherit;
    text-decoration: none;
  }

  .control-surfaces a + a,
  .proof-chooser a + a {
    border-left: 1px solid var(--color-performance-line, #d7d7d2);
  }

  .control-surfaces a:hover,
  .proof-chooser a:hover {
    background: var(--color-performance-paper, #f3f3f0);
  }

  .control-surfaces a:focus-visible,
  .proof-chooser a:focus-visible {
    outline: 3px solid var(--color-performance-signal, #0057b8);
    outline-offset: -3px;
  }

  .control-surfaces strong,
  .proof-chooser strong {
    font-size: 1rem;
    font-weight: var(--font-performance-semibold);
  }

  .control-surface-icon {
    display: grid;
    align-items: center;
    width: 4.5rem;
    height: 7rem;
    color: var(--color-performance-ink);
  }

  @media (max-width: 48rem) {
    .product-proof-shelf__heading {
      grid-template-columns: 1fr;
      gap: 1.25rem;
    }

    .product-choice {
      grid-template-columns: 1fr;
    }

    .public-pricing-contract {
      grid-template-columns: 1fr;
    }

    .public-pricing-contract a + a {
      border-top: 1px solid var(--color-performance-line, #d7d7d2);
      border-left: 0;
    }

    /* Keep native keyboard focus visible: mandatory horizontal snapping can
       return a partially scrolled focused card to the preceding snap point. */
    .control-surfaces,
    .proof-chooser {
      grid-template-columns: 1fr;
      grid-auto-flow: row;
      grid-auto-columns: auto;
      max-width: 100%;
      overflow-x: visible;
    }

    .control-surfaces a + a,
    .proof-chooser a + a {
      border-top: 1px solid var(--color-performance-line, #d7d7d2);
      border-left: 0;
    }
  }
</style>
