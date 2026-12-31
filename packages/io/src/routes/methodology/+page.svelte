<script lang="ts">
  import TaskOpening from '$lib/components/TaskOpening.svelte';
  import { SEO } from '@create-something/canon';

  const faqItems = [
    {
      question: 'How do you track AI development experiments?',
      answer:
        'Automated hooks log prompts, errors, human interventions, session duration, and provider API costs as we build. That turns rough memory into data another builder can check.'
    },
    {
      question: 'How is this different from an AI dev blog?',
      answer:
        'Most AI blogs post the finished screenshot and skip the detours. We log the full build: hours spent, API costs, errors hit, and every time a human stepped in.'
    },
    {
      question: 'Why treat AI-native development differently?',
      answer:
        'Code generated with a model fails in odd ways that hand-typed code rarely does. Measuring time, cost, and intervention counts shows where the model helped and where it drifted.'
    },
    {
      question: 'How do you decide if an experiment succeeded?',
      answer:
        'We track completion time, API and hosting costs, error rates, human interventions, and whether the output holds up. A fast build that breaks on first real use does not count as a win.'
    },
    {
      question: 'Can I reproduce these experiments?',
      answer:
        'Yes. Each tracked build publishes the tools used, starting prompts, architecture calls, and intervention notes. That gives other builders enough detail to rerun the test or challenge our findings.'
    }
  ];
</script>

<SEO
  title="Research methodology"
  description="How CREATE SOMETHING .io logs AI-native builds with measured API costs, error counts, and human interventions so every claim can be checked."
  keywords="research methodology, experiment tracking, AI-native development, reproducible research, scientific method, Claude Code, systems thinking"
  canonical="https://createsomething.io/methodology"
  propertyName="io"
  {faqItems}
  breadcrumbs={[
    { name: 'Home', url: 'https://createsomething.io/' },
    { name: 'Methodology', url: 'https://createsomething.io/methodology' }
  ]}
/>

<!-- Hero Section -->
<TaskOpening scene="controlled-load" caption="An agent applies a controlled load to inspect how a material behaves.">
<div class="io-method-opening relative pt-32 pb-16 px-6">
  <div class="max-w-4xl mx-auto">
    <div class="space-y-8 animate-reveal">
      <h1 class="mb-8">Research methodology</h1>

      <p class="hero-lead">
        Anyone can post a screenshot of an app and call it magic. We log the
        <strong>process</strong>, including the API meter and every place a human had to step in
        and fix the build.
      </p>

      <p class="hero-subtext">
        Every tracked build runs with automated hooks, provider billing data, measured session
        times, and intervention notes. That turns "trust me, it was fast" into evidence another
        builder can verify.
      </p>
    </div>
  </div>


</div>
</TaskOpening>

