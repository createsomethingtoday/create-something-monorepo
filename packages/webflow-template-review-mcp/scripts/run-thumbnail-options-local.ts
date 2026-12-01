/**
 * Local run of the thumbnail options tool path, for validation.
 *
 * It calls the same function as the MCP tool (runThumbnailOptions) and the
 * same capture code as the Worker (captureThumbnailOptions). Only two parts
 * differ: the browser is a local Chrome through puppeteer-core (a root
 * dependency of the monorepo) in place of Cloudflare Browser Rendering, and
 * the files go to a folder in place of KV.
 *
 * Usage: node --import tsx scripts/run-thumbnail-options-local.ts <published-url> --out <dir>
 */
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

import { PublishedSiteScreenshotError } from '../src/published-site-screenshots.js';
import { captureThumbnailOptions, withThumbnailRunLimit, type ThumbnailBrowser } from '../src/thumbnail-options-capture.js';
import { runThumbnailOptions } from '../src/thumbnail-options.js';

const args = process.argv.slice(2);
const url = args.find((arg) => !arg.startsWith('--'));
const outIndex = args.indexOf('--out');
const outDir = outIndex >= 0 ? args[outIndex + 1] : undefined;
if (!url || !outDir) {
  console.error('Usage: node --import tsx scripts/run-thumbnail-options-local.ts <published-url> --out <dir>');
  process.exit(2);
}
const chrome = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .filter((candidate): candidate is string => Boolean(candidate))
  .find((candidate) => fs.existsSync(candidate));
if (!chrome) {
  console.error('No local Chrome found. Set CHROME_PATH.');
  process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });

const started = Date.now();
try {
  const names: string[] = [];
  const { summary, result } = await runThumbnailOptions(
    { published_url: url },
    {
      executor: async (request) => {
        const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--hide-scrollbars'] });
        try {
          return await withThumbnailRunLimit(() => captureThumbnailOptions(browser as unknown as ThumbnailBrowser, request));
        } finally {
          await browser.close().catch(() => undefined);
        }
      },
      publishFile: async (file) => {
        const id = String(names.length);
        names.push(id);
        return { id, view_url: `local:${id}` };
      },
    },
  );
  for (const file of result.files) fs.writeFileSync(path.join(outDir, file.file_name), Buffer.from(file.data, 'base64'));
  const runMs = Date.now() - started;
  const slug = new URL(url).hostname.split('.')[0];
  fs.writeFileSync(
    path.join(outDir, `${slug}-result.json`),
    JSON.stringify({ ...summary, moved_elements: result.moved_elements, run_ms: runMs }, null, 2) + '\n',
  );
  for (const file of summary.files) {
    console.log(
      `${file.check.ok ? 'ok  ' : 'FAIL'} ${file.file_name} ${file.check.width}x${file.check.height} ${file.check.format} ${file.check.bytes} B q${file.quality}` +
        (file.warnings.length ? ` | ${file.warnings.map((warning) => warning.code).join(', ')}` : ''),
    );
  }
  console.log(`run ${runMs} ms; capture ${summary.capture.duration_ms} ms; hidden overlays ${summary.hidden_overlays.length}; colours ${summary.colours.base} ${summary.colours.accent}`);
  if (summary.files.some((file) => !file.check.ok)) process.exit(1);
} catch (error) {
  if (error instanceof PublishedSiteScreenshotError) {
    console.error(`error ${error.code} (${error.status}): ${error.message} ${JSON.stringify(error.details ?? {})}`);
    process.exit(1);
  }
  throw error;
}
