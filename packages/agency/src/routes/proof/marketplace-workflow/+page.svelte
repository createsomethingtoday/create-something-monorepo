<script lang="ts">
  import PerformanceCampaignOpening from '$lib/components/AgencyMeasuredOpening.svelte';
  import AgencyWayfindingSign from '$lib/components/AgencyWayfindingSign.svelte';
  import {
    Button,
    PerformanceCardGrid,
    PerformanceConversionHandoff,
    PerformanceNarrativeStage,
    PerformanceProofStrip,
    SEO,
    type PerformanceCardItem,
    type PerformanceNarrativeScene,
    type PerformanceProofItem
  } from '@create-something/canon';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';
  import { paperAttachedReceiptMedia } from '$lib/data/performanceMedia';

  const beforeAfter: PerformanceCardItem[] = [
    {
      eyebrow: 'Before',
      icon: 'warning',
      title: "Review rules lived in people's heads and five open tabs.",
      detail:
        'Submission, validation, review, approval, publishing, and monitoring each carried their own evidence rules and permission habits.'
    },
    {
      eyebrow: 'Failure mode',
      icon: 'user',
      title: 'Reviewers spent half the job rebuilding the story.',
      detail:
        'When an approval went missing or an action looked unfamiliar, nobody could tell whether it was safe to keep moving.'
    },
    {
      eyebrow: 'After',
      icon: 'check',
      title: 'One versioned workflow compiles into a bundle you can test.',
      detail:
        'The compiler turns one workflow definition into hashed files and replayable checks. When a rule is missing, it stops instead of guessing.'
    }
  ];

  const systemPath: PerformanceCardItem[] = [
    {
      eyebrow: '01 · Describe',
      icon: 'document',
      title: 'Write down the workflow',
      detail:
        'Name the records, events, states, owners, required evidence, and runtime targets in one versioned file.'
    },
    {
      eyebrow: '02 · Map',
      icon: 'search',
      title: 'Draw the permission lines',
      detail:
        'Explicit contracts show which actions can run on their own, which wait for a human, and which stop cold.'
    },
    {
      eyebrow: '03 · Compile',
      icon: 'settings',
      title: 'Build the control bundle',
      detail:
        'Generate the schemas, tool and agent contracts, approval checks, evals, receipts, and a read-only operator view.'
    },
    {
      eyebrow: '04 · Simulate',
      icon: 'check',
      title: 'Replay the awkward cases',
      detail:
        'Run passing, approval-required, blocked, missing-evidence, and unknown-action cases before anything goes near live tools.'
    },
    {
      eyebrow: '05 · Pilot',
      icon: 'user',
      title: 'Keep production authority separate',
      detail:
        'The current prototype stops before deployment, external writes, approvals, publishing, or credential changes.'
    }
  ];

  const acceptanceProof: PerformanceProofItem[] = [
    { value: '15', label: 'Content-hashed generated artifacts' },
    { value: '5', label: 'Representative workflow cases' },
    { value: '3', label: 'Pass, approval-required, and blocked outcome classes' },
    { value: '2×', label: 'Clean compilations compared byte for byte' }
  ];

  const artifactGroups: PerformanceCardItem[] = [
    {
      eyebrow: 'Database',
      icon: 'folder',
      title: 'Records and evidence contracts',
      detail:
        'Spells out which records the workflow can read, which states it can enter, and what proof gets saved after each step.'
    },
    {
      eyebrow: 'Automation',
      icon: 'settings',
      title: 'Runtime and replay contracts',
      detail:
        'Names which tools the agent can call, how a test case replays, and what the operator sees while work runs.'
    },
    {
      eyebrow: 'Judgment',
      icon: 'user',
      title: 'Authority and stop rules',
      detail:
        'Defines who can act, when a human must sign off, what happens when evidence is missing, and which unknown actions stop immediately.'
    }
  ];

  const proofScenes: PerformanceNarrativeScene[] = [
    {
      id: 'change',
      label: 'Change',
      summary: 'Stop playing detective',
      title: 'Spend less time rebuilding context.',
      detail:
        'The prototype turns unwritten review habits into explicit contracts and replayable decisions. These are prototype measurements, not customer ROI claims.',
      tone: 'review'
    },
    {
      id: 'path',
      label: 'Path',
      summary: 'Describe → pilot',
      title: 'Describe. Map. Compile. Simulate. Pilot.',
      detail:
        'Each step trims guesswork without silently widening what the software can touch. Live operation requires a separate runtime, approval, rollback, and retention decision.',
      tone: 'allow',
      receipts: [
        'versioned workflow',
        'visible authority',
        'control package',
        'pressure cases',
        'shadow pilot'
      ]
    },
    {
      id: 'package',
      label: 'Package',
      summary: 'Files across three tiers',
      title: 'The map produces artifacts for all three tiers.',
      detail:
        'The generated bundle points to the systems that already own live state and execution. It does not replace submission, validation, review, Control, or the shared foundation.',
      tone: 'neutral'
    },
    {
      id: 'receipt',
      label: 'Receipt',
      summary: 'Byte-for-byte check',
      title: 'The same input produced the same governed bundle twice.',
      detail:
        'The verifier compiles from two clean directories, compares every file byte for byte, checks content hashes, and requires explicit outcome coverage.',
      tone: 'allow',
      evidence: [
        '15 content-hashed artifacts',
        '5 representative cases',
        '3 outcome classes',
        '2 clean compilations'
      ]
    }
  ];
