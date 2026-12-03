import {
	assessHealthcareProviderCoverage,
	assessHealthcareRecruitingReadiness,
	type HealthcareProvider,
	type HealthcareRecruitingReadiness,
	type NursingPersonaCoverageQuery
} from '$lib/abundance/healthcare-providers';
import { readHealthcareRecruitingEvidence, upsertHealthcareProviders } from './abundance-healthcare-providers';

export const FAMILY_NP_TAXONOMY_CODE = '363LF0000X';
export const NATIONAL_FAMILY_NP_PERSONA: NursingPersonaCoverageQuery = {
	id: 'npg-family-np-nationwide',
	label: 'Family nurse practitioners nationwide',
	taxonomy_description: 'Nurse Practitioner, Family'
};

export type NationwideTaxonomyScope = 'primary_family_np' | 'all_np_taxonomies';

export type NationwideRunKind = 'monthly_full' | 'weekly_incremental';

const SNAPSHOT_PAGE_SIZE = 500;

export interface NationwideRun {
	id: string;
	source_kind: NationwideRunKind;
	taxonomy_scope: NationwideTaxonomyScope;
	source_file: string;
	source_url: string;
	source_published_at?: string;
	base_run_id?: string;
	status: 'running' | 'succeeded' | 'failed';
	started_at: string;
	finished_at?: string;
	processed_row_count: number;
	included_count: number;
	removed_count: number;
	rejected_count: number;
	provider_count?: number | null;
}

export async function beginNationwideRun(db: D1Database, input: {
	id: string;
	sourceKind: NationwideRunKind;
	taxonomyScope?: NationwideTaxonomyScope;
	sourceFile: string;
	sourceUrl: string;
	sourcePublishedAt?: string;
	startedAt: string;
}): Promise<NationwideRun> {
	if (!/^abnationalrun_[a-zA-Z0-9_-]+$/.test(input.id)) throw new TypeError('Invalid nationwide run id.');
	if (!input.sourceFile.trim()) throw new TypeError('source_file is required.');
	const scope = input.taxonomyScope ?? 'primary_family_np';
	if (!['primary_family_np', 'all_np_taxonomies'].includes(scope)) throw new TypeError('Invalid taxonomy_scope.');
	const latest = await latestSuccessfulNationwideRun(db, scope);
	if (input.sourceKind === 'weekly_incremental' && !latest) {
		throw new Error('A weekly incremental requires a successful nationwide base snapshot.');
	}
	assertSourceIsCurrent(input.sourcePublishedAt, latest);
	const insert = db.prepare(`
		INSERT INTO abundance_healthcare_nationwide_runs (
			id, source_kind, source_file, source_url, source_published_at,
			base_run_id, status, started_at, taxonomy_scope
		) VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?)
	`).bind(
		input.id,
		input.sourceKind,
		input.sourceFile,
		input.sourceUrl,
		input.sourcePublishedAt ?? null,
		input.sourceKind === 'weekly_incremental' ? latest?.id ?? null : null,
		input.startedAt,
		scope
	);
	await insert.run();
	return (await readNationwideRun(db, input.id))!;
}

/** Copy at most one page. The target's last NPI is a durable, retry-safe cursor.
 * Running weekly runs use null provider_count until the base has been copied.
 */
