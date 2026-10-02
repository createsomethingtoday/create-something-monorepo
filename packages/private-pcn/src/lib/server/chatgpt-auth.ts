import { networkRole, type Network } from './networks';
import { normalizeEmail } from './policy';
import { paidAccess } from './billing';

export const IDENTITY_ISSUER = 'https://id.createsomething.space';
export class ConnectorError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}
/** Opaque OAuth grants are resolved live; browser cookies never authorize MCP. */
export async function connectorIdentity(
  request: Request,
  resource: string,
  runtimeFetch: typeof fetch
) {
  const token = request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) throw new ConnectorError(401, 'Connect your PCN account.');
  let response: Response;
  try {
    response = await runtimeFetch(`${IDENTITY_ISSUER}/oauth/userinfo`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    throw new ConnectorError(503, 'Identity temporarily unavailable.');
  }
  if (!response.ok)
    throw new ConnectorError(
      response.status === 401 || response.status === 403 ? 401 : 503,
      'Reconnect your PCN account.'
    );
  let info: Record<string, unknown>;
  try {
    info = await response.json();
  } catch {
    throw new ConnectorError(503, 'Invalid Identity response.');
  }
  const email = normalizeEmail(info.email);
  if (
    typeof info.sub !== 'string' ||
    !info.sub ||
    !email ||
    info.email_verified !== true ||
    info.resource !== resource ||
    typeof info.scope !== 'string' ||
    !info.scope.split(/\s+/).includes('mcp')
  )
    throw new ConnectorError(401, 'OAuth grant does not authorize this PCN resource.');
  return { subject: info.sub, email };
}
export async function connectorLocals(
  env: App.Platform['env'],
  identity: { subject: string; email: string },
  slug: unknown
): Promise<App.Locals> {
  if (typeof slug !== 'string' || !/^[a-z0-9-]{1,48}$/.test(slug))
    throw new ConnectorError(400, 'Choose a network slug.');
  const network = await env.DB.prepare('SELECT * FROM networks WHERE slug = ?')
    .bind(slug)
    .first<Network>();
  if (!network) throw new ConnectorError(404, 'Network unavailable.');
  // Creator authority is ownership, never the platform admin email allowlist.
  const role = await networkRole(env.DB, network, identity, false);
  if (!role || role === 'blocked') throw new ConnectorError(403, 'Network membership required.');
  if (network.status !== 'active' && role !== 'admin')
    throw new ConnectorError(403, 'Network unavailable.');
  if (network.status === 'active' && !(await paidAccess(env, network)))
    throw new ConnectorError(403, 'Network unavailable.');
  return { identity: { ...identity, role }, network, impersonation: null };
}
export function connectorResource(env: App.Platform['env'] | undefined): string {
  const value = env?.PCN_MCP_RESOURCE;
  if (typeof value !== 'string') throw new ConnectorError(503, 'PCN connector is not configured.');
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/mcp'
    )
      throw new Error();
  } catch {
    throw new ConnectorError(503, 'PCN connector resource is invalid.');
  }
  return value;
}
