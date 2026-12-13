import { readFileSync, readlinkSync } from 'node:fs';
import net from 'node:net';

export const LINUX_ISOLATION_READS = Object.freeze([
  '/proc/self/status', '/proc/self/net/dev', '/proc/self/net/route', '/proc/self/ns/net',
  '/proc/1/status', '/proc/1/ns/net',
]);
// Append-only fixed public protocol; existing numeric assignments must not move. Never derive a diagnostic from an error message, path,
// proc contents, environment value, or child stdout/stderr.
const stages = ['platform', 'setup_identity', 'setup_namespace', 'setup_path',
  'self_status_read', 'self_namespace_read', 'proc_view', 'self_identity', 'self_groups',
  'self_no_new_privileges', 'self_capabilities', 'pid1_status_read', 'pid1_namespace_read',
  'pid1_identity', 'pid1_groups', 'pid1_no_new_privileges', 'pid1_capabilities',
  'pid1_namespace_match', 'host_namespace', 'interfaces_read', 'interfaces', 'routes_read',
  'routes', 'kernel_route', 'descendant_spawn', 'descendant_timeout', 'descendant_protocol',
  'descendant_mismatch', 'receipt_directory', 'receipt_write', 'target_spawn', 'target_timeout',
  'command_status_write', 'unclassified_guard'];
export const LINUX_STAGE_CODES = Object.freeze(Object.fromEntries([
  ['target_reserved_exit', 79], ...stages.map((stage, index) => [stage, index + 80]),
]));
const kinds = new Set(['rejected', 'permission', 'node_permission', 'missing', 'timeout', 'unavailable', 'invalid', 'conflict']);
const phases = new Set(['entry', 'parent', 'descendant', 'probe', 'receipt', 'target', 'evaluator']);
export class LinuxIsolationFailure extends Error {
  constructor(stage, kind = 'rejected') {
    super('Linux isolation requirements not satisfied');
    this.stage = Object.hasOwn(LINUX_STAGE_CODES, stage) ? stage : 'unclassified_guard';
    this.kind = kinds.has(kind) ? kind : 'unavailable';
    this.exitCode = LINUX_STAGE_CODES[this.stage];
  }
}
export function linuxFailure(stage, error) {
  const code = error?.code;
  const kind = ['EACCES', 'EPERM'].includes(code) ? 'permission' : code === 'ERR_ACCESS_DENIED' ? 'node_permission'
    : ['ENOENT', 'ENOTDIR'].includes(code) ? 'missing' : ['EEXIST', 'EISDIR'].includes(code) ? 'conflict' : code === 'ETIMEDOUT' ? 'timeout' : 'unavailable';
  return new LinuxIsolationFailure(stage, kind);
}
export function linuxDiagnostic(error, phase = 'entry') {
  const failure = error instanceof LinuxIsolationFailure ? new LinuxIsolationFailure(error.stage, error.kind)
    : new LinuxIsolationFailure('unclassified_guard', 'unavailable');
  return { status: 'isolation_failed', phase: phases.has(phase) ? phase : 'entry',
    stage: failure.stage, kind: failure.kind, stageCode: failure.exitCode };
}
export function decodeLinuxDiagnostic(text, expectedCode) {
  if (typeof text !== 'string' || text.length > 512) return null;
  try {
    const row = JSON.parse(text);
    if (row?.status !== 'isolation_failed' || !Object.hasOwn(LINUX_STAGE_CODES, row.stage)
      || !kinds.has(row.kind) || !phases.has(row.phase) || row.stageCode !== expectedCode
      || LINUX_STAGE_CODES[row.stage] !== expectedCode
      || Object.keys(row).sort().join(',') !== 'kind,phase,stage,stageCode,status') return null;
    return linuxDiagnostic(new LinuxIsolationFailure(row.stage, row.kind), row.phase);
  } catch { return null; }
}
export function linuxStageFromExit(code) { return Object.keys(LINUX_STAGE_CODES).find(stage => LINUX_STAGE_CODES[stage] === code); }
const denied = stage => { throw new LinuxIsolationFailure(stage); };
const fieldsOf = status => Object.fromEntries(String(status).split('\n').filter(line => line.includes(':')).map(line => {
  const colon = line.indexOf(':'); return [line.slice(0, colon), line.slice(colon + 1).trim()];
}));
const checkPid = (status, pid) => {
  if (!Number.isSafeInteger(pid) || pid <= 0 || fieldsOf(status).Pid !== String(pid)) denied('proc_view');
};