export async function seedNationwideBasePage(db: D1Database, runId: string): Promise<boolean> {
	const run = await requireRunningRun(db, runId);
	if (run.source_kind !== 'weekly_incremental' || !run.base_run_id) throw new Error('No weekly base snapshot to copy.');
	if (run.provider_count != null) return true;
	const base = await readNationwideRun(db, run.base_run_id);
	if (base?.status !== 'succeeded' || !base.provider_count) throw new Error('Weekly base snapshot has no published providers.');
	await db.prepare(`
		INSERT INTO abundance_healthcare_nationwide_memberships (
			run_id, provider_npi, provider_snapshot_json, practice_state,
			practice_city, last_updated_date, provider_status, primary_taxonomy_code,
			practice_has_location, practice_has_phone, license_has_fields, endpoint_count, name_search
		)
		SELECT ?, source.provider_npi, source.provider_snapshot_json, source.practice_state,
			source.practice_city, source.last_updated_date, source.provider_status, source.primary_taxonomy_code,
			source.practice_has_location, source.practice_has_phone, source.license_has_fields,
			source.endpoint_count, source.name_search
		FROM abundance_healthcare_nationwide_memberships AS source
		WHERE source.run_id = (
			SELECT base_run_id FROM abundance_healthcare_nationwide_runs
			WHERE id = ? AND status = 'running' AND provider_count IS NULL
		)
		  AND source.provider_npi > coalesce((
			SELECT max(provider_npi) FROM abundance_healthcare_nationwide_memberships WHERE run_id = ?
		  ), '')
		ORDER BY source.provider_npi
		LIMIT ?
	`).bind(runId, runId, runId, SNAPSHOT_PAGE_SIZE).run();
	await db.prepare(`
		UPDATE abundance_healthcare_nationwide_runs AS target SET provider_count = 0
		WHERE target.id = ? AND target.status = 'running' AND target.provider_count IS NULL
		  AND NOT EXISTS (
			SELECT 1 FROM abundance_healthcare_nationwide_memberships AS source
			WHERE source.run_id = target.base_run_id AND source.provider_npi > coalesce((
				SELECT max(provider_npi) FROM abundance_healthcare_nationwide_memberships WHERE run_id = target.id
			), '')
		  )
		  AND EXISTS (SELECT 1 FROM abundance_healthcare_nationwide_memberships WHERE run_id = target.id)
	`).bind(runId).run();
	return (await requireRunningRun(db, runId)).provider_count != null;
}

function requireSeededBase(run: NationwideRun): void {
	if (run.source_kind === 'weekly_incremental' && run.provider_count == null) {
		throw new Error('Copy the weekly base snapshot before applying changes or finalizing.');
	}
}