<!-- The Process Visual -->
<section class="py-16 px-6">
  <div class="max-w-6xl mx-auto">
    <div>
      <h2 class="mb-12 text-center">How we work</h2>

      <!-- Pipeline Visual -->
      <div class="grid grid-cols-1 md:grid-cols-4 gap-6 mb-12">
        {#each [
          {
            step: '1. Build',
            title: 'Claude Code',
            description: 'Build working software with Claude Code in the loop.',
            icon: 'M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5'
          },
          {
            step: '2. Track',
            title: 'Auto-log',
            description: 'Hooks record every prompt, error, and manual rescue.',
            icon: 'M22 12h-4l-3 9L9 3l-3 9H2'
          },
          {
            step: '3. Analyze',
            title: 'Measured numbers',
            description: 'Pull costs, session durations, and error counts from provider APIs.',
            icon: 'M22 7l-8.5 8.5-5-5L1 18'
          },
          {
            step: '4. Publish',
            title: 'Open write-ups',
            description: 'Show what held up, what broke, and why.',
            icon: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zM4 2v20M20 8h-6V2'
          }
        ] as item, index}
          <div class="relative p-6 card animate-reveal" style="--delay: {index + 1}">
            <div class="mb-4 icon">
              <svg
                class="w-10 h-10 icon"
                stroke-width="1.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
              >
                <path d={item.icon} stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </div>
            <div class="card-step mb-2">{item.step}</div>
            <h3 class="metric-label mb-2">
              {item.title}
            </h3>
            <p class="card-description">
              {item.description}
            </p>

            <!-- Arrow -->
            {#if index < 3}
              <div
                class="hidden md:block absolute -right-3 top-1/2 transform -translate-y-1/2 arrow"
              >
                <svg
                  class="w-6 h-6 arrow"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                >
                  <path d="M9 18l6-6-6-6" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </div>
            {/if}
          </div>
        {/each}
      </div>

      <div class="text-center">
        <p class="emphasis-text">A lab notebook, not a highlight reel.</p>
      </div>
    </div>
  </div>
</section>

<!-- What We Track -->
<section class="py-16 px-6">
  <div class="max-w-4xl mx-auto">
    <div class="space-y-8">
      <h2 class="mb-8">What gets logged on every build</h2>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
        {#each [
          {
            metric: 'Prompts',
            description: 'Captured automatically via Claude Code hooks, awkward phrasing included.',
            example: '47 iterations logged'
          },
          {
            metric: 'Errors',
            description: 'Exact failure counts and how long each fix took.',
            example: '23 errors, avg fix: 8 min'
          },
          {
            metric: 'Costs',
            description: 'Token spend and hosting costs pulled from provider APIs.',
            example: '$18.50 Claude + $8.30 Cloudflare'
          },
          {
            metric: 'Interventions',
            description: 'Every time the model got stuck and a human took over.',
            example: '12 manual fixes documented'
          },
          {
            metric: 'Time',
            description: 'Measured session hours, not after-the-fact guesses.',
            example: '26 hours actual vs 120 estimated'
          },
          {
            metric: 'Architecture',
            description: 'Choices we kept, alternatives we rejected, and what broke first.',
            example: 'Workflows over Workers (why)'
          }
        ] as item, index}
          <div class="p-6 card animate-reveal" style="--delay: {index + 1}">
            <h3 class="metric-label mb-2">
              {item.metric}
            </h3>
            <p class="principle-description mb-3">
              {item.description}
            </p>
            <code class="metric-example">
              {item.example}
            </code>
          </div>
        {/each}
      </div>
    </div>
  </div>
</section>

