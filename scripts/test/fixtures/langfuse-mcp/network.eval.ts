import net from 'node:net';
import { Eval } from '../../../../evals/langfuse/harness.js';
Eval('synthetic-mcp-ci', {
  experimentName: 'offline-network-boundary',
  data: [{ input: 'synthetic' }],
  task: async () => {
    let blocked = 0;
    try { await fetch('https://example.invalid'); } catch (error) {
      if (error instanceof Error && error.message === 'Network disabled for offline MCP evaluations') blocked++;
    }
    const socket = new net.Socket();
    try { socket.connect(9, '127.0.0.1'); } catch (error) {
      if (error instanceof Error && error.message === 'Network disabled for offline MCP evaluations') blocked++;
    } finally { socket.destroy(); }
    return blocked;
  },
  scores: [({ output }) => ({ name: 'both-network-paths-blocked', score: output === 2 })],
});
