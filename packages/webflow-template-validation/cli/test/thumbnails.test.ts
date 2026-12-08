import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PublishedSiteScreenshotError } from '../../../webflow-template-review-mcp/src/published-site-screenshots.ts';
import { ChromeNotFoundError, chromeCandidates, findChrome } from '../src/thumbnails/chrome.ts';
import {
	THUMBNAILS_PAGE_NAME,
	buildThumbnailPage,
	formatThumbnailSummary,
	runThumbnails,
	thumbnailErrorText,
	thumbnailExitCode,
	thumbnailOutputDir,
	thumbnailSiteName,
	type ThumbnailSummary
} from '../src/thumbnails/command.ts';

type SummaryFile = ThumbnailSummary['files'][number];

function file(option: SummaryFile['option'], kind: SummaryFile['kind'], over: Partial<SummaryFile> = {}): SummaryFile {
	return {
		option,
		kind,
		file_name: `example-template-${option}-${kind}.webp`,
		mime_type: 'image/webp',
		quality: 88,
		check: { format: 'webp', width: 750, height: 995, bytes: 51_200, ok: true, problems: [] },
		warnings: [],
		...over
	};
}

function summaryOf(files: SummaryFile[]): ThumbnailSummary {
	return {
		final_url: 'https://example-template.webflow.io/',
		page_title: 'Example <Template>',
		checks: { files: files.length, passed: files.filter((f) => f.check.ok).length, with_warning: files.filter((f) => f.warnings.length > 0).length },
		files
	} as unknown as ThumbnailSummary;
}

describe('address rule and output names', () => {
	it('takes the site name from a published webflow.io address', () => {
		expect(thumbnailSiteName('https://example-template.webflow.io/')).toBe('example-template');
		expect(thumbnailSiteName('https://Example-Template.webflow.io/pricing')).toBe('example-template');
	});

	it('refuses every address that is not https://<site>.webflow.io', () => {
		for (const address of [
			'http://example-template.webflow.io/',
			'https://example.com/',
			'https://webflow.io/',
			'https://example-template.webflow.io.evil.example/',
			'https://user:pass@example-template.webflow.io/',
			'https://example-template.webflow.io:8443/',
			'https://preview.webflow.com/preview/example',
			'example-template.webflow.io'
		]) {
			expect(() => thumbnailSiteName(address), address).toThrow(PublishedSiteScreenshotError);
		}
	});

	it('writes to ./thumbnails-<site> unless --out is given', () => {
		const cwd = resolve('/work');
		expect(thumbnailOutputDir('https://example-template.webflow.io/', undefined, cwd)).toBe(join(cwd, 'thumbnails-example-template'));
		expect(thumbnailOutputDir('https://example-template.webflow.io/', '  ', cwd)).toBe(join(cwd, 'thumbnails-example-template'));
		expect(thumbnailOutputDir('https://example-template.webflow.io/', 'out/thumbs', cwd)).toBe(join(cwd, 'out', 'thumbs'));
		expect(thumbnailOutputDir('https://example-template.webflow.io/', resolve('/tmp/thumbs'), cwd)).toBe(resolve('/tmp/thumbs'));
	});
});

describe('exit code', () => {
	it('is 0 when every file passes, 1 when a file fails or no file was made; warnings do not change it', () => {
		expect(thumbnailExitCode({ files: [file('full-bleed', 'main')] })).toBe(0);
		expect(thumbnailExitCode({ files: [file('full-bleed', 'main', { warnings: [{ code: 'PINNED_ELEMENT_REPEATS', message: 'look' }] })] })).toBe(0);
		const failed = file('full-bleed', 'hover', { check: { format: 'webp', width: 750, height: 995, bytes: 400_000, ok: false, problems: ['weight: 400000 bytes, limit 307200'] } });
		expect(thumbnailExitCode({ files: [file('full-bleed', 'main'), failed] })).toBe(1);
		expect(thumbnailExitCode({ files: [] })).toBe(1);
	});
});

describe('printed summary', () => {
	it('lists each option with its checks and warnings, and says that nothing was uploaded', () => {
		const text = formatThumbnailSummary(
			summaryOf([
				file('full-bleed', 'main'),
				file('full-bleed', 'hover', { warnings: [{ code: 'PINNED_ELEMENT_REPEATS', message: '1 element(s) show twice.' }] }),
				file('framed-tone', 'main'),
				file('framed-tone', 'hover')
			]),
			join('work', 'thumbnails-example-template')
		);
		expect(text).toContain('Full bleed: the screenshot fills the image');
		expect(text).toContain('Main   example-template-full-bleed-main.webp  pass (WebP, 750 x 995, 50 KB)');
		expect(text).toContain('Warning: 1 element(s) show twice.');
		expect(text).toContain('4 of 4 files pass the checks of the submission form');
		expect(text).toContain('1 file has a warning: look at it before you use it.');
		expect(text).toContain('The site has no accent colour');
		expect(text).toContain('Nothing was uploaded.');
		expect(text).toContain('These files are a preview.');
		expect(text).not.toContain('upload it yourself');
		expect(text).toContain(join('work', 'thumbnails-example-template', THUMBNAILS_PAGE_NAME));
	});

	it('shows a failed check', () => {
		const failed = file('full-bleed', 'main', { check: { format: 'webp', width: 1440, height: 900, bytes: 1, ok: false, problems: ['size: 1440 x 900, must be 750 x 995'] } });
		expect(formatThumbnailSummary(summaryOf([failed]), '/x')).toContain('FAIL (size: 1440 x 900, must be 750 x 995)');
	});
});

