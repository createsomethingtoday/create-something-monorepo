import type { Langfuse } from 'langfuse';
/** One explicit destination contract for runtime and evaluation telemetry. */
export interface LangfuseBindingConfig {
  host?: string;
  publicKey?: string;
  secretKey?: string;
  projectId?: string;
  projectName?: string;
  deliveryMode?: string;
}
export type LangfuseBinding = Required<LangfuseBindingConfig>;
export function resolveLangfuseBinding(config: LangfuseBindingConfig): LangfuseBinding | null {
  if (config.deliveryMode !== 'verified') return null;
  const values = Object.fromEntries(['host', 'publicKey', 'secretKey', 'projectId', 'projectName', 'deliveryMode'].map(key => { const value = config[key as keyof LangfuseBindingConfig]; return [key, typeof value === 'string' ? value.trim() : undefined]; }));
  if (['host', 'publicKey', 'secretKey', 'projectId', 'projectName'].some(key => !values[key])) return null;
  try {
    const url = new URL(values.host!);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    return { ...values, host: url.origin } as LangfuseBinding;
  } catch { return null; }
}
export function langfuseBindingFromEnv(env: Record<string, string | undefined>): LangfuseBinding | null {
  const hosts = [env.LANGFUSE_BASE_URL, env.LANGFUSE_HOST].filter(value => value?.trim());
  // Endpoint-derived hosts and ambiguous aliases are never identity evidence.
  if (hosts.length === 2 && hosts[0]?.replace(/\/$/, '') !== hosts[1]?.replace(/\/$/, '')) return null;
  if (env.LANGFUSE_PROJECT && env.LANGFUSE_PROJECT !== env.LANGFUSE_PROJECT_NAME) return null;
  return resolveLangfuseBinding({ host: hosts[0], publicKey: env.LANGFUSE_PUBLIC_KEY,
    secretKey: env.LANGFUSE_SECRET_KEY, projectId: env.LANGFUSE_PROJECT_ID,
    projectName: env.LANGFUSE_PROJECT_NAME, deliveryMode: env.LANGFUSE_DELIVERY_MODE });
}
export function langfuseAuthorization(binding: LangfuseBinding): string {
  return 'Basic ' + btoa(binding.publicKey + ':' + binding.secretKey);
}
export async function verifyLangfuseBinding(binding: LangfuseBinding): Promise<void> {
  try {
    if (!resolveLangfuseBinding(binding)) throw new Error();
    const response = await fetch(binding.host + '/api/public/projects', {
      headers: { authorization: langfuseAuthorization(binding) }, redirect: 'error', signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error();
    const body = await response.json() as { data?: Array<{ id?: string; name?: string }> };
    if (!Array.isArray(body.data) || body.data.length !== 1 || body.data[0].id !== binding.projectId
      || body.data[0].name !== binding.projectName) throw new Error();
  } catch { throw new Error('Langfuse project binding verification failed'); }
}

// SDK handles are exposed by the legacy public API. Intercept every emitting
// method so later updates cannot reintroduce payloads or arbitrary metadata.
export function metadataOnlyClient<T extends object>(value: T, allowed: () => boolean = () => true): T {
  const methods = new Set(['trace', 'span', 'generation', 'event', 'update', 'end', 'score']);
  return new Proxy(value, { get(target, key, receiver) {
    const member = Reflect.get(target, key, receiver);
    if (typeof member !== 'function') return member;
    if (!methods.has(String(key))) return member.bind(target);
    return (options?: Record<string, unknown>) => {
      if (!allowed()) {
        const noop: object = new Proxy({}, { get: () => () => noop });
        return noop;
      }
      const safe: Record<string, unknown> = {};
      for (const field of ['id', 'name', 'startTime', 'endTime', 'level', 'value', 'dataType', 'model']) {
        const item = options?.[field];
        if (['id', 'name', 'model'].includes(field)) {
          if (typeof item === 'string' && /^[a-zA-Z0-9_.:/-]{1,160}$/.test(item)) safe[field] = item;
        } else if (['startTime', 'endTime'].includes(field)) {
          if (item instanceof Date && Number.isFinite(item.getTime())) safe[field] = item;
        } else if (field === 'value') {
          if (typeof item === 'number' && Number.isFinite(item)) safe[field] = item;
        } else if (field === 'level') {
          if (['DEBUG', 'DEFAULT', 'WARNING', 'ERROR'].includes(String(item))) safe[field] = item;
        } else if (field === 'dataType') {
          if (['BOOLEAN', 'NUMERIC'].includes(String(item))) safe[field] = item;
        }
      }
      const result = member.call(target, safe);
      return result && typeof result === 'object' ? metadataOnlyClient(result, allowed) : result;
    };
  } });
}

/** Keep SDK-owned loggers from ever receiving provider error bodies/causes.
 * This wraps only this exporter's transport; process logging is untouched.
 */
export function containLangfuseTransport<T extends Pick<Langfuse, 'fetch'>>(
  client: T, allowed: () => boolean = () => true,
): T {
  const send = client.fetch.bind(client);
  const response = (status: number, value: unknown): Awaited<ReturnType<Langfuse['fetch']>> => {
    const text = JSON.stringify(value);
    return { status, json: async () => JSON.parse(text), text: async () => text,
      arrayBuffer: async () => new TextEncoder().encode(text).buffer };
  };
  client.fetch = async (url, options) => {
    if (!allowed()) return response(410, { error: 'langfuse_exporter_revoked' });
    try {
      const result = await send(url, options);
      if (!allowed() || result.status < 200 || result.status >= 400) {
        // Discard without parsing a remote error body, including non-JSON bodies.
        const body = (result as { body?: { cancel(): Promise<void> } }).body;
        void body?.cancel().catch(() => {});
        return response(allowed() ? result.status : 410, { error: 'langfuse_exporter_http_error' });
      }
      const value = await result.json();
      if (result.status === 207) {
        if (!Array.isArray(value?.errors)) throw new Error();
        if (value.errors.length) return response(207, { successes: [], errors: [{ error: 'langfuse_exporter_partial_error' }] });
      }
      return response(result.status, value);
    } catch {
      // The SDK logs transport exceptions with their causes. Never retain one.
      throw new Error('Langfuse exporter transport failed');
    }
  };
  return client;
}
