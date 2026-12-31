<script lang="ts">
  import PerformanceCampaignOpening from '$lib/components/AgencyMeasuredOpening.svelte';
  import AgencyWayfindingSign from '$lib/components/AgencyWayfindingSign.svelte';
  import {
    Button,
    PerformanceConversionHandoff,
    PerformanceNarrativeStage,
    SEO,
    type PerformanceNarrativeScene
  } from '@create-something/canon';
  import { playbookHeroMedia } from '$lib/data/playbookHeroMedia';
  import { workflowPages } from '$lib/data/workflowPages';

  const faqItems = [
    {
      question: 'What is an AI workflow system?',
      answer:
        "It's a connected set of tools carrying out a real business task under explicit rules. Those rules say what the model can touch, who approves the work, and how you check the output."
    },
    {
      question: 'Where should a team start with AI workflow automation?',
      answer:
        'Start with one repeated handoff that has reachable records, a named owner, noticeable rework, and reversible steps. Map that task on paper before you pick a model or an agent framework.'
    },
    {
      question: 'Why are MCP and Webflow operations both in this library?',
      answer:
        'The MCP guides cover how tools connect and where permissions stop. The Webflow guides test those rules inside real app, template, and Marketplace review queues, where evidence gathering stays separate from approval.'
    }
  ];

  const playbookScenes: PerformanceNarrativeScene[] = [
    {
      id: 'signal',
      label: 'Read',
      summary: 'Start from real work',
      title: 'Pick a task that already tests your patience.',
      detail:
        'Start with a handoff that stalls, repeats, or invites silent rework. Let that real friction pick the guide, not the other way around.',
      tone: 'review',
      evidence: ['live handoff', 'named owner', 'observed delay or rework']
    },
    {
      id: 'boundary',
      label: 'Bound',
      summary: 'Bound the decision',
      title: 'Decide where the model stops before you wire a tool.',
      detail:
        'Each guide marks what AI can draft, where a human signs off, which permissions apply, and what triggers a full stop.',
      tone: 'block',
      receipts: ['fit condition', 'pause condition', 'approval authority']
    },
    {
      id: 'run',
      label: 'Run',
      summary: 'Keep what you build',
      title: 'Run the steps and keep the parts you own.',
      detail:
        'Save the inputs, rules, approvals, outputs, and rollback notes. They stay yours even if you swap tools or models next quarter.',
      tone: 'allow',
      evidence: ['workflow map', 'runbook', 'decision rules', 'recovery path']
    },
    {
      id: 'proof',
      label: 'Review',
      summary: 'Check the receipt',
      title: 'Trace every claim back to something inspectable.',
      detail:
        'Every guide ends with a receipt: the source, rule, decision, result, and recovery path the next operator will need.',
      tone: 'neutral',
      receipts: ['source', 'rule', 'decision', 'result', 'recovery']
    }
  ];
</script>

<SEO
  title="Practical AI Workflow Guides | CREATE SOMETHING .agency"
  description="Field guides for mapping AI tasks, connecting real tools, checking outputs, and keeping humans on the sign-off line. Includes a look at OpenAI dots."
  keywords="AI workflow guides, MCP server development, AI workflow governance, human in the loop AI, Webflow Marketplace operations"
  canonical="https://createsomething.agency/workflows"
  {faqItems}
  propertyName="agency"
/>

