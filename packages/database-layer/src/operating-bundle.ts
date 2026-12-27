/**
 * Browser-safe core contract for CREATE SOMETHING Operating Bundle v1
 * (`create-something/operating-bundle.v1`).
 *
 * ZERO `node:*` imports: shared directly by `@create-something/database-layer`,
 * Atlas Studio (`@create-something/interaction-atlas-mcp` browser client), and
 * Draw (`@create-something/mapping-canvas`, web and native static builds).
 */

export const OPERATING_BUNDLE_SCHEMA = 'create-something/operating-bundle.v1' as const;

/** Exact mirror of `packages/database-layer/ontology/v1/contract.json`. */
export const ONTOLOGY_V1_CONTRACT = {
  version: 'substrate-ontology/v1',
  namespace: 'https://createsomething.agency/ontology/substrate/v1#',
  tiers: ['Database', 'Automation', 'Judgment', 'Mixed'] as const,
  surfaces: [
    'repo',
    'client',
    'app',
    'package',
    'worker',
    'mcp',
    'agent',
    'config',
    'policy',
    'guide',
    'doc'
  ] as const,
  statuses: ['mapped', 'needs_atlas', 'needs_substrate'] as const,
  relations: {
    contains: 'target',
    depends_on: 'source',
    runs: 'target',
    client_overlay: 'both',
    governs: 'target',
    documents: 'source',
    renders: 'source',
    configures: 'target'
  } as const
} as const;

export type OntologyTier = (typeof ONTOLOGY_V1_CONTRACT.tiers)[number];
export type OntologySurface = (typeof ONTOLOGY_V1_CONTRACT.surfaces)[number];
export type OntologyCoverageStatus = (typeof ONTOLOGY_V1_CONTRACT.statuses)[number];
export type OntologyRelation = keyof typeof ONTOLOGY_V1_CONTRACT.relations;
export type OperatingBundleGateState = 'run' | 'wait' | 'stop' | 'unknown';
export type OperatingBundleNodeKind =
  | 'actor'
  | 'human'
  | 'ai'
  | 'system'
  | 'data'
  | 'constraint'
  | 'touchpoint';
export type OperatingBundleVerificationStage =
  | 'unverified'
  | 'simulated'
  | 'observed'
  | 'verified';
export type OperatingBundleZoomLevel = 'topology' | 'subgraph' | 'workflow' | 'evidence';

export type OperatingBundleValidationCode =
  | 'INVALID_JSON'
  | 'INVALID_SCHEMA_VERSION'
  | 'UNKNOWN_FIELD'
  | 'MISSING_FIELD'
  | 'INVALID_VALUE'
  | 'SPOOFED_PROVENANCE'
  | 'SPOOFED_VERIFICATION'
  | 'DUPLICATE_ID'
  | 'INVALID_ONTOLOGY_TERM'
  | 'UNKNOWN_REF'
  | 'SUBGRAPH_CYCLE'
  | 'INVALID_PORT_BINDING'
  | 'PORT_COMPATIBILITY_MISMATCH';

export class OperatingBundleValidationError extends Error {
  readonly code: OperatingBundleValidationCode;
  readonly path: string;

  constructor(code: OperatingBundleValidationCode, path: string, message: string) {
    super(`${code} at ${path}: ${message}`);
    this.name = 'OperatingBundleValidationError';
    this.code = code;
    this.path = path;
  }
}

export interface OperatingBundleProvenance {
  kind: 'declared';
  verification: 'unverified';
  sourceLabel?: string;
  author?: string;
  createdAt?: string;
}

export interface OperatingBundlePort {
  id: string;
  label: string;
  schema: string;
  required?: boolean;
  evidenceKey?: string;
}

export interface OperatingBundlePolicyGate {
  state: OperatingBundleGateState;
  owner: string;
  policyRef?: string;
  requiredReceipts: string[];
  recoveryPath?: string;
}

export interface OperatingBundleNode {
  id: string;
  title: string;
  owner: string;
  path: string;
  tier: OntologyTier;
  surface: OntologySurface;
  status: OntologyCoverageStatus;
  kind?: OperatingBundleNodeKind;
  summary?: string;
  gate: OperatingBundleGateState;
  inputs?: OperatingBundlePort[];
  outputs?: OperatingBundlePort[];
  subgraphRef?: string;
  workflowRef?: string;
  evidenceGraphRef?: string;
  protected?: boolean;
}

export interface OperatingBundleEdge {
  id: string;
  source: string;
  target: string;
  relation: OntologyRelation;
  sourcePort?: string;
  targetPort?: string;
  evidence?: string;
}

export interface OperatingBundleBoundaryInputBinding {
  portId: string;
  targetNodeId: string;
  targetPortId: string;
}

export interface OperatingBundleBoundaryOutputBinding {
  sourceNodeId: string;
  sourcePortId: string;
  portId: string;
}

export interface OperatingBundleBoundaryBindings {
  inputs?: OperatingBundleBoundaryInputBinding[];
  outputs?: OperatingBundleBoundaryOutputBinding[];
}

export interface OperatingBundleGraphSpec {
  id: string;
  title: string;
  summary?: string;
  rootNodeIds: string[];
  inputs?: OperatingBundlePort[];
  outputs?: OperatingBundlePort[];
  policyGate?: OperatingBundlePolicyGate;
  nodes: OperatingBundleNode[];
  edges: OperatingBundleEdge[];
  boundaryBindings?: OperatingBundleBoundaryBindings;
}

export interface OperatingBundleWorkflowPortInputBinding {
  portId: string;
  objectOrEventId: string;
  evidenceKey?: string;
}

export interface OperatingBundleWorkflowPortOutputBinding {
  portId: string;
  actionId: string;
  receiptField?: string;
}

export interface OperatingBundleWorkflowEntry {
  id: string;
  definition: Record<string, unknown>;
  cases?: Record<string, unknown>;
  portBindings?: {
    inputs?: OperatingBundleWorkflowPortInputBinding[];
    outputs?: OperatingBundleWorkflowPortOutputBinding[];
  };
}

export interface OperatingBundleEvidenceRef {
  id: string;
  graph?: Record<string, unknown>;
  evidenceRef?: string;
}

export interface OperatingBundleV1 {
  schemaVersion: typeof OPERATING_BUNDLE_SCHEMA;
  id: string;
  title: string;
  client: string;
  owner: string;
  summary?: string;
  provenance: OperatingBundleProvenance;
  protectedNodeIds?: string[];
  root: OperatingBundleGraphSpec;
  subgraphs?: Record<string, OperatingBundleGraphSpec>;
  workflows?: Record<string, OperatingBundleWorkflowEntry>;
  evidenceGraphs?: Record<string, OperatingBundleEvidenceRef>;
}

export interface OntologyModule {
  id: string;
  rootNodeIds: string[];
  nodes: Array<{
    id: string;
    title: string;
    owner: string;
    path: string;
    tier: OntologyTier;
    surface: OntologySurface;
    status: OntologyCoverageStatus;
  }>;
  edges: Array<{
    id: string;
    source: string;
    target: string;
    relation: OntologyRelation;
    evidence?: string;
  }>;
}

export interface OperatingBundlePlanResult {
  schema: 'substrate-ontology-plan/v1';
  verification: 'local_structural_and_modeled_impact';
  authority: 'review_only';
  baselineDigest: string;
  proposedDigest: string;
  changedRootNodeIds: string[];
  changedNodeIds: string[];
  changedEdgeIds: string[];
  affectedNodeIds: string[];
  protectedViolations: Array<{ id: string; reason: string }>;
  requiresReview: boolean;
  protectedContractsSatisfied: boolean;
  limits: string[];
}

export interface OperatingBundleReplayCaseSummary {
  caseId: string;
  title: string;
  actionId: string;
  actorId: string;
  stateBefore: string;
  stateAfter: string;
  observedOutcome: 'pass' | 'approval_required' | 'blocked';
  expectedOutcome: 'pass' | 'approval_required' | 'blocked';
  expectedState: string;
  expectationMatched: boolean;
  reasonCode: string;
  missingEvidence: string[];
}

export interface OperatingBundleWorkflowSimulation {
  workflowRef: string;
  workflowId: string;
  compiled: boolean;
  engine: 'blood_wasm' | 'workflow_compiler' | 'browser_preview';
  error?: string;
  actionGates: Array<{
    actionId: string;
    title: string;
    autonomy: string;
    gate: OperatingBundleGateState;
    authority: string;
    requiredEvidence: string[];
    receiptFields: string[];
  }>;
  cases: OperatingBundleReplayCaseSummary[];
  passedCount: number;
  failedCount: number;
  allPassed: boolean;
}

export interface OperatingBundleSimulationSummary {
  engine: 'blood_wasm' | 'workflow_compiler' | 'browser_preview';
  workflows: OperatingBundleWorkflowSimulation[];
  passedCount: number;
  failedCount: number;
  allPassed: boolean;
}

export interface OperatingBundleEvidenceSummary {
  evidenceGraphRef: string;
  attached: boolean;
  evidenceRef?: string;
  digestValid: boolean;
  digest?: string;
  computedDigest?: string;
  hasSignedRuntimeChain: boolean;
  boundActionIds: string[];
  unresolved: string[];
  verification: OperatingBundleVerificationStage;
  error?: string;
}

export interface OperatingBundleEvaluationSummary {
  schemaVersion: 'create-something/operating-bundle-evaluation.v1';
  bundleId: string;
  authority: 'read_only';
  provenance: 'declared';
  verification: OperatingBundleVerificationStage;
  topologyDigest: string;
  nodeCount: number;
  edgeCount: number;
  subgraphCount: number;
  workflowCount: number;
  evidenceGraphCount: number;
  ontologyValid: boolean;
  nodeVerification: Record<string, OperatingBundleVerificationStage>;
  simulation: OperatingBundleSimulationSummary;
  evidence: OperatingBundleEvidenceSummary[];
  unresolved: string[];
  limits: string[];
}

export interface OperatingBundleZoomTarget {
  kind: 'subgraph' | 'workflow' | 'evidence';
  ref: string;
  token: string;
  label: string;
}

export interface OperatingBundleZoomBreadcrumb {
  label: string;
  path: string[];
  level: OperatingBundleZoomLevel;
}

export interface OperatingBundleZoomNode {
  id: string;
  label: string;
  kind: OperatingBundleNodeKind;
  tier: OntologyTier;
  surface: OntologySurface;
  status: OntologyCoverageStatus;
  owner: string;
  path: string;
  gate: OperatingBundleGateState;
  provenance: 'declared';
  verification: OperatingBundleVerificationStage;
  inputs: OperatingBundlePort[];
  outputs: OperatingBundlePort[];
  zoomTarget?: OperatingBundleZoomTarget;
  evidence?: string;
  notes?: string;
  protected?: boolean;
  affected?: boolean;
  protectedViolation?: boolean;
}

export interface OperatingBundleZoomEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
  label: string;
  sourcePort?: string;
  targetPort?: string;
  evidence?: string;
}

export interface OperatingBundleZoomFrame {
  authority: 'read_only';
  provenance: 'declared';
  verification: OperatingBundleVerificationStage;
  level: OperatingBundleZoomLevel;
  refId: string;
  path: string[];
  breadcrumbs: OperatingBundleZoomBreadcrumb[];
  title: string;
  summary: string;
  boundary: {
    inputs: OperatingBundlePort[];
    outputs: OperatingBundlePort[];
    policyGate?: OperatingBundlePolicyGate;
    alignmentIssues: string[];
  };
  nodes: OperatingBundleZoomNode[];
  edges: OperatingBundleZoomEdge[];
  unresolved: string[];
}

export interface ProjectedAtlasCanvasNode {
  id: string;
  kind: OperatingBundleNodeKind;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  owner: string;
  status: OperatingBundleGateState;
  notes?: string;
  evidence?: string;
  zoomRef?: OperatingBundleZoomTarget;
  provenance: {
    kind: 'declared';
    verification: OperatingBundleVerificationStage;
  };
  affected?: boolean;
  protectedViolation?: boolean;
  createdBy: 'agent';
  updatedAt: string;
}

export interface ProjectedAtlasCanvasEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  evidence?: string;
  createdBy: 'agent';
  updatedAt: string;
}

export interface ProjectedDrawPoint {
  x: number;
  y: number;
}

export interface ProjectedDrawNoteObject {
  id: string;
  kind: 'note';
  createdAt: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
}

export interface ProjectedDrawConnectorObject {
  id: string;
  kind: 'connector';
  createdAt: string;
  fromId: string;
  toId: string;
  label: string;
}

export interface ProjectedDrawGroupObject {
  id: string;
  kind: 'group';
  createdAt: string;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  childIds: string[];
}

export type ProjectedDrawObject =
  | ProjectedDrawNoteObject
  | ProjectedDrawConnectorObject
  | ProjectedDrawGroupObject;

export interface ProjectedDrawDocument {
  version: 'create-something.mapping-canvas.v1';
  id: string;
  title: string;
  background: '#000000';
  createdAt: string;
  updatedAt: string;
  viewport: { x: number; y: number; zoom: number };
  objects: ProjectedDrawObject[];
}

const GATE_STATES = new Set<OperatingBundleGateState>(['run', 'wait', 'stop', 'unknown']);
const NODE_KINDS = new Set<OperatingBundleNodeKind>([
  'actor',
  'human',
  'ai',
  'system',
  'data',
  'constraint',
  'touchpoint'
]);
const TIERS = new Set<string>(ONTOLOGY_V1_CONTRACT.tiers);
const SURFACES = new Set<string>(ONTOLOGY_V1_CONTRACT.surfaces);
const STATUSES = new Set<string>(ONTOLOGY_V1_CONTRACT.statuses);

const own = (object: object, key: string): boolean => Object.prototype.hasOwnProperty.call(object, key);

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, canonicalize(record[key])])
    );
  }
  return value;
}

export function canonicalOperatingBundleJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export function fnv1aDigest(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a:${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export async function sha256Hex(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto subtle.digest is unavailable in this runtime.');
  }
  const bytes = new TextEncoder().encode(text);
  const digest = await subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function assertPlainJson(
  value: unknown,
  path: string,
  ancestors = new Set<object>(),
  depth = 0
): void {
  if (depth > 64) {
    throw new OperatingBundleValidationError('INVALID_JSON', path, 'JSON nesting limit exceeded.');
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new OperatingBundleValidationError('INVALID_JSON', path, 'Non-finite number rejected.');
    }
    return;
  }
  if (typeof value !== 'object') {
    throw new OperatingBundleValidationError('INVALID_JSON', path, 'Non-JSON value rejected.');
  }
  if (ancestors.has(value as object)) {
    throw new OperatingBundleValidationError('INVALID_JSON', path, 'Cyclic JSON value rejected.');
  }
  if (
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== null
  ) {
    throw new OperatingBundleValidationError('INVALID_JSON', path, 'Expected plain JSON object.');
  }
  if (Object.getOwnPropertySymbols(value as object).length > 0) {
    throw new OperatingBundleValidationError('INVALID_JSON', path, 'Symbol keys rejected.');
  }
  ancestors.add(value as object);
  const descriptors = Object.getOwnPropertyDescriptors(value as object);
  for (const [key, descriptor] of Object.entries(descriptors)) {
    if (Array.isArray(value) && key === 'length') continue;
    if (!descriptor.enumerable || !('value' in descriptor)) {
      throw new OperatingBundleValidationError('INVALID_JSON', `${path}.${key}`, 'Accessor or non-enumerable property rejected.');
    }
    if (Array.isArray(value) && !/^(0|[1-9]\d*)$/.test(key)) {
      throw new OperatingBundleValidationError('INVALID_JSON', `${path}.${key}`, 'Non-index array property rejected.');
    }
    assertPlainJson(descriptor.value, `${path}.${key}`, ancestors, depth + 1);
  }
  if (Array.isArray(value) && Object.keys(value).length !== value.length) {
    throw new OperatingBundleValidationError('INVALID_JSON', path, 'Sparse array rejected.');
  }
  ancestors.delete(value as object);
}

function asClosedObject(
  value: unknown,
  path: string,
  allowedKeys: readonly string[],
  requiredKeys: readonly string[]
): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new OperatingBundleValidationError('INVALID_VALUE', path, 'Expected object.');
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!allowedKeys.includes(key)) {
      throw new OperatingBundleValidationError('UNKNOWN_FIELD', `${path}.${key}`, `Unknown field "${key}".`);
    }
  }
  for (const key of requiredKeys) {
    if (!own(record, key)) {
      throw new OperatingBundleValidationError('MISSING_FIELD', `${path}.${key}`, `Missing required field "${key}".`);
    }
  }
  return record;
}

