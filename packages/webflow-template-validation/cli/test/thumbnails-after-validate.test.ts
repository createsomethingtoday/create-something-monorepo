import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { makeThumbnailsAfterValidate, thumbnailsAfterValidate, THUMBNAILS_AFTER_VALIDATE_DEFAULT } from '../src/thumbnails/after-validate';

const SITE = 'https://example-template.webflow.io/';

describe('thumbnails after validate: the decision', () => {
	it('ships on: with no flag and no setting, a passed run makes the thumbnails, and a run that did not pass makes none', () => {
		expect(THUMBNAILS_AFTER_VALIDATE_DEFAULT).toBe(true);
		expect(thumbnailsAfterValidate({ exitCode: 0, env: {} })).toEqual({ make: true, reason: 'default' });
		for (const exitCode of [1, 2]) {
			expect(thumbnailsAfterValidate({ exitCode, env: {} })).toEqual({ make: false, reason: 'not-passed' });
		}
	});

	it('--no-thumbnails and the setting "off" turn the shipped default off', () => {
		expect(thumbnailsAfterValidate({ exitCode: 0, noThumbnails: true, env: {} })).toEqual({ make: false, reason: 'flag-off' });
		expect(thumbnailsAfterValidate({ exitCode: 0, env: { WF_TEMPLATE_VALIDATE_THUMBNAILS: 'off' } })).toEqual({ make: false, reason: 'env-off' });
		expect(thumbnailsAfterValidate({ exitCode: 0, env: { WF_TEMPLATE_VALIDATE_THUMBNAILS: ' OFF ' } })).toEqual({ make: false, reason: 'env-off' });
	});

	it('is on with --thumbnails or the setting "on", only for a run with exit code 0', () => {
		expect(thumbnailsAfterValidate({ exitCode: 0, thumbnails: true, env: {} }).make).toBe(true);
		expect(thumbnailsAfterValidate({ exitCode: 0, env: { WF_TEMPLATE_VALIDATE_THUMBNAILS: 'on' } })).toEqual({ make: true, reason: 'env-on' });
		expect(thumbnailsAfterValidate({ exitCode: 0, env: { WF_TEMPLATE_VALIDATE_THUMBNAILS: 'true' }, defaultOn: false }).make).toBe(false);
		for (const exitCode of [1, 2]) {
			expect(thumbnailsAfterValidate({ exitCode, thumbnails: true, env: { WF_TEMPLATE_VALIDATE_THUMBNAILS: 'on' }, defaultOn: true })).toEqual({ make: false, reason: 'not-passed' });
		}
	});

	it('--no-thumbnails wins over the flag, the setting and a default that is on; the setting "off" wins over a default that is on', () => {
		expect(thumbnailsAfterValidate({ exitCode: 0, noThumbnails: true, thumbnails: true, env: { WF_TEMPLATE_VALIDATE_THUMBNAILS: 'on' }, defaultOn: true })).toEqual({ make: false, reason: 'flag-off' });
		expect(thumbnailsAfterValidate({ exitCode: 0, env: { WF_TEMPLATE_VALIDATE_THUMBNAILS: 'off' }, defaultOn: true })).toEqual({ make: false, reason: 'env-off' });
		expect(thumbnailsAfterValidate({ exitCode: 0, env: {}, defaultOn: true }).make).toBe(true);
	});
});

describe('thumbnails after validate: the run', () => {
	const base = (json: boolean) => {
		const out: string[] = [];
		const err: string[] = [];
		return { out, err, options: { publishedUrl: SITE, out: 'folder', chrome: '/chrome', json, print: (text: string) => void out.push(text), printError: (text: string) => void err.push(text) } };
	};

	it('runs the thumbnails command with the address of the validation, --out and --chrome', async () => {
		const { options, out } = base(false);
		const run = vi.fn(async (o: { print: (text: string) => void }) => {
			o.print('summary');
			return 0;
		});
		expect(await makeThumbnailsAfterValidate(options, run as never)).toEqual({ made: true, exitCode: 0 });
		expect(run.mock.calls[0][0]).toMatchObject({ publishedUrl: SITE, out: 'folder', chrome: '/chrome', json: false });
		expect(out.join('\n')).toContain('summary');
	});

	it('with --json prints nothing and gives the output of the command for the one JSON document', async () => {
		const { options, out, err } = base(true);
		const result = await makeThumbnailsAfterValidate(options, (async (o: { print: (text: string) => void }) => {
			o.print(JSON.stringify({ folder: '/x', uploaded: false }));
			return 1;
		}) as never);
		expect(result).toEqual({ made: true, exitCode: 1, output: { folder: '/x', uploaded: false } });
		expect(out).toEqual([]);
		expect(err).toEqual([]);
	});

	it('a capture that fails, or throws, is reported with the command to try again and is never thrown to validate', async () => {
		const failed = base(false);
		const result = await makeThumbnailsAfterValidate(failed.options, (async (o: { printError: (text: string) => void }) => {
			o.printError('No Chrome found.');
			return 2;
		}) as never);
		expect(result).toEqual({ made: false, exitCode: 2, error: 'No Chrome found.' });
		expect(failed.err.join('\n')).toContain('The validation result does not change.');
		expect(failed.err.join('\n')).toContain(`wf-template-validate thumbnails ${SITE}`);
		const thrown = base(true);
		expect(await makeThumbnailsAfterValidate(thrown.options, (async () => { throw new Error('boom'); }) as never)).toEqual({ made: false, exitCode: 2, error: 'boom' });
		expect(thrown.err).toEqual([]);
	});
});

describe('thumbnails after validate: the validate command', () => {
	// A Windows checkout can have CRLF line ends.
	const cli = readFileSync(new URL('../src/cli.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

	it('decides with the exit code of the run, and returns that exit code after the thumbnails', () => {
		expect(cli).toContain("thumbnailsAfterValidate({ exitCode, thumbnails: values.thumbnails, noThumbnails: values['no-thumbnails'] })");
		expect(cli).toMatch(/if \(makeThumbnails\) await makeThumbnailsAfterValidate\(thumbnailOptions\);\n\treturn exitCode;/);
		expect(cli).toContain("'no-thumbnails': { type: 'boolean', default: false }");
	});
});
