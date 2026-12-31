import { marketingPagePortfolio } from './marketingPages';
import { usesAgencyMeasuredPublicSurface } from './publicSurfacePolicy';

export type AgencyPageChapter = {
  id: string;
  label: string;
  short: string;
  note: string;
};

export type AgencyPageFoundation = {
  label: string;
  spine: string;
  chapters: AgencyPageChapter[];
};

const chapter = (id: string, label: string, short: string, note: string): AgencyPageChapter => ({ id, label, short, note });
const foundation = (label: string, spine: string, chapters: AgencyPageChapter[] = []): AgencyPageFoundation => ({
  label,
  spine,
  chapters: [
    chapter('main-content', label, 'Start', 'Start at the top.'),
    ...chapters,
    chapter('agency-directory', 'Explore Agency', 'Explore', 'Pick your next stop across .agency.')
  ]
});

/* Each link names a real, stable SSR destination. Ordinals describe reading
   order only. They do not imply activity, readiness, measurements or results.
   Pages with working interfaces keep their task containers, not hidden steps. */
const foundations: Record<string, AgencyPageFoundation> = {
  '/dental-ai-agents': foundation('Dental AI agents', 'BACKUP FOR THE FRONT DESK.', [
    chapter('dental-proof', 'A working example', 'Example', 'Inspect the fictional clinic demo and its synthetic records.'),
    chapter('dental-fit', 'Your practice', 'Fit', 'Connect approved practice sources while staff keep every care call.'),
    chapter('dental-next', 'A place to begin', 'Begin', 'Bring one front-desk bottleneck to a mapping session.')
  ]),
  '/openai-dots': foundation('OpenAI dots / Canon', 'ROOM TO THINK.', [
    chapter('why', 'The possibilities', 'Why', 'Helpful context and follow-through, limited to access you grant.'),
    chapter('with-canon', 'A day with Canon', 'Example', 'Follow the illustrative Gather, Make, and Hand back run.'),
    chapter('your-call', 'Your call', 'Control', 'Keep permissions and consequential calls in plain sight.'),
    chapter('begin', 'A place to begin', 'Begin', 'Pick one daily task and map how to start.')
  ]),
  '/arc/app-review-governance': foundation('App Review Governance', 'TRACE THE CALL.', [
    chapter('app-review-deck', 'Follow the review', 'Review', 'Walk through the authored review deck and its decision stops.'),
    chapter('arc-contract-title', 'Reuse the story', 'Context', 'See how the same review skeleton fits different kinds of work.')
  ]),
  '/dfw-tech-support': foundation('DFW software support', 'FIX WHAT KEEPS JAMMING.', [
    chapter('fit-title', 'When we can help', 'Fit', 'Check what fits scoped remote support and what does not.'),
    chapter('proof-title', 'Inspect the evidence', 'Evidence', 'Read completed work records with their limits still attached.'),
    chapter('next-title', 'Prepare an inquiry', 'Inquire', 'Tell us what broke. Leave the passwords out for now.')
  ]),
  '/airtable-workflow-consulting': foundation('Airtable workflows', 'UNTANGLE THE BASE.', [
    chapter('fit-title', 'Check the fit', 'Fit', 'Start with the Airtable workflow that keeps drifting out of sync.'),
    chapter('proof-title', 'Inspect the evidence', 'Evidence', 'Review the work and limits behind how we fix bases.'),
    chapter('next-title', 'Plan the next step', 'Next', 'Agree on the exact job before anyone shares account access.')
  ]),
  '/dispatch': foundation('Dispatch', 'NOTES FROM THE BUILD.', [
    chapter('featured-report', 'The featured report', 'Report', 'Read what we tested, measured, and left open.'),
    chapter('reader-title', 'Choose your next step', 'Next', 'Pick a practical next move from the findings.'),
    chapter('method-title', 'How we report', 'Method', 'See enough context to doubt our claim yourself.')
  ]),
  '/technical-review': foundation('Technical review', 'OPEN THE HOOD FIRST.', [
    chapter('fit-title', 'When a review helps', 'Fit', 'See when an outside check pays off before a pilot.'),
    chapter('process-title', 'The review process', 'Process', 'Follow one workflow from intake to written findings.'),
    chapter('sample-title', 'Example findings', 'Example', 'Read an illustrative findings report before you book one.'),
    chapter('scope-title', 'Review scope', 'Scope', 'Check what the review covers and what is quoted separately.')
  ]),
  '/agent-foundation': foundation('Agent Foundation', 'FINISH THE FIRST JOB.', [
    chapter('foundation-proof-title', 'What we build', 'Build', 'Inspect what lands in your repo and how you keep going.'),
    chapter('foundation-boundary', 'Your handoff', 'Keep', 'See what comes with Foundation and what launch adds later.'),
    chapter('foundation-fit-title', 'Check the fit', 'Fit', 'Bring one stalled prototype or idea with a clear job to do.')
  ]),
  '/services': foundation('Technical support', 'FIX IT. HAND IT OVER.', [
    chapter('service-recorded-work', 'The actual work', 'Work', 'Watch recorded interfaces before picking a support plan.'),
    chapter('membership', 'Plans and scope', 'Plans', 'Compare Focused and Team capacity, terms, and separate costs.'),
    chapter('remote-support', 'Remote support', 'Remote', 'See how an approved pairing or troubleshooting session runs.')
  ]),
  '/workflow-compiler-integration': foundation('Workflow integration', 'TURN RULES INTO CODE.', [
    chapter('workflow-compiler-integration-story', 'How it fits', 'Method', 'See how one repo workflow moves from notes to CI checks.'),
    chapter('compiler-scope-title', 'Integration scope', 'Scope', 'Check the fixed scope, deliverables, and explicit limits.')
  ]),
  '/agent-readiness': foundation('Agent readiness', 'TEST BEFORE ASSUMING.', [
    chapter('agent-readiness-audit-story', 'The readiness audit', 'Audit', 'See what the audit tests before anyone builds an integration.')
  ]),
  '/book': foundation('Workflow mapping session', 'PICK A TIME. BRING ONE TASK.', [
    chapter('first-party-scheduler', 'Choose a time', 'Time', 'Pick a slot and see what to bring to the call.')
  ]),
  '/contact': foundation('Start a conversation', 'START WITH THE SNAG.', [
    chapter('inquiry-form', 'Prepare your brief', 'Brief', 'Tell us what is stuck and check your note before sending.')
  ]),
  '/map': foundation('Map the workflow', 'DRAW THE REAL WORK.', [
    chapter('canvas', 'The workspace', 'Map', 'Sketch the steps, tools, and approvals on the canvas.')
  ]),
  '/control': foundation('Control live work', 'WATCH LIVE. HOLD RISKY CALLS.', [
    chapter('control-operating-story', 'How Control operates', 'Operate', 'Read how authority, approvals, records, and recovery run live.')
  ]),
  '/basketball-systems-lab': foundation('Basketball Systems Lab', 'READ THE WHOLE FLOOR.', [
    chapter('lab', 'Run the lab', 'Lab', 'Pull the policy levers and watch the league react.'),
    chapter('board-report', 'Read the board report', 'Report', 'Inspect what the model reported after each turn.')
  ]),
  '/proof/marketplace-workflow': foundation('Marketplace workflow proof', 'SHOW THE WORKINGS.', [
    chapter('marketplace-proof-story', 'Read the workflow', 'Workflow', 'Trace one review workflow from map to replay and checks.'),
    chapter('workflow-library-link-title', 'Go deeper', 'Guides', 'Open the related guides when you want the underlying mechanics.')
  ]),
  '/stack': foundation('What your team keeps', 'KEEP WHAT YOU PAID FOR.', [
    chapter('stack-ownership-story', 'Ownership and handoff', 'Keep', 'See what stays yours, what is licensed, and who runs what.')
  ]),
  '/partners': foundation('Connected tools', 'CONNECT WITH EYES OPEN.', [
    chapter('tool-fit', 'Choose the tool fit', 'Fit', 'Start with the job, then pick the tools that earn a seat.'),
    chapter('tool-deliverables', 'What you keep', 'Keep', 'Inspect the map, permission limits, and run history you keep.')
  ]),
  '/for-service-providers': foundation('Use it with clients', 'CLEAN HANDOFFS FOR CLIENTS.', [
    chapter('provider-lifecycle', 'The delivery path', 'Delivery', 'Follow a client engagement from workflow map to final handoff.'),
    chapter('provider-boundaries', 'Client access boundaries', 'Access', 'Reuse the method while keeping every client account strictly separate.')
  ]),
  '/methodology': foundation('How we work', 'TRIM FIRST. CONNECT SECOND.', [
    chapter('methodology-argument', 'The method in practice', 'Method', 'See why removing clutter comes before adding an agent.')
  ]),
  '/practice': foundation('Try the method', 'TEST THE BOUNDARY FIRST.', [
    chapter('delegation-practice-argument', 'Plan and review a task', 'Practice', 'Walk through delegating one task without guessing where it stops.'),
    chapter('evidence', 'Inspect the evidence', 'Evidence', 'Check the recorded run notes before moving forward.')
  ]),
  '/security': foundation('Security and access', 'CHECK THE LOCKS FIRST.', [
    chapter('security-controls', 'Access checks', 'Checks', 'Trace identity, entitlements, credentials, and how access stops.')
  ]),
  '/bearer-token-policy': foundation('Bearer token policy', 'NO SHARED CREDENTIALS.', [
    chapter('token-responsibilities', 'Your responsibilities', 'Your role', 'Read how personal tokens must be stored, used, and protected.'),
    chapter('token-enforcement', 'Enforcement', 'Enforce', 'See when access is revoked and how incidents are handled.')
  ]),
  '/cloudflare': foundation('Cloudflare runtime', 'A STEADY PLACE TO RUN.', [
    chapter('cloudflare-runtime-story', 'The operating path', 'Runtime', 'Read how Workers, durable state, and recovery hold up live.')
  ]),
  '/products': foundation('Services and tools', 'PICK THE RIGHT WRENCH.', [
    chapter('product-recorded-work', 'The actual work', 'Work', 'Start with recorded interfaces instead of promises.'),
    chapter('capabilities', 'Explore capabilities', 'Explore', 'Inspect what we build, what is storyboarded, and what you keep.'),
    chapter('choose-product', 'Choose a path', 'Choose', 'Compare Map, Build, and Control alongside their access rules.')
  ]),
  '/scopefield': foundation('Scopefield', 'A BROWSER THAT WAITS.', [
    chapter('focused-proof', 'How the boundary works', 'Boundary', 'Inspect the Page workspace model and its recorded limits.'),
    chapter('handoff', 'Try the beta', 'Beta', 'Check Mac requirements and beta limits before downloading.')
  ]),
  '/products/ground': foundation('Ground', 'CHECK BEFORE CLAIMING.', [
    chapter('ground-operating-path', 'Connect Ground', 'Connect', 'Grab the setup snippet for your coding agent.'),
    chapter('ground-guardrail', 'How the check works', 'Check', 'See what Ground forces an agent to verify before answering.'),
    chapter('ground-proof', 'Inspect the proof', 'Proof', 'Read the recorded findings behind the claim.'),
    chapter('ground-handoff-title', 'Put it to use', 'Use', 'Drop evidence checks into your repo workflow.')
  ]),
  '/products/signal': foundation('Signal', 'CATCH THE DRIFT EARLY.', [
    chapter('signal-operating-boundary', 'Signal operating boundary', 'Boundary', 'See what changes Signal watches and where it routes them.')
  ]),
  '/products/decision': foundation('Decision', 'HOLD THE HUMAN CALL.', [
    chapter('decision-operating-boundary', 'Decision operating boundary', 'Boundary', 'See how approvals, holds, and stops work in the queue.')
  ]),
  '/products/proof': foundation('Proof', 'KEEP THE RECEIPT.', [
    chapter('proof-operating-boundary', 'Proof operating boundary', 'Boundary', 'Inspect what gets recorded and where that evidence stops.')
  ]),
  '/products/loom': foundation('Loom route', 'ARCHIVED, NOT ERASED.', [
    chapter('loom-archive-story', 'The current path', 'Path', 'Read what Loom proved and why active work now lives in Linear.')
  ]),
  '/field-reports': foundation('Field reports', 'NUMBERS WITH LIMITS ATTACHED.', [
    chapter('reports', 'Read the reports', 'Reports', 'Pick a sourced report showing both measured results and what stayed blocked.')
  ]),
  '/field-reports/template-review': foundation('Template review field report', '49 PACKETS BUILT. HUMANS DECIDED.', [
    chapter('result', 'The measured result', 'Result', 'Read what 49 of 50 completed packets proved and what stays unmeasured.'),
    chapter('field-context-title', 'The approval boundary', 'Boundary', 'See where automated prep stops and human reviewers take over.')
  ]),
  '/field-reports/upstream-contributions': foundation('Upstream contributions', 'FIX THE TOOLS UPSTREAM.', [
    chapter('contribution', 'What changed', 'Changes', 'Read the merged patches and release notes directly.'),
    chapter('evidence', 'Inspect the evidence', 'Evidence', 'Open the commits and upstream links behind each entry.')
  ]),
  '/use-cases/business': foundation('AI for business tasks', 'FIX ONE MONDAY CHORE.', [
    chapter('business-pilot-story', 'The pilot path', 'Pilot', 'See how one repeated office task becomes a scoped pilot.')
  ]),
  '/use-cases/enterprise': foundation('Enterprise workflows', 'GUARDRAILS BEFORE SCALE.', [
    chapter('enterprise-control-story', 'The operating model', 'Operate', 'Read how enterprise approvals, records, and recovery hold together.')
  ]),
  '/canon': foundation('How Canon took shape', 'FELT, GRAPHITE, AND REPAIRS.', [
    chapter('first-gesture', 'The first hop', 'Hop', 'Meet the early graphite sketch before the wool arrived.'),
    chapter('material-title', 'Finding the material', 'Felt', 'See how needle-felted wool gave Canon its face.'),
    chapter('gestures-title', 'Six gestures', 'Gestures', 'Inspect the six gestures that carry a walkthrough.'),
    chapter('rig-title', 'The walkthrough rig', 'Rig', 'See how Canon points without stealing the whole frame.')
  ]),
  '/about': foundation('About the work', 'SMALL SHOP. REAL TOOLS.', [
    chapter('about-letter', 'A note from Micah', 'The note', 'Read why CREATE SOMETHING stays small, direct, and inspectable.')
  ]),
  '/workflows': foundation('Workflow guides', 'FIELD GUIDES, NOT HYPE.', [
    chapter('guides', 'Find a guide', 'Guides', 'Pick the workflow problem or boundary you want unpacked.'),
    chapter('playbook-route', 'Apply the method', 'Apply', 'Turn a guide into a working path for your team.'),
    chapter('library-faq-heading', 'Common questions', 'Questions', 'Read how these guides stay bounded and honest.')
  ]),
  '/privacy': foundation('Privacy', 'YOUR DATA. YOUR CALL.', [
    chapter('policy-content', 'Read the privacy policy', 'Policy', 'Review data handling and separate privacy choices.')
  ]),
  '/terms': foundation('Terms of service', 'THE ACTUAL TERMS.', [
    chapter('policy-content', 'Read the terms', 'Terms', 'Review the conditions for using the service.')
  ]),
  '/support-brief': foundation('Prepare a support brief', 'NAME THE SNAG CLEARLY.', [
    chapter('agent-heading', 'Start with your agent', 'Start', 'Import a brief your agent drafted, or write one here.'),
    chapter('brief-form', 'Write the brief', 'Write', 'Describe the task, owner, evidence, and explicit limits.')
  ]),
  '/ai-workflow-control': foundation('AI workflow control', 'BOUND BEFORE RUNNING.', [
    chapter('workflow-control-boundary', 'The control boundary', 'Boundary', 'Read how authority, checks, and handoffs stay visible.')
  ]),
  '/ai-workflow-recovery': foundation('AI workflow recovery', 'ALWAYS LEAVE AN UNDO.', [
    chapter('workflow-recovery-boundary', 'The recovery path', 'Recover', 'Read how a misbehaving workflow stops and rolls back cleanly.')
  ]),
  '/marketplace-review-automation': foundation('Marketplace review automation', 'AUTOMATE PREP. KEEP JUDGMENT.', [
    chapter('marketplace-review-boundary', 'The review boundary', 'Review', 'Keep evidence prep fast and final review calls with people.')
  ]),
  '/arcs': foundation('Workflow presentations', 'STEP BY STEP.', [
    chapter('arc-filter-title', 'Find a starting point', 'Find', 'Filter by task, tool, or walkthrough format.')
  ]),
  '/experiments': foundation('Experiments and research', 'TRY IT. BREAK IT. WRITE IT DOWN.', [
    chapter('research-destinations', 'Explore research on .io', 'Research', 'Head over to .io where the experiments and papers live.')
  ])
};

