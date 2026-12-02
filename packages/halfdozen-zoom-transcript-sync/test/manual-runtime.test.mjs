import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTranscript } from '../src/zoom.ts';
import { ProviderSimulator, startRuntime, syntheticVtt, retrieveVerified } from './runtime-support.mjs';

async function waitFor(predicate) {
  const end = Date.now() + 5000;
  while (Date.now() < end) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.fail('Timed out waiting for local queue capture');
}
const databasePages = sim => [...sim.pages.values()].filter(page => page.parent?.database_id);

test('manual transcript on local workerd + D1, deterministic provider simulator, no real providers', { timeout: 90_000 }, async t => {
  const sim = new ProviderSimulator(); const runtime = await startRuntime(sim);
  const call = (path, body) => runtime.worker.fetch(`https://worker.test${path}`, {
    method: 'POST', headers: { authorization: 'Bearer synthetic-key' }, body: body ? JSON.stringify(body) : undefined });
  // Returns the queued delivery for an accepted post.
  let replayPath;
  const submit = async body => {
    const count = sim.queued.length;
    const response = await call('/manual', body); assert.equal(response.status, 202);
    const { dedupKey, ...rest } = await response.json(); replayPath = rest.replayPath;
    await waitFor(() => sim.queued.slice(count).some(message => message.dedupKey === dedupKey));
    return sim.queued.splice(sim.queued.findIndex((message, at) => at >= count && message.dedupKey === dedupKey), 1)[0];
  };
  try {
    const raw = syntheticVtt(40);
    const item = { title: 'Synthetic external meeting', startTime: new Date(Date.now() - 10 * 60_000).toISOString(),
      sourceUrl: 'https://example.test/j/123', transcript: raw };
    const message = await submit(item);
    const key = JSON.stringify([message.canonicalMeetingKey, message.meetingDate]);

    await t.test('queue writes the stored transcript, verifies it, and never downloads from Zoom', async () => {
      const result = await runtime.delivery(message); assert.equal(result.retryMessages.length, 0);
      const retrieved = await retrieveVerified(runtime, key);
      assert.equal(retrieved.original, raw); assert.equal(retrieved.canonical, parseTranscript(raw, 'vtt').plainText);
      assert.equal(sim.sourceReads, 0); assert.deepEqual(sim.deniedNetwork, []);
      const pages = databasePages(sim); assert.equal(pages.length, 1);
      assert.equal(pages[0].properties['Source URL'].url, message.sourceUrl);
      assert.equal(pages[0].properties.Item.title[0].plain_text, item.title);
      const ledger = await runtime.db.prepare('SELECT status, notion_page_id FROM transcript_sync_ledger WHERE dedup_key = ?')
        .bind(message.dedupKey).first();
      assert.deepEqual(ledger, { status: 'synced', notion_page_id: pages[0].id });
    });

    await t.test('hourly discovery keeps the page ready, queues nothing and mutates nothing', async () => {
      const before = await runtime.state(key); const mutations = sim.mutations; const queued = sim.queued.length;
      await runtime.cron(); await new Promise(resolve => setTimeout(resolve, 250));
      assert.deepEqual(await runtime.state(key), before);
      assert.equal(sim.mutations, mutations); assert.equal(sim.queued.length, queued);
      await retrieveVerified(runtime, key);
    });

    await t.test('the same content posted again makes no provider mutation', async () => {
      const version = (await runtime.state(key)).ready_version; const mutations = sim.mutations;
      const result = await runtime.delivery(await submit(item)); assert.equal(result.retryMessages.length, 0);
      assert.equal((await runtime.state(key)).ready_version, version);
      assert.equal(sim.mutations, mutations); assert.equal(databasePages(sim).length, 1);
    });

    await t.test('a corrected transcript becomes a new verified version on the same page', async () => {
      const old = await retrieveVerified(runtime, key); const corrected = syntheticVtt(40, ' correction');
      const result = await runtime.delivery(await submit({ ...item, transcript: corrected })); assert.equal(result.retryMessages.length, 0);
      const next = await retrieveVerified(runtime, key);
      assert.notEqual(next.version, old.version); assert.equal(next.original, corrected);
      assert.equal(databasePages(sim).length, 1); assert.equal(sim.sourceReads, 0);
    });

    await t.test('explicit replay re-verifies a manual item from its stored transcript', async () => {
      const count = sim.queued.length;
      // The path comes from the accepted response, already encoded for the route.
      const response = await call(replayPath); assert.equal(response.status, 200);
      await waitFor(() => sim.queued.slice(count).some(queued => queued.dedupKey === message.dedupKey && queued.replay));
      const replay = sim.queued.splice(sim.queued.findIndex(queued => queued.dedupKey === message.dedupKey && queued.replay), 1)[0];
      const result = await runtime.delivery(replay); assert.equal(result.retryMessages.length, 0);
      await retrieveVerified(runtime, key);
      assert.equal(databasePages(sim).length, 1); assert.equal(sim.sourceReads, 0);
    });
  } finally { await runtime.dispose(); }
});