<!-- Displaying Evidence (Tufte Section) -->
<section class="py-16 px-6">
  <div class="max-w-4xl mx-auto">
    <div class="space-y-8">
      <h2 class="mb-8">Displaying evidence</h2>

      <p class="canon-intro">
        Good logs still fail if you bury them under glossy dashboards. How we
        <strong>display</strong> the numbers decides whether a skeptical reader trusts them, so we
        follow Edward Tufte.
      </p>

      <div class="p-6 quote-box">
        <p class="quote-text">
          "Excellence in statistical graphics consists of complex ideas communicated with clarity,
          precision, and efficiency."
          <span class="quote-author block mt-2"
            >— Edward Tufte, The Visual Display of Quantitative Information</span
          >
        </p>
      </div>

      <!-- Tufte's Principles Applied -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-6 mt-8">
        {#each [{ principle: 'Maximize data-ink ratio', description: 'Every pixel should carry a fact. Strip out decorative chrome that gets in the way of the numbers.', application: 'Sparklines show trends in 12 pixels instead of bloated charts wrapped in thick frames.' }, { principle: 'Show data variation', description: 'Display movement and drift over time, not flattering single-day snapshots.', application: 'Inline trends sit right beside each metric so changes show up immediately.' }, { principle: 'High data density', description: 'Pack meaningful comparisons into a calm surface instead of giant vanity cards.', application: 'Tables show 10 experiments with counts and percentages where flashy dashboards fit 3.' }, { principle: 'Integrate text and data', description: "Put labels, numbers, and context together so readers don't have to hunt through a separate legend.", application: 'Property stats place count, share, and trend inline on one clean line.' }, { principle: 'Small multiples', description: 'Line up identical views side by side so anomalies jump out on their own.', application: 'A 7-day grid makes weekly spikes obvious at a single glance.' }, { principle: 'Remove chartjunk', description: 'Cut gradients, drop shadows, and faux-3D bars that mostly advertise the charting library.', application: 'Thin borders and flat surfaces let the measurements speak.' }] as item, index}
          <div class="p-5 card animate-reveal" style="--delay: {index + 1}">
            <h3 class="principle-title mb-2">
              {item.principle}
            </h3>
            <p class="principle-description mb-3">
              {item.description}
            </p>
            <div class="pt-3 divider-top">
              <p class="stat-label">
                <strong class="list-text">In our analytics:</strong>
                {item.application}
              </p>
            </div>
          </div>
        {/each}
      </div>

      <!-- Why This Matters for Research -->
      <div class="mt-8 p-6 card">
        <h3 class="author-name mb-4">Why visualization standards matter</h3>
        <div class="space-y-4 list-text">
          <p>
            <strong class="work-title">Credibility:</strong> When numbers hide behind glowing gauges
            and heavy decoration, experienced readers assume the real story is unflattering.
          </p>
          <p>
            <strong class="work-title">Reproducibility:</strong> Clean tables, sparklines, and
            small multiples make patterns easy to check without taking our summary on faith.
          </p>
          <p>
            <strong class="work-title">Efficiency:</strong> Working builders read to make a call,
            not to admire our CSS. High density gets you to the point faster.
          </p>
        </div>
      </div>

      <!-- See It In Action -->
      <div class="text-center mt-8">
        <p class="mode-value mb-4">
          We hold our own analytics dashboard and experiment write-ups to these same rules.
        </p>
        <a href="/admin/analytics" class="inline-flex items-center gap-2 px-6 py-3 cta-button">
          <span>View analytics dashboard</span>
          <svg
            class="w-4 h-4"
            stroke-width="2"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
          >
            <path d="M5 12h14M12 5l7 7-7 7" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </a>
      </div>
    </div>
  </div>
</section>

<!-- Three Tracking Modes -->
<section class="py-16 px-6">
  <div class="max-w-4xl mx-auto">
    <div class="space-y-8">
      <h2 class="mb-8">Three tracking modes</h2>

      <div class="space-y-6">
        {#each [
          {
            mode: 'Real-time tracking',
            tag: 'Preferred',
            description: 'Start logging before the first prompt. Hooks record every iteration, error, API cost, and manual fix as it happens.',
            dataQuality: 'High confidence. Direct measurements from hooks and billing APIs.',
            useCase: 'New experiments built from scratch.'
          },
          {
            mode: 'Mid-flight tracking',
            tag: 'Practical',
            description: 'Start logging mid-build when a prototype turns worth studying. Combines live hooks with git history reconstruction.',
            dataQuality: 'Mixed confidence. Reconstructed history before start, exact logs afterward.',
            useCase: 'Active builds that grow into formal experiments.'
          },
          {
            mode: 'Retroactive documentation',
            tag: 'Better than folklore',
            description: 'Reconstruct an already-shipped project from git history, billing records, and operator notes, with missing data marked explicitly.',
            dataQuality: 'Lower confidence. Estimates and missing context are marked explicitly.',
            useCase: 'Shipped systems with useful production telemetry.'
          }
        ] as item, index}
          <div class="p-6 card animate-reveal" style="--delay: {index + 1}">
            <div class="flex items-start justify-between mb-3">
              <h3 class="metric-label">
                {item.mode}
              </h3>
              <span class="tag px-2 py-1">
                {item.tag}
              </span>
            </div>
            <p class="mode-description mb-4">
              {item.description}
            </p>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mode-value">
              <div>
                <span class="mode-label">Data quality:</span>
                <p class="list-text">{item.dataQuality}</p>
              </div>
              <div>
                <span class="mode-label">Use case:</span>
                <p class="list-text">{item.useCase}</p>
              </div>
            </div>
          </div>
        {/each}
      </div>
    </div>
  </div>
</section>