</script>

<SEO
  title="Marketplace Workflow Compiler Proof | CREATE SOMETHING .agency"
  description="A local shadow-mode test of a Marketplace review workflow, compiled into hashed files and repeatable cases, with no production writes."
  keywords="workflow compiler, Marketplace workflow, CREATE SOMETHING Map, governed AI workflow, workflow proof, approval routing, deterministic replay"
  canonical="https://createsomething.agency/proof/marketplace-workflow"
  ogType="article"
  ogImage="/og-image.png"
  publishedTime="2026-07-11"
  modifiedTime="2026-07-11"
  articleSection="Workflow Proof"
  articleTags={[
    'Workflow Compiler',
    'CREATE SOMETHING Map',
    'Marketplace',
    'Signal Decision Proof'
  ]}
  propertyName="agency"
/>

<div class="marketplace-workflow property-performance">
  <PerformanceCampaignOpening
    eyebrow="Complete workflow · Active development"
    expression="editorial"
    title="Rehearse a review queue before anyone touches production."
    lede="This prototype traces a template from submission to monitoring across five representative local fixtures. It runs in shadow mode only: nothing is written, published, or approved in production."
    media={paperAttachedReceiptMedia}
    proof={[
      { label: 'Status', value: 'Prototype' },
      { label: 'Mode', value: 'Shadow only' },
      { label: 'Cases', value: '5 replayed' },
      { label: 'Writes', value: 'None' }
    ]}
  >
    {#snippet actions()}
      <Button href={agencyCoreMessaging.selfMapHref}>{agencyCoreMessaging.selfMapLabel}</Button>
      <Button href="/products" variant="secondary">See the product system</Button>
    {/snippet}
  </PerformanceCampaignOpening>

  <PerformanceNarrativeStage
    id="marketplace-proof-story"
    eyebrow="One proof argument"
    title="Every claim here points to a file you can inspect."
    description="Look at what the prototype compiles, how we try to break it, and where its evidence stops."
    scenes={proofScenes}
    ariaLabel="Marketplace workflow proof argument"
  >
    {#snippet preview()}
      <PerformanceProofStrip
        items={acceptanceProof}
        ariaLabel="Workflow compiler acceptance evidence"
      />
    {/snippet}

    {#snippet artifact(scene: PerformanceNarrativeScene)}
      {#if scene.id === 'change'}
        <PerformanceCardGrid
          items={beforeAfter}
          columns={3}
          ariaLabel="Marketplace workflow before and after"
        />
      {:else if scene.id === 'path'}
        <PerformanceCardGrid
          items={systemPath}
          columns={4}
          ariaLabel="Marketplace workflow system path"
        />
      {:else if scene.id === 'package'}
        <PerformanceCardGrid
          items={artifactGroups}
          columns={3}
          ariaLabel="Compiled workflow artifacts"
        />
      {:else if scene.id === 'receipt'}
        <div class="acceptance-receipt" aria-label="Workflow compiler receipt">
          <span>CRE-1191 · workflow compiler</span>
          <strong>ok: true · deterministic: true</strong>
          <p>Pass: 1 · Approval required: 1 · Blocked: 3 · Governance complete: true</p>
          <small
            >Representative fixture evidence. No client outcome or production execution is claimed.</small
          >
        </div>
      {/if}
    {/snippet}
  </PerformanceNarrativeStage>

  <PerformanceConversionHandoff
    expression="editorial"
    eyebrow="Apply the method"
    title="Bring the handoff nobody trusts to run unattended."
    description="Map the tools, the owners, and the awkward edge cases first. Start building only when the job and its checks are clear."
    handoff={{
      owner: 'Workflow owner',
      authority: 'Separate pilot approval',
      proof: 'Map + compiled candidate + replay plan',
      state: 'review'
    }}
  >
    {#snippet actions()}
      <Button href={agencyCoreMessaging.selfMapHref}>{agencyCoreMessaging.selfMapLabel}</Button>
      <Button href={agencyCoreMessaging.workflowMappingSessionHref} variant="secondary">
        {agencyCoreMessaging.bookMappingSessionLabel}
      </Button>
    {/snippet}
  </PerformanceConversionHandoff>

  <aside class="workflow-library-link" aria-labelledby="workflow-library-link-title">
    <span>Continue with the method</span>
    <div>
      <h2 id="workflow-library-link-title">Take the proof as a working baseline, not a finished brochure.</h2>
      <p>
        The workflow library unpacks this prototype into plain-spoken guides on mapping, evals,
        human review, permissions, security, and operating receipts.
      </p>
      <nav class="proof-continuation" aria-label="Continue from the Marketplace proof">
        <AgencyWayfindingSign kind="map" label="Return to Practice" detail="Rehearse a workflow before connecting live tools." href="/practice#practice-workbench" direction="back" />
        <AgencyWayfindingSign kind="proof" label="Browse workflow guides" detail="Pick the guide that matches your task." href="/workflows" />
      </nav>
    </div>
  </aside>
</div>

<style>
  .proof-continuation {
    display: grid;
    gap: var(--space-performance-sm);
  }

  .workflow-library-link {
    display: grid;
    grid-template-columns: minmax(150px, 0.35fr) minmax(0, 1fr);
    gap: clamp(1.5rem, 5vw, 5rem);
    width: min(calc(100% - 2rem), 1120px);
    margin: 0 auto;
    padding: clamp(3rem, 7vw, 6rem) 0;
    border-top: 1px solid var(--color-performance-line, #d7d7d2);
  }

  .workflow-library-link > span {
    font-family: var(--font-performance-mono);
    font-size: 0.72rem;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .workflow-library-link h2 {
    max-width: 22ch;
    margin: 0;
    font-family: var(--font-performance-serif, Georgia, serif);
    font-size: clamp(2rem, 4vw, 3.8rem);
    font-weight: 400;
    line-height: 1;
    letter-spacing: -0.035em;
  }

  .workflow-library-link p {
    max-width: 720px;
    margin: 1.25rem 0 1.5rem;
    line-height: 1.6;
  }

  .acceptance-receipt {
    display: grid;
    gap: 0.62rem;
    margin-top: 1.5rem;
    padding: clamp(1.2rem, 3vw, 2rem);
    border: 1px solid var(--color-performance-line, #d7d7d2);
    background: var(--color-performance-panel, #ffffff);
  }

  .acceptance-receipt span,
  .acceptance-receipt small {
    color: var(--color-performance-muted, #5e6268);
    font-family: var(--font-performance-mono);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .acceptance-receipt span {
    font-weight: var(--font-performance-semibold);
    text-transform: uppercase;
  }

  .acceptance-receipt strong {
    font-family: var(--font-performance-mono);
    font-size: clamp(1rem, 2vw, 1.35rem);
    font-weight: var(--font-performance-medium);
  }

  .acceptance-receipt p {
    margin: 0;
    line-height: 1.5;
  }

  @media (max-width: 720px) {
    .workflow-library-link {
      grid-template-columns: 1fr;
    }
  }
</style>
