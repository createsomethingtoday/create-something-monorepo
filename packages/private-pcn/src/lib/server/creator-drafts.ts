import type { D1Database } from '@cloudflare/workers-types';
import { json } from '@sveltejs/kit';
import { parseLesson } from './lessons';

const fail = (error: string, status = 400) => json({ error }, { status });
export function canManageDrafts(locals: App.Locals): boolean {
  return (
    !!locals.identity &&
    locals.identity.role === 'admin' &&
    !locals.impersonation &&
    !!locals.network &&
    locals.network.kind !== 'support' &&
    locals.network.status === 'active' &&
    (locals.network.owner_id === locals.identity.subject || locals.network.id === 'default')
  );
}
type Draft = {
  id: string;
  kind: 'lesson' | 'path';
  target_id: string;
  base_revision: number;
  payload: string;
  approval_token: string;
  status: string;
  request_id: string;
};
async function find(db: D1Database, locals: App.Locals, id: string) {
  return db
    .prepare('SELECT * FROM creator_drafts WHERE id=? AND network_id=? AND actor=?')
    .bind(id, locals.network!.id, locals.identity!.subject)
    .first<Draft>();
}
const view = (draft: Draft) => ({
  id: draft.id,
  kind: draft.kind,
  target_id: draft.target_id,
  base_revision: draft.base_revision,
  payload: JSON.parse(draft.payload),
  status: draft.status,
  approval_token: draft.approval_token
});
export async function creatorDraftGet(db: D1Database, locals: App.Locals, id: string) {
  if (!canManageDrafts(locals)) return fail('Network owner access required.', 403);
  const draft = await find(db, locals, id);
  return draft ? json({ draft: view(draft) }) : fail('Draft unavailable.', 404);
}
async function validatePayload(
  db: D1Database,
  locals: App.Locals,
  kind: string,
  payload: Record<string, unknown>
) {
  const networkId = locals.network!.id;
  if (kind === 'lesson') {
    const material = parseLesson({ ...payload, release_id: payload.release_id ?? '' });
    if (!material) return null;
    if (
      material.release_id &&
      !(await db
        .prepare('SELECT id FROM asset_releases WHERE id=? AND network_id=?')
        .bind(material.release_id, networkId)
        .first())
    )
      return null;
    return material;
  }
  if (kind !== 'path') return null;
  for (const [key, max] of Object.entries({ title: 120, outcome: 1000, prerequisites: 2000 })) {
    if (
      typeof payload[key] !== 'string' ||
      payload[key].length > max ||
      (key !== 'prerequisites' && !payload[key].trim())
    )
      return null;
  }
  if (
    !Number.isInteger(payload.estimated_minutes) ||
    Number(payload.estimated_minutes) < 1 ||
    Number(payload.estimated_minutes) > 10000 ||
    !['draft', 'published', 'archived'].includes(String(payload.visibility)) ||
    !Array.isArray(payload.lesson_ids) ||
    payload.lesson_ids.length < 1 ||
    payload.lesson_ids.length > 30 ||
    new Set(payload.lesson_ids).size !== payload.lesson_ids.length
  )
    return null;
  for (const id of payload.lesson_ids) {
    if (typeof id !== 'string' || id.length > 100) return null;
    const video = await db
      .prepare('SELECT visibility,ingest_status,access FROM videos WHERE id=? AND network_id=?')
      .bind(id, networkId)
      .first<{ visibility: string; ingest_status: string; access: string }>();
    if (
      !video ||
      (payload.visibility === 'published' &&
        (video.visibility !== 'published' ||
          video.ingest_status !== 'ready' ||
          !['members', 'public'].includes(video.access)))
    )
      return null;
  }
  return {
    title: String(payload.title).trim(),
    outcome: String(payload.outcome).trim(),
    prerequisites: String(payload.prerequisites).trim(),
    estimated_minutes: payload.estimated_minutes,
    lesson_ids: payload.lesson_ids,
    visibility: payload.visibility
  };
}
export async function creatorDraftPost(
  db: D1Database,
  locals: App.Locals,
  action: string,
  body: Record<string, unknown>
) {
  if (!canManageDrafts(locals)) return fail('Network owner access required.', 403);
  if (action === 'prepare') {
    if (
      typeof body.request_id !== 'string' ||
      !/^[A-Za-z0-9_-]{8,100}$/.test(body.request_id) ||
      typeof body.target_id !== 'string' ||
      !body.target_id ||
      body.target_id.length > 100 ||
      !Number.isInteger(body.base_revision) ||
      Number(body.base_revision) < 0 ||
      !body.payload ||
      typeof body.payload !== 'object' ||
      Array.isArray(body.payload)
    )
      return fail('Invalid draft proposal.');
    const payload = await validatePayload(
      db,
      locals,
      String(body.kind),
      body.payload as Record<string, unknown>
    );
    if (!payload) return fail('Check the proposed content and network references.');
    if (
      body.kind === 'path' &&
      (await db
        .prepare('SELECT id FROM learning_paths WHERE id=? AND network_id<>?')
        .bind(body.target_id, locals.network!.id)
        .first())
    )
      return fail('Path unavailable in this network.', 404);
    const encoded = JSON.stringify(payload);
    await db
      .prepare(
        `INSERT INTO creator_drafts(id,network_id,actor,request_id,kind,target_id,base_revision,payload,approval_token)
      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(network_id,actor,request_id) DO NOTHING`
      )
      .bind(
        crypto.randomUUID(),
        locals.network!.id,
        locals.identity!.subject,
        body.request_id,
        body.kind,
        body.target_id,
        body.base_revision,
        encoded,
        crypto.randomUUID()
      )
      .run();
    const draft = await db
      .prepare('SELECT * FROM creator_drafts WHERE network_id=? AND actor=? AND request_id=?')
      .bind(locals.network!.id, locals.identity!.subject, body.request_id)
      .first<Draft>();
    if (
      !draft ||
      draft.kind !== body.kind ||
      draft.target_id !== body.target_id ||
      draft.base_revision !== body.base_revision ||
      draft.payload !== encoded
    )
      return fail('This request ID already belongs to another proposal.', 409);
    return json({ draft: view(draft) });
  }
  if (!['approve', 'cancel'].includes(action) || typeof body.id !== 'string')
    return fail('Invalid draft action.');
  const draft = await find(db, locals, body.id);
  if (!draft) return fail('Draft unavailable.', 404);
  if (
    action === 'approve' &&
    (body.confirm !== true || body.approval_token !== draft.approval_token)
  )
    return fail('Review this exact draft and explicitly approve saving it.', 409);
  const status = action === 'approve' ? 'approved' : 'cancelled';
  if (draft.status === status) return json({ draft: view(draft) });
  if (draft.status !== 'pending') return fail('This draft has already been resolved.', 409);
  if (
    action === 'approve' &&
    !(await validatePayload(db, locals, draft.kind, JSON.parse(draft.payload)))
  )
    return fail(
      'The proposal references content that is no longer available. Prepare a new draft.',
      409
    );
  try {
    await db
      .prepare(
        "UPDATE creator_drafts SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND network_id=? AND actor=? AND status='pending'"
      )
      .bind(status, draft.id, locals.network!.id, locals.identity!.subject)
      .run();
  } catch (error) {
    if (String(error).includes('draft_stale'))
      return fail('The live content changed. Review a new draft before saving.', 409);
    throw error;
  }
  const resolved = await find(db, locals, draft.id);
  if (!resolved || resolved.status !== status)
    return fail('This draft has already been resolved.', 409);
  return json({ draft: view(resolved) });
}
