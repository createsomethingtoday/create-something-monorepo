import { describe, expect, it, vi } from 'vitest';

import { AirtableClient, AirtableClientError, assertScopedTable, compareExceptionItems, findRawHtmlTag, normalizeStatusValue, type AppReviewQueueStatus, type CollaboratorRef } from './airtable.js';
import { FIELD_IDS, GOVERNANCE_FINDING_FIELD_NAMES, REVIEW_STATUS_OPTIONS, TABLE_IDS } from './schema.js';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function versionRecord(id: string, reviewer?: CollaboratorRef | null) {
  return {
    id,
    createdTime: '2026-03-11T10:00:00.000Z',
    fields: {
      [FIELD_IDS.versions.assetLink]: ['recAsset'],
      [FIELD_IDS.versions.assetRecordIdRollup]: ['recAsset'],
      [FIELD_IDS.versions.versionNumber]: 3,
      [FIELD_IDS.versions.reviewStatus]: '🏃🏾In Review',
      [FIELD_IDS.versions.reviewType]: 'New Asset',
      [FIELD_IDS.versions.submissionDatetime]: '2026-03-10T18:00:00.000Z',
      [FIELD_IDS.versions.reviewFeedback]: 'Looks good so far.',
      ...(reviewer === undefined ? {} : { [FIELD_IDS.versions.reviewer]: reviewer }),
    },
  };
}

function assetRecord(
  id: string,
  overrides?: Partial<Record<string, unknown>>,
) {
  return {
    id,
    fields: {
      [FIELD_IDS.assets.name]: 'Example App',
      [FIELD_IDS.assets.capabilities]: 'Data Client v2',
      [FIELD_IDS.assets.clientId]: 'client_123',
      [FIELD_IDS.assets.appId]: 'app_123',
      [FIELD_IDS.assets.visibility]: 'Public',
      [FIELD_IDS.assets.latestReviewStatus]: '🏃🏾In Review',
      [FIELD_IDS.assets.marketplaceStatus]: '1️⃣Upcoming🆕',
      [FIELD_IDS.assets.openReviewStatus]: ['🏃🏾In Review'],
      ...(overrides ?? {}),
    },
  };
}

