# CREATE SOMETHING Canon Webflow Components

React component library for Webflow positioned around Canon parity.

The package currently contains a mix of:
- Canon-parity exports already present in Webflow
- Ona-styled business logic exports for workflow qualification, routing, and ROI surfaces
- Canon control-plane exports for operator surfaces backed by Cloudflare preview routes
- compatibility components carried forward from earlier Maverick-derived work
- section-level components that are useful in Webflow but are not Canon parity targets

## Installation

```bash
cd packages/webflow-components
npm install
```

## Cato source authority

Cato's delivery source is [createsomethingtoday/cato-webflow-components](https://github.com/createsomethingtoday/cato-webflow-components).
The monorepo Cato components and retained June snapshot are historical copies.
The standalone repository contains later CMS hydration, team ordering, navigation,
and author-layout work; do not recover an older copy by sharing it over that library.
The monorepo share preflight rejects any manifest that resolves Cato components,
including a catch-all manifest. Use a scoped non-Cato manifest for other libraries.
Local bundling remains available for historical comparison; it is not a share.

## Publish to Webflow

Use the guarded, scoped script for an approved Marketplace share. From the repository root:

```bash
WEBFLOW_LIBRARY_SHARE_APPROVED=1 infisical run --env=prod --path=/webflow/template-marketplace -- pnpm --dir packages/webflow-components run share:marketplace
```

This resolves the Marketplace manifest, rejects Cato/internal components, checks source
freshness, and uses the Marketplace workspace credential. Direct `webflow library share`
bypasses these guards. The catch-all `share` and historical `share:cato` commands are blocked
because their manifests include superseded Cato source.

## Verify Locally

```bash
pnpm run verify
```

This runs TypeScript and `webflow library bundle --public-path / --no-input` before sharing.

## Parity Status

Current Canon parity by exported component name:

| Canon component | Status | Notes |
|---|---|---|
| `Button` | `ported` | Present in the Webflow library |
| `Footer` | `ported with cleanup remaining` | Present, but implementation still carries older branding assumptions |
| `Select` | `ported` | Present in the Webflow library |
| `Navigation` | `ported` | Canon navigation now exists separately from legacy `Header` |
| `Heading` | `ported` | Canon fluid heading scales are available in Webflow |
| `Card` | `ported` | Canon surface card is separate from legacy `GlassCard` |
| `TextField` | `ported` | Canon text input now exists separately from legacy `Field` |
| `TextArea` | `ported` | Canon multiline field now exists separately from legacy `Field` |
| `Tabs` | `ported` | Canon tabs primitive now exists separately from `Solutions` |
| `Dialog` | `ported` | Canon dialog is now available for Webflow preview composition |
| `CanonControlPanel` | `ported` | Composite operator surface for Webflow + Cloudflare demos |
| `OperatingLayerCards` | `ported` | Database / Automation / Judgment layer cards |
| `EvidenceTrail` | `ported` | Grounded evidence list for proof and review surfaces |
| `ArtifactGrid` | `ported` | Client-safe artifact packet with visibility labels |
| `ActionPreview` | `ported` | Preview-only action surface with optional Cloudflare endpoint |
| `ApprovalGate` | `ported` | Human approval boundary for governed actions |
| `AgentDock` | `ported` | Bounded agent dock with optional Cloudflare endpoint |
| `DecisionQueue` | `ported` | Operator decision list with owner and tier metadata |
| `RuntimeStatus` | `ported` | Cloudflare and governance runtime check panel |
| `LeadQualifier` | `business logic` | Ona-styled workflow qualification with local scoring and optional managed endpoint |
| `RoiCalculator` | `business logic` | Buyer-facing workflow ROI estimator |
| `PricingRecommender` | `business logic` | Offer-tier recommender for Foundation, Workflow System, and Policy OS paths |
| `BookingRouter` | `business logic` | Next-step router for diagnostic, mapping, and Policy OS scope calls |

Phase 1 delivered:
- package metadata and docs reframed around Canon
- token layer normalized toward Canon semantics
- shared primitives added for new React/Webflow ports
- `Navigation`, `Heading`, `Card`, `TextField`, `TextArea`, `Tabs`, and `Dialog` shipped

Legacy or non-Canon surfaces currently in the library:
- `GlassCard`
- `IconCard`
- `Field`
- `StatsDisplay`
- `HeroSection`
- `KineticHero`
- `ProductShowcase`
- `Solutions`
- `ProcessSteps`
- `IconCardGrid`
- `Header`

