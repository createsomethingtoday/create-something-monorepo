<script lang="ts">
  import CanonCompanion from '$lib/components/CanonCompanion.svelte';
  import { SEO } from '@create-something/canon';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';
  import {
    dentalAgentAnswer,
    dentalAgentFaqs,
    dentalAgentService,
    dentalDemoHref
  } from '$lib/data/dentalAgents';
  import { enhanceDentalAgents } from '$lib/motion/dentalAgents';
  import '$lib/styles/dental-agents.css';
</script>

<SEO
  title="OpenAI Agents for Dental Practices | CREATE SOMETHING"
  description="Connect your dental website to approved practice details, appointment workflows, and visible records. Try the synthetic Lumen Dental demo and scope your own integration."
  canonical="https://createsomething.agency/dental-ai-agents"
  ogImage="/images/dental-agents/dental-agents-social.png"
  keywords="OpenAI integration for dental practices, dental AI agents, dental website assistant, appointment workflow"
  propertyName="agency"
  services={[dentalAgentService]}
  faqItems={dentalAgentFaqs}
  breadcrumbs={[
    { name: 'Home', url: 'https://createsomething.agency' },
    { name: 'Connected tools', url: 'https://createsomething.agency/partners' },
    { name: 'Dental AI agents', url: 'https://createsomething.agency/dental-ai-agents' }
  ]}
/>

<div
  class="dental-agents property-performance"
  data-performance-mode="proof"
  data-scroll-entrance-skip
  use:enhanceDentalAgents
