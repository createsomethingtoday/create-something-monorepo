<script lang="ts">
  import '$lib/styles/field-index.css';
  import type { PageData } from './$types';
  import { PropertyFunnel, SEO, type PerformanceDecisionItem } from '@create-something/canon';
  import type { Paper } from '@create-something/canon/types';

  let { data }: { data: PageData } = $props();

  const papers = $derived(data.papers);
  const categoryCount = $derived(
    new Set(papers.map((paper) => paper.category).filter(Boolean)).size
  );

  function isFileBasedPaper(paper: unknown): boolean {
    return (
      typeof paper === 'object' &&
      paper !== null &&
      (paper as { is_file_based?: boolean }).is_file_based === true
    );
  }

  function getPaperTimestamp(paper: Partial<Paper>): number {
    return new Date(paper.published_at || paper.created_at || paper.date || 0).getTime();
  }

  const featuredExperiments = $derived.by(
    () =>
      papers
        .filter((paper) => paper.featured || isFileBasedPaper(paper))
        .sort((left, right) => getPaperTimestamp(right) - getPaperTimestamp(left))
        .slice(0, 6) as Paper[]
  );

  const proofMetrics = $derived.by(() => [
    { value: `${papers.length}`, label: 'published papers and experiments' },
    { value: `${categoryCount}`, label: 'research categories' },
    { value: `${featuredExperiments.length}`, label: 'featured studies to inspect first' },
    { value: '3', label: 'layers: database, automation, and judgment' }
  ]);

  const decisionIntroductions = [
    'Check the method, costs, and failure notes behind each claim before borrowing the pattern.',
    'When theory starts sounding too smooth, run it live and watch where it trips.',
    'Once a pattern survives testing, give it clear limits, a recovery step, and a human owner.'
  ];

  const decisionStates: PerformanceDecisionItem[] = [
    {
      label: 'Read',
      summary: 'Check the logs',
      title: 'Start with what happened.',
      detail:
        'Every paper and experiment starts with a concrete snag, not a feature pitch. We keep the starting prompt, measured costs, and strange failure modes right beside the conclusion.',
      tone: 'allow',
      evidence: [
        'Names the exact workflow and the question we set out to test',
        'Links every claim to its method, build notes, or the research graph',
        'Calls out where the system stalled instead of editing out the friction'
      ],
      receipts: ['paper archive', 'methodology', 'research graph'],
      actions: [
        { label: 'Read papers', href: '/papers' },
        { label: 'See methodology', href: '/methodology' },
        { label: 'Open graph', href: '/graph' }
      ]
    },
    {
      label: 'Validate',
      summary: 'Test it live',
      title: 'Put the pattern on a live workbench.',
      detail:
        'Benchmarks on slides behave on cue. Real runtimes rarely do. When an answer depends on timing, state, or failure behavior, we test it live in .space instead of writing another paragraph.',
      tone: 'review',
      evidence: [
        'Tests one concrete runtime question instead of vague impressions',
        'Shows timing, state changes, and failure behavior in the open',
        'Writes tradeoffs for working builders, not leaderboard drama'
      ],
      receipts: ['runtime note', 'live trace', 'sandbox log'],
      actions: [{ label: 'Open .space', href: 'https://createsomething.space' }]
    },
    {
      label: 'Scope',
      summary: 'Carry it into delivery',
      title: 'Hand tested patterns to a team with clear limits.',
      detail:
        'Findings that hold up in testing become runbooks, release checks, and bounded client builds. When live operations or budgets are at stake, the work moves to a scoped engagement with a named owner.',
      tone: 'neutral',
      evidence: [
        'Separates data, automation, and human judgment so responsibilities stay clear',
        'Turns observed failure modes into explicit checks and recovery steps',
        'Names a human owner and a bounded first milestone before anything runs'
      ],
      receipts: ['handoff note', 'runbook check', 'mapping session'],
      actions: [
        {
          label: 'Open The Practice',
          href: 'https://createsomething.agency/practice?source=io&intent=research-to-practice&stage=qualify&lane=workflow_infrastructure'
        }
      ]
    }
  ];
</script>

<SEO
  title="Research | CREATE SOMETHING .io"
  description="Experiments, technical papers, and field notes from CREATE SOMETHING .io. We test our AI automation claims against real logs before trusting them in production."
  keywords="AI-native development research, MCP patterns, workflow evidence, automation operations, technical papers, governed execution research"
  ogImage="/og-image.png"
  propertyName="io"
/>

