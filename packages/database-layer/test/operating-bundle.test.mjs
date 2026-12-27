import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  ONTOLOGY_V1_CONTRACT,
  OPERATING_BUNDLE_SCHEMA,
  OperatingBundleValidationError,
  parseOperatingBundle,
  planOperatingBundleChangeBrowser,
  simulateOperatingBundleWorkflowsBrowser,
  resolveOperatingBundleZoom,
  projectOperatingBundleToAtlasCanvas,
  projectOperatingBundleToDrawDocument
} from '../dist/operating-bundle.js';
import {
  evaluateOperatingBundle,
  planOperatingBundleChange,
  evidenceDigest
} from '../scripts/lib/operating-bundle-runtime.mjs';
import { projectExecutionEvidence } from '../../../scripts/graph-engineering/evidence.mjs';
import { createFixture } from '../../../scripts/graph-engineering/fixtures.mjs';

const exampleUrl = new URL(
  '../contracts/operating-bundle/v1/examples/release-promotion.operating-bundle.json',
  import.meta.url
);
const contractUrl = new URL('../ontology/v1/contract.json', import.meta.url);
const browserSourceUrl = new URL('../src/operating-bundle.ts', import.meta.url);
const cliPath = fileURLToPath(new URL('../scripts/operating-bundle.mjs', import.meta.url));

const loadExample = () => JSON.parse(fs.readFileSync(exampleUrl, 'utf8'));