describe('AirtableClient scope and validation', () => {
  it('enforces scoped table IDs', () => {
    expect(() => assertScopedTable('tblRwzpWoLgE9MrUm')).not.toThrow();
    expect(() => assertScopedTable('tblInvalidTable')).toThrowError(AirtableClientError);
  });

  it('rejects unsupported asset metadata keys', async () => {
    const fetchFn = vi.fn();
    const client = new AirtableClient({
      apiKey: 'token',
      fetchFn,
    });

    await expect(
      client.updateAssetMetadata('recAsset', { unknown_key: 'value' }),
    ).rejects.toMatchObject({ code: 'INVALID_ASSET_FIELDS' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('rejects a backend declaration select value outside the Airtable options', async () => {
    const fetchFn = vi.fn();
    const client = new AirtableClient({ apiKey: 'token', fetchFn });

    await expect(
      client.updateAssetMetadata('recAsset', { backend_hosting_model: 'Heroku' }),
    ).rejects.toMatchObject({ code: 'INVALID_BACKEND_HOSTING_MODEL' });
    await expect(
      client.updateAssetMetadata('recAsset', { backend_runtime: 'Perl' }),
    ).rejects.toMatchObject({ code: 'INVALID_BACKEND_RUNTIME' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('writes the backend declaration to the asset field IDs and maps it back', async () => {
    const requests: { url: string; body: { records: Array<{ id: string; fields: Record<string, unknown> }> } }[] = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { records: Array<{ id: string; fields: Record<string, unknown> }> };
      requests.push({ url: String(input), body });
      return jsonResponse({ records: [assetRecord('recAsset', body.records[0]!.fields)] });
    });
    const client = new AirtableClient({ apiKey: 'token', fetchFn });

    const asset = await client.updateAssetMetadata('recAsset', {
      backend_hosting_model: 'Own server / VPS',
      backend_runtime: 'PHP',
      backend_runtime_version: '8.3',
      backend_hosting_provider: 'api.example.com (Hetzner)',
      backend_declared_at: '2026-10-30T15:00:00.000Z',
    });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(requests[0]!.url).toContain(`/${TABLE_IDS.assets}?`);
    expect(requests[0]!.body.records[0]).toEqual({
      id: 'recAsset',
      fields: {
        [FIELD_IDS.assets.backendHostingModel]: 'Own server / VPS',
        [FIELD_IDS.assets.backendRuntime]: 'PHP',
        [FIELD_IDS.assets.backendRuntimeVersion]: '8.3',
        [FIELD_IDS.assets.backendHostingProvider]: 'api.example.com (Hetzner)',
        [FIELD_IDS.assets.backendDeclaredAt]: '2026-10-30T15:00:00.000Z',
      },
    });
    expect(asset.backend).toEqual({
      hostingModel: 'Own server / VPS',
      runtime: 'PHP',
      runtimeVersion: '8.3',
      hostingProvider: 'api.example.com (Hetzner)',
      declaredAt: '2026-10-30T15:00:00.000Z',
    });
  });

  it('rejects read-only asset metadata keys', async () => {
    const fetchFn = vi.fn();
    const client = new AirtableClient({
      apiKey: 'token',
      fetchFn,
    });

    await expect(
      client.updateAssetMetadata('recAsset', { latest_review_status: '✅Approved' }),
    ).rejects.toMatchObject({ code: 'READ_ONLY_ASSET_FIELDS' });
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('AirtableClient exception handling', () => {
  it('paces every pending-version page after the first', async () => {
    const sleeps: number[] = [];
    let page = 0;
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.pathname.endsWith(`/${TABLE_IDS.assetVersions}`)).toBe(true);
      page += 1;
      return jsonResponse({
        records: [],
        ...(page < 6 ? { offset: `page-${page + 1}` } : {}),
      });
    });
    const client = new AirtableClient({
      apiKey: 'token',
      fetchFn,
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
    });

    await expect(client.listPendingExceptionQueue()).resolves.toEqual([]);

    expect(fetchFn).toHaveBeenCalledTimes(6);
    expect(sleeps).toEqual([250, 250, 250, 250, 250]);
  });

  it('paces pending exception queue asset hydration sequentially', async () => {
    let activeAssetRequests = 0;
    let maxActiveAssetRequests = 0;
    const sleeps: number[] = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));

      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}`)) {
        return jsonResponse({
          records: [
            {
              ...versionRecord('recVersionA'),
              fields: {
                ...versionRecord('recVersionA').fields,
                [FIELD_IDS.versions.assetLink]: ['recAssetA'],
                [FIELD_IDS.versions.assetRecordIdRollup]: ['recAssetA'],
                [FIELD_IDS.versions.exceptionStatus]: '🆕Requested',
                [FIELD_IDS.versions.exceptionItemsLink]: Array.from(
                  { length: 101 },
                  (_, index) => `recException${index}`,
                ),
              },
            },
            {
              ...versionRecord('recVersionB'),
              fields: {
                ...versionRecord('recVersionB').fields,
                [FIELD_IDS.versions.assetLink]: ['recAssetB'],
                [FIELD_IDS.versions.assetRecordIdRollup]: ['recAssetB'],
                [FIELD_IDS.versions.exceptionStatus]: '👀Under Review',
              },
            },
          ],
        });
      }

      const assetMatch = url.pathname.match(new RegExp(`/${TABLE_IDS.assets}/(recAsset[AB])$`));
      if (assetMatch) {
        activeAssetRequests += 1;
        maxActiveAssetRequests = Math.max(maxActiveAssetRequests, activeAssetRequests);
        await Promise.resolve();
        activeAssetRequests -= 1;
        return jsonResponse(assetRecord(assetMatch[1]!));
      }

      if (url.pathname.endsWith(`/${TABLE_IDS.exceptions}`)) {
        return jsonResponse({ records: [] });
      }

      return new Response('not found', { status: 404 });
    });
    const client = new AirtableClient({
      apiKey: 'token',
      fetchFn,
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
    });

    const queue = await client.listPendingExceptionQueue();

    expect(queue).toHaveLength(2);
    expect(maxActiveAssetRequests).toBe(1);
    expect(sleeps).toEqual([250, 250, 250, 250, 250]);
    const exceptionReads = fetchFn.mock.calls
      .map(([input]) => new URL(String(input)))
      .filter((url) => url.pathname.endsWith(`/${TABLE_IDS.exceptions}`));
    expect(exceptionReads).toHaveLength(3);
  });

  it('queues versions with undecided items even when the aggregate status is decided or unset', async () => {
    let capturedFormula: string | undefined;
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));

      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}`)) {
        capturedFormula = url.searchParams.get('filterByFormula') ?? undefined;
        return jsonResponse({
          records: [
            {
              ...versionRecord('recVersionDeniedAggregate'),
              fields: {
                ...versionRecord('recVersionDeniedAggregate').fields,
                [FIELD_IDS.versions.assetLink]: ['recAssetA'],
                [FIELD_IDS.versions.assetRecordIdRollup]: ['recAssetA'],
                [FIELD_IDS.versions.exceptionStatus]: '❌Denied',
                [FIELD_IDS.versions.undecidedExceptionItems]: 9,
              },
            },
            {
              ...versionRecord('recVersionNoAggregate'),
              fields: {
                ...versionRecord('recVersionNoAggregate').fields,
                [FIELD_IDS.versions.assetLink]: ['recAssetB'],
                [FIELD_IDS.versions.assetRecordIdRollup]: ['recAssetB'],
                [FIELD_IDS.versions.undecidedExceptionItems]: 3,
              },
            },
            {
              ...versionRecord('recVersionSettled'),
              fields: {
                ...versionRecord('recVersionSettled').fields,
                [FIELD_IDS.versions.assetLink]: ['recAssetA'],
                [FIELD_IDS.versions.assetRecordIdRollup]: ['recAssetA'],
                [FIELD_IDS.versions.exceptionStatus]: '❌Denied',
                [FIELD_IDS.versions.undecidedExceptionItems]: 0,
              },
            },
          ],
        });
      }

      const assetMatch = url.pathname.match(new RegExp(`/${TABLE_IDS.assets}/(recAsset[AB])$`));
      if (assetMatch) {
        return jsonResponse(assetRecord(assetMatch[1]!));
      }

      if (url.pathname.endsWith(`/${TABLE_IDS.exceptions}`)) {
        return jsonResponse({ records: [] });
      }

      return new Response('not found', { status: 404 });
    });
    const client = new AirtableClient({
      apiKey: 'token',
      fetchFn,
      sleepFn: async () => {},
    });

    const queue = await client.listPendingExceptionQueue();

    expect(capturedFormula).toContain(`{${FIELD_IDS.versions.undecidedExceptionItems}} > 0`);
    expect(queue.map((entry) => entry.version.versionId)).toEqual([
      'recVersionDeniedAggregate',
      'recVersionNoAggregate',
    ]);
  });

  it('writes rejection feedback to the field the rejection email reads, not to review feedback', async () => {
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as {
        records: Array<{ id: string; fields: Record<string, unknown> }>;
      };
      return jsonResponse({
        records: [{ id: payload.records[0]!.id, fields: payload.records[0]!.fields }],
      });
    });

    const client = new AirtableClient({ apiKey: 'token', fetchFn });
    await client.updateVersionReview('recVersion', {
      review_status: '❌Rejected',
      rejection_reason: 'Guideline Infringement',
      rejection_feedback: 'Consolidate the overlapping Apps.',
    });

    const payload = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as {
      records: Array<{ fields: Record<string, unknown> }>;
    };
    expect(payload.records[0]?.fields).toMatchObject({
      [FIELD_IDS.versions.rejectionFeedback]: 'Consolidate the overlapping Apps.',
      [FIELD_IDS.versions.rejectionReason]: 'Guideline Infringement',
    });
    expect(payload.records[0]?.fields).not.toHaveProperty(FIELD_IDS.versions.reviewFeedback);
  });

  it('writes exception and hold fields via updateVersionReview', async () => {
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as {
        records: Array<{ id: string; fields: Record<string, unknown> }>;
      };
      return jsonResponse({
        records: [{ id: payload.records[0]!.id, fields: payload.records[0]!.fields }],
      });
    });

    const client = new AirtableClient({ apiKey: 'token', fetchFn });
    await client.updateVersionReview('recVersion', {
      exception_status: '🆕Requested',
      exception_type: 'Guideline',
      exception_rationale: 'Pattern covered by 7/24 principles.',
      hold_reason: 'Pending Exception Decision',
      hold_notes: 'Awaiting partner-lead decision.',
    });

    const payload = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as {
      records: Array<{ fields: Record<string, unknown> }>;
    };
    expect(payload.records[0]?.fields).toMatchObject({
      [FIELD_IDS.versions.exceptionStatus]: '🆕Requested',
      [FIELD_IDS.versions.exceptionType]: 'Guideline',
      [FIELD_IDS.versions.exceptionRationale]: 'Pattern covered by 7/24 principles.',
      [FIELD_IDS.versions.holdReason]: 'Pending Exception Decision',
      [FIELD_IDS.versions.holdNotes]: 'Awaiting partner-lead decision.',
    });
  });

  it('writes the reviewer-observed backend to the version field and maps it back', async () => {
    // 2026-11-03: 🖥️Backend Observed in Review (fldOVa3eJoScorAwU) is reviewer-written and never
    // substitutes for the developer's declaration.
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as {
        records: Array<{ id: string; fields: Record<string, unknown> }>;
      };
      const base = versionRecord(payload.records[0]!.id, null);
      return jsonResponse({
        records: [{ ...base, fields: { ...base.fields, ...payload.records[0]!.fields } }],
      });
    });

    const client = new AirtableClient({ apiKey: 'token', fetchFn });
    const updated = await client.updateVersionReview('recVersion', {
      backend_observed_in_review: 'Bundle calls https://api.example.com/sync.php; declaration says no server-side code.',
    });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as {
      records: Array<{ fields: Record<string, unknown> }>;
    };
    expect(payload.records[0]?.fields).toEqual({
      [FIELD_IDS.versions.backendObservedInReview]:
        'Bundle calls https://api.example.com/sync.php; declaration says no server-side code.',
    });
    expect(updated.backend).toEqual({
      hostingModel: undefined,
      runtime: undefined,
      runtimeVersion: undefined,
      hostingProvider: undefined,
      declaredAt: undefined,
      observedInReview: 'Bundle calls https://api.example.com/sync.php; declaration says no server-side code.',
    });
  });

  it('rejects invalid exception status and hold reason without calling Airtable', async () => {
    const fetchFn = vi.fn();
    const client = new AirtableClient({ apiKey: 'token', fetchFn });

    await expect(
      client.updateVersionReview('recVersion', { exception_status: 'Approved' }),
    ).rejects.toMatchObject({ code: 'INVALID_EXCEPTION_STATUS' });
    await expect(
      client.updateVersionReview('recVersion', { hold_reason: 'Vacation' }),
    ).rejects.toMatchObject({ code: 'INVALID_HOLD_REASON' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('creates exception items linked to a version without setting status', async () => {
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as {
        records: Array<{ fields: Record<string, unknown> }>;
      };
      return jsonResponse({
        records: [{ id: 'recItem1', fields: payload.records[0]!.fields }],
      });
    });

    const client = new AirtableClient({ apiKey: 'token', fetchFn });
    const item = await client.createExceptionItem({
      asset_version_id: 'recVersion',
      item: 'Remote-hosted mutable consent engine',
      exception_type: 'Guideline',
      rationale: 'Covered by the Consent Pro v45 precedent.',
    });

    const callUrl = new URL(String(fetchFn.mock.calls[0]?.[0]));
    expect(callUrl.pathname).toContain(`/${TABLE_IDS.exceptions}`);

    const payload = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as {
      records: Array<{ fields: Record<string, unknown> }>;
    };
    expect(payload.records[0]?.fields).toMatchObject({
      [FIELD_IDS.exceptions.item]: 'Remote-hosted mutable consent engine',
      [FIELD_IDS.exceptions.assetVersionLink]: ['recVersion'],
      [FIELD_IDS.exceptions.type]: 'Guideline',
    });
    expect(payload.records[0]?.fields).not.toHaveProperty(FIELD_IDS.exceptions.status);
    expect(item.exceptionItemId).toBe('recItem1');
  });

  it('validates exception item status on update', async () => {
    const fetchFn = vi.fn();
    const client = new AirtableClient({ apiKey: 'token', fetchFn });

    await expect(
      client.updateExceptionItem('recItem1', { exception_status: 'Denied' }),
    ).rejects.toMatchObject({ code: 'INVALID_EXCEPTION_STATUS' });
    await expect(client.updateExceptionItem('recItem1', {})).rejects.toMatchObject({
      code: 'NO_MUTATION_FIELDS',
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('appends a dated decision note and keeps the earlier notes', async () => {
    const E = FIELD_IDS.exceptions;
    const existing = 'Granted with conditions: scoped allow list.';
    const writes: Array<Record<string, unknown>> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { records: Array<{ id: string; fields: Record<string, unknown> }> };
        writes.push(body.records[0]!.fields);
        return jsonResponse({ records: [{ id: body.records[0]!.id, fields: body.records[0]!.fields }] });
      }
      if (url.pathname.includes(`/${TABLE_IDS.exceptions}/recItem1`)) {
        return jsonResponse({ id: 'recItem1', fields: { [E.status]: '✅Approved', [E.decisionNotes]: existing } });
      }
      if (url.pathname.includes(`/${TABLE_IDS.exceptions}/recItemEmpty`)) {
        return jsonResponse({ id: 'recItemEmpty', fields: { [E.status]: '🆕Requested' } });
      }
      return jsonResponse({ error: { type: 'NOT_FOUND' } }, 404);
    });
    const client = new AirtableClient({ apiKey: 'token', fetchFn });
    const now = new Date('2026-11-13T21:00:00.000Z');

    const updated = await client.updateExceptionItem('recItem1', {
      append_decision_note: '  New build checked: the allow list is scoped.  ',
      noted_by: 'Shea Sisco',
      now,
    });

    expect(writes[0]).toEqual({
      [E.decisionNotes]: `${existing}\n\nNote (2026-11-13, Shea Sisco): New build checked: the allow list is scoped.`,
    });
    expect(updated.decisionNotes).toContain(existing);

    // A row with no notes gets the line alone, and the note can go with a status change in one write.
    // A name that is blank or holds a line break cannot add a second line.
    await client.updateExceptionItem('recItemEmpty', {
      exception_status: '👀Under Review',
      append_decision_note: 'First note.',
      noted_by: ' \n ',
      now,
    });
    expect(writes[1]).toEqual({
      [E.status]: '👀Under Review',
      [E.decisionNotes]: 'Note (2026-11-13): First note.',
    });

    // Refused before any read or write: replace and append together, and an empty note.
    const callsBefore = fetchFn.mock.calls.length;
    await expect(
      client.updateExceptionItem('recItem1', { decision_notes: 'Replace.', append_decision_note: 'Add.' }),
    ).rejects.toMatchObject({ code: 'DECISION_NOTES_CONFLICT' });
    await expect(
      client.updateExceptionItem('recItem1', { append_decision_note: '   ' }),
    ).rejects.toMatchObject({ code: 'DECISION_NOTE_REQUIRED' });
    expect(fetchFn.mock.calls).toHaveLength(callsBefore);

    await client.updateExceptionItem('recItemEmpty', { append_decision_note: 'x', noted_by: 'A\n\nNote (2026-01-01, B', now });
    expect(writes[2]).toEqual({ [E.decisionNotes]: 'Note (2026-11-13, A Note (2026-01-01, B): x' });

    // An invalid status with a note fails before the read.
    const callsBeforeInvalid = fetchFn.mock.calls.length;
    await expect(
      client.updateExceptionItem('recItem1', { exception_status: 'Denied', append_decision_note: 'Add.' }),
    ).rejects.toMatchObject({ code: 'INVALID_EXCEPTION_STATUS' });
    expect(fetchFn.mock.calls).toHaveLength(callsBeforeInvalid);

    // An unknown row is reported, and nothing is written.
    await expect(
      client.updateExceptionItem('recItemMissing', { append_decision_note: 'Add.' }),
    ).rejects.toMatchObject({ code: 'EXCEPTION_ITEM_NOT_FOUND' });
    expect(writes).toHaveLength(3);
  });

  describe('resolveExceptionItem (resolved in resubmission)', () => {
    const E = FIELD_IDS.exceptions;
    const V = FIELD_IDS.versions;

    function itemRecord(overrides: Record<string, unknown> = {}) {
      return {
        id: 'recItem1',
        createdTime: '2026-08-11T16:10:07.000Z',
        fields: {
          [E.item]: 'Sentry hidden iframes',
          [E.status]: '👀Under Review',
          [E.assetVersionLink]: ['recV99'],
          [E.assetLink]: ['recAsset'],
          [E.decisionNotes]: 'Partner-lead recommendation: DENY (8/18).',
          [E.undecided]: 1,
          ...overrides,
        },
      };
    }

    function stub(options: { item?: Record<string, unknown>; version?: Record<string, unknown> | null }) {
      const writes: Array<Record<string, unknown>> = [];
      const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        if (init?.method === 'PATCH') {
          const body = JSON.parse(String(init.body)) as { records: Array<{ id: string; fields: Record<string, unknown> }> };
          writes.push(body.records[0]!);
          return jsonResponse({
            records: [
              {
                id: 'recItem1',
                fields: { ...itemRecord().fields, ...(options.item ?? {}), ...body.records[0]!.fields, [E.undecided]: 0 },
              },
            ],
          });
        }
        if (url.pathname.includes(`/${TABLE_IDS.exceptions}/recItem1`)) {
          return jsonResponse(itemRecord(options.item));
        }
        if (url.pathname.includes(`/${TABLE_IDS.assetVersions}/recV102`)) {
          if (options.version === null) return jsonResponse({ error: { type: 'NOT_FOUND' } }, 404);
          return jsonResponse({
            id: 'recV102',
            fields: {
              [V.assetLink]: ['recAsset'],
              [V.assetRecordIdRollup]: ['recAsset'],
              [V.versionNumber]: 102,
              ...(options.version ?? {}),
            },
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      });
      return { fetchFn, writes };
    }

    it('closes the row as Withdrawn with version link, notes, and appended history', async () => {
      const { fetchFn, writes } = stub({});
      const client = new AirtableClient({ apiKey: 'token', fetchFn });

      const result = await client.resolveExceptionItem('recItem1', {
        resolved_in_version_id: 'recV102',
        resolution_notes: 'Sentry removed; no iframe creation in v102 index.js.',
        resolved_by: 'Micah Johnson',
        now: new Date('2026-09-16T21:00:00.000Z'),
      });

      expect(writes).toHaveLength(1);
      const fields = (writes[0] as { fields: Record<string, unknown> }).fields;
      expect(fields[E.status]).toBe('🔙Withdrawn');
      expect(fields[E.resolvedInVersionLink]).toEqual(['recV102']);
      expect(fields[E.resolutionNotes]).toBe('Sentry removed; no iframe creation in v102 index.js.');
      // decision_notes OVERWRITES in Airtable — the client must resend history + the new line.
      expect(String(fields[E.decisionNotes])).toContain('Partner-lead recommendation: DENY (8/18).');
      expect(String(fields[E.decisionNotes])).toContain('Resolved in v102');
      expect(String(fields[E.decisionNotes])).toContain('2026-09-16');
      expect(String(fields[E.decisionNotes])).toContain('Micah Johnson');
      expect(result.exceptionStatus).toBe('🔙Withdrawn');
      expect(result.resolvedInVersionId).toBe('recV102');
      expect(result.isResolved).toBe(true);
    });

    it('refuses to resolve a row that already carries a decision', async () => {
      const { fetchFn, writes } = stub({ item: { [E.status]: '❌Denied', [E.undecided]: 0 } });
      const client = new AirtableClient({ apiKey: 'token', fetchFn });
      await expect(
        client.resolveExceptionItem('recItem1', { resolved_in_version_id: 'recV102', resolution_notes: 'x' }),
      ).rejects.toMatchObject({ code: 'EXCEPTION_ALREADY_DECIDED', status: 409 });
      expect(writes).toHaveLength(0);
    });

    it('refuses a resolving version that belongs to a different app', async () => {
      const { fetchFn, writes } = stub({ version: { [V.assetLink]: ['recOtherApp'], [V.assetRecordIdRollup]: ['recOtherApp'] } });
      const client = new AirtableClient({ apiKey: 'token', fetchFn });
      await expect(
        client.resolveExceptionItem('recItem1', { resolved_in_version_id: 'recV102', resolution_notes: 'x' }),
      ).rejects.toMatchObject({ code: 'VERSION_ASSET_MISMATCH', status: 400 });
      expect(writes).toHaveLength(0);
    });

    it('requires resolution notes and an existing version', async () => {
      const { fetchFn } = stub({ version: null });
      const client = new AirtableClient({ apiKey: 'token', fetchFn });
      await expect(
        client.resolveExceptionItem('recItem1', { resolved_in_version_id: 'recV102', resolution_notes: '   ' }),
      ).rejects.toMatchObject({ code: 'RESOLUTION_NOTES_REQUIRED', status: 400 });
      await expect(
        client.resolveExceptionItem('recItem1', { resolved_in_version_id: 'recV102', resolution_notes: 'ok' }),
      ).rejects.toMatchObject({ code: 'VERSION_NOT_FOUND', status: 404 });
    });

    it('maps the resolution evidence on read', async () => {
      const fetchFn = vi.fn(async () =>
        jsonResponse({
          records: [
            {
              id: 'recItem9',
              fields: {
                [E.item]: 'Fixed thing',
                [E.status]: '🔙Withdrawn',
                [E.resolvedInVersionLink]: ['recV102'],
                [E.resolutionNotes]: 'verified',
                [E.resolvedDatetime]: '2026-09-16T21:00:00.000Z',
                [E.undecided]: 0,
              },
            },
            { id: 'recItem8', fields: { [E.item]: 'Plain withdrawal', [E.status]: '🔙Withdrawn', [E.undecided]: 0 } },
          ],
        }),
      );
      const client = new AirtableClient({ apiKey: 'token', fetchFn });
      const [resolved, withdrawn] = await client.listAllExceptionItems();
      expect(resolved).toMatchObject({ resolvedInVersionId: 'recV102', resolutionNotes: 'verified', resolvedDatetime: '2026-09-16T21:00:00.000Z', isResolved: true });
      expect(withdrawn?.isResolved).toBe(false);
      expect(withdrawn?.resolvedInVersionId).toBeUndefined();
    });
  });

  it('lists exception items via the version link field', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.includes(`/${TABLE_IDS.assetVersions}/`)) {
        return jsonResponse({
          id: 'recVersion',
          fields: {
            [FIELD_IDS.versions.assetLink]: ['recAsset'],
            [FIELD_IDS.versions.exceptionItemsLink]: ['recItem1', 'recItem2'],
          },
        });
      }
      expect(url.pathname).toContain(`/${TABLE_IDS.exceptions}`);
      expect(url.searchParams.get('filterByFormula')).toContain("RECORD_ID() = 'recItem1'");
      return jsonResponse({
        records: [
          {
            id: 'recItem1',
            fields: {
              [FIELD_IDS.exceptions.item]: 'Item A',
              [FIELD_IDS.exceptions.assetVersionLink]: ['recVersion'],
              [FIELD_IDS.exceptions.status]: '🆕Requested',
              [FIELD_IDS.exceptions.undecided]: 1,
              [FIELD_IDS.exceptions.denied]: 0,
            },
          },
          {
            id: 'recItem2',
            fields: {
              [FIELD_IDS.exceptions.item]: 'Item B',
              [FIELD_IDS.exceptions.assetVersionLink]: ['recVersion'],
              [FIELD_IDS.exceptions.status]: '❌Denied',
              [FIELD_IDS.exceptions.undecided]: 0,
              [FIELD_IDS.exceptions.denied]: 1,
            },
          },
        ],
      });
    });

    const client = new AirtableClient({ apiKey: 'token', fetchFn });
    const items = await client.listExceptionItems('recVersion');

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      exceptionItemId: 'recItem1',
      item: 'Item A',
      exceptionStatus: '🆕Requested',
      isUndecided: true,
      isDenied: false,
    });
    expect(items[1]).toMatchObject({ isUndecided: false, isDenied: true });
  });
});

