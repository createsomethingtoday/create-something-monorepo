import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  OperatingBundleValidationError,
  operatingBundleToOntologyModules,
  parseOperatingBundle,
  planOperatingBundleChangeBrowser
} from '../dist/operating-bundle.js';
import {
  initOperatingBundleBloodWasmSync,
  bloodEvaluateOperatingBundle,
  bloodPlanOperatingBundleChange,
  bloodZoomOperatingBundle,
  bloodProjectAtlasCanvas,
  bloodProjectDrawDocument
} from '../dist/operating-bundle-blood.js';
import { composeTopology, topologyDigest, planTopologyChange } from '../scripts/lib/ontology.mjs';
import { evidenceDigest } from '../scripts/lib/operating-bundle-runtime.mjs';
import {
  compileWorkflowDefinition,
  replayWorkflow
} from '@createsomething/workflow-compiler';
import { projectExecutionEvidence } from '../../../scripts/graph-engineering/evidence.mjs';
import { createFixture } from '../../../scripts/graph-engineering/fixtures.mjs';

const exampleUrl = new URL(
  '../contracts/operating-bundle/v1/examples/release-promotion.operating-bundle.json',
  import.meta.url
);
const distWasmPath = fileURLToPath(new URL('../dist/wasm/operating-bundle.wasm', import.meta.url));
const drawWasmPath = fileURLToPath(
  new URL('../../mapping-canvas/static/wasm/operating-bundle.wasm', import.meta.url)
);
const nativeCliPath = fileURLToPath(new URL('../blood/build/operating-bundle-cli', import.meta.url));
const loadExample = () => JSON.parse(fs.readFileSync(exampleUrl, 'utf8'));

test('Blood Wasm artifacts exist, are valid WebAssembly, and load cleanly', () => {
  for (const wasmPath of [distWasmPath, drawWasmPath]) {
    const bytes = fs.readFileSync(wasmPath);
    assert.ok(bytes.byteLength > 0, `${wasmPath} must be non-empty`);
    assert.ok(WebAssembly.validate(bytes), `${wasmPath} must be valid WebAssembly`);
  }
  const loaded = initOperatingBundleBloodWasmSync(fs.readFileSync(distWasmPath));
  assert.equal(loaded, true);
});

test('Blood Wasm topologyDigest and ontology plan match ontology.mjs byte-for-byte', () => {
  initOperatingBundleBloodWasmSync(fs.readFileSync(distWasmPath));
  const baseline = loadExample();
  const parsedBase = parseOperatingBundle(baseline);
  const composedBase = composeTopology(operatingBundleToOntologyModules(parsedBase));
  const nodeDigest = topologyDigest(composedBase);

  const bloodEval = bloodEvaluateOperatingBundle(baseline);
  assert.equal(bloodEval.simulation.engine, 'blood_wasm');
  assert.equal(bloodEval.authority, 'read_only');
  assert.equal(bloodEval.provenance, 'declared');
  assert.equal(bloodEval.verification, 'simulated');
  assert.equal(bloodEval.topologyDigest, nodeDigest);

  const proposed = loadExample();
  proposed.subgraphs['slice:release-promotion'].nodes.find((n) => n.id === 'node:release-ci').owner =
    'platform-security';
  const parsedProp = parseOperatingBundle(proposed);
  const composedProp = composeTopology(operatingBundleToOntologyModules(parsedProp));
  const nodePlan = planTopologyChange(composedBase, composedProp, {
    protectedNodeIds: ['node:production-deployer', 'node:release-policy']
  });
  const bloodPlan = bloodPlanOperatingBundleChange(baseline, proposed);

  assert.equal(bloodPlan.baselineDigest, nodePlan.baselineDigest);
  assert.equal(bloodPlan.proposedDigest, nodePlan.proposedDigest);
  assert.deepEqual(bloodPlan.changedRootNodeIds, nodePlan.changedRootNodeIds);
  assert.deepEqual(bloodPlan.changedNodeIds, nodePlan.changedNodeIds);
  assert.deepEqual(bloodPlan.changedEdgeIds, nodePlan.changedEdgeIds);
  assert.deepEqual(bloodPlan.affectedNodeIds, nodePlan.affectedNodeIds);
  assert.deepEqual(bloodPlan.protectedViolations, nodePlan.protectedViolations);
  assert.equal(bloodPlan.protectedContractsSatisfied, false);
});