Canon exports now available in the Webflow package:
- `Heading`
- `Card`
- `TextField`
- `TextArea`
- `Tabs`
- `Dialog`
- `Navigation`
- `CanonControlPanel`
- `OperatingLayerCards`
- `EvidenceTrail`
- `ArtifactGrid`
- `ActionPreview`
- `ApprovalGate`
- `AgentDock`
- `DecisionQueue`
- `RuntimeStatus`
- `LeadQualifier`
- `RoiCalculator`
- `PricingRecommender`
- `BookingRouter`

## Current Components

The current package contains both Canon exports and compatibility exports. The lists below are grouped by what is already present in the Webflow library, not by parity status.

### Core (Group: Core)

| Component | Description | Key Props |
|-----------|-------------|-----------|
| **Button** | Primary CTA button with shine effect | `title`, `href`, `arrow`, `light`, `variant` |

### Cards (Group: Cards)

| Component | Description | Key Props |
|-----------|-------------|-----------|
| **Glass Card** | Glassmorphism container | `glassVariant`, `showShine`, `padding` |
| **Icon Card** | Feature card with icon | `title`, `icon`, `cardVariant`, `variant` |

### Marketplace (Group: Marketplace)

| Component | Description | Key Props |
|-----------|-------------|-----------|
| **Template Card** | CMS-bindable marketplace template card | `templateName`, `templateLink`, `primaryImage`, `creatorName`, `creatorIcon`, `popularityScore` |
| **Template Chat** | Turnstile-backed conversational template finder with floating, inline, and immersive surfaces | `apiBase`, `variant`, `sessionScope`, `hostOverlaySelectors`, `starterPrompts`, `enableAnalytics` |
| **Template Grid** | Worker-backed template search grid with an optional MCP 2.0 campaign lane | `apiBase`, `categorySlug`, `creatorSlug`, `creatorRecordId`, `scopeOverride`, `initialSort`, `pageSize`, `showMcpCampaign`, `campaignCoverage` |
| **Template Filter Bar** | Worker-backed marketplace filters and pills | `apiBase`, `categorySlug`, `creatorSlug`, `creatorRecordId`, `scopeOverride`, `defaultSort` |
| **Template Search Box** | Shared marketplace search input that routes to the standalone search page or filters the current page | `mode`, `variant`, `searchAction`, `queryParam`, `placeholder`, `showButton` |
| **Template Search Page** | Standalone marketplace search experiment surface with search, filter sidebar, active chips, result grid, and no-results recovery | `apiBase`, `title`, `quickSearches`, `scopeOverride`, `defaultSort`, `noindex` |
| **Template Search Sidebar** | Standalone marketplace sidebar with search, All/Featured/Landing/Free rows, dynamic category counts, and vertical filters | `apiBase`, `title`, `interactionMode`, `countMode`, `showSearch`, `showCategories`, `showCounts` |
| **Template Search Results** | Standalone search results grid with inline no-results recovery | `apiBase`, `creatorSlug`, `creatorRecordId`, `scopeOverride`, `defaultSort`, `pageSize`, `emptyTitle` |
| **Template Detail Hero** | CMS-bindable template detail hero with creator context, offer-aware CTAs, sticky CTA tracking, and desktop/mobile preview iframe | `templateName`, `categoryNames`, `categoryLinks`, `creatorName`, `price`, `marketplaceTemplateId`, `fulfillmentUrl`, `offerEnabled` |
| **Marketplace Landing Hero** | Search-backed landing hero with template search form, popular category suggestions, and native-vs-template-search experiment routing | `apiBase`, `title`, `searchExperience`, `searchAction`, `templateSearchAction`, `queryParam`, `useSearchSuggestions`, `enableAnalytics` |
| **Template Carousel Section** | Worker-backed editorial carousel for marketplace landing sections | `preset`, `title`, `ctaLink`, `scopeOverride`, `sortOverride`, `itemLimit`, `enableAnalytics` |
| **Popular Category Grid** | Search-backed marketplace use-case grid with live counts and optional thumbnails | `apiBase`, `layout`, `categories`, `useSearchCategories`, `maxCategories`, `enableAnalytics` |
| **Marketplace FAQ** | Accessible marketplace FAQ accordion with optional FAQPage JSON-LD | `items`, `openFirst`, `allowMultipleOpen`, `includeStructuredData`, `enableAnalytics` |
| **Submission Guidelines** | Template submission guidelines from the Marketplace CMS (Submission Guidelines collection) via `/api/templates/guidelines`, as one document with a section index, search, Required and Validator filters, and a copy link control on each rule | `apiBase`, `defaultSection`, `syncUrlHash`, `showRuleTags` |
| **Marketplace Landing Experiment Gate** | Optimizely-compatible test gate for control/treatment reveal and exposure tracking | `mode`, `trafficPercent`, `controlSelector`, `treatmentSelector`, `optimizelyExposureEvent` |
| **Featured Creator Card** | CMS-bindable monthly featured creator card | `creatorName`, `creatorLink`, `creatorAvatar`, `headline`, `featuredTemplateCount`, `newTemplates90d`, `buyerDemand`, `categoryBreadth`, `topTemplateName`, `topTemplateImage` |

