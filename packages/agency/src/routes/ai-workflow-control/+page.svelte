<script lang="ts">
  import HighIntentSearchLanding from '$lib/components/HighIntentSearchLanding.svelte';
  import {
    getHighIntentSearchLanding,
    type HighIntentSearchLanding as HighIntentSearchLandingData
  } from '$lib/data/highIntentSearch';

  const baseLanding = getHighIntentSearchLanding('workflow-control');
  const landing: HighIntentSearchLandingData = {
    ...baseLanding,
    headline: 'Let routine work run. Keep the judgment calls.',
    lede: 'Most "human-in-the-loop" setups mean an agent dumps a bare Slack link and hopes someone notices. We put operators and agents on one Playbook: what runs, what waits for sign-off, what stops, and what proves the result.',
    seoTitle: 'Human Approval for AI Workflows | CREATE SOMETHING .agency',
    seoDescription:
      'Set clear run, wait, and stop rules for AI workflows. Keep human sign-off on judgment calls inside a Playbook your team owns.',
    stage: {
      eyebrow: 'Run, wait, or stop',
      title: 'Clear paths for routine work. Firm stops for everything else.',
      description:
        'Human-in-the-loop only holds up when every pause names a real person, a decision, a deadline, and the evidence needed to resume.',
      scenes: [
        {
          id: 'run',
          label: 'Run',
          summary: 'Approved work advances',
          title: 'Let predictable work run without manual check-ins.',
          detail:
            'Predictable signals move through approved tools without forcing a person to re-check the same routine inputs all afternoon.',
          tone: 'allow',
          evidence: ['allowed action', 'named route', 'Decision boundary']
        },
        {
          id: 'wait',
          label: 'Wait',
          summary: 'Judgment reaches an owner',
          title: 'Pause with context, not a vague ping.',
          detail:
            'A wait state sends the decision owner the trigger, proposed action, deadline, and resume path so they can decide without digging through logs.',
          tone: 'review',
          receipts: ['owner', 'decision packet', 'resume path']
        },
        {
          id: 'stop',
          label: 'Stop',
          summary: 'Unsafe work stays blocked',
          title: 'Trip the breaker before bad data spreads.',
          detail:
            'Missing permissions, conflicting evidence, tool drift, or failed checks stop the run and route recovery to a named owner.',
          tone: 'block',
          evidence: ['Run, wait, and stop conditions', 'stop reason', 'recovery owner']
        },
        {
          id: 'own',
          label: 'Own',
          summary: 'The Playbook stays',
          title: 'Keep the operating rules when models change.',
          detail:
            'Your map, approval rules, permissions, runbook, receipts, and recovery path stay in a Client-owned Playbook. Swapping a model should not erase your process.',
          tone: 'neutral',
          receipts: ['Client-owned Playbook', 'rules', 'history', 'recovery path']
        }
      ]
    },
    handoff: {
      ...baseLanding.handoff,
      eyebrow: 'Approval-boundary draft',
      title: "Pick one call your agent shouldn't make solo.",
      description:
        'Start where routine automation turns into human judgment. Your private map defines what runs, who approves, what stops, and what proves the step.',
      steps: [
        {
          label: 'Signal',
          title: 'Name what starts the run.',
          detail: 'Identify the event that should run, pause for sign-off, or stop.'
        },
        {
          label: 'Decision',
          title: 'Name who decides and what they see.',
          detail: 'Attach the exact owner and context needed to approve or reject.'
        },
        {
          label: 'Proof',
          title: 'Keep the record with the work.',
          detail: 'Log the decision, tool action, result, and recovery path.'
        }
      ]
    }
  };
</script>

<!-- search-policy: noindex; HighIntentSearchLanding owns the rendered SEO metadata. -->
<HighIntentSearchLanding {landing} />
