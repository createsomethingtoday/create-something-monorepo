import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import type { HealthcareProvider } from '../src/lib/abundance/healthcare-providers.ts';
import {
	applyNationwideChunk,
	beginNationwideRun,
	failNationwideRun,
	finalizeNationwideRun,
	listAppliedNationwideSources,
	maintainNationwideSnapshots,
	seedNationwideBasePage,
	queryNationwideCoverage
} from '../src/lib/server/abundance-healthcare-nationwide.ts';
import { POST as mutateNationwideCoverage } from '../src/routes/api/abundance/healthcare-providers/nationwide/+server.ts';

test('nationwide snapshot mutations require the internal service key even for routed users', async () => {
	const requestBody = JSON.stringify({ action: 'maintenance' });
	const unauthorized = await mutateNationwideCoverage({
		request: new Request('https://createsomething.agency/api/abundance/healthcare-providers/nationwide', {
			method: 'POST', headers: { 'Content-Type': 'application/json' }, body: requestBody
		}),
		platform: { env: { DB: {} as D1Database, AGENCY_INTERNAL_API_KEY: 'service-secret' } }
	} as never);
	assert.equal(unauthorized.status, 401);

	const wrongBearer = await mutateNationwideCoverage({
		request: new Request('https://createsomething.agency/api/abundance/healthcare-providers/nationwide', {
			method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer user-session-token' }, body: requestBody
		}),
		platform: { env: { DB: {} as D1Database, AGENCY_INTERNAL_API_KEY: 'service-secret' } }
	} as never);
	assert.equal(wrongBearer.status, 401);
});

test('monthly full snapshots become visible only after complete finalization', async () => {
	const fixture = await createDatabase();
	try {
		await beginNationwideRun(fixture.db, {
			id: 'abnationalrun_monthly', sourceKind: 'monthly_full', sourceFile: 'monthly.zip',
			sourceUrl: 'https://download.cms.gov/monthly.zip', sourcePublishedAt: '2026-08-31T03:06:00Z',
			startedAt: '2026-09-02T00:00:00Z'
		});
		await applyNationwideChunk(fixture.db, {
			runId: 'abnationalrun_monthly', providers: [provider('1000000001', 'MO', 'Springfield')],
			removeNpis: [], processedRowCount: 10, rejectedCount: 0
		});
		await assert.rejects(queryNationwideCoverage(fixture.db, {}), /no successful nationwide/i);
		await assert.rejects(finalizeNationwideRun(fixture.db, {
			runId: 'abnationalrun_monthly', finishedAt: '2026-09-02T01:00:00Z',
			sourceSha256: 'a'.repeat(64), expectedProcessedRowCount: 11
		}), /processed 10 of 11/i);
		await finalizeNationwideRun(fixture.db, {
			runId: 'abnationalrun_monthly', finishedAt: '2026-09-02T01:00:00Z',
			sourceSha256: 'a'.repeat(64), expectedProcessedRowCount: 10
		});
		const result = await queryNationwideCoverage(fixture.db, { state: 'MO', city: 'Springfield' });
		assert.equal(result.total, 1);
		assert.equal(result.run.source_kind, 'monthly_full');
		assert.equal(result.report.source.latest_fetched_at, '2026-08-31T03:06:00Z');
		assert.equal(result.report.source.coverage_limit_reached, false);
	} finally { fixture.database.close(); }
});