test('ONTOLOGY_V1_CONTRACT matches ontology/v1/contract.json verbatim and stays browser-safe', () => {
  const contract = JSON.parse(fs.readFileSync(contractUrl, 'utf8'));
  assert.equal(ONTOLOGY_V1_CONTRACT.version, contract.version);
  assert.equal(ONTOLOGY_V1_CONTRACT.namespace, contract.namespace);
  assert.deepEqual([...ONTOLOGY_V1_CONTRACT.tiers], contract.tiers);
  assert.deepEqual([...ONTOLOGY_V1_CONTRACT.surfaces], contract.surfaces);
  assert.deepEqual([...ONTOLOGY_V1_CONTRACT.statuses], contract.statuses);
  assert.deepEqual(ONTOLOGY_V1_CONTRACT.relations, contract.relations);

  const source = fs.readFileSync(browserSourceUrl, 'utf8');
  assert.equal(/from\s+['"]node:/.test(source), false, 'browser-safe module must not import node:*');
  assert.equal(/require\(\s*['"]node:/.test(source), false, 'browser-safe module must not require node:*');
});

test('release-promotion operating bundle evaluates to simulated with read_only authority', () => {
  const example = loadExample();
  const { bundle, evaluation } = evaluateOperatingBundle(example);

  assert.equal(bundle.schemaVersion, OPERATING_BUNDLE_SCHEMA);
  assert.equal(evaluation.authority, 'read_only');
  assert.equal(evaluation.provenance, 'declared');
  assert.equal(evaluation.verification, 'simulated');
  assert.equal(evaluation.ontologyValid, true);
  assert.equal(evaluation.nodeCount, 7);
  assert.equal(evaluation.subgraphCount, 1);
  assert.equal(evaluation.workflowCount, 1);
  assert.equal(evaluation.simulation.engine, 'blood_wasm');
  assert.equal(evaluation.simulation.passedCount, 3);
  assert.equal(evaluation.simulation.failedCount, 0);
  assert.equal(evaluation.simulation.allPassed, true);
  assert.ok(evaluation.unresolved.includes('evidence_graph_not_attached:ev:release-promotion-sample'));
  assert.ok(evaluation.unresolved.includes('runtime_to_substrate'));
});

test('parser defaults provenance and fails closed on spoofed provenance, verification, unknown fields, and ontology terms', () => {
  const withoutProvenance = loadExample();
  delete withoutProvenance.provenance;
  const parsed = parseOperatingBundle(withoutProvenance);
  assert.deepEqual(parsed.provenance, { kind: 'declared', verification: 'unverified' });

  const spoofedKind = loadExample();
  spoofedKind.provenance.kind = 'observed';
  assert.throws(
    () => parseOperatingBundle(spoofedKind),
    (err) => err instanceof OperatingBundleValidationError && err.code === 'SPOOFED_PROVENANCE'
  );

  const spoofedVerification = loadExample();
  spoofedVerification.provenance.verification = 'verified';
  assert.throws(
    () => parseOperatingBundle(spoofedVerification),
    (err) => err instanceof OperatingBundleValidationError && err.code === 'SPOOFED_VERIFICATION'
  );

  const unknownField = loadExample();
  unknownField.extraSecret = true;
  assert.throws(
    () => parseOperatingBundle(unknownField),
    (err) => err instanceof OperatingBundleValidationError && err.code === 'UNKNOWN_FIELD'
  );

  const badTier = loadExample();
  badTier.root.nodes[0].tier = 'Infrastructure';
  assert.throws(
    () => parseOperatingBundle(badTier),
    (err) => err instanceof OperatingBundleValidationError && err.code === 'INVALID_ONTOLOGY_TERM'
  );

  const badRelation = loadExample();
  badRelation.root.edges[0].relation = 'calls';
  assert.throws(
    () => parseOperatingBundle(badRelation),
    (err) => err instanceof OperatingBundleValidationError && err.code === 'INVALID_ONTOLOGY_TERM'
  );
});

test('parser rejects subgraph cycles, invalid port bindings, and incompatible parent/subgraph boundary ports', () => {
  const cyclic = loadExample();
  cyclic.subgraphs['slice:release-promotion'].nodes.push({
    id: 'node:self-loop',
    title: 'Loop',
    owner: 'platform-lead',
    path: '.',
    tier: 'Automation',
    surface: 'worker',
    gate: 'unknown',
    inputs: [{ id: 'port:candidate-packet', label: 'Candidate', schema: 'release_candidate.v1', required: true }],
    outputs: [{ id: 'port:release-receipt', label: 'Receipt', schema: 'release_receipt.v1', required: true }],
    subgraphRef: 'slice:release-promotion'
  });
  assert.throws(
    () => parseOperatingBundle(cyclic),
    (err) => err instanceof OperatingBundleValidationError && err.code === 'SUBGRAPH_CYCLE'
  );

  const badPort = loadExample();
  badPort.root.edges[0].sourcePort = 'port:missing';
  assert.throws(
    () => parseOperatingBundle(badPort),
    (err) => err instanceof OperatingBundleValidationError && err.code === 'INVALID_PORT_BINDING'
  );

  const mismatchedBoundary = loadExample();
  mismatchedBoundary.subgraphs['slice:release-promotion'].outputs = [];
  mismatchedBoundary.subgraphs['slice:release-promotion'].boundaryBindings.outputs = [];
  assert.throws(
    () => parseOperatingBundle(mismatchedBoundary),
    (err) => err instanceof OperatingBundleValidationError && err.code === 'PORT_COMPATIBILITY_MISMATCH'
  );

  const badWorkflowBinding = loadExample();
  badWorkflowBinding.workflows['wf:release-promotion'].portBindings.outputs[0].receiptField = 'nonexistent';
  assert.throws(
    () => parseOperatingBundle(badWorkflowBinding),
    (err) => err instanceof OperatingBundleValidationError && err.code === 'INVALID_PORT_BINDING'
  );
});

test('parser rejects port schema mismatches on parent/subgraph boundaries, boundary bindings, and edges', () => {
  // Codex exact reproduction: subgraph boundary input schema diverged from parent & inner node.
  const boundaryInputDiverged = loadExample();
  boundaryInputDiverged.subgraphs['slice:release-promotion'].inputs[0].schema = 'completely-different.v99';
  assert.throws(
    () => parseOperatingBundle(boundaryInputDiverged),
    (err) => err instanceof OperatingBundleValidationError && err.code === 'PORT_COMPATIBILITY_MISMATCH'
  );

  // Internally consistent subgraph whose boundary input schema mismatches parent node.
  const parentSubInputMismatch = loadExample();
  parentSubInputMismatch.subgraphs['slice:release-promotion'].inputs[0].schema = 'completely-different.v99';
  parentSubInputMismatch.subgraphs['slice:release-promotion'].nodes.find(
    (n) => n.id === 'node:source-control'
  ).inputs[0].schema = 'completely-different.v99';
  assert.throws(
    () => parseOperatingBundle(parentSubInputMismatch),
    (err) =>
      err instanceof OperatingBundleValidationError &&
      err.code === 'PORT_COMPATIBILITY_MISMATCH' &&
      /does not match subgraph/.test(err.message)
  );

  // Internally consistent subgraph whose boundary output schema mismatches parent node.
  const parentSubOutputMismatch = loadExample();
  parentSubOutputMismatch.subgraphs['slice:release-promotion'].outputs[0].schema = 'completely-different.v99';
  parentSubOutputMismatch.subgraphs['slice:release-promotion'].nodes.find(
    (n) => n.id === 'node:production-deployer'
  ).outputs[0].schema = 'completely-different.v99';
  assert.throws(
    () => parseOperatingBundle(parentSubOutputMismatch),
    (err) =>
      err instanceof OperatingBundleValidationError &&
      err.code === 'PORT_COMPATIBILITY_MISMATCH' &&
      /does not match subgraph/.test(err.message)
  );

  // Edge connecting incompatible output/input port schemas.
  const edgeSchemaMismatch = loadExample();
  edgeSchemaMismatch.subgraphs['slice:release-promotion'].nodes.find(
    (n) => n.id === 'node:release-ci'
  ).outputs[0].schema = 'incompatible_verification.v99';
  assert.throws(
    () => parseOperatingBundle(edgeSchemaMismatch),
    (err) =>
      err instanceof OperatingBundleValidationError &&
      err.code === 'PORT_COMPATIBILITY_MISMATCH' &&
      /incompatible input port/.test(err.message)
  );
});

test('tampered execution_evidence_graph.v0.1 digest fails closed', () => {
  const tampered = loadExample();
  const baseGraph = {
    schemaVersion: 'execution_evidence_graph.v0.1',
    authority: 'read_only',
    sources: [],
    nodes: [],
    edges: [],
    unresolved: ['runtime_to_substrate']
  };
  tampered.evidenceGraphs['ev:release-promotion-sample'].graph = {
    ...baseGraph,
    digest: 'sha256:0000000000000000000000000000000000000000000000000000000000000000'
  };
  assert.throws(() => evaluateOperatingBundle(tampered), /digest mismatch/i);

  const validObserved = loadExample();
  const observedGraph = {
    schemaVersion: 'execution_evidence_graph.v0.1',
    authority: 'read_only',
    sources: [{ id: 's1', verification: 'schema_validated' }],
    nodes: [{ id: 'n1', kind: 'task', canonicalId: 'verify', actionId: 'verify_release', status: 'completed', owner: 'symphony', sourceId: 's1', verification: 'schema_validated' }],
    edges: [],
    unresolved: ['runtime_to_substrate']
  };
  validObserved.evidenceGraphs['ev:release-promotion-sample'].graph = {
    ...observedGraph,
    digest: evidenceDigest(observedGraph)
  };
  const { evaluation } = evaluateOperatingBundle(validObserved);
  assert.equal(evaluation.verification, 'observed');
  assert.equal(evaluation.nodeVerification['node:release-promotion-slice'], 'observed');
  assert.equal(evaluation.nodeVerification['node:production-deployer'], 'observed');
});

test('recursive zoom spans topology, subgraph, workflow, and evidence levels', () => {
  const { bundle, evaluation } = evaluateOperatingBundle(loadExample());

  const rootFrame = resolveOperatingBundleZoom(bundle, [], evaluation);
  assert.equal(rootFrame.level, 'topology');
  assert.equal(rootFrame.breadcrumbs.length, 1);
  assert.equal(rootFrame.nodes.length, 3);

  const sliceFrame = resolveOperatingBundleZoom(bundle, ['node:release-promotion-slice'], evaluation);
  assert.equal(sliceFrame.level, 'subgraph');
  assert.equal(sliceFrame.breadcrumbs.length, 2);
  assert.equal(sliceFrame.nodes.length, 4);
  assert.deepEqual(sliceFrame.boundary.alignmentIssues, []);

  const wfFrame = resolveOperatingBundleZoom(
    bundle,
    ['node:release-promotion-slice', 'node:release-ci'],
    evaluation
  );
  assert.equal(wfFrame.level, 'workflow');
  assert.equal(wfFrame.breadcrumbs.length, 3);
  assert.ok(wfFrame.nodes.some((n) => n.id === 'action:verify_release'));
  assert.ok(wfFrame.nodes.some((n) => n.id === 'action:promote_release' && n.gate === 'wait'));
  assert.ok(wfFrame.nodes.some((n) => n.id === 'action:bypass_release_policy' && n.gate === 'stop'));

  const evFrame = resolveOperatingBundleZoom(
    bundle,
    ['node:release-promotion-slice', 'node:production-deployer'],
    evaluation
  );
  assert.equal(evFrame.level, 'evidence');
  assert.ok(evFrame.unresolved.includes('evidence_graph_not_attached:ev:release-promotion-sample'));

  const atlasProjection = projectOperatingBundleToAtlasCanvas(bundle, {
    zoomPath: ['node:release-promotion-slice'],
    evaluation
  });
  assert.equal(atlasProjection.nodes.length, 4);
  assert.ok(atlasProjection.nodes.every((n) => n.provenance.kind === 'declared'));

  const drawDoc = projectOperatingBundleToDrawDocument(bundle, {
    zoomPath: ['node:release-promotion-slice'],
    evaluation
  });
  assert.equal(drawDoc.version, 'create-something.mapping-canvas.v1');
  assert.ok(drawDoc.objects.some((o) => o.kind === 'note' && o.id === 'ob-header'));
  assert.ok(drawDoc.objects.some((o) => o.kind === 'group' && o.id === 'ob-boundary-group'));
  const noteIds = new Set(drawDoc.objects.filter((o) => o.kind === 'note').map((o) => o.id));
  for (const obj of drawDoc.objects) {
    if (obj.kind === 'connector') {
      assert.ok(noteIds.has(obj.fromId), 'connector fromId must reference note');
      assert.ok(noteIds.has(obj.toId), 'connector toId must reference note');
    }
  }
});

test('browser planner matches Node ontology planner across zoom boundaries and flags protected violations', () => {
  const baseline = loadExample();
  const proposed = loadExample();
  proposed.subgraphs['slice:release-promotion'].nodes.find((n) => n.id === 'node:release-ci').summary =
    'Updated CI check summary.';
  // Mutate an ontology-tracked field to trigger modeled propagation.
  proposed.subgraphs['slice:release-promotion'].nodes.find((n) => n.id === 'node:release-ci').owner =
    'platform-security';

  const nodePlan = planOperatingBundleChange(baseline, proposed);
  const browserPlan = planOperatingBundleChangeBrowser(baseline, proposed);

  assert.equal(nodePlan.authority, 'review_only');
  assert.equal(browserPlan.authority, 'review_only');
  assert.deepEqual(browserPlan.changedRootNodeIds, nodePlan.changedRootNodeIds);
  assert.deepEqual(browserPlan.changedNodeIds, nodePlan.changedNodeIds);
  assert.deepEqual(browserPlan.changedEdgeIds, nodePlan.changedEdgeIds);
  assert.deepEqual(browserPlan.affectedNodeIds, nodePlan.affectedNodeIds);
  assert.deepEqual(browserPlan.protectedViolations, nodePlan.protectedViolations);
  assert.equal(nodePlan.requiresReview, true);
  assert.equal(nodePlan.protectedContractsSatisfied, false);
  assert.ok(nodePlan.protectedViolations.some((v) => v.id === 'node:production-deployer'));

  // Changing a protected node's explicit policy gate must trigger impact & protected violation.
  const gateWeakened = loadExample();
  gateWeakened.subgraphs['slice:release-promotion'].nodes.find(
    (n) => n.id === 'node:production-deployer'
  ).gate = 'run';
  const nodeGatePlan = planOperatingBundleChange(baseline, gateWeakened);
  const browserGatePlan = planOperatingBundleChangeBrowser(baseline, gateWeakened);
  for (const plan of [nodeGatePlan, browserGatePlan]) {
    assert.equal(plan.requiresReview, true);
    assert.equal(plan.protectedContractsSatisfied, false);
    assert.ok(plan.changedNodeIds.includes('node:production-deployer'));
    assert.ok(plan.affectedNodeIds.includes('node:production-deployer'));
    assert.ok(plan.protectedViolations.some((v) => v.id === 'node:production-deployer'));
  }

  // Changing an embedded workflow's executable policy upstream of a protected node triggers protected violation.
  const wfWeakened = loadExample();
  const promoteAction = wfWeakened.workflows['wf:release-promotion'].definition.actions.find(
    (a) => a.id === 'promote_release'
  );
  promoteAction.autonomy = 'auto_allow';
  delete promoteAction.approval;
  const nodeWfPlan = planOperatingBundleChange(baseline, wfWeakened);
  const browserWfPlan = planOperatingBundleChangeBrowser(baseline, wfWeakened);
  for (const plan of [nodeWfPlan, browserWfPlan]) {
    assert.equal(plan.requiresReview, true);
    assert.equal(plan.protectedContractsSatisfied, false);
    assert.ok(plan.changedNodeIds.includes('node:release-ci'));
    assert.ok(plan.affectedNodeIds.includes('node:production-deployer'));
    assert.ok(plan.protectedViolations.some((v) => v.id === 'node:production-deployer'));
  }

  // Rewiring an edge between same-schema ports must seed changedEdgeIds and protected-node impact.
  const baseWithAltPort = loadExample();
  baseWithAltPort.subgraphs['slice:release-promotion'].nodes
    .find((n) => n.id === 'node:release-ci')
    .outputs.push({
      id: 'port:verified-artifact-alt',
      label: 'Alt verified artifact',
      schema: 'release_verification.v1',
      required: false
    });
  const rewired = structuredClone(baseWithAltPort);
  rewired.subgraphs['slice:release-promotion'].edges.find(
    (e) => e.id === 'edge:slice:ci-to-deployer'
  ).sourcePort = 'port:verified-artifact-alt';
  const nodeRewirePlan = planOperatingBundleChange(baseWithAltPort, rewired);
  const browserRewirePlan = planOperatingBundleChangeBrowser(baseWithAltPort, rewired);
  for (const plan of [nodeRewirePlan, browserRewirePlan]) {
    assert.equal(plan.requiresReview, true);
    assert.equal(plan.protectedContractsSatisfied, false);
    assert.ok(plan.changedEdgeIds.includes('edge:slice:ci-to-deployer'));
    assert.ok(plan.changedNodeIds.includes('node:release-ci'));
    assert.ok(plan.affectedNodeIds.includes('node:production-deployer'));
    assert.ok(plan.protectedViolations.some((v) => v.id === 'node:production-deployer'));
  }

  // Nested bound-output change must propagate back through wrapper to protected root-level consumer.
  const withConsumer = loadExample();
  withConsumer.root.nodes.push({
    id: 'node:external-consumer',
    title: 'External Protected Consumer',
    owner: 'platform-lead',
    path: 'consumer',
    tier: 'Automation',
    surface: 'worker',
    status: 'mapped',
    gate: 'wait',
    protected: true
  });
  withConsumer.root.edges.push({
    id: 'edge:root:consumer-depends-on-slice',
    source: 'node:external-consumer',
    target: 'node:release-promotion-slice',
    relation: 'depends_on'
  });
  const innerChanged = structuredClone(withConsumer);
  innerChanged.subgraphs['slice:release-promotion'].nodes.find(
    (n) => n.id === 'node:production-deployer'
  ).owner = 'other-release-owner';
  const nodeUpPlan = planOperatingBundleChange(withConsumer, innerChanged);
  const browserUpPlan = planOperatingBundleChangeBrowser(withConsumer, innerChanged);
  for (const plan of [nodeUpPlan, browserUpPlan]) {
    assert.equal(plan.requiresReview, true);
    assert.equal(plan.protectedContractsSatisfied, false);
    assert.ok(plan.affectedNodeIds.includes('node:release-promotion-slice'));
    assert.ok(plan.affectedNodeIds.includes('node:external-consumer'));
    assert.ok(plan.protectedViolations.some((v) => v.id === 'node:external-consumer'));
  }
});

test('workflow zoom preserves owning node token/ports and uses per-workflow verification', () => {
  const { bundle, evaluation } = evaluateOperatingBundle(loadExample());
  const sliceFrame = resolveOperatingBundleZoom(bundle, ['node:release-promotion-slice'], evaluation);
  const ciNode = sliceFrame.nodes.find((n) => n.id === 'node:release-ci');
  assert.equal(ciNode.zoomTarget?.token, 'node:release-ci');

  const wfFromToken = resolveOperatingBundleZoom(
    bundle,
    ['node:release-promotion-slice', ciNode.zoomTarget.token],
    evaluation
  );
  assert.equal(wfFromToken.level, 'workflow');
  assert.deepEqual(
    wfFromToken.boundary.inputs.map((p) => p.id),
    ['port:candidate-ref']
  );
  assert.deepEqual(
    wfFromToken.boundary.outputs.map((p) => p.id),
    ['port:verified-artifact']
  );
  assert.equal(wfFromToken.boundary.alignmentIssues.length, 2);

  // Bundle with one passing workflow and one untested workflow: untested workflow frame must stay unverified.
  const multiWf = loadExample();
  const untestedDef = structuredClone(multiWf.workflows['wf:release-promotion'].definition);
  untestedDef.workflowId = 'software.release.untested';
  untestedDef.title = 'Untested Release Step';
  multiWf.workflows['wf:untested'] = {
    id: 'wf:untested',
    definition: untestedDef
  };
  multiWf.subgraphs['slice:release-promotion'].nodes.find(
    (n) => n.id === 'node:production-deployer'
  ).workflowRef = 'wf:untested';

  const multiEval = evaluateOperatingBundle(multiWf);
  assert.equal(multiEval.evaluation.verification, 'simulated');
  assert.equal(multiEval.evaluation.nodeVerification['node:production-deployer'], 'unverified');

  const untestedViaNode = resolveOperatingBundleZoom(
    multiEval.bundle,
    ['node:release-promotion-slice', 'node:production-deployer'],
    multiEval.evaluation
  );
  assert.equal(untestedViaNode.verification, 'unverified');
  assert.ok(untestedViaNode.nodes.every((n) => n.verification === 'unverified'));

  const untestedViaToken = resolveOperatingBundleZoom(
    multiEval.bundle,
    ['workflow:wf:untested'],
    multiEval.evaluation
  );
  assert.equal(untestedViaToken.verification, 'unverified');
  assert.ok(untestedViaToken.nodes.every((n) => n.verification === 'unverified'));

  const passingViaNode = resolveOperatingBundleZoom(
    multiEval.bundle,
    ['node:release-promotion-slice', 'node:release-ci'],
    multiEval.evaluation
  );
  assert.equal(passingViaNode.verification, 'simulated');
});

test('browser workflow simulator matches workflow-compiler replayWorkflow on release-promotion fixture', () => {
  const { bundle, evaluation } = evaluateOperatingBundle(loadExample());
  const browserSim = simulateOperatingBundleWorkflowsBrowser(bundle);

  assert.equal(browserSim.allPassed, evaluation.simulation.allPassed);
  assert.equal(browserSim.passedCount, evaluation.simulation.passedCount);
  assert.equal(browserSim.failedCount, evaluation.simulation.failedCount);

  const nodeCases = evaluation.simulation.workflows[0].cases;
  const browserCases = browserSim.workflows[0].cases;
  assert.equal(browserCases.length, nodeCases.length);
  for (let i = 0; i < nodeCases.length; i += 1) {
    assert.equal(browserCases[i].caseId, nodeCases[i].caseId);
    assert.equal(browserCases[i].observedOutcome, nodeCases[i].observedOutcome);
    assert.equal(browserCases[i].stateAfter, nodeCases[i].stateAfter);
    assert.equal(browserCases[i].reasonCode, nodeCases[i].reasonCode);
    assert.equal(browserCases[i].expectationMatched, nodeCases[i].expectationMatched);
  }
});

test('signed execution_evidence_graph.v0.1 promotes bound node to verified while keeping read_only and unresolved', async () => {
  const { input, trustedPublicKey } = await createFixture();
  const baseEvidenceGraph = await projectExecutionEvidence(input, { trustedPublicKey });
  const mixedBody = {
    ...baseEvidenceGraph,
    sources: [
      ...baseEvidenceGraph.sources,
      { id: 'symphony-review', verification: 'schema_validated' }
    ],
    nodes: [
      ...baseEvidenceGraph.nodes,
      {
        id: 'symphony-review:review_run:rev-1',
        kind: 'review_run',
        canonicalId: 'rev-1',
        status: 'completed',
        owner: 'symphony',
        sourceId: 'symphony-review',
        verification: 'schema_validated'
      },
      {
        id: 'symphony-review:linear_issue_reference:CRE-2885',
        kind: 'linear_issue_reference',
        canonicalId: 'CRE-2885',
        status: 'unknown',
        owner: 'symphony',
        sourceId: 'symphony-review',
        verification: 'declared_reference'
      }
    ]
  };
  delete mixedBody.digest;
  const evidenceGraph = { ...mixedBody, digest: evidenceDigest(mixedBody) };
  const marketplaceDef = JSON.parse(
    fs.readFileSync(
      new URL('../../workflow-compiler/fixtures/marketplace/workflow.json', import.meta.url),
      'utf8'
    )
  );
  marketplaceDef.schemaVersion = 'workflow_definition.v0.3';

  const bundleInput = {
    schemaVersion: OPERATING_BUNDLE_SCHEMA,
    id: 'bundle:marketplace-verified-sample',
    title: 'Marketplace Evidence Sample',
    client: 'CREATE SOMETHING',
    owner: 'review-ops',
    root: {
      id: 'graph:marketplace',
      title: 'Marketplace Root',
      rootNodeIds: ['node:marketplace'],
      nodes: [
        {
          id: 'node:marketplace',
          title: 'Marketplace Submission',
          owner: 'review-ops',
          path: 'packages/workflow-compiler/fixtures/marketplace',
          tier: 'Automation',
          surface: 'worker',
          gate: 'wait',
          workflowRef: 'wf:marketplace',
          evidenceGraphRef: 'ev:marketplace'
        }
      ],
      edges: []
    },
    workflows: {
      'wf:marketplace': {
        id: 'wf:marketplace',
        definition: marketplaceDef
      }
    },
    evidenceGraphs: {
      'ev:marketplace': {
        id: 'ev:marketplace',
        evidenceRef: 'fixture:marketplace-signed-run',
        graph: evidenceGraph
      }
    }
  };

  const { bundle, evaluation } = evaluateOperatingBundle(bundleInput);
  assert.equal(evaluation.authority, 'read_only');
  assert.equal(evaluation.provenance, 'declared');
  assert.equal(evaluation.verification, 'verified');
  assert.equal(evaluation.nodeVerification['node:marketplace'], 'verified');
  assert.ok(evaluation.unresolved.includes('runtime_to_substrate'));
  assert.equal(evaluation.evidence[0].hasSignedRuntimeChain, true);
  assert.ok(evaluation.evidence[0].boundActionIds.includes('validate_submission'));

  const evFrame = resolveOperatingBundleZoom(bundle, ['evidence:ev:marketplace'], evaluation);
  assert.equal(evFrame.level, 'evidence');
  assert.equal(evFrame.verification, 'verified');
  assert.ok(evFrame.unresolved.includes('runtime_to_substrate'));
  const taskNode = evFrame.nodes.find((n) => n.label.startsWith('task:'));
  const reviewNode = evFrame.nodes.find((n) => n.label.startsWith('review_run:'));
  const issueNode = evFrame.nodes.find((n) => n.label.startsWith('linear_issue_reference:'));
  assert.equal(taskNode?.verification, 'verified');
  assert.equal(reviewNode?.verification, 'observed');
  assert.equal(issueNode?.verification, 'unverified');
});

test('workflow-less and case-less bundles remain unverified rather than simulated', () => {
  const withoutWorkflows = loadExample();
  delete withoutWorkflows.workflows;
  for (const graph of [withoutWorkflows.root, ...Object.values(withoutWorkflows.subgraphs ?? {})]) {
    for (const node of graph.nodes) delete node.workflowRef;
  }
  const resNoWf = evaluateOperatingBundle(withoutWorkflows);
  assert.equal(resNoWf.evaluation.verification, 'unverified');
  assert.ok(Object.values(resNoWf.evaluation.nodeVerification).every((stage) => stage === 'unverified'));

  const withoutCases = loadExample();
  delete withoutCases.workflows['wf:release-promotion'].cases;
  const resNoCases = evaluateOperatingBundle(withoutCases);
  assert.equal(resNoCases.evaluation.verification, 'unverified');
  assert.equal(resNoCases.evaluation.nodeVerification['node:release-ci'], 'unverified');
  assert.ok(Object.values(resNoCases.evaluation.nodeVerification).every((stage) => stage === 'unverified'));

  // Malformed replay cases ([null], [{}], bad expectedOutcome) must fail validation rather than passing.
  for (const badCases of [
    [null],
    [{}],
    [
      {
        caseId: 'c1',
        title: 'Bad outcome',
        initialState: 'candidate',
        actionId: 'verify_release',
        actorId: 'release-runtime',
        evidence: {},
        approvals: [],
        expectedOutcome: 'maybe',
        expectedState: 'candidate'
      }
    ]
  ]) {
    const malformed = loadExample();
    malformed.workflows['wf:release-promotion'].cases.cases = badCases;
    const sim = simulateOperatingBundleWorkflowsBrowser(parseOperatingBundle(malformed));
    assert.equal(sim.allPassed, false);
    assert.equal(sim.passedCount, 0);
    assert.equal(sim.workflows[0].compiled, false);
    assert.equal(sim.workflows[0].cases.length, 0);

    const evaluated = evaluateOperatingBundle(malformed);
    assert.equal(evaluated.evaluation.verification, 'unverified');
    assert.equal(evaluated.evaluation.simulation.passedCount, 0);
    assert.equal(evaluated.evaluation.simulation.workflows[0].compiled, false);
  }
});

test('operating-bundle CLI check and zoom return clean JSON output', () => {
  const checkOut = JSON.parse(execFileSync('node', [cliPath, 'check'], { encoding: 'utf8' }));
  assert.equal(checkOut.verification, 'simulated');
  assert.equal(checkOut.authority, 'read_only');

  const zoomOut = JSON.parse(
    execFileSync('node', [cliPath, 'zoom', fileURLToPath(exampleUrl), 'node:release-promotion-slice'], {
      encoding: 'utf8'
    })
  );
  assert.equal(zoomOut.level, 'subgraph');
  assert.equal(zoomOut.nodes.length, 4);

  // CLI check must exit non-zero when workflow-compiler cross-check fails even if Blood replay passed.
  const compilerFailing = loadExample();
  compilerFailing.workflows['wf:release-promotion'].definition.actions.find(
    (a) => a.id === 'promote_release'
  ).receipt.requiredFields = ['correlation_id'];
  const evalFail = evaluateOperatingBundle(compilerFailing);
  assert.equal(evalFail.evaluation.verification, 'unverified');
  assert.equal(evalFail.evaluation.simulation.allPassed, false);
  assert.ok(evalFail.evaluation.simulation.failedCount > 0);
  assert.equal(evalFail.evaluation.simulation.workflows[0].compiled, false);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ob-cli-check-'));
  try {
    const tmpBundle = path.join(tmpDir, 'compiler-fail.json');
    fs.writeFileSync(tmpBundle, JSON.stringify(compilerFailing), 'utf8');
    const cliFail = spawnSync('node', [cliPath, 'check', tmpBundle], { encoding: 'utf8' });
    assert.equal(cliFail.status, 1);
    const parsedFail = JSON.parse(cliFail.stdout);
    assert.equal(parsedFail.verification, 'unverified');
    assert.equal(parsedFail.simulation.allPassed, false);
    assert.ok(parsedFail.simulation.failedCount > 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
