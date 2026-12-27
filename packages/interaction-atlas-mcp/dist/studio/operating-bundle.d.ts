import type { OperatingBundleEvaluationSummary, OperatingBundlePlanResult, OperatingBundleV1, OperatingBundleZoomFrame, ProjectedDrawDocument } from '@create-something/database-layer/operating-bundle';
import type { AtlasCanvasEdge, AtlasCanvasNode, AtlasSession } from './types.js';
export declare function loadExampleOperatingBundle(): Promise<OperatingBundleV1>;
export declare function evaluateOperatingBundleInput(input: unknown, options?: {
    baseline?: unknown;
    protectedNodeIds?: string[];
    zoomPath?: string[];
}): {
    bundle: OperatingBundleV1;
    evaluation: OperatingBundleEvaluationSummary;
    plan: OperatingBundlePlanResult | null;
    zoom: OperatingBundleZoomFrame;
    canvas: {
        nodes: AtlasCanvasNode[];
        edges: AtlasCanvasEdge[];
    };
};
export declare function getSessionOperatingBundle(sessionId: string, cwd?: string): Promise<{
    bundle: OperatingBundleV1 | null;
    baseline: OperatingBundleV1 | null;
    evaluation: OperatingBundleEvaluationSummary | null;
    plan: OperatingBundlePlanResult | null;
    zoom: OperatingBundleZoomFrame | null;
}>;
export declare function importSessionOperatingBundle(sessionId: string, input: unknown, options?: {
    cwd?: string;
    setBaseline?: boolean;
}): Promise<{
    session: AtlasSession;
    evaluation: OperatingBundleEvaluationSummary;
    plan: OperatingBundlePlanResult | null;
    zoom: OperatingBundleZoomFrame;
}>;
export declare function evaluateSessionOperatingBundle(sessionId: string, input: {
    bundle?: unknown;
    baseline?: unknown;
    protectedNodeIds?: string[];
    zoomPath?: string[];
    apply?: boolean;
    setBaseline?: boolean;
}, options?: {
    cwd?: string;
}): Promise<{
    session?: AtlasSession;
    bundle: OperatingBundleV1;
    evaluation: OperatingBundleEvaluationSummary;
    plan: OperatingBundlePlanResult | null;
    zoom: OperatingBundleZoomFrame;
    canvas: {
        nodes: AtlasCanvasNode[];
        edges: AtlasCanvasEdge[];
    };
}>;
export declare function zoomSessionOperatingBundle(sessionId: string, zoomPath: string[], options?: {
    cwd?: string;
}): Promise<{
    frame: OperatingBundleZoomFrame;
    canvas: {
        nodes: AtlasCanvasNode[];
        edges: AtlasCanvasEdge[];
    };
    evaluation: OperatingBundleEvaluationSummary;
    plan: OperatingBundlePlanResult | null;
}>;
export declare function exportSessionOperatingBundleDrawJson(sessionId: string, zoomPath: string[], options?: {
    cwd?: string;
    bundle?: unknown;
    baseline?: unknown;
}): Promise<ProjectedDrawDocument>;
//# sourceMappingURL=operating-bundle.d.ts.map