describe('raw HTML feedback guard', () => {
  it('findRawHtmlTag detects tag-shaped sequences but not autolinks or comparisons', () => {
    // The truncation cases: backtick-wrapped raw tags still truncate today
    // (Onart ZD 1170959; Wistia ZD 1170775 cut off at a literal <script> reference).
    expect(findRawHtmlTag('A `<script type="application/ld+json">` block now appears on every page')).toBe(
      '<script type="application/ld+json">',
    );
    expect(findRawHtmlTag('Your extension dynamically creates a `<script>` tag')).toBe('<script>');
    expect(findRawHtmlTag('close the </div> properly')).toBe('</div>');
    expect(findRawHtmlTag('use <br/> sparingly')).toBe('<br/>');

    expect(findRawHtmlTag('see <https://example.com/a?b=1> for details')).toBeNull();
    expect(findRawHtmlTag('when x < y the loop exits')).toBeNull();
    expect(findRawHtmlTag('rated <3 by users')).toBeNull();
    expect(findRawHtmlTag('plain feedback with `backticked code` and **bold**')).toBeNull();
  });

  it('updateVersionReview rejects raw HTML tags in creator-facing feedback before calling Airtable', async () => {
    const fetchFn = vi.fn();
    const client = new AirtableClient({ apiKey: 'token', fetchFn });

    await expect(
      client.updateVersionReview('recVersion', {
        review_feedback: 'Remove the `<script type="application/ld+json">` block from every page.',
      }),
    ).rejects.toMatchObject({
      code: 'RAW_HTML_IN_FEEDBACK',
      details: { field: 'review_feedback', tag: '<script type="application/ld+json">' },
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('updateVersionReview accepts feedback that references tags without angle brackets', async () => {
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as {
        records: Array<{ id: string; fields: Record<string, unknown> }>;
      };
      return jsonResponse({
        records: [{ id: payload.records[0]!.id, fields: payload.records[0]!.fields }],
      });
    });
    const client = new AirtableClient({ apiKey: 'token', fetchFn });

    await client.updateVersionReview('recVersion', {
      review_feedback: 'Remove the `script type="application/ld+json"` block; see <https://example.com/docs>.',
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe('AirtableClient retry behavior', () => {
  it('retries retryable status codes with backoff and succeeds', async () => {
    const sleeps: number[] = [];
    let callCount = 0;

    const fetchFn = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1) return new Response('rate limited', { status: 429 });
      if (callCount === 2) return new Response('upstream error', { status: 503 });
      return jsonResponse({
        records: [{ id: 'rec1', fields: { [FIELD_IDS.assets.name]: 'App One' } }],
      });
    });

    const client = new AirtableClient({
      apiKey: 'token',
      fetchFn,
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
      maxRetries: 3,
    });

    const health = await client.healthCheck();
    expect(health.ok).toBe(true);
    expect(callCount).toBe(3);
    expect(sleeps.length).toBe(2);
    expect(sleeps).toEqual([30_000, 400]);
  });
});

describe('AirtableClient governance findings', () => {
  const fields = GOVERNANCE_FINDING_FIELD_NAMES;

  it('creates governance findings with defaults and linked evidence fields', async () => {
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as {
        records: Array<{ fields: Record<string, unknown> }>;
      };
      const createdFields = payload.records[0]?.fields ?? {};

      return jsonResponse({
        records: [
          {
            id: 'recFinding',
            createdTime: '2026-06-17T19:00:00.000Z',
            fields: createdFields,
          },
        ],
      });
    });

    const client = new AirtableClient({
      apiKey: 'token',
      governanceApiKey: 'governance-token',
      fetchFn,
      governanceBaseId: 'appGovernance',
      governanceFindingsTableId: 'tblGovernance',
    });

    const finding = await client.createGovernanceFinding({
      title: 'Custom Code loader bypass',
      category: 'Runtime Integrity & Custom Code Governance',
      summary: 'Loader pattern can change runtime after review.',
      source_url: 'https://webflow.enterprise.slack.com/archives/C0B9J3E629K/p1781200843327519',
      linked_urls: [
        'https://webflow2579.zendesk.com/agent/tickets/1140194',
        'https://webflow2579.zendesk.com/agent/tickets/1140194',
      ],
      asset_id: 'recAsset',
      version_id: 'recVersion',
      decision_needed: true,
    });

    const callUrl = new URL(String(fetchFn.mock.calls[0]?.[0]));
    const payload = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as {
      records: Array<{ fields: Record<string, unknown> }>;
    };

    expect(callUrl.pathname).toContain('/appGovernance/tblGovernance');
    expect(callUrl.searchParams.get('typecast')).toBe('true');
    expect(fetchFn.mock.calls[0]?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer governance-token',
    });
    expect(payload.records[0]?.fields).toMatchObject({
      [fields.title]: 'Custom Code loader bypass',
      [fields.status]: 'New',
      [fields.priority]: 'P2',
      [fields.category]: 'Runtime Integrity & Custom Code Governance',
      [fields.summary]: 'Loader pattern can change runtime after review.',
      [fields.sourceUrl]: 'https://webflow.enterprise.slack.com/archives/C0B9J3E629K/p1781200843327519',
      [fields.linkedUrls]: 'https://webflow2579.zendesk.com/agent/tickets/1140194',
      [fields.asset]: 'recAsset',
      [fields.assetVersion]: 'recVersion',
      [fields.decisionNeeded]: true,
    });
    expect(finding.findingId).toBe('recFinding');
    expect(finding.linkedUrls).toEqual(['https://webflow2579.zendesk.com/agent/tickets/1140194']);
  });

  it('lists governance findings with status/category/decision filters', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      return jsonResponse({
        records: [
          {
            id: 'recFinding',
            fields: {
              [fields.title]: 'Private app beta contradiction',
              [fields.status]: 'Needs Decision',
              [fields.priority]: 'P1',
              [fields.category]: 'Private App & Beta-Testing Governance',
              [fields.summary]: 'Docs imply same rigorous review and beta testing.',
              [fields.decisionNeeded]: true,
            },
          },
        ],
      });
    });

    const client = new AirtableClient({
      apiKey: 'token',
      fetchFn,
      governanceBaseId: 'appGovernance',
      governanceFindingsTableId: 'tblGovernance',
    });

    const findings = await client.listGovernanceFindings({
      status: 'Needs Decision',
      category: 'Private App & Beta-Testing Governance',
      decisionNeeded: true,
      limit: 10,
    });

    const url = new URL(String(fetchFn.mock.calls[0]?.[0]));
    expect(url.searchParams.get('filterByFormula')).toContain('Needs Decision');
    expect(url.searchParams.get('filterByFormula')).toContain('Private App & Beta-Testing Governance');
    expect(url.searchParams.get('filterByFormula')).toContain('TRUE()');
    expect(findings[0]).toMatchObject({
      findingId: 'recFinding',
      title: 'Private app beta contradiction',
      decisionNeeded: true,
    });
  });
});

