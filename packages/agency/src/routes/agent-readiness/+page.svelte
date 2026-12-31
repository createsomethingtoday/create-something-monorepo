<script lang="ts">
  import PerformanceCampaignOpening from '$lib/components/AgencyMeasuredOpening.svelte';
  import AgencyWayfindingSign from '$lib/components/AgencyWayfindingSign.svelte';
  import { page } from '$app/stores';
  import {
    Button,
    PerformanceConversionHandoff,
    PerformanceNarrativeStage,
    SEO,
    type PerformanceNarrativeScene
  } from '@create-something/canon';
  import PlaybookField from '$lib/components/PlaybookField.svelte';
  import {
    agentReadinessStudyHandoff,
    resolveAgentReadinessStudyVariant,
    type AgentReadinessStudyVariant
  } from '$lib/data/agentReadinessStudyVariants';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';
  import { playbookHeroMedia } from '$lib/data/playbookHeroMedia';

  const baselineAuditCopy: AgentReadinessStudyVariant = {
    id: 'baseline',
    hero: {
      title: "See what AI tells people when you aren't in the room.",
      lede: 'Before anyone opens your site, an AI assistant has often already summarized your pricing, proof, and limits. We run 25 buyer questions across major AI services and compare the answers with up to three competitors. You get timestamped answers, cited sources, and a prioritized 30-day plan.',
      proof: [
        { label: 'Price', value: '$3,000 one-time' },
        { label: 'Scope', value: 'One brand · one market' },
        { label: 'Delivery', value: '7 business days' }
      ]
    },
    diagnostic: {
      title: 'Find where models are guessing before rewriting your site.',
      description:
        'We check every AI answer against your published pages. You see where models guessed, where your proof stays buried, and what to fix first.',
      scenes: [
        {
          id: 'questions',
          label: 'Ask',
          summary: '25 buyer questions',
          title: 'Ask the questions people type before emailing you.',
          detail:
            'We run 25 buyer questions across major AI services. For every answer, we log the model, the service, the cited sources, and the exact timestamp.',
          tone: 'review',
          receipts: ['one brand', 'one market', 'timestamped answers']
        },
        {
          id: 'comparison',
          label: 'Compare',
          summary: 'Compare the answers',
          title: 'Spot where competitors give models clearer evidence.',
          detail:
            'We set your answers beside up to three competitors. We check whether models can find your pricing, evidence, documentation, policies, and implementation limits.',
          tone: 'neutral',
          receipts: ['answer comparison', 'source coverage', 'unsupported claims']
        },
        {
          id: 'plan',
          label: 'Prove',
          summary: 'Evidence before edits',
          title: 'Get a prioritized 30-day plan, not a hunch.',
          detail:
            'You receive cited sources, the evidence behind each gap, and a prioritized 30-day plan. The audit diagnoses the problem. It does not include implementation.',
          tone: 'allow',
          evidence: ['cited sources', 'priority and owner', '30-day sequence'],
          actions: [
            { label: 'See the service path', href: '/services' },
            { label: 'See ongoing Control', href: '/control' }
          ]
        }
      ]
    },
    handoff: {
      title: 'Inspect the transcript before touching the website.',
      description:
        'The $3,000 audit diagnoses the gaps and delivers a prioritized 30-day plan. It does not include implementation. If the evidence justifies action, CREATE SOMETHING proposes a separately scoped Build. Control from $900/month after launch is available for ongoing Managed AI Operations. The audit does not guarantee rankings, citations, or recommendations.'
    }
  };

  $: resolvedStudyVariant = resolveAgentReadinessStudyVariant($page.url.searchParams.get('study'));
  $: studyVariant =
    resolvedStudyVariant.id === 'baseline' ? baselineAuditCopy : resolvedStudyVariant;
</script>

<SEO
  title="AI Buyer Readiness Audit | CREATE SOMETHING"
  description="AI assistants already answer questions about your business, accurately or not. Test 25 buyer questions against up to three competitors for cited sources and a 30-day plan."
  keywords="AI buyer readiness audit, AI visibility audit, answer engine readiness, cited AI answers, AI buyer questions"
  propertyName="agency"
/>

