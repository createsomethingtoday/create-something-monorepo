/**
 * Thumbnails after `validate`.
 *
 * When a validation run has no blocker and is complete (exit code 0), the CLI
 * can make the thumbnail options at once, with the same code as the
 * `thumbnails` command: a Chrome on this computer, files in a local folder,
 * nothing uploaded. It starts no run on the thumbnail service, so it takes no
 * run from the limit of the form and the dashboard.
 *
 * On by default from version 0.3.7. The switches, the strongest first:
 *   --no-thumbnails                       never, for this run
 *   --thumbnails                          yes, for this run
 *   WF_TEMPLATE_VALIDATE_THUMBNAILS=on    yes, for each run on this computer
 *   WF_TEMPLATE_VALIDATE_THUMBNAILS=off   never, for each run on this computer
 * THUMBNAILS_AFTER_VALIDATE_DEFAULT is the answer when none of them is set.
 *
 * The thumbnails never change the exit code of `validate`: a validation that
 * passed stays passed when the capture fails or no Chrome is found.
 */

import { runThumbnails } from './command.ts';

export const THUMBNAILS_AFTER_VALIDATE_DEFAULT = true;
export const THUMBNAILS_AFTER_VALIDATE_ENV = 'WF_TEMPLATE_VALIDATE_THUMBNAILS';

export const THUMBNAILS_AFTER_VALIDATE_USAGE = `  --thumbnails                 After a run with exit code 0, make the thumbnail options (same as the thumbnails command:
                               a Chrome on this computer, files in a local folder, nothing uploaded). On by default.
                               Uses --out and --chrome. It does not change the exit code.
  --no-thumbnails              Do not make thumbnail options after this run. ${THUMBNAILS_AFTER_VALIDATE_ENV}=off
                               turns them off for each run on this computer.`;

export type ThumbnailsAfterValidateDecision = { make: boolean; reason: 'flag-off' | 'flag-on' | 'env-on' | 'env-off' | 'default' | 'not-passed' };

/** Decides if the thumbnails are made. `exitCode` is the exit code of the validation run. */
export function thumbnailsAfterValidate(input: { exitCode: number; thumbnails?: boolean; noThumbnails?: boolean; env?: Record<string, string | undefined>; defaultOn?: boolean }): ThumbnailsAfterValidateDecision {
	if (input.noThumbnails) return { make: false, reason: 'flag-off' };
	if (input.exitCode !== 0) return { make: false, reason: 'not-passed' };
	if (input.thumbnails) return { make: true, reason: 'flag-on' };
	const setting = (input.env ?? process.env)[THUMBNAILS_AFTER_VALIDATE_ENV]?.trim().toLowerCase();
	if (setting === 'on') return { make: true, reason: 'env-on' };
	if (setting === 'off') return { make: false, reason: 'env-off' };
	return { make: input.defaultOn ?? THUMBNAILS_AFTER_VALIDATE_DEFAULT, reason: 'default' };
}

export type ThumbnailsAfterValidateResult = { made: boolean; exitCode: number; output?: unknown; error?: string };

/**
 * Makes the thumbnails after a passed validation. It never throws and gives no exit code to the caller.
 * With `json`, nothing is printed: the caller puts the result in the one JSON document of `validate`.
 */
export async function makeThumbnailsAfterValidate(
	options: { publishedUrl: string; out?: string; chrome?: string; json: boolean; print: (text: string) => void; printError: (text: string) => void },
	run: typeof runThumbnails = runThumbnails
): Promise<ThumbnailsAfterValidateResult> {
	const printed: string[] = [];
	const errors: string[] = [];
	let exitCode = 2;
	if (!options.json) options.print('\nThumbnail options (the validation has no blocker):');
	try {
		exitCode = await run({
			publishedUrl: options.publishedUrl,
			out: options.out,
			chrome: options.chrome,
			json: options.json,
			print: options.json ? (text) => void printed.push(text) : options.print,
			printError: (text) => void errors.push(text)
		});
	} catch (error) {
		errors.push(error instanceof Error ? error.message : String(error));
	}
	const error = errors.join('\n') || undefined;
	if (exitCode === 2 && !options.json) {
		options.printError(
			`${error ?? 'The thumbnails were not made.'}\nThe validation result does not change. To try again: wf-template-validate thumbnails ${options.publishedUrl}`
		);
	}
	let output: unknown;
	if (options.json && printed.length > 0) {
		try {
			output = JSON.parse(printed.join('\n'));
		} catch {
			output = undefined;
		}
	}
	return { made: exitCode !== 2, exitCode, ...(output !== undefined ? { output } : {}), ...(error ? { error } : {}) };
}