export async function applyNationwideChunk(db: D1Database, input: {
	runId: string;
	providers: HealthcareProvider[];
	removeNpis: string[];
	processedRowCount: number;
	rejectedCount: number;
}): Promise<void> {
	const run = await requireRunningRun(db, input.runId);
	requireSeededBase(run);
	if (!Number.isInteger(input.processedRowCount) || input.processedRowCount < 0) {
		throw new TypeError('processed_row_count must be a non-negative integer.');
	}
	if (input.providers.length > 50 || input.removeNpis.length > 100) {
		throw new TypeError('A nationwide chunk accepts at most 50 providers and 100 removals.');
	}
	for (const provider of input.providers) {
		if (provider.enumeration_type !== 'NPI-1' || (run.taxonomy_scope === 'primary_family_np' ? provider.primary_taxonomy_code !== FAMILY_NP_TAXONOMY_CODE : !hasNpTaxonomy(provider))) {
			throw new TypeError(`Provider ${provider.npi} does not match the import taxonomy scope.`);
		}
	}
	const providerNpis = new Set(input.providers.map((provider) => provider.npi));
	if (input.removeNpis.some((npi) => providerNpis.has(npi))) {
		throw new TypeError('A nationwide chunk cannot add and remove the same NPI.');
	}
	await upsertHealthcareProviders(db, input.providers);
	const statements = input.providers.map((provider) => db.prepare(`
		INSERT INTO abundance_healthcare_nationwide_memberships (
			run_id, provider_npi, provider_snapshot_json, practice_state,
			practice_city, last_updated_date, provider_status, primary_taxonomy_code,
			practice_has_location, practice_has_phone, license_has_fields, endpoint_count, name_search
		) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
		WHERE EXISTS (
			SELECT 1 FROM abundance_healthcare_nationwide_runs
			WHERE id = ? AND status = 'running'
		)
		ON CONFLICT(run_id, provider_npi) DO UPDATE SET
			provider_snapshot_json = excluded.provider_snapshot_json,
			practice_state = excluded.practice_state,
			practice_city = excluded.practice_city,
			last_updated_date = excluded.last_updated_date,
			provider_status = excluded.provider_status,
			primary_taxonomy_code = excluded.primary_taxonomy_code,
			practice_has_location = excluded.practice_has_location,
			practice_has_phone = excluded.practice_has_phone,
			license_has_fields = excluded.license_has_fields,
			endpoint_count = excluded.endpoint_count,
			name_search = excluded.name_search
	`).bind(
		input.runId,
		provider.npi,
		JSON.stringify(provider),
		provider.practice_state?.toUpperCase() ?? null,
		provider.practice_city?.toLowerCase() ?? null,
		provider.last_updated_date ?? null,
		provider.status,
		provider.primary_taxonomy_code ?? null,
		provider.practice_city && provider.practice_state ? 1 : 0,
		provider.practice_phone ? 1 : 0,
		provider.license_state && provider.license_number ? 1 : 0,
		provider.endpoint_count,
		provider.name.toLowerCase(),
		input.runId
	));
	const uniqueRemoveNpis = [...new Set(input.removeNpis)];
	let removedCount = 0;
	for (let index = 0; index < uniqueRemoveNpis.length; index += 90) {
		const chunk = uniqueRemoveNpis.slice(index, index + 90);
		if (chunk.length > 0) {
			const existing = await db.prepare(`
				SELECT count(*) AS count
				FROM abundance_healthcare_nationwide_memberships
				WHERE run_id = ? AND provider_npi IN (${chunk.map(() => '?').join(', ')})
			`).bind(input.runId, ...chunk).first<{ count: number }>();
			removedCount += existing?.count ?? 0;
			statements.push(db.prepare(`
				DELETE FROM abundance_healthcare_nationwide_memberships
				WHERE run_id = ? AND provider_npi IN (${chunk.map(() => '?').join(', ')})
			`).bind(input.runId, ...chunk));
		}
	}
	statements.push(db.prepare(`
		UPDATE abundance_healthcare_nationwide_runs
		SET processed_row_count = processed_row_count + ?,
			included_count = included_count + ?,
			removed_count = removed_count + ?,
			rejected_count = rejected_count + ?
		WHERE id = ? AND status = 'running'
	`).bind(
		input.processedRowCount,
		input.providers.length,
		removedCount,
		input.rejectedCount,
		input.runId
	));
	for (let index = 0; index < statements.length; index += 75) {
		await db.batch(statements.slice(index, index + 75));
	}
}

export async function finalizeNationwideRun(db: D1Database, input: {
	runId: string;
	finishedAt: string;
	sourceSha256: string;
	expectedProcessedRowCount: number;
}): Promise<NationwideRun> {
	const run = await requireRunningRun(db, input.runId);
	requireSeededBase(run);
	assertSourceIsCurrent(run.source_published_at, await latestSuccessfulNationwideRun(db, run.taxonomy_scope));
	if (run.rejected_count > 0) throw new Error('Nationwide run contains rejected source rows; repair normalization before finalizing.');
	if (!/^[a-f0-9]{64}$/.test(input.sourceSha256)) throw new TypeError('source_sha256 must be a lowercase SHA-256 digest.');
	if (run.processed_row_count !== input.expectedProcessedRowCount) {
		throw new Error(`Nationwide run is incomplete: processed ${run.processed_row_count} of ${input.expectedProcessedRowCount} rows.`);
	}
	const count = await db.prepare(`
		SELECT count(*) AS provider_count
		FROM abundance_healthcare_nationwide_memberships
		WHERE run_id = ?
	`).bind(input.runId).first<{ provider_count: number }>();
	if (!count?.provider_count) throw new Error('Nationwide run cannot succeed with zero Nurse Practitioners.');
	await db.batch([
		db.prepare(`
			INSERT INTO abundance_healthcare_scoped_source_receipts (
				source_file, taxonomy_scope, source_kind, source_url, source_published_at, source_sha256, run_id,
				applied_at, processed_row_count, provider_count
			)
			SELECT source_file, taxonomy_scope, source_kind, source_url, coalesce(source_published_at, started_at), ?, id, ?, processed_row_count, ?
			FROM abundance_healthcare_nationwide_runs
			WHERE id = ? AND status = 'running'
		`).bind(input.sourceSha256, input.finishedAt, count.provider_count, input.runId),
		db.prepare(`
			UPDATE abundance_healthcare_nationwide_runs
			SET status = 'succeeded', finished_at = ?, source_sha256 = ?, provider_count = ?
			WHERE id = ? AND status = 'running'
		`).bind(input.finishedAt, input.sourceSha256, count.provider_count, input.runId)
	]);
	const finalized = await readNationwideRun(db, input.runId);
	if (finalized?.status !== 'succeeded') throw new Error(`Nationwide run ${input.runId} did not finalize.`);
	return finalized;
}

