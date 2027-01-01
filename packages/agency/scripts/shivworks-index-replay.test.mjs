import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const host = readFileSync(new URL('../static/shivworks/host.js', import.meta.url), 'utf8');
function section(start, end) {
  const i = host.indexOf(start), j = host.indexOf(end, i);
  assert.ok(i >= 0 && j > i);
  return host.slice(i, j);
}

// Exercise the shipped encoder with deferred copies, as on a GPU queue.
function fixture() {
  const buffer = bytes => ({ bytes, size: bytes.length, destroy() { this.dead = true; } });
  const original = buffer(new Uint8Array(8).fill(9));
  const T = [[null, buffer(Uint8Array.of(1, 2, 3, 4)), original], [{ used: true }]];
  const D = {
    createBuffer: ({size}) => buffer(new Uint8Array(size)),
    createCommandEncoder() {
      const commands = [];
      return {
        copyBufferToBuffer(src, from, dst, offset, count) {
          commands.push(() => dst.bytes.set(src.bytes.slice(from, from + count), offset));
        },
        finish() { commands.forEach(run => run()); }
      };
    }
  };
  return new Function('D', 'T', `
    const BUF=0, PIPE=1, SLOT=0xfffff, get=(kind,id)=>T[kind][id & SLOT];
    const apple=()=>true, old=false, sheaf=[], doomed=[], packs=new Map();
    const unpack=()=>packs.clear(), post=e=>e.finish(), rouse=()=>{}, want=()=>Promise.resolve();
    let clock=0;
    ${section('  const inked =', '  const writeBuf =')}
    ${section('  const encode = (w, look)', '  // Some pipeline draws')}
    inked.add(T[0][2]);
    return {encode, doomed, current:()=>T[0][2], original:T[0][2]};
  `)(D, T);
}

for (const mode of ['look', 'pending pipeline', 'exception']) {
  test('partial index upload survives ' + mode, async () => {
    const {encode, doomed, current, original} = fixture();
    const upload = [16, 1, 0, 2, 0, 4];
    if (mode === 'look') encode(upload, true);
    if (mode === 'pending pipeline') await encode([...upload, 2, 0], false);
    if (mode === 'exception') assert.throws(() => encode([...upload, 99], false), /bad opcode/);
    assert.equal(current(), original);
    assert.equal(doomed.length, 0);
    encode(upload, false);
    assert.deepEqual([...current().bytes], [1, 2, 3, 4, 9, 9, 9, 9]);
    assert.equal(doomed[0], original);
    assert.ok(!original.dead);
  });
}
