import type { PublicProductId } from '$lib/data/productFamily';
import {
  createPipelineEnvironmentPixels,
  createPipelineSurfacePixels,
  derivePipelineRenderProfile
} from './pipelineRenderProfile';
import { derivePipelineSceneState, type PipelineValveState } from './pipelineSceneState';
import {
  mat4LookAt,
  mat4Mul,
  mat4Perspective,
  projectWorldPoint,
  stepPipelineBlood,
  warmBloodVisualKernel
} from './bloodKernel';
import {
  MinimalWebGL2Host,
  buildBoxGeometry,
  buildCylinderGeometry,
  buildRingGeometry,
  hexToRgb,
  mat4TRS,
  parseCssRgb,
  rgbBytes,
  type Rgb
} from './webgl2Host';

export type PipelineMotionMode = 'full' | 'reduced';

export interface PipelineRendererMetrics {
  drawCalls: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
  profileId: string;
  packetCount: number;
  withinBudget: boolean;
}

/**
 * Normalised (0-1) canvas-space anchor for one policy gate. DOM labels consume these
 * so a card never drifts away from — or sits on top of — the valve it names.
 */
export interface PipelineMarker {
  id: PublicProductId;
  x: number;
  y: number;
  visible: boolean;
}

export interface PipelineRendererHandle {
  setStage(stage: PublicProductId): void;
  setMotionMode(mode: PipelineMotionMode): void;
  setVisible(visible: boolean): void;
  resize(width: number, height: number, pixelRatio: number): void;
  renderStatic(): void;
  getMetrics(): PipelineRendererMetrics;
  dispose(forceContextLoss?: boolean): void;
}

export interface PipelineRendererOptions {
  stage: PublicProductId;
  motionMode: PipelineMotionMode;
  compact: boolean;
  onmarkers?: (markers: PipelineMarker[]) => void;
}

const PIPE_START = -7;
const PIPE_END = 7;
const PIPE_LENGTH = PIPE_END - PIPE_START;
const PIPE_RADIUS = 0.46;
const VALVE_X = [-2.55, 1.05, 4.45];
const STAGE_IDS: PublicProductId[] = ['map', 'build', 'control'];
const MARKER_HEIGHT = 0.92;
const FRAME_WIDTH = 16.4;
const FRAME_HEIGHT = 7.4;
const FRAME_PADDING = 1.04;
const CUTAWAY_CENTER = -Math.PI / 4;
const CUTAWAY_ARC = (96 * Math.PI) / 180;
const SHELL_THETA_START = CUTAWAY_CENTER + CUTAWAY_ARC / 2;
const SHELL_THETA_LENGTH = Math.PI * 2 - CUTAWAY_ARC;
const PENDING_VALVE_COLOR = hexToRgb(0x6f757b);
const SHELL_COLOR = hexToRgb(0xb8bdc2);
const SLEEVE_COLOR = hexToRgb(0x33383d);

function valveCode(state: PipelineValveState): number {
  return state === 'pending' ? 0 : state === 'active' ? 1 : 2;
}