function assertSourceIsCurrent(
	sourcePublishedAt: string | undefined,
	latest: NationwideRun | null
): void {
	if (!sourcePublishedAt || !latest?.source_published_at) return;
	const incomingPublishedAt = Date.parse(sourcePublishedAt);
	const currentPublishedAt = Date.parse(latest.source_published_at);
	if (Number.isFinite(incomingPublishedAt) && Number.isFinite(currentPublishedAt) && incomingPublishedAt < currentPublishedAt) {
		throw new Error(`Source published at ${sourcePublishedAt} is older than the current nationwide snapshot published at ${latest.source_published_at}.`);
	}
}

export async function failNationwideRun(db: D1Database, runId: string, error: string): Promise<void> {
	// Mark failed atomically before deferred cleanup. A late failure cannot erase a published run.
	await db.prepare(`
		UPDATE abundance_healthcare_nationwide_runs
		SET status = 'failed', finished_at = datetime('now'), error = ?
		WHERE id = ? AND status = 'running'
	`).bind(error.slice(0, 500), runId).run();
}

/** One bounded unit of housekeeping, independent of publication. */
export async function maintainNationwideSnapshots(db: D1Database): Promise<{
	reaped_run_ids: string[]; pruned_run_ids: string[]; has_more: boolean;
}> {
	const stale = await db.prepare(`
		SELECT id FROM abundance_healthcare_nationwide_runs
		WHERE status = 'running' AND datetime(started_at) < datetime('now', '-8 hours')
		ORDER BY started_at LIMIT 20
	`).all<{ id: string }>();
	const reaped = (stale.results ?? []).map(row => row.id);
	for (const id of reaped) await failNationwideRun(db, id, 'Stale running import reaped before the next nationwide sync.');

	const candidate = await db.prepare(`
		WITH ranked AS (
			SELECT id, row_number() OVER (
				PARTITION BY taxonomy_scope ORDER BY coalesce(source_published_at, finished_at) DESC, finished_at DESC, id DESC
			) AS rank
			FROM abundance_healthcare_nationwide_runs WHERE status = 'succeeded'
		)
		SELECT r.id, r.status FROM abundance_healthcare_nationwide_runs AS r
		WHERE (
			(r.status = 'failed' AND EXISTS (
				SELECT 1 FROM abundance_healthcare_nationwide_memberships WHERE run_id = r.id
			)) OR r.id IN (SELECT id FROM ranked WHERE rank > 2)
		)
		AND NOT EXISTS (
			SELECT 1 FROM abundance_healthcare_nationwide_runs WHERE base_run_id = r.id AND status = 'running'
		)
		ORDER BY r.status, r.finished_at, r.id LIMIT 1
	`).first<{ id: string; status: 'failed' | 'succeeded' }>();
	if (!candidate) return { reaped_run_ids: reaped, pruned_run_ids: [], has_more: reaped.length === 20 };

	await db.prepare(`
		DELETE FROM abundance_healthcare_nationwide_memberships
		WHERE run_id = ? AND provider_npi IN (
			SELECT provider_npi FROM abundance_healthcare_nationwide_memberships
			WHERE run_id = ? ORDER BY provider_npi LIMIT ?
		)
		AND NOT EXISTS (
			SELECT 1 FROM abundance_healthcare_nationwide_runs WHERE base_run_id = ? AND status = 'running'
		)
	`).bind(candidate.id, candidate.id, SNAPSHOT_PAGE_SIZE, candidate.id).run();
	const pruned: string[] = [];
	if (candidate.status === 'succeeded') {
		const remaining = await db.prepare(`
			SELECT 1 FROM abundance_healthcare_nationwide_memberships WHERE run_id = ? LIMIT 1
		`).bind(candidate.id).first();
		if (!remaining) {
			await db.batch([
				db.prepare(`
					UPDATE abundance_healthcare_nationwide_runs SET base_run_id = NULL
					WHERE base_run_id = ? AND status != 'running'
				`).bind(candidate.id),
				db.prepare(`
					DELETE FROM abundance_healthcare_nationwide_runs
					WHERE id = ? AND NOT EXISTS (
						SELECT 1 FROM abundance_healthcare_nationwide_runs WHERE base_run_id = ?
					)
				`).bind(candidate.id, candidate.id)
			]);
			if (!await readNationwideRun(db, candidate.id)) pruned.push(candidate.id);
		}
	}
	return { reaped_run_ids: reaped, pruned_run_ids: pruned, has_more: true };
}
export async function queryNationwideCoverage(db: D1Database, input: {
	state?: string;
	city?: string;
	name?: string;
	npi?: string;
	updatedSince?: string;
	limit?: number;
	offset?: number;
	evaluatedAt?: string;
}): Promise<{
	run: NationwideRun;
	report: ReturnType<typeof assessHealthcareProviderCoverage>;
	providers: HealthcareProvider[];
	readiness: HealthcareRecruitingReadiness[];
	total: number;
	limit: number;
	offset: number;
}> {
	const run = await latestSuccessfulNationwideRun(db);
	if (!run) throw new Error('No successful nationwide healthcare snapshot is available.');
	const limit = Math.min(Math.max(input.limit ?? 25, 1), 25);
	const offset = Math.min(Math.max(input.offset ?? 0, 0), 1_000_000);
	const filters = ['m.run_id = ?', 'm.primary_taxonomy_code = ?'];
	const args: unknown[] = [run.id, FAMILY_NP_TAXONOMY_CODE];
	if (input.state) { filters.push('m.practice_state = upper(?)'); args.push(input.state); }
	if (input.city) { filters.push('m.practice_city = lower(?)'); args.push(input.city); }
	if (input.name) { filters.push('m.name_search LIKE ?'); args.push(`%${input.name.toLowerCase()}%`); }
	if (input.npi) { filters.push('m.provider_npi = ?'); args.push(input.npi); }
	if (input.updatedSince) { filters.push('m.last_updated_date >= ?'); args.push(input.updatedSince); }
	const where = filters.join(' AND ');
	const evaluatedAt = input.evaluatedAt ?? new Date().toISOString();
	const [aggregate, rows, readyAggregate] = await Promise.all([
		db.prepare(`
			SELECT count(*) AS total,
				sum(CASE WHEN provider_status = 'active' THEN 1 ELSE 0 END) AS active_count,
				sum(CASE WHEN provider_status = 'deactivated' THEN 1 ELSE 0 END) AS deactivated_count,
				sum(CASE WHEN provider_status = 'unknown' THEN 1 ELSE 0 END) AS unknown_status_count,
				sum(CASE WHEN last_updated_date >= date(?, '-1 year') THEN 1 ELSE 0 END) AS updated_1y,
				sum(CASE WHEN last_updated_date >= date(?, '-3 years') THEN 1 ELSE 0 END) AS updated_3y,
				sum(CASE WHEN last_updated_date < date(?, '-3 years') THEN 1 ELSE 0 END) AS older_3y,
				sum(CASE WHEN last_updated_date IS NULL THEN 1 ELSE 0 END) AS unknown_recency,
				sum(CASE WHEN primary_taxonomy_code IS NOT NULL THEN 1 ELSE 0 END) AS taxonomy_count,
				sum(practice_has_location) AS location_count,
				sum(practice_has_phone) AS phone_count,
				sum(license_has_fields) AS license_count,
				sum(CASE WHEN endpoint_count > 0 THEN 1 ELSE 0 END) AS endpoint_count
			FROM abundance_healthcare_nationwide_memberships m WHERE ${where}
		`).bind(evaluatedAt.slice(0, 10), evaluatedAt.slice(0, 10), evaluatedAt.slice(0, 10), ...args).first<{
			total: number; active_count: number; deactivated_count: number; unknown_status_count: number;
			updated_1y: number; updated_3y: number; older_3y: number; unknown_recency: number;
			taxonomy_count: number; location_count: number; phone_count: number; license_count: number; endpoint_count: number;
		}>(),
		db.prepare(`
			SELECT provider_snapshot_json
			FROM abundance_healthcare_nationwide_memberships m
			WHERE ${where}
			ORDER BY coalesce(m.last_updated_date, '') DESC, m.provider_npi ASC
			LIMIT ? OFFSET ?
		`).bind(...args, limit, offset).all<{ provider_snapshot_json: string }>(),
		db.prepare(`
			WITH latest_evidence AS (
				SELECT e.provider_npi, e.evidence_kind, e.source_system, e.outcome,
					e.verified_at, e.valid_through,
					ROW_NUMBER() OVER (
						PARTITION BY e.provider_npi, e.evidence_kind
						ORDER BY unixepoch(e.verified_at) DESC, e.created_at DESC, e.id DESC
					) AS evidence_rank
				FROM abundance_healthcare_provider_recruiting_evidence e
				WHERE EXISTS (
					SELECT 1 FROM abundance_healthcare_nationwide_memberships m
					WHERE m.provider_npi = e.provider_npi AND ${where}
				)
					AND (
						(e.evidence_kind IN ('license_or_privilege', 'discipline') AND e.source_system = 'missouri_board_or_nursys')
						OR (e.evidence_kind = 'exclusion' AND e.source_system = 'oig_leie')
						OR (e.evidence_kind = 'practice_or_employment' AND e.source_system IN ('cms_doctors_and_clinicians', 'npg_first_party'))
						OR (e.evidence_kind IN ('contact_route', 'outreach_authority', 'recruiter_approval') AND e.source_system = 'npg_first_party')
					)
			), ready AS (
				SELECT provider_npi
				FROM latest_evidence
				WHERE evidence_rank = 1
				GROUP BY provider_npi
				HAVING count(DISTINCT evidence_kind) = 7
					AND sum(CASE WHEN outcome = 'passed' AND verified_at <= ? AND valid_through >= ? THEN 1 ELSE 0 END) = 7
			)
			SELECT count(*) AS recruiter_ready_count FROM ready
		`).bind(...args, evaluatedAt, evaluatedAt).first<{ recruiter_ready_count: number }>()
	]);
	const providers = (rows.results ?? []).map((row) => JSON.parse(row.provider_snapshot_json) as HealthcareProvider);
	const evidence = await readHealthcareRecruitingEvidence(db, providers.map((provider) => provider.npi));
	const readiness = providers.map((provider) => assessHealthcareRecruitingReadiness(provider.npi, evidence, { evaluatedAt }));
	const persona: NursingPersonaCoverageQuery = {
		...NATIONAL_FAMILY_NP_PERSONA,
		...(input.state ? { state: input.state.toUpperCase() } : {}),
		...(input.city ? { city: input.city } : {})
	};
	const total = aggregate?.total ?? 0;
	const report = assessHealthcareProviderCoverage(providers, {
		persona,
		evaluatedAt,
		source: {
			latest_fetched_at: run.source_published_at ?? run.finished_at,
			coverage_limit_reached: false,
			normalized_count: run.included_count,
			rejected_count: run.rejected_count
		},
		recruiting_evidence: evidence
	});
	report.provider_count = total;
	report.active_count = aggregate?.active_count ?? 0;
	report.deactivated_count = aggregate?.deactivated_count ?? 0;
	report.unknown_status_count = aggregate?.unknown_status_count ?? 0;
	report.administrative_recency = {
		updated_within_1_year_count: aggregate?.updated_1y ?? 0,
		updated_within_3_years_count: aggregate?.updated_3y ?? 0,
		older_than_3_years_count: aggregate?.older_3y ?? 0,
		unknown_count: aggregate?.unknown_recency ?? 0
	};
	report.completeness = {
		primary_taxonomy_count: aggregate?.taxonomy_count ?? 0,
		practice_location_count: aggregate?.location_count ?? 0,
		practice_phone_count: aggregate?.phone_count ?? 0,
		license_field_count: aggregate?.license_count ?? 0,
		endpoint_count: aggregate?.endpoint_count ?? 0
	};
	const recruiterReadyCount = readyAggregate?.recruiter_ready_count ?? 0;
	report.recruiting_pipeline.recruiter_ready_count = recruiterReadyCount;
	report.recruiting_pipeline.coverage_candidate_count = Math.max(0, total - recruiterReadyCount);
	applyAggregateCoverageJudgment(report, run, aggregate, recruiterReadyCount, evaluatedAt);
	return { run, report, providers, readiness, total, limit, offset };
}

