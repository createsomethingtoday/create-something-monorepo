import { proveLinuxNetworkIsolation, LinuxIsolationFailure, linuxDiagnostic } from './langfuse-linux-isolation.mjs';
import { langfuseBindingFromEnv, verifyLangfuseBinding } from '../packages/mcp-core/src/langfuse-binding.js';
import { statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import childProcess from 'node:child_process';
import dgram from 'node:dgram';
import { runIsolated } from './langfuse-offline.mjs';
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

async function main() {
const args = process.argv.slice(2);
const evidenceIndex = args.indexOf('--evidence');
const evidencePath = evidenceIndex >= 0 ? args[evidenceIndex + 1] : undefined;
if (evidenceIndex >= 0 && (!evidencePath || evidencePath.startsWith('--'))) throw new Error('Evidence path required');
if (evidenceIndex >= 0) args.splice(evidenceIndex, 2);
if (args.some(arg => arg.startsWith('--') && !['--offline', '--live'].includes(arg)) || args.filter(arg => !arg.startsWith('--')).length > 1) throw new Error('Invalid arguments');
const targetArg = args.filter((arg) => arg !== '--offline' && arg !== '--live')[0] ?? 'evals/langfuse/mcp';
const mcpRoot = resolve('evals/langfuse/mcp');
const isMcpTarget = resolve(targetArg) === mcpRoot || resolve(targetArg).startsWith(`${mcpRoot}/`);
if (args.includes('--live') && args.includes('--offline')) throw new Error('Conflicting evaluation modes');
if (!isMcpTarget && !args.includes('--offline')) throw new Error('Only MCP evaluations are active');
const offline = !args.includes('--live');
if (!offline) {
  const binding = langfuseBindingFromEnv(process.env);
  if (!binding) throw new Error('Explicit verified project binding required');
  await verifyLangfuseBinding(binding);
}
if (offline && process.env.LANGFUSE_OFFLINE_SANDBOX !== '1') {
  process.exit(await runIsolated(process.argv.slice(2)));
}
process.env.LANGFUSE_EVAL_MODE = offline ? 'offline' : 'live';
if (offline) {
  if (!(process as any).permission || (process as any).permission.has('child') || (process as any).permission.has('worker')) throw new Error('Offline process isolation required');
  if (process.platform === 'linux') await proveLinuxNetworkIsolation();
  if (process.platform === 'darwin') {
    // A loopback socket cannot reach a provider; EPERM/EACCES establishes the
    // OS denial independently of the JavaScript transport guards below.
    await new Promise<void>((resolveProbe, reject) => {
      const socket = new net.Socket();
      socket.setTimeout(250, () => { socket.destroy(); reject(new Error('OS isolation probe timed out')); });
      socket.once('error', (error: NodeJS.ErrnoException) => {
        socket.destroy();
        if (['EPERM', 'EACCES'].includes(error.code ?? '')) resolveProbe(); else reject(new Error('OS network denial not established'));
      });
      socket.once('connect', () => { socket.destroy(); reject(new Error('OS network denial not established')); });
      socket.connect(9, '127.0.0.1');
    });
  }
  // Offline is a capability boundary: even accidentally configured credentials
  // must not turn a deterministic control into a provider call.
  for (const name of Object.keys(process.env)) {
    if (!['PATH', 'LANGFUSE_EVAL_MODE', 'LANGFUSE_OFFLINE_SANDBOX', 'TSX_DISABLE_CACHE', 'LANGFUSE_OFFLINE_BUILD_DIR', 'LANGFUSE_OFFLINE_DISCOVERED'].includes(name)) delete process.env[name];
  }
  const denied = () => { throw new Error('Network disabled for offline MCP evaluations'); };
  globalThis.fetch = denied;
  net.Socket.prototype.connect = denied as typeof net.Socket.prototype.connect;
  dgram.createSocket = denied as typeof dgram.createSocket;
  for (const key of ['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync', 'fork'] as const) {
    (childProcess as any)[key] = () => { throw new Error('Subprocess disabled for offline MCP evaluations'); };
  }
  syncBuiltinESMExports();
}
const caseRows: unknown[] = [];
const deliveryProofs: unknown[] = [];
function captureCases(write: (...values: unknown[]) => void) {
  return (...values: unknown[]) => {
    for (const value of values) {
      if (typeof value !== 'string') continue;
      try {
        const row = JSON.parse(value);
        if (row.langfuseDeliveryProof) deliveryProofs.push(row.langfuseDeliveryProof);
        if (typeof row.eval === 'string' && Number.isInteger(row.case)) caseRows.push(row);
      } catch { /* Human diagnostics remain in the raw log. */ }
    }
    write(...values);
  };
}
console.log = captureCases(console.log);
console.error = captureCases(console.error);
const target = resolve(process.cwd(), targetArg);
const discovered: string[] = offline && process.env.LANGFUSE_OFFLINE_DISCOVERED
  ? JSON.parse(process.env.LANGFUSE_OFFLINE_DISCOVERED) : await collectEvalFiles(target);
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
  await import(pathToFileURL(offline && process.env.LANGFUSE_OFFLINE_BUILD_DIR
    ? resolve(process.env.LANGFUSE_OFFLINE_BUILD_DIR, file.replace(`${process.cwd()}/`, '').replace(/\.ts$/, '.js')) : file).href);
}

const results = await waitForLangfuseEvals();
if (evidencePath) writeFileSync(evidencePath, JSON.stringify({
  version: 1, mode: offline ? 'offline' : 'live',
  files: files.map((file) => file.replace(`${process.cwd()}/`, '')),
  suites: results, cases: caseRows, deliveryProofs, excluded, coverage: classifyCases(caseRows),
}) + '\n', { flag: 'wx' });
const failed = results.reduce((sum, result) => sum + result.failed, 0);

console.log(
  JSON.stringify(
    {
      langfuseEvalRun: {
        files: files.length,
        suites: results.length,
        failed,
        skipped: results.reduce((sum, result) => sum + result.skipped, 0),
        coverage: classifyCases(caseRows),
        excluded: excluded.length,
        emittedToLangfuse: results.length > 0 && results.every((result) => result.emittedToLangfuse),
      },
    },
  ),
);

if (failed > 0 || results.length !== files.length) {
  process.exitCode = 1;
}

}
try { await main(); } catch (error) {
  // Retain only an error code; import/transport errors can contain credentials.
  const args = process.argv.slice(2);
  const index = args.indexOf('--evidence');
  if (index >= 0 && args[index + 1] && !args[index + 1].startsWith('--')) {
    try { writeFileSync(args[index + 1], JSON.stringify({ version: 1, mode: args.includes('--live') ? 'live' : 'offline', failed: true, reason: 'runner_setup_or_import_failed' }) + '\n', { flag: 'wx' }); } catch { /* Shell status receipt remains available if storage failed. */ }
  }
  const diagnostic = error instanceof LinuxIsolationFailure ? linuxDiagnostic(error, 'evaluator') : undefined;
  if (diagnostic) console.error(JSON.stringify(diagnostic));
  console.error(JSON.stringify({ langfuseEvalError: 'runner_setup_or_import_failed' }));
  process.exitCode = diagnostic?.stageCode ?? 1;
}
