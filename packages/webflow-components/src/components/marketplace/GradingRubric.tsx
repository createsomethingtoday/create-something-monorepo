import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createRubricAgentTools } from './gradingRubricAgentTools';
import { RUBRIC_MARKDOWN_URL, rubricMarkdown } from './gradingRubricMarkdown';
import { registerMarketplaceAgentTools } from './webMcp';
import { RUBRIC_GROUPS, RUBRIC_LEVELS, type RubricLevel, type RubricParagraph } from './gradingRubricContent';

export interface GradingRubricProps {
  /** Page title above the three levels. Empty hides it (the page then has its own title). */
  heading?: string;
  /** Show the header that explains the three levels. */
  showLevels?: boolean;
  /** Show the link to Featured templates and to the submission guidelines below the rubric. */
  showExamples?: boolean;
  /** Read a criterion from the URL hash on load and write it when a link is copied. */
  syncUrlHash?: boolean;
  /** Offer the rubric to AI agents in the browser as a read-only WebMCP tool. */
  agentTools?: boolean;
  /** Address of the Markdown version, for the "View as Markdown" link. Empty hides the link. */
  markdownUrl?: string;
}

const NAV_HEIGHT = 65;
const NAV_HEIGHT_COMPACT = 69;
const COMPACT_QUERY = '(max-width: 991px)';
const FEATURED_URL = 'https://webflow.com/templates/featured';
const GUIDELINES_URL = 'https://webflow.com/templates/submission-guidelines';
const CRITERION_IDS = new Set(RUBRIC_GROUPS.flatMap((group) => group.criteria.map((criterion) => criterion.id)));
const CRITERION_NAMES = new Map(RUBRIC_GROUPS.flatMap((group) => group.criteria.map((criterion) => [criterion.id, criterion.name] as const)));