#### Template Chat multisurface contract

- Give every independent surface a stable, distinct `sessionScope`. The Marketplace default remains `marketplace` so existing same-tab continuity is preserved.
- Keep `hostOverlaySelectors` pointed at host-owned consent/modal layers. On phone viewports, Template Chat yields the composer zone while one of those layers owns interaction and returns the launcher after dismissal.
- User prompts are limited to 4,000 characters at both the DOM and React state boundaries. Agent requests remain capped at 20 messages and 40,000 total characters.
- Default analytics emit prompt length and interaction metadata, never raw prompt content. Template-card slugs and conversion attribution remain enabled.
- Library share and site publication remain separate approval-gated promotion actions; a successful local bundle does not publish the component.

#### Template detail category links

For **Template Detail Hero**, prefer binding `Category URLs` from Airtable/Webflow sync instead of relying on label-to-slug inference. `Category Names` and `Category URLs` should use the same newline-delimited order, sourced from the linked Category Group records. Example: `Transportation & Automotive` can display as the breadcrumb label while its paired URL is `https://webflow.com/templates/category/transportation-websites`.

#### Designer profile listings

Use **Template Filter Bar** and **Template Grid** together on `/templates/designers/{slug}` pages to replace the native Webflow Collection List. Both components auto-detect the designer slug from the published URL and pass `creator_slug` to the template search API. When the Designer CMS item exposes the Airtable/Webflow sync record ID, bind it to `creatorRecordId` on both components for the narrowest possible match; otherwise the slug route is sufficient.

#### Template Grid MCP 2.0 campaign

`showMcpCampaign` defaults to `true`, and `campaignCoverage` defaults to
`all_listings`. Template Grid inserts one full-width Webflow MCP 2.0 campaign
after the first complete responsive row on All, Featured, category,
subcategory, creator, style, tag, type, Landing Page, and Free listings. The
campaign remains outside template API totals, sorting, source positions,
infinite-scroll pagination, and Featured-preview navigation. It is suppressed
during active keyword search and whenever there are not enough results to
complete the first responsive row.

Set `campaignCoverage` to `broad` to retain the earlier unfiltered All and
Featured-only behavior, or `off` to disable the campaign independently of the
legacy boolean control.

The campaign renders a CSP-safe Webflow-hosted poster without loading video
data. After the visitor opens the accessible modal, a native player loads the
Cloudflare custom-domain 1080p MP4 with byte-range playback and timed English
captions. Normal playback starts muted; reduced-motion visitors receive a
paused, audible player. Loading, buffering, ended/replay, and retryable failure
states remain inside the accessible dialog and native controls participate in
its keyboard focus boundary. Campaign analytics use `TemplateCampaignLane`
with the scopes
`campaign_impression`, `campaign_video_opened`, `campaign_video_closed`, and
`campaign_mcp_setup_clicked`; impressions fire once when at least half of the
campaign enters the viewport, and events do not include raw search, template,
or creator values.

### Forms (Group: Forms)

| Component | Description | Key Props |
|-----------|-------------|-----------|
| **Field** | Form input/textarea | `label`, `type`, `textarea`, `error` |
| **Select** | Dropdown selector | `label`, `items`, `placeholder` |

### Data (Group: Data)

| Component | Description | Key Props |
|-----------|-------------|-----------|
| **Stats Display** | Animated counters | `stats` (JSON), `columns`, `animated` |

### Business Logic (Group: Business Logic)

