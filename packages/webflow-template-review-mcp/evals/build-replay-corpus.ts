// Builds the data of the Template replay eval (evals/registry/evals/replay.yaml). Read only: it changes
// nothing in the review base.
//
// For each decided version that has Agent Review Feedback and text of the reviewer, it writes
//   set/<id>/input.json                    the submission, with no review field
//   key/<id>.json                          the decision and the text of the reviewer
//   runs/agent-feedback/<id>/draft.json    { decision: null, text: <the Agent Review Feedback field> }
//   runs/agent-feedback/<id>/run.json      where the draft came from
//   ids.txt                                the versions of the eval
// under <REVIEW_EVALS_HOME>/data/template/replay. This is data of real reviews: it stays out of the
// repository, and this script prints counts only.
//
//   pnpm evals:replay-corpus -- [--limit 40] [--scan 300] [--statuses "Changes Requested,Rejected"]
//
// A version that is in the set is not read again. Its judgment (runs/<arm>/<id>/judgment.json), the list of
// reviewer issues (labels/<id>.json) and the labels of a person belong to the text that was read the first
// time, so new text under old judgments gives wrong numbers. `--limit` is the size of the set: a second
// run with the same limit adds nothing. For new text of the same versions, start from an empty data
// folder (move the old one away) and give the eval a new version.
//
// Limits of the data. The record holds the last text of the reviewer, and the notes of the agent are from
// the first review, so a version with more than one round compares two different rounds. The record does
// not say when the notes were written: notes that an agent saved after the decision are not blind.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import { AirtableClient } from '../src/airtable.js';
import { DEFAULT_AIRTABLE_BASE_ID, REVIEW_STATUS_OPTIONS } from '../src/schema.js';

const DECISION_CLASS: Array<[RegExp, string]> = [
  [/Approved/, 'approved'],
  [/Changes Requested/, 'changes_requested'],
  [/Rejected/, 'rejected'],
];

function flag(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 && process.argv[at + 1] ? process.argv[at + 1]! : fallback;
}

async function main() {
  const apiKey = process.env.AIRTABLE_API_KEY?.trim() || process.env.AIRTABLE_PAT?.trim();
  if (!apiKey) throw new Error('Set AIRTABLE_API_KEY or AIRTABLE_PAT (read access to the review base).');
  const limit = Number(flag('limit', '40'));
  const wanted = flag('statuses', 'Changes Requested,Rejected').split(',').map((s) => s.trim()).filter(Boolean);
  const statuses = REVIEW_STATUS_OPTIONS.filter((status) => wanted.some((name) => status.includes(name)));
  if (!statuses.length) throw new Error(`No review status matches "${wanted.join(', ')}".`);
  // The same default as packages/review-evals/lib/registry.mjs.
  const home = resolve(process.env.REVIEW_EVALS_HOME ?? join(homedir(), '.config', 'webflow-automation', 'review-evals'));
  const root = join(home, 'data', 'template', 'replay');
  const armDir = join(root, 'runs', 'agent-feedback');
  const inSet = () =>
    existsSync(armDir) ? readdirSync(armDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort() : [];
  const kept = new Set(inSet());
  if (kept.size >= limit) {
    console.log(`the eval has ${kept.size} versions and the limit is ${limit}: nothing read, nothing written (${root})`);
    return;
  }

  const client = new AirtableClient({ apiKey, baseId: process.env.AIRTABLE_BASE_ID?.trim() || DEFAULT_AIRTABLE_BASE_ID });
  const versions = await client.listVersionsForAgentFeedback({
    limit: Number(flag('scan', '300')),
    includeStatuses: [...statuses],
    includeExistingFeedback: true,
    sortDirection: 'desc',
  });

  const count = { scanned: versions.length, kept: kept.size, noNotes: 0, noReviewerText: 0, notTemplate: 0, written: 0 };
  for (const version of versions) {
    if (kept.size + count.written >= limit) break;
    if (kept.has(version.versionId)) continue;
    const notes = version.agentReviewFeedback?.trim();
    if (!notes) { count.noNotes++; continue; }
    const reviewerText = [version.reviewFeedback, version.rejectionFeedback, version.rejectReason].some((text) => text?.trim());
    if (!reviewerText) { count.noReviewerText++; continue; }
    // The table also holds app versions. An asset outside the template scope comes back as null.
    const asset = version.assetId ? await client.getAssetById(version.assetId) : null;
    if (!asset) { count.notTemplate++; continue; }

    const id = version.versionId;
    const write = (path: string, value: unknown) => {
      mkdirSync(resolve(path, '..'), { recursive: true });
      writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
    };
    write(join(root, 'set', id, 'input.json'), {
      versionId: id,
      versionNumber: version.versionNumber ?? null,
      submittedAt: version.createdAt ?? null,
      templateName: asset.templateName ?? null,
      descriptionShort: asset.descriptionShort ?? null,
      websiteUrl: asset.websiteUrl ?? null,
      previewSiteUrl: asset.previewSiteUrl ?? null,
      priceString: asset.priceString ?? null,
    });
    write(join(root, 'key', `${id}.json`), {
      decision_class: DECISION_CLASS.find(([pattern]) => pattern.test(version.reviewStatus ?? ''))?.[1] ?? 'other',
      reviewStatus: version.reviewStatus ?? null,
      qualityRating: version.qualityRating ?? null,
      reviewFeedback: version.reviewFeedback ?? null,
      rejectionFeedback: version.rejectionFeedback ?? null,
      rejectReason: version.rejectReason ?? null,
    });
    write(join(armDir, id, 'draft.json'), { decision: null, text: notes });
    write(join(armDir, id, 'run.json'), { source: 'the Agent Review Feedback field of the version record', read_at: new Date().toISOString() });
    count.written++;
  }

  const ids = inSet();
  writeFileSync(join(root, 'ids.txt'), `${ids.join('\n')}\n`);
  console.log(`statuses: ${wanted.join(', ')}`);
  console.log(`scanned ${count.scanned} versions (newest first): ${count.written} written, ${count.kept} kept from an earlier run, ${count.noNotes} with no agent notes, ${count.noReviewerText} with no reviewer text, ${count.notTemplate} not a template`);
  console.log(`the eval has ${ids.length} versions: ${root}`);
  console.log('next: pnpm evals judge agent-feedback, then pnpm evals run arm:agent-feedback replay');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