function asNonEmptyString(value: unknown, path: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new OperatingBundleValidationError('INVALID_VALUE', path, 'Expected nonempty string.');
  }
  return value;
}

function asString(value: unknown, path: string): string {
  if (typeof value !== 'string') {
    throw new OperatingBundleValidationError('INVALID_VALUE', path, 'Expected string.');
  }
  return value;
}

function asOptionalNonEmptyString(value: unknown, path: string): string | undefined {
  if (value === undefined) return undefined;
  return asNonEmptyString(value, path);
}

function asOptionalString(value: unknown, path: string): string | undefined {
  if (value === undefined) return undefined;
  return asString(value, path);
}

function asBoolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') {
    throw new OperatingBundleValidationError('INVALID_VALUE', path, 'Expected boolean.');
  }
  return value;
}

function asStringArray(value: unknown, path: string, options?: { unique?: boolean; minItems?: number }): string[] {
  if (!Array.isArray(value)) {
    throw new OperatingBundleValidationError('INVALID_VALUE', path, 'Expected array of strings.');
  }
  if (options?.minItems !== undefined && value.length < options.minItems) {
    throw new OperatingBundleValidationError('INVALID_VALUE', path, `Expected at least ${options.minItems} item(s).`);
  }
  const out = value.map((item, index) => asNonEmptyString(item, `${path}[${index}]`));
  if (options?.unique && new Set(out).size !== out.length) {
    throw new OperatingBundleValidationError('DUPLICATE_ID', path, 'Array values must be unique.');
  }
  return out;
}

function parsePort(value: unknown, path: string): OperatingBundlePort {
  const row = asClosedObject(
    value,
    path,
    ['id', 'label', 'schema', 'required', 'evidenceKey'],
    ['id', 'label', 'schema']
  );
  const port: OperatingBundlePort = {
    id: asNonEmptyString(row.id, `${path}.id`),
    label: asNonEmptyString(row.label, `${path}.label`),
    schema: asNonEmptyString(row.schema, `${path}.schema`)
  };
  if (row.required !== undefined) port.required = asBoolean(row.required, `${path}.required`);
  if (row.evidenceKey !== undefined) {
    port.evidenceKey = asNonEmptyString(row.evidenceKey, `${path}.evidenceKey`);
  }
  return port;
}

function parsePorts(value: unknown, path: string): OperatingBundlePort[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new OperatingBundleValidationError('INVALID_VALUE', path, 'Expected array of ports.');
  }
  const seen = new Set<string>();
  return value.map((item, index) => {
    const port = parsePort(item, `${path}[${index}]`);
    if (seen.has(port.id)) {
      throw new OperatingBundleValidationError('DUPLICATE_ID', `${path}[${index}].id`, `Duplicate port "${port.id}".`);
    }
    seen.add(port.id);
    return port;
  });
}

function parsePolicyGate(value: unknown, path: string): OperatingBundlePolicyGate {
  const row = asClosedObject(
    value,
    path,
    ['state', 'owner', 'policyRef', 'requiredReceipts', 'recoveryPath'],
    ['state', 'owner', 'requiredReceipts']
  );
  const state = asNonEmptyString(row.state, `${path}.state`) as OperatingBundleGateState;
  if (!GATE_STATES.has(state)) {
    throw new OperatingBundleValidationError('INVALID_VALUE', `${path}.state`, `Invalid gate state "${state}".`);
  }
  const gate: OperatingBundlePolicyGate = {
    state,
    owner: asNonEmptyString(row.owner, `${path}.owner`),
    requiredReceipts: asStringArray(row.requiredReceipts, `${path}.requiredReceipts`)
  };
  const policyRef = asOptionalNonEmptyString(row.policyRef, `${path}.policyRef`);
  if (policyRef !== undefined) gate.policyRef = policyRef;
  const recoveryPath = asOptionalString(row.recoveryPath, `${path}.recoveryPath`);
  if (recoveryPath !== undefined) gate.recoveryPath = recoveryPath;
  return gate;
}

function parseNode(value: unknown, path: string): OperatingBundleNode {
  const row = asClosedObject(
    value,
    path,
    [
      'id',
      'title',
      'owner',
      'path',
      'tier',
      'surface',
      'status',
      'kind',
      'summary',
      'gate',
      'inputs',
      'outputs',
      'subgraphRef',
      'workflowRef',
      'evidenceGraphRef',
      'protected'
    ],
    ['id', 'title', 'owner', 'path', 'tier', 'surface', 'gate']
  );
  const tier = asNonEmptyString(row.tier, `${path}.tier`);
  if (!TIERS.has(tier)) {
    throw new OperatingBundleValidationError('INVALID_ONTOLOGY_TERM', `${path}.tier`, `Unknown ontology tier "${tier}".`);
  }
  const surface = asNonEmptyString(row.surface, `${path}.surface`);
  if (!SURFACES.has(surface)) {
    throw new OperatingBundleValidationError('INVALID_ONTOLOGY_TERM', `${path}.surface`, `Unknown ontology surface "${surface}".`);
  }
  const status = row.status === undefined ? 'mapped' : asNonEmptyString(row.status, `${path}.status`);
  if (!STATUSES.has(status)) {
    throw new OperatingBundleValidationError('INVALID_ONTOLOGY_TERM', `${path}.status`, `Unknown ontology status "${status}".`);
  }
  const gate = asNonEmptyString(row.gate, `${path}.gate`) as OperatingBundleGateState;
  if (!GATE_STATES.has(gate)) {
    throw new OperatingBundleValidationError('INVALID_VALUE', `${path}.gate`, `Unknown gate state "${gate}".`);
  }
  const node: OperatingBundleNode = {
    id: asNonEmptyString(row.id, `${path}.id`),
    title: asNonEmptyString(row.title, `${path}.title`),
    owner: asNonEmptyString(row.owner, `${path}.owner`),
    path: asString(row.path, `${path}.path`),
    tier: tier as OntologyTier,
    surface: surface as OntologySurface,
    status: status as OntologyCoverageStatus,
    gate
  };
  if (row.kind !== undefined) {
    const kind = asNonEmptyString(row.kind, `${path}.kind`) as OperatingBundleNodeKind;
    if (!NODE_KINDS.has(kind)) {
      throw new OperatingBundleValidationError('INVALID_VALUE', `${path}.kind`, `Unknown node kind "${kind}".`);
    }
    node.kind = kind;
  }
  if (row.summary !== undefined) node.summary = asString(row.summary, `${path}.summary`);
  const inputs = parsePorts(row.inputs, `${path}.inputs`);
  if (inputs.length > 0) node.inputs = inputs;
  const outputs = parsePorts(row.outputs, `${path}.outputs`);
  if (outputs.length > 0) node.outputs = outputs;
  if (row.subgraphRef !== undefined) node.subgraphRef = asNonEmptyString(row.subgraphRef, `${path}.subgraphRef`);
  if (row.workflowRef !== undefined) node.workflowRef = asNonEmptyString(row.workflowRef, `${path}.workflowRef`);
  if (row.evidenceGraphRef !== undefined) {
    node.evidenceGraphRef = asNonEmptyString(row.evidenceGraphRef, `${path}.evidenceGraphRef`);
  }
  if (row.protected !== undefined) node.protected = asBoolean(row.protected, `${path}.protected`);
  return node;
}

function parseEdge(value: unknown, path: string): OperatingBundleEdge {
  const row = asClosedObject(
    value,
    path,
    ['id', 'source', 'target', 'relation', 'sourcePort', 'targetPort', 'evidence'],
    ['id', 'source', 'target', 'relation']
  );
  const relation = asNonEmptyString(row.relation, `${path}.relation`);
  if (!own(ONTOLOGY_V1_CONTRACT.relations, relation)) {
    throw new OperatingBundleValidationError('INVALID_ONTOLOGY_TERM', `${path}.relation`, `Unknown ontology relation "${relation}".`);
  }
  const edge: OperatingBundleEdge = {
    id: asNonEmptyString(row.id, `${path}.id`),
    source: asNonEmptyString(row.source, `${path}.source`),
    target: asNonEmptyString(row.target, `${path}.target`),
    relation: relation as OntologyRelation
  };
  if (row.sourcePort !== undefined) edge.sourcePort = asNonEmptyString(row.sourcePort, `${path}.sourcePort`);
  if (row.targetPort !== undefined) edge.targetPort = asNonEmptyString(row.targetPort, `${path}.targetPort`);
  if (row.evidence !== undefined) edge.evidence = asString(row.evidence, `${path}.evidence`);
  return edge;
}

function parseBoundaryBindings(value: unknown, path: string): OperatingBundleBoundaryBindings | undefined {
  if (value === undefined) return undefined;
  const row = asClosedObject(value, path, ['inputs', 'outputs'], []);
  const out: OperatingBundleBoundaryBindings = {};
  if (row.inputs !== undefined) {
    if (!Array.isArray(row.inputs)) {
      throw new OperatingBundleValidationError('INVALID_VALUE', `${path}.inputs`, 'Expected array.');
    }
    out.inputs = row.inputs.map((item, index) => {
      const entry = asClosedObject(
        item,
        `${path}.inputs[${index}]`,
        ['portId', 'targetNodeId', 'targetPortId'],
        ['portId', 'targetNodeId', 'targetPortId']
      );
      return {
        portId: asNonEmptyString(entry.portId, `${path}.inputs[${index}].portId`),
        targetNodeId: asNonEmptyString(entry.targetNodeId, `${path}.inputs[${index}].targetNodeId`),
        targetPortId: asNonEmptyString(entry.targetPortId, `${path}.inputs[${index}].targetPortId`)
      };
    });
  }
  if (row.outputs !== undefined) {
    if (!Array.isArray(row.outputs)) {
      throw new OperatingBundleValidationError('INVALID_VALUE', `${path}.outputs`, 'Expected array.');
    }
    out.outputs = row.outputs.map((item, index) => {
      const entry = asClosedObject(
        item,
        `${path}.outputs[${index}]`,
        ['sourceNodeId', 'sourcePortId', 'portId'],
        ['sourceNodeId', 'sourcePortId', 'portId']
      );
      return {
        sourceNodeId: asNonEmptyString(entry.sourceNodeId, `${path}.outputs[${index}].sourceNodeId`),
        sourcePortId: asNonEmptyString(entry.sourcePortId, `${path}.outputs[${index}].sourcePortId`),
        portId: asNonEmptyString(entry.portId, `${path}.outputs[${index}].portId`)
      };
    });
  }
  return out;
}

function parseGraphSpec(value: unknown, path: string): OperatingBundleGraphSpec {
  const row = asClosedObject(
    value,
    path,
    ['id', 'title', 'summary', 'rootNodeIds', 'inputs', 'outputs', 'policyGate', 'nodes', 'edges', 'boundaryBindings'],
    ['id', 'title', 'rootNodeIds', 'nodes', 'edges']
  );
  if (!Array.isArray(row.nodes)) {
    throw new OperatingBundleValidationError('INVALID_VALUE', `${path}.nodes`, 'Expected array of nodes.');
  }
  if (!Array.isArray(row.edges)) {
    throw new OperatingBundleValidationError('INVALID_VALUE', `${path}.edges`, 'Expected array of edges.');
  }
  const nodes = row.nodes.map((item, index) => parseNode(item, `${path}.nodes[${index}]`));
  const nodeMap = new Map<string, OperatingBundleNode>();
  for (const node of nodes) {
    if (nodeMap.has(node.id)) {
      throw new OperatingBundleValidationError('DUPLICATE_ID', `${path}.nodes`, `Duplicate node "${node.id}".`);
    }
    nodeMap.set(node.id, node);
  }
  const rootNodeIds = asStringArray(row.rootNodeIds, `${path}.rootNodeIds`, { unique: true, minItems: 1 });
  for (const rootId of rootNodeIds) {
    if (!nodeMap.has(rootId)) {
      throw new OperatingBundleValidationError('UNKNOWN_REF', `${path}.rootNodeIds`, `Unknown root node "${rootId}".`);
    }
  }
  const edges = row.edges.map((item, index) => parseEdge(item, `${path}.edges[${index}]`));
  const edgeIds = new Set<string>();
  for (const edge of edges) {
    if (edgeIds.has(edge.id)) {
      throw new OperatingBundleValidationError('DUPLICATE_ID', `${path}.edges`, `Duplicate edge "${edge.id}".`);
    }
    edgeIds.add(edge.id);
    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);
    if (!sourceNode) {
      throw new OperatingBundleValidationError('UNKNOWN_REF', `${path}.edges.${edge.id}.source`, `Unknown source node "${edge.source}".`);
    }
    if (!targetNode) {
      throw new OperatingBundleValidationError('UNKNOWN_REF', `${path}.edges.${edge.id}.target`, `Unknown target node "${edge.target}".`);
    }
    const sourcePortObj =
      edge.sourcePort !== undefined
        ? (sourceNode.outputs ?? []).find((port) => port.id === edge.sourcePort)
        : undefined;
    if (edge.sourcePort !== undefined && !sourcePortObj) {
      throw new OperatingBundleValidationError(
        'INVALID_PORT_BINDING',
        `${path}.edges.${edge.id}.sourcePort`,
        `Port "${edge.sourcePort}" does not exist on source node "${sourceNode.id}" outputs.`
      );
    }
    const targetPortObj =
      edge.targetPort !== undefined
        ? (targetNode.inputs ?? []).find((port) => port.id === edge.targetPort)
        : undefined;
    if (edge.targetPort !== undefined && !targetPortObj) {
      throw new OperatingBundleValidationError(
        'INVALID_PORT_BINDING',
        `${path}.edges.${edge.id}.targetPort`,
        `Port "${edge.targetPort}" does not exist on target node "${targetNode.id}" inputs.`
      );
    }
    if (sourcePortObj && targetPortObj && sourcePortObj.schema !== targetPortObj.schema) {
      throw new OperatingBundleValidationError(
        'PORT_COMPATIBILITY_MISMATCH',
        `${path}.edges.${edge.id}`,
        `Edge "${edge.id}" connects output port "${edge.sourcePort}" (schema "${sourcePortObj.schema}") to incompatible input port "${edge.targetPort}" (schema "${targetPortObj.schema}").`
      );
    }
  }
  const inputs = parsePorts(row.inputs, `${path}.inputs`);
  const outputs = parsePorts(row.outputs, `${path}.outputs`);
  const inputPortsById = new Map(inputs.map((port) => [port.id, port]));
  const outputPortsById = new Map(outputs.map((port) => [port.id, port]));
  const boundaryBindings = parseBoundaryBindings(row.boundaryBindings, `${path}.boundaryBindings`);
  if (boundaryBindings?.inputs) {
    for (const binding of boundaryBindings.inputs) {
      const boundaryPort = inputPortsById.get(binding.portId);
      if (!boundaryPort) {
        throw new OperatingBundleValidationError(
          'INVALID_PORT_BINDING',
          `${path}.boundaryBindings.inputs`,
          `Unknown boundary input port "${binding.portId}".`
        );
      }
      const targetNode = nodeMap.get(binding.targetNodeId);
      const innerPort = (targetNode?.inputs ?? []).find((port) => port.id === binding.targetPortId);
      if (!targetNode || !innerPort) {
        throw new OperatingBundleValidationError(
          'INVALID_PORT_BINDING',
          `${path}.boundaryBindings.inputs`,
          `Unknown inner target "${binding.targetNodeId}.${binding.targetPortId}".`
        );
      }
      if (boundaryPort.schema !== innerPort.schema) {
        throw new OperatingBundleValidationError(
          'PORT_COMPATIBILITY_MISMATCH',
          `${path}.boundaryBindings.inputs`,
          `Boundary input port "${binding.portId}" schema "${boundaryPort.schema}" does not match inner port "${binding.targetNodeId}.${binding.targetPortId}" schema "${innerPort.schema}".`
        );
      }
    }
  }
  if (boundaryBindings?.outputs) {
    for (const binding of boundaryBindings.outputs) {
      const boundaryPort = outputPortsById.get(binding.portId);
      if (!boundaryPort) {
        throw new OperatingBundleValidationError(
          'INVALID_PORT_BINDING',
          `${path}.boundaryBindings.outputs`,
          `Unknown boundary output port "${binding.portId}".`
        );
      }
      const sourceNode = nodeMap.get(binding.sourceNodeId);
      const innerPort = (sourceNode?.outputs ?? []).find((port) => port.id === binding.sourcePortId);
      if (!sourceNode || !innerPort) {
        throw new OperatingBundleValidationError(
          'INVALID_PORT_BINDING',
          `${path}.boundaryBindings.outputs`,
          `Unknown inner source "${binding.sourceNodeId}.${binding.sourcePortId}".`
        );
      }
      if (boundaryPort.schema !== innerPort.schema) {
        throw new OperatingBundleValidationError(
          'PORT_COMPATIBILITY_MISMATCH',
          `${path}.boundaryBindings.outputs`,
          `Boundary output port "${binding.portId}" schema "${boundaryPort.schema}" does not match inner port "${binding.sourceNodeId}.${binding.sourcePortId}" schema "${innerPort.schema}".`
        );
      }
    }
  }

  const graph: OperatingBundleGraphSpec = {
    id: asNonEmptyString(row.id, `${path}.id`),
    title: asNonEmptyString(row.title, `${path}.title`),
    rootNodeIds,
    nodes,
    edges
  };
  if (row.summary !== undefined) graph.summary = asString(row.summary, `${path}.summary`);
  if (inputs.length > 0) graph.inputs = inputs;
  if (outputs.length > 0) graph.outputs = outputs;
  if (row.policyGate !== undefined) graph.policyGate = parsePolicyGate(row.policyGate, `${path}.policyGate`);
  if (boundaryBindings) graph.boundaryBindings = boundaryBindings;
  return graph;
}

