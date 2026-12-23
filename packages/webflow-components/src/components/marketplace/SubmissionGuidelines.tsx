import React, { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { registerMarketplaceAgentTools } from './webMcp';
import { createGuidelinesAgentTools } from './guidelinesAgentTools';
import {
  DEFAULT_GUIDELINES_API_BASE,
  fetchGuidelines,
  fetchGuidelinesMarkdown,
  filterGuidelines,
  guidelinesMarkdownUrl,
  hashId,
  highlightHtml,
  prepareGuidelines,
  searchTerms,
  sectionScrollTarget,
  type GuidelineFilterResult,
  type GuidelinesDocument,
  type PreparedBlock,
  type PreparedGuidelines,
  type PreparedNode,
  type PreparedSection,
  type PreparedUpdate,
} from './submissionGuidelinesData';
import { emitTemplateComponentEvent } from './templateTelemetry';

export interface SubmissionGuidelinesProps {
  /** templates-api base (no trailing slash). Worker origins are rewritten to it. */
  apiBase?: string;
  /**
   * Section id to show first (for example "required-pages"). All sections are in one
   * document, so the page scrolls to this section on load when the URL has no hash.
   * Empty, or the first section, leaves the page where it is.
   */
  defaultSection?: string;
  /** Keep the section in view in the URL hash so sections and rules can be linked. */
  syncUrlHash?: boolean;
  /** Pre-loaded guidelines (tests and server rendering); skips the fetch. */
  initialDocument?: GuidelinesDocument;
  /** Show the Required, Conditional and Validator tags, and the filters that use them. */
  showRuleTags?: boolean;
  /** Offer read-only WebMCP tools (search, read as Markdown) to AI agents in the browser. */
  agentTools?: boolean;
}

// webflow.com's fixed nav: 65 px, and 69 px in the phone and tablet layout.
const NAV_HEIGHT = 65;
const NAV_HEIGHT_COMPACT = 69;
const COMPACT_QUERY = '(max-width: 991px)';
const VALIDATOR_NAME = 'Checked by the Webflow Way Validator';

const STYLES = `
.sguide, .sguide *, .sguide *::before, .sguide *::after { box-sizing: border-box; }
.sguide {
  --sguide-ink: #080808;
  --sguide-grey: #5a5a5a;
  --sguide-line: #e2e2e2;
  --sguide-edge: #8f8f8f;
  --sguide-accent: #146ef5;
  --sguide-tint: #f6f6ff;
  --sguide-top: 89px;
  --sguide-anchor: 105px;
  --sguide-measure: 600px;
  --sguide-tagcol: 196px;
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  column-gap: 64px;
  align-items: start;
  width: 100%;
  color: var(--sguide-ink);
  font-family: "WF Visual Sans Variable", "WF Visual Sans", "Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 16px;
  font-weight: 400;
  line-height: 1.6;
  letter-spacing: normal;
  text-align: left;
  text-transform: none;
  -webkit-text-size-adjust: 100%;
}
.sguide [hidden] { display: none !important; }
.sguide :where(button) { margin: 0; font: inherit; letter-spacing: inherit; color: inherit; }
.sguide :focus-visible { outline: 2px solid var(--sguide-accent); outline-offset: 2px; }
.sguide-vh { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; border: 0; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }

/* Index: a sticky column on a desktop, a bar with a panel on a phone. */
.sguide-side { position: sticky; top: var(--sguide-top); display: flex; flex-direction: column; min-width: 0; max-height: calc(100vh - var(--sguide-top) - 24px); }
.sguide-bar, .sguide-scrim { display: none; }
.sguide-index { display: flex; flex-direction: column; min-height: 0; }
.sguide-tools { flex: none; }
.sguide-search { position: relative; }
.sguide-search > svg { position: absolute; left: 12px; top: 50%; margin-top: -8px; color: var(--sguide-grey); pointer-events: none; }
.sguide-search input { display: block; width: 100%; height: 44px; margin: 0; padding: 0 40px 0 36px; border: 1px solid var(--sguide-edge); border-radius: 4px; background: #fff; color: inherit; font: inherit; font-size: 15px; line-height: 20px; -webkit-appearance: none; appearance: none; }
.sguide-search input::placeholder { color: var(--sguide-grey); opacity: 1; }
.sguide-search input:hover { border-color: var(--sguide-grey); }
.sguide-search input:focus-visible { border-color: var(--sguide-accent); outline-offset: 0; }
.sguide-search-clear { position: absolute; right: 6px; top: 6px; display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: var(--sguide-grey); cursor: pointer; }
.sguide-search-clear:hover { background: var(--sguide-tint); color: var(--sguide-ink); }
.sguide-filters { margin-top: 12px; }
.sguide-filters-title { margin: 0 0 2px; padding: 0 8px; color: var(--sguide-grey); font-size: 13px; line-height: 18px; }
.sguide-filter { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 32px; padding: 4px 8px; border: 0; border-radius: 4px; background: transparent; font-size: 14px; font-weight: 500; line-height: 1.3; text-align: left; cursor: pointer; }
.sguide-filter:hover, .sguide-filter[aria-pressed="true"] { background: var(--sguide-tint); }
.sguide-filter-name { flex: 1; min-width: 0; }
.sguide-filter-count { color: var(--sguide-grey); font-size: 13px; font-weight: 400; font-variant-numeric: tabular-nums; }
.sguide-box { display: grid; flex: none; place-items: center; width: 14px; height: 14px; border: 1px solid var(--sguide-grey); border-radius: 3px; background: #fff; color: #fff; }
.sguide-box svg { opacity: 0; }
.sguide-filter[aria-pressed="true"] .sguide-box { border-color: var(--sguide-accent); background: var(--sguide-accent); }
.sguide-filter[aria-pressed="true"] .sguide-box svg { opacity: 1; }
.sguide-status { margin: 0; color: var(--sguide-grey); font-size: 13px; line-height: 18px; }
.sguide-status span { display: block; margin-top: 10px; }
.sguide-nav { flex: 1 1 auto; min-height: 0; margin-top: 16px; overflow-y: auto; scrollbar-width: thin; }
.sguide-markdown { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 16px; margin-bottom: 32px; padding: 8px 8px 8px 16px; border: 1px solid var(--sguide-line); border-radius: 8px; color: var(--sguide-grey); font-size: 14px; line-height: 20px; }
.sguide-doc > .sguide-markdown { max-width: var(--sguide-measure); }
.sguide-markdown-actions { display: flex; flex-wrap: wrap; gap: 4px; }
.sguide-markdown button, .sguide-markdown a { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 8px; border: 0; border-radius: 4px; background: transparent; color: var(--sguide-ink); font: inherit; font-weight: 500; text-decoration: none; cursor: pointer; }
.sguide-markdown button:hover, .sguide-markdown a:hover { background: var(--sguide-tint); color: var(--sguide-ink); }
.sguide-markdown :focus-visible { outline-offset: -2px; }
.sguide-noscript { grid-column: 1 / -1; margin: 0 0 24px; }
.sguide-toc, .sguide-toc-sub { margin: 0; padding: 0; list-style: none; }
.sguide-toc { border-left: 1px solid var(--sguide-line); }
.sguide-toc-link { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 32px; margin-left: -1px; padding: 5px 8px 5px 15px; border-left: 2px solid transparent; border-radius: 0 4px 4px 0; color: var(--sguide-grey); font-size: 15px; line-height: 1.35; text-decoration: none; }
.sguide-toc-link:hover { background: var(--sguide-tint); color: var(--sguide-ink); }
.sguide-toc-link:focus-visible { outline-offset: -2px; }
.sguide-toc-link[aria-current] { border-left-color: var(--sguide-accent); color: var(--sguide-ink); font-weight: 600; }
.sguide-toc-link[data-match] { color: var(--sguide-ink); }
.sguide-toc-count { flex: none; color: var(--sguide-grey); font-size: 13px; font-weight: 400; font-variant-numeric: tabular-nums; }
.sguide-toc-sub { padding-bottom: 6px; }
.sguide-toc-sub .sguide-toc-link { min-height: 28px; padding: 3px 8px 3px 29px; font-size: 14px; font-weight: 400; }
.sguide-toc-sub .sguide-toc-link[aria-current] { border-left-color: transparent; color: var(--sguide-ink); font-weight: 500; }

/* Document column. */
.sguide-doc { min-width: 0; max-width: calc(var(--sguide-measure) + var(--sguide-tagcol) + 52px); container-type: inline-size; }
.sguide-doc > * { max-width: calc(var(--sguide-measure) + 40px); }
.sguide-section { position: relative; }
.sguide-section:not([data-first]) { margin-top: 97px; }
.sguide-section:not([data-first])::before { content: ""; position: absolute; left: 0; right: 0; top: -49px; border-top: 1px solid var(--sguide-line); }
.sguide-doc [id], .sguide-doc a, .sguide-doc button { scroll-margin-top: var(--sguide-anchor); }

/* One block: heading, paragraph, note or list item. Text, tags and the copy link control. */
.sguide-block { --sguide-text: var(--sguide-measure); position: relative; display: grid; grid-template-columns: minmax(0, var(--sguide-text)) 28px; justify-content: start; column-gap: 12px; align-items: start; }
/* The copy control of a heading follows its text. */
.sguide-head { grid-template-columns: fit-content(var(--sguide-text)) 28px; }
.sguide-block:focus { outline: none; }
.sguide-block > * { grid-column: 1; grid-row: 2; min-width: 0; }
.sguide-block > .sguide-link { grid-column: 2; grid-row: 2; }
/* Tags sit above the rule as a kicker until there is room for a margin column. */
.sguide-block > .sguide-tags { grid-row: 1; margin-bottom: 4px; }
/* The mark of a link target is a band behind the row: the text of the row does not move. */
.sguide-block[data-target] { isolation: isolate; }
.sguide-block[data-target]::after { content: ""; position: absolute; z-index: -1; inset: -6px 0 -6px -16px; border-left: 3px solid var(--sguide-accent); border-radius: 4px; background: var(--sguide-tint); }
.sguide-head h2, .sguide-head h3, .sguide-head h4 { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
.sguide-head h2:focus, .sguide-head h3:focus, .sguide-head h4:focus { outline: none; }
.sguide-head h2 { font-size: 32px; line-height: 1.2; letter-spacing: -0.01em; }
.sguide-head h3 { font-size: 20px; line-height: 1.3; }
.sguide-head h4 { font-size: 16px; line-height: 1.5; }
.sguide-head-2 { margin-bottom: 20px; }
.sguide-head-2 > .sguide-link { margin-top: 5px; }
.sguide-head-3 { margin: 36px 0 12px; }
.sguide-head-4 { margin: 24px 0 8px; }
.sguide-para { margin-bottom: 12px; }
/* Search and filter results: the headings give context, the results carry the weight. */
.sguide[data-filtered] .sguide-section:not([data-first]) { margin-top: 65px; }
.sguide[data-filtered] .sguide-section:not([data-first])::before { top: -33px; }
.sguide[data-filtered] .sguide-head-2 { margin-bottom: 12px; }
.sguide[data-filtered] .sguide-head-2 h2 { font-size: 22px; line-height: 1.3; letter-spacing: 0; }
.sguide[data-filtered] .sguide-head-2 > .sguide-link { margin-top: 0; }
.sguide[data-filtered] .sguide-head-3 { margin: 20px 0 8px; }
.sguide[data-filtered] .sguide-head-3 h3 { font-size: 16px; line-height: 1.5; }
.sguide-body { margin: 0; overflow-wrap: anywhere; }
.sguide-body a { border-radius: 2px; color: inherit; text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 2px; }
.sguide-body a:hover { color: var(--sguide-accent); }
.sguide-body ul, .sguide-body ol { margin: 4px 0; padding-left: 22px; }
.sguide-body li { margin-bottom: 2px; }
.sguide-body li::marker { color: var(--sguide-grey); }
.sguide-doc mark { padding: 1px 0; border-radius: 2px; background: #d9e6ff; color: inherit; }
.sguide-list { margin: 0 0 16px; padding: 0; list-style: none; }
.sguide-item { --sguide-text: calc(var(--sguide-measure) - 22px); margin-bottom: 8px; padding-left: 22px; }
.sguide-item::before { content: ""; position: absolute; left: 8px; top: 10px; width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.sguide-item[data-n]::before { content: attr(data-n) "."; left: 0; top: 0; width: 17px; height: auto; border-radius: 0; background: none; text-align: right; font-variant-numeric: tabular-nums; }
.sguide-item[data-tagged]::before { top: 36px; }
.sguide-item[data-n][data-tagged]::before { top: 26px; }
/* The tag line belongs to the rule below it: more room above the line than below. */
.sguide-item[data-tagged], .sguide-para[data-tagged], .sguide-note[data-tagged] { margin-top: 20px; }
.sguide-item[data-tagged]:first-child { margin-top: 4px; }

.sguide-link { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; margin-top: -1px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: var(--sguide-grey); cursor: pointer; }
.sguide-link:hover { background: var(--sguide-tint); color: var(--sguide-accent); }
.sguide-block[data-target] > .sguide-link:hover { background: #fff; }
.sguide-link[data-copied] { color: var(--sguide-accent); }
/* With a mouse, the copy control of a rule shows when the row has the pointer or the focus. A heading keeps it in view. */
@media (hover: hover) and (pointer: fine) {
  .sguide-block:not(.sguide-head) > .sguide-link { opacity: 0; }
  .sguide-block:hover > .sguide-link, .sguide-block > .sguide-link:focus-visible, .sguide-block[data-active] > .sguide-link, .sguide-block[data-target] > .sguide-link, .sguide-block > .sguide-link[data-copied] { opacity: 1; }
}
/* With no mouse, it shows on the row that the reader tapped and on a link target. A screen reader finds it on each rule. */
@media not all and (hover: hover) and (pointer: fine) {
  .sguide-block:not(.sguide-head):not([data-active]):not([data-target]) > .sguide-link:not([data-copied]) { position: absolute; float: none; width: 1px; height: 1px; margin: 0; padding: 0; overflow: hidden; clip-path: inset(50%); }
}
.sguide-copied { position: absolute; right: 0; bottom: calc(100% + 4px); z-index: 2; padding: 6px 8px; border-radius: 4px; background: var(--sguide-ink); color: #fff; font-size: 12.5px; font-weight: 500; line-height: 1.2; white-space: nowrap; pointer-events: none; }

.sguide-tags { display: flex; flex-wrap: wrap; gap: 6px; }
.sguide-tag { display: inline-flex; align-items: center; gap: 5px; height: 22px; padding: 0 8px 0 7px; border-radius: 4px; background: var(--sguide-tint); color: var(--sguide-ink); font-size: 12.5px; font-weight: 500; line-height: 1; white-space: nowrap; }
.sguide-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--sguide-accent); }
.sguide-tag-conditional .sguide-dot { border: 1.5px solid var(--sguide-accent); background: transparent; }
.sguide-tag-validator { padding: 0 7px 0 5px; border: 1px solid var(--sguide-line); background: #fff; }
.sguide-tag-validator svg { color: var(--sguide-accent); }
.sguide-tag-linked { padding: 0 8px; background: var(--sguide-accent); color: #fff; }
.sguide-block[data-target] .sguide-tag:not(.sguide-tag-linked) { background: #fff; }

.sguide-note { margin-bottom: 12px; }
.sguide-note-box { display: flex; gap: 10px; padding: 12px 16px 12px 14px; border-radius: 4px; background: var(--sguide-tint); }
.sguide-note-box > svg { flex: none; margin-top: 3px; color: var(--sguide-accent); }
.sguide-note-main { flex: 1; min-width: 0; }
.sguide-note-text { font-size: 15px; line-height: 1.5; }
.sguide-note-text[data-clamped] { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.sguide-note-toggle { display: inline-flex; align-items: center; gap: 4px; margin: 4px 0 -2px -6px; padding: 2px 6px; border: 0; border-radius: 4px; background: transparent; font-size: 14px; font-weight: 500; line-height: 20px; text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 2px; cursor: pointer; }
.sguide-note-toggle:hover { color: var(--sguide-accent); }
.sguide-note-toggle[aria-expanded="true"] svg { transform: rotate(180deg); }

.sguide-updates { margin-bottom: 40px; }
.sguide-updates-title { margin: 0 0 8px; color: var(--sguide-grey); font-size: 14px; font-weight: 500; line-height: 20px; }
.sguide-updates-list { margin: 0; padding: 0; list-style: none; }
.sguide-update-row { border-top: 1px solid var(--sguide-line); }
.sguide-updates-list::after { content: ""; display: block; max-width: var(--sguide-measure); border-top: 1px solid var(--sguide-line); }
.sguide-update-head { display: grid; grid-template-columns: 96px minmax(0, 1fr) 16px; column-gap: 16px; align-items: start; padding: 11px 0; border-radius: 4px; font-size: 15px; line-height: 22px; list-style: none; }
.sguide-update-head::-webkit-details-marker { display: none; }
summary.sguide-update-head { cursor: pointer; }
.sguide-update-date { color: var(--sguide-grey); font-size: 14px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.sguide-update-title { font-weight: 500; text-wrap: pretty; }
.sguide-update-head > svg { margin-top: 3px; color: var(--sguide-grey); }
@media (hover: hover) and (pointer: fine) {
  .sguide-update-row:not([open]) > summary:hover .sguide-update-title, .sguide-update-row:not([data-forced]) > summary:hover > svg { color: var(--sguide-accent); }
}
.sguide-update-row[open] .sguide-update-title[data-colon]::after { content: ":"; }
.sguide-update-row[open] > .sguide-update-head > svg { transform: rotate(180deg); }
.sguide-update-row[data-forced] > summary { cursor: default; }
.sguide-update-row[data-forced] > summary > svg { visibility: hidden; }
.sguide-update-text { padding: 0 32px 16px 112px; font-size: 15px; line-height: 1.55; }
.sguide-update > .sguide-link { margin-top: 8px; }
.sguide-updates-more { margin: 8px 0 0 -6px; }

.sguide-results { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; margin-bottom: 32px; padding-bottom: 16px; border-bottom: 1px solid var(--sguide-line); }
.sguide-results:focus { outline: none; }
.sguide-results p { margin: 0; }
.sguide-btn { display: inline-flex; flex: none; align-items: center; justify-content: center; height: 36px; padding: 0 14px; border: 1px solid var(--sguide-edge); border-radius: 4px; background: #fff; font-size: 14px; font-weight: 500; line-height: 1; white-space: nowrap; cursor: pointer; }
.sguide-btn:hover { background: var(--sguide-tint); }
.sguide-btn.sguide-show { display: none; }
.sguide-btn-primary { height: 44px; padding: 0 18px; border-color: var(--sguide-accent); background: var(--sguide-accent); color: #fff; font-size: 16px; }
.sguide-btn-primary:hover { border-color: #0f5fd6; background: #0f5fd6; }
.sguide-empty { padding: 8px 0 64px; }
.sguide-empty h2, .sguide-error h2 { margin: 0 0 6px; font-size: 20px; font-weight: 600; line-height: 1.3; }
.sguide-empty p, .sguide-error p { margin: 0 0 20px; color: var(--sguide-grey); }

/* Loading and error. */
.sguide-loading { min-height: 960px; }
.sguide-skel { display: block; border-radius: 4px; background: #efefef; }
.sguide-skel + .sguide-skel { margin-top: 14px; }
.sguide-loading .sguide-skel { animation: sguide-pulse 1.4s ease-in-out infinite; }
@keyframes sguide-pulse { 50% { opacity: 0.55; } }
.sguide-failed { display: block; min-height: 320px; }
.sguide-error { max-width: 480px; }

/* Room for the tags beside the text: one column next to the measure. */
@container (min-width: 840px) {
  .sguide-doc > * { max-width: none; }
  .sguide-block { grid-template-columns: minmax(0, var(--sguide-text)) max-content 28px; }
  .sguide-head { grid-template-columns: fit-content(var(--sguide-text)) 28px; }
  .sguide-block > .sguide-tags { grid-column: 2; grid-row: 2; max-width: var(--sguide-tagcol); margin: 2px 0 0; }
  .sguide-block > .sguide-link { grid-column: 2; }
  .sguide-block[data-tagged] > .sguide-link { grid-column: 3; }
  .sguide-item[data-tagged]::before { top: 10px; }
  .sguide-item[data-n][data-tagged]::before { top: 0; }
  .sguide-item[data-tagged], .sguide-item[data-tagged]:first-child, .sguide-para[data-tagged], .sguide-note[data-tagged] { margin-top: 0; }
  .sguide-copied { right: auto; bottom: auto; left: calc(100% + 8px); top: 50%; transform: translateY(-50%); }
}

@media (min-width: 992px) and (max-width: 1359px) {
  .sguide { grid-template-columns: 232px minmax(0, 1fr); column-gap: 40px; }
}

/* Phone and tablet. */
@media (max-width: 991px) {
  .sguide { display: block; --sguide-top: 69px; --sguide-anchor: 154px; }
  .sguide-side { z-index: 30; max-height: none; margin: 0 calc(-1 * var(--sguide-bleed-right, 0px)) 0 calc(-1 * var(--sguide-bleed-left, 0px)); background: #fff; }
  .sguide-bar { position: relative; z-index: 2; display: flex; gap: 8px; padding: 8px var(--sguide-bleed-right, 0px) 8px var(--sguide-bleed-left, 0px); border-bottom: 1px solid var(--sguide-line); background: #fff; }
  .sguide-bar-toggle { display: flex; flex: 1; align-items: center; gap: 10px; min-width: 0; height: 52px; padding: 0 12px; border: 1px solid var(--sguide-edge); border-radius: 4px; background: #fff; text-align: left; cursor: pointer; }
  .sguide-bar-toggle svg { flex: none; color: var(--sguide-grey); }
  .sguide-bar-toggle[aria-expanded="true"], .sguide-bar-search[aria-expanded="true"] { border-color: var(--sguide-accent); }
  .sguide-bar-toggle[aria-expanded="true"] > svg:last-child { transform: rotate(180deg); }
  .sguide-bar-label { display: flex; flex: 1; flex-direction: column; justify-content: center; min-width: 0; }
  /* A section name takes two lines when it must; with a sub-heading below it, one. */
  .sguide-bar-name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; font-size: 15px; font-weight: 600; line-height: 19px; }
  .sguide-bar-name[data-one] { display: block; text-overflow: ellipsis; white-space: nowrap; }
  .sguide-bar-sub { overflow: hidden; color: var(--sguide-grey); font-size: 13px; font-weight: 400; line-height: 17px; text-overflow: ellipsis; white-space: nowrap; }
  .sguide-bar-search { position: relative; display: grid; flex: none; place-items: center; width: 52px; height: 52px; padding: 0; border: 1px solid var(--sguide-edge); border-radius: 4px; background: #fff; cursor: pointer; }
  .sguide-bar-search[data-on]::after { content: ""; position: absolute; top: 9px; right: 9px; width: 8px; height: 8px; border-radius: 50%; background: var(--sguide-accent); }
  .sguide-index { position: absolute; left: 0; right: 0; top: 100%; z-index: 1; display: none; max-height: calc(100vh - 138px); max-height: calc(100dvh - 138px); padding: 12px var(--sguide-bleed-right, 0px) 12px var(--sguide-bleed-left, 0px); border-bottom: 1px solid var(--sguide-line); background: #fff; box-shadow: 0 16px 32px rgba(8, 8, 8, 0.14); }
  .sguide-side[data-open] .sguide-index { display: flex; }
  /* The section control opens the sections. The search control opens the search and the filters. */
  .sguide-side[data-open="sections"] .sguide-tools, .sguide-side[data-open="search"]:not([data-filtered]) .sguide-nav { display: none; }
  .sguide-scrim { position: fixed; inset: 0; z-index: 29; display: block; background: rgba(8, 8, 8, 0.4); touch-action: none; }
  .sguide-search input { font-size: 16px; }
  .sguide-search-clear { right: 0; top: 0; width: 44px; height: 44px; }
  .sguide-filter { min-height: 44px; font-size: 15px; }
  .sguide-btn.sguide-show { display: inline-flex; height: 44px; margin-top: 10px; }
  .sguide-nav { margin-top: 12px; overscroll-behavior: contain; }
  .sguide-side[data-open="sections"] .sguide-nav { margin-top: 0; }
  .sguide-markdown { padding-left: 12px; font-size: 15px; }
  .sguide-markdown-actions { margin-left: -8px; }
  .sguide-markdown button, .sguide-markdown a { min-height: 44px; }
  .sguide-toc-link { min-height: 48px; padding: 10px 12px 10px 15px; font-size: 16px; }
  .sguide-toc-sub .sguide-toc-link { min-height: 44px; padding: 8px 12px 8px 29px; font-size: 15px; }
  .sguide-btn { height: 44px; font-size: 15px; }

  .sguide-doc { max-width: 680px; margin-top: 24px; }
  .sguide-doc > * { max-width: none; }
  .sguide-section:not([data-first]) { margin-top: 73px; }
  .sguide-section:not([data-first])::before { top: -37px; }
  .sguide-block { display: flow-root; }
  .sguide-block[data-target]::after { left: -12px; }
  .sguide-block > .sguide-link { float: right; justify-content: flex-end; width: 44px; height: 44px; margin: -9px 0 0 4px; padding-right: 3px; }
  .sguide-block[data-tagged] > .sguide-link { margin-bottom: -9px; }
  .sguide-block > .sguide-tags { margin: 0 0 4px; }
  .sguide-item[data-tagged], .sguide-para[data-tagged] { margin-top: 16px; }
  .sguide-item[data-tagged]:first-child { margin-top: 4px; }
  .sguide-head > .sguide-link { position: absolute; right: 0; top: -9px; float: none; margin: 0; }
  .sguide-head h2, .sguide-head h3, .sguide-head h4 { padding-right: 48px; }
  .sguide-head h2 { font-size: 26px; }
  .sguide[data-filtered] .sguide-head-2 h2 { font-size: 20px; }
  .sguide-head h3 { font-size: 19px; }
  .sguide-head-2 > .sguide-link { top: -6px; }
  .sguide-head-3 { margin-top: 32px; }
  .sguide-item { margin-bottom: 10px; padding-left: 18px; }
  .sguide-item::before { left: 5px; }
  .sguide-body ul, .sguide-body ol { padding-left: 18px; }
  .sguide-note > .sguide-link { position: absolute; right: 2px; top: 10px; z-index: 1; float: none; margin: 0; }
  .sguide-note-box { padding-right: 46px; }
  .sguide-note-text[data-clamped] { -webkit-line-clamp: 3; }
  .sguide-note-toggle { min-width: 44px; min-height: 44px; margin: -4px 0 -12px -6px; }
  .sguide-update-head { grid-template-columns: minmax(0, 1fr) 16px; row-gap: 2px; padding: 12px 0; }
  .sguide-update-date { grid-row: 1; }
  .sguide-update-title { grid-column: 1; grid-row: 2; }
  .sguide-update-head > svg { grid-column: 2; grid-row: 1 / span 2; align-self: center; margin: 0; }
  .sguide-update-text { padding: 0 32px 16px 0; }
  .sguide-update > .sguide-link { display: none; }
  .sguide-updates-more { min-height: 44px; }
  .sguide-copied { right: calc(100% + 2px); bottom: auto; top: 50%; transform: translateY(-50%); }
}

@media (max-width: 479px) {
  .sguide-bar-toggle > svg:first-child { display: none; }
}

@media (prefers-reduced-motion: no-preference) {
  .sguide-link, .sguide-toc-link, .sguide-filter, .sguide-btn, .sguide-search input { transition: background-color 0.12s ease, color 0.12s ease, border-color 0.12s ease, opacity 0.12s ease; }
}
@media (prefers-reduced-motion: reduce) {
  .sguide-loading .sguide-skel { animation: none; }
}
`;

const ICONS = {
  search: 'M7 12.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11ZM14.5 14.5l-3.6-3.6',
  close: 'M3.5 3.5l9 9M12.5 3.5l-9 9',
  link: 'M6.8 9.2a3 3 0 0 0 4.3 0l2.1-2.1a3 3 0 0 0-4.3-4.3l-.9.9M9.2 6.8a3 3 0 0 0-4.3 0L2.8 8.9a3 3 0 0 0 4.3 4.3l.9-.9',
  copy: 'M6 5.5h7.5V14H6ZM10 5.5V2H2.5v8.5H6',
  check: 'M3 8.5l3.2 3.2L13 4.8',
  chevron: 'M3.5 6 8 10.5 12.5 6',
  list: 'M2.5 4h11M2.5 8h11M2.5 12h7',
  info: 'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM8 7.3V11M8 5v.1',
  checked: 'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM5.3 8.2l1.9 1.9 3.5-3.7',
} as const;

function Icon({ name, size = 16 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={ICONS[name]} />
    </svg>
  );
}

// useLayoutEffect warns in a server render; the effects that use it only run in a browser.
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const excerpt = (text: string, max = 64) => (text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text);

/** Moves keyboard and screen reader focus to an element that is not a control. */
function focusQuietly(element: HTMLElement) {
  if (!element.hasAttribute('tabindex')) {
    element.setAttribute('tabindex', '-1');
    element.addEventListener('blur', () => element.removeAttribute('tabindex'), { once: true });
  }
  element.focus({ preventScroll: true });
}

function legacyCopy(host: HTMLElement, text: string): boolean {
  const field = host.ownerDocument.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
  host.appendChild(field);
  field.select();
  let ok = false;
  try {
    ok = host.ownerDocument.execCommand('copy');
  } catch {
    ok = false;
  }
  field.remove();
  return ok;
}

interface CopyState {
  id: string;
  ok: boolean;
}

interface CopyLinkProps {
  id: string;
  label: string;
  copied: CopyState | null;
  onCopy: (id: string) => void;
}

function CopyLink({ id, label, copied, onCopy }: CopyLinkProps) {
  const done = copied?.id === id ? copied : null;
  return (
    <button type="button" className="sguide-link" aria-label={label} title="Copy link" data-copied={done ? '' : undefined} onClick={() => onCopy(id)}>
      <Icon name={done?.ok ? 'check' : 'link'} />
      {done ? (
        <span className="sguide-copied" aria-hidden="true">
          {done.ok ? 'Link copied' : 'Link is in the address bar'}
        </span>
      ) : null}
    </button>
  );
}

/** The tags of a rule, and the label of the row that a link points to. */
function RuleTags({ block, showTags, linked }: { block: PreparedBlock; showTags: boolean; linked?: string }) {
  const level = showTags ? block.level : null;
  const validator = showTags && block.validator;
  if (!level && !validator && !linked) return null;
  return (
    <span className="sguide-tags">
      {level ? (
        <span className={`sguide-tag sguide-tag-${level.toLowerCase()}`}>
          <span className="sguide-dot" aria-hidden="true" />
          {level}
        </span>
      ) : null}
      {validator ? (
        <span className="sguide-tag sguide-tag-validator" role="img" aria-label={VALIDATOR_NAME} title={VALIDATOR_NAME}>
          <Icon name="checked" size={13} />
          Validator
        </span>
      ) : null}
      {linked ? <span className="sguide-tag sguide-tag-linked">{linked}</span> : null}
    </span>
  );
}

/** The newest updates stay in view. The older ones open with one control, so the list does not grow with each update. */
const UPDATES_IN_VIEW = 3;

interface UpdatesProps {
  items: PreparedUpdate[];
  shows: (id: string) => boolean;
  filtered: boolean;
  terms: string[];
  targetId: string | null;
  pickedId: string | null;
  copied: CopyState | null;
  openNotes: ReadonlySet<string>;
  onCopy: (id: string) => void;
  onToggleNote: (id: string) => void;
}

function Updates({ items, shows, filtered, terms, targetId, pickedId, copied, openNotes, onCopy, onToggleNote }: UpdatesProps) {
  const [all, setAll] = useState(false);
  const titleId = useId();
  const marked = (html: string) => ({ __html: terms.length > 0 ? highlightHtml(html, terms) : html });
  const older = items.length - UPDATES_IN_VIEW;
  const showAll = all || filtered || items.slice(UPDATES_IN_VIEW).some((item) => item.id === targetId);
  return (
    <div className="sguide-updates" hidden={!items.some((item) => shows(item.id))}>
      <p className="sguide-updates-title" id={titleId}>
        Recent updates
      </p>
      <ul className="sguide-updates-list" role="list" aria-labelledby={titleId}>
        {items.map((item, index) => {
          const on = targetId === item.id;
          // A linked update and an update in search results show in full.
          const forced = on || terms.length > 0;
          const head = (
            <>
              <time className="sguide-update-date" dateTime={item.isoDate}>
                {item.date}
              </time>
              <span className="sguide-update-title sguide-body" data-colon={item.colon ? '' : undefined} dangerouslySetInnerHTML={marked(item.titleHtml)} />
            </>
          );
          return (
            <li key={item.id} id={item.id} className="sguide-block sguide-update" data-block="" data-tagged={on ? '' : undefined} data-active={pickedId === item.id ? '' : undefined} hidden={!shows(item.id) || (index >= UPDATES_IN_VIEW && !showAll)} {...(on ? { 'data-target': '', 'aria-current': 'true' as const } : {})}>
              <CopyLink id={item.id} label={`Copy link to update: ${item.date}`} copied={copied} onCopy={onCopy} />
              <RuleTags block={item} showTags={false} linked={on ? 'Linked update' : undefined} />
              {item.restHtml ? (
                // Native details: the browser's find reaches the closed text and opens it.
                <details
                  className="sguide-update-row"
                  open={forced || openNotes.has(item.id)}
                  data-forced={forced ? '' : undefined}
                  onToggle={(event) => {
                    if (!forced && event.currentTarget.open !== openNotes.has(item.id)) onToggleNote(item.id);
                  }}
                >
                  <summary
                    className="sguide-update-head"
                    onClick={(event) => {
                      // Keep a forced row open, but let a link in the headline work.
                      if (forced && !(event.target as Element).closest('a')) event.preventDefault();
                    }}
                  >
                    {head}
                    <Icon name="chevron" />
                  </summary>
                  <div className="sguide-update-text sguide-body" dangerouslySetInnerHTML={marked(item.restHtml)} />
                </details>
              ) : (
                <div className="sguide-update-row">
                  <div className="sguide-update-head">{head}</div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {older > 0 && !filtered ? (
        <button type="button" className="sguide-note-toggle sguide-updates-more" aria-expanded={showAll} onClick={() => setAll(!showAll)}>
          {showAll ? 'Show fewer updates' : `Show ${plural(older, 'earlier update')}`}
          <Icon name="chevron" size={14} />
        </button>
      ) : null}
    </div>
  );
}

interface SectionViewProps {
  section: PreparedSection;
  /** Null when no filter is on. */
  visible: Set<string> | null;
  shown: boolean;
  first: boolean;
  terms: string[];
  targetId: string | null;
  /** The row that the reader tapped or clicked last: its copy link control stays in view. */
  pickedId: string | null;
  copied: CopyState | null;
  openNotes: ReadonlySet<string>;
  showTags: boolean;
  onCopy: (id: string) => void;
  onToggleNote: (id: string) => void;
}

const SectionView = memo(function SectionView({ section, visible, shown, first, terms, targetId, pickedId, copied, openNotes, showTags, onCopy, onToggleNote }: SectionViewProps) {
  const shows = (id: string) => visible === null || visible.has(id);
  const marked = (block: PreparedBlock) => ({ __html: terms.length > 0 ? highlightHtml(block.html, terms) : block.html });
  const target = (on: boolean) => (on ? { 'data-target': '', 'aria-current': 'true' as const } : {});
  const picked = (block: PreparedBlock) => (pickedId === block.id ? '' : undefined);
  const tagged = (block: PreparedBlock) => ((showTags && (block.level || block.validator)) || targetId === block.id ? '' : undefined);
  const linked = (block: PreparedBlock, label: string) => (targetId === block.id ? label : undefined);
  const titleId = section.titleId ?? `${section.id}-title`;

  const renderNode = (node: PreparedNode, index: number) => {
    if (node.type === 'heading') {
      const Tag = `h${node.level}` as 'h2' | 'h3' | 'h4';
      const isTitle = node.block.id === section.titleId;
      const on = targetId === node.block.id;
      return (
        <div key={node.block.id} className={`sguide-block sguide-head sguide-head-${node.level}`} hidden={!shows(node.block.id)} {...target(on)}>
          <Tag id={node.block.id} dangerouslySetInnerHTML={marked(node.block)} />
          <CopyLink id={isTitle ? section.id : node.block.id} label={`Copy link to ${isTitle ? 'section' : 'heading'}: ${node.block.text}`} copied={copied} onCopy={onCopy} />
        </div>
      );
    }
    if (node.type === 'list') {
      const List = node.ordered ? 'ol' : 'ul';
      return (
        <List key={`${node.items[0].id}-list-${index}`} className="sguide-list" role="list" hidden={!node.items.some((item) => shows(item.id))}>
          {node.items.map((item) => (
            <li key={item.id} id={item.id} className="sguide-block sguide-item" data-block="" data-n={item.number} data-tagged={tagged(item)} data-active={picked(item)} hidden={!shows(item.id)} {...target(targetId === item.id)}>
              <CopyLink id={item.id} label={`Copy link to rule: ${excerpt(item.text)}`} copied={copied} onCopy={onCopy} />
              <RuleTags block={item} showTags={showTags} linked={linked(item, 'Linked rule')} />
              <div className="sguide-body" dangerouslySetInnerHTML={marked(item)} />
            </li>
          ))}
        </List>
      );
    }
    if (node.type === 'updates') {
      return (
        <Updates key={`${node.items[0].id}-updates`} items={node.items} shows={shows} filtered={visible !== null} terms={terms} targetId={targetId} pickedId={pickedId} copied={copied} openNotes={openNotes} onCopy={onCopy} onToggleNote={onToggleNote} />
      );
    }
    const { block } = node;
    if (node.type === 'paragraph') {
      return (
        <div key={block.id} id={block.id} className="sguide-block sguide-para" data-block="" data-tagged={tagged(block)} data-active={picked(block)} hidden={!shows(block.id)} {...target(targetId === block.id)}>
          <CopyLink id={block.id} label={`Copy link to: ${excerpt(block.text)}`} copied={copied} onCopy={onCopy} />
          <RuleTags block={block} showTags={showTags} linked={linked(block, 'Linked paragraph')} />
          <p className="sguide-body" dangerouslySetInnerHTML={marked(block)} />
        </div>
      );
    }
    // A linked note and a note in search results show in full, so the toggle has no effect there.
    const forced = targetId === block.id || terms.length > 0;
    const open = !node.collapsible || forced || openNotes.has(block.id);
    return (
      <div key={block.id} id={block.id} className="sguide-block sguide-note" data-block="" data-tagged={targetId === block.id ? '' : undefined} data-active={picked(block)} hidden={!shows(block.id)} {...target(targetId === block.id)}>
        <CopyLink id={block.id} label={`Copy link to note: ${excerpt(block.text)}`} copied={copied} onCopy={onCopy} />
        <RuleTags block={block} showTags={false} linked={linked(block, 'Linked note')} />
        <div className="sguide-note-box" role="note">
          <Icon name="info" />
          <div className="sguide-note-main">
            <div id={`${block.id}-text`} className="sguide-body sguide-note-text" data-clamped={open ? undefined : ''} dangerouslySetInnerHTML={marked(block)} />
            {node.collapsible && !forced ? (
              <button type="button" className="sguide-note-toggle" aria-expanded={open} aria-controls={`${block.id}-text`} onClick={() => onToggleNote(block.id)}>
                {open ? 'Show less' : 'Show full note'}
                <Icon name="chevron" size={14} />
              </button>
            ) : null}
          </div>
        </div>
      </div>
    );
  };

  return (
    <section id={section.id} className="sguide-section" aria-labelledby={titleId} hidden={!shown} data-first={first ? '' : undefined}>
      {section.titleId === null ? (
        <div className="sguide-block sguide-head sguide-head-2">
          <h2 id={titleId}>{section.name}</h2>
          <CopyLink id={section.id} label={`Copy link to section: ${section.name}`} copied={copied} onCopy={onCopy} />
        </div>
      ) : null}
      {section.nodes.map(renderNode)}
    </section>
  );
});

function Skeleton() {
  const bar = (width: string, height = 14) => <span className="sguide-skel" style={{ width, height }} />;
  return (
    <>
      <div className="sguide-side" aria-hidden="true">
        <div className="sguide-bar">{bar('100%', 52)}</div>
        <div className="sguide-index">
          {bar('100%', 44)}
          {bar('70%', 32)}
          <div style={{ marginTop: 28 }}>
            {['46%', '60%', '58%', '74%', '24%', '50%', '64%', '66%', '88%', '92%', '70%', '86%', '96%'].map((width, index) => (
              <span key={index} className="sguide-skel" style={{ width, height: 14, marginTop: index ? 20 : 0 }} />
            ))}
          </div>
        </div>
      </div>
      <div className="sguide-doc" aria-hidden="true">
        <div style={{ maxWidth: 'var(--sguide-measure)' }}>
          {bar('38%', 38)}
          <div style={{ marginTop: 24 }}>
            {bar('100%', 92)}
            {bar('100%', 92)}
          </div>
          {[0, 1, 2, 3].map((group) => (
            <div key={group} style={{ marginTop: 40 }}>
              {bar('30%', 22)}
              {bar('96%')}
              {bar('90%')}
              {bar('94%')}
              {bar('58%')}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

interface Jump {
  id: string;
  focus: boolean;
  /** Back and Forward restore the scroll position: only scroll when the target is out of view. */
  settle: boolean;
  seq: number;
}

interface GoOptions {
  push?: boolean;
  focus?: boolean;
  settle?: boolean;
  mark?: boolean;
}

interface FilterChange {
  query?: string;
  required?: boolean;
  validator?: boolean;
}

const FILTER_SCOPES = {
  both: 'marked Required that the Validator checks',
  required: 'marked Required',
  validator: 'that the Validator checks',
} as const;

type Panel = 'closed' | 'sections' | 'search';

export function SubmissionGuidelines({
  apiBase = DEFAULT_GUIDELINES_API_BASE,
  defaultSection = '',
  syncUrlHash = true,
  initialDocument,
  showRuleTags = true,
  agentTools = true,
}: SubmissionGuidelinesProps) {
  const [doc, setDoc] = useState<GuidelinesDocument | null>(initialDocument ?? null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Sanitized and grouped one time per document, not per keystroke.
  const prepared = useMemo<PreparedGuidelines | null>(() => (doc ? prepareGuidelines(doc) : null), [doc]);

  const [query, setQuery] = useState('');
  const [wantRequired, setWantRequired] = useState(false);
  const [wantValidator, setWantValidator] = useState(false);
  const required = showRuleTags && wantRequired;
  const validator = showRuleTags && wantValidator;
  const terms = useMemo(() => searchTerms(query), [query]);
  const filterActive = terms.length > 0 || required || validator;
  const result = useMemo<GuidelineFilterResult | null>(
    () => (prepared && filterActive ? filterGuidelines(prepared, { terms, required, validator }) : null),
    [prepared, filterActive, terms, required, validator],
  );

  const [activeId, setActiveId] = useState<string>(() => {
    const sections = initialDocument?.sections ?? [];
    return sections.find((s) => s.id === defaultSection)?.id ?? sections[0]?.id ?? '';
  });
  const [activeSub, setActiveSub] = useState<string | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [openNotes, setOpenNotes] = useState<ReadonlySet<string>>(() => new Set<string>());
  // Phone and tablet: the section control opens the sections, the search control opens the search and the filters.
  const [panel, setPanel] = useState<Panel>('closed');
  const panelOpen = panel !== 'closed';
  const [copied, setCopied] = useState<CopyState | null>(null);
  const [markdownCopy, setMarkdownCopy] = useState<'busy' | 'ok' | 'failed' | null>(null);
  const [jump, setJump] = useState<Jump | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const sideRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  // Scroll position right after a jump. The scroll spy leaves the hash alone until the reader scrolls.
  const hold = useRef<{ y: number; section: string; sub?: string | null } | null>(null);
  // The reader has scrolled, typed or pressed. Before that, the scroll spy does not write the URL hash.
  const interacted = useRef(false);
  const handledHash = useRef<string | null>(null);
  const arrived = useRef(false);
  const restore = useRef<{ id: string; top: number } | null>(null);
  const focusSearch = useRef(false);
  const copyTimer = useRef(0);
  const markdownTimer = useRef(0);
  const docRef = useRef(doc);
  docRef.current = doc;
  const remeasure = useRef<() => void>(() => undefined);
  const latest = useRef({ prepared, result, query, wantRequired, wantValidator, filterActive });
  latest.current = { prepared, result, query, wantRequired, wantValidator, filterActive };
  const baseId = useId();
  const panelId = `${baseId}-index`;
  const searchId = `${baseId}-search`;

  // The window the component is rendered in. In the Designer the script runs in the
  // outer window while the component renders inside the canvas iframe.
  const ownView = useCallback(() => rootRef.current?.ownerDocument.defaultView ?? window, []);
  // Rules render inside the component's shadow root, which document.getElementById cannot see.
  const findById = useCallback((id: string) => rootRef.current?.querySelector<HTMLElement>(`[id="${id.replace(/["\\]/g, '\\$&')}"]`) ?? null, []);
  const isCompact = useCallback(() => ownView().matchMedia?.(COMPACT_QUERY).matches ?? false, [ownView]);
  /** Distance from the viewport top to the first line that the fixed nav and the sticky bar leave free. */
  const anchorOffset = useCallback(
    () => (isCompact() ? NAV_HEIGHT_COMPACT + (barRef.current?.offsetHeight ?? 69) + 16 : NAV_HEIGHT + 24),
    [isCompact],
  );

  useEffect(() => {
    if (initialDocument) return;
    let cancelled = false;
    fetchGuidelines(apiBase)
      .then((loaded) => {
        if (cancelled) return;
        setDoc(loaded);
        setActiveId(loaded.sections.find((s) => s.id === defaultSection)?.id ?? loaded.sections[0]?.id ?? '');
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
    // defaultSection only sets the first index mark; a change of it must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase, initialDocument, attempt]);

  // WebMCP: an agent in the visitor's browser can search and read the rules. The tools register before
  // the rules arrive, because an agent can ask as soon as the page opens.
  useEffect(() => {
    // In the Designer the script runs outside the canvas: the tools would belong to the Designer page.
    if (!agentTools || ownView() !== window) return undefined;
    const controller = new AbortController();
    const report = (event: string, info: Record<string, unknown>) => {
      try {
        emitTemplateComponentEvent('guidelines-agent-tools', event, info);
      } catch {
        // Analytics must not break the page.
      }
    };
    const { api, registered } = registerMarketplaceAgentTools(
      createGuidelinesAgentTools({
        apiBase,
        pageUrl: `${window.location.origin}${window.location.pathname}`,
        loadDocument: async () => docRef.current ?? fetchGuidelines(apiBase),
        onToolCall: (info) => report('tool_call', info),
      }),
      controller.signal,
    );
    if (registered > 0) report('registered', { api, tool_count: registered });
    return () => controller.abort();
  }, [agentTools, apiBase, ownView]);

  /** Brings a section, heading or rule into view below the fixed nav. A rule keeps some context above it. */
  const align = useCallback(
    (id: string, focus: boolean, keepTop?: number) => {
      const view = ownView();
      const element = findById(id);
      if (!element) return;
      const kind = element.tagName === 'SECTION' ? 'section' : /^H[2-6]$/.test(element.tagName) ? 'heading' : 'block';
      const box = kind === 'heading' ? element.closest<HTMLElement>('.sguide-block') ?? element : element;
      const lead = kind === 'block' ? Math.round(Math.max(56, Math.min(132, view.innerHeight * 0.14))) : 0;
      const top = keepTop ?? anchorOffset() + lead;
      view.scrollTo({ top: Math.max(0, Math.round(view.scrollY + box.getBoundingClientRect().top - top)), behavior: 'instant' });
      const data = latest.current.prepared;
      // The sub-heading that a rule sits under: the spy line is above the rule while the lead is in view.
      let sub: string | null | undefined;
      if (kind !== 'section') {
        sub = null;
        for (const heading of element.closest('.sguide-section')?.querySelectorAll<HTMLElement>('h3') ?? []) {
          if (heading !== element && !(heading.compareDocumentPosition(element) & 4)) break;
          sub = heading.id;
        }
      }
      hold.current = { y: Math.round(view.scrollY), section: data?.sectionIds.has(id) ? id : data?.sectionOfBlock.get(id) ?? '', sub };
      if (focus) focusQuietly(kind === 'section' ? element.querySelector<HTMLElement>('h2') ?? element : element);
      remeasure.current();
    },
    [anchorOffset, findById, ownView],
  );

  const firstResultInView = useCallback(() => {
    const root = rootRef.current;
    if (!root) return null;
    const offset = anchorOffset();
    for (const element of root.querySelectorAll<HTMLElement>('.sguide-doc [data-block]')) {
      const box = element.getBoundingClientRect();
      if (box.height > 0 && box.bottom > offset + 8) return { id: element.id, top: box.top };
    }
    return null;
  }, [anchorOffset]);

  /** One place for filter changes: when the filter goes off, the result in view keeps its place. */
  const changeFilter = useCallback(
    (next: FilterChange) => {
      const now = latest.current;
      const nextQuery = next.query ?? now.query;
      const nextRequired = next.required ?? now.wantRequired;
      const nextValidator = next.validator ?? now.wantValidator;
      const stays = searchTerms(nextQuery).length > 0 || (showRuleTags && (nextRequired || nextValidator));
      restore.current = now.filterActive && !stays ? firstResultInView() : null;
      setQuery(nextQuery);
      setWantRequired(nextRequired);
      setWantValidator(nextValidator);
    },
    [firstResultInView, showRuleTags],
  );
  const clearFilter = useCallback(() => changeFilter({ query: '', required: false, validator: false }), [changeFilter]);

  /** Goes to a section or a block by id. False when the id is not in the guidelines. */
  const go = useCallback(
    (id: string, options: GoOptions = {}) => {
      const data = latest.current.prepared;
      if (!data) return false;
      const sectionId = data.sectionIds.has(id) ? id : data.sectionOfBlock.get(id);
      if (!sectionId) return false;
      // A target that the filter hides: show the full document again.
      const shown = latest.current.result;
      if (shown && !(id === sectionId ? shown.perSection.has(id) : shown.visible.has(id))) {
        restore.current = null;
        setQuery('');
        setWantRequired(false);
        setWantValidator(false);
      }
      // A section arrives at the top of the view and needs no mark. A rule or a sub-heading keeps its mark until the next jump.
      setTargetId(options.mark === false || id === sectionId ? null : id);
      setActiveId(sectionId);
      setActiveSub(data.sections.some((s) => s.subheadings.some((sub) => sub.id === id)) ? id : null);
      setPanel('closed');
      if (options.push && syncUrlHash) {
        const view = ownView();
        const next = `#${id}`;
        if (view.location.hash !== next) view.history.pushState(null, '', next);
        handledHash.current = next;
      }
      setJump((previous) => ({ id, focus: options.focus ?? false, settle: options.settle ?? false, seq: (previous?.seq ?? 0) + 1 }));
      return true;
    },
    [ownView, syncUrlHash],
  );

  // Runs after the render that a jump needs (a cleared filter, an opened note), then scrolls.
  useIsoLayoutEffect(() => {
    if (!jump) return undefined;
    if (!jump.settle) {
      align(jump.id, jump.focus);
      return undefined;
    }
    const view = ownView();
    let frames = 2;
    let frame = view.requestAnimationFrame(function settle() {
      frames -= 1;
      if (frames > 0) {
        frame = view.requestAnimationFrame(settle);
        return;
      }
      const element = findById(jump.id);
      if (!element) return;
      const box = element.getBoundingClientRect();
      const offset = anchorOffset();
      const inView = element.tagName === 'SECTION' ? box.top < view.innerHeight - 120 && box.bottom > offset + 80 : box.top >= offset - 4 && box.top < view.innerHeight - 80;
      if (inView) {
        const data = latest.current.prepared;
        hold.current = { y: Math.round(view.scrollY), section: data?.sectionIds.has(jump.id) ? jump.id : data?.sectionOfBlock.get(jump.id) ?? '' };
        remeasure.current();
      } else {
        align(jump.id, false);
      }
    });
    return () => view.cancelAnimationFrame(frame);
  }, [jump]);

  // First arrival: a link to a section or a rule, or the default section.
  useEffect(() => {
    if (!prepared || arrived.current) return;
    arrived.current = true;
    const view = ownView();
    const id = syncUrlHash ? hashId(view.location.hash) : '';
    handledHash.current = syncUrlHash ? view.location.hash : null;
    if (id && go(id, { focus: true })) {
      // Late fonts and images can move the target after the first layout, and the browser can move the scroll with them.
      const again = () => {
        if (!interacted.current) align(id, false);
      };
      if (view.document.fonts && view.document.fonts.status !== 'loaded') void view.document.fonts.ready.then(again);
      if (view.document.readyState !== 'complete') view.addEventListener('load', again, { once: true });
      return;
    }
    if (prepared.sections.findIndex((s) => s.id === defaultSection) > 0) go(defaultSection, { mark: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prepared]);

  // Back, Forward, a hash typed in the address bar, and links from outside the component.
  useEffect(() => {
    if (!prepared || !syncUrlHash) return undefined;
    const view = ownView();
    const onHash = () => {
      const hash = view.location.hash;
      if (hash === handledHash.current) return;
      handledHash.current = hash;
      const id = hashId(hash);
      if (!id) {
        setTargetId(null);
        return;
      }
      go(id, { settle: true });
    };
    view.addEventListener('hashchange', onHash);
    view.addEventListener('popstate', onHash);
    return () => {
      view.removeEventListener('hashchange', onHash);
      view.removeEventListener('popstate', onHash);
    };
  }, [go, ownView, prepared, syncUrlHash]);

  // Scroll spy: the section and sub-heading in view, the URL hash, and the room beside the phone bar.
  useEffect(() => {
    if (!prepared) return undefined;
    const view = ownView();
    const root = rootRef.current;
    if (!root) return undefined;
    let frame = 0;
    let bleed = '';
    const measure = (fromScroll: boolean) => {
      frame = 0;
      const rootBox = root.getBoundingClientRect();
      // The phone bar runs to the edges of the page when the page gutters are small.
      const left = Math.max(0, Math.round(rootBox.left));
      const right = Math.max(0, Math.round(view.document.documentElement.clientWidth - rootBox.right));
      const nextBleed = left <= 48 && right <= 48 ? `${left}px ${right}px` : '0px 0px';
      if (nextBleed !== bleed) {
        bleed = nextBleed;
        const [bleedLeft, bleedRight] = nextBleed.split(' ');
        root.style.setProperty('--sguide-bleed-left', bleedLeft);
        root.style.setProperty('--sguide-bleed-right', bleedRight);
      }
      const line = anchorOffset() + 72;
      if (rootBox.bottom <= line || rootBox.top >= view.innerHeight) return;
      const sections = root.querySelectorAll<HTMLElement>('.sguide-section:not([hidden])');
      let current: HTMLElement | null = sections[0] ?? null;
      for (const section of sections) {
        if (section.getBoundingClientRect().top <= line) current = section;
        else break;
      }
      if (!current) return;
      let sub: string | null = null;
      for (const heading of current.querySelectorAll<HTMLElement>('h3')) {
        const box = heading.getBoundingClientRect();
        if (box.height === 0) continue;
        if (box.top <= line + 24) sub = heading.id;
        else break;
      }
      const held = hold.current;
      const holding = held !== null && Math.abs(view.scrollY - held.y) < 4;
      if (holding && held.section !== current.id) return;
      setActiveId(current.id);
      setActiveSub(holding && held.sub !== undefined ? held.sub : sub);
      if (!fromScroll || holding) return;
      hold.current = null;
      if (!syncUrlHash || !interacted.current || latest.current.filterActive || rootBox.top > line) return;
      const at = hashId(view.location.hash);
      const atSection = prepared.sectionIds.has(at) ? at : prepared.sectionOfBlock.get(at);
      if (atSection === current.id) return;
      const next = `#${current.id}`;
      // replaceState: the reader's position stays linkable and Back still goes to the last jump.
      view.history.replaceState(view.history.state, '', next);
      handledHash.current = next;
    };
    const onScroll = () => {
      if (!frame) frame = view.requestAnimationFrame(() => measure(true));
    };
    const onResize = () => measure(false);
    const onIntent = () => {
      interacted.current = true;
    };
    const intents = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
    remeasure.current = onResize;
    view.addEventListener('scroll', onScroll, { passive: true });
    view.addEventListener('resize', onResize);
    for (const type of intents) view.addEventListener(type, onIntent, { passive: true, capture: true });
    measure(false);
    return () => {
      remeasure.current = () => undefined;
      view.removeEventListener('scroll', onScroll);
      view.removeEventListener('resize', onResize);
      for (const type of intents) view.removeEventListener(type, onIntent, { capture: true });
      if (frame) view.cancelAnimationFrame(frame);
    };
  }, [anchorOffset, ownView, prepared, syncUrlHash]);

  // A new filter shows its results from the top. A cleared filter keeps the result in view in place.
  const filterKey = `${terms.join(' ')}|${required}|${validator}`;
  useIsoLayoutEffect(() => {
    const root = rootRef.current;
    if (!prepared || !root) return;
    const view = ownView();
    if (filterActive) {
      const docTop = root.querySelector<HTMLElement>('.sguide-doc')?.getBoundingClientRect().top ?? root.getBoundingClientRect().top;
      const top = sectionScrollTarget(docTop, view.scrollY, anchorOffset());
      if (top !== null) view.scrollTo({ top, behavior: 'instant' });
    } else if (restore.current) {
      align(restore.current.id, false, restore.current.top);
    }
    restore.current = null;
    // The index and the phone bar follow the sections that are shown now.
    hold.current = null;
    remeasure.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  // Phone panel: Escape, a tap outside and focus that leaves all close it.
  useEffect(() => {
    if (panel === 'closed') return undefined;
    const view = ownView();
    const side = sideRef.current;
    const outside = (event: Event) => {
      if (side && !event.composedPath().includes(side)) setPanel('closed');
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setPanel('closed');
      toggleRef.current?.focus();
    };
    view.document.addEventListener('pointerdown', outside, true);
    view.document.addEventListener('focusin', outside, true);
    view.document.addEventListener('keydown', onKey);
    // The panel is as tall as the viewport allows below a stuck bar: bring the bar there.
    const drop = (side?.getBoundingClientRect().top ?? 0) - NAV_HEIGHT_COMPACT;
    if (isCompact() && drop > 1) view.scrollBy({ top: drop, behavior: 'instant' });
    if (focusSearch.current) searchRef.current?.focus({ preventScroll: true });
    focusSearch.current = false;
    return () => {
      view.document.removeEventListener('pointerdown', outside, true);
      view.document.removeEventListener('focusin', outside, true);
      view.document.removeEventListener('keydown', onKey);
    };
  }, [isCompact, ownView, panel]);

  // Keeps the current entry in view inside the index when the index is longer than the viewport.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const current = nav.querySelectorAll<HTMLElement>('[aria-current]');
    const link = current[current.length - 1];
    if (!link) return;
    const frameBox = nav.getBoundingClientRect();
    const box = link.getBoundingClientRect();
    if (frameBox.height === 0) return;
    if (box.top < frameBox.top) nav.scrollTop -= frameBox.top - box.top + 8;
    else if (box.bottom > frameBox.bottom) nav.scrollTop += box.bottom - frameBox.bottom + 8;
  }, [activeId, activeSub, panel]);

  useEffect(
    () => () => {
      ownView().clearTimeout(copyTimer.current);
      ownView().clearTimeout(markdownTimer.current);
    },
    [ownView],
  );

  const copyMarkdown = useCallback(async () => {
    const view = ownView() as Window & typeof globalThis;
    view.clearTimeout(markdownTimer.current);
    setMarkdownCopy('busy');
    const text = fetchGuidelinesMarkdown(apiBase);
    let ok = false;
    try {
      // Safari only allows a copy that starts in the click, so the clipboard gets the promise, not the text.
      if (typeof view.ClipboardItem === 'function' && view.navigator.clipboard?.write) {
        const blob = text.then((value) => new Blob([value], { type: 'text/plain' }));
        await view.navigator.clipboard.write([new view.ClipboardItem({ 'text/plain': blob })]);
      } else {
        await view.navigator.clipboard.writeText(await text);
      }
      ok = true;
    } catch {
      const value = await text.catch(() => '');
      ok = Boolean(value && rootRef.current && legacyCopy(rootRef.current, value));
    }
    setMarkdownCopy(ok ? 'ok' : 'failed');
    markdownTimer.current = view.setTimeout(() => setMarkdownCopy(null), 2400);
  }, [apiBase, ownView]);

  const copyLink = useCallback(
    async (id: string) => {
      const view = ownView();
      const root = rootRef.current;
      const url = `${view.location.href.split('#')[0]}#${encodeURIComponent(id)}`;
      let ok = false;
      try {
        await view.navigator.clipboard.writeText(url);
        ok = true;
      } catch {
        ok = root ? legacyCopy(root, url) : false;
      }
      if (!ok && syncUrlHash) {
        // No clipboard: put the link where the reader can copy it by hand.
        view.history.replaceState(view.history.state, '', `#${encodeURIComponent(id)}`);
        handledHash.current = view.location.hash;
        setTargetId(id);
      }
      setCopied({ id, ok });
      view.clearTimeout(copyTimer.current);
      copyTimer.current = view.setTimeout(() => setCopied(null), 2400);
    },
    [ownView, syncUrlHash],
  );

  const toggleNote = useCallback((id: string) => {
    setOpenNotes((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const onSectionLink = (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    // The reader chose the entry: the heading arrives at the top of the view, with no mark.
    go(id, { push: true, focus: true, mark: false });
  };

  // Links in the CMS text that point to a rule or a section of this document.
  const onDocClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const element = event.target as Element;
    const anchor = element.closest('a[href^="#"]');
    const id = anchor ? hashId(anchor.getAttribute('href') ?? '') : '';
    if (id && go(id, { push: true, focus: true })) {
      event.preventDefault();
      return;
    }
    // A touch screen has no pointer to show the copy link control of a rule: a tap on the rule shows it.
    if (!element.closest('a, button')) setPickedId(element.closest('[data-block]')?.id ?? null);
  };

  const onSearchKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && query) {
      event.stopPropagation();
      changeFilter({ query: '' });
    } else if (event.key === 'Enter' && filterActive) {
      event.preventDefault();
      setPanel('closed');
      if (resultsRef.current) focusQuietly(resultsRef.current);
    }
  };

  if (!prepared) {
    if (failed) {
      return (
        <div className="sguide sguide-failed" ref={rootRef}>
          <style dangerouslySetInnerHTML={{ __html: STYLES }} />
          <div className="sguide-error" role="alert">
            <h2>The submission guidelines did not load</h2>
            <p>Check your connection, then try again.</p>
            <button
              type="button"
              className="sguide-btn sguide-btn-primary"
              onClick={() => {
                setFailed(false);
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="sguide sguide-loading" aria-busy="true" ref={rootRef}>
        <style dangerouslySetInnerHTML={{ __html: STYLES }} />
        <span className="sguide-vh" role="status">
          Loading the submission guidelines…
        </span>
        <noscript>
          <p className="sguide-noscript">
            The rules on this page load with JavaScript. <a href={guidelinesMarkdownUrl(apiBase)}>Read all the submission guidelines as Markdown</a>.
          </p>
        </noscript>
        <Skeleton />
      </div>
    );
  }

  const sections = prepared.sections;
  const active = sections.find((s) => s.id === activeId) ?? sections[0];
  const activeSubText = active?.subheadings.find((sub) => sub.id === activeSub)?.text;
  const total = result?.total ?? 0;
  const matchedSections = result?.perSection.size ?? 0;
  const firstShown = result ? sections.find((s) => result.perSection.has(s.id))?.id : sections[0]?.id;
  const cleanQuery = terms.length > 0 ? query.trim() : '';
  const scope = required && validator ? FILTER_SCOPES.both : required ? FILTER_SCOPES.required : validator ? FILTER_SCOPES.validator : '';
  const clearLabel = scope ? 'Clear filters' : 'Clear search';
  const status = !filterActive ? '' : total === 0 ? 'No results' : `${plural(total, 'result')} in ${plural(matchedSections, 'section')}`;

  return (
    <div className="sguide" ref={rootRef} data-guidelines-version={prepared.version} data-filtered={filterActive ? '' : undefined}>
      <style dangerouslySetInnerHTML={{ __html: STYLES }} />
      <div className="sguide-scrim" hidden={!panelOpen} onClick={() => setPanel('closed')} />
      <div className="sguide-side" ref={sideRef} data-open={panelOpen ? panel : undefined} data-filtered={filterActive ? '' : undefined}>
        <div className="sguide-bar" ref={barRef}>
          <button
            type="button"
            ref={toggleRef}
            className="sguide-bar-toggle"
            aria-expanded={panel === 'sections'}
            aria-controls={panelId}
            onClick={() => setPanel((now) => (now === 'sections' ? 'closed' : 'sections'))}
          >
            <Icon name="list" size={18} />
            <span className="sguide-vh">Sections. Current section: </span>
            <span className="sguide-bar-label">
              <span className="sguide-bar-name" data-one={activeSubText ? '' : undefined}>
                {active?.name}
              </span>
              {activeSubText ? <span className="sguide-bar-sub">{activeSubText}</span> : null}
            </span>
            <Icon name="chevron" size={18} />
          </button>
          <button
            type="button"
            className="sguide-bar-search"
            aria-label={filterActive ? `Search and filters. ${status}` : 'Search and filters'}
            aria-expanded={panel === 'search'}
            aria-controls={panelId}
            data-on={filterActive ? '' : undefined}
            onClick={() => {
              focusSearch.current = true;
              if (panel === 'search') searchRef.current?.focus();
              setPanel('search');
            }}
          >
            <Icon name="search" size={18} />
          </button>
        </div>
        <div className="sguide-index" id={panelId}>
          <div className="sguide-tools">
            <div className="sguide-search" role="search">
              <label className="sguide-vh" htmlFor={searchId}>
                Search the guidelines
              </label>
              <Icon name="search" />
              <input
                id={searchId}
                ref={searchRef}
                type="text"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                spellCheck={false}
                placeholder="Search the guidelines"
                value={query}
                onChange={(event) => changeFilter({ query: event.target.value })}
                onKeyDown={onSearchKey}
              />
              {query ? (
                <button
                  type="button"
                  className="sguide-search-clear"
                  aria-label="Clear search"
                  onClick={() => {
                    changeFilter({ query: '' });
                    searchRef.current?.focus();
                  }}
                >
                  <Icon name="close" size={14} />
                </button>
              ) : null}
            </div>
            {showRuleTags ? (
              <div className="sguide-filters" role="group" aria-labelledby={`${baseId}-filters`}>
                <p className="sguide-filters-title" id={`${baseId}-filters`}>
                  Show only
                </p>
                <button
                  type="button"
                  className="sguide-filter"
                  aria-pressed={required}
                  aria-label={`Required, ${plural(prepared.counts.required, 'rule')}`}
                  onClick={() => changeFilter({ required: !required })}
                >
                  <span className="sguide-box" aria-hidden="true">
                    <Icon name="check" size={10} />
                  </span>
                  <span className="sguide-filter-name">Required</span>
                  <span className="sguide-filter-count">{prepared.counts.required}</span>
                </button>
                <button
                  type="button"
                  className="sguide-filter"
                  aria-pressed={validator}
                  aria-label={`Validator: ${VALIDATOR_NAME}, ${plural(prepared.counts.validator, 'rule')}`}
                  title={VALIDATOR_NAME}
                  onClick={() => changeFilter({ validator: !validator })}
                >
                  <span className="sguide-box" aria-hidden="true">
                    <Icon name="check" size={10} />
                  </span>
                  <span className="sguide-filter-name">Validator</span>
                  <span className="sguide-filter-count">{prepared.counts.validator}</span>
                </button>
              </div>
            ) : null}
            <p className="sguide-status" role="status" aria-live="polite">
              {status ? <span>{status}</span> : null}
            </p>
            {filterActive && total > 0 ? (
              <button type="button" className="sguide-btn sguide-show" onClick={() => setPanel('closed')}>
                Show {plural(total, 'result')}
              </button>
            ) : null}
          </div>
          <nav className="sguide-nav" aria-label="Guideline sections" ref={navRef}>
            <ol className="sguide-toc">
              {sections.map((section) => {
                const count = result?.perSection.get(section.id) ?? 0;
                const current = section.id === active?.id && !(filterActive && total === 0);
                return (
                  <li key={section.id}>
                    <a
                      className="sguide-toc-link"
                      href={`#${section.id}`}
                      aria-current={current ? 'location' : undefined}
                      data-match={count > 0 ? '' : undefined}
                      onClick={(event) => onSectionLink(event, section.id)}
                    >
                      <span>{section.name}</span>
                      {count > 0 ? (
                        <span className="sguide-toc-count">
                          {count}
                          <span className="sguide-vh"> {count === 1 ? 'result' : 'results'}</span>
                        </span>
                      ) : null}
                    </a>
                    {current && !filterActive && section.subheadings.length > 0 ? (
                      <ol className="sguide-toc-sub">
                        {section.subheadings.map((sub) => (
                          <li key={sub.id}>
                            <a className="sguide-toc-link" href={`#${sub.id}`} aria-current={sub.id === activeSub ? 'location' : undefined} onClick={(event) => onSectionLink(event, sub.id)}>
                              <span>{sub.text}</span>
                            </a>
                          </li>
                        ))}
                      </ol>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </nav>
        </div>
      </div>
      <div className="sguide-doc" onClick={onDocClick}>
        {filterActive ? null : (
          <div className="sguide-markdown">
            <span>Working with an AI agent? Give it the guidelines.</span>
            <span className="sguide-markdown-actions">
              <button type="button" onClick={markdownCopy === 'busy' ? undefined : copyMarkdown} aria-disabled={markdownCopy === 'busy'}>
                <Icon name={markdownCopy === 'ok' ? 'check' : 'copy'} />
                {markdownCopy === 'ok' ? 'Copied' : markdownCopy === 'failed' ? 'Could not copy' : 'Copy as Markdown'}
              </button>
              <a href={guidelinesMarkdownUrl(apiBase)} target="_blank" rel="noopener noreferrer" type="text/markdown" aria-label="View as Markdown (opens in a new tab)">
                View as Markdown
              </a>
            </span>
          </div>
        )}
        {filterActive && total > 0 ? (
          <div className="sguide-results" ref={resultsRef}>
            <p>
              <strong>{cleanQuery ? plural(total, 'result') : plural(total, 'rule')}</strong>
              {cleanQuery ? ` for “${cleanQuery}”` : ''}
              {scope ? `${cleanQuery ? ' in rules' : ''} ${scope}` : ''}
            </p>
            <button type="button" className="sguide-btn" onClick={clearFilter}>
              {clearLabel}
            </button>
          </div>
        ) : null}
        {filterActive && total === 0 ? (
          <div className="sguide-empty" ref={resultsRef}>
            <h2>{cleanQuery ? `No results for “${cleanQuery}”` : 'No rules match these filters'}</h2>
            <p>{scope ? 'A filter is on. Clear the filters to search all the rules.' : `Try a different word. Search looks at all ${plural(sections.length, 'section')}.`}</p>
            <button type="button" className="sguide-btn" onClick={clearFilter}>
              {clearLabel}
            </button>
          </div>
        ) : null}
        {sections.map((section) => {
          const inSection = (id: string | null | undefined) => Boolean(id) && (id === section.id || prepared.sectionOfBlock.get(id as string) === section.id);
          return (
            <SectionView
              key={section.id}
              section={section}
              visible={result ? result.visible : null}
              shown={result ? result.perSection.has(section.id) : true}
              first={section.id === firstShown}
              terms={terms}
              targetId={inSection(targetId) ? targetId : null}
              pickedId={inSection(pickedId) ? pickedId : null}
              copied={inSection(copied?.id) ? copied : null}
              openNotes={openNotes}
              showTags={showRuleTags}
              onCopy={copyLink}
              onToggleNote={toggleNote}
            />
          );
        })}
      </div>
      <div className="sguide-vh" role="status" aria-live="polite">
        {copied ? (copied.ok ? 'Link copied' : 'Could not copy. The link is in the address bar.') : ''}
        {markdownCopy === 'ok' ? 'Guidelines copied as Markdown' : markdownCopy === 'failed' ? 'Could not copy the guidelines' : ''}
      </div>
    </div>
  );
}
