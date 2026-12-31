<script lang="ts">
  import AgencyHeroFrame from '$lib/components/AgencyHeroFrame.svelte';
  import { createContactRequest } from '$lib/contact/request';
  let contactRequest: ReturnType<typeof createContactRequest> | undefined;
  import {
    SEO
  } from '@create-something/canon';
  import { getAnalytics } from '@create-something/canon/analytics';
  import ContactOnboarding from '$lib/components/ContactOnboarding.svelte';
  import FunnelLadder from '$lib/components/FunnelLadder.svelte';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  type ContactIntent =
    | 'system-support'
    | 'membership'
    | 'governance-checklist'
    | 'workflow-teardown'
    | 'workflow-mapping';
  type ServiceLane =
    | 'workflow_infrastructure'
    | 'reliability_and_control'
    | 'enterprise_extension'
    | 'system_development_referral'
    | 'not_sure';
  type MembershipPlan = 'focused' | 'team';

  const contactPathOptions: Array<{
    value: ContactIntent;
    label: string;
    description: string;
    funnelStage: 'awareness' | 'consideration' | 'decision';
    serviceInterest: string;
    submitLabel: string;
    successMessage: string;
  }> = [
    {
      value: 'system-support',
      label: 'Get software support',
      description: 'Remote help when an automation, integration, form, or AI-built project starts acting up.',
      funnelStage: 'decision',
      serviceInterest: 'Remote software and workflow support',
      submitLabel: 'Send support inquiry',
      successMessage: 'Received. We will read through what broke and reply about fit and scope.'
    },
    {
      value: 'membership',
      label: 'Discuss membership',
      description:
        'Ongoing technical support. Focused is $900/month. Team is $2,500/month. We agree on scope before payment.',
      funnelStage: 'decision',
      serviceInterest: 'AI-native technical support membership',
      submitLabel: 'Send membership inquiry',
      successMessage:
        'Received. We will look at your goals and reply with fit and onboarding details.'
    },
    {
      value: 'governance-checklist',
      label: 'Send the control checklist',
      description: 'A short list of questions to settle before an agent touches your real tools.',
      funnelStage: 'awareness',
      serviceInterest: 'AI workflow control checklist',
      submitLabel: 'Request checklist',
      successMessage: 'Received. We will send the checklist and a few practical next-step notes.'
    },
    {
      value: 'workflow-teardown',
      label: 'Request a workflow map',
      description: 'Have us trace one real task, its tools, and the snag your team keeps working around.',
      funnelStage: 'consideration',
      serviceInterest: 'Workflow Map',
      submitLabel: 'Request map',
      successMessage: 'Received. We will look over the task and reply with a clear next step.'
    },
    {
      value: 'workflow-mapping',
      label: 'Book a mapping session',
      description: 'Walk through one workflow with the person who actually runs it.',
      funnelStage: 'decision',
      serviceInterest: 'Workflow mapping session',
      submitLabel: 'Send mapping details',
      successMessage: 'Received. We will review your notes and reply with the next step.'
    }
  ];

  const contactIntentContent: Record<
    ContactIntent,
    {
      seoTitle: string;
      seoDescription: string;
      eyebrow: string;
      title: string;
      description: string;
      formTitle: string;
      formDescription: string;
      messageLabel: string;
      messageHelper: string;
      messagePlaceholder: string;
    }
  > = {
    'system-support': {
      seoTitle: 'Remote Software Support | CREATE SOMETHING .agency',
      seoDescription:
        'Remote help for a broken automation, integration, form, or AI-built project. Scope, price, and access are agreed before work begins.',
      eyebrow: 'Remote software support',
      title: 'Tell us what stopped cooperating.',
      description:
        'Bring one broken tool or workflow. We check fit first, then agree on scope, price, and access before work begins.',
      formTitle: 'Send a support inquiry',
      formDescription:
        'A few rough lines are plenty to start. This form does not book emergency support.',
      messageLabel: 'What broke, and what should happen instead?',
      messageHelper:
        'Name the tools, the last time it worked, and who owns the system. Do not include passwords, API keys, or private customer records.',
      messagePlaceholder:
        'Our form stopped sending leads to Airtable. It last worked on… The system owner is…'
    },
    membership: {
      seoTitle: 'Discuss Technical Support | CREATE SOMETHING .agency',
      seoDescription:
        'Discuss AI-native technical support: Focused at $900/month or Team at $2,500/month. Scope is agreed before payment.',
      eyebrow: 'AI-native technical support',
      title: 'Start with what needs fixing or wiring up.',
      description:
        'A workstream is one agreed area of work, such as fixing a product or connecting a workflow. Focused is $900/month for one workstream and one milestone. Team is $2,500/month for up to two workstreams and two milestones. We agree on the next useful change, work between check-ins, and show what changed. Scope is agreed before payment. Project costs are separate.',
      formTitle: 'Discuss membership',
      formDescription:
        'Tell us what needs diagnosis or repair, and what your team wants to learn.',
      messageLabel: 'What would you like help with?',
      messageHelper:
        'Include your tools, the result you want, and whether AI usage is involved. We agree on development and runtime budgets before billable work. Do not include API keys, passwords, or client secrets.',
      messagePlaceholder: 'We want to improve our product or connect a workflow. We currently use…'
    },
    'governance-checklist': {
      seoTitle: 'Workflow Control Checklist | CREATE SOMETHING .agency',
      seoDescription:
        'Get the control checklist: what an agent can touch, what needs approval, what must stop, and what proof to keep.',
      eyebrow: 'Control checklist',
      title: 'Get the questions before the model gets ideas.',
      description:
        'Use this checklist to decide what an agent can do, what needs approval, what must stop, and what proof your team keeps.',
      formTitle: 'Request the control checklist',
      formDescription:
        'Tell us where to reply and name one workflow you want to check. Two lines are plenty.',
      messageLabel: 'Which workflow do you want to pressure-test?',
      messageHelper:
        'Name the tools and the part that makes you nervous. Do not include credentials or client secrets.',
      messagePlaceholder:
        'e.g., We want AI to help with support follow-up, but need approval rules, blocked states, and receipts before anything can act.'
    },
    'workflow-teardown': {
      seoTitle: 'Request a Workflow Map | CREATE SOMETHING .agency',
      seoDescription:
        'Ask us to map one task: its tools, bottleneck, owners, approval rules, audit trail, and first controlled test.',
      eyebrow: 'Workflow map',
      title: 'Show us the task that keeps piling up.',
      description:
        'Walk us through how the task runs today, who carries it, and where it stalls. The first project is a workflow plan with an agreed scope.',
      formTitle: 'Request a workflow map',
      formDescription:
        'Sketch the task in plain English. We will suggest a first step and state plainly if an agent does not belong there.',
      messageLabel: 'Which workflow should we map first?',
      messageHelper:
        'List the tools, the bottleneck, who runs it, and what needs approval. Do not include credentials or client secrets.',
      messagePlaceholder:
        'e.g., Zendesk + Shopify + Stripe. Support can draft replies, but credits, refunds, and account changes need approval rules and receipts before anything can act.'
    },
    'workflow-mapping': {
      seoTitle: 'Start a Workflow Mapping Session | CREATE SOMETHING .agency',
      seoDescription:
        'Send workflow mapping details when the task, owner, approval authority, and timeline are already clear.',
      eyebrow: 'Mapping session',
      title: 'Start when the workflow and owner are settled.',
      description:
        'Send the task and who owns it. We will determine what AI should draft and what stays human.',
      formTitle: 'Send mapping details',
      formDescription: 'Share the task, the tools, who is responsible, and when you need a call.',
      messageLabel: 'What are we mapping together?',
      messageHelper:
        'Describe the task, the tools, who approves changes, and your timeline. Do not include credentials or client secrets.',
      messagePlaceholder:
        'e.g., Finance needs an approval path before AI drafts vendor follow-up. The owner is ops, the source systems are QuickBooks and Notion, and we need a decision this month.'
    }
  };

  const contactSource = $derived(data.contactSource);
  const contactCampaign = $derived(data.contactCampaign);
  const initialIntent = $derived(data.contactIntent as ContactIntent);
  const initialLane = $derived(data.contactLane as ServiceLane);
  const initialPlan = $derived(data.contactPlan as MembershipPlan);

  function initial<T>(read: () => T): T {
    return read();
  }

  let selectedIntent = $state<ContactIntent>(initial(() => data.contactIntent as ContactIntent));
  let selectedLane = $state<ServiceLane>(initial(() => data.contactLane as ServiceLane));
  let selectedPlan = $state<MembershipPlan>(initial(() => data.contactPlan as MembershipPlan));
  let submitting = $state(false);
  let submitMessage = $state('');
  let submitSuccess = $state(false);
  let retryLocked = $state(false);
  const selectedPath = $derived(
    contactPathOptions.find((option) => option.value === selectedIntent) ?? contactPathOptions[1]
  );
  const selectedContent = $derived(contactIntentContent[selectedIntent]);

  $effect(() => {
    selectedIntent = initialIntent;
    selectedLane = initialLane;
    selectedPlan = initialPlan;
    submitMessage = '';
  });

  async function handleSubmit(event: Event) {
    event.preventDefault();
    if (submitting || submitSuccess) return;
    submitting = true;
    submitMessage = '';

    const form = event.target as HTMLFormElement;
    const formData = new FormData(form);

    try {
      const analytics = getAnalytics();
      if (!contactRequest) {
        let storage: Storage | undefined;
        try { storage = window.sessionStorage; } catch { /* Storage may be disabled. */ }
        contactRequest = createContactRequest(storage);
      }
      const result = await contactRequest({
          name: formData.get('name'),
          email: formData.get('email'),
          company: formData.get('company') || undefined,
          message: formData.get('message'),
          service: selectedIntent === 'membership'
            ? `${selectedPath.serviceInterest}: ${selectedPlan === 'team' ? 'Team' : 'Focused'}`
            : selectedPath.serviceInterest,
          source: contactSource,
          intent: selectedIntent,
          lane: selectedLane,
          campaign: contactCampaign || undefined,
          session_id: analytics?.getSessionId(),
          source_property: analytics?.getSourceProperty() ?? undefined,
          landing_url: typeof window !== 'undefined' ? window.location.href : undefined,
          referrer: typeof document !== 'undefined' ? document.referrer : undefined
      });

      retryLocked = !result.success && result.status !== 400;
      if (result.success) {
        submitSuccess = true;
        submitMessage = result.message;
        analytics?.conversion('contact_submitted', {
          source: contactSource,
          intent: selectedIntent,
          lane: selectedLane,
          funnelStage: selectedPath.funnelStage,
          serviceInterest: selectedPath.serviceInterest,
          ...(selectedIntent === 'membership' ? { membershipPlan: selectedPlan } : {}),
          surface: 'contact_form'
        });
      } else {
        submitSuccess = false;
        submitMessage = result.message || 'Something went wrong. Try again.';
      }
    } catch {
      retryLocked = true;
      submitSuccess = false;
      submitMessage = 'We could not confirm receipt. Please keep this request open and do not start a new submission.';
    } finally {
      submitting = false;
    }
  }
