<script lang="ts">
  import AgencyHeroFrame from '$lib/components/AgencyHeroFrame.svelte';
  import {
    Button,
    PerformanceCardGrid,
    PerformanceConversionHandoff,
    PerformancePageSection,
    SEO,
    type PerformanceCardItem,
    type PerformanceCtaItem
  } from '@create-something/canon';
  import { agencyCoreMessaging } from '$lib/data/marketingCopy';
  import AgencyWayfindingGroup from '$lib/components/AgencyWayfindingGroup.svelte';
  import AgencyWayfindingSign from '$lib/components/AgencyWayfindingSign.svelte';

  const updatedDate = 'March 9, 2026';

  const securityPath: PerformanceCardItem[] = [
    {
      eyebrow: 'Identity',
      icon: 'user',
      title: 'Person and tenant boundary',
      detail:
        'Signing in identifies both the person and the organization behind the request.'
    },
    {
      eyebrow: 'Entitlement',
      icon: 'check',
      title: 'Live access check',
      detail:
        'Every call checks active membership, workflow scope, billing status, and accepted policy before anything runs.'
    },
    {
      eyebrow: 'Credential',
      icon: 'warning',
      title: 'Separate managed tokens',
      detail:
        'Portal logins, access tokens, and hosted credentials stay separate. Revoking one token does not disrupt every other login.'
    },
    {
      eyebrow: 'Control',
      icon: 'document',
      title: 'Receipts and recovery',
      detail:
        'Revoked keys, blocked runs, anomaly flags, and the full audit trail stay attached to the workflow record.'
    }
  ];

  const runtimeRules: PerformanceCardItem[] = [
    {
      eyebrow: 'Allowed',
      icon: 'success',
      title: 'A token only opens its own scope',
      detail:
        'Holding an access token does not permit every action. Each request must also pass workflow and permission checks.'
    },
    {
      eyebrow: 'Blocked',
      icon: 'error',
      title: 'Pause or stop before risky writes',
      detail:
        'Actions touching revenue, customer records, live state, or credentials pause for approval or stop before execution.'
    },
    {
      eyebrow: 'Recover',
      icon: 'refresh',
      title: 'Revoke access without waiting for expiry',
      detail:
        'Operators can revoke or regenerate credentials immediately instead of waiting for a token expiry window.'
    }
  ];

  const ctaItems: PerformanceCtaItem[] = [
    {
      label: 'Map',
      icon: 'folder',
      title: 'Name the protected workflow',
      detail: 'Identify which records, actions, and tools require access review.'
    },
    {
      label: 'Gate',
      icon: 'check',
      title: 'Set allowed and blocked states',
      detail: 'Separate routine actions from human approval, denial, and recovery.'
    },
    {
      label: 'Prove',
      icon: 'document',
      title: 'Keep the audit trail',
      detail: 'Attach evidence to every run instead of trusting prompt memory.'
    }
  ];
</script>

<SEO
  title="Security"
  description="Prompt instructions are not access control. See how we verify identity, check live permissions, separate tokens, log actions, and revoke access immediately."
  propertyName="agency"
/>

<AgencyHeroFrame>
<PerformancePageSection
  variant="hero"
  layout="split"
  titleLevel="h1"
  expression="editorial"
  eyebrow="Security"
  title="A valid token isn't a blank check."
  description="Telling an AI model to behave in a prompt is wishful thinking, not access control. Before a workflow acts, the system checks who is asking, which actions are allowed, and whether a human must approve the step."
>
  {#snippet actions()}
    <Button href={agencyCoreMessaging.workflowMappingSessionHref}>
      {agencyCoreMessaging.bookMappingSessionLabel}
    </Button>
    <Button href="/bearer-token-policy" variant="secondary">Read Token Policy</Button>
  {/snippet}

  {#snippet aside()}
    <PerformanceCardGrid
      items={runtimeRules}
      columns={1}
      density="compact"
      ariaLabel="Runtime security rules"
    />
  {/snippet}
</PerformancePageSection>
</AgencyHeroFrame>

<PerformancePageSection
  id="security-controls"
  variant="white"
  eyebrow={`Last updated ${updatedDate}`}
  title="Verify access at every step."
  description="Every request passes identity and permission checks before running. The system logs approvals and stop reasons in an audit trail your team can inspect."
>
  {#snippet after()}
    <PerformanceCardGrid items={securityPath} columns={4} ariaLabel="Security control path" />
    <div class="security-wayfinding">
      <AgencyWayfindingGroup label="Apply the security boundary">
        <AgencyWayfindingSign kind="map" label="Define the access boundary" detail="Set access, approval, and stop rules before connecting tools." href="/map" />
        <AgencyWayfindingSign kind="control" label="Explore Control" detail="Inspect how live approvals, stop reasons, and audit trails work." href="/control" />
      </AgencyWayfindingGroup>
    </div>
  {/snippet}
</PerformancePageSection>

<PerformanceConversionHandoff
  expression="editorial"
  eyebrow="Access boundary"
  title="Write the access rules before handing out credentials."
  description="Decide what the agent may read, what it may change, when it stops, and who approves exceptions. We grant access only after your team signs off on those rules."
  steps={ctaItems}
  handoff={{ owner: 'Security owner', authority: 'Identity + entitlement boundary', proof: 'Audit trail', state: 'review' }}
>
  {#snippet actions()}
    <Button href={agencyCoreMessaging.workflowMappingSessionHref}>
      {agencyCoreMessaging.bookMappingSessionLabel}
    </Button>
    <Button href="mailto:support@createsomething.io" variant="secondary">Security Contact</Button>
  {/snippet}
</PerformanceConversionHandoff>

<style>
  .security-wayfinding { margin-top: var(--space-performance-lg); }
</style>
