import { fastExecutionTool } from './fast-execution';
import {
  evaluateDrawOperatingBundle,
  projectBundleToDrawDocument
} from './operating-bundle';
import type { OperatingBundleV1 } from '@create-something/database-layer/operating-bundle';
import { createConnectorResolver } from './connector-geometry';
import { createAgentActivity, type AgentActivity } from './agent-activity';
import { compileEdits, editCommandSchema, assertLockedLayersPreserved, visibleObjects, isLayerLocked } from './editing';
import { createObjectCenterResolver, expandCompoundIds, objectBounds, type CanvasDocument, type CanvasObject, type Point, type Tool } from './document';
import { applyCanvasOperations, type CanvasOperation } from './paired-session';
import { DRAWING_PALETTE } from './palette';
import { normalizeNoteContent, noteContentText } from './note-content';

export const DRAW_WEBMCP_VERSION = '2026-09-23.2';
export const REPLACE_CONFIRMATION = 'REPLACE CANVAS';
export const RESET_CONFIRMATION = 'RESET CANVAS';
export const DELETE_CONFIRMATION = 'DELETE OBJECTS';

export type DrawState = {
  document: CanvasDocument;
  selectedIds: string[];
  tool: Tool;
  canUndo: boolean;
  canRedo: boolean;
  surface?: { width: number; height: number };
};

type RenderedBounds = { x: number; y: number; width: number; height: number };
export type DrawRenderedGeometry = {
  surface: RenderedBounds;
  objects: Array<{ id: string; kind: CanvasObject['kind']; worldBounds: RenderedBounds; viewportBounds: RenderedBounds; clipped: boolean }>;
  connectors: Array<{ id: string; fromId: string; toId: string; route: Point[]; labelBounds?: { worldBounds: RenderedBounds; viewportBounds: RenderedBounds } }>;
  overlaps: Array<{ firstId: string; secondId: string; bounds: RenderedBounds; classification: 'peer' | 'containment' }>;
  totalObjectCount: number;
  missingIds?: string[];
  unrenderedIds?: string[];
  comparisonCount?: number;
  truncated?: boolean;
};

export type DrawTransitionKind = 'create' | 'update' | 'remove' | 'convert' | 'restore' | 'history' | 'reset';
export type DrawController = {
  activity?: (value: AgentActivity) => void;
  getState: () => DrawState;
  applyOperations: (operations: CanvasOperation[], expectedRevision?: string) => Promise<{ before: CanvasDocument; after: CanvasDocument }> | { before: CanvasDocument; after: CanvasDocument };
  select: (ids: string[]) => void;
  setTool: (tool: Tool) => void;
  undo: () => Promise<void> | void;
  redo: () => Promise<void> | void;
  reset: () => Promise<void> | void;
  animate: (kind: DrawTransitionKind, affectedIds: string[], preserveViewport?: boolean) => string | void;
  focus?: (target: { scope: 'all' | 'selection' | 'ids' | 'bounds'; ids?: string[]; bounds?: { x: number; y: number; width: number; height: number }; padding: number }) => Promise<{ ids?: string[]; bounds?: { x: number; y: number; width: number; height: number } } | void> | { ids?: string[]; bounds?: { x: number; y: number; width: number; height: number } } | void;
  renderedGeometry?: (input: { ids?: string[]; limit: number }) => Promise<DrawRenderedGeometry> | DrawRenderedGeometry;
  shareStatus?: () => { shareId: string; url: string; revision: number; expiresAt?: string | null } | null;
  publishSnapshot?: (input: { expiresAt?: string }) => Promise<{ shareId: string; url: string; revision: number; expiresAt?: string | null }>;
  updateSnapshot?: (input: { expectedShareRevision: number }) => Promise<{ shareId: string; url: string; revision: number }>;
  revokeSnapshot?: () => Promise<void>;
  getOperatingBundleState?: () => {
    bundle: OperatingBundleV1 | null;
    baseline: OperatingBundleV1 | null;
    zoomPath: string[];
    appliedDocumentId?: string | null;
  };
  setOperatingBundleState?: (next: {
    bundle: OperatingBundleV1 | null;
    baseline: OperatingBundleV1 | null;
    zoomPath: string[];
    appliedDocumentId: string | null;
  }) => void;
};

export type DrawWebMcpTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint: boolean };
  execute: (input: Record<string, unknown>) => Promise<unknown>;
};