describe('AirtableClient app review context and queue helpers', () => {
  const reviewer = { id: 'usr_pablo', email: 'pablo.miranda@webflow.com', name: 'Pablo Miranda' };
  const otherReviewer = { id: 'usr_other', email: 'other@webflow.com', name: 'Other Reviewer' };

  function createClient() {
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));

      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}/rec-version-other`) && (!init?.method || init.method === 'GET')) {
        return jsonResponse(versionRecord('rec-version-other', otherReviewer));
      }

      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}/rec-version-self`) && (!init?.method || init.method === 'GET')) {
        return jsonResponse(versionRecord('rec-version-self', reviewer));
      }

      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}/rec-version-unassigned`) && (!init?.method || init.method === 'GET')) {
        return jsonResponse(versionRecord('rec-version-unassigned', null));
      }

      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}/rec-version-out-of-scope`) && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          ...versionRecord('rec-version-out-of-scope', null),
          fields: {
            ...versionRecord('rec-version-out-of-scope', null).fields,
            [FIELD_IDS.versions.assetLink]: ['recNotApp'],
            [FIELD_IDS.versions.assetRecordIdRollup]: ['recNotApp'],
          },
        });
      }

      if (url.pathname.endsWith(`/${TABLE_IDS.assets}/recAsset`) && (!init?.method || init.method === 'GET')) {
        return jsonResponse(assetRecord('recAsset'));
      }

      if (url.pathname.endsWith(`/${TABLE_IDS.assets}/recNotApp`) && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          id: 'recNotApp',
          fields: {
            [FIELD_IDS.assets.name]: 'Out of Scope Record',
          },
        });
      }

      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}`) && init?.method === 'PATCH') {
        const payload = JSON.parse(String(init.body)) as {
          records: Array<{ id: string; fields: Record<string, unknown> }>;
        };
        const [{ id, fields }] = payload.records;
        const current =
          id === 'rec-version-self'
            ? versionRecord('rec-version-self', reviewer)
            : versionRecord(id, null);
        return jsonResponse({
          records: [
            {
              ...current,
              fields: {
                ...current.fields,
                ...fields,
              },
            },
          ],
        });
      }

      return new Response('not found', { status: 404 });
    });

    return {
      client: new AirtableClient({
        apiKey: 'token',
        fetchFn,
      }),
      fetchFn,
    };
  }

  it('returns neutral normalized review context with assignment state', async () => {
    const { client } = createClient();

    const context = await client.getReviewContext('rec-version-self');

    expect(context.appName).toBe('Example App');
    expect(context.isAssigned).toBe(true);
    expect(context.reviewer?.id).toBe('usr_pablo');
  });

  it('surfaces version preflight in review context, falling back to the asset', async () => {
    const { client } = createClient();

    const empty = await client.getReviewContext('rec-version-self');
    expect(empty.preflight).toBeNull();

    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}/rec-version-pf`)) {
        const base = versionRecord('rec-version-pf', null);
        return jsonResponse({
          ...base,
          fields: {
            ...base.fields,
            [FIELD_IDS.versions.preflightReceipt]: 'wfpre_abc123',
            [FIELD_IDS.versions.preflightReadiness]: 'changes_required',
            [FIELD_IDS.versions.preflightRuntimeStatus]: 'blocked',
            [FIELD_IDS.versions.preflightInstallUrlStatus]: 'block',
            [FIELD_IDS.versions.preflightInstallUrlProbe]: 'no_oauth_handoff',
            [FIELD_IDS.versions.preflightInstallUrlCheckedBy]: 'developer',
          },
        });
      }
      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}/rec-version-asset-only`)) {
        return jsonResponse(versionRecord('rec-version-asset-only', null));
      }
      if (url.pathname.endsWith(`/${TABLE_IDS.assets}/recAsset`)) {
        return jsonResponse(assetRecord('recAsset', {
          [FIELD_IDS.assets.preflightReceipt]: 'wfpre_asset',
          [FIELD_IDS.assets.preflightInstallUrlStatus]: 'pass',
        }));
      }
      return new Response('not found', { status: 404 });
    });
    const pfClient = new AirtableClient({ apiKey: 'token', fetchFn });

    const fromVersion = await pfClient.getReviewContext('rec-version-pf');
    expect(fromVersion.preflight).toMatchObject({
      source: 'version',
      receipt: 'wfpre_abc123',
      readiness: 'changes_required',
      runtimeStatus: 'blocked',
      installUrlStatus: 'block',
      installUrlProbe: 'no_oauth_handoff',
      installUrlCheckedBy: 'developer',
    });
    expect(fromVersion.version.preflight?.receipt).toBe('wfpre_abc123');
    expect(fromVersion.asset?.preflight?.receipt).toBe('wfpre_asset');

    const fromAsset = await pfClient.getReviewContext('rec-version-asset-only');
    expect(fromAsset.version.preflight).toBeNull();
    expect(fromAsset.preflight).toMatchObject({ source: 'asset', receipt: 'wfpre_asset', installUrlStatus: 'pass' });
  });

  it('returns the review checklist, the documentation URL and the scopes text in review context only', async () => {
    const { client } = createClient();
    const empty = await client.getReviewContext('rec-version-self');
    expect(empty.reviewChecklist).toBeNull();
    expect(empty.asset?.documentationUrl).toBeUndefined();
    expect(empty.asset?.scopesText).toBeUndefined();

    const checklist = '## Authentication + Permissions\n[x] The app must authenticate via OAuth 2\n[ ] Requested scopes match the functionality described in the listing';
    const scopesText = '### Scopes\n- **CMS**: Read and write access\n\n### Justification\n- cms:write: edits CMS items when the person asks.';
    const withChecklist = () => {
      const base = versionRecord('rec-version-checklist', null);
      return { ...base, fields: { ...base.fields, [FIELD_IDS.versions.reviewChecklist]: checklist } };
    };
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}/rec-version-checklist`)) {
        return jsonResponse(withChecklist());
      }
      if (url.pathname.endsWith(`/${TABLE_IDS.assets}/recAsset`)) {
        return jsonResponse(assetRecord('recAsset', {
          [FIELD_IDS.assets.documentationUrl]: 'https://docs.example.test/webflow',
          [FIELD_IDS.assets.scopesText]: scopesText,
        }));
      }
      // A write answers with the whole record, the checklist included.
      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}`) && init?.method === 'PATCH') {
        return jsonResponse({ records: [withChecklist()] });
      }
      return new Response('not found', { status: 404 });
    });
    const fieldClient = new AirtableClient({ apiKey: 'token', fetchFn });

    const context = await fieldClient.getReviewContext('rec-version-checklist');
    expect(context.reviewChecklist).toBe(checklist);
    expect(context.asset?.documentationUrl).toBe('https://docs.example.test/webflow');
    expect(context.asset?.scopesText).toBe(scopesText);
    // The checklist is long: it is in the context one time, and not on the version record.
    expect(context.version).not.toHaveProperty('reviewChecklist');
    expect(JSON.stringify(context).split('The app must authenticate via OAuth 2').length - 1).toBe(1);

    const version = await fieldClient.getVersionById('rec-version-checklist');
    expect(JSON.stringify(version)).not.toContain('The app must authenticate via OAuth 2');
    const written = await fieldClient.updateVersionReview('rec-version-checklist', { review_feedback: 'A draft.' });
    expect(JSON.stringify(written)).not.toContain('The app must authenticate via OAuth 2');

    const asset = await fieldClient.getAssetById('recAsset');
    expect(asset?.documentationUrl).toBe('https://docs.example.test/webflow');
    expect(asset?.scopesText).toBe(scopesText);
  });

  it('surfaces the backend declaration snapshot on the version and the live declaration on the asset', async () => {
    const { client } = createClient();
    const empty = await client.getReviewContext('rec-version-self');
    expect(empty.version.backend).toBeNull();
    expect(empty.asset?.backend).toBeNull();

    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}/rec-version-be`)) {
        const base = versionRecord('rec-version-be', null);
        return jsonResponse({
          ...base,
          fields: {
            ...base.fields,
            [FIELD_IDS.versions.backendHostingModel]: 'Serverless / PaaS',
            [FIELD_IDS.versions.backendRuntime]: 'Node.js',
            [FIELD_IDS.versions.backendRuntimeVersion]: '18.20.4',
            [FIELD_IDS.versions.backendHostingProvider]: 'api.example.com',
            [FIELD_IDS.versions.backendFrameworks]: 'Express, Next.js',
            [FIELD_IDS.versions.backendWebServers]: 'nginx, Cloudflare',
          },
        });
      }
      if (url.pathname.endsWith(`/${TABLE_IDS.assets}/recAsset`)) {
        return jsonResponse(assetRecord('recAsset', {
          [FIELD_IDS.assets.backendHostingModel]: 'Serverless / PaaS',
          [FIELD_IDS.assets.backendRuntime]: 'Node.js',
          [FIELD_IDS.assets.backendRuntimeVersion]: '22.11.0',
          [FIELD_IDS.assets.backendHostingProvider]: 'api.example.com',
          [FIELD_IDS.assets.backendDeclaredAt]: '2026-10-30T15:00:00.000Z',
        }));
      }
      return new Response('not found', { status: 404 });
    });
    const beClient = new AirtableClient({ apiKey: 'token', fetchFn });

    const context = await beClient.getReviewContext('rec-version-be');
    expect(context.version.backend).toEqual({
      hostingModel: 'Serverless / PaaS',
      runtime: 'Node.js',
      runtimeVersion: '18.20.4',
      hostingProvider: 'api.example.com',
      frameworks: 'Express, Next.js',
      webServers: 'nginx, Cloudflare',
      declaredAt: undefined,
      observedInReview: null,
    });
    expect(context.asset?.backend).toMatchObject({ runtimeVersion: '22.11.0', declaredAt: '2026-10-30T15:00:00.000Z' });
  });

  it('reads the legacy "None" hosting model and the reviewer-observed backend on a version', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}/rec-version-obs`)) {
        const base = versionRecord('rec-version-obs', null);
        return jsonResponse({
          ...base,
          fields: {
            ...base.fields,
            [FIELD_IDS.versions.backendHostingModel]: 'None (browser-only Designer Extension)',
            [FIELD_IDS.versions.backendRuntime]: 'None',
            [FIELD_IDS.versions.backendObservedInReview]: 'Extension posts to https://bot.example.com/chat (chatbot backend).',
          },
        });
      }
      if (url.pathname.endsWith(`/${TABLE_IDS.assets}/recAsset`)) {
        return jsonResponse(assetRecord('recAsset'));
      }
      return new Response('not found', { status: 404 });
    });
    const client = new AirtableClient({ apiKey: 'token', fetchFn });

    const version = await client.getVersionById('rec-version-obs');
    expect(version?.backend).toMatchObject({
      hostingModel: 'None (browser-only Designer Extension)',
      runtime: 'None',
      observedInReview: 'Extension posts to https://bot.example.com/chat (chatbot backend).',
    });
    const asset = await client.getAssetById('recAsset');
    expect(asset?.backend).toBeNull();
  });

  it("lists the app's exception rows from every version in review context", async () => {
    let approvedNotes = 'Granted. Conditions apply to every later build.';
    const exceptionRow = (id: string, versionId: string, fields: Record<string, unknown>) => ({
      id,
      createdTime: '2026-03-01T00:00:00.000Z',
      fields: { [FIELD_IDS.exceptions.assetVersionLink]: [versionId], ...fields },
    });
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}/rec-version-next`)) {
        const base = versionRecord('rec-version-next', null);
        return jsonResponse({
          ...base,
          fields: {
            ...base.fields,
            [FIELD_IDS.versions.assetExceptionHistory]: ['recItemWithdrawn', 'recItemApproved'],
            [FIELD_IDS.versions.exceptionItemsLink]: ['recItemNew'],
          },
        });
      }
      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}/rec-version-plain`)) {
        return jsonResponse(versionRecord('rec-version-plain', null));
      }
      if (url.pathname.endsWith(`/${TABLE_IDS.assets}/recAsset`)) {
        return jsonResponse(assetRecord('recAsset'));
      }
      if (url.pathname.endsWith(`/${TABLE_IDS.exceptions}`)) {
        return jsonResponse({
          records: [
            exceptionRow('recItemWithdrawn', 'rec-version-old', {
              [FIELD_IDS.exceptions.item]: 'Pasted embed',
              [FIELD_IDS.exceptions.status]: '🔙Withdrawn',
              [FIELD_IDS.exceptions.resolutionNotes]: 'Fixed.',
            }),
            exceptionRow('recItemApproved', 'rec-version-old', {
              [FIELD_IDS.exceptions.item]: 'Vendor iframe player',
              [FIELD_IDS.exceptions.status]: '✅Approved',
              [FIELD_IDS.exceptions.type]: 'Security',
              [FIELD_IDS.exceptions.rationale]: 'Long finding text.',
              [FIELD_IDS.exceptions.decisionNotes]: approvedNotes,
              [FIELD_IDS.exceptions.decisionDatetime]: '2026-03-02T00:00:00.000Z',
            }),
            exceptionRow('recItemNew', 'rec-version-next', {
              [FIELD_IDS.exceptions.item]: 'New finding',
              [FIELD_IDS.exceptions.status]: '🆕Requested',
            }),
          ],
        });
      }
      return new Response('not found', { status: 404 });
    });
    const client = new AirtableClient({ apiKey: 'token', fetchFn });
    const exceptionReads = () =>
      fetchFn.mock.calls.filter(([input]) => new URL(String(input)).pathname.endsWith(`/${TABLE_IDS.exceptions}`));

    const context = await client.getReviewContext('rec-version-next');

    // Pending rows first, then approved, then withdrawn.
    expect(context.assetExceptions.map((row) => row.exceptionItemId)).toEqual([
      'recItemNew',
      'recItemApproved',
      'recItemWithdrawn',
    ]);
    expect(context.assetExceptions[0]).toMatchObject({ onThisVersion: true });
    expect(context.assetExceptions[1]).toMatchObject({
      item: 'Vendor iframe player',
      exceptionStatus: '✅Approved',
      exceptionType: 'Security',
      decisionNotes: 'Granted. Conditions apply to every later build.',
      assetVersionId: 'rec-version-old',
      onThisVersion: false,
    });
    expect(context.assetExceptions[1]).not.toHaveProperty('rationale');
    expect(context.assetExceptionNotesOmitted).toBe(false);
    expect(exceptionReads()).toHaveLength(1);

    const plain = await client.getReviewContext('rec-version-plain');
    expect(plain.assetExceptions).toEqual([]);
    expect(exceptionReads()).toHaveLength(1);

    // The budget counts decision and resolution notes together: 7,994 + 'Fixed.' is exactly 8,000.
    approvedNotes = 'x'.repeat(7994);
    const atBudget = await client.getReviewContext('rec-version-next');
    expect(atBudget.assetExceptionNotesOmitted).toBe(false);
    expect(atBudget.assetExceptions[1]?.decisionNotes).toHaveLength(7994);
    expect(atBudget.assetExceptions[2]?.resolutionNotes).toBe('Fixed.');

    // One character more: every note is left out and the rows stay.
    approvedNotes = 'x'.repeat(7995);
    const overBudget = await client.getReviewContext('rec-version-next');
    expect(overBudget.assetExceptionNotesOmitted).toBe(true);
    expect(overBudget.assetExceptions).toHaveLength(3);
    expect(overBudget.assetExceptions[1]).not.toHaveProperty('decisionNotes');
    expect(overBudget.assetExceptions[2]).not.toHaveProperty('resolutionNotes');
  });

  it('orders exception rows by status, then oldest first', () => {
    const row = (exceptionItemId: string, exceptionStatus?: string, decisionDatetime?: string) => ({
      exceptionItemId,
      exceptionStatus,
      decisionDatetime,
    });
    const sorted = [
      row('noStatus'),
      row('withdrawn', '🔙Withdrawn'),
      row('denied', '❌Denied'),
      row('approvedLate', '✅Approved', '2026-03-05T00:00:00.000Z'),
      row('approvedEarly', '✅Approved', '2026-03-01T00:00:00.000Z'),
      row('underReview', '👀Under Review'),
      row('requested', '🆕Requested'),
    ].sort(compareExceptionItems);

    expect(sorted.map((item) => item.exceptionItemId)).toEqual([
      'requested',
      'underReview',
      'approvedEarly',
      'approvedLate',
      'denied',
      'withdrawn',
      'noStatus',
    ]);
  });

  it('finds app_id matches across paginated asset results', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));

      if (url.pathname.endsWith(`/${TABLE_IDS.assets}`) && !url.searchParams.get('offset')) {
        return jsonResponse({
          records: [
            assetRecord('recAsset1', {
              [FIELD_IDS.assets.appId]: 'app_other',
            }),
          ],
          offset: 'next-page',
        });
      }

      if (url.pathname.endsWith(`/${TABLE_IDS.assets}`) && url.searchParams.get('offset') === 'next-page') {
        return jsonResponse({
          records: [
            assetRecord('recAsset2', {
              [FIELD_IDS.assets.name]: 'Target App',
              [FIELD_IDS.assets.appId]: 'app_target',
            }),
          ],
        });
      }

      return new Response('not found', { status: 404 });
    });

    const client = new AirtableClient({
      apiKey: 'token',
      fetchFn,
    });

    const asset = await client.getAssetByAppId('app_target');

    expect(asset?.assetId).toBe('recAsset2');
    expect(asset?.appName).toBe('Target App');
  });

  it('applies queue limit after neutral assignment filtering', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));

      if (url.pathname.endsWith(`/${TABLE_IDS.assets}`)) {
        return jsonResponse({
          records: [
            assetRecord('recAsset1', { [FIELD_IDS.assets.name]: 'Other Queue Item' }),
            assetRecord('recAsset2', { [FIELD_IDS.assets.name]: 'Assigned To Me' }),
          ],
        });
      }

      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}`)) {
        return jsonResponse({
          records: [
            {
              ...versionRecord('rec-version-1', otherReviewer),
              fields: {
                ...versionRecord('rec-version-1', otherReviewer).fields,
                [FIELD_IDS.versions.assetLink]: ['recAsset1'],
                [FIELD_IDS.versions.assetRecordIdRollup]: ['recAsset1'],
              },
            },
            {
              ...versionRecord('rec-version-2', reviewer),
              fields: {
                ...versionRecord('rec-version-2', reviewer).fields,
                [FIELD_IDS.versions.assetLink]: ['recAsset2'],
                [FIELD_IDS.versions.assetRecordIdRollup]: ['recAsset2'],
              },
            },
          ],
        });
      }

      return new Response('not found', { status: 404 });
    });

    const client = new AirtableClient({
      apiKey: 'token',
      fetchFn,
    });

    const result = await client.listAssetQueueDetailed({
      limit: 1,
      assigned: 'assigned',
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.isAssigned).toBe(true);
  });
});

