import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { proveLinuxNetworkIsolation, LinuxIsolationFailure, linuxFailure, linuxDiagnostic, linuxStageFromExit, decodeLinuxDiagnostic } from './langfuse-linux-isolation.mjs';

const safeProof = ({ namespace, ...proof }) => proof;
const environment = () => ({ PATH: process.env.PATH, LANGFUSE_DELIVERY_MODE: 'off',
  LANGFUSE_OFFLINE_HOST_NETNS: process.env.LANGFUSE_OFFLINE_HOST_NETNS,
  LANGFUSE_OFFLINE_HOST_UID: process.env.LANGFUSE_OFFLINE_HOST_UID });
const checkpoint = (stage, commandExit) => console.error(JSON.stringify({ status: 'isolation_checkpoint', stage,
  ...(commandExit === undefined ? {} : { commandExit }) }));
const checked = (stage, action) => { try { return action(); } catch (error) { throw linuxFailure(stage, error); } };

export async function runLinuxEntry(out, command, args, { prove = proveLinuxNetworkIsolation, spawn = spawnSync } = {}) {
  let receipt; let phase = 'entry';
  try {
    checked('receipt_directory', () => mkdirSync(out, { recursive: true }));
    receipt = resolve(out, 'linux-isolation.json');
    if (!/^[1-9][0-9]*$/.test(process.env.LANGFUSE_OFFLINE_HOST_UID ?? '')) throw new LinuxIsolationFailure('setup_identity');
    if (!/^net:\[[0-9]+\]$/.test(process.env.LANGFUSE_OFFLINE_HOST_NETNS ?? '')) throw new LinuxIsolationFailure('setup_namespace');
    if (!command || !process.env.PATH) throw new LinuxIsolationFailure('setup_path');
    phase = 'parent';
    const proof = await prove({ hostNamespace: process.env.LANGFUSE_OFFLINE_HOST_NETNS,
      expectedUid: process.env.LANGFUSE_OFFLINE_HOST_UID, requireHostSeparation: true });
    checkpoint('parent_verified'); phase = 'descendant';
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--probe'], {
      env: environment(), encoding: 'utf8', timeout: 5000, maxBuffer: 8192,
    });
    if (child.error || child.signal) throw linuxFailure(child.error?.code === 'ETIMEDOUT' ? 'descendant_timeout' : 'descendant_spawn', child.error);
    if (child.status !== 0) {
      const diagnostic = decodeLinuxDiagnostic(child.stderr?.trim(), child.status);
      throw new LinuxIsolationFailure(linuxStageFromExit(child.status) ?? 'descendant_protocol', diagnostic?.kind ?? 'unavailable');
    }
    let descendant;
    try { descendant = JSON.parse(child.stdout); } catch { throw new LinuxIsolationFailure('descendant_protocol', 'invalid'); }
    if (descendant.namespace !== proof.namespace || descendant.uid !== proof.uid || descendant.gid !== proof.gid
      || ['unprivileged', 'groupsCleared', 'capabilitiesDropped', 'noNewPrivileges', 'loopbackOnly',
        'routesEmpty', 'hostSeparationChecked', 'privateProcessTree', 'kernelRouteDenied'].some(key => descendant[key] !== true)) throw new LinuxIsolationFailure('descendant_mismatch');
    checkpoint('descendant_verified'); phase = 'receipt';
    checked('receipt_write', () => writeFileSync(receipt, JSON.stringify({ status: 'isolated_unprivileged', ...safeProof(proof), descendantVerified: true }) + '\n', { flag: 'wx' }));
    phase = 'target'; checkpoint('target_started');
    const result = spawn(command, args, { env: environment(), stdio: 'inherit', timeout: 15 * 60_000, killSignal: 'SIGKILL' });
    const status = result.error || result.signal ? 1 : result.status ?? 1;
    phase = 'receipt';
    checked('command_status_write', () => writeFileSync(resolve(out, 'linux-command-status.json'), JSON.stringify({ commandExit: status }) + '\n', { flag: 'wx' }));
    phase = 'target'; checkpoint('target_complete', status);
    if (result.error || result.signal) throw linuxFailure(result.error?.code === 'ETIMEDOUT' ? 'target_timeout' : 'target_spawn', result.error);
    // Preserve ordinary exits; avoid mistaking a target's reserved code for a
    // kernel-proof failure. Its original nonzero exit remains in the receipt.
    return linuxStageFromExit(status) ? 79 : status;
  } catch (error) {
    const diagnostic = linuxDiagnostic(error, phase);
    if (receipt) { try { writeFileSync(receipt, JSON.stringify(diagnostic) + '\n', { flag: 'wx' }); } catch {} }
    console.error(JSON.stringify(diagnostic));
    return diagnostic.stageCode;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--probe') {
    try { console.log(JSON.stringify(await proveLinuxNetworkIsolation({ hostNamespace: process.env.LANGFUSE_OFFLINE_HOST_NETNS,
      expectedUid: process.env.LANGFUSE_OFFLINE_HOST_UID, requireHostSeparation: true }))); }
    catch (error) { const diagnostic = linuxDiagnostic(error, 'probe'); console.error(JSON.stringify(diagnostic)); process.exitCode = diagnostic.stageCode; }
  } else {
    const separator = process.argv.indexOf('--', 3);
    if (!process.argv[2] || separator < 0) { const d = linuxDiagnostic(new LinuxIsolationFailure('setup_path')); console.error(JSON.stringify(d)); process.exitCode = d.stageCode; }
    else process.exitCode = await runLinuxEntry(process.argv[2], process.argv[separator + 1], process.argv.slice(separator + 2));
  }
}
