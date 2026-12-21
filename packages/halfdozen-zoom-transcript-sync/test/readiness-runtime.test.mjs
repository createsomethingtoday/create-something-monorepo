import assert from 'node:assert/strict';
import test from 'node:test';
import { ProviderSimulator, startRuntime, syntheticVtt, retrieveVerified } from './runtime-support.mjs';
const value = p => (p?.rich_text ?? []).map(x => x.plain_text ?? x.text?.content ?? '').join('');
test('actual local Worker/D1 readiness gate with intercepted providers only', { timeout: 90_000 }, async t => {
  const sim = new ProviderSimulator();
  const runtime = await startRuntime(sim, { NOTION_TRANSCRIPT_GATE_ENABLED: 'true' });
  try {
    sim.addRecording('gated', new Date(Date.now() - 10 * 60_000).toISOString(), syntheticVtt(478));
    await runtime.cron();
    for (let i = 0; i < 100 && !sim.queued.length; i++) await new Promise(resolve => setTimeout(resolve, 10));
    const message = sim.queued.find(x => x.meetingUuid === 'gated'); assert.ok(message);
    const key = JSON.stringify([message.canonicalMeetingKey, message.meetingDate]);
    await t.test('creation is excluded from page-added categorization; ready is published only after verification', async () => {
      let creations = 0, publications = 0, bodyWrites = 0;
      sim.onPageCreate = page => {
        if (page.parent?.page_id) return; // Child reading pages are not new database meetings.
        creations++;
        assert.match(value(page.properties['Transcript Version']), /^[a-f0-9]{64}:1$/);
        assert.equal(value(page.properties['Transcript Ready Version']), '');
        assert.equal(page.properties['Transcript Status'].select, null);
        assert.equal(value(page.properties['Transcript Status Reason']), '');
      };
      sim.onAppend = () => {
        bodyWrites++;
        assert.equal(value([...sim.pages.values()][0].properties['Transcript Ready Version']), '');
      };
      sim.onPagePatch = async (page, properties) => {
        const ready = value(properties['Transcript Ready Version']);
        if (!ready) return;
        publications++;
        assert.equal(properties['Transcript Status'].select.name, 'Version Ready');
        assert.equal(value(properties['Transcript Status Reason']), '');
        assert.ok(properties['Transcript Retrieval Index'].url);
        const state = await runtime.state(key);
        assert.equal(state.ready_version, state.version);
        assert.equal(ready, `${state.version}:1`);
        await retrieveVerified(runtime, key);
      };
      const result = await runtime.delivery(message); assert.equal(result.retryMessages.length, 0);
      assert.equal(creations, 1); assert.equal(publications, 1); assert.ok(bodyWrites > 1);
      sim.onPageCreate = null; sim.onAppend = null; sim.onPagePatch = null;
      const state = await runtime.state(key); const page = sim.pages.get(state.page_id); assert.ok(page);
      assert.equal(value(page.properties['Transcript Version']), `${state.version}:1`);
      assert.equal(value(page.properties['Transcript Ready Version']), `${state.version}:1`);
      assert.ok(page.properties['Transcript Retrieval Index'].url.replaceAll('-', '').endsWith(state.index_block_id.replaceAll('-', '')));
      await retrieveVerified(runtime, key);
      const creates = sim.requests.filter(([method, url]) => method === 'POST' && new URL(url).pathname === '/v1/pages');
      assert.equal([...sim.pages.values()].filter(p=>p.parent?.database_id).length, 1);
      assert.ok(creates.length > 1, 'Actual child reading pages were created');
    });
    const page = sim.pages.get((await runtime.state(key)).page_id);
    page.properties.Reviewed = { checkbox: true }; page.properties.Categorized = { checkbox: true };
    page.properties.Contacts = { relation: [{ id: 'operator-owned-contact' }] };
    await t.test('unchanged verification emits zero mutations and preserves human workflow state', async () => {
      const before = sim.mutations; await runtime.delivery(message); assert.equal(sim.mutations, before);
      assert.equal(page.properties.Reviewed.checkbox, true); assert.equal(page.properties.Categorized.checkbox, true);
      assert.deepEqual(page.properties.Contacts.relation, [{ id: 'operator-owned-contact' }]);
    });
    await t.test('source correction increments generation and leaves categorization stale without resetting flags', async () => {
      const old = value(page.properties['Transcript Version']);
      page.properties['Categorized Transcript Version'] = { rich_text: [{ text: { content: old } }] };
      sim.recordings.get('gated').raw = syntheticVtt(18, 'corrected'); await runtime.delivery(message);
      const state = await runtime.state(key); const current = value(page.properties['Transcript Version']);
      assert.equal(current, `${state.version}:2`); assert.equal(value(page.properties['Transcript Ready Version']), current);
      assert.equal(value(page.properties['Categorized Transcript Version']), old); assert.equal(page.properties.Categorized.checkbox, true);
      await retrieveVerified(runtime, key);
    });
    await t.test('known source read failure clears Notion and D1 readiness', async () => {
      sim.onSourceRead = () => { throw Error('synthetic download failure'); };
      await runtime.delivery(message); sim.onSourceRead = null;
      assert.equal((await runtime.state(key)).ready_version, null);
      assert.equal(value(page.properties['Transcript Ready Version']), '');
      await runtime.delivery(message); assert.ok(value(page.properties['Transcript Ready Version']));
    });
    await t.test('source changes on verification read withhold both ready signals', async () => {
      const at = sim.sourceReads + 2;
      sim.onSourceRead = (_, count) => { if (count === at) sim.recordings.get('gated').raw = syntheticVtt(20, 'new source'); };
      await runtime.delivery(message); sim.onSourceRead = null;
      assert.equal((await runtime.state(key)).ready_version, null); assert.equal(value(page.properties['Transcript Ready Version']), '');
      await runtime.delivery(message); await retrieveVerified(runtime, key);
    });
    await t.test('HAL-7 only terminal managed verification failure projects attention and recovers', async () => {
      for (const attempt of [1, 3]) {
        const at = sim.sourceReads + 2;
        sim.onSourceRead = (_, count) => { if (count === at) throw Error('synthetic verification failure with private source URL'); };
        await runtime.delivery(message, attempt); sim.onSourceRead = null;
        assert.equal(page.properties['Transcript Status'].select?.name ?? null, attempt === 3 ? 'Needs Attention' : null);
        assert.equal(value(page.properties['Transcript Ready Version']), '');
        assert.equal(page.properties['Transcript Retrieval Index'].url, null);
        assert.ok(!value(page.properties['Transcript Status Reason']).includes('private source URL'));
      }
      await runtime.delivery(message);
      assert.equal(page.properties['Transcript Status'].select.name, 'Version Ready');
      assert.equal(value(page.properties['Transcript Status Reason']), '');
      const at = sim.sourceReads + 2;
      sim.onSourceRead = (_, count) => { if (count === at) throw Error('original verification failure'); };
      sim.onPagePatch = () => { throw Error('Notion unavailable'); };
      await runtime.delivery(message, 3); sim.onSourceRead = null; sim.onPagePatch = null;
      const ledger = await runtime.db.prepare('SELECT status, last_error FROM transcript_sync_ledger WHERE dedup_key = ?').bind(message.dedupKey).first();
      assert.equal(ledger.status, 'failed'); assert.match(ledger.last_error, /Zoom transcript download failed/);
      // Recovery must wait for a receipt for the reserved ambiguous property PATCH.
      const intent = await runtime.db.prepare('SELECT pending FROM transcript_gate_intent WHERE page_id = ?').bind(page.id).first();
      assert.ok(intent.pending); Object.assign(page.properties, JSON.parse(intent.pending).properties);
      await runtime.delivery(message);
    });
    await t.test('terminal pre-callback failure reports only verified existing managed writing work', async () => {
      await runtime.db.prepare("UPDATE transcript_inline_projection SET phase = 'writing' WHERE page_id = ?").bind(page.id).run();
      sim.onSourceRead = () => { throw Error('synthetic source unavailable'); };
      try {
        await runtime.delivery(message, 1);
        assert.equal(page.properties['Transcript Status'].select, null);
        await runtime.delivery(message, 3);
        assert.equal(page.properties['Transcript Status'].select?.name, 'Needs Attention');
        assert.match(value(page.properties['Transcript Status Reason']), /Review the sync failure ledger/);
        assert.equal(value(page.properties['Transcript Ready Version']), '');
        assert.equal(page.properties['Transcript Retrieval Index'].url, null);
        const saved = structuredClone(page.properties);
        const projection = await runtime.db.prepare('SELECT generation FROM transcript_inline_projection WHERE page_id = ?').bind(page.id).first();
        for (const scenario of ['unmanaged', 'stale', 'exempt', 'lease-lost', 'source-replaced']) {
          page.properties = structuredClone(saved);
          page.properties['Transcript Status'] = { select: null };
          page.properties['Transcript Status Reason'] = { rich_text: [] };
          if (scenario === 'unmanaged') page.properties['Transcript Version'] = { rich_text: [] };
          if (scenario === 'stale') await runtime.db.prepare('UPDATE transcript_inline_projection SET generation = generation + 1 WHERE page_id = ?').bind(page.id).run();
          if (scenario === 'exempt') {
            page.properties['Transcript Status'] = { select: { name: 'Not Applicable' } };
            page.properties['Transcript Status Reason'] = { rich_text: [{ text: { content: 'human exemption' } }] };
          }
          sim.onSourceRead = async () => {
            if (scenario === 'lease-lost') await runtime.db.prepare("UPDATE transcript_ingestion SET expires_at = '2000' WHERE meeting_key = ?").bind(key).run();
            if (scenario === 'source-replaced') await runtime.db.prepare("UPDATE transcript_ingestion SET selected_key = 'synthetic-successor' WHERE meeting_key = ?").bind(key).run();
            throw Error('synthetic source unavailable');
          };
          await runtime.delivery(message, 3);
          assert.notEqual(page.properties['Transcript Status'].select?.name, 'Needs Attention', scenario);
          if (scenario === 'exempt') {
            assert.equal(page.properties['Transcript Status'].select.name, 'Not Applicable');
            assert.equal(value(page.properties['Transcript Status Reason']), 'human exemption');
          }
          assert.equal(page.properties.Reviewed.checkbox, true);
          assert.deepEqual(page.properties.Contacts.relation, [{ id: 'operator-owned-contact' }]);
          await runtime.db.prepare('UPDATE transcript_inline_projection SET generation = ? WHERE page_id = ?').bind(projection.generation, page.id).run();
          await runtime.db.prepare('UPDATE transcript_ingestion SET selected_key = ? WHERE meeting_key = ?').bind(message.dedupKey, key).run();
        }
        page.properties = saved;
      } finally {
        sim.onSourceRead = null;
        await runtime.db.prepare("UPDATE transcript_inline_projection SET phase = 'complete' WHERE page_id = ?").bind(page.id).run();
        await runtime.delivery(message);
      }
    });
    await t.test('disappeared source clears managed readiness without touching human properties', async () => {
      sim.recordings.clear(); await runtime.cron();
      assert.equal(value(page.properties['Transcript Ready Version']), ''); assert.equal((await runtime.state(key)).ready_version, null);
      assert.equal(page.properties.Reviewed.checkbox, true); assert.deepEqual(page.properties.Contacts.relation, [{ id: 'operator-owned-contact' }]);
    });
    assert.equal(sim.deniedNetwork.length, 0);
  } finally { await runtime.dispose(); }
});