function parseProvenance(value: unknown, path: string): OperatingBundleProvenance {
  if (value === undefined) {
    return { kind: 'declared', verification: 'unverified' };
  }
  const row = asClosedObject(
    value,
    path,
    ['kind', 'verification', 'sourceLabel', 'author', 'createdAt'],
    ['kind', 'verification']
  );
  if (row.kind !== 'declared') {
    throw new OperatingBundleValidationError(
      'SPOOFED_PROVENANCE',
      `${path}.kind`,
      `Authored bundles must use provenance.kind="declared"; received "${String(row.kind)}".`
    );
  }
  if (row.verification !== 'unverified') {
    throw new OperatingBundleValidationError(
      'SPOOFED_VERIFICATION',
      `${path}.verification`,
      `Authored bundles must use provenance.verification="unverified"; received "${String(row.verification)}".`
    );
  }
  const provenance: OperatingBundleProvenance = {
    kind: 'declared',
    verification: 'unverified'
  };
  if (row.sourceLabel !== undefined) provenance.sourceLabel = asNonEmptyString(row.sourceLabel, `${path}.sourceLabel`);
  if (row.author !== undefined) provenance.author = asNonEmptyString(row.author, `${path}.author`);
  if (row.createdAt !== undefined) provenance.createdAt = asNonEmptyString(row.createdAt, `${path}.createdAt`);
  return provenance;
}

function parseWorkflowEntry(value: unknown, key: string, path: string): OperatingBundleWorkflowEntry {
  const row = asClosedObject(value, path, ['id', 'definition', 'cases', 'portBindings'], ['id', 'definition']);
  const id = asNonEmptyString(row.id, `${path}.id`);
  if (id !== key) {
    throw new OperatingBundleValidationError('INVALID_VALUE', `${path}.id`, `Workflow id "${id}" must match map key "${key}".`);
  }
  if (row.definition === null || typeof row.definition !== 'object' || Array.isArray(row.definition)) {
    throw new OperatingBundleValidationError('INVALID_VALUE', `${path}.definition`, 'Workflow definition must be an object.');
  }
  const definition = row.definition as Record<string, unknown>;
  if (row.cases !== undefined && (row.cases === null || typeof row.cases !== 'object' || Array.isArray(row.cases))) {
    throw new OperatingBundleValidationError('INVALID_VALUE', `${path}.cases`, 'Workflow cases must be an object.');
  }
  const entry: OperatingBundleWorkflowEntry = { id, definition };
  if (row.cases !== undefined) entry.cases = row.cases as Record<string, unknown>;

  if (row.portBindings !== undefined) {
    const bindings = asClosedObject(row.portBindings, `${path}.portBindings`, ['inputs', 'outputs'], []);
    const objectsAndEvents = new Set<string>();
    for (const collectionKey of ['objects', 'events'] as const) {
      const items = definition[collectionKey];
      if (Array.isArray(items)) {
        for (const item of items) {
          if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
            objectsAndEvents.add((item as { id: string }).id);
          }
        }
      }
    }
    const actionsById = new Map<string, Record<string, unknown>>();
    if (Array.isArray(definition.actions)) {
      for (const action of definition.actions) {
        if (action && typeof action === 'object' && typeof (action as { id?: unknown }).id === 'string') {
          actionsById.set((action as { id: string }).id, action as Record<string, unknown>);
        }
      }
    }
    const parsedBindings: NonNullable<OperatingBundleWorkflowEntry['portBindings']> = {};
    if (bindings.inputs !== undefined) {
      if (!Array.isArray(bindings.inputs)) {
        throw new OperatingBundleValidationError('INVALID_VALUE', `${path}.portBindings.inputs`, 'Expected array.');
      }
      parsedBindings.inputs = bindings.inputs.map((item, index) => {
        const b = asClosedObject(
          item,
          `${path}.portBindings.inputs[${index}]`,
          ['portId', 'objectOrEventId', 'evidenceKey'],
          ['portId', 'objectOrEventId']
        );
        const portId = asNonEmptyString(b.portId, `${path}.portBindings.inputs[${index}].portId`);
        const objectOrEventId = asNonEmptyString(b.objectOrEventId, `${path}.portBindings.inputs[${index}].objectOrEventId`);
        if (!objectsAndEvents.has(objectOrEventId)) {
          throw new OperatingBundleValidationError(
            'INVALID_PORT_BINDING',
            `${path}.portBindings.inputs[${index}].objectOrEventId`,
            `Workflow "${id}" has no object or event "${objectOrEventId}".`
          );
        }
        const result: OperatingBundleWorkflowPortInputBinding = { portId, objectOrEventId };
        if (b.evidenceKey !== undefined) {
          result.evidenceKey = asNonEmptyString(b.evidenceKey, `${path}.portBindings.inputs[${index}].evidenceKey`);
        }
        return result;
      });
    }
    if (bindings.outputs !== undefined) {
      if (!Array.isArray(bindings.outputs)) {
        throw new OperatingBundleValidationError('INVALID_VALUE', `${path}.portBindings.outputs`, 'Expected array.');
      }
      parsedBindings.outputs = bindings.outputs.map((item, index) => {
        const b = asClosedObject(
          item,
          `${path}.portBindings.outputs[${index}]`,
          ['portId', 'actionId', 'receiptField'],
          ['portId', 'actionId']
        );
        const portId = asNonEmptyString(b.portId, `${path}.portBindings.outputs[${index}].portId`);
        const actionId = asNonEmptyString(b.actionId, `${path}.portBindings.outputs[${index}].actionId`);
        const action = actionsById.get(actionId);
        if (!action) {
          throw new OperatingBundleValidationError(
            'INVALID_PORT_BINDING',
            `${path}.portBindings.outputs[${index}].actionId`,
            `Workflow "${id}" has no action "${actionId}".`
          );
        }
        const result: OperatingBundleWorkflowPortOutputBinding = { portId, actionId };
        if (b.receiptField !== undefined) {
          const receiptField = asNonEmptyString(b.receiptField, `${path}.portBindings.outputs[${index}].receiptField`);
          const requiredFields =
            action.receipt && typeof action.receipt === 'object' && Array.isArray((action.receipt as { requiredFields?: unknown }).requiredFields)
              ? ((action.receipt as { requiredFields: unknown[] }).requiredFields as string[])
              : [];
          if (!requiredFields.includes(receiptField)) {
            throw new OperatingBundleValidationError(
              'INVALID_PORT_BINDING',
              `${path}.portBindings.outputs[${index}].receiptField`,
              `Action "${actionId}" does not declare receipt field "${receiptField}".`
            );
          }
          result.receiptField = receiptField;
        }
        return result;
      });
    }
    entry.portBindings = parsedBindings;
  }
  return entry;
}

function parseEvidenceRef(value: unknown, key: string, path: string): OperatingBundleEvidenceRef {
  const row = asClosedObject(value, path, ['id', 'graph', 'evidenceRef'], ['id']);
  const id = asNonEmptyString(row.id, `${path}.id`);
  if (id !== key) {
    throw new OperatingBundleValidationError('INVALID_VALUE', `${path}.id`, `Evidence id "${id}" must match map key "${key}".`);
  }
  const ref: OperatingBundleEvidenceRef = { id };
  if (row.graph !== undefined) {
    if (row.graph === null || typeof row.graph !== 'object' || Array.isArray(row.graph)) {
      throw new OperatingBundleValidationError('INVALID_VALUE', `${path}.graph`, 'Evidence graph must be an object.');
    }
    ref.graph = row.graph as Record<string, unknown>;
  }
  if (row.evidenceRef !== undefined) {
    ref.evidenceRef = asNonEmptyString(row.evidenceRef, `${path}.evidenceRef`);
  }
  return ref;
}

function assertAcyclicSubgraphs(
  root: OperatingBundleGraphSpec,
  subgraphs: Record<string, OperatingBundleGraphSpec>
): void {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (graphKey: string, graph: OperatingBundleGraphSpec, stack: string[]) => {
    if (visiting.has(graphKey)) {
      throw new OperatingBundleValidationError(
        'SUBGRAPH_CYCLE',
        `$.subgraphs.${graphKey}`,
        `Cyclic subgraph reference: ${[...stack, graphKey].join(' -> ')}.`
      );
    }
    if (visited.has(graphKey)) return;
    visiting.add(graphKey);
    for (const node of graph.nodes) {
      if (node.subgraphRef) {
        const target = subgraphs[node.subgraphRef];
        if (target) visit(node.subgraphRef, target, [...stack, graphKey]);
      }
    }
    visiting.delete(graphKey);
    visited.add(graphKey);
  };
  visit('__root__', root, []);
  for (const [key, subgraph] of Object.entries(subgraphs)) {
    visit(key, subgraph, []);
  }
}

export function parseOperatingBundle(input: unknown): OperatingBundleV1 {
  assertPlainJson(input, '$');
  const detached = JSON.parse(JSON.stringify(input)) as unknown;
  const row = asClosedObject(
    detached,
    '$',
    [
      'schemaVersion',
      'id',
      'title',
      'client',
      'owner',
      'summary',
      'provenance',
      'protectedNodeIds',
      'root',
      'subgraphs',
      'workflows',
      'evidenceGraphs'
    ],
    ['schemaVersion', 'id', 'title', 'client', 'owner', 'root']
  );
  if (row.schemaVersion !== OPERATING_BUNDLE_SCHEMA) {
    throw new OperatingBundleValidationError(
      'INVALID_SCHEMA_VERSION',
      '$.schemaVersion',
      `Expected "${OPERATING_BUNDLE_SCHEMA}"; received "${String(row.schemaVersion)}".`
    );
  }
  const provenance = parseProvenance(row.provenance, '$.provenance');
  const root = parseGraphSpec(row.root, '$.root');

  const subgraphs: Record<string, OperatingBundleGraphSpec> = {};
  if (row.subgraphs !== undefined) {
    if (row.subgraphs === null || typeof row.subgraphs !== 'object' || Array.isArray(row.subgraphs)) {
      throw new OperatingBundleValidationError('INVALID_VALUE', '$.subgraphs', 'Expected object map.');
    }
    for (const [key, value] of Object.entries(row.subgraphs as Record<string, unknown>)) {
      subgraphs[key] = parseGraphSpec(value, `$.subgraphs.${key}`);
    }
  }

  const workflows: Record<string, OperatingBundleWorkflowEntry> = {};
  if (row.workflows !== undefined) {
    if (row.workflows === null || typeof row.workflows !== 'object' || Array.isArray(row.workflows)) {
      throw new OperatingBundleValidationError('INVALID_VALUE', '$.workflows', 'Expected object map.');
    }
    for (const [key, value] of Object.entries(row.workflows as Record<string, unknown>)) {
      workflows[key] = parseWorkflowEntry(value, key, `$.workflows.${key}`);
    }
  }

  const evidenceGraphs: Record<string, OperatingBundleEvidenceRef> = {};
  if (row.evidenceGraphs !== undefined) {
    if (row.evidenceGraphs === null || typeof row.evidenceGraphs !== 'object' || Array.isArray(row.evidenceGraphs)) {
      throw new OperatingBundleValidationError('INVALID_VALUE', '$.evidenceGraphs', 'Expected object map.');
    }
    for (const [key, value] of Object.entries(row.evidenceGraphs as Record<string, unknown>)) {
      evidenceGraphs[key] = parseEvidenceRef(value, key, `$.evidenceGraphs.${key}`);
    }
  }

  const allGraphs: Array<{ label: string; graph: OperatingBundleGraphSpec }> = [
    { label: '$.root', graph: root },
    ...Object.entries(subgraphs).map(([key, graph]) => ({ label: `$.subgraphs.${key}`, graph }))
  ];

  // Validate node cross-references and parent/subgraph boundary port compatibility.
  const allNodeIds = new Set<string>();
  for (const { label, graph } of allGraphs) {
    for (const node of graph.nodes) {
      allNodeIds.add(node.id);
      if (node.subgraphRef !== undefined) {
        const target = subgraphs[node.subgraphRef];
        if (!target) {
          throw new OperatingBundleValidationError(
            'UNKNOWN_REF',
            `${label}.nodes.${node.id}.subgraphRef`,
            `Unknown subgraph "${node.subgraphRef}".`
          );
        }
        const subInputsById = new Map((target.inputs ?? []).map((port) => [port.id, port]));
        const subOutputsById = new Map((target.outputs ?? []).map((port) => [port.id, port]));
        for (const port of node.inputs ?? []) {
          const subPort = subInputsById.get(port.id);
          if (!subPort) {
            if (port.required !== false) {
              throw new OperatingBundleValidationError(
                'PORT_COMPATIBILITY_MISMATCH',
                `${label}.nodes.${node.id}.inputs.${port.id}`,
                `Required input port "${port.id}" is missing from subgraph "${node.subgraphRef}" boundary inputs.`
              );
            }
          } else if (subPort.schema !== port.schema) {
            throw new OperatingBundleValidationError(
              'PORT_COMPATIBILITY_MISMATCH',
              `${label}.nodes.${node.id}.inputs.${port.id}`,
              `Input port "${port.id}" schema "${port.schema}" does not match subgraph "${node.subgraphRef}" boundary input schema "${subPort.schema}".`
            );
          }
        }
        for (const port of node.outputs ?? []) {
          const subPort = subOutputsById.get(port.id);
          if (!subPort) {
            if (port.required !== false) {
              throw new OperatingBundleValidationError(
                'PORT_COMPATIBILITY_MISMATCH',
                `${label}.nodes.${node.id}.outputs.${port.id}`,
                `Required output port "${port.id}" is missing from subgraph "${node.subgraphRef}" boundary outputs.`
              );
            }
          } else if (subPort.schema !== port.schema) {
            throw new OperatingBundleValidationError(
              'PORT_COMPATIBILITY_MISMATCH',
              `${label}.nodes.${node.id}.outputs.${port.id}`,
              `Output port "${port.id}" schema "${port.schema}" does not match subgraph "${node.subgraphRef}" boundary output schema "${subPort.schema}".`
            );
          }
        }
      }
      if (node.workflowRef !== undefined && !own(workflows, node.workflowRef)) {
        throw new OperatingBundleValidationError(
          'UNKNOWN_REF',
          `${label}.nodes.${node.id}.workflowRef`,
          `Unknown workflow "${node.workflowRef}".`
        );
      }
      if (node.evidenceGraphRef !== undefined && !own(evidenceGraphs, node.evidenceGraphRef)) {
        throw new OperatingBundleValidationError(
          'UNKNOWN_REF',
          `${label}.nodes.${node.id}.evidenceGraphRef`,
          `Unknown evidence graph "${node.evidenceGraphRef}".`
        );
      }
    }
  }

  assertAcyclicSubgraphs(root, subgraphs);

  let protectedNodeIds: string[] | undefined;
  if (row.protectedNodeIds !== undefined) {
    protectedNodeIds = asStringArray(row.protectedNodeIds, '$.protectedNodeIds', { unique: true });
    for (const id of protectedNodeIds) {
      if (!allNodeIds.has(id)) {
        throw new OperatingBundleValidationError(
          'UNKNOWN_REF',
          '$.protectedNodeIds',
          `Protected node "${id}" does not exist in bundle.`
        );
      }
    }
  }

  const bundle: OperatingBundleV1 = {
    schemaVersion: OPERATING_BUNDLE_SCHEMA,
    id: asNonEmptyString(row.id, '$.id'),
    title: asNonEmptyString(row.title, '$.title'),
    client: asNonEmptyString(row.client, '$.client'),
    owner: asNonEmptyString(row.owner, '$.owner'),
    provenance,
    root
  };
  if (row.summary !== undefined) bundle.summary = asString(row.summary, '$.summary');
  if (protectedNodeIds) bundle.protectedNodeIds = protectedNodeIds;
  if (Object.keys(subgraphs).length > 0) bundle.subgraphs = subgraphs;
  if (Object.keys(workflows).length > 0) bundle.workflows = workflows;
  if (Object.keys(evidenceGraphs).length > 0) bundle.evidenceGraphs = evidenceGraphs;
  return bundle;
}

