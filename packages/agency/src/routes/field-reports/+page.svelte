<script lang="ts">
  import PerformanceCampaignOpening from '$lib/components/AgencyMeasuredOpening.svelte';
  import WorkflowSignalBand from '$lib/components/WorkflowSignalBand.svelte';
  import AgencyIllustratedOpening from '$lib/components/AgencyIllustratedOpening.svelte';
  import AgencyWayfindingSign from '$lib/components/AgencyWayfindingSign.svelte';
  import {
    Button,
    PerformanceConversionHandoff,
    PerformanceEvidenceIndex,
    SEO,
    type PerformanceEvidenceItem
  } from '@create-something/canon';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';
  import { upstreamContributionFieldReport } from '$lib/data/fieldReports';

  const reports: PerformanceEvidenceItem[] = [
    {
      id: '#FR-2026-01',
      kind: 'Review operations',
      title: 'Automation prepared the evidence. Human judgment still decided.',
      detail:
        'Evidence collection completed for 49 of 50 selected cases. Automated judgment remains blocked, and reviewer time savings are not yet measured.',
      state: 'verified',
      date: 'May–June 2026',
      href: '/field-reports/template-review'
    },
    {
      id: upstreamContributionFieldReport.id,
      kind: 'Infrastructure reliability',
      title: upstreamContributionFieldReport.title,
      detail: upstreamContributionFieldReport.dek,
      state: 'verified',
      date: upstreamContributionFieldReport.verifiedPeriod,
      href: '/field-reports/upstream-contributions'
    }
  ];

  // Concept art illustrates the opening; real workflow evidence remains below.
  const openingScene = {
    src: '/images/canon-agency-v1/field-reports-hero-20261116.webp',
    aspectRatio: 1672 / 941,
    position: 'right bottom',
    description: "Concept illustration: Canon inspects a notebook with two recorded symbols and an empty evidence square."
  };
</script>

<SEO
  title="AI Workflow Field Reports | CREATE SOMETHING .agency"
  description="Recorded workflow tests: what worked, what stayed blocked, what was not measured, and which decisions stayed with a human."
  keywords="AI workflow field reports, workflow evidence, agent evaluation results, human approval workflow"
  propertyName="agency"
/>

<AgencyIllustratedOpening>
<PerformanceCampaignOpening
  background={openingScene}
  eyebrow="Field Reports / Public evidence"
  expression="editorial"
  title="Read the results, including the limits."
  lede="Case studies look rosy when the denominator goes missing. Each report states what we measured, what failed its gate, and what remains unknown."
  density="compact"
  artifactMobilePlacement="flow"
  proof={[
    { label: 'Measured', value: 'Sourced' },
    { label: 'Blocked', value: 'Out in the open' },
    { label: 'Unknown', value: 'Named plainly' }
  ]}
>
  {#snippet actions()}
    <Button href="#reports">Read the reports</Button>
    <Button href={agencyCoreMessaging.selfMapHref} variant="secondary">
      {agencyCoreMessaging.selfMapLabel}
    </Button>
  {/snippet}
</PerformanceCampaignOpening>
</AgencyIllustratedOpening>

<WorkflowSignalBand motionOnly quiet tall showMotionControl />

<PerformanceEvidenceIndex
  id="reports"
  eyebrow="Report index"
  title="See how a workflow holds up under real friction."
  description="Each entry lays out the task, the measured result, the known limits, and the decisions that stayed with a human."
  items={reports}
  ariaLabel="CREATE SOMETHING Field Reports"
/>

<PerformanceConversionHandoff
  expression="editorial"
  eyebrow="Bring the next field test"
  title="Test one small job before handing AI a bigger one."
  description="Bring a repeated task, the person responsible for it, and one real example from this week. We’ll tell you whether a bounded test makes sense."
  handoff={{
    owner: 'Workflow owner',
    authority: 'Human decision',
    proof: 'Baseline + map + test plan',
    state: 'ready'
  }}
>
  {#snippet actions()}
    <Button href={agencyCoreMessaging.selfMapHref}>{agencyCoreMessaging.selfMapLabel}</Button>
    <Button
      href="/book?source=field-reports&intent=workflow-mapping&lane=workflow_infrastructure"
      variant="secondary"
    >
      {agencyCoreMessaging.bookMappingSessionLabel}
    </Button>
  {/snippet}
  {#snippet aside()}
    <AgencyWayfindingSign kind="map" label="Explore Map" detail="Sketch the workflow and agree on what counts as proof." href="/map" />
  {/snippet}
</PerformanceConversionHandoff>