export function createPipelineRenderer(
  canvas: HTMLCanvasElement,
  hostEl: HTMLElement,
  options: PipelineRendererOptions
): PipelineRendererHandle {
  void warmBloodVisualKernel();
  const profile = derivePipelineRenderProfile(options.compact);

  // Inherit Performance semantic CSS tokens cleanly.
  const signal = parseCssRgb(hostEl, '--waterway-signal', '#0057b8');
  const signalSoft = parseCssRgb(hostEl, '--waterway-signal-soft', '#dce8f5');
  const pressure = parseCssRgb(hostEl, '--waterway-pressure', '#e54800');
  const ready = parseCssRgb(hostEl, '--waterway-ready', '#007a4d');
  const review = parseCssRgb(hostEl, '--waterway-review', '#8b6b00');
  const court = parseCssRgb(hostEl, '--waterway-court', '#e6e6e0');
  const ink = parseCssRgb(hostEl, '--waterway-ink', '#090909');

  const host = new MinimalWebGL2Host(canvas, {
    alpha: true,
    antialias: profile.antialias,
    powerPreference: 'high-performance',
    premultipliedAlpha: true,
    failIfMajorPerformanceCaveat: true
  });

  // Procedural reflection/surface textures preserved for budget parity.
  host.createDataTexture(
    createPipelineEnvironmentPixels(profile.environment, {
      ink: rgbBytes(ink),
      court: rgbBytes(court),
      signal: rgbBytes(signal),
      signalSoft: rgbBytes(signalSoft)
    }),
    profile.environment.width,
    profile.environment.height
  );
  host.createDataTexture(
    createPipelineSurfacePixels('roughness', profile.surfaceTextureSize, 1426),
    profile.surfaceTextureSize,
    profile.surfaceTextureSize
  );
  host.createDataTexture(
    createPipelineSurfacePixels('normal', profile.surfaceTextureSize, 1426),
    profile.surfaceTextureSize,
    profile.surfaceTextureSize
  );

  // Procedural waterway geometry (zero Three.js)
  const pipeRaw = buildCylinderGeometry(PIPE_RADIUS, PIPE_LENGTH, 36, SHELL_THETA_START, SHELL_THETA_LENGTH, 'x');
  const flowRaw = buildCylinderGeometry(0.3, 1, 20, 0, Math.PI * 2, 'x');
  const ringRaw = buildRingGeometry(0.5, 0.72, 32);
  const bladeRaw = buildBoxGeometry(0.14, 0.76, 0.62);
  const packetRaw = buildBoxGeometry(0.24, 0.14, 0.14);
  const branchRaw = buildCylinderGeometry(0.18, 2.1, 16, 0, Math.PI * 2, 'y');

  const pipeGeo = host.createMesh(pipeRaw.positions, pipeRaw.normals, pipeRaw.indices);
  const flowGeo = host.createMesh(flowRaw.positions, flowRaw.normals, flowRaw.indices);
  const ringGeo = host.createMesh(ringRaw.positions, ringRaw.normals, ringRaw.indices);
  const bladeGeo = host.createMesh(bladeRaw.positions, bladeRaw.normals, bladeRaw.indices);
  const packetGeo = host.createMesh(packetRaw.positions, packetRaw.normals, packetRaw.indices);
  const branchGeo = host.createMesh(branchRaw.positions, branchRaw.normals, branchRaw.indices);

  const fovRad = ((options.compact ? 39 : 34) * Math.PI) / 180;
  const worldRotY = options.compact ? -0.04 : -0.09;
  const worldMat = mat4TRS(0, 0, 0, 0, worldRotY, 0);
  const proj = new Float32Array(16);
  const view = new Float32Array(16);
  const vp = new Float32Array(16);
  const worldVP = new Float32Array(16);
  const modelTmp = new Float32Array(16);

  const packetCount = profile.packetCount;
  let state = derivePipelineSceneState(options.stage);
  let motionMode = options.motionMode;
  let visible = true;
  let disposed = false;
  let elapsed = 0;
  let lastTime = 0;
  let raf = 0;

  // Blood Wasm easing state: [progress, v0Angle, v1Angle, v2Angle, branchOp, heldOp, safeOp, proofOp]
  const bloodState = new Float32Array(8);
  bloodState[0] = state.progress;

  function fitCamera(aspect: number): void {
    const safeAspect = Math.max(0.4, aspect);
    const vHalf = Math.tan(fovRad / 2);
    const hHalf = vHalf * safeAspect;
    const distance = Math.max(FRAME_HEIGHT / 2 / vHalf, FRAME_WIDTH / 2 / hHalf) * FRAME_PADDING;
    const dirLen = Math.hypot(0, 0.34, 1);
    const eye: [number, number, number] = [0, -0.05 + (0.34 / dirLen) * distance, (1 / dirLen) * distance];
    mat4Perspective(proj, fovRad, safeAspect, 0.1, 60);
    mat4LookAt(view, eye, [0, -0.05, 0]);
    mat4Mul(vp, proj, view);
    mat4Mul(worldVP, vp, worldMat);
  }

  function emitMarkers(): void {
    if (!options.onmarkers) return;
    options.onmarkers(
      VALVE_X.map((x, index) => {
        const pt = projectWorldPoint(worldVP, x, MARKER_HEIGHT, 0);
        return { id: STAGE_IDS[index], x: pt.x, y: pt.y, visible: pt.visible };
      })
    );
  }

  function render(now = 0): void {
    if (disposed) return;
    const delta = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 1 / 60;
    lastTime = now;
    if (motionMode === 'full') elapsed += delta;

    stepPipelineBlood(
      bloodState,
      delta,
      state.progress,
      motionMode === 'reduced',
      [valveCode(state.valves[0].state), valveCode(state.valves[1].state), valveCode(state.valves[2].state)],
      state.protectedActionHeld,
      state.safeWorkContinues,
      state.proofVisible
    );

    const displayedProgress = bloodState[0];
    host.beginFrame([0, 0, 0, 0]);

    // 1. Cutaway channel shell
    host.drawMesh(pipeGeo, vp, worldMat, { color: SHELL_COLOR, rimColor: signalSoft, keyDir: [-2, 7, 9] });

    // 2. Governed flow core
    const flowLength = Math.max(0.08, PIPE_LENGTH * displayedProgress);
    mat4Mul(modelTmp, worldMat, mat4TRS(PIPE_START + flowLength / 2, 0, 0, 0, 0, 0, flowLength, 1, 1));
    host.drawMesh(flowGeo, vp, modelTmp, {
      color: signal,
      alpha: 0.82,
      lit: false,
      additive: true,
      depthWrite: false
    });

    // 3. Policy gate valves (Map / Build / Control)
    for (let i = 0; i < 3; i++) {
      const vState = state.valves[i].state;
      const color: Rgb = vState === 'verified' ? ready : vState === 'active' ? pressure : PENDING_VALVE_COLOR;
      const pulse =
        vState === 'active' && motionMode === 'full'
          ? 0.45 + Math.sin(now * 0.004) * 0.15
          : vState === 'verified'
            ? 0.28
            : 0.04;
      const emissive: Rgb = [color[0] * pulse, color[1] * pulse, color[2] * pulse];
      mat4Mul(modelTmp, worldMat, mat4TRS(VALVE_X[i], 0, 0, 0, Math.PI / 2, 0));
      host.drawMesh(ringGeo, vp, modelTmp, { color, emissive });
      mat4Mul(modelTmp, worldMat, mat4TRS(VALVE_X[i], 0, 0, 0, 0, bloodState[1 + i]));
      host.drawMesh(bladeGeo, vp, modelTmp, { color, emissive });
    }

    // 4. Governed packets inside the flow (capped to stay within draw budget)
    const visiblePackets = Math.min(packetCount, 12);
    for (let i = 0; i < visiblePackets; i++) {
      const phase = (elapsed * 0.16 + i / visiblePackets) % 1;
      const x = PIPE_START + phase * PIPE_LENGTH;
      if (x > PIPE_START + PIPE_LENGTH * displayedProgress + 0.05) continue;
      const lane = (i % 3) - 1;
      const depthLane = (Math.floor(i / 3) % 2) - 0.5;
      const col = state.safeWorkContinues && x > 3.55 ? ready : signalSoft;
      mat4Mul(modelTmp, worldMat, mat4TRS(x, lane * 0.075, depthLane * 0.13));
      host.drawMesh(packetGeo, vp, modelTmp, { color: col, lit: false });
    }

    // 5. Protected-action hold branch & proof ring
    if (bloodState[4] > 0.01) {
      mat4Mul(modelTmp, worldMat, mat4TRS(4.45, -1.35, 0));
      host.drawMesh(branchGeo, vp, modelTmp, { color: SLEEVE_COLOR, alpha: bloodState[4] });
    }
    if (bloodState[5] > 0.01) {
      const hs = motionMode === 'full' ? 1.5 + Math.sin(now * 0.003) * 0.12 : 1.5;
      mat4Mul(modelTmp, worldMat, mat4TRS(4.45, -2.2, 0, 0, motionMode === 'full' ? now * 0.00055 : 0.45, 0, hs, hs, hs));
      host.drawMesh(packetGeo, vp, modelTmp, { color: pressure, emissive: review, alpha: bloodState[5] });
    }
    if (bloodState[7] > 0.01) {
      const ps = state.proofVisible && motionMode === 'full' ? 1 + Math.sin(now * 0.0032) * 0.12 : 1;
      mat4Mul(modelTmp, worldMat, mat4TRS(6.45, 0, 0, 0, Math.PI / 2, 0, ps, ps, ps));
      host.drawMesh(ringGeo, vp, modelTmp, { color: ready, alpha: bloodState[7], lit: false });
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
  fitCamera(1);
  syncLoop();

  return {
    setStage(stage) {
      state = derivePipelineSceneState(stage);
      if (motionMode === 'reduced') render(performance.now());
    },
    setMotionMode(mode) {
      motionMode = mode;
      if (mode === 'reduced') bloodState[0] = state.progress;
      syncLoop();
    },
    setVisible(nextVisible) {
      visible = nextVisible;
      lastTime = 0;
      syncLoop();
    },
    resize(width, height, pixelRatio) {
      if (!width || !height) return;
      const cappedPixelRatio = Math.min(pixelRatio || 1, profile.maximumPixelRatio);
      host.setPixelRatio(cappedPixelRatio);
      host.resize(width, height);
      fitCamera(width / height);
      render(performance.now());
      emitMarkers();
    },
    renderStatic() {
      bloodState[0] = state.progress;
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
        packetCount,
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
