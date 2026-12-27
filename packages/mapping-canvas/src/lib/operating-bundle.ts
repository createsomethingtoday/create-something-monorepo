import {
  OPERATING_BUNDLE_SCHEMA,
  composeOperatingBundleTopology,
  operatingBundleDrawNodeId,
  parseOperatingBundle,
  planOperatingBundleChangeBrowser,
  projectOperatingBundleToDrawDocument,
  resolveOperatingBundleZoom,
  simulateOperatingBundleWorkflowsBrowser,
  type OperatingBundleEvaluationSummary,
  type OperatingBundlePlanResult,
  type OperatingBundleSimulationSummary,
  type OperatingBundleV1,
  type OperatingBundleZoomFrame
} from '@create-something/database-layer/operating-bundle';

export { operatingBundleDrawNodeId };
import {
  bloodEvaluateOperatingBundle,
  bloodPlanOperatingBundleChange,
  bloodProjectDrawDocument,
  bloodZoomOperatingBundle,
  isOperatingBundleBloodActive,
  warmOperatingBundleBloodWasm
} from '@create-something/database-layer/operating-bundle/blood';
import releasePromotionExample from '@create-something/database-layer/operating-bundle/v1/examples/release-promotion.json';
import { isDocument, type CanvasDocument } from './document';

export const RELEASE_PROMOTION_EXAMPLE_BUNDLE = releasePromotionExample as OperatingBundleV1;

export function warmDrawOperatingBundleBloodWasm(): Promise<boolean> {
  return warmOperatingBundleBloodWasm('/wasm/operating-bundle.wasm');
}

export function isDrawOperatingBundleBloodActive(): boolean {
  return isOperatingBundleBloodActive();
}

export interface DrawOperatingBundleEvaluation {
  bundle: OperatingBundleV1;
  evaluation: OperatingBundleEvaluationSummary;
  simulation: OperatingBundleSimulationSummary;
  plan: OperatingBundlePlanResult | null;
  zoom: OperatingBundleZoomFrame;
}

export function isOperatingBundleJson(value: unknown): boolean {
  return Boolean(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      (value as { schemaVersion?: unknown }).schemaVersion === OPERATING_BUNDLE_SCHEMA
  );
}

