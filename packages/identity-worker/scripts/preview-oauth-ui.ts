/** Render the real Identity consent UI with synthetic data only. No auth or provider calls. */
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import {
  renderOAuthAuthorizePage,
  PCN_PREVIEW_OAUTH_CLIENT,
  PCN_PREVIEW_OAUTH_RESOURCE
} from '../src/index';
import type { Env } from '../src/types';

const output = process.env.IDENTITY_UI_PREVIEW_DIR || '/tmp/pcn-identity-ui-preview';
const params = new URLSearchParams({
  response_type: 'code',
  client_id: PCN_PREVIEW_OAUTH_CLIENT,
  resource: PCN_PREVIEW_OAUTH_RESOURCE,
  scope: 'openid email mcp offline_access',
  redirect_uri: 'https://synthetic.example.test/oauth/callback',
  state: 'synthetic-state-not-a-grant',
  code_challenge: 'synthetic-pkce-not-a-credential',
  code_challenge_method: 'S256'
});
const env = {} as Env;
const fixtures = new Map<string, string>();
for (const state of ['signin', 'consent', 'error', 'loading']) {
  let html = renderOAuthAuthorizePage(
    params,
    env,
    state === 'error' ? 'Sign-in failed. Check your email and password, then try again.' : undefined
  );
  html = html.replace(
    '<body>',
    '<body><aside aria-label="Local fixture notice" style="padding:8px 16px;border-bottom:1px solid #d7d7d2;color:#5e6268;text-align:center;font:11px/1.5 Arial,sans-serif">Local design preview · synthetic data · does not sign in</aside>'
  );
  // Preview prevents every submission. Real native POST markup stays in the renderer.
  html = html.replace(
    '</body>',
    `<script>
  const fixtureForm = document.getElementById('authorize-form');
  fixtureForm.addEventListener('submit', event => event.preventDefault());
  ${state === 'loading' ? "document.getElementById('email').value='learner@synthetic.example.test';document.getElementById('password').value='synthetic-only';window.addEventListener('pageshow',()=>fixtureForm.dispatchEvent(new Event('submit',{cancelable:true})));" : ''}
  </script></body>`
  );
  fixtures.set('/' + state, html);
  await mkdir(output, { recursive: true });
  await writeFile(join(output, state + '.html'), html);
}
const index = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Identity synthetic previews</title><body style="font-family:Arial;padding:2rem"><h1>Identity UI fixtures</h1><p>Synthetic local previews. No authentication, grants, provider requests or real saves.</p><ul>${[...fixtures.keys()].map((path) => `<li><a href="${path}">${path.slice(1)}</a> · <a href="/mobile${path}">390px</a></li>`).join('')}</ul></body></html>`;
await writeFile(join(output, 'index.html'), index);
console.log(`Rendered Identity UI fixtures to ${output}`);
if (process.argv.includes('--serve')) {
  const server = createServer((req, res) => {
    if (req.method !== 'GET') {
      res.writeHead(405);
      res.end('Synthetic preview never submits authentication.');
      return;
    }
    const path = new URL(req.url || '/', 'http://127.0.0.1').pathname;
    const mobile = path.startsWith('/mobile/');
    const value = mobile
      ? `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Identity 390px fixture</title><body style="margin:0;background:#ddd"><iframe title="390px Identity preview" style="display:block;width:390px;max-width:100%;height:100vh;border:0;margin:auto" src="${path.slice(7)}"></iframe></body></html>`
      : fixtures.get(path) || (path === '/' ? index : null);
    if (!value) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(value);
  });
  server.listen(4178, '127.0.0.1', () =>
    console.log('Synthetic Identity UI preview: http://127.0.0.1:4178')
  );
}
