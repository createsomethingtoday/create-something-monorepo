import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { proveLinuxNetworkIsolation } from './langfuse-linux-isolation.mjs';

const safeProof = ({ namespace, ...proof }) => proof;
const environment = () => ({ PATH: process.env.PATH, LANGFUSE_DELIVERY_MODE: 'off',
  LANGFUSE_OFFLINE_HOST_NETNS: process.env.LANGFUSE_OFFLINE_HOST_NETNS,
  LANGFUSE_OFFLINE_HOST_UID: process.env.LANGFUSE_OFFLINE_HOST_UID });

// This module is invoked only AFTER system setpriv has dropped all privilege.
// The root namespace setup is deliberately not a repository-owned executable.
export async function runLinuxEntry(out, command, args, {
  prove = proveLinuxNetworkIsolation,
  spawn = spawnSync,
} = {}) {
  mkdirSync(out, { recursive: true });
  const receipt = resolve(out, 'linux-isolation.json');
  try {
    if (!command || !process.env.LANGFUSE_OFFLINE_HOST_UID) throw new Error();
    const proof = await prove({ hostNamespace: process.env.LANGFUSE_OFFLINE_HOST_NETNS,
      expectedUid: process.env.LANGFUSE_OFFLINE_HOST_UID, requireHostSeparation: true });
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--probe'], {
      env: environment(), encoding: 'utf8', timeout: 5000, maxBuffer: 8192,
    });
    if (child.error || child.signal || child.status !== 0) throw new Error();
    const descendant = JSON.parse(child.stdout);
    if (descendant.namespace !== proof.namespace || descendant.uid !== proof.uid || descendant.gid !== proof.gid
      || ['unprivileged', 'groupsCleared', 'capabilitiesDropped', 'noNewPrivileges', 'loopbackOnly',
        'routesEmpty', 'hostSeparationChecked', 'privateProcessTree', 'kernelRouteDenied'].some(key => descendant[key] !== true)) throw new Error();
    writeFileSync(receipt, JSON.stringify({ status: 'isolated_unprivileged', ...safeProof(proof), descendantVerified: true }) + '\n', { flag: 'wx' });
    const result = spawn(command, args, { env: environment(), stdio: 'inherit', timeout: 15 * 60_000, killSignal: 'SIGKILL' });
    const status = result.error || result.signal ? 1 : result.status ?? 1;
    writeFileSync(resolve(out, 'linux-command-status.json'), JSON.stringify({ commandExit: status }) + '\n', { flag: 'wx' });
    return status;
  } catch {
    try { writeFileSync(receipt, JSON.stringify({ status: 'isolation_failed', reason: 'linux_isolation_requirements_not_satisfied' }) + '\n', { flag: 'wx' }); } catch {}
    console.error('Linux isolated execution refused');
    return 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--probe') {
    try { console.log(JSON.stringify(await proveLinuxNetworkIsolation({ hostNamespace: process.env.LANGFUSE_OFFLINE_HOST_NETNS,
      expectedUid: process.env.LANGFUSE_OFFLINE_HOST_UID, requireHostSeparation: true }))); }
    catch { console.error('Linux descendant isolation refused'); process.exitCode = 1; }
  } else {
    const separator = process.argv.indexOf('--', 3);
    if (!process.argv[2] || separator < 0) { console.error('Linux isolated execution requires an output and command'); process.exitCode = 1; }
    else process.exitCode = await runLinuxEntry(process.argv[2], process.argv[separator + 1], process.argv.slice(separator + 2));
  }
}