export function collectBundleProtectedNodeIds(bundle: OperatingBundleV1): string[] {
  const ids = new Set<string>(bundle.protectedNodeIds ?? []);
  const graphs = [bundle.root, ...Object.values(bundle.subgraphs ?? {})];
  for (const graph of graphs) {
    for (const node of graph.nodes) {
      if (node.protected) ids.add(node.id);
    }
  }
  return [...ids].sort();
}

export function operatingBundleToOntologyModules(bundle: OperatingBundleV1): OntologyModule[] {
  const modules: OntologyModule[] = [];
  const subgraphs = bundle.subgraphs ?? {};

  const toModule = (graph: OperatingBundleGraphSpec): OntologyModule => {
    const edges: OntologyModule['edges'] = graph.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      relation: edge.relation,
      ...(edge.evidence !== undefined ? { evidence: edge.evidence } : {})
    }));
    // Emit explicit cross-boundary containment and output-dependency edges so ontology:plan propagates in both directions across zoom levels.
    for (const node of graph.nodes) {
      if (!node.subgraphRef) continue;
      const targetGraph = subgraphs[node.subgraphRef];
      if (!targetGraph) continue;
      const rootSet = new Set(targetGraph.rootNodeIds);
      for (const subRootId of targetGraph.rootNodeIds) {
        edges.push({
          id: `edge:contains:${JSON.stringify([node.id, subRootId])}`,
          source: node.id,
          target: subRootId,
          relation: 'contains',
          evidence: `subgraphRef:${node.subgraphRef}`
        });
      }
      const boundInTargets = [
        ...new Set(
          (targetGraph.boundaryBindings?.inputs ?? [])
            .map((ib) => ib.targetNodeId)
            .filter((tid) => !rootSet.has(tid))
        )
      ].sort();
      for (const tid of boundInTargets) {
        edges.push({
          id: `edge:boundary-input:${JSON.stringify([node.id, tid])}`,
          source: node.id,
          target: tid,
          relation: 'contains',
          evidence: `boundaryInput:${node.subgraphRef}`
        });
      }
      const boundOutSources = [
        ...new Set((targetGraph.boundaryBindings?.outputs ?? []).map((ob) => ob.sourceNodeId))
      ].sort();
      for (const sid of boundOutSources) {
        edges.push({
          id: `edge:boundary-output:${JSON.stringify([node.id, sid])}`,
          source: node.id,
          target: sid,
          relation: 'depends_on',
          evidence: `boundaryOutput:${node.subgraphRef}`
        });
      }
    }
    return {
      id: graph.id,
      rootNodeIds: [...graph.rootNodeIds].sort(),
      nodes: graph.nodes.map((node) => ({
        id: node.id,
        title: node.title,
        owner: node.owner,
        path: node.path,
        tier: node.tier,
        surface: node.surface,
        status: node.status
      })),
      edges
    };
  };

  modules.push(toModule(bundle.root));
  for (const key of Object.keys(subgraphs).sort()) {
    modules.push(toModule(subgraphs[key]));
  }
  return modules;
}

/** Browser-safe parity mirror of `packages/database-layer/scripts/lib/ontology.mjs#composeTopology`. */
export function composeOperatingBundleTopology(bundle: OperatingBundleV1): OntologyModule {
  const modules = operatingBundleToOntologyModules(bundle);
  const nodes = new Map<string, OntologyModule['nodes'][number]>();
  const edges = new Map<string, OntologyModule['edges'][number]>();
  const roots = new Set<string>();

  for (const mod of modules) {
    const seenNodes = new Set<string>();
    for (const node of mod.nodes) {
      if (seenNodes.has(node.id)) {
        throw new OperatingBundleValidationError('DUPLICATE_ID', mod.id, `duplicate node ${node.id} in ${mod.id}`);
      }
      seenNodes.add(node.id);
      if (nodes.has(node.id) && canonicalOperatingBundleJson(nodes.get(node.id)) !== canonicalOperatingBundleJson(node)) {
        throw new OperatingBundleValidationError('DUPLICATE_ID', mod.id, `conflicting node ${node.id}`);
      }
      nodes.set(node.id, canonicalize(node) as OntologyModule['nodes'][number]);
    }
    const seenEdges = new Set<string>();
    for (const edge of mod.edges) {
      if (seenEdges.has(edge.id)) {
        throw new OperatingBundleValidationError('DUPLICATE_ID', mod.id, `duplicate edge ${edge.id} in ${mod.id}`);
      }
      seenEdges.add(edge.id);
      if (edges.has(edge.id) && canonicalOperatingBundleJson(edges.get(edge.id)) !== canonicalOperatingBundleJson(edge)) {
        throw new OperatingBundleValidationError('DUPLICATE_ID', mod.id, `conflicting edge ${edge.id}`);
      }
      edges.set(edge.id, canonicalize(edge) as OntologyModule['edges'][number]);
    }
    for (const root of mod.rootNodeIds) roots.add(root);
  }

  for (const root of roots) {
    if (!nodes.has(root)) {
      throw new OperatingBundleValidationError('UNKNOWN_REF', '$.rootNodeIds', `unknown root ${root}`);
    }
  }
  for (const edge of edges.values()) {
    if (!nodes.has(edge.source) || !nodes.has(edge.target)) {
      throw new OperatingBundleValidationError('UNKNOWN_REF', edge.id, `unknown edge endpoint for ${edge.id}`);
    }
  }

  const sortById = <T extends { id: string }>(items: Iterable<T>): T[] =>
    [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return {
    id: 'substrate:ontology:composed',
    rootNodeIds: [...roots].sort(),
    nodes: sortById(nodes.values()),
    edges: sortById(edges.values())
  };
}

function collectBundleChangeSeeds(
  baseline: OperatingBundleV1,
  proposed: OperatingBundleV1
): { changedNodeIds: string[]; changedEdgeIds: string[] } {
  const baseNodeOccs = new Map<string, { nodeId: string; sig: string }>();
  const nextNodeOccs = new Map<string, { nodeId: string; sig: string }>();
  const baseNodeIds = new Set<string>();
  const nextNodeIds = new Set<string>();
  const baseEdgeOccs = new Map<string, { edgeId: string; sig: string; source: string; target: string }>();
  const nextEdgeOccs = new Map<string, { edgeId: string; sig: string; source: string; target: string }>();
  const baseEdgeIds = new Set<string>();
  const nextEdgeIds = new Set<string>();
  const recordGraph = (
    graph: OperatingBundleGraphSpec,
    nodeOut: Map<string, { nodeId: string; sig: string }>,
    nodeIds: Set<string>,
    edgeOut: Map<string, { edgeId: string; sig: string; source: string; target: string }>,
    edgeIds: Set<string>
  ) => {
    for (const node of graph.nodes) {
      nodeIds.add(node.id);
      nodeOut.set(JSON.stringify([graph.id, node.id]), {
        nodeId: node.id,
        sig: canonicalOperatingBundleJson({
          gate: node.gate,
          protected: Boolean(node.protected),
          workflowRef: node.workflowRef ?? null,
          subgraphRef: node.subgraphRef ?? null,
          evidenceGraphRef: node.evidenceGraphRef ?? null,
          inputs: node.inputs ?? [],
          outputs: node.outputs ?? []
        })
      });
    }
    for (const edge of graph.edges) {
      edgeIds.add(edge.id);
      edgeOut.set(JSON.stringify([graph.id, edge.id]), {
        edgeId: edge.id,
        sig: canonicalOperatingBundleJson([edge.sourcePort ?? null, edge.targetPort ?? null]),
        source: edge.source,
        target: edge.target
      });
    }
  };
  const baseGraphs = [baseline.root, ...Object.values(baseline.subgraphs ?? {})];
  const nextGraphs = [proposed.root, ...Object.values(proposed.subgraphs ?? {})];
  for (const g of baseGraphs) recordGraph(g, baseNodeOccs, baseNodeIds, baseEdgeOccs, baseEdgeIds);
  for (const g of nextGraphs) recordGraph(g, nextNodeOccs, nextNodeIds, nextEdgeOccs, nextEdgeIds);

  const changedNodes = new Set<string>();
  const changedEdges = new Set<string>();
  for (const [occKey, left] of baseNodeOccs.entries()) {
    if (!nextNodeIds.has(left.nodeId)) continue;
    const right = nextNodeOccs.get(occKey);
    if (!right || left.sig !== right.sig) {
      changedNodes.add(left.nodeId);
    }
  }
  for (const [occKey, right] of nextNodeOccs.entries()) {
    if (baseNodeIds.has(right.nodeId) && !baseNodeOccs.has(occKey)) {
      changedNodes.add(right.nodeId);
    }
  }
  for (const [occKey, left] of baseEdgeOccs.entries()) {
    if (!nextEdgeIds.has(left.edgeId)) continue;
    const right = nextEdgeOccs.get(occKey);
    if (!right || left.sig !== right.sig) {
      changedEdges.add(left.edgeId);
      changedNodes.add(left.source);
      changedNodes.add(left.target);
      if (right) {
        changedNodes.add(right.source);
        changedNodes.add(right.target);
      }
    }
  }
  for (const [occKey, right] of nextEdgeOccs.entries()) {
    if (baseEdgeIds.has(right.edgeId) && !baseEdgeOccs.has(occKey)) {
      changedEdges.add(right.edgeId);
      changedNodes.add(right.source);
      changedNodes.add(right.target);
    }
  }

  const allWorkflowKeys = new Set<string>([
    ...Object.keys(baseline.workflows ?? {}),
    ...Object.keys(proposed.workflows ?? {})
  ]);
  for (const wfKey of allWorkflowKeys) {
    const leftWf = baseline.workflows?.[wfKey] ?? null;
    const rightWf = proposed.workflows?.[wfKey] ?? null;
    if (canonicalOperatingBundleJson(leftWf) !== canonicalOperatingBundleJson(rightWf)) {
      for (const g of [...baseGraphs, ...nextGraphs]) {
        for (const n of g.nodes) {
          if (n.workflowRef === wfKey) changedNodes.add(n.id);
        }
      }
    }
  }

  const allEvidenceKeys = new Set<string>([
    ...Object.keys(baseline.evidenceGraphs ?? {}),
    ...Object.keys(proposed.evidenceGraphs ?? {})
  ]);
  for (const evKey of allEvidenceKeys) {
    const leftEv = baseline.evidenceGraphs?.[evKey] ?? null;
    const rightEv = proposed.evidenceGraphs?.[evKey] ?? null;
    if (canonicalOperatingBundleJson(leftEv) !== canonicalOperatingBundleJson(rightEv)) {
      for (const g of [...baseGraphs, ...nextGraphs]) {
        for (const n of g.nodes) {
          if (n.evidenceGraphRef === evKey) changedNodes.add(n.id);
        }
      }
    }
  }

  const graphBoundarySig = (graph: OperatingBundleGraphSpec) =>
    canonicalOperatingBundleJson({
      inputs: graph.inputs ?? [],
      outputs: graph.outputs ?? [],
      boundaryBindings: graph.boundaryBindings ?? null,
      policyGate: graph.policyGate ?? null
    });
  const seedBoundary = (graph: OperatingBundleGraphSpec) => {
    for (const rid of graph.rootNodeIds) changedNodes.add(rid);
    for (const ib of graph.boundaryBindings?.inputs ?? []) changedNodes.add(ib.targetNodeId);
    for (const ob of graph.boundaryBindings?.outputs ?? []) changedNodes.add(ob.sourceNodeId);
  };
  if (graphBoundarySig(baseline.root) !== graphBoundarySig(proposed.root)) {
    seedBoundary(baseline.root);
    seedBoundary(proposed.root);
  }
  for (const [key, bsg] of Object.entries(baseline.subgraphs ?? {})) {
    const nsg = proposed.subgraphs?.[key];
    if (!nsg) continue;
    if (graphBoundarySig(bsg) !== graphBoundarySig(nsg)) {
      seedBoundary(bsg);
      seedBoundary(nsg);
      for (const g of [...baseGraphs, ...nextGraphs]) {
        for (const n of g.nodes) {
          if (n.subgraphRef === key) changedNodes.add(n.id);
        }
      }
    }
  }
  const baseTopProtected = new Set(baseline.protectedNodeIds ?? []);
  const nextTopProtected = new Set(proposed.protectedNodeIds ?? []);
  for (const id of baseTopProtected) {
    if (!nextTopProtected.has(id)) changedNodes.add(id);
  }
  for (const id of nextTopProtected) {
    if (!baseTopProtected.has(id)) changedNodes.add(id);
  }

  return {
    changedNodeIds: [...changedNodes].sort(),
    changedEdgeIds: [...changedEdges].sort()
  };
}

/**
 * Browser-safe parity mirror of `packages/database-layer/scripts/lib/ontology.mjs#planTopologyChange`.
 * Uses FNV-1a when synchronous digests are needed; Node runtime supplies SHA-256 digests.
 */
export function planOperatingBundleChangeBrowser(
  baselineInput: OperatingBundleV1 | unknown,
  proposedInput: OperatingBundleV1 | unknown,
  options: { protectedNodeIds?: string[]; includeDeclaredProtected?: boolean } = {}
): OperatingBundlePlanResult {
  const baseline = parseOperatingBundle(baselineInput);
  const proposed = parseOperatingBundle(proposedInput);
  const base = composeOperatingBundleTopology(baseline);
  const next = composeOperatingBundleTopology(proposed);

  const changedRootNodeIds = [...new Set([...base.rootNodeIds, ...next.rootNodeIds])]
    .filter((id) => base.rootNodeIds.includes(id) !== next.rootNodeIds.includes(id))
    .sort();
  const bundleSeeds = collectBundleChangeSeeds(baseline, proposed);
  const changedNodes = new Set<string>([
    ...changedRootNodeIds,
    ...bundleSeeds.changedNodeIds
  ]);
  const changedEdges = new Set<string>(bundleSeeds.changedEdgeIds);

  const diffRecords = <T extends { id: string }>(
    leftItems: T[],
    rightItems: T[],
    kind: 'nodes' | 'edges'
  ) => {
    const left = new Map(leftItems.map((record) => [record.id, record]));
    const right = new Map(rightItems.map((record) => [record.id, record]));
    for (const id of new Set([...left.keys(), ...right.keys()])) {
      if (canonicalOperatingBundleJson(left.get(id)) !== canonicalOperatingBundleJson(right.get(id))) {
        if (kind === 'nodes') {
          changedNodes.add(id);
        } else {
          changedEdges.add(id);
          for (const item of [left.get(id), right.get(id)]) {
            if (!item) continue;
            const edge = item as unknown as OntologyModule['edges'][number];
            changedNodes.add(edge.source);
            changedNodes.add(edge.target);
          }
        }
      }
    }
  };
  diffRecords(base.nodes, next.nodes, 'nodes');
  diffRecords(base.edges, next.edges, 'edges');

  const adjacency = new Map<string, Set<string>>();
  const link = (from: string, to: string) => {
    let targets = adjacency.get(from);
    if (!targets) {
      targets = new Set();
      adjacency.set(from, targets);
    }
    targets.add(to);
  };
  for (const edge of [...base.edges, ...next.edges]) {
    const direction = ONTOLOGY_V1_CONTRACT.relations[edge.relation];
    if (direction === 'source' || direction === 'both') link(edge.target, edge.source);
    if (direction === 'target' || direction === 'both') link(edge.source, edge.target);
  }

  const affected = new Set<string>(changedNodes);
  const queue = [...affected];
  for (let i = 0; i < queue.length; i += 1) {
    for (const target of adjacency.get(queue[i]) ?? []) {
      if (!affected.has(target)) {
        affected.add(target);
        queue.push(target);
      }
    }
  }

  const protectedIds = [
    ...(options.includeDeclaredProtected === false ? [] : collectBundleProtectedNodeIds(baseline)),
    ...(options.protectedNodeIds ?? [])
  ];
  const uniqueProtected = [...new Set(protectedIds)].sort();
  const violations: Array<{ id: string; reason: string }> = [];
  for (const id of uniqueProtected) {
    if (!base.nodes.some((node) => node.id === id)) {
      throw new OperatingBundleValidationError('UNKNOWN_REF', '$.protectedNodeIds', `protected node not in baseline: ${id}`);
    }
    if (affected.has(id)) {
      violations.push({ id, reason: 'protected node changed or affected' });
    }
  }

  return {
    schema: 'substrate-ontology-plan/v1',
    verification: 'local_structural_and_modeled_impact',
    authority: 'review_only',
    baselineDigest: fnv1aDigest(canonicalOperatingBundleJson(base)),
    proposedDigest: fnv1aDigest(canonicalOperatingBundleJson(next)),
    changedRootNodeIds,
    changedNodeIds: [...changedNodes].sort(),
    changedEdgeIds: [...changedEdges].sort(),
    affectedNodeIds: [...affected].sort(),
    protectedViolations: violations,
    requiresReview: affected.size > 0,
    protectedContractsSatisfied: violations.length === 0,
    limits: [
      'Impact follows declared relation directions only.',
      'Browser preview uses FNV-1a digest; Node runtime uses canonical SHA-256.',
      'No OWL entailment, SHACL engine, proof checker, live state or execution authorization verified.'
    ]
  };
}

function hasEvidenceValue(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false;
  return !Array.isArray(value) || value.length > 0;
}

function autonomyToGate(autonomy: string): OperatingBundleGateState {
  if (autonomy === 'auto_allow') return 'run';
  if (autonomy === 'approval_required' || autonomy === 'manual_only') return 'wait';
  if (autonomy === 'blocked') return 'stop';
  return 'unknown';
}

function matchesEvidenceMatcher(
  actual: unknown,
  matcher: { kind?: string; values?: unknown[] }
): boolean {
  if (typeof actual !== 'string' || !Array.isArray(matcher.values)) return false;
  const values = matcher.values.filter((v): v is string => typeof v === 'string');
  if (matcher.kind === 'contains_case_insensitive') {
    const normalized = actual.toLowerCase();
    return values.some((candidate) => normalized.includes(candidate.toLowerCase()));
  }
  return values.includes(actual);
}

const WORKFLOW_SCHEMA_VERSIONS = new Set([
  'workflow_definition.v0.1',
  'workflow_definition.v0.2',
  'workflow_definition.v0.3'
]);
const WORKFLOW_AUTONOMY_VALUES = new Set([
  'auto_allow',
  'approval_required',
  'manual_only',
  'blocked'
]);

function nonEmptyStr(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function collectWorkflowIds(
  def: Record<string, unknown>,
  key: string,
  options: { requireNonEmpty?: boolean; requirePresent?: boolean } = {}
): { ids: Set<string>; error: string | null } {
  const ids = new Set<string>();
  const raw = def[key];
  if (raw === undefined) {
    return {
      ids,
      error: options.requirePresent ? `Workflow definition is missing "${key}" array.` : null
    };
  }
  if (!Array.isArray(raw)) {
    return { ids, error: `Workflow definition "${key}" must be an array.` };
  }
  if (options.requireNonEmpty && raw.length === 0) {
    return { ids, error: `Workflow definition "${key}" must contain at least one entry.` };
  }
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') {
      return { ids, error: `Workflow definition "${key}[${i}]" must be an object.` };
    }
    const id = (item as Record<string, unknown>).id;
    if (!nonEmptyStr(id)) {
      return { ids, error: `Workflow definition "${key}[${i}].id" must be a non-empty string.` };
    }
    if (ids.has(id)) {
      return { ids, error: `Duplicate id "${id}" in workflow definition "${key}".` };
    }
    ids.add(id);
  }
  return { ids, error: null };
}

