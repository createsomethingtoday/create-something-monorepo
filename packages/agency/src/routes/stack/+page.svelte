<script lang="ts">
  import PerformanceCampaignOpening from '$lib/components/AgencyMeasuredOpening.svelte';
  import PublicHandoffExplorer from '$lib/components/PublicHandoffExplorer.svelte';
  import WorkflowSignalBand from '$lib/components/WorkflowSignalBand.svelte';
  import AgencyIllustratedOpening from '$lib/components/AgencyIllustratedOpening.svelte';
  import AgencyWayfindingSign from '$lib/components/AgencyWayfindingSign.svelte';
  import {
    Button,
    PerformanceCardGrid,
    PerformanceConversionHandoff,
    PerformanceNarrativeStage,
    SEO,
    type PerformanceCardItem,
    type PerformanceCtaItem,
    type PerformanceNarrativeScene
  } from '@create-something/canon';
  import OpenAIQualifications from '$lib/components/OpenAIQualifications.svelte';
  import PublicAtlasStoryCanvas from '$lib/components/PublicAtlasStoryCanvas.svelte';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';

  const journey: PerformanceCardItem[] = [
    {
      eyebrow: '01 Map',
      icon: 'folder',
      title: 'Map',
      detail:
        'List the steps, tools, and owners before anyone opens a prompt. Agree on what AI may touch and how you check the result.'
    },
    {
      eyebrow: '02 Build',
      icon: 'settings',
      title: 'Build',
      detail:
        'Build and test one agreed task against real edge cases. Keep its code, work history, and instructions in one place.'
    },
    {
      eyebrow: '03 Control',
      icon: 'check',
      title: 'Control',
      detail:
        'Set which tasks run on their own, which wait for a human sign-off, and which stop cold.'
    }
  ];

  const platformConviction: PerformanceCardItem[] = [
    {
      eyebrow: 'Development tool',
      icon: 'info',
      title: 'OpenAI Codex',
      detail:
        'The coding workbench we use to build the project and help your team make the next change yourselves.'
    },
    {
      eyebrow: 'Owned system',
      icon: 'check',
      title: 'Code, rules, and work history',
      detail:
        'Your team keeps the business rules, permissions, tests, work history, and recovery notes. Nothing essential lives only on our laptop.'
    },
    {
      eyebrow: 'Exit path',
      icon: 'refresh',
      title: 'Test a different AI model',
      detail:
        'The same tool contracts and checks let you test Claude, open-weight models, or custom models on actual work, not demo leaderboards.'
    }
  ];

  const faqItems = [
    {
      question: 'Who owns the system?',
      answer:
        'We record ownership in the agreement. You retain your materials. After full payment, you own specifically commissioned deliverables, except our reusable tools. Incorporated provider tools are licensed for continued use.'
    },
    {
      question: 'Why does vendor ownership matter?',
      answer:
        'Switching vendors should not erase how your operation works. Your team keeps the workflow plan, rules, instructions, and records needed to test a replacement.'
    },
    {
      question: 'Who decides what the agent can do?',
      answer:
        'Your team sets the rules. Before anything touches live work, the system checks whether the action is allowed, needs approval, or must stop.'
    }
  ];

  const stackRoles: PerformanceCardItem[] = [
    {
      eyebrow: 'Database and work view',
      icon: 'folder',
      title: 'Substrate',
      detail:
        'Our database system stores the records, tasks, approvals, and work history. APIs and MCP let approved software read or update it.',
      href: '/products'
    },
    {
      eyebrow: 'Runtime',
      icon: 'settings',
      title: 'Cloudflare',
      detail:
        'Cloudflare handles hosting and storage. We document who owns the account, who pays the bill, and how to roll back a bad release.',
      href: '/cloudflare'
    },
    {
      eyebrow: 'Reasoning',
      icon: 'info',
      title: 'OpenAI',
      detail:
        'OpenAI supplies the models and coding tools. Your rules decide which tools an agent can reach and when it has to wait for approval.'
    }
  ];

  const stackScenes: PerformanceNarrativeScene[] = [
    {
      id: 'path',
      label: 'Path',
      summary: 'Map → pilot → control',
      title: 'One stage at a time, in plain sight.',
      detail:
        'We diagnose the bottleneck, agree on the fix, and test it before anything touches live work. Ongoing support keeps context intact as your team takes over.',
      tone: 'allow',
      receipts: ['workflow map', 'controlled pilot', 'operating control']
    },
    {
      id: 'boundary',
      label: 'Boundary',
      summary: 'Show what must stop',
      title: 'Your team sets the stop line.',
      detail:
        'The plan spells out what AI can read, what it can draft, who approves the action, and what gets logged.',
      tone: 'block',
      evidence: ['allowed routing', 'named authority', 'stop conditions', 'audit trail']
    },
    {
      id: 'ownership',
      label: 'Ownership',
      summary: 'Keep the durable assets',
      title: 'Keep the wiring, the rules, and the exit door.',
      detail:
        'Your team keeps its account details, access rules, approvals, instructions, and work history. We document deliverables and reusable tools under the agreement. The handover explains how to revoke our access.',
      tone: 'review',
      receipts: ['workflow map', 'tool contract', 'policy rules', 'runbook', 'operator brief']
    },
    {
      id: 'portability',
      label: 'Portability',
      summary: 'Change models after testing.',
      title: 'Built with OpenAI. Ready to move if you need to.',
      detail:
        'We build primarily with OpenAI Codex. Your project keeps its data, code, tool definitions, instructions, tests, and recovery guide. A different model must pass the relevant checks before you switch. CREATE SOMETHING maintains the system layer; Cloudflare provides infrastructure and OpenAI provides intelligence.',
      tone: 'neutral',
      actions: [
        { label: 'Inspect Substrate products', href: '/products' },
        { label: 'See the Cloudflare runtime', href: '/cloudflare' }
      ]
    }
  ];

  const ctaItems: PerformanceCtaItem[] = [
    {
      label: 'Workflow',
      icon: 'folder',
      title: 'First workflow map',
      detail: 'The real steps, source tools, owners, handoffs, and the places work drops unnoticed.',
      state: 'ready'
    },
    {
      label: 'Boundary',
      icon: 'user',
      title: 'Vendor and ownership split',
      detail: 'What stays in your accounts, what we deliver under contract, and what outside vendors run.',
      state: 'controlled'
    },
    {
      label: 'Control',
      icon: 'check',
      title: 'Clear decision states',
      detail: 'What runs automatically, what pauses for a human, and what stops with a reason attached.',
      state: 'review'
    }
  ];

  // Concept art illustrates the opening; real workflow evidence remains below.
  const openingScene = {
    src: '/images/canon-agency-v1/stack-hero-20261116.webp',
    aspectRatio: 1672 / 941,
    position: 'right bottom',
    description: "Concept illustration: Canon presents a portable connected toolkit and its matching guide."
  };
