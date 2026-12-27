# Operating Bundle v1 (`create-something/operating-bundle.v1`)

A single-file, recursive graph contract that lets an agent or operator author an
operating topology, nested operating-slice subgraphs, typed boundary ports,
policy gates, executable workflow definitions/replay cases, and read-only
execution evidence graph references in one JSON document.

It serves **Map → Build → Control** without collapsing design into production
mutation:

- **Authored bundles are always `declared` / `unverified`.** The parser fails
  closed (`SPOOFED_PROVENANCE`, `SPOOFED_VERIFICATION`) if an input file tries
  to assert `observed`, `simulated`, or `verified`.
- **Coverage never grants authority.** Every node requires an explicit policy
  gate (`run`, `wait`, `stop`, or `unknown`). All evaluations, zoom frames,
  and canvas projections carry `authority: 'read_only'` or `'review_only'`.
- **Verification is computed strictly from receipts:**
  - `unverified`: unchecked or validation/simulation failed.
  - `simulated`: `ontology/v1` composition succeeds, all embedded workflows
    compile cleanly, and all replay cases match expected outcomes.
  - `observed`: embedded `execution_evidence_graph.v0.1` passes canonical
    SHA-256 digest verification and workflow/action binding checks without a
    `signed_artifacts_and_runtime_chain` source.
  - `verified`: embedded `execution_evidence_graph.v0.1` has a valid canonical
    SHA-256 digest, matching workflow/action bindings, and at least one
    `signed_artifacts_and_runtime_chain` source (still `authority: 'read_only'`).

## One-shot authoring shape

See [schema.json](./schema.json) and the worked example at
[examples/release-promotion.operating-bundle.json](./examples/release-promotion.operating-bundle.json).

1. `root`: macro `GraphSpec` with `rootNodeIds`, typed `inputs`/`outputs`,
   `nodes`, and `edges` using the exact `ontology/v1` vocabulary (`tiers`,
   `surfaces`, `statuses`, `relations`).
2. `subgraphs`: map of `subgraphRef -> GraphSpec`. Nodes referencing
   `subgraphRef` must align every required port with the target subgraph's
   boundary `inputs`/`outputs`, and `subgraphRef` links must be acyclic.
3. `workflows`: map of `workflowRef -> { id, definition, cases?, portBindings? }`,
   embedding `workflow_definition` + optional `workflow_replay_manifest` files
   evaluated by `@createsomething/workflow-compiler`.
4. `evidenceGraphs`: map of `evidenceGraphRef -> { id, graph?, evidenceRef? }`,
   embedding or pointing to read-only `execution_evidence_graph.v0.1` snapshots.

## Recursive zoom

`resolveOperatingBundleZoom(bundle, zoomPath, evaluation?)` steps cleanly
across four levels:

- `topology` (root `GraphSpec`)
- `subgraph` (node `subgraphRef`)
- `workflow` (`workflow:<workflowRef>` or node with only `workflowRef`)
- `evidence` (`evidence:<evidenceGraphRef>` or node with only `evidenceGraphRef`)

Each frame preserves `breadcrumbs`, typed boundary `inputs`/`outputs`,
`policyGate`, `alignmentIssues`, and explicit `unresolved` gaps.

## CLI

From the repository root:

```bash
pnpm --filter @create-something/database-layer operating-bundle:check
pnpm --filter @create-something/database-layer operating-bundle:simulate
pnpm --filter @create-something/database-layer operating-bundle:zoom
node packages/database-layer/scripts/operating-bundle.mjs plan baseline.json proposed.json [protected-node-id ...]
node packages/database-layer/scripts/operating-bundle.mjs project bundle.json --format draw --zoom node:release-promotion-slice
```

## Browser vs. Node boundary

- `@create-something/database-layer/operating-bundle` has **zero `node:*` imports**
  and runs directly in Draw (`@create-something/mapping-canvas`, web and native
  static builds) and Atlas Studio browser UI.
- `@create-something/database-layer/operating-bundle/runtime` runs in Node and
  executes the owning `ontology.mjs`, `@createsomething/workflow-compiler`, and
  canonical SHA-256 evidence digest verifiers.
