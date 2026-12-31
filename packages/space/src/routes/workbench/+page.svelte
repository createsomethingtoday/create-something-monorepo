<script lang="ts">
  import TaskOpening from '$lib/components/TaskOpening.svelte';
  import WorkshopTrace from '$lib/workshop/WorkshopTrace.svelte';
  import '$lib/workshop/workshop.css';
  import {
    Button,
    PerformanceCardGrid,
    PerformanceDecisionPanel,
    PerformancePageSection,
    SEO,
    type PerformanceCardItem,
    type PerformanceDecisionItem
  } from '@create-something/canon';

  const tools: PerformanceCardItem[] = [
    {
      eyebrow: 'Attention test',
      icon: 'settings',
      title: 'Code Playground',
      href: '/playground',
      detail:
        'Write the same small task as XML tool calls, then in plain code. Time both runs and see which syntax keeps interrupting you.'
    },
    {
      eyebrow: 'Guided drills',
      icon: 'check',
      title: 'Praxis',
      href: '/praxis',
      detail:
        'Fix five flawed integration snippets against a simulated API, catch each failure mode, and see what the Subtractive Triad cuts back.'
    },
    {
      eyebrow: 'UI inspection',
      icon: 'clock',
      title: 'Motion Lab',
      href: '/motion',
      detail:
        'Point a headless browser at any public URL, extract its CSS timing and easing, and test whether the animation helps or gets in the way.'
    },
    {
      eyebrow: 'Live feeds',
      icon: 'document',
      title: 'Data Studio',
      href: '/data/nba',
      detail:
        'Live NBA box scores, historical snapshots, and derived stats running behind Worker caches and rate limits.'
    },
    {
      eyebrow: 'Concept index',
      icon: 'search',
      title: 'Discover',
      href: '/discover',
      detail:
        'Follow six shared ideas from philosophy to client builds without hunting through four separate domains.'
    }
  ];

  const decisionStates: PerformanceDecisionItem[] = [
    {
      label: 'Run',
      summary: 'Hands on',
      title: 'Put the idea under load.',
      detail:
        'A workshop tool earns its drawer space when you can run it directly instead of taking our word for it.',
      tone: 'allow',
      evidence: [
        'You trigger the run yourself',
        'Inputs and outputs stay in plain view',
        'You can repeat the check and compare results'
      ],
      receipts: ['run output', 'timing check', 'route state'],
      actions: [{ label: 'Open Playground', href: '/playground' }]
    },
    {
      label: 'Inspect',
      summary: 'No black boxes',
      title: 'Show what shifted underneath.',
      detail:
        'When a slow cache, jittery easing curve, or missing timeout bends the result, the tool should point right at it.',
      tone: 'review',
      evidence: [
        'State changes show up on screen',
        'Failure cases stay visible in the output',
        'Next steps follow observed behavior, not guesswork'
      ],
      receipts: ['motion report', 'data snapshot', 'grade note'],
      actions: [
        { label: 'Open Motion Lab', href: '/motion' },
        { label: 'Open Data Studio', href: '/data/nba' }
      ]
    },
    {
      label: 'Promote',
      summary: 'Survived contact',
      title: 'Move working patterns into the right room.',
      detail:
        'If an experiment proves a pattern worth documenting, it moves to .io. If a team needs it running with clear owners and guardrails, it moves to .agency.',
      tone: 'neutral',
      evidence: [
        'The behavior repeats on demand',
        'One property clearly owns the next step',
        'The handoff names who decides and what gets checked'
      ],
      receipts: ['field note', 'repo link', 'build handoff'],
      actions: [
        { label: 'Read on .io', href: 'https://createsomething.io' },
        {
          label: 'Take it to .agency',
          href: 'https://createsomething.agency/practice?source=space&intent=runtime-to-practice&stage=qualify&lane=workflow_infrastructure'
        }
      ]
    }
  ];
</script>

<SEO
  title="Workbench | CREATE SOMETHING .space"
  description="Five browser tools on CREATE SOMETHING .space: Code Playground, Integration Praxis, Motion Lab, Data Studio, and Discover. Run them yourself and inspect the output."
  keywords="developer tools, code playground, motion analysis, realtime dashboards, Cloudflare Workers, live workbench, automation practice"
  ogImage="/og-image.png"
  propertyName="space"
