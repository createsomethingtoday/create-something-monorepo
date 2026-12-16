import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { capture } from './bounded-bytes.mjs';
import { digest } from './evaluate.mjs';
import { exact } from './journal-statement.mjs';
import { assessNpmArtifact, NPM_ARTIFACT_IMPLEMENTATION_DIGEST, NPM_ARTIFACT_PROFILE } from './npm-artifact.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const COMPILER_INVENTORY_IMPLEMENTATION_DIGEST = digest({
  artifact: NPM_ARTIFACT_IMPLEMENTATION_DIGEST, inventory: hash(readFileSync(new URL(import.meta.url)))
});
const reject = () => { throw TypeError('Invalid compiler inventory'); };

function parseInventory(bytes) {
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  const inventory = JSON.parse(text);
  // This flat contract has exactly three members and no nested objects. Count
  // separators outside JSON strings before trusting JSON.parse's last-key wins.
  const separators = text.replace(/"(?:[^"\\]|\\.)*"/g, '').match(/:/g);
  if (separators?.length !== 3 || !exact(inventory, ['schemaVersion', 'packageVersion', 'files']) ||
    inventory.schemaVersion !== 'workflow_compiler_package_inventory.v1' ||
    !Array.isArray(inventory.files) || inventory.files.length > NPM_ARTIFACT_PROFILE.entries ||
    !inventory.files.every(path => typeof path === 'string') ||
    new Set(inventory.files).size !== inventory.files.length) reject();
  return inventory;
}

/** Static byte and path agreement only. Neither input is authenticated. */
export function assessCompilerInventory(input, nowMs) {
  let stage = 'invalid_candidate_or_contract', artifact = null, inventorySha256 = null, fileCount = null;
  const issues = [];
  try {
    if (!exact(input, ['candidate', 'artifactBytes', 'inventoryBytes'])) reject();
    const candidate = structuredClone(input.candidate);
    artifact = assessNpmArtifact({ schemaVersion: 'assurance-npm-artifact.v1', candidate,
      artifactBytes: input.artifactBytes }, nowMs);
    if (!artifact.formatAndIdentityComplete) { stage = artifact.issues[0]; reject(); }
    stage = 'missing_invalid_or_oversized_inventory';
    const bytes = capture(input.inventoryBytes, NPM_ARTIFACT_PROFILE.manifestBytes);
    inventorySha256 = hash(bytes);
    stage = 'candidate_inventory_digest_mismatch';
    if (inventorySha256 !== candidate.inventorySha256) reject();
    stage = 'invalid_or_ambiguous_inventory';
    const inventory = parseInventory(bytes);
    stage = 'candidate_inventory_version_mismatch';
    if (inventory.packageVersion !== candidate.version) reject();
    stage = 'inventory_paths_mismatch';
    const files = new Set(artifact.entries.filter(entry => entry.type === 'file')
      .map(entry => entry.path.slice('package/'.length)));
    fileCount = files.size;
    if (inventory.files.length !== files.size || !inventory.files.every(path => files.has(path))) reject();
  } catch { issues.push(stage); }
  const observation = { implementationDigest: COMPILER_INVENTORY_IMPLEMENTATION_DIGEST,
    candidateId: artifact?.candidateId ?? null, artifactSha256: artifact?.artifactSha256 ?? null,
    artifactAssessmentId: artifact?.assessmentId ?? null, inventorySha256, fileCount,
    inventoryComplete: issues.length === 0, issues };
  return { schemaVersion: 'assurance-compiler-inventory-result.v1', mode: 'offline_static_inventory_only',
    ...observation, assessmentId: digest(observation), authentication: 'not_performed',
    sourceCommitMembership: 'not_verified', codeSafety: 'not_assessed', evaluationExecution: 'not_performed',
    readiness: 'hold', authorization: { releaseAllowed: false, status: 'existing_gates_retained' }, actions: [] };
}
