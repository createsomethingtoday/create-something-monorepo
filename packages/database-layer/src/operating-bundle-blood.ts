/**
 * Browser-safe Blood Wasm host bridge for `create-something/operating-bundle.v1`.
 *
 * ZERO `node:*` imports: runs in browsers, Cloudflare Workers, and Node 20+.
 * Loads `operating-bundle.wasm` compiled from `packages/database-layer/blood/wasm/lib.blood`.
 */

import {
  OperatingBundleValidationError,
  type OperatingBundleEvaluationSummary,
  type OperatingBundlePlanResult,
  type OperatingBundleV1,
  type OperatingBundleValidationCode,
  type OperatingBundleZoomFrame,
  type ProjectedAtlasCanvasEdge,
  type ProjectedAtlasCanvasNode,
  type ProjectedDrawDocument
} from './operating-bundle.js';

type WasmBytes = ArrayBuffer | ArrayBufferView;

interface WasmMemoryLike {
  buffer: ArrayBuffer;
}

interface WasmInstanceLike {
  exports: Record<string, unknown>;
}

interface WebAssemblyLike {
  Module: new (bytes: WasmBytes) => unknown;
  Instance: new (mod: unknown, imports?: Record<string, unknown>) => WasmInstanceLike;
  compile(bytes: WasmBytes): Promise<unknown>;
}

function getWebAssembly(): WebAssemblyLike | undefined {
  return (globalThis as { WebAssembly?: WebAssemblyLike }).WebAssembly;
}

export interface OperatingBundleBloodExports {
  memory: WasmMemoryLike;
  __wasm_call_ctors?: () => void;
  blood_alloc(size: number, align: number): number;
  blood_free(ptr: number, size: number): void;
  ob_evaluate(inPtr: number, inLen: number, outPtr: number, outLen: number): number;
  ob_plan(inPtr: number, inLen: number, outPtr: number, outLen: number): number;
  ob_zoom(inPtr: number, inLen: number, outPtr: number, outLen: number): number;
  ob_project_atlas(inPtr: number, inLen: number, outPtr: number, outLen: number): number;
  ob_project_draw(inPtr: number, inLen: number, outPtr: number, outLen: number): number;
}

type BloodExportName =
  | 'ob_evaluate'
  | 'ob_plan'
  | 'ob_zoom'
  | 'ob_project_atlas'
  | 'ob_project_draw';

type BloodEnvelope<T> =
  | { ok: true; result: T }
  | { ok: false; code: string; path: string; error: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const INITIAL_OUT_CAP = 64 * 1024;
const MAX_OUT_CAP = 16 * 1024 * 1024;

let activeExports: OperatingBundleBloodExports | null = null;
let loadingPromise: Promise<boolean> | null = null;

function bindInstance(instance: WasmInstanceLike): boolean {
  const exports = instance.exports as unknown as OperatingBundleBloodExports;
  if (
    !exports.memory ||
    typeof exports.blood_alloc !== 'function' ||
    typeof exports.blood_free !== 'function' ||
    typeof exports.ob_evaluate !== 'function'
  ) {
    return false;
  }
  exports.__wasm_call_ctors?.();
  activeExports = exports;
  return true;
}

export function initOperatingBundleBloodWasmSync(bytes: WasmBytes): boolean {
  const wa = getWebAssembly();
  if (!wa) return false;
  const mod = new wa.Module(bytes);
  const instance = new wa.Instance(mod, {});
  return bindInstance(instance);
}

export async function initOperatingBundleBloodWasm(bytes: WasmBytes): Promise<boolean> {
  const wa = getWebAssembly();
  if (!wa) return false;
  const mod = await wa.compile(bytes);
  const instance = new wa.Instance(mod, {});
  return bindInstance(instance);
}

export function warmOperatingBundleBloodWasm(
  url = '/wasm/operating-bundle.wasm'
): Promise<boolean> {
  if (activeExports) return Promise.resolve(true);
  if (typeof fetch === 'undefined' || !getWebAssembly()) {
    return Promise.resolve(false);
  }
  if (!loadingPromise) {
    loadingPromise = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((buf) => initOperatingBundleBloodWasm(buf))
      .catch(() => {
        loadingPromise = null;
        return false;
      });
  }
  return loadingPromise;
}

export function isOperatingBundleBloodActive(): boolean {
  return activeExports !== null;
}

function requireExports(): OperatingBundleBloodExports {
  if (!activeExports) {
    throw new Error(
      'Operating Bundle Blood Wasm kernel is not initialized. Call initOperatingBundleBloodWasm* or warmOperatingBundleBloodWasm first.'
    );
  }
  return activeExports;
}

function callBloodJson<T>(fnName: BloodExportName, payload: unknown): T {
  const exports = requireExports();
  const inputText = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const inputBytes = encoder.encode(inputText);
  const inLen = inputBytes.byteLength;
  const inPtr = exports.blood_alloc(Math.max(1, inLen), 16) >>> 0;
  if (!inPtr) throw new Error('Blood Wasm allocation failed for input buffer.');

  try {
    // Rebuild view immediately before writing in case allocation grew memory.
    new Uint8Array(exports.memory.buffer, inPtr, inLen).set(inputBytes);

    let outCap = Math.max(INITIAL_OUT_CAP, inLen * 4);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (outCap > MAX_OUT_CAP) {
        throw new Error('Blood Wasm output exceeded maximum buffer size.');
      }
      const outPtr = exports.blood_alloc(outCap, 16) >>> 0;
      if (!outPtr) throw new Error('Blood Wasm allocation failed for output buffer.');
      try {
        const written = exports[fnName](inPtr, inLen, outPtr, outCap);
        if (written < 0) {
          const needed = -written;
          outCap = Math.max(outCap * 2, needed + 16);
          continue;
        }
        // Rebuild view after Wasm call in case internal allocations grew memory.
        const outBytes = new Uint8Array(exports.memory.buffer, outPtr, written).slice();
        const envelope = JSON.parse(decoder.decode(outBytes)) as BloodEnvelope<T>;
        if (!envelope.ok) {
          throw new OperatingBundleValidationError(
            envelope.code as OperatingBundleValidationCode,
            envelope.path,
            envelope.error
          );
        }
        return envelope.result;
      } finally {
        exports.blood_free(outPtr, outCap);
      }
    }
    throw new Error(`Blood Wasm call ${fnName} did not converge on output buffer size.`);
  } finally {
    exports.blood_free(inPtr, Math.max(1, inLen));
  }
}

