<script lang="ts">
  import { SEO, type PerformanceCardItem, type PerformanceCtaItem } from '@create-something/canon';
  import { getGovernanceProduct } from '@create-something/canon/governance';
  import GovernanceProductPage from '$lib/components/GovernanceProductPage.svelte';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';

  const product = getGovernanceProduct('proof');

  const faqItems = [
    {
      question: 'What does Proof keep?',
      answer:
        'Proof is the work ledger inside Control. It records the evidence, the approval, the person responsible, the outcome, and how to roll it back.'
    },
    {
      question: 'Does Proof expose private logs or credentials?',
      answer:
        'No. Proof shows what happened and why, while keeping credentials, raw logs, and sensitive client data off the public view.'
    },
    {
      question: 'How does Proof connect back to Map?',
      answer:
        'Map links every finished record to the workflow step that created it and the evidence behind the call.'
    }
  ];

  const heroCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Proof graph',
      icon: 'document',
      title: 'Evidence that outlives short memories',
      detail:
        'Proof attaches the source, approval, owner, outcome, and rollback note directly to the workflow.',
      points: ['Evidence', 'Outcome', 'Receipt', 'Rollback note']
    },
    {
      eyebrow: 'Map connection',
      icon: 'folder',
      title: 'Every receipt links back to the map',
      detail:
        'Map shows where the record landed, which trigger and approval produced it, and who inspects it next.',
      points: ['Linked to Map', 'Full trigger and approval trail']
    }
  ];

  const pathItems = [
    {
      icon: 'actions' as const,
      value: 'Signal',
      label: 'The triggering update and reason for review open the record.'
    },
    {
      icon: 'states' as const,
      value: 'Decision',
      label: 'Human, agent, or policy judgment explains why the run moved, waited, or stopped.'
    },
    {
      icon: 'receipts' as const,
      value: 'Proof',
      label: 'The ledger locks in the evidence, outcome, receipt, audit trail, and rollback note.'
    },
    {
      icon: 'objects' as const,
      value: 'Map',
      label: 'Map shows where that record lives and which connected systems it touched.'
    }
  ];

  const detailCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Owns',
      icon: 'document',
      title: 'The durable ledger',
      detail:
        'Every completed step saves the evidence, outcome, rollback note, audit trail, and next human owner.'
    },
    {
      eyebrow: 'Consumes',
      icon: 'plus',
      title: 'Trigger and approval history',
      detail:
        'Proof pulls in both the triggering change and the reviewer call so future readers see the cause and the judgment together.'
    },
    {
      eyebrow: 'Protects',
      icon: 'settings',
      title: 'Separate public and private views',
      detail:
        'Keep credentials, raw logs, and sensitive client data private while sharing a readable audit trail.'
    }
  ];

  const relatedCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Inbox',
      icon: 'plus',
      title: 'Signal',
      detail: 'Catch the triggering change before any record is written.',
      href: '/products/signal'
    },
    {
      eyebrow: 'Queue',
      icon: 'check',
      title: 'Decision',
      detail: 'Record the human or policy call behind the action.',
      href: '/products/decision'
    },
    {
      eyebrow: 'Map',
      icon: 'folder',
      title: 'Map',
      detail: 'Link every finished receipt to the workflow step that produced it.',
      href: '/map'
    }
  ];

  const ctaItems: PerformanceCtaItem[] = [
    {
      label: 'Record',
      icon: 'document',
      title: 'Name what must survive',
      detail: 'List the evidence, outcome, owner, receipt, and rollback note your team will need during review.'
    },
    {
      label: 'Boundary',
      icon: 'settings',
      title: 'Keep secrets out of the story',
      detail: 'Decide which fields belong in the shared audit trail and which stay private.'
    },
    {
      label: 'Map',
      icon: 'folder',
      title: 'Attach the receipt to the map',
      detail: 'Link every proof record directly to the workflow step where the decision happened.'
    }
  ];

  const relatedLinks = [
    { label: 'Signal inbox', href: '/products/signal' },
    { label: 'Decision queue', href: '/products/decision' },
    { label: 'Map', href: '/map' },
    { label: 'Product overview', href: '/products' }
  ];
</script>

<SEO
  title="Proof Graph | Inside CREATE SOMETHING Control"
  description="Proof is the ledger inside Control. Every decision keeps its evidence, outcome, audit trail, and rollback note in one inspectable place without leaking secrets."
  keywords="app governance proof graph, workflow ledger, decision receipts, audit trail, workflow control proof"
  ogImage="/og-image.png"
  propertyName="agency"
  {faqItems}
/>

<GovernanceProductPage
  {product}
  title="Know what happened, who signed off, and how to undo it."
  description="Three weeks later, the context behind an automated change has usually vanished. Proof links the incoming task, the approval, and the outcome in one ledger while keeping credentials and raw logs private."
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
