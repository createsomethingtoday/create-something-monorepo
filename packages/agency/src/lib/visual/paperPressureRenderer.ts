import type { PaperWorkflowStageId } from '$lib/data/paperWorkflow';
import {
  createPipelineEnvironmentPixels,
  createPipelineSurfacePixels
} from './pipelineRenderProfile';
import {
  mat4LookAt,
  mat4Mul,
  mat4Perspective,
  morphPaperBlood,
  warmBloodVisualKernel
} from './bloodKernel';
import {
  MinimalWebGL2Host,
  buildBoxGeometry,
  buildPlaneGeometry,
  buildRingGeometry,
  lerpRgb,
  mat4TRS,
  parseCssRgb,
  rgbBytes
} from './webgl2Host';

export type PaperPressureMotionMode = 'full' | 'reduced';

export interface PaperPressureRendererMetrics {
  drawCalls: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
  profileId: string;
  withinBudget: boolean;
}

export interface PaperPressureRendererHandle {
  setStage(stage: PaperWorkflowStageId): void;
  setMotionMode(mode: PaperPressureMotionMode): void;
  setVisible(visible: boolean): void;
  resize(width: number, height: number, pixelRatio: number): void;
  renderStatic(): void;
  getMetrics(): PaperPressureRendererMetrics;
  dispose(forceContextLoss?: boolean): void;
}

interface PaperPressureRendererOptions {
  stage: PaperWorkflowStageId;
  motionMode: PaperPressureMotionMode;
  compact: boolean;
}

interface PaperPressureRenderProfile {
  id: 'paper-pressure-desktop-v3' | 'paper-pressure-compact-v3';
  antialias: boolean;
  maximumPixelRatio: number;
  segments: number;
  environment: { width: number; height: number };
  surfaceTextureSize: number;
  budgets: { drawCalls: number; geometries: number; textures: number };
}

const STAGE_INDEX: Record<PaperWorkflowStageId, number> = { map: 0, build: 1, control: 2 };

function deriveProfile(compact: boolean): PaperPressureRenderProfile {
  return compact
    ? {
        id: 'paper-pressure-compact-v3',
        antialias: false,
        maximumPixelRatio: 1.2,
        segments: 32,
        environment: { width: 24, height: 64 },
        surfaceTextureSize: 32,
        budgets: { drawCalls: 12, geometries: 10, textures: 4 }
      }
    : {
        id: 'paper-pressure-desktop-v3',
        antialias: true,
        maximumPixelRatio: 1.6,
        segments: 48,
        environment: { width: 48, height: 96 },
        surfaceTextureSize: 64,
        budgets: { drawCalls: 12, geometries: 10, textures: 4 }
      };
}

function hashNoise(index: number, channel: number): number {
  const value = Math.sin(index * 91.345 + channel * 47.77) * 43_758.5453;
  return (value - Math.floor(value)) * 2 - 1;
}