<main class="agent-readiness-page">
  <PerformanceCampaignOpening
    eyebrow="AI Buyer Readiness Audit"
    expression="editorial"
    title={studyVariant.hero.title}
    lede={studyVariant.hero.lede}
    density="compact"
    media={playbookHeroMedia.agentReadiness}
    mediaMobilePlacement="background"
    proof={studyVariant.hero.proof}
  >
    {#snippet actions()}
      <Button href={agencyCoreMessaging.agentReadinessAuditBookingHref}>Book the audit</Button>
    {/snippet}
  </PerformanceCampaignOpening>

  <PerformanceNarrativeStage
    id="agent-readiness-audit-story"
    eyebrow="The diagnostic"
    title={studyVariant.diagnostic.title}
    description={studyVariant.diagnostic.description}
    scenes={studyVariant.diagnostic.scenes}
    ariaLabel="AI Buyer Readiness Audit process"
  >
    {#snippet artifact(scene: PerformanceNarrativeScene)}
      {#if scene.id === 'comparison'}
        <PlaybookField variant="agent-readiness" />
      {:else}
        <aside class="audit-record" aria-label={`${scene.label} audit record`}>
          <span>{scene.label}</span>
          <strong>{scene.summary}</strong>
          <p>{scene.detail}</p>
        </aside>
      {/if}
    {/snippet}
  </PerformanceNarrativeStage>

  <aside class="route-handoff" aria-label="AI Buyer Readiness Audit next steps">
    <div class="route-handoff__inner">
      <p class="route-handoff__current">Current path · AI Buyer Readiness Audit · diagnostic</p>
      <p class="route-handoff__context">Book the audit to inspect the evidence first. If the findings justify site or workflow changes, implementation requires a separate scope. Ongoing Control is optional.</p>
      <div class="route-handoff__links">
        <AgencyWayfindingSign kind="build" label="Need help shipping the fixes?" href="/services" detail="Implementation is scoped after the audit findings." />
        <AgencyWayfindingSign kind="control" label="Want ongoing checks after launch?" href="/control" detail="Optional Control covers managed live operations and includes Map." />
      </div>
    </div>
  </aside>

  <PerformanceConversionHandoff
    expression="editorial"
    eyebrow="The boundary"
    title={studyVariant.handoff.title}
    description={studyVariant.handoff.description}
    handoff={agentReadinessStudyHandoff}
  >
    {#snippet actions()}
      <Button href={agencyCoreMessaging.agentReadinessAuditBookingHref}>Book the audit</Button>
      <Button href="/services" variant="secondary">Review all services</Button>
    {/snippet}
  </PerformanceConversionHandoff>
</main>

<style>
  .route-handoff {
    padding: var(--space-performance-lg) clamp(1.25rem, 5vw, 6rem);
    color: var(--color-performance-ink);
    background: var(--color-performance-paper);
    border-block: 1px solid var(--color-performance-line);
  }
  .route-handoff__inner { max-width: var(--content-width-performance); margin-inline: auto; }
  .route-handoff__current { margin: 0 0 var(--space-performance-sm); font-size: var(--text-performance-caption); font-family: var(--font-performance-mono); }
  .route-handoff__context { max-width: 70ch; margin: 0 0 var(--space-performance-md); line-height: 1.6; }
  .route-handoff__links { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-performance-sm); }
  @media (max-width: 760px) { .route-handoff__links { grid-template-columns: 1fr; } }

  .audit-record {
    display: grid;
    gap: 0.75rem;
    min-height: 16rem;
    padding: clamp(1.25rem, 3vw, 2rem);
    border: 1px solid var(--color-performance-line, #d7d7d2);
    border-radius: var(--radius-performance-sm, 4px);
    background: var(--color-performance-panel, #fff);
  }

  .audit-record span {
    color: var(--color-performance-muted, #5e6268);
    font-family: var(--font-performance-mono);
    font-size: 0.72rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .audit-record strong {
    max-width: 24ch;
    font-size: clamp(1.35rem, 3vw, 2.1rem);
    line-height: 1.05;
  }

  .audit-record p {
    max-width: 54ch;
    margin: auto 0 0;
    color: var(--color-performance-muted, #5e6268);
    line-height: 1.6;
  }
</style>