describe('local page', () => {
	it('links the files by relative name and escapes page text', () => {
		const html = buildThumbnailPage(
			summaryOf([file('framed-accent', 'main'), file('framed-accent', 'hover', { warnings: [{ code: 'PINNED_ELEMENT_POSSIBLE', message: 'a <b> warning' }] })])
		);
		expect(html).toContain('<img src="example-template-framed-accent-main.webp"');
		expect(html).toContain('Framed: on the accent colour of the site');
		expect(html).toContain('Warning: a &lt;b&gt; warning');
		expect(html).toContain('Example &lt;Template&gt;');
		expect(html).not.toContain('Example <Template>');
		expect(html).not.toMatch(/src="(https?:|\/)/);
		expect(html).not.toContain('<script');
	});
});

describe('finding the browser', () => {
	it('knows the install paths of each platform', () => {
		expect(chromeCandidates('darwin', { HOME: '/Users/x' })[0]).toBe('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
		expect(chromeCandidates('darwin', { HOME: '/Users/x' })).toContain('/Users/x/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
		expect(chromeCandidates('win32', { PROGRAMFILES: 'C:\\Program Files' })[0]).toBe('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
		expect(chromeCandidates('win32', {})).toEqual([]);
		expect(chromeCandidates('linux', {})).toContain('/usr/bin/chromium');
	});

	it('uses --chrome, then CHROME_PATH, then the first install path that exists', () => {
		const exists = (path: string) => path === '/custom/chrome' || path === '/usr/bin/chromium';
		expect(findChrome({ explicit: '/custom/chrome', env: {}, platform: 'linux', exists })).toBe('/custom/chrome');
		expect(findChrome({ env: { CHROME_PATH: '/custom/chrome' }, platform: 'linux', exists })).toBe('/custom/chrome');
		expect(findChrome({ env: {}, platform: 'linux', exists })).toBe('/usr/bin/chromium');
	});

	it('fails with the searched paths when no browser exists, and never falls back from a given path', () => {
		expect(() => findChrome({ env: {}, platform: 'linux', exists: () => false })).toThrow(ChromeNotFoundError);
		try {
			findChrome({ explicit: '/missing/chrome', env: {}, platform: 'linux', exists: (path) => path === '/usr/bin/chromium' });
			expect.unreachable();
		} catch (error) {
			expect(error).toBeInstanceOf(ChromeNotFoundError);
			expect((error as ChromeNotFoundError).searched).toEqual(['/missing/chrome']);
		}
	});
});

describe('errors as creator text', () => {
	it('explains a missing browser and says that none is downloaded', () => {
		const text = thumbnailErrorText(new ChromeNotFoundError(['/a', '/b']));
		expect(text).toContain('It does not download one.');
		expect(text).toContain('--chrome <path>');
		expect(text).toContain('Looked for: /a, /b');
	});

	it('explains a refused address, a redirect and a timeout', () => {
		expect(thumbnailErrorText(new PublishedSiteScreenshotError('HOST_NOT_ALLOWED', 'x', 400))).toContain('https://<site>.webflow.io');
		expect(thumbnailErrorText(new PublishedSiteScreenshotError('REDIRECT_NOT_ALLOWED', 'x', 400))).toContain('does not follow the redirect');
		expect(thumbnailErrorText(new PublishedSiteScreenshotError('THUMBNAIL_RUN_TIMEOUT', 'x', 504))).toContain('110 seconds');
	});
});

describe('the command stops before any browser work', () => {
	const run = async (publishedUrl: string, chrome?: string) => {
		const out: string[] = [];
		const errors: string[] = [];
		const code = await runThumbnails({ publishedUrl, chrome, json: false, print: (text) => out.push(text), printError: (text) => errors.push(text) });
		return { code, out, errors };
	};

	it('returns 2 for an address that is not a published webflow.io site', async () => {
		const result = await run('https://example.com/', '/missing/chrome');
		expect(result.code).toBe(2);
		expect(result.errors.join('\n')).toContain('https://<site>.webflow.io');
		expect(result.out).toEqual([]);
	});

	it('returns 2 with the reason when the given browser does not exist', async () => {
		const result = await run('https://example-template.webflow.io/', '/missing/chrome');
		expect(result.code).toBe(2);
		expect(result.errors.join('\n')).toContain('No Chrome, Edge, Chromium or Brave was found');
		expect(result.errors.join('\n')).toContain('Looked for: /missing/chrome');
	});
});
