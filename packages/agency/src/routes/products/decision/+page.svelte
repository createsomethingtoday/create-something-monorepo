<script lang="ts">
  import { SEO, type PerformanceCardItem, type PerformanceCtaItem } from '@create-something/canon';
  import { getGovernanceProduct } from '@create-something/canon/governance';
  import GovernanceProductPage from '$lib/components/GovernanceProductPage.svelte';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';

  const product = getGovernanceProduct('decision');

  const faqItems = [
    {
      question: 'What does Decision do?',
      answer:
        'Decision is the approval queue inside Control. It sorts incoming tasks into what can run, what waits for a person, and what must stop.'
    },
    {
      question: 'How does Decision handle human-in-the-loop review?',
      answer:
        'Decision keeps approvals out of chat threads. Operators get one clean queue to approve, reject, request evidence, or hand work to an owner.'
    },
    {
      question: 'What happens once someone makes a call?',
      answer:
        'Decision logs the call in Proof: the evidence reviewed, who decided, what ran, and how to roll it back.'
    }
  ];

  const heroCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Queue',
      icon: 'check',
      title: 'One desk for judgment calls',
      detail:
        'Decision checks incoming work against your written rules and routes it to the right person, agent, or stop point.',
      points: ['Run', 'Wait', 'Stop', 'Escalate']
    },
    {
      eyebrow: 'Map connection',
      icon: 'folder',
      title: 'Every approval stays tied to the workflow',
      detail:
        'Map shows where each approval sits, which systems it changes, and what gets recorded afterward.',
      points: ['Tied to Map', 'Logged in Proof']
    }
  ];

  const pathItems = [
    {
      icon: 'actions' as const,
      value: 'Signal',
      label: 'A watched tool flags a change or exception before it reaches live work.'
    },
    {
      icon: 'states' as const,
      value: 'Decision',
      label: 'The queue sends that item to a person, an agent, a written rule, or a stop point.'
    },
    {
      icon: 'objects' as const,
      value: 'Map',
      label: 'Map keeps the owner, tool limits, and downstream systems visible.'
    },
    {
      icon: 'receipts' as const,
      value: 'Proof',
      label: 'The call records evidence, outcome, receipt, audit trail, and rollback note.'
    }
  ];

  const detailCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Owns',
      icon: 'user',
      title: 'Who makes the call',
      detail:
        'Every queued item names the reviewer, the proposed action, the governing rule, and why it is running, waiting, or stopped.'
    },
    {
      eyebrow: 'Consumes',
      icon: 'plus',
      title: 'Incoming triggers',
      detail:
        'Reviewers start with the exact update, its source, the affected tool, and why the workflow paused to ask.'
    },
    {
      eyebrow: 'Produces',
      icon: 'document',
      title: 'Required evidence',
      detail:
        "Decision sets the minimum evidence required so the next shift isn't reconstructing history from chat logs."
    }
  ];

  const relatedCards: PerformanceCardItem[] = [
    {
      eyebrow: 'Inbox',
      icon: 'plus',
      title: 'Signal',
      detail: 'Bring tool updates and exceptions into the queue.',
      href: '/products/signal'
    },
    {
      eyebrow: 'Map',
      icon: 'folder',
      title: 'Map',
      detail: 'Show where each approval sits in the workflow.',
      href: '/map'
    },
    {
      eyebrow: 'Ledger',
      icon: 'document',
      title: 'Proof',
      detail: 'Keep the final call, supporting evidence, and audit trail.',
      href: '/products/proof'
    }
  ];

  const ctaItems: PerformanceCtaItem[] = [
    {
      label: 'Queue',
      icon: 'check',
      title: 'Set the reviewer actions',
      detail: 'Decide which tasks an operator can approve, reject, reassign, hold for proof, or stop.'
    },
    {
      label: 'Policy',
      icon: 'settings',
      title: 'Write down the gut checks',
      detail: 'Turn unwritten team rules into explicit policy paths or named owner approvals.'
    },
    {
      label: 'Proof',
      icon: 'document',
      title: 'Require the receipt first',
      detail: 'Make the queue collect the proof record before the workflow moves on.'
    }
  ];

  const relatedLinks = [
    { label: 'Signal inbox', href: '/products/signal' },
    { label: 'Map', href: '/map' },
    { label: 'Proof graph', href: '/products/proof' },
    { label: 'Product overview', href: '/products' }
  ];
</script>

<SEO
  title="Decision Queue | Inside CREATE SOMETHING Control"
  description="Decision is the human-in-the-loop approval queue inside Control. Every incoming Signal routes to run, wait for a person, or stop with a plain reason."
  keywords="human in the loop decision queue, app governance approvals, policy review queue, workflow decision, workflow control"
  ogImage="/og-image.png"
  propertyName="agency"
  {faqItems}
/>

<GovernanceProductPage
  {product}
  title="Approve the action, ask for proof, or pull the brake."
  description="Models are great at drafting work and terrible at taking the blame. Decision puts proposed actions in one queue so your team can approve, reject, ask for evidence, or stop a run."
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