| Component | Description | Key Props |
|-----------|-------------|-----------|
| **Lead Qualifier** | Ona-styled workflow qualification with local scoring and optional managed endpoint | `questions` (JSON), `outcomes` (JSON), `endpointUrl` |
| **ROI Calculator** | Buyer-facing calculator for the value of fixing one workflow | `defaultMonthlyLeads`, `conversionLiftPercent`, `endpointUrl` |
| **Pricing Recommender** | Offer-tier recommender for Foundation, Workflow System, and Policy OS paths | `plans` (JSON), `defaultWorkflowRisk`, `endpointUrl` |
| **Booking Router** | Routes visitors to the right next step from urgency, systems, revenue impact, and approval complexity | `routes` (JSON), `defaultUrgency`, `endpointUrl` |

Business logic components are designed to work with static Webflow props first. Where an endpoint prop exists, it should point at a managed Cloudflare/Dify/MCP boundary that returns sanitized recommendations. Do not place secrets, bearer tokens, or privileged workflow instructions in component props.

### Control Plane (Group: Control Plane)

| Component | Description | Key Props |
|-----------|-------------|-----------|
| **Canon Control Panel** | Full operator control surface for MCPs, agents, workflows, Dify, Composio, Cloudflare, approvals, and evidence | `contextEndpointUrl`, `agentEndpointUrl`, `actionEndpointUrl`, JSON content props |
| **Business Context Switcher** | Business/client/project/workflow scope | `contextEndpointUrl`, `contexts` (JSON), `activeContextId` |
| **Workflow Metrics Strip** | Operating metrics for approvals, decisions, runtime, and boundary state | `contextEndpointUrl`, `metrics` (JSON) |
| **Operating Layer Cards** | Database / Automation / Judgment layer cards | `contextEndpointUrl`, `layers` (JSON), `layout` |
| **Source Truth Status** | Source-of-truth and connectivity status | `contextEndpointUrl`, `sources` (JSON) |
| **Evidence Trail** | Evidence and grounding list | `contextEndpointUrl`, `evidence` (JSON), `compact` |
| **Evidence Manager** | Evidence visibility and review-state manager | `contextEndpointUrl`, `evidence` (JSON) |
| **Artifact Grid** | Client-safe review artifact grid | `contextEndpointUrl`, `artifacts` (JSON), `columns` |
| **Action Preview** | Governed action preview | `contextEndpointUrl`, `endpointUrl`, `contextId` |
| **Approval Gate** | Human approval state panel | `contextEndpointUrl`, `approvalState`, `requiredApprover` |
| **Approval Queue** | Approval review, approve, and block queue with local fallback state | `contextEndpointUrl`, trusted-proxy `endpointUrl`, `approvals` (JSON) |
| **Action Execution Queue** | Preview, queued, approved, blocked, and executed action states | `contextEndpointUrl`, `items` (JSON) |
| **Agent Dock** | Bounded Q&A dock | `contextEndpointUrl`, `endpointUrl`, `suggestedPrompts` (JSON) |
| **Decision Queue** | Operator decisions and owners | `contextEndpointUrl`, `decisions` (JSON) |
| **Operator Activity Log** | Public-safe audit trail | `contextEndpointUrl`, `events` (JSON) |
| **Runtime Status** | Runtime checks and status | `contextEndpointUrl`, `status`, `checks` (JSON) |

### Sections (Group: Sections)

| Component | Description | Key Props |
|-----------|-------------|-----------|
| **Kinetic Hero** | Full-screen hero with video | `title`, `subtitle`, `videoSrc`, `ctaText` |
| **Product Showcase** | 3-column product grid | `products` (JSON), `variant` |
| **Solutions** | Tabbed content | `heading`, `tabs` (JSON), `variant` |
| **Process Steps** | Step navigator | `heading`, `steps` (JSON), `variant` |
| **Icon Card Grid** | Grid of icon cards | `heading`, `cards` (JSON), `columns` |

### Cato Supply (Group: Cato Supply)

This is a historical inventory of the monorepo copy. Current Cato components, client content, and delivery instructions belong to the standalone repository linked above; the historical contracts below are not current promotion instructions.

