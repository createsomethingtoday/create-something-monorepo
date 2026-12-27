<script lang="ts">
  import type {
    OperatingBundlePort,
    OperatingBundleZoomNode
  } from '@create-something/database-layer/operating-bundle';
  import type {
    DrawOperatingBundleEvaluation
  } from './operating-bundle';

  let {
    bundleJson,
    result,
    error = null,
    disabled = false,
    onChangeJson,
    onLoadExample,
    onUploadFile,
    onEvaluate,
    onApply,
    onResetBaseline,
    onZoom,
    onSelectNode,
    onClose
  } = $props<{
    bundleJson: string;
    result: DrawOperatingBundleEvaluation | null;
    error?: string | null;
    disabled?: boolean;
    onChangeJson: (text: string) => void;
    onLoadExample: () => void;
    onUploadFile: (file: File) => void;
    onEvaluate: () => void;
    onApply: () => void;
    onResetBaseline: () => void;
    onZoom: (path: string[]) => void;
    onSelectNode: (nodeId: string) => void;
    onClose: () => void;
  }>();

  let fileEl = $state<HTMLInputElement | null>(null);
  let dragOver = $state(false);
</script>

<aside
  id="draw-bundle-panel"
  class="bundle-panel"
  class:drag-over={dragOver}
  aria-label="Operating bundle live validator"
  ondragover={(event) => {
    if (disabled) return;
    event.preventDefault();
    dragOver = true;
  }}
  ondragleave={() => {
    dragOver = false;
  }}
  ondrop={(event) => {
    event.preventDefault();
    dragOver = false;
    if (disabled) return;
    const file = event.dataTransfer?.files?.[0];
    if (file && (file.type === 'application/json' || file.name.toLowerCase().endsWith('.json'))) {
      onUploadFile(file);
    }
  }}
