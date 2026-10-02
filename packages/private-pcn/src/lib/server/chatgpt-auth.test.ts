import { describe, it, expect, vi } from 'vitest';
import { connectorIdentity, connectorLocals, connectorResource } from './chatgpt-auth';
const resource = 'https://pcn.example.test/mcp';
const req = () => new Request(resource, { headers: { Authorization: 'Bearer opaque-grant' } });
const info = {
  sub: 'learner',
  email: 'Person@example.test',
  email_verified: true,
  resource,
  scope: 'openid email mcp'
};
describe('PCN connector live OAuth boundary', () => {
  it('requires bearer even when browser cookie is present', async () => {
    const fetcher = vi.fn();
    await expect(
      connectorIdentity(
        new Request(resource, { headers: { cookie: '__Host-pcn_access=admin' } }),
        resource,
        fetcher
      )
    ).rejects.toMatchObject({ status: 401 });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('resolves grant live on every call and normalizes verified email', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json(info));
    expect(await connectorIdentity(req(), resource, fetcher)).toEqual({
      subject: 'learner',
      email: 'person@example.test'
    });
    fetcher.mockResolvedValue(Response.json({ error: 'expired' }, { status: 401 }));
    await expect(connectorIdentity(req(), resource, fetcher)).rejects.toMatchObject({
      status: 401
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it.each([
    { resource: 'https://other.example.test/mcp' },
    { resource: resource + '/' },
    { email_verified: false },
    { scope: 'openid email' },
    { sub: '' },
    { email: 'invalid' }
  ])('rejects wrong resource, scope or identity %j', async (patch) => {
    await expect(
      connectorIdentity(
        req(),
        resource,
        vi.fn().mockResolvedValue(Response.json({ ...info, ...patch }))
      )
    ).rejects.toMatchObject({ status: 401 });
  });
  it('fails closed on Identity outage', async () => {
    await expect(
      connectorIdentity(req(), resource, vi.fn().mockRejectedValue(new Error('offline')))
    ).rejects.toMatchObject({ status: 503 });
  });
  it('requires configured HTTPS exact MCP resource', () => {
    expect(() => connectorResource(undefined)).toThrow();
    expect(() =>
      connectorResource({
        PCN_MCP_RESOURCE: 'http://localhost/mcp'
      } as unknown as App.Platform['env'])
    ).toThrow();
    expect(
      connectorResource({ PCN_MCP_RESOURCE: resource } as unknown as App.Platform['env'])
    ).toBe(resource);
  });
  it('fresh tenant membership binds requested tenant and verified email, ignoring platform admins', async () => {
    const bindings: unknown[][] = [];
    let admitted = true;
    const db = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => {
          bindings.push(args);
          return {
            first: async () =>
              sql.includes('FROM networks')
                ? { id: 'tenant', slug: 'network', owner_id: 'owner', status: 'draft' }
                : { active: admitted ? 1 : 0 }
          };
        }
      })
    };
    const env = {
      DB: db,
      PCN_ADMIN_EMAILS: 'person@example.test'
    } as unknown as App.Platform['env'];
    // Draft membership does not grant access, even to platform administrators.
    await expect(
      connectorLocals(env, { subject: 'learner', email: 'person@example.test' }, 'network')
    ).rejects.toMatchObject({ status: 403 });
    expect(bindings).toContainEqual(['tenant', 'person@example.test']);
    admitted = false;
    await expect(
      connectorLocals(env, { subject: 'learner', email: 'person@example.test' }, 'network')
    ).rejects.toMatchObject({ status: 403 });
    expect(
      (await connectorLocals(env, { subject: 'owner', email: 'owner@example.test' }, 'network'))
        .identity?.role
    ).toBe('admin');
  });
});