</script>

<SEO
  title="What You Keep | Owned Systems, Replaceable Vendors"
  description="Vendors should be replaceable parts, not landlords. See what your team owns, what we maintain, and how to swap models without starting over."
  keywords="delegated work control, workflow control layer, Substrate database, transparent AI stack, MCP stack, vendor boundaries, Cloudflare, OpenAI"
  ogImage="/og-image.png"
  propertyName="agency"
  {faqItems}
/>

<AgencyIllustratedOpening>
<PerformanceCampaignOpening
  background={openingScene}
  expression="editorial"
  eyebrow="What you keep"
  title="Vendors are replaceable parts. Your system stays yours."
  lede="Your accounts, data, and decisions stay with your team. We document the code, rules, and tests so one model release never traps your operations. Deliverable ownership follows your agreement."
  density="compact"
  artifactMobilePlacement="flow"
  proof={[
    { label: 'Your team keeps', value: 'Accounts + decisions' },
    { label: 'Work records', value: 'Status + evidence' },
    { label: 'Vendors provide', value: 'Replaceable infrastructure' }
  ]}
>
  {#snippet actions()}
    <Button href={agencyCoreMessaging.selfMapHref}>
      {agencyCoreMessaging.selfMapLabel}
    </Button>
    <Button href={agencyCoreMessaging.workflowMappingSessionHref} variant="secondary">
      {agencyCoreMessaging.bookMappingSessionLabel}
    </Button>
  {/snippet}
</PerformanceCampaignOpening>
</AgencyIllustratedOpening>

<WorkflowSignalBand motionOnly quiet tall showMotionControl />

<PerformanceNarrativeStage
  id="stack-ownership-story"
  eyebrow="Who holds what"
  title="Know what is yours, what is ours, and what is rented."
  description="Ownership lines blur when vendors share one workspace. This view separates your assets, our deliverables, and outside providers."
  scenes={stackScenes}
  ariaLabel="Stack ownership story"
>
  {#snippet artifact(scene: PerformanceNarrativeScene)}
    {#if scene.id === 'path'}
      <PerformanceCardGrid items={journey} columns={3} ariaLabel="Stack service journey" />
    {:else if scene.id === 'boundary'}
      <PublicAtlasStoryCanvas
        starterId="insurance-claims-intake"
        storyId="stack-insurance-claims-intake-story"
        eyebrow="Who owns what canvas"
        title="One claim, explicit sign-off."
        description="Follow one claim through review. AI can gather and draft the work; the responsible person decides whether anything consequential moves."
        compact
      />
    {:else if scene.id === 'ownership'}
      <PublicHandoffExplorer />
    {:else}
      <div class="stack-proof-pair">
        <section aria-labelledby="platform-conviction-title">
          <h4 id="platform-conviction-title">Build tool and exit path</h4>
          <PerformanceCardGrid
            items={platformConviction}
            columns={3}
            ariaLabel="Current platform, owned system, and portable exit path"
          />
        </section>
        <section aria-labelledby="stack-roles-title">
          <h4 id="stack-roles-title">What each piece actually does</h4>
          <PerformanceCardGrid
            items={stackRoles}
            columns={3}
            ariaLabel="Owned Substrate with Cloudflare infrastructure and OpenAI intelligence"
          />
        </section>
      </div>
    {/if}
  {/snippet}
</PerformanceNarrativeStage>

<OpenAIQualifications />

<PerformanceConversionHandoff
  expression="editorial"
  eyebrow="Start with the real task"
  title="Bring the workflow, the accounts, and the person who signs off."
  description="We inspect what fails and agree on scope, ownership, and approvals before we write code. Then we help your team run it."
  steps={ctaItems}
  handoff={{
    owner: 'Workflow owner',
    authority: 'Owned stack boundary',
    proof: 'Controlled path + decision states',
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
  {/snippet}
  {#snippet aside()}
    <AgencyWayfindingSign kind="proof" label="Read the Template Review report" detail="Measured collection, blocked judgment, unmeasured time savings." href="/field-reports/template-review" />
  {/snippet}
</PerformanceConversionHandoff>

<style>
  .stack-proof-pair {
    display: grid;
    gap: clamp(1.25rem, 3vw, 2.5rem);
  }

  .stack-proof-pair section {
    display: grid;
    gap: 0.8rem;
  }

  .stack-proof-pair h4 {
    margin: 0;
    font-family: var(--font-performance-mono);
    font-size: 0.78rem;
    text-transform: uppercase;
  }
</style>
