import { langfuseBindingFromEnv } from '../../packages/mcp-core/src/langfuse-binding.js';
import { MCP_MANIFEST } from '../../scripts/langfuse-mcp-manifest.mjs';
import { createDelivery, startCase, type Receipt } from './delivery.js';

export type Score = {
  name: string;
  score: number | boolean | null;
  metadata?: Record<string, unknown>;
};

type EvalCase<TInput> = {
  input: TInput;
  expected?: unknown;
  metadata?: Record<string, unknown>;
};

type EvalScoreArgs<TInput, TOutput> = {
  input: TInput;
  output: TOutput;
  expected?: unknown;
  metadata?: Record<string, unknown>;
};

type EvalOptions<TInput, TOutput> = {
  experimentName: string;
  data: Array<EvalCase<TInput>> | (() => Array<EvalCase<TInput>> | Promise<Array<EvalCase<TInput>>>);
  task: (input: TInput, hooks?: unknown) => Promise<TOutput> | TOutput;
  scores?: Array<(args: EvalScoreArgs<TInput, TOutput>) => Score | Promise<Score>>;
  metadata?: Record<string, unknown>;
  requiredScores?: Record<string, number>;
};

type EvalRunResult = {
  projectName: string;
  experimentName: string;
  total: number;
  failed: number;
  skipped: number;
  emittedToLangfuse: boolean;
};

const activeRuns: Array<Promise<EvalRunResult>> = [];

function numericScore(value: number | boolean | null): number | null {
  if (value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return Number.isFinite(value) ? value : null;
}

async function runEval<TInput, TOutput>(
  projectName: string,
  options: EvalOptions<TInput, TOutput>,
): Promise<EvalRunResult> {
  const offline = process.env.LANGFUSE_EVAL_MODE === 'offline';
  const binding = offline ? null : langfuseBindingFromEnv(process.env);
  if (!offline && !binding) throw new Error('Explicit verified Langfuse project binding required');
  if (binding && projectName !== binding.projectName) throw new Error('Evaluation project mismatch');
  const deliver = binding ? createDelivery(binding) : null;
  const contract = MCP_MANIFEST.find((entry: { experimentName: string }) => entry.experimentName === options.experimentName);
  const required = contract?.thresholds ?? options.requiredScores;
  if (!required || !Object.keys(required).length || Object.values(required).some(value => !Number.isFinite(value))) {
    throw new Error('Explicit score thresholds required');
  }
  const data = typeof options.data === 'function' ? await options.data() : options.data;
  const runName = `${options.experimentName}-${new Date().toISOString()}`;
  const receipts: Receipt[] = [];
  let failed = data.length ? 0 : 1;
  let skipped = 0;

  for (const [index, item] of data.entries()) {
    const receipt = startCase();
    receipts.push(receipt);
    try {
      const output = await options.task(item.input);

      const scores: Score[] = [];
      for (const scorer of options.scores ?? []) {
        const score = await scorer({
          input: item.input,
          output,
          expected: item.expected,
          metadata: item.metadata,
        });
        scores.push(score);

        const value = numericScore(score.score);
        if (value === null) {
          skipped += 1;
          continue;
        }

        receipt.scores.push({ name: score.name, value, boolean: typeof score.score === 'boolean' });
      }

      const names = scores.map(score => score.name);
      const caseFailed = names.length !== Object.keys(required).length || new Set(names).size !== names.length
        || !Object.keys(required).every(name => names.includes(name))
        || scores.some(score => numericScore(score.score) === null || !(score.name in required)
          || Number(score.score) < required[score.name]);
      if (caseFailed) failed += 1;

      console.log(
        JSON.stringify({
          eval: options.experimentName,
          case: index + 1,
          ok: !caseFailed,
          scores: scores.map(({ name, score }) => ({
            name: Object.hasOwn(required, name) ? name : 'invalid_score_name', score: typeof score === 'boolean' ? score : numericScore(score),
            ...(name === 'configured_for_live_run' && score === 0
              ? { metadata: { reason: 'Missing provider prerequisites' } } : {}),
          })),
        }),
      );
    } catch {
      failed += 1;
      const errorMessage = 'Evaluation task or scorer failed';
      receipt.scores.push({ name: 'eval_exception', value: 0 });
      console.error(
        JSON.stringify({
          eval: options.experimentName,
          case: index + 1,
          ok: false,
          error: errorMessage,
        }),
      );
    }
  }

  let emittedToLangfuse = false;
  if (deliver) {
    emittedToLangfuse = receipts.length > 0;
    for (const receipt of receipts) {
      const proof = await deliver(projectName + ':' + options.experimentName, runName, receipt);
      const confirmed = Boolean(proof);
      if (proof) console.log(JSON.stringify({ langfuseDeliveryProof: { case: receipts.indexOf(receipt) + 1, eval: options.experimentName, ...proof } }));
      console.log(JSON.stringify({ traceId: receipt.id, confirmed, scoresVerified: confirmed ? receipt.scores.length : 0 }));
      if (!confirmed) emittedToLangfuse = false;
    }
    if (!emittedToLangfuse) {
      console.error('Langfuse trace and score readback incomplete');
      process.exitCode = 1;
    }
  }

  return {
    projectName,
    experimentName: options.experimentName,
    total: data.length,
    failed,
    skipped,
    emittedToLangfuse,
  };
}

export function Eval<TInput, TOutput>(
  projectName: string,
  options: EvalOptions<TInput, TOutput>,
): void {
  const run = runEval(projectName, options)
    .then((summary) => {
      console.log(JSON.stringify({ langfuseEvalSummary: summary }));
      if (summary.failed > 0) {
        process.exitCode = 1;
      }
      return summary;
    })
    .catch((error) => {
      process.exitCode = 1;
      console.error('Evaluation setup or delivery failed');
      return {
        projectName,
        experimentName: options.experimentName,
        total: 0,
        failed: 1,
        skipped: 0,
        emittedToLangfuse: false,
      };
    });
  activeRuns.push(run);
}

export async function waitForLangfuseEvals(): Promise<EvalRunResult[]> {
  return Promise.all(activeRuns);
}