describe('AirtableClient queue read by status', () => {
  type Row = { id: string; createdTime?: string; fields: Record<string, unknown> };

  const me = { id: 'usr_one', email: 'reviewer.one@example.com', name: 'Reviewer One' };
  const other = { id: 'usr_two', email: 'reviewer.two@example.com', name: 'Reviewer Two' };
  const APP_SCOPE = `OR({${FIELD_IDS.assets.capabilities}} != '', {${FIELD_IDS.assets.clientId}} != '', {${FIELD_IDS.assets.visibility}} != '')`;
  const PREFILTERED: AppReviewQueueStatus[] = ['ready_to_review', 'in_review', 'changes_requested', 'on_hold'];

  /** An app asset. `latest` and `open` are the two status lookups of the asset: Airtable sends a lookup as an array. */
  function app(id: string, latest?: string, open: string[] = latest ? [latest] : []): Row {
    return {
      id,
      fields: {
        [FIELD_IDS.assets.name]: `App ${id}`,
        [FIELD_IDS.assets.capabilities]: 'Data Client v2',
        [FIELD_IDS.assets.marketplaceStatus]: '1️⃣Upcoming🆕',
        ...(latest ? { [FIELD_IDS.assets.latestReviewStatus]: [latest] } : {}),
        ...(open.length > 0 ? { [FIELD_IDS.assets.openReviewStatus]: open } : {}),
      },
    };
  }

  /** An asset with no app field: a template. */
  function template(id: string, latest: string): Row {
    return {
      id,
      fields: {
        [FIELD_IDS.assets.name]: `Template ${id}`,
        [FIELD_IDS.assets.latestReviewStatus]: [latest],
        [FIELD_IDS.assets.openReviewStatus]: [latest],
      },
    };
  }

  let submitted = 0;
  /** A version. Each one has its own submission time, so the sort order has no ties. */
  function version(id: string, assetId: string, versionNumber: number, status: string, reviewer?: CollaboratorRef, linked = true): Row {
    submitted += 1;
    return {
      id,
      createdTime: '2026-01-01T00:00:00.000Z',
      fields: {
        ...(linked ? { [FIELD_IDS.versions.assetLink]: [assetId] } : {}),
        [FIELD_IDS.versions.assetRecordIdRollup]: assetId,
        [FIELD_IDS.versions.versionNumber]: versionNumber,
        [FIELD_IDS.versions.reviewStatus]: status,
        [FIELD_IDS.versions.submissionDatetime]: new Date(Date.UTC(2026, 1, 1) + submitted * 3_600_000).toISOString(),
        ...(reviewer ? { [FIELD_IDS.versions.reviewer]: reviewer } : {}),
      },
    };
  }

  /**
   * An Airtable stand-in for the list endpoint of the two tables: it applies the formula, sends only the
   * fields in the request and sends pages of 100. It knows the formula shapes of the queue reads and
   * fails on another one.
   */
  function fakeAirtable(assets: Row[], versions: Row[]) {
    const requests: Array<{ table: 'assets' | 'versions'; formula: string }> = [];
    const text = (value: unknown): string =>
      Array.isArray(value) ? value.map(text).join(', ') : typeof value === 'string' ? value : '';
    const isApp = (row: Row) =>
      [FIELD_IDS.assets.capabilities, FIELD_IDS.assets.clientId, FIELD_IDS.assets.visibility].some((fieldId) => text(row.fields[fieldId]) !== '');

    function matches(row: Row, formula: string): boolean {
      if (formula === APP_SCOPE) return isApp(row);
      const scoped = `AND(${APP_SCOPE},`;
      if (formula.startsWith(scoped)) return isApp(row) && matches(row, formula.slice(scoped.length, -1));
      const inner = /^OR\((.*)\)$/.exec(formula)?.[1];
      if (inner === undefined) throw new Error(`Unexpected formula: ${formula}`);
      const ids = [...inner.matchAll(/RECORD_ID\(\) = '([^']+)'/g)].map((match) => match[1]);
      if (ids.length > 0) return ids.includes(row.id);
      const equals = [...inner.matchAll(/\{(fld\w+)\} = '([^']+)'/g)];
      if (equals.length > 0) return equals.some(([, fieldId, value]) => text(row.fields[fieldId]) === value);
      const finds = [...inner.matchAll(/FIND\('([^']+)', LOWER\((.*?) & ''\)\) > 0/g)];
      if (finds.length === 0) throw new Error(`Unexpected formula: ${formula}`);
      return finds.some(([, keyword, fields]) =>
        [...fields.matchAll(/\{(fld\w+)\}/g)]
          .map(([, fieldId]) => text(row.fields[fieldId]))
          .join('|')
          .toLowerCase()
          .includes(keyword));
    }

    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const table = url.pathname.endsWith(`/${TABLE_IDS.assets}`)
        ? 'assets'
        : url.pathname.endsWith(`/${TABLE_IDS.assetVersions}`) ? 'versions' : null;
      if (!table) return new Response('not found', { status: 404 });
      const formula = url.searchParams.get('filterByFormula') ?? '';
      requests.push({ table, formula });
      const fieldIds = url.searchParams.getAll('fields[]');
      const rows = (table === 'assets' ? assets : versions).filter((row) => formula === '' || matches(row, formula));
      const start = Number(url.searchParams.get('offset') ?? 0);
      return jsonResponse({
        records: rows.slice(start, start + 100).map((row) => ({
          id: row.id,
          createdTime: row.createdTime,
          fields: Object.fromEntries(Object.entries(row.fields).filter(([fieldId]) => fieldIds.includes(fieldId))),
        })),
        ...(start + 100 < rows.length ? { offset: String(start + 100) } : {}),
      });
    });

    return { client: new AirtableClient({ apiKey: 'token', fetchFn }), requests };
  }

  function fixture() {
    const assets: Row[] = [
      // The latest version decides, and the asset lookups agree.
      app('recAppReady', '🆕Ready for Review'),
      app('recAppTraining', 'Training Check'),
      app('recAppResponse', '🔁Response to Review'),
      app('recAppHold', '⏸️On Hold'),
      // An older version is open and the latest version is approved: the app is not in an open queue.
      app('recAppOldOpen', '✅Approved', ['📤Changes Requested']),
      // The latest version has an error status, which gives no queue status. The asset lookup decides.
      app('recAppError', '🚨Error: Review Not Started', ['⏸️On Hold']),
      // No version: the asset lookup decides.
      app('recAppNoVersion', '🆕Ready for Review'),
      // The asset lookups show an older version, and the version with the highest number is in review.
      app('recAppLinkOrder', '❌Rejected (No Notification)', ['❌Rejected (No Notification)']),
      // The version has the asset id only in the rollup field.
      app('recAppRollupOnly', '✅Approved', []),
      app('recAppApproved', '✅Approved', []),
      template('recTemplateReady', '🆕Ready for Review'),
    ];
    const versions: Row[] = [
      version('recV-ready-1', 'recAppReady', 1, '✅Approved', other),
      version('recV-ready-2', 'recAppReady', 2, '🆕Ready for Review', me),
      version('recV-training-1', 'recAppTraining', 1, 'Training Check', me),
      version('recV-response-1', 'recAppResponse', 1, '🔁Response to Review', me),
      version('recV-hold-1', 'recAppHold', 1, '⏸️On Hold', other),
      version('recV-oldopen-1', 'recAppOldOpen', 1, '📤Changes Requested', me),
      version('recV-oldopen-2', 'recAppOldOpen', 2, '✅Approved', me),
      version('recV-error-1', 'recAppError', 1, '🚨Error: Review Not Started', other),
      version('recV-linkorder-3', 'recAppLinkOrder', 3, '🏃🏾In Review', other),
      version('recV-linkorder-2', 'recAppLinkOrder', 2, '❌Rejected (No Notification)', other),
      version('recV-rollup-1', 'recAppRollupOnly', 1, '🆕Ready for Review', undefined, false),
      version('recV-approved-1', 'recAppApproved', 1, '✅Approved', me),
      version('recV-template-1', 'recTemplateReady', 1, '🆕Ready for Review', me),
    ];
    return { assets, versions };
  }

  const ids = (items: Array<{ assetId: string }>) => items.map((item) => item.assetId).sort();

  it('returns the rows of the full scan for each filtered status and for the four in one read', async () => {
    const { assets, versions } = fixture();
    const fullScan = (await fakeAirtable(assets, versions).client.listAssetQueueDetailed({ limit: 500 })).items;
    const rowsOf = (statuses: AppReviewQueueStatus[]) =>
      fullScan.filter((item) => item.normalizedStatus && statuses.includes(item.normalizedStatus));

    for (const status of PREFILTERED) {
      const { client, requests } = fakeAirtable(assets, versions);
      const result = await client.listAssetQueueDetailed({ status, assigned: 'any', limit: 500 });
      expect(result.items).toEqual(rowsOf([status]));
      expect(requests.some((request) => request.formula === APP_SCOPE)).toBe(false);
    }

    const { client, requests } = fakeAirtable(assets, versions);
    const all = await client.listAssetQueueDetailed({ statuses: PREFILTERED, limit: 500 });
    expect(all.items).toEqual(rowsOf(PREFILTERED));
    expect(requests.some((request) => request.formula === APP_SCOPE)).toBe(false);

    // The fixture has each case in the result that it belongs to.
    expect(ids(rowsOf(['ready_to_review']))).toEqual(['recAppNoVersion', 'recAppReady', 'recAppRollupOnly']);
    expect(ids(rowsOf(['in_review']))).toEqual(['recAppLinkOrder', 'recAppTraining']);
    expect(ids(rowsOf(['changes_requested']))).toEqual(['recAppResponse']);
    expect(ids(rowsOf(['on_hold']))).toEqual(['recAppError', 'recAppHold']);
  });

  it('sends the status words to Airtable for the version field and for the three asset status fields', async () => {
    const { assets, versions } = fixture();
    const { client, requests } = fakeAirtable(assets, versions);
    await client.listAssetQueueDetailed({ status: 'on_hold' });

    expect(requests[0]).toEqual({
      table: 'versions',
      formula: `OR(FIND('on hold', LOWER({${FIELD_IDS.versions.reviewStatus}} & '')) > 0)`,
    });
    expect(requests[1]).toEqual({
      table: 'assets',
      formula: `AND(${APP_SCOPE},OR(FIND('on hold', LOWER({${FIELD_IDS.assets.latestReviewStatus}} & '|' & {${FIELD_IDS.assets.openReviewStatus}} & '|' & {${FIELD_IDS.assets.marketplaceStatus}} & '')) > 0))`,
    });
  });

  it('scans all app assets for a status that most of the table has', async () => {
    const { assets, versions } = fixture();
    const { client, requests } = fakeAirtable(assets, versions);
    const result = await client.listAssetQueueDetailed({ status: 'approved', limit: 500 });

    expect(ids(result.items)).toEqual(['recAppApproved', 'recAppOldOpen']);
    expect(requests[0]).toEqual({ table: 'assets', formula: APP_SCOPE });
    expect(requests.some((request) => request.formula.includes('FIND('))).toBe(false);

    const mixed = fakeAirtable(assets, versions);
    await mixed.client.listAssetQueueDetailed({ statuses: ['in_review', 'approved'], limit: 500 });
    expect(mixed.requests[0]).toEqual({ table: 'assets', formula: APP_SCOPE });
  });

  it('keeps only the apps of one reviewer', async () => {
    const { assets, versions } = fixture();
    const { client } = fakeAirtable(assets, versions);
    const result = await client.listAssetQueueDetailed({
      statuses: PREFILTERED,
      reviewerEmail: ' Reviewer.One@Example.com ',
      limit: 500,
    });

    expect(ids(result.items)).toEqual(['recAppReady', 'recAppResponse', 'recAppTraining']);
  });

  it('asks for the assets of the matching versions in groups of 50 and gets no template back', async () => {
    const assets: Row[] = [app('recAppReady', '❌Rejected (No Notification)', [])];
    const versions: Row[] = [version('recV-app', 'recAppReady', 1, '🆕Ready for Review', me)];
    for (let index = 0; index < 120; index += 1) {
      assets.push(template(`recTemplate${index}`, '🆕Ready for Review'));
      versions.push(version(`recV-template-${index}`, `recTemplate${index}`, 1, '🆕Ready for Review', other));
    }
    const { client, requests } = fakeAirtable(assets, versions);
    const result = await client.listAssetQueueDetailed({ status: 'ready_to_review', limit: 500 });

    expect(ids(result.items)).toEqual(['recAppReady']);
    // 121 versions: two pages. 121 assets that the asset read did not return: three groups.
    expect(requests.filter((request) => request.table === 'versions' && request.formula.includes('FIND('))).toHaveLength(2);
    const groups = requests.filter((request) => request.formula.includes('RECORD_ID()'));
    expect(groups.map((request) => request.formula.match(/RECORD_ID\(\)/g)?.length)).toEqual([50, 50, 21]);
    expect(groups.every((request) => request.table === 'assets' && request.formula.startsWith(`AND(${APP_SCOPE},`))).toBe(true);
  });
});

