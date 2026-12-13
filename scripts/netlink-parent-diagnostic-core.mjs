import { buildRouteDumpRequests, validateEmptyRouteTranscript } from './netlink-empty-validator.mjs';

// Internal fake-IO orchestration seam, intentionally not imported by the closed
// production entry, runtime or CI. Supplied identity/recvmsg metadata is not OS
// evidence. No socket, host observer, clock or timer implementation exists here.
const METHODS = ['byteOrder', 'identity', 'now', 'nextSequence', 'open', 'send', 'receive', 'peek', 'close', 'armTimeout'];
const ID_KEYS = ['pid', 'procPid', 'pid1ProcPid', 'expectedUid', 'expectedGid', 'uids', 'gids', 'groups', 'capabilities',
  'noNewPrivileges', 'namespace', 'pid1Namespace', 'hostNamespace', 'pid1Uids', 'pid1Gids', 'pid1Groups', 'pid1Capabilities', 'pid1NoNewPrivileges'];
const CODEC_REASONS = new Set(['invalid_input', 'requests', 'budget', 'ordering', 'incomplete', 'provenance', 'flags',
  'truncated', 'framing', 'sequence', 'port', 'interrupted', 'filtered', 'kernel_error', 'overrun', 'route_present', 'unexpected', 'unavailable']);
