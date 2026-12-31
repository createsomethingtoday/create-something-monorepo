<script lang="ts">
  import { Button, MeridianAccordion } from '@create-something/canon';
  import { nativeDisclosure } from '$lib/motion/evidenceDisclosure';
  import MembershipPlanJourney from './MembershipPlanJourney.svelte';
  import { PUBLIC_PRICING } from '$lib/data/publicPricing';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';

  let { compact = false }: { compact?: boolean } = $props();

  const questions = [
    {
      question: 'How can we use remote sessions?',
      answer:
        'Remote sessions can help with onboarding, pairing or troubleshooting within your plan’s allowance. We work between check-ins, show what changed and agree on the next step. Neither plan includes unlimited development or production incident response.'
    },
    {
      question: 'Is this the same as managed Control?',
      answer:
        'No. Focused membership is $900/month for agreed improvements, learning and operator support. Managed Control starts at $900/month for agreed live operations. Managed Control is a separate agreement for monitoring and supporting an agreed live system after launch. Production incident response is not included in membership.'
    },
    {
      question: 'Who provides the support?',
      answer:
        'CREATE SOMETHING operators use shared skills, runbooks and project records, with agents assisting routine work. Micah Johnson and Huzaifa Tofeeq deliver the service. Huzaifa is our forward-deployed engineer. The membership is with CREATE SOMETHING; the assigned operator may change as the practice grows.'
    },
    {
      question: 'Is the member portal available now?',
      answer:
        'The dedicated portal is in development. Resource access, Slack setup and session times are confirmed during onboarding. We confirm availability before accepting payment.'
    },
    {
      question: 'What costs extra?',
      answer:
        'Work beyond the agreed delivery scope receives a separate quote. Project-specific AI development runs, evaluations and production usage, hosting and third-party services are separate costs. We agree on the budget and who pays before running billable work. Our everyday coding assistance and internal learning remain our operating expense.'
    },
    {
      question: 'Do I need my own AI API account?',
      answer:
        'For substantial AI development, testing or production, we use a client-owned provider project with scoped access and separate development and production budgets. If direct billing is not practical, we agree on separately metered usage before work begins. A simple website or form that does not use AI does not require an API account. Never send API keys through the inquiry form.'
    },
    {
      question: 'How do you control AI spending?',
      answer:
        'We agree on a dollar budget for the work, the models and services it can use, and limits for individual runs. We review usage before the budget is exhausted and pause new billable runs at the agreed limit until you approve more. Funding your application’s runtime does not automatically authorize spending on development agents; we agree on both explicitly.'
    },
    {
      question: 'Will a new AI model change my price?',
      answer:
        'A model release does not change an already paid membership period. We evaluate models as tools for delivery. Any future membership price change is communicated before renewal. Usage billed by your own providers follows their pricing.'
    },
    {
      question: 'How does cancellation work?',
      answer:
        'Cancel before your next renewal by emailing support@createsomething.io to stop future membership charges. Support continues through your paid period while we hand over your code and documentation, document open work, and plan the transition. If you need more help afterward, we agree on the scope and price before extending support. Separately scoped projects follow their agreed terms.'
    }
  ];
</script>

