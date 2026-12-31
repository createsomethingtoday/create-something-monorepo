<script lang="ts">
  import HighIntentSearchLanding from '$lib/components/HighIntentSearchLanding.svelte';
  import {
    getHighIntentSearchLanding,
    type HighIntentSearchLanding as HighIntentSearchLandingData
  } from '$lib/data/highIntentSearch';

  const baseLanding = getHighIntentSearchLanding('workflow-recovery');
  const landing: HighIntentSearchLandingData = {
    ...baseLanding,
    headline: 'Find out why your AI workflow keeps breaking.',
    lede: 'One more line in the system prompt rarely fixes a broken agent. We trace where the run diverged, inspect its permissions and missing records, and recommend whether to repair, replace, or shut it down.',
    seoTitle: 'AI Workflow Recovery | CREATE SOMETHING .agency',
    seoDescription:
      'Untangle a failing AI agent or workflow. We map where it broke, audit permissions and missing evidence, and recommend whether to repair, replace, or stop it.',
    stage: {
      eyebrow: 'Diagnose before touching production',
      title: 'Trace the fault before adding another retry loop.',
      description:
        'We check the data first, then the tools and automation path, then the judgment rules. Guessing in reverse order usually breaks two new things.',
      scenes: [
        {
          id: 'failure',
          label: 'Failure',
          summary: 'Trace the broken path',
          title: 'Build the Failure and decision map.',
          detail:
            'We reconstruct the starting state, trigger, tool calls, decisions, output, and the step where reality parted ways with expectations.',
          tone: 'review',
          evidence: ['Failure and decision map', 'starting state', 'first broken handoff']
        },
        {
          id: 'authority',
          label: 'Authority',
          summary: 'Inspect permissions',
          title: 'Check every tool and permission it can reach.',
          detail:
            'Audit which accounts, connectors, and write actions the workflow can trigger. Reset run, wait, and stop conditions before anything touches live systems again.',
          tone: 'block',
          receipts: ['permissions review', 'run / wait / stop', 'rollback owner']
        },
        {
          id: 'evidence',
          label: 'Evidence',
          summary: 'Name what is missing',
          title: 'Run a Missing evidence diagnosis.',
          detail:
            'Separate a real workflow failure from a missing log. A recovery plan names what you must verify before trying another run.',
          tone: 'neutral',
          evidence: ['Missing evidence diagnosis', 'required readback', 'recovery proof']
        },
        {
          id: 'decision',
          label: 'Decision',
          summary: 'Choose the safe move',
          title: 'Get a straight Repair, replace, or stop call.',
          detail:
            'Sometimes the honest fix is a patch, sometimes a smaller replacement, and sometimes pulling the plug. Recovery does not assume your current stack survives.',
          tone: 'allow',
          receipts: ['Repair, replace, or stop', 'owner', 'verification gate']
        }
      ]
    },
    handoff: {
      ...baseLanding.handoff,
      eyebrow: 'Private recovery draft',
      title: 'Bring the failed run, not a tidy slide deck.',
      description:
        'Tell us what the workflow does, what changed, and what logs you still have. The first deliverable is a private diagnostic map, never a live production edit.',
      steps: [
        {
          label: 'Input',
          title: 'Bring the broken run.',
          detail: 'Share the last working state, the failure, and the affected team.'
        },
        {
          label: 'Trace',
          title: 'Map where the chain snapped.',
          detail: 'Locate the break across data, tools, permissions, judgment, and logs.'
        },
        {
          label: 'Recommend',
          title: 'Decide what deserves saving.',
          detail: 'Review the repair, replace, or stop plan before editing production.'
        }
      ]
    }
  };
</script>

<!-- search-policy: noindex; HighIntentSearchLanding owns the rendered SEO metadata. -->
<HighIntentSearchLanding {landing} />
