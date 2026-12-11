#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { AirtableClient } from './airtable.js';
import { DEFAULT_AIRTABLE_BASE_ID } from './schema.js';
import { registerPrompts } from './prompts.js';
import { registerResources } from './resources.js';
import { registerTools } from './tools.js';
import { parseZendeskGroupId, ZendeskClient } from './zendesk.js';
import { validationConfigFromEnv } from './validation.js';
import { buildPlagiarismCaseStore } from './plagiarism-notices.js';
import { buildReviewCommentsClient } from './review-comments.js';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

async function main() {
  const apiKey = requireEnv('AIRTABLE_API_KEY');
  const baseId = process.env.AIRTABLE_BASE_ID ?? DEFAULT_AIRTABLE_BASE_ID;

  const client = new AirtableClient({
    apiKey,
    baseId,
  });

  const zendesk =
    process.env.ZENDESK_API_TOKEN && process.env.ZENDESK_API_EMAIL
      ? new ZendeskClient({
          subdomain: process.env.ZENDESK_SUBDOMAIN ?? 'webflow2579',
          email: process.env.ZENDESK_API_EMAIL,
          apiToken: process.env.ZENDESK_API_TOKEN,
          marketplaceGroupId: parseZendeskGroupId(process.env.MARKETPLACE_ZENDESK_GROUP_ID),
        })
      : null;

  // stderr only: stdout is the MCP stdio channel. Never print the key.
  if (!process.env.VALIDATOR_READ_KEY?.trim()) {
    console.error('[webflow-template-review-mcp] warning: VALIDATOR_READ_KEY is not set. Stored Validator result lookups are sent without a read key and will be refused once the Validator enforces its access check.');
  }

  const reviewComments = buildReviewCommentsClient(process.env.REVIEW_COMMENTS_URL, process.env.REVIEW_COMMENTS_API_KEY);

  const server = new McpServer({
    name: 'webflow-template-review-mcp',
    version: '1.0.0',
  });

  registerResources(server, () => client);
  registerTools(
    server,
    () => client,
    () => null,
    {
      ...validationConfigFromEnv(process.env),
      storedRuns: { runsUrl: process.env.VALIDATOR_RUNS_URL, adminToken: process.env.VALIDATOR_ADMIN_TOKEN },
      sandboxExecution: {
        apiKey: process.env.E2B_API_KEY ?? process.env.DIFY_E2B_API_KEY,
        template: process.env.E2B_BROWSER_TEMPLATE,
      },
      getZendeskClient: () => zendesk,
      getReviewCommentsClient: () => reviewComments,
      decisionFeedbackByAutomation: process.env.REVIEW_COMMENTS_DECISIONS === 'airtable',
      getPlagiarismCaseStore: () =>
        buildPlagiarismCaseStore({
          apiKey,
          casesApiKey: process.env.PLAGIARISM_CASES_API_KEY,
          baseId: process.env.PLAGIARISM_CASES_BASE_ID,
          tableId: process.env.PLAGIARISM_CASES_TABLE_ID,
          templatesTableId: process.env.PLAGIARISM_TEMPLATES_TABLE_ID,
        }),
    },
  );
  registerPrompts(server);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error('webflow-template-review-mcp running on stdio');
}

main().catch((error) => {
  console.error('[webflow-template-review-mcp] fatal error:', error);
  process.exit(1);
});
