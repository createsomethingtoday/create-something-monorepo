<script lang="ts">
  import AgencySalesHome from '$lib/components/AgencySalesHome.svelte';
  import { SEO } from '@create-something/canon';
  import { PUBLIC_PRICING } from '$lib/data/publicPricing';

  const services = [
    {
      name: 'AI-native technical support membership',
      description:
        'Recurring troubleshooting, engineering fixes, and hands-on team support within an agreed scope.',
      type: 'Membership',
      price: PUBLIC_PRICING.membership.monthlyUsd,
      priceDescription: `${PUBLIC_PRICING.membership.label}; ${PUBLIC_PRICING.membership.terms}`
    },
    {
      name: 'Map',
      description:
        'A plain-English workflow map showing tasks, owners, tools, and where AI belongs.',
      type: 'First workflow map',
      price: 0,
      priceDescription: `${PUBLIC_PRICING.map.publicStarterLabel}; ${PUBLIC_PRICING.map.workspaceLabel}`
    },
    {
      name: 'Agent Foundation',
      description:
        'Working software for one agreed AI task, delivered with code, tests, a runbook, and a handoff.',
      type: 'Fixed-scope Build',
      priceDescription: 'Quoted after fit; production promoted separately'
    },
    {
      name: 'Ongoing Workflow Control',
      description:
        'Monitoring, incident response, and scheduled checks for AI workflows running in production.',
      type: 'Operating Plan',
      price: PUBLIC_PRICING.managedControl.startingMonthlyUsd,
      priceDescription: `${PUBLIC_PRICING.managedControl.longLabel}; separately agreed managed Control scope`
    },
    {
      name: 'Enterprise Extension',
      description:
        'Custom engineering for teams with higher volume, stricter approval rules, or multiple connected systems.',
      type: 'Project + Managed',
      priceDescription: 'Scoped implementation with optional ongoing support'
    }
  ];

  // Keep this schema identical to the five visible native FAQ items; guarded by public-marketing-copy.test.ts.
  const faqItems = [
    {
      "question": "What needs a separate agreement?",
      "answer": "Larger Builds, managed Control and production incident response need separate agreements. Membership capacity covers the agreed workstreams and milestones above."
    },
    {
      "question": "What costs extra?",
      "answer": "We budget project-specific AI development, testing, production usage, hosting and third-party services separately. You approve the budget first. Our everyday coding tools are our expense. More API credit does not add delivery capacity."
    },
    {
      "question": "Who delivers the service?",
      "answer": "Micah Johnson and Huzaifa Tofeeq deliver the service. Huzaifa is our forward-deployed engineer. AI agents assist the team with software tasks. The dedicated member portal is in development. We confirm resource access, session times and response times before payment."
    },
    {
      "question": "What does our team keep?",
      "answer": "After full payment, you own commissioned deliverables under your agreement. Reusable provider tools remain licensed for continued use. You keep the agreed code, tests, instructions and project history."
    },
    {
      "question": "Can we cancel?",
      "answer": "Cancel before your next renewal by emailing support@createsomething.io to stop future membership charges. Support continues through your paid period. We hand over your code and documentation. We document open work and plan the transition. If you need more help afterward, we agree on the scope and price before we extend support. Separately scoped projects follow their agreed terms."
    }
  ];
</script>

<SEO
  title="Put AI on the team, not in charge | CREATE SOMETHING .agency"
  description="We wire AI models into your tools with clear limits, inspectable tests, and human sign-off on changes. Technical support from $900/month."
  keywords="AI-native technical support, workflow support, software engineering, client-owned AI agent, agent foundation"
  ogImage="/og-image.png"
  propertyName="agency"
  {services}
  {faqItems}
/>

<AgencySalesHome />