test('coverage freshness follows official source publication time instead of import completion', async () => {
	const fixture = await createDatabase();
	try {
		await beginNationwideRun(fixture.db, {
			id: 'abnationalrun_historical', sourceKind: 'monthly_full', sourceFile: 'historical.zip',
			sourceUrl: 'https://download.cms.gov/historical.zip', sourcePublishedAt: '2026-06-30T03:06:00Z',
			startedAt: '2026-09-02T00:00:00Z'
		});
		await applyNationwideChunk(fixture.db, {
			runId: 'abnationalrun_historical', providers: [provider('1000000098', 'TX', 'Arlington')],
			removeNpis: [], processedRowCount: 1, rejectedCount: 0
		});
		await finalizeNationwideRun(fixture.db, {
			runId: 'abnationalrun_historical', finishedAt: '2026-09-02T01:00:00Z',
			sourceSha256: '8'.repeat(64), expectedProcessedRowCount: 1
		});
		const result = await queryNationwideCoverage(fixture.db, { evaluatedAt: '2026-09-02T12:00:00Z' });
		assert.equal(result.report.source.latest_fetched_at, '2026-06-30T03:06:00Z');
		assert.equal(result.report.market_coverage_status, 'degraded');
		assert.match(result.report.market_coverage_reasons.join(' '), /official source publication is more than seven days old/i);
	} finally { fixture.database.close(); }
});

test('weekly increments copy the last successful snapshot then add and remove NPIs', async () => {
	const fixture = await createDatabase();
	try {
		await beginNationwideRun(fixture.db, {
			id: 'abnationalrun_base', sourceKind: 'monthly_full', sourceFile: 'base.zip',
			sourceUrl: 'https://download.cms.gov/base.zip', startedAt: '2026-09-01T00:00:00Z'
		});
		await applyNationwideChunk(fixture.db, {
			runId: 'abnationalrun_base', providers: [provider('1000000001', 'MO', 'Springfield')],
			removeNpis: [], processedRowCount: 1, rejectedCount: 0
		});
		await finalizeNationwideRun(fixture.db, {
			runId: 'abnationalrun_base', finishedAt: '2026-09-01T01:00:00Z', sourceSha256: 'b'.repeat(64), expectedProcessedRowCount: 1
		});
		await beginNationwideRun(fixture.db, {
			id: 'abnationalrun_weekly', sourceKind: 'weekly_incremental', sourceFile: 'weekly.zip',
			sourceUrl: 'https://download.cms.gov/weekly.zip', startedAt: '2026-09-08T00:00:00Z'
		});
		assert.equal(await seedNationwideBasePage(fixture.db, 'abnationalrun_weekly'), true);
		await applyNationwideChunk(fixture.db, {
			runId: 'abnationalrun_weekly', providers: [provider('1000000002', 'TX', 'Arlington')],
			removeNpis: ['1000000001', '1999999999'], processedRowCount: 2, rejectedCount: 0
		});
		await finalizeNationwideRun(fixture.db, {
			runId: 'abnationalrun_weekly', finishedAt: '2026-09-08T01:00:00Z', sourceSha256: 'c'.repeat(64), expectedProcessedRowCount: 2
		});
		assert.equal((await queryNationwideCoverage(fixture.db, { state: 'MO' })).total, 0);
		const arlington = await queryNationwideCoverage(fixture.db, { state: 'TX', city: 'Arlington' });
		assert.equal(arlington.total, 1);
		assert.equal(arlington.providers[0].npi, '1000000002');
		const weeklyRun = fixture.database.prepare("SELECT removed_count FROM abundance_healthcare_nationwide_runs WHERE id = 'abnationalrun_weekly'").get() as { removed_count: number };
		assert.equal(weeklyRun.removed_count, 1);
		await beginNationwideRun(fixture.db, {
			id: 'abnationalrun_weekly2', sourceKind: 'weekly_incremental', sourceFile: 'weekly2.zip',
			sourceUrl: 'https://download.cms.gov/weekly2.zip', startedAt: '2026-09-15T00:00:00Z'
		});
		assert.equal(await seedNationwideBasePage(fixture.db, 'abnationalrun_weekly2'), true);
		await applyNationwideChunk(fixture.db, {
			runId: 'abnationalrun_weekly2', providers: [provider('1000000003', 'CA', 'Oakland')],
			removeNpis: [], processedRowCount: 1, rejectedCount: 0
		});
		await finalizeNationwideRun(fixture.db, {
			runId: 'abnationalrun_weekly2', finishedAt: '2026-09-15T01:00:00Z', sourceSha256: 'e'.repeat(64), expectedProcessedRowCount: 1
		});
		assert.equal((await maintainNationwideSnapshots(fixture.db)).has_more, true);
		assert.equal((await maintainNationwideSnapshots(fixture.db)).has_more, false);
		const retained = fixture.database.prepare("SELECT count(*) AS count FROM abundance_healthcare_nationwide_runs WHERE status = 'succeeded'").get() as { count: number };
		assert.equal(retained.count, 2);
		const oldMemberships = fixture.database.prepare("SELECT count(*) AS count FROM abundance_healthcare_nationwide_memberships WHERE run_id = 'abnationalrun_base'").get() as { count: number };
		assert.equal(oldMemberships.count, 0);
		const receipts = await listAppliedNationwideSources(fixture.db);
		assert.deepEqual(receipts.map((receipt) => receipt.source_file).sort(), ['base.zip', 'weekly.zip', 'weekly2.zip']);
		assert.ok(receipts.every((receipt) => Boolean(receipt.source_published_at)));
	} finally { fixture.database.close(); }
});

