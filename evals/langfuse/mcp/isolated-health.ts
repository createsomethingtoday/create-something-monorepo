import { createTicketSyncWorker } from '../../../packages/halfdozen-blondish-sync-mcp/src/http.js';
import type { Env } from '../../../packages/halfdozen-blondish-sync-mcp/src/types.js';

type HealthWorker = ReturnType<typeof createTicketSyncWorker>;

// Exercise the real HTTP handler in process; no listener, tenant configuration,
// MCP execution, telemetry emission or provider request is needed for /health.
export async function checkIsolatedHealth(worker?: HealthWorker): Promise<Record<string, boolean>> {
  let externalCalls = 0;
  const deny = () => { externalCalls++; throw new Error('External IO forbidden in isolated health probe'); };
  const subject = worker ?? createTicketSyncWorker(async () => deny());
  const previousFetch = globalThis.fetch;
  const checks = { health_http_ok: true, langfuse_flags_correct: true, no_secret_values: true, no_external_io: true };
  const configurations = [
    { keys: {}, publicKey: false, secretKey: false, enabled: false },
    { keys: { LANGFUSE_PUBLIC_KEY: 'synthetic-public-marker' }, publicKey: true, secretKey: false, enabled: false },
    { keys: { LANGFUSE_SECRET_KEY: 'synthetic-secret-marker' }, publicKey: false, secretKey: true, enabled: false },
    { keys: { LANGFUSE_PUBLIC_KEY: 'synthetic-public-marker', LANGFUSE_SECRET_KEY: 'synthetic-secret-marker' }, publicKey: true, secretKey: true, enabled: true },
    { keys: { LANGFUSE_PUBLIC_KEY: 'synthetic-public-marker', LANGFUSE_SECRET_KEY: 'synthetic-secret-marker', LANGFUSE_ENABLED: 'false' }, publicKey: true, secretKey: true, enabled: false },
  ];
  try {
    globalThis.fetch = async () => deny();
    for (const configuration of configurations) {
      const secrets = {
        MCP_API_KEY: 'synthetic-mcp-marker', CLIENT_NOTION_API_KEY: 'synthetic-client-marker',
        HALFDOZEN_NOTION_API_KEY: 'synthetic-target-marker', ...configuration.keys,
      };
      const env = {
        MCP_OBJECT: {}, SYNC_CLIENT_SLUG: 'synthetic', SYNC_TENANT_SLUG: 'synthetic',
        SYNC_CLIENT_DISPLAY_NAME: 'Synthetic', LANGFUSE_BASE_URL: 'https://telemetry.invalid',
        LANGFUSE_PROJECT_NAME: 'Synthetic offline health', ...secrets,
      } as Env;
      const response = await subject.fetch(new Request('https://synthetic.invalid/health'), env, {
        waitUntil: deny, passThroughOnException: deny,
      } as unknown as ExecutionContext);
      const text = await response.text();
      const body = JSON.parse(text);
      checks.health_http_ok &&= response.status === 200 && body.ok === true
        && response.headers.get('content-type')?.includes('application/json') === true;
      checks.langfuse_flags_correct &&= body.config?.langfuse?.enabled === configuration.enabled
        && body.config?.langfuse?.public_key_configured === configuration.publicKey
        && body.config?.langfuse?.secret_key_configured === configuration.secretKey;
      checks.no_secret_values &&= Object.entries(secrets)
        .filter(([key]) => key !== 'LANGFUSE_ENABLED')
        .every(([, value]) => !text.includes(value));
    }
  } finally {
    globalThis.fetch = previousFetch;
  }
  checks.no_external_io = externalCalls === 0;
  return checks;
}