<!-- Why This Matters -->
<section class="py-16 px-6">
  <div class="max-w-4xl mx-auto">
    <div class="space-y-8">
      <h2 class="mb-8">Why log the full build</h2>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-8">
        <div class="space-y-4">
          <h3 class="metric-label">Without tracking</h3>
          <ul class="space-y-3 list-text">
            {#each ['"I built X with AI in an afternoon" (uncheckable anecdote)', 'No way to reproduce the build', 'Hidden costs and edited-out failures', 'One more unverified AI highlight post'] as item}
              <li class="flex items-start gap-3">
                <svg
                  class="w-5 h-5 checklist-icon flex-shrink-0 mt-0.5"
                  stroke-width="1.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                >
                  <path d="M18 6L6 18M6 6l12 12" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
                <span>{item}</span>
              </li>
            {/each}
          </ul>
        </div>

        <div class="space-y-4">
          <h3 class="metric-label">With tracking</h3>
          <ul class="space-y-3 list-text">
            {#each ['"I built X: 26 hrs, $27, 78% savings" (checkable log)', 'Steps and prompts another team can rerun', 'Logged error counts and intervention notes', 'Field research you can argue with productively'] as item}
              <li class="flex items-start gap-3">
                <svg
                  class="w-5 h-5 checklist-icon flex-shrink-0 mt-0.5"
                  stroke-width="1.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                >
                  <path d="M20 6L9 17l-5-5" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
                <span>{item}</span>
              </li>
            {/each}
          </ul>
        </div>
      </div>

      <div class="p-6 card mt-8">
        <p class="canon-intro">
          Logging turns "prompt and pray" into
          <strong>repeatable testing with numbers you can challenge</strong>. If our claim is wrong,
          the published logs should make it easy for you to prove it.
        </p>
      </div>
    </div>
  </div>
</section>

<!-- For Researchers -->
<section class="py-16 px-6">
  <div class="max-w-4xl mx-auto">
    <div class="space-y-8">
      <h2 class="mb-8">Use this setup on your own builds</h2>

      <p class="hero-subtext">
        Want the same logging on your own AI-native projects? The tracking harness ships as a Claude
        Code skill so you don't have to babysit a stopwatch.
      </p>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
        {#each [{ step: '1', title: 'Install the skill', description: 'Add the experiment tracker to your Claude Code setup.' }, { step: '2', title: 'Build with hooks on', description: 'Work normally while hooks log prompts, errors, and interventions.' }, { step: '3', title: 'Publish the findings', description: 'Turn the raw logs into a paper others can verify.' }] as item, index}
          <div class="p-6 card text-center animate-reveal" style="--delay: {index + 1}">
            <div class="step-number mb-3">{item.step}</div>
            <h3 class="principle-title mb-2">
              {item.title}
            </h3>
            <p class="card-description">
              {item.description}
            </p>
          </div>
        {/each}
      </div>

      <div class="flex flex-col sm:flex-row gap-4 justify-center mt-8">
        <a
          href="https://github.com/createsomethingtoday/create-something-experiments"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center justify-center gap-2 px-6 py-3 cta-button-primary"
        >
          <span>View on GitHub</span>
          <svg
            class="w-4 h-4"
            stroke-width="2"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
          >
            <path d="M5 12h14M12 5l7 7-7 7" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </a>

        <a
          href="/experiments/zoom-transcript-automation-experiment"
          class="inline-flex items-center justify-center gap-2 px-6 py-3 cta-button"
        >
          <span>See an example experiment</span>
        </a>
      </div>
    </div>
  </div>
</section>

<!-- Example from Experiment #1 -->
<section class="py-16 px-6 section-border">
  <div class="max-w-4xl mx-auto">
    <div class="space-y-8">
      <h2 class="mb-8">Methodology in action</h2>

      <p class="hero-subtext">
        Measured numbers from
        <a href="/experiments/zoom-transcript-automation-experiment" class="link-text"
          >Experiment #1: Zoom Transcript Automation</a
        >.
      </p>

      <div class="p-6 card">
        <div class="space-y-4">
          <div class="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
            <div class="p-4 stat-card">
              <div class="stat-value">26</div>
              <div class="stat-label">Hours</div>
            </div>
            <div class="p-4 stat-card">
              <div class="stat-value">47</div>
              <div class="stat-label">Errors</div>
            </div>
            <div class="p-4 stat-card">
              <div class="stat-value">12</div>
              <div class="stat-label">Interventions</div>
            </div>
            <div class="p-4 stat-card">
              <div class="stat-value">78%</div>
              <div class="stat-label">Time savings</div>
            </div>
          </div>

          <div class="pt-4 divider-top">
            <p class="mode-value">
              <strong class="work-title">Data sources:</strong> Real-time prompt hooks, Claude Code
              Analytics API, Cloudflare billing API, and git commit history.
            </p>
          </div>

          <div class="pt-2">
            <p class="mode-value">
              <strong class="work-title">Reproducibility:</strong> Starting prompt, tracking logs,
              and architecture decisions are published with the write-up.
            </p>
          </div>
        </div>
      </div>

      <div class="text-center">
        <a
          href="/experiments/zoom-transcript-automation-experiment"
          class="inline-flex items-center gap-2 link-text"
        >
          Read the full experiment
          <svg
            class="w-4 h-4"
            stroke-width="2"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
          >
            <path d="M5 12h14M12 5l7 7-7 7" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </a>
      </div>
    </div>
  </div>
</section>

<!-- Canon & Influences -->
<section class="py-16 px-6 section-border">
  <div class="max-w-4xl mx-auto">
    <div class="space-y-8">
      <h2 class="mb-8">Canon and influences</h2>

      <p class="hero-subtext">
        Careful observation is older than LLMs. Our method builds on designers, statisticians, and
        builders who spent decades proving that clarity beats theater.
      </p>

      <!-- Masters -->
      <div class="mt-8">
        <h3 class="mb-6">Masters</h3>

        <!-- Edward Tufte -->
        <div class="p-6 card">
          <div class="flex items-start justify-between mb-4">
            <div>
              <h4 class="metric-label">Edward R. Tufte</h4>
              <p class="author-title mt-1">Professor Emeritus, Yale University</p>
            </div>
            <div class="badge px-3 py-1">Data visualization</div>
          </div>

          <div class="space-y-4 list-text">
            <p>
              <strong class="work-title">Work:</strong>
              <em>The Visual Display of Quantitative Information</em> (1983)
            </p>

            <p>
              <strong class="work-title">Influence on CREATE SOMETHING:</strong>
              Tufte's rules for quantitative graphics govern how we present experiment tables,
              analytics dashboards, and paper figures. His data-ink ratio keeps us from dressing
              weak numbers in expensive clothes.
            </p>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
              <div>
                <p class="mode-value mb-2"><strong>Core principles we apply:</strong></p>
                <ul class="principle-item space-y-1 list-disc list-inside">
                  <li>Maximize the data-ink ratio</li>
                  <li>Show data variation, not styling variation</li>
                  <li>Cut decorative chartjunk</li>
                </ul>
              </div>
              <div>
                <p class="mode-value mb-2"><strong>Implemented in:</strong></p>
                <ul class="principle-item space-y-1 list-disc list-inside">
                  <li>Analytics dashboard layout</li>
                  <li>Experiment metric summaries</li>
                  <li>Research paper tables and figures</li>
                </ul>
              </div>
            </div>

            <div class="pt-4 divider-top flex gap-4 flex-wrap footer-links">
              <a
                href="https://createsomething.ltd/masters/edward-tufte"
                class="footer-link inline-flex items-center gap-1 font-medium"
              >
                <span>Full Canon entry</span>
                <svg
                  class="w-3 h-3"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <path d="M5 12h14M12 5l7 7-7 7" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </a>
              <a
                href="https://www.edwardtufte.com/tufte/"
                target="_blank"
                rel="noopener noreferrer"
                class="footer-link inline-flex items-center gap-1"
              >
                <span>Official site</span>
                <svg
                  class="w-3 h-3"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <path
                    d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </a>
            </div>
          </div>
        </div>
      </div>

      <!-- How We Build Canon -->
      <div class="mt-8 p-6 quote-box">
        <h4 class="principle-title mb-3">How work enters the Canon</h4>
        <div class="list-text space-y-3">
          <p>Someone only earns a "Master" entry here when their work passes four plain tests:</p>
          <ul class="space-y-2 list-disc list-inside ml-2">
            <li>
              <strong class="work-title">Foundational impact:</strong> principles strong enough to
              build a practice on.
            </li>
            <li>
              <strong class="work-title">Hands-on use:</strong> implemented in our real code or
              papers, not merely admired on a shelf.
            </li>
            <li>
              <strong class="work-title">Evidence over fashion:</strong> grounded in observation and
              repeatable craft, not trend pieces.
            </li>
            <li>
              <strong class="work-title">Long half-life:</strong> ideas that still hold up after the
              current tooling cycle ages out.
            </li>
          </ul>
          <p class="pt-3 divider-top mt-4">
            Our Canon grows by use, not by wish list. We don't add a thinker until their rules have
            held up on a real build.
          </p>
        </div>
      </div>

      <!-- Full Canon Reference -->
      <div class="mt-8 text-center">
        <p class="mode-value mb-4">
          Full biographies, principles, quotes, and source links live at CREATE SOMETHING .ltd.
        </p>
        <a
          href="https://createsomething.ltd/masters"
          class="inline-flex items-center gap-2 px-6 py-3 cta-button"
        >
          <span>Explore all masters</span>
          <svg
            class="w-4 h-4"
            stroke-width="2"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
          >
            <path d="M5 12h14M12 5l7 7-7 7" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </a>
        <p class="stat-label mt-4">Dieter Rams · Mies van der Rohe · Edward Tufte · Jony Ive</p>
      </div>
    </div>
  </div>
</section>

<style>
  /* ==========================================================================
     Methodology Page - Canon Design Tokens
     All styles derive from shared Canon tokens
     ========================================================================== */

  /* Hero Section */
  .hero-lead {
    font-size: var(--text-performance-body-lg);
    color: var(--color-performance-fg-secondary);
    line-height: var(--leading-performance-relaxed);
  }

  .hero-subtext {
    font-size: var(--text-performance-body);
    color: var(--color-performance-fg-tertiary);
    line-height: var(--leading-performance-relaxed);
  }

  /* Section Headers - h2 uses base styles from Canon */
  :global(.section-subtitle) {
    font-size: var(--text-performance-body-lg);
    color: var(--color-performance-fg-secondary);
  }

  /* Cards */
  .card {
    background: var(--color-performance-bg-surface);
    border-radius: var(--radius-performance-scale-lg);
  }

  .card-step {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-muted);
  }

  :global(.card-title) {
    font-size: var(--text-performance-body-lg);
    font-weight: var(--font-performance-semibold);
    color: var(--color-performance-fg-primary);
  }

  .card-description {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
  }

  /* Icons */
  .icon {
    color: var(--color-performance-fg-secondary);
  }

  .arrow {
    color: var(--color-performance-fg-subtle);
  }

  /* Typography Variants */
  .emphasis-text {
    font-size: var(--text-performance-body-lg);
    color: var(--color-performance-fg-secondary);
    font-weight: var(--font-performance-medium);
  }

  .metric-label {
    font-size: var(--text-performance-body-lg);
    font-weight: var(--font-performance-semibold);
    color: var(--color-performance-fg-primary);
  }

  :global(.metric-description) {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
  }

  .metric-example {
    font-size: var(--text-performance-caption);
    color: var(--color-performance-fg-muted);
    background: var(--color-performance-hover);
    padding: 0.25rem 0.5rem;
    border-radius: var(--radius-performance-scale-sm);
  }

  /* Quote Box */
  .quote-box {
    background: var(--color-performance-hover);
    border: 1px solid var(--color-performance-border-emphasis);
    border-radius: var(--radius-performance-scale-lg);
  }

  .quote-text {
    color: var(--color-performance-fg-secondary);
    font-style: italic;
  }

  .quote-author {
    color: var(--color-performance-fg-muted);
    font-size: var(--text-performance-body-sm);
  }

  /* Principles */
  .principle-title {
    font-size: var(--text-performance-body);
    font-weight: var(--font-performance-semibold);
    color: var(--color-performance-fg-primary);
  }

  .principle-description {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
  }

  :global(.principle-application) {
    font-size: var(--text-performance-caption);
    color: var(--color-performance-fg-muted);
  }

  :global(.principle-label) {
    color: var(--color-performance-fg-tertiary);
  }

  /* Borders */


  /* Lists */
  .checklist-icon {
    color: var(--color-performance-fg-muted);
  }

  .list-text {
    color: var(--color-performance-fg-tertiary);
  }

  /* Buttons */
  .cta-button {
    background: var(--color-performance-hover);
    color: var(--color-performance-fg-primary);
    border: 1px solid var(--color-performance-border-emphasis);
    font-weight: var(--font-performance-semibold);
    border-radius: var(--radius-performance-scale-full);
    transition: all var(--duration-performance-standard) var(--ease-performance-standard);
  }

  .cta-button:hover {
    background: var(--color-performance-active);
    border-color: var(--color-performance-border-strong);
  }

  .cta-button-primary {
    background: var(--color-performance-fg-primary);
    color: var(--color-performance-bg-pure);
    font-weight: var(--font-performance-semibold);
    border-radius: var(--radius-performance-scale-full);
    transition: all var(--duration-performance-standard) var(--ease-performance-standard);
  }

  .cta-button-primary:hover {
    background: var(--color-performance-fg-secondary);
  }

  /* Links */
  .link-text {
    color: var(--color-performance-fg-primary);
  }

  .link-text:hover {
    text-decoration: underline;
  }

  /* Tags & Badges */
  .tag {
    font-size: var(--text-performance-caption);
    background: var(--color-performance-hover);
    color: var(--color-performance-fg-tertiary);
    border-radius: var(--radius-performance-scale-sm);
  }

  .badge {
    font-size: var(--text-performance-caption);
    background: var(--color-performance-hover);
    color: var(--color-performance-fg-tertiary);
    border-radius: var(--radius-performance-scale-full);
  }

  /* Mode Cards */
  :global(.mode-title) {
    font-size: var(--text-performance-body-lg);
    font-weight: var(--font-performance-semibold);
    color: var(--color-performance-fg-primary);
  }

  .mode-description {
    color: var(--color-performance-fg-secondary);
  }

  .mode-label {
    color: var(--color-performance-fg-muted);
  }

  .mode-value {
    color: var(--color-performance-fg-tertiary);
  }

  /* Stats */
  .stat-value {
    font-size: var(--text-performance-h2);
    font-weight: var(--font-performance-bold);
    color: var(--color-performance-fg-primary);
  }

  .stat-label {
    font-size: var(--text-performance-caption);
    color: var(--color-performance-fg-muted);
  }

  .stat-card {
    background: var(--color-performance-hover);
    border-radius: var(--radius-performance-scale-sm);
  }

  /* Info */
  :global(.info-label) {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
  }

  :global(.info-value) {
    color: var(--color-performance-fg-primary);
  }

  /* Steps */
  .step-number {
    font-weight: var(--font-performance-bold);
    color: var(--color-performance-fg-subtle);
  }

  :global(.step-title) {
    font-size: var(--text-performance-body);
    font-weight: var(--font-performance-semibold);
    color: var(--color-performance-fg-primary);
  }

  :global(.step-description) {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
  }

  /* Authors */
  .author-name {
    font-size: var(--text-performance-body-lg);
    font-weight: var(--font-performance-semibold);
    color: var(--color-performance-fg-primary);
  }

  .author-title {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-muted);
  }

  /* Work Titles */
  .work-title {
    color: var(--color-performance-fg-primary);
  }

  :global(.work-description) {
    color: var(--color-performance-fg-secondary);
  }

  .principle-item {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
  }

  /* Footer Links */
  .footer-link {
    color: var(--color-performance-fg-secondary);
    transition: color var(--duration-performance-standard) var(--ease-performance-standard);
  }

  .footer-link:hover {
    color: var(--color-performance-fg-primary);
  }

  :global(.footer-text) {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
  }

  .footer-links {
    font-size: var(--text-performance-body-sm);
  }

  /* Canon Intro */
  .canon-intro {
    font-size: var(--text-performance-body);
    color: var(--color-performance-fg-secondary);
  }

  :global(.canon-note) {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-secondary);
  }

  /* Animations - Canon duration */
  .animate-reveal {
    opacity: 0;
    transform: translateY(20px);
    animation: reveal var(--duration-performance-complex) var(--ease-performance-standard) forwards;
    animation-delay: calc(var(--delay, 0) * 100ms);
  }

  @keyframes reveal {
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .animate-reveal {
      animation: none;
      opacity: 1;
      transform: none;
    }
  }
</style>
