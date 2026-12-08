import Anthropic from '@anthropic-ai/sdk';
import { SYSTEM_PROMPT, pageGridNote, surfaceNote } from './prompt.js';
import { AGENT_TOOLS, toolsForBrief, TemplateToolExecutor, type PageActionInput, type SearchToolInput } from './tools.js';
import type { AgentSseEvent, AgentUsage, ChatContext, ChatRequestMessage, Env } from './types.js';

const MAX_LOOP_ITERATIONS = 6;
const MAX_HISTORY_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 4_000;

function toAnthropicMessages(history: ChatRequestMessage[]): Anthropic.Messages.MessageParam[] {
  return history
    .slice(-MAX_HISTORY_MESSAGES)
    .filter((message) => message.content.trim().length > 0)
    .map((message) => ({
      role: message.role,
      content: message.content.slice(0, MAX_MESSAGE_CHARS),
    }));
}

const DEFAULT_MODEL = 'anthropic/claude-opus-4.8';

// The model is reached through OpenRouter, which serves the Anthropic Messages
// API under this base (the SDK adds `/v1/messages`).
const OPENROUTER_BASE_URL = 'https://openrouter.ai/api';
// OpenRouter removes `strict` from the tools unless the request carries this
// header. Without it, a tool call can arrive with arguments outside the schema.
const STRICT_TOOLS_BETA = 'structured-outputs-2025-11-13';

function modelClient(env: Env, options: { fetch?: typeof fetch; maxRetries?: number; timeout?: number } = {}): Anthropic {
  return new Anthropic({
    apiKey: env.OPENROUTER_API_KEY,
    baseURL: OPENROUTER_BASE_URL,
    defaultHeaders: { 'x-anthropic-beta': STRICT_TOOLS_BETA },
    ...options,
  });
}

// A failed turn, with what the turn used before it failed. `status` is set only
// when the model API answered with an HTTP error. That means it rejected the
// request before any output, so that call cost nothing. A stream that breaks
// midway has no status, and its real cost is unknown.
export class AgentTurnError extends Error {
  readonly status?: number;
  readonly usage: AgentUsage;

  constructor(cause: unknown, usage: AgentUsage) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = cause instanceof Error ? cause.name : 'AgentTurnError';
    this.status = cause instanceof Anthropic.APIError && typeof cause.status === 'number' ? cause.status : undefined;
    this.usage = { ...usage };
  }
}

export interface ModelPreflight {
  /** `unknown` = the check could not run (timeout, rate limit, server error). */
  state: 'accepted' | 'rejected' | 'unknown';
  status?: number;
  /** The API's own reason. For logs only: keep it out of public output. */
  detail?: string;
}

// The deploy check. Sends the Worker's real request shape with a one-token
// answer. The API checks the key, the model and every tool schema, so a request
// it would reject is found before a visitor sends one. This call is billed
// (input tokens of the prompt and tools), so it runs once per deploy, not on a
// schedule. OpenRouter has no free token-count route.
export async function preflightModelRequest(env: Env, fetcher: typeof fetch = fetch): Promise<ModelPreflight> {
  try {
    await modelClient(env, { maxRetries: 0, timeout: 30_000, fetch: fetcher }).messages.create({
      model: env.ANTHROPIC_MODEL || DEFAULT_MODEL,
      max_tokens: 1,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'low' },
      system: [{ type: 'text', text: SYSTEM_PROMPT }],
      tools: AGENT_TOOLS,
      messages: [{ role: 'user', content: 'preflight' }],
    });
    return { state: 'accepted' };
  } catch (error) {
    const status = error instanceof Anthropic.APIError ? error.status : undefined;
    // Only a client error proves the request is wrong. A timeout, a rate limit
    // or a server error says nothing about the request.
    if (typeof status !== 'number' || status < 400 || status >= 500 || status === 408 || status === 429) {
      return { state: 'unknown', status };
    }
    return { state: 'rejected', status, detail: (error instanceof Error ? error.message : String(error)).slice(0, 300) };
  }
}

