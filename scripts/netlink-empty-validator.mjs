// Transport-independent first slice. No socket, clock, host query or runtime hook.
// Supplied metadata is NOT authenticated here; a future trusted transport must
// obtain it from recvmsg. A passing transcript is not an isolation attestation.
const FAMILIES = [2, 10]; // Linux AF_INET, AF_INET6
const MAX_DATAGRAM = 65_536;
const MAX_EVENTS = 32;
const MAX_FAMILY_DATAGRAMS = 16;
const MAX_FAMILY_BYTES = 1_048_576;
const reject = reason => ({ ok: false, reason });
const record = value => value !== null && typeof value === 'object'
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const keys = (value, expected) => {
  if (!record(value)) return false;
  const own = Reflect.ownKeys(value);
  return own.every(key => typeof key === 'string' && Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value'))
    && own.sort().join(',') === [...expected].sort().join(',');
};
const token = value => Number.isSafeInteger(value) && value > 0 && value <= 0xffffffff;
const orderValid = order => order === 'le' || order === 'be';
const metadataValid = value => keys(value, ['sequence', 'portId']) && token(value.sequence) && token(value.portId);
const read16 = (bytes, offset, order) => bytes[order === 'le' ? 'readUInt16LE' : 'readUInt16BE'](offset);
const read32 = (bytes, offset, order) => bytes[order === 'le' ? 'readUInt32LE' : 'readUInt32BE'](offset);
function encode(family, sequence, portId, order) {
  const bytes = Buffer.alloc(28); // nlmsghdr16 + rtmsg12; no filter attributes.
  const put16 = (offset, value) => bytes[order === 'le' ? 'writeUInt16LE' : 'writeUInt16BE'](value, offset);
  const put32 = (offset, value) => bytes[order === 'le' ? 'writeUInt32LE' : 'writeUInt32BE'](value, offset);
  put32(0, 28); put16(4, 26); put16(6, 0x301); // RTM_GETROUTE, REQUEST|DUMP
  put32(8, sequence); put32(12, portId); bytes[16] = family;
  return { family, sequence, portId, bytes };
}
function copyBytes(value, maximum) {
  if (!(value instanceof Uint8Array) || value.byteLength > maximum
    || (typeof SharedArrayBuffer !== 'undefined' && value.buffer instanceof SharedArrayBuffer)) return null;
  return Buffer.from(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
}
export function buildRouteDumpRequests(config) {
  try {
    if (!keys(config, ['byteOrder', 'ipv4', 'ipv6']) || !orderValid(config.byteOrder)
      || !metadataValid(config.ipv4) || !metadataValid(config.ipv6)
      || config.ipv4.sequence === config.ipv6.sequence || config.ipv4.portId === config.ipv6.portId) throw new Error();
    return [encode(2, config.ipv4.sequence, config.ipv4.portId, config.byteOrder),
      encode(10, config.ipv6.sequence, config.ipv6.portId, config.byteOrder)];
  } catch { throw new Error('Invalid route dump request'); }
}
function validRequests(requests, order) {
  if (!Array.isArray(requests) || requests.length !== 2) return false;
  for (let index = 0; index < 2; index++) {
    const row = requests[index];
    if (!keys(row, ['family', 'sequence', 'portId', 'bytes']) || row.family !== FAMILIES[index]
      || !token(row.sequence) || !token(row.portId)) return false;
    const bytes = copyBytes(row.bytes, 28);
    if (!bytes || !bytes.equals(encode(row.family, row.sequence, row.portId, order).bytes)) return false;
  }
  return requests[0].sequence !== requests[1].sequence && requests[0].portId !== requests[1].portId;
}
export function validateEmptyRouteTranscript(input) {
  try { return validate(input); } catch { return reject('invalid_input'); }
}
function validate(input) {
  if (!keys(input, ['byteOrder', 'requests', 'events']) || !orderValid(input.byteOrder) || !Array.isArray(input.events)) return reject('invalid_input');
  if (!validRequests(input.requests, input.byteOrder)) return reject('requests');
  if (input.events.length > MAX_EVENTS) return reject('budget');
  let current = 0;
  const counts = [0, 0]; const totals = [0, 0];
  for (const event of input.events) {
    if (!record(event)) return reject('invalid_input');
    if (current === 2 || event.family !== FAMILIES[current]) return reject('ordering');
    if (Object.hasOwn(event, 'error')) {
      if (!keys(event, ['family', 'error'])) return reject('invalid_input');
      switch (event.error) {
        case 'eof': case 'timeout': return reject('incomplete');
        case 'eintr': return reject('interrupted');
        case 'enobufs': return reject('overrun');
        case 'unavailable': return reject('unavailable');
        default: return reject('invalid_input');
      }
    }
    const sender = event.sender;
    if (!keys(sender, ['family', 'portId', 'groups', 'length', 'padding']) || sender.family !== 16
      || sender.portId !== 0 || sender.groups !== 0 || sender.length !== 12 || sender.padding !== 0
      || event.ancillary !== false) return reject('provenance');
    if (!keys(event, ['family', 'sender', 'flags', 'ancillary', 'bytes'])) return reject('invalid_input');
    if (!Number.isSafeInteger(event.flags) || event.flags < 0 || event.flags > 0xffffffff) return reject('flags');
    if (event.flags & (32 | 8)) return reject('truncated'); // Linux MSG_TRUNC, MSG_CTRUNC
    if (event.flags !== 0) return reject('flags');
    if (event.bytes instanceof Uint8Array && event.bytes.byteLength > MAX_DATAGRAM) return reject('budget');
    const bytes = copyBytes(event.bytes, MAX_DATAGRAM);
    if (!bytes) return reject('invalid_input');
    if (++counts[current] > MAX_FAMILY_DATAGRAMS || (totals[current] += bytes.length) > MAX_FAMILY_BYTES) return reject('budget');
    if (bytes.length < 16) return reject('framing');
    const request = input.requests[current];
    for (let offset = 0; offset < bytes.length;) {
      if (bytes.length - offset < 16) return reject('framing');
      const length = read32(bytes, offset, input.byteOrder);
      const aligned = Math.ceil(length / 4) * 4;
      if (length < 16 || aligned > bytes.length - offset) return reject('framing');
      for (let pad = offset + length; pad < offset + aligned; pad++) if (bytes[pad] !== 0) return reject('framing');
      const type = read16(bytes, offset + 4, input.byteOrder);
      const flags = read16(bytes, offset + 6, input.byteOrder);
      if (read32(bytes, offset + 8, input.byteOrder) !== request.sequence) return reject('sequence');
      if (read32(bytes, offset + 12, input.byteOrder) !== request.portId) return reject('port');
      if (flags & 16) return reject('interrupted');
      if (flags & 32) return reject('filtered');
      if (flags !== 2) return reject('flags'); // Only NLM_F_MULTI.
      if (type === 2) return reject('kernel_error'); // An ACK cannot complete a dump.
      if (type === 4) return reject('overrun');
      if (type === 24) { // No positive route-row schema, including IPv6 reject/local routes.
        if (length < 28 || bytes[offset + 16] !== request.family) return reject('framing');
        return reject('route_present');
      }
      if (type !== 3) return reject('unexpected');
      if (length !== 20) return reject('framing'); // Exact DONE signed status payload, no extack.
      if (read32(bytes, offset + 16, input.byteOrder) !== 0) return reject('kernel_error');
      offset += aligned;
      if (offset !== bytes.length) return reject(bytes.length - offset < 16 ? 'framing' : 'ordering');
      current++;
    }
  }
  return current === 2 ? { ok: true, reason: 'complete_empty_both' } : reject('incomplete');
}