test('Blood Wasm workflow replay matches workflow-compiler case-for-case', () => {
  initOperatingBundleBloodWasmSync(fs.readFileSync(distWasmPath));
  const example = loadExample();
  const bloodEval = bloodEvaluateOperatingBundle(example);
  const wfEntry = example.workflows['wf:release-promotion'];
  const compiled = compileWorkflowDefinition(wfEntry.definition);
  const replayed = replayWorkflow(compiled, wfEntry.cases);

  assert.equal(bloodEval.simulation.workflows.length, 1);
  const bloodCases = bloodEval.simulation.workflows[0].cases;
  assert.equal(bloodCases.length, replayed.report.cases.length);
  for (let i = 0; i < bloodCases.length; i += 1) {
    assert.equal(bloodCases[i].caseId, replayed.report.cases[i].caseId);
    assert.equal(bloodCases[i].observedOutcome, replayed.report.cases[i].observedOutcome);
    assert.equal(bloodCases[i].stateAfter, replayed.report.cases[i].stateAfter);
    assert.equal(bloodCases[i].reasonCode, replayed.report.cases[i].reasonCode);
    assert.equal(bloodCases[i].expectationMatched, replayed.report.cases[i].expectationMatched);
  }
});

test('Blood Wasm verifies signed execution_evidence_graph.v0.1 SHA-256 and rejects tampering', async () => {
  initOperatingBundleBloodWasmSync(fs.readFileSync(distWasmPath));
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
    schemaVersion: 'create-something/operating-bundle.v1',
    id: 'bundle:marketplace-blood-verified',
    title: 'Marketplace Blood Evidence',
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
      'wf:marketplace': { id: 'wf:marketplace', definition: marketplaceDef }
    },
    evidenceGraphs: {
      'ev:marketplace': {
        id: 'ev:marketplace',
        evidenceRef: 'fixture:marketplace-signed-run',
        graph: evidenceGraph
      }
    }
  };

  const bloodEval = bloodEvaluateOperatingBundle(bundleInput);
  assert.equal(bloodEval.authority, 'read_only');
  assert.equal(bloodEval.verification, 'verified');
  assert.equal(bloodEval.nodeVerification['node:marketplace'], 'verified');
  assert.ok(bloodEval.unresolved.includes('runtime_to_substrate'));
  assert.equal(bloodEval.evidence[0].digestValid, true);
  assert.equal(bloodEval.evidence[0].hasSignedRuntimeChain, true);

  // Per-record verification in evidence zoom frames must not inflate declared_reference or schema_validated records.
  const bloodEvFrame = bloodZoomOperatingBundle(bundleInput, { zoomPath: ['evidence:ev:marketplace'] });
  assert.equal(bloodEvFrame.verification, 'verified');
  assert.equal(
    bloodEvFrame.nodes.find((n) => n.label.startsWith('task:'))?.verification,
    'verified'
  );
  assert.equal(
    bloodEvFrame.nodes.find((n) => n.label.startsWith('review_run:'))?.verification,
    'observed'
  );
  assert.equal(
    bloodEvFrame.nodes.find((n) => n.label.startsWith('linear_issue_reference:'))?.verification,
    'unverified'
  );
  const bloodDrawEv = bloodProjectDrawDocument(bundleInput, { zoomPath: ['evidence:ev:marketplace'] });
  const issueDrawNote = bloodDrawEv.objects.find(
    (o) => o.kind === 'note' && o.text.includes('linear_issue_reference:')
  );
  assert.ok(issueDrawNote && issueDrawNote.text.includes('verification: unverified'));

  const tampered = structuredClone(bundleInput);
  tampered.evidenceGraphs['ev:marketplace'].graph.unresolved.push('tampered');
  assert.throws(
    () => bloodEvaluateOperatingBundle(tampered),
    (err) => err instanceof OperatingBundleValidationError && /digest mismatch/i.test(err.message)
  );
});

