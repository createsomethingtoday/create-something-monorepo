import { describe, expect, it, vi } from 'vitest';

import { AirtableClient } from './airtable.js';
import {
  createD1WebhookStateStore,
  processExceptionWebhookPayloads,
  registerExceptionWebhooks,
  verifyAirtableContentMac,
  type AirtableWebhookPayload,
  type ExceptionWebhookProcessorDeps,
  type WebhookLegState,
  type WebhookLegStateStore,
} from './exception-webhook.js';
import type { HoldNoticeRecord, HoldNoticeStore } from './hold-notices.js';
import { ReviewCommentsClientError } from './review-comments.js';
import { FIELD_IDS, TABLE_IDS } from './schema.js';
import { SlackClient } from './slack.js';
import { DEFAULT_MARKETPLACE_GROUP_ID, ZendeskClient } from './zendesk.js';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function memoryStore(
  initial: WebhookLegState | null = null,
): WebhookLegStateStore & {
  state: WebhookLegState | null;
  lockHolder: string | null;
  pending: boolean;
  renewals: number;
  renewLock(token: string, ttlMs: number): Promise<boolean>;
} {
  const box: { state: WebhookLegState | null; lockHolder: string | null; pending: boolean; renewals: number } = {
    state: initial,
    lockHolder: null,
    pending: false,
    renewals: 0,
  };
  return {
    get state() {
      return box.state;
    },
    get lockHolder() {
      return box.lockHolder;
    },
    set lockHolder(value: string | null) {
      box.lockHolder = value;
    },
    get pending() {
      return box.pending;
    },
    set pending(value: boolean) {
      box.pending = value;
    },
    get renewals() {
      return box.renewals;
    },
    async get() {
      return box.state ? (JSON.parse(JSON.stringify(box.state)) as WebhookLegState) : null;
    },
    async put(state) {
      box.state = state;
    },
    async delete() {
      box.state = null;
    },
    async acquireLock(token) {
      if (box.lockHolder !== null) return false;
      box.lockHolder = token;
      return true;
    },
    async renewLock(token) {
      if (box.lockHolder !== token) return false;
      box.renewals += 1;
      return true;
    },
    async releaseLock(token) {
      if (box.lockHolder === token) box.lockHolder = null;
    },
    async markPending() {
      box.pending = true;
    },
    async consumePending() {
      if (!box.pending) return false;
      box.pending = false;
      return true;
    },
  };
}

function baseState(): WebhookLegState {
  return {
    notificationUrl: 'https://worker.example/webhooks/airtable',
    registeredAt: '2026-08-07T00:00:00.000Z',
    webhooks: [
      { id: 'achVersions', tableId: TABLE_IDS.assetVersions, macSecretBase64: btoa('secret-a'), cursor: 1 },
      { id: 'achItems', tableId: TABLE_IDS.exceptions, macSecretBase64: btoa('secret-b'), cursor: 1 },
    ],
  };
}

const V = FIELD_IDS.versions;

function versionRecordResponse(overrides: Record<string, unknown> = {}) {
  return jsonResponse({
    id: 'recVersion1',
    fields: {
      [V.name]: 'Example App v3',
      [V.creatorName]: 'Acme Labs',
      [V.reviewStatus]: '⏸️On Hold',
      [V.exceptionStatus]: '🆕Requested',
      [V.exceptionType]: 'Custom Code',
      [V.exceptionRationale]: 'Needs execCommand for Designer paste.',
      [V.reviewFeedback]: 'Blocking: custom code injection.',
      [V.submissionSlackTs]: '1700000000.000100',
      [V.submissionSlackChannel]: 'C04DDRJ5VGT',
      ...overrides,
    },
  });
}

/**
 * Fetch stub routing the three surfaces the processor touches: the Airtable
 * webhook payloads API, the Airtable records API, and Slack chat.postMessage.
 */
function buildFetchStub(options: {
  payloadsByWebhook: Record<string, AirtableWebhookPayload[]>;
  versionResponse?: () => Response;
  itemResponse?: () => Response;
  assetResponse?: () => Response;
  ticketResponse?: () => Response;
}) {
  const slackCalls: Array<Record<string, unknown>> = [];
  const airtableWrites: Array<{ url: string; body: Record<string, unknown> }> = [];
  const zendeskCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
  let slackCounter = 0;

  const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);

    if (url.startsWith('https://slack.com/api/chat.postMessage')) {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      slackCalls.push(body);
      slackCounter += 1;
      return jsonResponse({ ok: true, ts: `1786000000.00${slackCounter}`, channel: body.channel });
    }

    const payloadsMatch = url.match(/webhooks\/(ach\w+)\/payloads\?cursor=(\d+)/);
    if (payloadsMatch) {
      const [, webhookId, cursor] = payloadsMatch;
      const start = Math.max(0, Number(cursor) - 1);
      const limit = Number(new URL(url).searchParams.get('limit') ?? 50);
      const available = options.payloadsByWebhook[webhookId] ?? [];
      const payloads = available.slice(start, start + limit);
      const nextCursor = Number(cursor) + payloads.length;
      return jsonResponse({
        payloads,
        cursor: nextCursor,
        mightHaveMore: start + payloads.length < available.length,
      });
    }

    if (url.includes(`/${encodeURIComponent(TABLE_IDS.assetVersions)}/recVersion1`)) {
      return (options.versionResponse ?? versionRecordResponse)();
    }
    if (url.includes(`/${encodeURIComponent(TABLE_IDS.exceptions)}/recItem1`)) {
      return (options.itemResponse ?? (() => jsonResponse({ id: 'recItem1', fields: {} })))();
    }

    if (url.includes(`/${encodeURIComponent(TABLE_IDS.assets)}/recAsset1`)) {
      return (options.assetResponse ?? (() => jsonResponse({ id: 'recAsset1', fields: {} })))();
    }

    if (url.includes('.zendesk.com/api/v2/tickets/') && (init?.method ?? 'GET') === 'GET') {
      return (options.ticketResponse ?? (() => jsonResponse({ ticket: {} })))();
    }

    if (url.includes('.zendesk.com/api/v2/tickets/') && init?.method === 'PUT') {
      zendeskCalls.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      return jsonResponse({ audit: { id: 9001 }, ticket: { status: 'open' } });
    }

    if (init?.method === 'PATCH' || init?.method === 'POST') {
      airtableWrites.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      return jsonResponse({ records: [{ id: 'recWritten', fields: {} }] });
    }

    throw new Error(`Unexpected fetch: ${url}`);
  });

  return { fetchFn, slackCalls, airtableWrites, zendeskCalls };
}

function buildDeps(
  fetchFn: typeof fetch,
  store: WebhookLegStateStore,
  extras: Partial<Pick<ExceptionWebhookProcessorDeps, 'zendesk' | 'holdNotices' | 'holdComments' | 'ticketAccountCc'>> = {},
): ExceptionWebhookProcessorDeps {
  return {
    airtable: new AirtableClient({ apiKey: 'at-token', fetchFn }),
    slack: new SlackClient({ token: 'xoxb-test', fetchFn }),
    store,
    webhookApi: { fetchFn, apiKey: 'at-token', baseId: 'appMoIgXMTTTNIc3p' },
    exceptionChannelId: 'C0BN54FQU84',
    versionViewUrlBase: 'https://airtable.com/appMoIgXMTTTNIc3p/tblHxZ2hgSFLZxsZu/viwM48eXQT4Mxc4Ak/',
    kb: null,
    ...extras,
  };
}