| Component | Description | Key Props |
|-----------|-------------|-----------|
| **Cato Navigation** | Primary Cato navigation with About dropdown links for Who We Are, Leadership, Board, Solutions, and Technology plus Insights mega menu, Case Studies, Risk Radar, and Product Search | `logoImage`, Webflow `Link` props, URL fallbacks, `itemsEndpointUrl`, `showInsightsMegaMenu`, `linkMode` |
| **Cato Supply Search Hero** | Homepage hero with Product Search redirect and Risk Radar catalog | `heading`, `productSearchUrl`, `apiUrl`, `showRiskRadar` |
| **Cato Product Search Form** | Standalone search form redirecting to Cato Product Search | `placeholder`, `buttonLabel`, `productSearchUrl` |
| **Cato Risk Radar Catalog** | Live Risk Radar table replacing the custom-code embed | `apiUrl`, `riskRadarUrl`, `rowsJson`, `fetchEnabled`, `autoScroll` |
| **Cato Insights Mega Menu** | Self-contained Insights mega-menu content | `heading`, `summary`, `itemsEndpointUrl`, `categoriesJson`, `itemsJson` |
| **Cato Insights Hub** | Insights landing page with category cards and latest content | `itemsEndpointUrl`, `categoriesJson`, `itemsJson`, `itemLimit`, `showFilterRail` |
| **Cato Insights Archive** | Focused archive page for Resiliency, Research, Resources, or Newsroom | `categoryId`, `showSubscribe`, `itemsEndpointUrl`, `itemsJson` |
| **Cato Insights Archive Shell** | CMS-ready archive shell that renders endpoint items inside its archive panel | `categoryId`, `categorySlug`, `showItems`, `itemsEndpointUrl` |
| **Cato Insight Category Archive** | CMS category template archive that resolves the active Insight Category from the slug | `categorySlug`, `categoryId`, `showSubscribe`, `itemsEndpointUrl` |
| **Cato Insight CMS Card** | CMS-bindable Insight card for native Webflow Collection Lists | `title`, `summary`, `date`, `contentLabel`, `itemLink` |
| **Cato Insight Detail** | CMS-bindable detail-page article shell | `title`, `summary`, `itemsEndpointUrl`, `bodyJson`, `takeawaysJson`, `categoryId` |
| **Cato About Page** | Improved About page experience with hero, platform focus, proof metrics, values, and mission sections | `valuesJson`, `metricsJson`, `showMission`, `showTeam` |
| **Cato Leadership Page** | Dedicated About dropdown page for leadership profiles | `leadershipJson`, `assetBasePath`, `ctaLabel`, `ctaHref` |
| **Cato Board of Directors Page** | Dedicated About dropdown page for board profiles | `boardJson`, `ctaLabel`, `ctaHref` |
| **Cato Case Studies Landing** | Improved Case Studies landing page with featured story, result proof, and customer story grid | `caseStudiesJson`, `showFeatured`, `linkMode`, `pathPrefix` |
| **Cato Case Study Detail** | CMS-bindable case study detail template with customer profile, challenge, solution, results, and related stories | `slug`, `clientName`, `challengeHtml`, `solutionHtml`, `challengeImage`, `solutionImage`, `resultsJson`, `caseStudiesJson`, `backHref` |

The June 18, 2026 Cato request should be implemented as separate About dropdown pages, not team sections inside the main About page. Use `Cato Leadership Page` for 3 leadership profiles by default (Ryan Zackon placeholder, Lainy Jahnke, Ethan Weinberg), and use `Cato Board of Directors Page` for board profiles. Brian Weichel is removed from the default profile set. Per Cato's July 2, 2026 email, Andy James and Lainy Jahnke should not appear as Board of Directors members. Override with `leadershipJson`, `boardJson`, or the people endpoint only when Cato provides updated approved content.

#### Cato People Endpoint Contract

`Cato About Page`, `Cato Leadership Page`, and `Cato Board of Directors Page` can fetch leadership and board records from `People Endpoint URL` when `Fetch Endpoint People` is enabled. The default endpoint is `https://cato-supply-insights-cms.createsomething.workers.dev/api/cato/team`; JSON props remain explicit Designer overrides.

The endpoint may return an array directly or an object containing `people`, `items`, `members`, or `records`. Each record should include `name`, `role`, optional `bio`, optional image data (`imageUrl`, `photo`, `headshot`, or a nested image object/array with `url`, `src`, `href`, or `fileUrl`), optional `linkedinUrl`, `group` (`leadership` or `board`), and optional `order`. Webflow-style `fieldData` records are supported.

#### Cato-Specific Webflow Library

