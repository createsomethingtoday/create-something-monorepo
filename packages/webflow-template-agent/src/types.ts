export interface Env {
  OPENROUTER_API_KEY: string;
  ANTHROPIC_MODEL?: string;
  SEARCH_API_BASE: string;
  ALLOWED_ORIGINS?: string;
  ENVIRONMENT?: string;
  SESSION_SIGNING_SECRET?: string;
  CONTEXT_SIGNING_SECRET?: string;
  AGENT_PROXY_SECRET?: string;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_EXPECTED_HOSTNAME?: string;
  AGENT_RATE_LIMITER?: RateLimit;
  AGENT_GUARD?: DurableObjectNamespace;
  MAX_SESSION_TURNS?: string;
  MAX_CONCURRENT_TURNS?: string;
  DAILY_BUDGET_MICRO_USD?: string;
  TURN_RESERVATION_MICRO_USD?: string;
  INPUT_USD_PER_MILLION_TOKENS?: string;
  OUTPUT_USD_PER_MILLION_TOKENS?: string;
  CACHE_WRITE_USD_PER_MILLION_TOKENS?: string;
  CACHE_READ_USD_PER_MILLION_TOKENS?: string;
  AGENT_ANALYTICS?: AnalyticsEngineDataset;
  // Telemetry digest + alerts (docs/TEMPLATE_AGENT_TELEMETRY_SPEC.md).
  ALERT_STATE?: KVNamespace;
  CF_ACCOUNT_ID?: string;
  CF_ANALYTICS_API_TOKEN?: string;
  SLACK_WEBHOOK_URL?: string;
  TELEMETRY_READ_KEY?: string;
  // Snapshot publishing: the digest routine's sandbox can only reach
  // raw.githubusercontent.com, so the hourly cron commits the summary there.
  GITHUB_SNAPSHOT_TOKEN?: string;
  GITHUB_SNAPSHOT_REPO?: string;
}

// ── Chat protocol (client <-> agent worker) ──────────────────────────────────

export interface ChatRequestMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequestBody {
  messages: ChatRequestMessage[];
  // Opaque continuity blob the client echoes back from the previous turn's
  // `context` event. Re-seeds the slug registry so multi-turn requests can
  // display/compare templates surfaced in earlier turns (the worker is
  // stateless across requests).
  context?: ChatContext;
  contextToken?: string;
}

export interface AgentUsage {
  cacheCreationInputTokens: number;
  cacheReadInputTokens: number;
  inputTokens: number;
  outputTokens: number;
}

export interface ChatContext {
  project_brief?: string;
  known_templates?: TemplateSearchItem[];
  // Client viewport hint: 'compact' = narrow docked panel, 'immersive' = wide
  // fullscreen/inline canvas. Steers layout and item-count choices.
  surface?: ChatSurface;
  // Whether the page hosting the chat has a live template grid the agent can
  // drive via update_page (filters/sort/highlights).
  has_page_grid?: boolean;
  // Slugs the previous turn asked to highlight whose cards never rendered on
  // the page (the grid's active filters/sort exclude them).
  highlight_misses?: string[];
}

export type ChatSurface = 'compact' | 'immersive';

// update_page tool output, forwarded to the client which applies it to the
// host page's grid/filters via the marketplace components' shared URL-param +
// templateFiltersChanged contract. Slugs are validated against the
// conversation's verified-template registry before emission.
export interface PageActionPayload {
  max_price?: number | null;
  has_cms?: boolean | null;
  q?: string | null;
  category_group_slug?: string | null;
  styles?: string[] | null;
  types?: string[] | null;
  free_only?: boolean | null;
  sort?: string | null;
  clear_filters?: boolean | null;
  highlight_slugs?: string[];
}

// SSE events emitted to the client. `display` payloads are the generative-UI
// contract: the model composes them via the display_results tool; the client
// renders them with design-system components. Items are enriched server-side
// from tool results so the client never re-fetches or trusts model text.
export type AgentSseEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'display'; payload: DisplayPayload }
  // What the agent is doing right now — lets the client narrate waits
  // truthfully instead of a generic "searching" label.
  | { type: 'status'; label: 'thinking' | 'searching' | 'curating' }
  // Apply filters/sort/highlights to the host page's template grid.
  | { type: 'page_action'; payload: PageActionPayload }
  // Continuity snapshot: templates this conversation has verified via tools.
  // The client stores it and echoes it back as `context` on the next request.
  | { type: 'context'; payload: ChatContext | { context_token: string } }
  | { type: 'done' }
  | { type: 'error'; message: string };

export type DisplayLayout = 'gallery' | 'carousel' | 'spotlight' | 'comparison' | 'shortlist';

export interface DisplayItem {
  template_slug: string;
  reason?: string;
  item: TemplateSearchItem;
}

export interface DisplayPayload {
  layout: DisplayLayout;
  title?: string;
  items: DisplayItem[];
  followups?: string[];
}

// ── Search API shapes (subset of the template-search worker response) ────────

export interface TemplateSearchItem {
  id: string;
  template_slug: string;
  name: string;
  url: string | null;
  preview_url: string | null;
  /** Published .webflow.io site. Frameable on *.webflow.com — the chat
   *  component uses it for in-panel live previews. */
  website_url: string | null;
  /** Direct marketplace checkout deep link (rid = template MRP id). */
  purchase_url?: string | null;
  creator_name: string | null;
  creator_profile_url: string | null;
  creator_avatar_url: string | null;
  creator_avatar_alt: string | null;
  thumbnail_image_url: string | null;
  price: number | null;
  is_free: boolean;
  features: string[];
  has_cms: boolean | null;
  has_ecommerce: boolean | null;
  has_membership: boolean | null;
  has_multiple_layouts: boolean | null;
  is_ui_kit: boolean | null;
  template_type: string | null;
  popularity_score: number | null;
  cumulative_purchases: number | null;
  published_date: string | null;
  category_groups: Array<{ name: string; slug: string; url: string }>;
}

export interface TemplateSearchResponse {
  items: TemplateSearchItem[];
  pagination: { total_items: number };
  applied_filters: Record<string, unknown>;
  available_facets?: {
    styles: Array<{ name: string; slug: string; count: number }>;
    types: Array<{ value: string; count: number }>;
  };
  category_pills?: Array<{ name: string; slug: string; count: number }>;
}
