import { LINUX_STAGE_CODES } from './langfuse-linux-isolation.mjs';
import { readdirSync, lstatSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function checkSyntheticArtifacts(directory, { complete = false } = {}) {
  const root = resolve(directory); let files = 0; let bytes = 0;
  const fail = code => { throw new Error(code); };
  function visit(path) {
    for (const name of readdirSync(path)) {
      const item = join(path, name); const stat = lstatSync(item);
      if (stat.isSymbolicLink()) fail('artifact_symlink_denied');
      if (stat.isDirectory()) { visit(item); continue; }
      if (!stat.isFile() || !/\.(json|jsonl|log)$/.test(name) || stat.size > 2_000_000) fail('artifact_shape_denied');
      const text = readFileSync(item, 'utf8'); bytes += stat.size; files++;
      if (bytes > 16_000_000) fail('artifact_budget_exceeded');
      // These checks supplement the credential-free job and OS IO boundary.
      if (/(?:sk|pk)-lf-[A-Za-z0-9_-]+|Bearer\s+[A-Za-z0-9._-]{8,}|Authorization["']?\s*[:=]\s*["']?Basic\s+|SYNTHETIC_PRIVATE_|private-marker|private-fixture/i.test(text)) fail('artifact_sensitive_content_denied');
      if (name === 'isolation-status.json') {
        let row; try { row = JSON.parse(text); } catch { fail('isolation_status_schema'); }
        if (!Number.isSafeInteger(row.isolationAndControlsExit) || row.isolationAndControlsExit < 0 || row.isolationAndControlsExit > 255
          || Object.keys(row).some(key => !['isolationAndControlsExit', 'isolationStageCode'].includes(key))
          || (row.isolationStageCode !== undefined && row.isolationStageCode !== 0 && !Object.values(LINUX_STAGE_CODES).includes(row.isolationStageCode))
          || (row.isolationStageCode !== undefined && row.isolationStageCode !== 0 && row.isolationStageCode !== row.isolationAndControlsExit)) fail('isolation_status_schema');
      }
      if (/"emittedToLangfuse"\s*:\s*true/.test(text)) fail('artifact_live_emission_denied');
    }
  }
  visit(root);
  if (!files) fail('artifact_set_empty');
  if (complete) {
    const json = path => JSON.parse(readFileSync(join(root, path), 'utf8'));
    const same = (path, expected) => {
      const row = json(path);
      if (Object.entries(expected).some(([key, value]) => row[key] !== value)) fail('control_status_mismatch');
    };
    same('offline/status.json', { runnerExit: 0, teeExit: 0, validationExit: 0 });
    same('pass/status.json', { runnerExit: 0, teeExit: 0, validationExit: 0 });
    same('fail/status.json', { runnerExit: 1, teeExit: 0, validationExit: 1 });
    for (const mode of ['offline', 'pass', 'fail']) {
      const row = json(mode + '/evidence.json');
      if (row.mode !== 'offline' || !row.suites?.length || row.suites.some(suite => suite.emittedToLangfuse !== false)) fail('control_evidence_not_offline');
    }
  }
  return { status: 'sanitized_synthetic', files, bytes, complete };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(checkSyntheticArtifacts(process.argv[2], { complete: process.argv.includes('--complete') }))); }
  catch { console.error('Synthetic artifact safety check failed'); process.exitCode = 1; }
}
