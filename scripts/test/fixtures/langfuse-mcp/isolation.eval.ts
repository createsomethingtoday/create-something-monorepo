import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { createSocket } from 'node:dgram';
import { readOptionalEnvOrInfisicalSecret } from '../../../../evals/langfuse/mcp/shared.js';
import { Eval } from '../../../../evals/langfuse/harness.js';
Eval('synthetic-mcp-ci', {
  experimentName: 'offline-isolation-contract', data: [{ input: 'synthetic' }],
  task: () => {
    const checks = { secrets: !process.env.LANGFUSE_PUBLIC_KEY && !process.env.SYNTHETIC_SECRET_CANARY,
      subprocess: false, worker: false, secretResolver: false, datagram: false, secretFile: false,
      nativePermissions: process.permission?.has('child') === false && process.permission?.has('worker') === false };
    try { spawnSync(process.execPath, ['-e', 'process.exit(0)']); } catch { checks.subprocess = true; }
    try { new Worker('process.exit(0)', { eval: true }); } catch { checks.worker = true; }
    try { readOptionalEnvOrInfisicalSecret('SYNTHETIC_MISSING_SECRET'); } catch { checks.secretResolver = true; }
    try { readFileSync('scripts/test/fixtures/langfuse-mcp/.env.cre2755-synthetic'); } catch (error: any) { checks.secretFile = ['EPERM', 'EACCES', 'ERR_ACCESS_DENIED'].includes(error.code); }
    try { createSocket('udp4'); } catch { checks.datagram = true; }
    return checks;
  },
  scores: [({ output }) => ({ name: 'all-capabilities-denied', score: Object.values(output).every(Boolean) })],
});