test('the authenticated seed endpoint copies bounded pages; failure cleanup never touches the published base', async () => {
	const fixture = await createDatabase();
	try {
		const now = new Date().toISOString();
		const base = 'abnationalrun_largebase';
		const weekly = 'abnationalrun_largeweekly';
		await beginNationwideRun(fixture.db, {
			id: base, sourceKind: 'monthly_full', sourceFile: 'base.zip',
			sourceUrl: 'https://download.cms.gov/base.zip', startedAt: now
		});
		for (let offset = 0; offset < 1_200; offset += 50) {
			await applyNationwideChunk(fixture.db, {
				runId: base, providers: Array.from({ length: 50 }, (_, i) => provider(String(3_000_000_000 + offset + i), 'TX', 'Austin')),
				removeNpis: [], processedRowCount: 50, rejectedCount: 0
			});
		}
		await finalizeNationwideRun(fixture.db, {
			runId: base, finishedAt: now, sourceSha256: 'b'.repeat(64), expectedProcessedRowCount: 1_200
		});
		await beginNationwideRun(fixture.db, {
			id: weekly, sourceKind: 'weekly_incremental', sourceFile: 'weekly.zip',
			sourceUrl: 'https://download.cms.gov/weekly.zip', startedAt: now
		});
		const count = (id: string) => (fixture.database.prepare(
			'SELECT count(*) AS n FROM abundance_healthcare_nationwide_memberships WHERE run_id = ?'
		).get(id) as { n: number }).n;
		await assert.rejects(applyNationwideChunk(fixture.db, {
			runId: weekly, providers: [], removeNpis: [], processedRowCount: 0, rejectedCount: 0
		}), /copy the weekly base/i);
		await assert.rejects(finalizeNationwideRun(fixture.db, {
			runId: weekly, finishedAt: now, sourceSha256: 'c'.repeat(64), expectedProcessedRowCount: 0
		}), /copy the weekly base/i);
		const seed = async () => {
			const response = await mutateNationwideCoverage({
				request: new Request('https://createsomething.agency/api/abundance/healthcare-providers/nationwide', {
					method: 'POST', headers: { Authorization: 'Bearer service-secret', 'content-type': 'application/json' },
					body: JSON.stringify({ action: 'seed_base', run_id: weekly })
				}),
				platform: { env: { DB: fixture.db, AGENCY_INTERNAL_API_KEY: 'service-secret' } }
			} as never);
			assert.equal(response.status, 200);
			return ((await response.json()) as { data: { complete: boolean } }).data.complete;
		};
		for (const [size, complete] of [[500, false], [1000, false], [1200, true], [1200, true]]) {
			assert.equal(await seed(), complete);
			assert.equal(count(weekly), size);
		}
		await failNationwideRun(fixture.db, weekly, 'fixture failure');
		assert.equal(count(weekly), 1200);
		assert.equal((await queryNationwideCoverage(fixture.db, { limit: 1 })).run.id, base);
		for (const size of [700, 200, 0]) {
			assert.equal((await maintainNationwideSnapshots(fixture.db)).has_more, true);
			assert.equal(count(weekly), size);
			assert.equal(count(base), 1200);
		}
		assert.equal((await maintainNationwideSnapshots(fixture.db)).has_more, false);
		assert.equal((await listAppliedNationwideSources(fixture.db)).length, 1);
	} finally { fixture.database.close(); }
});