// The scheduled check. Asks OpenRouter's free key route whether the key still
// works and has credit left: the two causes that stop every turn with no deploy
// (a revoked key caused the 2026-12-03 outage, CRE-2729).
export async function preflightModelKey(env: Env, fetcher: typeof fetch = fetch): Promise<ModelPreflight> {
  try {
    const response = await fetcher(`${OPENROUTER_BASE_URL}/v1/key`, {
      headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401 || response.status === 403) {
      return { state: 'rejected', status: response.status, detail: 'OpenRouter does not accept the key.' };
    }
    if (!response.ok) return { state: 'unknown', status: response.status };
    const body = (await response.json()) as { data?: { limit_remaining?: number | null } };
    const remaining = body.data?.limit_remaining;
    if (typeof remaining === 'number' && remaining <= 0) {
      // 402 (payment required) labels this case in the alert. It is set here,
      // not read from a response.
      return { state: 'rejected', status: 402, detail: 'The OpenRouter key has used its credit limit.' };
    }
    return { state: 'accepted' };
  } catch {
    return { state: 'unknown' };
  }
}

// Runs the streaming tool loop for one user turn, emitting SSE events via
// `emit`. Text streams as it generates; display_results tool calls become
// `display` events with server-enriched items.
export async function runAgentTurn(
  env: Env,
  history: ChatRequestMessage[],
  emit: (event: AgentSseEvent) => void,
  context?: ChatContext,
): Promise<AgentUsage> {
  const client = modelClient(env);
  const executor = new TemplateToolExecutor(env);
  executor.seedFromContext(context);
  const model = env.ANTHROPIC_MODEL || DEFAULT_MODEL;

  const messages: Anthropic.Messages.MessageParam[] = toAnthropicMessages(history);
  const usage: AgentUsage = {
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
    inputTokens: 0,
    outputTokens: 0,
  };
  if (messages.length === 0 || messages[messages.length - 1]?.role !== 'user') {
    emit({ type: 'error', message: 'The last message must be from the user.' });
    return usage;
  }

  // The editable project brief is user input, never a system instruction or verified evidence.
  if (context?.project_brief) {
    const last = messages[messages.length - 1];
    const content = typeof last.content === 'string' ? [{ type: 'text' as const, text: last.content }] : last.content;
    last.content = [{ type: 'text', text: 'Current editable project brief (user-provided): ' + context.project_brief }, ...content];
  }

  // Frozen prompt first (cache-stable prefix); per-conversation context after.
  const system: Anthropic.Messages.TextBlockParam[] = [
    { type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
  ];
  const knownItemsNote = executor.describeKnownItems();
  if (knownItemsNote) system.push({ type: 'text', text: knownItemsNote });
  const surface = surfaceNote(context?.surface);
  if (surface) system.push({ type: 'text', text: surface });
  const pageNote = pageGridNote(context?.has_page_grid);
  const missNote =
    context?.highlight_misses && context.highlight_misses.length > 0
      ? 'Last turn these templates could NOT be highlighted on the page (their cards are not rendered under its current filters): ' +
        context.highlight_misses.join(', ') +
        '. To point them out, first update the page filters/search so they appear, or present them in chat instead. Do not claim they are visible on the page.'
      : '';
  if (pageNote) system.push({ type: 'text', text: pageNote });
  if (missNote) system.push({ type: 'text', text: missNote });

  // The client renders text into one bubble per turn; separate the text blocks
  // that surround tool calls so sentences don't run together.
  let hasStreamedText = false;

  try {
    for (let iteration = 0; iteration < MAX_LOOP_ITERATIONS; iteration += 1) {
      emit({ type: 'status', label: 'thinking' });
      let separatorPending = hasStreamedText;
      const stream = client.messages.stream({
        model,
        max_tokens: 4096,
        thinking: { type: 'adaptive' },
        output_config: { effort: 'low' },
        system,
        tools: toolsForBrief(Boolean(context?.project_brief)),
        messages,
      });

      stream.on('text', (delta) => {
        if (separatorPending) {
          emit({ type: 'text_delta', text: '\n\n' });
          separatorPending = false;
        }
        hasStreamedText = true;
        emit({ type: 'text_delta', text: delta });
      });

      const message = await stream.finalMessage();
      usage.inputTokens += message.usage.input_tokens;
      usage.outputTokens += message.usage.output_tokens;
      usage.cacheCreationInputTokens += message.usage.cache_creation_input_tokens ?? 0;
      usage.cacheReadInputTokens += message.usage.cache_read_input_tokens ?? 0;

      if (message.stop_reason === 'pause_turn') {
        messages.push({ role: 'assistant', content: message.content });
        continue;
      }

      const toolUses = message.content.filter(
        (block): block is Anthropic.Messages.ToolUseBlock => block.type === 'tool_use',
      );

      if (message.stop_reason !== 'tool_use' || toolUses.length === 0) {
        emit({ type: 'context', payload: executor.snapshotContext() });
        emit({ type: 'done' });
        return usage;
      }

      messages.push({ role: 'assistant', content: message.content });

      const toolResults: Anthropic.Messages.ToolResultBlockParam[] = [];
      for (const toolUse of toolUses) {
        toolResults.push({
          type: 'tool_result',
          tool_use_id: toolUse.id,
          content: await executeTool(executor, toolUse, emit),
        });
      }

      messages.push({ role: 'user', content: toolResults });
    }
  } catch (error) {
    throw new AgentTurnError(error, usage);
  }

  emit({ type: 'context', payload: executor.snapshotContext() });
  emit({ type: 'error', message: 'The assistant took too many steps. Please rephrase your request.' });
  return usage;
}

async function executeTool(
  executor: TemplateToolExecutor,
  toolUse: Anthropic.Messages.ToolUseBlock,
  emit: (event: AgentSseEvent) => void,
): Promise<string> {
  try {
    switch (toolUse.name) {
      case 'search_templates':
        emit({ type: 'status', label: 'searching' });
        return await executor.searchTemplates(toolUse.input as SearchToolInput);
      case 'list_categories_and_styles':
        emit({ type: 'status', label: 'searching' });
        return await executor.listCategoriesAndStyles();
      case 'display_results': {
        emit({ type: 'status', label: 'curating' });
        const { payload, dropped } = executor.buildDisplayPayload(
          toolUse.input as Parameters<TemplateToolExecutor['buildDisplayPayload']>[0],
        );
        if (!payload) {
          return JSON.stringify({
            displayed: false,
            error: 'No valid templates to display — every slug was unknown. Only display slugs returned by search_templates in this conversation.',
            unknown_slugs: dropped,
          });
        }
        emit({ type: 'display', payload });
        return JSON.stringify({
          displayed: true,
          rendered_items: payload.items.length,
          ...(dropped.length > 0 ? { skipped_unknown_slugs: dropped } : {}),
        });
      }
      case 'update_page': {
        const { payload, unknownSlugs } = executor.buildPageAction(toolUse.input as PageActionInput);
        if (!payload) {
          return JSON.stringify({
            applied: false,
            error: 'Nothing to apply — provide at least one filter change or known highlight slug.',
            ...(unknownSlugs.length > 0 ? { unknown_slugs: unknownSlugs } : {}),
          });
        }
        emit({ type: 'page_action', payload });
        return JSON.stringify({
          applied: true,
          highlight_requested: payload.highlight_slugs?.length ?? 0,
          note: 'Search/filter changes were dispatched. A highlight request is not confirmation that the browser rendered or pulsed the card.',
          ...(unknownSlugs.length > 0 ? { ignored_unknown_slugs: unknownSlugs } : {}),
        });
      }
      default:
        return JSON.stringify({ error: `Unknown tool: ${toolUse.name}` });
    }
  } catch (error) {
    return JSON.stringify({ error: error instanceof Error ? error.message : 'Tool execution failed.' });
  }
}
