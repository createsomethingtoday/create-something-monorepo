#!/usr/bin/env node
// Post one transcript file to the Worker's manual entry point. See README "Manual ingest".
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const USAGE = `Usage:
  SYNC_API_KEY=... node scripts/manual-ingest.mjs --url <worker origin> --file <transcript.vtt> \\
    --title "<meeting title>" --start <UTC instant> --source-url <https link> [--dry-run] [--wait]

The worker origin can also come from ZOOM_TRANSCRIPT_SYNC_URL. The key is read
from the environment only, so it stays out of the shell history.`;
const MAX_BYTES = 1024 * 1024;

function fail(message) { console.error(message); process.exit(1); }

const { values } = parseArgs({ options: {
  url: { type: 'string' }, file: { type: 'string' }, title: { type: 'string' }, start: { type: 'string' },
  'source-url': { type: 'string' }, 'dry-run': { type: 'boolean' }, wait: { type: 'boolean' }, help: { type: 'boolean' },
} });
if (values.help) { console.log(USAGE); process.exit(0); }
const origin = (values.url ?? process.env.ZOOM_TRANSCRIPT_SYNC_URL ?? '').replace(/\/+$/, '');
// The key travels in a header. Send it over TLS only, except to a local test server.
if (origin && !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(origin)) fail('--url must be an https origin.');
for (const [name, value] of [['--url', origin], ['--file', values.file], ['--title', values.title],
  ['--start', values.start], ['--source-url', values['source-url']]]) {
  if (!value) fail(`${name} is required.\n\n${USAGE}`);
}

const bytes = readFileSync(values.file);
if (bytes.byteLength > MAX_BYTES) fail(`${values.file} is ${bytes.byteLength} bytes; the manual budget is ${MAX_BYTES}.`);
// Fatal decoding: a file that is not UTF-8 text stops here. The BOM, if any, is kept.
const transcript = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
const body = { title: values.title, startTime: values.start, sourceUrl: values['source-url'], transcript };

if (values['dry-run']) {
  console.log(JSON.stringify({ post: `${origin}/manual`, ...body, transcript: `<${bytes.byteLength} bytes from ${values.file}>` }, null, 2));
  process.exit(0);
}
const key = process.env.SYNC_API_KEY?.trim();
if (!key) fail('SYNC_API_KEY is not set in the environment.');
const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

const response = await fetch(`${origin}/manual`, { method: 'POST', headers, body: JSON.stringify(body) });
const result = await response.json().catch(() => ({ ok: false, error: `HTTP ${response.status}` }));
if (!response.ok || !result.ok) fail(`Refused (${response.status}): ${result.error ?? 'unknown error'}`);
console.log(`Accepted and queued. dedupKey: ${result.dedupKey}`);
console.log(`Replay, if a delivery is lost: POST ${origin}${result.replayPath}`);
if (!values.wait) process.exit(0);

// The consumer normally finishes within a minute. Queue retries can take longer.
const deadline = Date.now() + 5 * 60_000;
while (Date.now() < deadline) {
  await new Promise(resolve => setTimeout(resolve, 5000));
  const status = await fetch(`${origin}/status?limit=100`, { headers });
  if (!status.ok) fail(`Status check failed (${status.status}).`);
  const row = (await status.json()).ledger?.find(entry => entry.dedup_key === result.dedupKey);
  if (row?.status === 'synced') { console.log(`Synced: ${row.notion_page_url}`); process.exit(0); }
  if (row?.status === 'failed') fail(`Failed: ${row.last_error}`);
}
fail('Still not synced after 5 minutes. Check GET /status for the ledger row.');
