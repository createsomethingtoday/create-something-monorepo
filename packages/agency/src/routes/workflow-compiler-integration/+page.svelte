<script lang="ts">
  import PerformanceCampaignOpening from '$lib/components/AgencyMeasuredOpening.svelte';
  import {
    Button,
    PerformanceConversionHandoff,
    PerformanceNarrativeStage,
    SEO,
    type PerformanceNarrativeScene
  } from '@create-something/canon';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';
  import { playbookHeroMedia } from '$lib/data/playbookHeroMedia';
  import AgencyWayfindingGroup from '$lib/components/AgencyWayfindingGroup.svelte';
  import AgencyWayfindingSign from '$lib/components/AgencyWayfindingSign.svelte';
  import {
    workflowCompilerIntegrationHandoff,
    workflowCompilerIntegrationHero
  } from '$lib/data/workflowCompilerIntegration';

  const hero = {
    ...workflowCompilerIntegrationHero,
    title: 'Turn workflow guardrails from prompt wishes into code.',
    lede: 'For teams with a developer: we install the open-source Workflow Compiler in one repository and wire one governed AI workflow. You keep the MCP integration, compiled rules, CI gate, and client-owned codebase.'
  };

  const scenes: PerformanceNarrativeScene[] = [
    {
      id: 'install',
      label: 'Install',
      summary: 'One repo, one real workflow',
      title: 'Put the workflow definition in Git.',
      detail:
        'We install Workflow Compiler in one repository, model one consequential workflow, and wire only the MCP integration or agent tools it needs. Your team owns the files from day one.',
      tone: 'neutral',
      receipts: ['versioned workflow definition', 'tool boundary', 'ownership record']
    },
    {
      id: 'compile',
      label: 'Compile',
      summary: 'Policy becomes an executable check',
      title: 'Compile the plan into rules and tests.',
      detail:
        'The compiler emits policy artifacts, approval contracts, golden test cases, and receipt schemas. Code checks what runs, waits, or stops instead of hoping the prompt holds.',
      tone: 'review',
      receipts: ['policies', 'approval contracts', 'golden cases', 'receipts']
    },
    {
      id: 'gate',
      label: 'Handoff',
      summary: 'One CI gate, zero hosted lock-in',
      title: 'Make the workflow pass CI before shipping.',
      detail:
        'We add a CI gate to your pipeline and verify the generated bundle. Your team keeps the client-owned code, rules, tests, receipts, and approval authority.',
      tone: 'allow',
      evidence: ['deterministic bundle', 'CI result', 'client-owned handoff']
    }
  ];

  const scopeGroups = [
    {
      label: 'Included',
      title: 'One production-shaped vertical slice',
      items: [
        'Install Workflow Compiler in one repository',
        'Model one consequential workflow in versioned code',
        'Connect the required MCP or agent tools',
        'Generate policies, approval contracts, golden cases, and receipts',
        'Add one CI gate and a client-owned handoff'
      ]
    },
    {
      label: 'Ready when',
      title: 'The workflow has a real owner',
      items: [
        'A developer can grant access to the target repository',
        'A workflow owner can name the consequential decision',
        'Required tool credentials and approval authority are available',
        'Your team can review the golden cases and stop conditions'
      ]
    },
    {
      label: 'Separate scope',
      title: 'What stays outside this Build',
      items: [
        'No hosted service to manage',
        'No live workflow execution',
        'No ongoing managed operation',
        'No extra workflows or second repositories',
        'No new billing, identity, or vendor-account ownership'
      ]
    }
  ] as const;

  const closeCopy = {
    title: 'Start with one repository and one workflow worth governing.',
    description:
      'This is a paid, fixed-scope Build quoted after fit review. If the task is still unclear, start with Map. Hosting is not included; ongoing managed operation is a separate Control service.'
  } as const;
</script>

<SEO
  title="Workflow Compiler Integration | CREATE SOMETHING"
  description="Turn one workflow plan into compiled rules, approval contracts, golden tests, and a CI gate inside your repository. Built for teams that already have a developer."
  keywords="workflow compiler integration, governed AI workflow, MCP integration, agent CI gate, workflow policy artifacts"
  propertyName="agency"
/>

