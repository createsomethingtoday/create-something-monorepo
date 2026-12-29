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
      summary: 'Plain claim first',
      title: 'Write for the next decision.',
      detail: 'Start with language a reader can understand, verify, and act on before introducing framework or platform terminology.',
      tone: 'allow',
      evidence: ['Cut the excess', 'Name the workflow', 'Make proof visible']
    },
    {
      id: 'principles',
      label: 'Principles',
      summary: 'Recognize good writing',
      title: 'Make clarity a repeatable discipline.',
      detail: 'The recognition loop and five principles turn subjective editing into a standard another writer can apply.',
      tone: 'review',
      evidence: ['Clarity', 'Specificity', 'Honesty', 'Usefulness', 'Grounding']
    },
    {
      id: 'patterns',
      label: 'Patterns',
      summary: 'Write + transform',
      title: 'Use structures that reveal the work.',
      detail: 'Sentence forms, experiment requirements, transformations, and the checklist make the standard usable in production copy.',
      tone: 'neutral',
      receipts: ['Sentence patterns', 'Experiment contract', 'Voice checklist']
    },
    {
      id: 'vocabulary',
      label: 'Vocabulary',
      summary: 'Preferred + constrained',
      title: 'Choose precise words without overstating.',
      detail: 'Preferred terminology and constrained-specificity rules keep claims useful when confidentiality or authority limits detail.',
      tone: 'neutral',
      receipts: ['Preferred terms', 'Safe specificity', 'Authority boundary']
    },
    {
      id: 'teaching',
      label: 'Teaching',
      summary: 'Scaffold + lineage',
      title: 'Teach the reader how the standard was formed.',
      detail: 'Educational voice, the hermeneutic test, and the writing lineage reconnect today’s practice to the masters without imitating their style.',
      tone: 'neutral',
      receipts: ['Progressive disclosure', 'Hermeneutic test', 'Master lineage']
    }
  ];
</script>

<SEO
  title="Voice Standards"
  description="Plain language rules for CREATE SOMETHING claims, proof, decisions, and next actions across the ecosystem."
  propertyName="ltd"
  breadcrumbs={[
    { name: 'Home', url: 'https://createsomething.ltd' },
    { name: 'Voice', url: 'https://createsomething.ltd/voice' }
  ]}
/>

<!-- Header -->
<TaskOpening scene="review-nook" caption="Keep the instruction clear enough for the next person to act.">
<div class="header-section pt-24 pb-16 px-6">
  <div class="max-w-4xl mx-auto text-center">
    <p class="eyebrow mb-4">Writing Standards</p>
    <h1 class="mb-6">Write so people can act.</h1>
    <p class="header-description leading-relaxed">
      Say what the reader can inspect, decide, approve, or stop. Cut the language that hides the
      work.
    </p>

  </div>
</div>
</TaskOpening>