>
  <header class="bundle-header">
    <div>
      <h2>Operating Bundle</h2>
      <p class="bundle-meta">
        declared · {result?.evaluation.verification ?? 'unverified'} · review_only · {result?.evaluation.simulation.engine === 'blood_wasm' ? 'blood_wasm' : 'browser_preview'}
      </p>
    </div>
    <button aria-label="Close operating bundle panel" onclick={onClose}>×</button>
  </header>

  <div class="bundle-actions">
    <button onclick={onLoadExample} {disabled}>Load example</button>
    <button onclick={() => fileEl?.click()} {disabled}>Upload</button>
    <button onclick={onEvaluate} disabled={disabled || !bundleJson.trim()}>Evaluate</button>
    <button class="primary" onclick={onApply} disabled={disabled || !bundleJson.trim()}>
      Apply to canvas
    </button>
    <button onclick={onResetBaseline} disabled={disabled || !result}>Reset baseline</button>
    <input
      bind:this={fileEl}
      class="visually-hidden"
      type="file"
      accept="application/json,.json"
      onchange={(event) => {
        const file = event.currentTarget.files?.[0];
        if (file) onUploadFile(file);
        if (fileEl) fileEl.value = '';
      }}
    />
  </div>

  {#if error}
    <p class="bundle-error" role="alert">{error}</p>
  {/if}

  <label class="bundle-editor">
    <span>Bundle JSON</span>
    <textarea
      aria-label="Operating bundle JSON"
      spellcheck="false"
      value={bundleJson}
      oninput={(event) => onChangeJson(event.currentTarget.value)}
      placeholder="Paste create-something/operating-bundle.v1 JSON"
    ></textarea>
  </label>

  {#if result}
    <section class="bundle-section" aria-label="Recursive zoom">
      <div class="bundle-breadcrumbs">
        {#if result.zoom.path.length > 0}
          <button onclick={() => onZoom(result.zoom.path.slice(0, -1))} {disabled}>Parent</button>
        {/if}
        {#each result.zoom.breadcrumbs as crumb, index}
          <button
            class:active={index === result.zoom.breadcrumbs.length - 1}
            onclick={() => onZoom(crumb.path)}
            {disabled}
          >
            {crumb.label}
          </button>
        {/each}
      </div>
      {#if result.zoom.nodes.some((n: OperatingBundleZoomNode) => n.zoomTarget)}
        <div class="bundle-chips">
          {#each result.zoom.nodes.filter((n: OperatingBundleZoomNode) => n.zoomTarget) as node}
            <button
              onclick={() => onZoom([...result.zoom.path, node.zoomTarget!.token])}
              {disabled}
            >
              Zoom → {node.zoomTarget!.label}
            </button>
          {/each}
        </div>
      {/if}
      {#if result.zoom.boundary.inputs.length || result.zoom.boundary.outputs.length}
        <p class="bundle-ports">
          IN: {result.zoom.boundary.inputs.map((p: OperatingBundlePort) => p.id).join(', ') || 'none'} ·
          OUT: {result.zoom.boundary.outputs.map((p: OperatingBundlePort) => p.id).join(', ') || 'none'}
        </p>
      {/if}
    </section>

    {#if result.plan}
      <section class="bundle-section" aria-label="Ontology impact">
        <h3>Ontology impact</h3>
        <p class="bundle-meta">
          {result.plan.changedNodeIds.length} changed · {result.plan.affectedNodeIds.length} affected ·
          <span class:violation={!result.plan.protectedContractsSatisfied}>
            {result.plan.protectedViolations.length} protected violations
          </span>
        </p>
        {#if result.plan.protectedViolations.length}
          <ul class="bundle-list violations">
            {#each result.plan.protectedViolations as violation}
              <li>
                <button onclick={() => onSelectNode(violation.id)}>
                  {violation.id}: {violation.reason}
                </button>
              </li>
            {/each}
          </ul>
        {/if}
        {#if result.plan.affectedNodeIds.length}
          <div class="bundle-chips">
            {#each result.plan.affectedNodeIds as nodeId}
              <button onclick={() => onSelectNode(nodeId)}>{nodeId}</button>
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    <section class="bundle-section" aria-label="Workflow simulation">
      <h3>Workflow simulation</h3>
      {#each result.simulation.workflows as wf}
        <div class="bundle-workflow">
          <strong>{wf.workflowId}</strong>
          <span>{wf.passedCount} pass / {wf.failedCount} fail</span>
          <div class="bundle-chips">
            {#each wf.actionGates as gate}
              <span class="bundle-gate gate-{gate.gate}">{gate.actionId}: {gate.gate}</span>
            {/each}
          </div>
          <ul class="bundle-list">
            {#each wf.cases as entry}
              <li class:violation={!entry.expectationMatched}>
                {entry.caseId}: {entry.observedOutcome}
                {#if !entry.expectationMatched}(expected {entry.expectedOutcome}){/if}
              </li>
            {/each}
          </ul>
        </div>
      {:else}
        <p class="bundle-meta">No embedded workflows.</p>
      {/each}
    </section>

    {#if result.evaluation.unresolved.length || result.zoom.unresolved.length}
      <section class="bundle-section" aria-label="Unresolved boundaries">
        <h3>Unresolved</h3>
        <ul class="bundle-list">
          {#each [...new Set([...result.evaluation.unresolved, ...result.zoom.unresolved])] as item}
            <li>{item}</li>
          {/each}
        </ul>
      </section>
    {/if}
  {/if}
</aside>

<style>
  .bundle-panel {
    width: 320px;
    max-width: 92vw;
    background: #0d0d0d;
    border-left: 1px solid rgba(255, 255, 255, 0.14);
    color: #f5f5f5;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    overflow: auto;
    font-size: 12px;
  }
  .bundle-panel.drag-over {
    outline: 2px dashed #fcaa2d;
    outline-offset: -4px;
  }
  .bundle-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 8px;
  }
  .bundle-header h2,
  .bundle-section h3 {
    margin: 0;
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .bundle-meta,
  .bundle-ports {
    margin: 2px 0 0;
    color: rgba(255, 255, 255, 0.62);
    font-family: monospace;
    font-size: 11px;
  }
  .bundle-actions,
  .bundle-breadcrumbs,
  .bundle-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .bundle-panel button {
    background: #171717;
    color: #f5f5f5;
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 3px;
    padding: 4px 7px;
    font-size: 11px;
    cursor: pointer;
  }
  .bundle-panel button.primary {
    border-color: #fcaa2d;
    color: #fcaa2d;
  }
  .bundle-panel button.active {
    border-color: rgba(255, 255, 255, 0.55);
  }
  .bundle-panel button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .bundle-editor {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .bundle-editor textarea {
    width: 100%;
    height: 150px;
    background: #080808;
    color: #e8e8e8;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 3px;
    padding: 6px;
    font-family: monospace;
    font-size: 11px;
    resize: vertical;
  }
  .bundle-section {
    border-top: 1px solid rgba(255, 255, 255, 0.12);
    padding-top: 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .bundle-workflow {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .bundle-list {
    margin: 0;
    padding-left: 16px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-family: monospace;
    font-size: 11px;
  }
  .bundle-list.violations {
    padding-left: 0;
    list-style: none;
  }
  .bundle-error,
  .violation {
    color: #ff6b6b;
  }
  .bundle-gate {
    border: 1px solid rgba(255, 255, 255, 0.2);
    border-radius: 3px;
    padding: 2px 5px;
    font-family: monospace;
    font-size: 10px;
  }
  .gate-wait {
    border-color: #fcaa2d;
    color: #fcaa2d;
  }
  .gate-stop {
    border-color: #ff6b6b;
    color: #ff6b6b;
  }
  .gate-run {
    border-color: #5eead4;
    color: #5eead4;
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
</style>