test('interrupted first publication terminal failure uses durable creation identity', { timeout: 90_000 }, async () => {
  const sim = new ProviderSimulator(), r = await startRuntime(sim, { NOTION_TRANSCRIPT_GATE_ENABLED: 'true' });
  try {
    sim.addRecording('first', new Date(Date.now() - 600_000).toISOString(), syntheticVtt(478));
    await r.cron();
    for (let i = 0; i < 100 && !sim.queued.length; i++) await new Promise(resolve => setTimeout(resolve, 10));
    const message = sim.queued.find(x => x.meetingUuid === 'first'); assert.ok(message);
    await r.worker.queue('synthetic-sync', [{ id: sim.id(), timestamp: new Date(), attempts: 1, body: message }]);
    const page = [...sim.pages.values()].find(x => x.parent.database_id); assert.ok(page);
    const projection = await r.db.prepare('SELECT * FROM transcript_inline_projection WHERE page_id = ?').bind(page.id).first();
    assert.equal(projection.phase, 'writing');
    const ledger = await r.db.prepare('SELECT notion_page_id FROM transcript_sync_ledger WHERE dedup_key = ?').bind(message.dedupKey).first();
    assert.equal(ledger.notion_page_id, null);
    sim.onSourceRead = () => { throw Error('synthetic download unavailable'); };
    await r.delivery(message, 3);
    assert.equal(page.properties['Transcript Status'].select?.name, 'Needs Attention');
    assert.match(value(page.properties['Transcript Status Reason']), /Review the sync failure ledger/);
    assert.equal(value(page.properties['Transcript Ready Version']), '');
    assert.equal(page.properties['Transcript Retrieval Index'].url, null);
    const key = JSON.stringify([message.canonicalMeetingKey, message.meetingDate]);
    const receipts = (await r.db.prepare("SELECT * FROM transcript_write_journal WHERE operation_key LIKE 'meeting-create-v1:%'").all()).results;
    const binding = receipts.find(row => row.operation_key.endsWith(':page:' + page.id)); assert.ok(binding);
    const saved = structuredClone(page.properties);
    for (const scenario of ['retryable', 'missing', 'conflicting', 'replacement', 'lease-lost', 'exempt', 'pending']) {
      page.properties = structuredClone(saved);
      page.properties['Transcript Status'] = { select: null };
      page.properties['Transcript Status Reason'] = { rich_text: [] };
      page.properties.Reviewed = { checkbox: true };
      if (scenario === 'missing') await r.db.prepare('DELETE FROM transcript_write_journal WHERE operation_key = ?').bind(binding.operation_key).run();
      if (scenario === 'conflicting') await r.db.prepare('INSERT INTO transcript_write_journal VALUES (?, ?)').bind(binding.operation_key + '-conflict', new Date().toISOString()).run();
      if (scenario === 'replacement') await r.db.prepare("UPDATE transcript_ingestion SET page_id = 'synthetic-other-page' WHERE meeting_key = ?").bind(key).run();
      if (scenario === 'exempt') {
        page.properties['Transcript Status'] = { select: { name: 'Not Applicable' } };
        page.properties['Transcript Status Reason'] = { rich_text: [{ text: { content: 'human exemption' } }] };
      }
      const pending = JSON.stringify({ key: 'synthetic-pending-gate', properties: { 'Transcript Version': { rich_text: [{ text: { content: 'synthetic-other-version' } }] } } });
      if (scenario === 'pending') {
        await r.db.prepare('UPDATE transcript_gate_intent SET pending = ? WHERE page_id = ?').bind(pending, page.id).run();
        await r.db.prepare('INSERT INTO transcript_write_journal VALUES (?, ?)').bind('synthetic-pending-gate', new Date().toISOString()).run();
      }
      sim.onSourceRead = async () => {
        if (scenario === 'lease-lost') await r.db.prepare("UPDATE transcript_ingestion SET expires_at = '2000' WHERE meeting_key = ?").bind(key).run();
        throw Error('synthetic download unavailable');
      };
      await r.delivery(message, scenario === 'retryable' ? 1 : 3);
      assert.notEqual(page.properties['Transcript Status'].select?.name, 'Needs Attention', scenario);
      assert.equal(page.properties.Reviewed.checkbox, true);
      if (scenario === 'exempt') assert.equal(value(page.properties['Transcript Status Reason']), 'human exemption');
      if (scenario === 'pending') {
        const row = await r.db.prepare('SELECT pending FROM transcript_gate_intent WHERE page_id = ?').bind(page.id).first();
        assert.equal(row.pending, pending);
        // Isolated fixture teardown only; no provider request was released.
        await r.db.prepare('UPDATE transcript_gate_intent SET pending = NULL WHERE page_id = ?').bind(page.id).run();
      }
      await r.db.prepare('INSERT OR IGNORE INTO transcript_write_journal VALUES (?, ?)').bind(binding.operation_key, binding.reserved_at).run();
      await r.db.prepare('DELETE FROM transcript_write_journal WHERE operation_key = ?').bind(binding.operation_key + '-conflict').run();
      await r.db.prepare('UPDATE transcript_ingestion SET page_id = NULL WHERE meeting_key = ?').bind(key).run();
    }
    assert.equal(sim.deniedNetwork.length, 0);
  } finally { await r.dispose(); }
});
