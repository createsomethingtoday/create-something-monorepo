/**
 * What the health answer says about the deployed build. The Cloudflare version metadata binding gives the
 * version id of the running deployment (the id that `wrangler deploy` prints) and the tag and message set at
 * deploy time. It needs no secret and no change to how the deploy command is run. `pnpm run deploy` passes the short commit as the tag
 * (worker/deploy.mjs); a deploy made another way leaves the tag empty and the answer says so.
 */
export interface VersionMetadataBinding {
  id?: string;
  tag?: string;
  timestamp?: string;
}

export interface DeploymentInfo {
  version_id: string | null;
  tag: string | null;
  deployed_at: string | null;
  note: string;
}

export function deploymentInfo(binding: VersionMetadataBinding | undefined | null): DeploymentInfo {
  if (!binding || typeof binding !== 'object') {
    return { version_id: null, tag: null, deployed_at: null, note: 'The version metadata binding is not available in this runtime (a local run or a deployment without the binding).' };
  }
  const tag = binding.tag?.trim() || null;
  return {
    version_id: binding.id?.trim() || null,
    tag,
    deployed_at: binding.timestamp?.trim() || null,
    note: tag
      ? 'version_id is the Cloudflare version id that the deploy printed. tag is the tag given at deploy time.'
      : 'version_id is the Cloudflare version id that the deploy printed. The build commit is not recorded: `pnpm run deploy` sets tag to the short commit (--tag), so an empty tag means the deploy was made another way.',
  };
}
