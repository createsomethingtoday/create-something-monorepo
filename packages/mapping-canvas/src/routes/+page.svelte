<script lang="ts">
  import { readCanvasImport } from '$lib/import-admission';
  import NativeAgentPanel from '$lib/NativeAgentPanel.svelte';
  import ChatGPTConnection from '$lib/ChatGPTConnection.svelte';
  import './page.css';
  import AgentConnection from '$lib/AgentConnection.svelte';
  import type { DrawWebMcpTool } from '$lib/webmcp';
  import AgentActivityPanel from '$lib/AgentActivity.svelte';
  import type { AgentActivity } from '$lib/agent-activity';
  import { browser } from '$app/environment';
  import ProjectModes from '$lib/ProjectModes.svelte';
  import { loadProjects, type ProjectSummary } from '$lib/animation/storage';
  import { createConnectorResolver, connectorHeadPoints, connectorHeadScale } from '$lib/connector-geometry';
  import { arrowHeadPoints } from '$lib/arrow-geometry';
  import WorkbenchPanel from '$lib/WorkbenchPanel.svelte';
  import OperatingBundlePanel from '$lib/OperatingBundlePanel.svelte';
  import {
    RELEASE_PROMOTION_EXAMPLE_BUNDLE,
    evaluateDrawOperatingBundle,
    isOperatingBundleJson,
    operatingBundleDrawNodeId,
    projectBundleToDrawDocument,
    warmDrawOperatingBundleBloodWasm,
    type DrawOperatingBundleEvaluation
  } from '$lib/operating-bundle';
  import type { OperatingBundleV1 } from '@create-something/database-layer/operating-bundle';
  import { compileEdits, clipboardObjects, transformRoots, editBounds, visualBounds, assertLockedLayersPreserved, descendants, visibleObjects, isLayerLocked, type EditCommand } from '$lib/editing';
  import { onMount } from 'svelte';
  import { loadDocument, saveDocument } from '$lib/persistence';
  import { createRegistryPilotTools } from '$lib/session-registry-tools';
  import { activateCanvasProject } from '$lib/project-storage';
  import { commit, convert, createDocument, createObjectCenterResolver, expandCompoundIds, objectBounds, parse, redo, removeObjects, resizeGroup, restoreConversion, selectObjectIdsInBounds, serialize, uid, undo, withObjects, type CanvasDocument, type CanvasObject, type History, type Point, type Shape, type Stroke, type Tool } from '$lib/document';
  import { DEFAULT_DRAWING_COLOR, DRAWING_COLOR_PREFERENCE, DRAWING_PALETTE, isColorableObject, isDrawingColor, recolorObjects, type DrawingColor } from '$lib/palette';
  import { applyCanvasOperations, isValidCanvasTitle, type CanvasOperation } from '$lib/paired-session';
  import { connectorLabelLayout, createDrawWebMcpTools, drawRevision, registerDrawWebMcpTools, type DrawRenderedGeometry, type DrawTransitionKind } from '$lib/webmcp';
  import { beginPairing, companionStatus, discoverHosts, forgetCompanion, hasNativeBridge, hostStatus, nativeRole as readNativeRole, pairCompanion, refreshCompanion, replaceHostDocument, revokeCompanion, setCompanionOnline, submitNativeOperation, submitHostBatch, nativeHistory, invokeNative, type DiscoveredHost, type NativeRole, type NativeSessionStatus, type PairingOffer } from '$lib/native-pairing';
  import { NativeHostBatches, settleNativeHostBatch } from '$lib/native-host-batches';
  import { fitViewportToBounds, normalizeWheelDelta, panViewport, zoomViewportAt } from '$lib/viewport';
  import { createNoteInputBuffer } from '$lib/note-input';
  import { paddedSegmentBounds } from '$lib/spatial';
  import RichNote from '$lib/RichNote.svelte';
  import ToolIcon from '$lib/ToolIcon.svelte';
  import { layoutNoteContent, normalizeNoteContent, noteContentText, plainNoteContent, type NoteBlockType, type NoteContent, type NoteRun } from '$lib/note-content';

  const tools: { id: Tool; label: string; key: string }[] = [
    { id: 'select', label: 'Select', key: 'V' }, { id: 'pen', label: 'Pen', key: 'P' },
    { id: 'eraser', label: 'Eraser', key: 'E' }, { id: 'rectangle', label: 'Rectangle', key: 'R' },
    { id: 'ellipse', label: 'Ellipse', key: 'O' }, { id: 'arrow', label: 'Arrow', key: 'A' },
    { id: 'note', label: 'Note', key: 'N' }, { id: 'connector', label: 'Connector', key: 'C' },
    { id: 'group', label: 'Group', key: 'G' }, { id: 'pan', label: 'Pan', key: 'H' }
  ];
  const TOOL_SIDEBAR_PREFERENCE = 'mapping-canvas-tool-sidebar-collapsed';
  const DRAW_DOCUMENT_LOCK = 'draw-active-document';
  const canonicalUrl = 'https://draw.createsomething.agency/';
  const publicTitle = 'Draw — Drawing Canvas for Mapping Meetings';
  const publicDescription = 'A local-first drawing canvas for mapping meetings, spatial notes, shapes, connectors, groups, and portable JSON, SVG, or PNG exports.';
  const socialImage = `${canonicalUrl}og-image.png`;
  const organizationSchema = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': 'https://createsomething.ltd/#organization',
    name: 'CREATE SOMETHING',
    url: 'https://createsomething.agency',
    logo: 'https://createsomething.ltd/icon-512.png'
  };
  const applicationSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    '@id': `${canonicalUrl}#application`,
    name: 'Draw',
    alternateName: 'Mapping Canvas',
    url: canonicalUrl,
    applicationCategory: 'DesignApplication',
    operatingSystem: 'Any',
    browserRequirements: 'Requires JavaScript and a modern browser',
    description: publicDescription,
    isAccessibleForFree: true,
    image: socialImage,
    publisher: { '@id': organizationSchema['@id'] },
    featureList: [
      'Free-form pen and shape drawing',
      'Spatial notes, connectors, and groups',
      'Local-first browser storage',
      'JSON, SVG, and PNG export'
    ]
  };
  const jsonLd = (schema: unknown) => `<script type="application/ld+json">${JSON.stringify(schema).replace(/</g, '\\u003c')}</scr` + 'ipt>';

  let history = $state<History>({ past: [], present: createDocument(), future: [] });
  let temporaryPan: Tool | null = null;
  let selectedIds = $state<string[]>([]), tool = $state<Tool>('pen'), drawing = $state(false);
  let nativeShell = $state(false);
  let nativeRole = $state<NativeRole>('web'), pairingOpen = $state(false), pairingBusy = $state(false);
  let pairingOffer = $state<PairingOffer | null>(null), discoveredHosts = $state<DiscoveredHost[]>([]), selectedHost = $state<DiscoveredHost | null>(null), pairingCode = $state('');
  let nativeSession = $state<NativeSessionStatus>({});
  const hostBatches = new NativeHostBatches();
  let sidebarCollapsed = $state(false);
  let bundlePanelOpen = $state(false);
  let bundleJson = $state('');
  let bundleError = $state<string | null>(null);
  let activeOperatingBundle = $state<OperatingBundleV1 | null>(null);
  let operatingBundleBaseline = $state<OperatingBundleV1 | null>(null);
  let operatingBundleZoomPath = $state<string[]>([]);
  let operatingBundleResult = $state<DrawOperatingBundleEvaluation | null>(null);
  let appliedOperatingBundle = $state<OperatingBundleV1 | null>(null);
  let appliedOperatingBundleDocId = $state<string | null>(null);
  let shortcutsDialog: HTMLDialogElement;
  let importErrorDialog: HTMLDialogElement;
  let drawingColor = $state<DrawingColor>(DEFAULT_DRAWING_COLOR);
  let start = $state<Point | null>(null), draftPoints = $state<Point[]>([]), draftShape = $state<Shape | null>(null);
  let movingObjectId = $state<string | null>(null), dragLast = $state<Point | null>(null), dragOrigin = $state<CanvasDocument | null>(null), dragMoved = $state(false);
  let resizingGroupId = $state<string | null>(null), resizeOrigin = $state<CanvasDocument | null>(null), resizeMoved = $state(false);
  let lasso = $state<{ from: Point; to: Point } | null>(null), conversionOpen = $state(false), status = $state('Loading local canvas…'), ready = $state(false);
  let companionResetArmed = $state(false);
  type ManagedShare = { shareId: string; url: string; token: string; revision: number; expiresAt: string | null };
  let share = $state<ManagedShare | null>(null), sharing = $state(false);
  let replacingDocument = $state(false);
  let companionResetTimer: ReturnType<typeof setTimeout> | undefined;
  let shareExpiryTimer: ReturnType<typeof setTimeout> | undefined;
  let surface: SVGSVGElement, canvasContent: SVGGElement, fileInput = $state<HTMLInputElement | null>(null), viewportWidth = $state(1200), viewportHeight = $state(800);
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const persistedCanvasVersions = new Map<string, string | null>();
  let mirrorTimer: ReturnType<typeof setInterval> | undefined;
  let nativeTail: Promise<void> = Promise.resolve();
  let agentMutationTail: Promise<void> = Promise.resolve();
  let agentMutationActive = $state(false);
  let nativeOptimisticVersion = 0;
  let nativeConflictEpoch = 0;
  let agentTransition = $state<{ id: string; kind: DrawTransitionKind; affectedIds: string[] } | null>(null);
  let agentTransitionTimer: ReturnType<typeof setTimeout> | undefined;
  let agentActivity = $state<AgentActivity | null>(null);
  let followAgent = $state(false), reduceAgentMotion = $state(false), activityNow = $state(Date.now());
  let agentCameraActive = $state(false);
  let agentCameraTimer: ReturnType<typeof setTimeout> | undefined;
  let wheelTimer = $state<ReturnType<typeof setTimeout> | undefined>(undefined);
  const activeTouches = new Map<number, { x: number; y: number }>();
  let pinch = $state<{ distance: number; world: Point; origin: CanvasDocument['viewport'] } | null>(null);
  let pendingTouchAction = $state<{ pointerId: number; point: Point; tool: 'note' | 'group' } | null>(null);
  const noteInput = createNoteInputBuffer(commitNoteText);
  const document = $derived(history.present), viewport = $derived(document.viewport);
  const objectIndex = $derived(new Map(document.objects.map((object) => [object.id, object])));
  const resolveConnector = $derived(createConnectorResolver(document.objects));
  const connectorLabels = $derived(connectorLabelLayout(document.objects));
  const selectedIdSet = $derived(new Set(selectedIds));
  const agentAffectedIdSet = $derived(new Set(agentTransition?.affectedIds ?? []));
  const resolveObjectCenter = $derived(createObjectCenterResolver(document.objects));
  const selectedObjects = $derived(document.objects.filter(({ id }) => selectedIdSet.has(id)));
  const paletteVisible = $derived(['pen', 'rectangle', 'ellipse', 'arrow'].includes(tool) || selectedObjects.some(isColorableObject));
  const visibleLayers = $derived(visibleObjects(document));
  const currentActivity = $derived(agentActivity?.documentId === document.id ? agentActivity : null);
  const attentionIds = $derived(new Set(currentActivity?.action && (currentActivity.action.state === 'running' || activityNow - currentActivity.action.updatedAt < 4000) ? currentActivity.action.ids : []));
  const attentionObjects = $derived(visibleLayers.filter(o => attentionIds.has(o.id)).slice(0, 20));

  const renderObjects = $derived([...visibleLayers.filter(o=>o.kind==='group'),...visibleLayers.filter(o=>o.kind!=='group')]);
  const selectionRoots = $derived(transformRoots(document, selectedIds));
  const selectionBounds = $derived(editBounds(selectionRoots));
  let panelOpen = $state(true);
  const inspectorAvailable = $derived(nativeRole === 'web' || nativeRole === 'host');
  const inspectorOpen = $derived(inspectorAvailable && panelOpen);
  let projects = $state<ProjectSummary[]>([]);
  let emptyDismissed = $state(false);
  let transformGesture = $state<{ before: CanvasDocument; ids: string[]; start: Point; bounds: ReturnType<typeof editBounds>; rotation: number; mode: 'resize' | 'rotate' } | null>(null);
  const transform = $derived(`translate(${viewport.x} ${viewport.y}) scale(${viewport.zoom})`);

  let connectionTools = $state.raw<DrawWebMcpTool[]>([]);

  onMount(() => {
    nativeShell = hasNativeBridge();
    const narrowViewport = window.matchMedia('(max-width: 820px)');
    panelOpen = !narrowViewport.matches;
    const closeInspectorOnNarrow = () => {
      if (!narrowViewport.matches) return;
      if (window.document.activeElement?.closest('#draw-inspector')) {
        window.document.getElementById('draw-layers-toggle')?.focus();
      }
      panelOpen = false;
    };
    const dismissInspector = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented || !panelOpen || !narrowViewport.matches || (shortcutsDialog?.open || importErrorDialog?.open)) return;
      if (!window.document.activeElement?.closest('#draw-inspector, #draw-layers-toggle')) return;
      event.preventDefault();
      panelOpen = false;
      window.document.getElementById('draw-layers-toggle')?.focus();
    };
    narrowViewport.addEventListener('change', closeInspectorOnNarrow);
    window.addEventListener('keydown', dismissInspector, true);
    try { const savedColor = localStorage.getItem(DRAWING_COLOR_PREFERENCE); if (isDrawingColor(savedColor)) drawingColor = savedColor; } catch { /* Preference persistence is optional. */ }
    try { sidebarCollapsed = localStorage.getItem(TOOL_SIDEBAR_PREFERENCE) === 'true'; } catch { /* Preference persistence is optional. */ }
    restoreManagedShare(history.present.id);
    void warmDrawOperatingBundleBloodWasm();
    void initializeSession().then(async()=>{projects=await loadProjects();});
    connectionTools = createDrawWebMcpTools({
      getState: agentState,
      applyOperations: (operations, expectedRevision) => queueAgentMutation(() => {
        const currentRevision = drawRevision(document);
        if (expectedRevision && expectedRevision !== currentRevision) throw new Error(`Canvas revision is stale. Inspect again and retry with revision ${currentRevision}.`);
        return applyAgentOperations(operations);
      }),
      select: (ids) => { assertAgentControlReady(); const existing = new Set(document.objects.map(({ id }) => id)); selectedIds = [...expandCompoundIds(document, ids.filter((id) => existing.has(id)))]; status = selectedIds.length ? `Agent focused ${selectedIds.length} object${selectedIds.length === 1 ? '' : 's'}` : 'Agent cleared selection'; },
      setTool: (next) => { assertAgentControlReady(); tool = next; status = `Agent selected ${next} tool`; },
      undo: () => queueAgentMutation(() => browserLocalHistory('undo')),
      redo: () => queueAgentMutation(() => browserLocalHistory('redo')),
      reset: () => queueAgentMutation(resetCanvasFromAgent),
      animate: showAgentTransition,
      activity: value => { agentActivity = value; activityNow = Date.now(); if (followAgent && value.action?.state === 'completed' && value.action.tool === 'draw_inspect' && value.action.ids.length) followAttention(value.action.ids); },
      focus: (target) => queueAgentMutation(() => focusAgentCamera(target)),
      renderedGeometry: readRenderedGeometry,
      shareStatus: () => { const managed = currentManagedShare(); return managed ? { shareId: managed.shareId, url: new URL(managed.url, location.origin).href, revision: managed.revision, expiresAt: managed.expiresAt } : null; },
      publishSnapshot: publishSnapshotForAgent,
      updateSnapshot: updateSnapshotForAgent,
      revokeSnapshot: revokeSnapshotForAgent,
      getOperatingBundleState: () => ({
        bundle: activeOperatingBundle,
        baseline: operatingBundleBaseline,
        zoomPath: operatingBundleZoomPath,
        appliedDocumentId:
          appliedOperatingBundle !== null && appliedOperatingBundle === activeOperatingBundle
            ? appliedOperatingBundleDocId
            : null
      }),
      setOperatingBundleState: (next) => {
        const bundleChanged =
          next.bundle !== activeOperatingBundle ||
          next.baseline !== operatingBundleBaseline ||
          JSON.stringify(next.zoomPath) !== JSON.stringify(operatingBundleZoomPath);
        activeOperatingBundle = next.bundle;
        operatingBundleBaseline = next.baseline;
        operatingBundleZoomPath = next.zoomPath;
        appliedOperatingBundleDocId = next.appliedDocumentId ?? null;
        appliedOperatingBundle = next.appliedDocumentId ? next.bundle : null;
        if (!next.bundle) {
          operatingBundleResult = null;
          bundleError = null;
        } else if (bundleChanged || !operatingBundleResult) {
          bundleJson = JSON.stringify(next.bundle, null, 2);
          operatingBundleResult = evaluateDrawOperatingBundle(next.bundle, { baseline: next.baseline, zoomPath: next.zoomPath });
          bundleError = null;
        }
      }
    });
    if (!nativeShell && new URLSearchParams(window.location.search).get('registryPilot') === '1') {
      connectionTools = [...connectionTools, ...createRegistryPilotTools(connectionTools, () => document, persistCurrentDocument)];
    }
    const webMcp = registerDrawWebMcpTools(connectionTools);
    if (webMcp.registered) status = `${webMcp.registered} agent tools ready · loading local canvas…`;
    const activityTimer = setInterval(() => activityNow = Date.now(), 1000);
    const resize = () => { viewportWidth = surface?.clientWidth || window.innerWidth; viewportHeight = surface?.clientHeight || window.innerHeight; };
    const surfaceObserver = new ResizeObserver(resize);
    const storage = (event: StorageEvent) => { if (event.key === `draw-share:${history.present.id}`) restoreManagedShare(history.present.id); };
    resize(); surfaceObserver.observe(surface); window.addEventListener('resize', resize); window.addEventListener('keydown', keydown); window.addEventListener('copy', copySelection); window.addEventListener('paste', pasteSelection); window.addEventListener('keyup', keyup); window.addEventListener('blur', releasePan); window.addEventListener('storage', storage);
    mirrorTimer = setInterval(() => void refreshMirroredState(), 750);
    if (import.meta.env.PROD) navigator.serviceWorker?.register('/service-worker.js').catch(() => undefined);
    return () => { narrowViewport.removeEventListener('change', closeInspectorOnNarrow); window.removeEventListener('keydown', dismissInspector, true); clearInterval(activityTimer); noteInput.flushAll(); surfaceObserver.disconnect(); clearInterval(mirrorTimer); clearTimeout(agentTransitionTimer); clearTimeout(agentCameraTimer); clearTimeout(wheelTimer); clearTimeout(shareExpiryTimer); window.removeEventListener('resize', resize); window.removeEventListener('keydown', keydown); window.removeEventListener('copy', copySelection); window.removeEventListener('paste', pasteSelection); window.removeEventListener('keyup', keyup); window.removeEventListener('blur', releasePan); window.removeEventListener('storage', storage); };
  });

  function queueAgentMutation<T>(action: () => Promise<T> | T): Promise<T> {
    const queued = agentMutationTail.then(async () => {
      assertAgentControlReady();
      agentMutationActive = true;
      try { return await action(); }
      finally { agentMutationActive = false; }
    });
    agentMutationTail = queued.then(() => undefined, () => undefined);
    return queued;
  }

  function assertAgentControlReady() {
    if (!ready) throw new Error('Draw is still loading. Try the tool again.');
    if (sharing || replacingDocument) throw new Error('Wait for the active snapshot or document replacement to finish.');
    if (transformGesture || drawing || pinch || pendingTouchAction || resizingGroupId || resizeOrigin || movingObjectId || dragOrigin || noteInput.hasPending()) throw new Error('Finish the active human gesture before applying an agent control.');
  }

  function agentState() {
    assertAgentControlReady();
    return { document: JSON.parse(JSON.stringify(document)) as CanvasDocument, selectedIds: [...selectedIds], tool, canUndo: history.past.length > 0, canRedo: history.future.length > 0, surface: { width: viewportWidth, height: viewportHeight } };
  }

  async function settledRender() {
    const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const deadline = performance.now() + 1_200;
    while ((agentTransition || agentCameraActive) && performance.now() < deadline) await nextFrame();
    if (agentTransition || agentCameraActive) throw new Error('Draw rendering did not settle before geometry inspection. Try again.');
    await nextFrame();
    await nextFrame();
  }

  async function readRenderedGeometry(input: { ids?: string[]; limit: number }): Promise<DrawRenderedGeometry> {
    assertAgentControlReady();
    if (nativeShell || nativeRole !== 'web') throw new Error('Rendered geometry is limited to the browser-local web canvas.');
    await settledRender();
    assertAgentControlReady();

    const surfaceRect = surface.getBoundingClientRect();
    const contentMatrix = canvasContent.getScreenCTM();
    if (!contentMatrix) throw new Error('Draw could not resolve the rendered canvas transform.');
    const inverse = contentMatrix.inverse();
    const viewportBounds = (rect: DOMRect): { x: number; y: number; width: number; height: number } => ({
      x: rect.left - surfaceRect.left,
      y: rect.top - surfaceRect.top,
      width: rect.width,
      height: rect.height
    });
    const worldBounds = (rect: DOMRect): { x: number; y: number; width: number; height: number } => {
      const corners = [
        new DOMPoint(rect.left, rect.top), new DOMPoint(rect.right, rect.top),
        new DOMPoint(rect.right, rect.bottom), new DOMPoint(rect.left, rect.bottom)
      ].map((point) => point.matrixTransform(inverse));
      const xs = corners.map(({ x }) => x), ys = corners.map(({ y }) => y);
      const x = Math.min(...xs), y = Math.min(...ys);
      return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
    };
    const clipped = (bounds: { x: number; y: number; width: number; height: number }) => bounds.x < 0 || bounds.y < 0 || bounds.x + bounds.width > surfaceRect.width || bounds.y + bounds.height > surfaceRect.height;
    const requested = input.ids ? new Set(input.ids) : undefined;
    const matches = document.objects.filter(({ id }) => !requested || requested.has(id));
    const selected = matches.slice(0, input.limit);
    const existingIds = new Set(document.objects.map(({ id }) => id));
    const missingIds = input.ids?.filter((id) => !existingIds.has(id)) ?? [];
    const colorProbe = window.document.createElement('canvas'); colorProbe.width = 1; colorProbe.height = 1;
    const colorContext = colorProbe.getContext('2d', { willReadFrequently: true });
    const visibleStroke = (element: SVGGraphicsElement) => {
      const style = getComputedStyle(element), opacity = Number.parseFloat(style.opacity), strokeOpacity = Number.parseFloat(style.strokeOpacity);
      if (style.stroke === 'none' || opacity === 0 || strokeOpacity === 0) return false;
      if (!colorContext) return style.stroke !== 'transparent';
      colorContext.clearRect(0, 0, 1, 1); colorContext.fillStyle = '#000'; colorContext.fillStyle = style.stroke; colorContext.fillRect(0, 0, 1, 1);
      return colorContext.getImageData(0, 0, 1, 1).data[3] > 0;
    };
    const paintedRect = (element: SVGGraphicsElement) => {
      const rect = element.getBoundingClientRect(), matrix = element.getScreenCTM(), style = getComputedStyle(element);
      const strokeWidth = style.stroke === 'none' ? 0 : Number.parseFloat(style.strokeWidth);
      if (!matrix || !Number.isFinite(strokeWidth) || strokeWidth <= 0) return rect;
      const scale = Math.max(Math.hypot(matrix.a, matrix.b), Math.hypot(matrix.c, matrix.d));
      const inset = strokeWidth * scale / 2;
      return new DOMRect(rect.left - inset, rect.top - inset, rect.width + inset * 2, rect.height + inset * 2);
    };
    const decoratedLineRect = (line: SVGLineElement) => {
      const rect = paintedRect(line), matrix = line.getScreenCTM();
      if (!line.hasAttribute('marker-end') || !matrix) return rect;
      const start = new DOMPoint(line.x1.baseVal.value, line.y1.baseVal.value).matrixTransform(matrix), end = new DOMPoint(line.x2.baseVal.value, line.y2.baseVal.value).matrixTransform(matrix);
      const points = arrowHeadPoints(start, end, Math.hypot(matrix.a, matrix.b));
      const left = Math.min(rect.left, ...points.map(({ x }) => x)), top = Math.min(rect.top, ...points.map(({ y }) => y));
      const right = Math.max(rect.right, ...points.map(({ x }) => x)), bottom = Math.max(rect.bottom, ...points.map(({ y }) => y));
      return new DOMRect(left, top, right - left, bottom - top);
    };
    const unionRect = (first: DOMRect, second: DOMRect) => {
      const left = Math.min(first.left, second.left), top = Math.min(first.top, second.top);
      return new DOMRect(left, top, Math.max(first.right, second.right) - left, Math.max(first.bottom, second.bottom) - top);
    };
    const rendered = selected.flatMap((object) => {
      const element = surface.querySelector<SVGGraphicsElement>(`[data-object-id="${CSS.escape(object.id)}"]`);
      if (!element) return [];
      if (!(element instanceof SVGGElement) && !visibleStroke(element)) return [];
      if ((element instanceof SVGRectElement && (!element.width.baseVal.value || !element.height.baseVal.value))
        || (element instanceof SVGEllipseElement && (!element.rx.baseVal.value || !element.ry.baseVal.value))) return [];
      let rect = element instanceof SVGGElement
        ? [...element.querySelectorAll<SVGGraphicsElement>(':scope > :not([data-ui="true"])')].reduce<DOMRect | undefined>((bounds, child) => {
            const childBounds = paintedRect(child);
            if (!bounds) return DOMRect.fromRect(childBounds);
            return unionRect(bounds, childBounds);
          }, undefined) ?? paintedRect(element)
        : element instanceof SVGLineElement ? decoratedLineRect(element) : paintedRect(element);
      if (object.kind === 'connector') {
        const head = element.parentElement?.querySelector<SVGPolygonElement>('.connector-head');
        if (head) rect = unionRect(rect, paintedRect(head));
        const label = element.parentElement?.querySelector<SVGTextElement>('.connector-label');
        if (label) rect = unionRect(rect, paintedRect(label));
      }
      const view = viewportBounds(rect);
      return [{ id: object.id, kind: object.kind, worldBounds: worldBounds(rect), viewportBounds: view, clipped: clipped(view) }];
    });
    const byId = new Map(document.objects.map((object) => [object.id, object]));
    const connectors = selected.flatMap((object) => {
      if (object.kind !== 'connector') return [];
      const line = surface.querySelector<SVGLineElement>(`line[data-object-id="${CSS.escape(object.id)}"]`);
      if (!line) return [];
      const label = line.parentElement?.querySelector<SVGTextElement>('.connector-label');
      const labelRect = label ? paintedRect(label) : undefined;
      return [{
        id: object.id,
        fromId: object.fromId,
        toId: object.toId,
        route: [{ x: line.x1.baseVal.value, y: line.y1.baseVal.value }, { x: line.x2.baseVal.value, y: line.y2.baseVal.value }],
        ...(labelRect ? { labelBounds: { worldBounds: worldBounds(labelRect), viewportBounds: viewportBounds(labelRect) } } : {})
      }];
    });
    const connectorById = new Map(connectors.map((connector) => [connector.id, connector]));
    const contains = (groupId: string, candidateId: string) => {
      const group = byId.get(groupId);
      const visited = new Set<string>(), stack = group?.kind === 'group' ? [...group.childIds] : [];
      while (stack.length) {
        const id = stack.pop()!;
        if (id === candidateId) return true;
        if (visited.has(id)) continue;
        visited.add(id);
        const child = byId.get(id);
        if (child?.kind === 'group') stack.push(...child.childIds);
      }
      return false;
    };
    const overlapBounds = (first: { x: number; y: number; width: number; height: number }, second: { x: number; y: number; width: number; height: number }) => {
      const x = Math.max(first.x, second.x), y = Math.max(first.y, second.y);
      const right = Math.min(first.x + first.width, second.x + second.width);
      const bottom = Math.min(first.y + first.height, second.y + second.height);
      return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : undefined;
    };
    const segmentHitsBounds = (start: { x: number; y: number }, end: { x: number; y: number }, bounds: { x: number; y: number; width: number; height: number }, padding = 1) => {
      const expanded = { x: bounds.x - padding, y: bounds.y - padding, width: bounds.width + padding * 2, height: bounds.height + padding * 2 };
      let minimum = 0, maximum = 1;
      for (const [origin, delta, low, high] of [[start.x, end.x - start.x, expanded.x, expanded.x + expanded.width], [start.y, end.y - start.y, expanded.y, expanded.y + expanded.height]] as const) {
        if (delta === 0) { if (origin < low || origin > high) return false; continue; }
        const first = (low - origin) / delta, second = (high - origin) / delta;
        minimum = Math.max(minimum, Math.min(first, second)); maximum = Math.min(maximum, Math.max(first, second));
        if (minimum > maximum) return false;
      }
      return true;
    };
    const markerPoints = arrowHeadPoints;
    type PaintSegment = { start: { x: number; y: number }; end: { x: number; y: number }; padding: number };
    const paintGeometry = (object: CanvasObject, entry: typeof rendered[number]) => {
      const segments: PaintSegment[] = [], rects: Array<{ x: number; y: number; width: number; height: number }> = [], polygons: Array<Array<{ x: number; y: number }>> = [];
      const addLine = (start: { x: number; y: number }, end: { x: number; y: number }, padding = (object.strokeWidth || 2)/2) => segments.push({ start, end, padding });
      const addBody = (x:number,y:number,width:number,height:number) => polygons.push([{x,y},{x:x+width,y},{x:x+width,y:y+height},{x,y:y+height}]);
      if (object.kind === 'stroke') {
        for (let index = 1; index < object.points.length; index += 1) addLine(object.points[index - 1], object.points[index], object.width / 2);
        if(object.fill && object.fill !== 'none' && object.points.length >= 3) polygons.push([...object.points]);
      }
      else if (object.kind === 'arrow') { addLine(object.from, object.to); polygons.push(markerPoints(object.from, object.to)); }
      else if (object.kind === 'connector') { const connector = connectorById.get(object.id); if (connector) { addLine(connector.route[0], connector.route[1]); polygons.push(connectorHeadPoints(connector.route[0], connector.route[1])); if (connector.labelBounds) rects.push(connector.labelBounds.worldBounds); } }
      else if (object.kind === 'rectangle') { const left = Math.min(object.from.x, object.to.x), right = Math.max(object.from.x, object.to.x), top = Math.min(object.from.y, object.to.y), bottom = Math.max(object.from.y, object.to.y); addLine({ x: left, y: top }, { x: right, y: top }); addLine({ x: right, y: top }, { x: right, y: bottom }); addLine({ x: right, y: bottom }, { x: left, y: bottom }); addLine({ x: left, y: bottom }, { x: left, y: top }); }
      else if (object.kind === 'ellipse') {
        const center = { x: (object.from.x + object.to.x) / 2, y: (object.from.y + object.to.y) / 2 }, radius = { x: Math.abs(object.to.x - object.from.x) / 2, y: Math.abs(object.to.y - object.from.y) / 2 };
        const renderedRadius = Math.max(entry.viewportBounds.width, entry.viewportBounds.height) / 2, maximumError = .25;
        const estimatedSegments = Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - maximumError / Math.max(maximumError, renderedRadius))));
        const segmentCount = Math.max(48, Math.min(4_096, Number.isFinite(estimatedSegments) ? estimatedSegments : 4_096));
        const points = Array.from({ length: segmentCount + 1 }, (_, index) => ({ x: center.x + Math.cos(index / segmentCount * Math.PI * 2) * radius.x, y: center.y + Math.sin(index / segmentCount * Math.PI * 2) * radius.y }));
        for (let index = 1; index < points.length; index += 1) {
          const middleAngle = (index - .5) / segmentCount * Math.PI * 2;
          const sagitta = (1 - Math.cos(Math.PI / segmentCount)) * Math.hypot(radius.x * Math.cos(middleAngle), radius.y * Math.sin(middleAngle));
          addLine(points[index - 1], points[index], (object.strokeWidth || 2)/2 + sagitta);
          if(object.fill && object.fill!=='none') polygons.push([center,points[index-1],points[index]]);
        }
      }
      else if (object.kind === 'group') {
        addBody(object.x-1,object.y-1,object.width+2,object.height+2);
        const label = surface.querySelector<SVGGraphicsElement>(`[data-object-id="${CSS.escape(object.id)}"] .group-label`);
        if (label) { const box=label.getBBox(); const padding=Number.parseFloat(getComputedStyle(label).strokeWidth)||0; addBody(box.x-padding/2,box.y-padding/2,box.width+padding,box.height+padding); }
      }
      else if (object.kind === 'note') addBody(object.x-1,object.y-1,object.width+2,object.height+2);
      if(object.kind==='rectangle' && object.fill && object.fill!=='none') {
        const a=object.from,b=object.to,c={x:b.x,y:a.y},d={x:a.x,y:b.y};polygons.push([a,c,b],[a,b,d]);
      }
      if(object.rotation) {
        const b=editBounds([object]),cx=b.x+b.width/2,cy=b.y+b.height/2,r=object.rotation*Math.PI/180;
        const rotate=(p:Point)=>({x:cx+(p.x-cx)*Math.cos(r)-(p.y-cy)*Math.sin(r),y:cy+(p.x-cx)*Math.sin(r)+(p.y-cy)*Math.cos(r)});
        for(const segment of segments){segment.start=rotate(segment.start);segment.end=rotate(segment.end);}
        for(let i=0;i<polygons.length;i++) polygons[i]=polygons[i].map(rotate);
      }
      return { segments, rects, polygons };
    };
    const pointSegmentDistance = (point: { x: number; y: number }, segment: PaintSegment) => { const dx = segment.end.x - segment.start.x, dy = segment.end.y - segment.start.y, lengthSquared = dx * dx + dy * dy, t = lengthSquared ? Math.max(0, Math.min(1, ((point.x - segment.start.x) * dx + (point.y - segment.start.y) * dy) / lengthSquared)) : 0; return Math.hypot(point.x - (segment.start.x + t * dx), point.y - (segment.start.y + t * dy)); };
    const segmentDistance = (first: PaintSegment, second: PaintSegment) => {
      const cross = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      const firstSides = [cross(first.start, first.end, second.start), cross(first.start, first.end, second.end)], secondSides = [cross(second.start, second.end, first.start), cross(second.start, second.end, first.end)];
      const projectionsOverlap = Math.max(Math.min(first.start.x, first.end.x), Math.min(second.start.x, second.end.x)) <= Math.min(Math.max(first.start.x, first.end.x), Math.max(second.start.x, second.end.x)) && Math.max(Math.min(first.start.y, first.end.y), Math.min(second.start.y, second.end.y)) <= Math.min(Math.max(first.start.y, first.end.y), Math.max(second.start.y, second.end.y));
      if (projectionsOverlap && firstSides[0] * firstSides[1] <= 0 && secondSides[0] * secondSides[1] <= 0) return 0;
      return Math.min(pointSegmentDistance(first.start, second), pointSegmentDistance(first.end, second), pointSegmentDistance(second.start, first), pointSegmentDistance(second.end, first));
    };
    type SegmentNode = { minX: number; maxX: number; minY: number; maxY: number; count: number; segments?: PaintSegment[]; left?: SegmentNode; right?: SegmentNode };
    const segmentTrees = new WeakMap<PaintSegment[], SegmentNode | undefined>();
    const segmentTree = (segments: PaintSegment[]) => {
      if (segmentTrees.has(segments)) return segmentTrees.get(segments);
      const build = (items: PaintSegment[]): SegmentNode | undefined => {
        if (!items.length) return undefined;
        const node = { ...paddedSegmentBounds(items)!, count: items.length };
        if (items.length <= 8) return { ...node, segments: items };
        const horizontal = node.maxX - node.minX >= node.maxY - node.minY, sorted = [...items].sort((a, b) => (horizontal ? (a.start.x + a.end.x) - (b.start.x + b.end.x) : (a.start.y + a.end.y) - (b.start.y + b.end.y)));
        const middle = Math.ceil(sorted.length / 2);
        return { ...node, left: build(sorted.slice(0, middle)), right: build(sorted.slice(middle)) };
      };
      const tree = build(segments); segmentTrees.set(segments, tree); return tree;
    };
    const segmentsOverlap = (first: PaintSegment[], second: PaintSegment[]) => {
      const a = segmentTree(first), b = segmentTree(second);
      if (!a || !b) return false;
      const stack: Array<[SegmentNode, SegmentNode]> = [[a, b]];
      while (stack.length) {
        const [left, right] = stack.pop()!;
        if (left.maxX < right.minX || right.maxX < left.minX || left.maxY < right.minY || right.maxY < left.minY) continue;
        if (left.segments && right.segments) {
          if (left.segments.some((segment) => right.segments!.some((candidate) => segmentDistance(segment, candidate) <= segment.padding + candidate.padding))) return true;
          continue;
        }
        if (!right.segments && (left.segments || right.count >= left.count)) { if (right.left) stack.push([left, right.left]); if (right.right) stack.push([left, right.right]); }
        else { if (left.left) stack.push([left.left, right]); if (left.right) stack.push([left.right, right]); }
      }
      return false;
    };
    const polygonEdges = (polygon: Array<{ x: number; y: number }>) => polygon.map((start, index) => ({ start, end: polygon[(index + 1) % polygon.length], padding: 0 }));
    // Match SVG/Canvas's default nonzero fill rule, including concave freehand paths.
    const pointInPolygon = (point: Point, polygon: Point[]) => {
      let winding=0;
      for(let index=0;index<polygon.length;index++) {
        const a=polygon[index],b=polygon[(index+1)%polygon.length];
        const cross=(b.x-a.x)*(point.y-a.y)-(b.y-a.y)*(point.x-a.x);
        if(Math.abs(cross)<1e-8 && point.x>=Math.min(a.x,b.x) && point.x<=Math.max(a.x,b.x) && point.y>=Math.min(a.y,b.y) && point.y<=Math.max(a.y,b.y)) return true;
        if(a.y<=point.y && b.y>point.y && cross>0) winding++;
        else if(a.y>point.y && b.y<=point.y && cross<0) winding--;
      }
      return winding!==0;
    };
    const polygonHitsRect = (polygon: Array<{ x: number; y: number }>, rect: { x: number; y: number; width: number; height: number }) => {
      const corners = [{ x: rect.x, y: rect.y }, { x: rect.x + rect.width, y: rect.y }, { x: rect.x + rect.width, y: rect.y + rect.height }, { x: rect.x, y: rect.y + rect.height }];
      return polygonEdges(polygon).some((edge) => segmentHitsBounds(edge.start, edge.end, rect, 0)) || corners.some((corner) => pointInPolygon(corner, polygon)) || polygon.some((point) => point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height);
    };
    const polygonHitsSegment = (polygon: Array<{ x: number; y: number }>, segment: PaintSegment) => pointInPolygon(segment.start, polygon) || pointInPolygon(segment.end, polygon) || polygonEdges(polygon).some((edge) => segmentDistance(edge, segment) <= segment.padding);
    const polygonsOverlap = (first: Array<{ x: number; y: number }>, second: Array<{ x: number; y: number }>) => first.some((point) => pointInPolygon(point, second)) || second.some((point) => pointInPolygon(point, first)) || polygonEdges(first).some((edge) => polygonEdges(second).some((candidate) => segmentDistance(edge, candidate) === 0));
    const paintHitsRect = (paint: ReturnType<typeof paintGeometry>, rect: { x: number; y: number; width: number; height: number }) => paint.rects.some((candidate) => overlapBounds(candidate, rect)) || paint.segments.some((segment) => segmentHitsBounds(segment.start, segment.end, rect, segment.padding)) || paint.polygons.some((polygon) => polygonHitsRect(polygon, rect));
    const paintCache = new Map<string, ReturnType<typeof paintGeometry>>();
    const paintFor = (object: CanvasObject, entry: typeof rendered[number]) => { const cached = paintCache.get(object.id); if (cached) return cached; const paint = paintGeometry(object, entry); paintCache.set(object.id, paint); return paint; };
    const paintsOverlap = (a: ReturnType<typeof paintGeometry>, b: ReturnType<typeof paintGeometry>) => {
      if (a.rects.some((rect) => b.rects.some((candidate) => overlapBounds(rect, candidate)))) return true;
      if (a.segments.some((segment) => b.rects.some((rect) => segmentHitsBounds(segment.start, segment.end, rect, segment.padding))) || b.segments.some((segment) => a.rects.some((rect) => segmentHitsBounds(segment.start, segment.end, rect, segment.padding)))) return true;
      if (segmentsOverlap(a.segments, b.segments)) return true;
      if (a.polygons.some((polygon) => b.rects.some((rect) => polygonHitsRect(polygon, rect))) || b.polygons.some((polygon) => a.rects.some((rect) => polygonHitsRect(polygon, rect)))) return true;
      if (a.polygons.some((polygon) => b.segments.some((segment) => polygonHitsSegment(polygon, segment))) || b.polygons.some((polygon) => a.segments.some((segment) => polygonHitsSegment(polygon, segment)))) return true;
      return a.polygons.some((polygon) => b.polygons.some((candidate) => polygonsOverlap(polygon, candidate)));
    };
    const paintedOverlap = (firstObject: CanvasObject, first: typeof rendered[number], secondObject: CanvasObject, second: typeof rendered[number]) => paintsOverlap(paintFor(firstObject, first), paintFor(secondObject, second));
    const connectorContactPoint = (id: string) => {
      const connector = connectorById.get(id);
      if (connector) return { x: (connector.route[0].x + connector.route[1].x) / 2, y: (connector.route[0].y + connector.route[1].y) / 2 };
      const object = byId.get(id);
      return object ? resolveObjectCenter(object) : undefined;
    };
    const connectorPaintPastContacts = (object: Extract<CanvasObject, { kind: 'connector' }>, entry: typeof rendered[number], contacts: Point[]) => {
      const paint = paintFor(object, entry), cut = (segment: PaintSegment, contact: Point) => {
        const dx = segment.end.x - segment.start.x, dy = segment.end.y - segment.start.y, lengthSquared = dx * dx + dy * dy;
        if (!lengthSquared) return [];
        const distance = Math.sqrt(lengthSquared), t = Math.max(0, Math.min(1, ((contact.x - segment.start.x) * dx + (contact.y - segment.start.y) * dy) / lengthSquared));
        const nearest = { x: segment.start.x + dx * t, y: segment.start.y + dy * t }, perpendicular = Math.hypot(contact.x - nearest.x, contact.y - nearest.y), clearance = Math.max(4, segment.padding * 4);
        if (perpendicular >= clearance) return [segment];
        const half = Math.sqrt(clearance * clearance - perpendicular * perpendicular) / distance, low = Math.max(0, t - half), high = Math.min(1, t + half), pieces: PaintSegment[] = [];
        if (low > 0) pieces.push({ ...segment, end: { x: segment.start.x + dx * low, y: segment.start.y + dy * low } });
        if (high < 1) pieces.push({ ...segment, start: { x: segment.start.x + dx * high, y: segment.start.y + dy * high } });
        return pieces;
      };
      const segments = contacts.reduce((pieces, contact) => pieces.flatMap((segment) => cut(segment, contact)), paint.segments);
      return { ...paint, segments, polygons: paint.polygons.filter((polygon) => !contacts.some((contact) => pointInPolygon(contact, polygon))) };
    };
    const overlap = (first: typeof rendered[number], second: typeof rendered[number]) => overlapBounds(first.worldBounds, second.worldBounds);
    const overlaps: DrawRenderedGeometry['overlaps'] = [];
    let comparisonCount = 0;
    for (let firstIndex = 0; firstIndex < rendered.length; firstIndex += 1) {
      for (let secondIndex = firstIndex + 1; secondIndex < rendered.length; secondIndex += 1) {
        comparisonCount += 1;
        const first = rendered[firstIndex], second = rendered[secondIndex], firstObject = byId.get(first.id), secondObject = byId.get(second.id);
        const broadOverlap = overlap(first, second);
        if (!broadOverlap) continue;
        const connectorRelated = (connector: Extract<CanvasObject, { kind: 'connector' }>, candidate: CanvasObject) => connector.fromId === candidate.id || connector.toId === candidate.id
          || (candidate.kind === 'group' && (contains(candidate.id, connector.fromId) || contains(candidate.id, connector.toId)));
        const firstRelated = firstObject?.kind === 'connector' && secondObject && connectorRelated(firstObject, secondObject), secondRelated = secondObject?.kind === 'connector' && firstObject && connectorRelated(secondObject, firstObject);
        const firstEndpointContainer = firstObject?.kind === 'connector' && secondObject && (firstObject.fromId === secondObject.id || firstObject.toId === secondObject.id
          || (secondObject.kind === 'group' && (contains(secondObject.id, firstObject.fromId) || contains(secondObject.id, firstObject.toId))));
        const secondEndpointContainer = secondObject?.kind === 'connector' && firstObject && (secondObject.fromId === firstObject.id || secondObject.toId === firstObject.id
          || (firstObject.kind === 'group' && (contains(firstObject.id, secondObject.fromId) || contains(firstObject.id, secondObject.toId))));
        const firstLabelBounds = firstEndpointContainer ? connectorById.get(first.id)?.labelBounds?.worldBounds : undefined, secondLabelBounds = secondEndpointContainer ? connectorById.get(second.id)?.labelBounds?.worldBounds : undefined;
        const relatedLabelOverlap = firstLabelBounds && secondObject && paintHitsRect(paintFor(secondObject, second), firstLabelBounds) ? firstLabelBounds
          : secondLabelBounds && firstObject && paintHitsRect(paintFor(firstObject, first), secondLabelBounds) ? secondLabelBounds : undefined;
        const connectorContactIds = firstObject?.kind === 'connector' && secondObject?.kind === 'connector'
          ? new Set([
              ...[firstObject.fromId, firstObject.toId].filter((id) => id === secondObject.fromId || id === secondObject.toId),
              ...[firstObject.fromId, firstObject.toId].filter((id) => id === secondObject.id),
              ...[secondObject.fromId, secondObject.toId].filter((id) => id === firstObject.id)
            ]) : new Set<string>();
        const connectorContactPoints = [...connectorContactIds].map(connectorContactPoint).filter((point): point is Point => point !== undefined);
        if ((firstRelated || secondRelated) && !relatedLabelOverlap && !connectorContactPoints.length) continue;
        const visiblePaintOverlap = firstObject && secondObject && (connectorContactPoints.length
          ? paintsOverlap(connectorPaintPastContacts(firstObject as Extract<CanvasObject, { kind: 'connector' }>, first, connectorContactPoints), connectorPaintPastContacts(secondObject as Extract<CanvasObject, { kind: 'connector' }>, second, connectorContactPoints))
          : paintedOverlap(firstObject, first, secondObject, second));
        if (!relatedLabelOverlap && !visiblePaintOverlap) continue;
        const sharedCompound = firstObject?.kind === 'stroke' && secondObject?.kind === 'stroke'
          && firstObject.sourceIds?.length === 2 && secondObject.sourceIds?.length === 2
          && firstObject.sourceIds.every((id, index) => id === secondObject.sourceIds?.[index])
          && firstObject.sourceIds.includes(firstObject.id) && firstObject.sourceIds.includes(secondObject.id);
        if (sharedCompound) continue;
        const bounds = relatedLabelOverlap || broadOverlap;
        if (!bounds) continue;
        const containment = (first.kind === 'group' && contains(first.id, second.id)) || (second.kind === 'group' && contains(second.id, first.id));
        overlaps.push({ firstId: first.id, secondId: second.id, bounds, classification: containment ? 'containment' : 'peer' });
      }
    }
    return {
      surface: { x: 0, y: 0, width: surfaceRect.width, height: surfaceRect.height },
      objects: rendered,
      connectors,
      overlaps,
      totalObjectCount: matches.length,
      missingIds,
      unrenderedIds: selected.filter(({ id }) => !rendered.some((entry) => entry.id === id)).map(({ id }) => id),
      comparisonCount,
      truncated: matches.length > selected.length
    };
  }

  function focusAgentCamera(target: { scope: 'all' | 'selection' | 'ids' | 'bounds'; ids?: string[]; bounds?: { x: number; y: number; width: number; height: number }; padding: number }) {
    assertAgentControlReady();
    const ids = target.scope === 'all' ? document.objects.map(({ id }) => id) : target.scope === 'selection' ? [...selectedIds] : target.ids;
    if (ids && !ids.length) throw new Error('No objects are available for focus.');
    const objects = ids?.map((id) => objectIndex.get(id)).filter((object) => object !== undefined) ?? [];
    if (ids && objects.length !== ids.length) throw new Error('One or more focus IDs do not exist.');
    const bounds = target.bounds ?? objectBounds(objects, document.objects);
    const next = fitViewportToBounds(viewport, bounds, { width: viewportWidth, height: viewportHeight }, { padding: target.padding, force: true });
    if (next.x === viewport.x && next.y === viewport.y && next.zoom === viewport.zoom) return { ...(ids ? { ids } : {}), bounds };
    clearTimeout(agentCameraTimer);
    agentCameraActive = true;
    updateViewport(next, false);
    agentCameraTimer = setTimeout(() => agentCameraActive = false, 520);
    status = `Agent focused ${ids?.length || 'canvas'}${ids?.length === 1 ? ' object' : ' objects'}`;
    return { ...(ids ? { ids } : {}), bounds };
  }

  async function browserLocalHistory(direction: 'undo' | 'redo') {
    if (nativeShell || nativeRole !== 'web') throw new Error('WebMCP history is limited to the browser-local canvas. Use Draw device controls for paired Mac and iPhone sessions.');
    await (direction === 'undo' ? doUndo() : doRedo());
  }

  function followAttention(ids: string[]) {
    if (drawing || agentMutationActive || replacingDocument) return;
    const objects = visibleLayers.filter(o => ids.includes(o.id));
    if (!objects.length) return;
    const next = fitViewportToBounds(viewport, objectBounds(objects, document.objects), { width: viewportWidth, height: viewportHeight });
    if (next === viewport) return;
    clearTimeout(agentCameraTimer); agentCameraActive = true;
    updateViewport(next, false);
    agentCameraTimer = setTimeout(() => agentCameraActive = false, 520);
  }

  function showAgentTransition(kind: DrawTransitionKind, affectedIds: string[], preserveViewport = false) {
    const id = `agent-${crypto.randomUUID()}`;
    agentTransition = { id, kind, affectedIds };
    clearTimeout(agentTransitionTimer);
    agentTransitionTimer = setTimeout(() => agentTransition = null, 700);
    const affectedIdSet = new Set(affectedIds), affected = document.objects.filter(({ id }) => affectedIdSet.has(id));
    const followable = followAgent && !preserveViewport && !['history', 'reset'].includes(kind) && affected.length > 0;
    const nextViewport = followable ? fitViewportToBounds(viewport, objectBounds(affected, document.objects), { width: viewportWidth, height: viewportHeight }) : viewport;
    const framed = nextViewport !== viewport;
    if (framed) {
      clearTimeout(agentCameraTimer);
      agentCameraActive = true;
      updateViewport(nextViewport, false);
      agentCameraTimer = setTimeout(() => agentCameraActive = false, 520);
    }
    status = `Agent ${kind} · ${affectedIds.length || 'canvas'} ${affectedIds.length === 1 ? 'object' : 'objects'}${framed ? ' · framed' : ''}`;
    return id;
  }

  async function applyAgentOperations(operations: CanvasOperation[]) {
    if (!ready) throw new Error('Draw is still loading. Try the tool again.');
    if (nativeShell || nativeRole !== 'web') throw new Error('WebMCP mutation is limited to the browser-local canvas. Use Draw device controls for paired Mac and iPhone sessions.');
    if (!companionCanEdit()) throw new Error(status);
    const before = JSON.parse(JSON.stringify(document)) as CanvasDocument;
    const next = applyCanvasOperations(before, operations);
    if (!next) throw new Error('One or more Draw operations are invalid for the current document. No changes were applied.');
    assertLockedLayersPreserved(before,next);
    apply(next, operations);
    const existing = new Set(next.objects.map(({ id }) => id));
    selectedIds = selectedIds.filter((id) => existing.has(id));
    return { before, after: next };
  }

  async function resetCanvasFromAgent() {
    if (!ready) throw new Error('Draw is still loading. Try the tool again.');
    if (nativeShell || nativeRole !== 'web') throw new Error('WebMCP reset is limited to the browser-local canvas. Use Draw device controls for paired Mac and iPhone sessions.');
    await coordinateDocumentReplacement(async () => {
      const previous = history.present, managed = currentManagedShare();
      clearTimeout(saveTimer); saveTimer = undefined;
      const next = createDocument();
      await commitHostReplacement(() => next, (value) => value, (value) => history = { past: [], present: value, future: [] }, 'reset');
      selectedIds = [];
      await writeCanvasDocument(next);
      restoreManagedShareAfterReplacement(managed, previous, next);
      clearOperatingBundleState();
    });
  }

  async function initializeSession() {
    if (!nativeShell) {
      const requested = new URL(location.href).searchParams.get('project') ?? undefined;
      await loadDocument(requested).then(async (saved) => { if (saved) { if (requested) await activateCanvasProject(saved.id); persistedCanvasVersions.set(saved.id, saved.updatedAt); history = { past: [], present: saved, future: [] }; restoreManagedShare(saved.id); status = 'Restored from this device'; } else { if (requested) window.history.replaceState(null, '', `/?project=${encodeURIComponent(document.id)}`); persistedCanvasVersions.set(document.id, null); status = 'New local session'; } }).catch(() => status = 'Local storage unavailable · export copies');
      ready = true;
      return;
    }
    try {
      nativeRole = await readNativeRole();
      nativeSession = nativeRole === 'host' ? await hostStatus() : await companionStatus();
      if (nativeSession.document) history = { past: [], present: nativeSession.document, future: [] };
      if (nativeRole === 'companion' && nativeSession.sessionId && nativeSession.online !== false && (nativeSession.queueDepth || 0) > 0) {
        const reconciled = await setCompanionOnline(true);
        nativeSession = { ...nativeSession, ...reconciled };
        if (reconciled.document) history = { past: [], present: reconciled.document, future: [] };
      }
      status = nativeRole === 'host' ? (nativeSession.transport ? 'Mac session ready · Wi-Fi pairing enabled' : 'Mac session ready · LAN pairing disabled') : nativeSession.status === 'paired' ? 'Paired with Mac' : 'Pair this iPhone with Draw on Mac';
    } catch (error) { status = error instanceof Error ? error.message : 'Native session unavailable'; }
    ready = true;
  }

  async function openPairing() {
    pairingOpen = true; pairingBusy = true;
    try {
      if (nativeRole === 'host') pairingOffer = await beginPairing();
      else { discoveredHosts = await discoverHosts(); selectedHost = discoveredHosts[0] || null; }
    } catch (error) { status = error instanceof Error ? error.message : String(error || 'Pairing unavailable'); }
    finally { pairingBusy = false; }
  }

  async function refreshMirroredState() {
    if (!ready || nativeRole === 'web' || (nativeRole === 'host' && !hostBatches.canMirror) || replacingDocument || drawing || transformGesture || pinch || pendingTouchAction || wheelTimer || window.document.activeElement?.closest('input,textarea,select,[contenteditable="true"]')) return;
    if (nativeRole === 'companion' && (!nativeSession.sessionId || nativeSession.online === false || (nativeSession.queueDepth || 0) > 0)) return;
    const optimisticVersion = nativeOptimisticVersion;
    try {
      const refreshed = nativeRole === 'host' ? await hostStatus() : await refreshCompanion();
      if (optimisticVersion !== nativeOptimisticVersion || wheelTimer || drawing || transformGesture || pinch || pendingTouchAction || replacingDocument || (nativeRole === 'host' && !hostBatches.canMirror)) return;
      if (refreshed.revision !== nativeSession.revision && refreshed.document) {
        companionResetArmed = false; clearTimeout(companionResetTimer);
        history = nativeRole === 'host'
          ? { past: [...history.past, history.present], present: refreshed.document, future: [] }
          : { past: [], present: refreshed.document, future: [] };
      }
      nativeSession = { ...nativeSession, ...refreshed };
    } catch { /* A transient local-network loss is represented by the queue path. */ }
  }

  async function confirmCompanionPairing() {
    if (!selectedHost || !/^\d{6}$/.test(pairingCode)) return;
    pairingBusy = true;
    try {
      nativeSession = await pairCompanion(selectedHost, pairingCode);
      if (nativeSession.document) history = { past: [], present: nativeSession.document, future: [] };
      pairingOpen = false; status = 'Paired securely with Mac over local Wi-Fi';
    } catch (error) { status = error instanceof Error ? error.message : 'Pairing rejected'; }
    finally { pairingBusy = false; }
  }

  function sendNative(operations: CanvasOperation[], recordsHistory = false, preserveFuture = false) {
    if (nativeRole === 'web' || !operations.length) return;
    let historyOperationIndex = 0;
    if (wheelTimer && operations.some(({ type }) => type !== 'set_viewport')) {
      clearTimeout(wheelTimer); wheelTimer = undefined;
      operations = [{ type: 'set_viewport', viewport: { ...viewport } }, ...operations];
      historyOperationIndex = 1;
    }
    const role = nativeRole;
    if (role === 'host') {
      const ticket = hostBatches.reserve(nativeSession, operations);
      const optimisticVersion = ++nativeOptimisticVersion;
      nativeTail = nativeTail.then(async () => {
        if (!hostBatches.current(ticket)) return;
        try {
          const result = await submitHostBatch(ticket.request);
          if (!result.document || !['applied', 'duplicate'].includes(result.status || '')) throw new Error('Native batch did not commit.');
          nativeSession = { ...nativeSession, ...result };
          if (optimisticVersion === nativeOptimisticVersion)
            history = settleNativeHostBatch(history, result, recordsHistory, preserveFuture);
          status = `Mac committed revision ${result.revision}`;
        } catch (error) {
          // Outcome may be uncertain: never replay automatically or keep dependent optimistic edits.
          hostBatches.invalidate();
          nativeConflictEpoch += 1; nativeOptimisticVersion += 1;
          try {
            const refreshed = await hostStatus();
            nativeSession = { ...nativeSession, ...refreshed };
            if (!refreshed.document) throw new Error('Native recovery returned no document.');
            history = { past: [], present: refreshed.document, future: [] };
            hostBatches.recovered();
          } catch { /* Stay blocked; the operator must relaunch/reconcile native authority. */ }
          status = `${error instanceof Error ? error.message : 'Native batch failed'} · dependent edits discarded; inspect the authoritative canvas`;
        }
      }).finally(() => hostBatches.finish(ticket));
      return;
    }
    const conflictEpoch = nativeConflictEpoch;
    const queued = operations.map((operation) => ({ operation, optimisticVersion: ++nativeOptimisticVersion }));
    nativeTail = nativeTail.then(async () => {
      if (conflictEpoch !== nativeConflictEpoch) return;
      let authoritativePrevious: CanvasDocument | undefined;
      for (const [index, { operation, optimisticVersion }] of queued.entries()) {
        const result = await submitNativeOperation(role, operation);
        const authoritativeDocument = result.document ? structuredClone(result.document) : undefined;
        if (recordsHistory && index === historyOperationIndex) authoritativePrevious = result.previousDocument;
        nativeSession = { ...nativeSession, ...result };
        if (result.status === 'conflict') {
          nativeConflictEpoch += 1;
          nativeOptimisticVersion += 1;
          if (authoritativeDocument) history = { past: [], present: authoritativeDocument, future: [] };
          status = 'Session changed on Mac · authoritative canvas restored';
          break;
        }
        if (result.status === 'queue_full') {
          nativeConflictEpoch += 1;
          nativeOptimisticVersion += 1;
          if (authoritativeDocument) history = { past: [], present: authoritativeDocument, future: [] };
          status = result.error || 'Offline queue is full · reconnect before editing';
          break;
        }
        if (authoritativeDocument && result.status !== 'queued' && optimisticVersion === nativeOptimisticVersion) {
          const past = recordsHistory && authoritativePrevious
            ? [...history.past.slice(0, -1), authoritativePrevious]
            : history.past;
          history = { past, present: authoritativeDocument, future: preserveFuture ? history.future : [] };
        }
        if (result.status === 'queued') status = `${result.queueDepth || 1} action queued · reconnect to Mac`;
        else if (result.status === 'credentials_rejected') status = 'Pairing credentials rejected · export if needed, then forget and re-pair';
        else if (result.status === 'pairing_changed') status = 'Pairing changed while syncing · using the current Mac session';
        else status = `Synced revision ${result.revision}`;
      }
    }).catch((error) => { status = error instanceof Error ? error.message : 'Native operation failed'; });
  }

  function point(event: PointerEvent): Point { const rect = surface.getBoundingClientRect(); return { x: (event.clientX - rect.left - viewport.x) / viewport.zoom, y: (event.clientY - rect.top - viewport.y) / viewport.zoom }; }
  function companionCanEdit() { if (nativeRole === 'host' && hostBatches.isRecovering) { status = 'Native state recovery failed · relaunch and inspect before editing'; return false; } if (replacingDocument) { status = 'Wait for the document replacement to finish'; return false; } if (nativeRole !== 'companion') return true; if (nativeSession.sessionId && !nativeSession.requiresRepair) return true; status = nativeSession.requiresRepair ? 'Pairing credentials rejected · export if needed, then forget and re-pair' : 'Pair this iPhone with a Mac before editing'; return false; }
  async function persistCurrentDocument(next: CanvasDocument) {
    const run = () => writeCanvasDocument(next, persistedCanvasVersions.get(next.id) ?? null);
    return navigator.locks ? navigator.locks.request(`${DRAW_DOCUMENT_LOCK}:${next.id}`, run) : run();
  }
  async function writeCanvasDocument(next: CanvasDocument, expectedCanvasUpdatedAt?: string | null) { const saved = await saveDocument(next, expectedCanvasUpdatedAt); if (saved) {persistedCanvasVersions.set(next.id, next.updatedAt);if(!projects.some(p=>p.id===next.id && p.title===next.title)) projects=await loadProjects().catch(()=>projects);} return saved; }
  function persistedVersionMatches(id: string, persisted: CanvasDocument | null) { return (persisted?.updatedAt ?? null) === (persistedCanvasVersions.get(id) ?? null); }
  function mintReplacementTimestamp(reserved: string) {
    let milliseconds = Date.now(), candidate = new Date(milliseconds).toISOString();
    while (candidate === reserved) { milliseconds += 1; candidate = new Date(milliseconds).toISOString(); }
    return candidate;
  }
  function restoreHistoryWithFreshRevision(next: History) {
    return next === history
      ? next
      : { ...next, present: { ...next.present, updatedAt: mintReplacementTimestamp(document.updatedAt) } };
  }
  function queueSave(next: CanvasDocument) { if (!browser || nativeRole !== 'web') return; clearTimeout(saveTimer); status = 'Saving locally…'; saveTimer = setTimeout(() => void persistCurrentDocument(next).then((saved) => status = saved ? 'Saved on this device' : 'Another tab replaced this canvas · reload to continue').catch(() => status = 'Local save failed · export a copy'), 120); }
  async function openCompose(event: MouseEvent) {
    event.preventDefault();
    if (!canImportCanvas()) { status = 'Finish the current canvas action before opening Compose'; return; }
    noteInput.flushAll();
    replacingDocument = true;
    try {
      if (nativeRole === 'host') {
        const conflictEpoch = nativeConflictEpoch;
        cancelPendingWheelSync();
        await nativeTail;
        if (conflictEpoch !== nativeConflictEpoch) throw Error('Canvas recovered after a conflicting edit · inspect it before opening Compose.');
        if (hostBatches.isRecovering) throw Error('Recover the native canvas before opening Compose.');
      }
      else if (!await persistCurrentDocument(document)) throw Error('A newer Canvas is saved in another tab · reload before opening Compose');
      location.href = `/compose?project=${encodeURIComponent(document.id)}`;
    } catch (error) { status = (error as Error).message; }
    finally { replacingDocument = false; }
  }
  async function openMotion(event: MouseEvent, preview = false) { event.preventDefault(); if (!ready) { status = 'Canvas is still loading'; return; } if (sharing || replacingDocument) { status = 'Wait for sharing or document replacement to finish before opening Motion'; return; } noteInput.flushAll(); clearTimeout(saveTimer); saveTimer = undefined; if (!await persistCurrentDocument(document)) { status = 'A newer Canvas is saved in another tab · reload before opening Motion'; return; } location.href = `/animate?project=${encodeURIComponent(document.id)}${preview?'&mode=preview':''}`; }
  function commitNoteText(id: string, text: string) { if (!companionCanEdit()) return; const current = document.objects.find((entry) => entry.id === id); if (!current || isLayerLocked(document,id) || current.kind !== 'note' || (current.text === text && !current.content)) return; const changed = { ...current, text, content: undefined }; const next = withObjects(document, document.objects.map((entry) => entry.id === id ? changed : entry)); history = { ...history, present: next }; queueSave(next); sendNative([{ type: 'put_object', object: changed }]); }
  function formatSelectedNote(blockType?: NoteBlockType, mark?: 'bold' | 'italic' | 'underline' | 'code' | 'link') {
    const note = selectedIds.length === 1 ? history.present.objects.find((entry) => entry.id === selectedIds[0]) : null;
    if (!note || note.kind !== 'note' || !companionCanEdit()) return;
    const link = mark === 'link' ? prompt('Safe link (https:// or mailto:)') : undefined;
    if (mark === 'link' && (!link || (!link.startsWith('https://') && !link.startsWith('mailto:')))) { status = 'Links must use https:// or mailto:'; return; }
    const content: NoteContent = note.content ? JSON.parse(JSON.stringify(note.content)) : plainNoteContent(note.text);
    if (blockType) content.blocks = content.blocks.map((block) => ({ ...block, type: blockType }));
    if (mark) content.blocks = content.blocks.map((block) => ({ ...block, runs: block.runs.map((run) => ({ ...run, ...(mark === 'link' ? { link: link! } : { [mark]: true }) })) }));
    const normalized = normalizeNoteContent(content);
    if (!normalized) { status = 'Note formatting is invalid or exceeds its limits'; return; }
    const changed = { ...note, text: noteContentText(normalized), content: normalized };
    apply(withObjects(document, document.objects.map((entry) => entry.id === note.id ? changed : entry)), { type: 'put_object', object: changed });
    status = 'Formatted note saved locally';
  }
  function clearSelectedNoteFormatting() {
    const note = selectedObjects.find((entry) => entry.kind === 'note');
    if (!note || note.kind !== 'note' || !note.content || !companionCanEdit()) return;
    const changed = { ...note, content: undefined };
    apply(withObjects(document, document.objects.map((entry) => entry.id === note.id ? changed : entry)), { type: 'put_object', object: changed });
    status = 'Note formatting cleared';
  }
  function apply(next: CanvasDocument, operation?: CanvasOperation | CanvasOperation[]) { if (!companionCanEdit()) return; try {assertLockedLayersPreserved(document,next);} catch(error) {status=error instanceof Error?error.message:'Unlock layers before editing';return;} history = commit(history, next); queueSave(next); sendNative(operation ? (Array.isArray(operation) ? operation : [operation]) : [], true); }
  function operationsBetween(from: CanvasDocument, to: CanvasDocument): CanvasOperation[] {
    const operations: CanvasOperation[] = [];
    if (JSON.stringify(from.objects) !== JSON.stringify(to.objects)) {
      operations.push({ type: 'replace_objects', objects: to.objects });
    }
    if (from.title !== to.title) operations.push({ type: 'set_title', title: to.title });
    if (from.background !== to.background) operations.push({ type: 'set_background', background: to.background });
    if (JSON.stringify(from.viewport) !== JSON.stringify(to.viewport)) operations.push({ type: 'set_viewport', viewport: to.viewport });
    return operations;
  }
  function updateViewport(next: CanvasDocument['viewport'], authoritative = true) { if (!companionCanEdit()) return; if (authoritative) { clearTimeout(wheelTimer); wheelTimer = undefined; } const updated = { ...document, viewport: next, updatedAt: new Date().toISOString() }; history = { ...history, present: updated }; queueSave(updated); if (authoritative) sendNative([{ type: 'set_viewport', viewport: next }]); }
  function chooseColor(color: DrawingColor, label: string) { drawingColor = color; try { localStorage.setItem(DRAWING_COLOR_PREFERENCE, color); } catch { /* Keep drawing when preference storage is unavailable. */ } const next = recolorObjects(document, selectedIds, color); if (next !== document) { const changed = next.objects.filter((object) => selectedIds.includes(object.id)); apply(next, changed.map((object) => ({ type: 'put_object', object }))); status = `Selected marks changed to ${label}`; } else status = `${label} selected for new marks`; }
  function updateBackground(background: string) { if (!companionCanEdit() || background === document.background) return; apply({ ...document, background, updatedAt: new Date().toISOString() }, { type: 'set_background', background }); status = `Paper changed to ${background.toUpperCase()}`; }
  function toggleSidebar() { sidebarCollapsed = !sidebarCollapsed; try { localStorage.setItem(TOOL_SIDEBAR_PREFERENCE, String(sidebarCollapsed)); } catch { /* Keep the rail usable when preference storage is unavailable. */ } }
  function createTapObject(action: { point: Point; tool: 'note' | 'group' }) {
    const { point: here } = action;
    const item: CanvasObject = action.tool === 'note'
      ? { id: uid('note'), kind: 'note', createdAt: new Date().toISOString(), x: here.x, y: here.y, width: 260, height: 132, text: 'New thought' }
      : { id: uid('group'), kind: 'group', createdAt: new Date().toISOString(), x: here.x, y: here.y, width: 360, height: 220, label: 'Working group', childIds: [] };
    apply(withObjects(document, [...document.objects, item]), { type: 'put_object', object: item });
    selectedIds = [item.id]; drawing = false;
  }
  function beginNativePointerGesture() {
    if (wheelTimer) { clearTimeout(wheelTimer); wheelTimer = undefined; sendNative([{ type: 'set_viewport', viewport }]); }
    if (nativeRole !== 'web') nativeOptimisticVersion += 1;
  }
  function trackTouchPointer(event: PointerEvent) {
    if (!ready || agentMutationActive || replacingDocument) return;
    noteInput.flushAll();
    stopAgentCamera();
    if (event.pointerType !== 'touch' || event.button !== 0) return;
    activeTouches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (activeTouches.size !== 2) return;
    if (wheelTimer) { clearTimeout(wheelTimer); wheelTimer = undefined; sendNative([{ type: 'set_viewport', viewport }]); }
    if (nativeRole !== 'web') nativeOptimisticVersion += 1;
    pendingTouchAction = null;
    if(transformGesture){history={...history,present:transformGesture.before};transformGesture=null;}
    const [a, b] = [...activeTouches.values()];
    const rect = surface.getBoundingClientRect();
    const center = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
    pinch = { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), world: { x: (center.x - viewport.x) / viewport.zoom, y: (center.y - viewport.y) / viewport.zoom }, origin: { ...viewport } };
    drawing = false; start = null; draftPoints = []; draftShape = null; lasso = null;
    if (dragOrigin) history = { ...history, present: dragOrigin };
    movingObjectId = null; dragLast = null; dragOrigin = null; dragMoved = false;
    if (resizeOrigin) history = { ...history, present: resizeOrigin };
    resizingGroupId = null; resizeOrigin = null; resizeMoved = false;
  }

  function pointerDown(event: PointerEvent) {
    if (event.button !== 0 || !ready || agentMutationActive) return;
    if (!companionCanEdit()) return;
    stopAgentCamera();
    beginNativePointerGesture();
    try { surface.setPointerCapture(event.pointerId); } catch { /* SVG pointer capture is not supported in every browser. */ }
    if (pinch) return;
    const here = point(event);
    if (event.pointerType === 'touch' && (tool === 'note' || tool === 'group')) {
      pendingTouchAction = { pointerId: event.pointerId, point: here, tool };
      return;
    }
    drawing = true; start = here;
    if (tool === 'pen') draftPoints = [here];
    if (tool === 'rectangle' || tool === 'ellipse' || tool === 'arrow') draftShape = { id: 'draft', kind: tool, createdAt: new Date().toISOString(), from: here, to: here, color: drawingColor };
    if (tool === 'select') lasso = { from: here, to: here };
    if (tool === 'note' || tool === 'group') createTapObject({ point: here, tool });
  }
  function pointerMove(event: PointerEvent) {
    if (transformGesture) {
      const gesture = transformGesture, here = point(event), b = gesture.bounds;
      const command: EditCommand = gesture.mode === 'resize'
        ? {type:'transform',ids:gesture.ids,width:Math.max(1,b.width+here.x-gesture.start.x),height:Math.max(1,b.height+here.y-gesture.start.y)}
        : {type:'transform',ids:gesture.ids,rotation:Math.round(gesture.rotation + ((Math.atan2(here.y-(b.y+b.height/2),here.x-(b.x+b.width/2))-Math.atan2(gesture.start.y-(b.y+b.height/2),gesture.start.x-(b.x+b.width/2)))*180/Math.PI+540)%360-180)};
      if(event.shiftKey) {if(command.rotation!==undefined) command.rotation=Math.round(command.rotation/15)*15;else {command.width=Math.max(8,Math.round(command.width!/8)*8);command.height=Math.max(8,Math.round(command.height!/8)*8);}}
      try { history = {...history,present:compileEdits(gesture.before,[command],{id:()=>uid('object'),now:new Date().toISOString()}).document}; } catch (error) { status=error instanceof Error?error.message:'Transform failed'; }
      return;
    }
    if (event.pointerType === 'touch' && activeTouches.has(event.pointerId)) activeTouches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch && activeTouches.size >= 2) {
      const [a, b] = [...activeTouches.values()];
      const rect = surface.getBoundingClientRect();
      const center = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
      const zoom = Math.max(.25, Math.min(3, viewport.zoom * Math.hypot(a.x - b.x, a.y - b.y) / pinch.distance));
      pinch.distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      updateViewport({ x: center.x - pinch.world.x * zoom, y: center.y - pinch.world.y * zoom, zoom }, false);
      return;
    }
    if (!drawing || !start) return; const here = point(event);
    if (resizingGroupId && resizeOrigin) {
      const group = resizeOrigin.objects.find((object) => object.id === resizingGroupId && object.kind === 'group');
      if (group?.kind === 'group') {
        const width = Math.max(120, here.x - group.x), height = Math.max(80, here.y - group.y);
        try { history = {...history,present:compileEdits(resizeOrigin,[{type:'transform',ids:[group.id],width,height}],{id:()=>uid('object'),now:new Date().toISOString()}).document}; } catch { return; }
        resizeMoved = width !== group.width || height !== group.height;
      }
      return;
    }
    if (movingObjectId && dragLast) {
      const dx = here.x - dragLast.x, dy = here.y - dragLast.y;
      if (dx || dy) {
        const movingIds = descendants(document, selectedIds.includes(movingObjectId) ? selectedIds : [movingObjectId]);
        const bounds=editBounds(document.objects.filter(o=>movingIds.has(o.id)));
        try { const result=compileEdits(document,[{type:'transform',ids:[...movingIds],x:bounds.x+dx,y:bounds.y+dy}],{id:()=>uid('object'),now:new Date().toISOString()}); history={...history,present:result.document}; } catch(error) { status=error instanceof Error?error.message:'Move failed'; return; } dragLast = here; dragMoved = true;
      }
      return;
    }
    if (tool === 'pen') draftPoints = [...draftPoints, here];
    if (draftShape) draftShape = { ...draftShape, to: here };
    if (lasso) lasso = { ...lasso, to: here };
    if (tool === 'pan') updateViewport({ ...viewport, x: viewport.x + event.movementX, y: viewport.y + event.movementY }, false);
  }
  function pointerUp(event: PointerEvent) {
    if (transformGesture) {
      const before=transformGesture.before, next=document;
      history={...history,present:before}; transformGesture=null;
      if(event.type!=='pointercancel' && JSON.stringify(before.objects)!==JSON.stringify(next.objects)) apply(next,[{type:'replace_objects',objects:next.objects}]);
      try {surface.releasePointerCapture(event.pointerId);} catch { /* Already released. */ }
      return;
    }
    if (event.pointerType === 'touch') activeTouches.delete(event.pointerId);
    if (pinch) {
      if (event.type === 'pointercancel') {
        history = { ...history, present: { ...document, viewport: pinch.origin } };
        pinch = null;
      } else if (activeTouches.size < 2) { pinch = null; sendNative([{ type: 'set_viewport', viewport }]); }
      drawing = false; start = null; draftPoints = []; draftShape = null; lasso = null;
      try { surface.releasePointerCapture(event.pointerId); } catch { /* Capture may not have been acquired. */ }
      return;
    }
    if (pendingTouchAction?.pointerId === event.pointerId) {
      if (event.type === 'pointercancel') {
        pendingTouchAction = null;
        try { surface.releasePointerCapture(event.pointerId); } catch { /* Capture may not have been acquired. */ }
        return;
      }
      const action = pendingTouchAction; pendingTouchAction = null; createTapObject(action);
      try { surface.releasePointerCapture(event.pointerId); } catch { /* Capture may not have been acquired. */ }
      return;
    }
    if (!drawing) return; const here = point(event);
    if (resizingGroupId) {
      if (event.type === 'pointercancel') {
        if (resizeOrigin) history = { ...history, present: resizeOrigin };
        resizingGroupId = null; resizeOrigin = null; resizeMoved = false; drawing = false; start = null;
        try { surface.releasePointerCapture(event.pointerId); } catch { /* Capture may not have been acquired. */ }
        return;
      }
      if (resizeMoved && resizeOrigin) {
        history = { past: [...history.past, resizeOrigin], present: document, future: [] };
        sendNative([{ type: 'replace_objects', objects: document.objects }], true); queueSave(document);
      }
      resizingGroupId = null; resizeOrigin = null; resizeMoved = false; drawing = false; start = null;
      try { surface.releasePointerCapture(event.pointerId); } catch { /* Capture may not have been acquired. */ }
      return;
    }
    if (movingObjectId) {
      const movingIds = descendants(document, selectedIds.includes(movingObjectId) ? selectedIds : [movingObjectId]);
      const moved = document.objects.filter(({ id }) => movingIds.has(id));
      if (dragMoved && moved.length && dragOrigin) {
        history = { past: [...history.past, dragOrigin], present: document, future: [] };
        sendNative(moved.map((object) => ({ type: 'put_object' as const, object })), true); queueSave(document);
      }
      movingObjectId = null; dragLast = null; dragOrigin = null; dragMoved = false; drawing = false; start = null;
      try { surface.releasePointerCapture(event.pointerId); } catch { /* Capture may not have been acquired. */ }
      return;
    }
    if (tool === 'pen' && draftPoints.length > 1) { const item: Stroke = { id: uid('stroke'), kind: 'stroke', createdAt: new Date().toISOString(), points: draftPoints, color: drawingColor, width: 3 }; apply(withObjects(document, [...document.objects, item]), { type: 'put_object', object: item }); selectedIds = [item.id]; }
    if (draftShape && start && Math.hypot(here.x - start.x, here.y - start.y) > 4) { const item = { ...draftShape, id: uid(draftShape.kind), to: here }; apply(withObjects(document, [...document.objects, item]), { type: 'put_object', object: item }); selectedIds = [item.id]; }
    if (tool === 'pan') sendNative([{ type: 'set_viewport', viewport }]);
    if (lasso) { const left = Math.min(lasso.from.x, lasso.to.x), right = Math.max(lasso.from.x, lasso.to.x), top = Math.min(lasso.from.y, lasso.to.y), bottom = Math.max(lasso.from.y, lasso.to.y); selectedIds = selectObjectIdsInBounds({...document,objects:visibleLayers}, { left, right, top, bottom }); }
    drawing = false; start = null; draftPoints = []; draftShape = null; lasso = null;
    try { surface.releasePointerCapture(event.pointerId); } catch { /* Capture may not have been acquired. */ }
  }

  function moveObject(object: CanvasObject, dx: number, dy: number): CanvasObject {
    if (object.kind === 'stroke') return { ...object, points: object.points.map((point) => ({ x: point.x + dx, y: point.y + dy })) };
    if (object.kind === 'rectangle' || object.kind === 'ellipse' || object.kind === 'arrow') return { ...object, from: { x: object.from.x + dx, y: object.from.y + dy }, to: { x: object.to.x + dx, y: object.to.y + dy } };
    if (object.kind === 'note' || object.kind === 'group') return { ...object, x: object.x + dx, y: object.y + dy };
    return object;
  }
  function selectPointer(event: PointerEvent, id: string) {
    event.stopPropagation();
    stopAgentCamera();
    if (pinch || agentMutationActive || replacingDocument) return;
    if (isLayerLocked(document,id)) { status='Layer is locked · unlock it in Layers'; return; }
    beginNativePointerGesture();
    if (tool === 'eraser') { apply(removeObjects(document, [id]), { type: 'remove_objects', ids: [id] }); selectedIds = []; return; }
    if (tool === 'connector') { selectedIds = selectedIds.includes(id) ? selectedIds : [...selectedIds.slice(-1), id]; if (selectedIds.length === 2) runConversion('connector'); return; }
    const compoundIds = [...expandCompoundIds(document, [id])];
    selectedIds = event.shiftKey ? (selectedIds.includes(id) ? selectedIds.filter((value) => !compoundIds.includes(value)) : [...new Set([...selectedIds, ...compoundIds])]) : selectedIds.includes(id) ? selectedIds : compoundIds;
    if (tool === 'select' && !event.shiftKey) {
      const here = point(event); movingObjectId = id; dragLast = here; dragOrigin = document; dragMoved = false; drawing = true; start = here;
      try { surface.setPointerCapture(event.pointerId); } catch { /* SVG pointer capture is not supported in every browser. */ }
    }
  }
  function resizePointer(event: PointerEvent, id: string) {
    event.stopPropagation();
    stopAgentCamera();
    if (pinch || agentMutationActive || isLayerLocked(document,id) || tool !== 'select' || !companionCanEdit()) return;
    beginNativePointerGesture();
    const here = point(event); selectedIds = [id]; resizingGroupId = id; resizeOrigin = document; resizeMoved = false; drawing = true; start = here;
    try { surface.setPointerCapture(event.pointerId); } catch { /* SVG pointer capture is not supported in every browser. */ }
  }
  function resizeKeyboard(event: KeyboardEvent, id: string) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) || agentMutationActive || !companionCanEdit()) return;
    const group = document.objects.find((object) => object.id === id && object.kind === 'group');
    if (group?.kind !== 'group') return;
    event.preventDefault(); event.stopPropagation();
    const step = event.shiftKey ? 10 : 1;
    const width = Math.max(120, group.width + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0));
    const height = Math.max(80, group.height + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0));
    editSelection([{type:'transform',ids:[id],width,height}]);
  }
  function isTextEditingEvent(event: KeyboardEvent) { return event.target instanceof Element && Boolean(event.target.closest('input,textarea,select,[contenteditable="true"]')); }
  function selectKeyboard(event: KeyboardEvent, id: string) { if (isLayerLocked(document,id) || isTextEditingEvent(event) || (event.key !== 'Enter' && event.key !== ' ')) return; event.preventDefault(); const compoundIds = [...expandCompoundIds(document, [id])]; selectedIds = event.shiftKey ? [...new Set([...selectedIds, ...compoundIds])] : compoundIds; }
  function runConversion(target: 'note' | 'connector' | 'group') { const next = convert(document, selectedIds, target); if (next === document) { status = target === 'connector' ? 'Select two objects to make a connector' : 'Select source material first'; return; } const created = next.objects.at(-1)!; apply(next, { type: 'convert', selectedIds: [...selectedIds], target, resultId: created.id, createdAt: created.createdAt }); selectedIds = [created.id]; conversionOpen = false; status = `Converted to ${target}. Source preserved.`; }
  function restoreSelected() { const selected = selectedObjects[0]; if (!selected?.sourceSnapshot) return; const next = restoreConversion(document, selected.id); apply(next, { type: 'restore_conversion', id: selected.id }); selectedIds = selected.sourceIds || []; status = 'Conversion removed. Source restored.'; }
  function cancelPendingWheelSync() { clearTimeout(wheelTimer); wheelTimer = undefined; }
  async function commitHostReplacement<T>(resolve: () => T, documentOf: (value: T) => CanvasDocument, install: (value: T) => void, reason: 'undo' | 'redo' | 'import' | 'reset') {
    if (nativeRole === 'host') cancelPendingWheelSync();
    if (nativeRole !== 'host') { const value = resolve(); install(value); return value; }
    let committed!: T;
    const replacement = nativeTail.then(async () => {
      if (hostBatches.isRecovering) throw new Error('Native authority requires recovery.');
      committed = resolve();
      const result = await replaceHostDocument(documentOf(committed), reason, nativeSession.revision || 0);
      nativeSession = { ...nativeSession, ...result };
      install(committed);
      status = `Mac committed ${reason} at revision ${nativeSession.revision}`;
    });
    nativeTail = replacement.catch(() => undefined);
    try { await replacement; return committed; }
    catch (error) {
      const refreshed = await hostStatus(); nativeSession = { ...nativeSession, ...refreshed };
      if (refreshed.document) history = { past: [], present: refreshed.document, future: [] };
      throw error;
    }
  }
  async function nativeHistoryAction(action: 'undo' | 'redo') {
    if (replacingDocument || drawing || transformGesture || pinch || pendingTouchAction || hostBatches.isRecovering) return;
    noteInput.flushAll();
    replacingDocument = true;
    nativeOptimisticVersion += 1;
    try {
      cancelPendingWheelSync();
      const work = nativeTail.then(async () => {
        const result = await nativeHistory(action, nativeSession.revision || 0);
        nativeSession = {...nativeSession,...result};
        if (result.document) history = {past:[],present:result.document,future:[]};
      });
      nativeTail = work.catch(() => undefined);
      await work;
      selectedIds = [];

    } catch (error) { const refreshed = await hostStatus(); nativeSession = {...nativeSession,...refreshed}; if(refreshed.document) history={past:[],present:refreshed.document,future:[]}; status = error instanceof Error ? error.message : 'History conflicted with native authority'; }
    finally { replacingDocument = false; }
  }
  async function nativeAgentAction(command:string, args:Record<string,unknown>) {
    if (command === 'draw_agent_revoke' || (command === 'draw_agent_review' && args.approve === false)) return await invokeNative<Record<string,unknown>>(command,args);
    if (replacingDocument || drawing || transformGesture || pinch || pendingTouchAction || wheelTimer || hostBatches.isRecovering) throw new Error('Finish the canvas gesture before reviewing agent access.');
    noteInput.flushAll(); replacingDocument = true; nativeOptimisticVersion += 1;
    try {
      await nativeTail;
      if (hostBatches.isRecovering) throw new Error('Native authority requires recovery.');
      if (command === 'draw_agent_start') args = {...args, documentId:document.id, expectedRevision:nativeSession.revision};
      const result = await invokeNative<NativeSessionStatus & Record<string,unknown>>(command,args);
      const refreshed = await hostStatus(); nativeSession = {...nativeSession,...refreshed};
      if (refreshed.document) history = {past:[],present:refreshed.document,future:[]};
      return result;
    } finally {replacingDocument = false;}
  }
  async function doUndo() {
    if (replacingDocument) return;
    if (nativeRole === 'host') { await nativeHistoryAction('undo'); return; }
    if (nativeRole === 'companion') { cancelPendingWheelSync(); const current = document, next = restoreHistoryWithFreshRevision(undo(history)); if (next === history) return; history = next; selectedIds = []; sendNative(operationsBetween(current, next.present), false, true); return; }
    const next = restoreHistoryWithFreshRevision(undo(history)); history = next; selectedIds = []; queueSave(next.present);
  }
  async function doRedo() {
    if (replacingDocument) return;
    if (nativeRole === 'host') { await nativeHistoryAction('redo'); return; }
    if (nativeRole === 'companion') { cancelPendingWheelSync(); const current = document, next = restoreHistoryWithFreshRevision(redo(history)); if (next === history) return; history = next; selectedIds = []; sendNative(operationsBetween(current, next.present), false, true); return; }
    const next = restoreHistoryWithFreshRevision(redo(history)); history = next; selectedIds = []; queueSave(next.present);
  }
  function zoomCanvas(scale: number) {
    stopAgentCamera();
    updateViewport(zoomViewportAt(viewport, { x: viewportWidth / 2, y: viewportHeight / 2 }, scale));
  }

  function fitDrawing() {
    if (!visibleLayers.length) return;
    stopAgentCamera();
    updateViewport(fitViewportToBounds(viewport, visualBounds(visibleLayers), { width: viewportWidth, height: viewportHeight }, { padding: Math.min(72, viewportWidth * .08), force: true }));
  }

  function resetView() {
    stopAgentCamera();
    updateViewport({ x: 0, y: 0, zoom: 1 });
  }

  function clipboardIsEditing(event:ClipboardEvent) {return event.target instanceof Element && Boolean(event.target.closest('input,textarea,select,[contenteditable="true"]'));}
  function copySelection(event:ClipboardEvent) {
    if(shortcutsDialog?.open || importErrorDialog?.open || clipboardIsEditing(event) || !selectedIds.length || !event.clipboardData) return;
    const objects=clipboardObjects(document,selectedIds);
    event.clipboardData.setData('text/plain',JSON.stringify({...document,objects}));event.preventDefault();status='Artwork copied';
  }
  function pasteSelection(event:ClipboardEvent) {
    if(shortcutsDialog?.open || importErrorDialog?.open || clipboardIsEditing(event) || !event.clipboardData) return;
    try {
      const source=parse(event.clipboardData.getData('text/plain'));
      event.preventDefault();
      editSelection([{type:'paste',ids:source.objects.map(o=>o.id),objects:source.objects,dx:24,dy:24}]);
    } catch { /* Unrelated clipboard text belongs to the browser. */ }
  }
  function releasePan() { if(temporaryPan!==null) {tool=temporaryPan;temporaryPan=null;} }
  function keyup(event:KeyboardEvent) {if(event.code==='Space') releasePan();}
  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || shortcutsDialog?.open || importErrorDialog?.open || replacingDocument || isTextEditingEvent(event)) return;
    if(event.code==='Space' && !event.metaKey && !event.ctrlKey) {event.preventDefault();if(temporaryPan===null){temporaryPan=tool;tool='pan';}return;}
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); void (event.shiftKey ? doRedo() : doUndo()); return; }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd') {event.preventDefault(); if(selectedIds.length) editSelection([{type:'duplicate',ids:selectedIds}]); return;}
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {event.preventDefault(); selectedIds=renderObjects.filter(o=>!isLayerLocked(document,o.id)).map(o=>o.id);return;}
    if (event.key === 'Escape') { if(transformGesture) {history={...history,present:transformGesture.before};transformGesture=null;} selectedIds=[];conversionOpen=false;return; }
    if (event.key.startsWith('Arrow') && selectedIds.length) {event.preventDefault(); const step=event.shiftKey?10:1;editSelection([{type:'transform',ids:selectedIds,x:selectionBounds.x+(event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0),y:selectionBounds.y+(event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0)}]);return;}
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === '?') { event.preventDefault(); shortcutsDialog.showModal(); return; }
    if (event.key === '+' || event.key === '=') { event.preventDefault(); zoomCanvas(1.25); return; }
    if (event.key === '-') { event.preventDefault(); zoomCanvas(1 / 1.25); return; }
    if (event.key === '0') { event.preventDefault(); resetView(); return; }
    if (event.key.toLowerCase() === 'f') { event.preventDefault(); fitDrawing(); return; }
    if ((event.key === 'Delete' || event.key === 'Backspace') && selectedIds.length) { event.preventDefault(); if(selectedIds.some(id=>isLayerLocked(document,id))) {status='Unlock layers before deleting';return;} const ids = [...selectedIds]; apply(removeObjects(document, ids), { type: 'remove_objects', ids }); selectedIds = []; return; }
    const match = tools.find(({ key }) => key.toLowerCase() === event.key.toLowerCase());
    if (match) tool = match.id;
  }
  function stopAgentCamera() {
    followAgent = false;
    if (agentCameraActive && canvasContent) {
      const renderedTransform = getComputedStyle(canvasContent).transform;
      if (renderedTransform && renderedTransform !== 'none') {
        const matrix = new DOMMatrixReadOnly(renderedTransform);
        const rendered = { x: matrix.e, y: matrix.f, zoom: Math.hypot(matrix.a, matrix.b) };
        if (Object.values(rendered).every(Number.isFinite)) updateViewport(rendered, false);
      }
    }
    clearTimeout(agentCameraTimer); agentCameraActive = false;
  }
  function wheel(event: WheelEvent) {
    event.preventDefault();
    if (agentMutationActive || !companionCanEdit()) return;
    stopAgentCamera();
    const rect = surface.getBoundingClientRect();
    const deltaX = normalizeWheelDelta(event.deltaX, event.deltaMode, rect.width);
    const deltaY = normalizeWheelDelta(event.deltaY, event.deltaMode, rect.height);
    const next = event.ctrlKey || event.metaKey
      ? zoomViewportAt(viewport, { x: event.clientX - rect.left, y: event.clientY - rect.top }, Math.exp(-deltaY * .01))
      : panViewport(viewport, deltaX, deltaY);
    if (nativeRole !== 'web') nativeOptimisticVersion += 1;
    updateViewport(next, false);
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => { wheelTimer = undefined; sendNative([{ type: 'set_viewport', viewport }]); }, 120);
  }
  const path = (points: Point[]) => points.map((value, index) => `${index ? 'L' : 'M'} ${value.x} ${value.y}`).join(' ');
  function wrappedLines(text: string, fits: (value: string) => boolean) { const lines: string[] = []; for (const paragraph of text.split('\n')) { if (!paragraph) { lines.push(''); continue; } let line = ''; for (const word of paragraph.split(/\s+/)) { const next = `${line}${line ? ' ' : ''}${word}`; if (line && !fits(next)) { lines.push(line); line = word; } else line = next; } lines.push(line); } return lines; }
  const noteFont = (run: Omit<NoteRun, 'text'>, type: NoteBlockType, size: number) => `${run.italic ? 'italic ' : ''}${run.bold || type.startsWith('heading') ? '700' : '500'} ${size}px ${run.code ? 'monospace' : 'Arial'}`;
  function paintNoteContent(context: CanvasRenderingContext2D, note: Extract<CanvasObject,{kind:'note'}>) {
    context.save(); context.beginPath(); context.rect(note.x + 16, note.y + 14, Math.max(0, note.width - 32), Math.max(0, note.height - 28)); context.clip();
    if (!note.content) { context.fillStyle = '#fff'; context.font = '500 16px Arial'; let y = note.y + 30; for (const line of wrappedLines(note.text, (value) => context.measureText(value).width <= note.width - 32)) { if (line) context.fillText(line, note.x + 16, y); y += 22; } context.restore(); return; }
    const lines = layoutNoteContent(note.content, Math.max(1, note.width - 32), (text, run, type, size) => { context.font = noteFont(run, type, size); return context.measureText(text).width; });
    let y = note.y + 32;
    for (const line of lines) { if (y > note.y + note.height - 14) break; for (const segment of line.segments) { context.font = noteFont(segment.run, line.type, line.size); context.fillStyle = segment.run.link ? '#7bb7ff' : line.type === 'quote' ? '#ddd' : '#fff'; context.fillText(segment.text, note.x + 16 + segment.x, y); if (segment.run.underline || segment.run.link) context.fillRect(note.x + 16 + segment.x, y + 2, segment.width, 1); } y += line.height; }
    context.restore();
  }

  function download(content: BlobPart, type: string, extension: string) { const blob = content instanceof Blob ? content : new Blob([content], { type }); const url = URL.createObjectURL(blob); const anchor = window.document.createElement('a'); anchor.href = url; anchor.download = `${document.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'mapping-canvas'}.${extension}`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url)); }
  function exportJson() { download(serialize(document), 'application/json', 'json'); status = 'JSON exported'; }
  function shareExpired(candidate: ManagedShare) { return candidate.expiresAt !== null && Date.parse(candidate.expiresAt) <= Date.now(); }
  function parseManagedShare(value: string | null): ManagedShare | null {
    if (!value) return null;
    try {
      const candidate = JSON.parse(value) as Partial<ManagedShare>, expiresAt = candidate.expiresAt ?? null;
      if (typeof candidate.shareId !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(candidate.shareId) || typeof candidate.url !== 'string' || typeof candidate.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(candidate.token) || !Number.isSafeInteger(candidate.revision) || Number(candidate.revision) < 1 || (expiresAt !== null && (typeof expiresAt !== 'string' || !Number.isFinite(Date.parse(expiresAt))))) return null;
      return { shareId: candidate.shareId, url: candidate.url, token: candidate.token, revision: Number(candidate.revision), expiresAt };
    } catch { return null; }
  }
  function scheduleShareExpiry() {
    clearTimeout(shareExpiryTimer); shareExpiryTimer = undefined;
    if (!share?.expiresAt) return;
    const delay = Math.max(0, Date.parse(share.expiresAt) - Date.now());
    shareExpiryTimer = setTimeout(() => { if (share && shareExpired(share)) { shareExpiryTimer = undefined; status = 'Published link may have expired · update or revoke to confirm'; } else scheduleShareExpiry(); }, Math.min(delay + 25, 2_147_483_647));
  }
  function rememberShare(next: ManagedShare | null, documentId = history.present.id, previousDocumentId?: string) { share = next; try { if (previousDocumentId && previousDocumentId !== documentId) localStorage.removeItem(`draw-share:${previousDocumentId}`); const key = `draw-share:${documentId}`; if (next) localStorage.setItem(key, JSON.stringify(next)); else localStorage.removeItem(key); scheduleShareExpiry(); return true; } catch { status = 'Link active, but management access could not be saved on this device'; scheduleShareExpiry(); return false; } }
  function restoreManagedShare(documentId: string) { try { const key = `draw-share:${documentId}`, restored = parseManagedShare(localStorage.getItem(key)); if (!restored) { localStorage.removeItem(key); share = null; clearTimeout(shareExpiryTimer); shareExpiryTimer = undefined; } else rememberShare(restored, documentId); } catch { share = null; } }
  function restoreStoredManagedShare(documentId: string) { try { if (localStorage.getItem(`draw-share:${documentId}`) !== null) restoreManagedShare(documentId); } catch { /* Keep an emergency in-memory capability when storage is unavailable. */ } }
  function currentManagedShare() { return share; }
  async function retainPublishedShare(candidate: ManagedShare) {
    if (rememberShare(candidate)) return;
    const response = await fetch(`/api/shares/${candidate.shareId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${candidate.token}` } }).catch(() => null);
    if (response?.ok || response?.status === 404) { share = null; clearTimeout(shareExpiryTimer); shareExpiryTimer = undefined; throw new Error('Snapshot was revoked because management access could not be saved on this device.'); }
    throw new Error('Snapshot is public, but management access could not be saved. Keep this tab open and revoke the link before leaving.');
  }
  async function coordinatePublish<T>(action: (snapshot: CanvasDocument) => Promise<T>): Promise<T> {
    if (replacingDocument || agentMutationActive) throw new Error('Wait for the active document replacement or agent mutation to finish.');
    const snapshot = JSON.parse(JSON.stringify(document)) as CanvasDocument, documentId = snapshot.id;
    const run = async () => {
      if (document.id !== documentId) throw new Error('The canvas changed while waiting to publish. Review it and try again.');
      const persisted = await loadDocument(documentId);
      if (!persistedVersionMatches(documentId, persisted)) throw new Error('Another tab changed this canvas. Reload Draw before publishing.');
      if (!persisted) await writeCanvasDocument(snapshot);
      restoreManagedShare(documentId);
      if (currentManagedShare()) throw new Error('This canvas already has a managed snapshot. Update or revoke it first.');
      return action(snapshot);
    };
    return navigator.locks ? navigator.locks.request(`${DRAW_DOCUMENT_LOCK}:${documentId}`, run) : run();
  }
  async function coordinateDocumentReplacement<T>(action: () => Promise<T>): Promise<T> {
    const documentId = document.id;
    noteInput.flushAll();
    replacingDocument = true;
    clearTimeout(saveTimer); saveTimer = undefined;
    try {
      if (nativeRole !== 'web') return await action();
      const run = async () => {
        const persisted = await loadDocument(documentId);
        if (!persistedVersionMatches(documentId, persisted)) throw new Error('Another tab changed this canvas. Reload Draw before replacing it again.');
        restoreStoredManagedShare(documentId);
        return action();
      };
      return navigator.locks ? navigator.locks.request(`${DRAW_DOCUMENT_LOCK}:${documentId}`, run) : run();
    } finally { replacingDocument = false; }
  }
  function restoreManagedShareAfterReplacement(managed: ManagedShare | null, previous: CanvasDocument, next: CanvasDocument) {
    if (previous.id === next.id) {
      share = managed;
      scheduleShareExpiry();
      return;
    }
    share = null;
    clearTimeout(shareExpiryTimer); shareExpiryTimer = undefined;
    window.history.replaceState(null, '', `/?project=${encodeURIComponent(next.id)}`);
    restoreStoredManagedShare(next.id);
  }
  async function refreshShareRevision(response: Response, managed: NonNullable<typeof share>) { if (response.status !== 409) return false; const result = await response.json().catch(() => null); if (Number.isSafeInteger(result?.revision) && result.revision > managed.revision) rememberShare({ ...managed, revision: result.revision }); return true; }
  async function publishSnapshotForAgent(input: { expiresAt?: string } = {}) {
    if (nativeRole !== 'web' || sharing || replacingDocument || currentManagedShare()) throw new Error('Snapshot publishing is not ready. Update or revoke the existing managed snapshot first.'); sharing = true;
    try { return await coordinatePublish(async (snapshot) => { const response = await fetch('/api/shares', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ document: snapshot, ...input }) }); if (!response.ok) throw new Error('Snapshot could not be published'); const result = await response.json(), candidate = { shareId: result.shareId, url: result.url, token: result.managementToken, revision: result.revision, expiresAt: result.expiresAt ?? null }; await retainPublishedShare(candidate); status = `View-only snapshot published · expires ${String(result.expiresAt).slice(0, 10)}`; return { shareId: result.shareId, url: new URL(result.url, location.origin).href, revision: result.revision, expiresAt: result.expiresAt ?? null }; }); }
    finally { sharing = false; }
  }
  async function updateSnapshotForAgent(input: { expectedShareRevision: number }) {
    const managed = currentManagedShare(); if (!managed || sharing || input.expectedShareRevision !== managed.revision) throw new Error('Snapshot revision is stale or management access is unavailable.'); sharing = true;
    try { const response = await fetch(`/api/shares/${managed.shareId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${managed.token}` }, body: JSON.stringify({ document, expectedRevision: input.expectedShareRevision }) }); if (!response.ok) { if (response.status === 404) rememberShare(null); const refreshed = await refreshShareRevision(response, managed); throw new Error(refreshed ? 'Snapshot revision was stale and has been refreshed. Review the shared state, then update again.' : 'Snapshot could not be updated'); } const result = await response.json(); rememberShare({ ...managed, revision: result.revision }); status = `Shared snapshot updated · revision ${result.revision}`; return { shareId: managed.shareId, url: new URL(managed.url, location.origin).href, revision: result.revision }; }
    finally { sharing = false; }
  }
  async function revokeSnapshotForAgent() {
    const managed = currentManagedShare(); if (!managed || sharing) throw new Error('Management access is unavailable.'); sharing = true;
    try { const response = await fetch(`/api/shares/${managed.shareId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${managed.token}` } }); if (!response.ok) { if (response.status === 404) rememberShare(null); throw new Error('Snapshot could not be revoked'); } rememberShare(null); status = 'View-only link revoked'; }
    finally { sharing = false; }
  }
  async function publishSnapshot() {
    if (nativeRole !== 'web' || sharing || replacingDocument || currentManagedShare()) return; sharing = true;
    try { await coordinatePublish(async (snapshot) => { const response = await fetch('/api/shares', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ document: snapshot }) }); if (!response.ok) throw new Error('Snapshot could not be published'); const result = await response.json(), candidate = { shareId: result.shareId, url: result.url, token: result.managementToken, revision: result.revision, expiresAt: result.expiresAt ?? null }; await retainPublishedShare(candidate); status = `View-only snapshot published · expires ${String(result.expiresAt).slice(0, 10)}`; await navigator.clipboard?.writeText(new URL(result.url, location.origin).href); }); }
    catch (error) { status = error instanceof Error ? error.message : 'Snapshot could not be published'; } finally { sharing = false; }
  }
  async function updateSnapshot() {
    const managed = currentManagedShare(); if (!managed || sharing) return; sharing = true;
    try { const response = await fetch(`/api/shares/${managed.shareId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${managed.token}` }, body: JSON.stringify({ document, expectedRevision: managed.revision }) }); if (!response.ok) { if (response.status === 404) rememberShare(null); const refreshed = await refreshShareRevision(response, managed); throw new Error(refreshed ? 'Shared revision refreshed · review, then update again' : 'Snapshot could not be updated'); } const result = await response.json(); rememberShare({ ...managed, revision: result.revision }); status = `Shared snapshot updated · revision ${result.revision}`; }
    catch (error) { status = error instanceof Error ? error.message : 'Snapshot could not be updated'; } finally { sharing = false; }
  }
  async function copyShareLink() { const managed = currentManagedShare(); if (!managed) return; await navigator.clipboard?.writeText(new URL(managed.url, location.origin).href); status = 'View-only link copied'; }
  async function revokeSnapshot() {
    const managed = currentManagedShare(); if (!managed || sharing || !confirm('Revoke this view-only link? Recipients will no longer be able to open it.')) return; sharing = true;
    try { const response = await fetch(`/api/shares/${managed.shareId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${managed.token}` } }); if (!response.ok) { if (response.status === 404) rememberShare(null); throw new Error('Snapshot could not be revoked'); } rememberShare(null); status = 'View-only link revoked'; }
    catch (error) { status = error instanceof Error ? error.message : 'Snapshot could not be revoked'; } finally { sharing = false; }
  }
  function svgMarkup() {
    const clone = surface.cloneNode(true) as SVGSVGElement, namespace = 'http://www.w3.org/2000/svg';
    const measurement = window.document.createElement('canvas').getContext('2d')!;
    clone.querySelectorAll('[data-ui=true]').forEach((node) => node.remove());
    clone.querySelectorAll('.group-label').forEach((node) => { node.setAttribute('fill', '#fcaa2d'); node.setAttribute('font-family', 'monospace'); node.setAttribute('font-size', '11'); node.setAttribute('font-weight', '700'); });
    clone.querySelectorAll('.connector-label').forEach((node) => { node.setAttribute('fill', '#fcaa2d'); node.setAttribute('font-family', 'monospace'); node.setAttribute('font-size', '11'); node.setAttribute('font-weight', '700'); node.setAttribute('paint-order', 'stroke'); node.setAttribute('stroke', '#000'); node.setAttribute('stroke-width', '5'); });
    clone.querySelectorAll('.provenance').forEach((node) => { node.setAttribute('fill', 'rgba(255,255,255,.45)'); node.setAttribute('font-family', 'monospace'); node.setAttribute('font-size', '9'); node.setAttribute('font-weight', '700'); });
    for (const [noteIndex, note] of document.objects.filter((object) => object.kind === 'note').entries()) {
      const group = clone.querySelector(`[data-object-id="${CSS.escape(note.id)}"]`), editor = group?.querySelector('foreignObject');
      if (!group || !editor) continue;
      editor.remove();
      const clipId = `note-export-clip-${noteIndex}`, clip = window.document.createElementNS(namespace, 'clipPath'), clipRect = window.document.createElementNS(namespace, 'rect');
      clip.setAttribute('id', clipId); clipRect.setAttribute('x', String(note.x + 16)); clipRect.setAttribute('y', String(note.y + 14)); clipRect.setAttribute('width', String(Math.max(0, note.width - 32))); clipRect.setAttribute('height', String(Math.max(0, note.height - 28))); clip.append(clipRect); clone.querySelector('defs')?.append(clip);
      const text = window.document.createElementNS(namespace, 'text'); text.setAttribute('x', String(note.x + 16)); text.setAttribute('y', String(note.y + 30)); text.setAttribute('fill', '#fff'); text.setAttribute('font-family', 'Arial, sans-serif'); text.setAttribute('font-size', '16'); text.setAttribute('clip-path', `url(#${clipId})`); text.setAttribute('xml:space', 'preserve');
      if (note.content) {
        const lines = layoutNoteContent(note.content, Math.max(1, note.width - 32), (value, run, type, size) => { measurement.font = noteFont(run, type, size); return measurement.measureText(value).width; });
        let y = note.y + 32;
        for (const line of lines) { if (y > note.y + note.height - 14) break; const row = window.document.createElementNS(namespace, 'tspan'); row.setAttribute('x', String(note.x + 16)); row.setAttribute('y', String(y)); row.setAttribute('font-size', String(line.size)); if (line.type.startsWith('heading')) row.setAttribute('font-weight', '700'); for (const segment of line.segments) { const part = window.document.createElementNS(namespace, 'tspan'); part.textContent = segment.text; if (segment.run.bold) part.setAttribute('font-weight', '700'); if (segment.run.italic) part.setAttribute('font-style', 'italic'); if (segment.run.underline || segment.run.link) part.setAttribute('text-decoration', 'underline'); if (segment.run.code) part.setAttribute('font-family', 'monospace'); if (segment.run.link) part.setAttribute('fill', '#7bb7ff'); else if (line.type === 'quote') part.setAttribute('fill', '#ddd'); row.append(part); } text.append(row); y += line.height; }
      } else for (const [lineNumber, line] of wrappedLines(note.text, (value) => value.length <= Math.max(12, Math.floor((note.width - 32) / 8))).entries()) { const span = window.document.createElementNS(namespace, 'tspan'); span.setAttribute('x', String(note.x + 16)); span.setAttribute('dy', lineNumber ? '1.35em' : '0'); span.textContent = line || '\u00a0'; text.append(span); }
      group.append(text);
    }
    clone.setAttribute('xmlns', namespace); clone.setAttribute('width', String(viewportWidth)); clone.setAttribute('height', String(viewportHeight)); return new XMLSerializer().serializeToString(clone);
  }
  function exportSvg() { download(svgMarkup(), 'image/svg+xml', 'svg'); status = 'Viewport SVG exported'; }
  async function exportPng() {
    const ratio = devicePixelRatio, canvas = window.document.createElement('canvas'); canvas.width = viewportWidth * ratio; canvas.height = viewportHeight * ratio;
    const context = canvas.getContext('2d')!; context.scale(ratio, ratio); context.fillStyle = document.background; context.fillRect(0, 0, viewportWidth, viewportHeight);
    context.strokeStyle = 'rgba(255,255,255,.055)'; context.lineWidth = 1;
    for (let x = 0; x < viewportWidth; x += 32) { context.beginPath(); context.moveTo(x, 0); context.lineTo(x, viewportHeight); context.stroke(); }
    for (let y = 0; y < viewportHeight; y += 32) { context.beginPath(); context.moveTo(0, y); context.lineTo(viewportWidth, y); context.stroke(); }
    context.save(); context.translate(viewport.x, viewport.y); context.scale(viewport.zoom, viewport.zoom);
    const arrow = (from: Point, to: Point, color: string, weight=2, headScale=1) => { context.strokeStyle=color; context.fillStyle=color; context.lineWidth=weight; context.lineCap='butt'; context.beginPath(); context.moveTo(from.x,from.y); context.lineTo(to.x,to.y); context.stroke(); const head=arrowHeadPoints(from,to,headScale); context.beginPath(); context.moveTo(head[0].x,head[0].y); for(const point of head.slice(1)) context.lineTo(point.x,point.y); context.closePath(); context.fill(); };
    for (const object of renderObjects) {
      context.save();
      if(object.rotation) {const b=editBounds([object]);context.translate(b.x+b.width/2,b.y+b.height/2);context.rotate(object.rotation*Math.PI/180);context.translate(-b.x-b.width/2,-b.y-b.height/2);}
      if (object.kind === 'stroke') { context.strokeStyle = object.color; context.lineWidth = object.width; context.lineCap = 'round'; context.lineJoin = 'round'; context.beginPath(); object.points.forEach((value, index) => index ? context.lineTo(value.x, value.y) : context.moveTo(value.x, value.y)); if(object.fill && object.fill!=='none'){context.fillStyle=object.fill;context.fill();} context.stroke(); }
      else if (object.kind === 'rectangle') { context.strokeStyle = object.color; context.lineWidth = 2; if(object.fill && object.fill!=='none'){context.fillStyle=object.fill;context.fillRect(object.from.x,object.from.y,object.to.x-object.from.x,object.to.y-object.from.y);} context.lineWidth=object.strokeWidth || 2; context.strokeRect(object.from.x, object.from.y, object.to.x - object.from.x, object.to.y - object.from.y); }
      else if (object.kind === 'ellipse') { context.strokeStyle = object.color; context.lineWidth = 2; context.beginPath(); context.ellipse((object.from.x + object.to.x) / 2, (object.from.y + object.to.y) / 2, Math.abs(object.to.x - object.from.x) / 2, Math.abs(object.to.y - object.from.y) / 2, 0, 0, Math.PI * 2); if(object.fill && object.fill!=='none'){context.fillStyle=object.fill;context.fill();} context.lineWidth=object.strokeWidth || 2; context.stroke(); }
      else if (object.kind === 'arrow') arrow(object.from, object.to, object.color,object.strokeWidth || 2);
      else if (object.kind === 'connector') { const route = resolveConnector(object); if (route) { const { a, b } = route, label = connectorLabels.get(object.id); arrow(a, b, '#fcaa2d', 2, connectorHeadScale(a, b)); if (object.label && label) { context.save(); context.font = '700 11px monospace'; context.textAlign = 'center'; context.lineWidth = 5; context.strokeStyle = '#000'; context.strokeText(object.label, label.x, label.y); context.fillStyle = '#fcaa2d'; context.fillText(object.label, label.x, label.y); context.textAlign = 'start'; context.restore(); } } }
      else if (object.kind === 'note') { context.fillStyle = '#111'; context.strokeStyle = 'rgba(255,255,255,.18)'; context.fillRect(object.x, object.y, object.width, object.height); context.strokeRect(object.x, object.y, object.width, object.height); paintNoteContent(context, object); if (object.sourceIds?.length) { context.fillStyle = 'rgba(255,255,255,.45)'; context.font = '700 9px monospace'; context.fillText(`CONVERTED · ${object.sourceIds.length} SOURCE`, object.x + 16, object.y + object.height - 10); } }
      else if (object.kind === 'group') { context.strokeStyle = '#fcaa2d'; context.setLineDash([8, 6]); context.strokeRect(object.x, object.y, object.width, object.height); context.setLineDash([]); context.fillStyle = '#fcaa2d'; context.font = '700 11px monospace'; context.fillText(object.label.toUpperCase(), object.x + 12, object.y + 24); }
      context.restore();
    }
    context.restore(); const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png')); if (!blob) throw new Error('PNG export failed'); download(blob, 'image/png', 'png'); status = 'Viewport PNG exported';
  }
  function canImportCanvas() { return ready && nativeRole !== 'companion' && !sharing && !replacingDocument && !agentMutationActive && !hostBatches.isRecovering && !drawing && !transformGesture && !pinch && !pendingTouchAction && !resizingGroupId && !resizeOrigin && !movingObjectId && !dragOrigin && !wheelTimer && !noteInput.hasPending(); }
  function clearOperatingBundleState() {
    activeOperatingBundle = null;
    operatingBundleBaseline = null;
    operatingBundleZoomPath = [];
    operatingBundleResult = null;
    appliedOperatingBundle = null;
    appliedOperatingBundleDocId = null;
    bundleError = null;
  }
  async function commitProjectedBundle(
    projected: CanvasDocument,
    options: { preserveDocumentId?: boolean; bundle?: OperatingBundleV1 | null } = {}
  ) {
    await coordinateDocumentReplacement(async () => {
      const previous = history.present, managed = currentManagedShare();
      const keepId = (Boolean(options.preserveDocumentId) && appliedOperatingBundleDocId === previous.id) || projected.id === previous.id;
      const next = keepId ? { ...projected, id: previous.id, updatedAt: mintReplacementTimestamp(previous.updatedAt) } : { ...projected, id: crypto.randomUUID(), updatedAt: new Date().toISOString() };
      const committed = await commitHostReplacement(() => next, (value) => value, (value) => history = { past: [], present: value, future: [] }, 'import');
      appliedOperatingBundleDocId = committed.id;
      appliedOperatingBundle = options.bundle ?? activeOperatingBundle;
      selectedIds = [];
      if (nativeRole === 'web') await writeCanvasDocument(committed); else queueSave(committed);
      restoreManagedShareAfterReplacement(managed, previous, committed);
      status = 'Operating bundle projected · review_only';
    });
  }
  async function loadOperatingBundleText(rawText: string, options: { apply?: boolean; setBaseline?: boolean; zoomPath?: string[] } = {}) {
    bundleJson = rawText;
    bundleError = null;
    try {
      const raw = JSON.parse(rawText) as unknown;
      const setBaseline = options.setBaseline ?? !operatingBundleBaseline;
      const baseline = setBaseline ? null : operatingBundleBaseline;
      const zoomPath = options.zoomPath ?? operatingBundleZoomPath;
      const evaluated = evaluateDrawOperatingBundle(raw, { baseline, zoomPath });
      activeOperatingBundle = evaluated.bundle;
      if (setBaseline) operatingBundleBaseline = evaluated.bundle;
      operatingBundleZoomPath = evaluated.zoom.path;
      operatingBundleResult = evaluated;
      bundlePanelOpen = true;
      if (options.apply) {
        const preserveDocumentId = appliedOperatingBundleDocId !== null && appliedOperatingBundleDocId === history.present.id;
        const projected = projectBundleToDrawDocument(evaluated.bundle, {
          zoomPath: evaluated.zoom.path,
          evaluation: evaluated.evaluation,
          plan: evaluated.plan,
          baseline,
          ...(preserveDocumentId ? { documentId: history.present.id } : {})
        });
        await commitProjectedBundle(projected, { preserveDocumentId, bundle: evaluated.bundle });
      } else {
        status = `Operating bundle evaluated · ${evaluated.evaluation.verification} · review_only`;
      }
    } catch (error) {
      bundleError = error instanceof Error ? error.message : 'Operating bundle validation failed';
      status = bundleError;
    }
  }
  async function zoomOperatingBundle(zoomPath: string[]) {
    if (!activeOperatingBundle) return;
    try {
      const evaluated = evaluateDrawOperatingBundle(activeOperatingBundle, { baseline: operatingBundleBaseline, zoomPath });
      operatingBundleZoomPath = evaluated.zoom.path;
      operatingBundleResult = evaluated;
      bundleError = null;
      const isAppliedToCurrentDoc =
        appliedOperatingBundle !== null &&
        appliedOperatingBundle === activeOperatingBundle &&
        appliedOperatingBundleDocId !== null &&
        appliedOperatingBundleDocId === history.present.id;
      if (isAppliedToCurrentDoc) {
        const projected = projectBundleToDrawDocument(evaluated.bundle, {
          zoomPath: evaluated.zoom.path,
          evaluation: evaluated.evaluation,
          plan: evaluated.plan,
          baseline: operatingBundleBaseline,
          documentId: history.present.id
        });
        await commitProjectedBundle(projected, { preserveDocumentId: true, bundle: activeOperatingBundle });
      } else {
        status = `Previewing ${evaluated.zoom.title} (${evaluated.zoom.level}) · click Apply to canvas to project`;
      }
    } catch (error) {
      bundleError = error instanceof Error ? error.message : 'Zoom failed';
    }
  }
  function selectOperatingBundleNode(nodeId: string) {
    const targetId = operatingBundleDrawNodeId(nodeId);
    if (document.objects.some((object) => object.id === targetId)) {
      selectedIds = [targetId];
      tool = 'select';
    }
  }
  async function importJson(event: Event) {
    const file = (event.currentTarget as HTMLInputElement).files?.[0];
    if (!file || !canImportCanvas()) return;
    importErrorDialog?.close();
    const importTarget = history.present;
    try {
      const rawText = await file.text();
      let maybeBundle = false;
      try { maybeBundle = isOperatingBundleJson(JSON.parse(rawText)); } catch { maybeBundle = false; }
      if (maybeBundle) {
        if (!canImportCanvas() || history.present !== importTarget) { status = 'Canvas changed while reading the file · choose Import again'; return; }
        await loadOperatingBundleText(rawText, { apply: true, setBaseline: !operatingBundleBaseline, zoomPath: [] });
        return;
      }
      const parsed = await readCanvasImport(() => Promise.resolve(rawText), () => history.present, () => !canImportCanvas());
      if (!parsed || !canImportCanvas() || history.present !== importTarget) { status = 'Canvas changed while reading the file · choose Import again'; return; }
      await coordinateDocumentReplacement(async () => { const previous = history.present, managed = currentManagedShare(); const next = parsed.id === previous.id ? { ...parsed, updatedAt: mintReplacementTimestamp(previous.updatedAt) } : { ...parsed, id: crypto.randomUUID(), updatedAt: new Date().toISOString() }; const committed = await commitHostReplacement(() => next, (value) => value, (value) => history = { past: [], present: value, future: [] }, 'import'); selectedIds = []; if (nativeRole === 'web') await writeCanvasDocument(committed); else queueSave(committed); restoreManagedShareAfterReplacement(managed, previous, committed); clearOperatingBundleState(); status = 'Canvas imported'; }); }
    catch (error) {
      if (error instanceof SyntaxError || (error instanceof Error && error.message === 'This file is not a supported mapping canvas document.')) {
        status = 'Import failed · choose a Draw JSON file';
        importErrorDialog.showModal();
      } else { status = error instanceof Error ? error.message : 'Import failed'; }
    }
    finally { if (fileInput) fileInput.value = ''; }
  }
  async function resetCanvas() {
    if (sharing || replacingDocument) return;
    if (nativeRole === 'companion') { if (!companionResetArmed) { companionResetArmed = true; clearTimeout(companionResetTimer); companionResetTimer = setTimeout(() => companionResetArmed = false, 5000); status = 'Tap Confirm reset to clear the Mac canvas'; return; } companionResetArmed = false; clearTimeout(companionResetTimer); const current = document; const next = { ...document, title: 'Untitled mapping session', objects: [], viewport: { x: 0, y: 0, zoom: 1 }, updatedAt: new Date().toISOString() }; history = commit(history, next); selectedIds = []; clearOperatingBundleState(); const operations: CanvasOperation[] = [{ type: 'replace_objects', objects: [] }]; if (current.title !== next.title) operations.push({ type: 'set_title', title: next.title }); if (JSON.stringify(current.viewport) !== JSON.stringify(next.viewport)) operations.push({ type: 'set_viewport', viewport: next.viewport }); sendNative(operations, true); status = 'Clear requested from iPhone'; return; }
    if (!confirm(nativeRole === 'host' ? 'Reset the Mac-authoritative canvas? Export first if you need a copy.' : share ? 'Start a new local canvas? The published link stays with this retained project, which you can reopen through Motion.' : 'Reset this local canvas? Export first if you need a copy.')) return;
    clearTimeout(saveTimer); saveTimer = undefined; status = 'Resetting canvas…';
    try { await coordinateDocumentReplacement(async () => { const previous = history.present, managed = currentManagedShare(), next = createDocument(); await commitHostReplacement(() => next, (value) => value, (value) => history = { past: [], present: value, future: [] }, 'reset'); selectedIds = []; if (nativeRole === 'web') await writeCanvasDocument(next); else queueSave(next); restoreManagedShareAfterReplacement(managed, previous, next); clearOperatingBundleState(); status = nativeRole === 'host' ? 'New Mac session document' : 'New local session'; }); }
    catch (error) { status = error instanceof Error ? error.message : 'Reset conflicted with an iPhone change'; }
  }

  function editSelection(commands: EditCommand[]) {
    if (!ready || drawing || transformGesture || agentMutationActive || sharing || replacingDocument || !companionCanEdit()) return;
    try {
      noteInput.flushAll();
      const result = compileEdits(document, commands, { id: () => uid('object'), now: new Date().toISOString() });
      const next = applyCanvasOperations(document, result.operations);
      if (result.operations.length && next) apply(next, result.operations);
      selectedIds = result.selectedIds;
      status = 'Edit applied · undo available';
    } catch (error) { status = error instanceof Error ? error.message : 'Edit failed'; }
  }
  function beginTransform(event: PointerEvent, mode: 'resize' | 'rotate') {
    event.stopPropagation(); event.preventDefault();
    if (agentMutationActive || replacingDocument || !companionCanEdit() || selectedObjects.some(o => isLayerLocked(document,o.id))) return;
    noteInput.flushAll();beginNativePointerGesture();
    transformGesture = {before: document, ids: [...selectedIds], start: point(event), bounds: selectionBounds, rotation: selectionRoots[0]?.rotation || 0, mode};
    surface.setPointerCapture(event.pointerId);
  }
  function objectTransform(object: CanvasObject) {
    if (!object.rotation) return undefined;
    const b = editBounds([object]);
    return `rotate(${object.rotation} ${b.x+b.width/2} ${b.y+b.height/2})`;
  }

  function updateTitle(input: HTMLInputElement) { if (!companionCanEdit()) return; const title = input.value || 'Untitled mapping session'; if (!isValidCanvasTitle(title)) { input.value = document.title; status = 'Title must be 240 UTF-8 bytes or fewer'; return; } const next = { ...document, title, updatedAt: new Date().toISOString() }; history = { ...history, present: next }; queueSave(next); sendNative([{ type: 'set_title', title }]); }