function memoryHoldNotices(): HoldNoticeStore & { records: Map<string, HoldNoticeRecord> } {
  const records = new Map<string, HoldNoticeRecord>();
  return {
    records,
    async get(versionId) {
      return records.get(versionId) ?? null;
    },
    async put(versionId, record) {
      records.set(versionId, record);
    },
    async list() {
      return [...records.entries()].map(([versionId, record]) => ({ versionId, ...record }));
    },
  };
}

describe('verifyAirtableContentMac', () => {
  it('accepts a valid signature and rejects tampering', async () => {
    const secret = btoa('mac-secret');
    const body = JSON.stringify({ base: { id: 'app1' }, webhook: { id: 'ach1' } });

    const secretBytes = Uint8Array.from(atob(secret), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
    const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');

    expect(await verifyAirtableContentMac(secret, body, `hmac-sha256=${hex}`)).toBe(true);
    expect(await verifyAirtableContentMac(secret, `${body} `, `hmac-sha256=${hex}`)).toBe(false);
    expect(await verifyAirtableContentMac(secret, body, null)).toBe(false);
    expect(await verifyAirtableContentMac(secret, body, 'hmac-sha256=deadbeef')).toBe(false);
  });
});

describe('registerExceptionWebhooks', () => {
  it('creates one scoped webhook per table with field watches', async () => {
    const created: Array<Record<string, unknown>> = [];
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      created.push(body);
      return jsonResponse({ id: `ach${created.length}`, macSecretBase64: btoa(`s${created.length}`) });
    });

    const state = await registerExceptionWebhooks(
      { fetchFn: fetchFn as unknown as typeof fetch, apiKey: 'at', baseId: 'appMoIgXMTTTNIc3p' },
      'https://worker.example/webhooks/airtable',
    );

    expect(state.webhooks).toHaveLength(2);
    expect(state.webhooks.map((w) => w.tableId)).toEqual([TABLE_IDS.assetVersions, TABLE_IDS.exceptions]);
    expect(state.webhooks.every((w) => w.cursor === 1)).toBe(true);

    const specs = created.map(
      (b) => (b.specification as { options: { filters: Record<string, unknown> } }).options.filters,
    );
    expect(specs[0]).toMatchObject({
      recordChangeScope: TABLE_IDS.assetVersions,
      watchDataInFieldIds: [V.exceptionStatus, V.holdReason, V.zendeskTicketId],
    });
    expect(specs[1]).toMatchObject({
      recordChangeScope: TABLE_IDS.exceptions,
      watchDataInFieldIds: [FIELD_IDS.exceptions.status],
    });
    expect(created.every((b) => b.notificationUrl === 'https://worker.example/webhooks/airtable')).toBe(true);
  });

  it('rolls back subscriptions created before a later registration fails', async () => {
    const calls: Array<{ method: string; url: string }> = [];
    let createCount = 0;
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = String(init?.method ?? 'GET');
      calls.push({ method, url });
      if (method === 'POST') {
        createCount += 1;
        if (createCount === 1) {
          return jsonResponse({ id: 'achCreatedBeforeFailure', macSecretBase64: btoa('secret') });
        }
        return new Response('registration failed', { status: 500 });
      }
      if (method === 'DELETE') return jsonResponse({});
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    await expect(
      registerExceptionWebhooks(
        { fetchFn: fetchFn as unknown as typeof fetch, apiKey: 'at', baseId: 'appMoIgXMTTTNIc3p' },
        'https://worker.example/webhooks/airtable',
      ),
    ).rejects.toThrow('registration failed');

    expect(calls).toContainEqual({
      method: 'DELETE',
      url: 'https://api.airtable.com/v0/bases/appMoIgXMTTTNIc3p/webhooks/achCreatedBeforeFailure',
    });
  });
});