function validateWorkflowDefinitionBrowser(def: Record<string, unknown>): string | null {
  if (!nonEmptyStr(def.schemaVersion)) return 'Workflow definition is missing schemaVersion.';
  if (!WORKFLOW_SCHEMA_VERSIONS.has(def.schemaVersion)) {
    return `Unsupported workflow schemaVersion "${def.schemaVersion}".`;
  }
  if (!nonEmptyStr(def.workflowId)) return 'Workflow definition is missing workflowId.';
  if (!nonEmptyStr(def.version)) return 'Workflow definition is missing version.';
  if (!nonEmptyStr(def.title)) return 'Workflow definition is missing title.';
  if (!def.owners || typeof def.owners !== 'object') {
    return 'Workflow definition owners must be an object.';
  }
  const owners = def.owners as Record<string, unknown>;
  if (!nonEmptyStr(owners.workflow) || !nonEmptyStr(owners.policy) || !nonEmptyStr(owners.technical)) {
    return 'Workflow definition owners must include non-empty workflow, policy, and technical strings.';
  }

  const actors = collectWorkflowIds(def, 'actors', { requireNonEmpty: true, requirePresent: true });
  if (actors.error) return actors.error;
  const states = collectWorkflowIds(def, 'states', { requireNonEmpty: true, requirePresent: true });
  if (states.error) return states.error;
  const actions = collectWorkflowIds(def, 'actions', { requireNonEmpty: true, requirePresent: true });
  if (actions.error) return actions.error;
  const transitions = collectWorkflowIds(def, 'transitions', { requirePresent: true });
  if (transitions.error) return transitions.error;
  const systems = collectWorkflowIds(def, 'systems');
  if (systems.error) return systems.error;
  const objects = collectWorkflowIds(def, 'objects');
  if (objects.error) return objects.error;
  const agents = collectWorkflowIds(def, 'agents');
  if (agents.error) return agents.error;

  const agentAllowedById = new Map<string, Set<string>>();
  if (Array.isArray(def.agents)) {
    for (let i = 0; i < def.agents.length; i += 1) {
      const ag = def.agents[i] as Record<string, unknown>;
      const agId = String(ag.id);
      const allowed = new Set<string>();
      if (ag.allowedActionIds !== undefined) {
        if (!Array.isArray(ag.allowedActionIds)) {
          return `Agent "${agId}" allowedActionIds must be an array.`;
        }
        for (let j = 0; j < ag.allowedActionIds.length; j += 1) {
          const aid = ag.allowedActionIds[j];
          if (typeof aid !== 'string' || !actions.ids.has(aid)) {
            return `Agent "${agId}" references unknown action "${String(aid)}".`;
          }
          allowed.add(aid);
        }
      }
      agentAllowedById.set(agId, allowed);
    }
  }

  if (Array.isArray(def.objects)) {
    for (let i = 0; i < def.objects.length; i += 1) {
      const obj = def.objects[i] as Record<string, unknown>;
      if (!nonEmptyStr(obj?.sourceSystemId) || !systems.ids.has(obj.sourceSystemId)) {
        return `Workflow object[${i}] references unknown system "${String(obj?.sourceSystemId ?? '')}".`;
      }
    }
  }
  if (def.events !== undefined) {
    if (!Array.isArray(def.events)) return 'Workflow definition "events" must be an array.';
    for (let i = 0; i < def.events.length; i += 1) {
      const ev = def.events[i] as Record<string, unknown>;
      if (!nonEmptyStr(ev?.objectId) || !objects.ids.has(ev.objectId)) {
        return `Workflow event[${i}] references unknown object "${String(ev?.objectId ?? '')}".`;
      }
    }
  }
  const ACTION_KINDS = new Set(['read', 'write', 'decision', 'publish']);
  const BASE_RECEIPT_FIELDS = ['workflow_id', 'action_id', 'correlation_id', 'outcome'];
  const actionAgentById = new Map<string, string>();
  for (const rawAction of def.actions as Record<string, unknown>[]) {
    const aid = String(rawAction.id);
    if (!nonEmptyStr(rawAction.kind) || !ACTION_KINDS.has(rawAction.kind)) {
      return `Action "${aid}" has invalid kind "${String(rawAction.kind ?? '')}".`;
    }
    if (!nonEmptyStr(rawAction.authority) || !actors.ids.has(rawAction.authority)) {
      return `Action "${aid}" references unknown authority "${String(rawAction.authority ?? '')}".`;
    }
    if (!nonEmptyStr(rawAction.autonomy) || !WORKFLOW_AUTONOMY_VALUES.has(rawAction.autonomy)) {
      return `Action "${aid}" has invalid autonomy "${String(rawAction.autonomy ?? '')}".`;
    }
    if (rawAction.autonomy === 'approval_required') {
      const ap = rawAction.approval as Record<string, unknown> | undefined;
      if (!ap || ap.required !== true || !nonEmptyStr(ap.owner)) {
        return `Approval-required action "${aid}" must require approval and name an approval owner.`;
      }
    }
    const systemsTouchedSet = new Set<string>();
    if (rawAction.systemsTouched !== undefined) {
      if (!Array.isArray(rawAction.systemsTouched)) {
        return `Action "${aid}" systemsTouched must be an array.`;
      }
      for (const sid of rawAction.systemsTouched) {
        if (typeof sid !== 'string' || !systems.ids.has(sid)) {
          return `Action "${aid}" references unknown system "${String(sid)}".`;
        }
        systemsTouchedSet.add(sid);
      }
    }
    const reqEvidence: string[] = [];
    if (rawAction.requiredEvidence !== undefined) {
      if (!Array.isArray(rawAction.requiredEvidence)) {
        return `Action "${aid}" requiredEvidence must be an array.`;
      }
      for (const field of rawAction.requiredEvidence) {
        if (!nonEmptyStr(field)) {
          return `Action "${aid}" requiredEvidence entries must be non-empty strings.`;
        }
        reqEvidence.push(field);
      }
    }
    const supportsEvidenceConstraints =
      def.schemaVersion === 'workflow_definition.v0.2' ||
      def.schemaVersion === 'workflow_definition.v0.3';
    const supportsExactEvidenceMatchers = def.schemaVersion === 'workflow_definition.v0.3';
    const reqEvidenceSet = new Set(reqEvidence);
    const reqValues =
      rawAction.requiredEvidenceValues &&
      typeof rawAction.requiredEvidenceValues === 'object' &&
      !Array.isArray(rawAction.requiredEvidenceValues)
        ? (rawAction.requiredEvidenceValues as Record<string, unknown>)
        : undefined;
    const reqMatchers =
      rawAction.requiredEvidenceMatchers &&
      typeof rawAction.requiredEvidenceMatchers === 'object' &&
      !Array.isArray(rawAction.requiredEvidenceMatchers)
        ? (rawAction.requiredEvidenceMatchers as Record<string, { kind?: string; values?: unknown[] }>)
        : undefined;
    if (rawAction.requiredEvidenceValues !== undefined) {
      if (!supportsEvidenceConstraints) {
        return `Action "${aid}" requiredEvidenceValues requires workflow_definition.v0.2 or workflow_definition.v0.3.`;
      }
      if (!reqValues) {
        return `Action "${aid}" requiredEvidenceValues must be an object.`;
      }
      for (const [field, val] of Object.entries(reqValues)) {
        if (!field.trim()) {
          return `Action "${aid}" requiredEvidenceValues fields must not be empty.`;
        }
        if (!reqEvidenceSet.has(field)) {
          return `Action "${aid}" requiredEvidenceValues.${field} must also be declared in requiredEvidence.`;
        }
        if (reqMatchers?.[field] && !matchesEvidenceMatcher(val, reqMatchers[field])) {
          return `Action "${aid}" requiredEvidenceValues.${field} conflicts with its matcher.`;
        }
      }
    }
    if (rawAction.requiredEvidenceMatchers !== undefined) {
      if (!supportsEvidenceConstraints) {
        return `Action "${aid}" requiredEvidenceMatchers requires workflow_definition.v0.2 or workflow_definition.v0.3.`;
      }
      if (!reqMatchers) {
        return `Action "${aid}" requiredEvidenceMatchers must be an object.`;
      }
      for (const [field, rawMatcher] of Object.entries(reqMatchers)) {
        if (!field.trim()) {
          return `Action "${aid}" requiredEvidenceMatchers fields must not be empty.`;
        }
        if (!reqEvidenceSet.has(field)) {
          return `Action "${aid}" requiredEvidenceMatchers.${field} must also be declared in requiredEvidence.`;
        }
        if (!rawMatcher || typeof rawMatcher !== 'object' || Array.isArray(rawMatcher)) {
          return `Action "${aid}" requiredEvidenceMatchers.${field} must be an object.`;
        }
        const mObj = rawMatcher as Record<string, unknown>;
        for (const mk of Object.keys(mObj)) {
          if (mk !== 'kind' && mk !== 'values') {
            return `Action "${aid}" requiredEvidenceMatchers.${field} has unknown field "${mk}".`;
          }
        }
        const mkind = typeof mObj.kind === 'string' ? mObj.kind : '';
        const validKind =
          mkind === 'contains_case_insensitive' ||
          (supportsExactEvidenceMatchers && mkind === 'equals_one_of');
        if (!validKind) {
          return `Action "${aid}" requiredEvidenceMatchers.${field}.kind "${mkind}" is not supported for ${String(def.schemaVersion)}.`;
        }
        if (!Array.isArray(mObj.values) || mObj.values.length === 0) {
          return `Action "${aid}" requiredEvidenceMatchers.${field}.values must be a non-empty array.`;
        }
        const seenMvals = new Set<string>();
        for (let j = 0; j < mObj.values.length; j += 1) {
          const mv = mObj.values[j];
          if (!nonEmptyStr(mv)) {
            return `Action "${aid}" requiredEvidenceMatchers.${field}.values[${j}] must be a non-empty string.`;
          }
          if (seenMvals.has(mv)) {
            return `Action "${aid}" requiredEvidenceMatchers.${field}.values has duplicate entry "${mv}".`;
          }
          seenMvals.add(mv);
        }
      }
    }
    if (rawAction.tool !== undefined && rawAction.tool !== null) {
      if (typeof rawAction.tool !== 'object' || Array.isArray(rawAction.tool)) {
        return `Action "${aid}" tool must be an object.`;
      }
      const tool = rawAction.tool as Record<string, unknown>;
      if (!nonEmptyStr(tool.targetSystemId) || !systems.ids.has(tool.targetSystemId)) {
        return `Action "${aid}" tool references unknown system "${String(tool.targetSystemId ?? '')}".`;
      }
      if (!systemsTouchedSet.has(tool.targetSystemId)) {
        return `Action "${aid}" tool target "${tool.targetSystemId}" must be declared in systemsTouched.`;
      }
      if (Array.isArray(tool.parameters)) {
        for (const p of tool.parameters as Record<string, unknown>[]) {
          const pname = typeof p?.name === 'string' ? p.name : '';
          const ptype = typeof p?.type === 'string' ? p.type : '';
          if (!reqEvidenceSet.has(pname)) {
            return `Action "${aid}" tool parameter "${pname}" must be backed by requiredEvidence.`;
          }
          if (reqMatchers?.[pname] && ptype !== 'string') {
            return `Action "${aid}" evidence matcher for "${pname}" requires a string tool parameter.`;
          }
          if (reqValues?.[pname] !== undefined && typeof reqValues[pname] !== ptype) {
            return `Action "${aid}" evidence value constraint for "${pname}" does not match tool parameter type "${ptype}".`;
          }
        }
      }
    }
    if (rawAction.agentId !== undefined && rawAction.agentId !== null) {
      if (!nonEmptyStr(rawAction.agentId)) {
        return `Action "${aid}" agentId must be a non-empty string.`;
      }
      if (!agents.ids.has(rawAction.agentId)) {
        return `Action "${aid}" references unknown agent "${rawAction.agentId}".`;
      }
      if (!agentAllowedById.get(rawAction.agentId)?.has(aid)) {
        return `Action "${aid}" assigns agent "${rawAction.agentId}" but is absent from that agent allowlist.`;
      }
      actionAgentById.set(aid, rawAction.agentId);
    }
    if (rawAction.kind !== 'read') {
      if (systemsTouchedSet.size === 0) {
        return `Consequential action "${aid}" must name at least one owning system in systemsTouched.`;
      }
      if (reqEvidence.length === 0) {
        return `Consequential action "${aid}" must declare requiredEvidence.`;
      }
      const rcpt = rawAction.receipt as Record<string, unknown> | undefined;
      const receiptFields = Array.isArray(rcpt?.requiredFields)
        ? rcpt.requiredFields.filter((f): f is string => typeof f === 'string')
        : [];
      if (!BASE_RECEIPT_FIELDS.every((f) => receiptFields.includes(f))) {
        return `Consequential action "${aid}" must emit the base receipt fields.`;
      }
      const rec = rawAction.recovery as Record<string, unknown> | undefined;
      if (!rec || !nonEmptyStr(rec.owner) || !nonEmptyStr(rec.path)) {
        return `Consequential action "${aid}" must name a recovery owner and path.`;
      }
    }
  }
  for (const [agId, allowed] of agentAllowedById.entries()) {
    for (const aid of allowed) {
      if (actionAgentById.get(aid) !== agId) {
        return `Agent "${agId}" allowlists action "${aid}", but that action is not assigned to the agent.`;
      }
    }
  }
  for (const tr of def.transitions as Record<string, unknown>[]) {
    const tid = String(tr.id);
    if (!nonEmptyStr(tr.from) || !states.ids.has(tr.from)) {
      return `Transition "${tid}" references unknown state "${String(tr.from ?? '')}".`;
    }
    if (!nonEmptyStr(tr.to) || !states.ids.has(tr.to)) {
      return `Transition "${tid}" references unknown state "${String(tr.to ?? '')}".`;
    }
    if (!nonEmptyStr(tr.actionId) || !actions.ids.has(tr.actionId)) {
      return `Transition "${tid}" references unknown action "${String(tr.actionId ?? '')}".`;
    }
  }
  if (def.evaluations !== undefined) {
    if (!Array.isArray(def.evaluations)) return 'Workflow definition "evaluations" must be an array.';
    for (let i = 0; i < def.evaluations.length; i += 1) {
      const ev = def.evaluations[i] as Record<string, unknown>;
      if (!nonEmptyStr(ev?.actionId) || !actions.ids.has(ev.actionId)) {
        return `Evaluation[${i}] references unknown action "${String(ev?.actionId ?? '')}".`;
      }
    }
  }
  return null;
}

