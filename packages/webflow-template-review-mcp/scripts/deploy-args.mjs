/**
 * Version tag and message for the production deploy, so the deployment block in the health answer shows which
 * commit is running. Pure functions: the runner (worker/deploy.mjs) reads git and calls these.
 *
 * A deploy from a tree with uncommitted changes to tracked files is REFUSED, because the tag would name a commit
 * that does not match the code that is uploaded. Setting ALLOW_DIRTY_DEPLOY=1 overrides the refusal and
 * the tag then ends in `-dirty`, so it stays visible in health.
 */

/** Wrangler refuses nothing here, but keep tags short and plain. */
const SHORT_SHA = /^[0-9a-f]{7,40}$/;

/**
 * @param {{ sha: string, dirty: boolean, branch?: string | null, allowDirty?: boolean }} input
 * @returns {{ ok: true, tag: string, message: string } | { ok: false, error: string }}
 */
export function deployVersionArgs({ sha, dirty, branch = null, allowDirty = false }) {
  const commit = String(sha ?? '').trim().toLowerCase();
  if (!SHORT_SHA.test(commit)) {
    return { ok: false, error: 'Could not read the git commit for the deploy tag. Run the deploy from a git checkout.' };
  }
  if (dirty && !allowDirty) {
    return {
      ok: false,
      error:
        'The working tree has uncommitted changes to tracked files, so the deploy tag would not describe the uploaded code. Commit or stash them, or set ALLOW_DIRTY_DEPLOY=1 to deploy anyway with a tag that ends in -dirty.',
    };
  }
  const tag = dirty ? `${commit}-dirty` : commit;
  const where = branch && branch !== 'HEAD' ? ` from ${branch}` : '';
  return { ok: true, tag, message: `webflow-template-review-mcp ${tag}${where}` };
}