const emptySchema = { type: 'object', properties: {}, additionalProperties: false };
const toolNames: Tool[] = ['select', 'pen', 'eraser', 'rectangle', 'ellipse', 'arrow', 'note', 'connector', 'group', 'pan'];
const pointSchema = { type: 'object', required: ['x', 'y'], additionalProperties: false, properties: { x: { type: 'number' }, y: { type: 'number' } } };
const canvasTitleSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 240,
  description: 'Canvas title. Maximum 240 UTF-8 bytes; this byte limit is validated atomically when the operation runs.',
  'x-maxUtf8Bytes': 240
};
const canvasBackgroundSchema = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Opaque project background in #RRGGBB format.' };
const canvasObjectSchema = {
  oneOf: [
    { type: 'object', required: ['id', 'kind', 'createdAt', 'points', 'color', 'width'], properties: { id: { type: 'string' }, kind: { const: 'stroke' }, createdAt: { type: 'string' }, points: { type: 'array', minItems: 2, items: pointSchema }, color: { type: 'string' }, width: { type: 'number', exclusiveMinimum: 0 } } },
    ...(['rectangle', 'ellipse', 'arrow'] as const).map((kind) => ({ type: 'object', required: ['id', 'kind', 'createdAt', 'from', 'to', 'color'], properties: { id: { type: 'string' }, kind: { const: kind }, createdAt: { type: 'string' }, from: pointSchema, to: pointSchema, color: { type: 'string' } } })),
    { type: 'object', required: ['id', 'kind', 'createdAt', 'x', 'y', 'width', 'height', 'text'], properties: { id: { type: 'string' }, kind: { const: 'note' }, createdAt: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number', exclusiveMinimum: 0 }, height: { type: 'number', exclusiveMinimum: 0 }, text: { type: 'string' } } },
    { type: 'object', required: ['id', 'kind', 'createdAt', 'fromId', 'toId', 'label'], properties: { id: { type: 'string' }, kind: { const: 'connector' }, createdAt: { type: 'string' }, fromId: { type: 'string' }, toId: { type: 'string' }, label: { type: 'string' } } },
    { type: 'object', required: ['id', 'kind', 'createdAt', 'x', 'y', 'width', 'height', 'label', 'childIds'], properties: { id: { type: 'string' }, kind: { const: 'group' }, createdAt: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number', exclusiveMinimum: 0 }, height: { type: 'number', exclusiveMinimum: 0 }, label: { type: 'string' }, childIds: { type: 'array', items: { type: 'string' } } } }
  ]
};
const operationSchema = {
  oneOf: [
    { type: 'object', required: ['type', 'object'], additionalProperties: false, properties: { type: { const: 'put_object' }, object: canvasObjectSchema } },
    { type: 'object', required: ['type', 'ids'], additionalProperties: false, properties: { type: { const: 'remove_objects' }, ids: { type: 'array', minItems: 1, items: { type: 'string' } } } },
    { type: 'object', required: ['type', 'objects'], additionalProperties: false, properties: { type: { const: 'replace_objects' }, objects: { type: 'array', items: canvasObjectSchema } } },
    { type: 'object', required: ['type', 'title'], additionalProperties: false, properties: { type: { const: 'set_title' }, title: canvasTitleSchema } },
    { type: 'object', required: ['type', 'background'], additionalProperties: false, properties: { type: { const: 'set_background' }, background: canvasBackgroundSchema } },
    { type: 'object', required: ['type', 'viewport'], additionalProperties: false, properties: { type: { const: 'set_viewport' }, viewport: { type: 'object', required: ['x', 'y', 'zoom'], additionalProperties: false, properties: { x: { type: 'number' }, y: { type: 'number' }, zoom: { type: 'number', minimum: 0.25, maximum: 3 } } } } },
    { type: 'object', required: ['type', 'selectedIds', 'target', 'resultId', 'createdAt'], additionalProperties: false, properties: { type: { const: 'convert' }, selectedIds: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string' } }, target: { type: 'string', enum: ['note', 'group'] }, resultId: { type: 'string' }, createdAt: { type: 'string' } } },
    { type: 'object', required: ['type', 'selectedIds', 'target', 'resultId', 'createdAt'], additionalProperties: false, properties: { type: { const: 'convert' }, selectedIds: { type: 'array', minItems: 2, uniqueItems: true, items: { type: 'string' } }, target: { const: 'connector' }, resultId: { type: 'string' }, createdAt: { type: 'string' } } },
    { type: 'object', required: ['type', 'id'], additionalProperties: false, properties: { type: { const: 'restore_conversion' }, id: { type: 'string' } } }
  ]
};

function affectedIds(operations: CanvasOperation[]) {
  const ids = new Set<string>();
  for (const operation of operations) {
    if (operation.type === 'put_object') ids.add(operation.object.id);
    else if (operation.type === 'remove_objects') operation.ids.forEach((id) => ids.add(id));
    else if (operation.type === 'replace_objects') operation.objects.forEach(({ id }) => ids.add(id));
    else if (operation.type === 'convert') { operation.selectedIds.forEach((id) => ids.add(id)); ids.add(operation.resultId); }
    else if (operation.type === 'restore_conversion') ids.add(operation.id);
  }
  return [...ids];
}

function transitionKind(before: CanvasDocument, operations: CanvasOperation[]): DrawTransitionKind {
  if (operations.some(({ type }) => type === 'convert')) return 'convert';
  if (operations.some(({ type }) => type === 'restore_conversion')) return 'restore';
  if (operations.some(({ type }) => type === 'remove_objects')) return 'remove';
  if (operations.every(({ type }) => type === 'put_object')) {
    const existingIds = new Set(before.objects.map(({ id }) => id));
    return operations.some((operation) => operation.type === 'put_object' && existingIds.has(operation.object.id)) ? 'update' : 'create';
  }
  return 'update';
}

function changedObjectIds(before: CanvasDocument, after: CanvasDocument) {
  const prior = new Map(before.objects.map((object) => [object.id, JSON.stringify(object)]));
  const next = new Map(after.objects.map((object) => [object.id, JSON.stringify(object)]));
  return [...new Set([...prior.keys(), ...next.keys()])].filter((id) => prior.get(id) !== next.get(id));
}

export function changedOrderIds(before: CanvasDocument, after: CanvasDocument) {
  const nextIds = new Set(after.objects.map(({ id }) => id));
  const priorOrder = before.objects.map(({ id }) => id).filter((id) => nextIds.has(id));
  const priorPosition = new Map(priorOrder.map((id, index) => [id, index]));
  const shared = after.objects.map(({ id }) => id).filter((id) => priorPosition.has(id));
  const positions = shared.map((id) => priorPosition.get(id)!);
  const prefixMax = new Array<number>(positions.length), suffixMin = new Array<number>(positions.length);
  for (let index = 0, maximum = -1; index < positions.length; index += 1) {
    prefixMax[index] = maximum;
    maximum = Math.max(maximum, positions[index]);
  }
  for (let index = positions.length - 1, minimum = positions.length; index >= 0; index -= 1) {
    suffixMin[index] = minimum;
    minimum = Math.min(minimum, positions[index]);
  }
  return shared.filter((_, index) => prefixMax[index] > positions[index] || suffixMin[index] < positions[index]);
}

export function drawRevision(document: CanvasDocument) {
  const source = JSON.stringify(document);
  let hash = 14695981039346656037n;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= BigInt(source.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * 1099511628211n);
  }
  return `draw-${hash.toString(36)}-${source.length.toString(36)}`;
}

function summary(controller: DrawController) {
  const state = controller.getState();
  const selected = compactIdList(state.selectedIds);
  return { objectCount: state.document.objects.length, selectedIds: selected.preview, selectedCount: selected.count, ...(selected.truncated ? { selectedIdsTruncated: true } : {}), tool: state.tool, canUndo: state.canUndo, canRedo: state.canRedo };
}

function compactIdList(ids: string[]) {
  return { preview: ids.slice(0, 50).map((id) => id.slice(0, 240)), count: ids.length, truncated: ids.length > 50 || ids.some((id) => id.length > 240) };
}

type NamedColor = (typeof DRAWING_PALETTE)[number]['id'];
function colorValue(value: unknown) {
  const named = DRAWING_PALETTE.find(({ id }) => id === value);
  if (!named) throw new Error(`color must be one of: ${DRAWING_PALETTE.map(({ id }) => id).join(', ')}.`);
  return named.value;
}

function identity(prefix: string) {
  return { id: `${prefix}-${crypto.randomUUID()}`, createdAt: new Date().toISOString() };
}

function visibleCenter(state: DrawState) {
  const surface = state.surface ?? { width: 1440, height: 900 };
  const { x, y, zoom } = state.document.viewport;
  return { x: (-x + surface.width / 2) / zoom, y: (-y + surface.height / 2) / zoom };
}

function asRecords(value: unknown, label: string, maximum = 50) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maximum || value.some((item) => !item || typeof item !== 'object' || Array.isArray(item))) throw new Error(`${label} must contain at most ${maximum} objects.`);
  return value as Record<string, unknown>[];
}

function requiredText(value: unknown, label: string) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required.`);
  return value.trim();
}

function requiredId(value: unknown, label: string) {
  if (typeof value !== 'string' || !value.length) throw new Error(`${label} is required.`);
  return value;
}

function localReference(value: unknown, label: string) {
  const reference = requiredText(value, label);
  if (reference.length > 120) throw new Error(`${label} must be at most 120 characters.`);
  return reference;
}

function finite(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function smoothPoints(points: Point[]) {
  if (points.length < 3) return points;
  const result: Point[] = [points[0]];
  for (let index = 0; index < points.length - 1; index += 1) {
    const current = points[index], next = points[index + 1];
    result.push({ x: current.x * .75 + next.x * .25, y: current.y * .75 + next.y * .25 });
    result.push({ x: current.x * .25 + next.x * .75, y: current.y * .25 + next.y * .75 });
  }
  result.push(points.at(-1)!);
  return result;
}

function semanticArrowPoints(start: Point, end: Point, curvature: number, looseness: number) {
  const dx = end.x - start.x, dy = end.y - start.y, distance = Math.hypot(dx, dy);
  const normal = { x: -dy / distance, y: dx / distance };
  const control = { x: (start.x + end.x) / 2 + normal.x * distance * curvature * .5, y: (start.y + end.y) / 2 + normal.y * distance * curvature * .5 };
  return Array.from({ length: 33 }, (_, index) => {
    const t = index / 32, inverse = 1 - t;
    const organic = Math.sin(t * Math.PI * 6) * Math.sin(t * Math.PI) * distance * .015 * looseness;
    return {
      x: inverse * inverse * start.x + 2 * inverse * t * control.x + t * t * end.x + normal.x * organic,
      y: inverse * inverse * start.y + 2 * inverse * t * control.y + t * t * end.y + normal.y * organic
    };
  });
}

function semanticArrowHead(points: Point[], weight: number, style: 'vee' | 'triangle' | 'barbed') {
  const end = points.at(-1)!, previous = points.at(-2)!;
  const angle = Math.atan2(end.y - previous.y, end.x - previous.x), length = Math.max(14, Math.min(64, weight * 5));
  const wing = .62;
  const left = { x: end.x - Math.cos(angle - wing) * length, y: end.y - Math.sin(angle - wing) * length };
  const right = { x: end.x - Math.cos(angle + wing) * length, y: end.y - Math.sin(angle + wing) * length };
  if (style === 'vee') return [left, end, right];
  if (style === 'triangle') return [left, end, right, left];
  const notch = { x: end.x - Math.cos(angle) * length * .55, y: end.y - Math.sin(angle) * length * .55 };
  return [left, end, right, notch, left];
}

function translated(object: CanvasObject, dx: number, dy: number): CanvasObject {
  const point = ({ x, y }: Point) => ({ x: x + dx, y: y + dy });
  if (object.kind === 'stroke') return { ...object, points: object.points.map(point) };
  if (object.kind === 'rectangle' || object.kind === 'ellipse' || object.kind === 'arrow') return { ...object, from: point(object.from), to: point(object.to) };
  if (object.kind === 'note' || object.kind === 'group') return { ...object, x: object.x + dx, y: object.y + dy };
  return object;
}

function descendants(document: CanvasDocument, ids: string[]) {
  const result = expandCompoundIds(document, ids), byId = new Map(document.objects.map((object) => [object.id, object]));
  const stack = [...result];
  while (stack.length) {
    const id = stack.pop()!;
    const object = byId.get(id);
    if (object?.kind !== 'group') continue;
    for (const childId of expandCompoundIds(document, object.childIds)) if (!result.has(childId)) { result.add(childId); stack.push(childId); }
  }
  return result;
}

function independentRoots(document: CanvasDocument, ids: string[]) {
  const byId = new Map(document.objects.map((object) => [object.id, object]));
  const seen = new Set<string>(), roots: string[] = [];
  for (const id of ids) {
    const object = byId.get(id), compound = expandCompoundIds(document, [id]);
    const root = compound.size > 1 ? object?.sourceIds?.find((candidate) => compound.has(candidate)) ?? id : id;
    if (!seen.has(root)) { seen.add(root); roots.push(root); }
  }
  return roots;
}

function estimatedTextWidth(value: string) {
  return Array.from(value).reduce((width, character) => width + (character.codePointAt(0)! > 255 ? 12 : 7), 0);
}

function segmentHitsBounds(start: Point, end: Point, bounds: { x: number; y: number; width: number; height: number }, padding: number) {
  const expanded = { x: bounds.x - padding, y: bounds.y - padding, width: bounds.width + padding * 2, height: bounds.height + padding * 2 };
  let minimum = 0, maximum = 1;
  for (const [origin, delta, low, high] of [[start.x, end.x - start.x, expanded.x, expanded.x + expanded.width], [start.y, end.y - start.y, expanded.y, expanded.y + expanded.height]] as const) {
    if (delta === 0) { if (origin < low || origin > high) return false; continue; }
    const first = (low - origin) / delta, second = (high - origin) / delta;
    minimum = Math.max(minimum, Math.min(first, second)); maximum = Math.min(maximum, Math.max(first, second));
    if (minimum > maximum) return false;
  }
  return true;
}

function connectorMarkerBounds(start: Point, end: Point) {
  const distance = Math.hypot(end.x - start.x, end.y - start.y), unit = distance ? { x: (end.x - start.x) / distance, y: (end.y - start.y) / distance } : { x: 1, y: 0 }, normal = { x: -unit.y, y: unit.x };
  const points = [{ x: end.x + unit.x * 2, y: end.y + unit.y * 2 }, { x: end.x - unit.x * 18 + normal.x * 7, y: end.y - unit.y * 18 + normal.y * 7 }, { x: end.x - unit.x * 18 - normal.x * 7, y: end.y - unit.y * 18 - normal.y * 7 }];
  const xs = points.map(({ x }) => x), ys = points.map(({ y }) => y), x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function connectorPaintHitsBounds(start: Point, end: Point, bounds: { x: number; y: number; width: number; height: number }) {
  const marker = connectorMarkerBounds(start, end);
  return segmentHitsBounds(start, end, bounds, 4) || (marker.x < bounds.x + bounds.width && marker.x + marker.width > bounds.x && marker.y < bounds.y + bounds.height && marker.y + marker.height > bounds.y);
}

type ConnectorRoute = { key: string; ids: Set<string>; segments: Array<{ start: Point; end: Point }>; minX: number; maxX: number; minY: number; maxY: number; fallbackTop: number };
type ConnectorRouteNode = { minX: number; maxX: number; minY: number; maxY: number; routes?: ConnectorRoute[]; left?: ConnectorRouteNode; right?: ConnectorRouteNode };

function connectorRouteIndex(segments: Array<{ id: string; start: Point; end: Point }>) {
  const pointKey = (point: Point) => `${Object.is(point.x, -0) ? 0 : point.x},${Object.is(point.y, -0) ? 0 : point.y}`;
  const grouped = new Map<string, ConnectorRoute>(), keyById = new Map<string, string>();
  for (const segment of segments) {
    const endpoints = [pointKey(segment.start), pointKey(segment.end)].sort(), key = `${endpoints[0]}|${endpoints[1]}`;
    keyById.set(segment.id, key);
    const existing = grouped.get(key);
    const marker = connectorMarkerBounds(segment.start, segment.end);
    if (existing) {
      existing.ids.add(segment.id);
      if (!existing.segments.some(({ start, end }) => start.x === segment.start.x && start.y === segment.start.y && end.x === segment.end.x && end.y === segment.end.y)) existing.segments.push({ start: segment.start, end: segment.end });
      existing.minX = Math.min(existing.minX, segment.start.x - 4, segment.end.x - 4, marker.x);
      existing.maxX = Math.max(existing.maxX, segment.start.x + 4, segment.end.x + 4, marker.x + marker.width);
      existing.minY = Math.min(existing.minY, segment.start.y - 4, segment.end.y - 4, marker.y);
      existing.maxY = Math.max(existing.maxY, segment.start.y + 4, segment.end.y + 4, marker.y + marker.height);
      existing.fallbackTop = Math.min(existing.fallbackTop, Math.min(segment.start.y - 4, segment.end.y - 4, marker.y) - 16);
      continue;
    }
    grouped.set(key, {
      key, ids: new Set([segment.id]), segments: [{ start: segment.start, end: segment.end }],
      minX: Math.min(segment.start.x - 4, segment.end.x - 4, marker.x), maxX: Math.max(segment.start.x + 4, segment.end.x + 4, marker.x + marker.width),
      minY: Math.min(segment.start.y, segment.end.y, marker.y) - 4,
      maxY: Math.max(segment.start.y, segment.end.y, marker.y + marker.height) + 4,
      fallbackTop: Math.min(segment.start.y - 4, segment.end.y - 4, marker.y) - 16
    });
  }
  const routes = [...grouped.values()];
  const build = (items: ConnectorRoute[]): ConnectorRouteNode | undefined => {
    if (!items.length) return undefined;
    let minX = Number.POSITIVE_INFINITY, maxX = Number.NEGATIVE_INFINITY, minY = Number.POSITIVE_INFINITY, maxY = Number.NEGATIVE_INFINITY;
    for (const route of items) { minX = Math.min(minX, route.minX); maxX = Math.max(maxX, route.maxX); minY = Math.min(minY, route.minY); maxY = Math.max(maxY, route.maxY); }
    const node = { minX, maxX, minY, maxY };
    if (items.length <= 8) return { ...node, routes: items };
    const horizontal = maxX - minX >= maxY - minY, sorted = [...items].sort((a, b) => horizontal ? a.minX + a.maxX - b.minX - b.maxX : a.minY + a.maxY - b.minY - b.maxY);
    const middle = Math.ceil(sorted.length / 2);
    return { ...node, left: build(sorted.slice(0, middle)), right: build(sorted.slice(middle)) };
  };
  const tree = build(routes), fallback = [...routes].sort((a, b) => a.fallbackTop - b.fallbackTop || a.key.localeCompare(b.key)).slice(0, 2);
  const query = (bounds: { x: number; y: number; width: number; height: number }) => {
    if (!tree) return [];
    const matches: ConnectorRoute[] = [], stack = [tree];
    while (stack.length) {
      const node = stack.pop()!;
      if (node.maxX < bounds.x || node.minX > bounds.x + bounds.width || node.maxY < bounds.y || node.minY > bounds.y + bounds.height) continue;
      if (node.routes) matches.push(...node.routes);
      else { if (node.left) stack.push(node.left); if (node.right) stack.push(node.right); }
    }
    return matches;
  };
  return { keyById, query, fallback };
}

function stackedLabelY(index: Map<string, number>, x: number, baseY: number, width: number, blocked?: (bounds: { x: number; y: number; width: number; height: number }) => boolean, blockedFallbackTop?: number) {
  const firstCell = Math.floor((x - width / 2) / 32), lastCell = Math.floor((x + width / 2) / 32), band = Math.floor(baseY / 16);
  let top = baseY - 12;
  for (let cell = firstCell; cell <= lastCell; cell += 1) for (let offset = -1; offset <= 1; offset += 1) {
    const occupiedTop = index.get(`stack:${cell}:${band + offset}`);
    if (occupiedTop !== undefined) top = Math.min(top, occupiedTop - 20);
  }
  let blockedAttempts = 0, usedFallback = false;
  while (true) {
    let occupiedTop: number | undefined;
    const firstBand = Math.floor(top / 16), lastBand = Math.floor((top + 16) / 16);
    for (let cell = firstCell; cell <= lastCell; cell += 1) for (let paintedBand = firstBand; paintedBand <= lastBand; paintedBand += 1) {
      const candidate = index.get(`paint:${cell}:${paintedBand}`);
      if (candidate !== undefined && top + 20 > candidate) occupiedTop = occupiedTop === undefined ? candidate : Math.min(occupiedTop, candidate);
    }
    if (occupiedTop !== undefined) { top = Math.min(top, occupiedTop - 20); continue; }
    if (blocked?.({ x: x - width / 2, y: top, width, height: 16 })) {
      if (blockedAttempts < 128) { top -= 20; blockedAttempts += 1; continue; }
      if (!usedFallback && blockedFallbackTop !== undefined) { top = Math.min(top - 20, blockedFallbackTop); usedFallback = true; continue; }
    }
    break;
  }
  for (let cell = firstCell; cell <= lastCell; cell += 1) {
    const stackKey = `stack:${cell}:${band}`, stackTop = index.get(stackKey);
    index.set(stackKey, stackTop === undefined ? top : Math.min(stackTop, top));
    for (let paintedBand = Math.floor(top / 16); paintedBand <= Math.floor((top + 16) / 16); paintedBand += 1) {
      const paintKey = `paint:${cell}:${paintedBand}`, paintTop = index.get(paintKey);
      index.set(paintKey, paintTop === undefined ? top : Math.min(paintTop, top));
    }
  }
  return top + 12;
}

export function connectorLabelLayout(objects: CanvasObject[]) {
  const resolveConnector = createConnectorResolver(objects);
  const occupiedSlots = new Map<string, number>(), result = new Map<string, { x: number; y: number; width: number; height: number }>();
  const connectors = objects.filter((object): object is Extract<CanvasObject, { kind: 'connector' }> => object.kind === 'connector').sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const segments = connectors.flatMap((connector) => { const route = resolveConnector(connector); return route ? [{ id: connector.id, start: route.a, end: route.b }] : []; });
  const routes = connectorRouteIndex(segments);
  for (const connector of connectors.filter(({ label }) => Boolean(label))) {
    const route = resolveConnector(connector);
    if (!route) continue;
    const { a, b } = route;
    const width = estimatedTextWidth(connector.label) + 5, x = (a.x + b.x) / 2;
    const routeKey = routes.keyById.get(connector.id);
    const fallbackTop = routes.fallback.find(({ key }) => key !== routeKey)?.fallbackTop;
    const baseY = (a.y + b.y) / 2 - 10, y = stackedLabelY(occupiedSlots, x, baseY, width, (bounds) => routes.query(bounds).some((route) => route.key !== routeKey && route.segments.some((segment) => connectorPaintHitsBounds(segment.start, segment.end, bounds))), fallbackTop);
    result.set(connector.id, { x, y, width, height: 16 });
  }
  return result;
}

function paintedLayoutBounds(objects: CanvasObject[], allObjects: CanvasObject[], labels: ReturnType<typeof connectorLabelLayout>, externalPadding = 0) {
  const bounds = objectBounds(objects, allObjects);
  let minX = bounds.x, minY = bounds.y, maxX = bounds.x + bounds.width, maxY = bounds.y + bounds.height;
  for (const object of objects) {
    if (object.kind === 'group') maxX = Math.max(maxX, object.x + 12 + estimatedTextWidth(object.label));
    if (object.kind !== 'connector' || !object.label) continue;
    const label = labels.get(object.id);
    if (!label) continue;
    minX = Math.min(minX, label.x - label.width / 2); maxX = Math.max(maxX, label.x + label.width / 2);
    minY = Math.min(minY, label.y - 12); maxY = Math.max(maxY, label.y + 4);
  }
  const paintPadding = Math.max(0, ...objects.map((object) => {
    if (object.kind === 'stroke') return object.width / 2;
    if (object.kind === 'arrow') return 19;
    if (object.kind === 'connector') return 19;
    if (object.kind === 'rectangle' || object.kind === 'ellipse' || object.kind === 'group') return 1;
    if (object.kind === 'note') return .5;
    return 0;
  }));
  const padding = paintPadding + externalPadding;
  return { x: minX - padding, y: minY - padding, width: maxX - minX + padding * 2, height: maxY - minY + padding * 2 };
}

function graphLayoutTargets(document: CanvasDocument, rootIds: string[], mode: 'flow' | 'hierarchy' | 'loop' | 'orbit' | 'swimlane', gap: number, laneById: Map<string, string>, orientation?: 'horizontal' | 'vertical') {
  const roots = [...rootIds].sort();
  const labels = connectorLabelLayout(document.objects);
  const rootByMember = new Map<string, string>();
  for (const root of roots) for (const id of descendants(document, [root])) rootByMember.set(id, root);
  const baseRootBounds = new Map(roots.map((id) => {
    const moving = descendants(document, [id]);
    return [id, paintedLayoutBounds(document.objects.filter((object) => moving.has(object.id)), document.objects, labels)] as const;
  }));
  const byId = new Map(document.objects.map((object) => [object.id, object]));
  const resolveCenter = createObjectCenterResolver(document.objects);
  const externalPadding = new Map(roots.map((id) => [id, 0]));
  for (const connector of document.objects) {
    if (connector.kind !== 'connector' || !connector.label) continue;
    const from = rootByMember.get(connector.fromId), to = rootByMember.get(connector.toId);
    if (!from || !to || from === to) continue;
    const labelPadding = (estimatedTextWidth(connector.label) + 5 + gap) / 2;
    for (const [rootId, endpointId] of [[from, connector.fromId], [to, connector.toId]] as const) {
      const endpoint = byId.get(endpointId), bounds = baseRootBounds.get(rootId)!;
      if (!endpoint) continue;
      const center = resolveCenter(endpoint);
      const endpointOffset = Math.max(center.x - bounds.x, bounds.x + bounds.width - center.x, center.y - bounds.y, bounds.y + bounds.height - center.y);
      externalPadding.set(rootId, Math.max(externalPadding.get(rootId)!, labelPadding + endpointOffset));
    }
  }
  const rootBounds = new Map(roots.map((id) => {
    const moving = descendants(document, [id]);
    return [id, paintedLayoutBounds(document.objects.filter((object) => moving.has(object.id)), document.objects, labels, externalPadding.get(id))] as const;
  }));
  const width = Math.max(...[...rootBounds.values()].map((bounds) => bounds.width)), height = Math.max(...[...rootBounds.values()].map((bounds) => bounds.height));
  const anchor = { x: Math.min(...[...rootBounds.values()].map(({ x }) => x)), y: Math.min(...[...rootBounds.values()].map(({ y }) => y)) };
  const targets = new Map<string, Point>();
  const positionedBaseBounds = (id: string) => {
    const target = targets.get(id)!, expanded = rootBounds.get(id)!, base = baseRootBounds.get(id)!;
    return { x: target.x + base.x - expanded.x, y: target.y + base.y - expanded.y, width: base.width, height: base.height };
  };
  const positionedCenter = (rootId: string, object: CanvasObject) => {
    const center = resolveCenter(object), target = targets.get(rootId)!, bounds = rootBounds.get(rootId)!;
    return { x: center.x + target.x - bounds.x, y: center.y + target.y - bounds.y };
  };
  const layoutCenterCache = new Map<string, { root?: string; center: Point }>();
  const rebuildLayoutCenters = () => {
    layoutCenterCache.clear();
    const queue: string[] = [];
    for (const object of document.objects) {
      const root = rootByMember.get(object.id);
      if (root && targets.has(root)) layoutCenterCache.set(object.id, { root, center: positionedCenter(root, object) });
      else if (object.kind !== 'connector') layoutCenterCache.set(object.id, { root, center: resolveCenter(object) });
      if (layoutCenterCache.has(object.id)) queue.push(object.id);
    }
    for (let index = 0; index < queue.length; index += 1) for (const connectorId of dependentConnectors.get(queue[index]) ?? []) {
      if (layoutCenterCache.has(connectorId)) continue;
      const connector = byId.get(connectorId);
      if (connector?.kind !== 'connector') continue;
      const start = layoutCenterCache.get(connector.fromId), end = layoutCenterCache.get(connector.toId);
      if (!start || !end) continue;
      layoutCenterCache.set(connectorId, { root: rootByMember.get(connectorId), center: { x: (start.center.x + end.center.x) / 2, y: (start.center.y + end.center.y) / 2 } });
      queue.push(connectorId);
    }
    for (const object of document.objects) if (!layoutCenterCache.has(object.id)) layoutCenterCache.set(object.id, { root: rootByMember.get(object.id), center: resolveCenter(object) });
  };
  const layoutCenter = (object: CanvasObject): { root?: string; center: Point } => { if (!layoutCenterCache.size) rebuildLayoutCenters(); return layoutCenterCache.get(object.id)!; };
  const rootsByObject = new Map(document.objects.map((object) => [object.id, new Set(rootByMember.has(object.id) ? [rootByMember.get(object.id)!] : [])]));
  const dependentConnectors = new Map<string, string[]>();
  for (const object of document.objects) {
    if (object.kind !== 'connector' || rootByMember.has(object.id)) continue;
    for (const endpointId of [object.fromId, object.toId]) { const bucket = dependentConnectors.get(endpointId) ?? []; bucket.push(object.id); dependentConnectors.set(endpointId, bucket); }
  }
  const pendingRootPropagation = [...rootsByObject].filter(([, objectRoots]) => objectRoots.size).map(([id]) => id);
  for (let index = 0; index < pendingRootPropagation.length; index += 1) {
    const sourceId = pendingRootPropagation[index], sourceRoots = rootsByObject.get(sourceId)!;
    for (const connectorId of dependentConnectors.get(sourceId) ?? []) {
      const connectorRoots = rootsByObject.get(connectorId)!;
      let changed = false;
      for (const root of sourceRoots) if (!connectorRoots.has(root)) { connectorRoots.add(root); changed = true; }
      if (changed) pendingRootPropagation.push(connectorId);
    }
  }
  const layoutRoots = (object: CanvasObject) => rootsByObject.get(object.id) ?? new Set<string>();
  const sameEndpointRoot = (fromRoots: Set<string>, toRoots: Set<string>) => fromRoots.size === 1 && toRoots.size === 1 && [...fromRoots][0] === [...toRoots][0];
  const adjacency = new Map(roots.map((id) => [id, new Set<string>()]));
  for (const connector of document.objects) {
    if (connector.kind !== 'connector') continue;
    const fromObject = byId.get(connector.fromId), toObject = byId.get(connector.toId);
    if (!fromObject || !toObject) continue;
    for (const from of layoutRoots(fromObject)) for (const to of layoutRoots(toObject)) if (from !== to) adjacency.get(from)!.add(to);
  }
  const intersects = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  const containsPoint = (bounds: { x: number; y: number; width: number; height: number }, point: Point) => point.x >= bounds.x && point.x <= bounds.x + bounds.width && point.y >= bounds.y && point.y <= bounds.y + bounds.height;
  const separatedByGap = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) => a.x + a.width + gap <= b.x || b.x + b.width + gap <= a.x || a.y + a.height + gap <= b.y || b.y + b.height + gap <= a.y;
  const segmentIntersects = (start: Point, end: Point, bounds: { x: number; y: number; width: number; height: number }) => segmentHitsBounds(start, end, bounds, gap + 19);
  const connectors = document.objects.filter((object): object is Extract<CanvasObject, { kind: 'connector' }> => object.kind === 'connector').sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const positionedLabels = () => {
    const positionedConnector = createConnectorResolver(document.objects, object => layoutCenter(object).center);
    const occupied = new Map<string, number>(), labels = new Map<string, { x: number; y: number; width: number; height: number }>();
    const segments = connectors.flatMap((connector) => {
      const fromObject = byId.get(connector.fromId), toObject = byId.get(connector.toId);
      if (!fromObject || !toObject) return [];
      const route = positionedConnector(connector);
      return route ? [{ id: connector.id, start: route.a, end: route.b }] : [];
    });
    const routes = connectorRouteIndex(segments);
    for (const connector of connectors) {
      if (!connector.label) continue;
      const from = rootByMember.get(connector.fromId), to = rootByMember.get(connector.toId), fromObject = byId.get(connector.fromId), toObject = byId.get(connector.toId);
      if (!fromObject || !toObject) continue;
      const endpointRoots = new Set([...layoutRoots(fromObject), ...layoutRoots(toObject)]);
      if (!endpointRoots.size) continue;
      const route = positionedConnector(connector);
      if (!route) continue;
      const start = route.a, end = route.b, width = estimatedTextWidth(connector.label) + 5, x = (start.x + end.x) / 2;
      const routeKey = routes.keyById.get(connector.id), fallbackTop = routes.fallback.find(({ key }) => key !== routeKey)?.fallbackTop;
      const baseY = (start.y + end.y) / 2 - 10, y = stackedLabelY(occupied, x, baseY, width, (bounds) => routes.query(bounds).some((route) => route.key !== routeKey && route.segments.some((segment) => connectorPaintHitsBounds(segment.start, segment.end, bounds))), fallbackTop);
      labels.set(connector.id, { x: x - width / 2, y: y - 12, width, height: 16 });
    }
    return labels;
  };
  const relocate = (id: string, axis: 'x' | 'y') => {
    for (let attempt = 0; attempt <= roots.length; attempt += 1) {
      const target = targets.get(id)!;
      targets.set(id, axis === 'x' ? { x: target.x + width + gap, y: target.y } : { x: target.x, y: target.y + height + gap });
      layoutCenterCache.clear();
      const candidate = positionedBaseBounds(id);
      if (!roots.some((other) => other !== id && !separatedByGap(candidate, positionedBaseBounds(other)))) return;
    }
    throw new Error('Layout could not relocate a connector obstruction.');
  };
  const routeConnectorShafts = (axis: 'x' | 'y', preservedRoot?: string, global = false) => {
    const preservedAxes = new Map(connectors.map((connector) => {
      const from = rootByMember.get(connector.fromId), to = rootByMember.get(connector.toId), fromObject = byId.get(connector.fromId), toObject = byId.get(connector.toId);
      if ((!from && !to) || !fromObject || !toObject) return [connector.id, axis] as const;
      const start = layoutCenter(fromObject).center, end = layoutCenter(toObject).center;
      return [connector.id, Math.abs(end.x - start.x) < Math.abs(end.y - start.y) ? 'x' : 'y'] as const;
    }));
    if (!global) {
      for (const connector of connectors) {
        const from = rootByMember.get(connector.fromId), to = rootByMember.get(connector.toId), fromObject = byId.get(connector.fromId), toObject = byId.get(connector.toId);
        if (!fromObject || !toObject) continue;
        const fromRoots = layoutRoots(fromObject), toRoots = layoutRoots(toObject), endpointRoots = new Set([...fromRoots, ...toRoots]);
        if (!endpointRoots.size || (from && from === to) || sameEndpointRoot(fromRoots, toRoots)) continue;
        let cleared = false;
        for (let attempt = 0; attempt <= roots.length; attempt += 1) {
          const start = layoutCenter(fromObject).center, end = layoutCenter(toObject).center, conflict = roots.find((id) => {
            if (id === from || id === to) return false;
            const bounds = positionedBaseBounds(id);
            return endpointRoots.has(id) ? !containsPoint(bounds, start) && !containsPoint(bounds, end) && segmentHitsBounds(start, end, bounds, 0) : segmentIntersects(start, end, bounds);
          });
          if (!conflict) { cleared = true; break; }
          const alternate = to === preservedRoot ? from : from === preservedRoot ? to : (to ?? from), movingId = conflict === preservedRoot && alternate ? alternate : conflict;
          const opposite = fromRoots.has(conflict) ? [...toRoots][0] : toRoots.has(conflict) ? [...fromRoots][0] : undefined;
          const movingAxis = preservedAxes.get(connector.id)!, oppositeObject = fromRoots.has(conflict) ? toObject : toRoots.has(conflict) ? fromObject : undefined;
          relocate(oppositeObject?.kind === 'connector' ? conflict : (opposite ?? movingId), movingAxis);
        }
        if (!cleared) throw new Error('Layout could not clear every connector-shaft obstruction.');
      }
      return;
    }
    for (let pass = 0; pass < 128; pass += 1) {
      let moved = false;
      for (const connector of connectors) {
        const from = rootByMember.get(connector.fromId), to = rootByMember.get(connector.toId), fromObject = byId.get(connector.fromId), toObject = byId.get(connector.toId);
        if (!fromObject || !toObject) continue;
        const fromRoots = layoutRoots(fromObject), toRoots = layoutRoots(toObject), endpointRoots = new Set([...fromRoots, ...toRoots]);
        if (!endpointRoots.size || (from && from === to) || sameEndpointRoot(fromRoots, toRoots)) continue;
        const start = layoutCenter(fromObject).center, end = layoutCenter(toObject).center, conflict = roots.find((id) => {
          if (id === from || id === to) return false;
          const bounds = positionedBaseBounds(id);
          return endpointRoots.has(id) ? !containsPoint(bounds, start) && !containsPoint(bounds, end) && segmentHitsBounds(start, end, bounds, 0) : segmentIntersects(start, end, bounds);
        });
        if (!conflict) continue;
        const preservedConflict = conflict === preservedRoot;
        const alternate = to === preservedRoot ? from : from === preservedRoot ? to : (to ?? from), movingId = preservedConflict && alternate ? alternate : conflict;
        const movingAxis = preservedAxes.get(connector.id)!;
        const opposite = fromRoots.has(conflict) ? [...toRoots][0] : toRoots.has(conflict) ? [...fromRoots][0] : undefined;
        const oppositeObject = fromRoots.has(conflict) ? toObject : toRoots.has(conflict) ? fromObject : undefined;
        relocate(oppositeObject?.kind === 'connector' ? conflict : (opposite ?? movingId), movingAxis);
        moved = true;
        break;
      }
      if (!moved) return;
    }
    throw new Error('Layout could not converge while routing connector shafts.');
  };
  const routeConnectors = (axis: 'x' | 'y', preservedRoot?: string) => {
    for (let pass = 0; pass < 128; pass += 1) {
      let move: { id: string } | undefined;
      const labels = positionedLabels();
      for (const connector of connectors) {
        const from = rootByMember.get(connector.fromId), to = rootByMember.get(connector.toId), fromObject = byId.get(connector.fromId), toObject = byId.get(connector.toId);
        if (!fromObject || !toObject) continue;
        const fromRoots = layoutRoots(fromObject), toRoots = layoutRoots(toObject), endpointRoots = new Set([...fromRoots, ...toRoots]);
        if (!endpointRoots.size) continue;
        const labelBounds = labels.get(connector.id);
        if (!labelBounds) continue;
        const internalRoot = sameEndpointRoot(fromRoots, toRoots) ? [...fromRoots][0] : undefined;
        const labelConflict = labelBounds && roots.find((id) => (from !== to || id !== from) && id !== internalRoot && intersects(positionedBaseBounds(id), { x: labelBounds!.x - gap, y: labelBounds!.y - gap, width: labelBounds!.width + gap * 2, height: labelBounds!.height + gap * 2 }));
        const conflict = labelConflict;
        if (!conflict) continue;
        const transitiveOpposite = fromRoots.has(conflict) ? [...toRoots][0] : toRoots.has(conflict) ? [...fromRoots][0] : undefined;
        const id = transitiveOpposite ?? (conflict === from ? (to ?? from) : conflict === to ? (from ?? to) : conflict === preservedRoot ? (from && from !== preservedRoot ? from : to && to !== preservedRoot ? to : conflict) : conflict);
        move = { id };
        break;
      }
      if (!move) return;
      relocate(move.id, axis);
    }
    throw new Error('Layout could not converge while routing connectors.');
  };
  const settleConnectorRouting = (axis: 'x' | 'y', preservedRoot?: string, globalShafts = true) => {
    for (let pass = 0; pass < 16; pass += 1) {
      const before = roots.map((id) => ({ ...targets.get(id)! }));
      routeConnectorShafts(axis, preservedRoot, globalShafts);
      routeConnectors(axis, preservedRoot);
      if (roots.every((id, index) => targets.get(id)!.x === before[index].x && targets.get(id)!.y === before[index].y)) return;
    }
    throw new Error('Layout could not jointly converge connector shafts and labels.');
  };
  if (mode === 'loop' || mode === 'orbit') {
    const orbiting = mode === 'orbit' ? roots.slice(1) : roots;
    const hubBounds = rootBounds.get(roots[0])!;
    if (mode === 'orbit') targets.set(roots[0], { x: hubBounds.x, y: hubBounds.y });
    if (mode === 'loop' && orbiting.length === 1) { targets.set(orbiting[0], anchor); return { targets, bounds: rootBounds, layerCount: 1, laneCount: 0 }; }
    const diameter = Math.max(width, height) + gap;
    let radius = diameter;
    const separated = () => {
      const ids = [...targets.keys()];
      for (let first = 0; first < ids.length; first += 1) for (let second = first + 1; second < ids.length; second += 1) {
        const a = targets.get(ids[first])!, b = targets.get(ids[second])!, aBounds = rootBounds.get(ids[first])!, bBounds = rootBounds.get(ids[second])!;
        if (!(a.x + aBounds.width + gap <= b.x || b.x + bBounds.width + gap <= a.x || a.y + aBounds.height + gap <= b.y || b.y + bBounds.height + gap <= a.y)) return false;
      }
      return true;
    };
    const shaftsClear = () => connectors.every((connector) => {
      const fromObject = byId.get(connector.fromId), toObject = byId.get(connector.toId);
      if (!fromObject || !toObject) return true;
      const fromRoots = layoutRoots(fromObject), toRoots = layoutRoots(toObject), endpointRoots = new Set([...fromRoots, ...toRoots]);
      if (!endpointRoots.size || sameEndpointRoot(fromRoots, toRoots)) return true;
      const start = layoutCenter(fromObject).center, end = layoutCenter(toObject).center;
      return !roots.some((id) => {
        const bounds = positionedBaseBounds(id);
        if (endpointRoots.has(id) && (containsPoint(bounds, start) || containsPoint(bounds, end))) return false;
        return endpointRoots.has(id) ? segmentHitsBounds(start, end, bounds, 0) : segmentIntersects(start, end, bounds);
      });
    });
    for (let attempt = 0; attempt < 32; attempt += 1) {
      if (mode === 'orbit') targets.set(roots[0], { x: hubBounds.x, y: hubBounds.y }); else targets.clear();
      const center = mode === 'orbit'
        ? { x: hubBounds.x + hubBounds.width / 2, y: hubBounds.y + hubBounds.height / 2 }
        : { x: anchor.x + radius + width / 2, y: anchor.y + radius + height / 2 };
      orbiting.forEach((id, index) => {
        const angle = -Math.PI / 2 + index * Math.PI * 2 / Math.max(1, orbiting.length), bounds = rootBounds.get(id)!;
        targets.set(id, { x: center.x + Math.cos(angle) * radius - bounds.width / 2, y: center.y + Math.sin(angle) * radius - bounds.height / 2 });
      });
      layoutCenterCache.clear();
      if (separated() && (shaftsClear() || attempt === 31)) break;
      radius *= 1.25;
      if (attempt === 31) throw new Error('Circular layout could not satisfy bounded object clearance.');
    }
    settleConnectorRouting('y', mode === 'orbit' ? roots[0] : undefined);
    return { targets, bounds: rootBounds, layerCount: mode === 'orbit' ? 2 : 1, laneCount: 0 };
  }
  if (mode === 'swimlane') {
    const lanes = [...new Set(roots.map((id) => laneById.get(id) ?? 'Unassigned'))].sort();
    for (const [laneIndex, lane] of lanes.entries()) {
      roots.filter((id) => (laneById.get(id) ?? 'Unassigned') === lane).forEach((id, itemIndex) => targets.set(id, orientation === 'vertical'
        ? { x: anchor.x + itemIndex * (width + gap), y: anchor.y + laneIndex * (height + gap * 2) }
        : { x: anchor.x + laneIndex * (width + gap * 2), y: anchor.y + itemIndex * (height + gap) }));
    }
    settleConnectorRouting(orientation === 'vertical' ? 'x' : 'y', undefined, false);
    return { targets, bounds: rootBounds, layerCount: 0, laneCount: lanes.length };
  }
  const reverse = new Map(roots.map((id) => [id, new Set<string>()]));
  for (const [from, toIds] of adjacency) for (const to of toIds) reverse.get(to)!.add(from);
  const visited = new Set<string>(), order: string[] = [];
  const visit = (id: string) => { if (visited.has(id)) return; visited.add(id); [...adjacency.get(id)!].sort().forEach(visit); order.push(id); };
  roots.forEach(visit);
  const assigned = new Set<string>(), components: string[][] = [];
  const collect = (id: string, component: string[]) => { if (assigned.has(id)) return; assigned.add(id); component.push(id); [...reverse.get(id)!].sort().forEach((next) => collect(next, component)); };
  [...order].reverse().forEach((id) => { if (assigned.has(id)) return; const component: string[] = []; collect(id, component); components.push(component.sort()); });
  components.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  const componentById = new Map<string, number>();
  components.forEach((component, index) => component.forEach((id) => componentById.set(id, index)));
  const incoming = components.map(() => new Set<number>()), outgoing = components.map(() => new Set<number>());
  for (const [from, toIds] of adjacency) for (const to of toIds) {
    const source = componentById.get(from)!, target = componentById.get(to)!;
    if (source !== target) { outgoing[source].add(target); incoming[target].add(source); }
  }
  const levels = components.map(() => 0), queue = components.map((_, index) => index).filter((index) => incoming[index].size === 0).sort((a, b) => components[a][0] < components[b][0] ? -1 : components[a][0] > components[b][0] ? 1 : 0);
  const pendingIncoming = incoming.map((entries) => new Set(entries));
  while (queue.length) {
    const source = queue.shift()!;
    for (const target of [...outgoing[source]].sort((a, b) => components[a][0] < components[b][0] ? -1 : components[a][0] > components[b][0] ? 1 : 0)) {
      levels[target] = Math.max(levels[target], levels[source] + 1);
      pendingIncoming[target].delete(source);
      if (!pendingIncoming[target].size) { queue.push(target); queue.sort((a, b) => components[a][0] < components[b][0] ? -1 : components[a][0] > components[b][0] ? 1 : 0); }
    }
  }
  const idsByLevel = new Map<number, string[]>();
  components.forEach((component, index) => { const bucket = idsByLevel.get(levels[index]) ?? []; bucket.push(...component); idsByLevel.set(levels[index], bucket.sort()); });
  const vertical = orientation ? orientation === 'vertical' : mode === 'hierarchy';
  const undirected = new Map(roots.map((id) => [id, new Set<string>()]));
  for (const [from, toIds] of adjacency) for (const to of toIds) { undirected.get(from)!.add(to); undirected.get(to)!.add(from); }
  const weaklyAssigned = new Set<string>(), weakComponents: string[][] = [];
  for (const root of roots) {
    if (weaklyAssigned.has(root)) continue;
    const component: string[] = [], pending = [root];
    while (pending.length) {
      const id = pending.pop()!;
      if (weaklyAssigned.has(id)) continue;
      weaklyAssigned.add(id); component.push(id);
      pending.push(...[...undirected.get(id)!].sort().reverse());
    }
    weakComponents.push(component.sort());
  }
  let bandOffset = 0;
  for (const component of weakComponents) {
    const componentLevels = new Map<number, string[]>();
    for (const id of component) {
      const level = levels[componentById.get(id)!], bucket = componentLevels.get(level) ?? [];
      bucket.push(id); componentLevels.set(level, bucket.sort());
    }
    for (const [level, ids] of componentLevels) ids.forEach((id, index) => targets.set(id, !vertical
      ? { x: anchor.x + level * (width + gap), y: anchor.y + (bandOffset + index) * (height + gap) }
      : { x: anchor.x + (bandOffset + index) * (width + gap), y: anchor.y + level * (height + gap) }));
    bandOffset += Math.max(...[...componentLevels.values()].map((ids) => ids.length)) + 1;
  }
  for (const component of weakComponents) {
    const componentSet = new Set(component);
    const componentLevels = new Map<number, string[]>();
    for (const id of component) { const level = levels[componentById.get(id)!], bucket = componentLevels.get(level) ?? []; bucket.push(id); componentLevels.set(level, bucket); }
    for (const [level, ids] of [...componentLevels].sort(([a], [b]) => a - b)) {
      if (level === 0) continue;
      const entries = ids.map((id) => {
        const bounds = positionedBaseBounds(id), current = vertical ? bounds.x + bounds.width / 2 : bounds.y + bounds.height / 2;
        const predecessors = [...reverse.get(id)!].filter((candidate) => componentSet.has(candidate));
        const predecessorCenters = predecessors.map((candidate) => { const candidateBounds = positionedBaseBounds(candidate); return vertical ? candidateBounds.x + candidateBounds.width / 2 : candidateBounds.y + candidateBounds.height / 2; });
        return { id, current, desired: predecessorCenters.length ? predecessorCenters.reduce((sum, value) => sum + value, 0) / predecessorCenters.length : current };
      }).sort((a, b) => a.desired - b.desired || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const step = (vertical ? width : height) + gap, packed = entries.map(({ desired }, index) => index ? Math.max(desired, entries[index - 1].desired) : desired);
      for (let index = 1; index < packed.length; index += 1) packed[index] = Math.max(packed[index], packed[index - 1] + step);
      const shift = entries.reduce((sum, entry) => sum + entry.desired, 0) / entries.length - packed.reduce((sum, value) => sum + value, 0) / packed.length;
      entries.forEach((entry, index) => { const target = targets.get(entry.id)!, delta = packed[index] + shift - entry.current; targets.set(entry.id, vertical ? { x: target.x + delta, y: target.y } : { x: target.x, y: target.y + delta }); });
    }
  }
  settleConnectorRouting(vertical ? 'x' : 'y');
  return { targets, bounds: rootBounds, layerCount: idsByLevel.size, laneCount: 0 };
}

function boundsDependenciesAvailable(objects: CanvasObject[], allObjects: CanvasObject[]) {
  const byId = new Map(allObjects.map((object) => [object.id, object])), visited = new Set<string>();
  const stack = objects.map(({ id }) => id);
  while (stack.length) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    const object = byId.get(id);
    if (!object) return false;
    visited.add(id);
    if (object.kind === 'connector') stack.push(object.fromId, object.toId);
  }
  return true;
}

function assertMovableConnectorEndpoints(objects: CanvasObject[], moving: Set<string>) {
  const stranded = objects.find((object) => object.kind === 'connector' && moving.has(object.id) && (!moving.has(object.fromId) || !moving.has(object.toId)));
  if (stranded) throw new Error(`Group movement requires connector endpoints to be included with ${stranded.id}.`);
}

function assertRevision(controller: DrawController, expected: unknown) {
  const current = drawRevision(controller.getState().document);
  if (typeof expected === 'string' && expected !== current) throw new Error(`Canvas revision is stale. Inspect again and retry with revision ${current}.`);
}

function boundProjectionStrings(value: unknown, state: { truncated: boolean }): unknown {
  if (typeof value === 'string') {
    if (value.length > 240) state.truncated = true;
    return value.slice(0, 240);
  }
  if (Array.isArray(value)) return value.map((item) => boundProjectionStrings(item, state));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, boundProjectionStrings(item, state)]));
  return value;
}

function receipt(controller: DrawController, kind: DrawTransitionKind, ids: string[], preserveViewport = false, changeId?: string) {
  const transitionId = controller.animate(kind, ids, preserveViewport) || `agent-${crypto.randomUUID()}`;
  const affected = compactIdList(ids);
  return { ok: true, ...(changeId ? { changeId } : {}), revision: drawRevision(controller.getState().document), transition: { transitionId, kind, affectedIds: affected.preview, affectedCount: affected.count, ...(affected.truncated ? { affectedIdsTruncated: true } : {}), durationMs: 520 }, summary: summary(controller) };
}

export function createDrawWebMcpTools(controller: DrawController): DrawWebMcpTool[] {
  const originalController=controller;
  controller={...controller,applyOperations:(operations,expectedRevision)=>{
    const before=originalController.getState().document;
    if(before.objects.some(o=>o.locked)) {
      const candidate=applyCanvasOperations(before,operations);
      if(!candidate) throw new Error('Invalid operation batch.');
      assertLockedLayersPreserved(before,candidate);
    }
    return originalController.applyOperations(operations,expectedRevision);
  }};
  const maxJournalBytes = 4 * 1024 * 1024;
  const changes = new Map<string, { before: CanvasDocument; after: CanvasDocument; ids: string[]; objectIds: string[]; orderIds: string[]; bytes: number }>();
  let journalBytes = 0;
  const finish = (kind: DrawTransitionKind, ids: string[], before: CanvasDocument, after: CanvasDocument, preserveViewport = false) => {
    const objectIds = changedObjectIds(before, after), orderIds = changedOrderIds(before, after);
    const journalIds = [...new Set([...objectIds, ...orderIds])];
    const changeId = `change-${crypto.randomUUID()}`;
    const bytes = new TextEncoder().encode(JSON.stringify({ before, after, objectIds, orderIds })).byteLength;
    if (bytes <= maxJournalBytes) {
      while (changes.size >= 100 || journalBytes + bytes > maxJournalBytes) {
        const oldestId = changes.keys().next().value;
        if (!oldestId) break;
        journalBytes -= changes.get(oldestId)!.bytes;
        changes.delete(oldestId);
      }
      changes.set(changeId, { before, after, ids: journalIds, objectIds, orderIds, bytes });
      journalBytes += bytes;
      return receipt(controller, kind, ids, preserveViewport, changeId);
    }
    return receipt(controller, kind, ids, preserveViewport);
  };
  const activity = createAgentActivity(() => controller.getState().document.id, value => controller.activity?.(value));
  let fallbackBundleState: {
    bundle: OperatingBundleV1 | null;
    baseline: OperatingBundleV1 | null;
    zoomPath: string[];
    appliedDocumentId: string | null;
  } = {
    bundle: null,
    baseline: null,
    zoomPath: [],
    appliedDocumentId: null
  };
  const readBundleState = () => (controller.getOperatingBundleState ? controller.getOperatingBundleState() : fallbackBundleState);
  const writeBundleState = (next: {
    bundle: OperatingBundleV1 | null;
    baseline: OperatingBundleV1 | null;
    zoomPath: string[];
    appliedDocumentId: string | null;
  }) => {
    fallbackBundleState = next;
    controller.setOperatingBundleState?.(next);
  };
  const revokeBundleAuthorization = () => {
    const current = readBundleState();
    if (current.appliedDocumentId !== null && current.appliedDocumentId !== undefined) {
      writeBundleState({
        bundle: current.bundle,
        baseline: current.baseline,
        zoomPath: current.zoomPath,
        appliedDocumentId: null
      });
    } else {
      fallbackBundleState = { ...fallbackBundleState, appliedDocumentId: null };
    }
  };
  const tools: DrawWebMcpTool[] = [
    {
      name: 'draw_get_state', title: 'Inspect Draw canvas',
      description: 'Read the complete current Draw document, selected object IDs, active tool, and undo/redo availability.',
      inputSchema: emptySchema,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      execute: async () => controller.getState()
    },
    {
      name: 'draw_edit', title: 'Edit Draw objects',
      description: 'Apply the same typed editing commands used by the Draw inspector and layers: transform, style, rename, lock, hide, duplicate, paste, arrange, align and distribute. Atomic, revision guarded and undoable. Locked objects must be explicitly unlocked first. Returns selected IDs and a reversible change receipt.',
      inputSchema: { type: 'object', additionalProperties: false, required: ['expectedRevision','commands'], properties: { expectedRevision: {type:'string'}, commands: {type:'array',minItems:1,maxItems:100,items:editCommandSchema} } },
      annotations: {readOnlyHint:false,openWorldHint:false},
      execute: async (input) => {
        if (typeof input.expectedRevision !== 'string') throw new Error('expectedRevision is required. Inspect the canvas first.');
        assertRevision(controller,input.expectedRevision);
        const before = controller.getState().document;
        const compiled = compileEdits(before,input.commands,{id:()=>`object-${crypto.randomUUID()}`,now:new Date().toISOString()});
        if (!compiled.operations.length) return {ok:true,revision:drawRevision(before),selectedIds:compiled.selectedIds,changedIds:[]};
        const result = await controller.applyOperations(compiled.operations,input.expectedRevision);
        return {...finish('update',compiled.changedIds,result.before,result.after),selectedIds:compiled.selectedIds};
      }
    },
    {
      name: 'draw_inspect', title: 'Inspect Draw efficiently',
      description: 'Read a compact, filterable projection with revision, palette, surface, visible-world geometry, selection, and matching objects. Variable-size geometry, text, references, and residual strings are bounded; stringsTruncated signals that draw_get_state is needed for exact oversized values or the complete portable document.',
      inputSchema: {
        type: 'object', additionalProperties: false, properties: {
          ids: { type: 'array', uniqueItems: true, items: { type: 'string' } },
          kinds: { type: 'array', uniqueItems: true, items: { type: 'string', enum: ['stroke', 'rectangle', 'ellipse', 'arrow', 'note', 'connector', 'group'] } },
          text: { type: 'string', maxLength: 240 },
          limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 }
        }
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      execute: async (input) => {
        const state = controller.getState();
        const visibleIds = new Set(visibleObjects(state.document).map(object => object.id));
        const requestedIds = Array.isArray(input.ids) ? new Set(input.ids.map(String)) : undefined;
        const requestedKinds = Array.isArray(input.kinds) ? new Set(input.kinds.map(String)) : undefined;
        const needle = typeof input.text === 'string' ? input.text.trim().toLowerCase() : '';
        const limit = typeof input.limit === 'number' ? Math.max(1, Math.min(200, Math.floor(input.limit))) : 50;
        const matches = state.document.objects.filter((object) => {
          if (requestedIds && !requestedIds.has(object.id)) return false;
          if (requestedKinds && !requestedKinds.has(object.kind)) return false;
          if (!needle) return true;
          const searchable = object.kind === 'note' ? object.text : object.kind === 'connector' || object.kind === 'group' ? object.label : '';
          return `${object.name || ''} ${searchable}`.toLowerCase().includes(needle);
        });
        const surface = state.surface ?? { width: 1440, height: 900 };
        const { x, y, zoom } = state.document.viewport;
        const projection = {
          version: DRAW_WEBMCP_VERSION,
          document: { id: state.document.id, title: state.document.title, background: state.document.background, version: state.document.version, updatedAt: state.document.updatedAt },
          revision: drawRevision(state.document),
          palette: Object.fromEntries(DRAWING_PALETTE.map(({ id, value }) => [id, value])),
          surface,
          visibleWorld: { x: -x / zoom, y: -y / zoom, width: surface.width / zoom, height: surface.height / zoom, zoom },
          summary: { ...summary(controller), matchedCount: matches.length },
          objects: matches.slice(0, limit).map((object) => {
            const { sourceSnapshot, sourceIds } = object;
            const sources = sourceIds ? { sourceIds: sourceIds.slice(0, 50), sourceIdCount: sourceIds.length, ...(sourceIds.length > 50 ? { sourceIdsTruncated: true } : {}) } : {};
            const snapshots = sourceSnapshot ? { sourceSnapshotCount: sourceSnapshot.length } : {};
            const base = { id: object.id, kind: object.kind, name: object.name, hidden: !visibleIds.has(object.id), locked: isLayerLocked(state.document, object.id), ownHidden: object.hidden ?? false, ownLocked: object.locked ?? false, rotation: object.rotation ?? 0, fill: object.fill, strokeWidth: object.strokeWidth, createdAt: object.createdAt, ...sources, ...snapshots };
            if (object.kind === 'stroke') {
              return { ...base, color: object.color, width: object.width, pointCount: object.points.length, bounds: objectBounds([object], state.document.objects) };
            }
            if (object.kind === 'note') {
              return { ...base, x: object.x, y: object.y, width: object.width, height: object.height, text: object.text.slice(0, 240), textLength: object.text.length, ...(object.text.length > 240 ? { textTruncated: true } : {}) };
            }
            if (object.kind === 'connector') {
              return { ...base, fromId: object.fromId, toId: object.toId, label: object.label.slice(0, 240), labelLength: object.label.length, ...(object.label.length > 240 ? { labelTruncated: true } : {}) };
            }
            if (object.kind === 'group') {
              return { ...base, x: object.x, y: object.y, width: object.width, height: object.height, label: object.label.slice(0, 240), labelLength: object.label.length, ...(object.label.length > 240 ? { labelTruncated: true } : {}), childIds: object.childIds.slice(0, 50), childCount: object.childIds.length, ...(object.childIds.length > 50 ? { childIdsTruncated: true } : {}) };
            }
            return { ...base, from: object.from, to: object.to, color: object.color };
          }),
          truncated: matches.length > limit
        };
        const stringState = { truncated: false };
        const bounded = boundProjectionStrings(projection, stringState) as typeof projection;
        return { ...bounded, stringsTruncated: stringState.truncated };
      }
    },
    {
      name: 'draw_get_rendered_geometry', title: 'Inspect rendered Draw geometry',
      description: 'Read actual post-render object bounds, connector routes, label bounds, viewport clipping, and overlaps from the current web canvas. This capability is unavailable in native shells without a rendered web surface.',
      inputSchema: {
        type: 'object', additionalProperties: false, properties: {
          ids: { type: 'array', maxItems: 200, uniqueItems: true, items: { type: 'string', minLength: 1, maxLength: 240 } },
          limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 }
        }
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      execute: async (input) => {
        if (!controller.renderedGeometry) throw new Error('Rendered geometry requires the rendered web surface and is unavailable in this Draw environment.');
        let ids: string[] | undefined;
        if (input.ids !== undefined) {
          if (!Array.isArray(input.ids) || input.ids.length > 200 || input.ids.some((id) => typeof id !== 'string' || !id.length || id.length > 240) || new Set(input.ids).size !== input.ids.length) throw new Error('ids must contain at most 200 unique non-empty IDs of at most 240 characters.');
          ids = input.ids as string[];
        }
        if (input.limit !== undefined && (typeof input.limit !== 'number' || !Number.isInteger(input.limit) || input.limit < 1 || input.limit > 200)) throw new Error('limit must be an integer from 1 to 200.');
        const limit = typeof input.limit === 'number' ? input.limit : 50;
        const state = controller.getState(), initialRevision = drawRevision(state.document);
        const rendered = await controller.renderedGeometry({ ...(ids ? { ids } : {}), limit });
        const finalRevision = drawRevision(controller.getState().document);
        if (finalRevision !== initialRevision) throw new Error(`Canvas changed while rendered geometry was measured. Inspect again with revision ${finalRevision}.`);
        const projection = {
          version: DRAW_WEBMCP_VERSION,
          revision: finalRevision,
          surface: rendered.surface,
          summary: {
            objectCount: rendered.totalObjectCount,
            returnedObjectCount: rendered.objects.length,
            connectorCount: rendered.connectors.length,
            overlapCount: rendered.overlaps.length,
            comparisonCount: rendered.comparisonCount ?? 0,
            missingIdCount: rendered.missingIds?.length ?? 0,
            unrenderedIdCount: rendered.unrenderedIds?.length ?? 0
          },
          objects: rendered.objects,
          connectors: rendered.connectors,
          overlaps: rendered.overlaps,
          missingIds: rendered.missingIds ?? [],
          unrenderedIds: rendered.unrenderedIds ?? [],
          truncated: rendered.truncated === true || rendered.objects.length < rendered.totalObjectCount
        };
        const stringState = { truncated: false };
        const bounded = boundProjectionStrings(projection, stringState) as typeof projection;
        return { ...bounded, stringsTruncated: stringState.truncated };
      }
    },
    {
      name: 'draw_compose', title: 'Compose a Draw artifact',
      description: 'Create notes, labeled relationships, groups, and basic shapes atomically from local references. Draw supplies IDs, timestamps, named palette values, deterministic layout, and visible-canvas placement.',
      inputSchema: {
        type: 'object', additionalProperties: false, properties: {
          expectedRevision: { type: 'string' },
          placement: { type: 'string', enum: ['visible-center', 'after-content'], default: 'visible-center' },
          layout: { type: 'object', additionalProperties: false, properties: { direction: { type: 'string', enum: ['row', 'column', 'grid'], default: 'row' }, gap: { type: 'number', minimum: 16, maximum: 400 }, columns: { type: 'integer', minimum: 1, maximum: 12 } } },
          nodes: { type: 'array', maxItems: 50, items: { type: 'object', required: ['ref', 'text'], additionalProperties: false, properties: { ref: { type: 'string', minLength: 1, maxLength: 120 }, text: { type: 'string', maxLength: 4000 }, width: { type: 'number', minimum: 80, maximum: 1200 }, height: { type: 'number', minimum: 60, maximum: 900 } } } },
          shapes: { type: 'array', maxItems: 50, items: { type: 'object', required: ['ref', 'kind'], additionalProperties: false, properties: { ref: { type: 'string', minLength: 1, maxLength: 120 }, kind: { type: 'string', enum: ['rectangle', 'ellipse', 'arrow'] }, color: { type: 'string', enum: DRAWING_PALETTE.map(({ id }) => id) }, width: { type: 'number', minimum: 8, maximum: 1600 }, height: { type: 'number', minimum: 8, maximum: 1200 } } } },
          edges: { type: 'array', maxItems: 100, items: { type: 'object', required: ['ref', 'from', 'to'], additionalProperties: false, properties: { ref: { type: 'string', minLength: 1, maxLength: 120 }, from: { type: 'string' }, to: { type: 'string' }, label: { type: 'string', maxLength: 240 } } } },
          groups: { type: 'array', maxItems: 20, items: { type: 'object', required: ['ref', 'members'], additionalProperties: false, properties: { ref: { type: 'string', minLength: 1, maxLength: 120 }, label: { type: 'string', maxLength: 240 }, members: { type: 'array', minItems: 1, maxItems: 200, uniqueItems: true, items: { type: 'string' } } } } }
        }
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      execute: async (input) => {
        const state = controller.getState();
        const currentRevision = drawRevision(state.document);
        if (typeof input.expectedRevision === 'string' && input.expectedRevision !== currentRevision) throw new Error(`Canvas revision is stale. Inspect again and retry with revision ${currentRevision}.`);
        const nodes = asRecords(input.nodes, 'nodes');
        const shapes = asRecords(input.shapes, 'shapes');
        const edges = asRecords(input.edges, 'edges', 100);
        const groups = asRecords(input.groups, 'groups', 20);
        if (!nodes.length && !shapes.length && !edges.length && !groups.length) throw new Error('draw_compose requires at least one node, shape, edge, or group.');
        const existingIds = new Set(state.document.objects.map(({ id }) => id));
        const refs: Record<string, string> = Object.create(null) as Record<string, string>;
        const items = [...nodes.map((item) => ({ item, category: 'node' as const })), ...shapes.map((item) => ({ item, category: 'shape' as const }))];
        for (const { item, category } of items) {
          const rawRef = requiredId(item.ref, `${category}.ref`), ref = localReference(rawRef, `${category}.ref`);
          if (existingIds.has(rawRef) || existingIds.has(ref)) throw new Error(`Local reference ${rawRef} conflicts with an existing object ID.`);
          if (Object.hasOwn(refs, ref)) throw new Error(`Duplicate local reference: ${ref}.`);
          refs[ref] = identity(category).id;
        }
        for (const edge of edges) {
          const rawRef = requiredId(edge.ref, 'edge.ref'), ref = localReference(rawRef, 'edge.ref');
          if (existingIds.has(rawRef) || existingIds.has(ref)) throw new Error(`Local reference ${rawRef} conflicts with an existing object ID.`);
          if (Object.hasOwn(refs, ref)) throw new Error(`Duplicate local reference: ${ref}.`);
          refs[ref] = identity('connector').id;
        }
        for (const group of groups) {
          const rawRef = requiredId(group.ref, 'group.ref'), ref = localReference(rawRef, 'group.ref');
          if (existingIds.has(rawRef) || existingIds.has(ref)) throw new Error(`Local reference ${rawRef} conflicts with an existing object ID.`);
          if (Object.hasOwn(refs, ref)) throw new Error(`Duplicate local reference: ${ref}.`);
          refs[ref] = identity('group').id;
        }
        const compositionReference = (value: unknown, label: string) => {
          const exact = requiredId(value, label);
          if (existingIds.has(exact)) return exact;
          const normalized = requiredText(exact, label);
          return refs[normalized] ?? normalized;
        };
        const layout = input.layout && typeof input.layout === 'object' ? input.layout as Record<string, unknown> : {};
        const direction = ['row', 'column', 'grid'].includes(String(layout.direction)) ? String(layout.direction) : 'row';
        const gap = Math.max(16, Math.min(400, finite(layout.gap, 80)));
        const columns = Math.max(1, Math.min(12, Math.floor(finite(layout.columns, Math.ceil(Math.sqrt(items.length))))));
        const sizes = items.map(({ item, category }) => ({ width: finite(item.width, category === 'node' ? 260 : 180), height: finite(item.height, category === 'node' ? 132 : 120) }));
        const maxWidth = Math.max(0, ...sizes.map(({ width }) => width)), maxHeight = Math.max(0, ...sizes.map(({ height }) => height));
        const contentBounds = objectBounds(state.document.objects, state.document.objects);
        const center = input.placement === 'after-content'
          ? { x: contentBounds.x + contentBounds.width + gap + maxWidth / 2, y: contentBounds.y + contentBounds.height / 2 }
          : visibleCenter(state);
        const slots = items.map((_, index) => {
          const column = direction === 'column' ? 0 : direction === 'row' ? index : index % columns;
          const row = direction === 'row' ? 0 : direction === 'column' ? index : Math.floor(index / columns);
          const columnCount = direction === 'column' ? 1 : direction === 'row' ? items.length : Math.min(columns, items.length);
          const rowCount = direction === 'row' ? 1 : direction === 'column' ? items.length : Math.ceil(items.length / columns);
          return { x: center.x + (column - (columnCount - 1) / 2) * (maxWidth + gap), y: center.y + (row - (rowCount - 1) / 2) * (maxHeight + gap) };
        });
        const objects: CanvasObject[] = items.map(({ item, category }, index) => {
          const ref = requiredText(item.ref, `${category}.ref`), size = sizes[index], slot = slots[index], base = { id: refs[ref], createdAt: new Date().toISOString() };
          if (category === 'node') return { ...base, kind: 'note', x: slot.x - size.width / 2, y: slot.y - size.height / 2, width: size.width, height: size.height, text: requiredText(item.text, `node ${ref} text`) };
          const kind = item.kind;
          if (!['rectangle', 'ellipse', 'arrow'].includes(String(kind))) throw new Error(`Unsupported shape kind for ${ref}.`);
          return { ...base, kind: kind as 'rectangle' | 'ellipse' | 'arrow', from: { x: slot.x - size.width / 2, y: slot.y - size.height / 2 }, to: { x: slot.x + size.width / 2, y: slot.y + size.height / 2 }, color: colorValue((item.color ?? 'chalk') as NamedColor) };
        });
        for (const edge of edges) {
          const ref = requiredText(edge.ref, 'edge.ref'), from = compositionReference(edge.from, `edge ${ref} from`), to = compositionReference(edge.to, `edge ${ref} to`);
          objects.push({ id: refs[ref], kind: 'connector', createdAt: new Date().toISOString(), fromId: from, toId: to, label: typeof edge.label === 'string' ? edge.label : '' });
        }
        let pendingGroups = [...groups], candidates = [...state.document.objects, ...objects];
        const candidateById = new Map(candidates.map((object) => [object.id, object]));
        while (pendingGroups.length) {
          const unresolved: typeof pendingGroups = [];
          for (const group of pendingGroups) {
            const ref = requiredText(group.ref, 'group.ref'), members = Array.isArray(group.members) ? group.members.map((member) => compositionReference(member, `group ${ref} member`)) : [];
            if (!members.length) throw new Error(`Group ${ref} requires at least one member.`);
            if (members.length > 200) throw new Error(`Group ${ref} must contain at most 200 members.`);
            if (new Set(members).size !== members.length) throw new Error(`Group ${ref} members must be unique.`);
            const children = members.map((id) => candidateById.get(id));
            if (children.some((child) => !child)) { unresolved.push(group); continue; }
            const resolvedChildren = children as CanvasObject[];
            if (!boundsDependenciesAvailable(resolvedChildren, candidates)) { unresolved.push(group); continue; }
            const bounds = objectBounds(resolvedChildren, candidates);
            const created: CanvasObject = { id: refs[ref], kind: 'group', createdAt: new Date().toISOString(), x: bounds.x - 28, y: bounds.y - 52, width: bounds.width + 56, height: bounds.height + 80, label: typeof group.label === 'string' ? group.label : '', childIds: members };
            objects.push(created); candidates.push(created); candidateById.set(created.id, created);
          }
          if (unresolved.length === pendingGroups.length) throw new Error(`Group ${requiredText(unresolved[0].ref, 'group.ref')} references an unknown or cyclic member.`);
          pendingGroups = unresolved;
        }
        const validIds = new Set([...state.document.objects.map(({ id }) => id), ...objects.map(({ id }) => id)]);
        for (const object of objects) {
          if (object.kind !== 'connector') continue;
          const edgeName = edges.find((edge) => refs[requiredText(edge.ref, 'edge.ref')] === object.id)?.ref ?? object.id;
          if (object.fromId === object.toId) throw new Error(`Edge ${edgeName} requires distinct endpoints.`);
          if (!validIds.has(object.fromId) || !validIds.has(object.toId)) throw new Error(`Edge ${edgeName} references an unknown endpoint.`);
        }
        const { before, after } = await controller.applyOperations([{ type: 'replace_objects', objects: [...state.document.objects, ...objects] }], currentRevision);
        const ids = changedObjectIds(before, after);
        return { ...finish('create', ids, before, after), refs };
      }
    },
    {
      name: 'draw_path', title: 'Draw a path',
      description: 'Create a line, polyline, polygon, or smoothed path from relative points. The path is safely compiled to the portable v1 stroke model and placed around the visible-canvas center by default.',
      inputSchema: { type: 'object', required: ['kind', 'points'], additionalProperties: false, properties: { expectedRevision: { type: 'string' }, kind: { type: 'string', enum: ['line', 'polyline', 'polygon'] }, points: { type: 'array', minItems: 2, maxItems: 200, items: pointSchema }, color: { type: 'string', enum: DRAWING_PALETTE.map(({ id }) => id), default: 'chalk' }, width: { type: 'number', minimum: 1, maximum: 48, default: 4 }, smooth: { type: 'boolean', default: false }, origin: pointSchema } },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      execute: async (input) => {
        const state = controller.getState(), currentRevision = drawRevision(state.document);
        if (typeof input.expectedRevision === 'string' && input.expectedRevision !== currentRevision) throw new Error(`Canvas revision is stale. Inspect again and retry with revision ${currentRevision}.`);
        if (!Array.isArray(input.points) || input.points.length < 2 || input.points.length > 200) throw new Error('points must contain 2 to 200 points.');
        const raw = input.points.map((value) => {
          if (!value || typeof value !== 'object') throw new Error('Every path point must contain finite x and y values.');
          const point = value as Record<string, unknown>;
          if (typeof point.x !== 'number' || !Number.isFinite(point.x) || typeof point.y !== 'number' || !Number.isFinite(point.y)) throw new Error('Every path point must contain finite x and y values.');
          return { x: point.x, y: point.y };
        });
        const originInput = input.origin && typeof input.origin === 'object' ? input.origin as Record<string, unknown> : undefined;
        const origin = originInput && typeof originInput.x === 'number' && typeof originInput.y === 'number' ? { x: originInput.x, y: originInput.y } : visibleCenter(state);
        let points = raw.map((point) => ({ x: point.x + origin.x, y: point.y + origin.y }));
        if (input.smooth === true) points = smoothPoints(points);
        if (input.kind === 'polygon' && (points[0].x !== points.at(-1)!.x || points[0].y !== points.at(-1)!.y)) points.push({ ...points[0] });
        const object: CanvasObject = { ...identity('stroke'), kind: 'stroke', points, color: colorValue((input.color ?? 'chalk') as NamedColor), width: Math.max(1, Math.min(48, finite(input.width, 4))) };
        const { before, after } = await controller.applyOperations([{ type: 'put_object', object }], currentRevision);
        const ids = changedObjectIds(before, after);
        return finish('create', ids, before, after);
      }
    },
    {
      name: 'draw_create_freehand_arrow', title: 'Create a freehand arrow',
      description: 'Create a deterministic natural-looking arrow from semantic start, end, curvature, looseness, named color, weight, and arrowhead inputs. The result compiles only to portable v1 strokes.',
      inputSchema: { type: 'object', required: ['start', 'end'], additionalProperties: false, properties: { expectedRevision: { type: 'string' }, start: pointSchema, end: pointSchema, curvature: { type: 'number', minimum: -1, maximum: 1, default: 0 }, looseness: { type: 'number', minimum: 0, maximum: 1, default: .35 }, color: { type: 'string', enum: DRAWING_PALETTE.map(({ id }) => id), default: 'chalk' }, weight: { type: 'number', minimum: 1, maximum: 24, default: 4 }, arrowhead: { type: 'string', enum: ['vee', 'triangle', 'barbed'], default: 'vee' } } },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      execute: async (input) => {
        const state = controller.getState(), currentRevision = drawRevision(state.document);
        if (typeof input.expectedRevision === 'string' && input.expectedRevision !== currentRevision) throw new Error(`Canvas revision is stale. Inspect again and retry with revision ${currentRevision}.`);
        const readPoint = (value: unknown, label: string): Point => {
          if (!value || typeof value !== 'object') throw new Error(`${label} requires finite x and y.`);
          const point = value as Record<string, unknown>;
          if (typeof point.x !== 'number' || !Number.isFinite(point.x) || typeof point.y !== 'number' || !Number.isFinite(point.y)) throw new Error(`${label} requires finite x and y.`);
          if (Math.abs(point.x) > 1_000_000 || Math.abs(point.y) > 1_000_000) throw new Error(`${label} coordinates must stay within 1,000,000 world units.`);
          return { x: point.x, y: point.y };
        };
        const start = readPoint(input.start, 'start'), end = readPoint(input.end, 'end');
        if (Math.hypot(end.x - start.x, end.y - start.y) < 8) throw new Error('Freehand arrow endpoints must be at least 8 world units apart.');
        const curvature = finite(input.curvature, 0), looseness = finite(input.looseness, .35), weight = finite(input.weight, 4);
        if (curvature < -1 || curvature > 1) throw new Error('curvature must be from -1 to 1.');
        if (looseness < 0 || looseness > 1) throw new Error('looseness must be from 0 to 1.');
        if (weight < 1 || weight > 24) throw new Error('weight must be from 1 to 24.');
        const arrowhead = (input.arrowhead ?? 'vee') as 'vee' | 'triangle' | 'barbed';
        if (!['vee', 'triangle', 'barbed'].includes(arrowhead)) throw new Error('arrowhead must be vee, triangle, or barbed.');
        const color = colorValue((input.color ?? 'chalk') as NamedColor), points = semanticArrowPoints(start, end, curvature, looseness);
        const shaftId = identity('stroke'), headId = identity('stroke'), compoundIds = [shaftId.id, headId.id];
        const objects: CanvasObject[] = [
          { ...shaftId, kind: 'stroke', points, color, width: weight, sourceIds: compoundIds },
          { ...headId, kind: 'stroke', points: semanticArrowHead(points, weight, arrowhead), color, width: weight, sourceIds: compoundIds }
        ];
        const { before, after } = await controller.applyOperations([{ type: 'replace_objects', objects: [...state.document.objects, ...objects] }], currentRevision);
        const objectIds = changedObjectIds(before, after);
        return { ...finish('create', objectIds, before, after), objectIds, geometry: { start, end, curvature, looseness, weight, arrowhead, pointCount: points.length, compiledKinds: ['stroke'] } };
      }
    },
    {
      name: 'draw_edit_note', title: 'Edit Draw note content',
      description: 'Update one note independently from its geometry using plain text or a safe bounded structured-content AST. Structured content preserves an exact canonical plain-text projection.',
      inputSchema: { type: 'object', required: ['id'], additionalProperties: false, properties: { expectedRevision: { type: 'string' }, id: { type: 'string', minLength: 1, maxLength: 240 }, text: { type: 'string', maxLength: 32000 }, content: { type: 'object' } } },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      execute: async (input) => {
        assertRevision(controller, input.expectedRevision);
        const before = controller.getState().document, id = requiredId(input.id, 'id');
        const note = before.objects.find((object) => object.id === id);
        if (!note || note.kind !== 'note') throw new Error(`Unknown Draw note: ${id}.`);
        if (input.text === undefined && input.content === undefined) throw new Error('Provide text or structured content.');
        let text: string, content;
        if (input.content !== undefined) {
          content = normalizeNoteContent(input.content);
          if (!content) throw new Error('Structured note content is invalid or exceeds its bounds.');
          text = noteContentText(content);
          if (input.text !== undefined && input.text !== text) throw new Error('Structured note content does not match its canonical plain-text projection.');
        } else {
          if (typeof input.text !== 'string' || new TextEncoder().encode(input.text).length > 32_000) throw new Error('Note text must be at most 32,000 UTF-8 bytes.');
          text = input.text;
        }
        const changed = { ...note, text, ...(content ? { content } : { content: undefined }) };
        const { before: previous, after } = await controller.applyOperations([{ type: 'put_object', object: changed }], drawRevision(before));
        return { ...finish('update', [id], previous, after), id, textLength: text.length, formatted: Boolean(content) };
      }
    },
    {
      name: 'draw_get_share_status', title: 'Inspect Draw sharing status', description: 'Read whether this local canvas has a managed view-only snapshot link on this device.',
      inputSchema: emptySchema, annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      execute: async () => ({ shared: Boolean(controller.shareStatus?.()), share: controller.shareStatus?.() ?? null })
    },
    {
      name: 'draw_publish_snapshot', title: 'Publish a view-only Draw snapshot', description: 'Explicitly publish the current local document to a new unlisted view-only link. This is an external network write; ordinary local edits never call it.',
      inputSchema: { type: 'object', additionalProperties: false, properties: { expectedRevision: { type: 'string' }, expiresAt: { type: 'string' } } }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      execute: async (input) => { assertRevision(controller, input.expectedRevision); if (!controller.publishSnapshot) throw new Error('Snapshot publishing is unavailable in this Draw environment.'); return { ok: true, ...await controller.publishSnapshot({ ...(typeof input.expiresAt === 'string' ? { expiresAt: input.expiresAt } : {}) }) }; }
    },
    {
      name: 'draw_update_snapshot', title: 'Update a view-only Draw snapshot', description: 'Explicitly replace the snapshot behind this canvas shared link using the locally stored management capability and an expected share revision.',
      inputSchema: { type: 'object', required: ['expectedShareRevision'], additionalProperties: false, properties: { expectedRevision: { type: 'string' }, expectedShareRevision: { type: 'integer', minimum: 1 } } }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
      execute: async (input) => { assertRevision(controller, input.expectedRevision); if (!controller.updateSnapshot || !Number.isSafeInteger(input.expectedShareRevision)) throw new Error('A managed snapshot and valid expected share revision are required.'); return { ok: true, ...await controller.updateSnapshot({ expectedShareRevision: Number(input.expectedShareRevision) }) }; }
    },
    {
      name: 'draw_revoke_snapshot', title: 'Revoke a view-only Draw snapshot', description: 'Revoke this canvas managed snapshot link using the locally stored capability. The public snapshot becomes unavailable.',
      inputSchema: { type: 'object', required: ['confirmation'], additionalProperties: false, properties: { confirmation: { type: 'string', const: 'REVOKE SNAPSHOT' } } }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
      execute: async (input) => { if (input.confirmation !== 'REVOKE SNAPSHOT' || !controller.revokeSnapshot) throw new Error('Revocation requires confirmation exactly "REVOKE SNAPSHOT" and a managed snapshot.'); await controller.revokeSnapshot(); return { ok: true, revoked: true }; }
    },
    {
      name: 'draw_patch_objects', title: 'Patch Draw objects',
      description: 'Partially update text, labels, position, size, named color, or layer arrangement without reconstructing stored objects. Group translation moves descendants as a unit.',
      inputSchema: { type: 'object', required: ['patches'], additionalProperties: false, properties: { expectedRevision: { type: 'string' }, patches: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: { type: 'string' }, text: { type: 'string', maxLength: 4000 }, label: { type: 'string', maxLength: 240 }, color: { type: 'string', enum: DRAWING_PALETTE.map(({ id }) => id) }, translate: { type: 'object', required: ['dx', 'dy'], additionalProperties: false, properties: { dx: { type: 'number' }, dy: { type: 'number' } } }, size: { type: 'object', additionalProperties: false, properties: { width: { type: 'number', minimum: 1 }, height: { type: 'number', minimum: 1 } } }, arrange: { type: 'string', enum: ['front', 'back', 'forward', 'backward'] } } } } } },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      execute: async (input) => {
        assertRevision(controller, input.expectedRevision);
        const patches = asRecords(input.patches, 'patches', 100);
        if (!patches.length) throw new Error('patches must contain at least one patch.');
        const before = controller.getState().document;
        let objects = before.objects.map((object) => ({ ...object })) as CanvasObject[];
        const touched = new Set<string>();
        for (const patch of patches) {
          const id = requiredId(patch.id, 'patch.id');
          const index = objects.findIndex((object) => object.id === id);
          if (index < 0) throw new Error(`Unknown Draw object: ${id}.`);
          let object = objects[index];
          if (patch.text !== undefined) {
            if (object.kind !== 'note' || typeof patch.text !== 'string') throw new Error(`text can only patch a note.`);
            object = { ...object, text: patch.text, content: undefined };
          }
          if (patch.label !== undefined) {
            if ((object.kind !== 'connector' && object.kind !== 'group') || typeof patch.label !== 'string') throw new Error(`label can only patch a connector or group.`);
            object = { ...object, label: patch.label };
          }
          if (patch.color !== undefined) {
            if (object.kind !== 'stroke' && object.kind !== 'rectangle' && object.kind !== 'ellipse' && object.kind !== 'arrow') throw new Error(`color cannot patch ${object.kind}.`);
            const color = colorValue(patch.color), coloring = expandCompoundIds({ ...before, objects }, [id]);
            objects = objects.map((candidate) => coloring.has(candidate.id) && (candidate.kind === 'stroke' || candidate.kind === 'rectangle' || candidate.kind === 'ellipse' || candidate.kind === 'arrow') ? { ...candidate, color } : candidate);
            coloring.forEach((coloringId) => touched.add(coloringId));
            object = objects[index];
          }
          objects[index] = object;
          touched.add(id);
          if (patch.translate && typeof patch.translate === 'object') {
            if (object.kind === 'connector') throw new Error('translate cannot patch a connector; move its endpoint objects instead.');
            const move = patch.translate as Record<string, unknown>, dx = finite(move.dx, NaN), dy = finite(move.dy, NaN);
            if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new Error('translate requires finite dx and dy.');
            const moving = descendants({ ...before, objects }, [id]);
            assertMovableConnectorEndpoints(objects, moving);
            objects = objects.map((candidate) => moving.has(candidate.id) ? translated(candidate, dx, dy) : candidate);
            moving.forEach((movingId) => touched.add(movingId));
          }
          if (patch.size && typeof patch.size === 'object') {
            const size = patch.size as Record<string, unknown>, current = objects.find((candidate) => candidate.id === id)!;
            if (current.kind !== 'note' && current.kind !== 'group') throw new Error(`size can only patch a note or group.`);
            const width = finite(size.width, current.width), height = finite(size.height, current.height);
            if (width <= 0 || height <= 0) throw new Error('size width and height must be positive.');
            if (current.kind === 'note') objects = objects.map((candidate) => candidate.id === id ? { ...current, width, height } : candidate);
            else {
              const scaleX = width / current.width, scaleY = height / current.height, moving = descendants({ ...before, objects }, [id]);
              assertMovableConnectorEndpoints(objects, moving);
              const scalePoint = ({ x, y }: Point) => ({ x: current.x + (x - current.x) * scaleX, y: current.y + (y - current.y) * scaleY });
              objects = objects.map((candidate) => {
                if (candidate.id === id) return { ...current, width, height };
                if (!moving.has(candidate.id)) return candidate;
                touched.add(candidate.id);
                if (candidate.kind === 'stroke') return { ...candidate, points: candidate.points.map(scalePoint) };
                if (candidate.kind === 'rectangle' || candidate.kind === 'ellipse' || candidate.kind === 'arrow') return { ...candidate, from: scalePoint(candidate.from), to: scalePoint(candidate.to) };
                if (candidate.kind === 'note' || candidate.kind === 'group') { const origin = scalePoint({ x: candidate.x, y: candidate.y }); return { ...candidate, x: origin.x, y: origin.y, width: candidate.width * scaleX, height: candidate.height * scaleY }; }
                return candidate;
              });
            }
          }
          if (typeof patch.arrange === 'string') {
            if (object.kind === 'group') throw new Error('Group layer arrangement is unavailable because groups always render behind their content. Arrange the group members instead.');
            const visibleObjects = objects.filter((candidate) => candidate.kind !== 'group'), position = visibleObjects.findIndex((candidate) => candidate.id === id), [moving] = visibleObjects.splice(position, 1);
            if (patch.arrange === 'front') visibleObjects.push(moving);
            else if (patch.arrange === 'back') visibleObjects.unshift(moving);
            else if (patch.arrange === 'forward') visibleObjects.splice(Math.min(visibleObjects.length, position + 1), 0, moving);
            else if (patch.arrange === 'backward') visibleObjects.splice(Math.max(0, position - 1), 0, moving);
            else throw new Error('Unsupported arrange value.');
            let visibleIndex = 0;
            objects = objects.map((candidate) => candidate.kind === 'group' ? candidate : visibleObjects[visibleIndex++]);
          }
        }
        const result = await controller.applyOperations([{ type: 'replace_objects', objects }], drawRevision(before));
        const objectChanges = changedObjectIds(result.before, result.after), orderChanges = changedOrderIds(result.before, result.after);
        const ids = [...new Set([...touched, ...objectChanges, ...orderChanges])];
        return finish('update', ids, result.before, result.after);
      }
    },
    {
      name: 'draw_layout', title: 'Lay out Draw objects',
      description: 'Arrange existing objects deterministically in a row, column, or grid. Groups move with their descendants.',
      inputSchema: { type: 'object', required: ['ids', 'direction'], additionalProperties: false, properties: { expectedRevision: { type: 'string' }, ids: { type: 'array', minItems: 1, maxItems: 100, uniqueItems: true, items: { type: 'string' } }, direction: { type: 'string', enum: ['row', 'column', 'grid'] }, gap: { type: 'number', minimum: 0, maximum: 400, default: 48 }, columns: { type: 'integer', minimum: 1, maximum: 12 } } },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      execute: async (input) => {
        assertRevision(controller, input.expectedRevision);
        const requestedIds = Array.isArray(input.ids) ? input.ids.map(String) : [];
        if (!requestedIds.length) throw new Error('ids must contain at least one object ID.');
        const ids = independentRoots(controller.getState().document, requestedIds);
        const before = controller.getState().document, selected = ids.map((id) => before.objects.find((object) => object.id === id));
        if (selected.some((object) => !object || object.kind === 'connector')) throw new Error('Layout IDs must reference existing non-connector objects.');
        const claimedDescendants = new Map<string, string>();
        for (const id of ids) {
          for (const nestedId of descendants(before, [id])) {
            const owner = claimedDescendants.get(nestedId);
            if (owner) throw new Error(`Layout roots overlap through group membership (${owner} and ${id}); pass independent roots only.`);
            claimedDescendants.set(nestedId, id);
          }
        }
        const bounds = selected.map((object, index) => {
          const compound = expandCompoundIds(before, [ids[index]]);
          return objectBounds(compound.size > 1 ? before.objects.filter(({ id }) => compound.has(id)) : [object!], before.objects);
        });
        const anchor = { x: Math.min(...bounds.map(({ x }) => x)), y: Math.min(...bounds.map(({ y }) => y)) };
        const gap = Math.max(0, Math.min(400, finite(input.gap, 48))), direction = String(input.direction);
        const columns = direction === 'grid' ? Math.max(1, Math.min(12, Math.floor(finite(input.columns, Math.ceil(Math.sqrt(ids.length)))))) : direction === 'row' ? ids.length : 1;
        const maxWidth = Math.max(...bounds.map(({ width }) => width)), maxHeight = Math.max(...bounds.map(({ height }) => height));
        let objects = before.objects;
        const movedIds = new Set<string>();
        ids.forEach((id, index) => {
          const column = direction === 'column' ? 0 : index % columns, row = direction === 'row' ? 0 : Math.floor(index / columns);
          const target = { x: anchor.x + column * (maxWidth + gap), y: anchor.y + row * (maxHeight + gap) };
          const dx = target.x - bounds[index].x, dy = target.y - bounds[index].y, moving = descendants({ ...before, objects }, [id]);
          assertMovableConnectorEndpoints(objects, moving);
          objects = objects.map((object) => moving.has(object.id) ? translated(object, dx, dy) : object);
          moving.forEach((movingId) => movedIds.add(movingId));
        });
        const result = await controller.applyOperations([{ type: 'replace_objects', objects }], drawRevision(before));
        return finish('update', [...movedIds], result.before, result.after);
      }
    },
    {
      name: 'draw_auto_layout', title: 'Automatically lay out a Draw graph',
      description: 'Arrange independent object or group roots as a topology-aware flow, hierarchy, loop, orbit, or swimlane. Existing connectors determine directed flow; cycles and disconnected components are handled deterministically.',
      inputSchema: { type: 'object', required: ['ids', 'mode'], additionalProperties: false, properties: { expectedRevision: { type: 'string' }, ids: { type: 'array', minItems: 1, maxItems: 100, uniqueItems: true, items: { type: 'string', minLength: 1, maxLength: 240 } }, mode: { type: 'string', enum: ['flow', 'hierarchy', 'loop', 'orbit', 'swimlane'] }, orientation: { type: 'string', enum: ['horizontal', 'vertical'] }, gap: { type: 'number', minimum: 16, maximum: 400, default: 64 }, lanes: { type: 'array', maxItems: 100, items: { type: 'object', required: ['id', 'lane'], additionalProperties: false, properties: { id: { type: 'string', minLength: 1, maxLength: 240 }, lane: { type: 'string', minLength: 1, maxLength: 120 } } } } } },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      execute: async (input) => {
        assertRevision(controller, input.expectedRevision);
        if (!Array.isArray(input.ids) || !input.ids.length || input.ids.length > 100 || input.ids.some((id) => typeof id !== 'string' || !id.length || id.length > 240) || new Set(input.ids).size !== input.ids.length) throw new Error('ids must contain 1 to 100 unique existing root IDs.');
        const ids = independentRoots(controller.getState().document, input.ids as string[]).sort();
        const mode = String(input.mode) as 'flow' | 'hierarchy' | 'loop' | 'orbit' | 'swimlane';
        if (!['flow', 'hierarchy', 'loop', 'orbit', 'swimlane'].includes(mode)) throw new Error('mode must be flow, hierarchy, loop, orbit, or swimlane.');
        const before = controller.getState().document, selected = ids.map((id) => before.objects.find((object) => object.id === id));
        if (selected.some((object) => !object || object.kind === 'connector')) throw new Error('Auto-layout IDs must reference existing non-connector objects.');
        const claimed = new Map<string, string>();
        for (const id of ids) for (const nestedId of descendants(before, [id])) {
          const owner = claimed.get(nestedId);
          if (owner) throw new Error(`Auto-layout roots overlap through group membership (${owner} and ${id}); pass independent roots only.`);
          claimed.set(nestedId, id);
        }
        const lanes = asRecords(input.lanes, 'lanes', 100), laneById = new Map<string, string>();
        for (const lane of lanes) {
          const id = requiredId(lane.id, 'lane.id'), name = requiredText(lane.lane, 'lane.lane');
          if (!ids.includes(id)) throw new Error(`Lane references unknown layout root: ${id}.`);
          if (name.length > 120 || laneById.has(id)) throw new Error('Lane names must be at most 120 characters and root assignments must be unique.');
          laneById.set(id, name);
        }
        const gap = finite(input.gap, 64);
        if (gap < 16 || gap > 400) throw new Error('gap must be from 16 to 400.');
        const orientation = input.orientation === 'horizontal' || input.orientation === 'vertical' ? input.orientation : undefined;
        const layout = graphLayoutTargets(before, ids, mode, gap, laneById, orientation);
        let objects = before.objects;
        const movedIds = new Set<string>();
        for (const id of ids) {
          const moving = descendants(before, [id]), bounds = layout.bounds.get(id)!, target = layout.targets.get(id)!;
          assertMovableConnectorEndpoints(objects, moving);
          objects = objects.map((object) => moving.has(object.id) ? translated(object, target.x - bounds.x, target.y - bounds.y) : object);
          moving.forEach((movingId) => movedIds.add(movingId));
        }
        const result = await controller.applyOperations([{ type: 'replace_objects', objects }], drawRevision(before));
        return { ...finish('update', [...movedIds], result.before, result.after), mode, orientation: orientation ?? (mode === 'hierarchy' ? 'vertical' : 'horizontal'), placedIds: ids, layerCount: layout.layerCount, laneCount: layout.laneCount };
      }
    },
    {
      name: 'draw_focus', title: 'Focus the Draw camera',
      description: 'Fit the camera to all objects, the current selection, explicit IDs, or explicit bounds without requiring raw viewport transforms.',
      inputSchema: { type: 'object', required: ['scope'], additionalProperties: false, properties: { scope: { type: 'string', enum: ['all', 'selection', 'ids', 'bounds'] }, ids: { type: 'array', uniqueItems: true, items: { type: 'string' } }, bounds: { type: 'object', required: ['x', 'y', 'width', 'height'], additionalProperties: false, properties: { x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number', exclusiveMinimum: 0 }, height: { type: 'number', exclusiveMinimum: 0 } } }, padding: { type: 'number', minimum: 0, maximum: 400, default: 72 } } },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      execute: async (input) => {
        if (!controller.focus) throw new Error('Camera focus is unavailable in this Draw surface.');
        const scope = String(input.scope), padding = Math.max(0, Math.min(400, finite(input.padding, 72)));
        let ids: string[] | undefined, bounds: { x: number; y: number; width: number; height: number } | undefined;
        if (scope === 'all' || scope === 'selection') { /* Resolved inside the serialized controller call. */ }
        else if (scope === 'ids') ids = Array.isArray(input.ids) ? input.ids.map(String) : [];
        else if (scope === 'bounds' && input.bounds && typeof input.bounds === 'object') bounds = input.bounds as typeof bounds;
        else throw new Error('Focus scope requires matching ids or bounds.');
        if (scope === 'ids' && !ids?.length) throw new Error('No objects are available for focus.');
        const resolved = await controller.focus({ scope: scope as 'all' | 'selection' | 'ids' | 'bounds', ...(ids ? { ids } : {}), ...(bounds ? { bounds } : {}), padding });
        const focused = compactIdList(resolved?.ids ?? ids ?? []), focusedBounds = resolved?.bounds ?? bounds;
        return { ok: true, revision: drawRevision(controller.getState().document), focusedIds: focused.preview, focusedCount: focused.count, ...(focused.truncated ? { focusedIdsTruncated: true } : {}), bounds: focusedBounds, padding };
      }
    },
    {
      name: 'draw_revert_change', title: 'Revert an agent change',
      description: 'Revert one change from a prior mutation receipt. The revert refuses to run if any object touched by that change has since changed.',
      inputSchema: { type: 'object', required: ['changeId'], additionalProperties: false, properties: { changeId: { type: 'string' }, expectedRevision: { type: 'string' } } },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      execute: async (input) => {
        assertRevision(controller, input.expectedRevision);
        const changeId = requiredText(input.changeId, 'changeId'), change = changes.get(changeId);
        if (!change) throw new Error('Unknown or expired Draw change ID.');
        const current = controller.getState().document, currentById = new Map(current.objects.map((object) => [object.id, object])), beforeById = new Map(change.before.objects.map((object) => [object.id, object])), afterById = new Map(change.after.objects.map((object) => [object.id, object]));
        if (current.id !== change.after.id) throw new Error(`Change ${changeId} belongs to another Draw canvas and cannot be reverted here.`);
        for (const id of change.objectIds) if (JSON.stringify(currentById.get(id)) !== JSON.stringify(afterById.get(id))) throw new Error(`Object ${id} changed since ${changeId}; targeted revert refused.`);
        const originallyReordered = new Set(changedOrderIds(change.before, change.after));
        const reorderedSince = new Set(changedOrderIds(change.after, current));
        for (const id of change.orderIds) {
          if (!currentById.has(id)) throw new Error(`Object ${id} changed since ${changeId}; targeted revert refused.`);
          if (originallyReordered.has(id) && reorderedSince.has(id)) throw new Error(`Object ${id} layer order changed since ${changeId}; targeted revert refused.`);
        }
        const removing = new Set(change.ids.filter((id) => !beforeById.has(id) && afterById.has(id)));
        const touched = new Set(change.ids);
        for (const object of current.objects) {
          if (touched.has(object.id)) continue;
          const depends = object.kind === 'connector' ? removing.has(object.fromId) || removing.has(object.toId) : object.kind === 'group' ? object.childIds.some((id) => removing.has(id)) : false;
          if (depends) throw new Error(`Object ${object.id} depends on an object created by ${changeId}; targeted revert refused.`);
        }
        if (change.before.title !== change.after.title && current.title !== change.after.title) throw new Error(`Canvas title changed since ${changeId}; targeted revert refused.`);
        if (change.before.background !== change.after.background && current.background !== change.after.background) throw new Error(`Canvas background changed since ${changeId}; targeted revert refused.`);
        const restoresViewport = JSON.stringify(change.before.viewport) !== JSON.stringify(change.after.viewport);
        if (restoresViewport && JSON.stringify(current.viewport) !== JSON.stringify(change.after.viewport)) throw new Error(`Canvas viewport changed since ${changeId}; targeted revert refused.`);
        const objectChanged = new Set(change.objectIds);
        const priorValue = (object: CanvasObject) => objectChanged.has(object.id) ? object : currentById.get(object.id) ?? object;
        const ordered = new Set(change.orderIds);
        const desired = change.before.objects.filter(({ id }) => ordered.has(id)).map(priorValue);
        let desiredIndex = 0;
        let restored = current.objects
          .map((object) => ordered.has(object.id) ? desired[desiredIndex++] : objectChanged.has(object.id) && beforeById.has(object.id) ? beforeById.get(object.id)! : object)
          .filter(({ id }) => !removing.has(id));
        const retained = new Set(restored.map(({ id }) => id)), after = new Map<string, CanvasObject[]>(), prefix = new Map<boolean, CanvasObject[]>();
        const anchors = new Map<boolean, string>();
        for (const object of change.before.objects) {
          const layer = object.kind === 'group';
          if (retained.has(object.id)) { anchors.set(layer, object.id); continue; }
          if (afterById.has(object.id)) continue;
          const anchor = anchors.get(layer), bucket = anchor ? after.get(anchor) ?? [] : prefix.get(layer) ?? [];
          bucket.push(object);
          if (anchor) after.set(anchor, bucket); else prefix.set(layer, bucket);
        }
        const emittedPrefix = new Set<boolean>(), rebuilt: CanvasObject[] = [];
        for (const object of restored) {
          const layer = object.kind === 'group';
          if (!emittedPrefix.has(layer)) { rebuilt.push(...(prefix.get(layer) ?? [])); emittedPrefix.add(layer); }
          rebuilt.push(object, ...(after.get(object.id) ?? []));
        }
        for (const layer of [false, true]) if (!emittedPrefix.has(layer)) rebuilt.push(...(prefix.get(layer) ?? []));
        restored = rebuilt;
        if (!change.ids.some((id) => currentById.get(id)?.kind === 'group') && restored.length === current.objects.length) {
          const restoredGroups = new Map(restored.filter((object) => object.kind === 'group').map((object) => [object.id, object]));
          const currentGroupIds = current.objects.filter((object) => object.kind === 'group').map(({ id }) => id);
          if (currentGroupIds.every((id) => restoredGroups.has(id)) && restoredGroups.size === currentGroupIds.length) {
            const visible = restored.filter((object) => object.kind !== 'group');
            let visibleIndex = 0;
            restored = current.objects.map((object) => object.kind === 'group' ? restoredGroups.get(object.id)! : visible[visibleIndex++]);
          }
        }
        const operations: CanvasOperation[] = [{ type: 'replace_objects', objects: restored }];
        if (change.before.title !== change.after.title) operations.push({ type: 'set_title', title: change.before.title });
        if (change.before.background !== change.after.background) operations.push({ type: 'set_background', background: change.before.background });
        if (restoresViewport) operations.push({ type: 'set_viewport', viewport: change.before.viewport });
        const result = await controller.applyOperations(operations, drawRevision(current));
        journalBytes -= change.bytes;
        changes.delete(changeId);
        return finish('restore', change.ids, result.before, result.after, restoresViewport);
      }
    },
    {
      name: 'draw_delete', title: 'Delete Draw objects',
      description: `Delete specific objects and dependent connectors. Requires confirmation exactly "${DELETE_CONFIRMATION}".`,
      inputSchema: { type: 'object', required: ['ids', 'confirmation'], additionalProperties: false, properties: { expectedRevision: { type: 'string' }, ids: { type: 'array', minItems: 1, maxItems: 100, uniqueItems: true, items: { type: 'string' } }, confirmation: { type: 'string', const: DELETE_CONFIRMATION } } },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      execute: async (input) => {
        if (input.confirmation !== DELETE_CONFIRMATION) throw new Error(`Delete requires confirmation exactly "${DELETE_CONFIRMATION}".`);
        assertRevision(controller, input.expectedRevision);
        const ids = Array.isArray(input.ids) ? input.ids.map(String) : [];
        if (!ids.length) throw new Error('ids must contain at least one object ID.');
        const before = controller.getState().document;
        const existing = new Set(before.objects.map(({ id }) => id));
        const unknown = ids.filter((id) => !existing.has(id));
        if (unknown.length) throw new Error(`Unknown Draw object ID${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}.`);
        const result = await controller.applyOperations([{ type: 'remove_objects', ids }], drawRevision(before));
        return finish('remove', changedObjectIds(result.before, result.after), result.before, result.after);
      }
    },
    {
      name: 'draw_replace_canvas', title: 'Replace the Draw canvas',
      description: `Replace every object, optionally changing the title. Requires confirmation exactly "${REPLACE_CONFIRMATION}".`,
      inputSchema: { type: 'object', required: ['objects', 'confirmation'], additionalProperties: false, properties: { expectedRevision: { type: 'string' }, objects: { type: 'array', maxItems: 1000, items: canvasObjectSchema }, title: canvasTitleSchema, confirmation: { type: 'string', const: REPLACE_CONFIRMATION } } },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      execute: async (input) => {
        if (input.confirmation !== REPLACE_CONFIRMATION) throw new Error(`Whole-canvas replacement requires confirmation exactly "${REPLACE_CONFIRMATION}".`);
        assertRevision(controller, input.expectedRevision);
        if (!Array.isArray(input.objects) || input.objects.length > 1000) throw new Error('objects must be an array of at most 1000 objects.');
        const operations: CanvasOperation[] = [{ type: 'replace_objects', objects: input.objects as CanvasObject[] }];
        if (typeof input.title === 'string') operations.push({ type: 'set_title', title: input.title });
        const before = controller.getState().document;
        const result = await controller.applyOperations(operations, drawRevision(before));
        revokeBundleAuthorization();
        const changed = changedObjectIds(result.before, result.after);
        const beforeOrder = result.before.objects.map(({ id }) => id), afterOrder = result.after.objects.map(({ id }) => id);
        const ids = JSON.stringify(beforeOrder) === JSON.stringify(afterOrder) ? changed : [...new Set([...changed, ...beforeOrder, ...afterOrder])];
        return finish('reset', ids, result.before, result.after);
      }
    },
    {
      name: 'draw_apply_operations', title: 'Change Draw canvas',
      description: `Atomically apply browser-local Draw document operations. Supported types: put_object, remove_objects, replace_objects, set_title, set_background, set_viewport, convert, restore_conversion. replace_objects requires confirmation exactly "${REPLACE_CONFIRMATION}". Changes share the visible browser canvas, history, and persistence. Native Mac and iPhone shells reject WebMCP mutations and use their dedicated pairing protocol.`,
      inputSchema: { type: 'object', required: ['operations'], additionalProperties: false, properties: { operations: { type: 'array', minItems: 1, maxItems: 100, items: operationSchema }, expectedRevision: { type: 'string', description: 'Optional optimistic concurrency token from draw_inspect or a mutation receipt.' }, confirmation: { type: 'string' } } },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      execute: async (input) => {
        const operations = input.operations;
        if (!Array.isArray(operations) || !operations.length || operations.length > 100) throw new Error('operations must contain 1 to 100 Draw operations.');
        const currentRevision = drawRevision(controller.getState().document);
        if (typeof input.expectedRevision === 'string' && input.expectedRevision !== currentRevision) throw new Error(`Canvas revision is stale. Inspect again and retry with revision ${currentRevision}.`);
        if (operations.some((operation) => operation && typeof operation === 'object' && (operation as { type?: unknown }).type === 'replace_objects') && input.confirmation !== REPLACE_CONFIRMATION) throw new Error(`Whole-canvas replacement requires confirmation exactly "${REPLACE_CONFIRMATION}".`);
        const typed = operations as CanvasOperation[];
        const { before, after } = await controller.applyOperations(typed, currentRevision);
        if (typed.some((op) => op.type === 'replace_objects')) revokeBundleAuthorization();
        const ids = [...new Set([...affectedIds(typed), ...changedObjectIds(before, after)])];
        return finish(transitionKind(before, typed), ids, before, after, typed.some(({ type }) => type === 'set_viewport'));
      }
    },
    {
      name: 'draw_select', title: 'Select Draw objects', description: 'Select zero or more existing canvas object IDs so the user and agent share focus.',
      inputSchema: { type: 'object', required: ['ids'], additionalProperties: false, properties: { ids: { type: 'array', uniqueItems: true, items: { type: 'string' } } } },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      execute: async (input) => {
        const requested = Array.isArray(input.ids) ? input.ids.map(String) : [];
        controller.select([...expandCompoundIds(controller.getState().document, requested)]);
        const selected = compactIdList(controller.getState().selectedIds);
        return { ok: true, selectedIds: selected.preview, selectedCount: selected.count, ...(selected.truncated ? { selectedIdsTruncated: true } : {}) };
      }
    },
    {
      name: 'draw_set_tool', title: 'Choose Draw tool', description: 'Choose the active human drawing tool without changing the document.',
      inputSchema: { type: 'object', required: ['tool'], additionalProperties: false, properties: { tool: { type: 'string', enum: toolNames } } },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      execute: async (input) => { if (!toolNames.includes(input.tool as Tool)) throw new Error('Unsupported Draw tool.'); controller.setTool(input.tool as Tool); return { ok: true, tool: controller.getState().tool }; }
    },
    {
      name: 'draw_undo', title: 'Undo Draw change', description: 'Undo the most recent durable canvas change.', inputSchema: emptySchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      execute: async () => { const before = controller.getState().document; await controller.undo(); return receipt(controller, 'history', changedObjectIds(before, controller.getState().document)); }
    },
    {
      name: 'draw_redo', title: 'Redo Draw change', description: 'Redo the next available canvas change.', inputSchema: emptySchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      execute: async () => { const before = controller.getState().document; await controller.redo(); return receipt(controller, 'history', changedObjectIds(before, controller.getState().document)); }
    },
    {
      name: 'draw_reset', title: 'Reset Draw canvas', description: `Clear the canvas and begin a new local document. Requires confirmation exactly "${RESET_CONFIRMATION}".`,
      inputSchema: { type: 'object', required: ['confirmation'], additionalProperties: false, properties: { confirmation: { type: 'string', const: RESET_CONFIRMATION } } },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      execute: async (input) => { if (input.confirmation !== RESET_CONFIRMATION) throw new Error(`Reset requires confirmation exactly "${RESET_CONFIRMATION}".`); await controller.reset(); writeBundleState({ bundle: null, baseline: null, zoomPath: [], appliedDocumentId: null }); return receipt(controller, 'reset', []); }
    }
  ];
  const wrapped = tools.map(tool => ({ ...tool, execute: async (input: Record<string, unknown>) => {
    if (!controller.activity) return tool.execute(input);
    const known = new Set(controller.getState().document.objects.map(object => object.id));
    const requested = Array.isArray(input.ids) ? input.ids : typeof input.id === 'string' ? [input.id] : [];
    const actionLabel = ({ draw_inspect: 'Inspecting objects', draw_get_state: 'Reading canvas', draw_get_rendered_geometry: 'Checking geometry', draw_edit: 'Editing objects', draw_compose: 'Creating objects', draw_select: 'Selecting objects' } as Record<string, string>)[tool.name] ?? tool.title;
    const token = activity.begin(actionLabel, requested.filter((id): id is string => typeof id === 'string' && known.has(id)), tool.name);
    try {
      const result = await tool.execute(input);
      const output = result as { objects?: Array<{ id: string }>; document?: CanvasDocument; transition?: { affectedIds: string[] }; ids?: string[] };
      const ids = output?.transition?.affectedIds ?? output?.objects?.map(object => object.id) ?? output?.document?.objects.map(object => object.id) ?? output?.ids;
      activity.end(token, ids);
      // Following can change the camera. Return a fresh read so the revision and
      // visible-world projection describe the viewport the user now sees.
      if (tool.name === 'draw_inspect') return tool.execute(input);
      return result;
    } catch (error) { activity.end(token, undefined, true); throw error; }
  }}));
  wrapped.push({
    name: 'draw_agent_activity', title: 'Report agent task activity',
    description: 'Report a real task lifecycle without modifying the document. One active task per canvas tool session. Begin returns a taskId required for subsequent working/waiting/completed/failed updates. Use concise user-facing labels and existing target IDs; never invent thinking or progress. Ordinary tools automatically report their own actions. Task state is agent-reported, ephemeral and cleared on reload.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['state', 'label', 'ids'], properties: { state: { type: 'string', enum: ['begin', 'working', 'waiting', 'completed', 'failed'] }, label: { type: 'string', minLength: 1, maxLength: 160 }, ids: { type: 'array', maxItems: 100, uniqueItems: true, items: { type: 'string' } }, taskId: { type: 'string' } } },
    annotations: { readOnlyHint: false, openWorldHint: false },
    execute: async input => activity.task(input, new Set(controller.getState().document.objects.map(object => object.id)))
  });
  wrapped.push(fastExecutionTool(wrapped, controller, tools.find(tool => tool.name === 'draw_inspect')!.execute));
  wrapped.push(
    {
      name: 'draw_load_operating_bundle',
      title: 'Load operating bundle',
      description: 'Validate a create-something/operating-bundle.v1 JSON document fail-closed (declared/unverified only), run modeled ontology impact and workflow replay preview, and project the requested zoom level onto the Draw canvas.',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['bundle'],
        properties: {
          bundle: { type: 'object' },
          zoomPath: { type: 'array', items: { type: 'string' } },
          setBaseline: { type: 'boolean' },
          confirmation: { type: 'string' }
        }
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
      execute: async (input) => {
        const currentDoc = controller.getState().document;
        if (currentDoc.objects.length > 0 && input.confirmation !== REPLACE_CONFIRMATION) {
          throw new Error(`Replacing a non-empty canvas requires confirmation exactly "${REPLACE_CONFIRMATION}".`);
        }
        const zoomPath = Array.isArray(input.zoomPath) ? input.zoomPath.map(String) : [];
        const previous = readBundleState();
        const setBaseline = input.setBaseline !== false;
        const baseline = setBaseline ? null : previous.baseline;
        const evaluated = evaluateDrawOperatingBundle(input.bundle, { baseline, zoomPath });
        const projected = projectBundleToDrawDocument(evaluated.bundle, {
          zoomPath: evaluated.zoom.path,
          evaluation: evaluated.evaluation,
          plan: evaluated.plan,
          baseline
        });
        const currentRevision = drawRevision(currentDoc);
        const { before, after } = await controller.applyOperations(
          [
            { type: 'set_title', title: projected.title },
            { type: 'replace_objects', objects: projected.objects }
          ],
          currentRevision
        );
        writeBundleState({
          bundle: evaluated.bundle,
          baseline: setBaseline ? evaluated.bundle : (previous.baseline ?? evaluated.bundle),
          zoomPath: evaluated.zoom.path,
          appliedDocumentId: after.id
        });
        const receiptResult = finish('update', projected.objects.map((o) => o.id), before, after, false);
        return {
          ok: true,
          evaluation: evaluated.evaluation,
          plan: evaluated.plan,
          zoom: evaluated.zoom,
          receipt: receiptResult
        };
      }
    },
    {
      name: 'draw_zoom_operating_bundle',
      title: 'Zoom operating bundle',
      description: 'Zoom into a subgraph, workflow, or evidence frame of the active (or supplied) operating bundle and re-project that level onto the Draw canvas.',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['zoomPath'],
        properties: {
          zoomPath: { type: 'array', items: { type: 'string' } },
          bundle: { type: 'object' }
        }
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      execute: async (input) => {
        const state = readBundleState();
        const currentDoc = controller.getState().document;
        const bundleAppliedToCurrentDoc =
          Boolean(state.bundle) &&
          typeof state.appliedDocumentId === 'string' &&
          state.appliedDocumentId.length > 0 &&
          state.appliedDocumentId === currentDoc.id;
        if (!bundleAppliedToCurrentDoc && currentDoc.objects.length > 0) {
          throw new Error(
            `Replacing a non-empty canvas without a bundle applied to the current document requires calling draw_load_operating_bundle with confirmation "${REPLACE_CONFIRMATION}".`
          );
        }
        const sourceBundle = input.bundle ?? state.bundle;
        if (!sourceBundle) throw new Error('No active operating bundle. Call draw_load_operating_bundle first or pass bundle.');
        const zoomPath = Array.isArray(input.zoomPath) ? input.zoomPath.map(String) : [];
        const evaluated = evaluateDrawOperatingBundle(sourceBundle, {
          baseline: state.baseline,
          zoomPath
        });
        const projected = projectBundleToDrawDocument(evaluated.bundle, {
          zoomPath: evaluated.zoom.path,
          evaluation: evaluated.evaluation,
          plan: evaluated.plan,
          baseline: state.baseline
        });
        const { before, after } = await controller.applyOperations(
          [
            { type: 'set_title', title: projected.title },
            { type: 'replace_objects', objects: projected.objects }
          ],
          drawRevision(currentDoc)
        );
        writeBundleState({
          bundle: evaluated.bundle,
          baseline: state.baseline,
          zoomPath: evaluated.zoom.path,
          appliedDocumentId: after.id
        });
        finish('update', projected.objects.map((o) => o.id), before, after, false);
        return {
          ok: true,
          zoom: evaluated.zoom,
          affectedNodeIds: evaluated.plan?.affectedNodeIds ?? [],
          boundaryAlignmentIssues: evaluated.zoom.boundary.alignmentIssues
        };
      }
    },
    {
      name: 'draw_evaluate_operating_bundle',
      title: 'Evaluate operating bundle',
      description: 'Read-only validation of an operating bundle: checks provenance/verification invariants, ontology impact closure vs baseline, workflow replay expectations, and recursive zoom boundary alignment without modifying the canvas.',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['bundle'],
        properties: {
          bundle: { type: 'object' },
          baseline: { type: 'object' },
          protectedNodeIds: { type: 'array', items: { type: 'string' } },
          zoomPath: { type: 'array', items: { type: 'string' } }
        }
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      execute: async (input) => {
        const baseline = input.baseline ?? readBundleState().baseline ?? null;
        const zoomPath = Array.isArray(input.zoomPath) ? input.zoomPath.map(String) : [];
        const protectedNodeIds = Array.isArray(input.protectedNodeIds) ? input.protectedNodeIds.map(String) : undefined;
        const evaluated = evaluateDrawOperatingBundle(input.bundle, {
          baseline: baseline as OperatingBundleV1 | null,
          zoomPath,
          protectedNodeIds
        });
        return {
          ok: true,
          authority: 'read_only',
          evaluation: evaluated.evaluation,
          plan: evaluated.plan,
          zoom: evaluated.zoom
        };
      }
    }
  );
  return wrapped;
}

type ModelContextLike = { registerTool?: (tool: unknown) => unknown; provideContext?: (context: { tools: unknown[] }) => unknown };
function asWebMcpTool(tool: DrawWebMcpTool, legacy = false) {
  return { ...tool, execute: async (input: Record<string, unknown> = {}) => {
    const result = await tool.execute(input);
    return legacy ? { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] } : result;
  } };
}

export function registerDrawWebMcpTools(tools: DrawWebMcpTool[], contexts?: { documentContext?: ModelContextLike; navigatorContext?: ModelContextLike }) {
  try {
    const doc = contexts?.documentContext ?? (typeof document === 'undefined' ? undefined : (document as Document & { modelContext?: ModelContextLike }).modelContext);
    const nav = contexts?.navigatorContext ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { modelContext?: ModelContextLike }).modelContext);
    if (typeof doc?.registerTool === 'function') { tools.forEach((tool) => doc.registerTool!(asWebMcpTool(tool))); return { api: 'registerTool' as const, registered: tools.length }; }
    const legacy = nav ?? doc;
    if (typeof legacy?.registerTool === 'function') { tools.forEach((tool) => legacy.registerTool!(asWebMcpTool(tool, true))); return { api: 'registerTool' as const, registered: tools.length }; }
    if (typeof legacy?.provideContext === 'function') { legacy.provideContext({ tools: tools.map((tool) => asWebMcpTool(tool, true)) }); return { api: 'provideContext' as const, registered: tools.length }; }
  } catch (error) { console.warn('[Draw WebMCP] registration failed', error); }
  return { api: 'none' as const, registered: 0 };
}
