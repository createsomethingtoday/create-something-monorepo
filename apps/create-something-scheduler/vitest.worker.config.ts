import { cloudflareTest } from '@cloudflare/vitest-pool-workers';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: {
        configPath: './wrangler.test.jsonc'
      }
    })
  ],
  test: {
    // Bundle the SDK's CommonJS server entries together so workerd resolves
    // Zod Mini's re-exports the same way as the Wrangler production bundle.
    deps: {
      optimizer: {
        ssr: {
          enabled: true,
          include: [
            '@modelcontextprotocol/sdk/server/mcp.js',
            '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
          ]
        }
      }
    },
    include: ['src/**/*.worker.test.ts'],
    exclude: ['src/monitor.worker.test.ts']
  }
});