describe('normalizeStatusValue', () => {
  it('gives each Airtable review status its queue status', () => {
    const expected: Record<(typeof REVIEW_STATUS_OPTIONS)[number], AppReviewQueueStatus | null> = {
      '🆕Ready for Review': 'ready_to_review',
      '🏃🏾In Review': 'in_review',
      'Training Check': 'in_review',
      '👀Admin Feedback Review': 'in_review',
      '👀Managed Feedback Review': 'in_review',
      '📤Changes Requested': 'changes_requested',
      '📤Changes Requested (No Notification)': 'changes_requested',
      '🔁Response to Review': 'changes_requested',
      '👀Admin Approval Review': 'in_review',
      '✅Approved': 'approved',
      '✅Approved (No Notification)': 'approved',
      '⏸️On Hold': 'on_hold',
      '👀Admin Rejection Review': 'in_review',
      '❌Rejected': 'rejected',
      '❌Rejected (No Notification)': 'rejected',
      '🚨Error: Reason Missing': null,
      '🚨Error: Release Missing': null,
      '🚨Error: Feedback Missing': null,
      '🚨Error: Review Not Started': null,
      '🚨Error: Field Missing (Email, Type, etc.)': null,
      '🚨Error: Publishing Checklist Incomplete': null,
      '☠️Archived': 'archived',
      '☠️Archived (Auto)': 'archived',
    };

    for (const status of REVIEW_STATUS_OPTIONS) {
      expect([status, normalizeStatusValue(status)]).toEqual([status, expected[status]]);
    }
    expect(normalizeStatusValue('5️⃣Rejected❌')).toBe('rejected');
    expect(normalizeStatusValue('1️⃣Upcoming🆕')).toBeNull();
    // The first match in the order of the table wins, as before.
    expect(normalizeStatusValue('Ready (in review)')).toBe('ready_to_review');
  });
});

