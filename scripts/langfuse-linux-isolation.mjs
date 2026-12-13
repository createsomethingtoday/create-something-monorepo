import { readFileSync, readlinkSync } from 'node:fs';
import net from 'node:net';

export const LINUX_ISOLATION_READS = Object.freeze([
  '/proc/self/status', '/proc/self/net/dev', '/proc/self/net/route', '/proc/self/ns/net',
  '/proc/1/status', '/proc/1/ns/net',
]);
const denied = () => { throw new Error('Linux isolation requirements not satisfied'); };

// Pure validation is also exercised with explicitly labelled synthetic proc fixtures.
export function validateLinuxIsolation(snapshot, { hostNamespace, expectedUid, requireHostSeparation = false } = {}) {
  const validateProcess = (status, uid, euid, gid, egid) => {
    const fields = Object.fromEntries(status.split('\n').filter(line => line.includes(':')).map(line => {
      const colon = line.indexOf(':'); return [line.slice(0, colon), line.slice(colon + 1).trim()];
    }));
    const ids = name => fields[name]?.split(/\s+/).map(Number);
    const uids = ids('Uid'); const gids = ids('Gid');
    if (!uids || !gids || uids.length !== 4 || gids.length !== 4
      || !Number.isSafeInteger(uid) || uid <= 0 || euid !== uid
      || !Number.isSafeInteger(gid) || gid <= 0 || egid !== gid
      || !uids.every(id => id === uid) || !gids.every(id => id === gid)
      || fields.Groups !== '' || fields.NoNewPrivs !== '1') denied();
    for (const name of ['CapInh', 'CapPrm', 'CapEff', 'CapBnd', 'CapAmb']) {
      if (!/^[0-9a-f]{8,16}$/i.test(fields[name] ?? '') || BigInt('0x' + fields[name]) !== 0n) denied();
    }
  };
  validateProcess(snapshot.status, snapshot.uid, snapshot.euid, snapshot.gid, snapshot.egid);
  if (expectedUid !== undefined && snapshot.uid !== Number(expectedUid)) denied();
  // PID 1 must be the same dropped-privilege owner in this private process tree,
  // never host root. This remains verifiable after child environments are scrubbed.
  validateProcess(snapshot.initStatus, snapshot.uid, snapshot.uid, snapshot.gid, snapshot.gid);
  if (snapshot.initNamespace !== snapshot.namespace) denied();
  if (!/^net:\[[0-9]+\]$/.test(snapshot.namespace)) denied();
  if (requireHostSeparation && !hostNamespace) denied();
  if (hostNamespace && (!/^net:\[[0-9]+\]$/.test(hostNamespace) || hostNamespace === snapshot.namespace)) denied();
  const devices = snapshot.devices.trimEnd().split('\n').slice(2).filter(line => line.trim()).map(line => line.split(':')[0].trim());
  if (devices.length !== 1 || devices[0] !== 'lo') denied();
  const routes = snapshot.routes.trim().split('\n');
  if (!routes[0]?.startsWith('Iface') || routes.slice(1).some(line => line.trim())) denied();
  return { uid: snapshot.uid, gid: snapshot.gid, unprivileged: true, groupsCleared: true,
    capabilitiesDropped: true, noNewPrivileges: true, loopbackOnly: true, routesEmpty: true,
    hostSeparationChecked: Boolean(hostNamespace), privateProcessTree: true, namespace: snapshot.namespace };
}

export function assertLinuxIsolation(options = {}) {
  if (process.platform !== 'linux') denied();
  try {
    return validateLinuxIsolation({ status: readFileSync('/proc/self/status', 'utf8'),
      devices: readFileSync('/proc/self/net/dev', 'utf8'), routes: readFileSync('/proc/self/net/route', 'utf8'),
      namespace: readlinkSync('/proc/self/ns/net'), initStatus: readFileSync('/proc/1/status', 'utf8'),
      initNamespace: readlinkSync('/proc/1/ns/net'), uid: process.getuid(), euid: process.geteuid(),
      gid: process.getgid(), egid: process.getegid() }, options);
  } catch { denied(); }
}

export async function proveLinuxNetworkIsolation(options = {}) {
  const proof = assertLinuxIsolation(options);
  // Only after real proc state proves no non-loopback interface or route exists:
  // a TEST-NET destination cannot leave this namespace and must fail in-kernel.
  await new Promise((accept, reject) => {
    const socket = new net.Socket();
    socket.setTimeout(250, () => { socket.destroy(); reject(new Error('Linux route denial not established')); });
    socket.once('connect', () => { socket.destroy(); reject(new Error('Linux route denial not established')); });
    socket.once('error', error => {
      socket.destroy();
      if (['ENETUNREACH', 'EHOSTUNREACH', 'EPERM', 'EACCES'].includes(error.code)) accept();
      else reject(new Error('Linux route denial not established'));
    });
    socket.connect(9, '192.0.2.1');
  });
  return { ...proof, kernelRouteDenied: true };
}
