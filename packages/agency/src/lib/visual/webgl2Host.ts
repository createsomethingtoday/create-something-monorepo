// Minimal WebGL2 host replacing Three.js for @create-something/agency procedural diagrams.
// Pairs with the Blood Wasm math & kinematics kernel (bloodKernel.ts).

export type Rgb = [number, number, number];

export function hexToRgb(hex: number): Rgb {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

export function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function rgbBytes(c: Rgb): readonly [number, number, number] {
  return [
    Math.round(Math.max(0, Math.min(1, c[0])) * 255),
    Math.round(Math.max(0, Math.min(1, c[1])) * 255),
    Math.round(Math.max(0, Math.min(1, c[2])) * 255)
  ];
}

export function parseCssRgb(host: HTMLElement, property: string, fallback: string): Rgb {
  const raw = (getComputedStyle(host).getPropertyValue(property).trim() || fallback).trim();
  const parse = (value: string): Rgb | null => {
    const mHex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
    if (mHex) {
      const h = mHex[1].length === 3 ? mHex[1].split('').map((c) => c + c).join('') : mHex[1];
      return hexToRgb(parseInt(h, 16));
    }
    const mRgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(value);
    if (mRgb) {
      return [Number(mRgb[1]) / 255, Number(mRgb[2]) / 255, Number(mRgb[3]) / 255];
    }
    return null;
  };
  return parse(raw) ?? parse(fallback) ?? [0.5, 0.5, 0.5];
}

export function mat4Identity(): Float32Array {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

export function mat4TRS(
  tx: number,
  ty: number,
  tz: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1
): Float32Array {
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cz = Math.cos(rz), szr = Math.sin(rz);
  // XYZ Euler rotation * Scale + Translation (column-major)
  const m00 = cy * cz;
  const m01 = cy * szr;
  const m02 = -syr;
  const m10 = sxr * syr * cz - cx * szr;
  const m11 = sxr * syr * szr + cx * cz;
  const m12 = sxr * cy;
  const m20 = cx * syr * cz + sxr * szr;
  const m21 = cx * syr * szr - sxr * cz;
  const m22 = cx * cy;

  const out = new Float32Array(16);
  out[0] = m00 * sx; out[1] = m01 * sx; out[2] = m02 * sx; out[3] = 0;
  out[4] = m10 * sy; out[5] = m11 * sy; out[6] = m12 * sy; out[7] = 0;
  out[8] = m20 * sz; out[9] = m21 * sz; out[10] = m22 * sz; out[11] = 0;
  out[12] = tx; out[13] = ty; out[14] = tz; out[15] = 1;
  return out;
}

export interface GeometryResource {
  vao: WebGLVertexArrayObject;
  posBuf: WebGLBuffer;
  normBuf?: WebGLBuffer;
  idxBuf?: WebGLBuffer;
  count: number;
  mode: number;
  indexed: boolean;
}

const LIT_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
uniform mat4 uVP;
uniform mat4 uModel;
out vec3 vNormal;
out vec3 vWorld;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vWorld = w.xyz;
  vNormal = normalize(mat3(uModel) * aNorm);
  gl_Position = uVP * w;
}`;

const LIT_FRAG = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vWorld;
uniform vec3 uColor;
uniform vec3 uEmissive;
uniform float uAlpha;
uniform float uLit;
uniform float uFlatShading;
uniform vec3 uKeyDir;
uniform vec3 uRimColor;
out vec4 fragColor;
void main() {
  vec3 col = uColor;
  if (uLit > 0.5) {
    vec3 n;
    if (uFlatShading > 0.5) {
      vec3 fn = cross(dFdx(vWorld), dFdy(vWorld));
      float len2 = dot(fn, fn);
      n = len2 > 1e-10 ? fn * inversesqrt(len2) : normalize(vNormal);
    } else {
      n = normalize(vNormal);
      if (!gl_FrontFacing) n = -n;
    }
    float ndl = max(dot(n, normalize(uKeyDir)), 0.0);
    float hemi = n.y * 0.5 + 0.5;
    float rim = pow(1.0 - max(abs(n.z), 0.0), 2.2) * 0.32;
    col = uColor * (0.36 + 0.24 * hemi + 0.62 * ndl) + uRimColor * rim + uEmissive;
  } else {
    col = uColor + uEmissive;
  }
  fragColor = vec4(col, uAlpha);
}`;

const LINE_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uVP;
uniform mat4 uModel;
void main() {
  gl_Position = uVP * uModel * vec4(aPos, 1.0);
}`;

const LINE_FRAG = `#version 300 es
precision mediump float;
uniform vec3 uColor;
uniform float uAlpha;
out vec4 fragColor;
void main() {
  fragColor = vec4(uColor, uAlpha);
}`;

function compileProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type);
    if (!s) throw new Error('Unable to allocate WebGL2 shader');
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) || 'Shader compile error');
    }
    return s;
  };
  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('Unable to allocate WebGL2 program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(prog) || 'Program link error');
  }
  return prog;
}

export class MinimalWebGL2Host {
  readonly gl: WebGL2RenderingContext;
  private litProg: WebGLProgram;
  private lineProg: WebGLProgram;
  private geometries = new Set<GeometryResource>();
  private textures = new Set<WebGLTexture>();
  private pixelRatio = 1;
  private lastDrawCalls = 0;
  private disposed = false;

  private litLocs: Record<string, WebGLUniformLocation | null>;
  private lineLocs: Record<string, WebGLUniformLocation | null>;

  constructor(canvas: HTMLCanvasElement, options: WebGLContextAttributes) {
    const gl = canvas.getContext('webgl2', options);
    if (!gl) throw new Error('WebGL2 context unavailable');
    this.gl = gl;
    this.litProg = compileProgram(gl, LIT_VERT, LIT_FRAG);
    this.lineProg = compileProgram(gl, LINE_VERT, LINE_FRAG);
    this.litLocs = {
      uVP: gl.getUniformLocation(this.litProg, 'uVP'),
      uModel: gl.getUniformLocation(this.litProg, 'uModel'),
      uColor: gl.getUniformLocation(this.litProg, 'uColor'),
      uEmissive: gl.getUniformLocation(this.litProg, 'uEmissive'),
      uAlpha: gl.getUniformLocation(this.litProg, 'uAlpha'),
      uLit: gl.getUniformLocation(this.litProg, 'uLit'),
      uFlatShading: gl.getUniformLocation(this.litProg, 'uFlatShading'),
      uKeyDir: gl.getUniformLocation(this.litProg, 'uKeyDir'),
      uRimColor: gl.getUniformLocation(this.litProg, 'uRimColor')
    };
    this.lineLocs = {
      uVP: gl.getUniformLocation(this.lineProg, 'uVP'),
      uModel: gl.getUniformLocation(this.lineProg, 'uModel'),
      uColor: gl.getUniformLocation(this.lineProg, 'uColor'),
      uAlpha: gl.getUniformLocation(this.lineProg, 'uAlpha')
    };
  }

  setPixelRatio(dpr: number): void {
    this.pixelRatio = dpr;
  }

  getPixelRatio(): number {
    return this.pixelRatio;
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width * this.pixelRatio));
    const h = Math.max(1, Math.round(height * this.pixelRatio));
    const canvas = this.gl.canvas as HTMLCanvasElement;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
  }

  beginFrame(clearColor: [number, number, number, number]): void {
    const gl = this.gl;
    this.lastDrawCalls = 0;
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clearColor(clearColor[0], clearColor[1], clearColor[2], clearColor[3]);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  createMesh(
    positions: Float32Array,
    normals: Float32Array,
    indices?: Uint16Array,
    dynamic = false
  ): GeometryResource {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    const posBuf = gl.createBuffer()!;
    const normBuf = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, positions, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
    gl.bufferData(gl.ARRAY_BUFFER, normals, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

    let idxBuf: WebGLBuffer | undefined;
    if (indices) {
      idxBuf = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    }
    gl.bindVertexArray(null);
    const res: GeometryResource = {
      vao,
      posBuf,
      normBuf,
      idxBuf,
      count: indices ? indices.length : positions.length / 3,
      mode: gl.TRIANGLES,
      indexed: Boolean(indices)
    };
    this.geometries.add(res);
    return res;
  }

  createLines(positions: Float32Array, strip = false): GeometryResource {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    const posBuf = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    const res: GeometryResource = {
      vao,
      posBuf,
      count: positions.length / 3,
      mode: strip ? gl.LINE_STRIP : gl.LINES,
      indexed: false
    };
    this.geometries.add(res);
    return res;
  }

  createDataTexture(pixels: Uint8Array, width: number, height: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.textures.add(tex);
    return tex;
  }

  updatePositions(geo: GeometryResource, positions: Float32Array): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, geo.posBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, positions);
  }

  drawMesh(
    geo: GeometryResource,
    vp: Float32Array,
    model: Float32Array,
    opts: {
      color: Rgb;
      emissive?: Rgb;
      alpha?: number;
      lit?: boolean;
      flatShading?: boolean;
      polygonOffset?: boolean;
      additive?: boolean;
      depthWrite?: boolean;
      keyDir?: Rgb;
      rimColor?: Rgb;
    }
  ): void {
    const gl = this.gl;
    const alpha = opts.alpha ?? 1;
    if (alpha <= 0.005) return;
    gl.useProgram(this.litProg);
    gl.uniformMatrix4fv(this.litLocs.uVP, false, vp);
    gl.uniformMatrix4fv(this.litLocs.uModel, false, model);
    gl.uniform3fv(this.litLocs.uColor, opts.color);
    gl.uniform3fv(this.litLocs.uEmissive, opts.emissive ?? [0, 0, 0]);
    gl.uniform1f(this.litLocs.uAlpha, alpha);
    gl.uniform1f(this.litLocs.uLit, opts.lit === false ? 0 : 1);
    gl.uniform1f(this.litLocs.uFlatShading, opts.flatShading ? 1 : 0);
    gl.uniform3fv(this.litLocs.uKeyDir, opts.keyDir ?? [-0.4, 0.7, 0.6]);
    gl.uniform3fv(this.litLocs.uRimColor, opts.rimColor ?? [0.2, 0.35, 0.6]);

    if (opts.polygonOffset) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1, 1);
    } else {
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    if (alpha < 0.995 || opts.additive) {
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(
        gl.SRC_ALPHA,
        opts.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA,
        gl.ONE,
        gl.ONE_MINUS_SRC_ALPHA
      );
    } else {
      gl.disable(gl.BLEND);
    }
    gl.depthMask(opts.depthWrite ?? alpha >= 0.995);

    gl.bindVertexArray(geo.vao);
    if (geo.indexed) gl.drawElements(geo.mode, geo.count, gl.UNSIGNED_SHORT, 0);
    else gl.drawArrays(geo.mode, 0, geo.count);
    this.lastDrawCalls += 1;
  }

  drawLines(
    geo: GeometryResource,
    vp: Float32Array,
    model: Float32Array,
    color: Rgb,
    alpha = 1
  ): void {
    if (alpha <= 0.005) return;
    const gl = this.gl;
    gl.useProgram(this.lineProg);
    gl.uniformMatrix4fv(this.lineLocs.uVP, false, vp);
    gl.uniformMatrix4fv(this.lineLocs.uModel, false, model);
    gl.uniform3fv(this.lineLocs.uColor, color);
    gl.uniform1f(this.lineLocs.uAlpha, alpha);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    if (alpha < 0.995) {
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
    } else {
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    }
    gl.bindVertexArray(geo.vao);
    gl.drawArrays(geo.mode, 0, geo.count);
    this.lastDrawCalls += 1;
  }

  stats(): { drawCalls: number; geometries: number; textures: number } {
    return {
      drawCalls: this.lastDrawCalls,
      geometries: this.geometries.size,
      textures: this.textures.size
    };
  }

  dispose(forceContextLoss = true): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    for (const g of this.geometries) {
      gl.deleteBuffer(g.posBuf);
      if (g.normBuf) gl.deleteBuffer(g.normBuf);
      if (g.idxBuf) gl.deleteBuffer(g.idxBuf);
      gl.deleteVertexArray(g.vao);
    }
    this.geometries.clear();
    for (const t of this.textures) gl.deleteTexture(t);
    this.textures.clear();
    gl.deleteProgram(this.litProg);
    gl.deleteProgram(this.lineProg);
    if (forceContextLoss) gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

export function buildBoxGeometry(w: number, h: number, d: number): {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint16Array;
  edges: Float32Array;
} {
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const faces: Array<[number[][], [number, number, number]]> = [
    [[[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]], [0, 0, 1]],
    [[[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]], [0, 0, -1]],
    [[[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]], [0, 1, 0]],
    [[[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]], [0, -1, 0]],
    [[[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]], [1, 0, 0]],
    [[[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]], [-1, 0, 0]]
  ];
  const pos: number[] = [];
  const norm: number[] = [];
  const idx: number[] = [];
  for (let f = 0; f < 6; f++) {
    const [verts, n] = faces[f];
    const base = f * 4;
    for (const v of verts) {
      pos.push(v[0], v[1], v[2]);
      norm.push(n[0], n[1], n[2]);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const c = [
    [-hw, -hh, -hd], [hw, -hh, -hd], [hw, hh, -hd], [-hw, hh, -hd],
    [-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]
  ];
  const pairs = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7]
  ];
  const edges: number[] = [];
  for (const [a, b] of pairs) edges.push(...c[a], ...c[b]);
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(norm),
    indices: new Uint16Array(idx),
    edges: new Float32Array(edges)
  };
}

export function buildCylinderGeometry(
  radius: number,
  length: number,
  radialSegments = 24,
  thetaStart = 0,
  thetaLength = Math.PI * 2,
  axis: 'x' | 'y' = 'y'
): { positions: Float32Array; normals: Float32Array; indices: Uint16Array } {
  const pos: number[] = [];
  const norm: number[] = [];
  const idx: number[] = [];
  const half = length / 2;
  for (let i = 0; i <= radialSegments; i++) {
    const u = i / radialSegments;
    const th = thetaStart + u * thetaLength;
    const c = Math.cos(th), s = Math.sin(th);
    if (axis === 'x') {
      // Match a y-axis cylinder rotated by Rz(-pi/2): (y, -x, z) -> (x, -r*sin(th), r*cos(th)).
      // This preserves camera-facing (+y, +z) cutaways centered around negative theta.
      pos.push(-half, -radius * s, radius * c, half, -radius * s, radius * c);
      norm.push(0, -s, c, 0, -s, c);
    } else {
      pos.push(radius * s, -half, radius * c, radius * s, half, radius * c);
      norm.push(s, 0, c, s, 0, c);
    }
  }
  for (let i = 0; i < radialSegments; i++) {
    const a = i * 2;
    idx.push(a, a + 3, a + 1, a, a + 2, a + 3);
  }
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(norm),
    indices: new Uint16Array(idx)
  };
}

export function buildRingGeometry(innerR: number, outerR: number, segments = 36): {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint16Array;
} {
  const pos: number[] = [];
  const norm: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    pos.push(innerR * c, innerR * s, 0, outerR * c, outerR * s, 0);
    norm.push(0, 0, 1, 0, 0, 1);
  }
  for (let i = 0; i < segments; i++) {
    const k = i * 2;
    idx.push(k, k + 1, k + 3, k, k + 3, k + 2);
  }
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(norm),
    indices: new Uint16Array(idx)
  };
}

export function buildPlaneGeometry(width: number, height: number, segX: number, segY: number): {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint16Array;
} {
  const cols = segX + 1;
  const rows = segY + 1;
  const pos = new Float32Array(cols * rows * 3);
  const norm = new Float32Array(cols * rows * 3);
  const idx: number[] = [];
  let p = 0;
  for (let iy = 0; iy < rows; iy++) {
    const y = (0.5 - iy / segY) * height;
    for (let ix = 0; ix < cols; ix++) {
      const x = (ix / segX - 0.5) * width;
      pos[p] = x; pos[p + 1] = y; pos[p + 2] = 0;
      norm[p] = 0; norm[p + 1] = 0; norm[p + 2] = 1;
      p += 3;
    }
  }
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  return { positions: pos, normals: norm, indices: new Uint16Array(idx) };
}
