<script lang="ts">
  import AgencyHeroFrame from '$lib/components/AgencyHeroFrame.svelte';
  import {
    Button,
    PerformanceCardGrid,
    PerformanceConversionHandoff,
    PerformanceNarrativeStage,
    PerformancePageSection,
    SEO,
    type PerformanceCardItem,
    type PerformanceCtaItem,
    type PerformanceNarrativeScene
  } from '@create-something/canon';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';

  const reliabilitySummary: PerformanceCardItem[] = [
    {
      eyebrow: 'Layer',
      icon: 'settings',
      title: 'CREATE SOMETHING Control',
      detail:
        'Ongoing reliability support for live AI agents and workflows connected to real business tools.'
    },
    {
      eyebrow: 'State',
      icon: 'check',
      title: 'Allowed, approval-needed, blocked',
      detail:
        'Every action has an explicit state before a workflow touches revenue, customer records, or production systems.'
    },
    {
      eyebrow: 'Receipt',
      icon: 'document',
      title: 'Evidence after every handoff',
      detail:
        'Operators see what ran, what stopped, who approved it, and how to roll back if needed.'
    }
  ];

  const failureModes: PerformanceCardItem[] = [
    {
      eyebrow: '01',
      icon: 'warning',
      title: 'Prompt drift',
      detail:
        "The business shifts, edge cases stack up, and last quarter's clever prompt drifts off-script."
    },
    {
      eyebrow: '02',
      icon: 'warning',
      title: 'Policy gaps',
      detail:
        'The rules never state when the model must pause or refuse. One polished wrong answer undoes months of careful work.'
    },
    {
      eyebrow: '03',
      icon: 'warning',
      title: 'Orphaned connections',
      detail:
        'APIs change, tokens expire mid-run, and a workflow keeps reporting green while dropping jobs.'
    }
  ];

  const controlLayer: PerformanceCardItem[] = [
    {
      eyebrow: 'Prompt',
      icon: 'edit',
      title: 'Optimization loop',
      detail:
        'Inspect real outputs, tighten instructions, and catch drift as edge cases and business rules evolve.'
    },
    {
      eyebrow: 'Agent',
      icon: 'refresh',
      title: 'Orchestration',
      detail:
        "Keep agents and tools out of each other's way so work doesn't collide, double-fire, or vanish."
    },
    {
      eyebrow: 'Policy',
      icon: 'check',
      title: 'Decision rules',
      detail:
        'Write down what runs automatically, what waits for human approval, and what stops cold.'
    },
    {
      eyebrow: 'Evidence',
      icon: 'document',
      title: 'Monitoring and receipts',
      detail:
        'Track uptime, accuracy, cost, latency, alerts, releases, and recovery notes in one inspectable trail.'
    }
  ];

  const tiers: PerformanceCardItem[] = [
    {
      eyebrow: 'Database',
      icon: 'folder',
      title: 'What your systems know',
      detail: 'Records, accounts, schemas, and source files. Everything the workflow reads before making a move.'
    },
    {
      eyebrow: 'Automation',
      icon: 'settings',
      title: 'What your workflows do',
      detail: 'Tools, connectors, and execution paths that move, transform, and notify across your stack.'
    },
    {
      eyebrow: 'Judgment',
      icon: 'check',
      title: 'What should happen',
      detail: 'Approval rules, blocked states, oversight, and the evidence trail that keeps operators in charge.'
    }
  ];

  const plans: PerformanceCardItem[] = [
    {
      eyebrow: '$1,500-$2,000/mo',
      icon: 'settings',
      title: 'Workflow Control Core',
      detail: 'For one or two live workflows that need steady monitoring and tuning.',
      points: [
        'Operating baseline',
        'Weekly prompt and policy tuning',
        'Monthly reporting',
        'Drift correction'
      ]
    },
    {
      eyebrow: '$2,000-$3,000/mo',
      icon: 'refresh',
      title: 'Workflow Control Growth',
      detail: 'For three to five workflows that share handoffs, approvals, and orchestration.',
      points: [
        'Cross-agent handoffs',
        'Approval operations',
        'Golden-task checks',
        'Bi-weekly optimization'
      ]
    },
    {
      eyebrow: 'Custom',
      icon: 'warning',
      title: 'Regulated / Multi-team',
      detail: 'For multi-team or regulated stacks that require audit trails, formal reporting, and scoped expansion.',
      points: ['Advanced controls', 'Dashboards', 'Quarterly review', 'Direct architect access']
    }
  ];

  const audienceCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Systems live',
      icon: 'settings',
      title: 'Connections already run',
      detail: 'You already have one or more MCP-backed or cross-system workflows running outside a sandbox.'
    },
    {
      eyebrow: 'Risk visible',
      icon: 'warning',
      title: 'Automation touches judgment',
      detail:
        'A bad output can hit customers, billing, operations, or compliance instead of staying harmlessly in a draft.'
    },
    {
      eyebrow: 'Ownership needed',
      icon: 'user',
      title: 'Operators need clarity',
      detail: 'Your team needs to see what ran, what paused, and who signs off on the next move.'
    }
  ];

  const enterpriseScenes: PerformanceNarrativeScene[] = [
    {
      id: 'risk',
      label: 'Risk',
      summary: 'Entropy shows up after launch',
      title: 'Decide who owns the failure after launch.',
      detail:
        'Prompts age, tokens expire, and upstream APIs move without asking. Live workflows need a named owner, a clear history, and a clean way to pause and recover.',
      tone: 'block',
      evidence: ['prompt drift', 'policy gaps', 'orphaned connections']
    },
    {
      id: 'control',
      label: 'Control',
      summary: 'Keep live work legible',
      title: 'Keep permissions in step with reality.',
      detail:
        'Scheduled reviews, written decision rules, monitoring, and evidence logs keep your team ahead of the system instead of chasing it.',
      tone: 'review',
      receipts: ['prompt loop', 'orchestration', 'policy rules', 'operating evidence']
    },
    {
      id: 'model',
      label: 'Model',
      summary: 'Three layers, right cadence',
      title: 'Pay for the oversight the workflow warrants.',
      detail:
        'Your operating plan matches the number of live workflows, the risk of their actions, and the review cadence you need.',
      tone: 'allow'
    },
    {
      id: 'fit',
      label: 'Fit',
      summary: 'Automation is infrastructure',
      title: 'Built for live workflows with real operational stakes.',
      detail:
        'Control makes the most sense once connections are already running, mistakes cost real money, and operators need clear answers fast.',
      tone: 'neutral'
    }
  ];

  const faqItems = [
    {
      question: 'When does an enterprise need CREATE SOMETHING Control?',
      answer:
        'Control fits teams already running live workflows that now need explicit execution states, approval rules, monitoring, and operating receipts.'
    },
    {
      question: 'What should follow the first live workflow pilot?',
      answer:
        'Once the first pilot ships, add written policy rules, evaluation checks, monitoring, incident recovery paths, release notes, and a steady review rhythm.'
    },
    {
      question: 'How does enterprise workflow reliability stay auditable?',
      answer:
        'Every live run attaches its evidence, runbook reference, release notes, blocked-state reasons, and human approval record directly to the operating path.'
    }
  ];

  const ctaItems: PerformanceCtaItem[] = [
    {
      label: 'Bring',
      icon: 'folder',
      title: 'One live workflow',
      detail: 'The workflow, its owner, the connected tools, and the risk boundary.'
    },
    {
      label: 'Define',
      icon: 'check',
      title: 'Control states',
      detail: 'Allowed actions, approval steps, blocked states, and recovery paths.'
    },
    {
      label: 'Operate',
      icon: 'document',
      title: 'Receipts',
      detail: 'Evidence, runbook, release notes, and a steady review rhythm.'
    }
  ];