</script>

<SEO
  title={selectedContent.seoTitle}
  description={selectedContent.seoDescription}
  keywords="workflow mapping, production automation, reliability controls, enterprise workflows, custom mcp, automation risk"
  ogImage="/og-image.png"
  propertyName="agency"
/>

<AgencyHeroFrame compact={true}>
<header class="contact-intro">
  <p class="contact-eyebrow">Start a conversation</p>
  <h1>Tell us what’s on the desk.</h1>
  <p>Broken sync, half-built agent, or a copy-paste routine with no clear owner. Send a short note, and a human will read it and reply on fit, scope, and next steps.</p>
</header>
</AgencyHeroFrame>

<section class="contact-workspace" aria-label="Prepare your inquiry">
  <ContactOnboarding
    bind:selectedIntent bind:selectedLane bind:selectedPlan
    options={contactPathOptions} content={selectedContent}
    submitLabel={selectedPath.submitLabel}
    {submitting} {submitMessage} {submitSuccess} {retryLocked}
    onsubmit={handleSubmit}
  />
  <div class="contact-other">
    <p>Already know the workflow and who owns it?</p>
    <a href={`/book?${new URLSearchParams({ source: contactSource, intent: selectedIntent, lane: selectedLane })}`}>Skip straight to scheduling <span aria-hidden="true">↗</span></a>
  </div>