const fixed = (ok, reason, cleanupOk) => ({ scope: 'parent_shadow', ok, reason, cleanupOk });
const record = value => value !== null && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function keys(value, expected) {
  if (!record(value)) return false;
  const own = Reflect.ownKeys(value);
  return own.every(key => typeof key === 'string' && Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value'))
    && own.sort().join(',') === [...expected].sort().join(',');
}
function array(value, length) {
  return Array.isArray(value) && value.length === length && Reflect.ownKeys(value).length === length + 1
    && Array.from({ length }, (_, index) => Object.hasOwn(Object.getOwnPropertyDescriptor(value, String(index)) ?? {}, 'value')).every(Boolean);
}
class Refusal extends Error { constructor(reason) { super('Parent diagnostic refused'); this.reason = reason; } }
const stop = reason => { throw new Refusal(reason); };
function call(reason, action) { try { return action(); } catch { stop(reason); } }
const positive = value => Number.isSafeInteger(value) && value > 0 && value <= 0xffffffff;
function identityFingerprint(value) {
  if (!keys(value, ID_KEYS) || !positive(value.pid) || value.procPid !== value.pid || value.pid1ProcPid !== 1
    || !positive(value.expectedUid) || !positive(value.expectedGid)) stop('identity');
  for (const [key, expected] of [['uids', value.expectedUid], ['gids', value.expectedGid],
    ['pid1Uids', value.expectedUid], ['pid1Gids', value.expectedGid]]) {
    if (!array(value[key], 4) || !value[key].every(id => id === expected)) stop('identity');
  }
  for (const key of ['groups', 'pid1Groups']) if (!array(value[key], 0)) stop('identity');
  for (const key of ['capabilities', 'pid1Capabilities']) {
    if (!array(value[key], 5) || !value[key].every(bits => typeof bits === 'string' && /^0{8,16}$/.test(bits))) stop('identity');
  }
  if (value.noNewPrivileges !== 1 || value.pid1NoNewPrivileges !== 1
    || !['namespace', 'pid1Namespace', 'hostNamespace'].every(key => typeof value[key] === 'string' && /^net:\[[0-9]{1,20}\]$/.test(value[key]))
    || value.namespace !== value.pid1Namespace || value.namespace === value.hostNamespace) stop('identity');
  return JSON.stringify(ID_KEYS.map(key => value[key])); // Private in-memory comparison, never emitted.
}
function snapshotPacket(packet, family) {
  if (keys(packet, ['error'])) return { family, error: packet.error };
  if (!keys(packet, ['sender', 'flags', 'ancillary', 'bytes'])) stop('invalid_input');
  if (!keys(packet.sender, ['family', 'portId', 'groups', 'length', 'padding'])) stop('provenance');
  const bytes = packet.bytes;
  if (bytes instanceof Uint8Array && bytes.byteLength > 65_536) stop('budget');
  if (!(bytes instanceof Uint8Array) || (typeof SharedArrayBuffer !== 'undefined' && bytes.buffer instanceof SharedArrayBuffer)) stop('invalid_input');
  return { family, sender: { ...packet.sender }, flags: packet.flags, ancillary: packet.ancillary,
    bytes: Buffer.from(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)) };
}
export async function runParentDiagnosticWithIo(io) {
  let result = { ok: false, reason: 'adapter_error' }; let cleanupOk = true;
  const handles = []; let clock; let start;
  try {
    if (!keys(io, METHODS) || !METHODS.every(key => typeof io[key] === 'function')) stop('unavailable');
    let last = -1;
    clock = () => {
      const value = call('clock', () => io.now());
      if (!Number.isFinite(value) || value < 0 || value < last) stop('clock');
      last = value; return value;
    };
    start = clock();
    const budget = () => { const now = clock(); if (now - start >= 3000) stop('timeout'); return now; };
    const original = call('identity', () => identityFingerprint(io.identity()));
    const checkIdentity = () => { if (call('identity', () => identityFingerprint(io.identity())) !== original) stop('identity_changed'); };
    const byteOrder = call('requests', () => io.byteOrder());
    const sockets = [];
    for (const family of [2, 10]) {
      budget();
      const opened = call('open_failed', () => io.open(family));
      // Ownership transfers only on a returned valid handle; open must not leak on throw.
      const handle = call('open_failed', () => opened?.handle);
      if (!Number.isSafeInteger(handle) || handle < 3 || handle > 0x7fffffff) stop('open_failed');
      if (handles.includes(handle)) stop('open_failed');
      handles.push(handle);
      if (!keys(opened, ['handle', 'portId']) || !positive(opened.portId)) stop('open_failed');
      sockets.push({ handle, portId: opened.portId });
    }
    const sequences = [call('requests', () => io.nextSequence()), call('requests', () => io.nextSequence())];
    const requests = call('requests', () => buildRouteDumpRequests({ byteOrder,
      ipv4: { sequence: sequences[0], portId: sockets[0].portId }, ipv6: { sequence: sequences[1], portId: sockets[1].portId } }));
    const events = [];
    for (let index = 0; index < 2; index++) {
      checkIdentity(); const began = budget(); const { handle } = sockets[index];
      const sent = call('send_failed', () => io.send(handle, Buffer.from(requests[index].bytes)));
      if (sent !== 28) stop('send_failed');
      const timeoutMs = Math.min(1000 - (budget() - began), 3000 - (clock() - start));
      if (timeoutMs <= 0) stop('timeout');
      const controller = new AbortController(); let cancel; let received;
      const expired = Symbol('expired');
      try {
        const alarm = new Promise(resolve => { cancel = call('clock', () => io.armTimeout(timeoutMs, () => { controller.abort(); resolve(expired); })); });
        if (typeof cancel !== 'function') { cleanupOk = false; stop('clock'); }
        if (controller.signal.aborted) stop('timeout');
        // The watchdog races a pending read; future IO must honor abort/close and
        // never allocate a new descriptor after cancellation. No retry occurs.
        const work = Promise.resolve().then(() => {
          if (controller.signal.aborted) throw { code: 'ETIMEDOUT' };
          return io.receive(handle, { maxBytes: 65_536, timeoutMs, signal: controller.signal });
        })
          .then(value => ({ value }), error => ({ error }));
        received = await Promise.race([work, alarm]);
      } finally {
        if (typeof cancel === 'function') { try { cancel(); } catch { cleanupOk = false; } }
      }
      if (received === expired) stop('timeout');
      if (received && Object.hasOwn(received, 'error')) {
        const code = call('receive_failed', () => received.error?.code);
        stop(code === 'EINTR' ? 'interrupted' : code === 'ENOBUFS' ? 'overrun' : code === 'ETIMEDOUT' ? 'timeout' : 'receive_failed');
      }
      if (budget() - began >= 1000) stop('timeout');
      events.push(snapshotPacket(received?.value, requests[index].family));
      const verdict = validateEmptyRouteTranscript({ byteOrder, requests, events });
      if (Object.hasOwn(events[index], 'error')) stop(CODEC_REASONS.has(verdict.reason) ? verdict.reason : 'parser_invalid');
      if (!verdict.ok && !(index === 0 && verdict.reason === 'incomplete')) stop(CODEC_REASONS.has(verdict.reason) ? verdict.reason : 'parser_invalid');
      if (index === 1 && !verdict.ok) stop('incomplete');
      if (call('unexpected', () => io.peek(handle)) !== null) stop('unexpected');
      checkIdentity(); budget();
    }
    result = { ok: true, reason: 'complete_empty_both' };
  } catch (error) { result = { ok: false, reason: error instanceof Refusal ? error.reason : 'adapter_error' }; }
  finally {
    for (const handle of handles.reverse()) {
      try { if (io.close(handle) !== true) cleanupOk = false; } catch { cleanupOk = false; }
    }
  }
  if (result.ok && clock) {
    try { if (clock() - start >= 3000) result = { ok: false, reason: 'timeout' }; }
    catch { result = { ok: false, reason: 'clock' }; }
  }
  if (result.ok && !cleanupOk) result = { ok: false, reason: 'cleanup_failed' };
  return fixed(result.ok, result.reason, cleanupOk);
}
