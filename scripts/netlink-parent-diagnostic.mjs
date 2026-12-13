import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { refusedObservation, sanitizeObservation } from './netlink-parent-observation-policy.mjs';
// Fixed trusted-parent invocation only. Python verifies actual private post-drop
// identity BEFORE opening any route socket. No replay, argv, env query or stdin.
export async function diagnoseParentRoutes() {
  if (arguments.length) return refusedObservation('invalid_input');
  if (process.platform !== 'linux') return refusedObservation('unavailable');
  const uid = process.env.LANGFUSE_OFFLINE_HOST_UID;
  const gid = process.env.LANGFUSE_OFFLINE_HOST_GID;
  const namespace = process.env.LANGFUSE_OFFLINE_HOST_NETNS;
  if (!/^[1-9][0-9]{0,9}$/.test(uid ?? '') || Number(uid) > 0xffffffff
    || !/^[1-9][0-9]{0,9}$/.test(gid ?? '') || Number(gid) > 0xffffffff
    || !/^net:\[[0-9]{1,20}\]$/.test(namespace ?? '')) return refusedObservation('identity');
  try {
    const result = spawnSync('/usr/bin/python3', ['-I', '-S', '-B', fileURLToPath(new URL('./netlink-parent-observer.py', import.meta.url))], {
      env: { PATH: '/usr/bin:/bin', LANGFUSE_OFFLINE_HOST_UID: uid, LANGFUSE_OFFLINE_HOST_GID: gid, LANGFUSE_OFFLINE_HOST_NETNS: namespace },
      stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 4000, killSignal: 'SIGKILL', maxBuffer: 1024,
    });
    if (result.error || result.signal) return refusedObservation(result.error?.code === 'ETIMEDOUT' ? 'timeout' : 'unavailable');
    if (result.stderr || typeof result.stdout !== 'string' || result.stdout.length > 256) return refusedObservation('invalid_input');
    const diagnostic = sanitizeObservation(JSON.parse(result.stdout));
    if (result.status !== (diagnostic.ok ? 0 : 1)) return refusedObservation('invalid_input');
    return diagnostic;
  } catch { return refusedObservation('invalid_input'); }
}
