<script lang="ts">
  import {
    Button,
    PerformanceCampaignOpening,
    PerformanceConversionHandoff,
    PerformanceEvidenceIndex,
    SEO,
    type PerformanceEvidenceItem
  } from '@create-something/canon';
  import { paperAttachedReceiptMedia } from '$lib/data/performanceMedia';

  const deliveryRecords: PerformanceEvidenceItem[] = [
    {
      id: '#DEL-ABUNDANCE',
      kind: 'Nurse intake experience',
      title: 'Inspect the Concierge pilot and the open decisions waiting on an owner.',
      detail:
        'A client-safe log of nurse intake, public job discovery, recruiter gates, validation runs, and remaining decisions.',
      state: 'review',
      date: 'Pilot review',
      href: '/delivery/abundance'
    }
  ];
</script>

<SEO
  title="Delivery Records | CREATE SOMETHING .agency"
  description="Client-safe project logs showing what shipped, what passed checks, what's blocked, and who holds the next decision."
  keywords="CREATE SOMETHING delivery records, workflow proof, client-safe delivery pages"
  canonical="https://createsomething.agency/delivery"
  ogImage="/og-image.png"
  propertyName="agency"
  noindex={true}
/>

<PerformanceCampaignOpening
  eyebrow="Delivery records"
  expression="editorial"
  title="Shipped work, loose ends and all."
  lede="See what changed, what’s blocked, and who decides next. Private client records stay out of these public logs."
  density="compact"
  media={paperAttachedReceiptMedia}
  proof={[
    { label: 'Records', value: String(deliveryRecords.length).padStart(2, '0') },
    { label: 'Scope', value: 'Client-safe only' },
    { label: 'Private data', value: 'Kept out' }
  ]}
>
  {#snippet actions()}
    <Button href="#delivery-records">Open a record</Button>
  {/snippet}
</PerformanceCampaignOpening>

<PerformanceEvidenceIndex
  id="delivery-records"
  eyebrow="Published records"
  title="Inspect a project log."
  description="Every log lists the intended outcome, the checks that ran, the known limits, and the decisions still waiting on a human."
  items={deliveryRecords}
  ariaLabel="Published client-safe delivery records"
/>

<PerformanceConversionHandoff
  expression="editorial"
  eyebrow="Publishing rule"
  title="Records stay private until every boundary is cleared."
  description="We publish a delivery log only after the workflow owner signs off on the scope, test results, and redacted client details."
  handoff={{
    owner: 'Workflow owner',
    authority: 'Human approval',
    proof: 'Map + validation + boundary',
    state: 'ready'
  }}
>
  {#snippet actions()}
    <Button href="/map">Map your workflow</Button>
  {/snippet}
</PerformanceConversionHandoff>
