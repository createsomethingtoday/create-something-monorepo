<script lang="ts">
  import TaskOpening from '$lib/components/TaskOpening.svelte';
  import {
    PerformanceNarrativeStage,
    SEO,
    type PerformanceNarrativeScene
  } from '@create-something/canon';

  const voiceScenes: PerformanceNarrativeScene[] = [
    {
      id: 'act',
      label: 'Act',
      summary: 'Job split + plain claims',
      title: 'Match the voice to the job.',
      detail: 'Lead with work people recognize. Keep dry wit for editorial copy, and switch to Simplified Technical English (STE) where anyone operates or signs off.',
      tone: 'allow',
      evidence: ['Cut the filler', 'Split brand from STE', 'State platform limits']
    },
    {
      id: 'principles',
      label: 'Principles',
      summary: 'Traits, pillars, craft',
      title: 'Sound human without turning precious.',
      detail: 'Four voice traits, four pillars, and five principles keep our deadpan aimed upward at hype instead of at the reader.',
      tone: 'review',
      evidence: ['Whimsical', 'Dryly sarcastic', 'Self-aware', 'Helpful']
    },
    {
      id: 'patterns',
      label: 'Patterns',
      summary: 'Sentences + edits',
      title: 'Cut every word that hides the work.',
      detail: 'Sentence shapes, experiment contracts, banned clichés, and a pre-publish checklist keep every draft honest before it ships.',
      tone: 'neutral',
      receipts: ['Sentence patterns', 'Patterns to transform', 'Voice checklist']
    },
    {
      id: 'vocabulary',
      label: 'Vocabulary',
      summary: 'Four rooms + limits',
      title: 'Four rooms, one standard.',
      detail: 'Tune the register for .agency, .ltd, .io, and .space while keeping exact terms and NDA boundaries intact.',
      tone: 'neutral',
      receipts: ['Four rooms', 'Preferred terms', 'NDA specificity']
    },
    {
      id: 'teaching',
      label: 'Teaching',
      summary: 'Scaffold + lineage',
      title: 'Teach the craft, not a posture.',
      detail: 'Educational scaffolding, the hermeneutic test, and the writing lineage show where the discipline came from without mimicking dead prose.',
      tone: 'neutral',
      receipts: ['Progressive disclosure', 'Hermeneutic test', 'Master lineage']
    }
  ];
</script>

<SEO
  title="Voice Standards"
  description="How CREATE SOMETHING writes: dry, candid brand and editorial voice, Simplified Technical English for procedures and terms, and honest proof everywhere."
  propertyName="ltd"
  breadcrumbs={[
    { name: 'Home', url: 'https://createsomething.ltd' },
    { name: 'Voice', url: 'https://createsomething.ltd/voice' }
  ]}
/>

<!-- Header -->
<TaskOpening scene="review-nook" caption="Name what happened, cut the ornament, and make the next move obvious.">
<div class="header-section pt-24 pb-16 px-6">
  <div class="max-w-4xl mx-auto text-center">
    <p class="eyebrow mb-4">Writing Standards</p>
    <h1 class="mb-6">Write so people can act.</h1>
    <p class="header-description leading-relaxed">
      Yes, this is a long manual about keeping things short. Write brand and editorial copy with dry
      candor. Switch to Simplified Technical English (STE) whenever someone runs a step, pays, or signs off.
    </p>
  </div>
</div>
</TaskOpening>

<PerformanceNarrativeStage
  id="voice-operating-story"
  eyebrow="Voice and clarity"
  title="Dry wit out front. Literal rules on the shop floor."
  description="Five indexed sections cover the full standard: daily rules and the job split, voice traits, sentence craft, property rooms, and lineage."
  scenes={voiceScenes}
  ariaLabel="CREATE SOMETHING voice standards"
