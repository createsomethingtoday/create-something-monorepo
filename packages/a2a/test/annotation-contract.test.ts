import assert from 'node:assert/strict';
import test from 'node:test';
import { mcpRoute } from '../src/mcp';
import type { RuntimeEnv } from '../src/env';

test('tools/list marks lease and outcome replacement destructive while sends remain additive', async () => {
  for (const shared of ['false', 'true']) {
    for (const write of [false, true]) {
      const response = await mcpRoute(new Request('https://example.com/mcp', {
        method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }), { SHARED_INBOXES_ENABLED: shared } as RuntimeEnv, {
        subject: 'owner', scopes: ['a2a:read', ...(write ? ['a2a:write'] : [])],
      });
      const { result } = await response.json() as any;
      for (const prefix of ['a2a_', ...(shared === 'true' ? ['a2a_shared_'] : [])]) {
        for (const suffix of ['claim_message', 'finish_message']) {
          const tool = result.tools.find((tool: any) => tool.name === prefix + suffix);
          if (!write) { assert.equal(tool, undefined); continue; }
          assert.deepEqual(tool.annotations, { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true });
          assert.ok(tool.securitySchemes[0].scopes.includes('a2a:write'));
        }
        if (write) assert.equal(result.tools.find((tool: any) => tool.name === prefix + 'send_message').annotations.destructiveHint, false);
      }
      assert.equal(result.tools.find((tool: any) => tool.name === 'a2a_read_inbox').annotations.readOnlyHint, true);
    }
  }
});