</script>

<SEO
  title="CREATE SOMETHING Control for Enterprise Workflow Reliability"
  description="Keep live AI workflows steady after launch. CREATE SOMETHING Control adds approval rules, drift checks, incident response, and inspectable evidence."
  keywords="enterprise automation reliability, workflow controls, policy operations, ai control layer, workflow reliability"
  ogImage="/og/policy-os.png"
  propertyName="agency"
  {faqItems}
/>

<AgencyHeroFrame>
<PerformancePageSection
  variant="hero"
  layout="split"
  titleLevel="h1"
  expression="editorial"
  eyebrow="The Judgment Layer"
  title="The pilot shipped. Now it has to behave."
  description="Launching an AI workflow is the easy afternoon. Living with it six months later takes monitoring, approval rules, incident response, and records your team can inspect."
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
    <PerformanceCardGrid
      items={reliabilitySummary}
      columns={1}
      density="compact"
      ariaLabel="CREATE SOMETHING Control reliability summary"
    />
  {/snippet}
</PerformancePageSection>
</AgencyHeroFrame>

<PerformanceNarrativeStage
  id="enterprise-control-story"
  eyebrow="One reliability story"
  title="Match the guardrails to the blast radius."
  description="Look at what can break, who catches it, and how often it needs review. Agree on the plan before giving live workflows wider access."
  scenes={enterpriseScenes}
  ariaLabel="Enterprise workflow reliability story"
>
  {#snippet artifact(scene: PerformanceNarrativeScene)}
    {#if scene.id === 'risk'}
      <PerformanceCardGrid
        items={failureModes}
        columns={3}
        ariaLabel="Enterprise automation failure modes"
      />
    {:else if scene.id === 'control'}
      <PerformanceCardGrid
        items={controlLayer}
        columns={4}
        ariaLabel="CREATE SOMETHING Control layer"
      />
    {:else if scene.id === 'model'}
      <div class="enterprise-model">
        <section aria-labelledby="enterprise-layers-title">
          <h4 id="enterprise-layers-title">Database, Automation, Judgment</h4>
          <PerformanceCardGrid
            items={tiers}
            columns={3}
            ariaLabel="Database automation judgment layers"
          />
        </section>
        <section aria-labelledby="enterprise-plans-title">
          <h4 id="enterprise-plans-title">Operating plans</h4>
          <PerformanceCardGrid
            items={plans}
            columns={3}
            ariaLabel="Workflow control operating plans"
          />
        </section>
      </div>
    {:else}
      <PerformanceCardGrid
        items={audienceCards}
        columns={3}
        ariaLabel="CREATE SOMETHING Control fit"
      />
    {/if}
  {/snippet}
</PerformanceNarrativeStage>

<PerformanceConversionHandoff
  expression="editorial"
  eyebrow="Start with the workflow"
  title="Start with the live workflow nobody leaves unattended."
  description="We agree on approvals, stop conditions, and recovery steps before granting the system broader access."
  steps={ctaItems}
  handoff={{
    owner: 'Decision owner',
    authority: 'Enterprise control boundary',
    proof: 'Evidence + rollback path',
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
</PerformanceConversionHandoff>

<style>
  .enterprise-model {
    display: grid;
    gap: clamp(1.25rem, 3vw, 2.5rem);
  }

  .enterprise-model section {
    display: grid;
    gap: 0.8rem;
  }

  .enterprise-model h4 {
    margin: 0;
    font-family: var(--font-performance-mono);
    font-size: 0.78rem;
    text-transform: uppercase;
  }
</style>
