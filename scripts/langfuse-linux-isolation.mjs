import { readFileSync, readlinkSync } from 'node:fs';
import net from 'node:net';

export const LINUX_ISOLATION_READS = Object.freeze([
  '/proc/self/status', '/proc/self/net/dev', '/proc/self/net/route', '/proc/self/net/ipv6_route', '/proc/self/ns/net',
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
const kinds = new Set(['rejected', 'permission', 'node_permission', 'missing', 'timeout', 'unavailable', 'invalid', 'conflict', 'interface_format', 'ipv4_header', 'ipv4_empty', 'ipv4_header_blank', 'ipv4_header_columns', 'ipv4_header_order', 'ipv4_header_fields', 'ipv4_format', 'ipv4_route_present', 'ipv6_format', 'ipv6_route_present']);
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

// Parse only the fixed proc layouts; never retain or emit a table or a row.
function validateNetworkTables({ devices, routes, ipv6Routes }) {
  const reject = (stage, kind) => { throw new LinuxIsolationFailure(stage, kind); };
  const lines = (text, stage, kind) => {
    if (typeof text !== 'string' || text.length > 65_536 || /[^\x20-\x7e\t\n]/.test(text)) reject(stage, kind);
    const rows = text.split('\n');
    if (rows.at(-1) === '') rows.pop();
    return rows;
  };
  const columns = line => line.trim().split(/[ \t]+/);
  const dev = lines(devices, 'interfaces', 'interface_format');
  const compact = line => line?.replace(/[ \t]/g, '');
  if (dev.length !== 3 || compact(dev[0]) !== 'Inter-|Receive|Transmit'
    || compact(dev[1]) !== 'face|bytespacketserrsdropfifoframecompressedmulticast|bytespacketserrsdropfifocollscarriercompressed') reject('interfaces', 'interface_format');
  const row = dev[2].match(/^[ \t]*lo:[ \t]+([0-9 \t]+)$/);
  const counters = row ? columns(row[1]) : [];
  if (counters.length !== 16 || counters.some(value => !/^[0-9]{1,20}$/.test(value) || BigInt(value) > 0xffffffffffffffffn)) reject('interfaces', 'interface_format');

  const v4 = lines(routes, 'routes', 'ipv4_format');
  const header = 'Iface Destination Gateway Flags RefCnt Use Metric Mask MTU Window IRTT';
  // Diagnostics refine refusals only; no alternative header or empty read is
  // accepted, and no table content is carried into the fixed error record.
  if (!v4.length) reject('routes', 'ipv4_empty');
  if (!v4[0].trim()) reject('routes', 'ipv4_header_blank');
  const names = columns(v4[0]);
  const expected = header.split(' ');
  if (names.length !== expected.length) reject('routes', 'ipv4_header_columns');
  if (names.join(' ') !== header) {
    const reordered = new Set(names).size === expected.length && names.every(name => expected.includes(name));
    reject('routes', reordered ? 'ipv4_header_order' : 'ipv4_header_fields');
  }
  for (const route of v4.slice(1)) {
    const fields = columns(route);
    if (fields.length !== 11 || !/^[a-zA-Z0-9_.:*\-]+$/.test(fields[0])
      || !fields.slice(1, 3).every(value => /^[0-9a-fA-F]{8}$/.test(value))
      || !/^[0-9a-fA-F]{4}$/.test(fields[3]) || !/^[0-9a-fA-F]{8}$/.test(fields[7])
      || ![4,5,6,8,9,10].every(index => /^[0-9]+$/.test(fields[index]))) reject('routes', 'ipv4_format');
    reject('routes', 'ipv4_route_present'); // Even local/reject IPv4 routes are refused.
  }

  // IPv6 proc has no header. New namespaces may contain one null reject entry
  // per FIB table; it cannot forward. Admit only that exact kernel sentinel.
  for (const route of lines(ipv6Routes, 'routes', 'ipv6_format')) {
    const fields = columns(route);
    if (fields.length !== 10 || ![0,2,4].every(index => /^[0-9a-fA-F]{32}$/.test(fields[index]))
      || ![1,3].every(index => /^[0-9a-fA-F]{2}$/.test(fields[index]) && parseInt(fields[index],16) <= 128)
      || ![5,6,7,8].every(index => /^[0-9a-fA-F]{8}$/.test(fields[index]))
      || !/^[a-zA-Z0-9_.:*\-]+$/.test(fields[9])) reject('routes', 'ipv6_format');
    if (![0,2,4].every(index => fields[index] === '0'.repeat(32)) || fields[1] !== '00' || fields[3] !== '00'
      || fields[5].toLowerCase() !== 'ffffffff' || parseInt(fields[6],16) < 1 || fields[7] !== '00000000'
      || fields[8] !== '00200200' || fields[9] !== 'lo') reject('routes', 'ipv6_route_present');
  }
}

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
  validateNetworkTables(snapshot);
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
    ipv6Routes: read('routes_read', () => readFileSync('/proc/self/net/ipv6_route', 'utf8')),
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