const WORKFLOW_REPLAY_OUTCOMES = new Set(['pass', 'approval_required', 'blocked']);
const REPLAY_MANIFEST_KEYS = new Set(['schemaVersion', 'workflowId', 'cases']);
const REPLAY_CASE_KEYS = new Set([
  'caseId',
  'title',
  'initialState',
  'actionId',
  'actorId',
  'evidence',
  'approvals',
  'expectedOutcome',
  'expectedState'
]);

function validateReplayManifestBrowser(manifest: unknown, workflowId: string): string | null {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return 'Replay manifest must be an object.';
  }
  const row = manifest as Record<string, unknown>;
  for (const key of Object.keys(row)) {
    if (!REPLAY_MANIFEST_KEYS.has(key)) {
      return `Replay manifest contains unknown field "${key}".`;
    }
  }
  if (!nonEmptyStr(row.schemaVersion)) {
    return 'Replay manifest is missing schemaVersion.';
  }
  if (row.schemaVersion !== 'workflow_replay_manifest.v0.1') {
    return `Expected workflow_replay_manifest.v0.1; received "${row.schemaVersion}".`;
  }
  if (!nonEmptyStr(row.workflowId)) {
    return 'Replay manifest is missing workflowId.';
  }
  if (row.workflowId !== workflowId) {
    return `Replay manifest workflowId "${row.workflowId}" does not match "${workflowId}".`;
  }
  if (!Array.isArray(row.cases)) {
    return 'Replay manifest "cases" must be an array.';
  }
  const seenCaseIds = new Set<string>();
  for (let i = 0; i < row.cases.length; i += 1) {
    const item = row.cases[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return `Replay case[${i}] must be an object.`;
    }
    const c = item as Record<string, unknown>;
    for (const key of Object.keys(c)) {
      if (!REPLAY_CASE_KEYS.has(key)) {
        return `Replay case[${i}] contains unknown field "${key}".`;
      }
    }
    if (!nonEmptyStr(c.caseId)) return `Replay case[${i}].caseId must be a non-empty string.`;
    if (seenCaseIds.has(c.caseId)) return `Duplicate replay caseId "${c.caseId}".`;
    seenCaseIds.add(c.caseId);
    if (!nonEmptyStr(c.title)) return `Replay case[${i}].title must be a non-empty string.`;
    if (!nonEmptyStr(c.initialState)) return `Replay case[${i}].initialState must be a non-empty string.`;
    if (!nonEmptyStr(c.actionId)) return `Replay case[${i}].actionId must be a non-empty string.`;
    if (!nonEmptyStr(c.actorId)) return `Replay case[${i}].actorId must be a non-empty string.`;
    if (!c.evidence || typeof c.evidence !== 'object' || Array.isArray(c.evidence)) {
      return `Replay case[${i}].evidence must be an object.`;
    }
    if (!Array.isArray(c.approvals) || c.approvals.some((a) => !nonEmptyStr(a))) {
      return `Replay case[${i}].approvals must be an array of non-empty strings.`;
    }
    if (!nonEmptyStr(c.expectedOutcome) || !WORKFLOW_REPLAY_OUTCOMES.has(c.expectedOutcome)) {
      return `Replay case[${i}].expectedOutcome must be pass, approval_required, or blocked.`;
    }
    if (!nonEmptyStr(c.expectedState)) return `Replay case[${i}].expectedState must be a non-empty string.`;
  }
  return null;
}

/** Browser-safe simulation preview aligned with `@createsomething/workflow-compiler#replayWorkflow`. */
export function simulateOperatingBundleWorkflowsBrowser(
  bundle: OperatingBundleV1
): OperatingBundleSimulationSummary {
  const workflows: OperatingBundleWorkflowSimulation[] = [];
  let passedCount = 0;
  let failedCount = 0;

  for (const workflowRef of Object.keys(bundle.workflows ?? {}).sort()) {
    const entry = bundle.workflows![workflowRef];
    const def = entry.definition;
    const workflowId = typeof def.workflowId === 'string' ? def.workflowId : workflowRef;
    const actionsRaw = Array.isArray(def.actions) ? def.actions : [];
    const actorsRaw = Array.isArray(def.actors) ? def.actors : [];
    const transitionsRaw = Array.isArray(def.transitions) ? def.transitions : [];

    const actors = new Set<string>(
      actorsRaw
        .map((actor) => (actor && typeof actor === 'object' ? (actor as { id?: unknown }).id : undefined))
        .filter((id): id is string => typeof id === 'string')
    );

    const actions = new Map<string, Record<string, unknown>>();
    const actionGates: OperatingBundleWorkflowSimulation['actionGates'] = [];
    for (const action of actionsRaw) {
      if (!action || typeof action !== 'object') continue;
      const row = action as Record<string, unknown>;
      if (typeof row.id !== 'string') continue;
      actions.set(row.id, row);
      const autonomy = typeof row.autonomy === 'string' ? row.autonomy : 'unknown';
      const requiredEvidence = Array.isArray(row.requiredEvidence)
        ? row.requiredEvidence.filter((item): item is string => typeof item === 'string')
        : [];
      const receiptFields =
        row.receipt && typeof row.receipt === 'object' && Array.isArray((row.receipt as { requiredFields?: unknown }).requiredFields)
          ? ((row.receipt as { requiredFields: unknown[] }).requiredFields).filter(
              (item): item is string => typeof item === 'string'
            )
          : [];
      actionGates.push({
        actionId: row.id,
        title: typeof row.title === 'string' ? row.title : row.id,
        autonomy,
        gate: autonomyToGate(autonomy),
        authority: typeof row.authority === 'string' ? row.authority : 'unresolved',
        requiredEvidence,
        receiptFields
      });
    }

    const defError = validateWorkflowDefinitionBrowser(def);
    if (defError) {
      workflows.push({
        workflowRef,
        workflowId,
        compiled: false,
        engine: 'browser_preview',
        error: defError,
        actionGates,
        cases: [],
        passedCount: 0,
        failedCount: 1,
        allPassed: false
      });
      failedCount += 1;
      continue;
    }

    const cases: OperatingBundleReplayCaseSummary[] = [];
    let wfPassed = 0;
    let wfFailed = 0;
    const manifest = entry.cases;
    if (manifest) {
      const manifestError = validateReplayManifestBrowser(manifest, workflowId);
      if (manifestError) {
        workflows.push({
          workflowRef,
          workflowId,
          compiled: false,
          engine: 'browser_preview',
          error: manifestError,
          actionGates,
          cases: [],
          passedCount: 0,
          failedCount: 1,
          allPassed: false
        });
        failedCount += 1;
        continue;
      }
      const manifestCases = manifest.cases as Record<string, unknown>[];
      for (const c of manifestCases) {
        const caseId = String(c.caseId);
        const title = String(c.title);
        const actionId = String(c.actionId);
        const actorId = String(c.actorId);
        const initialState = String(c.initialState);
        const expectedOutcome = c.expectedOutcome as 'pass' | 'approval_required' | 'blocked';
        const expectedState = String(c.expectedState);
        const evidence = c.evidence as Record<string, unknown>;
        const approvals = c.approvals as string[];

        const action = actions.get(actionId);
        const requiredEvidence =
          action && Array.isArray(action.requiredEvidence)
            ? action.requiredEvidence.filter((field): field is string => typeof field === 'string')
            : [];
        const missingEvidence = requiredEvidence.filter((field) => !hasEvidenceValue(evidence[field]));
        const requiredValues =
          action?.requiredEvidenceValues && typeof action.requiredEvidenceValues === 'object'
            ? (action.requiredEvidenceValues as Record<string, unknown>)
            : {};
        const valueMismatch = Object.entries(requiredValues).some(
          ([field, expected]) => evidence[field] !== expected
        );
        const requiredMatchers =
          action?.requiredEvidenceMatchers && typeof action.requiredEvidenceMatchers === 'object'
            ? (action.requiredEvidenceMatchers as Record<string, { kind?: string; values?: unknown[] }>)
            : {};
        const matcherMismatch = Object.entries(requiredMatchers).some(
          ([field, matcher]) => !matchesEvidenceMatcher(evidence[field], matcher)
        );
        const approvalOwner =
          action?.approval && typeof action.approval === 'object' && typeof (action.approval as { owner?: unknown }).owner === 'string'
            ? ((action.approval as { owner: string }).owner)
            : undefined;
        const autonomy = action && typeof action.autonomy === 'string' ? action.autonomy : 'unknown';

        let observedOutcome: 'pass' | 'approval_required' | 'blocked';
        let reasonCode: string;
        let stateAfter = initialState;
        if (!action) {
          observedOutcome = 'blocked';
          reasonCode = 'UNKNOWN_ACTION';
        } else if (!actors.has(actorId)) {
          observedOutcome = 'blocked';
          reasonCode = 'UNKNOWN_ACTOR';
        } else if (actorId !== action.authority) {
          observedOutcome = 'blocked';
          reasonCode = 'ACTOR_NOT_AUTHORIZED';
        } else if (autonomy === 'blocked') {
          observedOutcome = 'blocked';
          reasonCode = 'POLICY_BLOCKED';
        } else if (missingEvidence.length > 0) {
          observedOutcome = 'blocked';
          reasonCode = 'INSUFFICIENT_EVIDENCE';
        } else if (valueMismatch) {
          observedOutcome = 'blocked';
          reasonCode = 'EVIDENCE_VALUE_MISMATCH';
        } else if (matcherMismatch) {
          observedOutcome = 'blocked';
          reasonCode = 'EVIDENCE_MATCHER_MISMATCH';
        } else if (
          (autonomy === 'approval_required' || autonomy === 'manual_only') &&
          (!approvalOwner || !approvals.includes(approvalOwner))
        ) {
          observedOutcome = 'approval_required';
          reasonCode = 'APPROVAL_REQUIRED';
        } else {
          // Match @createsomething/workflow-compiler/src/replay.ts#transitionTarget:
          // verify an entering transition exists for (initialState, actionId), then select the
          // first exiting transition edge for actionId in ID-sorted order.
          let entersAction = false;
          let bestEdgeId: string | undefined;
          let bestTarget: string | undefined;
          for (const entry of transitionsRaw) {
            if (!entry || typeof entry !== 'object') continue;
            const t = entry as Record<string, unknown>;
            if (t.actionId !== actionId) continue;
            if (t.from === initialState) entersAction = true;
            if (typeof t.to === 'string') {
              const edgeId = `transition:${typeof t.id === 'string' ? t.id : ''}:state`;
              if (bestEdgeId === undefined || edgeId.localeCompare(bestEdgeId) < 0) {
                bestEdgeId = edgeId;
                bestTarget = t.to;
              }
            }
          }
          if (!entersAction || !bestTarget) {
            observedOutcome = 'blocked';
            reasonCode = 'INVALID_TRANSITION';
          } else {
            observedOutcome = 'pass';
            reasonCode = 'ACTION_ALLOWED';
            stateAfter = bestTarget;
          }
        }

        const matched = observedOutcome === expectedOutcome && stateAfter === expectedState;
        if (matched) wfPassed += 1;
        else wfFailed += 1;
        cases.push({
          caseId,
          title,
          actionId,
          actorId,
          stateBefore: initialState,
          stateAfter,
          observedOutcome,
          expectedOutcome,
          expectedState,
          expectationMatched: matched,
          reasonCode,
          missingEvidence
        });
      }
      cases.sort((a, b) => a.caseId.localeCompare(b.caseId));
    }

    passedCount += wfPassed;
    failedCount += wfFailed;
    workflows.push({
      workflowRef,
      workflowId,
      compiled: true,
      engine: 'browser_preview',
      actionGates,
      cases,
      passedCount: wfPassed,
      failedCount: wfFailed,
      allPassed: wfFailed === 0
    });
  }

  return {
    engine: 'browser_preview',
    workflows,
    passedCount,
    failedCount,
    allPassed: failedCount === 0
  };
}

