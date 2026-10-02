import { json } from '@sveltejs/kit';
import { canPlay } from './policy';
import { paidAccess } from './billing';
import { withinDeliveryAllowance } from './usage';
import { createStreamPlaybackToken, buildSignedHlsUrl, type StreamConfigEnv } from './stream';

/** Called only after the transport authenticates and resolves fresh network access.
 * The browser transport keeps its same-origin check; MCP uses exact-resource OAuth.
 */
export async function grantPlayback(
  env: App.Platform['env'],
  locals: App.Locals,
  body: Record<string, unknown>
): Promise<Response> {
  const fail = (error: string, status = 400) => json({ error }, { status });
  if (!env.DB) return fail('The library is temporarily unavailable.', 503);
  if (locals.network && locals.network.status !== 'active')
    return fail('Network is not active.', 403);
  if (typeof body.id !== 'string') return fail('Choose a video.');
  const networkId = locals.network?.id || 'default';
  const video = await env.DB.prepare('SELECT * FROM videos WHERE id = ? AND network_id = ?')
    .bind(body.id, networkId)
    .first<{
      id: string;
      stream_uid: string;
      visibility: string;
      ingest_status: string;
      access: string;
    }>();
  if (!video || !canPlay(video, locals.identity?.role))
    return fail('Video unavailable or access required.', 404);
  try {
    if (locals.network && !(await paidAccess(env, locals.network)))
      return fail('This network needs an active subscription.', 403);
    if (!(await withinDeliveryAllowance(env, networkId)))
      return fail('This network has reached its monthly video delivery allowance.', 403);
    // No original/provider UID is returned. Grants remain short lived and signed.
    const expiresAt = Math.floor(Date.now() / 1000) + 60;
    const token = await createStreamPlaybackToken(
      env as unknown as StreamConfigEnv,
      video.stream_uid,
      expiresAt
    );
    await env.DB.prepare('INSERT INTO playback_events (id, video_id, network_id) VALUES (?, ?, ?)')
      .bind(crypto.randomUUID(), video.id, networkId)
      .run();
    return json({ hlsUrl: buildSignedHlsUrl(token.token), expiresAt });
  } catch {
    return fail('Playback is temporarily unavailable. Please try again.', 503);
  }
}