describe('processExceptionWebhookPayloads', () => {
  it('roots the thread on 🆕Requested, writes the TS back, and stamps the UI actor', async () => {
    const payload: AirtableWebhookPayload = {
      actionMetadata: { source: 'client', sourceMetadata: { user: { id: 'usr1', email: 'shea@webflow.com', name: 'Shea' } } },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: { current: { cellValuesByFieldId: { [V.exceptionStatus]: { id: 'sel', name: '🆕Requested' } } } },
          },
        },
      },
    };
    const { fetchFn, slackCalls, airtableWrites } = buildFetchStub({ payloadsByWebhook: { achVersions: [payload] } });
    const store = memoryStore(baseState());
    const result = await processExceptionWebhookPayloads(buildDeps(fetchFn as unknown as typeof fetch, store));

    expect(result.errors).toEqual([]);
    // Root post + review-feedback reply, both in the exception channel.
    expect(slackCalls[0]).toMatchObject({ channel: 'C0BN54FQU84' });
    expect(String(slackCalls[0]?.text)).toContain('Exception Requested');
    expect(String(slackCalls[0]?.text)).toContain('Example App v3');
    expect(slackCalls[1]).toMatchObject({ channel: 'C0BN54FQU84', thread_ts: '1786000000.001' });
    expect(String(slackCalls[1]?.text)).toContain('review feedback');

    // TS write-back + requested-by stamp.
    const writtenFields = airtableWrites.map((w) => (w.body.records as Array<{ fields: Record<string, unknown> }>)[0]!.fields);
    expect(writtenFields.some((f) => f[V.exceptionSlackTs] === '1786000000.001')).toBe(true);
    expect(writtenFields.some((f) => JSON.stringify(f[V.exceptionRequestedBy]) === JSON.stringify({ email: 'shea@webflow.com' }))).toBe(true);

    // Cursor advanced and persisted.
    expect(store.state?.webhooks.find((w) => w.id === 'achVersions')?.cursor).toBe(2);
    expect(store.renewals).toBeGreaterThan(0);
  });

  it('keeps the cursor retryable when payload processing fails', async () => {
    const payload: AirtableWebhookPayload = {
      actionMetadata: { source: 'client' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: {
              current: {
                cellValuesByFieldId: {
                  [V.exceptionStatus]: { id: 'sel', name: '🆕Requested' },
                },
              },
            },
          },
        },
      },
    };
    const stub = buildFetchStub({ payloadsByWebhook: { achVersions: [payload] } });
    const failingSlackFetch: typeof fetch = async (input, init) => {
      if (String(input).startsWith('https://slack.com/api/chat.postMessage')) {
        throw new Error('temporary Slack failure');
      }
      return (stub.fetchFn as unknown as typeof fetch)(input, init);
    };
    const store = memoryStore(baseState());

    const result = await processExceptionWebhookPayloads(buildDeps(failingSlackFetch, store));

    expect(result.errors.some((error) => error.includes('temporary Slack failure'))).toBe(true);
    expect(store.state?.webhooks.find((w) => w.id === 'achVersions')?.cursor).toBe(1);
  });

  it('does not repeat successful side effects within a retried payload', async () => {
    const payload: AirtableWebhookPayload = {
      actionMetadata: { source: 'client' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: {
              current: {
                cellValuesByFieldId: {
                  [V.exceptionStatus]: { id: 'sel', name: '🆕Requested' },
                },
              },
            },
          },
        },
      },
    };
    const stub = buildFetchStub({ payloadsByWebhook: { achVersions: [payload] } });
    let slackAttempts = 0;
    let successfulSlackCalls = 0;
    const failFeedbackOnce: typeof fetch = async (input, init) => {
      if (String(input).startsWith('https://slack.com/api/chat.postMessage')) {
        slackAttempts += 1;
        if (slackAttempts === 2) throw new Error('feedback reply failed');
        successfulSlackCalls += 1;
      }
      return (stub.fetchFn as unknown as typeof fetch)(input, init);
    };
    const store = memoryStore(baseState());
    const deps = buildDeps(failFeedbackOnce, store);

    const first = await processExceptionWebhookPayloads(deps);
    expect(first.errors.some((error) => error.includes('feedback reply failed'))).toBe(true);
    expect(store.state?.webhooks.find((webhook) => webhook.id === 'achVersions')?.cursor).toBe(1);

    const second = await processExceptionWebhookPayloads(deps);
    expect(second.errors).toEqual([]);
    expect(store.state?.webhooks.find((webhook) => webhook.id === 'achVersions')?.cursor).toBe(2);
    expect(successfulSlackCalls).toBe(2);
    const slackTsWrites = stub.airtableWrites.filter((write) =>
      JSON.stringify(write.body).includes(V.exceptionSlackTs),
    );
    expect(slackTsWrites).toHaveLength(1);
  });

  it('aborts when a post-operation lease renewal query throws', async () => {
    const payload: AirtableWebhookPayload = {
      actionMetadata: { source: 'client' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: {
              current: {
                cellValuesByFieldId: {
                  [V.exceptionStatus]: { id: 'sel', name: '🆕Requested' },
                },
              },
            },
          },
        },
      },
    };
    const stub = buildFetchStub({ payloadsByWebhook: { achVersions: [payload] } });
    let slackSucceeded = false;
    const fetchFn: typeof fetch = async (input, init) => {
      const response = await (stub.fetchFn as unknown as typeof fetch)(input, init);
      if (String(input).startsWith('https://slack.com/api/chat.postMessage')) slackSucceeded = true;
      return response;
    };
    const store = memoryStore(baseState());
    const renew = store.renewLock.bind(store);
    store.renewLock = async (token, ttlMs) => {
      if (slackSucceeded) throw new Error('D1 renewal unavailable');
      return renew(token, ttlMs);
    };

    await expect(
      processExceptionWebhookPayloads(buildDeps(fetchFn, store)),
    ).rejects.toThrow('Webhook processing lease was lost');
    expect(stub.slackCalls).toHaveLength(1);
    expect(store.state?.webhooks.find((webhook) => webhook.id === 'achVersions')?.cursor).toBe(1);
  });

  it('rethrows a lost lease from the optional submission-thread reply', async () => {
    const payload: AirtableWebhookPayload = {
      actionMetadata: { source: 'publicApi' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: {
              current: {
                cellValuesByFieldId: {
                  [V.exceptionStatus]: { id: 'sel', name: '✅Approved' },
                },
              },
            },
          },
        },
      },
    };
    const stub = buildFetchStub({
      payloadsByWebhook: { achVersions: [payload] },
      versionResponse: () => versionRecordResponse({
        [V.exceptionStatus]: '✅Approved',
        [V.exceptionSlackTs]: '1785000000.000200',
      }),
    });
    let submissionReplyPosted = false;
    const fetchFn: typeof fetch = async (input, init) => {
      const response = await (stub.fetchFn as unknown as typeof fetch)(input, init);
      if (String(input).startsWith('https://slack.com/api/chat.postMessage')) {
        const body = JSON.parse(String(init?.body)) as { channel?: string };
        if (body.channel === 'C04DDRJ5VGT') submissionReplyPosted = true;
      }
      return response;
    };
    const store = memoryStore(baseState());
    const renew = store.renewLock.bind(store);
    store.renewLock = async (token, ttlMs) => {
      if (submissionReplyPosted) return false;
      return renew(token, ttlMs);
    };

    await expect(
      processExceptionWebhookPayloads(buildDeps(fetchFn, store)),
    ).rejects.toThrow('Webhook processing lease was lost');
    expect(store.state?.webhooks.find((webhook) => webhook.id === 'achVersions')?.cursor).toBe(1);
  });

  it('revalidates the lease when an optional submission-thread reply rejects', async () => {
    const payload: AirtableWebhookPayload = {
      actionMetadata: { source: 'publicApi' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: {
              current: {
                cellValuesByFieldId: {
                  [V.exceptionStatus]: { id: 'sel', name: '✅Approved' },
                },
              },
            },
          },
        },
      },
    };
    const stub = buildFetchStub({
      payloadsByWebhook: { achVersions: [payload] },
      versionResponse: () => versionRecordResponse({
        [V.exceptionStatus]: '✅Approved',
        [V.exceptionSlackTs]: '1785000000.000200',
      }),
    });
    let submissionReplyRejected = false;
    const fetchFn: typeof fetch = async (input, init) => {
      if (String(input).startsWith('https://slack.com/api/chat.postMessage')) {
        const body = JSON.parse(String(init?.body)) as { channel?: string };
        if (body.channel === 'C04DDRJ5VGT') {
          submissionReplyRejected = true;
          throw new Error('late Slack failure');
        }
      }
      return (stub.fetchFn as unknown as typeof fetch)(input, init);
    };
    const store = memoryStore(baseState());
    const renew = store.renewLock.bind(store);
    store.renewLock = async (token, ttlMs) => {
      if (submissionReplyRejected) return false;
      return renew(token, ttlMs);
    };

    await expect(
      processExceptionWebhookPayloads(buildDeps(fetchFn, store)),
    ).rejects.toThrow('Webhook processing lease was lost');
    expect(store.state?.webhooks.find((webhook) => webhook.id === 'achVersions')?.cursor).toBe(1);
  });

  it('checkpoints successful payloads before retrying a later payload', async () => {
    const underReviewPayload: AirtableWebhookPayload = {
      actionMetadata: { source: 'client' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: {
              current: {
                cellValuesByFieldId: {
                  [V.exceptionStatus]: { id: 'sel', name: '👀Under Review' },
                },
              },
            },
          },
        },
      },
    };
    const stub = buildFetchStub({
      payloadsByWebhook: { achVersions: [underReviewPayload, underReviewPayload] },
      versionResponse: () => versionRecordResponse({
        [V.exceptionStatus]: '👀Under Review',
        [V.exceptionSlackTs]: '1785000000.000500',
      }),
    });
    let slackAttempts = 0;
    let successfulSlackCalls = 0;
    const failSecondSlackCallOnce: typeof fetch = async (input, init) => {
      if (String(input).startsWith('https://slack.com/api/chat.postMessage')) {
        slackAttempts += 1;
        if (slackAttempts === 2) throw new Error('second payload failed');
        successfulSlackCalls += 1;
      }
      return (stub.fetchFn as unknown as typeof fetch)(input, init);
    };
    const store = memoryStore(baseState());
    const deps = buildDeps(failSecondSlackCallOnce, store);

    const first = await processExceptionWebhookPayloads(deps);
    expect(first.errors.some((error) => error.includes('second payload failed'))).toBe(true);
    expect(store.state?.webhooks.find((webhook) => webhook.id === 'achVersions')?.cursor).toBe(2);

    const second = await processExceptionWebhookPayloads(deps);
    expect(second.errors).toEqual([]);
    expect(store.state?.webhooks.find((webhook) => webhook.id === 'achVersions')?.cursor).toBe(3);
    expect(successfulSlackCalls).toBe(2);
  });

  it('dead-letters a deterministic payload failure after bounded retries', async () => {
    const payload: AirtableWebhookPayload = {
      actionMetadata: { source: 'client' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: {
              current: {
                cellValuesByFieldId: {
                  [V.exceptionStatus]: { id: 'sel', name: '🆕Requested' },
                },
              },
            },
          },
        },
      },
    };
    const laterPayload: AirtableWebhookPayload = {
      actionMetadata: { source: 'client' },
      changedTablesById: {},
    };
    const stub = buildFetchStub({ payloadsByWebhook: { achVersions: [payload, laterPayload] } });
    const alwaysFailingSlack: typeof fetch = async (input, init) => {
      if (String(input).startsWith('https://slack.com/api/chat.postMessage')) {
        throw new Error('deterministic Slack failure');
      }
      return (stub.fetchFn as unknown as typeof fetch)(input, init);
    };
    const store = memoryStore(baseState());
    const deps = buildDeps(alwaysFailingSlack, store);

    await processExceptionWebhookPayloads(deps);
    await processExceptionWebhookPayloads(deps);
    const third = await processExceptionWebhookPayloads(deps);

    const state = store.state as WebhookLegState & {
      failedPayloads?: Array<{ webhookId: string; cursor: number; attempts: number }>;
    };
    expect(third.actions).toContain('dead-lettered achVersions cursor 1 after 3 attempts');
    expect(state.webhooks.find((webhook) => webhook.id === 'achVersions')?.cursor).toBe(3);
    expect(state.failedPayloads).toMatchObject([
      { webhookId: 'achVersions', cursor: 1, attempts: 3 },
    ]);
  });

  it('processes exception status and hold reason from the same version change', async () => {
    const payload: AirtableWebhookPayload = {
      actionMetadata: { source: 'client', sourceMetadata: { user: { id: 'usr1', name: 'Shea' } } },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: {
              current: {
                cellValuesByFieldId: {
                  [V.exceptionStatus]: { id: 'sel', name: '👀Under Review' },
                  [V.holdReason]: { id: 'hold', name: 'Pending Exception Decision' },
                },
              },
            },
          },
        },
      },
    };
    const { fetchFn, slackCalls } = buildFetchStub({
      payloadsByWebhook: { achVersions: [payload] },
      versionResponse: () => versionRecordResponse({
        [V.exceptionStatus]: '👀Under Review',
        [V.holdReason]: 'Pending Exception Decision',
        [V.exceptionSlackTs]: '1785000000.000500',
      }),
    });
    const store = memoryStore(baseState());

    const result = await processExceptionWebhookPayloads(buildDeps(fetchFn as unknown as typeof fetch, store));

    expect(result.errors).toEqual([]);
    expect(result.actions).toContain('under-review recVersion1');
    expect(result.actions).toContain('hold recVersion1');
    expect(slackCalls.some((call) => String(call.text).includes('under review'))).toBe(true);
    expect(slackCalls.some((call) => String(call.text).includes('Hold reason set'))).toBe(true);
  });

  it('replies with the decision, posts into the submission thread, and never stamps API-sourced payloads', async () => {
    const payload: AirtableWebhookPayload = {
      actionMetadata: { source: 'publicApi', sourceMetadata: { user: { id: 'usrPat', email: 'pat-owner@webflow.com' } } },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: { current: { cellValuesByFieldId: { [V.exceptionStatus]: { id: 'sel', name: '✅Approved' } } } },
          },
        },
      },
    };
    const { fetchFn, slackCalls, airtableWrites } = buildFetchStub({
      payloadsByWebhook: { achVersions: [payload] },
      versionResponse: () =>
        versionRecordResponse({
          [V.exceptionStatus]: '✅Approved',
          [V.exceptionDecisionNotes]: 'Approved for Designer paste only.',
          [V.exceptionSlackTs]: '1785000000.000200',
        }),
    });
    const store = memoryStore(baseState());
    const result = await processExceptionWebhookPayloads(buildDeps(fetchFn as unknown as typeof fetch, store));

    expect(result.errors).toEqual([]);
    // Thread reply carries the exception-only caveat.
    const threadReply = slackCalls.find((c) => c.thread_ts === '1785000000.000200' && c.channel === 'C0BN54FQU84');
    expect(String(threadReply?.text)).toContain('Exception APPROVED');
    expect(String(threadReply?.text)).toContain('approves the exception only');
    // Submission-thread reply lands on 🔔Slack TS in the submission channel.
    const submissionReply = slackCalls.find((c) => c.channel === 'C04DDRJ5VGT');
    expect(submissionReply).toMatchObject({ thread_ts: '1700000000.000100' });
    expect(String(submissionReply?.text)).toContain('Exception decision');
    // No actor stamp for publicApi payloads (would attribute the PAT owner).
    const stamped = airtableWrites.some((w) =>
      JSON.stringify(w.body).includes('pat-owner@webflow.com'),
    );
    expect(stamped).toBe(false);
  });

  it('narrates per-item decisions into the version thread and stamps the item actor', async () => {
    const payload: AirtableWebhookPayload = {
      actionMetadata: { source: 'client', sourceMetadata: { user: { id: 'usr2', email: 'greg@webflow.com', name: 'Greg' } } },
      changedTablesById: {
        [TABLE_IDS.exceptions]: {
          changedRecordsById: {
            recItem1: { current: { cellValuesByFieldId: { [FIELD_IDS.exceptions.status]: { id: 'sel', name: '❌Denied' } } } },
          },
        },
      },
    };
    const E = FIELD_IDS.exceptions;
    const { fetchFn, slackCalls, airtableWrites } = buildFetchStub({
      payloadsByWebhook: { achItems: [payload] },
      itemResponse: () =>
        jsonResponse({
          id: 'recItem1',
          fields: {
            [E.item]: 'Undisclosed data collection',
            [E.status]: '❌Denied',
            [E.decisionNotes]: 'Must be removed before resubmission.',
            [E.assetVersionLink]: ['recVersion1'],
          },
        }),
      versionResponse: () => versionRecordResponse({ [V.exceptionSlackTs]: '1785000000.000300' }),
    });
    const store = memoryStore(baseState());
    const result = await processExceptionWebhookPayloads(buildDeps(fetchFn as unknown as typeof fetch, store));

    expect(result.errors).toEqual([]);
    const reply = slackCalls.find((c) => c.thread_ts === '1785000000.000300');
    expect(String(reply?.text)).toContain('Exception item *DENIED*');
    expect(String(reply?.text)).toContain('Undisclosed data collection');
    const stamps = airtableWrites.filter((w) => w.url.includes(encodeURIComponent(TABLE_IDS.exceptions)));
    expect(JSON.stringify(stamps)).toContain('greg@webflow.com');
  });

  it('skips hold narration when no thread exists and surfaces missing state', async () => {
    const holdPayload: AirtableWebhookPayload = {
      actionMetadata: { source: 'client' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: {
              current: { cellValuesByFieldId: { [V.holdReason]: { id: 'sel', name: 'Pending Exception Decision' } } },
            },
          },
        },
      },
    };
    const { fetchFn, slackCalls } = buildFetchStub({
      payloadsByWebhook: { achVersions: [holdPayload] },
      versionResponse: () => versionRecordResponse({ [V.exceptionSlackTs]: undefined }),
    });
    const store = memoryStore(baseState());
    const result = await processExceptionWebhookPayloads(buildDeps(fetchFn as unknown as typeof fetch, store));
    expect(result.errors).toEqual([]);
    expect(slackCalls).toHaveLength(0);

    const emptyStore = memoryStore(null);
    const missing = await processExceptionWebhookPayloads(buildDeps(fetchFn as unknown as typeof fetch, emptyStore));
    expect(missing.errors[0]).toContain('No webhook state');
  });

  it('narrates a resolved-in-resubmission row as resolved, not withdrawn', async () => {
    const payload: AirtableWebhookPayload = {
      actionMetadata: { source: 'publicApi' },
      changedTablesById: {
        [TABLE_IDS.exceptions]: {
          changedRecordsById: {
            recItem1: { current: { cellValuesByFieldId: { [FIELD_IDS.exceptions.status]: { id: 'sel', name: '🔙Withdrawn' } } } },
          },
        },
      },
    };
    const E = FIELD_IDS.exceptions;
    const { fetchFn, slackCalls } = buildFetchStub({
      payloadsByWebhook: { achItems: [payload] },
      itemResponse: () =>
        jsonResponse({
          id: 'recItem1',
          fields: {
            [E.item]: 'Sentry hidden iframes',
            [E.status]: '🔙Withdrawn',
            [E.assetVersionLink]: ['recVersion1'],
            [E.resolvedInVersionLink]: ['recV102'],
            [E.resolutionNotes]: 'Sentry removed; no iframe creation in v102.',
          },
        }),
      versionResponse: () => versionRecordResponse({ [V.exceptionSlackTs]: '1785000000.000700' }),
    });
    const store = memoryStore(baseState());
    const result = await processExceptionWebhookPayloads(buildDeps(fetchFn as unknown as typeof fetch, store));

    expect(result.errors).toEqual([]);
    const reply = slackCalls.find((c) => c.thread_ts === '1785000000.000700');
    expect(String(reply?.text)).toContain('resolved in resubmission');
    expect(String(reply?.text)).toContain('Sentry hidden iframes');
    expect(String(reply?.text)).toContain('Sentry removed; no iframe creation in v102.');
    expect(String(reply?.text)).not.toContain('*withdrawn*');
    expect(result.actions).toContain('item resolved recItem1');
  });

  it('sends the developer a public hold notice on Pending Exception Decision, without needing a Slack thread', async () => {
    const holdPayload: AirtableWebhookPayload = {
      actionMetadata: { source: 'automation' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: {
              current: { cellValuesByFieldId: { [V.holdReason]: { id: 'sel', name: 'Pending Exception Decision' } } },
            },
          },
        },
      },
    };
    const { fetchFn, slackCalls, zendeskCalls } = buildFetchStub({
      payloadsByWebhook: { achVersions: [holdPayload] },
      versionResponse: () =>
        versionRecordResponse({
          [V.exceptionSlackTs]: undefined,
          [V.reviewStatus]: '⏸️On Hold',
          [V.holdReason]: 'Pending Exception Decision',
          [V.zendeskTicketId]: '1178490',
          [V.versionNumber]: 5,
          [V.name]: 'Awesome Popups v5',
          [V.creatorName]: 'Flowout',
        }),
    });
    const store = memoryStore(baseState());
    const holdNotices = memoryHoldNotices();
    const zendesk = new ZendeskClient({ subdomain: 'webflow2579', email: 'bot@webflow.com', apiToken: 'zd', fetchFn: fetchFn as unknown as typeof fetch });

    const result = await processExceptionWebhookPayloads(
      buildDeps(fetchFn as unknown as typeof fetch, store, { zendesk, holdNotices }),
    );

    expect(result.errors).toEqual([]);
    expect(result.actions).toContain('hold-notice recVersion1 ticket 1178490');
    expect(zendeskCalls).toHaveLength(1);
    expect(zendeskCalls[0]?.url).toContain('/tickets/1178490.json');
    const comment = (zendeskCalls[0]?.body as { ticket: { comment: { html_body: string; public: boolean } } }).ticket.comment;
    expect(comment.public).toBe(true);
    expect(comment.html_body).toContain('Awesome Popups');
    expect(comment.html_body).toContain('nothing you need to do');
    expect(comment.html_body).toContain('Webflow Marketplace Team');
    // No Slack thread exists, and none is created for a hold notice.
    expect(slackCalls).toHaveLength(0);
    // The notice is recorded so the reminder sweep can pace follow-ups.
    expect(holdNotices.records.get('recVersion1')).toMatchObject({ ticketId: '1178490', reminders: 0 });
    expect(holdNotices.records.get('recVersion1')?.noticeAt).toBeTruthy();
  });

  it('does not repeat the developer hold notice for a version that already has one', async () => {
    const holdPayload: AirtableWebhookPayload = {
      actionMetadata: { source: 'automation' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: {
              current: { cellValuesByFieldId: { [V.holdReason]: { id: 'sel', name: 'Pending Exception Decision' } } },
            },
          },
        },
      },
    };
    const { fetchFn, zendeskCalls } = buildFetchStub({
      payloadsByWebhook: { achVersions: [holdPayload] },
      versionResponse: () =>
        versionRecordResponse({ [V.exceptionSlackTs]: undefined, [V.reviewStatus]: '⏸️On Hold', [V.zendeskTicketId]: '1178490' }),
    });
    const store = memoryStore(baseState());
    const holdNotices = memoryHoldNotices();
    await holdNotices.put('recVersion1', { ticketId: '1178490', noticeAt: '2026-09-01T00:00:00.000Z', reminders: 0 });
    const zendesk = new ZendeskClient({ subdomain: 'webflow2579', email: 'bot@webflow.com', apiToken: 'zd', fetchFn: fetchFn as unknown as typeof fetch });

    const result = await processExceptionWebhookPayloads(
      buildDeps(fetchFn as unknown as typeof fetch, store, { zendesk, holdNotices }),
    );
    expect(result.errors).toEqual([]);
    expect(zendeskCalls).toHaveLength(0);
    expect(result.actions).toContain('hold-notice recVersion1 already-sent');
  });

  it('skips the developer hold notice for other hold reasons and when no ticket is linked', async () => {
    const mk = (reason: string): AirtableWebhookPayload => ({
      actionMetadata: { source: 'client' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: { current: { cellValuesByFieldId: { [V.holdReason]: { id: 'sel', name: reason } } } },
          },
        },
      },
    });
    const holdNotices = memoryHoldNotices();

    const a = buildFetchStub({
      payloadsByWebhook: { achVersions: [mk('Awaiting Creator Response')] },
      versionResponse: () => versionRecordResponse({ [V.exceptionSlackTs]: undefined, [V.zendeskTicketId]: '1178490' }),
    });
    const zendeskA = new ZendeskClient({ subdomain: 'x', email: 'e', apiToken: 't', fetchFn: a.fetchFn as unknown as typeof fetch });
    await processExceptionWebhookPayloads(buildDeps(a.fetchFn as unknown as typeof fetch, memoryStore(baseState()), { zendesk: zendeskA, holdNotices }));
    expect(a.zendeskCalls).toHaveLength(0);

    const b = buildFetchStub({
      payloadsByWebhook: { achVersions: [mk('Pending Exception Decision')] },
      versionResponse: () => versionRecordResponse({ [V.exceptionSlackTs]: undefined, [V.zendeskTicketId]: undefined }),
    });
    const zendeskB = new ZendeskClient({ subdomain: 'x', email: 'e', apiToken: 't', fetchFn: b.fetchFn as unknown as typeof fetch });
    const result = await processExceptionWebhookPayloads(buildDeps(b.fetchFn as unknown as typeof fetch, memoryStore(baseState()), { zendesk: zendeskB, holdNotices }));
    expect(b.zendeskCalls).toHaveLength(0);
    // Race: the hold fires before the Zap writes the ticket ID back onto the version
    // (Awesome Popups v6, 9/17: version 06:12:06, ticket 06:12:25). Record a pending
    // notice so the sweep completes it once the ticket exists.
    expect(result.actions).toContain('hold-notice recVersion1 pending: no ticket yet');
    expect(holdNotices.records.get('recVersion1')).toMatchObject({ ticketId: null, noticeAt: null, reminders: 0 });
    expect(holdNotices.records.get('recVersion1')?.pendingSince).toBeTruthy();
  });

  it('sends the hold notice on the comment thread for a version with no ticket when the comment route is on', async () => {
    const holdPayload: AirtableWebhookPayload = {
      actionMetadata: { source: 'client' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: { current: { cellValuesByFieldId: { [V.holdReason]: { id: 'sel', name: 'Pending Exception Decision' } } } },
          },
        },
      },
    };
    const run = async (release: ReturnType<typeof vi.fn>) => {
      const { fetchFn, zendeskCalls } = buildFetchStub({
        payloadsByWebhook: { achVersions: [holdPayload] },
        versionResponse: () =>
          versionRecordResponse({ [V.exceptionSlackTs]: undefined, [V.zendeskTicketId]: undefined, [V.versionNumber]: 6, [V.creatorName]: 'Flowout' }),
      });
      const holdNotices = memoryHoldNotices();
      const add = vi.fn(async (_version: string, _actor: string, input: { body: string }) => ({ id: 'c1', editedAt: null, visibility: 'draft', body: input.body }));
      const zendesk = new ZendeskClient({ subdomain: 'x', email: 'e', apiToken: 't', fetchFn: fetchFn as unknown as typeof fetch });
      const deps = buildDeps(fetchFn as unknown as typeof fetch, memoryStore(baseState()), {
        zendesk,
        holdNotices,
        holdComments: { comments: { add, release } as never, actorEmail: 'marketplace-bot@webflow.com' },
      });
      vi.spyOn(deps.airtable, 'getVersionById').mockResolvedValue({ versionId: 'recVersion1', assetId: 'recAsset1', versionNumber: 6 } as never);
      vi.spyOn(deps.airtable, 'getAssetById').mockResolvedValue({ assetId: 'recAsset1', appName: 'Awesome Popups', creatorEmail: 'dev@example.com' } as never);
      const result = await processExceptionWebhookPayloads(deps);
      return { result, holdNotices, add, zendeskCalls };
    };

    const sent = await run(vi.fn().mockResolvedValue({ released: 1 }));
    expect(sent.result.errors).toEqual([]);
    expect(sent.result.actions).toContain('hold-notice recVersion1 comment thread');
    expect(sent.zendeskCalls).toHaveLength(0);
    expect(sent.add).toHaveBeenCalledWith(
      'recVersion1',
      'marketplace-bot@webflow.com',
      expect.objectContaining({ assetRef: 'recAsset1', visibility: 'draft', body: expect.stringMatching(/^Hi Flowout,[\s\S]*We received Awesome Popups v6/) }),
    );
    expect(sent.holdNotices.records.get('recVersion1')).toMatchObject({ ticketId: null, reminders: 0, route: 'comments' });
    expect(sent.holdNotices.records.get('recVersion1')?.noticeAt).toBeTruthy();

    // Other drafts on the version: the draft id is kept, and a later change of the hold reason removes the draft.
    const conflict = Object.assign(new ReviewCommentsClientError('REVIEW_COMMENTS_REQUEST_FAILED', 'the drafts on this version changed', 409));
    const blocked = await run(vi.fn().mockRejectedValue(conflict));
    expect(blocked.result.errors).toEqual([]);
    expect(blocked.holdNotices.records.get('recVersion1')).toMatchObject({ noticeAt: null, draftId: 'c1' });

    const cleared: AirtableWebhookPayload = {
      actionMetadata: { source: 'client' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: { changedRecordsById: { recVersion1: { current: { cellValuesByFieldId: { [V.holdReason]: null } } } } },
      },
    };
    const stub = buildFetchStub({ payloadsByWebhook: { achVersions: [cleared] } });
    const remove = vi.fn().mockResolvedValue({ deleted: 'c1' });
    const after = await processExceptionWebhookPayloads(
      buildDeps(stub.fetchFn as unknown as typeof fetch, memoryStore(baseState()), {
        holdNotices: blocked.holdNotices,
        holdComments: { comments: { remove } as never, actorEmail: 'marketplace-bot@webflow.com' },
      }),
    );
    expect(after.errors).toEqual([]);
    expect(remove).toHaveBeenCalledWith('c1', 'marketplace-bot@webflow.com');
    expect(after.actions).toContain('hold-notice recVersion1 waiting draft removed');
    expect(blocked.holdNotices.records.get('recVersion1')?.draftId).toBeUndefined();

    // A failed send keeps the pending record for the sweep and does not fail the payload.
    const failed = await run(vi.fn().mockRejectedValue(Object.assign(new Error('down'), { code: 'REVIEW_COMMENTS_UNREACHABLE' })));
    expect(failed.result.errors).toEqual(['hold-notice recVersion1 comment failed: REVIEW_COMMENTS_UNREACHABLE']);
    expect(failed.holdNotices.records.get('recVersion1')).toMatchObject({ ticketId: null, noticeAt: null });
    expect(failed.holdNotices.records.get('recVersion1')?.pendingSince).toBeTruthy();
  });

  it('skips processing and marks a pending sweep when another run holds the lock', async () => {
    const payload: AirtableWebhookPayload = {
      actionMetadata: { source: 'client' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: { current: { cellValuesByFieldId: { [V.exceptionStatus]: { id: 'sel', name: '🆕Requested' } } } },
          },
        },
      },
    };
    const { fetchFn, slackCalls } = buildFetchStub({ payloadsByWebhook: { achVersions: [payload] } });
    const store = memoryStore(baseState());
    store.lockHolder = 'someone-else';

    const result = await processExceptionWebhookPayloads(buildDeps(fetchFn as unknown as typeof fetch, store));

    expect(result.actions).toEqual(['lock-busy: pending sweep marked']);
    expect(result.processedPayloads).toBe(0);
    expect(slackCalls).toHaveLength(0);
    expect(store.pending).toBe(true);
    // The foreign lock is untouched.
    expect(store.lockHolder).toBe('someone-else');
    // Cursor untouched — the payload stays queued for the lock holder / next sweep.
    expect(store.state?.webhooks.find((w) => w.id === 'achVersions')?.cursor).toBe(1);
  });

  it('runs an extra pass when a pending sweep was requested, then releases the lock', async () => {
    const { fetchFn } = buildFetchStub({ payloadsByWebhook: {} });
    const store = memoryStore(baseState());
    store.pending = true;

    const cursorFetches: string[] = [];
    const trackingFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const match = url.match(/payloads\?cursor=(\d+)/);
      if (match) cursorFetches.push(url);
      return (fetchFn as unknown as typeof fetch)(input, init);
    };

    const result = await processExceptionWebhookPayloads(buildDeps(trackingFetch, store));

    expect(result.errors).toEqual([]);
    // Two passes over two webhooks = 4 payload fetches (all empty).
    expect(cursorFetches).toHaveLength(4);
    expect(store.pending).toBe(false);
    expect(store.lockHolder).toBeNull();
  });
});