<section id="membership" class="membership" class:compact aria-labelledby="membership-title">
  <div class="offer">
    <div class="offer-intro">
      <p class="eyebrow">AI-native technical support membership</p>
      <h2 id="membership-title">Two clear plans. No "unlimited" asterisk.</h2>
      <p>
        Choose Focused for one agreed workstream or Team for up to two. Each milestone includes an acceptance check, verification, and a handoff.
      </p>
      <p>
        A workstream is one agreed problem area, such as fixing a product or connecting a workflow. It can span several tasks or tools.
      </p>
      <p><strong>Micah Johnson and Huzaifa Tofeeq deliver the service.</strong> Huzaifa is our forward-deployed engineer. <a href="/about">Meet Micah →</a></p>
      <p><strong>Focused and managed Control cover different work.</strong> Focused is {PUBLIC_PRICING.membership.focused.label} for agreed improvements, learning, and operator support. <a href="/control">Managed Control</a> starts at $900/month for agreed live operations after launch, under a separate agreement. Production incident response is not included in membership.</p>
    </div>
    <div class="plans">
      <article class="plan" aria-labelledby="focused-plan-title">
        <p class="eyebrow">One workstream</p>
        <h3 id="focused-plan-title">Focused</h3>
        <p class="price">{PUBLIC_PRICING.membership.focused.label}</p>
        <p>For one agreed workstream at a time: diagnosis, engineering, and hands-on help using what we ship.</p>
        <ul>
          <li>{PUBLIC_PRICING.membership.focused.milestonesPerMonth} agreed milestone with {PUBLIC_PRICING.membership.focused.revisionRoundsPerMilestone} feedback and revision round</li>
          <li>{PUBLIC_PRICING.membership.focused.checkInsPerMonth} × {PUBLIC_PRICING.membership.focused.checkInMinutes}-minute check-ins each billing month</li>
          <li>{PUBLIC_PRICING.membership.focused.remoteSessionsPerMonth} × {PUBLIC_PRICING.membership.focused.remoteSessionMinutes}-minute attended remote work sessions, available when useful</li>
          <li>Skills, learning resources and Slack support</li>
        </ul>
        <Button href={agencyCoreMessaging.membershipInquiryHref}>Discuss Focused</Button>
      </article>
      <article class="plan" aria-labelledby="team-plan-title">
        <p class="eyebrow">Up to two workstreams</p>
        <h3 id="team-plan-title">Team</h3>
        <p class="price">{PUBLIC_PRICING.membership.team.label}</p>
        <p>For teams moving two agreed workstreams at once, with double the milestones and remote session time.</p>
        <ul>
          <li>{PUBLIC_PRICING.membership.team.milestonesPerMonth} agreed milestones across up to two workstreams, each with {PUBLIC_PRICING.membership.team.revisionRoundsPerMilestone} feedback and revision round</li>
          <li>{PUBLIC_PRICING.membership.team.checkInsPerMonth} × {PUBLIC_PRICING.membership.team.checkInMinutes}-minute check-ins each billing month</li>
          <li>{PUBLIC_PRICING.membership.team.remoteSessionsPerMonth} × {PUBLIC_PRICING.membership.team.remoteSessionMinutes}-minute attended remote work sessions, available when useful</li>
          <li>Skills, learning resources and Slack support</li>
        </ul>
        <Button href={agencyCoreMessaging.teamMembershipInquiryHref}>Discuss Team</Button>
      </article>
    </div>
    <p class="availability">A milestone is one agreed workflow map or one scoped improvement to an existing workflow. Remote sessions are an option for onboarding, pairing or troubleshooting within the plan allowance. We agree on scope, session times, response times and any usage budget before payment. {PUBLIC_PRICING.membership.terms}. Larger Builds, managed Control and production incident response need separate agreements.</p>
    <p class="availability">Build days are Monday and Wednesday. Meetings are scheduled on Tuesday and Thursday, within your plan’s allowance and the times agreed before payment.</p>
    <details class="membership-agreement-details" use:nativeDisclosure>
      <summary>Agreement and handoff details <span class="disclosure-icon" aria-hidden="true">+</span></summary>
      <div data-disclosure-body>
      <p>Before payment, we agree on the milestone, selected tool access, human approval boundary, acceptance check, session and response times, and any usage budget.</p>
      <p>Your handoff records what changed, actual check results, blockers and the next step. We explain how to use the result. Resource access and Slack setup are confirmed during onboarding.</p>
      </div>
    </details>
    {#if compact}
      <p class="next-steps"><a href={agencyCoreMessaging.workflowMappingSessionHref}>Book a mapping session →</a></p>
    {/if}
  </div>
  {#if compact}
    <p class="ownership-summary">You keep the agreed code, tests and instructions under your agreement, with reusable tools licensed for continued use. <a href="/services">See how delivery works →</a> <a href="/stack">What you keep →</a></p>
  {/if}
  <MembershipPlanJourney />
  <div class="cost-boundary" aria-labelledby="cost-boundary-title">
    <p class="eyebrow">Delivery and usage stay separate</p>
    <h3 id="cost-boundary-title">No surprise API charges buried in the invoice.</h3>
    <dl>
      <div><dt>Included in membership</dt><dd>Agreed delivery work, guidance, and support. Our everyday coding tools are our expense.</dd></div>
      <div><dt>Budgeted separately</dt><dd>Project-specific AI development, testing, production usage, hosting, and third-party services. You approve the budget first.</dd></div>
      <div><dt>Quoted before we expand</dt><dd>Work beyond the agreed scope. More API credit does not add unlimited delivery capacity.</dd></div>
    </dl>
    <p class="availability">For substantial AI work, we arrange client-owned API access or agreed metered billing before starting. No API account is needed for work that does not use AI.</p>
  </div>
  {#if !compact}
  <MeridianAccordion
    eyebrow="Membership boundaries"
    title="What is in, what is out, and what costs extra."
    description="Clear deliverables, separate usage budgets, and no quiet scope creep."
    items={questions}
    openFirst={true}
  />
  {/if}
</section>

<style>
  .membership-agreement-details { margin-top: 1.5rem; max-width: 62ch; border-top: 1px solid var(--color-performance-line-strong); }
  .membership-agreement-details summary { display: flex; align-items: center; justify-content: space-between; gap: var(--space-performance-sm); list-style: none; min-height: 44px; padding: .75rem 0; cursor: pointer; font-size: .875rem; }
  .membership-agreement-details summary::-webkit-details-marker { display: none; }
  .disclosure-icon { display: inline-block; font-weight: 400; transition: transform var(--duration-performance-micro) var(--ease-performance-standard); }
  .membership-agreement-details[open]:not(:global(.is-closing)) .disclosure-icon { transform: rotate(45deg); }
  @media (prefers-reduced-motion: reduce) { .disclosure-icon { transition: none; } }
  .membership-agreement-details summary:focus-visible { outline: 2px solid currentColor; outline-offset: 4px; }
  .membership-agreement-details p { font-size: .875rem; line-height: 1.7; }
  .membership.compact { --membership-gutter: 7vw; }
  .next-steps { margin-top: var(--space-performance-md); }
  .ownership-summary { max-width: none; padding: 0 var(--membership-gutter, max(1.25rem, calc((100% - 80rem) / 2))) var(--space-performance-lg); }
  a { color: inherit; text-underline-offset: .2em; display: inline-flex; align-items: center; min-height: 44px; margin-right: 1rem; }
  a:focus-visible { outline: 2px solid currentColor; outline-offset: 4px; }
  .membership {
    scroll-margin-top: 6rem;
    overflow-wrap: anywhere;
    background: var(--color-performance-paper);
    color: var(--color-performance-ink);
    border-block: 1px solid var(--color-performance-line);
  }
  .membership :global(.meridian-accordion) {
    padding-inline: var(--membership-gutter, max(1.25rem, calc((100% - 80rem) / 2)));
  }
  .offer { padding: clamp(2rem, 5vw, 5rem) var(--membership-gutter, max(1.25rem, calc((100% - 80rem) / 2))); }
  .offer-intro { max-width: 65ch; }
  .offer-intro a { text-decoration: underline; }
  .offer-intro p:last-child { font-size: .875rem; color: var(--color-performance-ink-soft); }
  .plans { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-performance-md); margin-block: var(--space-performance-lg); }
  .plan { display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--color-performance-line-strong); padding: clamp(1.25rem, 3vw, 2.5rem); }
  .plan h3 { margin: var(--space-performance-sm) 0 0; }
  .plan ul { flex: 1; }
  .plan :global(a) { align-self: flex-start; }
  .membership .eyebrow {
    color: var(--color-performance-ink-soft);
    font-family: var(--font-performance-mono);
    font-size: 0.75rem;
    text-transform: uppercase;
  }
  h2 {
    font-family: var(--font-performance-editorial);
    font-size: clamp(2rem, 4vw, 3.5rem);
    font-weight: 400;
    line-height: 1.1;
    margin-block: var(--space-performance-md);
  }
  p,
  li {
    line-height: 1.65;
    max-width: 60ch;
  }
  ul {
    padding-left: 1.25rem;
  }
  li {
    margin-block: var(--space-performance-sm);
  }
  .price {
    font-family: var(--font-performance-editorial);
    font-size: clamp(2rem, 3.5vw, 3.5rem);
    margin-block: var(--space-performance-sm);
  }
  .availability {
    font-size: 0.875rem;
    margin-top: var(--space-performance-md);
    color: var(--color-performance-ink-soft);
  }
  .cost-boundary {
    padding: 0 var(--membership-gutter, max(1.25rem, calc((100% - 80rem) / 2))) var(--space-performance-xl);
  }
  h3 { font-family: var(--font-performance-editorial); font-size: clamp(1.5rem, 3vw, 2.25rem); font-weight: 400; line-height: 1.2; }
  dl { margin-block: var(--space-performance-lg); border-top: 1px solid var(--color-performance-line-strong); }
  dl > div { display: grid; grid-template-columns: 1fr 2fr; gap: var(--space-performance-lg); padding-block: var(--space-performance-md); border-bottom: 1px solid var(--color-performance-line); }
  dt { font-weight: 600; }
  dd { margin: 0; line-height: 1.65; max-width: 65ch; }
  @media (max-width: 760px) { .plans { grid-template-columns: 1fr; } }
  @media (max-width: 640px) {
    dl > div { grid-template-columns: 1fr; gap: var(--space-performance-sm); }
  }
</style>
