// Blood Wasm visual math & kinematics kernel bridge for @create-something/agency.
// Loads /wasm/agency-visual.wasm (compiled from src/lib/visual/blood/lib.blood)
// and provides deterministic fallback execution while Wasm streams in.

export interface BloodVisualExports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?: () => void;
  blood_alloc(size: number, align: number): number;
  blood_free(ptr: number, size: number): void;
  mat4_ortho(outPtr: number, outLen: number, l: number, r: number, b: number, t: number, n: number, f: number): void;
  mat4_persp(outPtr: number, outLen: number, fovRad: number, aspect: number, n: number, f: number): void;
  mat4_look_at(
    outPtr: number, outLen: number,
    ex: number, ey: number, ez: number,
    tx: number, ty: number, tz: number,
    ux: number, uy: number, uz: number
  ): void;
  mat4_mul(outPtr: number, outLen: number, aPtr: number, aLen: number, bPtr: number, bLen: number): void;
  project_point(vpPtr: number, vpLen: number, x: number, y: number, z: number, outPtr: number, outLen: number): void;
  paper_morph(
    cPtr: number, cLen: number,
    oPtr: number, oLen: number,
    sPtr: number, sLen: number,
    outPtr: number, outLen: number,
    progress: number
  ): void;
  pipeline_step(
    stPtr: number, stLen: number,
    dt: number, targetProgress: number, reduced: number,
    v0: number, v1: number, v2: number,
    held: number, safeWork: number, proof: number
  ): void;
}

interface ScratchSession {
  exports: BloodVisualExports;
  mA: number;
  mB: number;
  mOut: number;
  pt3: number;
  st8: number;
}

let session: ScratchSession | null = null;
let loading: Promise<void> | null = null;

export function warmBloodVisualKernel(): Promise<void> {
  if (session || typeof fetch === 'undefined' || typeof WebAssembly === 'undefined') {
    return Promise.resolve();
  }
  if (!loading) {
    loading = fetch('/wasm/agency-visual.wasm')
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error('Wasm unavailable'))))
      .then((buf) => WebAssembly.compile(buf))
      .then((mod) => new WebAssembly.Instance(mod, {}))
      .then((instance) => {
        const exports = instance.exports as unknown as BloodVisualExports;
        exports.__wasm_call_ctors?.();
        const mA = exports.blood_alloc(16 * 4, 16) >>> 0;
        const mB = exports.blood_alloc(16 * 4, 16) >>> 0;
        const mOut = exports.blood_alloc(16 * 4, 16) >>> 0;
        const pt3 = exports.blood_alloc(3 * 4, 16) >>> 0;
        const st8 = exports.blood_alloc(8 * 4, 16) >>> 0;
        if (mA && mB && mOut && pt3 && st8) {
          session = { exports, mA, mB, mOut, pt3, st8 };
        }
      })
      .catch(() => {
        // Retain deterministic JS parity fallback if Wasm fetch is blocked offline.
      });
  }
  return loading;
}

export function isBloodKernelActive(): boolean {
  return session !== null;
}

export function mat4Ortho(
  out: Float32Array,
  left: number,
  right: number,
  bottom: number,
  top: number,
  near: number,
  far: number
): Float32Array {
  if (session) {
    session.exports.mat4_ortho(session.mOut, 16, left, right, bottom, top, near, far);
    out.set(new Float32Array(session.exports.memory.buffer, session.mOut, 16));
    return out;
  }
  out.fill(0);
  const rl = right - left;
  const tb = top - bottom;
  const fn = far - near;
  if (!rl || !tb || !fn) return out;
  out[0] = 2 / rl;
  out[5] = 2 / tb;
  out[10] = -2 / fn;
  out[12] = -(right + left) / rl;
  out[13] = -(top + bottom) / tb;
  out[14] = -(far + near) / fn;
  out[15] = 1;
  return out;
}

export function mat4Perspective(
  out: Float32Array,
  fovRad: number,
  aspect: number,
  near: number,
  far: number
): Float32Array {
  if (session) {
    session.exports.mat4_persp(session.mOut, 16, fovRad, aspect, near, far);
    out.set(new Float32Array(session.exports.memory.buffer, session.mOut, 16));
    return out;
  }
  out.fill(0);
  const f = 1 / Math.tan(fovRad * 0.5);
  const nf = near - far;
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) / nf;
  out[11] = -1;
  out[14] = (2 * far * near) / nf;
  return out;
}

export function mat4LookAt(
  out: Float32Array,
  eye: readonly [number, number, number],
  target: readonly [number, number, number],
  up: readonly [number, number, number] = [0, 1, 0]
): Float32Array {
  if (session) {
    session.exports.mat4_look_at(
      session.mOut,
      16,
      eye[0],
      eye[1],
      eye[2],
      target[0],
      target[1],
      target[2],
      up[0],
      up[1],
      up[2]
    );
    out.set(new Float32Array(session.exports.memory.buffer, session.mOut, 16));
    return out;
  }
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  const zl = Math.hypot(zx, zy, zz) || 1;
  zx /= zl;
  zy /= zl;
  zz /= zl;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  const xl = Math.hypot(xx, xy, xz) || 1;
  xx /= xl;
  xy /= xl;
  xz /= xl;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

export function mat4Mul(out: Float32Array, a: Float32Array, b: Float32Array): Float32Array {
  if (session) {
    const mem = session.exports.memory.buffer;
    new Float32Array(mem, session.mA, 16).set(a);
    new Float32Array(mem, session.mB, 16).set(b);
    session.exports.mat4_mul(session.mOut, 16, session.mA, 16, session.mB, 16);
    out.set(new Float32Array(session.exports.memory.buffer, session.mOut, 16));
    return out;
  }
  const tmp = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4];
    const b1 = b[col * 4 + 1];
    const b2 = b[col * 4 + 2];
    const b3 = b[col * 4 + 3];
    for (let row = 0; row < 4; row++) {
      tmp[col * 4 + row] = a[row] * b0 + a[4 + row] * b1 + a[8 + row] * b2 + a[12 + row] * b3;
    }
  }
  out.set(tmp);
  return out;
}

