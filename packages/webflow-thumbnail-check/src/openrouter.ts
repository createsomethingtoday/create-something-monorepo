import { SYSTEM_PROMPT, buildUserText, type ThumbnailRole } from './prompt';

/** OpenRouter's API base. The service calls `<base>/chat/completions`. */
export const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';

/**
 * The chat completions URL for a base URL setting. Only an https URL is accepted;
 * anything else gives the default, so a bad setting cannot send the key over http
 * or to a path that is not an API base.
 */
export function chatCompletionsUrl(baseUrl?: string | null): string {
  const value = String(baseUrl ?? '').trim().replace(/\/+$/, '');
  let base = DEFAULT_BASE_URL;
  try {
    if (value && new URL(value).protocol === 'https:') base = value;
  } catch {
    // Not a URL: the default stays.
  }
  return `${base}/chat/completions`;
}

export interface ModelCallInput {
  apiKey: string;
  /** API base URL. Empty: OpenRouter (DEFAULT_BASE_URL). */
  baseUrl?: string | null;
  model: string;
  /** Base64 of the image bytes, no data: prefix. */
  imageBase64: string;
  mimeType: string;
  role: ThumbnailRole;
  templateName?: string | null;
  category?: string | null;
  maxTokens?: number;
  /**
   * Reasoning effort for a model that reasons before it answers ("minimal", "low", ...).
   * Empty or "none": the field is not sent.
   */
  reasoningEffort?: string | null;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  /** Only for the measurement harness: a different system text for the second, independent read. */
  systemPrompt?: string;
}

export interface ModelCallResult {
  text: string;
  /**
   * USD from OpenRouter's usage data: usage.cost plus, when the organization's own
   * provider key serves the call (usage.is_byok), usage.cost_details.upstream_inference_cost.
   * With such a key usage.cost is OpenRouter's fee only (0 in the measurement of
   * 2026-12-01) and the provider bills the upstream cost. Null when no cost is in the answer.
   */
  costUsd: number | null;
  /** True when the organization's own provider key served the call. */
  byok: boolean | null;
  promptTokens: number | null;
  completionTokens: number | null;
  /** Part of completionTokens that the model spent on reasoning. */
  reasoningTokens: number | null;
  provider: string | null;
}

export class ModelCallError extends Error {
  constructor(
    public readonly reason: 'http_error' | 'bad_response' | 'empty_answer',
    public readonly status: number | null = null
  ) {
    super(status ? `${reason} ${status}` : reason);
    this.name = 'ModelCallError';
  }
}

export const DEFAULT_MAX_OUTPUT_TOKENS = 2000;

export function buildRequestBody(input: ModelCallInput): Record<string, unknown> {
  const effort = String(input.reasoningEffort ?? '').trim().toLowerCase();
  return {
    model: input.model,
    // Only parameters that every model of the comparison list accepts (OpenRouter
    // model list, 2026-11-30): no temperature, and max_completion_tokens.
    // Reasoning tokens count against this limit, so it leaves room for them.
    max_completion_tokens: input.maxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
    // OpenRouter's reasoning object. Without an effort, a reasoning model can spend
    // the whole limit on reasoning and return no text. "exclude" keeps the reasoning
    // text out of the answer; it is still billed.
    ...(effort && effort !== 'none' ? { reasoning: { effort, exclude: true } } : {}),
    response_format: { type: 'json_object' },
    // Route only to endpoints that do not train on the data and do not retain it.
    provider: { data_collection: 'deny', zdr: true },
    messages: [
      { role: 'system', content: input.systemPrompt ?? SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: buildUserText(input) },
          {
            type: 'image_url',
            image_url: { url: `data:${input.mimeType};base64,${input.imageBase64}` }
          }
        ]
      }
    ]
  };
}

/** One request, no retry: one model call for each upload. The error never holds the key or the body. */
export async function callModel(input: ModelCallInput): Promise<ModelCallResult> {
  const doFetch = input.fetchImpl ?? fetch;
  const response = await doFetch(chatCompletionsUrl(input.baseUrl), {
    method: 'POST',
    headers: {
      authorization: `Bearer ${input.apiKey}`,
      'content-type': 'application/json',
      'x-title': 'Marketplace thumbnail check'
    },
    body: JSON.stringify(buildRequestBody(input)),
    signal: input.signal
  });

  if (!response.ok) {
    throw new ModelCallError('http_error', response.status);
  }

  const data = (await response.json().catch(() => null)) as {
    provider?: string;
    choices?: { message?: { content?: unknown } }[];
    usage?: {
      cost?: number;
      is_byok?: boolean;
      cost_details?: { upstream_inference_cost?: number | null };
      prompt_tokens?: number;
      completion_tokens?: number;
      completion_tokens_details?: { reasoning_tokens?: number };
    };
  } | null;
  if (!data || !Array.isArray(data.choices)) {
    throw new ModelCallError('bad_response');
  }

  const content = data.choices[0]?.message?.content;
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content
            .map((part) =>
              part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
                ? (part as { text: string }).text
                : ''
            )
            .join('')
        : '';
  if (!text.trim()) {
    throw new ModelCallError('empty_answer');
  }

  const usage = data.usage ?? {};
  const upstream = usage.cost_details?.upstream_inference_cost;
  const reasoning = usage.completion_tokens_details?.reasoning_tokens;
  return {
    text,
    costUsd:
      typeof usage.cost === 'number' || typeof upstream === 'number'
        ? (typeof usage.cost === 'number' ? usage.cost : 0) + (typeof upstream === 'number' ? upstream : 0)
        : null,
    byok: typeof usage.is_byok === 'boolean' ? usage.is_byok : null,
    promptTokens: typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : null,
    completionTokens: typeof usage.completion_tokens === 'number' ? usage.completion_tokens : null,
    reasoningTokens: typeof reasoning === 'number' ? reasoning : null,
    provider: typeof data.provider === 'string' ? data.provider : null
  };
}