describe('createD1WebhookStateStore', () => {
  /** In-memory stand-in honoring the exact SQL shapes the store issues. */
  function fakeD1(rows: Map<string, string>) {
    return {
      prepare(query: string) {
        return {
          bind(...values: unknown[]) {
            return {
              async first<T>() {
                if (query.startsWith('SELECT')) {
                  const value = rows.get(String(values[0]));
                  return (value ? { value } : null) as T | null;
                }
                return null as T | null;
              },
              async run() {
                if (query.includes('DO NOTHING')) {
                  const key = String(values[0]);
                  if (!rows.has(key)) rows.set(key, String(values[1]));
                } else if (query.startsWith('UPDATE')) {
                  const key = String(values[2]);
                  if (rows.get(key) === String(values[3])) rows.set(key, String(values[0]));
                } else if (query.startsWith('INSERT')) {
                  rows.set(String(values[0]), String(values[1]));
                } else if (query.startsWith('DELETE') && query.includes('value <')) {
                  const key = String(values[0]);
                  const existing = rows.get(key);
                  if (existing !== undefined && existing < String(values[1])) rows.delete(key);
                } else if (query.startsWith('DELETE')) {
                  rows.delete(String(values[0]));
                }
                return {};
              },
            };
          },
          async run() {
            return {};
          },
        };
      },
    };
  }

  it('round-trips state through a D1-shaped store', async () => {
    const store = createD1WebhookStateStore(fakeD1(new Map()));
    expect(await store.get()).toBeNull();
    const state = baseState();
    await store.put(state);
    expect((await store.get())?.webhooks).toHaveLength(2);
    await store.delete();
    expect(await store.get()).toBeNull();
  });

  it('grants the lock to exactly one holder, honors expiry, and round-trips the pending marker', async () => {
    const store = createD1WebhookStateStore(fakeD1(new Map()));

    expect(await store.acquireLock('token-a', 60_000)).toBe(true);
    expect(await store.acquireLock('token-b', 60_000)).toBe(false);
    expect(await store.renewLock('token-b', 60_000)).toBe(false);
    expect(await store.renewLock('token-a', 60_000)).toBe(true);

    // Releasing with the wrong token is a no-op; the right token frees it.
    await store.releaseLock('token-b');
    expect(await store.acquireLock('token-b', 60_000)).toBe(false);
    await store.releaseLock('token-a');
    expect(await store.acquireLock('token-b', 60_000)).toBe(true);
    await store.releaseLock('token-b');

    // An expired lease is stolen by the next acquirer.
    expect(await store.acquireLock('token-stale', -1000)).toBe(true);
    expect(await store.acquireLock('token-fresh', 60_000)).toBe(true);
    await store.releaseLock('token-fresh');

    expect(await store.consumePending()).toBe(false);
    await store.markPending();
    expect(await store.consumePending()).toBe(true);
    expect(await store.consumePending()).toBe(false);
  });
});

