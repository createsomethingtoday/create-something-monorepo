import { types } from 'node:util';

const reject = () => { throw TypeError('Invalid or oversized byte view'); };
const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype);
const intrinsic = Object.fromEntries(['byteLength', 'byteOffset', 'buffer'].map(key =>
  [key, Object.getOwnPropertyDescriptor(typedArrayPrototype, key).get]));
export function capture(source, maximum) {
  if (!types.isUint8Array(source) || !Number.isSafeInteger(maximum) || maximum < 1) reject();
  const length = intrinsic.byteLength.call(source);
  if (!length || length > maximum) reject();
  // Never consult shadowable length/buffer properties or a caller-supplied iterator.
  const backing = intrinsic.buffer.call(source);
  if (types.isSharedArrayBuffer(backing)) reject();
  const view = new Uint8Array(backing, intrinsic.byteOffset.call(source), length);
  const captured = Buffer.from(view);
  if (captured.length !== length) reject();
  return captured;
}
