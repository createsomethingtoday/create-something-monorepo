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

  const workflowSummary: PerformanceCardItem[] = [
    {
      eyebrow: 'Start',
      icon: 'search',
      title: 'One painful workflow',
      detail: 'Name the repeated handoff eating up the calendar before automating anything else.'
    },
    {
      eyebrow: 'Build',
      icon: 'settings',
      title: 'A scoped workflow pilot',
      detail: 'Connect the real tools, write explicit rules, and limit what the agent can change.'
    },
    {
      eyebrow: 'Keep',
      icon: 'document',
      title: 'Code, policy, and runbook',
      detail: 'Your team keeps the code, permissions, test notes, and operating instructions.'
    }
  ];

  const journey: PerformanceCardItem[] = [
    {
      eyebrow: '01',
      icon: 'folder',
      title: 'Map the manual bridge',
      detail:
        'Find the person, spreadsheet, and inbox habit currently holding the workflow together.'
    },
    {
      eyebrow: '02',
      icon: 'plus',
      title: 'Connect only the first handoff',
      detail: 'Build the smallest useful bridge instead of ripping out five tools that mostly behave.'
    },
    {
      eyebrow: '03',
      icon: 'check',
      title: 'Add decision states',
      detail:
        'Separate what runs, what waits for human approval, and what stops before delegating anything.'
    },
    {
      eyebrow: '04',
      icon: 'refresh',
      title: 'Operate with receipts',
      detail:
        'Leave a runbook, a recovery path, and an evidence trail so the workflow survives vacations.'
    }
  ];

  const packageCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Build',
      icon: 'settings',
      title: '2-4 week implementation',
      detail: 'A scoped first build for one high-value workflow. Typical range: $2,000-$5,000.',
      points: ['Connectivity', 'Setup', 'Policy', 'Runbook']
    },
    {
      eyebrow: 'System Map',
      icon: 'search',
      title: 'Roadmap after proof',
      detail:
        'Map tools, workflows, and data flow after the first pilot proves value. Typical range: $5,000-$10,000.',
      points: ['Duplication', 'Manual movement', 'Disconnected records', 'Priority order']
    },
    {
      eyebrow: 'Reliability',
      icon: 'check',
      title: 'Ongoing control layer',
      detail:
        'Prompt tuning, policy updates, monitoring, and edge-case handling once the workflow runs in production.',
      points: ['Drift checks', 'Approval rules', 'Performance review', 'Recovery notes']
    }
  ];

  const exampleMetrics: PerformanceCardItem[] = [
    {
      eyebrow: 'Month 1',
      icon: 'plus',
      title: 'HubSpot pipeline pilot',
      detail:
        'MCP endpoint, Codex setup, approval policy, and runbook for an illustrative services workflow.',
      points: ['Saves 5 hrs/week', '$3,000 build']
    },
    {
      eyebrow: 'Month 3',
      icon: 'search',
      title: 'System audit',
      detail:
        'Mapped three disconnected tools and roughly twenty hours per week of manual data transfer.',
      points: ['Prioritized roadmap', '$7,500 audit']
    },
    {
      eyebrow: 'Month 4',
      icon: 'refresh',
      title: 'Second connection',
      detail: 'Connected Notion project tracking under the same control layer.',
      points: ['15 hrs/week automated', '$2,500/mo operation']
    }
  ];

  const audienceCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Operator gap',
      icon: 'user',
      title: 'Your team is the integration layer',
      detail:
        'Capable people spend their mornings ferrying updates between HubSpot, Notion, Slack, spreadsheets, and inboxes.'
    },
    {
      eyebrow: 'AI gap',
      icon: 'settings',
      title: 'AI is not near the real work',
      detail:
        'The model drafts neat summaries in a sidebar while someone still updates the real records by hand.'
    },
    {
      eyebrow: 'Scale gap',
      icon: 'warning',
      title: 'Zapier-style glue hit the wall',
      detail:
        "Another webhook won't invent an owner, an approval rule, or a recovery path when a sync drops."
    }
  ];

  const businessScenes: PerformanceNarrativeScene[] = [
    {
      id: 'path',
      label: 'Path',
      summary: 'Retire one manual relay',
      title: 'Connect the tools your team already lives in.',
      detail:
        'Start with the step people repeat by hand. Connect the tools it needs, set the approval rules, and keep evidence of what ran.',
      tone: 'allow',
      receipts: ['workflow map', 'first connection', 'decision states', 'runbook']
    },
    {
      id: 'offer',
      label: 'Offer',
      summary: 'Expand only after proof',
      title: 'Prove one workflow before buying a grand plan.',
      detail:
        'Run a small pilot first. Use real results to decide whether a wider map or ongoing support is worth paying for.',
      tone: 'review'
    },
    {
      id: 'example',
      label: 'Example',
      summary: 'An illustrative ramp',
      title: 'One pipeline handoff can earn its keep without replacing your stack.',
      detail:
        'In an illustrative sequence, a services team starts with one HubSpot handoff. Once it proves useful, they map wider gaps and connect Notion.',
      tone: 'allow',
      evidence: ['5 hours per week', 'three disconnected systems', '15 hours per week automated']
    },
    {
      id: 'fit',
      label: 'Fit',
      summary: 'People carry the glue',
      title: 'Built for teams whose fastest integration is still a person.',
      detail:
        'Start where the friction is obvious: one repeated handoff, one person carrying it, and a real cost when it slips.',
      tone: 'neutral'
    }
  ];

  const faqItems = [
    {
      question: 'How should a small team start with workflow automation?',
      answer:
        'Pick one repeated task your team still handles by hand. We map the steps, build and test a scoped pilot, and hand over the code, policy, and runbook.'
    },
    {
      question: 'What makes a workflow safe to delegate?',
      answer:
        'Name the person in charge and narrow which tools the agent can reach. Decide what waits for approval and what evidence proves the result.'
    },
    {
      question: 'Does the first pilot mean replacing our current tools?',
      answer:
        'No. The first pilot works with the tools you already pay for and puts clear rules around one repeated handoff.'
    }
  ];

  const ctaItems: PerformanceCtaItem[] = [
    {
      label: 'Bring',
      icon: 'folder',
      title: 'One workflow',
      detail: 'The handoff, the owner, the tools involved, and where it breaks.'
    },
    {
      label: 'Map',
      icon: 'search',
      title: 'First controlled pilot',
      detail: 'The narrowest useful slice worth testing first.'
    },
    {
      label: 'Leave with',
      icon: 'document',
      title: 'A control path',
      detail: 'Allowed actions, approval steps, stop conditions, and receipts.'
    }
  ];
