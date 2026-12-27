import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

import type {
  OperatingBundleEvaluationSummary,
  OperatingBundlePlanResult,
  OperatingBundleV1,
  OperatingBundleZoomFrame,
  ProjectedDrawDocument
} from '@create-something/database-layer/operating-bundle';
import {
  projectOperatingBundleToAtlasCanvas,
  projectOperatingBundleToDrawDocument,
  resolveOperatingBundleZoom
} from '@create-something/database-layer/operating-bundle';
import {
  evaluateOperatingBundle,
  planOperatingBundleChange
} from '@create-something/database-layer/operating-bundle/runtime';

import { readSession, writeSession } from './store.js';
import type { AtlasCanvasEdge, AtlasCanvasNode, AtlasSession } from './types.js';

const require = createRequire(import.meta.url);

export async function loadExampleOperatingBundle(): Promise<OperatingBundleV1> {
  const examplePath = require.resolve(
    '@create-something/database-layer/operating-bundle/v1/examples/release-promotion.json'
  );
  return JSON.parse(await readFile(examplePath, 'utf8')) as OperatingBundleV1;
}

export function evaluateOperatingBundleInput(
  input: unknown,
  options: {
    baseline?: unknown;
    protectedNodeIds?: string[];
    zoomPath?: string[];
  } = {}
): {
  bundle: OperatingBundleV1;
  evaluation: OperatingBundleEvaluationSummary;
  plan: OperatingBundlePlanResult | null;
  zoom: OperatingBundleZoomFrame;
  canvas: { nodes: AtlasCanvasNode[]; edges: AtlasCanvasEdge[] };
} {
  const { bundle, evaluation } = evaluateOperatingBundle(input);
  const plan = options.baseline
    ? planOperatingBundleChange(options.baseline, bundle, {
        protectedNodeIds: options.protectedNodeIds ?? []
      })
    : null;
  const projected = projectOperatingBundleToAtlasCanvas(bundle, {
    zoomPath: options.zoomPath ?? [],
    evaluation,
    plan: plan ?? undefined
  });
  return {
    bundle,
    evaluation,
    plan,
    zoom: projected.frame,
    canvas: {
      nodes: projected.nodes,
      edges: projected.edges
    }
  };
}

export async function getSessionOperatingBundle(
  sessionId: string,
  cwd = process.cwd()
): Promise<{
  bundle: OperatingBundleV1 | null;
  baseline: OperatingBundleV1 | null;
  evaluation: OperatingBundleEvaluationSummary | null;
  plan: OperatingBundlePlanResult | null;
  zoom: OperatingBundleZoomFrame | null;
}> {
  const session = await readSession(sessionId, cwd);
  if (!session.operatingBundle) {
    return { bundle: null, baseline: null, evaluation: null, plan: null, zoom: null };
  }
  const result = evaluateOperatingBundleInput(session.operatingBundle, {
    baseline: session.operatingBundleBaseline ?? session.operatingBundle
  });
  return {
    bundle: result.bundle,
    baseline: session.operatingBundleBaseline ?? null,
    evaluation: result.evaluation,
    plan: result.plan,
    zoom: result.zoom
  };
}

export async function importSessionOperatingBundle(
  sessionId: string,
  input: unknown,
  options: { cwd?: string; setBaseline?: boolean } = {}
): Promise<{
  session: AtlasSession;
  evaluation: OperatingBundleEvaluationSummary;
  plan: OperatingBundlePlanResult | null;
  zoom: OperatingBundleZoomFrame;
}> {
  const cwd = options.cwd ?? process.cwd();
  const session = await readSession(sessionId, cwd);
  const setBaseline = options.setBaseline !== false;
  const baseline = setBaseline ? undefined : (session.operatingBundleBaseline ?? undefined);
  const evaluated = evaluateOperatingBundleInput(input, { baseline });
  const nextSession: AtlasSession = {
    ...session,
    updatedAt: new Date().toISOString(),
    operatingBundle: evaluated.bundle,
    operatingBundleBaseline: setBaseline
      ? evaluated.bundle
      : (session.operatingBundleBaseline ?? evaluated.bundle),
    canvas: {
      nodes: evaluated.canvas.nodes,
      edges: evaluated.canvas.edges
    }
  };
  const written = await writeSession(nextSession, cwd);
  return {
    session: written,
    evaluation: evaluated.evaluation,
    plan: evaluated.plan,
    zoom: evaluated.zoom
  };
}