const STYLES = `
.grubric, .grubric *, .grubric *::before, .grubric *::after { box-sizing: border-box; }
.grubric {
  --grubric-ink: #080808;
  --grubric-grey: #5a5a5a;
  --grubric-line: #e2e2e2;
  --grubric-accent: #146ef5;
  --grubric-tint: #e9f1ff;
  --grubric-nav: ${NAV_HEIGHT}px;
  display: block;
  width: 100%;
  background: #fff;
  color: var(--grubric-ink);
  font-family: "WF Visual Sans Variable", "WF Visual Sans", "Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 16px;
  font-weight: 400;
  line-height: 24px;
  letter-spacing: normal;
  text-align: left;
  text-transform: none;
  -webkit-text-size-adjust: 100%;
}
.grubric [hidden] { display: none !important; }
.grubric :where(h1, h2, h3, p, ul, li) { margin: 0; padding: 0; }
.grubric :where(button) { margin: 0; font: inherit; letter-spacing: inherit; color: inherit; }
.grubric a { color: inherit; }
.grubric :focus-visible { outline: 2px solid var(--grubric-accent); outline-offset: 2px; border-radius: 2px; }
.grubric-vh { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.grubric-wrap { max-width: 1280px; margin: 0 auto; padding: 0 40px; }
.grubric-tag { display: inline-block; padding: 2px 6px; border-radius: 4px; background: var(--grubric-accent); color: #fff; font-size: 12px; font-weight: 600; line-height: 16px; white-space: nowrap; }

.grubric-hero { padding: 56px 0 44px; background: var(--grubric-ink); color: #fff; }
.grubric-hero h1 { max-width: 820px; font-size: 56px; font-weight: 600; line-height: 1.04; letter-spacing: -0.01em; }
.grubric-levels { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px; list-style: none; }
.grubric-hero h1 + .grubric-levels { margin-top: 44px; }
.grubric-levels li { padding: 20px 20px 0 0; border-top: 1px solid #3a3a3a; }
.grubric-levels li[data-standard] { padding-top: 19px; border-top: 2px solid var(--grubric-accent); }
.grubric-level-title { display: flex; align-items: center; gap: 10px; font-size: 20px; font-weight: 600; line-height: 28px; }
.grubric-levels p { max-width: 340px; margin-top: 6px; color: #ababab; font-size: 15px; line-height: 22px; }

.grubric-bar { display: none; }
.grubric-layout { display: grid; grid-template-columns: 232px minmax(0, 1fr); gap: 72px; align-items: start; }
.grubric-index { position: sticky; top: calc(var(--grubric-nav) + 32px); max-height: calc(100vh - var(--grubric-nav) - 32px); margin-top: 48px; padding-bottom: 8px; overflow: auto; font-size: 14px; line-height: 20px; }
.grubric-index-group { display: flex; flex-direction: column; margin-bottom: 20px; }
.grubric-index-head { padding-bottom: 8px; font-weight: 600; }
.grubric-index a { padding: 6px 0 6px 14px; border-left: 2px solid var(--grubric-line); color: var(--grubric-grey); text-decoration: none; }
.grubric-index a:hover { color: var(--grubric-ink); }
.grubric-index a[aria-current] { border-left-color: var(--grubric-accent); color: var(--grubric-ink); font-weight: 600; }

.grubric-main { max-width: 860px; min-width: 0; padding-bottom: 96px; }
.grubric-agent { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 16px; margin-top: 48px; padding: 8px 8px 8px 16px; border: 1px solid var(--grubric-line); border-radius: 8px; color: var(--grubric-grey); font-size: 14px; line-height: 20px; }
.grubric-agent-actions { display: flex; flex-wrap: wrap; gap: 4px; }
.grubric-agent button, .grubric-agent a { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 8px; border: 0; border-radius: 4px; background: none; color: var(--grubric-ink); font: inherit; font-weight: 500; text-decoration: none; cursor: pointer; }
.grubric-agent button:hover, .grubric-agent a:hover { background: #f3f3f3; }
.grubric-agent + .grubric-group[data-first] { padding-top: 32px; }
.grubric-group h2 { padding: 56px 0 20px; font-size: 32px; font-weight: 600; line-height: 1.1; letter-spacing: -0.01em; }
.grubric-group[data-first] { padding-top: 48px; }
.grubric-crit { position: relative; padding: 28px 0 40px; border-top: 1px solid var(--grubric-line); }
.grubric-group[data-first] .grubric-crit { padding-top: 0; border-top: 0; }
.grubric-crit-head { display: flex; align-items: center; gap: 12px; min-height: 32px; margin-bottom: 16px; }
.grubric-crit h3 { font-size: 22px; font-weight: 600; line-height: 28px; }
.grubric-crit h3:focus { outline: none; }
.grubric-linked { padding: 2px 6px; border: 1px solid var(--grubric-accent); border-radius: 4px; color: var(--grubric-accent); font-size: 12px; font-weight: 600; line-height: 16px; white-space: nowrap; }
.grubric-crit[data-linked]::before { content: ""; position: absolute; left: -20px; top: 28px; width: 3px; height: 32px; background: var(--grubric-accent); }
.grubric-group[data-first] .grubric-crit[data-linked]::before { top: 0; }
.grubric-copy { display: inline-flex; align-items: center; gap: 6px; min-width: 32px; height: 32px; padding: 0 8px; border: 0; border-radius: 4px; background: none; color: var(--grubric-grey); font-size: 13px; line-height: 16px; cursor: pointer; opacity: 0; }
.grubric-crit:hover .grubric-copy, .grubric-copy:focus-visible, .grubric-copy[data-done] { opacity: 1; }
.grubric-copy:hover { background: #f3f3f3; color: var(--grubric-ink); }
.grubric-row { display: grid; grid-template-columns: 148px minmax(0, 1fr); gap: 24px; margin: 0 -20px; padding: 14px 20px 16px; border-radius: 4px; line-height: 26px; }
.grubric-row[data-standard] { margin-top: 4px; margin-bottom: 4px; background: var(--grubric-tint); }
.grubric-row-name { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; color: var(--grubric-grey); font-size: 15px; font-weight: 600; }
.grubric-row[data-standard] .grubric-row-name { color: var(--grubric-ink); }
.grubric-row-text { max-width: 640px; }
.grubric-row-text p + p { margin-top: 8px; }
.grubric-row-text a { text-decoration: underline; text-decoration-color: #a5a5a5; text-underline-offset: 3px; }
.grubric-row-text a:hover { color: var(--grubric-accent); text-decoration-color: currentColor; }

.grubric-end { margin-top: 32px; padding-top: 48px; border-top: 1px solid var(--grubric-line); }
.grubric-end h2 { margin-bottom: 12px; font-size: 32px; font-weight: 600; line-height: 1.1; letter-spacing: -0.01em; }
.grubric-end p { max-width: 560px; color: var(--grubric-grey); }
.grubric-end-links { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 24px; }
.grubric-btn { display: inline-flex; align-items: center; gap: 8px; height: 44px; padding: 0 16px; border: 1px solid var(--grubric-ink); border-radius: 4px; font-size: 15px; font-weight: 500; text-decoration: none; }
.grubric-btn[data-primary] { background: var(--grubric-ink); color: #fff; }
.grubric-btn:hover { border-color: var(--grubric-accent); background: var(--grubric-accent); color: #fff; }

@media (max-width: 991px) {
  .grubric { --grubric-nav: ${NAV_HEIGHT_COMPACT}px; }
  .grubric-wrap { padding: 0 20px; }
  .grubric-hero { padding: 40px 0 32px; }
  .grubric-hero h1 { font-size: 36px; }
  .grubric-levels { grid-template-columns: minmax(0, 1fr); gap: 0; }
  .grubric-hero h1 + .grubric-levels { margin-top: 32px; }
  .grubric-levels li { padding: 14px 0 16px; }
  .grubric-levels li[data-standard] { padding-top: 13px; }
  .grubric-level-title { font-size: 17px; line-height: 24px; }
  .grubric-levels p { max-width: none; margin-top: 2px; }
  .grubric-layout { display: block; }
  .grubric-index { display: none; }
  .grubric-bar { position: sticky; top: var(--grubric-nav); z-index: 900; display: block; border-bottom: 1px solid var(--grubric-line); background: #fff; }
  .grubric-pick { display: flex; align-items: center; gap: 8px; width: 100%; height: 52px; padding: 0; border: 0; background: none; font-size: 15px; line-height: 20px; text-align: left; cursor: pointer; }
  .grubric-pick-label { color: var(--grubric-grey); }
  .grubric-pick-current { flex: 1; min-width: 0; overflow: hidden; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
  .grubric-pick[aria-expanded="true"] svg { transform: rotate(180deg); }
  .grubric-scrim { position: fixed; inset: calc(var(--grubric-nav) + 53px) 0 0 0; background: rgba(8, 8, 8, 0.45); }
  .grubric-list { position: absolute; left: 0; right: 0; top: 100%; max-height: calc(100vh - var(--grubric-nav) - 60px); padding: 8px 20px 16px; overflow: auto; border-top: 1px solid var(--grubric-line); border-bottom: 1px solid var(--grubric-line); background: #fff; box-shadow: 0 12px 24px rgba(0, 0, 0, 0.12); }
  .grubric-list-head { padding: 12px 0 2px; color: var(--grubric-grey); font-size: 13px; line-height: 20px; }
  .grubric-list a { display: flex; align-items: center; min-height: 44px; font-size: 16px; text-decoration: none; }
  .grubric-list a[aria-current] { color: var(--grubric-accent); font-weight: 600; }
  .grubric-main { max-width: none; padding-bottom: 64px; }
  .grubric-agent { margin-top: 24px; padding-left: 12px; font-size: 15px; }
  .grubric-agent-actions { margin-left: -8px; }
  .grubric-agent button, .grubric-agent a { min-height: 44px; }
  .grubric-group h2 { padding: 48px 0 20px; font-size: 26px; }
  .grubric-group[data-first] { padding-top: 32px; }
  .grubric-crit { padding: 24px 0 28px; }
  .grubric-crit h3 { font-size: 20px; }
  .grubric-crit[data-linked]::before { left: -12px; top: 24px; }
  .grubric-copy { justify-content: center; min-width: 44px; height: 44px; margin-left: auto; opacity: 1; }
  .grubric-row { grid-template-columns: minmax(0, 1fr); gap: 4px; margin: 0; padding: 12px 0 14px; line-height: 24px; }
  .grubric-row[data-standard] { margin: 4px -16px; padding: 14px 16px 16px; }
  .grubric-row-name { flex-direction: row; align-items: center; gap: 8px; line-height: 22px; }
  .grubric-end h2 { font-size: 26px; }
}
`;