The historical `webflow.cato.json` identifies the `Cato Supply Components` library
(`cato-supply-components`). It is retained only for local comparison:

```bash
pnpm --dir packages/webflow-components run bundle:cato
```

Sharing from this package is blocked. Follow the standalone repository's reviewed
source and delivery workflow for current Cato work.

#### Historical Cato Insights CMS Archive Contract

The historical implementation used a public cache endpoint rather than authenticated Webflow API calls in the browser. The following records that implementation; verify current configuration in the standalone source before any delivery.

1. Deploy the Cato Insights CMS Worker from `packages/agency/clients/cato-supply-insights-review`.
2. Set the component `Items Endpoint URL` to `/api/cato/insights` on the Worker route, or pass a filtered URL such as `/api/cato/insights?category=newsroom`.
3. Use **Cato Insights Archive Shell** when the page should render the archive intro and item list inside one Code Component.
4. Set `Archive` to `resiliency`, `research`, `resources`, or `newsroom`.
5. Keep `Fetch Endpoint Items` enabled and use `Items JSON` only as fallback content before the endpoint responds.
6. Do not place a native Collection List into the Shell unless intentionally using the legacy slot fallback.

The native **Cato Insight CMS Card** remains available for a Webflow Collection List build, but the preferred route for this Cato implementation is the cached public endpoint rendered directly inside the Code Component.

### Layout (Group: Layout)

| Component | Description | Key Props |
|-----------|-------------|-----------|
| **Header** | Site navigation | `logo`, `navItems` (JSON), `ctaText` |
| **Footer** | Site footer | `logo`, `columns` (JSON), `socialLinks` (JSON) |

## Accent Variants

Some current components still expose older accent variants from the pre-Canon library:

- `default`
- `lithx`
- `petrox`
- `dme`

These remain for compatibility while the package is moved toward Canon-first component parity.

## JSON Data Formats

### Stats Display

```json
[
  {"value": 99, "suffix": "%", "label": "Recovery Rate"},
  {"value": 50, "suffix": "+", "label": "Installations"},
  {"value": 24, "suffix": "/7", "label": "Support"}
]
```

### Featured Creator Card

Bind each card inside a Webflow CMS Collection List. The monthly batch should be generated server-side, reviewed editorially, and stored in CMS fields instead of exposing Airtable or Webflow API tokens in browser props.

Suggested CMS fields:

```json
{
  "month": "2026-06",
  "sortOrder": 1,
  "creatorRecordId": "recdfcBmYwaBCAuma",
  "creatorName": "BRIX Templates",
  "creatorSlug": "brix-templates",
  "creatorProfileUrl": "https://webflow.com/templates/designers/brix-templates",
  "creatorAvatar": "Webflow asset or CMS image",
  "rankLabel": "#1",
  "accent": "demand",
  "headline": "12 featured templates",
  "curationNote": "Selected for sustained buyer demand across 26 category groups.",
  "featuredTemplateCount": "12",
  "newTemplates90d": "9",
  "buyerDemand": "52.6k buys",
  "categoryBreadth": "26",
  "topTemplateName": "Dark X",
  "topTemplateUrl": "https://webflow.com/templates/html/dark-x",
  "topTemplateImage": "Webflow asset or CMS image"
}
```

### Product Showcase

```json
[
  {
    "name": "LithX",
    "tagline": "Mining Solutions",
    "description": "Advanced lithium extraction.",
    "url": "/lithx",
    "videoSrc": "/videos/lithx.mp4"
  }
]
```

### Solutions Tabs

```json
[
  {
    "id": "standard",
    "title": "Standard",
    "subtitle": "Entry-level",
    "description": "Perfect for small operations.",
    "features": ["99% efficiency", "24/7 monitoring"],
    "imageSrc": "/images/standard.jpg"
  }
]
```

### Process Steps

```json
[
  {
    "id": "1",
    "number": 1,
    "title": "Assessment",
    "description": "Analyze current operations.",
    "imageSrc": "/images/step1.jpg"
  }
]
```

### Icon Card Grid

```json
[
  {
    "title": "High Efficiency",
    "description": "99% metal recovery rate",
    "icon": "circle",
    "href": "/efficiency"
  }
]
```

Icon options: `circle`, `square`, `triangle`, `hexagon`

### Navigation Items

```json
[
  {"label": "Products", "href": "/products"},
  {"label": "Solutions", "href": "/solutions"}
]
```