export function bloodEvaluateOperatingBundle(bundle: unknown): OperatingBundleEvaluationSummary {
  return callBloodJson<OperatingBundleEvaluationSummary>('ob_evaluate', bundle);
}

export function bloodPlanOperatingBundleChange(
  baseline: unknown,
  proposed: unknown,
  options: { protectedNodeIds?: string[]; includeDeclaredProtected?: boolean } = {}
): OperatingBundlePlanResult {
  return callBloodJson<OperatingBundlePlanResult>('ob_plan', {
    baseline,
    proposed,
    ...(options.protectedNodeIds ? { protectedNodeIds: options.protectedNodeIds } : {}),
    ...(options.includeDeclaredProtected !== undefined
      ? { includeDeclaredProtected: options.includeDeclaredProtected }
      : {})
  });
}

export function bloodZoomOperatingBundle(
  bundle: unknown,
  options: {
    zoomPath?: string[];
    baseline?: unknown;
    protectedNodeIds?: string[];
    includeDeclaredProtected?: boolean;
  } = {}
): OperatingBundleZoomFrame {
  return callBloodJson<OperatingBundleZoomFrame>('ob_zoom', {
    bundle,
    zoomPath: options.zoomPath ?? [],
    ...(options.baseline ? { baseline: options.baseline } : {}),
    ...(options.protectedNodeIds ? { protectedNodeIds: options.protectedNodeIds } : {}),
    ...(options.includeDeclaredProtected !== undefined
      ? { includeDeclaredProtected: options.includeDeclaredProtected }
      : {})
  });
}

export function bloodProjectAtlasCanvas(
  bundle: unknown,
  options: {
    zoomPath?: string[];
    baseline?: unknown;
    protectedNodeIds?: string[];
    now?: string;
  } = {}
): {
  frame: OperatingBundleZoomFrame;
  nodes: ProjectedAtlasCanvasNode[];
  edges: ProjectedAtlasCanvasEdge[];
} {
  return callBloodJson('ob_project_atlas', {
    bundle,
    zoomPath: options.zoomPath ?? [],
    ...(options.baseline ? { baseline: options.baseline } : {}),
    ...(options.protectedNodeIds ? { protectedNodeIds: options.protectedNodeIds } : {}),
    ...(options.now ? { now: options.now } : {})
  });
}

export function bloodProjectDrawDocument(
  bundle: unknown,
  options: {
    zoomPath?: string[];
    baseline?: unknown;
    protectedNodeIds?: string[];
    documentId?: string;
    now?: string;
  } = {}
): ProjectedDrawDocument {
  return callBloodJson<ProjectedDrawDocument>('ob_project_draw', {
    bundle,
    zoomPath: options.zoomPath ?? [],
    ...(options.baseline ? { baseline: options.baseline } : {}),
    ...(options.protectedNodeIds ? { protectedNodeIds: options.protectedNodeIds } : {}),
    ...(options.documentId ? { documentId: options.documentId } : {}),
    ...(options.now ? { now: options.now } : {})
  });
}

export type { OperatingBundleV1 };
