import React from 'react';
import type { AgentStatus, PageActionPayload } from './templateChatProtocol';
import {
  DEFAULT_TEMPLATE_CHAT_STRINGS,
  type TemplateChatStrings,
} from './templateChatStrings';

// ── Turn progress model ──────────────────────────────────────────────────────
// A monotonic phase machine over the agent protocol: the visible narration can
// only move forward, so a worker that returns to `thinking` after searching
// never rewinds the story the reader is following.
export type AgentProgressPhase = 'preparing' | 'understanding' | 'searching' | 'curating' | 'presenting';
export type AgentProgressOutcome = 'active' | 'completed' | 'stopped' | 'failed';

export interface AgentProgressState {
  phase: AgentProgressPhase;
  outcome: AgentProgressOutcome;
  slow: boolean;
  pageAction: PageActionPayload | null;
  resultCount: number;
}

export type AgentProgressEvent =
  | { type: 'connected' }
  | { type: 'agent_status'; status: AgentStatus }
  | { type: 'text' }
  | { type: 'page_action'; payload: PageActionPayload }
  | { type: 'display'; resultCount: number }
  | { type: 'slow' }
  | { type: 'done' }
  | { type: 'stop' }
  | { type: 'fail' }
  | { type: 'retry' };

const AGENT_PROGRESS_RANK: Record<AgentProgressPhase, number> = {
  preparing: 0,
  understanding: 1,
  searching: 2,
  curating: 3,
  presenting: 4,
};

export function createAgentProgressState(): AgentProgressState {
  return {
    phase: 'preparing',
    outcome: 'active',
    slow: false,
    pageAction: null,
    resultCount: 0,
  };
}

function advanceAgentProgressPhase(
  state: AgentProgressState,
  nextPhase: AgentProgressPhase,
): AgentProgressState {
  return AGENT_PROGRESS_RANK[nextPhase] > AGENT_PROGRESS_RANK[state.phase]
    ? { ...state, phase: nextPhase }
    : state;
}

export function reduceAgentProgress(
  state: AgentProgressState,
  event: AgentProgressEvent,
): AgentProgressState {
  switch (event.type) {
    case 'connected':
      return advanceAgentProgressPhase(state, 'understanding');
    case 'agent_status':
      return advanceAgentProgressPhase(
        state,
        event.status === 'thinking' ? 'understanding' : event.status,
      );
    case 'page_action':
      return { ...state, pageAction: event.payload };
    case 'display':
      return {
        ...advanceAgentProgressPhase(state, 'presenting'),
        resultCount: state.resultCount + Math.max(0, event.resultCount),
      };
    case 'slow':
      return state.outcome === 'active' ? { ...state, slow: true } : state;
    case 'done':
      return state.outcome === 'active' ? { ...state, outcome: 'completed', slow: false } : state;
    case 'stop':
      return state.outcome === 'active' ? { ...state, outcome: 'stopped', slow: false } : state;
    case 'fail':
      return state.outcome === 'active' ? { ...state, outcome: 'failed', slow: false } : state;
    case 'retry':
      return createAgentProgressState();
    case 'text':
    default:
      return state;
  }
}

export interface AgentProgressView {
  title: string;
  /** Extra line for a turn that runs long; null while the turn is on pace. */
  detail: string | null;
  /** What the finder asked the page to change this turn; null when nothing. */
  receipt: string | null;
  announcement: string;
}

function humanizeAgentValue(value: string): string {
  return value
    .trim()
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .replace(/\bAnd\b/g, '&');
}

export function summarizePageAction(
  payload: PageActionPayload | null,
  strings: TemplateChatStrings = DEFAULT_TEMPLATE_CHAT_STRINGS,
): string | null {
  if (!payload) return null;
  const details: string[] = [];

  if (payload.category_group_slug) {
    details.push(humanizeAgentValue(payload.category_group_slug).replace(/\s+Websites$/, ''));
  }
  for (const style of payload.styles ?? []) details.push(humanizeAgentValue(style));
  for (const type of payload.types ?? []) details.push(humanizeAgentValue(type));
  if (payload.free_only === true) details.push(strings.receiptFreeOnly);
  if (payload.sort) details.push(strings.receiptSortedBy(humanizeAgentValue(payload.sort)));
  const highlightCount = payload.highlight_slugs?.length ?? 0;
  if (highlightCount > 0) {
    details.push(strings.receiptHighlights(highlightCount));
  }

  if (details.length > 0) return strings.receiptPageUpdate(details.join(' · '));
  if (payload.clear_filters) return strings.receiptFilterReset;
  if (payload.q != null) return strings.receiptSearchUpdate;
  return null;
}

/**
 * `writing` is true while reply text is arriving. The line then names that,
 * because a phase title under text that is already streaming would be stale.
 */
export function getAgentProgressView(
  state: AgentProgressState,
  strings: TemplateChatStrings = DEFAULT_TEMPLATE_CHAT_STRINGS,
  writing = false,
): AgentProgressView {
  // After cards are shown, the closing note is the "finishing up" the phase
  // already names, so the line holds still instead of flipping per sentence.
  const title = writing && state.phase !== 'presenting'
    ? strings.progressWriting
    : strings.progressPhases[state.phase].title;
  const receipt = summarizePageAction(state.pageAction, strings);

  return {
    title,
    detail: state.slow ? strings.progressSlowDetail : null,
    receipt,
    announcement: [
      `${title}.`,
      state.slow ? strings.progressSlowAnnouncement : '',
      receipt ? `${receipt}.` : '',
    ].filter(Boolean).join(' '),
  };
}

export function getAgentOutcomeReceipt(
  state: AgentProgressState,
  strings: TemplateChatStrings = DEFAULT_TEMPLATE_CHAT_STRINGS,
): string | null {
  if (state.outcome === 'active') return null;
  if (state.outcome === 'stopped') return strings.receiptStopped;
  if (state.outcome === 'failed') return strings.receiptFailed;

  const receipt = summarizePageAction(state.pageAction, strings);
  const result = state.resultCount > 0
    ? strings.receiptRecommendations(state.resultCount)
    : strings.receiptReady;
  return [result, receipt].filter(Boolean).join(' · ');
}

/**
 * The live form of the turn receipt: one caption line in the reply's own flow,
 * in the place and the type the receipt will take, so the reader always knows
 * where to look. It names the work in hand and settles into the receipt.
 *
 * There are no placeholders. The finder does not know how many templates a
 * search will return, or in which layout, until they arrive, so a card
 * placeholder would have to guess both, and a shapeless one reads as a
 * rendering fault. The result cards bring their own entrance.
 */
export function AgentProgress({
  progress,
  strings = DEFAULT_TEMPLATE_CHAT_STRINGS,
  writing = false,
}: {
  progress: AgentProgressState;
  strings?: TemplateChatStrings;
  writing?: boolean;
}): React.ReactElement {
  const view = getAgentProgressView(progress, strings, writing);

  return (
    <div
      className="tmchat-progress"
      data-phase={progress.phase}
      data-slow={progress.slow || undefined}
      data-writing={writing || undefined}
      aria-label="Template search activity"
    >
      <span className="tmchat-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {view.announcement}
      </span>
      <div className="tmchat-progress-line" aria-hidden="true">
        <span className="tmchat-progress-dot" />
        <span key={view.title} className="tmchat-progress-title">{view.title}</span>
      </div>
      {view.detail ? <div className="tmchat-progress-note slow" aria-hidden="true">{view.detail}</div> : null}
      {view.receipt ? <div className="tmchat-progress-note" aria-hidden="true">{view.receipt}</div> : null}
    </div>
  );
}
