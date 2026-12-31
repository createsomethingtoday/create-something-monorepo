<script lang="ts">
  import PerformanceCampaignOpening from '$lib/components/AgencyMeasuredOpening.svelte';
  import {
    Button,
    PerformanceConversionHandoff,
    SEO
  } from '@create-something/canon';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';
  import { marketingEditorialStatus } from '$lib/data/marketingSchedule';
</script>

<SEO
  title="CREATE SOMETHING Dispatch | Work, Evidence, and Field Notes"
  description="Field dispatches from building real AI workflows. What held up, what stayed blocked, and what we have not measured."
  keywords="AI workflow field notes, agent engineering demonstrations, governed automation evidence, CREATE SOMETHING dispatch"
  propertyName="agency"
/>

<div class="dispatch property-performance">
  <PerformanceCampaignOpening
    eyebrow="Dispatch / Build notes"
    expression="editorial"
    title="The work, with evidence."
    lede="What happened, what we learned, and where each result has limits."
    density="compact"
    proof={[
      { label: 'Material', value: 'Real workflows' },
      { label: 'Cadence', value: 'Up to twice monthly' },
      { label: 'Standard', value: 'Receipts and limits' }
    ]}
  >
    {#snippet actions()}
      <Button href="#featured-report">Read the featured report</Button>
      <Button href="https://createsomething.io/newsletters" variant="secondary">Browse field notes</Button>
    {/snippet}
  </PerformanceCampaignOpening>

  <main>
    <section class="section" id="featured-report" aria-labelledby="report-title">
      <p class="eyebrow">Review operations / May–June 2026</p>
      <h2 id="report-title">Automation prepared the evidence. Human judgment still decided.</h2>
      <p class="lede">
        Evidence collection completed for 49 of 50 selected cases in a template-review test.
        Automated judgment did not earn promotion, and reviewer time savings remain unmeasured.
      </p>
      <p class="lede">
        The takeaway: test evidence gathering separately from the decision to approve or reject.
        Blurring the two is how demo videos hide real risk.
      </p>
      <div class="reader-actions">
        <Button href="/field-reports/template-review">Read the numbers and the limits</Button>
        <Button href="/field-reports" variant="secondary">Browse field reports</Button>
      </div>
    </section>

    <section class="section" aria-labelledby="reader-title">
      <p class="eyebrow">Read or put it to work</p>
      <h2 id="reader-title">Take the notes, or bring us a problem.</h2>
      <div class="reader-grid">
        <article>
          <h3>Field notes by email</h3>
          <p>
            Subscribe on CREATE SOMETHING .io for new dispatches, or read the archive first.
            We won’t crowd your inbox: two emails a month is our ceiling.
          </p>
          <div class="reader-actions">
            <Button href="https://createsomething.io/newsletters#subscribe">Get field notes by email</Button>
            <a class="archive-link" href="https://createsomething.io/newsletters">Read published field notes</a>
          </div>
        </article>
        <article>
          <h3>Compare a report against your stack</h3>
          <p>
            Spot a workflow that resembles yours? Read the full reports to see what failed, then
            bring your own task when you’re ready.
          </p>
          <div class="reader-actions">
            <Button href="/field-reports">Explore current field reports</Button>
          </div>
        </article>
      </div>
    </section>

    <section class="section method" aria-labelledby="method-title">
      <p class="eyebrow">How we report the work</p>
      <h2 id="method-title">Enough context to check our work.</h2>
      <p class="lede">
        Each report states what was tested, what the evidence supports, and what remains unmeasured.
        A lab result does not prove production behavior. Client-private records stay private.
      </p>
      <details id="schedule">
        <summary>Editorial status and email ceiling</summary>
        <p>{marketingEditorialStatus.title}</p>
        <p>
          We publish only after reviewing the evidence and approving the content.
          Email is capped at two validated sends per month. A planned review date does not confirm
          publication or email delivery.
        </p>
      </details>
    </section>
  </main>

  <PerformanceConversionHandoff
    expression="editorial"
    eyebrow="Bring the next workflow"
    title="Show us a workflow you’d rather test than guess at."
    description="We’ll inspect the task, the tools, the approvals, and what counts as proof before anyone proposes a build."
    handoff={{
      owner: 'Workflow owner',
      authority: 'Human approval',
      proof: 'Map + evidence plan',
      state: 'ready'
    }}
  >
    {#snippet actions()}
      <Button href={agencyCoreMessaging.selfMapHref}>{agencyCoreMessaging.selfMapLabel}</Button>
      <Button href={agencyCoreMessaging.servicesMappingSessionHref} variant="secondary"
        >{agencyCoreMessaging.bookMappingSessionLabel}</Button
      >
    {/snippet}
  </PerformanceConversionHandoff>
</div>

<style>
  .dispatch {
    background: var(--color-performance-paper, #f3f3f0);
    color: var(--color-performance-ink, #111);
  }
  main {
    max-width: 1180px;
    margin: 0 auto;
    padding: 0 1.5rem;
  }
  .section {
    padding: clamp(4rem, 8vw, 7rem) 0;
    border-top: 1px solid var(--color-performance-line, rgba(17, 17, 17, 0.16));
  }
  .eyebrow {
    margin: 0 0 1rem;
    font: 600 0.72rem/1.4 var(--font-performance-mono, monospace);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  h2 {
    max-width: 820px;
    margin: 0;
    font-size: clamp(2rem, 5vw, 4.5rem);
    line-height: 0.98;
    letter-spacing: -0.045em;
  }
  .lede {
    max-width: 700px;
    margin: 1.5rem 0 0;
    font-size: clamp(1rem, 1.6vw, 1.28rem);
    line-height: 1.55;
  }
  h3 {
    margin: 0;
    font-size: 1.25rem;
    line-height: 1.15;
  }
  .reader-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 2rem;
    margin-top: 3rem;
  }
  .reader-grid article {
    display: flex;
    flex-direction: column;
    min-width: 0;
    border-top: 2px solid var(--color-performance-ink, #111);
    padding-top: 1rem;
  }
  .reader-grid h3 {
    line-height: 1.3;
  }
  .reader-grid p {
    margin: 1rem 0 0;
    max-width: 52ch;
    line-height: 1.55;
  }
  .reader-grid .reader-actions {
    margin-top: auto;
    padding-top: 1.5rem;
  }
  .archive-link {
    color: var(--color-performance-muted);
    text-underline-offset: 0.2em;
  }
  .archive-link:hover {
    color: var(--color-performance-ink);
  }
  .archive-link:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 4px;
  }
  .reader-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    margin-top: 1.5rem;
  }
  details {
    margin-top: 2rem;
    max-width: 700px;
    line-height: 1.55;
  }
  summary {
    cursor: pointer;
    font-weight: 600;
    padding: 1rem 0;
  }
  summary:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 4px;
  }
  @media (max-width: 560px) {
    main { padding: 0 1rem; }
    .reader-grid { grid-template-columns: 1fr; }
  }
</style>