>
  <section
    class="dental-chapter dental-opening"
    id="dental-opening"
    tabindex="-1"
    aria-labelledby="dental-title"
  >
    <div class="dental-register mono">
      <span>OpenAI integration / Dental practices</span><span>One front-desk workflow</span>
    </div>
    <div class="dental-hero-grid">
      <div class="dental-hero-copy">
        <p class="dental-eyebrow">Quiet help between calls.</p>
        <h1 id="dental-title">
          A little backup.<br />For your <span>dental<br class="desktop-break" /> front desk.</span>
        </h1>
        <p class="dental-lede">
          Phones ring while patients check in.<br />Your website can field repeat questions<br />and prep bookings your staff can trace.
        </p>
        <p class="dental-direct-answer">{dentalAgentAnswer}</p>
        <a class="dental-action" href={agencyCoreMessaging.dentalAgentsMappingSessionHref}
          >{agencyCoreMessaging.bookMappingSessionLabel}<span aria-hidden="true">↗</span></a
        >
        <p class="dental-action-note">
          Bring one inquiry-to-appointment workflow.<br />No patient details or credentials needed.
        </p>
        <a
          class="dental-demo-link"
          data-dental-demo-link
          href={dentalDemoHref}
          aria-label="Explore the dental demo"
          >Explore the dental demo <span aria-hidden="true">↗</span></a
        >
      </div>
      <figure class="dental-front-desk" aria-labelledby="dental-map-caption">
        <div class="desk-register mono">
          <span>Website → practice tools</span><span>Read / confirm / record</span>
        </div>
        <div class="desk-question">
          <span class="mono">A visitor asks</span>
          <p>“Can I book a first visit?”</p>
        </div>
        <ol class="desk-route" aria-label="A bounded appointment workflow">
          <li>
            <span class="desk-mark" aria-hidden="true">01</span>
            <div>
              <strong>Read approved practice notes.</strong>
              <p>Care options, hours, and open times from your own sources, never guessed.</p>
            </div>
          </li>
          <li class="desk-gate">
            <span class="desk-mark" aria-hidden="true">⊣</span>
            <div>
              <strong>Wait for confirmation.</strong>
              <p>Show the visit and time before anything touches the schedule.</p>
            </div>
          </li>
          <li>
            <span class="desk-mark" aria-hidden="true">□</span>
            <div>
              <strong>Leave a clear record.</strong>
              <p>Save the confirmed result so staff never chase untracked bookings.</p>
            </div>
          </li>
        </ol>
        <span class="dental-canon"><CanonCompanion /></span>
        <p class="desk-footnote mono">Helpful answers.<br />Visible limits.</p>
        <figcaption id="dental-map-caption">
          Concept illustration · booking access depends on your approved systems.
        </figcaption>
      </figure>
    </div>
    <a class="dental-reading-rail mono" href="#dental-proof"
      ><span>From an after-hours question to a checked booking.</span><span>See the example ↓</span></a
    >
  </section>

  <section
    class="dental-chapter dental-proof"
    id="dental-proof"
    tabindex="-1"
    aria-labelledby="dental-proof-title"
  >
    <div class="dental-register mono">
      <span>01 / A working example</span><span>Fictional practice · synthetic records</span>
    </div>
    <div class="dental-section-heading">
      <h2 id="dental-proof-title">Small talk is easy.<br />Follow-through <span>takes wiring.</span></h2>
      <p>
        We built Lumen Dental so you can test a live connection instead of flipping through slides. Ask a
        question, verify the source, confirm a synthetic visit, and inspect the saved record.
      </p>
    </div>
    <figure class="lumen-evidence">
      <div class="lumen-frame-bar mono">
        <span>Lumen Dental / Connected front desk</span><span
          >Captured demonstration · November 2026</span
        >
      </div>
      <a
        href={dentalDemoHref}
        data-dental-demo-link
        aria-label="Open the interactive Lumen Dental demonstration"
        ><img
          src="/images/dental-agents/lumen-connected-desk-20261109.png"
          alt="Captured Lumen Dental demo: Lumi’s confirmation and a matching synthetic booking appear beside the practice database. No real patient records are shown."
          width="1241"
          height="876"
          loading="lazy"
        /></a
      >
      <figcaption>
        <span>Actual demonstration interface · synthetic bookings, not patient data.</span><a
          href={dentalDemoHref}
          data-dental-demo-link
          aria-label="Explore the live dental demo">Explore the live dental demo ↗</a
        >
      </figcaption>
    </figure>
    <fieldset class="dental-sequence">
      <legend>Follow the appointment request</legend>
      <input
        class="sequence-radio"
        type="radio"
        name="dental-step"
        id="dental-ask"
        value="ask"
        checked
      />
      <input class="sequence-radio" type="radio" name="dental-step" id="dental-read" value="read" />
      <input
        class="sequence-radio"
        type="radio"
        name="dental-step"
        id="dental-confirm"
        value="confirm"
      />
      <input
        class="sequence-radio"
        type="radio"
        name="dental-step"
        id="dental-record"
        value="record"
      />
      <div class="sequence-controls">
        <label for="dental-ask"><span class="mono">01</span>Ask</label><label for="dental-read"
          ><span class="mono">02</span>Read</label
        ><label for="dental-confirm"><span class="mono">03</span>Confirm</label><label
          for="dental-record"><span class="mono">04</span>Record</label
        >
      </div>
      <div class="sequence-panels">
        <div class="sequence-panel" data-step="ask">
          <span class="sequence-mark" aria-hidden="true">?</span>
          <div>
            <h3>Start with the visitor's question.</h3>
            <p>
              The agent answers an approved practice question or narrows down the right visit type.
              It can only call the tools your practice allows.
            </p>
            <span class="source-label mono">Visitor question → bounded tool request</span>
          </div>
        </div>
        <div class="sequence-panel" data-step="read">
          <span class="sequence-mark" aria-hidden="true">↗</span>
          <div>
            <h3>Check the practice's own sources.</h3>
            <p>
              Services come from approved records, not creative guesswork. Open slots come from the
              connected calendar, so every answer points back to a real source.
            </p>
            <span class="source-label mono">Practice records → checked answer</span>
          </div>
        </div>
        <div class="sequence-panel" data-step="confirm">
          <span class="sequence-mark" aria-hidden="true">⊣</span>
          <div>
            <h3>Pause before touching the schedule.</h3>
            <p>
              The visitor reviews the visit type and time first. Confirmation triggers a fresh
              availability check. If the slot is gone, the agent asks for another choice.
            </p>
            <span class="source-label mono">Review → confirmation → availability recheck</span>
          </div>
        </div>
        <div class="sequence-panel" data-step="record">
          <span class="sequence-mark" aria-hidden="true">□</span>
          <div>
            <h3>Leave a record staff can inspect.</h3>
            <p>
              The demonstration saves a synthetic booking alongside a tool receipt. Separate website
              and agent analytics track recorded activity without inventing clinic ROI.
            </p>
            <span class="source-label mono"
              >Confirmed record → tool receipt → aggregate activity</span
            >
          </div>
        </div>
      </div>
      <p class="sequence-boundary">
        Illustrative sequence based on the tested demonstration. These controls explain the
        workflow; they do not run a live agent or make a booking.
      </p>
    </fieldset>
    <div class="dental-proof-boundary">
      <strong>What the example establishes</strong>
      <p>
        Working model-to-tool calls, confirmed synthetic bookings, visible records, and aggregate
        interaction analytics. It does not establish a real clinic integration, time savings,
        revenue, or patient outcomes. The live demonstration is public: open it to explore the
        fictional practice, try the concierge, and inspect its synthetic records.
      </p>
    </div>
  </section>

  <section
    class="dental-chapter dental-fit"
    id="dental-fit"
    tabindex="-1"
    aria-labelledby="dental-fit-title"
  >
    <div class="dental-register mono">
      <span>02 / Built around your practice</span><span>Your sources. Your authority.</span>
    </div>
    <div class="dental-section-heading">
      <h2 id="dental-fit-title">Handle the repeat work.<br /><span>Keep the care human.</span></h2>
      <p>
        Your front desk knows which questions are routine and which ones need a real human voice.
        We map that boundary before an agent touches a single tool.
      </p>
    </div>
    <dl class="dental-scope-list">
      <div>
        <dt><span class="mono">01</span>Practice questions</dt>
        <dd>
          Connect approved services, hours, directions, and general visit prep. Your team controls
          the answers and decides when they change.
        </dd>
      </div>
      <div>
        <dt><span class="mono">02</span>Appointment workflow</dt>
        <dd>
          We check your scheduler APIs, permissions, and booking rules first. If direct booking
          is not supported, the agent prepares a request for your staff instead.
        </dd>
      </div>
      <div>
        <dt><span class="mono">03</span>Staff handoff</dt>
        <dd>
          Clinical questions, edge cases, and anything unusual go straight to a person. Diagnosis,
          treatment recommendations, and insurance verification stay strictly outside this workflow.
        </dd>
      </div>
      <div>
        <dt><span class="mono">04</span>Records and recovery</dt>
        <dd>
          Keep the booking result, source references, and tool history your team needs. We agree on
          access, failure handling, and recovery before launch. Real patient records never appear in
          a public demo.
        </dd>
      </div>
    </dl>
    <div class="dental-search-boundary">
      <div>
        <span class="dental-eyebrow">Search and discovery</span>
        <h3>Public answers people<br />can find in search.</h3>
        <p>
          A chat widget will not rank your clinic on its own. We make approved practice details
          clear, crawlable, and consistent across your site and agent sources. Clean metadata and
          structured data support that foundation.
        </p>
      </div>
      <div>
        <span class="dental-eyebrow">Measurement</span>
        <h3>A tidy record.<br />An honest measure.</h3>
        <p>
          Website visits, agent requests, tool calls, and confirmed bookings show what ran. Search
          rankings and AI citations need separate evidence. We do not turn chat volume into a
          revenue claim.
        </p>
      </div>
    </div>
    <p class="dental-privacy-note">
      Before patient information is connected, we review the minimum data needed, access, retention,
      provider agreements, and applicable privacy and security requirements. A synthetic
      demonstration is not a compliance determination.
    </p>
    <p class="dental-related">
      Explore the wider approach: <a href="/workflows/mcp-vs-api">MCP or an API?</a>
      <span aria-hidden="true">/</span> <a href="/security">Access and security</a>
      <span aria-hidden="true">/</span> <a href="/services">How we work</a>
      <span aria-hidden="true">/</span>
      <a href="/use-cases/business">AI workflows for businesses</a>
    </p>
  </section>

  <section
    class="dental-chapter dental-next"
    id="dental-next"
    tabindex="-1"
    aria-labelledby="dental-next-title"
  >
    <div class="dental-register mono">
      <span>03 / A place to begin</span><span>One useful workflow</span>
    </div>
    <div class="dental-next-grid">
      <div>
        <h2 id="dental-next-title">
          Start with the question<br />your desk answers<br /><span>every morning.</span>
        </h2>
        <p>
          We'll trace the route from a website question to an appointment: the approved sources,
          connected tools, staff owner, and first test worth running.
        </p>
        <a class="dental-action" href={agencyCoreMessaging.dentalAgentsMappingSessionHref}
          >{agencyCoreMessaging.bookMappingSessionLabel}<span aria-hidden="true">↗</span></a
        >
        <p class="dental-action-note">
          This books a CREATE SOMETHING workflow session, not dental care.
        </p>
        <p class="dental-commercial-note">
          Implementation is scoped before work begins. Hosting, OpenAI API usage, and ongoing
          operation need an agreed budget. Your practice keeps its accounts, data, and approval
          authority.
        </p>
      </div>
      <div class="dental-faq">
        <h3>Questions worth asking before plugging anything in.</h3>
        {#each dentalAgentFaqs as faq}<details>
            <summary>{faq.question}<span aria-hidden="true">+</span></summary>
            <p>{faq.answer}</p>
          </details>{/each}
      </div>
    </div>
  </section>
</div>
