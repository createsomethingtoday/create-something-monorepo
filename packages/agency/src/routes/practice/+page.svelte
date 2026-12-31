<script lang="ts">
  import PerformanceCampaignOpening from '$lib/components/AgencyMeasuredOpening.svelte';
  import WorkflowSignalBand from '$lib/components/WorkflowSignalBand.svelte';
  import AgencyWayfindingGroup from '$lib/components/AgencyWayfindingGroup.svelte';
  import AgencyIllustratedOpening from '$lib/components/AgencyIllustratedOpening.svelte';
  import AgencyWayfindingSign from '$lib/components/AgencyWayfindingSign.svelte';
  import {
    Button,
    PerformanceConversionHandoff,
    PerformanceEvidenceIndex,
    PerformanceNarrativeStage,
    PerformanceThesisConditions,
    SEO,
    type PerformanceCondition,
    type PerformanceEvidenceItem,
    type PerformanceNarrativeScene
  } from '@create-something/canon';
  import DelegationPracticeWorkbench from '$lib/components/DelegationPracticeWorkbench.svelte';
  import PublicAtlasStoryCanvas from '$lib/components/PublicAtlasStoryCanvas.svelte';
  import AgencyPracticeSample from '$lib/components/AgencyPracticeSample.svelte';

  const systemConditions: PerformanceCondition[] = [
    {
      label: 'Database',
      title: 'Is the information right?',
      detail:
        'Check the records, timestamps, and rules the task saw. Even a sharp model trips over stale inputs.',
      tone: 'signal'
    },
    {
      label: 'Automation',
      title: 'Did the step finish cleanly?',
      detail:
        'Inspect the tools, approvals, retries, and outputs. A green checkmark only proves something ran, not that it helped.',
      tone: 'pressure'
    },
    {
      label: 'Judgment',
      title: 'Did it follow the right rule?',
      detail:
        'Name who decides, which rule applies, and when the agent must ask a human or stop.',
      tone: 'growth'
    }
  ];

  const evidenceRecords: PerformanceEvidenceItem[] = [
    {
      id: 'THESIS-01',
      kind: 'Operating claim',
      title: 'Signal → Decision → Proof',
      detail:
        'The public method keeps workflow ownership, policy limits, and inspectable evidence attached to each claim.',
      state: 'verified',
      date: 'Current public method',
      href: '/methodology'
    },
    {
      id: 'MAP-01',
      kind: 'Workflow model',
      title: 'Marketplace review queue',
      detail:
        'A read-only Map example shows the signal, automated preparation, human review, stop condition, and result record.',
      state: 'verified',
      date: 'Representative local map',
      href: '/map'
    },
    {
      id: 'CASE-01',
      kind: 'Prototype proof',
      title: 'Marketplace workflow compiler',
      detail:
        'The prototype proof keeps representative fixtures, active-development status, and zero production writes clearly visible.',
      state: 'review',
      date: 'Public limits intact',
      href: '/proof/marketplace-workflow'
    },
    {
      id: 'DEFENSE-01',
      kind: 'Flagship defense',
      title: 'Governed Agent Delivery',
      detail:
        'This repo-owned case follows a Linear signal through bounded implementation to production proof. It remains a proposed defense until the complete evidence packet is examined.',
      state: 'draft',
      date: 'Not yet publicly defended'
    }
  ];

  const practiceScenes: PerformanceNarrativeScene[] = [
    {
      id: 'diagnose',
      label: 'Diagnose',
      summary: 'Database → automation → judgment',
      title: 'Diagnose the system before changing the policy.',
      detail:
        'When a workflow misfires, the prompt is rarely the first culprit. Check three layers in order: the records, the run, and the rule.',
      tone: 'review'
    },
    {
      id: 'map',
      label: 'Map',
      summary: 'Run, wait, or stop',
      title: 'Mark where work runs, waits, or stops.',
      detail:
        'This example traces a Marketplace review queue. It is for practice only: it cannot touch live systems and is not evidence of client results.',
      tone: 'block',
      receipts: ['named owner', 'governed handoff', 'stop condition', 'result record']
    },
    {
      id: 'rehearse',
      label: 'Rehearse',
      summary: 'Practice before authority',
      title: 'Ten stages. Ten inspectable artifacts.',
      detail:
        'Use the workbench to map one task, set its permissions, and inspect the resulting record before anyone asks for live access.',
      tone: 'allow'
    },
    {
      id: 'evidence',
      label: 'Evidence',
      summary: 'State and limits stay attached',
      title: 'Claims stay attached to state and limits.',
      detail:
        'Verified, review, and draft records stay strictly separate. Governed Agent Delivery remains a proposed flagship defense until its artifacts, counterexamples, rollback, and independent verdict are examined.',
      tone: 'neutral',
      actions: [{ label: 'Read the test results', href: '/proof/marketplace-workflow' }]
    }
  ];

  // Concept art illustrates the opening; real workflow evidence remains below.
  const openingScene = {
    src: '/images/canon-agency-v1/practice-hero-20261116.webp',
    aspectRatio: 1671 / 941,
    position: 'right bottom',
    description: "Concept illustration: Canon rehearses a task in a bounded tray with a stop gate and an unplugged connector."
  };
