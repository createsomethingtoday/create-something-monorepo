<script lang="ts">
  import AgencyHeroFrame from '$lib/components/AgencyHeroFrame.svelte';
  import {
    Button,
    PerformanceCardGrid,
    PerformanceConversionHandoff,
    PerformancePageSection,
    SEO,
    type PerformanceCardItem
  } from '@create-something/canon';

  const deliverySteps: PerformanceCardItem[] = [
    {
      eyebrow: '01 Map',
      icon: 'document',
      title: 'Map the client workflow',
      detail:
        'Write down the task, the named owner, the tools involved, and the required sign-offs before anyone pitches a build.',
      points: ['One workflow', 'Named owner', 'Visible current state']
    },
    {
      eyebrow: '02 Bound',
      icon: 'settings',
      title: 'Confirm ownership and authority',
      detail:
        'Spell out which accounts stay with the client, what software may read or edit, and where a human must approve.',
      points: ['Client-owned accounts', 'Run / wait / stop', 'No implied write access']
    },
    {
      eyebrow: '03 Build',
      icon: 'check',
      title: 'Build and verify the approved path',
      detail:
        'Connect only the agreed tools, test both normal runs and blocked edge cases, and keep the recovery notes attached to the work.',
      points: ['Scoped integration', 'Acceptance checks', 'Recovery path']
    },
    {
      eyebrow: '04 Handoff',
      icon: 'arrow-right',
      title: 'Hand over proof or operate with Control',
      detail:
        'Leave the client with the workflow plan and build history. Add Control only if the live workflow needs ongoing monitoring.',
      points: ['Client-safe receipt', 'Owned documentation', 'Optional managed operation']
    }
  ];

  const boundaries: PerformanceCardItem[] = [
    {
      eyebrow: 'Reusable',
      title: 'Carry the method, never the client data.',
      detail:
        'Reuse workflow structures and test patterns across engagements. Keep each client’s credentials, data, approvals, and system access completely separate.'
    },
    {
      eyebrow: 'Relationship',
      title: 'Name who leads and who answers after launch.',
      detail:
        'The written scope names who leads the client relationship, who builds, who approves changes, and who responds when a live workflow needs attention.'
    },
    {
      eyebrow: 'Commercial boundary',
      title: 'No automatic white-label, reseller, or certification rights.',
      detail:
        'Current engagements cover scoped delivery with explicit ownership. Reseller, white-label, certification, or commercial program terms require a separate written agreement.'
    }
  ];

  const faqItems = [
    {
      question: 'Can I include CREATE SOMETHING in my client services?',
      answer:
        'Yes. Start with one client workflow and a written delivery boundary. You may reuse the workflow method, while client data, credentials, and approval authority remain isolated.'
    },
    {
      question: 'Who owns the client accounts and approval decisions?',
      answer:
        'The client retains its accounts, data, and approval authority. The written delivery scope names who builds, supports, and operates each workflow.'
    },
    {
      question: 'Is this a reseller or white-label program?',
      answer:
        'No. The current path supports scoped client delivery. Reseller, white-label, certification, and commercial partner rights require a separate written agreement.'
    }
  ];
</script>

<SEO
  title="Use CREATE SOMETHING With Clients | Service Providers"
  description="Bring steady AI workflow engineering to your client engagements without tangling accounts or blurring ownership. Map the task, build the agreed path, and keep every client isolated."
  keywords="AI workflow service provider, client workflow mapping, governed client delivery, workflow implementation service"
  propertyName="agency"
  {faqItems}
/>

<main class="service-provider-page">
  <AgencyHeroFrame>
<PerformancePageSection
    variant="hero"
    layout="stack"
    titleLevel="h1"
    expression="editorial"
    eyebrow="For service providers"
    title="Use CREATE SOMETHING with your clients."
    description="Clients keep asking for AI workflows, and someone still has to wire them to real tools. Bring one client task for diagnosis, engineering, or team coaching. We spell out who leads, who builds, and who approves before work starts. The client keeps the map and the working result."
  >
    {#snippet actions()}
      <Button href="/map?source=service-provider&intent=client-workflow">Start a client map</Button>
      <Button
        href="/book?source=service-provider&intent=client-workflow&stage=qualify&lane=build"
        variant="secondary">Talk through one client workflow</Button
      >
    {/snippet}
  </PerformancePageSection>
</AgencyHeroFrame>

  <PerformancePageSection
  id="provider-lifecycle"
    variant="white"
    eyebrow="Client delivery lifecycle"
    title="Four steps. Clear lines on who holds the wrench."
    description="Use Map to plan the job, Build to implement it, and Control when the live system needs steady oversight. Every step names who owns what."
  >
    {#snippet after()}
      <PerformanceCardGrid
        items={deliverySteps}
        columns={4}
        ariaLabel="Service-provider client delivery lifecycle"
      />
    {/snippet}
  </PerformancePageSection>

  <PerformancePageSection
  id="provider-boundaries"
    variant="soft"
    eyebrow="What travels, and what stays put"
    title="Reuse the craft. Keep every client behind their own door."
    description="Repeatable delivery should make your second client project calmer than your first. It never blurs logins, data, consent, or who answers after launch."
  >
    {#snippet after()}
      <PerformanceCardGrid items={boundaries} columns={3} ariaLabel="Service-provider boundaries" />
    {/snippet}
  </PerformancePageSection>

  <PerformanceConversionHandoff
    expression="editorial"
    eyebrow="Start with one client"
    title="Bring one client workflow and the owner behind it."
    description="Draft the task in the public Map first. Then bring that map and the accountable client lead to a scope call."
    handoff={{
      owner: 'Client workflow owner',
      authority: 'Named delivery boundary',
      proof: 'Map + scope + handoff receipt',
      state: 'review'
    }}
  >
    {#snippet actions()}
      <Button href="/map?source=service-provider&intent=client-workflow">Start a client map</Button>
      <Button href="/partners" variant="secondary">Check a tool path</Button>
    {/snippet}
  </PerformanceConversionHandoff>
</main>

<style>
  .service-provider-page {
    background: var(--color-performance-paper, #f3f3f0);
    color: var(--color-performance-ink, #090909);
  }
</style>
