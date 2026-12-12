import { Eval } from '../../../../evals/langfuse/harness.js';
Eval('synthetic-mcp-ci', {
  experimentName: 'offline-fail-control',
  data: [{ input: 'synthetic' }],
  task: () => false,
  scores: [({ output }) => ({ name: 'deliberate-control', score: output })],
});
