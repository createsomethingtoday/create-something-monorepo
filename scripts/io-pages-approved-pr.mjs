#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
export function approvedPr(prs, sha, repository) {
  const matches = prs.filter(pr => pr.merged_at && pr.merge_commit_sha === sha && pr.base?.ref === 'main' && pr.base?.repo?.full_name === repository && (pr.labels || []).some(label => label.name === 'publish-approved'));
  if (matches.length !== 1 || !Number.isSafeInteger(matches[0].number) || matches[0].number <= 0 || !/^[a-f0-9]{40}$/.test(matches[0].base.sha || '')) throw new Error('IO requires exactly one publish-approved merged PR with exact merge SHA on main');
  return matches[0];
}
function main() {
  const { GITHUB_SHA: sha, GITHUB_REPOSITORY: repository, GITHUB_REF: ref, GITHUB_OUTPUT: output } = process.env;
  if (ref !== 'refs/heads/main' || !/^[a-f0-9]{40}$/.test(sha || '') || !/^[\w.-]+\/[\w.-]+$/.test(repository || '')) throw new Error('IO approval requires main and a valid source');
  const response = execFileSync('gh', ['api', '--paginate', '--slurp', `repos/${repository}/commits/${sha}/pulls?per_page=100`], { encoding: 'utf8' });
  const pr = approvedPr(JSON.parse(response).flat(), sha, repository);
  appendFileSync(output, `number=${pr.number}\nbase=${pr.base.sha}\npublish_approved=true\n`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
