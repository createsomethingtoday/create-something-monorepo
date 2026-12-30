import {
  PERFORMANCE_DOCUMENT_STYLE_VERSION,
  performanceDocumentCss
} from '@create-something/canon/performance/scheduler-document';
import { operatorDocumentCss } from '@create-something/canon/styles/operator-document';
import { describe, expect, it } from 'vitest';
import { renderBookingManagementActions, schedulerPage } from './page.js';

describe('scheduler public page', () => {
  it.each([true, false])('loads the same self-hosted OpenMono face for embedded=%s', embedded => {
    const html = schedulerPage({ nonce: 'font-check', embedded });
    expect(html).toContain('<link rel="stylesheet" href="/assets/openmono.css">');
    expect(html).toContain('--font-performance-sans:"OpenMono"');
    expect(html).not.toMatch(/Switzer|STIX Two Text|fontshare\.com|cdn\.jsdelivr\.net/i);
  });

  it('opts into compact editorial presentation while preserving booking controls and nonce', () => {
    const html = schedulerPage({ nonce: 'editorial-nonce', embedded: true, intent: 'technical-review' });
    expect(html).toContain('data-scheduler-embed="editorial"');
    expect(html).toContain('background:#f5f2eb');
    expect(html).toContain('body { min-width:0;');
    expect(html).toContain('Available dates &amp; times');
    expect(html).toContain('<summary>Timezone options</summary>');
    expect(html).not.toContain('<h1>');
    expect(html).not.toContain('class="lede"');
    expect(html).toContain('id="identity"');
    expect(html).toContain('data-duration="60"');
    expect(html).toContain('id="selected-summary"');
    expect(html).toContain('nonce="editorial-nonce"');
    expect(html).toContain('/api/v1/bookings/prepare');
    const standalone = schedulerPage({ nonce: 'standalone' });
    expect(standalone).not.toContain('data-scheduler-embed=');
    expect(standalone).not.toContain('background:#f5f2eb');
    expect(standalone).toContain('<h1>Map One Workflow</h1>');
  });

  it('is an API-only client with booking, reschedule, cancel, error, and accessibility states', () => {
    const html = schedulerPage({
      nonce: 'controlled-nonce',
      turnstileSiteKey: 'controlled-site-key'
    });

    expect(html).toContain('/api/v1/availability');
    expect(html).toContain('/api/v1/bookings/prepare');
    expect(html).toContain("'/reschedule'");
    expect(html).toContain("'/cancel'");
    expect(html).toContain('x-booking-action-token');
    expect(html).toContain('x-browser-proof');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('prefers-reduced-motion');
    expect(html).toContain('nonce="controlled-nonce"');
    expect(html).toContain('data-performance-surface="booking"');
    expect(html).toContain(`data-performance-contract="${PERFORMANCE_DOCUMENT_STYLE_VERSION}"`);
    expect(html).toContain(performanceDocumentCss);
    expect(html).toContain(operatorDocumentCss);
    expect(html).toContain('--color-performance-grid:rgb(9 9 9 / .055)');
    expect(html).toContain('--font-performance-display-weight:500');
    expect(html).toContain('CREATE SOMETHING / Schedule');
    expect(html).not.toContain('Scheduler control state');
    expect(html).not.toContain('PERFORMANCE LAB · SCHEDULER');
    expect(html).not.toContain('Scheduler proof contract');
    expect(html).toContain('<title>Workflow Mapping Session | CREATE SOMETHING</title>');
    expect(html).toContain('<h1>Map One Workflow</h1>');
    expect(html).toContain('30- or 60-minute workflow mapping session with Micah Johnson');
    expect(html).toContain(
      'Bring one real handoff, its decision owner, and the proof your team needs next.'
    );
    expect(html).not.toContain('focused, 30- or 60-minute conversation');
    expect(html).not.toContain('Createsomething Together / V2');
    expect(html).toContain('class="steps"');
    expect(html).toContain('aria-label="Booking progress"');
    expect(html).toContain('aria-label="Meeting duration"');
    expect(html).toContain('data-duration="30"');
    expect(html).toContain('data-duration="60"');
    expect(html).toContain('durationMinutes: 30');
    expect(html).toContain('durationMinutes:String(state.durationMinutes)');
    expect(html).toContain('id="duration-summary"');
    expect(html).toContain("dateRail.className='date-rail'");
    expect(html).toContain("dateRail.setAttribute('role','tablist')");
    expect(html).toContain("timePanel.className='time-panel'");
    expect(html).toContain('selectedDay: null');
    expect(html).toContain("head.className='day-head'");
    expect(html).toContain("'-minute openings · '");
    expect(html).toContain('id="status-state"');
    expect(html).toContain('event.source !== parent');
    expect(html).toContain("event.origin !== 'https://createsomething.agency'");
    expect(html).toContain("event.data?.type === 'create-something:scheduler-access'");
    expect(html).toContain('sessionStorage.setItem(tokenKey(access.bookingId),access.actionToken)');
    expect(html).toContain('state.actionToken=result.actionToken');
    expect(html).toContain('context:state.context');
    expect(html).toContain('--color-performance-signal:#0057b8');
    expect(html).toContain('--color-performance-growth:#007a4d');
    expect(html).toContain('--color-performance-ready:var(--color-performance-growth)');
    expect(html).not.toContain('border-radius:999px');
    expect(html).not.toContain('Georgia,serif');
    expect(html).not.toContain('pt_secret_');
  });

  it('encodes deployment configuration before embedding it in HTML or script', () => {
    const html = schedulerPage({
      nonce: 'controlled-nonce',
      turnstileSiteKey: 'site-key"><script>unsafe()</script>'
    });

    expect(html).not.toContain('data-sitekey="site-key"><script>');
    expect(html).not.toContain('"turnstileSiteKey":"site-key"><script>');
    expect(html).toContain('&quot;&gt;&lt;script&gt;unsafe()&lt;/script&gt;');
    expect(html).toContain('\\u003cscript>unsafe()\\u003c/script>');
  });

  it('retains the editorial embed after a confirmed booking', () => {
    const page = schedulerPage({ nonce: 'test', embedded: true });
    expect(page).toContain("params.set('embed', 'editorial')");
  });

  it('renders an explicit Workflow Compiler Integration fit call for that intent only', () => {
    const integration = schedulerPage({
      nonce: 'controlled-nonce',
      intent: 'compiler-integration'
    });
    const unknown = schedulerPage({ nonce: 'controlled-nonce', intent: 'unknown-offer' });

    expect(integration).toContain(
      '<title>Workflow Compiler Integration Fit Call | CREATE SOMETHING</title>'
    );
    expect(integration).toContain('<h1>Fit One Integration</h1>');
    expect(integration).toContain('one repository, one consequential workflow');
    expect(integration).toContain('const offerIntent="compiler-integration";');
    expect(integration).toContain(
      "history.replaceState({},'',canonicalBookingUrl(state.booking.bookingId));"
    );
    expect(integration).not.toContain('<h1>Map One Workflow</h1>');
    expect(unknown).toContain('<title>Workflow Mapping Session | CREATE SOMETHING</title>');
    expect(unknown).toContain('<h1>Map One Workflow</h1>');
    expect(unknown).toContain('const offerIntent=null;');
  });

  it('renders and preserves the Agent Foundation offer intent', () => {
    const foundation = schedulerPage({
      nonce: 'controlled-nonce',
      intent: 'agent-foundation'
    });

    expect(foundation).toContain('<title>Agent Foundation Fit Call | CREATE SOMETHING</title>');
    expect(foundation).toContain('<h1>Fit One Agent Foundation</h1>');
    expect(foundation).toContain('one agent project, one role, one job');
    expect(foundation).toContain('const offerIntent="agent-foundation";');
    expect(foundation).not.toContain('<h1>Map One Workflow</h1>');
  });

  it('keeps technical review fit and quote boundaries through the scheduler', () => {
    const html = schedulerPage({ nonce: 'test-nonce', intent: 'technical-review' });
    expect(html).toContain('<h1>Discuss Your Existing Project</h1>');
    expect(html).toContain('before paid work starts');
    expect(html).toContain('const offerIntent="technical-review";');
    expect(html).not.toContain('<h1>Map One Workflow</h1>');
  });

  it('renders the support offer and preserves its allowlisted intent for booking', () => {
    const html = schedulerPage({ nonce: 'test-nonce', intent: 'system-support' });
    expect(html).toContain('Remote Software Support Discussion | CREATE SOMETHING');
    expect(html).toContain('Discuss One Support Problem');
    expect(html).toContain('const offerIntent="system-support";');
    expect(html).toContain('This is not emergency coverage.');
  });

  it('does not offer booking management actions after cancellation', () => {
    const cancelledActions = renderBookingManagementActions('cancelled');
    const committedActions = renderBookingManagementActions('committed');
    const html = schedulerPage({ nonce: 'controlled-nonce' });

    expect(cancelledActions).not.toContain('id="reschedule"');
    expect(cancelledActions).not.toContain('id="cancel"');
    expect(committedActions).toContain('id="reschedule"');
    expect(committedActions).toContain('id="cancel"');
    expect(html).toContain(
      `const renderBookingManagementActions=${renderBookingManagementActions.toString()}`
    );
  });
});