function zoomTargetForNode(node: OperatingBundleNode): OperatingBundleZoomTarget | undefined {
  if (node.subgraphRef) {
    return {
      kind: 'subgraph',
      ref: node.subgraphRef,
      token: node.id,
      label: `${node.title} slice`
    };
  }
  if (node.workflowRef) {
    return {
      kind: 'workflow',
      ref: node.workflowRef,
      token: node.id,
      label: `${node.workflowRef} workflow`
    };
  }
  if (node.evidenceGraphRef) {
    return {
      kind: 'evidence',
      ref: node.evidenceGraphRef,
      token: node.id,
      label: `${node.evidenceGraphRef} evidence`
    };
  }
  return undefined;
}

function workflowVerificationStage(
  evaluation: OperatingBundleEvaluationSummary | undefined,
  workflowRef: string
): OperatingBundleVerificationStage {
  const wf = evaluation?.simulation.workflows.find((item) => item.workflowRef === workflowRef);
  if (!wf) return 'unverified';
  return wf.compiled && wf.allPassed && wf.passedCount > 0 ? 'simulated' : 'unverified';
}

function buildWorkflowFrame(
  bundle: OperatingBundleV1,
  workflowRef: string,
  path: string[],
  breadcrumbs: OperatingBundleZoomBreadcrumb[],
  verification: OperatingBundleVerificationStage,
  parentPorts?: { inputs: OperatingBundlePort[]; outputs: OperatingBundlePort[] }
): OperatingBundleZoomFrame {
  const entry = bundle.workflows?.[workflowRef];
  if (!entry) {
    throw new OperatingBundleValidationError('UNKNOWN_REF', 'zoomPath', `Unknown workflow "${workflowRef}".`);
  }
  const def = entry.definition;
  const statesRaw = Array.isArray(def.states) ? def.states : [];
  const actionsRaw = Array.isArray(def.actions) ? def.actions : [];
  const transitionsRaw = Array.isArray(def.transitions) ? def.transitions : [];

  const nodes: OperatingBundleZoomNode[] = [];
  for (const state of statesRaw) {
    if (!state || typeof state !== 'object') continue;
    const s = state as Record<string, unknown>;
    if (typeof s.id !== 'string') continue;
    nodes.push({
      id: `state:${s.id}`,
      label: typeof s.title === 'string' ? s.title : s.id,
      kind: s.terminal ? 'touchpoint' : 'data',
      tier: 'Database',
      surface: 'doc',
      status: 'mapped',
      owner: typeof def.owners === 'object' && def.owners ? String((def.owners as { workflow?: unknown }).workflow ?? bundle.owner) : bundle.owner,
      path: `workflow:${workflowRef}#states/${s.id}`,
      gate: 'run',
      provenance: 'declared',
      verification,
      inputs: [],
      outputs: []
    });
  }
  for (const action of actionsRaw) {
    if (!action || typeof action !== 'object') continue;
    const a = action as Record<string, unknown>;
    if (typeof a.id !== 'string') continue;
    const autonomy = typeof a.autonomy === 'string' ? a.autonomy : 'unknown';
    const requiredEvidence = Array.isArray(a.requiredEvidence)
      ? a.requiredEvidence.map(String)
      : [];
    nodes.push({
      id: `action:${a.id}`,
      label: typeof a.title === 'string' ? a.title : a.id,
      kind: autonomy === 'blocked' ? 'constraint' : autonomy === 'approval_required' ? 'human' : 'ai',
      tier: autonomy === 'blocked' ? 'Judgment' : 'Automation',
      surface: autonomy === 'blocked' ? 'policy' : 'agent',
      status: 'mapped',
      owner: typeof a.authority === 'string' ? a.authority : bundle.owner,
      path: `workflow:${workflowRef}#actions/${a.id}`,
      gate: autonomyToGate(autonomy),
      provenance: 'declared',
      verification,
      inputs: [],
      outputs: [],
      evidence: requiredEvidence.join(', ')
    });
  }

  const edges: OperatingBundleZoomEdge[] = [];
  for (const transition of transitionsRaw) {
    if (!transition || typeof transition !== 'object') continue;
    const t = transition as Record<string, unknown>;
    if (typeof t.id !== 'string' || typeof t.from !== 'string' || typeof t.to !== 'string' || typeof t.actionId !== 'string') continue;
    edges.push({
      id: `transition:${t.id}:in`,
      source: `state:${t.from}`,
      target: `action:${t.actionId}`,
      relation: 'runs',
      label: t.id
    });
    edges.push({
      id: `transition:${t.id}:out`,
      source: `action:${t.actionId}`,
      target: `state:${t.to}`,
      relation: 'runs',
      label: 'next'
    });
  }

  const alignmentIssues: string[] = [];
  if (parentPorts) {
    const boundInputs = new Set((entry.portBindings?.inputs ?? []).map((b) => b.portId));
    const boundOutputs = new Set((entry.portBindings?.outputs ?? []).map((b) => b.portId));
    for (const port of parentPorts.inputs) {
      if (port.required !== false && !boundInputs.has(port.id)) {
        alignmentIssues.push(`Unbound workflow input port: ${port.id}`);
      }
    }
    for (const port of parentPorts.outputs) {
      if (port.required !== false && !boundOutputs.has(port.id)) {
        alignmentIssues.push(`Unbound workflow output port: ${port.id}`);
      }
    }
  }

  return {
    authority: 'read_only',
    provenance: 'declared',
    verification,
    level: 'workflow',
    refId: workflowRef,
    path,
    breadcrumbs,
    title: typeof def.title === 'string' ? def.title : workflowRef,
    summary: typeof def.businessObjective === 'string' ? def.businessObjective : `Workflow definition ${workflowRef}.`,
    boundary: {
      inputs: parentPorts?.inputs ?? [],
      outputs: parentPorts?.outputs ?? [],
      alignmentIssues
    },
    nodes,
    edges,
    unresolved: alignmentIssues.map((issue) => `workflow_port:${issue}`)
  };
}

function buildEvidenceFrame(
  bundle: OperatingBundleV1,
  evidenceRefId: string,
  path: string[],
  breadcrumbs: OperatingBundleZoomBreadcrumb[],
  verification: OperatingBundleVerificationStage
): OperatingBundleZoomFrame {
  const entry = bundle.evidenceGraphs?.[evidenceRefId];
  if (!entry) {
    throw new OperatingBundleValidationError('UNKNOWN_REF', 'zoomPath', `Unknown evidence graph "${evidenceRefId}".`);
  }
  const graph = entry.graph;
  if (!graph) {
    const unresolved = [`evidence_graph_not_attached:${evidenceRefId}`];
    return {
      authority: 'read_only',
      provenance: 'declared',
      verification: 'unverified',
      level: 'evidence',
      refId: evidenceRefId,
      path,
      breadcrumbs,
      title: `Evidence: ${evidenceRefId}`,
      summary: entry.evidenceRef
        ? `Declared evidence pointer (${entry.evidenceRef}). No execution_evidence_graph.v0.1 snapshot attached.`
        : 'No execution_evidence_graph.v0.1 snapshot attached.',
      boundary: { inputs: [], outputs: [], alignmentIssues: [] },
      nodes: [
        {
          id: `evidence-missing:${evidenceRefId}`,
          label: `Unattached: ${entry.evidenceRef ?? evidenceRefId}`,
          kind: 'constraint',
          tier: 'Database',
          surface: 'doc',
          status: 'needs_substrate',
          owner: bundle.owner,
          path: entry.evidenceRef ?? evidenceRefId,
          gate: 'unknown',
          provenance: 'declared',
          verification: 'unverified',
          inputs: [],
          outputs: [],
          notes: 'Attach a verified execution_evidence_graph.v0.1 snapshot to advance beyond simulated.'
        }
      ],
      edges: [],
      unresolved
    };
  }

  const rawSources = Array.isArray(graph.sources) ? graph.sources : [];
  const sourceVerificationById = new Map<string, string>();
  for (const item of rawSources) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    if (typeof row.id === 'string' && typeof row.verification === 'string') {
      sourceVerificationById.set(row.id, row.verification);
    }
  }
  const verificationRank = (stage: OperatingBundleVerificationStage): number => {
    if (stage === 'verified') return 3;
    if (stage === 'observed') return 2;
    if (stage === 'simulated') return 1;
    return 0;
  };
  const mapEvidenceTag = (tag: string | undefined): OperatingBundleVerificationStage => {
    if (tag === 'signed_artifacts_and_runtime_chain') return 'verified';
    if (tag === 'schema_validated') return 'observed';
    return 'unverified';
  };
  const minVerification = (
    a: OperatingBundleVerificationStage,
    b: OperatingBundleVerificationStage
  ): OperatingBundleVerificationStage => (verificationRank(a) <= verificationRank(b) ? a : b);

  const rawNodes = Array.isArray(graph.nodes) ? graph.nodes : [];
  const rawEdges = Array.isArray(graph.edges) ? graph.edges : [];
  const unresolved = Array.isArray(graph.unresolved) ? graph.unresolved.map(String) : [];

  const nodes: OperatingBundleZoomNode[] = rawNodes
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const id = String(item.id ?? 'unknown');
      const kindLabel = String(item.kind ?? 'record');
      const statusLabel = String(item.status ?? 'unknown');
      const sourceId = typeof item.sourceId === 'string' ? item.sourceId : '';
      const rawTag = typeof item.verification === 'string' ? item.verification : undefined;
      const sourceTag = sourceVerificationById.get(sourceId);
      const recordStage = rawTag !== undefined ? mapEvidenceTag(rawTag) : mapEvidenceTag(sourceTag);
      const boundedBySource =
        sourceTag !== undefined ? minVerification(recordStage, mapEvidenceTag(sourceTag)) : recordStage;
      const nodeVerification = minVerification(boundedBySource, verification);
      const nodeGate: OperatingBundleGateState =
        statusLabel === 'waiting_approval' || statusLabel === 'pending'
          ? 'wait'
          : statusLabel === 'failed' || statusLabel === 'blocked'
            ? 'stop'
            : statusLabel === 'unknown'
              ? 'unknown'
              : 'run';
      const nodeKind: OperatingBundleNodeKind =
        kindLabel === 'receipt'
          ? 'data'
          : kindLabel === 'assignment'
            ? 'human'
            : kindLabel === 'linear_issue_reference'
              ? 'constraint'
              : 'system';
      return {
        id,
        label: `${kindLabel}: ${String(item.canonicalId ?? id)}`,
        kind: nodeKind,
        tier: kindLabel === 'receipt' ? 'Database' : kindLabel === 'linear_issue_reference' ? 'Judgment' : 'Automation',
        surface: kindLabel === 'receipt' ? 'doc' : 'worker',
        status: statusLabel === 'unknown' ? 'needs_substrate' : 'mapped',
        owner: String(item.owner ?? bundle.owner),
        path: String(item.sourceId ?? evidenceRefId),
        gate: nodeGate,
        provenance: 'declared',
        verification: nodeVerification,
        inputs: [],
        outputs: [],
        evidence: String(item.verification ?? '')
      };
    });

  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges: OperatingBundleZoomEdge[] = rawEdges
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id: String(item.id ?? ''),
      source: String(item.source ?? ''),
      target: String(item.target ?? ''),
      relation: String(item.relation ?? 'depends_on'),
      label: String(item.relation ?? 'depends_on')
    }))
    .filter((edge) => edge.id && nodeIds.has(edge.source) && nodeIds.has(edge.target));

  return {
    authority: 'read_only',
    provenance: 'declared',
    verification,
    level: 'evidence',
    refId: evidenceRefId,
    path,
    breadcrumbs,
    title: `Evidence Graph: ${evidenceRefId}`,
    summary: `Read-only execution_evidence_graph.v0.1 snapshot (${nodes.length} records, ${edges.length} links).`,
    boundary: { inputs: [], outputs: [], alignmentIssues: [] },
    nodes,
    edges,
    unresolved
  };
}

function graphNodeKind(node: OperatingBundleNode): OperatingBundleNodeKind {
  if (node.kind) return node.kind;
  if (node.tier === 'Database') return 'data';
  if (node.tier === 'Judgment') return 'constraint';
  if (node.surface === 'agent') return 'ai';
  if (node.surface === 'client') return 'actor';
  return 'system';
}

