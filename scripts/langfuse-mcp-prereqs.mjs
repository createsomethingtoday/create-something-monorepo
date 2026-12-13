import { writeFileSync } from 'node:fs';
export function livePrerequisites(env, requested) {
  if (!requested) return { status: 'live_disabled', reason: 'Live execution was not requested', enabled: false };
  const missing = ['LANGFUSE_PUBLIC_KEY', 'LANGFUSE_SECRET_KEY', 'LANGFUSE_BASE_URL', 'LANGFUSE_PROJECT_ID', 'LANGFUSE_PROJECT_NAME'].filter((name) => !env[name]?.trim());
  if (missing.length) return { status: 'prerequisite_unavailable', reason: `Missing ${missing.join(', ')}`, enabled: false };
  if (env.LANGFUSE_DELIVERY_MODE !== 'verified') return { status: 'live_disabled', reason: 'Verified cutover is not enabled', enabled: false };
  return { status: 'prerequisites_present', reason: 'Langfuse keys present; provider behavior not verified', enabled: true };
}
if (process.argv[1]?.endsWith('/langfuse-mcp-prereqs.mjs')) {
  const result = livePrerequisites(process.env, process.env.RUN_LIVE === 'true');
  writeFileSync(process.argv[2], JSON.stringify(result) + '\n');
  console.log(JSON.stringify(result));
  if (process.env.GITHUB_OUTPUT) {
    const { appendFileSync } = await import('node:fs');
    appendFileSync(process.env.GITHUB_OUTPUT, `enabled=${result.enabled}\n`);
  }
}
