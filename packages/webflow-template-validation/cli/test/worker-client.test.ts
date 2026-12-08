import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildSubmitPayload, normalizePreviewLink, normalizePublishedUrl, recordValidationResult, runValidation } from '../src/worker-client.ts';

describe('normalizePublishedUrl (mirrors the submission form)', () => {
	it('keeps an https *.webflow.io URL and drops the hash', () => {
		expect(normalizePublishedUrl('https://my-template.webflow.io')).toBe('https://my-template.webflow.io/');
		expect(normalizePublishedUrl('  https://my-template.webflow.io/about#team ')).toBe('https://my-template.webflow.io/about');
	});

	it('rejects a URL with a user name or a password, and never keeps a port', () => {
		expect(() => normalizePublishedUrl('https://user:pw@my-template.webflow.io/')).toThrow(/user name/);
		expect(normalizePublishedUrl('https://my-template.webflow.io:8443/')).toBe('https://my-template.webflow.io/');
	});

	it('pulls the URL out of pasted text', () => {
		expect(normalizePublishedUrl('Published at https://my-template.webflow.io/ yesterday')).toBe('https://my-template.webflow.io/');
	});

	it('rejects empty, non-https, and non-webflow.io input', () => {
		expect(() => normalizePublishedUrl('  ')).toThrow('Published URL is required.');
		expect(() => normalizePublishedUrl('http://my-template.webflow.io')).toThrow("URL must start with 'https://'.");
		expect(() => normalizePublishedUrl('https://example.com')).toThrow("URL must use a '.webflow.io' hostname.");
		expect(() => normalizePublishedUrl('not a url')).toThrow('Enter a valid published Webflow URL.');
	});
});

describe('buildSubmitPayload', () => {
	it('claims full scope and keeps only the issue fields the extension submits', () => {
		const payload = buildSubmitPayload({
			result: {
				url: '',
				success: true,
				summary: { passedCategories: 1, failedCategories: 1 },
				categories: [
					{ category: 'SEO Metadata', passed: false, issues: [{ id: 'seo.missing-title', severity: 'error', message: 'Missing title', details: { howToFix: 'Add one', pages: ['Home'], secret: 'x' } }] },
					{ category: 'Canvas Checks (Current Page)', passed: true, issues: [] }
				]
			},
			siteUrl: 'https://my-template.webflow.io/',
			checks: ['designer', 'assets', 'content', 'accessibility'],
			pageSlugsCount: 7
		});
		expect(payload).toEqual({
			url: 'https://my-template.webflow.io/',
			summary: { passedCategories: 1, failedCategories: 1 },
			categories: [
				{
					category: 'SEO Metadata',
					passed: false,
					issues: [{ id: 'seo.missing-title', severity: 'error', message: 'Missing title', howToFix: 'Add one', location: undefined, details: { pages: ['Home'], duplicates: undefined } }]
				},
				{ category: 'Canvas Checks (Current Page)', passed: true, issues: [] }
			],
			scope: { selectedChecks: ['designer', 'assets', 'content', 'accessibility'], pageScope: 'all', publishedChecks: 'full', pageSlugsCount: 7 }
		});
	});
});