function smoothstep(x: number, edge0: number, edge1: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function createPaperPressureRenderer(
  canvas: HTMLCanvasElement,
  hostEl: HTMLElement,
  options: PaperPressureRendererOptions
): PaperPressureRendererHandle {
  void warmBloodVisualKernel();
  const profile = deriveProfile(options.compact);
  const ink = parseCssRgb(hostEl, '--paper-pressure-ink', '#090909');
  const sheet = parseCssRgb(hostEl, '--paper-pressure-sheet', '#ffffff');
  const signal = parseCssRgb(hostEl, '--paper-pressure-signal', '#3157d5');
  const review = parseCssRgb(hostEl, '--paper-pressure-review', '#7255c8');
  const stop = parseCssRgb(hostEl, '--paper-pressure-stop', '#b4312f');

  const host = new MinimalWebGL2Host(canvas, {
    alpha: true,
    antialias: profile.antialias,
    powerPreference: 'high-performance',
    premultipliedAlpha: true,
    failIfMajorPerformanceCaveat: true
  });

  // Author deterministic surface and environment lookup textures for budget continuity.
  const signalSoft = lerpRgb(sheet, signal, 0.12);
  host.createDataTexture(
    createPipelineEnvironmentPixels(profile.environment, {
      ink: rgbBytes(ink),
      court: rgbBytes(sheet),
      signal: rgbBytes(signal),
      signalSoft: rgbBytes(signalSoft)
    }),
    profile.environment.width,
    profile.environment.height
  );
  host.createDataTexture(
    createPipelineSurfacePixels('roughness', profile.surfaceTextureSize, 20260801),
    profile.surfaceTextureSize,
    profile.surfaceTextureSize
  );
  host.createDataTexture(
    createPipelineSurfacePixels('normal', profile.surfaceTextureSize, 20260801),
    profile.surfaceTextureSize,
    profile.surfaceTextureSize
  );

  const plane = buildPlaneGeometry(5.7, 4.2, profile.segments, profile.segments);
  const vertexCount = plane.positions.length / 3;
  const compressed = new Float32Array(vertexCount * 3);
  const opening = new Float32Array(vertexCount * 3);
  const settled = new Float32Array(vertexCount * 3);
  const morphed = new Float32Array(vertexCount * 3);

  for (let i = 0; i < vertexCount; i++) {
    const flatX = plane.positions[i * 3];
    const flatY = plane.positions[i * 3 + 1];
    const u = flatX / 5.7 + 0.5;
    const v = flatY / 4.2 + 0.5;
    const ridgeA = Math.abs(Math.sin(u * Math.PI * 9 + v * Math.PI * 3.5)) - 0.5;
    const ridgeB = Math.abs(Math.sin(v * Math.PI * 11 - u * Math.PI * 4.2)) - 0.5;
    const ridgeC = Math.abs(Math.sin((u + v) * Math.PI * 7.5)) - 0.5;
    const theta = u * Math.PI * 2 + Math.sin(v * Math.PI * 4) * 0.32 + ridgeB * 0.18;
    const phi = 0.2 + v * (Math.PI - 0.4) + ridgeC * 0.11;
    const radius = 1.3 + ridgeA * 0.24 + ridgeB * 0.17 + ridgeC * 0.11;
    const sphereX = Math.sin(phi) * Math.cos(theta) * radius;
    const sphereY = Math.cos(phi) * radius;
    const sphereZ = Math.sin(phi) * Math.sin(theta) * radius;
    const creaseField =
      Math.sin(flatX * 4.2 + flatY * 1.7) * 0.055 +
      Math.sin(flatY * 6.1 - flatX * 1.2) * 0.035 +
      hashNoise(i, 1) * 0.006;

    compressed.set([sphereX + 0.28, sphereY, sphereZ], i * 3);
    opening.set(
      [flatX * 0.72 + sphereX * 0.28 + 0.16, flatY * 0.72 + sphereY * 0.28, sphereZ * 0.27 + Math.sin(flatX * 2.25) * 0.22 + creaseField],
      i * 3
    );
    settled.set([flatX * 0.9, flatY * 0.82, creaseField + Math.exp(-(flatX * flatX) / 0.07) * 0.15], i * 3);
  }

  const paperGeo = host.createMesh(plane.positions, plane.normals, plane.indices, true);
  const routeGeo = host.createLines(
    new Float32Array([-2.1, 0.48, 0.62, -0.55, 0.48, 0.72, 0.35, -0.16, 0.68, 2.1, -0.16, 0.58]),
    true
  );
  const barRaw = buildBoxGeometry(0.13, 3.8, 0.18);
  const topRaw = buildBoxGeometry(0.8, 0.13, 0.18);
  const barGeo = host.createMesh(barRaw.positions, barRaw.normals, barRaw.indices);
  const topGeo = host.createMesh(topRaw.positions, topRaw.normals, topRaw.indices);
  const ringRaw = buildRingGeometry(0.5, 0.59, 48);
  const stampGeo = host.createMesh(ringRaw.positions, ringRaw.normals, ringRaw.indices);

  const fovRad = ((options.compact ? 34 : 31) * Math.PI) / 180;
  const proj = new Float32Array(16);
  const view = new Float32Array(16);
  const vp = new Float32Array(16);
  const modelTmp = new Float32Array(16);
  let aspect = 1;

  let stage = options.stage;
  let stageProgress = STAGE_INDEX[stage];
  let stageVelocity = 0;
  let motionMode = options.motionMode;
  let visible = true;
  let disposed = false;
  let elapsed = 0;
  let lastTime = 0;
  let raf = 0;

  function render(now = 0): void {
    if (disposed) return;
    const delta = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 1 / 60;
    lastTime = now;
    if (motionMode === 'full') elapsed += delta;
    const targetProgress = STAGE_INDEX[stage];
    if (motionMode === 'reduced') {
      stageProgress = targetProgress;
      stageVelocity = 0;
    } else {
      stageVelocity += ((targetProgress - stageProgress) * 38 - stageVelocity * 11) * delta;
      stageProgress = Math.max(0, Math.min(2, stageProgress + stageVelocity * delta));
    }

    morphPaperBlood(compressed, opening, settled, morphed, stageProgress);
    host.updatePositions(paperGeo, morphed);

    const wideCanvas = aspect >= 1.05;
    const camZ =
      (wideCanvas ? 5.75 : 7.2) +
      ((wideCanvas ? 7.45 : 9.1) - (wideCanvas ? 5.75 : 7.2)) * smoothstep(stageProgress, 0, 1);
    mat4Perspective(proj, fovRad, aspect, 0.1, 40);
    mat4LookAt(view, [0.25, 0.08, camZ], [0, 0, 0]);
    mat4Mul(vp, proj, view);

    const worldMat = mat4TRS(
      0,
      0,
      0,
      -0.08 + (motionMode === 'full' ? Math.sin(elapsed * 0.38) * 0.018 : 0),
      -0.2 + stageProgress * 0.08,
      0.02 - stageProgress * 0.015
    );

    const buildWeight = 1 - Math.min(1, Math.abs(stageProgress - 1));
    const controlWeight = Math.max(0, Math.min(1, stageProgress - 1));

    host.beginFrame([0, 0, 0, 0]);
    host.drawMesh(paperGeo, vp, worldMat, {
      color: sheet,
      rimColor: signal,
      keyDir: [-5, 7, 8],
      flatShading: true
    });
    if (buildWeight > 0.01) {
      host.drawLines(routeGeo, vp, worldMat, review, buildWeight * 0.92);
    }
    if (controlWeight > 0.01) {
      const alpha = controlWeight * 0.92;
      mat4Mul(modelTmp, worldMat, mat4TRS(2.78, 0, 0.18));
      host.drawMesh(barGeo, vp, modelTmp, { color: ink, alpha });
      mat4Mul(modelTmp, worldMat, mat4TRS(2.44, 1.84, 0.18));
      host.drawMesh(topGeo, vp, modelTmp, { color: ink, alpha });
      mat4Mul(modelTmp, worldMat, mat4TRS(2.44, -1.84, 0.18));
      host.drawMesh(topGeo, vp, modelTmp, { color: ink, alpha });
      const s = 0.8 + controlWeight * 0.2;
      mat4Mul(modelTmp, worldMat, mat4TRS(1.25, -0.92, 0.25, 0, 0, -0.14, s, s, s));
      host.drawMesh(stampGeo, vp, modelTmp, { color: stop, alpha: controlWeight * 0.95, lit: false });
    }
  }

  function loop(now: number): void {
    if (disposed || !visible || motionMode !== 'full') {
      raf = 0;
      return;
    }
    render(now);
    raf = requestAnimationFrame(loop);
  }

  function syncLoop(): void {
    if (disposed) return;
    if (visible && motionMode === 'full') {
      if (!raf) raf = requestAnimationFrame(loop);
    } else {
      cancelAnimationFrame(raf);
      raf = 0;
      render(performance.now());
    }
  }

  host.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.maximumPixelRatio));
  syncLoop();

  return {
    setStage(nextStage) {
      stage = nextStage;
      if (motionMode === 'reduced') render(performance.now());
    },
    setMotionMode(nextMode) {
      motionMode = nextMode;
      syncLoop();
    },
    setVisible(nextVisible) {
      visible = nextVisible;
      lastTime = 0;
      syncLoop();
    },
    resize(width, height, pixelRatio) {
      if (!width || !height) return;
      aspect = width / height;
      host.setPixelRatio(Math.min(pixelRatio || 1, profile.maximumPixelRatio));
      host.resize(width, height);
      render(performance.now());
    },
    renderStatic() {
      stageProgress = STAGE_INDEX[stage];
      stageVelocity = 0;
      render(performance.now());
    },
    getMetrics() {
      const s = host.stats();
      return {
        drawCalls: s.drawCalls,
        geometries: s.geometries,
        textures: s.textures,
        pixelRatio: host.getPixelRatio(),
        profileId: profile.id,
        withinBudget:
          s.drawCalls <= profile.budgets.drawCalls &&
          s.geometries <= profile.budgets.geometries &&
          s.textures <= profile.budgets.textures
      };
    },
    dispose(forceContextLoss = true) {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      raf = 0;
      host.dispose(forceContextLoss);
    }
  };
}
