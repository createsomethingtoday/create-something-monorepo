import { describe, expect, it } from 'vitest';

import { RATE_LIMIT_CALLS, collectIds, createD1AuditStore, createMemoryAuditStore, hashArgs, hashDraftText, isRateLimited, rateWindowStart, type AuditRow } from './audit.js';
import type { ProposalD1Like } from './proposals.js';

const row = (over: Partial<AuditRow> = {}): AuditRow => ({
  id: 'aud_1', at: '2026-03-02T09:00:00.000Z', actor: 'bot:reviewbot#bot-read', profile: 'bot-read', tool: 'app_review_get_version', toolClass: 'read',
  versionIds: ['recV1'], argsHash: hashArgs({ version_id: 'recV1' }), outcome: 'started', errorCode: null, approver: null, ...over,
});

async function sqliteD1(): Promise<ProposalD1Like> {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  return {
    prepare(query: string) {
      return {
        bind: (...values: unknown[]) => ({
          first: async <T>() => (db.prepare(query).get(...(values as never[])) as T | undefined) ?? null,
          run: async () => ({ meta: { changes: Number(db.prepare(query).run(...(values as never[])).changes) } }),
          all: async <T>() => ({ results: db.prepare(query).all(...(values as never[])) as T[] }),
        }),
        all: async <T>() => ({ results: db.prepare(query).all() as T[] }),
        run: async () => db.exec(query),
      };
    },
  };
}

describe('collectIds', () => {
  it('finds version, asset and proposal ids anywhere in the arguments, once each', () => {
    expect(collectIds({ version_id: 'recV1', items: [{ args: { version_id: 'recV2', asset_id: 'recA' } }, { args: { version_id: 'recV1' } }], proposal_id: 'prop_x', note: 'recNot' })).toEqual(['recV1', 'recV2', 'recA', 'prop_x']);
  });
  it('ignores values that are not strings, and handles no arguments', () => {
    expect(collectIds({ version_id: 5, asset_id: '' })).toEqual([]);
    expect(collectIds(undefined)).toEqual([]);
    expect(collectIds('version_id')).toEqual([]);
  });
});

describe('collectIds limits', () => {
  it('cuts each id at 64 characters and the list at 50 ids', () => {
    expect(collectIds({ version_id: 'r'.repeat(200) })).toEqual(['r'.repeat(64)]);
    const many = collectIds({ items: Array.from({ length: 80 }, (_, i) => ({ version_id: `rec${i}` })) });
    expect(many).toHaveLength(50);
    expect(many[0]).toBe('rec0');
    expect(many[49]).toBe('rec49');
  });
});

describe('the rate limit rule', () => {
  it('refuses at 120 calls in the window and not before', () => {
    expect(RATE_LIMIT_CALLS).toBe(120);
    expect(isRateLimited(119)).toBe(false);
    expect(isRateLimited(120)).toBe(true);
    expect(rateWindowStart(Date.parse('2026-03-02T09:01:00Z'))).toBe('2026-03-02T09:00:00.000Z');
  });
});

describe('draft hashes and call counts', () => {
  it('hashes the trimmed text', () => {
    expect(hashDraftText('  a draft \n')).toBe(hashDraftText('a draft'));
    expect(hashDraftText('a draft')).not.toBe(hashDraftText('a draft.'));
  });

  it.each(['memory', 'd1'] as const)('%s: counts the rows of one bot account since a time, over every profile, and stores a draft hash per version', async (kind) => {
    const store = kind === 'memory' ? createMemoryAuditStore() : createD1AuditStore(await sqliteD1());
    await store.insert(row({ id: 'a1', at: '2026-03-02T09:00:30.000Z' }));
    await store.insert(row({ id: 'a2', at: '2026-03-02T09:00:40.000Z', actor: 'bot:reviewbot#bot-decide' }));
    await store.insert(row({ id: 'a3', at: '2026-03-02T08:00:00.000Z' }));
    await store.insert(row({ id: 'a4', at: '2026-03-02T09:00:40.000Z', actor: 'bot:reviewbot_two#bot-read' }));
    await store.insert(row({ id: 'a5', at: '2026-03-02T09:00:40.000Z', actor: 'acct_example' }));
    expect(await store.countSince('bot:reviewbot', '2026-03-02T09:00:00.000Z')).toBe(2);
    expect(await store.countSince('bot:reviewbot', '2026-03-02T09:00:35.000Z')).toBe(1);
    expect(await store.countSince('acct_example', '2026-03-02T09:00:00.000Z')).toBe(1);
    expect(await store.lastDraftHash('recV1')).toBeNull();
    await store.saveDraftHash('recV1', 'h1', '2026-03-02T09:00:00.000Z');
    await store.saveDraftHash('recV1', 'h2', '2026-03-02T09:01:00.000Z');
    expect(await store.lastDraftHash('recV1')).toBe('h2');
    expect(await store.lastDraftHash('recV2')).toBeNull();
  });
});

describe('hashArgs', () => {
  it('is a SHA-256 of the canonical JSON: key order does not matter, a value does', () => {
    expect(hashArgs({ a: 1, b: { c: 2, d: 3 } })).toBe(hashArgs({ b: { d: 3, c: 2 }, a: 1 }));
    expect(hashArgs({ a: 1 })).not.toBe(hashArgs({ a: 2 }));
    expect(hashArgs({ a: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('the D1 call record', () => {
  it('creates its table, stores the row without the arguments, and updates the outcome', async () => {
    const d1 = await sqliteD1();
    const store = createD1AuditStore(d1);
    await store.insert(row());
    await store.setOutcome('aud_1', 'error', 'SOME_CODE');
    const stored = (await d1.prepare('SELECT * FROM app_review_bot_audit WHERE id = ?').bind('aud_1').first()) as Record<string, unknown>;
    expect(stored).toMatchObject({ id: 'aud_1', actor: 'bot:reviewbot#bot-read', profile: 'bot-read', tool: 'app_review_get_version', tool_class: 'read', version_ids_json: '["recV1"]', outcome: 'error', error_code: 'SOME_CODE' });
    expect(Object.keys(stored)).toEqual(['id', 'at', 'actor', 'profile', 'tool', 'tool_class', 'version_ids_json', 'args_hash', 'outcome', 'error_code', 'approver']);
  });

  it('rejects an insert with a repeated id, so a duplicate row is never silent', async () => {
    const store = createD1AuditStore(await sqliteD1());
    await store.insert(row());
    await expect(store.insert(row())).rejects.toThrow();
  });
});

describe('the memory call record', () => {
  it('keeps a copy of each row and updates by id', async () => {
    const store = createMemoryAuditStore();
    const source = row();
    await store.insert(source);
    source.versionIds.push('changed');
    await store.setOutcome('aud_1', 'ok');
    expect(store.rows[0]).toMatchObject({ versionIds: ['recV1'], outcome: 'ok', errorCode: null });
  });
});
