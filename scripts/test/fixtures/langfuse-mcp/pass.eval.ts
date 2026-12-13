import { Eval } from '../../../../evals/langfuse/harness.js';
Eval('synthetic-mcp-ci', {
  experimentName: 'offline-pass-control',
  data: [{ input: 'synthetic' }],
  task: () => true,
  scores: [({ output }) => ({ name: 'deliberate-control', score: output })],
});
