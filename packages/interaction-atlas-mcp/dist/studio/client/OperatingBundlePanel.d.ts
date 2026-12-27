import React from 'react';
import type { OperatingBundleEvaluationSummary, OperatingBundlePlanResult, OperatingBundleZoomFrame } from '@create-something/database-layer/operating-bundle';
type OperatingBundlePanelProps = {
    bundleJson: string;
    busy: boolean;
    error: string | null;
    evaluation: OperatingBundleEvaluationSummary | null;
    onApplyToCanvas: () => void;
    onChangeBundleJson: (value: string) => void;
    onClose: () => void;
    onEvaluate: () => void;
    onExportDrawJson: () => void;
    onLoadExample: () => void;
    onSelectNode: (nodeId: string) => void;
    onSetBaseline: () => void;
    onUploadFile: (text: string) => void;
    onZoomTo: (path: string[]) => void;
    plan: OperatingBundlePlanResult | null;
    zoom: OperatingBundleZoomFrame | null;
};
export declare function OperatingBundlePanel({ bundleJson, busy, error, evaluation, onApplyToCanvas, onChangeBundleJson, onClose, onEvaluate, onExportDrawJson, onLoadExample, onSelectNode, onSetBaseline, onUploadFile, onZoomTo, plan, zoom }: OperatingBundlePanelProps): React.ReactElement;
export {};
//# sourceMappingURL=OperatingBundlePanel.d.ts.map