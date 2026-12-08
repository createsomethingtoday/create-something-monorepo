/**
 * `wf-template-validate thumbnails <https://<site>.webflow.io>`
 *
 * Makes Marketplace thumbnail options from the published template site and
 * writes them to a local folder: WebP files (750 x 995, at most 300 KB), one
 * HTML page that shows them next to each other, and a printed summary.
 *
 * It uploads nothing and changes nothing on a listing. The capture, layout,
 * checks and warnings come from the same core as the reviewer tool of the
 * Template Review connector (webflow-template-review-mcp/src/thumbnail-options*.ts):
 * this file adds only the local browser, the folder and the text.
 */

import { egressProxyConnection, egressProxySwitches, startEgressProxy, type EgressRefusal } from './egress-proxy';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PublishedSiteScreenshotError } from '../../../../webflow-template-review-mcp/src/published-site-screenshots.ts';
import { captureThumbnailOptions, withThumbnailRunLimit } from '../../../../webflow-template-review-mcp/src/thumbnail-options-capture.ts';
import {
	normalizeThumbnailOptionsInput,
	runThumbnailOptions,
	THUMBNAIL_HEIGHT,
	THUMBNAIL_MAX_BYTES,
	THUMBNAIL_OPTION_LIMITS,
	THUMBNAIL_WIDTH
} from '../../../../webflow-template-review-mcp/src/thumbnail-options.ts';
import { ChromeNotFoundError, findChrome, launchChrome } from './chrome.ts';

export type ThumbnailSummary = Awaited<ReturnType<typeof runThumbnailOptions>>['summary'];
type SummaryFile = ThumbnailSummary['files'][number];

export const THUMBNAILS_PAGE_NAME = 'index.html';

export const THUMBNAILS_USAGE = `  thumbnails <https://<site>.webflow.io> [--out <folder>] [--chrome <path>] [--json]
                               Make thumbnail options from the published site and write them to a folder on
                               this computer: WebP files (${THUMBNAIL_WIDTH} x ${THUMBNAIL_HEIGHT}, at most ${THUMBNAIL_MAX_BYTES / 1024} KB) and an ${THUMBNAILS_PAGE_NAME} page that
                               shows them. Uses a Chrome that is installed here. Uploads nothing.`;

export const THUMBNAILS_OPTIONS_USAGE = `Thumbnails options:
  --out <folder>               Folder for the files (default ./thumbnails-<site>). Files with the same name are replaced.
  --chrome <path>              The Chrome, Edge, Chromium or Brave program to use (default: found by its install
                               path, or the CHROME_PATH variable). The CLI does not download a browser.`;

/** The site name in the address: the first label of the host. Also the start of each file name. */
export function thumbnailSiteName(publishedUrl: string): string {
	return normalizeThumbnailOptionsInput({ published_url: publishedUrl }).hostname.split('.')[0];
}

/** The output folder: --out, else ./thumbnails-<site> in the current folder. */
export function thumbnailOutputDir(publishedUrl: string, out: string | undefined, cwd: string = process.cwd()): string {
	const folder = out?.trim() ? out.trim() : `thumbnails-${thumbnailSiteName(publishedUrl)}`;
	return resolve(cwd, folder);
}

/** 0 = files written and every file passes the checks; 1 = a file fails a check. Warnings do not change the code. */
export function thumbnailExitCode(summary: Pick<ThumbnailSummary, 'files'>): 0 | 1 {
	return summary.files.length > 0 && summary.files.every((file) => file.check.ok) ? 0 : 1;
}

const OPTION_TEXT: Record<string, string> = {
	'full-bleed': 'Full bleed: the screenshot fills the image',
	'framed-tone': 'Framed: on a tone of the page background',
	'framed-accent': 'Framed: on the accent colour of the site',
	'framed-gradient': 'Framed: on a gradient of the site colours'
};

function checkText(file: SummaryFile): string {
	return file.check.ok
		? `pass (WebP, ${file.check.width} x ${file.check.height}, ${Math.ceil(file.check.bytes / 1024)} KB)`
		: `FAIL (${file.check.problems.join('; ')})`;
}

