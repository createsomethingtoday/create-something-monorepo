/**
 * MEASUREMENT ONLY. A second provider for the harness that calls the OpenAI API
 * directly. The check service does not use this file; its only path is OpenRouter
 * (src/openrouter.ts).
 */
import { buildRequestBody, ModelCallError, type ModelCallInput, type ModelCallResult } from '../src/openrouter';

export const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';

/**
 * USD for 1M tokens (input, output), "Standard" table of the OpenAI pricing page,
 * read on 2026-11-30. The OpenAI API gives token counts and no cost, so the
 * harness computes the cost from this table.
 */
export const OPENAI_PRICES: Record<string, { input: number; output: number }> = {
  'gpt-5-nano': { input: 0.05, output: 0.4 },
  'gpt-5-mini': { input: 0.25, output: 2.0 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-4.1': { input: 2.0, output: 8.0 }
};

export function openAiCost(model: string, promptTokens: number | null, completionTokens: number | null): number | null {
  const price = OPENAI_PRICES[model];
  if (!price || promptTokens === null || completionTokens === null) return null;
  return (promptTokens * price.input + completionTokens * price.output) / 1_000_000;
}

/**
 * Options of a measurement run. reasoningEffort is sent only to models that
 * reason before the answer (ids that start with "gpt-5"). Without it, such a
 * model can spend the whole output limit on reasoning and return no text.
 */
export const directOptions: { reasoningEffort?: string; maxTokens?: number } = {};

export async function callOpenAiDirect(input: ModelCallInput): Promise<ModelCallResult> {
  // Same messages as the service. The OpenRouter routing field is not sent.
  const { provider: _routing, ...body } = buildRequestBody({
    ...input,
    maxTokens: directOptions.maxTokens ?? input.maxTokens
  });
  if (directOptions.reasoningEffort && input.model.startsWith('gpt-5')) {
    (body as Record<string, unknown>).reasoning_effort = directOptions.reasoningEffort;
  }
  const response = await (input.fetchImpl ?? fetch)(OPENAI_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${input.apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: input.signal
  });
  if (!response.ok) throw new ModelCallError('http_error', response.status);

  const data = (await response.json().catch(() => null)) as {
    choices?: { message?: { content?: unknown } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  } | null;
  const text = data?.choices?.[0]?.message?.content;
  if (!data || !Array.isArray(data.choices)) throw new ModelCallError('bad_response');
  if (typeof text !== 'string' || !text.trim()) throw new ModelCallError('empty_answer');

  const promptTokens = typeof data.usage?.prompt_tokens === 'number' ? data.usage.prompt_tokens : null;
  const completionTokens = typeof data.usage?.completion_tokens === 'number' ? data.usage.completion_tokens : null;
  return {
    text,
    costUsd: openAiCost(input.model, promptTokens, completionTokens),
    promptTokens,
    completionTokens,
    provider: 'openai-direct'
  };
}
