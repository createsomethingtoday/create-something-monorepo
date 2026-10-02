import assert from 'node:assert/strict';
import test from 'node:test';
import {
  renderOAuthAuthorizePage,
  PCN_PREVIEW_OAUTH_CLIENT,
  PCN_PREVIEW_OAUTH_RESOURCE
} from '../src/index';
import type { Env } from '../src/types';
const params = (
  client = PCN_PREVIEW_OAUTH_CLIENT,
  resource = PCN_PREVIEW_OAUTH_RESOURCE,
  scope = 'openid mcp offline_access'
) =>
  new URLSearchParams({
    client_id: client,
    resource,
    scope,
    state: 'synthetic-state',
    code_challenge: 'synthetic-challenge'
  });

test('exact approved PCN offline consent discloses one-hour access and fixed 24-hour refresh before submit', () => {
  const html = renderOAuthAuthorizePage(params(), {} as Env);
  assert.match(html, /Access tokens last one hour/);
  assert.match(html, /fixed 24-hour window from your initial authorization/);
  assert.match(html, /Renewal does not extend that window/);
  assert.match(html, /PCN checks current membership and permissions on every request/);
  assert.ok(html.indexOf('fixed 24-hour') < html.indexOf('<form'));
  assert.match(html, /name="state" value="synthetic-state"/);
  assert.match(html, /method="post" action="\/oauth\/authorize"/);
});

test('refresh disclosure never broadens other clients, resources or online-only requests', () => {
  for (const value of [
    params('other-client'),
    params(undefined, 'https://other.example/mcp'),
    params(undefined, undefined, 'openid mcp')
  ]) {
    assert.doesNotMatch(renderOAuthAuthorizePage(value, {} as Env), /fixed 24-hour/);
  }
  const managed = renderOAuthAuthorizePage(
    params('other-client', 'https://other.example/mcp', 'openid mcp'),
    {} as Env
  );
  assert.match(managed, /Resource/);
  assert.match(managed, /Permissions/);
  assert.match(managed, /https:\/\/other.example\/mcp/);
  assert.doesNotMatch(managed, /Access tokens last one hour/);
});

test('accessible password-manager fields, focused errors and untrusted consent text remain safe', () => {
  const value = params();
  value.set('scope', 'mcp <script>synthetic</script>');
  const html = renderOAuthAuthorizePage(value, {} as Env, '<b>Synthetic error</b>');
  assert.match(html, /label for="email"/);
  assert.match(html, /id="email" type="email" name="email" autocomplete="username"/);
  assert.match(
    html,
    /id="password" type="password" name="password" autocomplete="current-password"/
  );
  assert.match(html, /role="alert" tabindex="-1" autofocus/);
  assert.match(html, /aria-describedby="sign-in-error"/);
  assert.match(html, /&lt;b&gt;Synthetic error&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<script>synthetic<\/script>/);
  assert.match(html, /aria-live="polite"/);
  assert.doesNotMatch(html, /fontshare|linear-gradient|class="card"/);
});

test('other application offline consent accurately discloses continuing renewal', () => {
  const value = params(
    'template-review-client',
    'https://webflow-template-review-mcp.createsomething.workers.dev/mcp',
    'openid mcp offline_access'
  );
  const html = renderOAuthAuthorizePage(value, {} as Env);
  assert.match(
    html,
    /requested offline_access permission allows renewal under the application policy/
  );
  assert.doesNotMatch(html, /fixed 24-hour|Sign in again when access expires/);
});