function applyAggregateCoverageJudgment(
	report: ReturnType<typeof assessHealthcareProviderCoverage>,
	run: NationwideRun,
	aggregate: {
		total: number; active_count: number; older_3y: number; unknown_recency: number;
		taxonomy_count: number; location_count: number;
	} | null | undefined,
	recruiterReadyCount: number,
	evaluatedAt: string
): void {
	const total = aggregate?.total ?? 0;
	const reasons: string[] = [];
	let status: 'ready' | 'degraded' | 'blocked' = 'ready';
	if (total === 0) {
		status = 'blocked';
		reasons.push('No provider records were available for this persona and geography.');
	} else if ((aggregate?.active_count ?? 0) === 0) {
		status = 'blocked';
		reasons.push('No active provider records were available for this persona and geography.');
	} else {
		if ((aggregate?.active_count ?? 0) / total < 0.8) reasons.push('Fewer than 80% of records are active in NPPES.');
		if ((aggregate?.taxonomy_count ?? 0) / total < 0.9) reasons.push('Fewer than 90% of records have a primary taxonomy.');
		if ((aggregate?.location_count ?? 0) / total < 0.8) reasons.push('Fewer than 80% of records have a usable practice location.');
		if ((aggregate?.older_3y ?? 0) / total > 0.5) reasons.push('More than half of the cohort has not received an NPPES administrative update in over three years.');
		if ((aggregate?.unknown_recency ?? 0) > 0) reasons.push('Administrative update recency is unknown for one or more records.');
		const assessed = run.included_count + run.rejected_count;
		if (assessed > 0 && run.rejected_count / assessed > 0.05) reasons.push('More than 5% of canonical source records failed provider normalization.');
		const freshnessTimestamp = run.source_published_at ?? run.finished_at;
		if (freshnessTimestamp && (Date.parse(evaluatedAt) - Date.parse(freshnessTimestamp)) / 86_400_000 > 7) reasons.push('The latest official source publication is more than seven days old.');
		if (reasons.length > 0) status = 'degraded';
	}
	if (reasons.length === 0) reasons.push('The source snapshot is current and the cohort has sufficient taxonomy and location coverage for market analysis.');
	report.market_coverage_status = status;
	report.market_coverage_reasons = reasons;
	report.direct_outreach_status = total > 0 && recruiterReadyCount === total ? 'ready' : 'blocked';
	report.direct_outreach_reasons = report.direct_outreach_status === 'ready'
		? ['Every provider in this cohort has current evidence for every recruiting promotion gate.']
		: [
			'NPPES does not provide recruiting consent, personal contact details, or current employment availability.',
			'One or more providers remain coverage candidates because current recruiting evidence is incomplete.'
		];
}

