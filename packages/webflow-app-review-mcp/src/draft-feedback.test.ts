import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describe, expect, it, vi } from 'vitest';

import { createMemoryAuditStore, hashDraftText } from './audit.js';
import type { AirtableClient } from './airtable.js';
import type { AccessProfile } from './profiles.js';
import { registerTools } from './tools.js';

const BANNER = 'Draft by the review bot. Not read by a person yet. Not sent.';
const BOT_PROFILES: AccessProfile[] = ['bot-draft', 'bot-decide'];

type Answer = { ok: boolean; data?: any; error?: { code: string } };

function setup(profile: AccessProfile, version: { reviewStatus?: string; reviewFeedback?: string | null } = {}, lastSaved?: string) {
  const audit = createMemoryAuditStore();
  if (lastSaved !== undefined) audit.draftHashes.set('recV1', hashDraftText(lastSaved));
  let handler: ((args: Record<string, unknown>) => Promise<{ content: Array<{ text: string }> }>) | undefined;
  const server = {
    tool(name: string, _d: string, _s: unknown, h: typeof handler) {
      if (name === 'app_review_save_draft_feedback') handler = h;
    },
  } as unknown as McpServer;
  const updateVersionReview = vi.fn().mockResolvedValue({ versionId: 'recV1' });
  const client = {
    getAssetById: vi.fn().mockResolvedValue({ assetId: 'recAsset' }),
    getVersionById: vi.fn().mockResolvedValue({ versionId: 'recV1', assetId: 'recAsset', reviewStatus: '🏃🏾In Review', reviewFeedback: null, ...version }),
    updateVersionReview,
  } as unknown as AirtableClient;
  registerTools(server, () => client, () => null, () => null, () => null, () => ({}), () => ({}), { profile, audit });
  const save = async (review_feedback: string): Promise<Answer> => JSON.parse((await handler!({ version_id: 'recV1', review_feedback })).content[0]!.text) as Answer;
  return { save, updateVersionReview, audit };
}

describe('the draft tool under a bot profile', () => {
  it.each(BOT_PROFILES)('%s: adds the banner line to the saved text and marks the call', async (profile) => {
    const { save, updateVersionReview } = setup(profile);
    const answer = await save('Two scopes are unused.');
    expect(answer.ok).toBe(true);
    expect(answer.data.via).toBe(profile);
    expect(updateVersionReview).toHaveBeenCalledWith('recV1', { review_feedback: `${BANNER}\nTwo scopes are unused.` });
  });

  it('does not add the banner a second time', async () => {
    const { save, updateVersionReview } = setup('bot-draft');
    await save(`${BANNER}\nTwo scopes are unused.`);
    expect(updateVersionReview).toHaveBeenCalledWith('recV1', { review_feedback: `${BANNER}\nTwo scopes are unused.` });
  });

  it.each(['A reviewer wrote this.', '  Needs a second look.', 'Draft by someone else.'])('refuses to overwrite text it did not write: %s', async (existing) => {
    const { save, updateVersionReview } = setup('bot-draft', { reviewFeedback: existing });
    expect(await save('New draft')).toMatchObject({ ok: false, error: { code: 'DRAFT_WOULD_OVERWRITE' } });
    expect(updateVersionReview).not.toHaveBeenCalled();
  });

  it('replaces its own earlier draft, and writes into an empty or blank field', async () => {
    const own = setup('bot-draft', { reviewFeedback: `${BANNER}\nOld draft` }, `${BANNER}\nOld draft`);
    expect((await own.save('New draft')).ok).toBe(true);
    expect(own.updateVersionReview).toHaveBeenCalledWith('recV1', { review_feedback: `${BANNER}\nNew draft` });
    for (const blank of ['', '   \n', null]) {
      const empty = setup('bot-draft', { reviewFeedback: blank });
      expect((await empty.save('New draft')).ok).toBe(true);
    }
  });

  it('stores the hash of what it saved, so the next save may replace it', async () => {
    const first = setup('bot-draft');
    await first.save('First draft.');
    expect(first.audit.draftHashes.get('recV1')).toBe(hashDraftText(`${BANNER}\nFirst draft.`));
  });

  it('refuses to replace a draft that a reviewer edited and left under the banner', async () => {
    const edited = setup('bot-draft', { reviewFeedback: `${BANNER}\nOld draft, with my fix.` }, `${BANNER}\nOld draft`);
    expect(await edited.save('New draft')).toMatchObject({ ok: false, error: { code: 'DRAFT_WOULD_OVERWRITE' } });
    expect(edited.updateVersionReview).not.toHaveBeenCalled();
    // Banner text with no stored hash is not provably the bot's own either.
    const unknown = setup('bot-draft', { reviewFeedback: `${BANNER}\nOld draft` });
    expect(await unknown.save('New draft')).toMatchObject({ ok: false, error: { code: 'DRAFT_WOULD_OVERWRITE' } });
  });

  it.each(['✅Approved', '✅Approved (No Notification)', '❌Rejected', '📤Changes Requested', '⏸️On Hold', '👀Admin Approval Review', '☠️Archived', '🚨Error: Reason Missing', ''])(
    'refuses a version in the status "%s"',
    async (reviewStatus) => {
      const { save, updateVersionReview } = setup('bot-draft', { reviewStatus });
      expect(await save('Draft')).toMatchObject({ ok: false, error: { code: 'VERSION_NOT_IN_REVIEW' } });
      expect(updateVersionReview).not.toHaveBeenCalled();
    },
  );

  it.each(['🆕Ready for Review', '🏃🏾In Review', '🔁Response to Review'])('accepts a version in the status "%s"', async (reviewStatus) => {
    expect((await setup('bot-draft', { reviewStatus }).save('Draft')).ok).toBe(true);
  });
});

describe('the draft tool holds no credential under a bot profile', () => {
  const shapes: Array<[string, string]> = [
    ['a label and a value', 'The test login is password: Zq7-fake-value9 on the demo site.'],
    ['a markdown table row', 'Credentials found in the notes:\n| Password | Zq7-fake-value9 |'],
    ['a token with no label', `Found in the bundle: ${'sk_' + 'live_' + 'x'.repeat(24)}`],
    ['markup around the label', '**Password:** Zq7-fake-value9'],
  ];
  it.each(shapes)('refuses %s with DRAFT_HOLDS_CREDENTIAL and stores nothing', async (_label, text) => {
    for (const profile of BOT_PROFILES) {
      const { save, updateVersionReview } = setup(profile);
      expect(await save(text)).toMatchObject({ ok: false, error: { code: 'DRAFT_HOLDS_CREDENTIAL' } });
      expect(updateVersionReview).not.toHaveBeenCalled();
    }
  });

  it('saves a plain draft, and leaves the reviewer profile unchecked', async () => {
    expect((await setup('bot-draft').save('The password field is not masked in the form.')).ok).toBe(true);
    const reviewer = setup('reviewer');
    expect((await reviewer.save('| Password | Zq7-fake-value9 |')).ok).toBe(true);
    expect(reviewer.updateVersionReview).toHaveBeenCalledTimes(1);
  });
});

describe('the draft tool under the reviewer profile', () => {
  it('is unchanged: no banner, no via, existing text replaced, any status', async () => {
    const { save, updateVersionReview } = setup('reviewer', { reviewStatus: '✅Approved', reviewFeedback: 'Reviewer text' });
    const answer = await save('Draft text');
    expect(answer.ok).toBe(true);
    expect(answer.data).not.toHaveProperty('via');
    expect(updateVersionReview).toHaveBeenCalledWith('recV1', { review_feedback: 'Draft text' });
  });
});