</section>

<details class="contact-alternatives"><summary>Other ways to start</summary><FunnelLadder /></details>

<section class="email-section">
  <p>Prefer plain email? <a href="mailto:support@createsomething.io">support@createsomething.io</a></p>
</section>

<style>
  .contact-intro, .contact-workspace, .contact-alternatives, .email-section {
    width: min(var(--content-width-performance), 90%);
    margin-inline: auto;
  }
  .contact-intro { padding-block: var(--space-performance-md) var(--space-performance-sm); }
  .contact-eyebrow { font: var(--text-performance-operator-label) var(--font-performance-mono); text-transform: uppercase; letter-spacing: var(--tracking-performance-label); }
  h1 { max-width: 24ch; margin-block: var(--space-performance-xs); font: var(--font-performance-medium) clamp(2rem, 4vw, 3.5rem)/1.08 var(--font-performance-interface); letter-spacing: var(--tracking-performance-tight); }
  .contact-intro > p:last-child { max-width: 62ch; line-height: 1.6; color: var(--color-performance-muted); }
  .contact-workspace { padding-top: 0; padding-bottom: var(--space-performance-md); }
  .contact-other { display: flex; flex-wrap: wrap; gap: .5rem 1rem; align-items: center; justify-content: space-between; padding-block: var(--space-performance-sm); border-bottom: 1px solid var(--color-performance-line); font-size: .9rem; }
  .contact-other p { margin: 0; color: var(--color-performance-muted); }
  a { color: inherit; text-underline-offset: .25em; }
  .contact-other a, summary { display: inline-flex; align-items: center; min-height: 44px; gap: .75rem; }
  summary { cursor: pointer; }
  a:focus-visible, summary:focus-visible { outline: 2px solid var(--color-performance-focus); outline-offset: 4px; }
  .contact-alternatives { margin-bottom: var(--space-performance-sm); }
  .email-section { padding-bottom: var(--space-performance-md); font-size: .9rem; }
</style>
