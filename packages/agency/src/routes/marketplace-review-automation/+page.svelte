<script lang="ts">
  import HighIntentSearchLanding from '$lib/components/HighIntentSearchLanding.svelte';
  import {
    getHighIntentSearchLanding,
    type HighIntentSearchLanding as HighIntentSearchLandingData
  } from '$lib/data/highIntentSearch';

  const baseLanding = getHighIntentSearchLanding('marketplace-review');

  const landing: HighIntentSearchLandingData = {
    ...baseLanding,
    eyebrow: 'Marketplace review queues',
    headline: 'Let software assemble the review dossier. Keep the verdict human.',
    lede: 'Submissions arrive scattered across forms, staging links, and policy docs. We wire a read-only prep path that hands reviewers one complete packet and leaves the decision with your team.',
    seoTitle: 'Marketplace Review Automation | CREATE SOMETHING .agency',
    seoDescription:
      'Assemble marketplace review packets automatically without handing over approval authority. Inspectable evidence, zero automated external writes, and a human reviewer on the final call.',
    stage: {
      eyebrow: 'Preparation is not approval',
      title: 'Hand reviewers a tidy packet, not a scavenger hunt.',
      description:
        'Software gathers the source records and runs the policy checks. Your reviewer makes the official call, and external edits wait for separate approval.',
      scenes: [
        {
          ...baseLanding.stage.scenes[0],
          title: 'Build the review packet before anyone opens the ticket.',
          detail:
            'In a bounded shadow sample, 49 of 50 selected cases produced usable evidence packets. That proves packet completion, not decision accuracy or reviewer time saved.'
        },
        {
          ...baseLanding.stage.scenes[1],
          title: "Don't let an over-eager model rule on edge cases.",
          detail:
            'The best current specialist run still missed one of two historical exceptional cases. Automated final approval stays blocked while evidence prep stays useful.'
        },
        {
          ...baseLanding.stage.scenes[2],
          title: 'Keep external writes locked behind separate approval.',
          detail:
            'This example is strictly read-only. It cannot change submission status, message sellers, publish approvals, or alter external marketplace records.'
        }
      ]
    },
    handoff: {
      ...baseLanding.handoff,
      eyebrow: 'Private workflow draft',
      title: 'Map the review queue piling up every afternoon.',
      description:
        'Name one submission path, its evidence sources, the reviewer in charge, and where automation stops. Nothing gets submitted to any external marketplace.',
      steps: [
        {
          label: 'Scope',
          title: 'Pick one review queue.',
          detail:
            'Name the submission type and where reviewers currently waste time hunting down context.'
        },
        {
          label: 'Boundary',
          title: 'Split prep from judgment.',
          detail:
            'Keep routine evidence checks on one side and official approval authority on the other.'
        },
        {
          label: 'Next move',
          title: 'Inspect the workflow plan.',
          detail:
            'Review the owner, permissions, stop conditions, and required evidence before deciding whether to build.'
        }
      ]
    }
  };
</script>

<!-- search-policy: noindex; HighIntentSearchLanding owns the rendered SEO metadata. -->
<HighIntentSearchLanding {landing} />
