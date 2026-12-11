import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TemplateChat } from '../src/index';
import {
  AgentProgress,
  createAgentProgressState,
  buildMessageSentAnalytics,
  getAgentOutcomeReceipt,
  getAgentProgressView,
  getPreviewReturnImmersive,
  getTemplateChatStorageKey,
  limitTemplateChatInput,
  normalizePageActionPayload,
  reduceAgentProgress,
  summarizePageAction,
} from '../src/components/chat/TemplateChat';
import { MAX_REQUEST_MESSAGE_CHARS } from '../src/components/chat/templateAgentSession';
import {
  createHighlightMissState,
  createTextDeltaBatcher,
  discoverOpenRoots,
  getHostOverlayBottomInset,
  isHostOverlayBlocking,
  queryDiscoveredRoots,
} from '../src/components/chat/templateChatRuntime';

test('TemplateChat is available from the current main lineage as a floating Template Finder', () => {
  const html = renderToStaticMarkup(<TemplateChat defaultOpen enableAnalytics={false} />);

  assert.match(html, /Template finder/);
  assert.match(html, /class="tmchat-panel/);
  assert.match(html, /class="tmchat-turnstile"/);
});

test('every chat control uses the Webflow focus treatment and the composer has a stable accessible name', () => {
  const html = renderToStaticMarkup(<TemplateChat defaultOpen enableAnalytics={false} />);
  const focusSelectors = [
    'tmchat-launcher',
    'tmchat-iconbtn',
    'tmchat-intro-toggle',
    'tmchat-chip',
    'tmchat-jump',
    'tmchat-send',
    'tmchat-preview-back',
    'tmchat-devicebtn',
    'tmchat-preview-open',
    'tmchat-preview-cta',
    'tmchat-input',
  ];

  for (const selector of focusSelectors) {
    assert.match(html, new RegExp(`\\.${selector}:focus-visible`));
  }
  assert.match(html, /outline: 2px solid var\(--tmchat-accent, #146ef5\); outline-offset: 2px;/);
  assert.match(html, /--tmchat-accent: #146ef5;/, 'the accent is themable, defaulting to Webflow blue');
  assert.match(html, /<textarea[^>]*aria-label="Describe the site you want to build"/);
  // The field sits inside one bordered composer box, which carries its focus ring.
  assert.match(
    html,
    /\.tmchat-composer:focus-within \{ border-color: var\(--tmchat-accent, #146ef5\); box-shadow: 0 0 0 3px var\(--tmchat-accent-ring\); \}/,
  );
  assert.match(html, /<button[^>]*class="tmchat-send"[^>]*aria-label="Send"/);
});

test('an active conversation compacts first-use guidance behind an explicit disclosure button', () => {
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      sessionStorage: {
        getItem: () =>
          JSON.stringify({
            messages: [
              { role: 'user', content: 'A restaurant site with a menu', displays: [] },
              { role: 'assistant', content: 'Here are three focused options.', displays: [] },
            ],
            followups: [],
            known: [],
            open: true,
          }),
      },
    },
  });

  try {
    const html = renderToStaticMarkup(<TemplateChat defaultOpen enableAnalytics={false} />);

    assert.match(html, /<div class="tmchat-intro"/);
    assert.match(html, /<button[^>]*class="tmchat-intro-toggle"[^>]*aria-expanded="false"[^>]*aria-controls="tmchat-intro-/);
    assert.match(html, />How Template finder works<\/button>/);
    assert.match(html, /class="tmchat-intro-copy" hidden=""/);
    assert.doesNotMatch(html, /class="tmchat-msg assistant">Hi!/);
  } finally {
    if (originalWindow === undefined) delete (globalThis as { window?: Window }).window;
    else globalThis.window = originalWindow;
  }
});

test('agent progress maps protocol status and page actions to factual user-facing work', () => {
  const action = normalizePageActionPayload({
    category_group_slug: 'portfolio-agency',
    types: ['One Page'],
    free_only: true,
    highlight_slugs: ['bistro', 'supper-club'],
  });

  let progress = createAgentProgressState();
  progress = reduceAgentProgress(progress, { type: 'connected' });
  progress = reduceAgentProgress(progress, { type: 'agent_status', status: 'searching' });
  progress = reduceAgentProgress(progress, { type: 'page_action', payload: action });

  assert.deepEqual(getAgentProgressView(progress), {
    title: 'Searching the template catalog',
    detail: null,
    receipt: 'Page update requested · Portfolio & Agency · One Page · Free only · 2 highlights requested',
    announcement: 'Searching the template catalog. Page update requested · Portfolio & Agency · One Page · Free only · 2 highlights requested.',
  });
  assert.equal(summarizePageAction({ q: 'private restaurant launch' }), 'Page search update requested');
  assert.equal(summarizePageAction({ q: 'private restaurant launch' })?.includes('private'), false);
  assert.deepEqual(normalizePageActionPayload({ category_group_slug: 'made-up-category', types: ['One Page'] }), {
    types: ['One Page'],
  });
  assert.deepEqual(normalizePageActionPayload({ category_group_slug: 'made-up-category' }), {});
});

test('agent progress never moves backward when the worker returns to thinking after search', () => {
  let progress = createAgentProgressState();
  progress = reduceAgentProgress(progress, { type: 'connected' });
  progress = reduceAgentProgress(progress, { type: 'agent_status', status: 'searching' });
  progress = reduceAgentProgress(progress, { type: 'agent_status', status: 'thinking' });

  assert.equal(progress.phase, 'searching');
});

test('agent progress stays stable through streamed activity and becomes a durable result receipt', () => {
  let progress = createAgentProgressState();
  progress = reduceAgentProgress(progress, { type: 'connected' });
  progress = reduceAgentProgress(progress, { type: 'agent_status', status: 'searching' });
  progress = reduceAgentProgress(progress, { type: 'text' });
  progress = reduceAgentProgress(progress, {
    type: 'page_action',
    payload: { category_group_slug: 'food-and-drink', highlight_slugs: ['bistro'] },
  });

  assert.equal(progress.phase, 'searching');
  assert.equal(progress.outcome, 'active');
  assert.equal(progress.pageAction?.category_group_slug, 'food-and-drink');

  progress = reduceAgentProgress(progress, { type: 'display', resultCount: 3 });
  progress = reduceAgentProgress(progress, { type: 'done' });

  assert.equal(progress.phase, 'presenting');
  assert.equal(progress.outcome, 'completed');
  assert.equal(progress.resultCount, 3);
});

test('slow progress stays actionable and retry starts from truthful preparation', () => {
  let progress = createAgentProgressState();
  progress = reduceAgentProgress(progress, { type: 'connected' });
  progress = reduceAgentProgress(progress, { type: 'agent_status', status: 'searching' });
  progress = reduceAgentProgress(progress, { type: 'slow' });

  assert.deepEqual(getAgentProgressView(progress), {
    title: 'Searching the template catalog',
    detail: 'Still working. This is taking a little longer than usual.',
    receipt: null,
    announcement: 'Searching the template catalog. This is taking longer than usual.',
  });

  progress = reduceAgentProgress(progress, { type: 'stop' });
  assert.equal(progress.outcome, 'stopped');
  progress = reduceAgentProgress(progress, { type: 'retry' });
  assert.deepEqual(progress, createAgentProgressState());
});

test('completed, stopped, and failed turns have distinct durable receipts', () => {
  let completed = createAgentProgressState();
  completed = reduceAgentProgress(completed, {
    type: 'page_action',
    payload: { category_group_slug: 'food-and-drink' },
  });
  completed = reduceAgentProgress(completed, { type: 'display', resultCount: 3 });
  completed = reduceAgentProgress(completed, { type: 'done' });

  assert.equal(
    getAgentOutcomeReceipt(completed),
    '3 template recommendations ready · Page update requested · Food & Drink',
  );
  assert.equal(
    getAgentOutcomeReceipt(reduceAgentProgress(createAgentProgressState(), { type: 'stop' })),
    'Search stopped',
  );
  assert.equal(
    getAgentOutcomeReceipt(reduceAgentProgress(createAgentProgressState(), { type: 'fail' })),
    'Search interrupted',
  );
});

test('a running search shows one status line and its page receipt, and no placeholders', () => {
  let progress = createAgentProgressState();
  progress = reduceAgentProgress(progress, { type: 'connected' });
  progress = reduceAgentProgress(progress, { type: 'agent_status', status: 'searching' });
  progress = reduceAgentProgress(progress, {
    type: 'page_action',
    payload: { category_group_slug: 'food-and-drink', highlight_slugs: ['bistro'] },
  });
  const html = renderToStaticMarkup(
    <AgentProgress progress={progress} />,
  );

  assert.match(html, /class="tmchat-progress"/);
  assert.match(html, /aria-label="Template search activity"/);
  assert.match(html, /class="tmchat-sr-only" role="status"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /class="tmchat-progress-title">Searching the template catalog</);
  // The note keeps the receipt's wording: a request, not a claim of progress.
  assert.match(html, /class="tmchat-progress-note"[^>]*>Page update requested · Food &amp; Drink · Highlight requested</);
  // The step track read as a row of tabs. Placeholder cards guessed a count
  // and a layout the finder does not know until the cards arrive.
  assert.doesNotMatch(html, /tmchat-progress-steps|data-state=|skeleton|tmchat-grid|tmchat-progress-results/);
});

test('the status line stays in place for the whole turn and names what is true', () => {
  const title = (state: ReturnType<typeof createAgentProgressState>, writing = false) =>
    getAgentProgressView(state, undefined, writing).title;

  // Before the finder knows whether it will search, it claims no search.
  let progress = createAgentProgressState();
  assert.equal(title(progress), 'Connecting');
  progress = reduceAgentProgress(progress, { type: 'connected' });
  assert.equal(title(progress), 'Working on your request');

  // Streaming text is named as such: a phase title under it would be stale.
  // Its caret is the live signal then, so the dot is marked to hold still.
  assert.equal(title(progress, true), 'Writing the answer');
  const html = renderToStaticMarkup(<AgentProgress progress={progress} writing />);
  assert.match(html, /class="tmchat-progress"[^>]*data-writing="true"/);
  assert.match(html, /role="status" aria-live="polite" aria-atomic="true">Writing the answer\.</);
  assert.match(html, /class="tmchat-progress-title">Writing the answer</);
  assert.doesNotMatch(renderToStaticMarkup(<AgentProgress progress={progress} />), /data-writing/);

  progress = reduceAgentProgress(progress, { type: 'agent_status', status: 'searching' });
  assert.equal(title(progress), 'Searching the template catalog');
  progress = reduceAgentProgress(progress, { type: 'agent_status', status: 'curating' });
  assert.equal(title(progress), 'Choosing templates to show');

  // After cards land the line holds on one title through the closing note.
  progress = reduceAgentProgress(progress, { type: 'display', resultCount: 3 });
  assert.equal(title(progress), 'Finishing up');
  assert.equal(title(progress, true), 'Finishing up');
});

test('a slow turn adds its note on a line of its own', () => {
  let progress = reduceAgentProgress(createAgentProgressState(), { type: 'connected' });
  progress = reduceAgentProgress(progress, { type: 'slow' });
  const html = renderToStaticMarkup(<AgentProgress progress={progress} />);

  assert.match(
    html,
    /<\/div><div class="tmchat-progress-note slow" aria-hidden="true">Still working\. This is taking a little longer than usual\.<\/div>/,
  );
  // Ink, so a long wait looks different from a normal one.
  const css = renderToStaticMarkup(<TemplateChat defaultOpen enableAnalytics={false} />);
  assert.match(css, /\.tmchat-progress-note\.slow \{ color: var\(--tmchat-fg\); \}/);
});

test('the progress line is the live twin of the settled receipt', () => {
  const html = renderToStaticMarkup(<TemplateChat defaultOpen enableAnalytics={false} />);
  const rule = (selector: string) =>
    html.match(new RegExp(`\\.${selector}\\s*\\{[^}]*\\}`, 's'))?.[0] ?? '';

  // No card around it: the reply is plain text and so is its progress.
  const surface = rule('tmchat-progress');
  assert.ok(surface, 'the progress rule exists');
  assert.doesNotMatch(surface, /border|background|padding/);

  // Same caption type, colour, gap and dot as .tmchat-turn-status.
  const receipt = rule('tmchat-turn-status');
  for (const shared of ['font-size: 12px', 'line-height: 1.4']) {
    assert.ok(surface.includes(shared) && receipt.includes(shared), `both use ${shared}`);
  }
  assert.match(surface, /color: var\(--tmchat-fg2\)/);
  assert.match(receipt, /color: var\(--tmchat-fg2\)/);
  assert.match(rule('tmchat-progress-line'), /gap: 8px; font-weight: 500;/);
  assert.match(receipt, /gap: 8px;/);
  assert.match(
    rule('tmchat-progress-dot'),
    /width: 6px; height: 6px; border-radius: 50%;\s*background: var\(--tmchat-accent, #146ef5\);/,
  );
  assert.match(html, /\.tmchat-turn-status::before \{[^}]*width: 6px; height: 6px; border-radius: 50%; background: var\(--tmchat-accent\);/s);
  assert.doesNotMatch(html, /tmchat-progress-steps|tmchat-progress-mark|tmchat-progress-skeleton|tmchat-progress-results/);
});

test('every recommendation layout explains fit and labels the contextual refinement handoff', () => {
  const originalWindow = globalThis.window;
  const layouts = ['gallery', 'carousel', 'shortlist', 'spotlight', 'comparison'] as const;
  const displays = layouts.map((layout, index) => ({
    layout,
    title: `${layout} recommendations`,
    items: [
      {
        template_slug: `${layout}-template`,
        reason: `Reason for ${layout}.`,
        item: {
          template_slug: `${layout}-template`,
          name: `${layout} template`,
          url: `/template/${layout}`,
          creator_name: 'Studio One',
          creator_profile_url: null,
          creator_avatar_url: null,
          creator_avatar_alt: null,
          thumbnail_image_url: null,
          price: 49 + index,
          is_free: false,
          features: ['CMS'],
          cumulative_purchases: 12,
        },
      },
    ],
  }));
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      sessionStorage: {
        getItem: () =>
          JSON.stringify({
            messages: [
              { role: 'user', content: 'A restaurant site with a menu', displays: [] },
              {
                role: 'assistant',
                content: 'These are the strongest fits.',
                displays,
              },
            ],
            followups: ['Show free options', 'More upscale and minimal'],
            known: [],
            open: true,
          }),
      },
    },
  });

  try {
    const html = renderToStaticMarkup(<TemplateChat defaultOpen enableAnalytics={false} />);

    for (const layout of layouts) {
      assert.match(html, new RegExp(`Why it fits — Reason for ${layout}\\.`));
    }
    assert.equal((html.match(/class="tmchat-display"/g) ?? []).length, layouts.length);
    assert.match(html, /class="tmchat-strip"/);
    assert.match(html, /class="tmchat-refine-label">Refine these results/);
    assert.match(html, />Show free options</);
    assert.match(html, />More upscale and minimal</);
    assert.match(
      html,
      /class="tmchat-outcome-announcement tmchat-sr-only" role="status" aria-live="polite" aria-atomic="true">These are the strongest fits\. 5 template recommendations ready\./,
    );
  } finally {
    if (originalWindow === undefined) delete (globalThis as { window?: Window }).window;
    else globalThis.window = originalWindow;
  }
});

test('host overlays gate chat only when they actually own an interaction point', () => {
  const hostOverlay = {
    contains(node: unknown) {
      return node === coveredControl;
    },
    getBoundingClientRect() {
      return { top: 700, right: 1280, bottom: 844, left: 0, width: 1280, height: 144 };
    },
  } as unknown as Element;
  const coveredControl = {} as Element;
  const fakeDocument = {
    querySelectorAll(selector: string) {
      return selector === '#consent' ? [hostOverlay] : [];
    },
    elementFromPoint() {
      return coveredControl;
    },
  };

  assert.equal(isHostOverlayBlocking(fakeDocument, '#consent', 390, 844), true);
  assert.equal(isHostOverlayBlocking(fakeDocument, '#missing', 390, 844), false);
  assert.equal(getHostOverlayBottomInset(fakeDocument, '#consent', 1280, 844), 144);
  assert.equal(getHostOverlayBottomInset(fakeDocument, '#missing', 1280, 844), 0);
});

test('one bounded shadow-root discovery serves all selectors in a page-action cycle', () => {
  const calls: string[] = [];
  const card = { id: 'card' } as unknown as Element;
  const filter = { id: 'filter' } as unknown as Element;
  const shadowRoot = {
    querySelectorAll(selector: string) {
      calls.push(`shadow:${selector}`);
      if (selector === '[data-template-slug]') return [card];
      if (selector === '.tmfilter-shell') return [filter];
      return [];
    },
  } as unknown as ParentNode;
  const host = { shadowRoot };
  const documentRoot = {
    querySelectorAll(selector: string) {
      calls.push(`document:${selector}`);
      return selector === '*' ? [host] : [];
    },
  } as unknown as ParentNode;

  const roots = discoverOpenRoots(documentRoot);
  assert.deepEqual(queryDiscoveredRoots(roots, '[data-template-slug]'), [card]);
  assert.deepEqual(queryDiscoveredRoots(roots, '.tmfilter-shell'), [filter]);
  assert.equal(calls.filter((entry) => entry.endsWith(':*')).length, 2);
});

test('highlight misses are isolated per TemplateChat instance', () => {
  const first = createHighlightMissState();
  const second = createHighlightMissState();

  first.add(['portfolio-one']);
  assert.deepEqual(first.snapshot(), ['portfolio-one']);
  assert.deepEqual(second.snapshot(), []);
  first.clear();
  assert.deepEqual(first.snapshot(), []);
});

test('stream text deltas coalesce into one scheduled render flush', () => {
  const scheduled: Array<() => void> = [];
  const flushed: string[] = [];
  const batcher = createTextDeltaBatcher(
    (text) => flushed.push(text),
    (callback) => {
      scheduled.push(callback);
      return scheduled.length;
    },
    () => {},
  );

  batcher.push('One');
  batcher.push(' two');
  batcher.push(' three');

  assert.equal(scheduled.length, 1);
  assert.deepEqual(flushed, []);
  scheduled[0]?.();
  assert.deepEqual(flushed, ['One two three']);
});

test('cancelling a stream batch drops pending text and cancels its frame', () => {
  let scheduled: (() => void) | undefined;
  const cancelled: number[] = [];
  const flushed: string[] = [];
  const batcher = createTextDeltaBatcher(
    (text) => flushed.push(text),
    (callback) => {
      scheduled = callback;
      return 42;
    },
    (handle) => cancelled.push(handle),
  );

  batcher.push('never rendered');
  batcher.cancel();
  scheduled?.();

  assert.deepEqual(cancelled, [42]);
  assert.deepEqual(flushed, []);
});

test('session scopes isolate reusable TemplateChat instances while preserving the marketplace default', () => {
  assert.equal(getTemplateChatStorageKey('marketplace'), 'tmchat-session-v1');
  assert.notEqual(getTemplateChatStorageKey('pricing-assistant'), getTemplateChatStorageKey('homepage-assistant'));
  assert.match(getTemplateChatStorageKey('Pricing / Enterprise'), /^tmchat-session-v1:/);
});

test('message analytics record prompt metadata without copying prompt text', () => {
  const prompt = 'A private launch plan for Acme';
  const payload = buildMessageSentAnalytics('input', 2, prompt);

  assert.deepEqual(payload, { source: 'input', turn: 2, message_length: prompt.length });
  assert.equal('message' in payload, false);
});

test('closing preview restores the surface mode that opened it', () => {
  assert.equal(getPreviewReturnImmersive(false, true), false);
  assert.equal(getPreviewReturnImmersive(true, true), true);
  assert.equal(getPreviewReturnImmersive(null, true), true);
});

test('TemplateChat exposes the worker prompt limit before submission', () => {
  const html = renderToStaticMarkup(<TemplateChat defaultOpen enableAnalytics={false} />);

  assert.equal(MAX_REQUEST_MESSAGE_CHARS, 4_000);
  assert.match(html, /maxLength="4000"/);
  assert.match(html, /aria-describedby="tmchat-input-limit-/);
  assert.match(html, /4,000 character limit/);
  // Quiet until the draft nears the limit, but still in the tree for the description.
  assert.match(html, /<span id="tmchat-input-limit-[^"]+" class="tmchat-counter quiet">0 \/ 4,000 character limit<\/span>/);
  assert.match(html, /\.tmchat-counter\.quiet \{ visibility: hidden;/);
});

test('a stopped turn is acknowledged and can be retried without an empty assistant artifact', () => {
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      sessionStorage: {
        getItem: () =>
          JSON.stringify({
            messages: [{ role: 'user', content: 'A restaurant site with a menu', displays: [] }],
            followups: [],
            known: [],
            stoppedPrompt: 'A restaurant site with a menu',
            open: true,
          }),
      },
    },
  });

  try {
    const html = renderToStaticMarkup(<TemplateChat defaultOpen enableAnalytics={false} />);

    assert.match(html, /class="tmchat-turn-status" data-outcome="stopped">Search stopped</);
    assert.match(html, /class="tmchat-outcome-announcement tmchat-sr-only"[^>]*>Search stopped\.</);
    assert.match(html, /<button[^>]*class="tmchat-chip"[^>]*><svg[^>]*data-ui-icon="refresh-cw"[^>]*>.*?<\/svg> Try again<\/button>/);
    assert.equal((html.match(/class="tmchat-msg assistant"/g) ?? []).length, 0);
  } finally {
    if (originalWindow === undefined) delete (globalThis as { window?: Window }).window;
    else globalThis.window = originalWindow;
  }
});

test('the React input boundary truncates autofill and host-script values to the worker limit', () => {
  assert.equal(limitTemplateChatInput('x'.repeat(4_001)).length, 4_000);
});