test('an older monthly or weekly archive cannot rewind a newer successful nationwide snapshot', async () => {
	const fixture = await createDatabase();
	try {
		await beginNationwideRun(fixture.db, {
			id: 'abnationalrun_current', sourceKind: 'monthly_full', sourceFile: 'current.zip',
			sourceUrl: 'https://download.cms.gov/current.zip', sourcePublishedAt: '2026-08-31T03:06:00Z',
			startedAt: '2026-09-02T00:00:00Z'
		});
		await applyNationwideChunk(fixture.db, {
			runId: 'abnationalrun_current', providers: [provider('1000000001', 'MO', 'Springfield')],
			removeNpis: [], processedRowCount: 1, rejectedCount: 0
		});
		await finalizeNationwideRun(fixture.db, {
			runId: 'abnationalrun_current', finishedAt: '2026-09-02T01:00:00Z',
			sourceSha256: '1'.repeat(64), expectedProcessedRowCount: 1
		});
		await assert.rejects(beginNationwideRun(fixture.db, {
			id: 'abnationalrun_older', sourceKind: 'monthly_full', sourceFile: 'older.zip',
			sourceUrl: 'https://download.cms.gov/older.zip', sourcePublishedAt: '2026-07-31T03:06:00Z',
			startedAt: '2026-09-03T00:00:00Z'
		}), /older than the current nationwide snapshot/i);
		await assert.rejects(beginNationwideRun(fixture.db, {
			id: 'abnationalrun_older_weekly', sourceKind: 'weekly_incremental', sourceFile: 'older-weekly.zip',
			sourceUrl: 'https://download.cms.gov/older-weekly.zip', sourcePublishedAt: '2026-08-24T03:06:00Z',
			startedAt: '2026-09-03T00:00:00Z'
		}), /older than the current nationwide snapshot/i);
		const result = await queryNationwideCoverage(fixture.db, {});
		assert.equal(result.run.id, 'abnationalrun_current');
	} finally { fixture.database.close(); }
});

test('a late fail callback cannot erase a run that already succeeded', async () => {
	const fixture = await createDatabase();
	try {
		await beginNationwideRun(fixture.db, {
			id: 'abnationalrun_timeout', sourceKind: 'monthly_full', sourceFile: 'timeout.zip',
			sourceUrl: 'https://download.cms.gov/timeout.zip', startedAt: '2026-09-02T00:00:00Z'
		});
		await applyNationwideChunk(fixture.db, {
			runId: 'abnationalrun_timeout', providers: [provider('1000000099', 'MO', 'Springfield')],
			removeNpis: [], processedRowCount: 1, rejectedCount: 0
		});
		await finalizeNationwideRun(fixture.db, {
			runId: 'abnationalrun_timeout', finishedAt: '2026-09-02T01:00:00Z', sourceSha256: '9'.repeat(64), expectedProcessedRowCount: 1
		});
		await failNationwideRun(fixture.db, 'abnationalrun_timeout', 'client timed out after finalization');
		const result = await queryNationwideCoverage(fixture.db, { state: 'MO' });
		assert.equal(result.total, 1);
		assert.equal(result.run.status, 'succeeded');
	} finally { fixture.database.close(); }
});