export function projectWorldPoint(
  vp: Float32Array,
  x: number,
  y: number,
  z: number
): { x: number; y: number; visible: boolean } {
  if (session) {
    new Float32Array(session.exports.memory.buffer, session.mA, 16).set(vp);
    session.exports.project_point(session.mA, 16, x, y, z, session.pt3, 3);
    const out = new Float32Array(session.exports.memory.buffer, session.pt3, 3);
    return { x: out[0], y: out[1], visible: out[2] > 0.5 };
  }
  const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
  const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
  const cz = vp[2] * x + vp[6] * y + vp[10] * z + vp[14];
  const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
  if (Math.abs(cw) < 1e-7) return { x: 0.5, y: 0.5, visible: false };
  const nx = cx / cw;
  const ny = cy / cw;
  const nz = cz / cw;
  return { x: (nx + 1) * 0.5, y: (1 - ny) * 0.5, visible: nz > -1 && nz < 1 };
}

export function stepPipelineBlood(
  state: Float32Array,
  dt: number,
  targetProgress: number,
  reduced: boolean,
  valveCodes: readonly [number, number, number],
  held: boolean,
  safeWork: boolean,
  proof: boolean
): void {
  if (session) {
    new Float32Array(session.exports.memory.buffer, session.st8, 8).set(state);
    session.exports.pipeline_step(
      session.st8,
      8,
      dt,
      targetProgress,
      reduced ? 1 : 0,
      valveCodes[0],
      valveCodes[1],
      valveCodes[2],
      held ? 1 : 0,
      safeWork ? 1 : 0,
      proof ? 1 : 0
    );
    state.set(new Float32Array(session.exports.memory.buffer, session.st8, 8));
    return;
  }
  const stepDt = Math.max(0, Math.min(0.05, dt));
  const aFlow = reduced ? 1 : 1 - Math.exp(-stepDt * 4.8);
  const aValve = reduced ? 1 : 1 - Math.exp(-stepDt * 7.0);
  const aFade = reduced ? 1 : 1 - Math.exp(-stepDt * 6.0);
  state[0] += (targetProgress - state[0]) * aFlow;
  const targets = valveCodes.map((c) => (c === 0 ? Math.PI / 4 : c === 1 ? Math.PI / 2 : 0));
  state[1] += (targets[0] - state[1]) * aValve;
  state[2] += (targets[1] - state[2]) * aValve;
  state[3] += (targets[2] - state[3]) * aValve;
  state[4] += ((held ? 0.68 : 0) - state[4]) * aFade;
  state[5] += ((held ? 1 : 0) - state[5]) * aFade;
  state[6] += ((safeWork ? 0.52 : 0) - state[6]) * aFade;
  state[7] += ((proof ? 0.82 : 0) - state[7]) * aFade;
}

export function morphPaperBlood(
  compressed: Float32Array,
  opening: Float32Array,
  settled: Float32Array,
  out: Float32Array,
  progress: number
): void {
  const n = out.length;
  if (session) {
    const exp = session.exports;
    const bytes = n * 4;
    const cP = exp.blood_alloc(bytes, 16) >>> 0;
    const oP = exp.blood_alloc(bytes, 16) >>> 0;
    const sP = exp.blood_alloc(bytes, 16) >>> 0;
    const outP = exp.blood_alloc(bytes, 16) >>> 0;
    if (cP && oP && sP && outP) {
      try {
        const buf = exp.memory.buffer;
        new Float32Array(buf, cP, n).set(compressed);
        new Float32Array(buf, oP, n).set(opening);
        new Float32Array(buf, sP, n).set(settled);
        exp.paper_morph(cP, n, oP, n, sP, n, outP, n, progress);
        out.set(new Float32Array(exp.memory.buffer, outP, n));
        return;
      } finally {
        exp.blood_free(cP, bytes);
        exp.blood_free(oP, bytes);
        exp.blood_free(sP, bytes);
        exp.blood_free(outP, bytes);
      }
    }
    if (cP) exp.blood_free(cP, bytes);
    if (oP) exp.blood_free(oP, bytes);
    if (sP) exp.blood_free(sP, bytes);
    if (outP) exp.blood_free(outP, bytes);
  }
  const p = Math.max(0, Math.min(2, progress));
  const from = p <= 1 ? compressed : opening;
  const to = p <= 1 ? opening : settled;
  const t = p <= 1 ? p : p - 1;
  for (let i = 0; i < n; i++) out[i] = from[i] + (to[i] - from[i]) * t;
}