export function validateLinuxIsolation(snapshot, { hostNamespace, expectedUid, requireHostSeparation = false } = {}) {
  checkPid(snapshot.status, snapshot.pid);
  checkPid(snapshot.initStatus, 1);
  const validateProcess = (status, uid, euid, gid, egid, prefix) => {
    const fields = fieldsOf(status);
    const ids = name => fields[name]?.split(/\s+/).map(Number);
    const uids = ids('Uid'); const gids = ids('Gid');
    if (!uids || !gids || uids.length !== 4 || gids.length !== 4
      || !Number.isSafeInteger(uid) || uid <= 0 || euid !== uid
      || !Number.isSafeInteger(gid) || gid <= 0 || egid !== gid
      || !uids.every(id => id === uid) || !gids.every(id => id === gid)) denied(prefix + '_identity');
    if (fields.Groups !== '') denied(prefix + '_groups');
    if (fields.NoNewPrivs !== '1') denied(prefix + '_no_new_privileges');
    for (const name of ['CapInh', 'CapPrm', 'CapEff', 'CapBnd', 'CapAmb']) {
      if (!/^[0-9a-f]{8,16}$/i.test(fields[name] ?? '') || BigInt('0x' + fields[name]) !== 0n) denied(prefix + '_capabilities');
    }
  };
  validateProcess(snapshot.status, snapshot.uid, snapshot.euid, snapshot.gid, snapshot.egid, 'self');
  if (expectedUid !== undefined && snapshot.uid !== Number(expectedUid)) denied('self_identity');
  validateProcess(snapshot.initStatus, snapshot.uid, snapshot.uid, snapshot.gid, snapshot.gid, 'pid1');
  if (snapshot.initNamespace !== snapshot.namespace) denied('pid1_namespace_match');
  if (!/^net:\[[0-9]+\]$/.test(snapshot.namespace)) denied('host_namespace');
  if (requireHostSeparation && !hostNamespace) denied('host_namespace');
  if (hostNamespace && (!/^net:\[[0-9]+\]$/.test(hostNamespace) || hostNamespace === snapshot.namespace)) denied('host_namespace');
  const devices = snapshot.devices.trimEnd().split('\n').slice(2).filter(line => line.trim()).map(line => line.split(':')[0].trim());
  if (devices.length !== 1 || devices[0] !== 'lo') denied('interfaces');
  const routes = snapshot.routes.trim().split('\n');
  if (!routes[0]?.startsWith('Iface') || routes.slice(1).some(line => line.trim())) denied('routes');
  return { uid: snapshot.uid, gid: snapshot.gid, unprivileged: true, groupsCleared: true,
    capabilitiesDropped: true, noNewPrivileges: true, loopbackOnly: true, routesEmpty: true,
    hostSeparationChecked: Boolean(hostNamespace), privateProcessTree: true, namespace: snapshot.namespace };
}

export function assertLinuxIsolation(options = {}) {
  if (process.platform !== 'linux') denied('platform');
  const read = (stage, operation) => { try { return operation(); } catch (error) { throw linuxFailure(stage, error); } };
  const status = read('self_status_read', () => readFileSync('/proc/self/status', 'utf8'));
  checkPid(status, process.pid);
  const namespace = read('self_namespace_read', () => readlinkSync('/proc/self/ns/net'));
  // When getpid() AND the proc view identify this process as PID 1, these are
  // the same kernel task. Reuse its own proof instead of a redundant proc alias.
  // Descendants still must read and validate the actual PID-1 status/namespace.
  const initStatus = process.pid === 1 ? status : read('pid1_status_read', () => readFileSync('/proc/1/status', 'utf8'));
  const initNamespace = process.pid === 1 ? namespace : read('pid1_namespace_read', () => readlinkSync('/proc/1/ns/net'));
  return validateLinuxIsolation({ status, namespace, initStatus, initNamespace, pid: process.pid,
    devices: read('interfaces_read', () => readFileSync('/proc/self/net/dev', 'utf8')),
    routes: read('routes_read', () => readFileSync('/proc/self/net/route', 'utf8')),
    uid: process.getuid(), euid: process.geteuid(), gid: process.getgid(), egid: process.getegid() }, options);
}

export async function proveLinuxNetworkIsolation(options = {}) {
  const proof = assertLinuxIsolation(options);
  await new Promise((accept, reject) => {
    const socket = new net.Socket();
    const fail = kind => { socket.destroy(); reject(new LinuxIsolationFailure('kernel_route', kind)); };
    socket.setTimeout(250, () => fail('timeout'));
    socket.once('connect', () => fail('rejected'));
    socket.once('error', error => {
      socket.destroy();
      if (['ENETUNREACH', 'EHOSTUNREACH', 'EPERM', 'EACCES'].includes(error.code)) accept(); else fail('rejected');
    });
    try { socket.connect(9, '192.0.2.1'); }
    catch (error) { socket.destroy(); reject(linuxFailure('kernel_route', error)); }
  });
  return { ...proof, kernelRouteDenied: true };
}