describe('AirtableClient queue stats aggregation', () => {
  function statsVersionRecord(
    id: string,
    assetId: string,
    submissionDatetime: string,
    reviewType: string,
    reviewStatus: string,
    versionNumber = 1,
  ) {
    return {
      id,
      createdTime: submissionDatetime,
      fields: {
        [FIELD_IDS.versions.assetLink]: [assetId],
        [FIELD_IDS.versions.assetRecordIdRollup]: [assetId],
        [FIELD_IDS.versions.versionNumber]: versionNumber,
        [FIELD_IDS.versions.reviewStatus]: reviewStatus,
        [FIELD_IDS.versions.reviewType]: reviewType,
        [FIELD_IDS.versions.submissionDatetime]: submissionDatetime,
      },
    };
  }

  function createStatsClient(versions: unknown[], assets: unknown[]) {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith(`/${TABLE_IDS.assetVersions}`)) {
        return jsonResponse({ records: versions });
      }
      if (url.pathname.endsWith(`/${TABLE_IDS.assets}`)) {
        return jsonResponse({ records: assets });
      }
      return new Response('not found', { status: 404 });
    });
    return { client: new AirtableClient({ apiKey: 'token', fetchFn }), fetchFn };
  }

  it('aggregates in-window app submissions across two dimensions and excludes out-of-scope versions', async () => {
    const { client, fetchFn } = createStatsClient(
      [
        statsVersionRecord('verJun', 'recAsset', '2026-06-15T12:00:00.000Z', 'New Asset', '✅Approved'),
        statsVersionRecord('verJul', 'recAsset2', '2026-07-10T12:00:00.000Z', 'Meta Update', '🚫Rejected'),
        statsVersionRecord('verTemplate', 'recTemplate', '2026-07-01T12:00:00.000Z', 'New Asset', '✅Approved'),
        // Returned by the (slack-widened) formula pre-filter but outside the exact window.
        statsVersionRecord('verOld', 'recAsset', '2026-01-05T12:00:00.000Z', 'New Asset', '✅Approved'),
      ],
      [
        assetRecord('recAsset'),
        assetRecord('recAsset2'),
        { id: 'recTemplate', fields: { [FIELD_IDS.assets.name]: 'Template Record' } },
      ],
    );

    const stats = await client.getQueueStats({
      groupBy: ['month', 'review_type'],
      submittedAfter: '2026-06-01',
      submittedBefore: '2026-08-20',
    });

    expect(stats.total).toBe(2);
    expect(stats.outOfScopeVersionsExcluded).toBe(1);
    expect(stats.window).toEqual({
      submittedAfter: '2026-06-01T00:00:00.000Z',
      submittedBefore: '2026-08-20T23:59:59.999Z',
    });
    expect(stats.groups).toEqual([
      { key: '2026-06', count: 1, breakdown: [{ key: 'New Asset', count: 1 }] },
      { key: '2026-07', count: 1, breakdown: [{ key: 'Meta Update', count: 1 }] },
    ]);

    const versionsCall = fetchFn.mock.calls
      .map((call) => new URL(String(call[0])))
      .find((url) => url.pathname.endsWith(`/${TABLE_IDS.assetVersions}`));
    const formula = versionsCall?.searchParams.get('filterByFormula') ?? '';
    expect(formula).toContain('IS_BEFORE');
    expect(formula).toContain('IS_AFTER');
    expect(formula).toContain(FIELD_IDS.versions.submissionDatetime);
  });

  it('counts latest version per asset when count mode is assets', async () => {
    const { client } = createStatsClient(
      [
        statsVersionRecord('ver1', 'recAsset', '2026-06-01T12:00:00.000Z', 'New Asset', '✅Approved', 1),
        statsVersionRecord('ver2', 'recAsset', '2026-07-01T12:00:00.000Z', 'Asset Update', '✅Approved', 2),
      ],
      [assetRecord('recAsset')],
    );

    const stats = await client.getQueueStats({ groupBy: ['review_type'], countMode: 'assets' });

    expect(stats.total).toBe(1);
    expect(stats.groups).toEqual([{ key: 'Asset Update', count: 1 }]);
  });

  it('rejects malformed window bounds before calling Airtable', async () => {
    const { client, fetchFn } = createStatsClient([], []);

    await expect(client.getQueueStats({ submittedAfter: 'not-a-date' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });
});


describe('reviewer assignment is read-only at the writer', () => {
  it.each([{ id: 'usrMicah' }, null])('rejects %j before contacting Airtable', async (reviewer) => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ records: [versionRecord('recVersion')] }));
    const client = new AirtableClient({ apiKey: 'token', fetchFn });
    await expect(client.updateVersionReview('recVersion', { reviewer, review_status: '🏃🏾In Review' })).rejects.toMatchObject({ code: 'REVIEWER_ASSIGNMENT_READ_ONLY' });
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('setVersionZendeskTicket', () => {
  it('enforces a fresh-read precondition and patches only 🧘ZD ID', async () => {
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    const versionRecord = (zd?: string) => ({ id: 'recAppVersion', createdTime: '2026-09-29T00:00:00.000Z', fields: { [FIELD_IDS.versions.assetLink]: ['recAppAsset'], ...(zd ? { [FIELD_IDS.versions.zendeskTicketId]: zd } : {}) } });
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (method === 'PATCH') return new Response(JSON.stringify({ records: [versionRecord('1200001')] }), { status: 200 });
      return new Response(JSON.stringify(versionRecord('1188879')), { status: 200 });
    });
    const client = new AirtableClient({ apiKey: 'k', baseId: 'appTest', fetchFn: fetchFn as unknown as typeof fetch });
    await expect(client.setVersionZendeskTicket('recAppVersion', '1200001', null)).rejects.toMatchObject({ code: 'VERSION_TICKET_CONFLICT' });
    await expect(client.setVersionZendeskTicket('recAppVersion', 'abc', '1188879')).rejects.toMatchObject({ code: 'INVALID_TICKET_ID' });
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(0);
    const result = await client.setVersionZendeskTicket('recAppVersion', '1200001', '1188879');
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.body).toEqual({ returnFieldsByFieldId: true, records: [{ id: 'recAppVersion', fields: { [FIELD_IDS.versions.zendeskTicketId]: '1200001' } }] });
    expect(patch?.url).not.toContain('returnFieldsByFieldId');
    expect(result.previousTicketId).toBe('1188879');
  });
});

