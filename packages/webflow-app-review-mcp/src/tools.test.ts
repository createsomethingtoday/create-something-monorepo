import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describe, expect, it, vi } from 'vitest';

import { AirtableClient, AirtableClientError } from './airtable.js';
import { FIELD_IDS, TABLE_IDS } from './schema.js';
import { createMemoryAuditStore } from './audit.js';
import { registerTools } from './tools.js';
import type { ZendeskClient } from './zendesk.js';

type ToolHandler = (args: Record<string, unknown>) => Promise<{ content: Array<{ text: string }>; isError?: boolean }>;

function createServerHarness() {
  const names: string[] = [];
  const handlers = new Map<string, ToolHandler>();

  const server = {
    tool(name: string, _description: string, _schema: unknown, handler: ToolHandler) {
      names.push(name);
      handlers.set(name, handler);
    },
  } as unknown as McpServer;

  return { server, names, handlers };
}

function parsePayload(result: { content: Array<{ text: string }> }) {
  return JSON.parse(result.content[0]?.text ?? '{}') as { ok: boolean; data?: Record<string, unknown> };
}

describe('registerTools', () => {
  it('exposes neutral app review and governance tools without reviewer-assignment tools', () => {
    const { server, names } = createServerHarness();
    const client = {} as AirtableClient;

    registerTools(server, () => client);

    expect(names.slice(0, 7)).toEqual([
      'app_review_health',
      'app_review_list_queue',
      'app_review_queue_stats',
      'app_review_get_asset',
      'app_review_list_versions',
      'app_review_get_version',
      'app_review_get_field_map',
    ]);
    expect(names).toContain('app_review_get_review_context');
    expect(names).toContain('app_review_request_changes');
    expect(names).toContain('governance_database_list_findings');
    expect(names).toContain('governance_database_create_finding');
    expect(names).not.toContain('app_review_my_queue');
    expect(names).not.toContain('app_review_assign_self');
    expect(names).not.toContain('app_review_unassign_self');
  });

  it('lists app review queue records through neutral filters', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      listAssetQueueDetailed: vi.fn().mockResolvedValue({
        sortApplied: 'submissionDatetime_desc',
        items: [{ assetId: 'recAsset', appName: 'Example App' }],
      }),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_list_queue')?.({
      limit: 25,
      status: 'in_review',
      assigned: 'assigned',
      sort: 'submissionDatetime_desc',
    });

    expect(client.listAssetQueueDetailed).toHaveBeenCalledWith({
      limit: 25,
      status: 'in_review',
      assigned: 'assigned',
      sort: 'submissionDatetime_desc',
    });
    expect(parsePayload(result!).data?.count).toBe(1);
    expect(parsePayload(result!).data).toMatchObject({ statusApplied: 'in_review', statusesApplied: ['in_review'], assignedApplied: 'assigned' });
  });

  it('reads the work of the signed-in reviewer in one queue call', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      listAssetQueueDetailed: vi.fn().mockResolvedValue({ sortApplied: 'submissionDatetime_desc', items: [] }),
    } as unknown as AirtableClient;

    registerTools(server, () => client, () => ({ email: 'reviewer.one@example.com' }));

    const result = await handlers.get('app_review_list_queue')?.({
      statuses: ['changes_requested', 'in_review'],
      assigned: 'mine',
      limit: 200,
    });

    expect(client.listAssetQueueDetailed).toHaveBeenCalledWith({
      limit: 200,
      statuses: ['changes_requested', 'in_review'],
      assigned: 'assigned',
      reviewerEmail: 'reviewer.one@example.com',
      sort: 'submissionDatetime_desc',
    });
    expect(parsePayload(result!).data).toMatchObject({
      statusApplied: null,
      statusesApplied: ['changes_requested', 'in_review'],
      assignedApplied: 'mine',
    });
  });

  it('refuses the "mine" queue filter when the session has no reviewer', async () => {
    const { server, handlers } = createServerHarness();
    const client = { listAssetQueueDetailed: vi.fn() } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_list_queue')?.({ assigned: 'mine' });

    expect(JSON.parse(result!.content[0]!.text)).toMatchObject({ ok: false, error: { code: 'REVIEWER_EMAIL_UNAVAILABLE' } });
    expect(client.listAssetQueueDetailed).not.toHaveBeenCalled();
  });

  it('aggregates submission counts through app_review_queue_stats', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getQueueStats: vi.fn().mockResolvedValue({
        total: 5,
        countMode: 'submissions',
        groupBy: ['review_type'],
        window: { submittedAfter: '2026-05-20T00:00:00.000Z', submittedBefore: null },
        groups: [
          { key: 'New Asset', count: 3 },
          { key: 'Meta Update', count: 2 },
        ],
        outOfScopeVersionsExcluded: 1,
      }),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_queue_stats')?.({
      group_by: ['review_type'],
      submitted_after: '2026-05-20',
    });

    expect(client.getQueueStats).toHaveBeenCalledWith({
      groupBy: ['review_type'],
      submittedAfter: '2026-05-20',
      submittedBefore: undefined,
      status: undefined,
      countMode: undefined,
    });
    const payload = parsePayload(result!);
    expect(payload.ok).toBe(true);
    expect(payload.data?.total).toBe(5);
    expect(payload.data?.groups).toEqual([
      { key: 'New Asset', count: 3 },
      { key: 'Meta Update', count: 2 },
    ]);
    expect(payload.data?.out_of_scope_versions_excluded).toBe(1);
  });

  it('surfaces stats input validation errors through the standard error envelope', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getQueueStats: vi.fn().mockRejectedValue(
        new AirtableClientError('INVALID_INPUT', 'submitted_after must be an ISO date.', 400),
      ),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_queue_stats')?.({ submitted_after: 'not-a-date' });
    const payload = JSON.parse(result?.content[0]?.text ?? '{}') as {
      ok: boolean;
      error?: { code: string; status: number };
    };
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('INVALID_INPUT');
    expect(payload.error?.status).toBe(400);
  });

  it('lists every exception row across all statuses and Airtable pages', async () => {
    const { server, names, handlers } = createServerHarness();
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (!url.pathname.endsWith(`/${TABLE_IDS.exceptions}`)) {
        return new Response('Not found', { status: 404 });
      }

      const offset = url.searchParams.get('offset');
      const records = offset
        ? [
            {
              id: 'recRequested',
              fields: {
                [FIELD_IDS.exceptions.item]: 'Requested item',
                [FIELD_IDS.exceptions.assetVersionLink]: ['recVersionC'],
                [FIELD_IDS.exceptions.assetLink]: ['recAssetC'],
                [FIELD_IDS.exceptions.status]: '🆕Requested',
                [FIELD_IDS.exceptions.type]: 'Guideline',
              },
            },
            {
              id: 'recUnderReview',
              fields: {
                [FIELD_IDS.exceptions.item]: 'Under-review item',
                [FIELD_IDS.exceptions.assetVersionLink]: ['recVersionD'],
                [FIELD_IDS.exceptions.assetLink]: ['recAssetD'],
                [FIELD_IDS.exceptions.status]: '👀Under Review',
                [FIELD_IDS.exceptions.type]: 'Security',
              },
            },
          ]
        : [
            {
              id: 'recApproved',
              fields: {
                [FIELD_IDS.exceptions.item]: 'Approved item',
                [FIELD_IDS.exceptions.assetVersionLink]: ['recVersionA'],
                [FIELD_IDS.exceptions.assetLink]: ['recAssetA'],
                [FIELD_IDS.exceptions.status]: '✅Approved',
                [FIELD_IDS.exceptions.type]: 'Category Constraint',
              },
            },
            {
              id: 'recDenied',
              fields: {
                [FIELD_IDS.exceptions.item]: 'Denied item',
                [FIELD_IDS.exceptions.assetVersionLink]: ['recVersionB'],
                [FIELD_IDS.exceptions.assetLink]: ['recAssetB'],
                [FIELD_IDS.exceptions.status]: '❌Denied',
                [FIELD_IDS.exceptions.type]: 'Custom Code / Scopes',
              },
            },
          ];
      return new Response(JSON.stringify({ records, ...(offset ? {} : { offset: 'next-page' }) }), {
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const client = new AirtableClient({ apiKey: 'token', baseId: 'appConfiguredBase', fetchFn });

    registerTools(server, () => client);

    const result = await handlers.get('app_review_list_exceptions')?.({});
    expect(names).toContain('app_review_list_exceptions');

    const payload = parsePayload(result!);
    expect(payload).toMatchObject({
      ok: true,
      data: {
        count: 4,
        total_count: 4,
        source: {
          base_id: 'appConfiguredBase',
          table_id: TABLE_IDS.exceptions,
          reference_view_id: 'viwGawHG68xIIIDaQ',
          query_scope: 'entire_table',
        },
        counts_all_statuses: {
          '🆕Requested': 1,
          '👀Under Review': 1,
          '✅Approved': 1,
          '❌Denied': 1,
        },
        exception_items: [
          { exceptionItemId: 'recRequested', assetId: 'recAssetC' },
          { exceptionItemId: 'recUnderReview', assetId: 'recAssetD' },
          { exceptionItemId: 'recApproved', assetId: 'recAssetA' },
          { exceptionItemId: 'recDenied', assetId: 'recAssetB' },
        ],
      },
    });
    expect(payload.data?.copy_block).toContain('All exceptions — 4 items');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('lists the pending exception queue without requiring an asset or version id', async () => {
    const { server, names, handlers } = createServerHarness();
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}`)) {
        return new Response(JSON.stringify({
          records: [
            {
              id: 'recVersion',
              fields: {
                [FIELD_IDS.versions.assetLink]: ['recAsset'],
                [FIELD_IDS.versions.versionNumber]: 12,
                [FIELD_IDS.versions.exceptionStatus]: '🆕Requested',
                [FIELD_IDS.versions.exceptionItemsLink]: ['recException'],
                [FIELD_IDS.versions.undecidedExceptionItems]: 1,
                [FIELD_IDS.versions.deniedExceptionItems]: 0,
                [FIELD_IDS.versions.exceptionRequestedDatetime]: '2026-08-25T15:00:00.000Z',
              },
            },
            {
              id: 'recDecidedVersion',
              fields: {
                [FIELD_IDS.versions.assetLink]: ['recAsset'],
                [FIELD_IDS.versions.versionNumber]: 11,
                [FIELD_IDS.versions.exceptionStatus]: '✅Approved',
              },
            },
          ],
        }), { headers: { 'Content-Type': 'application/json' } });
      }
      if (url.pathname.endsWith(`/${TABLE_IDS.assets}/recAsset`)) {
        return new Response(JSON.stringify({
          id: 'recAsset',
          fields: {
            [FIELD_IDS.assets.name]: 'North Embedded Checkout',
            [FIELD_IDS.assets.capabilities]: 'Data Client v2',
          },
        }), { headers: { 'Content-Type': 'application/json' } });
      }
      if (url.pathname.endsWith(`/${TABLE_IDS.exceptions}`)) {
        return new Response(JSON.stringify({
          records: [
            {
              id: 'recException',
              fields: {
                [FIELD_IDS.exceptions.item]: 'Remote-hosted mutable runtime',
                [FIELD_IDS.exceptions.assetVersionLink]: ['recVersion'],
                [FIELD_IDS.exceptions.status]: '👀Under Review',
                [FIELD_IDS.exceptions.type]: 'Security',
              },
            },
          ],
        }), { headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('Not found', { status: 404 });
    });
    const client = new AirtableClient({
      apiKey: 'token',
      fetchFn,
      sleepFn: async () => {},
    });

    registerTools(server, () => client);

    const result = await handlers.get('app_review_list_exception_queue')?.({});
    expect(names).toContain('app_review_list_exception_queue');

    const payload = parsePayload(result!);
    expect(payload.ok).toBe(true);
    expect(payload.data).toMatchObject({
      count: 1,
      pending_statuses: ['🆕Requested', '👀Under Review'],
      queue: [
        {
          asset: { assetId: 'recAsset', appName: 'North Embedded Checkout' },
          version: { versionId: 'recVersion', exceptionStatus: '🆕Requested' },
          exceptionItems: [{ exceptionItemId: 'recException' }],
        },
      ],
    });
    expect(payload.data?.copy_block).toContain('North Embedded Checkout');
    expect(payload.data?.copy_block).toContain('v12');
    expect(payload.data?.copy_block).toContain('Remote-hosted mutable runtime');
    expect(payload.data?.copy_block).toContain('\n## North Embedded Checkout');

    const versionRequest = (fetchFn.mock.calls as Array<[RequestInfo | URL]>)
      .map(([input]) => new URL(String(input)))
      .find((url) => url.pathname.endsWith(`/${TABLE_IDS.assetVersions}`));
    const formula = versionRequest?.searchParams.get('filterByFormula') ?? '';
    expect(formula).toContain('🆕Requested');
    expect(formula).toContain('👀Under Review');
  });

  it('returns an explicit successful result when the exception queue is empty', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      listPendingExceptionQueue: vi.fn().mockResolvedValue([]),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_list_exception_queue')?.({});
    const payload = parsePayload(result!);
    expect(payload).toMatchObject({
      ok: true,
      data: {
        count: 0,
        pending_statuses: ['🆕Requested', '👀Under Review'],
        queue: [],
      },
    });
    expect(payload.data?.copy_block).toContain('queue is empty');
  });

  it('lists governance findings through policy-relevant filters', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      listGovernanceFindings: vi.fn().mockResolvedValue([
        { findingId: 'recFinding', title: 'Runtime loader bypass' },
      ]),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_list_governance_findings')?.({
      limit: 10,
      status: 'Needs Decision',
      category: 'Runtime Integrity & Custom Code Governance',
      decision_needed: true,
    });

    expect(client.listGovernanceFindings).toHaveBeenCalledWith({
      limit: 10,
      status: 'Needs Decision',
      category: 'Runtime Integrity & Custom Code Governance',
      priority: undefined,
      decisionNeeded: true,
      search: undefined,
    });
    expect(parsePayload(result!).data?.count).toBe(1);
  });

  it('creates governance findings without reviewer attribution', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      createGovernanceFinding: vi.fn().mockResolvedValue({
        findingId: 'recFinding',
        title: 'Private beta loophole',
      }),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_create_governance_finding')?.({
      title: 'Private beta loophole',
      category: 'Private App & Beta-Testing Governance',
      summary: 'Private app docs conflict with production-readiness review posture.',
      decision_needed: true,
    });

    expect(client.createGovernanceFinding).toHaveBeenCalledWith({
      title: 'Private beta loophole',
      category: 'Private App & Beta-Testing Governance',
      summary: 'Private app docs conflict with production-readiness review posture.',
      decision_needed: true,
      reporter: 'Dify Governance Database',
      created_by_agent: 'webflow-app-review-mcp',
    });
    expect(parsePayload(result!).data?.finding).toMatchObject({
      findingId: 'recFinding',
    });
  });

  it('creates governance database findings through the neutral alias', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      createGovernanceFinding: vi.fn().mockResolvedValue({
        findingId: 'recFinding',
        title: 'Docs governance gap',
      }),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('governance_database_create_finding')?.({
      title: 'Docs governance gap',
      category: 'Docs & Tracking Hub Governance',
      summary: 'Distribution terminology needs canonical tracking.',
      decision_needed: true,
    });

    expect(client.createGovernanceFinding).toHaveBeenCalledWith({
      title: 'Docs governance gap',
      category: 'Docs & Tracking Hub Governance',
      summary: 'Distribution terminology needs canonical tracking.',
      decision_needed: true,
      reporter: 'Dify Governance Database',
      created_by_agent: 'webflow-governance-database',
    });
    expect(parsePayload(result!).data).toEqual({
      finding: {
        findingId: 'recFinding',
        title: 'Docs governance gap',
      },
    });
  });

  it('request_changes mutates explicit version fields without assignment ownership', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({ versionId: 'recVersion', assetId: 'recAsset' }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'Example App' }),
      requireAssignedVersion: vi.fn(),
      updateVersionReview: vi.fn().mockResolvedValue({ versionId: 'recVersion', reviewStatus: '📤Changes Requested' }),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_request_changes')?.({
      version_id: 'recVersion',
      review_feedback: 'Please address the install flow issues.',
    });

    expect(client.requireAssignedVersion).not.toHaveBeenCalled();
    expect(client.updateVersionReview).toHaveBeenCalledWith('recVersion', {
      review_status: '📤Changes Requested',
      rejection_reason: undefined,
      review_feedback: 'Please address the install flow issues.',
    });
    expect(parsePayload(result!).data?.updated_version).toMatchObject({
      versionId: 'recVersion',
      reviewStatus: '📤Changes Requested',
    });
  });

  it('reject_version sends its feedback as rejection feedback so the rejection email carries the findings', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({ versionId: 'recVersion', assetId: 'recAsset' }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'Example App' }),
      updateVersionReview: vi.fn().mockResolvedValue({ versionId: 'recVersion', reviewStatus: '❌Rejected' }),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_reject_version')?.({
      version_id: 'recVersion',
      rejection_reason: 'Guideline Infringement',
      review_feedback: 'Consolidate the overlapping Apps.',
    });

    expect(client.updateVersionReview).toHaveBeenCalledExactlyOnceWith('recVersion', {
      review_status: '❌Rejected',
      review_type: undefined,
      rejection_reason: 'Guideline Infringement',
      rejection_feedback: 'Consolidate the overlapping Apps.',
    });
    expect(parsePayload(result!).ok).toBe(true);
  });

  it('rejects request_changes status overrides outside the changes-requested allowlist', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn(),
      updateVersionReview: vi.fn(),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_request_changes')?.({
      version_id: 'recVersion',
      review_feedback: 'feedback',
      review_status: '✅Approved',
    });

    const payload = parsePayload(result!);
    expect(payload.ok).toBe(false);
    expect(client.getVersionById).not.toHaveBeenCalled();
    expect(client.updateVersionReview).not.toHaveBeenCalled();
  });

  it('approves even while ⚖️exceptions are undecided (approval gate retired 11/4/2026)', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({
        versionId: 'recVersion',
        assetId: 'recAsset',
        exceptionStatus: '🆕Requested',
        undecidedExceptionItems: 2,
        assetUndecidedExceptions: 3,
      }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'Example App' }),
      updateVersionReview: vi.fn().mockResolvedValue({ versionId: 'recVersion', reviewStatus: '✅Approved' }),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_approve_version')?.({ version_id: 'recVersion' });

    expect(parsePayload(result!).ok).toBe(true);
    expect(client.updateVersionReview).toHaveBeenCalledWith('recVersion', {
      review_status: '✅Approved',
      review_type: undefined,
      review_feedback: undefined,
    });
  });

  it('approves when exception rollups are empty (no ⚖️Exceptions rows anywhere)', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({
        versionId: 'recVersion',
        assetId: 'recAsset',
        exceptionStatus: '✅Approved',
      }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'Example App' }),
      updateVersionReview: vi.fn().mockResolvedValue({ versionId: 'recVersion', reviewStatus: '✅Approved' }),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_approve_version')?.({ version_id: 'recVersion' });

    expect(parsePayload(result!).ok).toBe(true);
    expect(client.updateVersionReview).toHaveBeenCalledWith('recVersion', {
      review_status: '✅Approved',
      review_type: undefined,
      review_feedback: undefined,
    });
  });

  it('allows update_version_review approved statuses while exceptions are undecided (gate retired 11/4/2026)', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({
        versionId: 'recVersion',
        assetId: 'recAsset',
        reviewStatus: '🏃🏾In Review',
        assetUndecidedExceptions: 3,
      }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'Example App' }),
      updateVersionReview: vi.fn().mockResolvedValue({ versionId: 'recVersion', reviewStatus: '✅Approved (No Notification)' }),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_update_version_review')?.({
      version_id: 'recVersion',
      review_status: '✅Approved (No Notification)',
      status_change: { confirmed: true, expected_status: '🏃🏾In Review' },
    });

    expect(parsePayload(result!).ok).toBe(true);
    expect(client.updateVersionReview).toHaveBeenCalledWith('recVersion', {
      review_status: '✅Approved (No Notification)',
    });
  });

  it('blocks update_version_review exception_status ❌Denied while items are undecided', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({
        versionId: 'recVersion',
        assetId: 'recAsset',
        undecidedExceptionItems: 1,
      }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'Example App' }),
      updateVersionReview: vi.fn(),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_update_version_review')?.({
      version_id: 'recVersion',
      exception_status: '❌Denied',
    });

    const payload = JSON.parse(result!.content[0]?.text ?? '{}') as { ok: boolean; error?: { code: string } };
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('DENIAL_BLOCKED_UNDECIDED_ITEMS');
    expect(client.updateVersionReview).not.toHaveBeenCalled();
  });

  it('allows update_version_review ❌Denied once every item is decided', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({
        versionId: 'recVersion',
        assetId: 'recAsset',
        undecidedExceptionItems: 0,
      }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'Example App' }),
      updateVersionReview: vi.fn().mockResolvedValue({ versionId: 'recVersion', exceptionStatus: '❌Denied' }),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_update_version_review')?.({
      version_id: 'recVersion',
      exception_status: '❌Denied',
    });

    expect(parsePayload(result!).ok).toBe(true);
    expect(client.updateVersionReview).toHaveBeenCalledWith('recVersion', {
      exception_status: '❌Denied',
    });
  });

  it('does not implicitly assign a reviewer in update_version_review', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({ versionId: 'recVersion', assetId: 'recAsset' }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'Example App' }),
      updateVersionReview: vi.fn().mockResolvedValue({ versionId: 'recVersion', reviewFeedback: 'draft' }),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    await handlers.get('app_review_update_version_review')?.({
      version_id: 'recVersion',
      review_feedback: 'draft',
    });

    expect(client.updateVersionReview).toHaveBeenCalledWith('recVersion', {
      review_feedback: 'draft',
    });
  });

  it('rejects combined routed latest_review_status and asset metadata writes before any mutation runs', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'Example App' }),
      listVersionsForAsset: vi.fn(),
      updateVersionReview: vi.fn(),
      updateAssetMetadata: vi.fn(),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_update_asset_metadata')?.({
      asset_id: 'recAsset',
      latest_review_status: '🏃🏾In Review',
      notes: 'new note',
    });

    const payload = parsePayload(result!);
    expect(payload.ok).toBe(false);
    expect(client.listVersionsForAsset).not.toHaveBeenCalled();
    expect(client.updateVersionReview).not.toHaveBeenCalled();
    expect(client.updateAssetMetadata).not.toHaveBeenCalled();
  });

  it('send_ticket_followup posts an escaped public comment on the linked Zendesk ticket', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({
        versionId: 'recVersion',
        assetId: 'recAsset',
        zendeskTicketId: '1170775',
        zendeskSubject: 'Your Webflow Marketplace App submission',
      }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'Wistia' }),
    } as unknown as AirtableClient;
    const addTicketComment = vi
      .fn()
      .mockResolvedValue({ ticketId: '1170775', isPublic: true, auditId: 7, ticketStatus: 'open' });
    const zendesk = { addTicketComment } as unknown as ZendeskClient;

    registerTools(server, () => client, () => null, () => zendesk);

    const result = await handlers.get('app_review_send_ticket_followup')?.({
      version_id: 'recVersion',
      message: 'Hi Wistia,\n\nThe `<script>` item was cut off — full text below.\n\nCheers',
      visibility: 'public',
      confirm_public_reply: true,
    });

    const payload = parsePayload(result!);
    expect(payload.ok).toBe(true);
    expect(payload.data).toMatchObject({ ticket_id: '1170775', visibility: 'public', audit_id: 7 });
    const htmlBody = addTicketComment.mock.calls[0]?.[1]?.htmlBody as string;
    expect(htmlBody).toContain('<code>&lt;script&gt;</code>');
    expect(htmlBody).not.toMatch(/<script/);
    expect(addTicketComment).toHaveBeenCalledWith('1170775', expect.objectContaining({ isPublic: true }));
  });

  it('get_ticket_thread reads the linked ticket conversation through the version record', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({
        versionId: 'recVersion',
        assetId: 'recAsset',
        versionNumber: 11,
        zendeskTicketId: '1188879',
        zendeskSubject: 'Your Webflow Marketplace App submission',
      }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'CMS Smart Sync' }),
    } as unknown as AirtableClient;
    const getTicketThread = vi.fn().mockResolvedValue({
      ticketId: '1188879',
      subject: 'Your Webflow Marketplace App submission',
      status: 'pending',
      comments: [{ id: 1, isPublic: true, body: 'We fixed the CSP.', author: { name: 'Dev', role: 'end-user' } }],
    });
    const zendesk = { getTicketThread } as unknown as ZendeskClient;

    registerTools(server, () => client, () => null, () => zendesk);
    const result = await handlers.get('app_review_get_ticket_thread')?.({
      version_id: 'recVersion',
      include_internal_notes: true,
      limit: 5,
    });

    const payload = parsePayload(result!);
    expect(payload.ok).toBe(true);
    expect(payload.data).toMatchObject({
      version_id: 'recVersion',
      version_number: 11,
      ticket_url: 'https://webflow2579.zendesk.com/agent/tickets/1188879',
      thread: { ticketId: '1188879', status: 'pending' },
    });
    expect(getTicketThread).toHaveBeenCalledWith('1188879', { includeInternalNotes: true, limit: 5 });
  });

  it('get_ticket_thread fails closed without a ticket link or Zendesk config', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({ versionId: 'recVersion', assetId: 'recAsset' }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'CMS Smart Sync' }),
    } as unknown as AirtableClient;
    const getTicketThread = vi.fn();
    registerTools(server, () => client, () => null, () => ({ getTicketThread }) as unknown as ZendeskClient);
    const noTicket = await handlers.get('app_review_get_ticket_thread')?.({
      version_id: 'recVersion',
      include_internal_notes: false,
      limit: 20,
    });
    expect(parsePayload(noTicket!)).toMatchObject({ ok: false, error: { code: 'NO_ZENDESK_TICKET' } });
    expect(getTicketThread).not.toHaveBeenCalled();

    const { server: server2, handlers: handlers2 } = createServerHarness();
    registerTools(server2, () => client);
    const unconfigured = await handlers2.get('app_review_get_ticket_thread')?.({
      version_id: 'recVersion',
      include_internal_notes: false,
      limit: 20,
    });
    expect(parsePayload(unconfigured!)).toMatchObject({ ok: false, error: { code: 'ZENDESK_NOT_CONFIGURED' } });
  });

  it('send_ticket_followup refuses a public reply without confirm_public_reply and sends an internal note without it', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({ versionId: 'recVersion', assetId: 'recAsset', zendeskTicketId: '1170775' }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'Wistia' }),
    } as unknown as AirtableClient;
    const addTicketComment = vi.fn().mockResolvedValue({ ticketId: '1170775', isPublic: false, auditId: 8, ticketStatus: 'open' });
    registerTools(server, () => client, () => null, () => ({ addTicketComment }) as unknown as ZendeskClient);
    const send = handlers.get('app_review_send_ticket_followup')!;

    for (const args of [{ visibility: 'public' }, {}, { visibility: 'public', confirm_public_reply: false }]) {
      const refused = parsePayload(await send({ version_id: 'recVersion', message: 'Hello', ...args }));
      expect(refused).toMatchObject({ ok: false, error: { code: 'PUBLIC_REPLY_CONFIRMATION_REQUIRED' } });
    }
    expect(client.getVersionById).not.toHaveBeenCalled();
    expect(addTicketComment).not.toHaveBeenCalled();

    const internal = parsePayload(await send({ version_id: 'recVersion', message: 'Note for the team', visibility: 'internal' }));
    expect(internal).toMatchObject({ ok: true, data: { visibility: 'internal' } });
    expect(addTicketComment).toHaveBeenCalledTimes(1);
    expect(addTicketComment.mock.calls[0]?.[1]?.isPublic).toBe(false);
  });

  it('send_ticket_followup fails closed when Zendesk is unconfigured or the ticket link is missing', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({
        versionId: 'recVersion',
        assetId: 'recAsset',
      }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'Wistia' }),
    } as unknown as AirtableClient;
    const addTicketComment = vi.fn();
    const zendesk = { addTicketComment } as unknown as ZendeskClient;

    registerTools(server, () => client, () => null, () => zendesk);
    const noTicket = await handlers.get('app_review_send_ticket_followup')?.({
      version_id: 'recVersion',
      message: 'Hello',
      visibility: 'public',
      confirm_public_reply: true,
    });
    expect(parsePayload(noTicket!)).toMatchObject({ ok: false });
    expect(addTicketComment).not.toHaveBeenCalled();

    const { server: server2, handlers: handlers2 } = createServerHarness();
    registerTools(server2, () => client);
    const unconfigured = await handlers2.get('app_review_send_ticket_followup')?.({
      version_id: 'recVersion',
      message: 'Hello',
      visibility: 'public',
      confirm_public_reply: true,
    });
    expect(parsePayload(unconfigured!)).toMatchObject({ ok: false });
  });

  describe('private text of a developer under a bot profile', () => {
    const asset = { assetId: 'recTESTASSET000001', name: 'Sample App', notes: 'Log in: demo / tulip', credentials: 'demo / tulip', descriptionShort: 'Sync your CMS.' };
    const thread = {
      ticketId: '1',
      comments: [
        { id: 1, isPublic: true, author: { id: 5, name: 'Reviewer', role: 'agent', email: null }, body: 'Please send test steps.', attachments: [] },
        { id: 2, isPublic: true, author: { id: 9, name: 'Dev', role: 'end-user', email: null }, body: 'Sure: demo / tulip', attachments: [] },
      ],
    };
    const run = async (profile: 'reviewer' | 'bot-read', name: string, args: Record<string, unknown>) => {
      const { server, handlers } = createServerHarness();
      const client = {
        getAssetById: vi.fn().mockResolvedValue(asset),
        listVersionsForAsset: vi.fn().mockResolvedValue([]),
        getVersionById: vi.fn().mockResolvedValue({ versionId: 'recTESTVERSION0001', assetId: asset.assetId, versionNumber: '1', zendeskTicketId: '1' }),
      } as unknown as AirtableClient;
      const zendesk = { getTicketThread: vi.fn().mockResolvedValue(thread) } as unknown as ZendeskClient;
      registerTools(server, () => client, () => null, () => zendesk, undefined, undefined, undefined, { profile, audit: createMemoryAuditStore(), actor: 'bot:reviewbot#bot-read' });
      return (await handlers.get(name)?.(args))!.content[0]!.text;
    };

    it('gives a bot a flag for the notes and the full text to a reviewer', async () => {
      const bot = await run('bot-read', 'app_review_get_asset', { asset_id: asset.assetId });
      expect(bot).not.toContain('tulip');
      expect(bot).toContain('[withheld from a bot profile: text is present, 20 characters, sign-in words yes]');
      expect(bot).toContain('Sync your CMS.');
      const reviewer = await run('reviewer', 'app_review_get_asset', { asset_id: asset.assetId });
      expect(reviewer).toContain('Log in: demo / tulip');
    });

    it('gives a bot a flag for a reply of the developer and keeps the message of the review team', async () => {
      const bot = await run('bot-read', 'app_review_get_ticket_thread', { version_id: 'recTESTVERSION0001', include_internal_notes: false, limit: 20 });
      expect(bot).not.toContain('tulip');
      expect(bot).toContain('Please send test steps.');
      expect(bot).toContain('[withheld from a bot profile:');
    });
  });

  describe('app_review_search_tickets', () => {
    it('searches Marketplace Review tickets by default and passes filters through', async () => {
      const { server, handlers } = createServerHarness();
      const searchTickets = vi.fn().mockResolvedValue({ scope: 'marketplace_review', count: 1, tickets: [{ ticketId: '1188879' }] });
      registerTools(server, () => ({}) as unknown as AirtableClient, () => null, () => ({ searchTickets }) as unknown as ZendeskClient);
      const result = await handlers.get('app_review_search_tickets')?.({
        query: 'CMS Smart Sync',
        status: 'pending',
        requester_email: 'dev@example.com',
        limit: 10,
      });
      const payload = parsePayload(result!);
      expect(payload.ok).toBe(true);
      expect(payload.data).toMatchObject({ scope: 'marketplace_review', count: 1 });
      expect(searchTickets).toHaveBeenCalledWith(
        expect.objectContaining({ query: 'CMS Smart Sync', status: 'pending', requesterEmail: 'dev@example.com', limit: 10, scope: 'marketplace_review' }),
      );
    });

    it('searches only the review tickets for a bot profile, whatever scope it asks for, and says so', async () => {
      const searchTickets = vi.fn().mockResolvedValue({ scope: 'marketplace_review', count: 0, tickets: [] });
      const run = async (profile: 'reviewer' | 'bot-read') => {
        const { server, handlers } = createServerHarness();
        registerTools(server, () => ({}) as unknown as AirtableClient, () => null, () => ({ searchTickets }) as unknown as ZendeskClient, undefined, undefined, undefined, { profile, audit: createMemoryAuditStore(), actor: 'bot:reviewbot#bot-read' });
        return parsePayload((await handlers.get('app_review_search_tickets')?.({ query: 'x', scope: 'all' }))!);
      };
      const bot = await run('bot-read');
      expect(searchTickets).toHaveBeenLastCalledWith(expect.objectContaining({ scope: 'marketplace_review' }));
      expect(bot.data.scope_note).toContain('review tickets only');
      const reviewer = await run('reviewer');
      expect(searchTickets).toHaveBeenLastCalledWith(expect.objectContaining({ scope: 'all' }));
      expect(reviewer.data).not.toHaveProperty('scope_note');
    });

    it('lets a bot profile search the subject only: no free text over comments, no search syntax', async () => {
      const searchTickets = vi.fn().mockResolvedValue({ scope: 'marketplace_review', count: 0, tickets: [] });
      const run = async (profile: 'reviewer' | 'bot-read' | 'bot-draft' | 'bot-decide', query: string | undefined) => {
        const { server, handlers } = createServerHarness();
        registerTools(server, () => ({}) as unknown as AirtableClient, () => null, () => ({ searchTickets }) as unknown as ZendeskClient, undefined, undefined, undefined, { profile, audit: createMemoryAuditStore() });
        return parsePayload((await handlers.get('app_review_search_tickets')?.(query === undefined ? {} : { query }))!);
      };
      for (const profile of ['bot-read', 'bot-draft', 'bot-decide'] as const) {
        const bot = await run(profile, 'Zxcv* OR comment:"pw Zxcvbn9971" description:tulip');
        const sent = searchTickets.mock.lastCall![0].query as string;
        expect(sent).toMatch(/^subject:"[^"*:]*"$/);
        expect(sent).toContain('Zxcv');
        expect(bot.data.query_note).toContain('subject only');
      }
      await run('bot-read', '"*:');
      expect(searchTickets.mock.lastCall![0].query).toBeUndefined();
      await run('bot-read', undefined);
      expect(searchTickets.mock.lastCall![0].query).toBeUndefined();
      const reviewer = await run('reviewer', 'comment:"x" OR y*');
      expect(searchTickets.mock.lastCall![0].query).toBe('comment:"x" OR y*');
      expect(reviewer.data).not.toHaveProperty('query_note');
    });

    it('lets a bot profile search by plain tags only: a tag with a space, a wildcard or search syntax is not used', async () => {
      const searchTickets = vi.fn().mockResolvedValue({ scope: 'marketplace_review', count: 0, tickets: [] });
      const run = async (profile: 'reviewer' | 'bot-read' | 'bot-draft' | 'bot-decide', tags: string[]) => {
        const { server, handlers } = createServerHarness();
        registerTools(server, () => ({}) as unknown as AirtableClient, () => null, () => ({ searchTickets }) as unknown as ZendeskClient, undefined, undefined, undefined, { profile, audit: createMemoryAuditStore() });
        return parsePayload((await handlers.get('app_review_search_tickets')?.({ tags }))!);
      };
      const tricks = ['x Zz9pl*', 'x group:99999', 'a*', 'x\tZz9', 'comment:"pw"', 'x\nZz9', 'Zz9?', 'a'.repeat(61)];
      for (const profile of ['bot-read', 'bot-draft', 'bot-decide'] as const) {
        const bot = await run(profile, [...tricks, 'app_submission', 'review-team']);
        const sent = searchTickets.mock.lastCall![0].tags as string[];
        expect(sent).toEqual(['app_submission', 'review-team']);
        expect(bot.data.tags_note).toContain(`${tricks.length} tag value(s)`);
      }
      const plain = await run('bot-read', ['app_submission']);
      expect(plain.data).not.toHaveProperty('tags_note');
      const reviewer = await run('reviewer', ['x Zz9pl*', 'app_submission']);
      expect(searchTickets.mock.lastCall![0].tags).toEqual(['x Zz9pl*', 'app_submission']);
      expect(reviewer.data).not.toHaveProperty('tags_note');
    });

    it('checks every other search filter again for a bot profile, so that no filter carries free text', async () => {
      const searchTickets = vi.fn().mockResolvedValue({ scope: 'marketplace_review', count: 0, tickets: [] });
      const run = async (profile: 'reviewer' | 'bot-read', params: Record<string, unknown>) => {
        const { server, handlers } = createServerHarness();
        registerTools(server, () => ({}) as unknown as AirtableClient, () => null, () => ({ searchTickets }) as unknown as ZendeskClient, undefined, undefined, undefined, { profile, audit: createMemoryAuditStore() });
        return parsePayload((await handlers.get('app_review_search_tickets')?.(params))!);
      };
      // The harness calls the handler with no schema check, as a caller on another path would.
      await run('bot-read', { status: 'open Zz9*', requester_email: 'dev@example.com Zz9*', assignee_id: '7 Zz9*', created_after: '2026-01-01 Zz9*', created_before: 'Zz9*' });
      const bad = searchTickets.mock.lastCall![0];
      expect(bad).toMatchObject({ status: undefined, requesterEmail: undefined, assigneeId: undefined, createdAfter: undefined, createdBefore: undefined });
      expect(JSON.stringify(bad)).not.toContain('Zz9');
      await run('bot-read', { status: 'pending', requester_email: 'dev.name+tag@mail.example.com', assignee_id: 42, created_after: '2026-01-01', created_before: '2026-12-01' });
      expect(searchTickets.mock.lastCall![0]).toMatchObject({ status: 'pending', requesterEmail: 'dev.name+tag@mail.example.com', assigneeId: 42, createdAfter: '2026-01-01', createdBefore: '2026-12-01' });
    });

    it('fails closed when Zendesk is not configured', async () => {
      const { server, handlers } = createServerHarness();
      registerTools(server, () => ({}) as unknown as AirtableClient);
      const result = await handlers.get('app_review_search_tickets')?.({ query: 'x' });
      expect(parsePayload(result!)).toMatchObject({ ok: false, error: { code: 'ZENDESK_NOT_CONFIGURED' } });
    });
  });

  describe('app_review_update_ticket_status', () => {
    const zendeskWith = (updateTicketStatus: ReturnType<typeof vi.fn>) =>
      ({ updateTicketStatus }) as unknown as ZendeskClient;

    it('requires status_change confirmation with an expected status before touching Zendesk', async () => {
      const { server, handlers } = createServerHarness();
      const updateTicketStatus = vi.fn();
      registerTools(server, () => ({}) as unknown as AirtableClient, () => null, () => zendeskWith(updateTicketStatus));
      const missing = await handlers.get('app_review_update_ticket_status')?.({ ticket_id: '1188879', status: 'solved' });
      expect(parsePayload(missing!)).toMatchObject({ ok: false, error: { code: 'TICKET_STATUS_CONFIRMATION_REQUIRED' } });
      const unconfirmed = await handlers.get('app_review_update_ticket_status')?.({
        ticket_id: '1188879',
        status: 'solved',
        status_change: { confirmed: false, expected_status: 'pending' },
      });
      expect(parsePayload(unconfirmed!)).toMatchObject({ ok: false, error: { code: 'TICKET_STATUS_CONFIRMATION_REQUIRED' } });
      expect(updateTicketStatus).not.toHaveBeenCalled();
    });

    it('writes through the client with the expected status and optional private note', async () => {
      const { server, handlers } = createServerHarness();
      const updateTicketStatus = vi.fn().mockResolvedValue({ ticketId: '1188879', previousStatus: 'pending', status: 'solved', auditId: 99, tags: ['marketplace'] });
      registerTools(server, () => ({}) as unknown as AirtableClient, () => null, () => zendeskWith(updateTicketStatus));
      const result = await handlers.get('app_review_update_ticket_status')?.({
        ticket_id: '1188879',
        status: 'solved',
        private_note: 'Closing after approval.',
        additional_tags: ['resolved'],
        status_change: { confirmed: true, expected_status: 'pending' },
      });
      const payload = parsePayload(result!);
      expect(payload.ok).toBe(true);
      expect(payload.data).toMatchObject({ ticket_id: '1188879', previous_status: 'pending', status: 'solved', ticket_url: 'https://webflow2579.zendesk.com/agent/tickets/1188879' });
      expect(updateTicketStatus).toHaveBeenCalledWith('1188879', {
        status: 'solved',
        expectedStatus: 'pending',
        privateNote: 'Closing after approval.',
        additionalTags: ['resolved'],
        removeTags: undefined,
      });
    });

    it('fails closed when Zendesk is not configured', async () => {
      const { server, handlers } = createServerHarness();
      registerTools(server, () => ({}) as unknown as AirtableClient);
      const result = await handlers.get('app_review_update_ticket_status')?.({
        ticket_id: '1188879',
        status: 'solved',
        status_change: { confirmed: true, expected_status: 'pending' },
      });
      expect(parsePayload(result!)).toMatchObject({ ok: false, error: { code: 'ZENDESK_NOT_CONFIGURED' } });
    });
  });

  describe('app_review_resolve_exception_item', () => {
    it('resolves a row through the client and returns the updated item', async () => {
      const { server, handlers } = createServerHarness();
      const client = {
        resolveExceptionItem: vi.fn().mockResolvedValue({
          exceptionItemId: 'recItem1',
          exceptionStatus: '🔙Withdrawn',
          resolvedInVersionId: 'recV102',
          resolutionNotes: 'Sentry gone in v102.',
          isResolved: true,
        }),
      } as unknown as AirtableClient;
      registerTools(server, () => client);

      const result = await handlers.get('app_review_resolve_exception_item')?.({
        exception_item_id: 'recItem1',
        resolved_in_version_id: 'recV102',
        resolution_notes: 'Sentry gone in v102.',
        resolved_by: 'Micah Johnson',
      });

      expect(client.resolveExceptionItem).toHaveBeenCalledWith('recItem1', {
        resolved_in_version_id: 'recV102',
        resolution_notes: 'Sentry gone in v102.',
        resolved_by: 'Micah Johnson',
      });
      const payload = parsePayload(result!);
      expect(payload.ok).toBe(true);
      expect((payload.data?.exception_item as { isResolved?: boolean }).isResolved).toBe(true);
    });

    it('surfaces client refusals through the standard error envelope', async () => {
      const { server, handlers } = createServerHarness();
      const client = {
        resolveExceptionItem: vi.fn().mockRejectedValue(
          new AirtableClientError('EXCEPTION_ALREADY_DECIDED', 'Row already decided.', 409),
        ),
      } as unknown as AirtableClient;
      registerTools(server, () => client);
      const result = await handlers.get('app_review_resolve_exception_item')?.({
        exception_item_id: 'recItem1',
        resolved_in_version_id: 'recV102',
        resolution_notes: 'x',
      });
      const payload = JSON.parse(result?.content[0]?.text ?? '{}') as { ok: boolean; error?: { code: string; status: number } };
      expect(payload.ok).toBe(false);
      expect(payload.error).toMatchObject({ code: 'EXCEPTION_ALREADY_DECIDED', status: 409 });
    });
  });

  it('renders resolved-in-resubmission rows distinctly in the asset history copy block', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'Optibase', capabilities: 'Hybrid' }),
      listVersionsForAsset: vi.fn().mockResolvedValue([
        { versionId: 'recV99', versionNumber: 99, exceptionItemIds: ['recA', 'recB'], assetExceptionHistoryIds: ['recA', 'recB'] },
        { versionId: 'recV102', versionNumber: 102, exceptionItemIds: [], assetExceptionHistoryIds: ['recA', 'recB'] },
      ]),
      listExceptionItemsByIds: vi.fn().mockResolvedValue([
        { exceptionItemId: 'recA', item: 'Sentry iframes', assetVersionId: 'recV99', exceptionStatus: '🔙Withdrawn', resolvedInVersionId: 'recV102', resolutionNotes: 'Sentry removed in v102', resolvedDatetime: '2026-09-16T21:00:00.000Z', isResolved: true },
        { exceptionItemId: 'recB', item: 'Old request', assetVersionId: 'recV99', exceptionStatus: '🔙Withdrawn', isResolved: false },
      ]),
    } as unknown as AirtableClient;
    registerTools(server, () => client);

    const result = await handlers.get('app_review_list_asset_exceptions')?.({ asset_id: 'recAsset' });
    const payload = parsePayload(result!);
    const block = String(payload.data?.copy_block);
    expect(block).toContain('Sentry iframes [v99 · resolved in v102 2026-09-16]');
    expect(block).toContain('  Resolution: Sentry removed in v102');
    expect(block).toContain('- Old request [v99]');
    expect(block).not.toContain('Old request [v99 · resolved');
  });

  it('lists asset-level exception history across versions with a copy block', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'North Embedded Checkout' }),
      listVersionsForAsset: vi.fn().mockResolvedValue([
        { versionId: 'recV2', versionNumber: 2, exceptionItemIds: ['recItemB'], assetExceptionHistoryIds: ['recItemA', 'recItemB'] },
        { versionId: 'recV1', versionNumber: 1, exceptionItemIds: ['recItemA'], assetExceptionHistoryIds: ['recItemA', 'recItemB'] },
      ]),
      listExceptionItemsByIds: vi.fn().mockResolvedValue([
        {
          exceptionItemId: 'recItemA',
          item: 'Iframe player injection',
          assetVersionId: 'recV1',
          exceptionStatus: '\u2705Approved',
          exceptionType: 'Security',
          decisionNotes: 'Partner-led consideration',
          decisionBy: { id: 'usr1', name: 'Greg Kelly' },
          decisionDatetime: '2026-08-06T19:15:00.000Z',
        },
        {
          exceptionItemId: 'recItemB',
          item: 'Token in URL',
          assetVersionId: 'recV2',
          exceptionStatus: '\ud83c\udd95Requested',
          exceptionType: 'Security',
          requestedDatetime: '2026-08-20T12:00:00.000Z',
        },
      ]),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_list_asset_exceptions')?.({ asset_id: 'recAsset' });
    const payload = parsePayload(result!);

    expect(payload.ok).toBe(true);
    const data = payload.data as {
      app_name: string;
      counts_all_statuses: Record<string, number>;
      exception_items: Array<{ exceptionItemId: string }>;
      copy_block: string;
    };
    expect(data.app_name).toBe('North Embedded Checkout');
    expect(data.exception_items).toHaveLength(2);
    // Deduped union of per-version links + asset history lookup
    const requestedIds = (client.listExceptionItemsByIds as ReturnType<typeof vi.fn>).mock.calls[0][0] as string[];
    expect(new Set(requestedIds)).toEqual(new Set(['recItemA', 'recItemB']));
    expect(data.counts_all_statuses['\u2705Approved']).toBe(1);
    expect(data.copy_block).toContain('North Embedded Checkout');
    expect(data.copy_block).toContain('Iframe player injection');
    expect(data.copy_block).toContain('v1');
    expect(data.copy_block).toContain('Greg Kelly');
    expect(data.copy_block).toContain('Partner-led consideration');
  });

  it('filters asset exception history to one status and resolves version_id to its asset', async () => {
    const { server, handlers } = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({ versionId: 'recV2', assetId: 'recAsset' }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset', appName: 'North Embedded Checkout' }),
      listVersionsForAsset: vi.fn().mockResolvedValue([
        { versionId: 'recV1', versionNumber: 1, exceptionItemIds: ['recItemA', 'recItemB'] },
      ]),
      listExceptionItemsByIds: vi.fn().mockResolvedValue([
        { exceptionItemId: 'recItemA', item: 'Approved thing', assetVersionId: 'recV1', exceptionStatus: '\u2705Approved' },
        { exceptionItemId: 'recItemB', item: 'Denied thing', assetVersionId: 'recV1', exceptionStatus: '\u274cDenied' },
      ]),
    } as unknown as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_list_asset_exceptions')?.({
      version_id: 'recV2',
      status: '\u2705Approved',
    });
    const payload = parsePayload(result!);

    expect(payload.ok).toBe(true);
    const data = payload.data as {
      status_filter: string;
      counts_all_statuses: Record<string, number>;
      exception_items: Array<{ item: string }>;
      copy_block: string;
    };
    expect(client.getVersionById).toHaveBeenCalledWith('recV2');
    expect(data.status_filter).toBe('\u2705Approved');
    expect(data.exception_items).toHaveLength(1);
    expect(data.exception_items[0]?.item).toBe('Approved thing');
    // Counts still reflect the full history so the filter is transparent
    expect(data.counts_all_statuses['\u274cDenied']).toBe(1);
    expect(data.copy_block).not.toContain('Denied thing');
  });

  it('rejects list_asset_exceptions without asset_id or version_id', async () => {
    const { server, handlers } = createServerHarness();
    const client = {} as AirtableClient;

    registerTools(server, () => client);

    const result = await handlers.get('app_review_list_asset_exceptions')?.({});
    const payload = JSON.parse(result!.content[0]?.text ?? '{}') as { ok: boolean; error?: { code: string } };
    expect(payload.ok).toBe(false);
    expect(payload.error?.code).toBe('INVALID_INPUT');
  });

});


describe('review preparation mutation boundary', () => {
  function setup() {
    const harness = createServerHarness();
    const client = {
      getVersionById: vi.fn().mockResolvedValue({ versionId: 'recVersion', assetId: 'recAsset', reviewer: { id: 'usrShea' }, reviewStatus: '🆕Ready for Review' }),
      getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset' }),
      listVersionsForAsset: vi.fn().mockResolvedValue([{ versionId: 'recVersion', assetId: 'recAsset', reviewStatus: '🆕Ready for Review' }]),
      updateVersionReview: vi.fn().mockResolvedValue({ versionId: 'recVersion' }),
      updateAssetMetadata: vi.fn(),
    } as unknown as AirtableClient;
    registerTools(harness.server, () => client);
    return { ...harness, client };
  }

  it.each([{ id: 'usrMicah' }, { id: 'usrShea' }, null])('rejects explicit reviewer writes %j without any mutation', async (reviewer) => {
    const { handlers, client } = setup();
    const result = await handlers.get('app_review_update_version_review')!({ version_id: 'recVersion', reviewer, review_status: '🏃🏾In Review' });
    expect(JSON.parse(result.content[0].text)).toMatchObject({ ok: false, error: { code: 'REVIEWER_ASSIGNMENT_READ_ONLY' } });
    expect(client.updateVersionReview).not.toHaveBeenCalled();
  });

  it.each(['app_review_set_review_status', 'app_review_update_version_review', 'app_review_update_asset_metadata'])('rejects unconfirmed status changes via %s', async (name) => {
    const { handlers, client } = setup();
    const args = name === 'app_review_update_asset_metadata' ? { asset_id: 'recAsset', latest_review_status: '🏃🏾In Review' } : { version_id: 'recVersion', review_status: '🏃🏾In Review' };
    const result = await handlers.get(name)!(args);
    expect(JSON.parse(result.content[0].text)).toMatchObject({ ok: false, error: { code: 'REVIEW_STATUS_CONFIRMATION_REQUIRED' } });
    expect(client.updateVersionReview).not.toHaveBeenCalled();
    expect(client.updateAssetMetadata).not.toHaveBeenCalled();
  });
  it.each(['app_review_set_review_status', 'app_review_update_version_review', 'app_review_update_asset_metadata'])('rejects stale confirmation via %s and accepts current confirmation without assignment', async (name) => {
    const { handlers, client } = setup();
    const args = name === 'app_review_update_asset_metadata' ? { asset_id: 'recAsset', latest_review_status: '🏃🏾In Review' } : { version_id: 'recVersion', review_status: '🏃🏾In Review' };
    const stale = await handlers.get(name)!({ ...args, status_change: { confirmed: true, expected_status: '📤Changes Requested' } });
    expect(JSON.parse(stale.content[0].text)).toMatchObject({ ok: false, error: { code: 'REVIEW_STATUS_CONFLICT' } });
    expect(client.updateVersionReview).not.toHaveBeenCalled();
    const current = await handlers.get(name)!({ ...args, status_change: { confirmed: true, expected_status: '🆕Ready for Review' } });
    expect(parsePayload(current).ok).toBe(true);
    expect(client.updateVersionReview).toHaveBeenCalledExactlyOnceWith('recVersion', { review_status: '🏃🏾In Review' });
  });

  it('routes an approved asset status despite undecided exceptions (gate retired 11/4/2026)', async () => {
    const { handlers, client } = setup();
    vi.mocked(client.getVersionById).mockResolvedValue({ versionId: 'recVersion', assetId: 'recAsset', reviewStatus: '🆕Ready for Review', assetUndecidedExceptions: 1 } as never);
    const result = await handlers.get('app_review_update_asset_metadata')!({ asset_id: 'recAsset', latest_review_status: '✅Approved', status_change: { confirmed: true, expected_status: '🆕Ready for Review' } });
    expect(parsePayload(result).ok).toBe(true);
    expect(client.updateVersionReview).toHaveBeenCalledExactlyOnceWith('recVersion', { review_status: '✅Approved' });
  });

  it('draft feedback writes only feedback and context reads perform no writes', async () => {
    const { handlers, client } = setup();
    client.getReviewContext = vi.fn().mockResolvedValue({ versionId: 'recVersion', reviewer: { id: 'usrShea' }, reviewStatus: '🆕Ready for Review' });
    const context = await handlers.get('app_review_get_review_context')!({ version_id: 'recVersion' });
    expect(parsePayload(context).data?.context).toMatchObject({ reviewer: { id: 'usrShea' }, reviewStatus: '🆕Ready for Review' });
    expect(client.updateVersionReview).not.toHaveBeenCalled();
    await handlers.get('app_review_save_draft_feedback')!({ version_id: 'recVersion', review_feedback: 'Draft review' });
    expect(client.updateVersionReview).toHaveBeenCalledExactlyOnceWith('recVersion', { review_feedback: 'Draft review' });
  });

  it('passes an appended exception note and its author to the client', async () => {
    const { handlers, client } = setup();
    client.updateExceptionItem = vi.fn().mockResolvedValue({ exceptionItemId: 'recItem1' });
    await handlers.get('app_review_update_exception_item')!({
      exception_item_id: 'recItem1',
      append_decision_note: 'New build checked.',
      noted_by: 'Shea Sisco',
    });
    expect(client.updateExceptionItem).toHaveBeenCalledExactlyOnceWith('recItem1', {
      append_decision_note: 'New build checked.',
      noted_by: 'Shea Sisco',
    });
  });

  it('rejects a legacy reassignment at the real Airtable boundary and preserves fields in a draft PATCH', async () => {
    const { server, handlers } = createServerHarness();
    const fields: Record<string, unknown> = {
      [FIELD_IDS.versions.assetLink]: ['recAsset'],
      [FIELD_IDS.versions.assetRecordIdRollup]: ['recAsset'],
      [FIELD_IDS.versions.reviewer]: { id: 'usrShea' },
      [FIELD_IDS.versions.reviewStatus]: '🆕Ready for Review',
    };
    const patches: unknown[] = [];
    const fetchFn = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        const patch = JSON.parse(String(init.body));
        patches.push(patch.records[0].fields);
        Object.assign(fields, patch.records[0].fields);
        return new Response(JSON.stringify({ records: [{ id: 'recVersion', fields }] }));
      }
      if (String(_url).includes('recAsset')) return new Response(JSON.stringify({ id: 'recAsset', fields: { [FIELD_IDS.assets.name]: 'Backpack OS', [FIELD_IDS.assets.capabilities]: 'Data Client v2' } }));
      return new Response(JSON.stringify({ id: 'recVersion', fields }));
    });
    const client = new AirtableClient({ apiKey: 'test-only', fetchFn });
    registerTools(server, () => client);
    const denied = await handlers.get('app_review_update_version_review')!({ version_id: 'recVersion', reviewer: { id: 'usrMicah' }, review_status: '🏃🏾In Review' });
    expect(parsePayload(denied).ok).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
    const saved = await handlers.get('app_review_save_draft_feedback')!({ version_id: 'recVersion', review_feedback: 'Draft only' });
    expect(parsePayload(saved).ok).toBe(true);
    expect(patches).toEqual([{ [FIELD_IDS.versions.reviewFeedback]: 'Draft only' }]);
    expect(fields[FIELD_IDS.versions.reviewer]).toEqual({ id: 'usrShea' });
    expect(fields[FIELD_IDS.versions.reviewStatus]).toBe('🆕Ready for Review');
  });

});

describe('outbound Zendesk tickets', () => {
  const asset = { assetId: 'recAppAsset', appName: 'CMS Smart Sync', creatorEmail: 'dev@example.com', creatorName: 'Dev Person' };
  const version = { versionId: 'recAppVersion', assetId: 'recAppAsset', versionNumber: 3, zendeskTicketId: '1188879' };
  const outbound = () => {
    const createOutboundTicket = vi.fn().mockResolvedValue({ ticketId: '1200001', status: 'open', groupId: 1500002744702, brandId: 35121420416531, requesterId: 555, agentId: 1, publicCommentAuditId: 7, requesterNotified: true, steps: ['created'] });
    const zendesk = { createOutboundTicket, agentTicketUrl: (id: string) => `https://webflow2579.zendesk.com/agent/tickets/${id}`, marketplaceGroupId: 1500002744702 } as unknown as ZendeskClient;
    return { createOutboundTicket, zendesk };
  };

  it('create_ticket resolves the developer email from the asset and sends through the outbound flow', async () => {
    const { server, handlers } = createServerHarness();
    const { createOutboundTicket, zendesk } = outbound();
    const client = { getAssetById: vi.fn().mockResolvedValue(asset) } as unknown as AirtableClient;
    registerTools(server, () => client, () => null, () => zendesk);
    const result = parsePayload((await handlers.get('app_review_create_ticket')!({ asset_id: 'recAppAsset', subject: 'About your app', message: 'Hi Dev,\n\nPlease remove the `<script>` tag.\n\nThanks', confirm_send: true })) as never);
    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({ ticket_id: '1200001', requester_email: 'dev@example.com', requester_email_source: 'airtable', requester_notified: true });
    const input = createOutboundTicket.mock.calls[0]![0] as { requesterEmail: string; publicHtml: string; tags: string[]; externalId: string };
    expect(input.requesterEmail).toBe('dev@example.com');
    expect(input.publicHtml).toContain('<code>&lt;script&gt;</code>');
    expect(input.tags).toEqual(['app_review_mcp_outbound']);
    expect(input.externalId).toMatch(/^app-review-mcp:recAppAsset:[0-9a-f]{24}$/);
  });

  it('create_ticket via version_id returns a next_step and fails closed on guards', async () => {
    const { server, handlers } = createServerHarness();
    const { createOutboundTicket, zendesk } = outbound();
    const client = { getVersionById: vi.fn().mockResolvedValue(version), getAssetById: vi.fn().mockResolvedValue(asset) } as unknown as AirtableClient;
    registerTools(server, () => client, () => null, () => zendesk);
    const ok = parsePayload((await handlers.get('app_review_create_ticket')!({ version_id: 'recAppVersion', subject: 'Hello', message: 'Hi', requester_email: 'other@example.com', confirm_send: true })) as never);
    expect(ok.ok).toBe(true);
    expect(ok.data).toMatchObject({ requester_email: 'other@example.com', requester_email_source: 'override' });
    expect(String(ok.data!.next_step)).toContain('expected_current_ticket_id="1188879"');

    const codes = async (args: Record<string, unknown>) => (parsePayload((await handlers.get('app_review_create_ticket')!(args)) as never) as { error?: { code: string } }).error?.code;
    expect(await codes({ asset_id: 'recAppAsset', subject: 'Hello', message: 'Hi', confirm_send: false })).toBe('SEND_CONFIRMATION_REQUIRED');
    expect(await codes({ asset_id: 'recAppAsset', version_id: 'recAppVersion', subject: 'Hello', message: 'Hi', confirm_send: true })).toBe('ASSET_REFERENCE_REQUIRED');
    expect(createOutboundTicket).toHaveBeenCalledTimes(1);

    const { server: s2, handlers: h2 } = createServerHarness();
    registerTools(s2, () => ({ getAssetById: vi.fn().mockResolvedValue({ ...asset, creatorEmail: undefined }) }) as unknown as AirtableClient, () => null, () => zendesk);
    expect((parsePayload((await h2.get('app_review_create_ticket')!({ asset_id: 'recAppAsset', subject: 'Hello', message: 'Hi', confirm_send: true })) as never) as { error?: { code: string } }).error?.code).toBe('NO_CREATOR_EMAIL');
    const { server: s3, handlers: h3 } = createServerHarness();
    registerTools(s3, () => client);
    expect((parsePayload((await h3.get('app_review_create_ticket')!({ asset_id: 'recAppAsset', subject: 'Hello', message: 'Hi', confirm_send: true })) as never) as { error?: { code: string } }).error?.code).toBe('ZENDESK_NOT_CONFIGURED');
  });

  it('link_version_ticket verifies the ticket against the asset before writing 🧘ZD ID', async () => {
    const summaries: Record<string, unknown> = {
      '1200001': { groupId: 1500002744702, externalId: 'app-review-mcp:recAppAsset:abc', requesterEmail: 'someone@example.com' },
      '1200002': { groupId: 1500002744702, externalId: null, requesterEmail: 'Dev@Example.com' },
      '1200003': { groupId: 46157931219347, externalId: 'app-review-mcp:recAppAsset:abc', requesterEmail: 'dev@example.com' },
      '1200004': { groupId: 1500002744702, externalId: 'app-review-mcp:recOTHER:abc', requesterEmail: 'other@example.com' },
    };
    const setVersionZendeskTicket = vi.fn().mockResolvedValue({ version: { ...version, zendeskTicketId: '1200001' }, previousTicketId: '1188879' });
    const client = { getVersionById: vi.fn().mockResolvedValue(version), getAssetById: vi.fn().mockResolvedValue(asset), setVersionZendeskTicket } as unknown as AirtableClient;
    const zendesk = { marketplaceGroupId: 1500002744702, agentTicketUrl: (id: string) => id, getTicketSummary: vi.fn(async (id: string) => summaries[id]) } as unknown as ZendeskClient;
    const { server, handlers } = createServerHarness();
    registerTools(server, () => client, () => null, () => zendesk);
    const call = async (ticket_id: string, confirm = true) => parsePayload((await handlers.get('app_review_link_version_ticket')!({ version_id: 'recAppVersion', ticket_id, expected_current_ticket_id: '1188879', confirm_replace: confirm })) as never) as { ok: boolean; data?: Record<string, unknown>; error?: { code: string } };
    expect((await call('1200001', false)).error?.code).toBe('REPLACE_CONFIRMATION_REQUIRED');
    expect((await call('1200003')).error?.code).toBe('ZENDESK_TICKET_OUT_OF_SCOPE');
    expect((await call('1200004')).error?.code).toBe('TICKET_CREATOR_MISMATCH');
    expect(setVersionZendeskTicket).not.toHaveBeenCalled();
    const byKey = await call('1200001');
    expect(byKey.ok).toBe(true);
    expect(byKey.data).toMatchObject({ ticket_verified_by: 'external_id', previous_ticket_id: '1188879', changed: true });
    const byEmail = await call('1200002');
    expect(byEmail.data).toMatchObject({ ticket_verified_by: 'requester_email' });
    expect(setVersionZendeskTicket).toHaveBeenCalledWith('recAppVersion', '1200001', '1188879');
  });
});
