import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  compileWorkflowDefinition,
  replayWorkflow,
  createAcceptanceSummary
} from '@createsomething/workflow-compiler';
import {
  parseOperatingBundle,
  resolveOperatingBundleZoom,
  projectOperatingBundleToAtlasCanvas,
  projectOperatingBundleToDrawDocument
} from '../../dist/operating-bundle.js';
import {
  initOperatingBundleBloodWasmSync,
  isOperatingBundleBloodActive,
  bloodEvaluateOperatingBundle,
  bloodPlanOperatingBundleChange,
  bloodZoomOperatingBundle,
  bloodProjectAtlasCanvas,
  bloodProjectDrawDocument
} from '../../dist/operating-bundle-blood.js';

const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])])
        )
      : value;

export const evidenceDigest = (value) =>
  `sha256:${createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex')}`;

function ensureBloodWasmLoaded() {
  if (isOperatingBundleBloodActive()) return;
  const candidates = [
    new URL('../../dist/wasm/operating-bundle.wasm', import.meta.url),
    new URL('../../blood/wasm/operating-bundle.wasm', import.meta.url)
  ];
  for (const candidate of candidates) {
    const filePath = fileURLToPath(candidate);
    if (fs.existsSync(filePath)) {
      if (initOperatingBundleBloodWasmSync(fs.readFileSync(filePath))) return;
    }
  }
  throw new Error(
    'Operating Bundle Blood Wasm artifact missing. Run `pnpm --filter @create-something/database-layer operating-bundle:blood:build`.'
  );
}

/**
 * Node runtime evaluator powered by Blood Wasm (`operating-bundle.wasm`), with
 * additional `@createsomething/workflow-compiler` cross-check so full compiler
 * diagnostics are also enforced. Always returns `authority: 'read_only'`.
 */
export function evaluateOperatingBundle(input) {
  ensureBloodWasmLoaded();
  const bloodEval = bloodEvaluateOperatingBundle(input);
  const bundle = parseOperatingBundle(input);

  // Cross-check embedded workflows with @createsomething/workflow-compiler.
  const crossCheckErrors = [];
  for (const workflowRef of Object.keys(bundle.workflows ?? {}).sort()) {
    const entry = bundle.workflows[workflowRef];
    try {
      const compiled = compileWorkflowDefinition(entry.definition);
      if (entry.cases) {
        const replayed = replayWorkflow(compiled, entry.cases);
        const summary = createAcceptanceSummary(compiled, replayed.report);
        if (!summary.allExpectationsMatched) {
          crossCheckErrors.push(`workflow_compiler replay mismatch for "${workflowRef}".`);
        }
      }
    } catch (error) {
      crossCheckErrors.push(
        `workflow_compiler error for "${workflowRef}": ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  if (crossCheckErrors.length > 0) {
    return {
      bundle,
      evaluation: {
        ...bloodEval,
        verification: 'unverified',
        nodeVerification: Object.fromEntries(
          Object.keys(bloodEval.nodeVerification).map((id) => [id, 'unverified'])
        ),
        simulation: {
          ...bloodEval.simulation,
          allPassed: false
        },
        unresolved: [...new Set([...bloodEval.unresolved, ...crossCheckErrors])].sort()
      }
    };
  }

  return {
    bundle,
    evaluation: bloodEval
  };
}

export function planOperatingBundleChange(
  baselineInput,
  proposedInput,
  { protectedNodeIds = [], includeDeclaredProtected = true } = {}
) {
  ensureBloodWasmLoaded();
  return bloodPlanOperatingBundleChange(baselineInput, proposedInput, {
    protectedNodeIds,
    includeDeclaredProtected
  });
}

export {
  parseOperatingBundle,
  resolveOperatingBundleZoom,
  projectOperatingBundleToAtlasCanvas,
  projectOperatingBundleToDrawDocument,
  bloodZoomOperatingBundle,
  bloodProjectAtlasCanvas,
  bloodProjectDrawDocument
};