### Lead Qualifier Questions

```json
[
  {
    "id": "workflow",
    "label": "What workflow is creating the most drag?",
    "detail": "Start with the operating path that already has an owner.",
    "options": [
      {"label": "Lead routing or sales handoff", "value": "sales", "score": 18},
      {"label": "Customer support or review queue", "value": "support", "score": 14}
    ]
  }
]
```

### Lead Qualifier Outcomes

```json
[
  {
    "minScore": 58,
    "label": "Policy OS fit",
    "detail": "The workflow touches enough risk and system complexity to justify a governed workflow layer.",
    "ctaLabel": "Map the workflow",
    "ctaHref": "/book",
    "tone": "success"
  }
]
```

### Pricing Recommender Plans

```json
[
  {
    "id": "workflow",
    "name": "Workflow System",
    "price": "$3k+",
    "description": "Connect one workflow to a managed endpoint with routing, evidence, and fallback states.",
    "minScore": 38,
    "ctaLabel": "Map one workflow",
    "ctaHref": "/book",
    "features": ["Cloudflare route", "D1-backed state", "Operator handoff"]
  }
]
```

### Booking Router Routes

```json
[
  {
    "id": "mapping",
    "label": "Workflow mapping session",
    "detail": "Best when one owner can bring the workflow, systems, and approval boundary to the first call.",
    "ctaLabel": "Map workflow",
    "ctaHref": "/book",
    "minScore": 34,
    "tone": "success"
  }
]
```

### Control Plane Endpoint Configuration

The control-plane components work without endpoints by rendering static Webflow props. To enable the hybrid Cloudflare demo, configure:

```text
Workflow Context Endpoint URL: https://<agency-domain>/api/canon/workflow-context
Context ID: create-something-governed-workflow-console
Agent Endpoint URL: https://<agency-domain>/api/canon/agent
Action Endpoint URL: https://<agency-domain>/api/canon/action-preview
```

The workflow context endpoint returns sanitized runtime checks, business contexts, operating metrics, source statuses, operating layers, actions, approvals, execution queue items, evidence, decisions, artifacts, activity events, and agent prompts from Cloudflare-managed workflow state. The action and agent endpoints are preview-only in v1. They return sanitized answers, policy checks, evidence labels, and allowed next actions. They do not expose secrets, raw source records, private workspace URLs, or token-bearing endpoints, and they do not execute external mutations.

Approval persistence uses `POST /api/canon/approval`, but that route requires the server-side `AGENCY_INTERNAL_API_KEY`. Do not place that credential in Webflow props or browser code. Public Webflow compositions should leave `Approval Endpoint URL` empty for local review state, or call approval writes through a trusted authenticated operator proxy.

Use `POST /api/canon/operator-approval` for an operator-only console. That proxy requires an Auth0 `.agency` session with an email in `AGENCY_OPERATOR_EMAILS`; set `Approval Request Credentials` to `include` only when the Webflow page can send a compatible operator session to `.agency`. The production Webflow publish origin is `https://governed-workflow-console.webflow.io`; it is trusted by backend CORS, but the existing `.agency` session cookies are `SameSite=Lax` and do not travel on cross-site fetch POSTs from `webflow.io`. Keep approval persistence disabled on Webflow Designer and `webflow.io` until a Webflow-specific operator auth bridge exists. For the authenticated `.agency` operator surface, use `https://createsomething.agency/api/canon/operator-approval`.

Endpoint props are intentionally deployment-specific. Configure them per Webflow site or environment so component defaults never imply a production target.

`CanonControlPanel` is client-rendered in Webflow (`ssr: false`) on purpose. It is an operator console backed by Cloudflare/D1, not an SEO surface, and client rendering prevents Webflow code-island SSR/client recovery errors from becoming production noise.

### Control Plane JSON Examples

#### Operating Layers

```json
[
  {
    "tier": "Database",
    "title": "Operational Memory",
    "status": "Structured",
    "description": "Authoritative records, review state, and evidence IDs are separated.",
    "evidence": ["Source records", "Review state", "Evidence IDs"],
    "tone": "info"
  }
]
```

#### Action Preview

```json
[
  {
    "id": "draft-operator-brief",
    "label": "Draft operator brief",
    "description": "Prepare a client-safe workflow brief from approved evidence and decisions.",
    "status": "allowed",
    "risk": "low",
    "policyChecks": ["Uses public evidence only", "No credentials or private source data"],
    "evidence": ["Workflow map", "Decision queue"]
  }
]
```