describe('recordValidationResult', () => {
	const TOKEN = 'test-access-token-value';
	const params = {
		workerBase: 'https://worker.test',
		siteId: 'site 1',
		siteName: 'Fixture Site',
		siteUrl: 'https://my-template.webflow.io/',
		jobId: 'job-1',
		validationResults: { summary: {} },
		accessToken: TOKEN
	};
	const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('sends the token only in the submit body, then reads the latest result back', async () => {
		const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
			url.endsWith('/app-validator/submit') ? json(200, { evidence: { verified: true } }) : json(200, { status: 'available', passed: false })
		);
		vi.stubGlobal('fetch', fetchMock);

		const outcome = await recordValidationResult(params);
		expect(outcome).toMatchObject({ ok: true, httpStatus: 200, status: 'available', passed: false, evidenceVerified: true });

		const [submitUrl, submitInit] = fetchMock.mock.calls[0];
		expect(submitUrl).toBe('https://worker.test/app-validator/submit');
		expect(submitInit?.method).toBe('POST');
		expect(JSON.parse(String(submitInit?.body)).evidence).toEqual({ type: 'oauth_site_access', accessToken: TOKEN });
		// The worker records its own result for this run, so the record must name it.
		expect(JSON.parse(String(submitInit?.body)).jobId).toBe('job-1');
		expect(JSON.stringify(submitInit?.headers)).not.toContain(TOKEN);
		// The worker refuses a record that names no CLI version.
		expect((submitInit?.headers as Record<string, string>)['X-Template-Cli-Version']).toMatch(/^\d+\.\d+\.\d+$/);

		const [latestUrl, latestInit] = fetchMock.mock.calls[1];
		expect(latestUrl).toBe('https://worker.test/app-validator/submission/latest?siteId=site%201');
		// The read-back proves site access with the token in a header, never in the URL, and never follows a redirect.
		expect(latestUrl).not.toContain(TOKEN);
		expect((latestInit?.headers as Record<string, string>)['X-Site-Access-Token']).toBe(TOKEN);
		expect((latestInit?.headers as Record<string, string>)['X-Template-Cli-Version']).toMatch(/^\d+\.\d+\.\d+$/);
		expect(latestInit?.redirect).toBe('error');
	});

	it('reports evidence as unverified when the worker does not confirm it', async () => {
		vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.endsWith('/submit') ? json(200, {}) : json(200, { status: 'available' }))));
		expect((await recordValidationResult(params)).evidenceVerified).toBe(false);
	});

	it('returns the worker error without a token on a rejected submit', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => json(403, { error: 'evidence_rejected', correlationId: 'worker-cid' })));
		const outcome = await recordValidationResult(params);
		expect(outcome).toEqual({ ok: false, httpStatus: 403, evidenceVerified: false, correlationId: 'worker-cid', error: 'evidence_rejected' });
		expect(JSON.stringify(outcome)).not.toContain(TOKEN);
	});

	it('returns a failure instead of throwing when the network is down', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => {
			throw new TypeError('fetch failed');
		}));
		expect(await recordValidationResult(params)).toMatchObject({ ok: false, evidenceVerified: false, error: 'fetch failed' });
	});
});

describe('normalizePreviewLink', () => {
	const TOKEN = '0123456789abcdef0123456789abcdef';

	it('keeps a Webflow preview link', () => {
		const link = `https://preview.webflow.com/preview/my-template?utm_medium=preview_link&preview=${TOKEN}&workflow=preview`;
		expect(normalizePreviewLink(`  ${link} `)).toBe(link);
	});

	it('rejects every other host and shape, and does not repeat the link', () => {
		for (const value of [
			`https://example.com/preview/my-template?preview=${TOKEN}`,
			`http://preview.webflow.com/preview/my-template?preview=${TOKEN}`,
			`https://user@preview.webflow.com/preview/my-template?preview=${TOKEN}`,
			`https://preview.webflow.com/preview/my-template/other?preview=${TOKEN}`,
			'https://preview.webflow.com/preview/my-template?preview=short',
			'https://my-template.webflow.io/',
			''
		]) {
			let message = '';
			try { normalizePreviewLink(value); } catch (error) { message = (error as Error).message; }
			expect(message, value).toContain('--preview-link must be a Webflow preview link');
			expect(message).not.toContain(TOKEN);
		}
	});
});

describe('runValidation with a preview link', () => {
	afterEach(() => vi.unstubAllGlobals());

	const run = async (previewUrl?: string) => {
		const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
			new Response(JSON.stringify(url.endsWith('/review/start')
				? { jobId: 'job-1', statusUrl: '', eventsUrl: '' }
				: { jobId: 'job-1', status: 'completed', progress: 100, message: 'done', result: { categories: [] } }), { status: 200 }));
		vi.stubGlobal('fetch', fetchMock);
		const progress: string[] = [];
		await runValidation({ siteUrl: 'https://my-template.webflow.io/', pageSlugs: ['/about'], checks: ['content'], workerBase: 'https://worker.example', timeoutMs: 10000, previewUrl, onProgress: (line) => progress.push(line) });
		const start = fetchMock.mock.calls.find(([url]) => url.endsWith('/review/start'))!;
		return { options: JSON.parse(String(start[1]!.body)).options, progress };
	};

	it('sends the link in the options, where the worker reads it, and never logs it', async () => {
		const link = 'https://preview.webflow.com/preview/my-template?preview=0123456789abcdef0123456789abcdef';
		const { options, progress } = await run(link);
		expect(options.previewUrl).toBe(link);
		expect(progress.join(' ')).not.toContain('0123456789abcdef');
	});

	it('sends no link when none is given', async () => {
		expect('previewUrl' in (await run()).options).toBe(false);
	});
});
