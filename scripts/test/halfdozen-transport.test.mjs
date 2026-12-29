import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// Exercise the actual Worker routes without contacting a workspace or scheduling a sync.
for (const name of ['halfdozen-notion-mcp', 'half-dozen-youtube-sync']) {
  const root = new URL(`../../packages/${name}/worker/`, import.meta.url);
  const { unstable_dev } = createRequire(root.href + 'package.json')('wrangler');
  const fixture = 'local-' + name;
  for (const configured of [false, true]) {
    test(`${name} transport with ${configured ? 'configured' : 'blank'} binding`, async (t) => {
      const worker = await unstable_dev(fileURLToPath(new URL('index.ts', root)), {
        config: fileURLToPath(new URL('wrangler.toml', root)),
        ip: '127.0.0.1',
        port: 0,
        inspectorPort: 0,
        persist: false,
        vars: { MCP_BEARER_TOKEN: configured ? fixture : ' ' },
        experimental: { disableExperimentalWarning: true },
        logLevel: 'error'
      });
      t.after(() => worker.stop());
      const init = {
        method: 'POST',
        headers: {
          Accept: 'application/json, text/event-stream',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'fixture', version: '1' }
          }
        })
      };
      for (const path of ['/mcp', '/mcp/', '/sse', '/sse/message']) {
        for (const auth of ['', 'Bearer wrong', 'Basic ' + fixture]) {
          const response = await worker.fetch(path, {
            ...(path === '/sse' ? {} : init),
            headers: { ...init.headers, ...(auth ? { Authorization: auth } : {}) }
          });
          assert.equal(response.status, configured ? 401 : 503, path);
          await response.body?.cancel();
        }
      }
      if (configured) {
        const response = await worker.fetch('/mcp', {
          ...init,
          headers: { ...init.headers, Authorization: 'Bearer ' + fixture }
        });
        assert.equal(response.status, 200);
        assert.match(await response.text(), /"serverInfo"/);
      }
    });
  }
}