/>

<div class="space-workbench">
  <TaskOpening scene="bounded-sandbox" caption="Test an idea on the bench before it meets production.">
<div data-mobile-search-boundary class="workshop section">
    <div class="wrap story-opening">
      <div>
        <p class="eyebrow">CREATE SOMETHING .space / The Workbench</p>
        <h1>Test the hunch.<br />Read the meter.</h1>
        <p class="lead">
          Five small, working tools for testing code syntax, integration drills, CSS motion, live
          feeds, and shared ideas. Open any of them directly, with nothing to install.
        </p>
        <div class="actions">
          <Button href="/playground">Open the Playground</Button><Button
            href="/praxis"
            variant="secondary">Start Praxis</Button
          >
        </div>
      </div>

    </div>
  </div>
</TaskOpening>

  <PerformancePageSection
    variant="white"
    eyebrow="On the bench"
    title="Pick a tool and put real input through it."
    description="Every route below gives you something to run, time, or inspect instead of a screenshot promising it works."
  >
    {#snippet after()}
      <PerformanceCardGrid items={tools} columns={3} ariaLabel="Live workbench surfaces" />
    {/snippet}
  </PerformancePageSection>

  <section class="workshop section">
    <div class="wrap">
      <WorkshopTrace />
      <details class="runtime-explanation">
        <summary>How an experiment moves from the bench to production</summary>
        <PerformanceDecisionPanel
          density="compact"
          id="runtime-decision"
          eyebrow="Bench to production"
          title="Test it here, read the output, and promote only what survives."
          description="Most clever ideas look sturdy until live input hits them. These three stages keep unverified experiments out of production workflows."
          items={decisionStates}
          ariaLabel="Runtime decision path"
        />
      </details>
      <div class="runtime-next">
        <p class="eyebrow">Two live checks</p>
        <h2>Start with a live page<br />or a live feed.</h2>
        <p class="lead">
          Audit a site's CSS transitions in Motion Lab, or watch Worker caching handle live
          basketball stats in Data Studio.
        </p>
        <div class="actions">
          <Button href="/motion">Open Motion Lab</Button><Button href="/data/nba" variant="secondary"
            >Open Data Studio</Button
          >
        </div>
      </div>
    </div>
  </section>
</div>

<style>
  .runtime-explanation {
    margin-top: 2rem;
    border: 1px solid var(--color-performance-line);
  }
  .runtime-explanation summary {
    padding: 1.25rem;
    cursor: pointer;
    font: 0.85rem var(--font-performance-mono);
    min-height: 44px;
  }
  .runtime-explanation summary:focus-visible {
    outline: 3px solid var(--color-performance-signal);
    outline-offset: 4px;
  }
  .runtime-explanation :global(.clear-decision-panel) {
    --color-performance-ink: #090909;
    --color-performance-fg-primary: #090909;
    --color-performance-fg-secondary: #4b4e53;
    --color-performance-muted: #5e6268;
    --color-performance-panel: #ffffff;
    --color-performance-paper: #f3f3f0;
    --color-performance-court: #e6e6e0;
    color: #090909;
  }
  .runtime-next {
    padding-block: 3rem 0;
  }
  .runtime-next h2 {
    margin: 1.5rem 0;
  }

  /* Scope shared-component refinements to the .space Workbench. */
  .space-workbench :global(.clear-decision-panel__console),
  .space-workbench :global(.clear-card-grid__card) {
    box-shadow: none;
    border-radius: var(--radius-performance-md);
  }
  .space-workbench :global(.clear-card-grid__card:hover) {
    border-color: var(--color-performance-line-strong);
  }
  .space-workbench :global(a:focus-visible),
  .space-workbench :global(button:focus-visible) {
    outline: 3px solid var(--color-performance-signal);
    outline-offset: 4px;
  }
  .space-workbench :global(.clear-decision-panel__tab) {
    min-height: 44px;
  }
</style>