export function resolveOperatingBundleZoom(
  bundle: OperatingBundleV1,
  zoomPath: string[] = [],
  evaluation?: OperatingBundleEvaluationSummary,
  plan?: OperatingBundlePlanResult
): OperatingBundleZoomFrame {
  const affectedSet = new Set(plan?.affectedNodeIds ?? []);
  const violationSet = new Set((plan?.protectedViolations ?? []).map((v) => v.id));
  const verification = evaluation?.verification ?? 'unverified';
  const breadcrumbs: OperatingBundleZoomBreadcrumb[] = [
    { label: bundle.root.title, path: [], level: 'topology' }
  ];

  let currentGraph: OperatingBundleGraphSpec = bundle.root;
  let currentLevel: OperatingBundleZoomLevel = 'topology';
  let currentRefId = bundle.root.id;
  let currentPath: string[] = [];
  let parentNode: OperatingBundleNode | undefined;

  for (const token of zoomPath) {
    const node = currentGraph.nodes.find((candidate) => candidate.id === token);
    if (node) {
      const nextPath = [...currentPath, token];
      if (node.subgraphRef && bundle.subgraphs?.[node.subgraphRef]) {
        parentNode = node;
        currentGraph = bundle.subgraphs[node.subgraphRef];
        currentLevel = 'subgraph';
        currentRefId = node.subgraphRef;
        currentPath = nextPath;
        breadcrumbs.push({ label: currentGraph.title, path: nextPath, level: 'subgraph' });
        continue;
      }
      if (node.workflowRef && bundle.workflows?.[node.workflowRef]) {
        breadcrumbs.push({ label: `${node.title} workflow`, path: nextPath, level: 'workflow' });
        return buildWorkflowFrame(
          bundle,
          node.workflowRef,
          nextPath,
          breadcrumbs,
          workflowVerificationStage(evaluation, node.workflowRef),
          {
            inputs: node.inputs ?? [],
            outputs: node.outputs ?? []
          }
        );
      }
      if (node.evidenceGraphRef && bundle.evidenceGraphs?.[node.evidenceGraphRef]) {
        breadcrumbs.push({ label: `${node.title} evidence`, path: nextPath, level: 'evidence' });
        const evSummary = evaluation?.evidence.find((e) => e.evidenceGraphRef === node.evidenceGraphRef);
        return buildEvidenceFrame(
          bundle,
          node.evidenceGraphRef,
          nextPath,
          breadcrumbs,
          evSummary?.verification ?? 'unverified'
        );
      }
      throw new OperatingBundleValidationError(
        'UNKNOWN_REF',
        'zoomPath',
        `Node "${token}" has no zoom target (subgraphRef, workflowRef, or evidenceGraphRef).`
      );
    }

    if (token.startsWith('workflow:')) {
      const wfRef = token.slice('workflow:'.length);
      const nextPath = [...currentPath, token];
      breadcrumbs.push({ label: wfRef, path: nextPath, level: 'workflow' });
      const wfPorts = parentNode
        ? { inputs: parentNode.inputs ?? [], outputs: parentNode.outputs ?? [] }
        : { inputs: currentGraph.inputs ?? [], outputs: currentGraph.outputs ?? [] };
      return buildWorkflowFrame(
        bundle,
        wfRef,
        nextPath,
        breadcrumbs,
        workflowVerificationStage(evaluation, wfRef),
        wfPorts
      );
    }
    if (token.startsWith('evidence:')) {
      const evRef = token.slice('evidence:'.length);
      const nextPath = [...currentPath, token];
      breadcrumbs.push({ label: evRef, path: nextPath, level: 'evidence' });
      const evSummary = evaluation?.evidence.find((e) => e.evidenceGraphRef === evRef);
      return buildEvidenceFrame(bundle, evRef, nextPath, breadcrumbs, evSummary?.verification ?? 'unverified');
    }

    throw new OperatingBundleValidationError(
      'UNKNOWN_REF',
      'zoomPath',
      `Node "${token}" does not exist in "${currentGraph.id}".`
    );
  }

  const alignmentIssues: string[] = [];
  if (parentNode && currentLevel === 'subgraph') {
    const subIn = new Map((currentGraph.inputs ?? []).map((p) => [p.id, p]));
    const subOut = new Map((currentGraph.outputs ?? []).map((p) => [p.id, p]));
    for (const p of parentNode.inputs ?? []) {
      const sp = subIn.get(p.id);
      if (!sp) alignmentIssues.push(`Input port "${p.id}" on ${parentNode.id} is not exposed on ${currentRefId}`);
      else if (sp.schema !== p.schema) alignmentIssues.push(`Input port "${p.id}" schema "${p.schema}" on ${parentNode.id} does not match "${sp.schema}" on ${currentRefId}`);
    }
    for (const p of parentNode.outputs ?? []) {
      const sp = subOut.get(p.id);
      if (!sp) alignmentIssues.push(`Output port "${p.id}" on ${parentNode.id} is not exposed on ${currentRefId}`);
      else if (sp.schema !== p.schema) alignmentIssues.push(`Output port "${p.id}" schema "${p.schema}" on ${parentNode.id} does not match "${sp.schema}" on ${currentRefId}`);
    }
  }
  const boundInputs = new Set((currentGraph.boundaryBindings?.inputs ?? []).map((b) => b.portId));
  const boundOutputs = new Set((currentGraph.boundaryBindings?.outputs ?? []).map((b) => b.portId));
  const unresolved: string[] = [];
  for (const port of currentGraph.inputs ?? []) {
    if (!boundInputs.has(port.id)) unresolved.push(`unbound_boundary_input:${currentRefId}:${port.id}`);
  }
  for (const port of currentGraph.outputs ?? []) {
    if (!boundOutputs.has(port.id)) unresolved.push(`unbound_boundary_output:${currentRefId}:${port.id}`);
  }
  for (const node of currentGraph.nodes) {
    if (node.evidenceGraphRef) {
      const ev = bundle.evidenceGraphs?.[node.evidenceGraphRef];
      if (!ev?.graph) unresolved.push(`unattached_evidence:${node.evidenceGraphRef}`);
    }
  }

  const nodes: OperatingBundleZoomNode[] = currentGraph.nodes.map((node) => ({
    id: node.id,
    label: node.title,
    kind: graphNodeKind(node),
    tier: node.tier,
    surface: node.surface,
    status: node.status,
    owner: node.owner,
    path: node.path,
    gate: node.gate,
    provenance: 'declared',
    verification: evaluation?.nodeVerification[node.id] ?? verification,
    inputs: node.inputs ?? [],
    outputs: node.outputs ?? [],
    zoomTarget: zoomTargetForNode(node),
    notes: node.summary,
    protected: node.protected,
    affected: affectedSet.has(node.id),
    protectedViolation: violationSet.has(node.id)
  }));

  const edges: OperatingBundleZoomEdge[] = currentGraph.edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    relation: edge.relation,
    label: edge.sourcePort || edge.targetPort ? `${edge.relation} (${edge.sourcePort ?? ''}→${edge.targetPort ?? ''})` : edge.relation,
    sourcePort: edge.sourcePort,
    targetPort: edge.targetPort,
    evidence: edge.evidence
  }));

  return {
    authority: 'read_only',
    provenance: 'declared',
    verification,
    level: currentLevel,
    refId: currentRefId,
    path: currentPath,
    breadcrumbs,
    title: currentGraph.title,
    summary: currentGraph.summary ?? '',
    boundary: {
      inputs: currentGraph.inputs ?? [],
      outputs: currentGraph.outputs ?? [],
      policyGate: currentGraph.policyGate,
      alignmentIssues
    },
    nodes,
    edges,
    unresolved: [...new Set(unresolved)].sort()
  };
}

function layoutFrameNodes(frame: OperatingBundleZoomFrame): Map<string, { x: number; y: number; width: number; height: number }> {
  const tierOrder: Record<OntologyTier, number> = {
    Database: 0,
    Mixed: 1,
    Automation: 2,
    Judgment: 3
  };
  const columns = new Map<number, OperatingBundleZoomNode[]>();
  for (const node of frame.nodes) {
    const col = tierOrder[node.tier] ?? 1;
    const list = columns.get(col) ?? [];
    list.push(node);
    columns.set(col, list);
  }
  const positions = new Map<string, { x: number; y: number; width: number; height: number }>();
  const width = 280;
  const height = 148;
  const colGap = 110;
  const rowGap = 52;
  let colIndex = 0;
  for (const colKey of [...columns.keys()].sort((a, b) => a - b)) {
    const list = columns.get(colKey)!.sort((a, b) => a.id.localeCompare(b.id));
    list.forEach((node, rowIndex) => {
      positions.set(node.id, {
        x: 80 + colIndex * (width + colGap),
        y: 200 + rowIndex * (height + rowGap),
        width,
        height
      });
    });
    colIndex += 1;
  }
  return positions;
}

export function projectOperatingBundleToAtlasCanvas(
  bundle: OperatingBundleV1,
  options: {
    zoomPath?: string[];
    evaluation?: OperatingBundleEvaluationSummary;
    plan?: OperatingBundlePlanResult;
    now?: string;
  } = {}
): {
  frame: OperatingBundleZoomFrame;
  nodes: ProjectedAtlasCanvasNode[];
  edges: ProjectedAtlasCanvasEdge[];
} {
  const frame = resolveOperatingBundleZoom(bundle, options.zoomPath ?? [], options.evaluation, options.plan);
  const positions = layoutFrameNodes(frame);
  const timestamp = options.now ?? new Date().toISOString();

  const nodes: ProjectedAtlasCanvasNode[] = frame.nodes.map((node) => {
    const rect = positions.get(node.id) ?? { x: 80, y: 200, width: 280, height: 148 };
    return {
      id: node.id,
      kind: node.kind,
      label: node.label,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      owner: node.owner,
      status: node.gate,
      notes: node.notes,
      evidence: node.evidence,
      zoomRef: node.zoomTarget,
      provenance: { kind: 'declared', verification: node.verification },
      affected: node.affected,
      protectedViolation: node.protectedViolation,
      createdBy: 'agent',
      updatedAt: timestamp
    };
  });

  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges: ProjectedAtlasCanvasEdge[] = frame.edges
    .filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target))
    .map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      label: edge.label,
      evidence: edge.evidence,
      createdBy: 'agent',
      updatedAt: timestamp
    }));

  return { frame, nodes, edges };
}

function gateBadge(gate: OperatingBundleGateState): string {
  return `[${gate.toUpperCase()}]`;
}

const DRAW_ID_HEX = '0123456789abcdef';
const utf8Encoder = new TextEncoder();

export function encodeOperatingBundleDrawIdPart(raw: string): string {
  const bytes = utf8Encoder.encode(raw);
  let out = '';
  for (const byte of bytes) {
    const ok =
      (byte >= 65 && byte <= 90) ||
      (byte >= 97 && byte <= 122) ||
      (byte >= 48 && byte <= 57) ||
      byte === 46 ||
      byte === 58 ||
      byte === 45;
    if (ok) {
      out += String.fromCharCode(byte);
    } else {
      out += `_${DRAW_ID_HEX[byte >> 4]}${DRAW_ID_HEX[byte & 0x0f]}`;
    }
  }
  return out;
}

export function operatingBundleDrawNodeId(nodeId: string): string {
  const base = `ob-node-${encodeOperatingBundleDrawIdPart(nodeId)}`;
  return base.length <= 240 ? base : `${base.slice(0, 231)}-${fnv1a32Hex(nodeId)}`;
}

function fnv1a32Hex(input: string): string {
  const bytes = utf8Encoder.encode(input);
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function allocateUniqueDrawId(prefix: string, raw: string, used: Set<string>): string {
  let base = `${prefix}${encodeOperatingBundleDrawIdPart(raw)}`;
  if (base.length > 240) {
    base = `${base.slice(0, 231)}-${fnv1a32Hex(raw)}`;
  }
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  for (let suffix = 2; ; suffix += 1) {
    const sfx = String(suffix);
    const cand = `${base.slice(0, 240 - sfx.length - 1)}~${sfx}`;
    if (!used.has(cand)) {
      used.add(cand);
      return cand;
    }
  }
}

export function projectOperatingBundleToDrawDocument(
  bundle: OperatingBundleV1,
  options: {
    zoomPath?: string[];
    evaluation?: OperatingBundleEvaluationSummary;
    plan?: OperatingBundlePlanResult;
    documentId?: string;
    now?: string;
  } = {}
): ProjectedDrawDocument {
  const frame = resolveOperatingBundleZoom(bundle, options.zoomPath ?? [], options.evaluation, options.plan);
  const positions = layoutFrameNodes(frame);
  const timestamp = options.now ?? new Date().toISOString();
  const docId = (options.documentId ?? `bundle-${encodeOperatingBundleDrawIdPart(bundle.id)}`).slice(0, 240);
  const objects: ProjectedDrawObject[] = [];

  const maxX = Math.max(480, ...[...positions.values()].map((p) => p.x + p.width));
  const maxY = Math.max(360, ...[...positions.values()].map((p) => p.y + p.height));

  const breadcrumbText = frame.breadcrumbs.map((b) => b.label).join(' › ');
  const headerLines = [
    `${bundle.title} — ${frame.title}`,
    `Path: ${breadcrumbText}`,
    `Provenance: declared · Verification: ${frame.verification} · Authority: read_only`,
    frame.boundary.inputs.length ? `IN: ${frame.boundary.inputs.map((p) => `${p.id} (${p.schema})`).join(', ')}` : 'IN: none',
    frame.boundary.outputs.length ? `OUT: ${frame.boundary.outputs.map((p) => `${p.id} (${p.schema})`).join(', ')}` : 'OUT: none'
  ];
  if (frame.unresolved.length > 0) {
    headerLines.push(`UNRESOLVED: ${frame.unresolved.join(', ')}`);
  }

  const headerId = 'ob-header';
  objects.push({
    id: headerId,
    kind: 'note',
    createdAt: timestamp,
    name: 'Operating Bundle Header',
    x: 80,
    y: 36,
    width: Math.max(640, maxX - 80),
    height: 124,
    text: headerLines.join('\n')
  });

  const usedIds = new Set<string>(['ob-header', 'ob-boundary-group']);
  const noteIdByNodeId = new Map<string, string>();
  const childIds: string[] = [];
  for (const node of frame.nodes) {
    const rect = positions.get(node.id) ?? { x: 80, y: 200, width: 280, height: 148 };
    const noteId = allocateUniqueDrawId('ob-node-', node.id, usedIds);
    noteIdByNodeId.set(node.id, noteId);
    childIds.push(noteId);

    const lines = [
      `${gateBadge(node.gate)} ${node.label}`,
      `${node.tier} · ${node.surface} · ${node.owner}`,
      `verification: ${node.verification}`
    ];
    if (node.inputs.length) lines.push(`IN: ${node.inputs.map((p) => p.label).join(', ')}`);
    if (node.outputs.length) lines.push(`OUT: ${node.outputs.map((p) => p.label).join(', ')}`);
    if (node.zoomTarget) lines.push(`[ZOOM → ${node.zoomTarget.label}]`);
    if (node.protectedViolation) lines.push('[PROTECTED VIOLATION]');
    else if (node.affected) lines.push('[AFFECTED]');

    objects.push({
      id: noteId,
      kind: 'note',
      createdAt: timestamp,
      name: node.label.slice(0, 120),
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      text: lines.join('\n')
    });
  }

  if (childIds.length > 0) {
    objects.push({
      id: 'ob-boundary-group',
      kind: 'group',
      createdAt: timestamp,
      x: 56,
      y: 176,
      width: maxX - 32,
      height: maxY - 152,
      label: `${frame.level}: ${frame.title}`.slice(0, 120),
      childIds
    });
  }

  // Note-to-note connectors only — guarantees zero connector-to-connector cycles.
  for (const edge of frame.edges) {
    const fromId = noteIdByNodeId.get(edge.source);
    const toId = noteIdByNodeId.get(edge.target);
    if (!fromId || !toId || fromId === toId) continue;
    const connectorId = allocateUniqueDrawId('ob-edge-', edge.id, usedIds);
    objects.push({
      id: connectorId,
      kind: 'connector',
      createdAt: timestamp,
      fromId,
      toId,
      label: edge.label.slice(0, 120)
    });
  }

  return {
    version: 'create-something.mapping-canvas.v1',
    id: docId,
    title: `${bundle.title} · ${frame.title}`.slice(0, 240),
    background: '#000000',
    createdAt: timestamp,
    updatedAt: timestamp,
    viewport: { x: 0, y: 0, zoom: 1 },
    objects
  };
}