test('a late chunk cannot repopulate memberships after its run fails', async () => {
	const fixture = await createDatabase();
	try {
		await beginNationwideRun(fixture.db, {
			id: 'abnationalrun_race', sourceKind: 'monthly_full', sourceFile: 'race.zip',
			sourceUrl: 'https://download.cms.gov/race.zip', startedAt: '2026-09-02T00:00:00Z'
		});
		let batchCalls = 0;
		const racingDb = {
			prepare: fixture.db.prepare.bind(fixture.db),
			async batch(statements: unknown[]) {
				const result = await fixture.db.batch(statements as never[]);
				batchCalls += 1;
				if (batchCalls === 1) {
					fixture.database.prepare("UPDATE abundance_healthcare_nationwide_runs SET status = 'failed' WHERE id = 'abnationalrun_race'").run();
					fixture.database.prepare("DELETE FROM abundance_healthcare_nationwide_memberships WHERE run_id = 'abnationalrun_race'").run();
				}
				return result;
			}
		} as unknown as D1Database;
		await applyNationwideChunk(racingDb, {
			runId: 'abnationalrun_race', providers: [provider('1000000097', 'MO', 'Springfield')],
			removeNpis: [], processedRowCount: 1, rejectedCount: 0
		});
		const memberships = fixture.database.prepare("SELECT count(*) AS count FROM abundance_healthcare_nationwide_memberships WHERE run_id = 'abnationalrun_race'").get() as { count: number };
		assert.equal(memberships.count, 0);
	} finally { fixture.database.close(); }
});

test('coverage health and outreach are derived from the full cohort, not the first page', async () => {
	const fixture = await createDatabase();
	try {
		const providers = Array.from({ length: 35 }, (_, index) => ({
			...provider(String(2_000_000_000 + index), 'TX', 'Arlington'),
			status: index < 25 ? 'active' as const : 'deactivated' as const,
			last_updated_date: index < 25 ? '2026-09-01' : '2016-01-01'
		}));
		await beginNationwideRun(fixture.db, {
			id: 'abnationalrun_health', sourceKind: 'monthly_full', sourceFile: 'health.zip',
			sourceUrl: 'https://download.cms.gov/health.zip', startedAt: '2026-09-02T00:00:00Z'
		});
		await applyNationwideChunk(fixture.db, {
			runId: 'abnationalrun_health', providers, removeNpis: [], processedRowCount: 35, rejectedCount: 0
		});
		await finalizeNationwideRun(fixture.db, {
			runId: 'abnationalrun_health', finishedAt: '2026-09-02T01:00:00Z', sourceSha256: 'f'.repeat(64), expectedProcessedRowCount: 35
		});
		const result = await queryNationwideCoverage(fixture.db, { state: 'TX', city: 'Arlington', limit: 25, evaluatedAt: '2026-09-02T02:00:00Z' });
		assert.equal(result.providers.length, 25);
		assert.equal(result.report.provider_count, 35);
		assert.equal(result.report.active_count, 25);
		assert.equal(result.report.market_coverage_status, 'degraded');
		assert.match(result.report.market_coverage_reasons.join(' '), /fewer than 80%.*active/i);
		assert.equal(result.report.direct_outreach_status, 'blocked');
		assert.equal(result.report.recruiting_pipeline.recruiter_ready_count, 0);
	} finally { fixture.database.close(); }
});

