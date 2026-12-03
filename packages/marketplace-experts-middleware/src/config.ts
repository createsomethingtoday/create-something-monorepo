/**
 * Fail-closed configuration.
 *
 * The repo is public, so each Airtable id, field name and blocklist entry comes
 * from a Worker secret. A missing or partial secret throws before any Airtable call.
 */

export interface Env {
	AIRTABLE_TOKEN?: string;
	EXPERTS_SCHEMA?: string;
	EXPERTS_INTAKE?: string;
	JOTFORM_WEBHOOK_KEY?: string;
	ALERT_WEBHOOK_URL?: string;
	ALLOWED_ORIGINS?: string;
	INTAKE_MODE?: string;
	RATE_LIMITER?: RateLimit;
}

export interface TableRead {
	tableId: string;
	/** Field ids the route can return. All other fields are removed. */
	fields: string[];
}

export interface UidRead extends TableRead {
	/** Name of the Airtable field that holds the submission uid. */
	uidField: string;
	viewId?: string;
}

export interface Schema {
	baseId: string;
	expert: TableRead;
	project: UidRead;
	matches: UidRead;
}

export interface SpamRule {
	/** Jotform answer key. */
	key: string;
	/** The submission is spam if the answer contains one of these (case is ignored). */
	contains: string[];
}

export interface Intake {
	/** Jotform form id. When set, a webhook from a different form is refused. */
	formId?: string;
	/** Airtable field name that gets the Jotform submission id. The duplicate check reads it. */
	submissionIdField: string;
	/** Airtable field name to Jotform answer key. */
	fieldMap: Record<string, string>;
	/** Answer keys where '' becomes null (Airtable refuses '' for a select field). */
	emptyToNull: string[];
	spam: SpamRule[];
	typecast?: boolean;
}

export class ConfigError extends Error {}

function parse(name: string, raw: string | undefined): Record<string, unknown> {
	if (!raw) throw new ConfigError(`${name} is not configured`);
	try {
		const value: unknown = JSON.parse(raw);
		if (value && typeof value === 'object' && !Array.isArray(value)) {
			return value as Record<string, unknown>;
		}
	} catch {
		// Reported below.
	}
	throw new ConfigError(`${name} is not a JSON object`);
}

const isId = (prefix: string, value: unknown): value is string =>
	typeof value === 'string' && new RegExp(`^${prefix}[A-Za-z0-9]{14}$`).test(value);

/** A field name goes into a formula as {name}, so it cannot hold a brace. */
const isFieldName = (value: unknown): value is string =>
	typeof value === 'string' && value.length > 0 && !/[{}]/.test(value);

const isStrings = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every((item) => typeof item === 'string' && item.length > 0);

export function loadSchema(env: Env): Schema {
	const raw = parse('EXPERTS_SCHEMA', env.EXPERTS_SCHEMA) as Partial<Schema>;
	const problems: string[] = [];

	if (!isId('app', raw.baseId)) problems.push('baseId');
	const table = (label: string, value: Partial<UidRead> | undefined, hasUid: boolean) => {
		if (!isId('tbl', value?.tableId)) problems.push(`${label}.tableId`);
		const fields = value?.fields;
		if (!Array.isArray(fields) || !fields.length || !fields.every((id) => isId('fld', id))) {
			problems.push(`${label}.fields`);
		}
		if (hasUid && !isFieldName(value?.uidField)) problems.push(`${label}.uidField`);
		if (value?.viewId !== undefined && !isId('viw', value.viewId)) problems.push(`${label}.viewId`);
	};
	table('expert', raw.expert, false);
	table('project', raw.project, true);
	table('matches', raw.matches, true);

	if (problems.length) {
		throw new ConfigError(`EXPERTS_SCHEMA is missing or invalid: ${problems.join(', ')}`);
	}
	return raw as Schema;
}

export function loadIntake(env: Env): Intake {
	const raw = parse('EXPERTS_INTAKE', env.EXPERTS_INTAKE) as Partial<Intake>;
	const problems: string[] = [];

	const map: unknown = raw.fieldMap;
	const entries = map && typeof map === 'object' && !Array.isArray(map) ? Object.entries(map) : [];
	if (
		!entries.length ||
		!entries.every(([field, source]) => isFieldName(field) && typeof source === 'string' && source)
	) {
		problems.push('fieldMap');
	}
	if (!isFieldName(raw.submissionIdField)) problems.push('submissionIdField');
	if (!isStrings(raw.emptyToNull)) problems.push('emptyToNull');
	if (
		!Array.isArray(raw.spam) ||
		!raw.spam.every(
			(rule) =>
				rule && typeof rule.key === 'string' && rule.key && isStrings(rule.contains) && rule.contains.length
		)
	) {
		problems.push('spam');
	}
	if (raw.formId !== undefined && !(typeof raw.formId === 'string' && /^\d+$/.test(raw.formId))) {
		problems.push('formId');
	}
	if (raw.typecast !== undefined && typeof raw.typecast !== 'boolean') problems.push('typecast');

	if (problems.length) {
		throw new ConfigError(`EXPERTS_INTAKE is missing or invalid: ${problems.join(', ')}`);
	}
	return raw as Intake;
}
