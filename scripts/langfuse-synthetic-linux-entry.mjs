import { pathToFileURL } from 'node:url';
import { runLinuxEntry } from './langfuse-linux-entry.mjs';
import { proveLinuxNetworkIsolation } from './langfuse-linux-isolation.mjs';
import { diagnoseParentRoutes } from './netlink-parent-diagnostic.mjs';
import { parentObservationProof } from './netlink-parent-observation-policy.mjs';
// Finite synthetic roles only, no arbitrary target/query/replay command.
export async function runSyntheticParent(role, out, {
  run = runLinuxEntry, prove = proveLinuxNetworkIsolation, observe = diagnoseParentRoutes,
  emit = row => console.error(JSON.stringify({ status: 'parent_observation', phase: 'parent', stage: 'netlink', kind: row.reason, ok: row.ok, cleanupOk: row.cleanupOk })),
} = {}) {
  if ((role !== 'controls' && role !== 'scanner') || (role === 'controls' && out !== 'langfuse-synthetic-artifacts')
    || (role === 'scanner' && !/^\/tmp\/cre2755-scanner\.[A-Za-z0-9]{10}$/.test(out ?? ''))) return 1;
  return run(out, role === 'controls' ? '/bin/bash' : process.execPath,
    role === 'controls' ? ['scripts/langfuse-mcp-synthetic-ci.sh', out]
      : ['scripts/langfuse-mcp-synthetic-safety.mjs', 'langfuse-synthetic-artifacts'],
    { prove: parentObservationProof(prove, observe, emit) });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = process.argv.length === 4 ? await runSyntheticParent(process.argv[2], process.argv[3]) : 1; }
  catch { console.error('Synthetic parent refused'); process.exitCode = 1; }
}