<main class="compiler-integration-page">
  <PerformanceCampaignOpening
    eyebrow="Control Compiler Integration"
    expression="editorial"
    title={hero.title}
    lede={hero.lede}
    density="compact"
    media={playbookHeroMedia.services}
    mediaMobilePlacement="background"
    proof={hero.proof}
  >
    {#snippet actions()}
      <Button href={agencyCoreMessaging.workflowCompilerIntegrationBookingHref}>
        Book an integration fit call
      </Button>
      <Button
        href="https://www.npmjs.com/package/@createsomething/workflow-compiler"
        variant="secondary"
      >
        Inspect the open-source compiler
      </Button>
    {/snippet}
  </PerformanceCampaignOpening>

  <PerformanceNarrativeStage
    id="workflow-compiler-integration-story"
    eyebrow="What ships"
    title="A governed AI workflow your engineers can test."
    description="Most agent guardrails live in a long system prompt and a forgotten Slack pin. We put one workflow definition, compiled rules, and a CI gate in your repository."
    {scenes}
    ariaLabel="Workflow Compiler Integration delivery sequence"
  >
    {#snippet artifact(scene: PerformanceNarrativeScene)}
      <aside class="integration-record" aria-label={`${scene.label} integration record`}>
        <span>{scene.label}</span>
        <strong>{scene.summary}</strong>
        <p>{scene.detail}</p>
      </aside>
    {/snippet}
  </PerformanceNarrativeStage>

  <section class="scope" aria-labelledby="compiler-scope-title">
    <div class="scope__heading">
      <p>Fixed-scope Build</p>
      <h2 id="compiler-scope-title">One narrow slice, written down in code.</h2>
      <div class="scope__links">
        <AgencyWayfindingGroup label="Choose a related service path">
          <AgencyWayfindingSign kind="build" label="See the Build path" detail="This integration is a separately scoped Build project." href="/services" />
          <AgencyWayfindingSign kind="map" label="Still sorting out the steps?" detail="Start in Map to name the workflow and approval points." href="/map" />
        </AgencyWayfindingGroup>
      </div>
    </div>

    <div class="scope__grid">
      {#each scopeGroups as group}
        <article>
          <p>{group.label}</p>
          <h3>{group.title}</h3>
          <ul>
            {#each group.items as item}
              <li>{item}</li>
            {/each}
          </ul>
        </article>
      {/each}
    </div>
  </section>

  <PerformanceConversionHandoff
    expression="editorial"
    eyebrow="The commercial boundary"
    title={closeCopy.title}
    description={closeCopy.description}
    handoff={workflowCompilerIntegrationHandoff}
  >
    {#snippet actions()}
      <Button href={agencyCoreMessaging.workflowCompilerIntegrationBookingHref}>
        Book an integration fit call
      </Button>
    {/snippet}
  </PerformanceConversionHandoff>
</main>

<style>
  .integration-record {
    display: grid;
    gap: 0.75rem;
    min-height: 16rem;
    padding: clamp(1.25rem, 3vw, 2rem);
    border: 1px solid var(--color-performance-line, #d7d7d2);
    border-radius: var(--radius-performance-sm, 4px);
    background: var(--color-performance-panel, #fff);
  }

  .integration-record span,
  .scope__heading > p,
  article > p {
    margin: 0;
    color: var(--color-performance-signal, #0f62fe);
    font-family: var(--font-performance-mono);
    font-size: 0.72rem;
    font-weight: var(--font-performance-semibold, 650);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .integration-record strong {
    max-width: 24ch;
    font-size: clamp(1.35rem, 3vw, 2.1rem);
    line-height: 1.05;
  }

  .integration-record p {
    max-width: 54ch;
    margin: auto 0 0;
    color: var(--color-performance-muted, #5e6268);
    line-height: 1.6;
  }

  .scope {
    padding: clamp(4rem, 9vw, 8rem) clamp(1.25rem, 5vw, 6rem);
    border-bottom: 1px solid var(--color-performance-line, #d7d7d2);
    background: var(--color-performance-panel, #fff);
    color: var(--color-performance-ink, #090909);
  }

  .scope__heading,
  .scope__grid {
    width: min(var(--content-width-performance, 85rem), 100%);
    margin-inline: auto;
  }

  .scope__heading {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(18rem, 0.45fr);
    gap: 1rem clamp(2rem, 8vw, 9rem);
    align-items: end;
    margin-bottom: clamp(2.5rem, 6vw, 5rem);
  }

  .scope__heading > p,
  .scope__heading h2 {
    grid-column: 1;
  }

  .scope__heading h2 {
    max-width: 14ch;
    margin: 0;
    font-size: clamp(2.5rem, 5.4vw, 5.3rem);
    font-weight: var(--font-performance-regular, 400);
    letter-spacing: -0.055em;
    line-height: 0.96;
  }

  .scope__links {
    grid-column: 2;
    grid-row: 1 / 3;
    align-self: end;
  }

  .scope__grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 1px;
    overflow: hidden;
    border: 1px solid var(--color-performance-line, #d7d7d2);
    background: var(--color-performance-line, #d7d7d2);
  }

  article {
    min-width: 0;
    padding: clamp(1.25rem, 3vw, 2rem);
    background: var(--color-performance-panel, #fff);
  }

  article h3 {
    min-height: 3.4em;
    margin: 0.85rem 0 1.5rem;
    font-size: clamp(1.4rem, 2.5vw, 2.2rem);
    font-weight: var(--font-performance-regular, 400);
    letter-spacing: -0.035em;
    line-height: 1.08;
  }

  article ul {
    display: grid;
    gap: 0.7rem;
    margin: 0;
    padding: 0;
    color: var(--color-performance-muted, #5e6268);
    list-style: none;
  }

  article li {
    position: relative;
    padding-left: 1rem;
    font-size: 0.9rem;
    line-height: 1.5;
  }

  article li::before {
    position: absolute;
    top: 0.65em;
    left: 0;
    width: 0.35rem;
    height: 1px;
    background: var(--color-performance-line-strong, #a7a7a2);
    content: '';
  }

  @media (max-width: 48rem) {
    .scope__heading {
      grid-template-columns: 1fr;
      gap: 1rem;
    }

    .scope__heading > p,
    .scope__heading h2,
    .scope__links {
      grid-column: 1;
      grid-row: auto;
    }

    .scope__links {
      margin-top: 1rem;
    }

    .scope__grid {
      grid-template-columns: 1fr;
    }

    article h3 {
      min-height: auto;
    }
  }
</style>