<div class="workflow-library property-performance" data-performance-mode="proof">
  <PerformanceCampaignOpening
    eyebrow="Operator playbook / Workflow guides"
    propertyRole="Workflow library"
    expression="editorial"
    title="Practical guides to putting AI to work."
    lede="Choose the guide for your task. Each one spells out when automation helps, when to skip it, and how to prove the output held up."
    proof={[
      { label: 'Library', value: '12 workflow guides + dots' },
      { label: 'Operating route', value: 'Map / Build / Control' },
      { label: 'Receipt', value: 'Signal → Decision → Proof' }
    ]}
    density="compact"
    media={playbookHeroMedia.workflows}
    mediaMobilePlacement="background"
  >
    {#snippet actions()}
      <Button href="#guides" size="lg">Browse the guides</Button>
      <Button href="/map" variant="secondary">Map your workflow</Button>
    {/snippet}
  </PerformanceCampaignOpening>

  <div class="library-shell">
    <section id="guides" class="guide-index" aria-labelledby="guide-index-heading">
      <header>
        <span>Browse the guides</span>
        <h2 id="guide-index-heading">Pick the question blocking your next step.</h2>
      </header>

      <ol>
        <li>
          <a href="/openai-dots">
            <span class="guide-number">○</span>
            <div>
              <span>Personal agents / OpenAI dots</span>
              <h3>A little more room. Meet Canon.</h3>
              <p>Wondering what OpenAI dots actually do? Walk through one illustrative task from context to creation to human sign-off.</p>
            </div>
            <span class="guide-arrow" aria-hidden="true">↗</span>
          </a>
        </li>
        {#each workflowPages as guide, index}
          <li>
            <a href={`/workflows/${guide.slug}`}>
              <span class="guide-number">{String(index + 1).padStart(2, '0')}</span>
              <div>
                <span>{guide.eyebrow}</span>
                <h3>{guide.title}</h3>
                <p>{guide.description}</p>
              </div>
              <span class="guide-arrow" aria-hidden="true">↗</span>
            </a>
          </li>
        {/each}
      </ol>
      <p>Running a dental practice? <a href="/dental-ai-agents">See how an OpenAI front-desk integration works</a> through a synthetic example from first question to confirmed record.</p>
      <p>Working out of an existing Airtable base? <a href="/airtable-workflow-consulting">See our Airtable workflow consulting.</a></p>
    </section>
  </div>

  <PerformanceNarrativeStage
    id="playbook-route"
    eyebrow="How to use the playbook"
    title="Read for one decision. Leave with something your team can run."
    description="Every guide follows the same four stops, so you don’t have to guess what to inspect, lock down, keep, or prove."
    scenes={playbookScenes}
    ariaLabel="Workflow Playbook operating route"
    expression="editorial"
  />

  <div class="library-shell library-shell--faq">
    <section class="library-faq" aria-labelledby="library-faq-heading">
      <span>Straight answers</span>
      <div>
        <h2 id="library-faq-heading">Before you pick a guide</h2>
        {#each faqItems as faq}
          <details>
            <summary>{faq.question}</summary>
            <p>{faq.answer}</p>
          </details>
        {/each}
      </div>
    </section>
  </div>

  <PerformanceConversionHandoff
    eyebrow="Private workflow draft"
    title="Bring your own version of the problem."
    description="A guide shows the general pattern. A private draft turns your task into a named owner, explicit boundaries, and a first proof check."
    handoff={{
      owner: 'Your workflow operator',
      authority: 'Draft the workflow; no production mutation',
      proof: 'Private map with owner, decision, stop, and receipt',
      state: 'draft'
    }}
    steps={[
      {
        label: 'Guide',
        title: 'Pick the closest pattern.',
        detail: 'Use the fit and pause notes to find a sensible starting point, or rule one out early.'
      },
      {
        label: 'Map',
        title: 'Bring one real handoff.',
        detail: 'Name the records, the owner, the action, the approval gate, and what breaks when it fails.'
      },
      {
        label: 'Proof',
        title: 'Set the first check.',
        detail: 'Agree on what tests must prove before anyone enables live writes.'
      }
    ]}
    expression="editorial"
    density="concise"
  >
    {#snippet actions()}
      <Button href="/map" size="lg">Map your workflow</Button>
      <Button href="#guides" variant="secondary">Return to the guides</Button>
    {/snippet}
    {#snippet aside()}
      <AgencyWayfindingSign kind="proof" label="Inspect the Marketplace prototype" detail="Local fixture evidence · shadow mode, no production writes." href="/proof/marketplace-workflow" />
    {/snippet}
  </PerformanceConversionHandoff>
</div>

<style>
  .workflow-library {
    background: var(--color-performance-panel);
    color: var(--color-performance-ink);
  }

  .library-shell {
    --library-line: var(--color-performance-line);
    width: min(
      var(--content-width-performance),
      calc(100vw - var(--space-performance-page-gutter) - var(--space-performance-page-gutter))
    );
    margin: 0 auto;
    padding: var(--space-performance-2xl) 0;
    color: var(--color-performance-ink);
  }

  .guide-index header > span,
  .library-faq > span,
  .guide-index a div > span {
    font-family: var(--font-performance-mono);
    font-size: var(--text-performance-caption);
    line-height: var(--leading-performance-normal);
    letter-spacing: var(--tracking-performance-widest);
    text-transform: uppercase;
  }

  .guide-index header > span,
  .library-faq > span {
    color: var(--color-performance-pressure);
  }

  .guide-index,
  .library-faq {
    border-top: 1px solid var(--library-line);
    padding: var(--space-performance-xl) 0;
    scroll-margin-top: var(--distance-performance-stage-sticky-offset);
  }

  .guide-index header,
  .library-faq {
    display: grid;
    grid-template-columns: minmax(var(--width-performance-stage-index), 0.36fr) minmax(0, 1fr);
    gap: var(--space-performance-xl);
  }

  h2 {
    max-width: 24ch;
    margin: 0;
    font-family: var(--font-performance-display);
    font-size: var(--text-performance-display-sm);
    font-weight: var(--font-performance-display-weight);
    line-height: var(--leading-performance-display);
    letter-spacing: var(--tracking-performance-display);
  }

  .guide-index ol {
    margin: var(--space-performance-xl) 0 0;
    padding: 0;
    border-top: 1px solid var(--library-line);
    list-style: none;
  }

  .guide-index li {
    border-bottom: 1px solid var(--library-line);
  }

  .guide-index a {
    display: grid;
    grid-template-columns: 3rem minmax(0, 1fr) 2rem;
    gap: var(--space-performance-md);
    align-items: start;
    padding: var(--space-performance-md) 0;
    color: var(--color-performance-ink);
    text-decoration: none;
    transition:
      color var(--duration-performance-micro) var(--ease-performance-standard),
      opacity var(--duration-performance-micro) var(--ease-performance-standard);
  }

  .guide-index a:hover {
    color: var(--color-performance-signal);
  }

  .guide-number,
  .guide-arrow {
    font-family: var(--font-performance-mono);
    font-size: var(--text-performance-caption);
    line-height: var(--leading-performance-normal);
  }

  .guide-index h3 {
    margin: var(--space-performance-xs) 0 0;
    font-family: var(--font-performance-display);
    font-size: var(--text-performance-h2);
    font-weight: var(--font-performance-display-weight);
    line-height: var(--leading-performance-tight);
    letter-spacing: var(--tracking-performance-tight);
  }

  .guide-index a p {
    max-width: 700px;
    margin: var(--space-performance-xs) 0 0;
    font-family: var(--font-performance-prose);
    line-height: var(--leading-performance-relaxed);
  }

  summary {
    font-family: var(--font-performance-display);
  }

  details p {
    font-family: var(--font-performance-prose);
  }

  .library-faq > div > h2 {
    margin-bottom: var(--space-performance-md);
  }

  details {
    border-top: 1px solid var(--library-line);
  }

  details:last-child {
    border-bottom: 1px solid var(--library-line);
  }

  summary {
    padding: var(--space-performance-md) var(--space-performance-xl) var(--space-performance-md) 0;
    cursor: pointer;
    font-size: var(--text-performance-body-md);
    font-weight: var(--font-performance-semibold);
  }

  details p {
    max-width: 720px;
    margin: 0;
    padding: 0 var(--space-performance-xl) var(--space-performance-md) 0;
    line-height: var(--leading-performance-relaxed);
  }

  @media (max-width: 48rem) {
    .library-shell {
      width: calc(
        100vw - var(--space-performance-page-gutter) - var(--space-performance-page-gutter)
      );
    }

    .guide-index header,
    .library-faq {
      grid-template-columns: 1fr;
    }

    .guide-index a {
      grid-template-columns: 2rem minmax(0, 1fr) 1.25rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(html) {
      scroll-behavior: auto !important;
    }

    .library-shell *,
    .library-shell *::before,
    .library-shell *::after {
      scroll-behavior: auto !important;
      transition-duration: var(--duration-performance-instant) !important;
    }
  }
</style>
