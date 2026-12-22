// WebMCP registration for in-browser agents, with no marketplace search or chat code:
// a component that only registers tools imports this file.

/**
 * WebMCP ToolAnnotations (W3C draft, October 2026). ChatGPT's Site tools reads
 * readOnlyHint to count read vs write tools; the other hints describe trust
 * and blast radius so clients can decide when to confirm before calling.
 */
export interface WebMcpToolAnnotations {
  /** The tool only reads; it never changes page or remote state. */
  readOnlyHint: boolean;
  /** The result carries third-party content (creator-authored listings). */
  untrustedContentHint?: boolean;
  /** Execution has significant or irreversible real-world effects. */
  consequentialHint?: boolean;
  /** Developer tooling rather than end-user interaction. */
  debugging?: boolean;
}

export interface MarketplaceAgentTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: WebMcpToolAnnotations;
  execute: (input: Record<string, unknown>) => Promise<unknown>;
}

export interface WebMcpToolResult {
  content: Array<{ type: 'text'; text: string }>;
}

// ── WebMCP registration ──────────────────────────────────────────────────────

interface ModelContextLike {
  registerTool?: (tool: unknown, options?: { signal?: AbortSignal }) => unknown;
  provideContext?: (context: { tools: unknown[] }) => unknown;
}

/**
 * The W3C draft and ChatGPT's Site tools expose `document.modelContext`; early
 * Chromium builds used `navigator.modelContext`. Prefer the spec surface.
 */
function findModelContext(): ModelContextLike | null {
  // A polyfill can expose a truthy but inert document.modelContext beside a
  // working navigator one, so only a context that can register tools wins.
  if (typeof document !== 'undefined') {
    const doc = document as Document & { modelContext?: ModelContextLike };
    if (canRegister(doc?.modelContext)) return doc.modelContext ?? null;
  }
  if (typeof window === 'undefined') return null;
  const nav = window.navigator as Navigator & { modelContext?: ModelContextLike };
  return canRegister(nav?.modelContext) ? (nav.modelContext ?? null) : null;
}

function canRegister(context: ModelContextLike | undefined): boolean {
  return Boolean(
    context && (typeof context.registerTool === 'function' || typeof context.provideContext === 'function'),
  );
}

/** Fill every spec-defined hint so a client never reads an absent member as unknown. */
export function normalizeToolAnnotations(
  annotations: WebMcpToolAnnotations,
): Required<WebMcpToolAnnotations> {
  return {
    readOnlyHint: annotations.readOnlyHint === true,
    untrustedContentHint: annotations.untrustedContentHint === true,
    consequentialHint: annotations.consequentialHint === true,
    debugging: annotations.debugging === true,
  };
}

/** Adapt a tool so its result matches the WebMCP content-array shape. */
export function toWebMcpTool(tool: MarketplaceAgentTool): Record<string, unknown> {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: normalizeToolAnnotations(tool.annotations),
    execute: async (input: Record<string, unknown>): Promise<WebMcpToolResult> => {
      const raw = await tool.execute(input ?? {});
      if (
        raw &&
        typeof raw === 'object' &&
        Array.isArray((raw as { content?: unknown }).content)
      ) {
        return raw as WebMcpToolResult;
      }
      let text: string;
      try {
        text = typeof raw === 'string' ? raw : JSON.stringify(raw, null, 2);
      } catch {
        text = raw == null ? String(raw) : '[unserializable tool result]';
      }
      return { content: [{ type: 'text', text }] };
    },
  };
}

export interface RegisterAgentToolsResult {
  api: 'registerTool' | 'provideContext' | 'none';
  registered: number;
}

/**
 * Register tools with whichever WebMCP surface the browser exposes. Prefers the
 * incremental `registerTool` (the shape OpenAI's Site tools documents) and
 * falls back to wholesale `provideContext`. No-op in browsers without WebMCP.
 * An aborted `signal` unregisters the tools in browsers that support it.
 */
export function registerMarketplaceAgentTools(
  tools: MarketplaceAgentTool[],
  signal?: AbortSignal,
): RegisterAgentToolsResult {
  try {
    const modelContext = findModelContext();
    if (!modelContext) return { api: 'none', registered: 0 };
    if (typeof modelContext.registerTool === 'function') {
      let registered = 0;
      for (const tool of tools) {
        // Current browsers return a promise that rejects, for example for a name already in use.
        const pending: unknown = signal
          ? modelContext.registerTool(toWebMcpTool(tool), { signal })
          : modelContext.registerTool(toWebMcpTool(tool));
        void Promise.resolve(pending).catch(() => undefined);
        registered += 1;
      }
      return { api: 'registerTool', registered };
    }
    if (typeof modelContext.provideContext === 'function') {
      modelContext.provideContext({ tools: tools.map(toWebMcpTool) });
      return { api: 'provideContext', registered: tools.length };
    }
    return { api: 'none', registered: 0 };
  } catch {
    return { api: 'none', registered: 0 };
  }
}
