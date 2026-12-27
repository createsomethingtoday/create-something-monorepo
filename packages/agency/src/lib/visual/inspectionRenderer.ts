import { inspectionState } from './inspectionSceneState';
import { mat4LookAt, mat4Mul, mat4Ortho, warmBloodVisualKernel } from './bloodKernel';
import {
  MinimalWebGL2Host,
  buildBoxGeometry,
  hexToRgb,
  lerpRgb,
  mat4Identity,
  mat4TRS,
  type GeometryResource,
  type Rgb
} from './webgl2Host';

export interface InspectionRenderer {
  render(progress: number): void;
  resize(width: number, height: number, dpr: number): void;
  dispose(forceContextLoss?: boolean): void;
}

type BlockItem = {
  face: GeometryResource;
  edge: GeometryResource;
  position: [number, number, number];
  fill: Rgb;
  color: Rgb;
  group: 'scene' | 'lid' | 'layer';
};

type TraceItem = {
  geo: GeometryResource;
  color: Rgb;
  group: 'scene' | 'lid' | 'layer' | 'scope' | 'guides' | 'marker';
};

/** Procedural outlined assembly powered by Blood Wasm camera math and a minimal WebGL2 host. */
export function createInspectionRenderer(canvas: HTMLCanvasElement): InspectionRenderer {
  void warmBloodVisualKernel();
  const host = new MinimalWebGL2Host(canvas, { antialias: true, alpha: false });
  const proj = new Float32Array(16);
  const view = new Float32Array(16);
  const vp = new Float32Array(16);
  mat4LookAt(view, [7, 6.2, 9], [0, 1.1, 0]);
  mat4Ortho(proj, -5, 5, -4, 4, 0.1, 100);
  mat4Mul(vp, proj, view);

  const ivory = hexToRgb(0xe8e3d9);
  const quiet = hexToRgb(0x747c7b);
  const amber = hexToRgb(0xe7ae58);
  const findingCoral = hexToRgb(0xf1796d);
  const bg = hexToRgb(0x171919);
  const defaultFill = hexToRgb(0x202424);

  const blocks: BlockItem[] = [];
  const traces: TraceItem[] = [];
  let disposed = false;
  let progress = 0;

  function addBlock(
    group: BlockItem['group'],
    size: [number, number, number],
    position: [number, number, number],
    color: Rgb = ivory,
    fill: Rgb = defaultFill
  ): BlockItem {
    const geom = buildBoxGeometry(size[0], size[1], size[2]);
    const item: BlockItem = {
      face: host.createMesh(geom.positions, geom.normals, geom.indices),
      edge: host.createLines(geom.edges, false),
      position,
      fill,
      color: [...color] as Rgb,
      group
    };
    blocks.push(item);
    return item;
  }

  function addTrace(group: TraceItem['group'], points: number[][], color: Rgb): void {
    const arr = new Float32Array(points.length * 3);
    for (let i = 0; i < points.length; i++) {
      arr[i * 3] = points[i][0];
      arr[i * 3 + 1] = points[i][1];
      arr[i * 3 + 2] = points[i][2];
    }
    traces.push({ geo: host.createLines(arr, true), color, group });
  }

  // The same route crosses three assemblies; only the center part is opened.
  addBlock('scene', [7.7, 0.16, 2.25], [0, -0.45, 0], quiet, bg);
  for (const x of [-2.7, 2.7]) {
    addBlock('scene', [1.6, 0.85, 1.55], [x, 0.05, 0], quiet);
    addBlock('scene', [1.7, 0.13, 1.7], [x, 0.55, 0], quiet);
    for (const z of [-0.45, 0, 0.45]) {
      addTrace('scene', [[x - 0.55, 0.62, z], [x + 0.55, 0.62, z]], quiet);
    }
  }
  addTrace('scene', [[-3.8, -0.33, 0], [3.8, -0.33, 0]], amber);
  addBlock('scene', [2.1, 0.25, 1.8], [0, -0.23, 0]);

  addBlock('lid', [2.05, 0.55, 1.8], [0, 0.4, 0]);
  for (const z of [-0.5, 0, 0.5]) {
    addTrace('lid', [[-0.7, 0.68, z], [0.7, 0.68, z]], ivory);
  }

  addBlock('layer', [1.7, 0.09, 1.5], [0, 0.06, 0], ivory, hexToRgb(0x282e2e));
  const leftConnection = addBlock('layer', [0.46, 0.14, 0.28], [-0.36, 0.18, 0]);
  const rightConnection = addBlock('layer', [0.46, 0.14, 0.28], [0.36, 0.18, 0]);
  addTrace('layer', [[-0.75, 0.12, 0], [-0.6, 0.12, 0]], ivory);
  addTrace('layer', [[0.6, 0.12, 0], [0.75, 0.12, 0]], ivory);
  addTrace('layer', [[-0.75, 0.12, 0.4], [0.75, 0.12, 0.4]], quiet);

  addTrace(
    'scope',
    [[-1.25, -0.31, -1.08], [1.25, -0.31, -1.08], [1.25, -0.31, 1.08], [-1.25, -0.31, 1.08], [-1.25, -0.31, -1.08]],
    amber
  );
  for (const x of [-0.9, 0.9]) {
    for (const z of [-0.72, 0.72]) {
      addTrace('guides', [[x, 0.12, z], [x, 2.7, z]], hexToRgb(0x46504f));
    }
  }
  addTrace(
    'marker',
    [[-0.15, 0.3, -0.18], [0.15, 0.3, -0.18], [0.15, 0.3, 0.18], [-0.15, 0.3, 0.18], [-0.15, 0.3, -0.18]],
    findingCoral
  );

  const identity = mat4Identity();

  function render(value: number) {
    if (disposed) return;
    progress = value;
    const state = inspectionState(value);
    const connColor = lerpRgb(ivory, findingCoral, state.finding);
    leftConnection.color = connColor;
    rightConnection.color = connColor;

    host.beginFrame([bg[0], bg[1], bg[2], 1]);
    for (const b of blocks) {
      const yOffset = b.group === 'lid' ? state.lidLift : b.group === 'layer' ? state.layerLift : 0;
      const model = mat4TRS(b.position[0], b.position[1] + yOffset, b.position[2]);
      host.drawMesh(b.face, vp, model, { color: b.fill, lit: false, polygonOffset: true });
      host.drawLines(b.edge, vp, model, b.color);
    }

    const lidMat = mat4TRS(0, state.lidLift, 0);
    const layerMat = mat4TRS(0, state.layerLift, 0);
    for (const t of traces) {
      if (t.group === 'scope' && state.selection <= 0.05) continue;
      if (t.group === 'guides' && state.lidLift <= 0.2) continue;
      if (t.group === 'marker' && state.finding <= 0.1) continue;
      const model =
        t.group === 'lid'
          ? lidMat
          : t.group === 'layer' || t.group === 'marker'
            ? layerMat
            : identity;
      host.drawLines(t.geo, vp, model, t.color);
    }

    canvas.dataset.progress = state.progress.toFixed(3);
    canvas.dataset.lidLift = state.lidLift.toFixed(3);
  }

  return {
    render,
    resize(width, height, dpr) {
      if (disposed || width <= 0 || height <= 0) return;
      host.setPixelRatio(Math.min(dpr, 1.5));
      host.resize(width, height);
      const aspect = width / height;
      const halfHeight = Math.max(3.7, 5.1 / aspect);
      mat4Ortho(proj, -halfHeight * aspect, halfHeight * aspect, -halfHeight, halfHeight, 0.1, 100);
      mat4Mul(vp, proj, view);
      render(progress);
    },
    dispose(forceContextLoss = true) {
      if (disposed) return;
      disposed = true;
      host.dispose(forceContextLoss);
    }
  };
}
