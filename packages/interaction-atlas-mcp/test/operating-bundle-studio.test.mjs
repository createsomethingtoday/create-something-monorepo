import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createSession } from '../dist/studio/store.js';
import { startStudioServer } from '../dist/studio/server.js';

test('Atlas Studio serves operating-bundle example, import, live plan/simulate, zoom, and Draw export', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'atlas-operating-bundle-'));
  const session = await createSession(
    {
      client: 'CREATE SOMETHING',
      workflow: 'Operating Bundle Test'
    },
    root
  );
  const server = await startStudioServer({
    host: '127.0.0.1',
    port: 0,
    cwd: root,
    sessionId: session.id
  });
  const address = server.address();
  assert.equal(typeof address, 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const exampleRes = await fetch(`${baseUrl}/api/operating-bundle/example`);
    assert.equal(exampleRes.status, 200);
    const example = await exampleRes.json();
    assert.equal(example.schemaVersion, 'create-something/operating-bundle.v1');

    // Spoofed verification must fail closed with 400.
    const spoofed = structuredClone(example);
    spoofed.provenance.verification = 'verified';
    const spoofRes = await fetch(
      `${baseUrl}/api/sessions/${encodeURIComponent(session.id)}/operating-bundle/import`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bundle: spoofed })
      }
    );
    assert.equal(spoofRes.status, 400);
    const spoofJson = await spoofRes.json();
    assert.equal(spoofJson.code, 'SPOOFED_VERIFICATION');

    // Bad ontology term fails closed with 400.
    const badOntology = structuredClone(example);
    badOntology.root.nodes[0].tier = 'Cloud';
    const badRes = await fetch(
      `${baseUrl}/api/sessions/${encodeURIComponent(session.id)}/operating-bundle/import`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bundle: badOntology })
      }
    );
    assert.equal(badRes.status, 400);
    assert.equal((await badRes.json()).code, 'INVALID_ONTOLOGY_TERM');

    // Valid import projects root graph to session canvas and evaluates to simulated.
    const importRes = await fetch(
      `${baseUrl}/api/sessions/${encodeURIComponent(session.id)}/operating-bundle/import`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bundle: example, setBaseline: true })
      }
    );
    assert.equal(importRes.status, 200);
    const imported = await importRes.json();
    assert.equal(imported.evaluation.verification, 'simulated');
    assert.equal(imported.evaluation.authority, 'read_only');
    assert.equal(imported.evaluation.simulation.passedCount, 3);
    assert.equal(imported.session.canvas.nodes.length, 3);
    assert.equal(
      imported.session.canvas.nodes.find((n) => n.id === 'node:release-promotion-slice').zoomRef
        .kind,
      'subgraph'
    );

    // Live evaluate detects protected violation when a dependency upstream of a protected node changes.
    const proposed = structuredClone(example);
    proposed.subgraphs['slice:release-promotion'].nodes.find(
      (n) => n.id === 'node:release-ci'
    ).owner = 'security-review';
    const evalRes = await fetch(
      `${baseUrl}/api/sessions/${encodeURIComponent(session.id)}/operating-bundle/evaluate`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bundle: proposed })
      }
    );
    assert.equal(evalRes.status, 200);
    const evaluated = await evalRes.json();
    assert.equal(evaluated.plan.requiresReview, true);
    assert.equal(evaluated.plan.protectedContractsSatisfied, false);
    assert.ok(evaluated.plan.protectedViolations.some((v) => v.id === 'node:production-deployer'));
    assert.equal(evaluated.evaluation.simulation.allPassed, true);

    // Navigating zoom with an unapplied candidate preserves the candidate's plan and protected violation
    // without mutating the persisted session operating bundle.
    const candidateZoomRes = await fetch(
      `${baseUrl}/api/sessions/${encodeURIComponent(session.id)}/operating-bundle/evaluate`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          bundle: proposed,
          zoomPath: ['node:release-promotion-slice'],
          apply: false
        })
      }
    );
    assert.equal(candidateZoomRes.status, 200);
    const candidateZoom = await candidateZoomRes.json();
    assert.equal(candidateZoom.zoom.level, 'subgraph');
    assert.equal(candidateZoom.plan.protectedContractsSatisfied, false);
    assert.ok(
      candidateZoom.plan.protectedViolations.some((v) => v.id === 'node:production-deployer')
    );
    assert.equal(
      candidateZoom.zoom.nodes.find((n) => n.id === 'node:release-ci').owner,
      'security-review'
    );
    assert.equal(
      candidateZoom.zoom.nodes.find((n) => n.id === 'node:production-deployer').protectedViolation,
      true
    );

    // Malformed replay cases ([null]) must fail validation instead of promoting to simulated.
    const badReplay = structuredClone(example);
    badReplay.workflows['wf:release-promotion'].cases.cases = [null];
    const badReplayRes = await fetch(
      `${baseUrl}/api/sessions/${encodeURIComponent(session.id)}/operating-bundle/evaluate`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bundle: badReplay, apply: false })
      }
    );
    assert.equal(badReplayRes.status, 200);
    const badReplayEval = await badReplayRes.json();
    assert.equal(badReplayEval.evaluation.verification, 'unverified');
    assert.equal(badReplayEval.evaluation.simulation.passedCount, 0);
    assert.equal(badReplayEval.evaluation.simulation.workflows[0].compiled, false);

    // Recursive zoom across subgraph and workflow levels.
    const sliceRes = await fetch(
      `${baseUrl}/api/sessions/${encodeURIComponent(session.id)}/operating-bundle/zoom?path=${encodeURIComponent('node:release-promotion-slice')}`
    );
    assert.equal(sliceRes.status, 200);
    const slice = await sliceRes.json();
    assert.equal(slice.frame.level, 'subgraph');
    assert.equal(slice.canvas.nodes.length, 4);

    const wfRes = await fetch(
      `${baseUrl}/api/sessions/${encodeURIComponent(session.id)}/operating-bundle/zoom?path=${encodeURIComponent('node:release-promotion-slice,node:release-ci')}`
    );
    assert.equal(wfRes.status, 200);
    const wf = await wfRes.json();
    assert.equal(wf.frame.level, 'workflow');
    assert.ok(wf.frame.nodes.some((n) => n.id === 'action:promote_release'));

    // Export Draw JSON returns valid mapping-canvas v1 document.
    const drawRes = await fetch(
      `${baseUrl}/api/sessions/${encodeURIComponent(session.id)}/operating-bundle/draw.json?path=${encodeURIComponent('node:release-promotion-slice')}`
    );
    assert.equal(drawRes.status, 200);
    const drawDoc = await drawRes.json();
    assert.equal(drawDoc.version, 'create-something.mapping-canvas.v1');
    assert.ok(drawDoc.objects.some((o) => o.kind === 'note' && o.id === 'ob-header'));
    assert.ok(drawDoc.objects.some((o) => o.kind === 'connector'));

    // POST draw.json exports an unapplied candidate bundle (including nodes added only in candidate B
    // and its protected-violation markers) rather than falling back to the saved bundle A.
    const candidateWithExtraNode = structuredClone(proposed);
    candidateWithExtraNode.subgraphs['slice:release-promotion'].nodes.push({
      id: 'node:candidate-only-check',
      title: 'Candidate Only Check',
      owner: 'security-review',
      path: 'checks/candidate-only',
      tier: 'Automation',
      surface: 'worker',
      status: 'mapped',
      gate: 'run'
    });
    const candidateDrawRes = await fetch(
      `${baseUrl}/api/sessions/${encodeURIComponent(session.id)}/operating-bundle/draw.json`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          bundle: candidateWithExtraNode,
          zoomPath: ['node:release-promotion-slice']
        })
      }
    );
    assert.equal(candidateDrawRes.status, 200);
    const candidateDrawDoc = await candidateDrawRes.json();
    assert.equal(candidateDrawDoc.version, 'create-something.mapping-canvas.v1');
    assert.ok(
      candidateDrawDoc.objects.some(
        (o) => o.kind === 'note' && o.id === 'ob-node-node:candidate-only-check'
      )
    );
    const deployerNote = candidateDrawDoc.objects.find(
      (o) => o.kind === 'note' && o.id === 'ob-node-node:production-deployer'
    );
    assert.ok(deployerNote && deployerNote.text.includes('[PROTECTED VIOLATION]'));

    // Atlas CLI bundle-check exits non-zero when workflow simulation fails even without --baseline.
    const failingReplay = structuredClone(example);
    failingReplay.workflows['wf:release-promotion'].cases.cases[0].expectedOutcome = 'blocked';
    const failPath = path.join(root, 'failing-replay.json');
    await writeFile(failPath, JSON.stringify(failingReplay), 'utf8');
    const cliPath = fileURLToPath(new URL('../dist/studio/cli.js', import.meta.url));
    const cliResult = spawnSync('node', [cliPath, 'bundle-check', '--file', failPath], {
      encoding: 'utf8'
    });
    assert.equal(cliResult.status, 1);
    const cliParsed = JSON.parse(cliResult.stdout);
    assert.equal(cliParsed.evaluation.simulation.allPassed, false);
    assert.equal(cliParsed.evaluation.simulation.failedCount, 1);

    // Comma-containing zoom tokens survive GET /zoom and GET /draw.json via pathJson query param.
    const commaBundle = structuredClone(example);
    const renameWrapper = (id) => (id === 'node:release-promotion-slice' ? 'release,slice' : id);
    commaBundle.root.rootNodeIds = commaBundle.root.rootNodeIds.map(renameWrapper);
    commaBundle.root.nodes = commaBundle.root.nodes.map((n) => ({ ...n, id: renameWrapper(n.id) }));
    commaBundle.root.edges = commaBundle.root.edges.map((e) => ({
      ...e,
      source: renameWrapper(e.source),
      target: renameWrapper(e.target)
    }));
    if (commaBundle.root.boundaryBindings?.inputs) {
      commaBundle.root.boundaryBindings.inputs = commaBundle.root.boundaryBindings.inputs.map(
        (b) => ({ ...b, targetNodeId: renameWrapper(b.targetNodeId) })
      );
    }
    if (commaBundle.root.boundaryBindings?.outputs) {
      commaBundle.root.boundaryBindings.outputs = commaBundle.root.boundaryBindings.outputs.map(
        (b) => ({ ...b, sourceNodeId: renameWrapper(b.sourceNodeId) })
      );
    }
    const commaImportRes = await fetch(
      `${baseUrl}/api/sessions/${encodeURIComponent(session.id)}/operating-bundle/import`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bundle: commaBundle, setBaseline: true })
      }
    );
    assert.equal(commaImportRes.status, 200);
    const pathJsonQuery = encodeURIComponent(JSON.stringify(['release,slice']));
    const commaZoomRes = await fetch(
      `${baseUrl}/api/sessions/${encodeURIComponent(session.id)}/operating-bundle/zoom?pathJson=${pathJsonQuery}`
    );
    assert.equal(commaZoomRes.status, 200);
    const commaZoom = await commaZoomRes.json();
    assert.equal(commaZoom.frame.level, 'subgraph');
    assert.deepEqual(commaZoom.frame.path, ['release,slice']);

    const commaDrawRes = await fetch(
      `${baseUrl}/api/sessions/${encodeURIComponent(session.id)}/operating-bundle/draw.json?pathJson=${pathJsonQuery}`
    );
    assert.equal(commaDrawRes.status, 200);
    const commaDrawDoc = await commaDrawRes.json();
    assert.equal(commaDrawDoc.version, 'create-something.mapping-canvas.v1');
    assert.ok(commaDrawDoc.objects.some((o) => o.kind === 'note' && o.id === 'ob-header'));
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await rm(root, { recursive: true, force: true });
  }
});
