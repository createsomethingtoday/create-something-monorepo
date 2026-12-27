import type {
  OperatingBundleEvaluationSummary,
  OperatingBundlePlanResult,
  OperatingBundleV1,
  OperatingBundleZoomFrame,
  ProjectedAtlasCanvasEdge,
  ProjectedAtlasCanvasNode,
  ProjectedDrawDocument
} from '../../dist/operating-bundle.js';

export function evidenceDigest(value: unknown): string;
export function evaluateOperatingBundle(input: unknown): {
  bundle: OperatingBundleV1;
  evaluation: OperatingBundleEvaluationSummary;
};
export function planOperatingBundleChange(
  baselineInput: unknown,
  proposedInput: unknown,
  options?: {
    protectedNodeIds?: string[];
    includeDeclaredProtected?: boolean;
  }
): OperatingBundlePlanResult;
export function parseOperatingBundle(input: unknown): OperatingBundleV1;
export function resolveOperatingBundleZoom(
  bundle: OperatingBundleV1,
  zoomPath?: string[],
  evaluation?: OperatingBundleEvaluationSummary,
  plan?: OperatingBundlePlanResult
): OperatingBundleZoomFrame;
export function projectOperatingBundleToAtlasCanvas(
  bundle: OperatingBundleV1,
  options?: {
    zoomPath?: string[];
    evaluation?: OperatingBundleEvaluationSummary;
    plan?: OperatingBundlePlanResult;
    now?: string;
  }
): {
  frame: OperatingBundleZoomFrame;
  nodes: ProjectedAtlasCanvasNode[];
  edges: ProjectedAtlasCanvasEdge[];
};
export function projectOperatingBundleToDrawDocument(
  bundle: OperatingBundleV1,
  options?: {
    zoomPath?: string[];
    evaluation?: OperatingBundleEvaluationSummary;
    plan?: OperatingBundlePlanResult;
    documentId?: string;
    now?: string;
  }
): ProjectedDrawDocument;
export function bloodZoomOperatingBundle(
  bundle: unknown,
  options?: {
    zoomPath?: string[];
    baseline?: unknown;
    protectedNodeIds?: string[];
    includeDeclaredProtected?: boolean;
  }
): OperatingBundleZoomFrame;
export function bloodProjectAtlasCanvas(
  bundle: unknown,
  options?: {
    zoomPath?: string[];
    baseline?: unknown;
    protectedNodeIds?: string[];
    now?: string;
  }
): {
  frame: OperatingBundleZoomFrame;
  nodes: ProjectedAtlasCanvasNode[];
  edges: ProjectedAtlasCanvasEdge[];
};
export function bloodProjectDrawDocument(
  bundle: unknown,
  options?: {
    zoomPath?: string[];
    baseline?: unknown;
    protectedNodeIds?: string[];
    documentId?: string;
    now?: string;
  }
): ProjectedDrawDocument;
