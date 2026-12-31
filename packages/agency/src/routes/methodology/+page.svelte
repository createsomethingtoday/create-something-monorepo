<script lang="ts">
  import AgencyHeroFrame from '$lib/components/AgencyHeroFrame.svelte';
  import {
    Button,
    PerformanceConversionHandoff,
    PerformanceNarrativeStage,
    SEO,
    type PerformanceNarrativeScene
  } from '@create-something/canon';
  import { BlurFade } from '@create-something/canon/magicui';
  import PublicAtlasStoryCanvas from '$lib/components/PublicAtlasStoryCanvas.svelte';
  import AgencyWayfindingGroup from '$lib/components/AgencyWayfindingGroup.svelte';
  import AgencyWayfindingSign from '$lib/components/AgencyWayfindingSign.svelte';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';

  const disciplines = [
    {
      level: 1,
      name: 'DRY',
      domain: 'Implementation',
      question: 'Have we built this before?',
      action: 'Unify',
      description:
        'We spot duplicate tools, repeated exports, and fields your team retypes three times a week. Unifying the work comes before adding any automation.',
      outcome: 'Less duplication, cleaner records, less busywork.'
    },
    {
      level: 2,
      name: 'Rams',
      domain: 'Evidence',
      question: 'Does this earn its existence?',
      action: 'Remove',
      description:
        'Dieter Rams summed it up as “less, but better.” We check which steps and tools still carry real weight, then retire the ones hanging on out of habit.',
      outcome: 'A leaner stack where every piece earns its keep.'
    },
    {
      level: 3,
      name: 'Heidegger',
      domain: 'System',
      question: 'Does this serve the whole?',
      action: 'Reconnect',
      description:
        "Yes, we're citing a German philosopher to fix your CRM handoff. The point is practical: connect the remaining tools so people stop playing human copy-paste between them.",
      outcome: 'Connected tools that fit the real work.'
    }
  ];

  const phases = [
    {
      weeks: 'Step 1',
      name: 'Map the manual work',
      description:
        'Name the handoff, the operator who owns it, the real tools, and the quiet patches keeping it alive.'
    },
    {
      weeks: 'Step 2',
      name: 'Clear the noise',
      description:
        'Cut duplicate entry, stray tools, and split records before connecting any automation.'
    },
    {
      weeks: 'Step 3',
      name: 'Sort the decisions',
      description:
        'Spell out what runs automatically, what pauses for human approval, and what stops with a reason.'
    },
    {
      weeks: 'Step 4',
      name: 'Ship the operator path',
      description:
        'Deliver one controlled connection with tests, a plain runbook, and an inspectable review screen.'
    }
  ];

  const methodologyScenes: PerformanceNarrativeScene[] = [
    {
      id: 'principle',
      label: 'Principle',
      summary: 'Subtract before control',
      title: 'The Core Principle',
      detail:
        "Every extra tool adds another login to expire and another exception to chase. Strip out unnecessary steps first, then put clear permissions and checks around what's left.",
      tone: 'block',
      receipts: ['less duplication', 'less excess', 'less disconnection']
    },
    {
      id: 'checks',
      label: 'Checks',
      summary: 'Unify → remove → reconnect',
      title: 'The Three Checks',
      detail:
        'Three questions, asked in order, so a workflow gets simpler before anyone tries to make it faster.',
      tone: 'review',
      evidence: ['DRY / Implementation', 'Rams / Evidence', 'Heidegger / System']
    },
    {
      id: 'process',
      label: 'Process',
      summary: 'Map → subtract → classify → ship',
      title: 'The Process Applied',
      detail:
        'Find where your team copies the same data twice, cut the dead weight, set approval lines, and ship the smallest useful fix.',
      tone: 'allow'
    },
    {
      id: 'map',
      label: 'Map',
      summary: 'Make the boundary visible',
      title: 'See the method on one map',
      detail:
        'One view shows which tasks can run, which wait for a human sign-off, and what record stays behind.',
      tone: 'neutral',
      actions: [{ label: agencyCoreMessaging.selfMapLabel, href: agencyCoreMessaging.selfMapHref }]
    }
  ];
</script>

<SEO
  title="How It Works | CREATE SOMETHING .agency"
  description="Automating a mess mostly produces a faster mess. We strip out duplication and dead steps first, then put human-checked rules around what stays."
  keywords="how CREATE SOMETHING works, workflow control layer, controlled workflow, first controlled connection, automation audit, Subtractive Triad"
  ogImage="/og-image.png"
  propertyName="agency"
  breadcrumbs={[
    { name: 'Home', url: '/' },
    { name: 'How It Works', url: '/methodology' }
  ]}