test('broad NP imports preserve secondary specialties without expanding legacy FNP reports', async () => {
 const fixture = await createDatabase();
 try {
  const start = {sourceKind: 'monthly_full' as const, sourceFile: 'shared.zip', sourceUrl: 'https://download.cms.gov/shared.zip', startedAt: new Date().toISOString()};
  await beginNationwideRun(fixture.db, {...start, id: 'abnationalrun_family'});
  const family = provider('1000000001', 'NY', 'Albany');
  await applyNationwideChunk(fixture.db, {runId:'abnationalrun_family',providers:[family],removeNpis:[],processedRowCount:3,rejectedCount:0});
  await finalizeNationwideRun(fixture.db,{runId:'abnationalrun_family',finishedAt:'2026-09-11T01:00:00Z',sourceSha256:'a'.repeat(64),expectedProcessedRowCount:3});
  await assert.rejects(beginNationwideRun(fixture.db, {...start,id:'abnationalrun_invalid_base',sourceKind:'weekly_incremental',taxonomyScope:'all_np_taxonomies'}), /base snapshot/i);
  await beginNationwideRun(fixture.db, {...start,id:'abnationalrun_broad',taxonomyScope:'all_np_taxonomies'});
  const secondary = {...provider('1000000002','NY','Albany'), primary_taxonomy_code:'163W00000X', taxonomies_json:JSON.stringify([{code:'163W00000X',primary:true},{code:'363LA2200X',primary:false,license_state:'NY'}])};
  await applyNationwideChunk(fixture.db,{runId:'abnationalrun_broad',providers:[family,secondary],removeNpis:[],processedRowCount:3,rejectedCount:0});
  const broad = await finalizeNationwideRun(fixture.db,{runId:'abnationalrun_broad',finishedAt:'2026-09-11T02:00:00Z',sourceSha256:'a'.repeat(64),expectedProcessedRowCount:3});
  assert.equal(broad.taxonomy_scope,'all_np_taxonomies');
  assert.equal(broad.provider_count,2);
  const legacy = await queryNationwideCoverage(fixture.db,{state:'NY'});
  assert.equal(legacy.total,1);
  assert.equal(legacy.providers[0].npi,family.npi);
  const receipts = await listAppliedNationwideSources(fixture.db);
  assert.equal(receipts.length,2);
  assert.deepEqual(new Set(receipts.map(r=>r.taxonomy_scope)),new Set(['primary_family_np','all_np_taxonomies']));
 } finally {fixture.database.close();}
});

test('nationwide migration records provenance and immutable membership snapshots', async () => {
	const migration = await readFile(new URL('../migrations/0046_abundance_healthcare_nationwide_coverage.sql', import.meta.url), 'utf8');
	assert.match(migration, /source_kind TEXT NOT NULL/);
	assert.match(migration, /monthly_full.*weekly_incremental/);
	assert.match(migration, /provider_snapshot_json TEXT NOT NULL/);
	assert.match(migration, /WHERE status = 'succeeded'/);
	assert.doesNotMatch(migration, /personal_email|outreach_consent/i);
});

function provider(npi: string, state: string, city: string): HealthcareProvider {
	return {
		id: `abprovider_${npi}`, npi, enumeration_type: 'NPI-1', name: `Provider ${npi}`,
		status: 'active', last_updated_date: '2026-09-01', primary_taxonomy_code: '363LF0000X',
		primary_taxonomy_description: 'Nurse Practitioner, Family', taxonomies_json: '[]',
		practice_city: city, practice_state: state, practice_country: 'US', endpoint_count: 0,
		source_system: 'nppes_npi_registry_v2_1', source_payload_hash: 'd'.repeat(64),
		source_fetched_at: '2026-09-02T00:00:00Z'
	};
}

async function createDatabase(): Promise<{ database: DatabaseSync; db: D1Database }> {
	const database = new DatabaseSync(':memory:');
	for (const name of ['0044_abundance_healthcare_provider_coverage.sql', '0045_abundance_healthcare_recruiting_evidence.sql', '0046_abundance_healthcare_nationwide_coverage.sql', '0053_abundance_np_taxonomy_scope.sql']) {
		database.exec(await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
	}
	class BoundStatement {
		constructor(readonly sql: string, readonly args: unknown[] = []) {}
		bind(...args: unknown[]) { return new BoundStatement(this.sql, args); }
		async first<T>() { return (database.prepare(this.sql).get(...this.args as SQLInputValue[]) ?? null) as T | null; }
		async all<T>() { return { results: database.prepare(this.sql).all(...this.args as SQLInputValue[]) as T[] }; }
		async run() { database.prepare(this.sql).run(...this.args as SQLInputValue[]); return { success: true }; }
	}
	const db = {
		prepare(sql: string) { return new BoundStatement(sql); },
		async batch(statements: BoundStatement[]) {
			database.exec('BEGIN');
			try {
				for (const statement of statements) database.prepare(statement.sql).run(...statement.args as SQLInputValue[]);
				database.exec('COMMIT');
				return statements.map(() => ({ success: true }));
			} catch (error) {
				database.exec('ROLLBACK');
				throw error;
			}
		}
	} as unknown as D1Database;
	return { database, db };
}