</script>

<SEO
  title="The Delegation Practice | CREATE SOMETHING"
  description="Rehearse an AI workflow before you plug it in. Set permissions, test edge cases, and inspect what happened without touching live tools."
  keywords="AI workflow systems, accountable operators, delegated work, workflow governance, proof"
  propertyName="agency"
/>

<main class="delegation-practice-page">
  <AgencyIllustratedOpening>
  <PerformanceCampaignOpening
  background={openingScene}
    eyebrow="The Delegation Practice"
    title="Rehearse the workflow with the cord unplugged."
    lede="Wiring an agent straight to live tools is an expensive way to discover your unspoken rules. Rehearse one workflow first: decide what AI can touch, when it waits for a human, and how you check the output."
    density="compact"
    expression="editorial"
    artifactMobilePlacement="flow"
    proof={[
      { label: 'Owner', value: 'Accountable operator' },
      { label: 'Authority', value: 'Observe one workflow' },
      { label: 'Evidence', value: 'Draft' }
    ]}
  >
    {#snippet actions()}
      <Button href="#short-practice">Try a short example</Button>
      <Button href="#evidence" variant="secondary">Examine the evidence</Button>
    {/snippet}
  </PerformanceCampaignOpening>
  </AgencyIllustratedOpening>

  <AgencyPracticeSample />

  <WorkflowSignalBand motionOnly quiet tall showMotionControl />

  <PerformanceNarrativeStage
    id="delegation-practice-argument"
    eyebrow="Practice steps"
    title="Check the wiring before you blame the model."
    description="Most AI failures start as missing data or blurry rules. Check the system in order, then walk through a dry run."
    scenes={practiceScenes}
    ariaLabel="Delegation Practice argument"
    expression="editorial"
  >
    {#snippet artifact(scene: PerformanceNarrativeScene)}
      {#if scene.id === 'diagnose'}
        <PerformanceThesisConditions
          eyebrow="Delegated Work Control"
          title="Check the records, the run, and the rules."
          description="Follow this order so you fix the real fault instead of rewriting prompts in circles."
          conditions={systemConditions}
          ariaLabel="Database Automation and Judgment diagnostic order"
        />
      {:else if scene.id === 'map'}
        <PublicAtlasStoryCanvas
          starterId="marketplace-review-queue"
          storyId="delegation-practice-marketplace-story"
        />
      {:else if scene.id === 'rehearse'}
        <AgencyWayfindingSign kind="map" label="Map one workflow" detail="Practice scenario · no live access or client result." href="#practice-workbench" direction="down" />
      {:else}
        <AgencyWayfindingSign kind="proof" label="Examine the evidence" detail="Source records · verified, review, and draft stay separate." href="#evidence" direction="down" />
      {/if}
    {/snippet}
  </PerformanceNarrativeStage>

  <DelegationPracticeWorkbench />

  <section id="evidence" class="practice-evidence" aria-label="Practice source evidence" tabindex="-1">
    <PerformanceEvidenceIndex
      eyebrow="Source evidence"
      title="Verified, review, and draft stay strictly separate."
      description="Check the source record and its limits before trusting a claim."
      items={evidenceRecords}
      ariaLabel="Delegation Practice source evidence"
    />
    <article class="flagship-defense">
      <span>Flagship defense · unresolved boundary</span>
      <h3>Governed Agent Delivery: from Linear signal to production proof.</h3>
      <p>
        This case tracks work from a Linear issue to production. At every step, the owner,
        allowed actions, required checks, approval points, and rollback evidence must remain
        visible.
      </p>
      <strong>A proposed case is not a passed defense.</strong>
      <p>
        Passing still requires artifact inspection, counterexample review, a rollback check,
        and an independent verdict with real consequences.
      </p>
    </article>
  </section>

  <section class="practice-wayfinding" aria-label="Continue from practice">
    <p>Continue from the practice</p>
    <AgencyWayfindingGroup label="Inspect the practice prototype">
      <AgencyWayfindingSign kind="proof" label="Read the prototype results" detail="Representative fixtures; no production writes." href="/proof/marketplace-workflow" />
    </AgencyWayfindingGroup>
  </section>

  <PerformanceConversionHandoff
    expression="editorial"
    eyebrow="Review your practice"
    title="Leave with a working plan, or an honest no."
    description="You walk away with a workflow plan, tested permissions, and clear review notes. Sometimes the review shows a workflow shouldn't be automated at all, which beats finding out mid-build. When the task and owner are clear, bring the plan to a mapping session."
    handoff={{
      owner: 'Accountable practitioner',
      authority: 'One named workflow only',
      proof: 'Artifact bundle + review verdict',
      state: 'review'
    }}
  >
    {#snippet actions()}
      <div class="practice-handoff-actions" aria-label="Practice handoff actions">
        <Button
          href="/book?source=practice&intent=named-workflow&stage=convert&lane=not_sure"
          variant="secondary"
          fullWidth>Request a mapping session</Button
        >
        <a class="practice-handoff-audience" href="/for-service-providers">
          <span>For service providers</span>
          <strong>Use the Practice with clients <span aria-hidden="true">→</span></strong>
        </a>
      </div>
    {/snippet}
  </PerformanceConversionHandoff>
</main>

<style>
  .delegation-practice-page {
    background: var(--color-performance-panel, #fff);
    color: var(--color-performance-ink, #090909);
  }

  .delegation-practice-page :global(#practice-workbench),
  .practice-evidence {
    scroll-margin-top: var(--distance-performance-stage-sticky-offset);
  }

  .practice-evidence {
    display: grid;
    gap: 1rem;
  }

  .practice-wayfinding {
    display: grid;
    gap: var(--space-performance-md);
    padding: clamp(2rem, 5vw, 4rem) max(1.25rem, calc((100% - var(--content-width-performance, 85rem)) / 2));
    background: var(--color-performance-ink, #090909);
    color: var(--color-performance-panel, #fff);
  }

  .practice-wayfinding > p {
    margin: 0;
    font-family: var(--font-performance-mono);
    font-size: var(--text-performance-label, 0.72rem);
    text-transform: uppercase;
  }

  .practice-wayfinding :global(.agency-wayfinding-group) { max-width: 42rem; }

  .flagship-defense {
    display: grid;
    gap: 0.8rem;
    padding: clamp(1.25rem, 4vw, 3rem);
    border: 1px solid var(--color-performance-line-strong, #9c9c96);
    background: var(--color-performance-ink, #090909);
    color: var(--color-performance-panel, #fff);
  }

  .flagship-defense span {
    font-family: var(--font-performance-mono);
    font-size: 0.72rem;
    text-transform: uppercase;
  }

  .flagship-defense h3,
  .flagship-defense p {
    margin: 0;
  }

  .flagship-defense h3 {
    max-width: 22ch;
    font-size: clamp(1.8rem, 4vw, 3.5rem);
    line-height: 1;
  }

  .flagship-defense p {
    max-width: 52rem;
    color: rgb(255 255 255 / 0.72);
    line-height: 1.55;
  }

  .practice-handoff-actions {
    display: grid;
    width: min(100%, 32rem);
    gap: var(--space-performance-sm, 0.75rem);
  }

  .practice-handoff-audience {
    min-height: var(--height-performance-control-min, 2.75rem);
    color: var(--color-performance-panel, #fff);
    text-decoration: none;
  }

  .practice-handoff-audience {
    display: grid;
    align-content: center;
    gap: var(--space-performance-2xs, 0.25rem);
    padding-block: var(--space-performance-sm, 0.75rem);
    border-top: 1px solid color-mix(in srgb, var(--color-performance-panel, #fff) 28%, transparent);
  }

  .practice-handoff-audience > span {
    color: color-mix(in srgb, var(--color-performance-panel, #fff) 58%, transparent);
    font-family: var(--font-performance-mono);
    font-size: var(--text-performance-label, 0.72rem);
    font-weight: var(--font-performance-semibold, 600);
    text-transform: uppercase;
  }

  .practice-handoff-audience strong {
    font-size: var(--text-performance-body, 1rem);
  }

  .practice-handoff-audience:hover strong {
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }

  .practice-handoff-audience:focus-visible {
    outline: 2px solid var(--color-performance-signal, #1769ff);
    outline-offset: 2px;
  }
</style>
