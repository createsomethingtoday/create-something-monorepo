import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Download,
  FileJson,
  Play,
  ShieldAlert,
  Upload,
  X,
  ZoomIn
} from 'lucide-react';

import type {
  OperatingBundleEvaluationSummary,
  OperatingBundlePlanResult,
  OperatingBundleZoomFrame
} from '@create-something/database-layer/operating-bundle';

type BundlePanelView = 'impact' | 'simulate' | 'evidence';

type OperatingBundlePanelProps = {
  bundleJson: string;
  busy: boolean;
  error: string | null;
  evaluation: OperatingBundleEvaluationSummary | null;
  onApplyToCanvas: () => void;
  onChangeBundleJson: (value: string) => void;
  onClose: () => void;
  onEvaluate: () => void;
  onLoadExample: () => void;
  onSelectNode: (nodeId: string) => void;
  onSetBaseline: () => void;
  onUploadFile: (text: string) => void;
  onZoomTo: (path: string[]) => void;
  plan: OperatingBundlePlanResult | null;
  sessionId: string;
  zoom: OperatingBundleZoomFrame | null;
};

export function OperatingBundlePanel({
  bundleJson,
  busy,
  error,
  evaluation,
  onApplyToCanvas,
  onChangeBundleJson,
  onClose,
  onEvaluate,
  onLoadExample,
  onSelectNode,
  onSetBaseline,
  onUploadFile,
  onZoomTo,
  plan,
  sessionId,
  zoom
}: OperatingBundlePanelProps): React.ReactElement {
  const [view, setView] = useState<BundlePanelView>('impact');
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    onUploadFile(await file.text());
    if (fileRef.current) fileRef.current.value = '';
  };

  const drawExportHref = `/api/sessions/${encodeURIComponent(sessionId)}/operating-bundle/draw.json${
    zoom?.path.length ? `?path=${encodeURIComponent(zoom.path.join(','))}` : ''
  }`;

  return (
    <section
      aria-label="Operating bundle live validation and simulation"
      className={`database-panel operating-bundle-panel ${dragOver ? 'drag-over' : ''}`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        void handleFiles(event.dataTransfer.files);
      }}
    >
      <div className="database-panel-header operating-bundle-header">
        <div className="title-lockup">
          <span className="title-icon">
            <FileJson aria-hidden="true" />
          </span>
          <span>
            <strong>Operating Bundle</strong>
            <em>
              Provenance: declared · Verification: {evaluation?.verification ?? 'unverified'} ·
              Engine: {evaluation?.simulation.engine ?? 'blood_wasm'} · Authority: review_only
            </em>
          </span>
        </div>

        <div className="operating-bundle-actions">
          <button disabled={busy} onClick={onLoadExample} type="button">
            Load example
          </button>
          <button disabled={busy} onClick={() => fileRef.current?.click()} type="button">
            <Upload aria-hidden="true" />
            <span>Upload JSON</span>
          </button>
          <button disabled={busy || !bundleJson.trim()} onClick={onEvaluate} type="button">
            <Play aria-hidden="true" />
            <span>Evaluate &amp; Simulate</span>
          </button>
          <button
            className="primary"
            disabled={busy || !bundleJson.trim()}
            onClick={onApplyToCanvas}
            type="button"
          >
            <Check aria-hidden="true" />
            <span>Apply to canvas</span>
          </button>
          <button disabled={busy || !bundleJson.trim()} onClick={onSetBaseline} type="button">
            Set as baseline
          </button>
          <a className="toolbar-link" href={drawExportHref} target="_blank" rel="noreferrer">
            <Download aria-hidden="true" />
            <span>Export Draw JSON</span>
          </a>
          <button
            aria-label="Close operating bundle panel"
            className="icon-only"
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" />
          </button>
          <input
            ref={fileRef}
            className="operating-bundle-file-input"
            type="file"
            accept="application/json,.json"
            onChange={(event) => void handleFiles(event.currentTarget.files)}
          />
        </div>
      </div>

      {zoom ? (
        <div className="operating-bundle-zoom-strip">
          <div className="operating-bundle-breadcrumbs" aria-label="Zoom breadcrumbs">
            {zoom.path.length > 0 ? (
              <button
                onClick={() => onZoomTo(zoom.path.slice(0, -1))}
                title="Back to parent"
                type="button"
              >
                <ArrowLeft aria-hidden="true" />
                <span>Parent</span>
              </button>
            ) : null}
            {zoom.breadcrumbs.map((crumb, index) => (
              <button
                aria-current={index === zoom.breadcrumbs.length - 1 ? 'location' : undefined}
                className={index === zoom.breadcrumbs.length - 1 ? 'active' : ''}
                key={`${crumb.level}-${crumb.path.join('/')}`}
                onClick={() => onZoomTo(crumb.path)}
                type="button"
              >
                <span>{crumb.label}</span>
                <em>{crumb.level}</em>
              </button>
            ))}
          </div>
          <div className="operating-bundle-ports">
            <span>
              <strong>IN:</strong>{' '}
              {zoom.boundary.inputs.length
                ? zoom.boundary.inputs.map((p) => `${p.id} (${p.schema})`).join(', ')
                : 'none'}
            </span>
            <span>
              <strong>OUT:</strong>{' '}
              {zoom.boundary.outputs.length
                ? zoom.boundary.outputs.map((p) => `${p.id} (${p.schema})`).join(', ')
                : 'none'}
            </span>
            {zoom.boundary.policyGate ? (
              <span className={`status-chip ${zoom.boundary.policyGate.state}`}>
                Gate: {zoom.boundary.policyGate.state}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="operating-bundle-error" role="alert">
          <ShieldAlert aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {zoom?.boundary.alignmentIssues.length ? (
        <div className="operating-bundle-warning">
          <AlertTriangle aria-hidden="true" />
          <span>{zoom.boundary.alignmentIssues.join(' · ')}</span>
        </div>
      ) : null}

      <div className="operating-bundle-body">
        <div className="operating-bundle-editor">
          <label htmlFor="operating-bundle-json">Bundle JSON (drop a .json file here)</label>
          <textarea
            id="operating-bundle-json"
            aria-label="Operating bundle JSON"
            onChange={(event) => onChangeBundleJson(event.target.value)}
            placeholder='{"schemaVersion":"create-something/operating-bundle.v1", ...}'
            spellCheck={false}
            value={bundleJson}
          />
        </div>

        <div className="operating-bundle-results">
          <div className="database-tabs" role="tablist" aria-label="Operating bundle views">
            {(
              [
                { id: 'impact', label: 'Impact' },
                { id: 'simulate', label: 'Simulate' },
                { id: 'evidence', label: 'Evidence & Ports' }
              ] as const
            ).map((tab) => (
              <button
                aria-selected={view === tab.id}
                className={view === tab.id ? 'active' : ''}
                key={tab.id}
                onClick={() => setView(tab.id)}
                role="tab"
                type="button"
              >
                {tab.label}
              </button>
            ))}
          </div>

          {view === 'impact' ? (
            <div className="operating-bundle-pane">
              {plan ? (
                <>
                  <div className="operating-bundle-metrics">
                    <span>
                      <strong>{plan.changedNodeIds.length}</strong> changed
                    </span>
                    <span>
                      <strong>{plan.affectedNodeIds.length}</strong> affected
                    </span>
                    <span className={plan.protectedContractsSatisfied ? 'ok' : 'violation'}>
                      <strong>{plan.protectedViolations.length}</strong> protected violations
                    </span>
                    <span>
                      Review: <strong>{plan.requiresReview ? 'required' : 'none'}</strong>
                    </span>
                  </div>
                  <p className="operating-bundle-digest">
                    baseline {plan.baselineDigest.slice(0, 12)} → proposed{' '}
                    {plan.proposedDigest.slice(0, 12)}
                  </p>
                  {plan.protectedViolations.length ? (
                    <ul className="operating-bundle-list violations">
                      {plan.protectedViolations.map((violation) => (
                        <li key={violation.id}>
                          <button onClick={() => onSelectNode(violation.id)} type="button">
                            <ShieldAlert aria-hidden="true" />
                            <span>
                              {violation.id}: {violation.reason}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {plan.affectedNodeIds.length ? (
                    <div className="operating-bundle-chips">
                      {plan.affectedNodeIds.map((nodeId) => (
                        <button key={nodeId} onClick={() => onSelectNode(nodeId)} type="button">
                          {nodeId}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="empty">No ontology impact relative to the session baseline.</p>
                  )}
                </>
              ) : (
                <p className="empty">
                  Load or import a bundle to inspect ontology impact against the baseline.
                </p>
              )}

              {zoom?.nodes.some((n) => n.zoomTarget) ? (
                <div className="operating-bundle-zoomables">
                  <strong>Zoom targets in this view</strong>
                  <div className="operating-bundle-chips">
                    {zoom.nodes
                      .filter((n) => n.zoomTarget)
                      .map((n) => (
                        <button
                          key={n.id}
                          onClick={() => onZoomTo([...zoom.path, n.zoomTarget!.token])}
                          type="button"
                        >
                          <ZoomIn aria-hidden="true" />
                          <span>{n.zoomTarget!.label}</span>
                        </button>
                      ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {view === 'simulate' ? (
            <div className="operating-bundle-pane">
              {evaluation?.simulation.workflows.length ? (
                evaluation.simulation.workflows.map((wf) => (
                  <div className="operating-bundle-workflow" key={wf.workflowRef}>
                    <div className="operating-bundle-workflow-head">
                      <strong>{wf.workflowId}</strong>
                      <span>
                        {wf.compiled ? `${wf.passedCount} pass / ${wf.failedCount} fail` : 'compile error'}
                      </span>
                    </div>
                    {wf.error ? <p className="operating-bundle-error-text">{wf.error}</p> : null}
                    <div className="operating-bundle-chips">
                      {wf.actionGates.map((gate) => (
                        <span className={`status-chip ${gate.gate}`} key={gate.actionId}>
                          {gate.actionId}: {gate.gate} ({gate.autonomy})
                        </span>
                      ))}
                    </div>
                    {wf.cases.length ? (
                      <table className="database-table">
                        <thead>
                          <tr>
                            <th>Case</th>
                            <th>Expected</th>
                            <th>Observed</th>
                            <th>Result</th>
                          </tr>
                        </thead>
                        <tbody>
                          {wf.cases.map((entry) => (
                            <tr key={entry.caseId}>
                              <td>{entry.caseId}</td>
                              <td>{entry.expectedOutcome}</td>
                              <td>{entry.observedOutcome}</td>
                              <td className={entry.expectationMatched ? 'ok' : 'violation'}>
                                {entry.expectationMatched ? 'pass' : `fail (${entry.reasonCode})`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p className="empty">No replay cases attached to this workflow.</p>
                    )}
                  </div>
                ))
              ) : (
                <p className="empty">No workflows evaluated yet.</p>
              )}
            </div>
          ) : null}

          {view === 'evidence' ? (
            <div className="operating-bundle-pane">
              {evaluation?.evidence.length ? (
                <ul className="operating-bundle-list">
                  {evaluation.evidence.map((item) => (
                    <li key={item.evidenceGraphRef}>
                      <strong>{item.evidenceGraphRef}</strong> · {item.verification} ·{' '}
                      {item.attached ? (item.digestValid ? 'digest valid' : 'digest invalid') : 'not attached'}
                      {item.evidenceRef ? ` (${item.evidenceRef})` : ''}
                      {item.error ? ` — ${item.error}` : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty">No evidence graph references attached.</p>
              )}
              <strong>Unresolved boundaries</strong>
              {evaluation?.unresolved.length || zoom?.unresolved.length ? (
                <ul className="operating-bundle-list">
                  {[...new Set([...(evaluation?.unresolved ?? []), ...(zoom?.unresolved ?? [])])].map(
                    (entry) => (
                      <li key={entry}>{entry}</li>
                    )
                  )}
                </ul>
              ) : (
                <p className="empty">No unresolved items reported in this view.</p>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