/** The printed summary: one block for each option, with the checks and the warnings. */
export function formatThumbnailSummary(summary: ThumbnailSummary, outDir: string): string {
	const out: string[] = [];
	out.push(`Thumbnail options for ${summary.final_url}`);
	out.push(`Folder: ${outDir}`);
	out.push(`Open ${join(outDir, THUMBNAILS_PAGE_NAME)} in a browser to see them next to each other.`);
	out.push('');
	const options = [...new Set(summary.files.map((file) => file.option))];
	for (const option of options) {
		out.push(OPTION_TEXT[option] ?? option);
		for (const file of summary.files.filter((entry) => entry.option === option)) {
			out.push(`  ${file.kind === 'main' ? 'Main ' : 'Hover'}  ${file.file_name}  ${checkText(file)}`);
			for (const warning of file.warnings) out.push(`         Warning: ${warning.message}`);
		}
	}
	out.push('');
	const warned = summary.files.filter((file) => file.warnings.length > 0).length;
	out.push(
		`${summary.checks.passed} of ${summary.checks.files} files pass the checks of the submission form (WebP, ${THUMBNAIL_WIDTH} x ${THUMBNAIL_HEIGHT}, at most ${THUMBNAIL_MAX_BYTES / 1024} KB).` +
			(warned > 0 ? ` ${warned} file${warned === 1 ? ' has' : 's have'} a warning: look at ${warned === 1 ? 'it' : 'them'} before you use ${warned === 1 ? 'it' : 'them'}.` : '')
	);
	if (!options.includes('framed-accent')) out.push('The site has no accent colour, so there is no accent option.');
	out.push('Nothing was uploaded. These files are a preview. To use these options, choose them in the submission form or in the Asset Dashboard: you cannot upload a file of your own there.');
	out.push('These files are suggestions. A reviewer still checks the thumbnail of your listing.');
	return out.join('\n');
}

const escapeHtml = (value: string) =>
	value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