describe('review-ticket account CC (CRE-2567)', () => {
  const A = FIELD_IDS.assets;

  const ticketIdPayload = (ticketId: string | null): AirtableWebhookPayload => ({
    actionMetadata: { source: 'publicApi' },
    changedTablesById: {
      [TABLE_IDS.assetVersions]: {
        changedRecordsById: {
          recVersion1: { current: { cellValuesByFieldId: { [V.zendeskTicketId]: ticketId } } },
        },
      },
    },
  });

  const appAsset = (fields: Record<string, unknown> = {}) => () =>
    jsonResponse({
      id: 'recAsset1',
      fields: { [A.clientId]: 'client-123', [A.creatorWfAccountEmail]: ['account@acme.example'], ...fields },
    });

  const reviewTicket = (requesterEmail: string) => () =>
    jsonResponse({
      ticket: { status: 'hold', group_id: DEFAULT_MARKETPLACE_GROUP_ID, requester_id: 11, email_cc_ids: [] },
      users: [{ id: 11, email: requesterEmail }],
    });

  const linkedVersion = () =>
    versionRecordResponse({ [V.assetLink]: ['recAsset1'], [V.zendeskTicketId]: '1000001' });

  function zendeskClient(fetchFn: unknown) {
    return new ZendeskClient({
      subdomain: 'webflow2579',
      email: 'bot@example.com',
      apiToken: 'zd',
      fetchFn: fetchFn as typeof fetch,
    });
  }

  it('adds the Webflow account email as a CC when the Zap writes the ticket ID', async () => {
    const { fetchFn, zendeskCalls, slackCalls } = buildFetchStub({
      payloadsByWebhook: { achVersions: [ticketIdPayload('1000001')] },
      versionResponse: linkedVersion,
      assetResponse: appAsset(),
      ticketResponse: reviewTicket('support@acme.example'),
    });
    const store = memoryStore(baseState());

    const result = await processExceptionWebhookPayloads(
      buildDeps(fetchFn as unknown as typeof fetch, store, { ticketAccountCc: { zendesk: zendeskClient(fetchFn) } }),
    );

    expect(result.errors).toEqual([]);
    expect(result.actions).toContain('ticket-cc recVersion1 ticket 1000001 added 1');
    expect(zendeskCalls).toHaveLength(1);
    expect(zendeskCalls[0]?.url).toContain('/tickets/1000001.json');
    // CC only: no comment, so Zendesk sends no email for this update.
    expect(zendeskCalls[0]?.body).toEqual({
      ticket: { email_ccs: [{ user_email: 'account@acme.example', action: 'put' }] },
    });
    expect(slackCalls).toHaveLength(0);
    // The action log and the stored retry state carry no address.
    expect(JSON.stringify(result.actions)).not.toContain('@');
    expect(JSON.stringify(store.state)).not.toContain('@');
  });

  it('adds no CC when the account email is the ticket requester', async () => {
    const { fetchFn, zendeskCalls } = buildFetchStub({
      payloadsByWebhook: { achVersions: [ticketIdPayload('1000001')] },
      versionResponse: linkedVersion,
      assetResponse: appAsset(),
      ticketResponse: reviewTicket('Account@Acme.example'),
    });

    const result = await processExceptionWebhookPayloads(
      buildDeps(fetchFn as unknown as typeof fetch, memoryStore(baseState()), {
        ticketAccountCc: { zendesk: zendeskClient(fetchFn) },
      }),
    );

    expect(result.errors).toEqual([]);
    expect(result.actions).toContain('ticket-cc recVersion1 skipped: nothing-to-add');
    expect(zendeskCalls).toHaveLength(0);
  });

  it('adds no CC for a version whose asset is not an app', async () => {
    const { fetchFn, zendeskCalls } = buildFetchStub({
      payloadsByWebhook: { achVersions: [ticketIdPayload('1000001')] },
      versionResponse: linkedVersion,
      assetResponse: () =>
        jsonResponse({ id: 'recAsset1', fields: { [A.creatorWfAccountEmail]: ['account@acme.example'] } }),
    });

    const result = await processExceptionWebhookPayloads(
      buildDeps(fetchFn as unknown as typeof fetch, memoryStore(baseState()), {
        ticketAccountCc: { zendesk: zendeskClient(fetchFn) },
      }),
    );

    expect(result.errors).toEqual([]);
    expect(result.actions).toContain('ticket-cc recVersion1 skipped: not-an-app');
    expect(zendeskCalls).toHaveLength(0);
  });

  it('records a Zendesk failure and still completes the payload', async () => {
    const holdAndTicket: AirtableWebhookPayload = {
      actionMetadata: { source: 'publicApi' },
      changedTablesById: {
        [TABLE_IDS.assetVersions]: {
          changedRecordsById: {
            recVersion1: {
              current: {
                cellValuesByFieldId: {
                  [V.holdReason]: { id: 'sel', name: 'Awaiting Creator Response' },
                  [V.zendeskTicketId]: '1000001',
                },
              },
            },
          },
        },
      },
    };
    const { fetchFn, zendeskCalls, slackCalls } = buildFetchStub({
      payloadsByWebhook: { achVersions: [holdAndTicket] },
      versionResponse: () =>
        versionRecordResponse({
          [V.assetLink]: ['recAsset1'],
          [V.zendeskTicketId]: '1000001',
          [V.exceptionSlackTs]: '1786000000.000900',
        }),
      assetResponse: appAsset(),
      ticketResponse: () => jsonResponse({ error: 'ServerError' }, 500),
    });
    const store = memoryStore(baseState());

    const result = await processExceptionWebhookPayloads(
      buildDeps(fetchFn as unknown as typeof fetch, store, { ticketAccountCc: { zendesk: zendeskClient(fetchFn) } }),
    );

    expect(result.errors).toEqual(['ticket-cc recVersion1 failed: ZENDESK_REQUEST_FAILED']);
    expect(zendeskCalls).toHaveLength(0);
    // The hold handler in the same payload ran, and the payload is done: no retry, no dead letter.
    expect(result.actions).toContain('hold recVersion1');
    expect(slackCalls).toHaveLength(1);
    const versions = store.state?.webhooks.find((w) => w.id === 'achVersions');
    expect(versions?.cursor).toBe(2);
    expect(versions?.retry).toBeUndefined();
    expect(store.state?.failedPayloads ?? []).toEqual([]);
  });

  it('writes the CC once when the same ticket ID arrives two times', async () => {
    let ccOnTicket = false;
    const { fetchFn, zendeskCalls } = buildFetchStub({
      payloadsByWebhook: { achVersions: [ticketIdPayload('1000001'), ticketIdPayload('1000001')] },
      versionResponse: linkedVersion,
      assetResponse: appAsset(),
      ticketResponse: () => {
        const response = jsonResponse({
          ticket: {
            status: 'hold',
            group_id: DEFAULT_MARKETPLACE_GROUP_ID,
            requester_id: 11,
            email_cc_ids: ccOnTicket ? [12] : [],
          },
          users: [
            { id: 11, email: 'support@acme.example' },
            ...(ccOnTicket ? [{ id: 12, email: 'account@acme.example' }] : []),
          ],
        });
        ccOnTicket = true; // the first pass adds the CC before the second payload is read
        return response;
      },
    });

    const result = await processExceptionWebhookPayloads(
      buildDeps(fetchFn as unknown as typeof fetch, memoryStore(baseState()), {
        ticketAccountCc: { zendesk: zendeskClient(fetchFn) },
      }),
    );

    expect(result.errors).toEqual([]);
    expect(zendeskCalls).toHaveLength(1);
    expect(result.actions).toEqual([
      'ticket-cc recVersion1 ticket 1000001 added 1',
      'ticket-cc recVersion1 skipped: nothing-to-add',
    ]);
  });

  it('does nothing when the feature is off or the ticket ID was cleared', async () => {
    const off = buildFetchStub({ payloadsByWebhook: { achVersions: [ticketIdPayload('1000001')] } });
    const offResult = await processExceptionWebhookPayloads(
      buildDeps(off.fetchFn as unknown as typeof fetch, memoryStore(baseState())),
    );
    expect(offResult.errors).toEqual([]);
    expect(offResult.actions).toEqual([]);
    expect(off.zendeskCalls).toHaveLength(0);

    const cleared = buildFetchStub({ payloadsByWebhook: { achVersions: [ticketIdPayload(null)] } });
    const clearedResult = await processExceptionWebhookPayloads(
      buildDeps(cleared.fetchFn as unknown as typeof fetch, memoryStore(baseState()), {
        ticketAccountCc: { zendesk: zendeskClient(cleared.fetchFn) },
      }),
    );
    expect(clearedResult.errors).toEqual([]);
    expect(clearedResult.actions).toEqual([]);
    expect(cleared.zendeskCalls).toHaveLength(0);
  });
});
