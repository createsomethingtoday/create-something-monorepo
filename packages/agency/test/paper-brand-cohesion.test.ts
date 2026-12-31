import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import test from 'node:test';

const agencyRoot = resolve(import.meta.dirname, '..');
const read = (relativePath: string) => readFileSync(resolve(agencyRoot, relativePath), 'utf8');

test('Agency uses its property-owned outlined logo assets without changing Canon defaults', () => {
  const navigation = read('../canon/src/lib/components/Navigation.svelte');
  const footer = read('../canon/src/lib/components/Footer.svelte');
  const layout = read('src/routes/+layout.svelte');
  const headerLogo = resolve(agencyRoot, 'static/brand/create-something-horizontal-black.svg');
  const footerLogo = resolve(agencyRoot, 'static/brand/create-something-agency-white.svg');
  const mobileMark = resolve(agencyRoot, 'static/brand/create-something-mark-black.svg');
  const favicon = resolve(agencyRoot, 'static/favicon.svg');
  const maskIcon = resolve(agencyRoot, 'static/mask-icon.svg');
  const manifest = JSON.parse(read('static/manifest.json')) as {
    icons: Array<{ src: string; sizes: string; type?: string; purpose?: string }>;
  };

  assert.match(navigation, /logoAsset\?: NavigationLogoAsset/);
  assert.match(navigation, /mobileSrc\?: string/);
  assert.match(navigation, /<picture class="nav-logo-asset-picture">/);
  assert.match(navigation, /media="\(max-width: 640px\)" srcset=\{logoAsset\.mobileSrc\}/);
  assert.match(
    navigation,
    /@media \(max-width: 640px\)[\s\S]*?\.nav-clear \.nav-logo-asset\s*\{[\s\S]*?height:\s*2\.5rem;/
  );
  assert.match(footer, /brandAsset\?: FooterBrandAsset/);
  assert.match(
    footer,
    /<img class="footer-editorial-identity__asset" src=\{brandAsset\.src\} alt="" \/>/
  );
  assert.match(layout, /create-something-horizontal-black\.svg/);
  assert.doesNotMatch(layout, /mobileSrc:\s*'\/brand\/create-something-mark-black\.svg'/, 'Editorial navigation keeps the readable full wordmark on mobile');
  assert.match(layout, /create-something-agency-white\.svg/);
  assert.match(layout, /enableRouteLogoMotion=\{true\}/);
  for (const asset of [headerLogo, footerLogo]) {
    assert.ok(existsSync(asset), `${asset} must be served by the Agency package`);
    assert.ok(statSync(asset).size > 1_000, `${asset} must be a substantive outlined vector`);
  }
  assert.ok(existsSync(mobileMark), `${mobileMark} must be served by the Agency package`);
  assert.ok(
    statSync(mobileMark).size > 300,
    'the master mobile mark must retain substantive V3 vector geometry'
  );
  assert.ok(existsSync(favicon), `${favicon} must be served by the Agency package`);
  assert.ok(
    statSync(favicon).size > 300,
    'the V3 favicon must retain its rounded-square site-icon geometry'
  );
  assert.ok(existsSync(maskIcon), `${maskIcon} must be served by the Agency package`);
  assert.deepEqual(manifest.icons, [
    { src: 'favicon.svg', type: 'image/svg+xml', sizes: 'any' },
    { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    { src: 'favicon.png', type: 'image/png', sizes: '512x512' }
  ]);
});

test('Agency serves the approved V3 logo files byte-for-byte at its public asset paths', () => {
  const expectedSha256 = new Map([
    [
      'static/brand/create-something-horizontal-black.svg',
      '1f4ff733da74d0a5514988513e659a4eef457c711eb54e135011530a185753bb'
    ],
    [
      'static/brand/create-something-agency-white.svg',
      '44a3adcadc32632cc69038c60c7860c1efb01fe13e4f053cbcd89ceb091293d8'
    ],
    [
      'static/brand/create-something-mark-black.svg',
      'd50ace76dbeabc2fee672599e81434addfe0e83dc41e35e0865ebc4f69942ff2'
    ],
    ['static/favicon.svg', '30e68ec91bd9f550e1efdba377802a581ec2cfb924d8d6e431187f27a5a8403d'],
    ['static/mask-icon.svg', 'd50ace76dbeabc2fee672599e81434addfe0e83dc41e35e0865ebc4f69942ff2']
  ]);

  for (const [relativePath, expected] of expectedSha256) {
    const asset = readFileSync(resolve(agencyRoot, relativePath));
    const actual = createHash('sha256').update(asset).digest('hex');
    assert.equal(actual, expected, `${relativePath} must preserve the approved V3 source`);
  }
});

test('the reversed Agency footer identity owns a black scope on light utility pages', () => {
  const layout = read('src/routes/+layout.svelte');
  assert.match(layout, /<div data-theme="dark" class="agency-footer-scope">\s*<Footer[\s\S]*?create-something-agency-white\.svg[\s\S]*?\/>\s*<\/div>/);
});

test('the Agency footer uses one linked lockup instead of repeating the brand inside its link panel', () => {
  const footer = read('../canon/src/lib/components/Footer.svelte');

  assert.match(
    footer,
    /class="footer-editorial-identity footer-editorial-identity--link"[\s\S]*?aria-label=\{`\$\{brandAsset\.label\} home`\}/
  );
  assert.match(footer, /\{#if usesPerformanceStyle && !usesEditorialStyle\}/);
  assert.match(footer, /\.footer-editorial-identity--link:focus-visible/);
});

test('the homepage retains a readable listing independent of scene motion', () => {
  const home = read('src/routes/+page.svelte');
  const salesHome = read('src/lib/components/AgencySalesHome.svelte');
  const content = read('src/lib/content/agency-story-home.html');

  assert.match(home, /<AgencySalesHome \/>/);
  assert.match(salesHome, /import rawContent from '\$lib\/content\/agency-story-home\.html\?raw'/);
  assert.match(salesHome, /\{@html content\}/);
  assert.match(content, /Put AI on the team,<br>not in charge\./);
  assert.match(
    content,
    /Software used to sit still until someone clicked it\. Now it improvises\. We connect those restless little models to your real tools and hand them a clipboard instead of the keys\. The final stamp and the paper trail stay in human hands\./
  );
  assert.match(content, /Focused/);
  assert.match(content, /Team/);
  assert.match(content, /agency-approved-20261116\/05-connected-workflow\.webp/);
  assert.ok(existsSync(resolve(agencyRoot, 'static/images/agency-approved-20261116/05-connected-workflow.webp')));
  assert.match(content, /Illustrative example/);
  assert.doesNotMatch(content, /<canvas|autoplay/);
  assert.match(salesHome, /<details id="work-library" class="work-library" bind:open=\{libraryOpen\}>/);
  assert.match(salesHome, /<summary>Explore the work library/);
  assert.match(salesHome, /\{#if libraryOpen\}<BuiltWork sectionId="engineering-work" \/><FilmCollection \/><SelectedClientWork \/>/);
  assert.match(salesHome, /<noscript><a href="\/products">[\s\S]*?<a href="\/field-reports">/);
  assert.ok(salesHome.indexOf('<BuiltWork') < salesHome.indexOf('<FilmCollection'));
  assert.doesNotMatch(home + salesHome, /PerformanceNarrativeStage|motionIntent|ScrollTrigger|Lenis|SmoothScroll/);
});

test('the preserved previous homepage retains its evidence and partner qualification records', () => {
  const home = read('src/routes/+page.svelte');
  const content = read('src/lib/content/agency-home.html');
  const campaignOpening = read(
    '../canon/src/lib/components/performance/PerformanceCampaignOpening.svelte'
  );
  const field = read('src/lib/components/PlaybookField.svelte');

  assert.match(home, /<AgencySalesHome \/>/);
  assert.match(content, /href="\/book\?source=agency&intent=workflow-mapping&lane=workflow_infrastructure"/);
  assert.match(content, /href="#plans"/);
  assert.match(content, /href="\/case-studies\/webflow-marketplace"/);
  assert.match(content, /Webflow did not commission this work through CREATE SOMETHING/);
  assert.match(content, /src="\/films\/webflow-marketplace\/overview\.mp4"/);
  // The official Select Partner badge is authorized; retain its qualification link and accessible identity.
  assert.match(content, /href="\/stack#openai-qualifications"[^>]*><img src="\/images\/agency-sales\/OpenAI_Select_Partner_Badge\.png"[^>]*alt="OpenAI Select Partner"/);
  assert.match(content, /href="https:\/\/github\.com\/openai\/codex-security\/commit\/[a-f0-9]{40}"/);
  assert.match(content, /Original conceptual illustration \/ people approve the work/);
  assert.match(content, /not delivered hardware/);
  assert.match(content, /These projects show delivered work; they are not evidence of client adoption of OpenAI tools\./);
  assert.match(content, /Your team keeps approval authority\./);
  assert.match(content, /Approval applies to the stated action and scope\./);
  assert.match(content, /A refusal stops that action; it does not grant a workaround\./);
  assert.match(content, /Correctness still needs evidence from the output and its checks\./);
  assert.match(content, /id="plans"/);
  assert.match(content, /Scope, costs &amp; ownership/);
  assert.match(content, /You approve the budget first\./);
  assert.match(content, /before payment/);
  assert.match(content, /you own commissioned deliverables under your agreement, except reusable provider tools, which are licensed for continued use/);
  assert.match(content, /href="\/services"/);
  assert.match(content, /which records can be read, which actions can run, and which need approval/);
  assert.match(content, /Your team keeps approval authority/);
  assert.match(campaignOpening, /media\?: PerformanceCampaignMedia/);
  assert.match(field, /O = owner/);
  assert.match(field, /X = opposition/);
});

test('shared campaign titles keep every period optically separated and attached to its word', () => {
  const campaignOpening = read(
    '../canon/src/lib/components/performance/PerformanceCampaignOpening.svelte'
  );

  assert.match(campaignOpening, /title\.split\('\.'\)\.map\(\(part\) =>/);
  assert.match(campaignOpening, /\{#each titleParts as part, index\}/);
  assert.match(
    campaignOpening,
    /class="performance-campaign-opening__punctuated-word"[\s\S]*?class="performance-campaign-opening__period">\.<\/span\s*>/
  );
  assert.match(
    campaignOpening,
    /\.performance-campaign-opening__period\s*\{[\s\S]*?display:\s*inline;[\s\S]*?margin-inline-start:\s*0\.055em;/
  );
  assert.doesNotMatch(
    campaignOpening,
    /\.performance-campaign-opening__period\s*\{[\s\S]*?display:\s*inline-block;/
  );
  assert.match(
    campaignOpening,
    /\.performance-campaign-opening__punctuated-word\s*\{[\s\S]*?white-space:\s*nowrap;/
  );
});

test('the Agency footer adopts the approved public scene while retaining utility media and live CTA copy', () => {
  const layout = read('src/routes/+layout.svelte');
  const footer = read('../canon/src/lib/components/Footer.svelte');
  const offerPanel = read('../canon/src/lib/components/meridian/MeridianOfferPanel.svelte');
  const sceneLead = read('../canon/src/lib/components/background/SceneLead.svelte');
  const backgroundScene = read('../canon/src/lib/components/background/BackgroundScene.svelte');
  const image = resolve(
    agencyRoot,
    'static/images/performance-lab/playbook-footer-decision-gate-macro.webp'
  );
  const metadata = read(
    'content/assets/brand/agency-footer-playbook-decision-gate-macro.v20260810/metadata.md'
  );

  assert.match(layout, /media: usesMeasuredPublicSurface \? agencyFooterSceneMedia : agencyFooterMacroMedia/);
  assert.match(layout, /src: agencyInvitationScene\.src/);
  assert.match(layout, /alt: agencyInvitationScene\.description/);
  assert.match(layout, /title: 'Ready to put AI to work on a useful task\?'/);
  assert.match(layout, /href: primaryCtaHref/);
  assert.match(layout, /description: 'Bring an idea or a project and one task you want help with\.'/);
  assert.match(layout, /playbook-footer-decision-gate-macro\.webp/);
  assert.match(footer, /media\?: \{[\s\S]*?src: string;[\s\S]*?alt: string;/);
  assert.match(footer, /media=\{footerCta\.media\}/);
  assert.match(offerPanel, /media\?: MeridianOfferMedia/);
  // CTA artwork is a CSS background; the legacy asset and description still reach
  // the shared scene. Canon's rendered composition tests cover its semantics.
  assert.match(offerPanel, /src:\s*media\.src,\s*description:\s*media\.alt/);
  assert.match(offerPanel, /<SceneLead\s+\{scene\}/);
  assert.match(sceneLead, /<BackgroundScene\s+\{scene\}/);
  assert.match(backgroundScene, /background-image:\s*var\(--scene-image\)/);
  assert.match(backgroundScene, /aria-label=\{scene\.description\|\|undefined\}/);
  assert.doesNotMatch(offerPanel, /<img\b/);
  assert.ok(existsSync(image));
  assert.ok(statSync(image).size > 100_000, 'footer media must be a substantive raster asset');
  assert.match(metadata, /campaign material only/i);
  assert.match(metadata, /text, logos, people/i);
});

test('Field Reports keeps concept illustration separate from report evidence', () => {
  const reports = read('src/routes/field-reports/+page.svelte');

  assert.match(reports, /background=\{openingScene\}/);
  assert.match(reports, /field-reports-hero-20261116\.webp/);
  assert.match(reports, /description: "Concept illustration:/);
  assert.match(reports, /href: '\/field-reports\/template-review'/);
  assert.match(reports, /upstreamContributionFieldReport/);
  assert.match(reports, /artifactMobilePlacement="flow"/);
  assert.doesNotMatch(reports, /media=\{playbookHeroMedia\.fieldReports\}/);
  assert.match(reports, /Read the results, including the limits\./);
  assert.doesNotMatch(reports, /<PlaybookField variant="proof"/);
});

test('Map leads with its Draw workbench while Template Review retains its campaign media', () => {
  const map = read('src/routes/map/+page.svelte');
  const templateReview = read('src/routes/field-reports/template-review/+page.svelte');
  const heroMedia = read('src/lib/data/playbookHeroMedia.ts');
  const mapDesktop = resolve(
    agencyRoot,
    'static/images/performance-lab/playbook-map-operating-junction.webp'
  );
  const mapMobile = resolve(
    agencyRoot,
    'static/images/performance-lab/playbook-map-operating-junction-mobile.webp'
  );
  const reviewDesktop = resolve(
    agencyRoot,
    'static/images/performance-lab/playbook-template-review-human-gate.webp'
  );
  const reviewMobile = resolve(
    agencyRoot,
    'static/images/performance-lab/playbook-template-review-human-gate-mobile.webp'
  );

  assert.match(map, /\{#if embeddedCanvasOpen\}[\s\S]*?<iframe[^>]*src="https:\/\/draw\.createsomething\.agency\/\?embed=agency"/);
  assert.match(map, /Open full canvas/);
  assert.doesNotMatch(map, /playbookMapSectionMedia|playbookHeroMedia/);
  assert.match(templateReview, /media=\{playbookHeroMedia\.templateReview\}/);
  assert.match(templateReview, /mediaMobilePlacement="background"/);
  assert.doesNotMatch(templateReview, /paperAttachedReceiptMedia/);
  assert.match(heroMedia, /map: \{[\s\S]*?playbook-map-operating-junction\.webp/);
  assert.match(heroMedia, /templateReview: \{[\s\S]*?playbook-template-review-human-gate\.webp/);
  for (const image of [mapDesktop, mapMobile, reviewDesktop, reviewMobile]) {
    assert.ok(existsSync(image), `${image} must be served by the Agency package`);
    assert.ok(statSync(image).size > 20_000, `${image} must be a substantive raster asset`);
  }
});

test('Workflow library opens with a route-specific macro Playbook hero and authored mobile companion', () => {
  const workflows = read('src/routes/workflows/+page.svelte');
  const heroMedia = read('src/lib/data/playbookHeroMedia.ts');
  const desktop = resolve(
    agencyRoot,
    'static/images/performance-lab/playbook-workflows-guide-junction.webp'
  );
  const mobile = resolve(
    agencyRoot,
    'static/images/performance-lab/playbook-workflows-guide-junction-mobile.webp'
  );

  assert.match(workflows, /media=\{playbookHeroMedia\.workflows\}/);
  assert.match(workflows, /mediaMobilePlacement="background"/);
  assert.doesNotMatch(workflows, /artifactOwnsMedia|artifactMobilePlacement/);
  assert.match(heroMedia, /workflows: \{[\s\S]*?playbook-workflows-guide-junction\.webp/);
  for (const image of [desktop, mobile]) {
    assert.ok(existsSync(image), `${image} must be served by the Agency package`);
    assert.ok(statSync(image).size > 20_000, `${image} must be a substantive raster asset`);
  }
});

test('the shared social preview states the current technical support positioning', () => {
  const svgPath = resolve(agencyRoot, 'static/og-image.svg');
  const pngPath = resolve(agencyRoot, 'static/og-image.png');
  const svg = read('static/og-image.svg');

  assert.ok(existsSync(svgPath));
  assert.ok(existsSync(pngPath));
  assert.ok(
    statSync(pngPath).size > 50_000,
    'served raster social card should not be a placeholder'
  );
  for (const label of [
    'AI-NATIVE',
    'TECHNICAL SUPPORT',
    'For your team’s tools and workflows.',
    'DIAGNOSE',
    'ENGINEER',
    'LEARN',
    'AGREED SCOPE',
    'PROJECT CONTEXT',
    'createsomething.agency'
  ]) {
    assert.ok(svg.includes(label), `social preview must include ${label}`);
  }
  assert.doesNotMatch(svg, /Agentic Systems Engineering|AI Automation • Autonomous Systems/);
});