export function evaluateDrawOperatingBundle(
  rawInput: unknown,
  options: {
    baseline?: OperatingBundleV1 | null;
    zoomPath?: string[];
    protectedNodeIds?: string[];
  } = {}
): DrawOperatingBundleEvaluation {
  if (isOperatingBundleBloodActive()) {
    const bundle = parseOperatingBundle(rawInput);
    const evaluation = bloodEvaluateOperatingBundle(bundle);
    const plan = options.baseline
      ? bloodPlanOperatingBundleChange(options.baseline, bundle, {
          protectedNodeIds: options.protectedNodeIds
        })
      : null;
    const zoom = bloodZoomOperatingBundle(bundle, {
      zoomPath: options.zoomPath ?? [],
      ...(options.baseline ? { baseline: options.baseline } : {}),
      protectedNodeIds: options.protectedNodeIds
    });
    return {
      bundle,
      evaluation,
      simulation: evaluation.simulation,
      plan,
      zoom
    };
  }

  const bundle = parseOperatingBundle(rawInput);
  // Compose ontology unconditionally so conflicting shared-node/edge definitions fail closed
  // before reporting ontologyValid or simulation results (parity with Blood Wasm).
  const composed = composeOperatingBundleTopology(bundle);
  const simulation = simulateOperatingBundleWorkflowsBrowser(bundle);
  const plan = options.baseline
    ? planOperatingBundleChangeBrowser(options.baseline, bundle, {
        protectedNodeIds: options.protectedNodeIds
      })
    : null;

  const wfByRef = new Map(simulation.workflows.map((wf) => [wf.workflowRef, wf]));
  const verification =
    simulation.workflows.length > 0 && simulation.passedCount > 0 && simulation.allPassed
      ? 'simulated'
      : 'unverified';
  const verificationRank = (stage: OperatingBundleEvaluationSummary['verification']): number =>
    stage === 'verified' ? 3 : stage === 'observed' ? 2 : stage === 'simulated' ? 1 : 0;
  const nodeVerification: OperatingBundleEvaluationSummary['nodeVerification'] = {};
  const allGraphs = [bundle.root, ...Object.values(bundle.subgraphs ?? {})];
  for (const graph of allGraphs) {
    for (const node of graph.nodes) {
      let stage: OperatingBundleEvaluationSummary['verification'] = verification;
      if (node.workflowRef) {
        const wf = wfByRef.get(node.workflowRef);
        stage =
          wf && wf.compiled && wf.allPassed && wf.passedCount > 0 ? 'simulated' : 'unverified';
      }
      const prev = nodeVerification[node.id];
      if (prev === undefined || verificationRank(stage) < verificationRank(prev)) {
        nodeVerification[node.id] = stage;
      }
    }
  }
  const unresolved: string[] = [];
  for (const [ref, entry] of Object.entries(bundle.evidenceGraphs ?? {})) {
    if (!entry.graph) unresolved.push(`evidence_graph_not_attached:${ref}`);
  }
  if (!Object.values(bundle.evidenceGraphs ?? {}).some((entry) => Boolean(entry.graph))) {
    unresolved.push('runtime_to_substrate');
  }

  const evaluation: OperatingBundleEvaluationSummary = {
    schemaVersion: 'create-something/operating-bundle-evaluation.v1',
    bundleId: bundle.id,
    authority: 'read_only',
    provenance: 'declared',
    verification,
    topologyDigest: plan?.proposedDigest ?? 'browser-preview',
    nodeCount: composed.nodes.length,
    edgeCount: composed.edges.length,
    subgraphCount: Object.keys(bundle.subgraphs ?? {}).length,
    workflowCount: simulation.workflows.length,
    evidenceGraphCount: Object.keys(bundle.evidenceGraphs ?? {}).length,
    ontologyValid: true,
    nodeVerification,
    simulation,
    evidence: Object.entries(bundle.evidenceGraphs ?? {}).map(([ref, entry]) => ({
      evidenceGraphRef: ref,
      attached: Boolean(entry.graph),
      evidenceRef: entry.evidenceRef,
      digestValid: false,
      hasSignedRuntimeChain: false,
      boundActionIds: [],
      unresolved: entry.graph ? [] : [`evidence_graph_not_attached:${ref}`],
      verification: 'unverified'
    })),
    unresolved: [...new Set(unresolved)].sort(),
    limits: [
      'Browser preview validates structure, modeled ontology impact, and replay expectations offline.',
      'Load /wasm/operating-bundle.wasm for Blood Wasm SHA-256 verification and full evidence checks.',
      'Authority remains review_only; no live action is executed.'
    ]
  };

  const zoom = resolveOperatingBundleZoom(
    bundle,
    options.zoomPath ?? [],
    evaluation,
    plan ?? undefined
  );

  return {
    bundle,
    evaluation,
    simulation,
    plan,
    zoom
  };
}

export function projectBundleToDrawDocument(
  bundle: OperatingBundleV1,
  options: {
    zoomPath?: string[];
    evaluation?: OperatingBundleEvaluationSummary;
    plan?: OperatingBundlePlanResult | null;
    baseline?: OperatingBundleV1 | null;
    documentId?: string;
    now?: string;
  } = {}
): CanvasDocument {
  const useBloodProjection =
    isOperatingBundleBloodActive() && (!options.plan || Boolean(options.baseline));
  const projected = useBloodProjection
    ? bloodProjectDrawDocument(bundle, {
        zoomPath: options.zoomPath,
        ...(options.baseline ? { baseline: options.baseline } : {}),
        documentId: options.documentId,
        now: options.now
      })
    : projectOperatingBundleToDrawDocument(bundle, {
        zoomPath: options.zoomPath,
        evaluation: options.evaluation,
        plan: options.plan ?? undefined,
        documentId: options.documentId,
        now: options.now
      });
  if (!isDocument(projected)) {
    throw new Error('Projected operating bundle is not a valid Draw CanvasDocument.');
  }
  return projected;
}