<PerformanceNarrativeStage
  id="voice-operating-story"
  eyebrow="Writing standards"
  title="Say it. Prove it. Teach it."
  description="Seventeen chapters now resolve through five indexed writing decisions, preserving the complete standard without asking every topic to compete at once."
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
        Before publishing anything, check your writing against these three tests:
      </p>

      <div class="recognition-box p-6 my-8">
        <div class="space-y-4">
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">1.</span>
            <div>
              <p class="box-title">Can you cut a word?</p>
              <p class="box-description">If yes, cut it. Every word must earn its place.</p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">2.</span>
            <div>
              <p class="box-title">Would your grandmother understand?</p>
              <p class="box-description">
                If not, simplify. Jargon obscures; plain language reveals.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">3.</span>
            <div>
              <p class="box-title">Can someone act on this?</p>
              <p class="box-description">If not, add specifics. Vague advice helps no one.</p>
            </div>
          </div>
        </div>
      </div>

      <p>
        These aren't style preferences. George Orwell argued that <strong>clarity is ethical</strong
        >—obscure writing enables obscure thinking. When you catch yourself reaching for jargon,
        pause. Ask what you actually mean. Say that instead.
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
        Commercial pages must help buyers decide. Lead with the work they can recognize, then name
        the framework after the outcome is clear.
      </p>
      <p class="recognition-intro">
        The Performance Lab UI direction supports the same voice rule: use fewer claims, clearer
        states, visible proof, readiness cues, and direct next actions. Do not copy third-party
        brands; use the discipline of making the work obvious.
      </p>

      <div class="recognition-box p-6 my-8">
        <p class="box-title mb-4">Buyer-Facing Rules</p>
        <div class="space-y-4">
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">1.</span>
            <div>
              <p class="box-title">Lead with work.</p>
              <p class="box-description">
                Name the workflow, user, decision, and result before naming the system.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">2.</span>
            <div>
              <p class="box-title">Use plain words before framework words.</p>
              <p class="box-description">
                Say run, wait, stop, approve, hand off, and receipt before Policy OS, MCP, or
                Judgment.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">3.</span>
            <div>
              <p class="box-title">Name the user decision.</p>
              <p class="box-description">
                The reader should know whether to book a call, map a workflow, review proof, or
                stop.
              </p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="checkmark mt-1">4.</span>
            <div>
              <p class="box-title">Make proof visible.</p>
              <p class="box-description">
                Claims need nearby artifacts: screenshots, run states, approval notes, commands,
                logs, delivery pages, or rollback notes.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div class="transformation-table my-8">
        <table>
          <thead>
            <tr>
              <th>You might write</th>
              <th>What serves buyers better</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="line-through">"We build Policy OS infrastructure for agentic systems"</td>
              <td>"We put agents to work inside workflows you can govern"</td>
            </tr>
            <tr>
              <td class="line-through">"MCP-enabled trust layer for enterprise automation"</td>
              <td>"The agent can run, wait for approval, or stop with a reason"</td>
            </tr>
            <tr>
              <td class="line-through">"Transparent AI workflow architecture"</td>
              <td>"Every handoff leaves a receipt your team can inspect"</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p>
        Framework language still matters. It belongs after the reader understands the work. Plain
        claim first, concrete workflow second, visible proof third, safety boundary fourth, next
        action last.
      </p>
    </div>
  </div>
</section>

<!-- Platform Claims -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">Platform Claims</h2>

    <div class="space-y-6 recognition-description leading-relaxed">
      <p class="recognition-intro">
        Name the workflow first, then state the current platform choice without making the platform
        the offer.
      </p>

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

      <p>
        Follow the platform statement with what the organization keeps: data, MCP contracts,
        harnesses, skills, prompts, policy, evals, receipts, routing, fallback, and recovery. The
        lab provides an instrument; the surrounding system carries the durable claim.
      </p>
      <p>
        Use <a href="/canon/concepts/conviction-without-dependence">Conviction Without Dependence</a
        > for the full language hierarchy, ownership boundary, and anti-patterns.
      </p>
    </div>
  </div>
</section>

      {:else if scene.id === 'principles'}