<div class="io-research-home">
  <section class="field-opening" aria-labelledby="research-title">
    <div class="field-opening-title">
      <p class="research-eyebrow">CREATE SOMETHING .io / Research and field notes</p>
      <h1 id="research-title">We test our own claims first.</h1>
    </div>
    <figure class="field-opening-art">
      <img
        src="/images/field-index/paper-comparison-v1-960.webp"
        srcset="/images/field-index/paper-comparison-v1-640.webp 640w, /images/field-index/paper-comparison-v1-960.webp 960w, /images/field-index/paper-comparison-v1-1536.webp 1536w"
        sizes="(min-width: 1200px) 480px, (min-width: 768px) 42vw, calc(100vw - 32px)"
        width="1536"
        height="1024"
        alt="Felt Canon lifts a curved paper model above its flat reference, comparing the two on a workshop mat."
        fetchpriority="high"
        decoding="async"
      />
      <figcaption>Concept illustration</figcaption>
    </figure>
    <p class="research-lede field-opening-lede">
      Most AI demos hide the billing log and edit out the part where a human grabbed the wheel.
      Here are our papers, tracked builds, and field notes, with the timestamps and broken runs left
      in.
    </p>
    <div class="research-actions field-opening-actions">
      <a class="research-action research-action-primary" href="/papers"
        >Read the papers <span aria-hidden="true">↗</span></a
      >
      <a class="research-action" href="/experiments">Browse experiments</a>
    </div>
  </section>

  <section class="research-collection" aria-labelledby="featured-title">
    <div class="research-section-heading">
      <div>
        <p class="research-eyebrow">Research index</p>
        <h2 id="featured-title">Featured studies</h2>
      </div>
      <a href="/papers">All papers <span aria-hidden="true">→</span></a>
    </div>
    <p>
      Start with the builds, papers, and field notes we pull up first when someone asks, "Did that
      actually work?"
    </p>
    <div class="research-artifacts">
      {#each featuredExperiments as paper}
        <a
          class="research-artifact"
          href={(paper as Paper & { route?: string }).route || `/experiments/${paper.slug}`}
        >
          <h3>{paper.title}</h3>
          <p>
            {paper.excerpt_short ||
              paper.excerpt ||
              paper.description ||
              'Open this study to inspect the method, numbers, and raw notes.'}
          </p>
          <span class="research-artifact-link">Read study <span aria-hidden="true">→</span></span
          >
        </a>
      {:else}
        <p class="research-empty">
          Explore the <a href="/papers">paper archive</a> or
          <a href="/experiments">experiment catalog</a>.
        </p>
      {/each}
    </div>
  </section>

  <div class="opening-proof">
    <dl class="research-metrics">
      {#each proofMetrics as metric}
        <div>
          <dt>{metric.label}</dt>
          <dd>{metric.value}</dd>
        </div>
      {/each}
    </dl>
  </div>

  <section class="research-method" aria-labelledby="method-title">
    <div class="research-section-heading">
      <div>
        <p class="research-eyebrow">How an idea graduates</p>
        <h2 id="method-title">A hunch doesn't ship until the logs agree.</h2>
      </div>
      <a href="/methodology">Read the methodology <span aria-hidden="true">→</span></a>
    </div>
    <p>
      Every pattern passes three checkpoints: log the build, test it live, and scope it for
      delivery only after it holds up.
    </p>
    <div class="research-decisions">
      {#each decisionStates as decision, index}
        <article>
          <p class="research-eyebrow">0{index + 1} / {decision.label} · {decision.summary}</p>
          <h3>{decision.title}</h3>
          <p>{decisionIntroductions[index]}</p>
          <details>
            <summary>Evidence to inspect</summary>
            <p>{decision.detail}</p>
            <ul>
              {#each decision.evidence ?? [] as item}<li>{item}</li>{/each}
            </ul>
          </details>
          <p class="research-receipts">{decision.receipts?.join(' / ')}</p>
          <div class="research-actions">
            {#each decision.actions ?? [] as action}<a href={action.href}
                >{action.label} <span aria-hidden="true">→</span></a
              >{/each}
          </div>
        </article>
      {/each}
    </div>
  </section>

  <details class="field-next">
    <summary>Where this research goes next</summary>
    <PropertyFunnel
      current="io"
      heading="Carry a tested finding into practice."
      description=".io runs the skeptical tests so the rest of CREATE SOMETHING doesn't have to guess. Inspect the papers and graph here, try live tools in .space, read operating standards on .ltd, and bring a workflow to .agency when you want a build partner."
      density="compact"
      handoff={{
        owner: 'Research editor',
        authority: 'Evidence before promotion',
        proof: 'Paper, graph, and method',
        state: 'ready'
      }}
    />
  </details>
</div>

<style>
  .opening-proof {
    width: min(80rem, 100%);
    margin: 1.5rem auto 2rem;
  }
</style>