export async function evaluateSessionOperatingBundle(
  sessionId: string,
  input: {
    bundle?: unknown;
    baseline?: unknown;
    protectedNodeIds?: string[];
    zoomPath?: string[];
    apply?: boolean;
    setBaseline?: boolean;
  },
  options: { cwd?: string } = {}
): Promise<{
  session?: AtlasSession;
  bundle: OperatingBundleV1;
  evaluation: OperatingBundleEvaluationSummary;
  plan: OperatingBundlePlanResult | null;
  zoom: OperatingBundleZoomFrame;
  canvas: { nodes: AtlasCanvasNode[]; edges: AtlasCanvasEdge[] };
}> {
  const cwd = options.cwd ?? process.cwd();
  const session = await readSession(sessionId, cwd);
  const targetBundle = input.bundle ?? session.operatingBundle;
  if (!targetBundle) {
    throw new Error('No operating bundle provided or attached to this session.');
  }
  const baseline = input.baseline ?? session.operatingBundleBaseline ?? session.operatingBundle;
  const evaluated = evaluateOperatingBundleInput(targetBundle, {
    baseline,
    protectedNodeIds: input.protectedNodeIds,
    zoomPath: input.zoomPath
  });
  let written: AtlasSession | undefined;
  if (input.apply) {
    const rootProjected = projectOperatingBundleToAtlasCanvas(evaluated.bundle, {
      zoomPath: [],
      evaluation: evaluated.evaluation,
      plan: evaluated.plan ?? undefined
    });
    written = await writeSession(
      {
        ...session,
        updatedAt: new Date().toISOString(),
        operatingBundle: evaluated.bundle,
        operatingBundleBaseline: input.setBaseline
          ? evaluated.bundle
          : (session.operatingBundleBaseline ?? evaluated.bundle),
        canvas: {
          nodes: rootProjected.nodes,
          edges: rootProjected.edges
        }
      },
      cwd
    );
  }
  return {
    ...(written ? { session: written } : {}),
    ...evaluated
  };
}

export async function zoomSessionOperatingBundle(
  sessionId: string,
  zoomPath: string[],
  options: { cwd?: string } = {}
): Promise<{
  frame: OperatingBundleZoomFrame;
  canvas: { nodes: AtlasCanvasNode[]; edges: AtlasCanvasEdge[] };
  evaluation: OperatingBundleEvaluationSummary;
  plan: OperatingBundlePlanResult | null;
}> {
  const cwd = options.cwd ?? process.cwd();
  const session = await readSession(sessionId, cwd);
  if (!session.operatingBundle) {
    throw new Error('No operating bundle is attached to this session.');
  }
  const { bundle, evaluation } = evaluateOperatingBundle(session.operatingBundle);
  const plan = session.operatingBundleBaseline
    ? planOperatingBundleChange(session.operatingBundleBaseline, bundle)
    : null;
  const projected = projectOperatingBundleToAtlasCanvas(bundle, {
    zoomPath,
    evaluation,
    plan: plan ?? undefined
  });
  const frame = resolveOperatingBundleZoom(bundle, zoomPath, evaluation, plan ?? undefined);
  return {
    frame,
    canvas: {
      nodes: projected.nodes,
      edges: projected.edges
    },
    evaluation,
    plan
  };
}

export async function exportSessionOperatingBundleDrawJson(
  sessionId: string,
  zoomPath: string[],
  options: { cwd?: string; bundle?: unknown; baseline?: unknown } = {}
): Promise<ProjectedDrawDocument> {
  const cwd = options.cwd ?? process.cwd();
  const session = await readSession(sessionId, cwd);
  const targetBundle = options.bundle ?? session.operatingBundle;
  if (!targetBundle) {
    throw new Error('No operating bundle provided or attached to this session.');
  }
  const { bundle, evaluation } = evaluateOperatingBundle(targetBundle);
  const baseline = options.baseline ?? session.operatingBundleBaseline ?? session.operatingBundle;
  const plan = baseline ? planOperatingBundleChange(baseline, bundle) : undefined;
  return projectOperatingBundleToDrawDocument(bundle, {
    zoomPath,
    evaluation,
    plan
  });
}