describe('write responses keyed by field id', () => {
  // Airtable reads returnFieldsByFieldId from the body of a POST or PATCH. With the option in the
  // query string only, it answers with fields keyed by field name. This fake does the same.
  function airtableLikeFetch(stored: { id: string; createdTime?: string; fields: Record<string, unknown> }) {
    return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { returnFieldsByFieldId?: boolean; records: Array<{ fields: Record<string, unknown> }> };
      const fields = { ...stored.fields, ...body.records[0]?.fields };
      const byName = Object.fromEntries(Object.values(fields).map((value, index) => [`Field name ${index}`, value]));
      return jsonResponse({ records: [{ ...stored, fields: body.returnFieldsByFieldId === true ? fields : byName }] });
    });
  }

  it('returns the full version after a review update', async () => {
    const reviewer = { id: 'usrReviewer', email: 'reviewer@example.com', name: 'Reviewer' };
    const fetchFn = airtableLikeFetch(versionRecord('recVersion', reviewer));
    const client = new AirtableClient({ apiKey: 'token', fetchFn: fetchFn as unknown as typeof fetch });

    const updated = await client.updateVersionReview('recVersion', {
      review_status: '❌Rejected',
      rejection_reason: 'Other',
      rejection_feedback: 'Not ready.',
    });

    expect(updated).toMatchObject({
      versionId: 'recVersion',
      assetId: 'recAsset',
      versionNumber: 3,
      reviewType: 'New Asset',
      reviewStatus: '❌Rejected',
      rejectionReason: 'Other',
      rejectionFeedback: 'Not ready.',
      reviewer: { id: 'usrReviewer' },
    });
    const url = new URL(String(fetchFn.mock.calls[0]?.[0]));
    expect(url.searchParams.has('returnFieldsByFieldId')).toBe(false);
  });

  it('does not report a written app asset as out of scope', async () => {
    const fetchFn = airtableLikeFetch(assetRecord('recAsset'));
    const client = new AirtableClient({ apiKey: 'token', fetchFn: fetchFn as unknown as typeof fetch });

    const updated = await client.updateAssetMetadata('recAsset', { app_name: 'Renamed App' });

    expect(updated).toMatchObject({ assetId: 'recAsset', appName: 'Renamed App', marketplaceStatus: '1️⃣Upcoming🆕' });
  });

  it('returns the created exception item with its fields', async () => {
    const fetchFn = airtableLikeFetch({ id: 'recException', fields: {} });
    const client = new AirtableClient({ apiKey: 'token', fetchFn: fetchFn as unknown as typeof fetch });

    const created = await client.createExceptionItem({ item: 'Missing source maps', asset_version_id: 'recVersion', asset_id: 'recAsset' });

    expect(created).toMatchObject({ exceptionItemId: 'recException', item: 'Missing source maps', assetVersionId: 'recVersion', assetId: 'recAsset' });
  });
});

describe('AirtableClient.getVersionTicketCcContext (CRE-2567)', () => {
  const V = FIELD_IDS.versions;
  const A = FIELD_IDS.assets;

  function clientFor(version: Record<string, unknown> | null, asset: Record<string, unknown> | null) {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`/${TABLE_IDS.assetVersions}/recVersion1`)) {
        return version ? jsonResponse({ id: 'recVersion1', fields: version }) : jsonResponse({ error: 'NOT_FOUND' }, 404);
      }
      if (url.includes(`/${TABLE_IDS.assets}/recAsset1`)) {
        return asset ? jsonResponse({ id: 'recAsset1', fields: asset }) : jsonResponse({ error: 'NOT_FOUND' }, 404);
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    return new AirtableClient({ apiKey: 'token', fetchFn: fetchFn as unknown as typeof fetch });
  }

  it('reads the ticket ID from the version and the account email from its app asset', async () => {
    const client = clientFor(
      { [V.assetLink]: ['recAsset1'], [V.zendeskTicketId]: '1000001' },
      { [A.clientId]: 'client_123', [A.creatorWfAccountEmail]: ['account@acme.example'] },
    );

    expect(await client.getVersionTicketCcContext('recVersion1')).toEqual({
      versionId: 'recVersion1',
      assetId: 'recAsset1',
      isApp: true,
      zendeskTicketId: '1000001',
      wfAccountEmails: ['account@acme.example'],
    });
  });

  it('uses the override when it is set', async () => {
    const client = clientFor(
      { [V.assetLink]: ['recAsset1'], [V.zendeskTicketId]: '1000001' },
      {
        [A.clientId]: 'client_123',
        [A.creatorWfAccountEmail]: ['account@acme.example'],
        [A.creatorWfAccountEmailOverride]: 'owner@acme.example',
      },
    );

    expect((await client.getVersionTicketCcContext('recVersion1'))?.wfAccountEmails).toEqual(['owner@acme.example']);
  });

  it('marks a template or library asset as not an app', async () => {
    const client = clientFor(
      { [V.assetLink]: ['recAsset1'], [V.zendeskTicketId]: '1000001' },
      { [A.name]: 'A template', [A.creatorWfAccountEmail]: ['account@acme.example'] },
    );

    expect((await client.getVersionTicketCcContext('recVersion1'))?.isApp).toBe(false);
  });

  it('returns null for a missing version and no emails for a missing asset', async () => {
    expect(await clientFor(null, null).getVersionTicketCcContext('recVersion1')).toBeNull();
    expect(
      await clientFor({ [V.assetLink]: ['recAsset1'], [V.zendeskTicketId]: '1000001' }, null).getVersionTicketCcContext(
        'recVersion1',
      ),
    ).toEqual({ versionId: 'recVersion1', assetId: 'recAsset1', isApp: false, zendeskTicketId: '1000001', wfAccountEmails: [] });
  });
});