// Reuse the already-loaded public portfolio term rather than shipping the full
// workflow article corpus into every page's navigation bundle.
for (const entry of marketingPagePortfolio) {
  if (entry.decision === 'archive' || !entry.path.startsWith('/workflows/')) continue;
  const term = entry.requiredTerms[1];
  if (!term) continue;
  foundations[entry.path] = foundation(term, 'FOLLOW THE WORKING PATH.', [
    chapter('signals-heading', 'When this approach helps', 'Fit', 'Check the warning signs before adopting this pattern.'),
    chapter('operating-path', 'Follow the steps', 'Steps', 'Walk through the bounded steps in order.'),
    chapter('artifacts-heading', 'What to keep', 'Keep', 'See the files and records worth keeping around.'),
    chapter('proof-heading', 'Supporting examples', 'Examples', 'Check the recorded evidence backing up the guide.')
  ]);
}

export function getAgencyPageFoundation(pathname: string, bookingIntent?: string | null): AgencyPageFoundation | null {
  const path = pathname.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  // Home retains its authored dial. Experiment details redirect to .io before
  // rendering, so do not invent an unreachable Agency reading sequence.
  if (path === '/' || /^\/experiments\/[^/]+$/.test(path) || !usesAgencyMeasuredPublicSurface(path)) return null;
  const result = foundations[path] ?? (/^\/arc\/[^/]+$/.test(path)
    ? foundation('Workflow presentation', 'WALK THROUGH THE PLAN.', [
        chapter('arc-presentation', 'Follow the plan', 'Plan', 'Inspect each registered step and the records it leaves.'),
        chapter('registry-arc-contract-title', 'Read the full context', 'Context', 'Open the full workflow context before acting.')
      ])
    : null);
  // Publication and 404 decisions stay with the route loader. Callers also
  // suppress this presentation on error pages; no catalog import is needed.
  if(path === '/book' && result){
    const names: Record<string,string> = {'agent-foundation':'Agent Foundation fit call','technical-review':'Technical review fit call','compiler-integration':'Workflow integration fit call','system-support':'Software support discussion'};
    const label=names[bookingIntent ?? ''] ?? result.label;
    return {...result,label,spine:bookingIntent && names[bookingIntent] ? 'CHECK THE FIT FIRST.' : result.spine,chapters:result.chapters.map((item,index)=>({...item,...(index===0?{label}: {})}))};
  }
  return result ? { ...result, chapters: result.chapters.map(item => ({ ...item })) } : null;
}