const LINK_ICON = (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path
      d="M6.7 9.3a3 3 0 0 0 4.2 0l2.2-2.2a3 3 0 0 0-4.2-4.2l-.9.9M9.3 6.7a3 3 0 0 0-4.2 0L2.9 8.9a3 3 0 0 0 4.2 4.2l.9-.9"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
  </svg>
);
const COPY_ICON = (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M6 5.5h7.5V14H6ZM10 5.5V2H2.5v8.5H6" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
  </svg>
);
const CHEVRON_ICON = (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const ARROW_ICON = (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Copy for a page with no async clipboard (an insecure origin, an old browser). */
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

/** The criterion id in a URL hash, or null when the hash names no criterion. */
export function rubricHashId(hash: string): string | null {
  let id = hash.replace(/^#/, '');
  try {
    id = decodeURIComponent(id);
  } catch {
    return null;
  }
  return CRITERION_IDS.has(id) ? id : null;
}

function Tag({ level }: { level: RubricLevel }) {
  return level.standard ? <span className="grubric-tag">The standard</span> : null;
}

function Paragraphs({ paragraphs }: { paragraphs: RubricParagraph[] }) {
  return (
    <>
      {paragraphs.map((paragraph, index) => (
        <p key={index}>
          {paragraph.map((run, at) =>
            typeof run === 'string' ? (
              <React.Fragment key={at}>{run}</React.Fragment>
            ) : (
              <a key={at} href={run.href}>
                {run.text}
              </a>
            ),
          )}
        </p>
      ))}
    </>
  );
}

export function GradingRubric({
  heading = 'How we evaluate quality for template submissions',
  showLevels = true,
  showExamples = true,
  syncUrlHash = true,
  agentTools = true,
  markdownUrl = RUBRIC_MARKDOWN_URL,
}: GradingRubricProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [linkedId, setLinkedId] = useState<string | null>(null);
  const [copied, setCopied] = useState<{ id: string; ok: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const [markdownCopy, setMarkdownCopy] = useState<'ok' | 'failed' | null>(null);
  const markdownTimer = useRef(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const pickRef = useRef<HTMLButtonElement | null>(null);
  const copyTimer = useRef(0);
  const listId = `${useId()}-criteria`;

  // The window the component is rendered in. In the Designer the script runs in the
  // outer window while the component renders inside the canvas iframe.
  const ownView = useCallback(() => rootRef.current?.ownerDocument.defaultView ?? window, []);
  // Criteria render inside the component's shadow root, which document.getElementById and :target cannot see.
  const findById = useCallback((id: string) => rootRef.current?.querySelector<HTMLElement>(`[id="${id}"]`) ?? null, []);
  const anchorOffset = useCallback(() => {
    const compact = ownView().matchMedia?.(COMPACT_QUERY).matches ?? false;
    return compact ? NAV_HEIGHT_COMPACT + 53 + 16 : NAV_HEIGHT + 24;
  }, [ownView]);

  const go = useCallback(
    (id: string, focus: boolean) => {
      const element = findById(id);
      if (!element) return;
      const view = ownView();
      view.scrollTo({ top: Math.max(0, Math.round(view.scrollY + element.getBoundingClientRect().top - anchorOffset())), behavior: 'instant' });
      setActiveId(id);
      if (focus) {
        const title = element.querySelector<HTMLElement>('h3');
        if (title) {
          title.setAttribute('tabindex', '-1');
          title.focus({ preventScroll: true });
        }
      }
    },
    [anchorOffset, findById, ownView],
  );

  // Arrival on a criterion link, and a later change of the hash.
  useEffect(() => {
    if (!syncUrlHash) return undefined;
    const view = ownView();
    const onHash = () => {
      const id = rubricHashId(view.location.hash);
      if (!id) return;
      setLinkedId(id);
      go(id, false);
    };
    onHash();
    // Fonts and images above the component can move it after the first paint.
    const late = view.setTimeout(() => {
      const id = rubricHashId(view.location.hash);
      if (id && view.scrollY > 0) go(id, false);
    }, 600);
    view.addEventListener('hashchange', onHash);
    return () => {
      view.clearTimeout(late);
      view.removeEventListener('hashchange', onHash);
    };
  }, [go, ownView, syncUrlHash]);

  // Scroll position: the last criterion whose top is above 40% of the viewport height.
  useEffect(() => {
    const view = ownView();
    let frame = 0;
    const measure = () => {
      frame = 0;
      const root = rootRef.current;
      if (!root) return;
      const line = Math.round(view.innerHeight * 0.4);
      let current: string | null = null;
      for (const element of root.querySelectorAll<HTMLElement>('.grubric-crit')) {
        if (element.getBoundingClientRect().top <= line) current = element.id;
      }
      setActiveId(current);
    };
    const onScroll = () => {
      if (!frame) frame = view.requestAnimationFrame(measure);
    };
    measure();
    view.addEventListener('scroll', onScroll, { passive: true });
    view.addEventListener('resize', onScroll);
    return () => {
      if (frame) view.cancelAnimationFrame(frame);
      view.removeEventListener('scroll', onScroll);
      view.removeEventListener('resize', onScroll);
    };
  }, [ownView]);

  useEffect(() => {
    if (!open) return undefined;
    const view = ownView();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      pickRef.current?.focus();
    };
    view.addEventListener('keydown', onKey);
    return () => view.removeEventListener('keydown', onKey);
  }, [open, ownView]);

  useEffect(
    () => () => {
      ownView().clearTimeout(copyTimer.current);
      ownView().clearTimeout(markdownTimer.current);
    },
    [ownView],
  );

  // WebMCP: an agent in the visitor's browser can read the rubric as Markdown.
  useEffect(() => {
    // In the Designer the script runs outside the canvas: the tool would belong to the Designer page.
    if (!agentTools || ownView() !== window) return undefined;
    const controller = new AbortController();
    registerMarketplaceAgentTools(createRubricAgentTools(), controller.signal);
    return () => controller.abort();
  }, [agentTools, ownView]);

  const copyMarkdown = useCallback(async () => {
    const view = ownView();
    const text = rubricMarkdown();
    let ok = false;
    try {
      await view.navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = Boolean(rootRef.current && legacyCopy(rootRef.current, text));
    }
    setMarkdownCopy(ok ? 'ok' : 'failed');
    view.clearTimeout(markdownTimer.current);
    markdownTimer.current = view.setTimeout(() => setMarkdownCopy(null), 2400);
  }, [ownView]);

  const onJump = useCallback(
    (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      setOpen(false);
      setLinkedId(null);
      go(id, true);
    },
    [go],
  );

  const onCopy = useCallback(
    async (id: string) => {
      const view = ownView();
      const url = `${view.location.origin}${view.location.pathname}${view.location.search}#${id}`;
      let ok = true;
      try {
        await view.navigator.clipboard.writeText(url);
      } catch {
        // No clipboard: put the link in the address bar, where the reader can copy it.
        ok = false;
        if (syncUrlHash) view.history.replaceState(view.history.state, '', `#${id}`);
      }
      setCopied({ id, ok });
      view.clearTimeout(copyTimer.current);
      copyTimer.current = view.setTimeout(() => setCopied(null), 2000);
    },
    [ownView, syncUrlHash],
  );

  const title = heading.trim();
  const current = (id: string) => (activeId === id ? { 'aria-current': 'true' as const } : {});

  return (
    <div className="grubric" ref={rootRef}>
      <style dangerouslySetInnerHTML={{ __html: STYLES }} />
      {title || showLevels ? (
        <div className="grubric-hero">
          <div className="grubric-wrap">
            {title ? <h1>{title}</h1> : null}
            {showLevels ? (
              <ul className="grubric-levels" aria-label="The three levels">
                {RUBRIC_LEVELS.map((level) => (
                  <li key={level.key} data-standard={level.standard ? '' : undefined}>
                    <div className="grubric-level-title">
                      {level.name}
                      <Tag level={level} />
                    </div>
                    <p>{level.note}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="grubric-bar">
        <div className="grubric-wrap" style={{ position: 'relative' }}>
          <button className="grubric-pick" type="button" ref={pickRef} aria-expanded={open} aria-controls={listId} onClick={() => setOpen((value) => !value)}>
            <span className="grubric-pick-label">Criterion</span>
            <span className="grubric-pick-current">{(activeId && CRITERION_NAMES.get(activeId)) || 'Choose a criterion'}</span>
            {CHEVRON_ICON}
          </button>
        </div>
        {open ? <div className="grubric-scrim" onClick={() => setOpen(false)} /> : null}
        <nav className="grubric-list" id={listId} aria-label="Criteria" hidden={!open}>
          {RUBRIC_GROUPS.map((group) => (
            <div key={group.id}>
              <div className="grubric-list-head">{group.name}</div>
              {group.criteria.map((criterion) => (
                <a key={criterion.id} href={`#${criterion.id}`} {...current(criterion.id)} onClick={(event) => onJump(event, criterion.id)}>
                  {criterion.name}
                </a>
              ))}
            </div>
          ))}
        </nav>
      </div>

      <div className="grubric-wrap grubric-layout">
        <nav className="grubric-index" aria-label="Criteria">
          {RUBRIC_GROUPS.map((group) => (
            <div className="grubric-index-group" key={group.id}>
              <div className="grubric-index-head">{group.name}</div>
              {group.criteria.map((criterion) => (
                <a key={criterion.id} href={`#${criterion.id}`} {...current(criterion.id)} onClick={(event) => onJump(event, criterion.id)}>
                  {criterion.name}
                </a>
              ))}
            </div>
          ))}
        </nav>

        <div className="grubric-main">
          <div className="grubric-agent">
            <span>Working with an AI agent? Give it the rubric.</span>
            <span className="grubric-agent-actions">
              <button type="button" onClick={() => void copyMarkdown()}>
                {COPY_ICON}
                <span aria-live="polite">{markdownCopy === 'ok' ? 'Copied' : markdownCopy === 'failed' ? 'Could not copy' : 'Copy as Markdown'}</span>
              </button>
              {markdownUrl.trim() ? (
                <a href={markdownUrl.trim()} target="_blank" rel="noopener noreferrer" type="text/markdown" aria-label="View as Markdown (opens in a new tab)">
                  View as Markdown
                </a>
              ) : null}
            </span>
          </div>
          {RUBRIC_GROUPS.map((group, groupIndex) => (
            <div className="grubric-group" key={group.id} data-first={groupIndex === 0 ? '' : undefined}>
              <h2 className={groupIndex === 0 ? 'grubric-vh' : undefined}>{group.name}</h2>
              {group.criteria.map((criterion) => (
                <section className="grubric-crit" id={criterion.id} key={criterion.id} data-linked={linkedId === criterion.id ? '' : undefined}>
                  <div className="grubric-crit-head">
                    <h3>{criterion.name}</h3>
                    {linkedId === criterion.id ? <span className="grubric-linked">Linked criterion</span> : null}
                    <button
                      className="grubric-copy"
                      type="button"
                      aria-label={`Copy link to ${criterion.name}`}
                      data-done={copied?.id === criterion.id ? '' : undefined}
                      onClick={() => void onCopy(criterion.id)}
                    >
                      {LINK_ICON}
                      <span aria-live="polite">{copied?.id === criterion.id ? (copied.ok ? 'Link copied' : 'Link is in the address bar') : ''}</span>
                    </button>
                  </div>
                  {RUBRIC_LEVELS.map((level) => (
                    <div className="grubric-row" key={level.key} data-standard={level.standard ? '' : undefined}>
                      <div className="grubric-row-name">
                        {level.name}
                        <Tag level={level} />
                      </div>
                      <div className="grubric-row-text">
                        <Paragraphs paragraphs={criterion.levels[level.key]} />
                      </div>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          ))}

          {showExamples ? (
            <div className="grubric-end">
              <h2>Examples</h2>
              <p>For examples of quality templates, see the Featured templates in the Marketplace.</p>
              <div className="grubric-end-links">
                <a className="grubric-btn" data-primary="" href={FEATURED_URL}>
                  Featured templates {ARROW_ICON}
                </a>
                <a className="grubric-btn" href={GUIDELINES_URL}>
                  Submission guidelines
                </a>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default GradingRubric;
