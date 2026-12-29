import { isPageFormat } from './page-transcript';
import { atOrAfter, rolloutCutoff } from './rollout';
import { writeInlineTranscript } from './inline-transcript';
import { blockText, textBlock, type TranscriptPlan, type WriteJournal } from './indexed-transcript';
import { Gate, GATE_FIELDS, gateCreationProperties, gateToken, propertyText } from './readiness-gate';
import type { Env, NotionPageSummary, NotionWriteResult, ParsedTranscript, TranscriptCandidate } from './types';

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
const MAX_RICH_TEXT_CONTENT = 1900;
const DEFAULT_STATUS = 'Active';
const DEFAULT_SOURCE = 'Internal';
const DEFAULT_TYPE = 'Meeting';
const DEFAULT_ATTENDEES_PROPERTY = 'Attendees';

type BlockObject = Record<string, unknown>;
type PageObject = Record<string, any>;

interface QueryResult {
  results: PageObject[];
  has_more?: boolean;
  next_cursor?: string | null;
}

interface BlockListResult {
  results: BlockObject[];
  has_more?: boolean;
  next_cursor?: string | null;
}

interface HubRpcPayload {
  result?: HubToolResult;
  error?: unknown;
}

interface HubToolResult {
  isError?: boolean;
  content?: Array<{ type?: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
}

export interface NotionTransport {
  createChildPage?(parent: string, title: string, children: BlockObject[]): Promise<PageObject>;
  queryDatabase(filter: unknown, pageSize: number): Promise<QueryResult>;
  getPage(pageId: string): Promise<PageObject>;
  createPage(properties: Record<string, unknown>, children?: BlockObject[]): Promise<PageObject>;
  getSelf?(): Promise<PageObject>;
  updatePage(pageId: string, properties: Record<string, unknown>): Promise<PageObject>;
  appendBlocks(blockId: string, children: BlockObject[], after?: string): Promise<void>;
  getBlock(blockId: string): Promise<PageObject>;
  updateBlock(blockId: string, block: BlockObject): Promise<void>;
  archiveBlock(blockId: string): Promise<void>;
  listBlockChildren(blockId: string, startCursor?: string): Promise<BlockListResult>;
}

export async function syncTranscriptToNotion(
  env: Env,
  candidate: TranscriptCandidate,
  parsedTranscript: ParsedTranscript,
  plan: TranscriptPlan,
  journal: WriteJournal,
  existingPageHint?: { pageId: string; pageUrl: string | null } | null,
  allowReplacement = false,
  onManagedWork?: (page: string, token: string) => void,
): Promise<NotionWriteResult> {
  const cutoff = rolloutCutoff(env);
  if (resolveWriteMode(env) === 'hub') throw new Error('Inline projection requires direct Notion transport');
  const notion = createNotionTransport(env, await ownedMutationRetryGuard(env, journal, plan.version));
  if (existingPageHint && !allowReplacement) {
    const prior = await notion.getPage(existingPageHint.pageId);
    if (prior.archived || prior.in_trash) throw new Error('Archived page replacement requires explicit replay');
  }
  const existing = await resolveExistingMeetingPage(notion, candidate, existingPageHint);
  if (existing && !atOrAfter(existing.createdTime, cutoff)) {
    throw new Error('Existing Notion page is outside the forward-only rollout boundary');
  }
  let initialShell: { heading: string; archive: string } | undefined;
  if (existing) {
    const owned = await env.DB.prepare('SELECT page_id FROM transcript_inline_projection WHERE page_id = ?')
      .bind(existing.id).first();
    if (!owned) {
      initialShell = await recoverCreationShell(env, notion, journal, candidate, existing.id, existingPageHint);
      if (!initialShell && !allowReplacement) throw new Error('Existing untracked page requires explicit replay');
    }
  }
  const gated = env.NOTION_TRANSCRIPT_GATE_ENABLED === 'true';
  const properties = { ...buildPageProperties(env, candidate, parsedTranscript), ...(gated ? gateCreationProperties(plan.version) : {}) };
  await journal.assertOwner();
  let pageId: string;
  let pageUrl: string;
  let managed = gated && !existing;
  if (existing) {
    pageId = existing.id;
    pageUrl = existing.url;
    managed = !!propertyText((await notion.getPage(pageId)).properties[GATE_FIELDS.current])
      || !!await env.DB.prepare('SELECT page_id FROM transcript_gate_intent WHERE page_id = ?').bind(pageId).first();
    // Existing lifecycle properties belong to operators and downstream workflows.
    // Source corrections update only projection-owned text and preserve originals.
  } else {
    // Reserve once before create. A timeout must resolve through the existing-page query.
    let creationKey = `meeting-page:${candidate.canonicalMeetingKey}:${candidate.meetingDate}`;
    if (existingPageHint) {
      const prior = await notion.getPage(existingPageHint.pageId);
      if (prior.archived || prior.in_trash) {
        if (!allowReplacement) throw new Error('Archived page replacement requires explicit replay');
        creationKey += `:replacement:${existingPageHint.pageId}`;
      }
    }
    const prefix = creationPrefix(creationKey, candidate.sourceUrl);
    const [legacyRow, attempts] = await Promise.all([
      env.DB.prepare('SELECT operation_key FROM transcript_write_journal WHERE operation_key = ?')
        .bind(creationKey).first<{ operation_key: string }>(),
      inspectCreationAttempts(env, prefix),
    ]);
    if (
      (legacyRow && attempts.totalNonces === 0)
      || attempts.ambiguous
      || attempts.bound.length > 0
      || attempts.uncertain.length > 0
    ) {
      throw new Error('Uncertain Notion page creation requires reconciliation');
    }
    if (attempts.rejected.length >= MAX_REJECTED_CREATIONS) {
      throw new Error('Too many rejected Notion page creations; requires operator review');
    }
    if (!legacyRow && !await journal.reserve(creationKey)) {
      throw new Error('Uncertain Notion page creation requires reconciliation');
    }
    await journal.assertOwner();
    const nonce = crypto.randomUUID();
    if (!await journal.reserve(prefix + nonce)) throw Error('Meeting creation nonce already reserved');
    await journal.assertOwner();
    let page: PageObject;
    try {
      page = await notion.createPage(properties, creationShell(nonce));
    } catch (error) {
      const rejection = parseDefinitiveNotionValidationError(error);
      if (rejection) {
        try {
          await recordCreationRejection(env, journal, prefix + nonce, rejection.requestId);
        } catch (journalError) {
          console.error('Failed to record rejected Notion page creation receipt; leaving uncertain for reconciliation', journalError);
        }
      }
      throw error;
    }
    if (!page || typeof page.id !== 'string') throw new Error('Invalid page creation receipt');
    pageId = page.id;
    pageUrl = page.url ?? notionUrl(page.id);
    await journal.assertOwner();
    await journal.reserve(prefix + nonce + ':page:' + page.id);
    initialShell = await recoverCreationShell(env, notion, journal, candidate, page.id, existingPageHint);
    if (!initialShell) throw Error('Invalid initial meeting shell');
  }
  const gate = managed ? new Gate(env.DB, notion, journal, pageId) : null;
  // Resolve any uncertain property write before a newer projection can advance.
  await gate?.reconcile();
  const indexBlockId = await writeInlineTranscript(env.DB, {
    createChildPage: notion.createChildPage?.bind(notion),
    getPage: id => notion.getPage(id),
    list: (id) => listAllBlocks(notion, id),
    append: (id, blocks, after) => notion.appendBlocks(id, blocks, after),
    get: id => notion.getBlock(id),
    update: (id, block) => notion.updateBlock(id, block),
    archive: id => notion.archiveBlock(id),
  }, journal, pageId, parsedTranscript, plan, undefined, gate
    ? async (version, generation, writing) => {
      const token = gateToken(version, generation); onManagedWork?.(pageId, token);
      await gate.prepare(token, writing);
    } : undefined, initialShell);
  const projection = gate ? await env.DB.prepare('SELECT generation FROM transcript_inline_projection WHERE page_id = ? AND version = ? AND phase = ?')
    .bind(pageId, plan.version, 'complete').first<{ generation: number }>() : null;
  if (gate && !projection) throw Error('Missing complete readiness projection');
  const indexPageUrl = isPageFormat(plan.format) ? (await notion.getPage(indexBlockId)).url : undefined;
  return { pageId, pageUrl, action: existing ? 'updated' : 'created', indexBlockId, indexPageUrl,
    ...(projection ? { gateVersion: gateToken(plan.version, projection.generation) } : {}) };
}

function creationShell(nonce: string): BlockObject[] {
  const archive = textBlock('Source archive', 'toggle');
  return [textBlock('📝 FULL TRANSCRIPT (updating)', 'heading_3'),
    { ...archive, toggle: { ...(archive.toggle as Record<string, unknown>), children: [textBlock('Zoom meeting creation | ' + nonce)] } }];
}
function pristineText(block: BlockObject, type: string, text: string): boolean {
  if (block.type !== type || blockText(block) !== text) return false;
  const body = block[type] as { rich_text?: Array<Record<string, any>>; color?: string } | undefined;
  return (!body?.color || body.color === 'default') && body?.rich_text?.length === 1
    && body.rich_text.every(item => (!item.type || item.type === 'text') && !item.text?.link
      && !item.href && Object.entries(item.annotations ?? {}).every(([key, value]) => key === 'color' ? value === 'default' : value === false));
}
const MAX_REJECTED_CREATIONS = 5;
const REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;
const RECONCILED_SHA_RE = /^[a-f0-9]{16,64}$/;

function isValidCreationRejection(reason: string): boolean {
  if (reason.startsWith('400:')) {
    return REQUEST_ID_RE.test(reason.slice('400:'.length));
  }
  if (reason.startsWith('reconciled:')) {
    return RECONCILED_SHA_RE.test(reason.slice('reconciled:'.length));
  }
  return false;
}

async function recordCreationRejection(env: Env, journal: WriteJournal, nonceKey: string, requestId: string): Promise<void> {
  if (!REQUEST_ID_RE.test(requestId)) return;
  const rejectionKey = `${nonceKey}:rejected:400:${requestId}`;
  const fence = journal.projectionFence?.();
  if (fence) {
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT OR IGNORE INTO transcript_write_journal (operation_key, reserved_at)
       SELECT ?, ?
       WHERE EXISTS (
         SELECT 1 FROM transcript_ingestion
         WHERE meeting_key = ? AND selected_key = ? AND owner = ? AND expires_at > ?
       )
       AND EXISTS (
         SELECT 1 FROM transcript_write_journal WHERE operation_key = ?
       )
       AND NOT EXISTS (
         SELECT 1 FROM transcript_write_journal
         WHERE operation_key >= ? AND operation_key < ?
       )`,
    ).bind(
      rejectionKey,
      now,
      fence.key,
      fence.selected,
      fence.owner,
      now,
      nonceKey,
      `${nonceKey}:page:`,
      `${nonceKey}:page;`,
    ).run();
    return;
  }
  await journal.assertOwner();
  await journal.reserve(rejectionKey);
}

interface CreationNonceRecord {
  nonce: string;
  operationKey: string;
  bindings: string[];
  rejections: string[];
}

interface CreationAttemptSummary {
  totalNonces: number;
  ambiguous: boolean;
  bound: CreationNonceRecord[];
  uncertain: CreationNonceRecord[];
  rejected: CreationNonceRecord[];
}

function creationPrefix(key: string, source: string | null): string {
  return `meeting-create-v1:${JSON.stringify([key, source])}:nonce:`;
}

async function inspectCreationAttempts(env: Env, prefix: string): Promise<CreationAttemptSummary> {
  const row = await env.DB.prepare(
    'SELECT json_group_array(operation_key) AS keys FROM (SELECT operation_key FROM transcript_write_journal WHERE operation_key >= ? AND operation_key < ? ORDER BY operation_key ASC)',
  ).bind(prefix, prefix + '~').first<{ keys: string }>();
  const keys = row?.keys ? JSON.parse(row.keys) as string[] : [];

  const byNonce = new Map<string, CreationNonceRecord>();
  let ambiguous = false;

  for (const operationKey of keys) {
    const rest = operationKey.slice(prefix.length);
    if (rest.length === 36 && !rest.includes(':')) {
      byNonce.set(rest, { nonce: rest, operationKey, bindings: [], rejections: [] });
      continue;
    }
    const nonce = rest.slice(0, 36);
    const suffix = rest.slice(36);
    const record = byNonce.get(nonce);
    if (!record) {
      ambiguous = true;
      continue;
    }
    if (suffix.startsWith(':page:') && suffix.length > ':page:'.length) {
      record.bindings.push(suffix.slice(':page:'.length));
    } else if (suffix.startsWith(':rejected:')) {
      const reason = suffix.slice(':rejected:'.length);
      if (isValidCreationRejection(reason)) {
        record.rejections.push(reason);
      } else {
        ambiguous = true;
      }
    } else {
      ambiguous = true;
    }
  }

  const bound: CreationNonceRecord[] = [];
  const uncertain: CreationNonceRecord[] = [];
  const rejected: CreationNonceRecord[] = [];

  for (const record of byNonce.values()) {
    if (record.bindings.length > 0 && record.rejections.length > 0) {
      ambiguous = true;
    } else if (record.bindings.length > 0) {
      bound.push(record);
    } else if (record.rejections.length > 0) {
      rejected.push(record);
    } else {
      uncertain.push(record);
    }
  }

  return { totalNonces: byNonce.size, ambiguous, bound, uncertain, rejected };
}

async function activeCreationEntry(env: Env, prefix: string): Promise<{ record: CreationNonceRecord | null; ambiguous: boolean }> {
  const attempts = await inspectCreationAttempts(env, prefix);
  const active = [...attempts.bound, ...attempts.uncertain];
  if (attempts.ambiguous || active.length > 1) return { record: null, ambiguous: true };
  return { record: active[0] ?? null, ambiguous: false };
}

async function recoverCreationShell(env: Env, notion: NotionTransport, journal: WriteJournal, candidate: TranscriptCandidate,
  pageId: string, hint?: { pageId: string; pageUrl: string | null } | null): Promise<{heading: string; archive: string} | undefined> {
  let key = `meeting-page:${candidate.canonicalMeetingKey}:${candidate.meetingDate}`;
  if (hint) { const prior = await notion.getPage(hint.pageId); if (prior.archived || prior.in_trash) key += `:replacement:${hint.pageId}`; }
  const prefix = creationPrefix(key, candidate.sourceUrl);
  const { record: intent, ambiguous } = await activeCreationEntry(env, prefix);
  if (ambiguous) throw Error('Ambiguous meeting creation provenance');
  if (!intent) return undefined;
  const nonce = intent.nonce;
  const bindingPrefix = intent.operationKey + ':page:';
  const hasBinding = intent.bindings.length > 0;
  if (hasBinding && (intent.bindings.length !== 1 || intent.bindings[0] !== pageId)) throw Error('Meeting creation page identity mismatch');
  if (!hasBinding && (await findExistingMeetingPage(notion, candidate))?.id !== pageId) {
    throw Error('Meeting creation discovery changed');
  }
  const page = await notion.getPage(pageId);
  const rows = await listAllBlocks(notion, pageId);
  const marker = rows.length === 2 && rows[1]!.type === 'toggle' ? await listAllBlocks(notion, String(rows[1]!.id)) : [];
  const self = hasBinding ? null : await notion.getSelf?.();
  if ((page.properties?.['Source URL']?.url ?? null) !== candidate.sourceUrl
    || page.id !== pageId || page.archived || page.in_trash
    || page.parent?.database_id?.replaceAll('-', '') !== env.NOTION_DATABASE_ID?.replaceAll('-', '')
    || page.properties?.Date?.date?.start?.slice(0, 10) !== candidate.meetingDate
    || (!hasBinding && (!candidate.sourceUrl || !self?.id || self.type !== 'bot'
      || [page, ...rows, ...marker].some(item => item.created_by?.id !== self.id)))
    || rows.length !== 2 || rows.some(row => typeof row.id !== 'string') || rows[0]!.has_children
    || !pristineText(rows[0]!, 'heading_3', '📝 FULL TRANSCRIPT (updating)')
    || !pristineText(rows[1]!, 'toggle', 'Source archive')
    || marker.length !== 1 || typeof marker[0]!.id !== 'string' || marker[0]!.has_children
    || !pristineText(marker[0]!, 'paragraph', 'Zoom meeting creation | ' + nonce)) throw Error('Unverified meeting creation shell');
  await journal.assertOwner();
  await journal.reserve(bindingPrefix + pageId);
  return { heading: String(rows[0]!.id), archive: String(rows[1]!.id) };
}

export async function invalidateNotionReadiness(env: Env, pageId: string, journal: WriteJournal): Promise<void> {
  if (env.NOTION_TRANSCRIPT_GATE_ENABLED !== 'true'
    && !await env.DB.prepare('SELECT page_id FROM transcript_gate_intent WHERE page_id = ?').bind(pageId).first()) return;
  await new Gate(env.DB, createNotionTransport(env, await ownedMutationRetryGuard(env, journal)), journal, pageId).invalidate();
}

export async function failNotionReadiness(env: Env, pageId: string, token: string, journal: WriteJournal): Promise<void> {
  const guard = await ownedMutationRetryGuard(env, journal, token.split(':')[0]);
  await new Gate(env.DB, createNotionTransport(env, guard), journal, pageId).fail(token);
}

// Recover only a creation-bound interrupted projection, never infer management
// from a page title or from gate admission being enabled.
export async function failExistingWritingReadiness(env: Env, candidate: TranscriptCandidate, pageId: string | undefined, journal: WriteJournal): Promise<void> {
  const fence = journal.projectionFence?.();
  if (!fence) return;
  // First publications have no successful ledger binding. A unique, journaled
  // creation receipt supplies identity instead; discovery matches never suffice.
  const prefix = creationPrefix(`meeting-page:${candidate.canonicalMeetingKey}:${candidate.meetingDate}`, candidate.sourceUrl);
  const creation = async () => {
    const { record: intent, ambiguous } = await activeCreationEntry(env, prefix);
    if (ambiguous || !intent || intent.bindings.length !== 1) return null;
    const target = intent.bindings[0]!;
    return target ? { target, receipt: `${intent.operationKey}:page:${target}` } : null;
  };
  await journal.assertOwner();
  const proof = await creation();
  if (!proof || (pageId && pageId !== proof.target)) return;
  pageId = proof.target;
  const load = () => env.DB.prepare(`SELECT p.version, p.generation FROM transcript_inline_projection p
    JOIN transcript_ingestion i ON (i.page_id IS NULL OR i.page_id = p.page_id) AND i.version = p.version
    JOIN transcript_sync_ledger l ON l.dedup_key = i.selected_key AND (l.notion_page_id IS NULL OR l.notion_page_id = p.page_id)
    JOIN transcript_gate_intent g ON g.page_id = p.page_id
    WHERE p.page_id = ? AND p.phase = 'writing' AND i.meeting_key = ? AND i.selected_key = ?
      AND i.owner = ? AND i.expires_at > ? AND l.canonical_meeting_key = ? AND l.meeting_date = ?
      AND l.source_url IS ? AND l.transcript_download_url = ?`)
    .bind(pageId, fence.key, fence.selected, fence.owner, new Date().toISOString(), candidate.canonicalMeetingKey,
      candidate.meetingDate, candidate.sourceUrl, candidate.transcriptDownloadUrl).first<{ version: string; generation: number }>();
  await journal.assertOwner();
  const snapshot = await load();
  if (!snapshot) return;
  const token = gateToken(snapshot.version, snapshot.generation);
  const owned = await ownedMutationRetryGuard(env, journal, snapshot.version);
  if (!owned) return;
  const assertProjection = async () => {
    await journal.assertOwner();
    const row = await load(), currentProof = await creation();
    if (!row || gateToken(row.version, row.generation) !== token
      || currentProof?.receipt !== proof.receipt) throw Error('Interrupted failure projection changed');
  };
  const transport = createNotionTransport(env, async () => { await assertPage(); return owned(); });
  const assertPage = async () => {
    await assertProjection();
    const page = await transport.getPage(pageId), summary = toPageSummary(page);
    if (page.id !== pageId || page.archived || page.in_trash
      || page.parent?.database_id?.replaceAll('-', '') !== env.NOTION_DATABASE_ID.replaceAll('-', '')
      || !atOrAfter(summary.createdTime, rolloutCutoff(env))
      || !isMatchingMeetingPageHint(summary, candidate) || summary.sourceUrl !== candidate.sourceUrl
      || propertyText(page.properties[GATE_FIELDS.current]) !== token) throw Error('Interrupted failure page ownership changed');
  };
  await assertPage();
  await new Gate(env.DB, transport, journal, pageId).fail(token, assertPage);
}

export async function publishNotionReadiness(env: Env, write: NotionWriteResult, journal: WriteJournal): Promise<void> {
  if (!write.gateVersion || !write.indexBlockId) return;
  const fence = journal.projectionFence?.();
  if (!fence) throw Error('Readiness publication requires an ingestion fence');
  const assertReady = async () => {
    await journal.assertOwner();
    const row = await env.DB.prepare(`SELECT p.version, p.generation, i.expires_at FROM transcript_inline_projection p
      JOIN transcript_ingestion i ON i.page_id = p.page_id
      WHERE p.page_id = ? AND p.phase = 'complete' AND i.meeting_key = ? AND i.selected_key = ?
      AND i.owner = ? AND i.version = p.version AND i.ready_version = p.version AND i.index_block_id = ? AND i.expires_at > ?`)
      .bind(write.pageId, fence.key, fence.selected, fence.owner, write.indexBlockId, new Date().toISOString()).first<{ version: string; generation: number; expires_at: string }>();
    if (!row || gateToken(row.version, row.generation) !== write.gateVersion) throw Error('Readiness publication fence changed');
    return { expiresAt: Date.parse(row.expires_at) };
  };
  const retryGuard = await ownedMutationRetryGuard(env, journal, write.gateVersion.split(':')[0]);
  if (!retryGuard) throw Error('Readiness retry fence unavailable');
  const publicationRetryGuard: MutationRetryGuard = async () => {
    const owned = await retryGuard();
    const ready = await assertReady();
    return { expiresAt: Math.min(owned.expiresAt, ready.expiresAt) };
  };
  await new Gate(env.DB, createNotionTransport(env, publicationRetryGuard), journal, write.pageId)
    .publish(write.gateVersion, write.indexBlockId, async () => { await assertReady(); }, write.indexPageUrl);
}

async function listAllBlocks(notion: NotionTransport, parent: string): Promise<BlockObject[]> {
  const blocks: BlockObject[] = [];
  let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    const response = await notion.listBlockChildren(parent, cursor);
    blocks.push(...response.results);
    if (response.has_more && (!response.next_cursor || seen.has(response.next_cursor))) {
      throw new Error('Incomplete Notion pagination');
    }
    cursor = response.has_more ? response.next_cursor! : undefined;
    if (cursor) seen.add(cursor);
  } while (cursor);
  return blocks;
}

async function resolveExistingMeetingPage(
  notion: NotionTransport,
  candidate: TranscriptCandidate,
  existingPageHint?: { pageId: string; pageUrl: string | null } | null,
): Promise<NotionPageSummary | null> {
  if (existingPageHint) {
    const hintedObject = await notion.getPage(existingPageHint.pageId);
    const hintedPage = toPageSummary(hintedObject);
    if (!hintedObject.archived && !hintedObject.in_trash && isMatchingMeetingPageHint(hintedPage, candidate)) {
      return {
        ...hintedPage,
        url: existingPageHint.pageUrl ?? hintedPage.url,
      };
    }

    console.warn(
      `Ignoring stale Notion page hint ${existingPageHint.pageId} for ${candidate.meetingTitle} on ${candidate.meetingDate}; ` +
      `hint resolved to ${hintedPage.title} on ${hintedPage.date ?? 'unknown date'}.`,
    );
  }

  return findExistingMeetingPage(notion, candidate);
}

interface MutationRetryPermit { readonly expiresAt: number }
type MutationRetryGuard = () => Promise<MutationRetryPermit>;
class NotionApiError extends Error {
  constructor(readonly status: number, readonly code: string | undefined, url: string, readonly payload: string) {
    super(`Notion API error (${status}) on ${url}: ${payload}`);
  }
}

export function parseDefinitiveNotionValidationError(error: unknown): { requestId: string } | null {
  if (!(error instanceof NotionApiError) || error.status !== 400 || error.code !== 'validation_error') {
    return null;
  }
  try {
    const parsed = JSON.parse(error.payload) as Record<string, unknown>;
    const requestId = typeof parsed?.request_id === 'string' ? parsed.request_id.trim() : '';
    if (
      isRecord(parsed)
      && parsed.object === 'error'
      && parsed.status === 400
      && parsed.code === 'validation_error'
      && REQUEST_ID_RE.test(requestId)
    ) {
      return { requestId };
    }
  } catch {
    return null;
  }
  return null;
}
function assertRetryPermit(permit: MutationRetryPermit): void {
  if (!permit || !Number.isSafeInteger(permit.expiresAt) || Date.now() >= permit.expiresAt) {
    throw Error('Mutation retry ingestion permit expired');
  }
}

// Retry permission is tied to this selected ingestion and version, not env alone.
async function ownedMutationRetryGuard(env: Env, journal: WriteJournal, expectedVersion?: string | null): Promise<MutationRetryGuard | undefined> {
  const sourceFence = journal.projectionFence?.();
  if (!sourceFence) return undefined;
  const fence = { ...sourceFence };
  if (expectedVersion === undefined) {
    const row = await env.DB.prepare(`SELECT version FROM transcript_ingestion
      WHERE meeting_key = ? AND selected_key = ? AND owner = ? AND expires_at > ?`)
      .bind(fence.key, fence.selected, fence.owner, new Date().toISOString()).first<{ version: string | null }>();
    if (!row) throw Error('Mutation retry ingestion snapshot unavailable');
    expectedVersion = row.version;
  }
  const pinnedVersion = expectedVersion;
  return async () => {
    await journal.assertOwner();
    const current = await env.DB.prepare(`SELECT owner, expires_at FROM transcript_ingestion
      WHERE meeting_key = ? AND selected_key = ? AND owner = ? AND expires_at > ? AND version IS ?`)
      .bind(fence.key, fence.selected, fence.owner, new Date().toISOString(), pinnedVersion).first<{ owner: string; expires_at: string }>();
    if (!current) throw Error('Mutation retry ingestion fence changed');
    return { expiresAt: Date.parse(current.expires_at) };
  };
}

function createNotionTransport(env: Env, mutationRetryGuard?: MutationRetryGuard): NotionTransport {
  const mode = resolveWriteMode(env);
  if (mode === 'hub') {
    return new HubNotionTransport(env);
  }
  return new DirectNotionTransport(env, mutationRetryGuard);
}

async function findExistingMeetingPage(
  notion: NotionTransport,
  candidate: TranscriptCandidate,
): Promise<NotionPageSummary | null> {
  if (candidate.sourceUrl) {
    const directUrlMatch = await notion.queryDatabase(
      {
        property: 'Source URL',
        url: { equals: candidate.sourceUrl },
      },
      5,
    );

    if (directUrlMatch.has_more) throw new Error('Ambiguous paginated Notion page match');
    const matched = pickSourceUrlMatch(directUrlMatch.results, candidate);
    if (matched) return matched;
  }

  const titleDateMatch = await notion.queryDatabase(
    {
      and: [
        {
          property: 'Item',
          title: { equals: candidate.meetingTitle },
        },
        {
          property: 'Date',
          date: { equals: candidate.meetingDate },
        },
      ],
    },
    10,
  );

  if (titleDateMatch.has_more) throw new Error('Ambiguous paginated Notion page match');
  return pickTitleDateMatch(titleDateMatch.results, candidate);
}

function pickSourceUrlMatch(pages: PageObject[], candidate: TranscriptCandidate): NotionPageSummary | null {
  if (!candidate.sourceUrl) return null;

  const matches = pages.map(toPageSummary).filter(summary =>
    summary.sourceUrl === candidate.sourceUrl && summary.date === candidate.meetingDate);
  if (matches.length > 1) throw new Error('Ambiguous Notion source URL match');
  return matches[0] ?? null;
}

function pickTitleDateMatch(pages: PageObject[], candidate: TranscriptCandidate): NotionPageSummary | null {
  const matchingPages = pages
    .map((page) => toPageSummary(page))
    .filter((summary) => summary.title === candidate.meetingTitle && summary.date === candidate.meetingDate);

  if (!matchingPages.length) {
    return null;
  }

  const exactMatches = matchingPages.filter(summary => summary.sourceUrl === candidate.sourceUrl);
  if (exactMatches.length > 1) throw new Error('Ambiguous Notion title/date match');
  const exactSourceUrl = candidate.sourceUrl ? exactMatches[0] ?? null : null;
  if (exactSourceUrl) {
    return exactSourceUrl;
  }

  const emptyMatches = matchingPages.filter(summary => !summary.sourceUrl);
  if (emptyMatches.length > 1) throw new Error('Ambiguous legacy Notion page match');
  const emptySourceUrl = emptyMatches[0];
  if (emptySourceUrl) {
    return emptySourceUrl;
  }

  if (hasOccurrenceFragment(candidate.sourceUrl)) {
    return null;
  }

  return matchingPages.find((summary) => summary.sourceUrl?.includes('/recording/management/detail?meeting_id=')) ?? null;
}

function isMatchingMeetingPageHint(summary: NotionPageSummary, candidate: TranscriptCandidate): boolean {
  return summary.title === candidate.meetingTitle && summary.date === candidate.meetingDate
    && (!hasOccurrenceFragment(summary.sourceUrl) || summary.sourceUrl === candidate.sourceUrl);
}

function hasOccurrenceFragment(sourceUrl: string | null): boolean {
  return sourceUrl?.includes('#occurrence=') ?? false;
}

function buildPageProperties(
  env: Env,
  candidate: TranscriptCandidate,
  parsedTranscript: ParsedTranscript,
): Record<string, unknown> {
  const attendees = parsedTranscript.speakers.join(', ');
  const attendeesProperty = env.NOTION_ATTENDEES_PROPERTY?.trim() || DEFAULT_ATTENDEES_PROPERTY;

  const properties: Record<string, unknown> = {
    Item: {
      title: [
        {
          text: {
            content: truncate(candidate.meetingTitle, MAX_RICH_TEXT_CONTENT),
          },
        },
      ],
    },
    Date: {
      date: {
        start: candidate.meetingDate,
      },
    },
    Status: {
      select: {
        name: env.NOTION_DEFAULT_STATUS?.trim() || DEFAULT_STATUS,
      },
    },
    Source: {
      select: {
        name: env.NOTION_DEFAULT_SOURCE?.trim() || DEFAULT_SOURCE,
      },
    },
    Type: {
      select: {
        name: env.NOTION_DEFAULT_TYPE?.trim() || DEFAULT_TYPE,
      },
    },
  };

  if (candidate.sourceUrl) {
    properties['Source URL'] = { url: candidate.sourceUrl };
  }

  if (attendees) {
    properties[attendeesProperty] = {
      rich_text: [
        {
          text: {
            content: truncate(attendees, MAX_RICH_TEXT_CONTENT),
          },
        },
      ],
    };
  }

  return properties;
}

function toPageSummary(page: PageObject): NotionPageSummary {
  const title = page.properties?.Item?.title?.[0]?.plain_text
    ?? page.properties?.title?.title?.[0]?.plain_text
    ?? 'Untitled';

  return {
    id: page.id,
    createdTime: typeof page.created_time === 'string' ? page.created_time : null,
    url: page.url ?? notionUrl(page.id),
    title,
    sourceUrl: page.properties?.['Source URL']?.url ?? null,
    date: page.properties?.Date?.date?.start?.slice?.(0, 10) ?? null,
  };
}

export const notionTestExports = {
  createNotionTransport,
  ownedMutationRetryGuard,
  hasOccurrenceFragment,
  isMatchingMeetingPageHint,
  pickSourceUrlMatch,
  pickTitleDateMatch,
};

function resolveWriteMode(env: Env): 'api' | 'hub' {
  const configured = env.NOTION_WRITE_MODE?.trim();
  if (configured === 'api' || configured === 'hub') {
    return configured;
  }

  if (env.NOTION_HUB_URL?.trim() && env.NOTION_HUB_API_TOKEN?.trim() && env.NOTION_HUB_PROXY_TOOL?.trim()) {
    return 'hub';
  }

  return 'api';
}

function truncate(value: string, maxLength: number): string {
  return value.length > maxLength ? value.slice(0, maxLength) : value;
}

function notionUrl(pageId: string): string {
  return `https://www.notion.so/${pageId.replace(/-/g, '')}`;
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function extractUnknownPropertyName(error: NotionApiError): string | null {
  try {
    const parsed = JSON.parse(error.payload) as Record<string, unknown>;
    if (!isRecord(parsed) || typeof parsed.message !== 'string') return null;
    const match = parsed.message.match(/^(.+?) is not a property that exists\.$/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function omitProperty(properties: Record<string, unknown>, propertyName: string): Record<string, unknown> {
  const next = { ...properties };
  delete next[propertyName];
  return next;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function extractHubText(result: HubToolResult | undefined): string | null {
  if (!result?.content || !Array.isArray(result.content)) {
    return null;
  }

  const parts = result.content
    .map((entry) => (typeof entry?.text === 'string' ? entry.text.trim() : ''))
    .filter(Boolean);

  return parts.length ? parts.join('\n') : null;
}

function unwrapHubPayload(value: Record<string, unknown>): Record<string, unknown> {
  const nestedData = isRecord(value.data) ? value.data : null;
  if (nestedData && isRecord(nestedData.data)) {
    return nestedData.data;
  }
  if (nestedData) {
    return nestedData;
  }
  return value;
}

function formatHubToolError(action: string, result: HubToolResult): string {
  const text = extractHubText(result) ?? `Hub proxy call "${action}" failed without a text payload.`;
  if (!isRecord(result.structuredContent) || Object.keys(result.structuredContent).length === 0) {
    return `Hub proxy call "${action}" failed: ${text}`;
  }
  return `Hub proxy call "${action}" failed: ${text} (${safeJson(result.structuredContent)})`;
}

function isHubVisibilityError(message: string, proxyToolName: string): boolean {
  return message.includes(`Proxy tool "${proxyToolName}" is unknown or not visible for this session.`);
}

class DirectNotionTransport implements NotionTransport {
  private readonly apiKey: string;
  private readonly databaseId: string;
  private readonly optionalPropertyFallbacks: Set<string>;

  constructor(env: Env, private readonly mutationRetryGuard?: MutationRetryGuard) {
    if (!env.NOTION_API_KEY?.trim()) {
      throw new Error('NOTION_API_KEY is required when NOTION_WRITE_MODE=api.');
    }
    this.apiKey = env.NOTION_API_KEY.trim();
    this.databaseId = env.NOTION_DATABASE_ID.trim();
    this.optionalPropertyFallbacks = new Set(
      ['Status', DEFAULT_ATTENDEES_PROPERTY, env.NOTION_ATTENDEES_PROPERTY?.trim()]
        .filter((value): value is string => Boolean(value)),
    );
  }

  async queryDatabase(filter: unknown, pageSize: number): Promise<QueryResult> {
    return this.request<QueryResult>(`/databases/${this.databaseId}/query`, 'POST', {
      filter,
      page_size: pageSize,
    }, true);
  }

  getPage(pageId: string): Promise<PageObject> {
    return this.request<PageObject>(`/pages/${pageId}`);
  }

  async createChildPage(parent: string, title: string, children: BlockObject[]): Promise<PageObject> {
    return this.request('/pages', 'POST', { parent: { page_id: parent }, properties: { title: { title: [{ type: 'text', text: { content: title } }] } }, children });
  }

  getSelf(): Promise<PageObject> { return this.request<PageObject>('/users/me'); }

  async createPage(properties: Record<string, unknown>, children?: BlockObject[]): Promise<PageObject> {
    return this.requestWithOptionalPropertyFallback<PageObject>(
      '/pages',
      'POST',
      properties,
      (nextProperties) => ({
        parent: { database_id: this.databaseId },
        properties: nextProperties,
        ...(children ? { children } : {}),
      }),
    );
  }

  async updatePage(pageId: string, properties: Record<string, unknown>): Promise<PageObject> {
    return this.requestWithOptionalPropertyFallback<PageObject>(
      `/pages/${pageId}`,
      'PATCH',
      properties,
      (nextProperties) => ({ properties: nextProperties }),
    );
  }

  async getBlock(blockId: string): Promise<PageObject> { return this.request(`/blocks/${blockId}`); }
  async updateBlock(blockId: string, block: BlockObject): Promise<void> {
    await this.request(`/blocks/${blockId}`, 'PATCH', { [block.type as string]: block[block.type as string] });
  }
  async archiveBlock(blockId: string): Promise<void> { await this.request(`/blocks/${blockId}`, 'PATCH', { archived: true }); }

  async appendBlocks(blockId: string, children: BlockObject[], after?: string): Promise<void> {
    await this.request(`/blocks/${blockId}/children`, 'PATCH', { children, ...(after ? { after } : {}) });
  }

  async listBlockChildren(blockId: string, startCursor?: string): Promise<BlockListResult> {
    const url = new URL(`${NOTION_API_BASE}/blocks/${blockId}/children`);
    url.searchParams.set('page_size', '100');
    if (startCursor) url.searchParams.set('start_cursor', startCursor);
    return this.requestWithUrl<BlockListResult>(url.toString(), 'GET');
  }

  private async request<T>(path: string, method = 'GET', body?: unknown, readOnly = method === 'GET', correctionRejection?: NotionApiError): Promise<T> {
    return this.requestWithUrl<T>(`${NOTION_API_BASE}${path}`, method, body, readOnly, correctionRejection);
  }

  private async requestWithOptionalPropertyFallback<T>(
    path: string,
    method: string,
    properties: Record<string, unknown>,
    buildBody: (properties: Record<string, unknown>) => unknown,
  ): Promise<T> {
    let nextProperties = properties;
    const skippedProperties = new Set<string>();
    let correctionRejection: NotionApiError | undefined;

    while (true) {
      try {
        return await this.request<T>(path, method, buildBody(nextProperties), false, correctionRejection);
      } catch (error) {
        const unknownProperty = error instanceof NotionApiError ? extractUnknownPropertyName(error) : null;
        const requiresDefinitiveEvidence = unknownProperty === 'Status';
        if (
          !(error instanceof NotionApiError && error.status === 400 && error.code === 'validation_error')
          || !unknownProperty
          || (requiresDefinitiveEvidence && !parseDefinitiveNotionValidationError(error))
          || skippedProperties.has(unknownProperty)
          || !(unknownProperty in nextProperties)
          || !this.optionalPropertyFallbacks.has(unknownProperty)
        ) {
          throw error;
        }

        console.warn(`Skipping unknown Notion property "${unknownProperty}" on ${method} ${path}`);
        correctionRejection = error;
        nextProperties = omitProperty(nextProperties, unknownProperty);
        skippedProperties.add(unknownProperty);
      }
    }
  }

  private async requestWithUrl<T>(url: string, method = 'GET', body?: unknown, readOnly = method === 'GET', correctionRejection?: NotionApiError): Promise<T> {
    // This request budget is not a connection-wide limiter. Only an explicit
    // terminal 429 may repeat an owned mutation; ambiguity never enters this loop.
    const serializedBody = body === undefined ? undefined : JSON.stringify(body);
    let waitedMs = 0;
    let lastRejection: Error | undefined = correctionRejection;
    const assertMutationRetry = async () => {
      try { return await this.mutationRetryGuard!(); }
      catch (cause) {
        // Keep the exact provider rejection in the ordinary error log; retain
        // the fence failure as its cause instead of losing the terminal receipt.
        throw new Error(lastRejection!.message, { cause });
      }
    };
    for (let attempt = 0; ; attempt++) {
      if ((attempt > 0 || correctionRejection) && !readOnly && this.mutationRetryGuard) {
        const permit = await assertMutationRetry();
        // A known400 correction is also a physical resend. Its corrected body
        // was serialized above before the fresh owned guard. No await between
        // this wall-clock check and dispatch. A D1
        // result may arrive after its own expiry predicate was evaluated.
        try { assertRetryPermit(permit); }
        catch (cause) { throw new Error(lastRejection!.message, { cause }); }
      }
      const response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Notion-Version': NOTION_VERSION,
          'Content-Type': 'application/json',
        },
        ...(serializedBody === undefined ? {} : { body: serializedBody }),
      });
      if (response.ok) return response.json<T>();
      // Consume the response before waiting so the read does not retain an
      // open response body throughout Retry-After.
      const payload = await response.text();
      let details: { code?: string; additional_data?: { rate_limit_reason?: string; retry_after?: string } } | null = null;
      try { details = JSON.parse(payload); } catch { /* Unknown response: stop. */ }
      const transient = response.status === 429 && details?.code === 'rate_limited'
        && details?.additional_data?.rate_limit_reason !== 'public_api_request_blocked'
        || response.status === 529 && details?.code === 'service_overload';
      const ownedTerminal429 = !readOnly && !!this.mutationRetryGuard && response.status === 429
        && details?.code === 'rate_limited' && [
          'public_api_request_rate_limit', 'public_api_space_request_rate_limit', 'public_api_endpoint_rate_limit',
        ].includes(details.additional_data?.rate_limit_reason ?? '');
      if ((readOnly && transient || ownedTerminal429) && attempt < 2) {
        const retryAfter = response.headers.get('Retry-After');
        // Prefer the header, then the provider's typed whole-second body hint.
        // This applies to recognized read throttles too. Missing/malformed
        // hints use bounded backoff; an explicit long cooldown is not shortened.
        const bodyWait = details?.additional_data?.retry_after;
        const seconds = retryAfter !== null && /^\d+$/.test(retryAfter) ? Number(retryAfter)
          : typeof bodyWait === 'string' && /^\d+$/.test(bodyWait) ? Number(bodyWait) : 2 ** attempt;
        const delayMs = seconds * 1000 + Math.floor(Math.random() * 250);
        if (Number.isSafeInteger(delayMs) && delayMs >= 0 && waitedMs + delayMs <= 120_000) {
          if (ownedTerminal429) {
            lastRejection = new NotionApiError(response.status, details?.code, url, payload);
            const permit = await assertMutationRetry();
            try { assertRetryPermit(permit); }
            catch (cause) { throw new Error(lastRejection.message, { cause }); }
          }
          waitedMs += delayMs;
          await new Promise<void>(resolve => setTimeout(resolve, delayMs));
          continue;
        }
      }
      throw new NotionApiError(response.status, details?.code, url, payload);
    }
  }
}

class HubNotionTransport implements NotionTransport {
  private readonly hubUrl: string;
  private readonly hubToken: string;
  private readonly proxyToolName: string;
  private readonly databaseId: string;

  constructor(env: Env) {
    if (!env.NOTION_HUB_URL?.trim() || !env.NOTION_HUB_API_TOKEN?.trim() || !env.NOTION_HUB_PROXY_TOOL?.trim()) {
      throw new Error('Hub-backed Notion writes require NOTION_HUB_URL, NOTION_HUB_API_TOKEN, and NOTION_HUB_PROXY_TOOL.');
    }

    this.hubUrl = env.NOTION_HUB_URL.trim();
    this.hubToken = env.NOTION_HUB_API_TOKEN.trim();
    this.proxyToolName = env.NOTION_HUB_PROXY_TOOL.trim();
    this.databaseId = env.NOTION_DATABASE_ID.trim();
  }

  async queryDatabase(filter: unknown, pageSize: number): Promise<QueryResult> {
    const data = await this.call<QueryResult>('query_database', {
      database_id: this.databaseId,
      filter,
      page_size: pageSize,
    });
    return {
      results: Array.isArray(data.results) ? data.results : [],
      has_more: Boolean(data.has_more),
      next_cursor: typeof data.next_cursor === 'string' ? data.next_cursor : null,
    };
  }

  getPage(pageId: string): Promise<PageObject> {
    return this.call<PageObject>('get_page', {
      page_id: pageId,
    });
  }

  createPage(properties: Record<string, unknown>): Promise<PageObject> {
    return this.call<PageObject>('create_page', {
      database_id: this.databaseId,
      properties: toComposioPropertyList(properties),
    });
  }

  updatePage(pageId: string, properties: Record<string, unknown>): Promise<PageObject> {
    return this.call<PageObject>('update_page', {
      page_id: pageId,
      properties,
    });
  }

  async getBlock(_id: string): Promise<PageObject> { throw new Error('Inline projection requires direct Notion transport'); }
  async updateBlock(_id: string, _block: BlockObject): Promise<void> { throw new Error('Inline projection requires direct Notion transport'); }
  async archiveBlock(_id: string): Promise<void> { throw new Error('Inline projection requires direct Notion transport'); }

  async appendBlocks(blockId: string, children: BlockObject[], after?: string): Promise<void> {
    if (after) throw new Error('Inline positioning requires direct Notion transport');
    await this.call('append_blocks', {
      block_id: blockId,
      children,
    });
  }

  async listBlockChildren(blockId: string, startCursor?: string): Promise<BlockListResult> {
    const data = await this.call<BlockListResult>('list_block_children', {
      block_id: blockId,
      page_size: 100,
      ...(startCursor ? { start_cursor: startCursor } : {}),
    });
    return {
      results: Array.isArray(data.results) ? data.results : [],
      has_more: Boolean(data.has_more),
      next_cursor: typeof data.next_cursor === 'string' ? data.next_cursor : null,
    };
  }

  private async call<T>(action: string, args: Record<string, unknown>): Promise<T> {
    try {
      return await this.callViaHubTool<T>('hub_execute_proxy_tool', {
        proxyToolName: this.proxyToolName,
        args: {
          action,
          args,
        },
      }, action);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!isHubVisibilityError(message, this.proxyToolName)) {
        throw error;
      }

      return this.callViaHubTool<T>(this.proxyToolName, {
        action,
        args,
      }, action);
    }
  }

  private async callViaHubTool<T>(
    toolName: string,
    toolArgs: Record<string, unknown>,
    action: string,
  ): Promise<T> {
    const response = await fetch(this.hubUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.hubToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: crypto.randomUUID(),
        method: 'tools/call',
        params: {
          name: toolName,
          arguments: toolArgs,
        },
      }),
    });

    if (!response.ok) {
      const payload = await response.text();
      throw new Error(`Hub Notion request failed (${response.status}): ${payload}`);
    }

    const payload = await response.json<HubRpcPayload>();
    if (payload.error) {
      throw new Error(`Hub RPC error: ${JSON.stringify(payload.error)}`);
    }

    const result = payload.result;
    if (!result) {
      throw new Error(`Hub response for action "${action}" did not contain a result.`);
    }

    if (result.isError) {
      throw new Error(formatHubToolError(action, result));
    }

    if (isRecord(result.structuredContent)) {
      return unwrapHubPayload(result.structuredContent) as T;
    }

    const text = extractHubText(result);
    if (!text) {
      throw new Error(`Hub response for action "${action}" did not contain a JSON payload.`);
    }

    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (!isRecord(parsed)) {
        throw new Error(`Hub response for action "${action}" was JSON but not an object.`);
      }
      return unwrapHubPayload(parsed) as T;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Hub response for action "${action}" was not JSON: ${text} (${reason})`);
    }
  }
}

function toComposioPropertyList(properties: Record<string, unknown>): Array<{ name: string; type: string; value: string }> {
  const rows: Array<{ name: string; type: string; value: string }> = [];

  for (const [name, property] of Object.entries(properties)) {
    if (!property || typeof property !== 'object') continue;

    const typed = property as Record<string, any>;
    if (Array.isArray(typed.title)) {
      const value = typed.title.map((entry) => entry?.text?.content ?? entry?.plain_text ?? '').join('').trim();
      if (value) rows.push({ name, type: 'title', value });
      continue;
    }

    if (typed.date?.start) {
      rows.push({ name, type: 'date', value: String(typed.date.start) });
      continue;
    }

    if (typed.select?.name) {
      rows.push({ name, type: 'select', value: String(typed.select.name) });
      continue;
    }

    if (typeof typed.url === 'string' && typed.url.trim()) {
      rows.push({ name, type: 'url', value: typed.url.trim() });
      continue;
    }

    if (Array.isArray(typed.rich_text)) {
      const value = typed.rich_text.map((entry) => entry?.text?.content ?? entry?.plain_text ?? '').join('').trim();
      if (value) rows.push({ name, type: 'rich_text', value });
    }
  }

  return rows;
}
