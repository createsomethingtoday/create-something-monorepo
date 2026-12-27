import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { initOperatingBundleBloodWasmSync } from '@create-something/database-layer/operating-bundle/blood';
import {
  parseOperatingBundle,
  projectOperatingBundleToDrawDocument
} from '@create-something/database-layer/operating-bundle';
import { createDocument, isDocument, normalizeDocument, type CanvasDocument } from './document';
import { applyCanvasOperations } from './paired-session';
import { createDrawWebMcpTools } from './webmcp';
import {
  RELEASE_PROMOTION_EXAMPLE_BUNDLE,
  evaluateDrawOperatingBundle,
  isDrawOperatingBundleBloodActive,
  isOperatingBundleJson,
  operatingBundleDrawNodeId,
  projectBundleToDrawDocument
} from './operating-bundle';

function makeController(initial: CanvasDocument = createDocument()) {
  let document = initial;
  let bundleState: {
    bundle: typeof RELEASE_PROMOTION_EXAMPLE_BUNDLE | null;
    baseline: typeof RELEASE_PROMOTION_EXAMPLE_BUNDLE | null;
    zoomPath: string[];
    appliedDocumentId: string | null;
  } = {
    bundle: null,
    baseline: null,
    zoomPath: [],
    appliedDocumentId: null
  };
  return {
    read: () => document,
    setPreviewBundle: (bundle: typeof RELEASE_PROMOTION_EXAMPLE_BUNDLE) => {
      bundleState = { ...bundleState, bundle, baseline: bundle, zoomPath: [], appliedDocumentId: null };
    },
    switchDocument: (next: CanvasDocument) => {
      document = next;
    },
    getState: () => ({ document, selectedIds: [], tool: 'select' as const, canUndo: false, canRedo: false }),
    applyOperations: async (operations: Parameters<typeof applyCanvasOperations>[1]) => {
      const before = document;
      const after = applyCanvasOperations(document, operations);
      if (!after) throw new Error('Operations rejected');
      document = after;
      return { before, after };
    },
    select: vi.fn(),
    setTool: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    reset: vi.fn(async () => {
      document = createDocument();
    }),
    animate: vi.fn(),
    getOperatingBundleState: () => bundleState,
    setOperatingBundleState: (next: typeof bundleState) => { bundleState = next; }
  };
}