test('Blood Wasm fail-closed error codes, zoom, and Atlas/Draw projections match contract', () => {
  initOperatingBundleBloodWasmSync(fs.readFileSync(distWasmPath));
  const spoofedProv = loadExample();
  spoofedProv.provenance.kind = 'observed';
  assert.throws(
    () => bloodEvaluateOperatingBundle(spoofedProv),
    (err) => err instanceof OperatingBundleValidationError && err.code === 'SPOOFED_PROVENANCE'
  );

  const spoofedVer = loadExample();
  spoofedVer.provenance.verification = 'verified';
  assert.throws(
    () => bloodEvaluateOperatingBundle(spoofedVer),
    (err) => err instanceof OperatingBundleValidationError && err.code === 'SPOOFED_VERIFICATION'
  );

  const unknownField = loadExample();
  unknownField.sneaky = 1;
  assert.throws(
    () => bloodEvaluateOperatingBundle(unknownField),
    (err) => err instanceof OperatingBundleValidationError && err.code === 'UNKNOWN_FIELD'
  );

  const boundaryInputDiverged = loadExample();
  boundaryInputDiverged.subgraphs['slice:release-promotion'].inputs[0].schema = 'completely-different.v99';
  assert.throws(
    () => bloodEvaluateOperatingBundle(boundaryInputDiverged),
    (err) => err instanceof OperatingBundleValidationError && err.code === 'PORT_COMPATIBILITY_MISMATCH'
  );

  const parentSubInputMismatch = loadExample();
  parentSubInputMismatch.subgraphs['slice:release-promotion'].inputs[0].schema = 'completely-different.v99';
  parentSubInputMismatch.subgraphs['slice:release-promotion'].nodes.find(
    (n) => n.id === 'node:source-control'
  ).inputs[0].schema = 'completely-different.v99';
  assert.throws(
    () => bloodEvaluateOperatingBundle(parentSubInputMismatch),
    (err) =>
      err instanceof OperatingBundleValidationError &&
      err.code === 'PORT_COMPATIBILITY_MISMATCH' &&
      /does not match subgraph/.test(err.message)
  );

  const parentSubOutputMismatch = loadExample();
  parentSubOutputMismatch.subgraphs['slice:release-promotion'].outputs[0].schema = 'completely-different.v99';
  parentSubOutputMismatch.subgraphs['slice:release-promotion'].nodes.find(
    (n) => n.id === 'node:production-deployer'
  ).outputs[0].schema = 'completely-different.v99';
  assert.throws(
    () => bloodEvaluateOperatingBundle(parentSubOutputMismatch),
    (err) =>
      err instanceof OperatingBundleValidationError &&
      err.code === 'PORT_COMPATIBILITY_MISMATCH' &&
      /does not match subgraph/.test(err.message)
  );

  const edgeSchemaMismatch = loadExample();
  edgeSchemaMismatch.subgraphs['slice:release-promotion'].nodes.find(
    (n) => n.id === 'node:release-ci'
  ).outputs[0].schema = 'incompatible_verification.v99';
  assert.throws(
    () => bloodEvaluateOperatingBundle(edgeSchemaMismatch),
    (err) =>
      err instanceof OperatingBundleValidationError &&
      err.code === 'PORT_COMPATIBILITY_MISMATCH' &&
      /incompatible input port/.test(err.message)
  );

  // Malformed replay cases ([null], [{}]) must fail validation instead of promoting to simulated.
  for (const badCases of [[null], [{}]]) {
    const malformedCases = loadExample();
    malformedCases.workflows['wf:release-promotion'].cases.cases = badCases;
    const malformedEval = bloodEvaluateOperatingBundle(malformedCases);
    assert.equal(malformedEval.verification, 'unverified');
    assert.equal(malformedEval.simulation.passedCount, 0);
    assert.equal(malformedEval.simulation.allPassed, false);
    assert.equal(malformedEval.simulation.workflows[0].compiled, false);
    assert.equal(malformedEval.simulation.workflows[0].cases.length, 0);
  }

  const example = loadExample();
  const zoom = bloodZoomOperatingBundle(example, { zoomPath: ['node:release-promotion-slice'] });
  assert.equal(zoom.level, 'subgraph');
  assert.equal(zoom.nodes.length, 4);
  const ciZoomNode = zoom.nodes.find((n) => n.id === 'node:release-ci');
  assert.equal(ciZoomNode.zoomTarget.token, 'node:release-ci');
  const wfZoom = bloodZoomOperatingBundle(example, {
    zoomPath: ['node:release-promotion-slice', ciZoomNode.zoomTarget.token]
  });
  assert.equal(wfZoom.level, 'workflow');
  assert.deepEqual(
    wfZoom.boundary.inputs.map((p) => p.id),
    ['port:candidate-ref']
  );
  assert.equal(wfZoom.boundary.alignmentIssues.length, 2);

  // Blood Wasm policy-gate change on a protected node triggers protected violation.
  const gateWeakened = loadExample();
  gateWeakened.subgraphs['slice:release-promotion'].nodes.find(
    (n) => n.id === 'node:production-deployer'
  ).gate = 'run';
  const gatePlan = bloodPlanOperatingBundleChange(example, gateWeakened);
  assert.equal(gatePlan.requiresReview, true);
  assert.equal(gatePlan.protectedContractsSatisfied, false);
  assert.ok(gatePlan.changedNodeIds.includes('node:production-deployer'));
  assert.ok(gatePlan.protectedViolations.some((v) => v.id === 'node:production-deployer'));

  // Blood Wasm embedded workflow change upstream of a protected node triggers protected violation.
  const wfWeakened = loadExample();
  const promoteAction = wfWeakened.workflows['wf:release-promotion'].definition.actions.find(
    (a) => a.id === 'promote_release'
  );
  promoteAction.autonomy = 'auto_allow';
  delete promoteAction.approval;
  const wfPlan = bloodPlanOperatingBundleChange(example, wfWeakened);
  assert.equal(wfPlan.requiresReview, true);
  assert.equal(wfPlan.protectedContractsSatisfied, false);
  assert.ok(wfPlan.changedNodeIds.includes('node:release-ci'));
  assert.ok(wfPlan.affectedNodeIds.includes('node:production-deployer'));
  assert.ok(wfPlan.protectedViolations.some((v) => v.id === 'node:production-deployer'));

  // Blood Wasm port rewiring on an edge triggers changedEdgeIds and protected violation.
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
  const rewirePlan = bloodPlanOperatingBundleChange(baseWithAltPort, rewired);
  assert.equal(rewirePlan.requiresReview, true);
  assert.equal(rewirePlan.protectedContractsSatisfied, false);
  assert.ok(rewirePlan.changedEdgeIds.includes('edge:slice:ci-to-deployer'));
  assert.ok(rewirePlan.affectedNodeIds.includes('node:production-deployer'));
  assert.ok(rewirePlan.protectedViolations.some((v) => v.id === 'node:production-deployer'));

  // Blood Wasm & TS planner detect pipe-containing port rewiring without delimiter collisions.
  const pipeBase = loadExample();
  const pipeCi = pipeBase.subgraphs['slice:release-promotion'].nodes.find(
    (n) => n.id === 'node:release-ci'
  );
  const pipeDep = pipeBase.subgraphs['slice:release-promotion'].nodes.find(
    (n) => n.id === 'node:production-deployer'
  );
  pipeCi.outputs.push(
    { id: 'a|b', label: 'Port A|B', schema: 'release_verification.v1', required: false },
    { id: 'a', label: 'Port A', schema: 'release_verification.v1', required: false }
  );
  pipeDep.inputs.push(
    { id: 'c', label: 'Port C', schema: 'release_verification.v1', required: false },
    { id: 'b|c', label: 'Port B|C', schema: 'release_verification.v1', required: false }
  );
  const pipeEdgeBase = pipeBase.subgraphs['slice:release-promotion'].edges.find(
    (e) => e.id === 'edge:slice:ci-to-deployer'
  );
  pipeEdgeBase.sourcePort = 'a|b';
  pipeEdgeBase.targetPort = 'c';
  const pipeProposed = structuredClone(pipeBase);
  const pipeEdgeNext = pipeProposed.subgraphs['slice:release-promotion'].edges.find(
    (e) => e.id === 'edge:slice:ci-to-deployer'
  );
  pipeEdgeNext.sourcePort = 'a';
  pipeEdgeNext.targetPort = 'b|c';
  const pipeWasmPlan = bloodPlanOperatingBundleChange(pipeBase, pipeProposed);
  assert.equal(pipeWasmPlan.requiresReview, true);
  assert.equal(pipeWasmPlan.protectedContractsSatisfied, false);
  assert.ok(pipeWasmPlan.changedEdgeIds.includes('edge:slice:ci-to-deployer'));
  assert.ok(pipeWasmPlan.protectedViolations.some((v) => v.id === 'node:production-deployer'));
  const pipeTsPlan = planOperatingBundleChangeBrowser(pipeBase, pipeProposed);
  assert.equal(pipeTsPlan.requiresReview, true);
  assert.equal(pipeTsPlan.protectedContractsSatisfied, false);
  assert.ok(pipeTsPlan.changedEdgeIds.includes('edge:slice:ci-to-deployer'));
  assert.ok(pipeTsPlan.protectedViolations.some((v) => v.id === 'node:production-deployer'));

  // Blood Wasm propagates bound inner output changes back to owning wrapper and external protected consumer.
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
  const upPlan = bloodPlanOperatingBundleChange(withConsumer, innerChanged);
  assert.equal(upPlan.requiresReview, true);
  assert.equal(upPlan.protectedContractsSatisfied, false);
  assert.ok(upPlan.affectedNodeIds.includes('node:release-promotion-slice'));
  assert.ok(upPlan.affectedNodeIds.includes('node:external-consumer'));
  assert.ok(upPlan.protectedViolations.some((v) => v.id === 'node:external-consumer'));

  // Blood Wasm Unicode case-insensitive matcher matches JS/workflow-compiler (RÉUSSI vs réussi).
  const unicodeBundle = loadExample();
  const verifyAction = unicodeBundle.workflows['wf:release-promotion'].definition.actions.find(
    (a) => a.id === 'verify_release'
  );
  verifyAction.requiredEvidenceMatchers = {
    test_receipt: { kind: 'contains_case_insensitive', values: ['réussi'] }
  };
  unicodeBundle.workflows['wf:release-promotion'].cases.cases[0].evidence.test_receipt =
    'RÉUSSI-release-001';
  const unicodeEval = bloodEvaluateOperatingBundle(unicodeBundle);
  assert.equal(unicodeEval.verification, 'simulated');
  assert.equal(unicodeEval.simulation.passedCount, 3);
  assert.equal(unicodeEval.simulation.failedCount, 0);

  // Blood Wasm workflow zoom uses per-workflow verification (untested workflow stays unverified).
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
  const untestedNodeZoom = bloodZoomOperatingBundle(multiWf, {
    zoomPath: ['node:release-promotion-slice', 'node:production-deployer']
  });
  assert.equal(untestedNodeZoom.verification, 'unverified');
  assert.ok(untestedNodeZoom.nodes.every((n) => n.verification === 'unverified'));
  const untestedTokenZoom = bloodZoomOperatingBundle(multiWf, {
    zoomPath: ['workflow:wf:untested']
  });
  assert.equal(untestedTokenZoom.verification, 'unverified');
  assert.ok(untestedTokenZoom.nodes.every((n) => n.verification === 'unverified'));

  const atlas = bloodProjectAtlasCanvas(example, { zoomPath: ['node:release-promotion-slice'] });
  assert.equal(atlas.nodes.length, 4);
  assert.ok(atlas.nodes.every((n) => n.provenance.kind === 'declared'));

  const draw = bloodProjectDrawDocument(example, { zoomPath: ['node:release-promotion-slice'] });
  assert.equal(draw.version, 'create-something.mapping-canvas.v1');
  assert.ok(draw.objects.some((o) => o.kind === 'note' && o.id === 'ob-header'));
  assert.ok(draw.objects.some((o) => o.kind === 'group' && o.id === 'ob-boundary-group'));
  assert.ok(draw.objects.some((o) => o.kind === 'connector'));
});

test('Native Blood CLI executes check and matches Wasm topologyDigest', () => {
  if (!fs.existsSync(nativeCliPath)) return;
  initOperatingBundleBloodWasmSync(fs.readFileSync(distWasmPath));
  const exampleFile = fileURLToPath(exampleUrl);
  const cliOut = JSON.parse(execFileSync(nativeCliPath, ['check', exampleFile], { encoding: 'utf8' }));
  const wasmOut = bloodEvaluateOperatingBundle(loadExample());
  assert.equal(cliOut.simulation.engine, 'blood_native');
  assert.equal(cliOut.verification, 'simulated');
  assert.equal(cliOut.topologyDigest, wasmOut.topologyDigest);
});
