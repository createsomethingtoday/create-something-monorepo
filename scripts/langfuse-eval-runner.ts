import { statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { syncBuiltinESMExports } from 'node:module';
import { readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { expectedManifest } from './langfuse-mcp-manifest.mjs';
import { classifyCases } from './langfuse-mcp-evidence.mjs';
import { waitForLangfuseEvals } from '../evals/langfuse/harness.js';

async function collectEvalFiles(path: string): Promise<string[]> {
  const stat = statSync(path);
  if (stat.isFile()) {
    return path.endsWith('.eval.ts') ? [path] : [];
  }

  const entries = await readdir(path, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const child = resolve(path, entry.name);
      if (entry.isDirectory()) return collectEvalFiles(child);
      if (entry.isFile() && entry.name.endsWith('.eval.ts')) return Promise.resolve([child]);
      return Promise.resolve([]);
    }),
  );
  return nested.flat().sort();
}

const args = process.argv.slice(2);
const evidenceIndex = args.indexOf('--evidence');
const evidencePath = evidenceIndex >= 0 ? args[evidenceIndex + 1] : undefined;
if (evidenceIndex >= 0) args.splice(evidenceIndex, 2);
const targetArg = args.filter((arg) => arg !== '--offline' && arg !== '--live')[0] ?? 'evals/langfuse';
const mcpRoot = resolve('evals/langfuse/mcp');
const isMcpTarget = resolve(targetArg) === mcpRoot || resolve(targetArg).startsWith(`${mcpRoot}/`);
const offline = args.includes('--offline') || (!args.includes('--live') && isMcpTarget);
if (offline) {
  // Offline is a capability boundary: even accidentally configured credentials
  // must not turn a deterministic control into a provider call.
  delete process.env.LANGFUSE_PUBLIC_KEY;
  delete process.env.LANGFUSE_SECRET_KEY;
  const denied = () => { throw new Error('Network disabled for offline MCP evaluations'); };
  globalThis.fetch = denied;
  net.Socket.prototype.connect = denied as typeof net.Socket.prototype.connect;
  syncBuiltinESMExports();
}
const caseRows: unknown[] = [];
function captureCases(write: (...values: unknown[]) => void) {
  return (...values: unknown[]) => {
    for (const value of values) {
      if (typeof value !== 'string') continue;
      try {
        const row = JSON.parse(value);
        if (typeof row.eval === 'string' && Number.isInteger(row.case)) caseRows.push(row);
      } catch { /* Human diagnostics remain in the raw log. */ }
    }
    write(...values);
  };
}
console.log = captureCases(console.log);
console.error = captureCases(console.error);
const target = resolve(process.cwd(), targetArg);
const discovered = await collectEvalFiles(target);
const plan = offline ? expectedManifest(targetArg) : null;
const offlineFiles = new Set(plan?.selected.map((entry) => resolve(entry.file)) ?? []);
const files = offline ? discovered.filter((file) => offlineFiles.has(file)) : discovered;
if (plan) {
  const expected = [...plan.selected, ...plan.excluded].map((entry) => resolve(entry.file));
  if (discovered.length !== expected.length || discovered.some((file) => !expected.includes(file))) {
    throw new Error('Discovered MCP evaluators differ from committed manifest');
  }
}
const excluded = discovered.filter((file) => !files.includes(file)).map((file) => ({
  file: file.replace(`${process.cwd()}/`, ''), status: 'live_disabled',
  reason: 'Live provider execution disabled by explicit offline mode; prerequisites not probed',
}));
for (const row of excluded) console.log(JSON.stringify({ langfuseEvalExcluded: row }));

if (files.length === 0) {
  console.error(`No Langfuse eval files found at ${targetArg}`);
  process.exit(1);
}

console.log(JSON.stringify({ langfuseEvalFiles: files.map((file) => file.replace(`${process.cwd()}/`, '')) }));

for (const file of files) {
  await import(pathToFileURL(file).href);
}

const results = await waitForLangfuseEvals();
if (evidencePath) writeFileSync(evidencePath, JSON.stringify({
  version: 1, mode: offline ? 'offline' : 'live',
  files: files.map((file) => file.replace(`${process.cwd()}/`, '')),
  suites: results, cases: caseRows, excluded, coverage: classifyCases(caseRows),
}) + '\n');
const failed = results.reduce((sum, result) => sum + result.failed, 0);

console.log(
  JSON.stringify(
    {
      langfuseEvalRun: {
        files: files.length,
        suites: results.length,
        failed,
        coverage: classifyCases(caseRows),
        excluded: excluded.length,
        emittedToLangfuse: results.some((result) => result.emittedToLangfuse),
      },
    },
    null,
    2,
  ),
);

if (failed > 0) {
  process.exitCode = 1;
}