<!-- Recognition -->
<section class="py-16 px-6 section-divider">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">How to Recognize Good Writing</h2>

    <div class="space-y-6 recognition-description leading-relaxed">
      <p class="recognition-intro">
        Good writing recedes. You don't notice the prose—you understand the idea.
      </p>

      <p>
        When writing works, it's transparent. When it breaks—when you catch yourself reaching for
        jargon—the writing becomes visible. That's your signal to transform it.
      </p>

      <div class="recognition-box p-6 my-8">
        <p class="box-title mb-4">The Pattern</p>
        <p class="box-description">
          <strong>Notice</strong> when writing feels off → <strong>Transform</strong> it →
          <strong>Return</strong> to clarity.
        </p>
        <p class="box-description mt-4">
          Nicole Fenton and Kate Kiefer Lee call this "writing for your reader, not yourself." Show
          what works better. Meet readers where they are.
        </p>
      </div>

      <div class="recognition-box p-6 my-8">
        <p class="box-title mb-4">What the Resistance Sounds Like</p>
        <p class="box-description mb-4">
          Steven Pressfield named the internal force that fights against clear expression. Here's
          how it shows up in writing:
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
                <td>"Use 'leverage'—it sounds professional"</td>
                <td>Hiding behind jargon</td>
              </tr>
              <tr>
                <td>"Keep it vague—you can't be wrong"</td>
                <td>Avoiding commitment</td>
              </tr>
              <tr>
                <td>"Add a clever metaphor"</td>
                <td>Decorating instead of clarifying</td>
              </tr>
              <tr>
                <td>"This philosophical reference shows depth"</td>
                <td>Impressing instead of helping</td>
              </tr>
              <tr>
                <td>"Success stories only—hide the failures"</td>
                <td>Polishing instead of being honest</td>
              </tr>
            </tbody>
          </table>
        </div>
        <!-- prose-ignore-end -->
        <p class="box-description mt-4">
          When you catch yourself reaching for jargon, pause. That's your signal. Ask what you
          actually mean.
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
        <p class="principle-lead mb-4">Write for your reader, not yourself.</p>
        <!-- prose-ignore-start: intentional explanation of a discouraged term -->
        <p class="principle-description leading-relaxed mb-3">
          You might reach for "leverage" because it sounds professional. You might add a clever
          metaphor hoping readers will be impressed.
        </p>
        <!-- prose-ignore-end -->
        <p class="principle-description leading-relaxed mb-3">
          Here's what works better: Code is read 10x more than written. Writing is read 100x more.
          Serve the reader.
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
                <td>"Used Claude Code for component generation"</td>
              </tr>
            </tbody>
          </table>
        </div>
        <!-- prose-ignore-end -->
        <p class="principle-test">
          <strong>The test:</strong> Would your grandmother understand this sentence? If not, rewrite.
        </p>
      </div>

      <div>
        <h3 class="mb-3">2. Specificity Over Generality</h3>
        <p class="principle-lead mb-4">Show what you mean.</p>
        <p class="principle-description leading-relaxed mb-3">
          Vague claims feel safe—"significant improvement" can never be disproven. But readers can't
          act on vague. "26 hours vs 120 estimated" tells them something real.
        </p>
        <p class="principle-description leading-relaxed mb-3">
          Every claim can be measurable. Every metric can be precise. Specificity builds trust.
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
        <p class="principle-lead mb-4">Document both successes and failures.</p>
        <p class="principle-description leading-relaxed mb-3">
          It's natural to want to look competent. Documenting failures feels vulnerable. But here's
          what readers actually need: they learn more from your failures than your successes.
        </p>
        <p class="principle-description leading-relaxed mb-3">
          Acknowledge limitations. Show where things went wrong. That honesty builds credibility.
        </p>
        <div class="example-block pl-4 space-y-2">
          <p><strong>Include:</strong> "What This Proves / What This Doesn't Prove" sections</p>
          <p><strong>Include:</strong> "Where User Intervention Was Needed" documentation</p>
          <p><strong>Include:</strong> Limitations acknowledged before conclusions</p>
        </div>
      </div>

      <div>
        <h3 class="mb-3">4. Useful Over Interesting</h3>
        <p class="principle-lead mb-4">Help readers implement, not just understand.</p>
        <p class="principle-description leading-relaxed mb-3">
          Interesting ideas are appealing. Novel concepts feel important. But readers came to solve
          a problem. Can they implement this? Are prerequisites clear?
        </p>
        <p class="principle-description leading-relaxed mb-3">
          Every piece of content should answer: What can someone do with this?
        </p>
        <div class="example-block pl-4 space-y-2">
          <p><strong>Include:</strong> Reproducibility sections with starting prompts</p>
          <p><strong>Include:</strong> Expected challenges documented</p>
          <p><strong>Include:</strong> Prerequisites explicit before instructions</p>
        </div>
      </div>

      <div>
        <h3 class="mb-3">5. Grounded Over Trendy</h3>
        <p class="principle-lead mb-4">Connect to timeless principles.</p>
        <p class="principle-description leading-relaxed mb-3">
          New frameworks arrive constantly. Yesterday's wisdom can feel obsolete. But trends come
          and go—principles endure.
        </p>
        <p class="principle-description leading-relaxed mb-3">
          Connect technical decisions to timeless principles. Cite masters. Show philosophical
          lineage. Dieter Rams' principles outlasted every design trend. Yours can too.
        </p>
        <div class="example-block pl-4 space-y-2">
          <p><strong>Example:</strong> "Given: Rams 'Good design is unobtrusive'"</p>
          <p><strong>Example:</strong> "Context: Tufte's principle of maximizing data-ink ratio"</p>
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
          <p>"Not blog posts about AI, but real data from building real systems"</p>
          <p>"Not features for features' sake"</p>
          <p>"Not interesting, not novel—useful"</p>
        </div>
      </div>

      <div>
        <h3 class="pattern-title mb-2">Em-Dash for Emphasis</h3>
        <div class="space-y-2 pattern-examples">
          <p>"Built in 6 hours — 65% faster than manual development"</p>
          <p>"These aren't experiments — they're business-critical infrastructure"</p>
          <p>"Research papers with tracked experiments — not just blog posts"</p>
        </div>
      </div>

      <div>
        <h3 class="pattern-title mb-2">Interrogative (Questions That Interrogate)</h3>
        <div class="space-y-2 pattern-examples">
          <p>"Is my design good design?"</p>
          <p>"Does this meet Rams' principles?"</p>
          <p>"What must remain?"</p>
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
          ><strong>ASCII Art Header</strong> — Terminal aesthetic with key metrics displayed</span
        >
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span
          ><strong>Hypothesis → Validation</strong> — State what you're testing, measure results</span
        >
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span><strong>Success Criteria</strong> — Checkbox format with ✅/❌ actual outcomes</span>
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span><strong>Metrics Table</strong> — Time, cost, savings, ROI calculated</span>
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span
          ><strong>Honest Assessment</strong> — "What This Proves" AND "What This Doesn't Prove"</span
        >
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span
          ><strong>Where Intervention Was Needed</strong> — Document errors, iterations, learnings</span
        >
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span
          ><strong>Reproducibility</strong> — Prerequisites, starting prompt, expected challenges</span
        >
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span><strong>Master Citation</strong> — Connect to canonical principles when relevant</span
        >
      </div>
      <div class="flex items-start gap-3">
        <span class="checkmark mt-1">✓</span>
        <span><strong>Hypothesis Outcome</strong> — ✅ VALIDATED or ❌ INVALIDATED (be honest)</span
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
      When you recognize these patterns in your writing, you can transform them.
    </p>

    <div class="space-y-8">
      <div>
        <h3 class="pattern-section-title mb-3">Marketing Jargon</h3>
        <p class="pattern-description mb-4">
          These words feel professional but communicate little. When you notice yourself reaching
          for them, ask: what do I actually mean?
        </p>
        <!-- prose-ignore-start: prohibited terms shown for instruction -->
        <div class="grid grid-cols-2 gap-3 forbidden-grid">
          <div class="line-through">Cutting-edge</div>
          <div class="line-through">Revolutionary</div>
          <div class="line-through">Game-changing</div>
          <div class="line-through">AI-powered</div>
          <div class="line-through">Leverage</div>
          <div class="line-through">Synergy</div>
          <div class="line-through">Solutions</div>
          <div class="line-through">Best-in-class</div>
        </div>
        <!-- prose-ignore-end -->
      </div>

      <div>
        <h3 class="pattern-section-title mb-3">Vague Claims</h3>
        <p class="pattern-description mb-4">
          Vague claims feel safe—they can't be disproven. But they also can't help readers. Here's
          how to transform them into something actionable.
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
                <td class="line-through">"Significantly improved performance"</td>
                <td>"Reduced load time from 3.2s to 0.8s (75%)"</td>
              </tr>
              <tr>
                <td class="line-through">"Many users benefited"</td>
                <td>"47 active users across 12 organizations"</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 class="pattern-section-title mb-3">Decoration</h3>
        <p class="pattern-description mb-4">
          Every element should earn its existence. When something exists for "visual interest"
          rather than function, readers feel the emptiness beneath.
        </p>
        <div class="space-y-2 decoration-rules">
          <p>No emoji (unless terminal aesthetic like ✅/❌ for status)</p>
          <p>No stock photos for visual interest</p>
          <p>No color accents for "brand personality"</p>
          <p>Every element must justify its existence</p>
        </div>
      </div>
    </div>
  </div>
