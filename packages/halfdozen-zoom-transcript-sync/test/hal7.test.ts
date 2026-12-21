import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { Gate, GATE_SCHEMA, GATE_FIELDS, gateCreationProperties, gateToken, propertyText } from '../src/readiness-gate.ts';
import { INGESTION_SCHEMA, selectRendition, claimIngestion } from '../src/ingestion-state.ts';
const hash = 'a'.repeat(64);
async function fixture() {
  const sql = new DatabaseSync(':memory:');
  for (const statement of [...INGESTION_SCHEMA, GATE_SCHEMA]) sql.exec(statement);
  const db = { prepare(query: string) { let values: any[] = []; const s = {
    bind(...v: any[]) { values = v; return s; },
    async first() { return sql.prepare(query).get(...values) ?? null; },
    async run() { return { meta: { changes: Number(sql.prepare(query).run(...values).changes) } }; },
  }; return s; } } as unknown as D1Database;
  await selectRendition(db, 'meeting', 'file'); const lease = await claimIngestion(db, 'meeting', 'file');
  const properties: any = gateCreationProperties(hash); const patches: any[] = [];
  const transport = { async getPage() { return { properties }; }, async updatePage(_id: string, p: any) { patches.push(p); Object.assign(properties, p); } };
  return { sql, lease, properties, patches, transport, gate: new Gate(db, transport, lease, 'page') };
}
test('HAL-7 blank work, atomic ready status and corrected generation reset', async () => {
  const f = await fixture(); try {
    assert.deepEqual(f.properties['Transcript Status'], { select: null });
    assert.equal(propertyText(f.properties['Transcript Status Reason']), '');
    await f.gate.publish(gateToken(hash, 1), 'index', async () => {});
    const p = f.patches.at(-1);
    assert.equal(p['Transcript Status'].select.name, 'Version Ready');
    assert.equal(propertyText(p[GATE_FIELDS.ready]), gateToken(hash, 1)); assert.ok(p[GATE_FIELDS.index].url);
    f.properties['Transcript Status Reason'] = { rich_text: [{ text: { content: 'old' } }] };
    await f.gate.prepare(gateToken('b'.repeat(64), 2), true);
    assert.deepEqual(f.properties['Transcript Status'], { select: null });
    assert.equal(propertyText(f.properties['Transcript Status Reason']), '');
    assert.equal(propertyText(f.properties[GATE_FIELDS.ready]), ''); assert.equal(f.properties[GATE_FIELDS.index].url, null);
  } finally { f.sql.close(); }
});
test('HAL-7 terminal failure is bounded, fenced and recoverable', async () => {
  const f = await fixture(); try {
    await f.gate.fail(gateToken(hash, 1));
    assert.equal(f.properties['Transcript Status'].select.name, 'Needs Attention');
    assert.match(propertyText(f.properties['Transcript Status Reason']), /Review the sync failure ledger/);
    assert.ok(propertyText(f.properties['Transcript Status Reason']).length < 250);
    await assert.rejects(f.gate.fail(gateToken(hash, 2)), /generation changed/);
    await f.gate.prepare(gateToken(hash, 1), true);
    assert.equal(f.properties['Transcript Status'].select, null);
    await f.gate.publish(gateToken(hash, 1), 'index', async () => {});
    assert.equal(f.properties['Transcript Status'].select.name, 'Version Ready');
    assert.equal(propertyText(f.properties['Transcript Status Reason']), '');
    f.sql.prepare("UPDATE transcript_ingestion SET expires_at = '2000'").run();
    const before = f.patches.length;
    await assert.rejects(f.gate.fail(gateToken(hash, 1)), /ownership lost/);
    assert.equal(f.patches.length, before);
  } finally { f.sql.close(); }
});
test('HAL-7 preserves human exemption, unrelated properties, and unmanaged invalidation', async () => {
  const f = await fixture(); try {
    f.properties['Transcript Status'] = { select: { name: 'Not Applicable' } };
    f.properties['Transcript Status Reason'] = { rich_text: [{ text: { content: 'human exemption' } }] };
    f.properties.Reviewed = { checkbox: true };
    f.properties[GATE_FIELDS.categorized] = { rich_text: [{ text: { content: 'human version' } }] };
    await f.gate.prepare(gateToken(hash, 1), true);
    await f.gate.publish(gateToken(hash, 1), 'index', async () => {});
    await f.gate.fail(gateToken(hash, 1));
    assert.equal(f.properties['Transcript Status'].select.name, 'Not Applicable');
    assert.equal(propertyText(f.properties['Transcript Status Reason']), 'human exemption');
    assert.equal(f.properties.Reviewed.checkbox, true);
    assert.equal(propertyText(f.properties[GATE_FIELDS.categorized]), 'human version');
    f.properties[GATE_FIELDS.current] = { rich_text: [] };
    const before = f.patches.length; await f.gate.invalidate(); assert.equal(f.patches.length, before);
  } finally { f.sql.close(); }
});
test('HAL-7 missing status readback cannot silently verify final publication', async () => {
  const f = await fixture(); try {
    f.transport.updatePage = async (_id, p) => {
      const { ['Transcript Status']: ignored, ...rest } = p; Object.assign(f.properties, rest);
    };
    await assert.rejects(f.gate.publish(gateToken(hash, 1), 'index', async () => {}), /readback mismatch/);
    await assert.rejects(f.gate.fail(gateToken(hash, 1)), /Uncertain readiness/);
  } finally { f.sql.close(); }
});