/>

<main class="methodology-page">
  <!-- Hero -->
  <AgencyHeroFrame>
<section class="hero">
    <div class="hero-grid"></div>
    <div class="hero-content">
      <BlurFade delay={0}>
        <p class="hero-eyebrow">How It Works</p>
      </BlurFade>
      <BlurFade delay={0.1}>
        <h1 class="hero-title">Subtract first. Control what survives.</h1>
      </BlurFade>
      <BlurFade delay={0.2}>
        <p class="hero-subtitle">
          Automating a mess mostly gives you a faster mess. We strip out duplicate steps and unused tools first. Then we decide what AI may run, what needs approval, and when it stops.
        </p>
      </BlurFade>
    </div>
  </section>
</AgencyHeroFrame>

  <PerformanceNarrativeStage
    id="methodology-argument"
    eyebrow="One subtractive method"
    title="Take away the clutter, then connect what stays."
    description="Most workflows carry three workarounds left over from an old sprint. We cut the excess, connect the real steps, and test one useful change."
    scenes={methodologyScenes}
    ariaLabel="Subtractive methodology argument"
  >
    {#snippet artifact(scene: PerformanceNarrativeScene)}
      {#if scene.id === 'principle'}
        <div class="principle-card methodology-artifact">
          <p class="principle-body">
            Adding another app rarely rescues a tangled workflow. Usually it adds one more tab to check when something stalls. Our method, the Subtractive Triad, starts by clearing out duplicate steps and leftover tools. Once the clutter is gone, we connect what remains.
          </p>
        </div>
      {:else if scene.id === 'checks'}
        <div class="disciplines-stack methodology-artifact">
          {#each disciplines as discipline}
            <div class="discipline-card">
              <div class="discipline-header">
                <div class="discipline-level">
                  <span class="level-number">Level {discipline.level}</span>
                  <span class="level-domain">{discipline.domain}</span>
                </div>
                <div class="discipline-meta">
                  <h3 class="discipline-name">{discipline.name}</h3>
                  <div class="discipline-action">
                    <span class="action-label">Action:</span><span class="action-value"
                      >{discipline.action}</span
                    >
                  </div>
                </div>
              </div>
              <div class="discipline-question">
                <span class="question-mark">"</span>{discipline.question}<span class="question-mark"
                  >"</span
                >
              </div>
              <div class="discipline-body">
                <p class="discipline-description">{discipline.description}</p>
                <div class="discipline-outcome">
                  <span class="outcome-label">Outcome</span>
                  <p class="outcome-text">{discipline.outcome}</p>
                </div>
              </div>
            </div>
          {/each}
        </div>
      {:else if scene.id === 'process'}
        <div class="phases-grid methodology-artifact">
          {#each phases as phase, i}
            <div class="phase-card">
              <div class="phase-weeks">{phase.weeks}</div>
              <h3 class="phase-name">{phase.name}</h3>
              <p class="phase-description">{phase.description}</p>
              {#if i < phases.length - 1}
                <div class="phase-connector" aria-hidden="true">→</div>
              {/if}
            </div>
          {/each}
        </div>
      {:else}
        <div class="methodology-artifact methodology-map-artifact">
          <PublicAtlasStoryCanvas
            starterId="revops-lead-handoff"
            storyId="methodology-revops-lead-handoff-story"
            eyebrow="Method canvas"
            title="A workflow gets easier to check once the lines are drawn."
            description="One owner, one workflow map, and one clear stop rule. Automation stays inside that line, and every run leaves a record your team can inspect."
            compact
          />
        </div>
      {/if}
    {/snippet}
  </PerformanceNarrativeStage>

  <div class="methodology-wayfinding">
    <p>Continue from the method</p>
    <AgencyWayfindingGroup label="Apply or inspect the method">
      <AgencyWayfindingSign kind="map" label="Map one real task" detail="Name the owner, approvals, and checks." href="/map" />
      <AgencyWayfindingSign kind="proof" label="Read the Template Review report" detail="See what worked, what stayed blocked, and what we have not measured." href="/field-reports/template-review" />
    </AgencyWayfindingGroup>
  </div>

  <PerformanceConversionHandoff
    expression="editorial"
    eyebrow="Apply the method"
    title="Ready for a quieter workflow?"
    description="Every engagement starts by clearing out the extra steps. Then we connect and test one real task, with clear rules for when a human steps in."
    handoff={{
      owner: 'Workflow owner',
      authority: 'One named handoff',
      proof: 'Map + subtractive delivery plan',
      state: 'ready'
    }}
  >
    {#snippet actions()}
      <Button href="/book">{agencyCoreMessaging.bookMappingSessionLabel}</Button>
      <Button href="/services" variant="secondary">See how we work</Button>
    {/snippet}
  </PerformanceConversionHandoff>
</main>

<style>
  .methodology-wayfinding {
    box-sizing: border-box;
    width: min(var(--content-width-performance, 85rem), 100%);
    margin-inline: auto;
    padding: var(--space-performance-lg) var(--space-performance-md);
  }
  .methodology-wayfinding > p {
    margin: 0 0 var(--space-performance-sm);
    font-family: var(--font-performance-mono);
    font-size: var(--text-performance-caption);
  }
  /* ─── Layout ─── */
  .methodology-page {
    background: var(--color-performance-panel, #ffffff);
    color: var(--color-performance-ink, #090909);
    --color-performance-fg-primary: var(--color-performance-ink, #090909);
    --color-performance-fg-secondary: #252a34;
    --color-performance-fg-muted: var(--color-performance-muted, #5e6268);
    --color-performance-fg-tertiary: var(--color-performance-muted, #5e6268);
    --color-performance-bg-pure: var(--color-performance-panel, #ffffff);
    --color-performance-bg-surface: var(--color-performance-panel, #ffffff);
    --color-performance-bg-subtle: var(--color-performance-paper, #f3f3f0);
    --color-performance-border-emphasis: var(--color-performance-line, #d7d7d2);
  }

  /* ─── Hero ─── */
  .hero {
    position: relative;
    padding: var(--section-padding-lg, 8rem) var(--container-padding, 1.5rem)
      var(--section-padding, 6rem);
    overflow: hidden;
  }

  .hero-grid {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px);
    background-size: 60px 60px;
    mask-image: linear-gradient(to bottom, black 0%, transparent 80%);
    -webkit-mask-image: linear-gradient(to bottom, black 0%, transparent 80%);
    pointer-events: none;
  }

  .hero-content {
    position: relative;
    text-align: center;
    max-width: var(--content-width-xl);
    margin: 0 auto;
  }

  .hero-eyebrow {
    font-size: var(--text-performance-body-sm);
    text-transform: uppercase;
    letter-spacing: 0.15em;
    color: var(--color-performance-fg-muted);
    margin-bottom: var(--space-5, 1.5rem);
  }

  .hero-title {
    font-family: var(--font-performance-editorial);
    font-size: var(--text-performance-display);
    font-weight: var(--font-performance-editorial-weight, 400);
    color: var(--color-performance-fg-primary);
    margin-bottom: var(--space-5, 1.5rem);
    line-height: 1.02;
    letter-spacing: -0.04em;
  }

  .hero-subtitle {
    font-size: var(--text-performance-body-lg);
    color: var(--color-performance-fg-secondary);
    max-width: 42rem;
    margin: 0 auto;
    line-height: var(--leading-performance-relaxed);
  }

  .principle-card {
    max-width: 44rem;
    margin: 0 auto;
    padding: var(--space-8, 3rem) var(--space-7, 2.5rem);
    border-radius: var(--radius-performance-scale-xl, 16px);
    background: var(--color-performance-bg-pure);
    box-shadow: var(--glass-shine-soft);
    text-align: center;
  }

  .methodology-map-artifact {
    min-width: 0;
    overflow: hidden;
  }

  .principle-body {
    font-size: var(--text-performance-body-lg);
    color: var(--color-performance-fg-secondary);
    line-height: var(--leading-performance-relaxed);
  }

  .disciplines-stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-5, 1.5rem);
    max-width: 52rem;
    margin: 0 auto;
  }

  .discipline-card {
    position: relative;
    border-radius: var(--radius-performance-scale-xl, 16px);
    background: var(--color-performance-bg-pure);
    box-shadow: var(--glass-shine-soft);
    overflow: hidden;
    transition:
      border-color var(--duration-performance-standard) var(--ease-performance-standard),
      box-shadow var(--duration-performance-standard) var(--ease-performance-standard),
      transform var(--duration-bounce) var(--ease-bounce);
  }

  .discipline-card:hover {
    border-color: var(--color-performance-border-emphasis);
    box-shadow: var(--glass-shine-standard), var(--glass-outer-sm);
    transform: translateY(-2px);
  }

  .discipline-card::before {
    content: '';
    position: absolute;
    top: 0;
    left: 10%;
    right: 10%;
    height: 1px;
    background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.12), transparent);
  }

  .discipline-header {
    display: flex;
    align-items: flex-start;
    gap: var(--space-5, 1.5rem);
    padding: var(--space-6, 2rem) var(--space-6, 2rem) 0;
  }

  .discipline-level {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1, 0.25rem);
    flex-shrink: 0;
    min-width: 4.5rem;
  }

  .level-number {
    font-size: var(--text-performance-caption);
    font-weight: var(--font-performance-semibold);
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--color-performance-fg-muted);
  }

  .level-domain {
    font-size: var(--text-performance-caption);
    color: var(--color-performance-fg-tertiary);
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .discipline-meta {
    flex: 1;
  }

  .discipline-name {
    font-size: var(--text-performance-h2);
    font-weight: var(--font-performance-bold);
    color: var(--color-performance-fg-primary);
    letter-spacing: var(--tracking-performance-tight, -0.015em);
    margin-bottom: var(--space-1, 0.25rem);
  }

  .discipline-action {
    font-size: var(--text-performance-body-sm);
  }

  .action-label {
    color: var(--color-performance-fg-muted);
    margin-right: 0.35rem;
  }

  .action-value {
    color: var(--color-performance-fg-secondary);
    font-weight: var(--font-performance-semibold);
  }

  .discipline-question {
    padding: var(--space-5, 1.5rem) var(--space-6, 2rem);
    font-size: var(--text-performance-body-lg);
    font-style: italic;
    color: var(--color-performance-fg-primary);
    margin: var(--space-5, 1.5rem) 0 0;
    background: var(--color-performance-bg-subtle);
  }

  .question-mark {
    color: var(--color-performance-fg-muted);
    font-style: normal;
  }

  .discipline-body {
    padding: var(--space-5, 1.5rem) var(--space-6, 2rem) var(--space-6, 2rem);
  }

  .discipline-description {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-secondary);
    line-height: var(--leading-performance-relaxed);
    margin-bottom: var(--space-5, 1.5rem);
  }

  .discipline-outcome {
    padding: var(--space-4, 1rem) var(--space-5, 1.5rem);
    border-radius: var(--radius-performance-scale-lg, 12px);
    background: var(--color-performance-bg-surface);
  }

  .outcome-label {
    font-size: var(--text-performance-caption);
    font-weight: var(--font-performance-semibold);
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--color-performance-fg-muted);
    display: block;
    margin-bottom: var(--space-1, 0.25rem);
  }

  .outcome-text {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-primary);
    font-weight: var(--font-performance-medium);
  }

  .phases-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: var(--space-4, 1rem);
    max-width: var(--content-width-xl);
    margin: 0 auto;
  }

  .phase-card {
    position: relative;
    padding: var(--space-6, 2rem) var(--space-5, 1.5rem);
    border-radius: var(--radius-performance-scale-lg, 12px);
    background: var(--color-performance-bg-pure);
    box-shadow: var(--glass-shine-soft);
    text-align: center;
    transition:
      border-color var(--duration-performance-standard) var(--ease-performance-standard),
      box-shadow var(--duration-performance-standard) var(--ease-performance-standard),
      transform var(--duration-bounce) var(--ease-bounce);
  }

  .phase-card:hover {
    border-color: var(--color-performance-border-emphasis);
    box-shadow: var(--glass-shine-standard), var(--glass-outer-sm);
    transform: translateY(-2px);
  }

  .phase-weeks {
    font-size: var(--text-performance-caption);
    font-weight: var(--font-performance-semibold);
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--color-performance-fg-muted);
    margin-bottom: var(--space-3, 0.75rem);
  }

  .phase-name {
    font-size: var(--text-performance-body-lg);
    font-weight: var(--font-performance-semibold);
    color: var(--color-performance-fg-primary);
    margin-bottom: var(--space-2, 0.5rem);
  }

  .phase-description {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-secondary);
    line-height: var(--leading-performance-relaxed);
  }

  .phase-connector {
    display: none;
    position: absolute;
    right: -18px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--color-performance-fg-muted);
    z-index: 1;
  }

  @media (min-width: 769px) {
    .phase-connector {
      display: block;
    }
  }

  /* ─── Responsive ─── */
  @media (max-width: 1024px) {
    .phases-grid {
      grid-template-columns: repeat(2, 1fr);
    }
  }

  @media (max-width: 768px) {
    .hero {
      padding: var(--layout-3, 4rem) var(--container-padding, 1.5rem);
    }

    .hero-title {
      font-size: var(--text-performance-h1);
    }

    .phases-grid {
      grid-template-columns: 1fr;
      max-width: 24rem;
      margin: 0 auto;
    }

    .discipline-header {
      flex-direction: column;
      gap: var(--space-2, 0.5rem);
    }

    .discipline-level {
      flex-direction: row;
      gap: var(--space-2, 0.5rem);
    }

    .principle-card {
      padding: var(--space-6, 2rem) var(--space-5, 1.5rem);
    }
  }
</style>