#### Agent Prompts

```json
[
  {
    "label": "What is private?",
    "prompt": "What should stay out of the public surface?"
  }
]
```

## Abundance Pattern Use

The Abundance delivery page is implementation context for these components, not public default content. Reuse the pattern: artifact-backed delivery, Database / Automation / Judgment, bounded agent answers, private/public boundaries, and next-review decisions. Do not ship Abundance-specific client details, staffing language, credentials, source data, or private artifact references in this package.

### Footer Columns

```json
[
  {
    "title": "Company",
    "links": [
      {"label": "About", "href": "/about"},
      {"label": "Careers", "href": "/careers"}
    ]
  }
]
```

### Social Links

```json
[
  {"platform": "linkedin", "href": "https://linkedin.com/company/example"},
  {"platform": "twitter", "href": "https://twitter.com/example"}
]
```

Platforms: `linkedin`, `twitter`, `youtube`, `instagram`, `facebook`

## Design Tokens

The library uses a token layer that is being normalized toward Canon semantics:

- **Colors**: Dark theme with semantic foreground/background hierarchy
- **Spacing**: Golden ratio (φ = 1.618) based spacing scale
- **Typography**: Inter and Inter Tight font families
- **Border Radius**: current components often keep hard edges from earlier work; this is being normalized during Canon parity work
- **Shadows**: Consistent shadow hierarchy
- **Animation**: 200ms (micro), 300ms (standard), 500ms (complex)

### Positioning

This package should now be read as:

1. A Webflow delivery surface for Canon-aligned components
2. A compatibility home for earlier Webflow React components that are still useful
3. A package in transition until Canon primitive parity is complete

### Webflow-Specific Adaptations

These adaptations reflect current Webflow implementation constraints:

| Original | Webflow Adaptation | Reason |
|----------|-------------------|--------|
| Tailwind classes | Inline `CSSProperties` | Webflow requires inline styles |
| Framer Motion | CSS `@keyframes` | Framer Motion unavailable in Webflow |
| No default data | Default demo data | Webflow Designer needs visible preview |
| Existing legacy class prefix | `mavx-` prefix in older components | Compatibility; will be reduced over time |
| GSAP ScrollTrigger | Static (add Webflow Interactions) | GSAP unavailable; use native Interactions |

### Legacy Header Note

The current `Header` component is a legacy compatibility surface rather than Canon `Navigation`. It still carries older logo animation behavior and naming assumptions.

If you need that behavior during the transition, add this custom code to your site's `<head>`:

```html
<script>
// Legacy header logo animation
// Tracks navigation between home and internal pages
(function() {
  const isHome = window.location.pathname === '/' || window.location.pathname === '/home';
  const wasOnInternal = sessionStorage.getItem('mavx-was-internal') === 'true';

  // Set data attribute for CSS-based animation
  document.documentElement.setAttribute('data-logo-expanded', isHome ? 'true' : 'false');
  document.documentElement.setAttribute('data-logo-animate', isHome && wasOnInternal ? 'true' : 'false');

  // Track page context for next navigation
  if (isHome) {
    sessionStorage.removeItem('mavx-was-internal');
  } else {
    sessionStorage.setItem('mavx-was-internal', 'true');
  }
})();
</script>
```

Then in the current `Header` component settings:
- **Home page**: `logoExpanded: true`, `animateLogo: true`
- **Internal pages**: `logoExpanded: false`, `animateLogo: false`

Or use Webflow's native Interactions to animate the logo container width.

## Development

```bash
# Type check
npm run typecheck

# Publish to Webflow
npm run share
```

## Architecture

```
src/
├── components/
│   ├── core/        # Button
│   ├── cards/       # GlassCard, IconCard
│   ├── forms/       # Field, Select
│   ├── data/        # StatsDisplay
│   ├── sections/    # KineticHero, ProductShowcase, etc.
│   └── layout/      # Header, Footer
├── styles/
│   └── tokens.ts    # Design tokens
└── index.ts         # Exports
```

Each component has:
- `ComponentName.tsx` - React implementation
- `ComponentName.webflow.tsx` - Webflow declaration

## Status

This package is usable today, but it should not yet be described as full Canon parity. The current milestone is to complete the Phase 1 Canon foundation and then retire or relabel the remaining non-Canon surfaces more explicitly.