</section>

<!-- Voice Checklist -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">Voice Checklist</h2>

    <p class="checklist-intro mb-6">Before publishing any content, verify:</p>

    <div class="checklist-box p-8">
      <div class="space-y-4">
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Are all claims backed by specific metrics?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Are time/cost comparisons included?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Is the methodology transparent?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Are failures documented?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Are limitations acknowledged?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Is this reproducible by others?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Does this solve a real problem?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Can readers implement this?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Are prerequisites clear?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Is a master/principle cited when relevant?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Does this connect to the canon?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>No marketing jargon?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Direct, declarative sentences?</span>
        </div>
        <div class="flex items-start gap-3">
          <span class="checkbox">[ ]</span>
          <span>Specific over vague?</span>
        </div>
      </div>
    </div>
  </div>
</section>

      {:else if scene.id === 'vocabulary'}

<!-- Terminology -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <h2 class="mb-8">Preferred Terminology</h2>

    <div class="space-y-8">
      <!-- prose-ignore-start: exact preferred and discouraged terminology -->
      <div>
        <h3 class="terminology-title mb-3">AI Development</h3>
        <div class="space-y-2 terminology-list">
          <p><strong>Use:</strong> "AI-native development" (not "AI-assisted" or "AI-powered")</p>
          <p><strong>Use:</strong> "Agentic systems" (not "AI agents" alone)</p>
          <p><strong>Use:</strong> "Claude Code" (specific tool, not generic "AI")</p>
          <p>
            <strong>Use:</strong> "Working with AI agents as development partners" (not "using AI")
          </p>
        </div>
      </div>
      <!-- prose-ignore-end -->

      <div>
        <h3 class="terminology-title mb-3">Research</h3>
        <div class="space-y-2 terminology-list">
          <p><strong>Use:</strong> "Experiments" (not "projects" or "case studies")</p>
          <p><strong>Use:</strong> "Papers" (not "blog posts" or "articles")</p>
          <p><strong>Use:</strong> "Tracked experiments" (emphasis on measurement)</p>
          <p><strong>Use:</strong> "Reproducible results" (not "findings")</p>
          <p><strong>Use:</strong> "Rigorous methodology" (not "best practices")</p>
        </div>
      </div>

      <div>
        <h3 class="terminology-title mb-3">Quality</h3>
        <div class="space-y-2 terminology-list">
          <p><strong>Use:</strong> "Production-ready" (not "functional" or "working")</p>
          <p>
            <strong>Use:</strong> "Business-critical infrastructure" (not "enterprise solution")
          </p>
          <p><strong>Use:</strong> "Systems thinking" (not "best practices")</p>
          <p><strong>Use:</strong> "Canonical standards" (not "style guide")</p>
        </div>
      </div>

      <div>
        <h3 class="terminology-title mb-3">Philosophy</h3>
        <div class="space-y-2 terminology-list">
          <p><strong>Use:</strong> "Less, but better" (always this phrase)</p>
          <p><strong>Use:</strong> "Weniger, aber besser" (German original for formal contexts)</p>
          <p><strong>Use:</strong> "Modes of Being" (not "properties" or "websites")</p>
          <p><strong>Use:</strong> "The Canon" (capitalized, sacred)</p>
          <p><strong>Use:</strong> "Masters" (not "influences" or "inspiration")</p>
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
        Client confidentiality does not excuse vagueness—it <strong>redirects</strong> it.
      </p>

      <p>
        When outcomes are under NDA, specify what you <em>can</em> share. Acknowledge what you cannot.
      </p>

      <div class="my-8 p-6 terminology-box">
        <p class="box-title mb-4">Instead of vague claims:</p>
        <div class="space-y-3">
          <div class="flex items-start gap-4">
            <span class="line-through opacity-50">"Significant improvement"</span>
            <span class="opacity-60">→</span>
            <span>"Improvement measured but under NDA"</span>
          </div>
          <div class="flex items-start gap-4">
            <span class="line-through opacity-50">"Fast load times"</span>
            <span class="opacity-60">→</span>
            <span>"Sub-second TTFB" or actual metric</span>
          </div>
          <div class="flex items-start gap-4">
            <span class="line-through opacity-50">"Many users"</span>
            <span class="opacity-60">→</span>
            <span>"Multi-user OAuth system (user count confidential)"</span>
          </div>
        </div>
      </div>

      <p><strong>Required:</strong> Always include at least one measurable metric.</p>

      <p>If outcomes are confidential, measure inputs:</p>

      <ul class="space-y-2 pl-6 input-metrics">
        <li>• Development hours</li>
        <li>• Lines of code changed</li>
        <li>• API integrations count</li>
        <li>• Deployment infrastructure details</li>
      </ul>

      <p class="pt-4 warning-text">
        <strong>Never acceptable:</strong> Vague claims without ANY specificity.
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
        Teaching follows the same five principles with additional patterns for progressive
        disclosure.
      </p>

      <div>
        <h3 class="mb-4">Progressive Disclosure</h3>
        <p class="mb-4">Reveal complexity in layers. Each layer must earn its existence.</p>

        <div class="my-6 p-6 terminology-box">
          <div class="space-y-4">
            <div>
              <p class="pattern-name mb-1">Situation → Task → Notice</p>
              <p class="pattern-example">"You're building X. Your task is Y. Notice Z."</p>
            </div>
            <div>
              <p class="pattern-name mb-1">Discovery → Why It Matters</p>
              <p class="pattern-example">
                "result.error is an object. Structured errors enable..."
              </p>
            </div>
            <div>
              <p class="pattern-name mb-1">Pattern → Canon Connection</p>
              <p class="pattern-example">
                "AbortController with cleanup. Principle 7: long-lasting."
              </p>
            </div>
          </div>
        </div>
      </div>

      <div>
        <h3 class="mb-4">Scaffolding Markers</h3>
        <p class="mb-4">Use explicit markers for meta-learning:</p>

        <ul class="space-y-3 pl-6 scaffolding-list">
          <li><strong>Notice:</strong> Direct attention to a specific observation</li>
          <li><strong>Discovery:</strong> Reveal what was learned</li>
          <li><strong>Why it matters:</strong> Connect to broader principle</li>
          <li><strong>Reference:</strong> Cite canonical source</li>
        </ul>
      </div>

      <div class="pt-6">
        <h3 class="mb-4">What We Avoid in Teaching</h3>
        <div class="space-y-2 avoid-list">
          <p>
            <span class="line-through opacity-50">"Simply do X"</span> — Nothing is simple to the learner
          </p>
          <p><span class="line-through opacity-50">"Obviously"</span> — If obvious, why say it?</p>
          <p>
            <span class="line-through opacity-50">"Clearly"</span> — Clarity is earned, not declared
          </p>
          <p>
            <span class="line-through opacity-50">Step-by-step without context</span> — Recipes without
            understanding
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
      <p>Every piece of content must pass the hermeneutic circle. This is our quality control:</p>

      <div class="test-box p-6 space-y-4">
        <div>
          <p class="test-question mb-2">Does this part reveal the whole?</p>
          <p class="test-answer">
            Does this experiment embody "less, but better"? Can someone read this and understand
            what CREATE SOMETHING stands for?
          </p>
        </div>

        <div>
          <p class="test-question mb-2">Does the whole explain this part?</p>
          <p class="test-answer">
            Can you trace this decision to a canonical principle? Does this connect to .ltd
            standards?
          </p>
        </div>

        <div>
          <p class="test-question mb-2">Does this strengthen the circle?</p>
          <p class="test-answer">
            Does it feed back to validate or evolve the canon? Does it make the ecosystem more
            coherent?
          </p>
        </div>
      </div>

      <p class="pt-4">
        If any answer is "no," revise or reject. <strong
          >The circle is our competitive advantage.</strong
        >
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
        CREATE SOMETHING's intellectual foundations span philosophy, writing, and systems. Each
        discipline has a three-layer genealogy:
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
        Foundational works reveal hidden structure. Methodological works make it teachable. Applied
        works demonstrate practice in specific domains.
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
        Our voice is isomorphic to our principles—the form matches the content. This is how the
        masters wrote:
      </p>

      <div class="space-y-6 mt-6">
        <!-- Foundational: Orwell -->
        <div class="master-quote pl-4">
          <p class="master-layer mb-1">Foundational</p>
          <p class="master-name mb-1">George Orwell</p>
          <p class="master-approach mb-2">
            Clarity as ethics. Obscurity as political evasion. Six pages that changed everything.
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
            Accessible methodology. Makes clarity teachable. The practitioner's bridge.
          </p>
          <p class="quote-text">"Clutter is the disease of American writing."</p>
          <p class="quote-text">"Writing is thinking on paper."</p>
        </div>

        <!-- Applied: Fenton/Lee -->
        <div class="master-quote pl-4">
          <p class="master-layer mb-1">Applied</p>
          <p class="master-name mb-1">Nicole Fenton & Kate Kiefer Lee</p>
          <p class="master-approach mb-2">
            Transformation examples. User-centered clarity. Practical warmth.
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
            Stocks, flows, leverage points. Makes systems visible to practitioners.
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
          <p class="master-approach mb-2">Declarative principles. No fluff. Compressed wisdom.</p>
          <p class="quote-text">"Good design is as little design as possible."</p>
        </div>

        <div class="master-quote pl-4">
          <p class="master-name mb-1">Ludwig Mies van der Rohe</p>
          <p class="master-approach mb-2">Aphoristic. Architectural. Essential.</p>
          <p class="quote-text">"Less is more."</p>
          <p class="quote-text">"God is in the details."</p>
        </div>

        <div class="master-quote pl-4">
          <p class="master-name mb-1">Edward Tufte</p>
          <p class="master-approach mb-2">
            Empirical descriptions paired with visual proof. High data density.
          </p>
          <p class="quote-text">"Above all else show the data."</p>
        </div>

        <div class="master-quote pl-4">
          <p class="master-name mb-1">Charles and Ray Eames</p>
          <p class="master-approach mb-2">Functional elegance. Every word serves the reader.</p>
          <p class="quote-text">"The best for the most for the least."</p>
        </div>
      </div>

      <p class="pt-6">
        We don't imitate their style. We <strong>enact the same discipline</strong> that produced their
        style. Writing that emerges from "weniger, aber besser" sounds like this because it must.
      </p>
    </div>
  </div>
</section>

<!-- Final Note -->
<section class="section-divider py-16 px-6">
  <div class="max-w-3xl mx-auto">
    <div class="final-note p-8">
      <p class="note-title mb-4">
        <strong>This is not a brand guideline.</strong>
      </p>
      <p class="note-description leading-relaxed">
        Brand guidelines are static rules. This is a living interpretive framework. The voice
        evolves through the hermeneutic circle—slowly, carefully, through validation in real-world
        practice.
      </p>
      <p class="note-description leading-relaxed mt-4">
        Protect the circle. Trust the circle. Let the circle refine itself.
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
