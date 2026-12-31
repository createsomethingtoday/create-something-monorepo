<script lang="ts">
  import { SEO, type PerformanceCardItem, type PerformanceCtaItem } from '@create-something/canon';
  import {
    SIGNAL_DECISION_PROOF_COMPOSITION,
    getGovernanceProduct
  } from '@create-something/canon/governance';
  import GovernanceProductPage from '$lib/components/GovernanceProductPage.svelte';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';

  const product = getGovernanceProduct('signal');
  const composition = SIGNAL_DECISION_PROOF_COMPOSITION;

  const faqItems = [
    {
      question: 'What does Signal catch?',
      answer:
        'Signal gathers updates from connected tools, APIs, messages, and review queues, then names the exact workflow each change affects.'
    },
    {
      question: 'How does Signal connect back to Map?',
      answer:
        'Map shows where the update entered, which tools sit downstream, and who should look at it before anything moves.'
    },
    {
      question: 'Does Signal replace human review?',
      answer:
        'No. Signal brings the right change forward early so people, agents, and policy rules decide what runs, waits, or stops.'
    }
  ];

  const heroCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Inbox',
      icon: 'plus',
      title: 'One tray for changes people usually miss',
      detail:
        'Signal watches connected tools, Slack threads, code changes, support notes, and review queues without making you check six tabs.',
      points: ['Source', 'Owner', 'Affected tool', 'Why it matters']
    },
    {
      eyebrow: 'Map connection',
      icon: 'folder',
      title: 'No stray alerts without a workflow',
      detail:
        'Map ties every incoming Signal to its workflow, documentation path, reviewer queue, and downstream Proof record.',
      points: [`Composition: ${composition.id}`, 'Hub: Map']
    }
  ];

  const pathItems = [
    {
      icon: 'actions' as const,
      value: 'Signal',
      label: 'API updates, Slack threads, PRs, incidents, and exceptions land in one inbox.'
    },
    {
      icon: 'states' as const,
      value: 'Decision',
      label: 'The queue checks whether the change affects docs, reviewer policy, or live behavior.'
    },
    {
      icon: 'objects' as const,
      value: 'Map',
      label: 'Map shows every downstream system and owner before anyone pushes a button.'
    },
    {
      icon: 'receipts' as const,
      value: 'Proof',
      label: 'The record keeps the source, decision, action, receipt, and rollback note together.'
    }
  ];

  const detailCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Owns',
      icon: 'document',
      title: 'Full intake context',
      detail:
        'Every item arrives with its source, account owner, affected tool, urgency, permissions, and plain reason for review.'
    },
    {
      eyebrow: 'Produces',
      icon: 'check',
      title: 'A review trigger',
      detail:
        'Changes go through review before they rewrite docs, alter app behavior, or stretch review rules.'
    },
    {
      eyebrow: 'Records',
      icon: 'settings',
      title: 'The starting evidence',
      detail:
        'Signal hands Proof the opening facts: what changed, where it came from, and what the workflow knew at intake.'
    }
  ];

  const relatedCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Map',
      icon: 'folder',
      title: 'Map',
      detail: 'See where the update enters and which tools sit downstream.',
      href: '/map'
    },
    {
      eyebrow: 'Queue',
      icon: 'check',
      title: 'Decision',
      detail: 'Send the update into human, agent, or policy review.',
      href: '/products/decision'
    },
    {
      eyebrow: 'Ledger',
      icon: 'document',
      title: 'Proof',
      detail: 'Keep the source, decision, outcome, and audit trail in one place.',
      href: '/products/proof'
    }
  ];

  const ctaItems: PerformanceCtaItem[] = [
    {
      label: 'Source',
      icon: 'plus',
      title: 'Pick the noisiest blind spot',
      detail: 'Start with the Slack channel, API feed, PR stream, or data source reviewers keep hearing about two days late.'
    },
    {
      label: 'Decision',
      icon: 'check',
      title: 'Name who catches it',
      detail: 'Route the update to docs, product review, policy review, or a named owner.'
    },
    {
      label: 'Proof',
      icon: 'document',
      title: 'Decide what stays on file',
      detail: 'Agree on the exact evidence to save once the team finishes reviewing the change.'
    }
  ];

  const relatedLinks = [
    { label: 'Map', href: '/map' },
    { label: 'Decision queue', href: '/products/decision' },
    { label: 'Proof graph', href: '/products/proof' },
    { label: 'Product overview', href: '/products' }
  ];
</script>

<SEO
  title="Signal Inbox | Inside CREATE SOMETHING Control"
  description="Signal is the Control inbox for catching tool changes before they blindside a team. Each update arrives attached to the workflow and owner it affects."
  keywords="app governance signal inbox, API update review, reviewer notifications, workflow signal, workflow control map"
  ogImage="/og-image.png"
  propertyName="agency"
  {faqItems}
/>

<GovernanceProductPage
  {product}
  title="Catch the quiet updates before they break someone's afternoon."
  description="Important changes rarely send a calendar invite. Signal is the Control inbox that catches tool updates and ties each one to its source and workflow."
  {heroCards}
  {pathItems}
  {detailCards}
  {relatedCards}
  {ctaItems}
  primaryAction={agencyCoreMessaging.selfMapLabel}
  primaryHref={agencyCoreMessaging.selfMapHref}
  secondaryAction={agencyCoreMessaging.bookMappingSessionLabel}
  secondaryHref={agencyCoreMessaging.workflowMappingSessionHref}
  {relatedLinks}
/>