</script>

<SEO
  title="Automate One Workflow for a Small Team | CREATE SOMETHING Build"
  description="Stop asking your team to re-enter updates between disconnected tools. We map one repeated workflow, build a scoped pilot, and hand over the code, policy, and runbook."
  keywords="small business automation, workflow integration, custom MCP, HubSpot automation, Notion integration, ops automation, SMB AI"
  ogImage="/og-image.png"
  propertyName="agency"
  {faqItems}
/>

<AgencyHeroFrame>
<PerformancePageSection
  variant="hero"
  layout="split"
  titleLevel="h1"
  expression="editorial"
  eyebrow="For teams of 5-50"
  title="Your tools don't talk. Your team runs the relay."
  description="People keep moving the same updates from inbox to CRM to spreadsheet by hand. Pick one repeated handoff. We'll map it, build a scoped pilot, and hand over the code and runbook."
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
      items={workflowSummary}
      columns={1}
      density="compact"
      ariaLabel="Workflow pilot summary"
    />
  {/snippet}
</PerformancePageSection>
</AgencyHeroFrame>

<PerformanceNarrativeStage
  id="business-pilot-story"
  eyebrow="One pilot story"
  title="Prove one handoff before connecting the whole office."
  description="Compare the work, likely cost, and checks before anyone writes code. A small pilot tells you whether going further is worth the budget."
  scenes={businessScenes}
  ariaLabel="Small-team workflow pilot story"
>
  {#snippet artifact(scene: PerformanceNarrativeScene)}
    {#if scene.id === 'path'}
      <PerformanceCardGrid
        items={journey}
        columns={4}
        ariaLabel="Small-team workflow pilot journey"
      />
    {:else if scene.id === 'offer'}
      <PerformanceCardGrid
        items={packageCards}
        columns={3}
        ariaLabel="Workflow pilot service packages"
      />
    {:else if scene.id === 'example'}
      <PerformanceCardGrid
        items={exampleMetrics}
        columns={3}
        ariaLabel="Small business workflow example metrics"
      />
    {:else}
      <PerformanceCardGrid items={audienceCards} columns={3} ariaLabel="Small-team workflow fit" />
    {/if}
  {/snippet}
</PerformanceNarrativeStage>

<PerformanceConversionHandoff
  expression="editorial"
  eyebrow="Start with one workflow"
  title="Bring the process every new hire dreads learning."
  description="We'll map the first test together before anyone commits to a bigger build or budget."
  steps={ctaItems}
  handoff={{
    owner: 'Business operator',
    authority: 'First controlled pilot',
    proof: 'Runbook + control states',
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
