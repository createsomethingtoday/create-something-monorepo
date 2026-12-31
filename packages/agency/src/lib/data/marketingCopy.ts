export const agencyCoreMessaging = {
  membershipHref: '/services#membership',
  membershipLabel: 'See membership',
  membershipInquiryHref:
    '/contact?source=membership&intent=membership&lane=workflow_infrastructure',
  teamMembershipInquiryHref:
    '/contact?source=membership&intent=membership&lane=workflow_infrastructure&plan=team',
  membershipInquiryLabel: 'Talk through membership',
  categoryLabel: 'AI-native technical support',
  startWithWorkflowLabel: 'Map your workflow',
  startWithWorkflowHref: '/map',
  tryMapLabel: 'Map your workflow',
  selfMapLabel: 'Map your workflow',
  selfMapHref: '/map',
  governanceChecklistLabel: 'Get the workflow checklist',
  governanceChecklistHref: '/contact?source=resource&intent=governance-checklist&lane=not_sure',
  workflowTeardownLabel: 'Request a workflow map',
  workflowTeardownHref: '/contact?source=resource&intent=workflow-teardown&lane=not_sure',
  bookMappingSessionLabel: 'Book a mapping session',
  workflowMappingSessionHref:
    '/book?source=agency&intent=workflow-mapping&lane=workflow_infrastructure',
  dentalAgentsMappingSessionHref:
    '/book?source=dental-ai-agents&intent=workflow-mapping&lane=workflow_infrastructure',
  openaiDotsMappingSessionHref:
    '/book?source=openai-dots&intent=workflow-mapping&lane=workflow_infrastructure',
  servicesMappingSessionHref:
    '/book?source=services&intent=workflow-mapping&lane=workflow_infrastructure',
  workflowCompilerIntegrationHref: '/workflow-compiler-integration',
  workflowCompilerIntegrationBookingHref:
    '/book?source=workflow-compiler-integration&intent=compiler-integration&lane=workflow_infrastructure',
  agentFoundationLabel: 'Agent Foundation',
  agentFoundationHref: '/agent-foundation',
  reviewAgentFoundationLabel: 'See what we build',
  bookAgentFoundationLabel: 'Book a fit call',
  agentFoundationBookingHref:
    '/book?source=agent-foundation&intent=agent-foundation&lane=workflow_infrastructure',
  agentReadinessAuditHref: '/agent-readiness',
  agentReadinessAuditBookingHref:
    '/book?source=agent-readiness&intent=ai-readiness-audit&lane=workflow_infrastructure',
  engagementModelLabel: 'See how we work →',
  workflowCtaHeading: 'Show us the workflow everyone patches by hand.',
  workflowCtaDetail:
    'We’ll trace how the work moves today, where a model actually helps, and which decisions stay with your team.'
} as const;