export async function latestSuccessfulNationwideRun(db: D1Database, scope?: NationwideTaxonomyScope): Promise<NationwideRun | null> {
	return db.prepare(`
		SELECT id, taxonomy_scope, source_kind, source_file, source_url, source_published_at,
			base_run_id, status, started_at, finished_at, processed_row_count,
			included_count, removed_count, rejected_count, provider_count
		FROM abundance_healthcare_nationwide_runs
		WHERE status = 'succeeded' ${scope ? 'AND taxonomy_scope=?' : ''}
		ORDER BY coalesce(source_published_at, finished_at) DESC, finished_at DESC, id DESC
		LIMIT 1
	`).bind(...(scope ? [scope] : [])).first<NationwideRun>();
}

export async function listSuccessfulNationwideRuns(db: D1Database, limit = 24): Promise<NationwideRun[]> {
	const result = await db.prepare(`
		SELECT id, taxonomy_scope, source_kind, source_file, source_url, source_published_at,
			base_run_id, status, started_at, finished_at, processed_row_count,
			included_count, removed_count, rejected_count, provider_count
		FROM abundance_healthcare_nationwide_runs
		WHERE status = 'succeeded'
		ORDER BY finished_at DESC
		LIMIT ?
	`).bind(Math.min(Math.max(limit, 1), 60)).all<NationwideRun>();
	return result.results ?? [];
}