</script>

<svelte:head>
  <title>{document.title === 'Untitled mapping session' ? publicTitle : `${document.title} · Draw`}</title>
  <meta name="description" content={publicDescription} />
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />
  <meta name="author" content="CREATE SOMETHING" />
  <link rel="canonical" href={canonicalUrl} />
  <meta property="og:type" content="website" />
  <meta property="og:url" content={canonicalUrl} />
  <meta property="og:site_name" content="Draw" />
  <meta property="og:title" content={publicTitle} />
  <meta property="og:description" content={publicDescription} />
  <meta property="og:image" content={socialImage} />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="Draw — a local-first drawing canvas" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content={publicTitle} />
  <meta name="twitter:description" content={publicDescription} />
  <meta name="twitter:image" content={socialImage} />
  <meta name="twitter:image:alt" content="Draw — a local-first drawing canvas" />
  {@html jsonLd(organizationSchema)}
  {@html jsonLd(applicationSchema)}
</svelte:head>

<main class="app-shell cs-workspace" class:native-shell={nativeShell} class:reduce-agent-motion={reduceAgentMotion}>
  <a class="cs-skip-link" href="#draw-workbench">Skip to canvas</a>
  <header class="topbar">
    <div class="identity"><img src="/brand/draw-mono.svg" alt="" /><strong class="cs-product-name">Draw</strong><a class="source-link" href="/download" target="_blank" rel="noreferrer">Mac</a><a class="source-link" href="https://github.com/createsomethingtoday/create-something-monorepo/tree/main/packages/mapping-canvas" target="_blank" rel="noreferrer">Source</a>{#if nativeRole !== 'web'}<button class="native-link" aria-label="Open device pairing" onclick={openPairing}>{nativeRole === 'host' ? 'Pair' : nativeSession.sessionId ? 'Linked' : 'Link'}</button>{/if}</div>
    <div class="title-area"><label class="project-title"><span class="cs-label">Project</span><input class="title" aria-label="Canvas title" maxlength="240" value={document.title} oninput={(event) => updateTitle(event.currentTarget)} /></label>{#if nativeRole === 'web'}<ProjectModes id={document.id} mode="canvas" navigate={(event,mode)=>{if(mode==='canvas')event.preventDefault();else void openMotion(event,mode==='preview');}} />{/if}{#if nativeRole === 'host'}<ChatGPTConnection /><NativeAgentPanel {selectedIds} revision={nativeSession.revision || 0} busy={Boolean(drawing || transformGesture || pinch || pendingTouchAction || wheelTimer || replacingDocument || hostBatches.isRecovering)} action={nativeAgentAction} />{/if}{#if nativeRole === 'web'}<AgentConnection projectId={document.id} {ready} tools={connectionTools} />{/if}</div>
    {#if inspectorAvailable}<div class="file-actions">{#if projects.length>1}<select aria-label="Open Draw project" value={document.id} onchange={async event=>{const id=event.currentTarget.value;noteInput.flushAll();if(await persistCurrentDocument(document))location.href=`/?project=${encodeURIComponent(id)}`;}}>{#each projects as entry}<option value={entry.id}>{entry.title}</option>{/each}</select>{/if}<a class="compose-link" href={`/compose?project=${encodeURIComponent(document.id)}`} onclick={openCompose}>Compose</a><button id="draw-bundle-toggle" aria-expanded={bundlePanelOpen} aria-controls="draw-bundle-panel" onclick={()=>bundlePanelOpen=!bundlePanelOpen}>Bundle</button><button id="draw-layers-toggle" aria-expanded={inspectorOpen} aria-controls="draw-inspector" onclick={()=>panelOpen=!panelOpen}>Layers</button><details class="file-menu"><summary>File <span aria-hidden="true">⌄</span></summary><div><button onclick={() => fileInput?.click()} disabled={sharing || replacingDocument}>Import</button><button onclick={exportJson}>JSON</button><button onclick={exportSvg}>Export viewport SVG</button><button onclick={exportPng}>Export viewport PNG</button><button onclick={resetCanvas} disabled={sharing || replacingDocument}>New canvas</button></div></details>{#if nativeRole === 'web'}{#if share}<button onclick={copyShareLink}>Copy link</button><button onclick={updateSnapshot} disabled={sharing || replacingDocument}>Update link</button><button onclick={revokeSnapshot} disabled={sharing || replacingDocument}>Revoke</button>{:else}<button class="share-action" onclick={publishSnapshot} disabled={sharing || replacingDocument}>Publish view-only</button>{/if}{/if}<input bind:this={fileInput} class="visually-hidden" type="file" accept="application/json,.json" disabled={sharing || replacingDocument} onchange={importJson} /></div>{/if}
  </header>
  <section id="draw-workbench" tabindex="-1" class="workbench" class:tool-sidebar-collapsed={sidebarCollapsed} class:panel-open={inspectorOpen} aria-label="Mapping canvas workbench">
    <nav class="toolbar" aria-label="Canvas tools"><button class="sidebar-toggle" aria-expanded={!sidebarCollapsed} aria-label={sidebarCollapsed ? 'Expand tool sidebar' : 'Collapse tool sidebar'} title={sidebarCollapsed ? 'Expand tools' : 'Collapse tools'} onclick={toggleSidebar}><i aria-hidden="true">{sidebarCollapsed ? '›' : '‹'}</i><span>{sidebarCollapsed ? 'Expand' : 'Collapse'}</span></button>{#each tools as entry}<button class:active={tool === entry.id} aria-pressed={tool === entry.id} aria-label={`${entry.label} tool (${entry.key})`} aria-keyshortcuts={entry.key} title={`${entry.label} · ${entry.key}`} onclick={() => tool = entry.id}><ToolIcon tool={entry.id} /><span class="tool-label">{entry.label}</span><kbd class="tool-key" aria-hidden="true">{entry.key}</kbd></button>{/each}</nav>
    <div class="canvas-frame">
      {#if ready && nativeRole === 'web' && !document.objects.length && !emptyDismissed && viewportHeight >= 360}<section class="empty-canvas" aria-label="Start drawing"><h1>Sketch a thought.<span>Connect the pieces.</span></h1><p>Sketch a process or add a note. Select any object to refine it in Layers.</p><div><button onclick={()=>{tool='pen';emptyDismissed=true;}}>Start sketching</button><button onclick={()=>{tool='note';emptyDismissed=true;}}>Add a note</button></div><small>Your work saves on this device. Export from File to keep a copy.</small></section>{/if}

      <label class="paper" data-ui="true">Paper<input aria-label="Canvas background color" type="color" value={document.background} disabled={nativeRole === 'companion' && (!nativeSession.sessionId || nativeSession.requiresRepair)} onchange={(event) => updateBackground(event.currentTarget.value)} /></label>
      <svg bind:this={surface} class:crosshair={tool !== 'select' && tool !== 'pan'} role="group" aria-label="Canvas objects" viewBox={`0 0 ${viewportWidth} ${viewportHeight}`} onpointerdowncapture={trackTouchPointer} onpointerdown={pointerDown} onpointermove={pointerMove} onpointerup={pointerUp} onpointercancel={pointerUp} onwheel={wheel}>
        <defs><pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0L0 0 0 32" fill="none" stroke="rgba(255,255,255,.055)" /></pattern><marker id="arrowhead" markerUnits="userSpaceOnUse" markerWidth="20" markerHeight="14" refX="18" refY="7" orient="auto"><polygon points="0 0,20 7,0 14" fill="context-stroke" /></marker><filter id="selected"><feDropShadow dx="0" dy="0" stdDeviation="4" flood-color="#fcaa2d" flood-opacity=".6" /></filter></defs>
        <rect data-testid="canvas-background" width="100%" height="100%" fill={document.background} /><rect width="100%" height="100%" fill="url(#grid)" />
        <g bind:this={canvasContent} class:agent-camera={agentCameraActive} data-agent-camera={agentCameraActive ? 'following' : 'idle'} transform={transform}>
          {#each renderObjects as object (object.id)}
            {@const selected = selectedIdSet.has(object.id)}
            {#if object.kind === 'stroke'}<path data-object-id={object.id} transform={objectTransform(object)} class:selected class:agent-change={agentAffectedIdSet.has(object.id)} role="button" tabindex="0" aria-label="Ink stroke" d={path(object.points)} fill={object.fill || "none"} stroke={object.color} stroke-width={object.width} stroke-linecap="round" stroke-linejoin="round" onpointerdown={(event) => selectPointer(event, object.id)} onkeydown={(event) => selectKeyboard(event, object.id)} />
            {:else if object.kind === 'rectangle'}<rect data-object-id={object.id} transform={objectTransform(object)} class:selected class:agent-change={agentAffectedIdSet.has(object.id)} role="button" tabindex="0" aria-label="Rectangle" x={Math.min(object.from.x, object.to.x)} y={Math.min(object.from.y, object.to.y)} width={Math.abs(object.to.x - object.from.x)} height={Math.abs(object.to.y - object.from.y)} fill={object.fill || "transparent"} stroke={object.color} stroke-width={object.strokeWidth || 2} onpointerdown={(event) => selectPointer(event, object.id)} onkeydown={(event) => selectKeyboard(event, object.id)} />
            {:else if object.kind === 'ellipse'}<ellipse data-object-id={object.id} transform={objectTransform(object)} class:selected class:agent-change={agentAffectedIdSet.has(object.id)} role="button" tabindex="0" aria-label="Ellipse" cx={(object.from.x + object.to.x) / 2} cy={(object.from.y + object.to.y) / 2} rx={Math.abs(object.to.x - object.from.x) / 2} ry={Math.abs(object.to.y - object.from.y) / 2} fill={object.fill || "transparent"} stroke={object.color} stroke-width={object.strokeWidth || 2} onpointerdown={(event) => selectPointer(event, object.id)} onkeydown={(event) => selectKeyboard(event, object.id)} />
            {:else if object.kind === 'arrow'}<line data-object-id={object.id} transform={objectTransform(object)} class:selected class:agent-change={agentAffectedIdSet.has(object.id)} role="button" tabindex="0" aria-label="Arrow" x1={object.from.x} y1={object.from.y} x2={object.to.x} y2={object.to.y} stroke={object.color} stroke-width={object.strokeWidth || 2} marker-end="url(#arrowhead)" onpointerdown={(event) => selectPointer(event, object.id)} onkeydown={(event) => selectKeyboard(event, object.id)} />
            {:else if object.kind === 'note'}<g data-object-id={object.id} transform={objectTransform(object)} class:selected class:agent-change={agentAffectedIdSet.has(object.id)} role="button" tabindex="0" aria-label={`Note: ${object.text}`} onpointerdown={(event) => selectPointer(event, object.id)} onkeydown={(event) => selectKeyboard(event, object.id)}><rect x={object.x} y={object.y} width={object.width} height={object.height} rx="4" fill="#111" stroke={selected ? '#fcaa2d' : 'rgba(255,255,255,.18)'} /><foreignObject x={object.x + 16} y={object.y + 14} width={object.width - 32} height={object.height - 28}>{#if object.content}<RichNote content={object.content} />{:else}<textarea xmlns="http://www.w3.org/1999/xhtml" aria-label="Edit note" value={object.text} disabled={isLayerLocked(document,object.id) || (nativeRole === 'companion' && (!nativeSession.sessionId || nativeSession.requiresRepair))} onpointerdown={(event) => event.stopPropagation()} oninput={(event) => { if (!companionCanEdit()) return; if (nativeRole !== 'web' && !noteInput.hasPending()) nativeOptimisticVersion += 1; noteInput.schedule(object.id, event.currentTarget.value); }} onblur={() => noteInput.flush(object.id)}></textarea>{/if}</foreignObject>{#if object.sourceIds?.length}<text x={object.x + 16} y={object.y + object.height - 10} class="provenance">CONVERTED · {object.sourceIds.length} SOURCE</text>{/if}</g>
            {:else if object.kind === 'group'}<g data-object-id={object.id} transform={objectTransform(object)} class:selected class:agent-change={agentAffectedIdSet.has(object.id)} role="button" tabindex="0" aria-label={`Group: ${object.label}`} onpointerdown={(event) => selectPointer(event, object.id)} onkeydown={(event) => selectKeyboard(event, object.id)}><rect x={object.x} y={object.y} width={object.width} height={object.height} rx="4" fill="rgba(252,170,45,.025)" stroke={selected ? '#fcaa2d' : 'rgba(252,170,45,.5)'} stroke-dasharray="8 6" /><text x={object.x + 12} y={object.y + 24} class="group-label">{object.label}</text>{#if selected && tool === 'select'}<rect data-ui="true" class="resize-handle" role="button" tabindex="0" aria-label="Resize group" x={object.x + object.width - 9} y={object.y + object.height - 9} width="18" height="18" rx="2" onpointerdown={(event) => resizePointer(event, object.id)} onkeydown={(event) => resizeKeyboard(event, object.id)} />{/if}</g>
            {:else if object.kind === 'connector'}{@const route = resolveConnector(object)}{#if route}{@const a = route.a}{@const b = route.b}{@const label = connectorLabels.get(object.id)}<g class:agent-change={agentAffectedIdSet.has(object.id)}><line data-object-id={object.id} transform={objectTransform(object)} class:selected role="button" tabindex="0" aria-label="Connector" x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#fcaa2d" stroke-width="2" onpointerdown={(event) => selectPointer(event, object.id)} onkeydown={(event) => selectKeyboard(event, object.id)} /><polygon class="connector-head" transform={objectTransform(object)} points={connectorHeadPoints(a, b).map(point => `${point.x},${point.y}`).join(" ")} fill="#fcaa2d" pointer-events="none" />{#if object.label && label}<text class="connector-label" x={label.x} y={label.y} text-anchor="middle">{object.label}</text>{/if}</g>{/if}{/if}
          {/each}
          <g class="agent-attention" data-ui="true" pointer-events="none" aria-hidden="true">
            {#each attentionObjects as object}
              {@const bounds = object.kind === 'connector' ? objectBounds([object], document.objects) : visualBounds([object])}
              <rect data-agent-target={object.id} x={bounds.x-5/viewport.zoom} y={bounds.y-5/viewport.zoom} width={Math.max(1,bounds.width)+10/viewport.zoom} height={Math.max(1,bounds.height)+10/viewport.zoom} fill="none" stroke="var(--amber)" stroke-width={1.5/viewport.zoom} stroke-dasharray={`${4/viewport.zoom} ${3/viewport.zoom}`} />
            {/each}
            {#if attentionObjects.length && currentActivity?.action}
              {@const anchor = attentionObjects[0].kind === 'connector' ? objectBounds([attentionObjects[0]], document.objects) : visualBounds([attentionObjects[0]])}
              <g transform={`translate(${anchor.x},${anchor.y-12/viewport.zoom}) scale(${1/viewport.zoom})`}>
                <rect x="-4" y="-15" width="220" height="22" rx="3" fill="var(--color-performance-bg-pure,#000)" />
                <text x="2" y="0" fill="var(--amber)" font-size="10" font-family="var(--font-performance-mono,monospace)">Agent · {currentActivity.action.label.slice(0,28)}</text>
              </g>
            {/if}
          </g>
          {#if selectedObjects.length && tool === 'select' && selectedObjects.some(o=>o.kind!=='connector')}
            <g data-ui="true" class="selection-box"><rect x={selectionBounds.x} y={selectionBounds.y} width={Math.max(1,selectionBounds.width)} height={Math.max(1,selectionBounds.height)} fill="none" stroke="var(--amber)" stroke-width={1/viewport.zoom} pointer-events="none" />
              <rect role="button" tabindex="0" aria-label="Resize selection" class="resize-handle" x={selectionBounds.x+selectionBounds.width-6/viewport.zoom} y={selectionBounds.y+selectionBounds.height-6/viewport.zoom} width={12/viewport.zoom} height={12/viewport.zoom} onpointerdown={e=>beginTransform(e,'resize')} onkeydown={e=>{if(e.key==='ArrowRight'||e.key==='ArrowDown'){e.preventDefault();e.stopPropagation();editSelection([{type:'transform',ids:selectedIds,width:selectionBounds.width+1,height:selectionBounds.height+1}]);}}} />
              <circle role="button" tabindex="0" aria-label="Rotate selection" cx={selectionBounds.x+selectionBounds.width/2} cy={selectionBounds.y-24/viewport.zoom} r={6/viewport.zoom} fill="var(--amber)" onpointerdown={e=>beginTransform(e,'rotate')} onkeydown={e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();e.stopPropagation();editSelection([{type:'transform',ids:selectedIds,rotation:(selectionRoots[0]?.rotation||0)+(e.key==='ArrowRight'?15:-15)}]);}}} />
            </g>
          {/if}
          {#if draftPoints.length > 1}<path data-ui="true" d={path(draftPoints)} fill="none" stroke={drawingColor} stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />{/if}
          {#if draftShape}{#if draftShape.kind === 'rectangle'}<rect data-ui="true" x={Math.min(draftShape.from.x, draftShape.to.x)} y={Math.min(draftShape.from.y, draftShape.to.y)} width={Math.abs(draftShape.to.x - draftShape.from.x)} height={Math.abs(draftShape.to.y - draftShape.from.y)} fill="transparent" stroke={draftShape.color} />{:else if draftShape.kind === 'ellipse'}<ellipse data-ui="true" cx={(draftShape.from.x + draftShape.to.x) / 2} cy={(draftShape.from.y + draftShape.to.y) / 2} rx={Math.abs(draftShape.to.x - draftShape.from.x) / 2} ry={Math.abs(draftShape.to.y - draftShape.from.y) / 2} fill="transparent" stroke={draftShape.color} />{:else}<line data-ui="true" x1={draftShape.from.x} y1={draftShape.from.y} x2={draftShape.to.x} y2={draftShape.to.y} stroke={draftShape.color} marker-end="url(#arrowhead)" />{/if}{/if}
          {#if lasso}<rect data-ui="true" x={Math.min(lasso.from.x, lasso.to.x)} y={Math.min(lasso.from.y, lasso.to.y)} width={Math.abs(lasso.to.x - lasso.from.x)} height={Math.abs(lasso.to.y - lasso.from.y)} fill="rgba(252,170,45,.08)" stroke="#fcaa2d" stroke-dasharray="5 5" />{/if}
        </g>
      </svg>
      <div class="history" role="group" aria-label="Canvas navigation">
        <button class="history-icon" aria-label="Undo" title="Undo (⌘/Ctrl Z)" onclick={() => void doUndo()} disabled={nativeRole === 'host' ? !nativeSession.history?.canUndo || replacingDocument : !history.past.length}>↶</button>
        <button class="history-icon" aria-label="Redo" title="Redo (⌘/Ctrl Shift Z)" onclick={() => void doRedo()} disabled={nativeRole === 'host' ? !nativeSession.history?.canRedo || replacingDocument : !history.future.length}>↷</button>
        {#if nativeRole === 'host'}<button onclick={resetCanvas}>Reset</button>{/if}
        <button class="history-icon" aria-label="Zoom out" title="Zoom out (−)" aria-keyshortcuts="-" onclick={() => zoomCanvas(1 / 1.25)} disabled={viewport.zoom <= .25}>−</button>
        <button class="zoom-level" aria-label="Reset view" title="Reset view to 100% (0)" aria-keyshortcuts="0" onclick={resetView}>{Math.round(viewport.zoom * 100)}%</button>
        <button class="history-icon" aria-label="Zoom in" title="Zoom in (+)" aria-keyshortcuts="Plus =" onclick={() => zoomCanvas(1.25)} disabled={viewport.zoom >= 3}>+</button>
        <button onclick={fitDrawing} disabled={!visibleLayers.length} title="Fit drawing (F)" aria-keyshortcuts="F">Fit drawing</button>
        {#if nativeRole === 'companion'}<button class:reset-confirm={companionResetArmed} aria-label={companionResetArmed ? 'Confirm reset' : 'Reset'} onclick={resetCanvas}>{companionResetArmed ? 'Confirm' : 'Reset'}</button>{/if}
      </div>
      <div class="mark-controls">
      {#if selectedIds.length}<div class="selection" data-ui="true"><span>{selectedIds.length} selected</span>{#if selectedObjects.length === 1 && selectedObjects[0].kind === 'note'}<div class="note-format" role="toolbar" aria-label="Note formatting"><button onclick={() => formatSelectedNote('heading1')}>H1</button><button onclick={() => formatSelectedNote(undefined,'bold')}>Bold</button><button onclick={() => formatSelectedNote(undefined,'italic')}>Italic</button><button onclick={() => formatSelectedNote('bullet')}>Bullet</button><button onclick={() => formatSelectedNote('quote')}>Quote</button><button onclick={() => formatSelectedNote(undefined,'code')}>Code</button><button onclick={() => formatSelectedNote(undefined,'link')}>Link</button><button onclick={clearSelectedNoteFormatting}>Plain</button></div>{/if}<button class="convert" data-testid="convert-menu" onclick={() => conversionOpen = !conversionOpen}>Convert to…</button>{#if selectedObjects.length === 1 && selectedObjects[0].sourceSnapshot}<button data-testid="restore-source" onclick={restoreSelected}>Restore source</button>{/if}{#if conversionOpen}<div class="conversion-menu"><button data-testid="convert-note" onclick={() => runConversion('note')}>Note<small>Retain as editable text</small></button><button data-testid="convert-connector" onclick={() => runConversion('connector')} disabled={selectedIds.length < 2}>Connector<small>Relate two selected objects</small></button><button data-testid="convert-group" onclick={() => runConversion('group')}>Group<small>Name a working boundary</small></button></div>{/if}</div>{/if}
      {#if paletteVisible}<div class="palette" role="group" aria-label="Mark color" data-ui="true"><span>Mark color</span><div>{#each DRAWING_PALETTE as color}<button class:active={drawingColor === color.value} aria-pressed={drawingColor === color.value} aria-label={`${color.label} color`} data-testid={`color-${color.id}`} style={`--swatch:${color.value}`} onclick={() => chooseColor(color.value, color.label)}><i aria-hidden="true"></i><small>{color.label}</small></button>{/each}</div></div>{/if}
      </div>
      {#if currentActivity}<AgentActivityPanel activity={currentActivity} now={activityNow} bind:follow={followAgent} bind:reduced={reduceAgentMotion} stop={stopAgentCamera} />{/if}
      {#if pairingOpen}<section class="pairing-panel" data-ui="true" aria-label="Device pairing"><header><strong>{nativeRole === 'host' ? 'Pair iPhone' : 'Connect to Mac'}</strong><button aria-label="Close pairing" onclick={() => pairingOpen = false}>×</button></header>{#if pairingBusy}<p>Looking for the secure session…</p>{:else if nativeRole === 'host'}<p>Enter this one-time code on the iPhone. Both devices must be on the same local network.</p><output class="pairing-code">{pairingOffer?.code || '—'}</output><small>Mac fingerprint {nativeSession.transport?.certificateFingerprint?.slice(0, 16) || 'unavailable'} · expires {pairingOffer ? new Date(pairingOffer.expiresAt).toLocaleTimeString() : 'soon'}</small>{#if nativeSession.pairedClients?.length}<div class="paired-list">{#each nativeSession.pairedClients as client}<span>{client.clientId}<button disabled={Boolean(client.revokedAt)} onclick={async () => { await revokeCompanion(client.clientId); nativeSession = await hostStatus(); }}>Revoke</button></span>{/each}</div>{/if}{:else if nativeSession.sessionId}<p>{nativeSession.requiresRepair ? 'This Mac rejected the pairing credentials. Export if needed, then forget and re-pair.' : 'Securely linked to the Mac session.'}</p><small>{nativeSession.certificateFingerprint?.slice(0, 16)} · revision {nativeSession.revision} · {nativeSession.queueDepth || 0} queued</small><button disabled={nativeSession.requiresRepair} onclick={async () => { const result = await setCompanionOnline(nativeSession.online === false); nativeSession = { ...nativeSession, ...result }; if (result.document) history = { past: [], present: result.document, future: [] }; }}> {nativeSession.online === false ? 'Reconnect' : 'Test offline'} </button><button onclick={async () => { nativeSession = await forgetCompanion(); discoveredHosts = []; selectedHost = null; pairingCode = ''; status = 'Pairing removed · choose Link to pair again'; pairingOpen = false; }}>Forget and re-pair</button>{:else}<p>{discoveredHosts.length ? 'Confirm the Mac fingerprint, then enter its six-digit code.' : 'No Mac session found. Open Draw on Mac and choose Pair.'}</p>{#if selectedHost}<label>Mac session<select bind:value={selectedHost}>{#each discoveredHosts as host}<option value={host}>{host.endpoint}</option>{/each}</select></label><small>Fingerprint {selectedHost.certificateFingerprint.slice(0, 16)}</small><label>Pairing code<input inputmode="numeric" maxlength="6" bind:value={pairingCode} placeholder="000000" /></label><button class="convert" disabled={!/^\d{6}$/.test(pairingCode)} onclick={confirmCompanionPairing}>Pair securely</button>{/if}{/if}</section>{/if}
    </div>
    {#if inspectorOpen}<WorkbenchPanel {document} {selectedIds} select={(ids)=>{if(!drawing && !agentMutationActive){selectedIds=ids;tool='select';}}} edit={editSelection} disabled={drawing || agentMutationActive || replacingDocument || sharing} />{/if}
    {#if bundlePanelOpen}<OperatingBundlePanel {bundleJson} result={operatingBundleResult} error={bundleError} disabled={drawing || agentMutationActive || replacingDocument || sharing} onChangeJson={(text) => { bundleJson = text; }} onLoadExample={() => void loadOperatingBundleText(JSON.stringify(RELEASE_PROMOTION_EXAMPLE_BUNDLE, null, 2), { apply: false, setBaseline: true, zoomPath: [] })} onUploadFile={(file) => void file.text().then((text) => loadOperatingBundleText(text, { apply: false, setBaseline: !operatingBundleBaseline, zoomPath: [] }))} onEvaluate={() => void loadOperatingBundleText(bundleJson, { apply: false })} onApply={() => void loadOperatingBundleText(bundleJson, { apply: true })} onResetBaseline={() => { if (activeOperatingBundle) { operatingBundleBaseline = activeOperatingBundle; operatingBundleResult = evaluateDrawOperatingBundle(activeOperatingBundle, { baseline: activeOperatingBundle, zoomPath: operatingBundleZoomPath }); status = 'Baseline reset to current bundle'; } }} onZoom={(path) => void zoomOperatingBundle(path)} onSelectNode={selectOperatingBundleNode} onClose={() => { bundlePanelOpen = false; }} />{/if}
  </section>
  <footer class="statusbar"><span role="status" aria-live="polite">{status}</span><span class="object-count">{document.objects.length} {document.objects.length === 1 ? 'object' : 'objects'}</span><button class="shortcuts-trigger" aria-haspopup="dialog" title="Keyboard shortcuts (?)" onclick={() => shortcutsDialog.showModal()}>Shortcuts <b aria-hidden="true">?</b></button><span>{nativeRole === 'host' ? 'MAC AUTHORITY' : nativeRole === 'companion' ? 'IPHONE COMPANION' : 'LOCAL CANVAS'}</span></footer>
  <dialog bind:this={importErrorDialog} class="shortcuts-dialog import-error-dialog" aria-labelledby="import-error-title" aria-describedby="import-error-description">
    <header><h2 id="import-error-title">Could not open this file</h2><button aria-label="Close import error" onclick={() => importErrorDialog.close()}>×</button></header>
    <p id="import-error-description">Choose a JSON file exported by Draw. Your current canvas is still here.</p>
    <div class="import-recovery-actions"><button class="import-retry" onclick={() => { importErrorDialog.close(); fileInput?.click(); }}>Choose Draw JSON</button><button onclick={() => importErrorDialog.close()}>Keep current canvas</button></div>
  </dialog>
  <dialog bind:this={shortcutsDialog} class="shortcuts-dialog" aria-labelledby="shortcuts-title" aria-describedby="shortcuts-description">
    <header><h2 id="shortcuts-title">Keyboard shortcuts</h2><button aria-label="Close keyboard shortcuts" onclick={() => shortcutsDialog.close()}>×</button></header>
    <p id="shortcuts-description">Use these when you’re not typing in a title, note, or form.</p>
    <h3>Drawing tools</h3>
    <dl class="shortcut-tools">{#each tools as entry}<div><dt>{entry.label}</dt><dd><kbd>{entry.key}</kbd></dd></div>{/each}</dl>
    <h3>Editing and navigation</h3>
    <dl class="shortcut-commands">
      <div><dt>Undo</dt><dd><kbd>⌘/Ctrl + Z</kbd></dd></div>
      <div><dt>Redo</dt><dd><kbd>⌘/Ctrl + Shift + Z</kbd></dd></div>
      <div><dt>Copy / paste artwork</dt><dd><kbd>⌘/Ctrl + C / V</kbd></dd></div>
      <div><dt>Duplicate selection</dt><dd><kbd>⌘/Ctrl + D</kbd></dd></div>
      <div><dt>Select all</dt><dd><kbd>⌘/Ctrl + A</kbd></dd></div>
      <div><dt>Nudge selection</dt><dd><kbd>Arrows</kbd> <span>Shift for 10px</span></dd></div>
      <div><dt>Temporary pan</dt><dd><kbd>Hold Space</kbd></dd></div>
      <div><dt>Delete selection</dt><dd><kbd>Delete</kbd> <span>or</span> <kbd>Backspace</kbd></dd></div>
      <div><dt>Zoom in</dt><dd><kbd>+</kbd> <span>or</span> <kbd>=</kbd></dd></div>
      <div><dt>Zoom out</dt><dd><kbd>−</kbd></dd></div>
      <div><dt>Reset view</dt><dd><kbd>0</kbd></dd></div>
      <div><dt>Fit drawing</dt><dd><kbd>F</kbd></dd></div>
      <div><dt>Show shortcuts</dt><dd><kbd>?</kbd></dd></div>
      <div><dt>Close this guide</dt><dd><kbd>Esc</kbd></dd></div>
    </dl>
    <p class="shortcuts-platform">Use ⌘ on Mac or Ctrl on Windows and Linux.</p>
  </dialog>
</main>