/** The local page: every option, main next to hover, with the checks and the warnings. Links are relative file names. */
export function buildThumbnailPage(summary: ThumbnailSummary): string {
	const options = [...new Set(summary.files.map((file) => file.option))];
	const sections = options
		.map((option) => {
			const figures = summary.files
				.filter((file) => file.option === option)
				.map((file) => {
					const check = file.check.ok
						? `<span class="ok">${escapeHtml(checkText(file))}</span>`
						: `<span class="fail">${escapeHtml(checkText(file))}</span>`;
					const warnings = file.warnings.map((warning) => `<span class="warn">Warning: ${escapeHtml(warning.message)}</span>`).join('');
					const name = encodeURIComponent(file.file_name);
					return `<figure><a href="${name}"><img src="${name}" alt="${escapeHtml(`${option}, ${file.kind}`)}" width="${THUMBNAIL_WIDTH}" height="${THUMBNAIL_HEIGHT}"></a><figcaption><strong>${file.kind === 'main' ? 'Main' : 'Hover'}</strong> · ${escapeHtml(file.file_name)}<br>${check}${warnings}</figcaption></figure>`;
				})
				.join('');
			return `<section><h2>${escapeHtml(OPTION_TEXT[option] ?? option)}</h2><div class="row">${figures}</div></section>`;
		})
		.join('\n');
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(`Thumbnail options: ${summary.page_title ?? summary.final_url}`)}</title>
<style>
body { margin: 0; padding: 24px; background: #f4f4f2; color: #1a1a1a; font: 15px/1.45 system-ui, -apple-system, sans-serif; }
h1 { font-size: 20px; margin: 0 0 4px; } h2 { font-size: 16px; margin: 32px 0 8px; }
p { margin: 4px 0; max-width: 60rem; color: #444; }
.row { display: flex; gap: 16px; flex-wrap: wrap; }
figure { margin: 0; width: 300px; } img { width: 300px; height: auto; display: block; border: 1px solid #ccc; }
figcaption { font-size: 12px; margin-top: 6px; }
.ok { color: #1a7f37; } .fail { color: #cf222e; } .warn { color: #9a6700; display: block; margin-top: 2px; }
</style>
</head>
<body>
<h1>${escapeHtml(`Thumbnail options: ${summary.page_title ?? summary.final_url}`)}</h1>
<p>${escapeHtml(summary.final_url)}</p>
<p>Each file is WebP, ${THUMBNAIL_WIDTH} x ${THUMBNAIL_HEIGHT}, at most ${THUMBNAIL_MAX_BYTES / 1024} KB. Nothing is added to the screenshot. Nothing was uploaded. These files are a preview. To use these options, choose them in the submission form or in the Asset Dashboard: you cannot upload a file of your own there.</p>
${sections}
</body>
</html>
`;
}

/** What the command says about connections that its own proxy refused. No path is known: a tunnel hides it. */
export function refusedConnectionsText(refused: Array<{ host: string; reason: EgressRefusal }>): string {
	const byHost = new Map<string, EgressRefusal>();
	for (const entry of refused) if (entry.host && !byHost.has(entry.host)) byHost.set(entry.host, entry.reason);
	if (byHost.size === 0) return '';
	const reasonText = (reason: EgressRefusal): string =>
		reason === 'special-use-address' ? 'the name leads to an address that is not public' : reason === 'address-literal' || reason === 'local-name' ? 'an address of this computer or of a private network' : reason === 'port' ? 'not the https port' : reason === 'no-address' ? 'the name has no address' : reason === 'connect-failed' ? 'no connection' : 'not allowed';
	const lines = [...byHost].slice(0, 10).map(([host, reason]) => `  ${host}: ${reasonText(reason)}`);
	return [`This command opens public https addresses only. It refused ${byHost.size === 1 ? 'a connection' : `connections to ${byHost.size} hosts`} that the page asked for:`, ...lines].join('\n');
}

/** Creator text for an error of the thumbnail core. */
export function thumbnailErrorText(error: unknown): string {
	if (error instanceof ChromeNotFoundError) {
		return [
			error.message,
			'This command needs a Chromium browser that is installed on this computer. It does not download one.',
			'Install Google Chrome, or give the program with --chrome <path> or the CHROME_PATH variable.',
			`Looked for: ${error.searched.join(', ')}`
		].join('\n');
	}
	if (error instanceof PublishedSiteScreenshotError) {
		switch (error.code) {
			case 'INVALID_URL':
			case 'INVALID_URL_SCHEME':
			case 'HOST_NOT_ALLOWED':
				return 'The address must be the published template site: https://<site>.webflow.io (no custom domain, no preview link).';
			case 'REDIRECT_NOT_ALLOWED':
				return 'The site redirects to another address. This command opens the published webflow.io site only and does not follow the redirect.';
			case 'THUMBNAIL_RUN_TIMEOUT':
				return `The run passed the time limit of ${THUMBNAIL_OPTION_LIMITS.runTimeoutMs / 1000} seconds. Try again; if it happens again, the page is too slow or too long for this command.`;
			case 'PAGE_TOO_LARGE':
				return `The page HTML is larger than the limit of ${THUMBNAIL_OPTION_LIMITS.maxHtmlBytes / (1024 * 1024)} MB.`;
			default:
				return error.message;
		}
	}
	return error instanceof Error ? error.message : String(error);
}

export interface ThumbnailsCommandOptions {
	publishedUrl: string;
	out?: string;
	chrome?: string;
	json: boolean;
	print: (text: string) => void;
	printError: (text: string) => void;
}

/** Runs the command. Exit code: 0 files written and checks pass, 1 a file fails a check, 2 the run did not finish. */
export async function runThumbnails(options: ThumbnailsCommandOptions): Promise<number> {
	let outDir: string;
	let chromePath: string;
	let refused: Array<{ host: string; reason: EgressRefusal }> = [];
	let refusedCount = 0;
	try {
		outDir = thumbnailOutputDir(options.publishedUrl, options.out);
		chromePath = findChrome({ explicit: options.chrome });
	} catch (error) {
		options.printError(thumbnailErrorText(error));
		return 2;
	}
	if (!options.json) options.print(`Opening ${options.publishedUrl} in ${chromePath} (headless). This takes about 20 to 30 seconds...`);
	try {
		const { summary, result } = await runThumbnailOptions(
			{ published_url: options.publishedUrl },
			{
				executor: async (request) => {
					// The published page is not trusted content and this computer is inside a private network.
					// Every connection of the browser goes through a proxy that refuses a private destination
					// at the time of the connection (egress-proxy.ts). The page rules of the capture come on top.
					const proxy = await startEgressProxy();
					let browser: Awaited<ReturnType<typeof launchChrome>> | undefined;
					try {
						browser = await launchChrome(chromePath, { extraSwitches: egressProxySwitches(proxy.port), proxyAuth: { username: 'capture', password: proxy.password } });
						const launched = browser;
						return await withThumbnailRunLimit(() => captureThumbnailOptions(launched, request, 'enforce', egressProxyConnection(proxy)));
					} finally {
						await browser?.close().catch(() => undefined);
						await proxy.close().catch(() => undefined);
						refused = [...proxy.refused];
						refusedCount = proxy.refusedCount;
					}
				}
			}
		);
		mkdirSync(outDir, { recursive: true });
		for (const file of result.files) writeFileSync(join(outDir, file.file_name), Buffer.from(file.data, 'base64'));
		writeFileSync(join(outDir, THUMBNAILS_PAGE_NAME), buildThumbnailPage(summary));
		if (options.json) {
			options.print(
				JSON.stringify(
					{
						folder: outDir,
						page: join(outDir, THUMBNAILS_PAGE_NAME),
						final_url: summary.final_url,
						checks: summary.checks,
						files: summary.files.map((file) => ({ file: file.file_name, option: file.option, kind: file.kind, check: file.check, warnings: file.warnings })),
						refused_connections_count: refusedCount,
						refused_connections: refused.filter((entry) => entry.host).map((entry) => ({ host: entry.host, reason: entry.reason })),
						uploaded: false
					},
					null,
					2
				)
			);
		} else {
			options.print(formatThumbnailSummary(summary, outDir));
			const note = refusedConnectionsText(refused);
			if (note) options.print(`\n${note}\nThe pictures show the page without what those addresses give.`);
		}
		return thumbnailExitCode(summary);
	} catch (error) {
		const note = refusedConnectionsText(refused);
		options.printError(`Thumbnails failed: ${thumbnailErrorText(error)}${note ? `\n${note}` : ''}`);
		return 2;
	}
}