export async function listAppliedNationwideSources(db: D1Database, limit = 120): Promise<Array<{
	source_file: string;
	source_kind: NationwideRunKind;
	taxonomy_scope: NationwideTaxonomyScope;
	source_url: string;
	source_published_at: string;
	source_sha256: string;
	run_id: string;
	applied_at: string;
	processed_row_count: number;
	provider_count: number;
}>> {
	const result = await db.prepare(`
		SELECT source_file, taxonomy_scope, source_kind, source_url, source_published_at, source_sha256, run_id,
			applied_at, processed_row_count, provider_count
		FROM abundance_healthcare_scoped_source_receipts
		ORDER BY applied_at DESC
		LIMIT ?
	`).bind(Math.min(Math.max(limit, 1), 500)).all<{
		source_file: string; source_kind: NationwideRunKind;
	taxonomy_scope: NationwideTaxonomyScope; source_url: string;
		source_published_at: string;
		source_sha256: string; run_id: string; applied_at: string;
		processed_row_count: number; provider_count: number;
	}>();
	return result.results ?? [];
}

async function readNationwideRun(db: D1Database, id: string): Promise<NationwideRun | null> {
	return db.prepare(`
		SELECT id, taxonomy_scope, source_kind, source_file, source_url, source_published_at,
			base_run_id, status, started_at, finished_at, processed_row_count,
			included_count, removed_count, rejected_count, provider_count
		FROM abundance_healthcare_nationwide_runs WHERE id = ?
	`).bind(id).first<NationwideRun>();
}

async function requireRunningRun(db: D1Database, id: string): Promise<NationwideRun> {
	const run = await readNationwideRun(db, id);
	if (!run || run.status !== 'running') throw new Error(`Nationwide run ${id} is not running.`);
	return run;
}

function hasNpTaxonomy(provider: HealthcareProvider): boolean {
 if (/^363L[A-Z0-9]{5}X$/.test(provider.primary_taxonomy_code ?? '')) return true;
 try {
  const entries: unknown = JSON.parse(provider.taxonomies_json);
  return Array.isArray(entries) && entries.some(entry => entry && typeof entry.code === 'string' && /^363L[A-Z0-9]{5}X$/.test(entry.code));
 } catch { return false; }
}