>
  {#snippet artifact(scene: PerformanceNarrativeScene)}
    <div class="voice-scene-artifact">
      {#if scene.id === 'act'}
<!-- What to Do This Week -->
<section class="py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">What to Do This Week</h2>

    <div class="space-y-6 recognition-description leading-relaxed">
      <p class="recognition-intro">
        Before publishing anything, run your draft past three questions:
      </p>

      <div class="recognition-box p-6 my-8">
        <div class="space-y-4">
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">1.</span>
            <div>
              <p class="box-title">Can you cut a word?</p>
              <p class="box-description">If yes, cut it. Spare adjectives slow readers down.</p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">2.</span>
            <div>
              <p class="box-title">Would a sharp colleague on day one follow this?</p>
              <p class="box-description">
                If they need our house glossary to read paragraph one, rewrite it.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">3.</span>
            <div>
              <p class="box-title">Can someone act on this?</p>
              <p class="box-description">If they can't tell what to inspect, approve, or stop, it isn't done.</p>
            </div>
          </div>
        </div>
      </div>

      <p>
        These aren't style quirks. George Orwell argued that <strong>clarity is ethical</strong>,
        because foggy prose is how bad ideas escape scrutiny. When you catch yourself reaching for a
        grand word to sound important, pause. Ask what actually happened. Say that instead.
      </p>
    </div>
  </div>
</section>

<!-- Clear Communication -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">Clear Communication</h2>

    <div class="space-y-6 recognition-description leading-relaxed">
      <p class="recognition-intro">
        Public pages exist to help real teams make a call. Lead with work they recognize, then
        introduce house terms after the point lands.
      </p>
      <p class="recognition-intro">
        Our UI rules pull in the same direction: fewer claims, clearer states, nearby proof,
        and an obvious next move. Nobody should have to solve a riddle to figure out what we build.
      </p>

      <div class="recognition-box p-6 my-8">
        <p class="box-title mb-4">Rules for Public Pages</p>
        <div class="space-y-4">
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">1.</span>
            <div>
              <p class="box-title">Lead with the work.</p>
              <p class="box-description">
                Name the workflow, the person using it, the decision, and the result before the system.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">2.</span>
            <div>
              <p class="box-title">Plain words before house jargon.</p>
              <p class="box-description">
                Say run, wait, stop, approve, hand off, and record before reaching for internal system
                names.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">3.</span>
            <div>
              <p class="box-title">Make the next decision obvious.</p>
              <p class="box-description">
                The reader should know whether to book a call, map a workflow, check proof, or walk
                away.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">4.</span>
            <div>
              <p class="box-title">Put proof next to the promise.</p>
              <p class="box-description">
                Back up claims with nearby artifacts: screenshots, run states, approval notes, commands,
                logs, or rollback steps.
              </p>
            </div>
          </div>
        </div>
      </div>

      <!-- prose-ignore-start: Teaching examples contrast vague house jargon with plain-language translations. -->
      <div class="transformation-table my-8">
        <table>
          <thead>
            <tr>
              <th>You might write</th>
              <th>What serves readers better</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="line-through">"We build Policy OS infrastructure for agentic systems"</td>
              <td>"We wire AI into your real workflows while keeping sign-off in human hands"</td>
            </tr>
            <tr>
              <td class="line-through">"MCP-enabled trust layer for enterprise automation"</td>
              <td>"The agent can run, wait for approval, or stop with a reason"</td>
            </tr>
            <tr>
              <td class="line-through">"Transparent AI workflow architecture"</td>
              <td>"Every handoff leaves a record your team can inspect"</td>
            </tr>
          </tbody>
        </table>
      </div>
      <!-- prose-ignore-end -->

      <p>
        System terms still earn a seat, just not in row one. Plain claim first, concrete workflow
        second, visible proof third, clear boundary fourth, next action last.
      </p>
    </div>
  </div>
</section>

<!-- The Job Split -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">The Job Split</h2>

    <div class="space-y-6 recognition-description leading-relaxed">
      <p class="recognition-intro">
        Not every sentence has the same job. A homepage intro should sound like a candid engineer.
        A rollback step should never try to be funny.
      </p>

      <p>
        On December 30, 2026, we formally split our writing into two registers. When one page holds
        both, each register stays in its own section. Dry wit never blurs a price, permission rule,
        or recovery step.
      </p>

      <div class="recognition-box p-6 my-8">
        <p class="box-title mb-4">1. Brand, Editorial, Marketing, and UI Microcopy</p>
        <div class="space-y-3 box-description">
          <p>
            <strong>Where it belongs:</strong> Headlines, intros, essays, newsletters, social posts,
            and interface microcopy.
          </p>
          <p>
            <strong>How it sounds:</strong> Whimsical, dryly sarcastic (aimed upward and inward),
            self-aware, and helpful. Tilt it drier rather than playful. Contractions (don't, we'll,
            won't, it's) and concrete imagery are welcome.
          </p>
          <p>
            <strong>Guardrail:</strong> Keep sentences crisp and scannable. On STE-checked active
            .agency conversion routes, keep descriptions to 25 words or fewer. Wit never slows down
            the answer.
          </p>
        </div>
      </div>

      <div class="recognition-box p-6 my-8">
        <p class="box-title mb-4">2. STE Clarity for Operations, Terms, and Claim Boundaries</p>
        <div class="space-y-3 box-description">
          <p>
            <strong>Where it applies:</strong> Procedures, runbooks, approval gates, commercial
            terms, pricing, ownership, legal copy, and claim boundaries.
          </p>
          <p>
            <strong>Rules:</strong> Apply ASD-STE100 Simplified Technical English (STE) discipline.
            Use active voice and exact actors. Put conditions before the actions they govern. Limit
            procedure sentences to 20 words and description sentences to 25 words. Omit contractions
            and figurative language.
          </p>
          <p>
            <strong>Conformance boundary:</strong> Before you claim compliance, check changed text
            against ASD-STE100 Issue 9 rules, the dictionary, and the project terminology list.
            Until that review finishes, describe the text as STE-aligned. Brand copy never claims
            ASD-STE100 conformance.
          </p>
        </div>
      </div>

      <!-- prose-ignore-start: Teaching examples contrast discouraged hype copy and casual runbook prose with approved CREATE SOMETHING registers. -->
      <div class="transformation-table my-8">
        <table>
          <thead>
            <tr>
              <th>Wrong register</th>
              <th>Right register for the job</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="line-through"
                >"Our cutting-edge, AI-powered platform delivers seamless autonomous workflows
                across your enterprise."</td
              >
              <td
                >"Software now tries to guess what you meant. We wire it to your real tools, narrow
                what it can touch, and leave sign-off with your team."</td
              >
            </tr>
            <tr>
              <td class="line-through"
                >"Don't sweat it if the deploy gets grumpy. Give the worker a quick nudge and see
                what sticks."</td
              >
              <td
                >"If pnpm check fails, stop the deployment. Fix the failing package before you
                promote the build. Record the passing result in the issue."</td
              >
            </tr>
          </tbody>
        </table>
      </div>
      <!-- prose-ignore-end -->
    </div>
  </div>
</section>

<!-- Platform Claims -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">Platform Claims</h2>

    <div class="space-y-6 recognition-description leading-relaxed">
      <p class="recognition-intro">
        Name the workflow first. State the current platform choice second, without letting a
        vendor logo pretend to be the offer.
      </p>

      <!-- prose-ignore-start: Teaching examples contrast weak or unauthorized platform claims with canonical phrasing. -->
      <div class="transformation-table my-8">
        <table>
          <thead>
            <tr>
              <th>Weak or misleading</th>
              <th>Canonical</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="line-through">"Powered by the best AI"</td>
              <td>"Built primarily with OpenAI Codex. Designed to outlast any model."</td>
            </tr>
            <tr>
              <td class="line-through">"Model-agnostic"</td>
              <td>"Model-opinionated in practice. Model-portable by design."</td>
            </tr>
            <tr>
              <td class="line-through">"Official OpenAI partner" without authorization</td>
              <td>"OpenAI is our primary reasoning and agent environment."</td>
            </tr>
          </tbody>
        </table>
      </div>
      <!-- prose-ignore-end -->

      <p>
        Follow every platform claim with what the organization keeps: data, MCP contracts,
        harnesses, skills, prompts, policy, evals, receipts, routing, fallback, and recovery. The
        model vendor supplies an instrument. The surrounding system carries the durable claim.
      </p>
      <p>
        Never invent partner tiers, certifications, or specializations. Read
        <a href="/canon/concepts/conviction-without-dependence">Conviction Without Dependence</a>
        for the full language hierarchy, ownership boundary, and anti-patterns.
      </p>
    </div>
  </div>
</section>

      {:else if scene.id === 'principles'}

<!-- Four Traits and Four Pillars -->
<section class="py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">Four Traits, Four Pillars</h2>

    <div class="space-y-6 recognition-description leading-relaxed">
      <p class="recognition-intro">
        CREATE SOMETHING sounds like a dryly competent engineering partner with sawdust on the
        sleeves. Four foundational pillars hold everywhere. On top of them, four voice traits shape
        brand and editorial copy, tilted a touch drier.
      </p>

      <div class="recognition-box p-6 my-8">
        <p class="box-title mb-4">The Four Voice Traits (Brand and Editorial)</p>
        <div class="space-y-4">
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">1.</span>
            <div>
              <p class="box-title">Whimsical.</p>
              <p class="box-description">
                Tactile, quietly surreal, and grounded in real workshop craft. Never cutesy, never
                exclamation-mark peppy, and never random-quirky.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">2.</span>
            <div>
              <p class="box-title">Dryly sarcastic (upward and inward).</p>
              <p class="box-description">
                Calm deadpan aimed upward at AI hype, broken enterprise rituals, and our own
                over-engineering. Never aimed at the reader, client, or beginners.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">3.</span>
            <div>
              <p class="box-title">Self-aware.</p>
              <p class="box-description">
                Names the quiet absurdity of building probabilistic software and setting firm human
                guardrails around it. Honest about limits, unknowns, and what's been tested.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">4.</span>
            <div>
              <p class="box-title">Helpful.</p>
              <p class="box-description">
                Wit never delays, hides, or weakens the answer. Every CTA, boundary, price, owner,
                and next step stays unmistakably clear.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div class="recognition-box p-6 my-8">
        <p class="box-title mb-4">The Four Foundational Pillars (Everywhere)</p>
        <div class="space-y-4">
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">1.</span>
            <div>
              <p class="box-title">Precise.</p>
              <p class="box-description">
                Name the problem, the action, and the outcome. Pick concrete words, and explain
                technical terms before the reader trips on them.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">2.</span>
            <div>
              <p class="box-title">Capable.</p>
              <p class="box-description">
                Show depth through sound judgment and useful work. Make a clear call, and put proof
                right beside the promise.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">3.</span>
            <div>
              <p class="box-title">Human.</p>
              <p class="box-description">
                Sound like a thoughtful colleague who tells the truth without theater. Warmth comes
                from care, dry honesty, and respecting the reader's time.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">4.</span>
            <div>
              <p class="box-title">Accountable.</p>
              <p class="box-description">
                Spell out ownership, permissions, and limits. Keep what's proposed, tested,
                deployed, and verified strictly separate. Confidence follows evidence.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div class="transformation-table my-8">
        <table>
          <thead>
            <tr>
              <th>Punching down or peppy hype</th>
              <th>Dry, upward, and helpful</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="line-through"
                >"If you still copy data between tabs by hand, it's time to catch up with the
                future."</td
              >
              <td
                >"Most operations hide a spreadsheet nobody admits to owning. We map that quiet
                reality first instead of pretending a chatbot can wish it away."</td
              >
            </tr>
            <tr>
              <td class="line-through"
                >"Say hello to your magical new robot sidekicks! Ready to supercharge your day?!"</td
              >
              <td
                >"Give a model a checklist and a tight leash, and it does tidy filing. Give it admin
                credentials, and you'll spend Friday reading incident logs."</td
              >
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</section>

<!-- Recognition -->
<section class="py-16 px-6 section-divider">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">How to Recognize Good Writing</h2>

    <div class="space-y-6 recognition-description leading-relaxed">
      <p class="recognition-intro">
        Good writing recedes. You don't stop to admire the prose; you grasp the point and get on
        with the work.
      </p>

      <p>
        When prose works, it stays out of the way. When it snags, usually because you reached for a
        puffed-up noun, the seam shows. That snag is your cue to fix it.
      </p>

      <div class="recognition-box p-6 my-8">
        <p class="box-title mb-4">The Pattern</p>
        <p class="box-description">
          <strong>Notice</strong> when a sentence feels stiff → <strong>Transform</strong> it into
          plain speech → <strong>Return</strong> to the work.
        </p>
        <p class="box-description mt-4">
          Nicole Fenton and Kate Kiefer Lee put it cleanly: write for your reader, not yourself.
          Show what works better instead of wagging a finger.
        </p>
      </div>

      <div class="recognition-box p-6 my-8">
        <p class="box-title mb-4">What the Resistance Sounds Like</p>
        <p class="box-description mb-4">
          Steven Pressfield named the internal voice that stalls honest work. On the page, it sounds
          suspiciously polite:
        </p>
        <!-- prose-ignore-start: intentional examples of unclear language -->
        <div class="transformation-table my-4">
          <table>
            <thead>
              <tr>
                <th>You might think...</th>
                <th>What's actually happening</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>"Use 'leverage'. It sounds executive."</td>
                <td>Hiding behind jargon</td>
              </tr>
              <tr>
                <td>"Keep it vague so nobody can fact-check it."</td>
                <td>Dodging commitment</td>
              </tr>
              <tr>
                <td>"Drop in a clever metaphor to spice this up."</td>
                <td>Decorating instead of clarifying</td>
              </tr>
              <tr>
                <td>"Cite a German philosopher to prove we're serious."</td>
                <td>Impressing instead of helping</td>
              </tr>
              <tr>
                <td>"Show the wins and quietly omit the broken run."</td>
                <td>Polishing instead of telling the truth</td>
              </tr>
            </tbody>
          </table>
        </div>
        <!-- prose-ignore-end -->
        <p class="box-description mt-4">
          Catch that voice mid-sentence, pause, and write what you would say to a colleague across
          the desk.
        </p>
      </div>
    </div>
  </div>
</section>

<!-- Core Principles -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">Five Principles</h2>

    <div class="space-y-12">
      <div>
        <h3 class="mb-3">1. Clarity Over Cleverness</h3>
        <p class="principle-lead mb-4">Write for your reader, not your own applause.</p>
        <!-- prose-ignore-start: intentional explanation of a discouraged term -->
        <p class="principle-description leading-relaxed mb-3">
          It's tempting to type "leverage" when you want a sentence to wear a tie. It's also
          tempting to keep a cute pun that slows the reader down.
        </p>
        <!-- prose-ignore-end -->
        <p class="principle-description leading-relaxed mb-3">
          Code gets read ten times more than it's written. Documentation and public copy get read a
          hundred times more. Serve the person holding the task.
        </p>
        <!-- prose-ignore-start: intentional negative examples -->
        <div class="transformation-table my-6">
          <table>
            <thead>
              <tr>
                <th>You might write</th>
                <th>What serves readers better</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="line-through">"Significantly improved development velocity"</td>
                <td>"Built in 6 hours vs 15-20 hours estimated (60-70% savings)"</td>
              </tr>
              <tr>
                <td class="line-through">"Leveraged cutting-edge AI capabilities"</td>
                <td>"Used OpenAI Codex to scaffold the component and checked each test by hand"</td>
              </tr>
            </tbody>
          </table>
        </div>
        <!-- prose-ignore-end -->
        <p class="principle-test">
          <strong>The test:</strong> Would a smart teammate in week one follow this without
          decoding house slang? If not, rewrite it.
        </p>
      </div>

      <div>
        <h3 class="mb-3">2. Specificity Over Generality</h3>
        <p class="principle-lead mb-4">Show the measurement, not the adjective.</p>
        <p class="principle-description leading-relaxed mb-3">
          Vague praise feels safe because nobody can disprove "significant improvement." Safe
          doesn't help a reader decide. "26 hours actual vs 120 estimated" gives them something real
          to judge.
        </p>
        <p class="principle-description leading-relaxed mb-3">
          When a number is known, print the number. When a number is unknown, say it's unmeasured.
          Never invent a metric to look thorough.
        </p>
        <div class="transformation-table my-6">
          <table>
            <thead>
              <tr>
                <th>You might write</th>
                <th>What serves readers better</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="line-through">"Saved significant development time"</td>
                <td>"26 hours actual vs 120 estimated"</td>
              </tr>
              <tr>
                <td class="line-through">"Many users benefited"</td>
                <td>"47 active users across 12 organizations"</td>
              </tr>
              <tr>
                <td class="line-through">"Improved performance"</td>
                <td>"Reduced load time from 3.2s to 0.8s (75%)"</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 class="mb-3">3. Honesty Over Polish</h3>
        <p class="principle-lead mb-4">Document what broke right beside what worked.</p>
        <p class="principle-description leading-relaxed mb-3">
          Everyone wants the neat after-photo. Hiding the false starts makes a piece read like a
          brochure, and practitioners spot a brochure in two seconds.
        </p>
        <p class="principle-description leading-relaxed mb-3">
          Show where the model guessed wrong, where a human stepped in, and what the test still
          didn't cover. Confidence follows evidence, never gloss.
        </p>
        <div class="example-block pl-4 space-y-2">
          <p><strong>Include:</strong> "What This Proves / What This Doesn't Prove" sections</p>
          <p><strong>Include:</strong> "Where Human Intervention Was Needed" notes</p>
          <p><strong>Include:</strong> Scope limits stated before the conclusion</p>
        </div>
      </div>

      <div>
        <h3 class="mb-3">4. Useful Over Interesting</h3>
        <p class="principle-lead mb-4">Help the reader finish the work, not admire the essay.</p>
        <p class="principle-description leading-relaxed mb-3">
          Clever essays are fun to write and easy to forget. Most people land on a page because
          something on their desk is stuck.
        </p>
        <p class="principle-description leading-relaxed mb-3">
          Every guide or page should answer one plain question: what can someone check, build,
          decide, or stop after reading this?
        </p>
        <div class="example-block pl-4 space-y-2">
          <p><strong>Include:</strong> Reproducibility notes with real starting inputs</p>
          <p><strong>Include:</strong> Known failure modes and how to recover</p>
          <p><strong>Include:</strong> Explicit prerequisites before step one</p>
        </div>
      </div>

      <div>
        <h3 class="mb-3">5. Grounded Over Trendy</h3>
        <p class="principle-lead mb-4">Tie decisions to durable principles, not this quarter's buzzwords.</p>
        <p class="principle-description leading-relaxed mb-3">
          Trendy labels rot in a quarter. Principles hold for decades. Tie technical choices to
          durable ideas, and earn each page's imagery from its own subject.
        </p>
        <p class="principle-description leading-relaxed mb-3">
          Don't recycle one homepage metaphor across twenty subpages. Dieter Rams' rules outlived
          five decades of trends because they stayed anchored to real use.
        </p>
        <div class="example-block pl-4 space-y-2">
          <p><strong>Example:</strong> "Given: Rams' rule that good design is unobtrusive"</p>
          <p><strong>Example:</strong> "Context: Tufte's rule of maximizing data-ink ratio"</p>
        </div>
      </div>
    </div>
  </div>
</section>

      {:else if scene.id === 'patterns'}

<!-- Sentence Patterns -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">Sentence Patterns</h2>

    <div class="space-y-6">
      <div>
        <h3 class="pattern-title mb-2">Short Declarative Statements</h3>
        <div class="space-y-2 pattern-examples">
          <p>"This isn't minimalism for aesthetics. It's discipline for clarity."</p>
          <p>"Less, but better."</p>
          <p>"Decoration is dishonest."</p>
        </div>
      </div>

      <div>
        <h3 class="pattern-title mb-2">Paired Constructions (What It Is / Isn't)</h3>
        <div class="space-y-2 pattern-examples">
          <p>"Not blog posts about AI, but measured notes from building real systems."</p>
          <p>"Not features for features' sake."</p>
          <p>"Not interesting, not novel. Useful."</p>
        </div>
      </div>

      <div>
        <h3 class="pattern-title mb-2">Periods Over Em Dashes</h3>
        <div class="space-y-2 pattern-examples">
          <p>"Built in 6 hours. That's 65% faster than the manual estimate."</p>
          <p>"These aren't side demos. They're daily operating tools."</p>
          <p>"The spec changed on Tuesday. The deployment stayed paused until review."</p>
        </div>
      </div>

      <div>
        <h3 class="pattern-title mb-2">Tactile Deadpan (Brand and Editorial Only)</h3>
        <div class="space-y-2 pattern-examples">
          <p>"The build passed. That proves it compiles, not that we checked what it writes."</p>
          <p>"Most teams don't need another dashboard. They need one queue where someone owns the button."</p>
          <p>"If a rollout plan needs three adjectives to sound safe, it isn't ready."</p>
        </div>
      </div>

      <div>
        <h3 class="pattern-title mb-2">Interrogative (Questions That Interrogate)</h3>
        <div class="space-y-2 pattern-examples">
          <p>"Is my design good design?"</p>
          <p>"What can we cut without losing the point?"</p>
          <p>"What happens when this step fails?"</p>
        </div>
      </div>
    </div>
  </div>
</section>

<!-- Required Elements -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">Required Elements for Experiments</h2>

    <div class="space-y-4 checklist-items">
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span
          ><strong>ASCII Art Header:</strong> Terminal summary with the real metrics up front.</span
        >
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span
          ><strong>Hypothesis → Validation:</strong> State the claim under test before you measure
          the result.</span
        >
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span><strong>Success Criteria:</strong> Checkbox format with ✅/❌ actual outcomes.</span>
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span
          ><strong>Metrics Table:</strong> Time, cost, and measured delta. Mark unmeasured items as
          unmeasured.</span
        >
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span
          ><strong>Honest Assessment:</strong> Both "What This Proves" and "What This Doesn't
          Prove."</span
        >
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span
          ><strong>Where Intervention Was Needed:</strong> Log every broken run, manual fix, and
          dead end.</span
        >
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span
          ><strong>Reproducibility:</strong> Prerequisites, exact starting inputs, and expected
          snags.</span
        >
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span
          ><strong>Master Citation:</strong> Connect to canonical principles only when the
          connection is real.</span
        >
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span
          ><strong>Hypothesis Outcome:</strong> ✅ VALIDATED or ❌ INVALIDATED. A clean failure
          beats a fudged win.</span
        >
      </div>
    </div>
  </div>
</section>

<!-- Patterns to Transform -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">Patterns to Transform</h2>

    <p class="section-intro mb-8">
      Catch these habits early. Most of them aren't malicious; they're lazy defaults borrowed from
      tired slide decks.
    </p>

    <div class="space-y-8">
      <div>
        <h3 class="pattern-section-title mb-3">Marketing Jargon</h3>
        <p class="pattern-description mb-4">
          These words try to sound expensive while saying nothing at all. When one slips into a
          draft, ask what the system actually did.
        </p>
        <!-- prose-ignore-start: prohibited terms shown for instruction -->
        <div class="grid grid-cols-2 gap-3 forbidden-grid">
          <div class="line-through">Cutting-edge</div>
          <div class="line-through">Seamless</div>
          <div class="line-through">AI-powered</div>
          <div class="line-through">Revolutionary</div>
          <div class="line-through">Game-changing</div>
          <div class="line-through">Leverage</div>
          <div class="line-through">Synergy</div>
          <div class="line-through">Solutions</div>
          <div class="line-through">Best-in-class</div>
          <div class="line-through">Fully autonomous</div>
        </div>
        <!-- prose-ignore-end -->
      </div>

      <div>
        <h3 class="pattern-section-title mb-3">Vague Claims</h3>
        <p class="pattern-description mb-4">
          Unfalsifiable claims feel polite in a draft and turn useless in production. Replace soft
          hand-waving with verifiable scope.
        </p>
        <div class="transformation-table my-6">
          <table>
            <thead>
              <tr>
                <th>You might write</th>
                <th>What serves readers better</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="line-through">"Works smoothly across your entire stack"</td>
                <td>"Reads from Linear and drafts updates in Slack; Jira stays out of scope"</td>
              </tr>
              <tr>
                <td class="line-through">"Handles edge cases gracefully"</td>
                <td>"Returns a 422 error and leaves the record unchanged when required fields are missing"</td>
              </tr>
              <tr>
                <td class="line-through">"The system learns and heals itself in production"</td>
                <td>"Tested on local fixtures; production writes stay blocked until a human approves the change"</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 class="pattern-section-title mb-3">Peppy Filler and Blanket Promises</h3>
        <p class="pattern-description mb-4">
          We're dry, not bubbly, and we don't hand out absolute guarantees before checking the logs.
        </p>
        <div class="space-y-2 decoration-rules">
          <p>Skip exclamation-mark cheerleading, mascot banter, and forced jokes.</p>
          <p>Drop "simply" and "just" when a step takes real work.</p>
          <p>
            Avoid blanket promises like "secure", "accessible", "production-ready", or
            "self-healing". Name what was actually verified.
          </p>
          <p>Never aim sarcasm at the reader, the client, or a beginner.</p>
        </div>
      </div>

      <div>
        <h3 class="pattern-section-title mb-3">Decoration</h3>
        <p class="pattern-description mb-4">
          Every mark on the page needs a real job. When an element sits there only for "visual
          interest", readers spot the filler.
        </p>
        <div class="space-y-2 decoration-rules">
          <p>No emoji outside explicit terminal status markers (✅/❌).</p>
          <p>No stock photos pasted in to fill whitespace.</p>
          <p>No recycled metaphors copied from another page's hero.</p>
          <p>Every paragraph, table, and diagram must help the reader understand, decide, or act.</p>
        </div>
      </div>
    </div>
  </div>
</section>

<!-- Voice Checklist -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">Voice Checklist</h2>

    <p class="checklist-intro mb-6">Run this list before you publish. Keep every answer honest:</p>

    <div class="checklist-box p-8">
      <div class="space-y-4">
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Did you match the register to the job (brand voice vs. STE clarity)?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span
            >Do procedures, pricing, ownership, legal copy, and claim limits omit contractions and
            figurative language?</span
          >
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span
            >Does the reader know what matters, what happens next, and what proof backs the
            claim?</span
          >
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Does any wit sharpen the point without delaying a CTA, price, or boundary?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span
            >Is any sarcasm aimed strictly upward at hype or inward at our own over-engineering,
            never at the reader?</span
          >
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Are claims backed by measured numbers, or plainly marked as unmeasured?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Are failures, manual interventions, and scope limits documented honestly?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Are prerequisites, expected results, and recovery paths clear?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span
            >Would a new teammate follow every term without opening an internal glossary?</span
          >
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Are marketing clichés, blanket promises, and unverified vendor badges gone?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Are sentences crisp, active, and free of recycled metaphors from other pages?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Does every sentence help the reader understand, decide, or act?</span>
        </div>
      </div>
    </div>
  </div>
</section>

      {:else if scene.id === 'vocabulary'}

<!-- One Family, Four Rooms -->
<section class="py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">One Family, Four Rooms</h2>

    <div class="space-y-6 recognition-description leading-relaxed">
      <p class="recognition-intro">
        Same house, four different rooms. Tune the emphasis to the room while keeping the four
        traits, four pillars, and job split intact.
      </p>

      <div class="recognition-box p-6 my-8">
        <div class="space-y-4">
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">1.</span>
            <div>
              <p class="box-title">.agency (services and builds)</p>
              <p class="box-description">
                Warm, quietly surreal, dryly competent engineering partners. Plain business
                conversation, never a strategy memo. Lead with real work, human sign-off, and exact
                commercial terms.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">2.</span>
            <div>
              <p class="box-title">.ltd (operating library and philosophy)</p>
              <p class="box-description">
                Compressed, aphoristic, dryly honest, allergic to jargon and theater. Name ideas
                plainly and test whether they earn their keep.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">3.</span>
            <div>
              <p class="box-title">.io (research and field notes)</p>
              <p class="box-description">
                Empirical, sharp, and lightly self-aware about testing our own claims before
                bragging about them. Put methods and limits right beside the findings.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">4.</span>
            <div>
              <p class="box-title">.space (public workshop)</p>
              <p class="box-description">
                Warm, tinkering, open-source bench: open the drawer, test the wires, keep what
                works. Show the step, the expected result, and how to recover when it misbehaves.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</section>

<!-- Terminology -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">Preferred Terminology</h2>

    <p class="section-intro mb-8">
      Use one name per concept, and define unfamiliar terms before the reader trips on them. A
      glossary never excuses hype.
    </p>

    <div class="space-y-8">
      <!-- prose-ignore-start: exact preferred and discouraged terminology -->
      <div>
        <h3 class="terminology-title mb-3">AI and Systems</h3>
        <div class="space-y-2 terminology-list">
          <p>
            <strong>Use:</strong> Name the real tool or model ("OpenAI Codex", "Claude Code", or the
            exact MCP server), not generic "AI" or "AI-powered".
          </p>
          <p>
            <strong>Use:</strong> Concrete workflow behavior (what connects, what runs, who
            approves, what proves it) instead of "seamless AI automation".
          </p>
          <p>
            <strong>Use:</strong> "Controlled delegation" or "human approval gate" instead of
            "autonomous magic".
          </p>
          <p>
            <strong>Check first:</strong> Verify the real system before defining "agent",
            "workflow", or "approval".
          </p>
        </div>
      </div>
      <!-- prose-ignore-end -->

      <div>
        <h3 class="terminology-title mb-3">Research</h3>
        <div class="space-y-2 terminology-list">
          <p><strong>Use:</strong> "Experiments" or "field reports" (not generic "content").</p>
          <p><strong>Use:</strong> "Papers" or "field notes" (not "thought leadership").</p>
          <p><strong>Use:</strong> "Measured results" with stated limits (not unverified "proven outcomes").</p>
          <p><strong>Use:</strong> "Reproducible steps" (not vague "best practices").</p>
        </div>
      </div>

      <!-- prose-ignore-start: Teaching examples contrast discouraged vague terms with verifiable descriptions. -->
      <div>
        <h3 class="terminology-title mb-3">Verification and Quality</h3>
        <div class="space-y-2 terminology-list">
          <p>
            <strong>Use:</strong> The actual verified state ("tested on local fixtures", "deployed
            with passing checks") instead of blanket "production-ready".
          </p>
          <p>
            <strong>Use:</strong> "Daily operating software" or "named workflow" (not "enterprise
            solution").
          </p>
          <p><strong>Use:</strong> "Human-guided repair" (never call manual fixes "self-healing").</p>
          <p><strong>Use:</strong> "Canonical standard" or "working rule" (not "brand bible").</p>
        </div>
      </div>
      <!-- prose-ignore-end -->

      <div>
        <h3 class="terminology-title mb-3">Philosophy</h3>
        <div class="space-y-2 terminology-list">
          <p><strong>Use:</strong> "Less, but better" (plain English first).</p>
          <p><strong>Use:</strong> "Weniger, aber besser" (only when citing Dieter Rams directly).</p>
          <p>
            <strong>Use:</strong> "Four rooms" or "four properties" in public prose (save "Modes of
            Being" for essays where it's defined).
          </p>
          <p>
            <strong>Use:</strong> "The Canon" (our working library of standards, not a relic behind
            velvet rope).
          </p>
          <p><strong>Use:</strong> "Masters" (not vague "inspiration").</p>
        </div>
      </div>
    </div>
  </div>
</section>

<!-- When Specificity Is Constrained -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">When Specificity Is Constrained</h2>

    <div class="space-y-6 constrained-description leading-relaxed">
      <p>
        Client confidentiality does not excuse vagueness. It redirects specificity toward facts you
        can state accurately.
      </p>

      <p>
        When outcomes remain under NDA, specify the inputs and boundaries you can share. State
        plainly what remains confidential.
      </p>

      <div class="my-8 p-6 terminology-box">
        <p class="box-title mb-4">Instead of vague claims:</p>
        <div class="space-y-3">
          <div class="flex items-start gap-4">
            <span class="line-through opacity-50">"Significant improvement"</span>
            <span class="opacity-60">→</span>
            <span>"Improvement measured, exact figure under NDA"</span>
          </div>
          <div class="flex items-start gap-4">
            <span class="line-through opacity-50">"Fast load times"</span>
            <span class="opacity-60">→</span>
            <span>"Sub-second TTFB" or the exact measured timing</span>
          </div>
          <div class="flex items-start gap-4">
            <span class="line-through opacity-50">"Many users"</span>
            <span class="opacity-60">→</span>
            <span>"Multi-user OAuth system (user count confidential)"</span>
          </div>
        </div>
      </div>

      <p><strong>Required:</strong> Include at least one measurable, verifiable fact in every report.</p>

      <p>When outcomes stay confidential, report verifiable inputs:</p>

      <ul class="space-y-2 pl-6 input-metrics">
        <li>• Development hours</li>
        <li>• Lines or files changed</li>
        <li>• Connected APIs or tools</li>
        <li>• Deployment environment and test scope</li>
      </ul>

      <p class="pt-4 warning-text">
        <strong>Never acceptable:</strong> Vague claims without verifiable evidence, or invented
        numbers.
      </p>
    </div>
  </div>
</section>

      {:else}

<!-- Educational Voice -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">Educational Voice</h2>

    <div class="space-y-6 educational-description leading-relaxed">
      <p>
        Teaching runs on the same principles, plus progressive disclosure. Don't unload the whole
        specification in paragraph one.
      </p>

      <div>
        <h3 class="mb-4">Progressive Disclosure</h3>
        <p class="mb-4">
          Reveal complexity one layer at a time. Add the next layer only when the reader needs it.
        </p>

        <div class="my-6 p-6 terminology-box">
          <div class="space-y-4">
            <div>
              <p class="pattern-name mb-1">Situation → Task → Notice</p>
              <p class="pattern-example">
                "You're wiring X. Your task is Y. Notice Z before moving on."
              </p>
            </div>
            <div>
              <p class="pattern-name mb-1">Discovery → Why It Matters</p>
              <p class="pattern-example">
                "result.error is a structured object. That lets the caller handle failures without
                guessing."
              </p>
            </div>
            <div>
              <p class="pattern-name mb-1">Pattern → Canon Connection</p>
              <p class="pattern-example">
                "AbortController with cleanup. Connects to Rams' rule: long-lasting."
              </p>
            </div>
          </div>
        </div>
      </div>

      <div>
        <h3 class="mb-4">Scaffolding Markers</h3>
        <p class="mb-4">Use plain signposts so the learner always knows why a detail is there:</p>

        <ul class="space-y-3 pl-6 scaffolding-list">
          <li><strong>Notice:</strong> Point at one concrete behavior before explaining it.</li>
          <li><strong>Discovery:</strong> Name what just became visible.</li>
          <li><strong>Why it matters:</strong> Connect the detail to the real failure it prevents.</li>
          <li><strong>Reference:</strong> Link the canonical source when deeper context helps.</li>
        </ul>
      </div>

      <div class="pt-6">
        <h3 class="mb-4">What We Avoid in Teaching</h3>
        <div class="space-y-2 avoid-list">
          <p>
            <span class="line-through opacity-50">"Simply do X"</span>: Nothing is simple the first
            time you do it.
          </p>
          <p>
            <span class="line-through opacity-50">"Obviously"</span>: If it were obvious, you
            wouldn't be writing the paragraph.
          </p>
          <p>
            <span class="line-through opacity-50">"Clearly"</span>: Clarity is earned by the
            explanation, not declared by an adverb.
          </p>
          <p>
            <span class="line-through opacity-50">Step-by-step without context</span>: Recipes
            without reasons break the minute an input shifts.
          </p>
        </div>
      </div>
    </div>
  </div>
</section>

<!-- The Hermeneutic Test -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">The Hermeneutic Test</h2>

    <div class="space-y-6 test-description leading-relaxed">
      <p>
        Every page has to pass both the Canon test and the hermeneutic circle. After reading,
        someone should know what matters, what happens next, and what evidence backs it up.
      </p>

      <div class="test-box p-6 space-y-4">
        <div>
          <p class="test-question mb-2">Does this part reveal the whole?</p>
          <p class="test-answer">
            Does this page embody "less, but better"? Does any wit pull its own weight instead of
            stalling the reader?
          </p>
        </div>

        <div>
          <p class="test-question mb-2">Does the whole explain this part?</p>
          <p class="test-answer">
            Can you trace the claim to a clear principle, an honest limit, and the right property
            room?
          </p>
        </div>

        <div>
          <p class="test-question mb-2">Does this strengthen the circle?</p>
          <p class="test-answer">
            Does real-world evidence feed back to sharpen the standard, or is this another brochure?
          </p>
        </div>
      </div>

      <p class="pt-4">
        If any answer is "no," cut, revise, or toss the draft.
        <strong>A passing linter never proves the prose is good.</strong>
      </p>
    </div>
  </div>
</section>

<!-- The Lineage -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">The Lineage</h2>

    <div class="space-y-6 masters-description leading-relaxed">
      <p>
        Plain writing is an inherited discipline, not a house invention. Our operating habits stand on
        three lineages: philosophy, writing, and systems.
      </p>

      <!-- Lineage Table -->
      <div class="overflow-x-auto my-8">
        <table class="lineage-table w-full">
          <thead>
            <tr>
              <th class="text-left py-2 px-3">Layer</th>
              <th class="text-left py-2 px-3">Philosophy</th>
              <th class="text-left py-2 px-3">Writing</th>
              <th class="text-left py-2 px-3">Systems</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="py-2 px-3 font-medium">Foundational</td>
              <td class="py-2 px-3">Heidegger</td>
              <td class="py-2 px-3">Orwell</td>
              <td class="py-2 px-3">Wiener</td>
            </tr>
            <tr>
              <td class="py-2 px-3 font-medium">Methodological</td>
              <td class="py-2 px-3">Gadamer</td>
              <td class="py-2 px-3">Zinsser</td>
              <td class="py-2 px-3">Meadows</td>
            </tr>
            <tr>
              <td class="py-2 px-3 font-medium">Applied</td>
              <td class="py-2 px-3">Rams</td>
              <td class="py-2 px-3">Fenton/Lee</td>
              <td class="py-2 px-3">Senge</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p>
        Foundational work exposes hidden structure. Methodological work turns it into teachable
        craft. Applied work proves it holds up under a real deadline.
      </p>
    </div>
  </div>
</section>

<!-- How the Masters Wrote -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">How the Masters Wrote</h2>

    <div class="space-y-6 masters-description leading-relaxed">
      <p>
        Our voice matches our method: trim the theater until the work shows through. Here's the
        company we keep:
      </p>

      <div class="space-y-6 mt-6">
        <!-- Foundational: Orwell -->
        <div class="master-quote pl-4">
          <p class="master-layer mb-1">Foundational</p>
          <p class="master-name mb-1">George Orwell</p>
          <p class="master-approach mb-2">
            Clarity as ethics. Foggy prose as political cover. Six pages that still embarrass
            modern press releases.
          </p>
          <p class="quote-text">
            "Political language is designed to make lies sound truthful and murder respectable."
          </p>
          <p class="quote-text">"If it is possible to cut a word out, always cut it out."</p>
        </div>

        <!-- Methodological: Zinsser -->
        <div class="master-quote pl-4">
          <p class="master-layer mb-1">Methodological</p>
          <p class="master-name mb-1">William Zinsser</p>
          <p class="master-approach mb-2">
            Practical craft. Turns clarity from a vague taste into an editable habit.
          </p>
          <p class="quote-text">"Clutter is the disease of American writing."</p>
          <p class="quote-text">"Writing is thinking on paper."</p>
        </div>

        <!-- Applied: Fenton/Lee -->
        <div class="master-quote pl-4">
          <p class="master-layer mb-1">Applied</p>
          <p class="master-name mb-1">Nicole Fenton & Kate Kiefer Lee</p>
          <p class="master-approach mb-2">
            Before-and-after examples. Reader-first clarity. Warmth without syrup.
          </p>
          <p class="quote-text">"Write for your reader, not yourself."</p>
          <p class="quote-text">"Show what to do, not just what to avoid."</p>
        </div>

        <div class="master-divider my-8"></div>

        <!-- Systems: Meadows -->
        <div class="master-quote pl-4">
          <p class="master-layer mb-1">Systems</p>
          <p class="master-name mb-1">Donella Meadows</p>
          <p class="master-approach mb-2">
            Stocks, flows, and the small hinge points where a steady push moves a stubborn system.
          </p>
          <p class="quote-text">
            "We can't control systems or figure them out. But we can dance with them."
          </p>
        </div>

        <div class="master-divider my-8"></div>

        <!-- Design Masters -->
        <div class="master-quote pl-4">
          <p class="master-layer mb-1">Design</p>
          <p class="master-name mb-1">Dieter Rams</p>
          <p class="master-approach mb-2">Declarative rules. Zero fluff. Compressed judgment.</p>
          <p class="quote-text">"Good design is as little design as possible."</p>
        </div>

        <div class="master-quote pl-4">
          <p class="master-name mb-1">Ludwig Mies van der Rohe</p>
          <p class="master-approach mb-2">Aphoristic. Structural. Down to the bones.</p>
          <p class="quote-text">"Less is more."</p>
          <p class="quote-text">"God is in the details."</p>
        </div>

        <div class="master-quote pl-4">
          <p class="master-name mb-1">Edward Tufte</p>
          <p class="master-approach mb-2">
            Measured claims paired with visual proof. High signal per square inch.
          </p>
          <p class="quote-text">"Above all else show the data."</p>
        </div>

        <div class="master-quote pl-4">
          <p class="master-name mb-1">Charles and Ray Eames</p>
          <p class="master-approach mb-2">Generous craft. Every detail works for the person using it.</p>
          <p class="quote-text">"The best for the most for the least."</p>
        </div>
      </div>

      <p class="pt-6">
        We don't dress up in their prose. We <strong>practice the same subtraction</strong> that
        produced it. Writing shaped by "weniger, aber besser" sounds dry and direct because excess
        has nowhere left to hide.
      </p>
    </div>
  </div>
</section>

<!-- Final Note -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <div class="final-note p-8">
      <p class="note-title mb-4">
        <strong>This isn't a laminated poster.</strong>
      </p>
      <p class="note-description leading-relaxed">
        Static brand guides sit unopened in a shared drive while teams write however they want.
        This standard changes when live drafts prove a rule is wrong. In November 2026, we tried
        forcing zero-contraction STE onto marketing pages, saw they read like maintenance manuals,
        and split the registers a month later.
      </p>
      <p class="note-description leading-relaxed mt-4">
        Keep the rules honest. Test them on real readers. Retire whatever stops helping.
      </p>
    </div>
  </div>
</section>

      {/if}
    </div>
  {/snippet}
</PerformanceNarrativeStage>

<style>
  .voice-scene-artifact {
    min-width: 0;
    overflow: hidden;
  }

  .eyebrow {
    font-size: var(--text-performance-body-sm);
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--color-performance-fg-tertiary);
  }

  .header-description {
    font-size: var(--text-performance-body-lg);
    color: var(--color-performance-fg-secondary);
  }

  .principle-description {
    color: var(--color-performance-fg-secondary);
  }

  .example-block {
    border-left: 2px solid var(--color-performance-border-emphasis);
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
  }

  .pattern-title {
    font-size: var(--text-performance-body-lg);
    font-family: var(--font-performance-mono);
  }

  .pattern-examples {
    font-size: var(--text-performance-body);
    color: var(--color-performance-fg-secondary);
  }

  .checklist-items {
    font-size: var(--text-performance-body);
    color: var(--color-performance-fg-secondary);
  }

  .checkmark {
    color: var(--color-performance-fg-muted);
  }

  .forbidden-grid {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-muted);
  }

  .decoration-rules {
    font-size: var(--text-performance-body);
    color: var(--color-performance-fg-secondary);
  }

  .checklist-intro {
    color: var(--color-performance-fg-secondary);
  }

  .checklist-box {
    font-family: var(--font-performance-mono);
    font-size: var(--text-performance-body-sm);
  }

  .checkbox {
    color: var(--color-performance-fg-muted);
  }

  .terminology-title {
    font-size: var(--text-performance-body-lg);
  }

  .terminology-list {
    font-size: var(--text-performance-body);
    color: var(--color-performance-fg-secondary);
  }

  .test-description {
    font-size: var(--text-performance-body);
    color: var(--color-performance-fg-secondary);
  }

  .test-question {
    font-weight: 600;
  }

  .test-answer {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
  }

  .masters-description {
    font-size: var(--text-performance-body);
    color: var(--color-performance-fg-secondary);
  }

  .master-quote {
    border-left: 2px solid var(--color-performance-border-emphasis);
  }

  .lineage-table {
    font-size: var(--text-performance-body-sm);
    border-collapse: collapse;
  }

  .lineage-table th {
    color: var(--color-performance-fg-tertiary);
  }

  .lineage-table td {
    color: var(--color-performance-fg-secondary);
  }

  .master-layer {
    font-size: var(--text-performance-caption);
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--color-performance-fg-muted);
  }

  .master-name {
    font-weight: 600;
  }

  .master-approach {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
  }

  .quote-text {
    font-size: var(--text-performance-body-sm);
    font-style: italic;
  }

  .note-title {
    font-size: var(--text-performance-body-lg);
    color: var(--color-performance-fg-secondary);
  }

  .note-description {
    color: var(--color-performance-fg-secondary);
  }

  /* When Specificity Is Constrained */
  .constrained-description {
    font-size: var(--text-performance-body);
    color: var(--color-performance-fg-secondary);
  }

  .terminology-box {
    background: var(--color-performance-bg-surface);
    border-radius: var(--radius-performance-scale-lg);
  }

  .box-title {
    font-weight: 600;
    color: var(--color-performance-fg-secondary);
  }

  .input-metrics {
    color: var(--color-performance-fg-tertiary);
  }

  .warning-text {
    color: var(--color-performance-fg-secondary);
  }

  /* Educational Voice */
  .educational-description {
    font-size: var(--text-performance-body);
    color: var(--color-performance-fg-secondary);
  }

  .pattern-name {
    font-weight: 600;
    font-family: var(--font-performance-mono);
    color: var(--color-performance-fg-primary);
  }

  .pattern-example {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
    font-style: italic;
  }

  .scaffolding-list {
    color: var(--color-performance-fg-secondary);
  }

  .avoid-list {
    font-size: var(--text-performance-body);
    color: var(--color-performance-fg-secondary);
  }

  /* Recognition Section Styles */
  .recognition-description {
    color: var(--color-performance-fg-secondary);
  }

  .recognition-intro {
    font-size: var(--text-performance-body-lg);
    font-style: italic;
    color: var(--color-performance-fg-secondary);
  }

  .recognition-box {
    background: var(--color-performance-bg-surface);
    border-radius: var(--radius-performance-scale-lg);
  }

  .box-description {
    font-size: var(--text-performance-body);
    color: var(--color-performance-fg-secondary);
  }

  .principle-lead {
    font-size: var(--text-performance-body-lg);
    font-weight: 600;
    color: var(--color-performance-fg-primary);
  }

  .section-intro {
    font-size: var(--text-performance-body-lg);
    color: var(--color-performance-fg-secondary);
  }

  .pattern-section-title {
    font-size: var(--text-performance-body-lg);
  }

  .pattern-description {
    color: var(--color-performance-fg-secondary);
  }

  .principle-test {
    font-size: var(--text-performance-body-sm);
    color: var(--color-performance-fg-tertiary);
    font-style: italic;
  }

  /* Transformation Table Styles */
  .transformation-table {
    overflow-x: auto;
  }

  .transformation-table table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-performance-body-sm);
  }

  .transformation-table th {
    text-align: left;
    padding: var(--space-performance-sm);
    color: var(--color-performance-fg-tertiary);
    font-weight: 600;
  }

  .transformation-table td {
    padding: var(--space-performance-sm);
    color: var(--color-performance-fg-secondary);
  }

  .transformation-table td.line-through {
    color: var(--color-performance-fg-muted);
    text-decoration: line-through;
  }
</style>