describe('Draw operating bundle adapter & WebMCP tools', () => {
  it('recognizes, evaluates, and projects the worked example into a valid CanvasDocument', () => {
    expect(isOperatingBundleJson(RELEASE_PROMOTION_EXAMPLE_BUNDLE)).toBe(true);
    expect(isOperatingBundleJson(createDocument())).toBe(false);

    const evaluated = evaluateDrawOperatingBundle(RELEASE_PROMOTION_EXAMPLE_BUNDLE);
    expect(evaluated.evaluation.verification).toBe('simulated');
    expect(evaluated.evaluation.authority).toBe('read_only');
    expect(evaluated.simulation.passedCount).toBe(3);
    expect(evaluated.simulation.allPassed).toBe(true);

    const doc = projectBundleToDrawDocument(evaluated.bundle, {
      zoomPath: ['node:release-promotion-slice'],
      evaluation: evaluated.evaluation
    });
    expect(isDocument(doc)).toBe(true);
    const normalized = normalizeDocument(doc);
    expect(normalized).not.toBeNull();
    expect(normalized!.objects.length).toBe(doc.objects.length);
  });

  it('fails closed on spoofed verification and computes modeled impact closure', () => {
    const spoofed = structuredClone(RELEASE_PROMOTION_EXAMPLE_BUNDLE);
    (spoofed.provenance as { verification: string }).verification = 'verified';
    expect(() => evaluateDrawOperatingBundle(spoofed)).toThrow(/SPOOFED_VERIFICATION/);

    const proposed = structuredClone(RELEASE_PROMOTION_EXAMPLE_BUNDLE);
    const ci = proposed.subgraphs!['slice:release-promotion'].nodes.find((n) => n.id === 'node:release-ci')!;
    ci.owner = 'platform-security';
    const evaluated = evaluateDrawOperatingBundle(proposed, {
      baseline: RELEASE_PROMOTION_EXAMPLE_BUNDLE,
      zoomPath: ['node:release-promotion-slice']
    });
    expect(evaluated.plan?.requiresReview).toBe(true);
    expect(evaluated.plan?.protectedContractsSatisfied).toBe(false);
    expect(evaluated.plan?.protectedViolations.some((v) => v.id === 'node:production-deployer')).toBe(true);
  });

  it('rejects conflicting shared-node ontology definitions in pre-Wasm fallback evaluation', () => {
    expect(isDrawOperatingBundleBloodActive()).toBe(false);
    const conflicting = structuredClone(RELEASE_PROMOTION_EXAMPLE_BUNDLE);
    const ciCopy = structuredClone(
      conflicting.subgraphs!['slice:release-promotion'].nodes.find((n) => n.id === 'node:release-ci')!
    );
    ciCopy.owner = 'conflicting-owner';
    delete ciCopy.inputs;
    delete ciCopy.outputs;
    conflicting.root.nodes.push(ciCopy);
    expect(() => evaluateDrawOperatingBundle(conflicting)).toThrow(/conflicting node node:release-ci/);

    // Shared-node occurrences conservatively combine verification (untested root copy keeps node unverified).
    const sharedVer = structuredClone(RELEASE_PROMOTION_EXAMPLE_BUNDLE);
    const caselessDef = structuredClone(sharedVer.workflows!['wf:release-promotion'].definition);
    caselessDef.workflowId = 'software.release.caseless';
    sharedVer.workflows!['wf:caseless'] = { id: 'wf:caseless', definition: caselessDef };
    const sharedCi = structuredClone(
      sharedVer.subgraphs!['slice:release-promotion'].nodes.find((n) => n.id === 'node:release-ci')!
    );
    delete sharedCi.inputs;
    delete sharedCi.outputs;
    sharedCi.workflowRef = 'wf:caseless';
    sharedVer.root.nodes.push(sharedCi);
    const sharedEval = evaluateDrawOperatingBundle(sharedVer);
    expect(sharedEval.evaluation.nodeVerification['node:release-ci']).toBe('unverified');
  });

  it('computes fallback node verification per workflow before Wasm loads', () => {
    expect(isDrawOperatingBundleBloodActive()).toBe(false);
    const multiWf = structuredClone(RELEASE_PROMOTION_EXAMPLE_BUNDLE);
    const untestedDef = structuredClone(multiWf.workflows!['wf:release-promotion'].definition);
    untestedDef.workflowId = 'software.release.untested';
    multiWf.workflows!['wf:untested'] = { id: 'wf:untested', definition: untestedDef };
    multiWf.subgraphs!['slice:release-promotion'].nodes.find(
      (n) => n.id === 'node:production-deployer'
    )!.workflowRef = 'wf:untested';

    const evaluated = evaluateDrawOperatingBundle(multiWf, {
      zoomPath: ['node:release-promotion-slice']
    });
    expect(evaluated.evaluation.simulation.engine).toBe('browser_preview');
    expect(evaluated.evaluation.verification).toBe('simulated');
    expect(evaluated.evaluation.nodeVerification['node:release-ci']).toBe('simulated');
    expect(evaluated.evaluation.nodeVerification['node:production-deployer']).toBe('unverified');
    expect(
      evaluated.zoom.nodes.find((n) => n.id === 'node:production-deployer')?.verification
    ).toBe('unverified');
    expect(evaluated.zoom.nodes.find((n) => n.id === 'node:release-ci')?.verification).toBe(
      'simulated'
    );
  });

  it('supports load, zoom, and read-only evaluate WebMCP tools with replace confirmation guard', async () => {
    const controller = makeController();
    const tools = createDrawWebMcpTools(controller);
    const loadTool = tools.find((t) => t.name === 'draw_load_operating_bundle')!;
    const zoomTool = tools.find((t) => t.name === 'draw_zoom_operating_bundle')!;
    const evalTool = tools.find((t) => t.name === 'draw_evaluate_operating_bundle')!;

    // Empty canvas loads without REPLACE CANVAS confirmation.
    const loaded = (await loadTool.execute({ bundle: RELEASE_PROMOTION_EXAMPLE_BUNDLE })) as {
      ok: boolean;
      evaluation: { verification: string };
      zoom: { level: string };
    };
    expect(loaded.ok).toBe(true);
    expect(loaded.evaluation.verification).toBe('simulated');
    expect(loaded.zoom.level).toBe('topology');
    expect(isDocument(controller.read())).toBe(true);

    // Non-empty canvas refuses replacement without exact confirmation.
    await expect(loadTool.execute({ bundle: RELEASE_PROMOTION_EXAMPLE_BUNDLE })).rejects.toThrow(/REPLACE CANVAS/);

    // Zoom across subgraph -> workflow updates the canvas projection cleanly.
    const slice = (await zoomTool.execute({ zoomPath: ['node:release-promotion-slice'] })) as {
      ok: boolean;
      zoom: { level: string; nodes: unknown[] };
    };
    expect(slice.ok).toBe(true);
    expect(slice.zoom.level).toBe('subgraph');
    expect(slice.zoom.nodes.length).toBe(4);
    expect(isDocument(controller.read())).toBe(true);

    const wf = (await zoomTool.execute({ zoomPath: ['node:release-promotion-slice', 'node:release-ci'] })) as {
      ok: boolean;
      zoom: { level: string };
    };
    expect(wf.zoom.level).toBe('workflow');

    // Read-only evaluate does not mutate the canvas.
    const beforeEval = controller.read();
    const proposed = structuredClone(RELEASE_PROMOTION_EXAMPLE_BUNDLE);
    proposed.subgraphs!['slice:release-promotion'].nodes.find((n) => n.id === 'node:release-ci')!.owner = 'other-owner';
    const evalRes = (await evalTool.execute({ bundle: proposed })) as {
      authority: string;
      plan: { protectedContractsSatisfied: boolean };
    };
    expect(evalRes.authority).toBe('read_only');
    expect(evalRes.plan.protectedContractsSatisfied).toBe(false);
    expect(controller.read()).toEqual(beforeEval);
  });

  it('blocks draw_zoom_operating_bundle from replacing a non-empty canvas without an active bundle', async () => {
    const initial = {
      ...createDocument(),
      objects: [
        {
          id: 'existing-note',
          kind: 'note' as const,
          createdAt: '2026-12-26T00:00:00.000Z',
          x: 0,
          y: 0,
          width: 180,
          height: 100,
          text: 'Keep me'
        }
      ]
    };
    const controller = makeController(initial);
    const tools = createDrawWebMcpTools(controller);
    const zoomTool = tools.find((t) => t.name === 'draw_zoom_operating_bundle')!;

    await expect(
      zoomTool.execute({
        zoomPath: ['node:release-promotion-slice'],
        bundle: RELEASE_PROMOTION_EXAMPLE_BUNDLE
      })
    ).rejects.toThrow(/draw_load_operating_bundle.*REPLACE CANVAS/);
    expect(controller.read()).toEqual(initial);
  });

  it('binds draw_zoom_operating_bundle authorization to the document where the bundle was applied', async () => {
    const keepNote = {
      id: 'existing-note',
      kind: 'note' as const,
      createdAt: '2026-12-26T00:00:00.000Z',
      x: 0,
      y: 0,
      width: 180,
      height: 100,
      text: 'Keep me'
    };
    // 1. Preview-only bundle (appliedDocumentId === null) must not authorize replacing an existing drawing.
    const previewDoc = { ...createDocument(), objects: [keepNote] };
    const previewController = makeController(previewDoc);
    previewController.setPreviewBundle(RELEASE_PROMOTION_EXAMPLE_BUNDLE);
    const previewTools = createDrawWebMcpTools(previewController);
    const previewZoom = previewTools.find((t) => t.name === 'draw_zoom_operating_bundle')!;
    await expect(previewZoom.execute({ zoomPath: ['node:release-promotion-slice'] })).rejects.toThrow(
      /draw_load_operating_bundle.*REPLACE CANVAS/
    );
    expect(previewController.read()).toEqual(previewDoc);

    // 2. Switching to another non-empty document or resetting invalidates prior authorization.
    const controller = makeController();
    const tools = createDrawWebMcpTools(controller);
    const loadTool = tools.find((t) => t.name === 'draw_load_operating_bundle')!;
    const zoomTool = tools.find((t) => t.name === 'draw_zoom_operating_bundle')!;
    const resetTool = tools.find((t) => t.name === 'draw_reset')!;
    const replaceTool = tools.find((t) => t.name === 'draw_replace_canvas')!;

    await loadTool.execute({ bundle: RELEASE_PROMOTION_EXAMPLE_BUNDLE });
    const otherDoc = { ...createDocument(), objects: [keepNote] };
    controller.switchDocument(otherDoc);
    await expect(zoomTool.execute({ zoomPath: ['node:release-promotion-slice'] })).rejects.toThrow(
      /draw_load_operating_bundle.*REPLACE CANVAS/
    );
    expect(controller.read()).toEqual(otherDoc);

    await loadTool.execute({ bundle: RELEASE_PROMOTION_EXAMPLE_BUNDLE, confirmation: 'REPLACE CANVAS' });
    await resetTool.execute({ confirmation: 'RESET CANVAS' });
    const postResetDoc = { ...controller.read(), objects: [keepNote] };
    controller.switchDocument(postResetDoc);
    await expect(zoomTool.execute({ zoomPath: ['node:release-promotion-slice'] })).rejects.toThrow(
      /draw_load_operating_bundle.*REPLACE CANVAS/
    );
    expect(controller.read()).toEqual(postResetDoc);

    // 3. Replacing the canvas with draw_replace_canvas revokes bundle zoom authorization.
    await loadTool.execute({ bundle: RELEASE_PROMOTION_EXAMPLE_BUNDLE, confirmation: 'REPLACE CANVAS' });
    await replaceTool.execute({ objects: [keepNote], title: 'Manual replacement', confirmation: 'REPLACE CANVAS' });
    const replacedDoc = controller.read();
    await expect(zoomTool.execute({ zoomPath: ['node:release-promotion-slice'] })).rejects.toThrow(
      /draw_load_operating_bundle.*REPLACE CANVAS/
    );
    expect(controller.read()).toEqual(replacedDoc);
  });

  it('preserves protected violation flags and rejects malformed workflows under Blood Wasm', () => {
    const wasmBytes = readFileSync(
      fileURLToPath(new URL('../../static/wasm/operating-bundle.wasm', import.meta.url))
    );
    expect(initOperatingBundleBloodWasmSync(wasmBytes)).toBe(true);

    const proposed = structuredClone(RELEASE_PROMOTION_EXAMPLE_BUNDLE);
    proposed.subgraphs!['slice:release-promotion'].nodes.find((n) => n.id === 'node:release-ci')!.owner =
      'platform-security';
    const evaluated = evaluateDrawOperatingBundle(proposed, {
      baseline: RELEASE_PROMOTION_EXAMPLE_BUNDLE,
      zoomPath: ['node:release-promotion-slice']
    });
    expect(evaluated.evaluation.simulation.engine).toBe('blood_wasm');

    const withBaseline = projectBundleToDrawDocument(proposed, {
      zoomPath: ['node:release-promotion-slice'],
      baseline: RELEASE_PROMOTION_EXAMPLE_BUNDLE
    });
    const deployerWithBaseline = withBaseline.objects.find(
      (obj) => obj.id === 'ob-node-node:production-deployer' && obj.kind === 'note'
    );
    expect(deployerWithBaseline?.kind === 'note' && deployerWithBaseline.text).toContain(
      '[PROTECTED VIOLATION]'
    );

    const withPlanOnly = projectBundleToDrawDocument(proposed, {
      zoomPath: ['node:release-promotion-slice'],
      evaluation: evaluated.evaluation,
      plan: evaluated.plan
    });
    const deployerWithPlanOnly = withPlanOnly.objects.find(
      (obj) => obj.id === 'ob-node-node:production-deployer' && obj.kind === 'note'
    );
    expect(deployerWithPlanOnly?.kind === 'note' && deployerWithPlanOnly.text).toContain(
      '[PROTECTED VIOLATION]'
    );

    const malformed = structuredClone(RELEASE_PROMOTION_EXAMPLE_BUNDLE);
    (malformed.workflows!['wf:release-promotion'].definition as { states: unknown[] }).states = [];
    const malformedEval = evaluateDrawOperatingBundle(malformed);
    expect(malformedEval.evaluation.verification).toBe('unverified');
    expect(malformedEval.simulation.workflows[0].compiled).toBe(false);
    expect(malformedEval.simulation.workflows[0].allPassed).toBe(false);

    const malformedCases = structuredClone(RELEASE_PROMOTION_EXAMPLE_BUNDLE);
    (malformedCases.workflows!['wf:release-promotion'].cases as { cases: unknown[] }).cases = [null];
    const malformedCasesEval = evaluateDrawOperatingBundle(malformedCases);
    expect(malformedCasesEval.evaluation.verification).toBe('unverified');
    expect(malformedCasesEval.simulation.passedCount).toBe(0);
    expect(malformedCasesEval.simulation.workflows[0].compiled).toBe(false);
    expect(malformedCasesEval.simulation.workflows[0].allPassed).toBe(false);
  });

  it('generates collision-free projected Draw object IDs in both Blood Wasm and TS', () => {
    const wasmBytes = readFileSync(
      fileURLToPath(new URL('../../static/wasm/operating-bundle.wasm', import.meta.url))
    );
    expect(initOperatingBundleBloodWasmSync(wasmBytes)).toBe(true);
    expect(operatingBundleDrawNodeId('node/a')).toBe('ob-node-node_2fa');
    expect(operatingBundleDrawNodeId('node-a')).toBe('ob-node-node-a');
    expect(operatingBundleDrawNodeId('node_2fa')).toBe('ob-node-node_5f2fa');

    const collisionBundle = parseOperatingBundle({
      schemaVersion: 'create-something/operating-bundle.v1',
      id: 'bundle:collision-test',
      title: 'Collision Test',
      client: 'CREATE SOMETHING',
      owner: 'ops',
      root: {
        id: 'graph:root',
        title: 'Root',
        rootNodeIds: ['node/a'],
        nodes: [
          { id: 'node/a', title: 'Slash', owner: 'ops', path: 'a', tier: 'Database', surface: 'doc', gate: 'run' },
          { id: 'node-a', title: 'Dash', owner: 'ops', path: 'b', tier: 'Automation', surface: 'worker', gate: 'run' },
          { id: 'node_2fa', title: 'Escaped', owner: 'ops', path: 'c', tier: 'Judgment', surface: 'policy', gate: 'wait' }
        ],
        edges: [
          { id: 'edge/1', source: 'node/a', target: 'node-a', relation: 'runs' },
          { id: 'edge-1', source: 'node-a', target: 'node_2fa', relation: 'runs' }
        ]
      }
    });

    const wasmDoc = projectBundleToDrawDocument(collisionBundle, { now: '2026-12-26T00:00:00.000Z' });
    const tsDoc = projectOperatingBundleToDrawDocument(collisionBundle, { now: '2026-12-26T00:00:00.000Z' });

    for (const doc of [wasmDoc, tsDoc]) {
      expect(isDocument(doc)).toBe(true);
      const ids = doc.objects.map((o) => o.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toContain('ob-node-node_2fa');
      expect(ids).toContain('ob-node-node-a');
      expect(ids).toContain('ob-node-node_5f2fa');
      expect(ids).toContain('ob-edge-edge_2f1');
      expect(ids).toContain('ob-edge-edge-1');
    }
  });
});
