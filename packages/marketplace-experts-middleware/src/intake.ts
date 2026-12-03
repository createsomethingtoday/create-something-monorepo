import type { Intake } from './config';

export type Answers = Record<string, unknown>;

export function normalize(answers: Answers, intake: Intake): Answers {
	const out = { ...answers };
	for (const key of intake.emptyToNull) {
		if (out[key] === '') out[key] = null;
	}
	return out;
}

export function isSpam(answers: Answers, intake: Intake): boolean {
	return intake.spam.some(({ key, contains }) => {
		const value = answers[key];
		if (typeof value !== 'string') return false;
		const text = value.toLowerCase();
		return contains.some((fragment) => text.includes(fragment.toLowerCase()));
	});
}

/** Each answer goes to Airtable as Jotform sent it. An answer that is not in the payload is left out. */
export function buildFields(
	answers: Answers,
	submissionId: string,
	intake: Intake
): Record<string, unknown> {
	const fields: Record<string, unknown> = {};
	for (const [field, key] of Object.entries(intake.fieldMap)) {
		if (answers[key] !== undefined) fields[field] = answers[key];
	}
	fields[intake.submissionIdField] = submissionId;
	return fields;
}
