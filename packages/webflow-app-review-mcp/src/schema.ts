export const DEFAULT_AIRTABLE_BASE_ID = 'appMoIgXMTTTNIc3p';

export const TABLE_IDS = {
  assets: 'tblRwzpWoLgE9MrUm',
  assetVersions: 'tblHxZ2hgSFLZxsZu',
  exceptions: 'tblnbaaIbIulWl0b7',
  governanceFindings: 'App Review Governance Findings',
} as const;

export const DEFAULT_GOVERNANCE_FINDINGS_TABLE_ID = TABLE_IDS.governanceFindings;

export const FIELD_IDS = {
  assets: {
    name: 'fldUzJBor3Gnkykjc',
    marketplaceStatus: 'fld51CeQNGDgW9b0D',
    latestReviewStatus: 'fldZPFzH3q3KBAjNW',
    daysInCurrentReviewStage: 'fldXmGN0yV8EshIWE',
    latestReviewer: 'fldjbCPUcsZo09Zei',
    latestReviewFeedback: 'fldzw69mpWOU1Z1Ex',
    openReviewStatus: 'fldFXxvUZi8Sja5xc',
    capabilities: 'fldxkZNofdI0i1A9a',
    clientId: 'fldtwvVVlTeDRlTYV',
    appId: 'fldxFrPOO2xtLk93e',
    visibility: 'fldCM1pKBKvgAylh2',
    relationshipOwner: 'fld1jZw7if0r3D7xX',
    featuresText: 'fldLMnR8pz6OFSXCg',
    notes: 'fldBVKHOno8aJlnox',
    credentials: 'fldNtdflbOhjx46A0',
    descriptionShort: 'fldgUDxVqRkSqVWn9',
    descriptionLongHtml: 'fldiDg3clkRAaPWU9',
    installUrlDirect: 'fld0WE5PKhWksXpjt',
    installUrlFormula: 'fldb4zMhpa6QqJhe3',
    workspaceDashboardUrl: 'flddMs5x4ttqo4gwl',
    categories: 'fldGYYJGX2cPCK3Oh',
    iconImage: 'fld43LxLHMZb2yF7F',
    iconImageAltText: 'fldKG132fWtKXhwsH',
    carouselImages: 'fldneaPyoRXBAVtS1',
    carouselImagesAltText: 'fldJ2HQ8HgScYomuE',
    paymentTypes: 'fldOe6TV2zC1BDlR3',
    demoVideoUrl: 'fldrlBXRrBW9c1hGW',
    privacyPolicyUrl: 'fldSw4lJp05JLz3nJ',
    termsAndConditionsUrl: 'fldEmM7EFEPoMqHOa',
    websiteUrl: 'fld3OtovhDTyDO0uZ',
    supportEmailOrUrl: 'fldRq4MBDoxMhpiwH',
    documentationUrl: 'fldCwzgU513G7wTju',
    /**
     * ⚙️Scope(s): the scopes the developer selected on the submission form and the developer's
     * reason for each. Read-only here. The developer writes it for the review team only, so a bot
     * profile gets a flag in its place (private-text.ts).
     */
    scopesText: 'fldlFsAqNvG8uAftq',
    /** Linked 🎨Creator's email (rollup) and the 👀 Override that wins when set — requester for outbound tickets. */
    creatorEmail: 'fldHhxmfSNMp117SP',
    creatorEmailOverride: 'fldjCdCvHOy7dVwss',
    /** Linked 🎨Creator's Webflow account email (lookup) and the 👀 Override that wins when set. CC for the review ticket (CRE-2567). */
    creatorWfAccountEmail: 'fldYhLsUwL8FJUM5b',
    creatorWfAccountEmailOverride: 'fldo7ei39ETI7Cjp2',
    creatorName: 'fldbkU8CKmDPtf83d',
    previewSiteUrl: 'fldROrXCnuZyKNCxW',
    promoVideoUrl: 'fldXlxAN7Afc8vUYS',
    // Preflight evidence, written 1:1 by the Marketplace submission form webhook. Read-only here.
    preflightReceipt: 'fldyED3GJQ6RY9FD8',
    preflightBundleSha: 'fldxkahQoKgJ2GSQw',
    preflightReadiness: 'fld1Uv5irWmtmb498',
    preflightSourceMapStatus: 'fldPYQFHhAMrltgg3',
    preflightRuntimeStatus: 'fldQSkFGVbbDFhkXO',
    preflightVerifiedAt: 'fldaMnARk1uVvJX8G',
    preflightTraceError: 'fldQ9PyklHtha2UHK',
    preflightInstallUrlStatus: 'fldHStfyVCmvzMTTC',
    preflightInstallUrlProbe: 'fld9pVFSuvMfbMhGX',
    preflightInstallUrlCheckedAt: 'fldPCPIZgVLDIRsAj',
    preflightInstallUrlCheckedBy: 'fldrs3ObJM8uEYgPq',
    // Backend declaration (2026-10-30): self-attested by the developer on the submission
    // form (New and every Update) after the PHP2Shell / Node2Shell CVEs. Writable here so a
    // reviewer can correct a plausibility error; Webflow does not verify the infrastructure.
    backendHostingModel: 'fldMlSmm8AlzWGZhw',
    backendRuntime: 'fld2q6KbYhc6HMKdz',
    backendRuntimeVersion: 'fldbAGf4BIDGtgrsu',
    backendHostingProvider: 'fldSFlf75x5CJYzgm',
    // Stack labels (2026-11-19, AppSec ask): optional, comma-separated text. Lets Security
    // filter apps by framework or web server when an advisory lands (e.g. nginx).
    backendFrameworks: 'fldzcqyVIsm47w9aT',
    backendWebServers: 'fldOMvPcWZ8Jkr0BH',
    backendDeclaredAt: 'fldyrLslbwNMTPjJF',
  },
  versions: {
    name: 'fldKA9eJja5uajlok',
    creatorName: 'fldVW2Xx0PoLIfw3D',
    submissionSlackTs: 'fld1DNori0GcNmCsO',
    submissionSlackChannel: 'fldAk2TeUduss0gx7',
    reviewStatus: 'flde8Huk5NRIdm2wZ',
    reviewType: 'fldjYFJMGTerFYlol',
    versionNumber: 'fldn2ImbgwKfCdWWA',
    assetLink: 'fldemWilqCQcOCh5s',
    assetRecordIdRollup: 'fldknoYakli2sqznT',
    rejectionReason: 'fldC7Hfkd0TlLtbcy',
    reviewer: 'fldoZScwdH94PVVQE',
    reviewFeedback: 'fldHxIGHMHn4xb9U4',
    rejectionFeedback: 'fldXIdcnOQXLVrsuN',
    submissionDatetime: 'fldWTKKh989L4lTTB',
    submissionDatetimeOverride: 'fldtAJZzh7oVHFmkF',
    daysInCurrentStage: 'fldbVdznI0sOQrEnX',
    exceptionStatus: 'fldQo0XS9zJp5PifI',
    exceptionType: 'fldYBytJAxkoax1db',
    exceptionRationale: 'fldHm7bwSMkrcHYip',
    exceptionDecisionNotes: 'fldYVNmh3VKM7mGbV',
    exceptionRequestedBy: 'fldQlqegqmNwj3gWr',
    exceptionDecisionBy: 'fldQwXHkFcpNgmDSM',
    exceptionRequestedDatetime: 'fldonrW3JIOJQOHf4',
    exceptionDecisionDatetime: 'fldGAzs9xwwSSvjce',
    exceptionSlackTs: 'flddpAmN1slPDuKhZ',
    exceptionItemsLink: 'fld8hWsxsAssmFi6u',
    undecidedExceptionItems: 'fldiVQqWSw5shDkZS',
    deniedExceptionItems: 'fldzwlnjdAapVFkzp',
    assetUndecidedExceptions: 'flddDkn2eWtplyvXd',
    assetApprovedExceptions: 'fldlmMh3U9keUyCwS',
    assetExceptionHistory: 'fldNpzS3Ghqn2iNbJ',
    holdReason: 'fldwoVrvt27LaEWIA',
    holdNotes: 'fldmcikFo6r5GyLuf',
    partnershipApp: 'fldczL9zgq44MjxQE',
    zendeskTicketId: 'fldHKvyh55jJ0VK1u',
    zendeskSubject: 'fldit9ZTSm7non29Z',
    // Read-only: the two ids behind the public address of the built Designer Extension (hosted_extension_url).
    adminAppId: 'fldypmytG4DpK8a8h',
    extensionVersionId: 'fld7OTRT3A9ado4MF',
    /** Reverse of ⚖️Exceptions.✔️Resolved in Version — rows THIS resubmission fixed (9/16/2026). */
    resolvedExceptionItems: 'fldNi85OKGFEg8vQg',
    /**
     * 📝Review Checklist: the review team's checklist for this version, with the reviewer's ticks.
     * Read-only here. Long, so only the review context returns it (not version lists or write results).
     */
    reviewChecklist: 'fldcMEsQc8wuPtobe',
    // Preflight evidence, written 1:1 by the Marketplace submission form webhook. Read-only here.
    preflightReceipt: 'fldsC51z2wJrWCfKj',
    preflightBundleSha: 'fldytGQ5duG6i5n4i',
    preflightReadiness: 'fldWkWWkL9PftWQ8w',
    preflightSourceMapStatus: 'fldaW81hsbdiNaaqM',
    preflightRuntimeStatus: 'fldEIPd9glGRQIhAs',
    preflightVerifiedAt: 'fldzf8iD3DLMt21C0',
    preflightTraceError: 'fld1uFVqLRNDQCNZc',
    preflightInstallUrlStatus: 'fld6YeCf8UbgReTPJ',
    preflightInstallUrlProbe: 'fldT6vMEb7xNmxpGM',
    preflightInstallUrlCheckedAt: 'flduoayx2NPnwVkYu',
    preflightInstallUrlCheckedBy: 'fldrHBRM5Zszp0gEm',
    // Backend declaration snapshot taken at submission time. Read-only here.
    backendHostingModel: 'fld4adFIWmqPpxT7I',
    backendRuntime: 'fld2FauecT0r0zwKJ',
    backendRuntimeVersion: 'fld6qkHQbkK12EUvG',
    backendHostingProvider: 'fld5eqefnCFivlpfF',
    backendFrameworks: 'fldRuYPfAazYFvSji',
    backendWebServers: 'fldGd6MSdsHoJSzpE',
    // Reviewer-written (2026-11-03): backend seen during bundle, injected-script, or install
    // checks that the developer's declaration does not cover. Never a substitute for the
    // declaration; the developer completes it on the next Update.
    backendObservedInReview: 'fldOVa3eJoScorAwU',
  },
  exceptions: {
    item: 'fldmJcVJCytD1VY1r',
    assetVersionLink: 'fldqVk39RERL1tVPP',
    assetLink: 'fldFCAzKDAqw58BF4',
    status: 'fld0D5PoJAWhYeHiI',
    type: 'fldUqjcnkOUO7RRKS',
    rationale: 'fldHNABt611HJ6JxI',
    decisionNotes: 'fldZvSg7gpbBw89Hz',
    requestedBy: 'fldg17LtSEg66IkxJ',
    decisionBy: 'fldcPJTTphd9MGnjT',
    requestedDatetime: 'fldSP7etbvaMdEAYm',
    decisionDatetime: 'fldhqW4RSpazA6421',
    undecided: 'fldDwkkTHErvn4atw',
    denied: 'fldJXVOBAeKLACZtc',
    // Resolved-in-resubmission evidence (9/16/2026). The ⚖️Status select cannot
    // grow a new option via API, so a row fixed by a resubmission closes as
    // 🔙Withdrawn (already excluded from Undecided?) plus these three fields.
    resolvedInVersionLink: 'fldjk5Nj7NMJM1gz5',
    resolutionNotes: 'fldGdY0Zyl1m9vMcw',
    resolvedDatetime: 'fldUJpPcA8A2EQkZD',
  },
} as const;

export const MARKETPLACE_STATUS_OPTIONS = [
  '1️⃣Upcoming🆕',
  '2️⃣Scheduled📅',
  '3️⃣Published🚀',
  '4️⃣Delisted☠️',
  '5️⃣Rejected❌',
  // Record only: the suspension itself is set in Webflow Admin (status
  // SUSPENDED hides the listing and blocks new installs; installs keep working).
  '6️⃣Suspended⏸️',
] as const;

export const VISIBILITY_OPTIONS = [
  'Public',
  'Private: Beta',
  'Private: Not Published',
  'Private: Ongoing',
] as const;

export const CAPABILITIES_OPTIONS = [
  'Data Client v1',
  'Data Client v2',
  'Designer Extension',
  'Hybrid',
] as const;

export const REVIEW_STATUS_OPTIONS = [
  '🆕Ready for Review',
  '🏃🏾In Review',
  'Training Check',
  '👀Admin Feedback Review',
  '👀Managed Feedback Review',
  '📤Changes Requested',
  '📤Changes Requested (No Notification)',
  '🔁Response to Review',
  '👀Admin Approval Review',
  '✅Approved',
  '✅Approved (No Notification)',
  '⏸️On Hold',
  '👀Admin Rejection Review',
  '❌Rejected',
  '❌Rejected (No Notification)',
  '🚨Error: Reason Missing',
  '🚨Error: Release Missing',
  '🚨Error: Feedback Missing',
  '🚨Error: Review Not Started',
  '🚨Error: Field Missing (Email, Type, etc.)',
  '🚨Error: Publishing Checklist Incomplete',
  '☠️Archived',
  '☠️Archived (Auto)',
] as const;

/**
 * Statuses in which a reviewer still has the version to work on: waiting for review, in review, or
 * a developer's response waiting for review. A bot may draft feedback for a version in one of them,
 * and a proposed decision may start from one. Every other status is a decision already made, a hold,
 * an automation step or an error, so the bot does not write to it.
 */
export const REVIEW_OPEN_STATUSES: readonly string[] = ['🆕Ready for Review', '🏃🏾In Review', '🔁Response to Review'];

export const EXCEPTION_STATUS_OPTIONS = [
  '🆕Requested',
  '👀Under Review',
  '✅Approved',
  '❌Denied',
  '🔙Withdrawn',
] as const;

export const PENDING_EXCEPTION_STATUS_OPTIONS = [
  '🆕Requested',
  '👀Under Review',
] as const;

export const EXCEPTION_TYPE_OPTIONS = [
  'Guideline',
  'Category Constraint',
  'Custom Code / Scopes',
  'Security',
  'Pricing / Billing',
  'Other',
] as const;

export const HOLD_REASON_OPTIONS = [
  'Awaiting Creator Response',
  'Awaiting Internal Decision',
  'Security Review',
  'Legal / Compliance',
  'Platform Dependency',
  'Pending Exception Decision',
  'Other',
] as const;

export const REVIEW_TYPE_OPTIONS = [
  'New Asset',
  'Asset Update',
  'Meta Update',
  'Delist',
  'Silent/Ghost/Sub',
] as const;

export const REJECTION_REASON_OPTIONS = [
  'Abandoned',
  'Access/Credentials/Paywall',
  'App issue',
  'Bad ClientID',
  'Bundling issue',
  'Guideline Infringement',
  'Invalid Submission',
  'Duplicate submission',
  'Spam',
  'UI/UX Concerns',
  'Unsubmitted',
  'Other',
] as const;

export const PREFLIGHT_READINESS_OPTIONS = ['ready', 'changes_required', 'needs_review'] as const;

export const PREFLIGHT_INSTALL_URL_STATUS_OPTIONS = ['pass', 'warn', 'block', 'not_checked'] as const;

export const BACKEND_HOSTING_MODEL_OPTIONS = [
  'None (no server-side code)',
  'Webflow Cloud',
  'Serverless / PaaS',
  'Own server / VPS',
  'Undeclared',
] as const;

export const BACKEND_RUNTIME_OPTIONS = [
  'None',
  'Node.js',
  'PHP',
  'Python',
  'Ruby',
  'Go',
  '.NET',
  'Java / JVM',
  'Other',
  'Undeclared',
] as const;

/**
 * Earlier name of the "None" hosting-model option, before the form gated on server-side code
 * instead of app type (2026-11-03). Airtable records may still carry it until the option rename
 * lands, so reads accept it; writes use BACKEND_HOSTING_MODEL_OPTIONS only.
 */
export const LEGACY_BACKEND_HOSTING_MODEL_OPTIONS = ['None (browser-only Designer Extension)'] as const;

/**
 * Backend declaration keys (snake_case, as exposed by the field map) -> FIELD_IDS key.
 * Writable on Assets; all of them are snapshotted read-only onto Asset Versions.
 */
export const BACKEND_DECLARATION_FIELD_KEYS = {
  backend_hosting_model: 'backendHostingModel',
  backend_runtime: 'backendRuntime',
  backend_runtime_version: 'backendRuntimeVersion',
  backend_hosting_provider: 'backendHostingProvider',
  backend_frameworks: 'backendFrameworks',
  backend_web_servers: 'backendWebServers',
} as const;

export type BackendDeclarationSnapshotKey = keyof typeof BACKEND_DECLARATION_FIELD_KEYS;

function backendDeclarationReadOnlyFields(table: 'versions'): Record<BackendDeclarationSnapshotKey, string> {
  return Object.fromEntries(
    Object.entries(BACKEND_DECLARATION_FIELD_KEYS).map(([key, fieldKey]) => [key, FIELD_IDS[table][fieldKey]]),
  ) as Record<BackendDeclarationSnapshotKey, string>;
}

/**
 * Preflight read-only keys (snake_case, as exposed by the field map) -> FIELD_IDS key.
 * The same eleven fields exist on both Assets and Asset Versions.
 */
export const PREFLIGHT_FIELD_KEYS = {
  preflight_receipt: 'preflightReceipt',
  preflight_bundle_sha: 'preflightBundleSha',
  preflight_readiness: 'preflightReadiness',
  preflight_source_map_status: 'preflightSourceMapStatus',
  preflight_runtime_status: 'preflightRuntimeStatus',
  preflight_verified_at: 'preflightVerifiedAt',
  preflight_trace_error: 'preflightTraceError',
  preflight_install_url_status: 'preflightInstallUrlStatus',
  preflight_install_url_probe: 'preflightInstallUrlProbe',
  preflight_install_url_checked_at: 'preflightInstallUrlCheckedAt',
  preflight_install_url_checked_by: 'preflightInstallUrlCheckedBy',
} as const;

export type PreflightReadOnlyKey = keyof typeof PREFLIGHT_FIELD_KEYS;

function preflightReadOnlyFields(table: 'assets' | 'versions'): Record<PreflightReadOnlyKey, string> {
  return Object.fromEntries(
    Object.entries(PREFLIGHT_FIELD_KEYS).map(([key, fieldKey]) => [key, FIELD_IDS[table][fieldKey]]),
  ) as Record<PreflightReadOnlyKey, string>;
}

export const GOVERNANCE_FINDING_CATEGORY_OPTIONS = [
  'Runtime Integrity & Custom Code Governance',
  'Private App & Beta-Testing Governance',
  'Review Transparency & Inspectability',
  'Forms API & Credential-Field Exposure',
  'Documentation Overhaul & Tracking Hub',
  'Tooling: App Review MCP & Security Scanning',
  'Ecosystem & Competitive Watch',
  'Parking Lot',
] as const;

export const GOVERNANCE_FINDING_STATUS_OPTIONS = [
  'New',
  'Triage',
  'In Progress',
  'Needs Decision',
  'Waiting on Owner',
  'Done',
  'Parking Lot',
] as const;

export const GOVERNANCE_FINDING_PRIORITY_OPTIONS = ['P0', 'P1', 'P2', 'P3'] as const;

export const GOVERNANCE_FINDING_FIELD_NAMES = {
  title: 'Title',
  status: 'Status',
  priority: 'Priority',
  category: 'Category',
  summary: 'Summary',
  evidence: 'Evidence',
  recommendation: 'Recommendation',
  decisionNeeded: 'Decision Needed',
  nextAction: 'Next Action',
  owner: 'Owner',
  appName: 'App Name',
  appId: 'App ID',
  asset: 'Asset ID',
  assetVersion: 'Asset Version ID',
  sourceUrl: 'Source URL',
  linkedUrls: 'Linked URLs',
  reporter: 'Reporter',
  createdByAgent: 'Created By Agent',
} as const;

export const GOVERNANCE_FINDING_WRITABLE_FIELDS = {
  title: GOVERNANCE_FINDING_FIELD_NAMES.title,
  status: GOVERNANCE_FINDING_FIELD_NAMES.status,
  priority: GOVERNANCE_FINDING_FIELD_NAMES.priority,
  category: GOVERNANCE_FINDING_FIELD_NAMES.category,
  summary: GOVERNANCE_FINDING_FIELD_NAMES.summary,
  evidence: GOVERNANCE_FINDING_FIELD_NAMES.evidence,
  recommendation: GOVERNANCE_FINDING_FIELD_NAMES.recommendation,
  decision_needed: GOVERNANCE_FINDING_FIELD_NAMES.decisionNeeded,
  next_action: GOVERNANCE_FINDING_FIELD_NAMES.nextAction,
  owner: GOVERNANCE_FINDING_FIELD_NAMES.owner,
  app_name: GOVERNANCE_FINDING_FIELD_NAMES.appName,
  app_id: GOVERNANCE_FINDING_FIELD_NAMES.appId,
  asset_id: GOVERNANCE_FINDING_FIELD_NAMES.asset,
  version_id: GOVERNANCE_FINDING_FIELD_NAMES.assetVersion,
  source_url: GOVERNANCE_FINDING_FIELD_NAMES.sourceUrl,
  linked_urls: GOVERNANCE_FINDING_FIELD_NAMES.linkedUrls,
  reporter: GOVERNANCE_FINDING_FIELD_NAMES.reporter,
  created_by_agent: GOVERNANCE_FINDING_FIELD_NAMES.createdByAgent,
} as const;

export type MarketplaceStatus = (typeof MARKETPLACE_STATUS_OPTIONS)[number];
export type VisibilityStatus = (typeof VISIBILITY_OPTIONS)[number];
export type Capability = (typeof CAPABILITIES_OPTIONS)[number];
export type ReviewStatus = (typeof REVIEW_STATUS_OPTIONS)[number];
export type ReviewType = (typeof REVIEW_TYPE_OPTIONS)[number];
export type RejectionReason = (typeof REJECTION_REASON_OPTIONS)[number];
export type ExceptionStatus = (typeof EXCEPTION_STATUS_OPTIONS)[number];
export type ExceptionType = (typeof EXCEPTION_TYPE_OPTIONS)[number];
export type HoldReason = (typeof HOLD_REASON_OPTIONS)[number];
export type BackendHostingModel = (typeof BACKEND_HOSTING_MODEL_OPTIONS)[number];
export type LegacyBackendHostingModel = (typeof LEGACY_BACKEND_HOSTING_MODEL_OPTIONS)[number];
export type BackendRuntime = (typeof BACKEND_RUNTIME_OPTIONS)[number];
export type GovernanceFindingCategory = (typeof GOVERNANCE_FINDING_CATEGORY_OPTIONS)[number];
export type GovernanceFindingStatus = (typeof GOVERNANCE_FINDING_STATUS_OPTIONS)[number];
export type GovernanceFindingPriority = (typeof GOVERNANCE_FINDING_PRIORITY_OPTIONS)[number];

export type AssetWritableKey =
  | 'app_name'
  | 'app_capabilities'
  | 'client_id'
  | 'visibility_status'
  | 'relationships_status'
  | 'features_text'
  | 'notes'
  | 'credentials'
  | 'description_short'
  | 'description_long_html'
  | 'install_url'
  | 'categories_record_ids'
  | 'icon_image_url'
  | 'icon_image_alt_text'
  | 'carousel_image_urls'
  | 'carousel_image_alt_text'
  | 'payment_times'
  | 'demo_video_url'
  | 'privacy_policy_url'
  | 'terms_and_conditions_url'
  | 'website_url'
  | 'support_email_or_url'
  | 'preview_site_url'
  | 'promo_video_url'
  | 'backend_hosting_model'
  | 'backend_runtime'
  | 'backend_runtime_version'
  | 'backend_hosting_provider'
  | 'backend_frameworks'
  | 'backend_web_servers'
  | 'backend_declared_at'
  | 'marketplace_status';

export const WRITABLE_ASSET_FIELDS: Record<AssetWritableKey, string> = {
  app_name: FIELD_IDS.assets.name,
  app_capabilities: FIELD_IDS.assets.capabilities,
  client_id: FIELD_IDS.assets.clientId,
  visibility_status: FIELD_IDS.assets.visibility,
  relationships_status: FIELD_IDS.assets.relationshipOwner,
  features_text: FIELD_IDS.assets.featuresText,
  notes: FIELD_IDS.assets.notes,
  credentials: FIELD_IDS.assets.credentials,
  description_short: FIELD_IDS.assets.descriptionShort,
  description_long_html: FIELD_IDS.assets.descriptionLongHtml,
  install_url: FIELD_IDS.assets.installUrlDirect,
  categories_record_ids: FIELD_IDS.assets.categories,
  icon_image_url: FIELD_IDS.assets.iconImage,
  icon_image_alt_text: FIELD_IDS.assets.iconImageAltText,
  carousel_image_urls: FIELD_IDS.assets.carouselImages,
  carousel_image_alt_text: FIELD_IDS.assets.carouselImagesAltText,
  payment_times: FIELD_IDS.assets.paymentTypes,
  demo_video_url: FIELD_IDS.assets.demoVideoUrl,
  privacy_policy_url: FIELD_IDS.assets.privacyPolicyUrl,
  terms_and_conditions_url: FIELD_IDS.assets.termsAndConditionsUrl,
  website_url: FIELD_IDS.assets.websiteUrl,
  support_email_or_url: FIELD_IDS.assets.supportEmailOrUrl,
  preview_site_url: FIELD_IDS.assets.previewSiteUrl,
  promo_video_url: FIELD_IDS.assets.promoVideoUrl,
  backend_hosting_model: FIELD_IDS.assets.backendHostingModel,
  backend_runtime: FIELD_IDS.assets.backendRuntime,
  backend_runtime_version: FIELD_IDS.assets.backendRuntimeVersion,
  backend_hosting_provider: FIELD_IDS.assets.backendHostingProvider,
  backend_frameworks: FIELD_IDS.assets.backendFrameworks,
  backend_web_servers: FIELD_IDS.assets.backendWebServers,
  backend_declared_at: FIELD_IDS.assets.backendDeclaredAt,
  marketplace_status: FIELD_IDS.assets.marketplaceStatus,
};

export type AssetReadOnlyWriteKey =
  | 'latest_review_status'
  | 'days_in_current_review_stage'
  | 'workspace_dashboard_url'
  | 'app_id';

export const READ_ONLY_ASSET_WRITE_KEYS: readonly AssetReadOnlyWriteKey[] = [
  'latest_review_status',
  'days_in_current_review_stage',
  'workspace_dashboard_url',
  'app_id',
] as const;

const READ_ONLY_HINTS: Record<AssetReadOnlyWriteKey, { reason: string; routeTo?: string }> = {
  latest_review_status: {
    reason: 'Derived from Asset Versions review states.',
    routeTo: 'Use app_review_update_version_review.review_status (auto-routed to latest version when possible).',
  },
  days_in_current_review_stage: {
    reason: 'Computed rollup/formula field.',
  },
  workspace_dashboard_url: {
    reason: 'Computed formula field.',
  },
  app_id: {
    reason: 'Lookup/derived field from linked resources.',
  },
};

export function getReadOnlyAssetWriteHint(key: AssetReadOnlyWriteKey) {
  return READ_ONLY_HINTS[key];
}

export function isReadOnlyAssetWriteKey(key: string): key is AssetReadOnlyWriteKey {
  return (READ_ONLY_ASSET_WRITE_KEYS as readonly string[]).includes(key);
}

export function isWritableAssetWriteKey(key: string): key is AssetWritableKey {
  return Object.prototype.hasOwnProperty.call(WRITABLE_ASSET_FIELDS, key);
}

export function isMarketplaceStatus(value: string): value is MarketplaceStatus {
  return (MARKETPLACE_STATUS_OPTIONS as readonly string[]).includes(value);
}

export function isVisibilityStatus(value: string): value is VisibilityStatus {
  return (VISIBILITY_OPTIONS as readonly string[]).includes(value);
}

export function isCapability(value: string): value is Capability {
  return (CAPABILITIES_OPTIONS as readonly string[]).includes(value);
}

export function isReviewStatus(value: string): value is ReviewStatus {
  return (REVIEW_STATUS_OPTIONS as readonly string[]).includes(value);
}

export function isReviewType(value: string): value is ReviewType {
  return (REVIEW_TYPE_OPTIONS as readonly string[]).includes(value);
}

export function isRejectionReason(value: string): value is RejectionReason {
  return (REJECTION_REASON_OPTIONS as readonly string[]).includes(value);
}

export function isExceptionStatus(value: string): value is ExceptionStatus {
  return (EXCEPTION_STATUS_OPTIONS as readonly string[]).includes(value);
}

export function isExceptionType(value: string): value is ExceptionType {
  return (EXCEPTION_TYPE_OPTIONS as readonly string[]).includes(value);
}

export function isHoldReason(value: string): value is HoldReason {
  return (HOLD_REASON_OPTIONS as readonly string[]).includes(value);
}

/** Read-side guard: accepts the current options and the legacy "None" spelling still in Airtable. */
export function isBackendHostingModel(value: string): value is BackendHostingModel | LegacyBackendHostingModel {
  return (
    (BACKEND_HOSTING_MODEL_OPTIONS as readonly string[]).includes(value) ||
    (LEGACY_BACKEND_HOSTING_MODEL_OPTIONS as readonly string[]).includes(value)
  );
}

export function isBackendRuntime(value: string): value is BackendRuntime {
  return (BACKEND_RUNTIME_OPTIONS as readonly string[]).includes(value);
}

export function isGovernanceFindingCategory(value: string): value is GovernanceFindingCategory {
  return (GOVERNANCE_FINDING_CATEGORY_OPTIONS as readonly string[]).includes(value);
}

export function isGovernanceFindingStatus(value: string): value is GovernanceFindingStatus {
  return (GOVERNANCE_FINDING_STATUS_OPTIONS as readonly string[]).includes(value);
}

export function isGovernanceFindingPriority(value: string): value is GovernanceFindingPriority {
  return (GOVERNANCE_FINDING_PRIORITY_OPTIONS as readonly string[]).includes(value);
}

function hasValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'string') return value.trim().length > 0;
  return true;
}

// The App ID field is a lookup through a record link shared by BOTH apps and templates
// (template records carry their own Mongo id there — ~11.7k of them as of 2026-08), so it
// cannot serve as app evidence. Only capabilities, OAuth client ID, and visibility are
// app-exclusive fields on the Assets table.
export function isAppLikeAsset(fields: Record<string, unknown>): boolean {
  return (
    hasValue(fields[FIELD_IDS.assets.capabilities]) ||
    hasValue(fields[FIELD_IDS.assets.clientId]) ||
    hasValue(fields[FIELD_IDS.assets.visibility])
  );
}

export function validateAssetMetadataWriteKeys(keys: string[]): {
  invalidKeys: string[];
  readOnlyKeys: AssetReadOnlyWriteKey[];
  writableKeys: AssetWritableKey[];
} {
  const invalidKeys: string[] = [];
  const readOnlyKeys: AssetReadOnlyWriteKey[] = [];
  const writableKeys: AssetWritableKey[] = [];

  for (const key of keys) {
    if (isWritableAssetWriteKey(key)) {
      writableKeys.push(key);
      continue;
    }
    if (isReadOnlyAssetWriteKey(key)) {
      readOnlyKeys.push(key);
      continue;
    }
    invalidKeys.push(key);
  }

  return { invalidKeys, readOnlyKeys, writableKeys };
}

export const CANONICAL_FIELD_MAPPINGS = {
  icon_image: {
    sourceLabel: 'Icon image',
    routedTo: 'icon_image_url',
    fieldId: FIELD_IDS.assets.iconImage,
    writable: true,
  },
  payment_times: {
    sourceLabel: 'Payment times',
    routedTo: 'payment_times',
    fieldId: FIELD_IDS.assets.paymentTypes,
    writable: true,
  },
  relationships_status: {
    sourceLabel: 'relationships status',
    routedTo: 'relationships_status',
    fieldId: FIELD_IDS.assets.relationshipOwner,
    writable: true,
  },
} as const;

export const APP_REVIEW_FIELD_MAP = {
  tables: TABLE_IDS,
  assets: {
    writable: WRITABLE_ASSET_FIELDS,
    readOnly: {
      latest_review_status: FIELD_IDS.assets.latestReviewStatus,
      days_in_current_review_stage: FIELD_IDS.assets.daysInCurrentReviewStage,
      workspace_dashboard_url: FIELD_IDS.assets.workspaceDashboardUrl,
      app_id: FIELD_IDS.assets.appId,
      install_url_formula: FIELD_IDS.assets.installUrlFormula,
      documentation_url: FIELD_IDS.assets.documentationUrl,
      scopes_text: FIELD_IDS.assets.scopesText,
      ...preflightReadOnlyFields('assets'),
    },
  },
  versions: {
    writable: {
      review_status: FIELD_IDS.versions.reviewStatus,
      review_type: FIELD_IDS.versions.reviewType,
      rejection_reason: FIELD_IDS.versions.rejectionReason,
      review_feedback: FIELD_IDS.versions.reviewFeedback,
      submission_datetime_override: FIELD_IDS.versions.submissionDatetimeOverride,
      exception_status: FIELD_IDS.versions.exceptionStatus,
      exception_type: FIELD_IDS.versions.exceptionType,
      exception_rationale: FIELD_IDS.versions.exceptionRationale,
      exception_decision_notes: FIELD_IDS.versions.exceptionDecisionNotes,
      hold_reason: FIELD_IDS.versions.holdReason,
      hold_notes: FIELD_IDS.versions.holdNotes,
      backend_observed_in_review: FIELD_IDS.versions.backendObservedInReview,
    },
    readOnly: {
      reviewer: FIELD_IDS.versions.reviewer,
      rejection_feedback: FIELD_IDS.versions.rejectionFeedback,
      submission_datetime: FIELD_IDS.versions.submissionDatetime,
      days_in_current_stage: FIELD_IDS.versions.daysInCurrentStage,
      version_number: FIELD_IDS.versions.versionNumber,
      exception_requested_by: FIELD_IDS.versions.exceptionRequestedBy,
      exception_decision_by: FIELD_IDS.versions.exceptionDecisionBy,
      exception_requested_datetime: FIELD_IDS.versions.exceptionRequestedDatetime,
      exception_decision_datetime: FIELD_IDS.versions.exceptionDecisionDatetime,
      exception_slack_ts: FIELD_IDS.versions.exceptionSlackTs,
      exception_item_ids: FIELD_IDS.versions.exceptionItemsLink,
      undecided_exception_items: FIELD_IDS.versions.undecidedExceptionItems,
      denied_exception_items: FIELD_IDS.versions.deniedExceptionItems,
      asset_undecided_exceptions: FIELD_IDS.versions.assetUndecidedExceptions,
      asset_approved_exceptions: FIELD_IDS.versions.assetApprovedExceptions,
      asset_exception_history: FIELD_IDS.versions.assetExceptionHistory,
      resolved_exception_items: FIELD_IDS.versions.resolvedExceptionItems,
      is_partnership_app: FIELD_IDS.versions.partnershipApp,
      admin_app_id: FIELD_IDS.versions.adminAppId,
      extension_version_id: FIELD_IDS.versions.extensionVersionId,
      review_checklist: FIELD_IDS.versions.reviewChecklist,
      ...preflightReadOnlyFields('versions'),
      ...backendDeclarationReadOnlyFields('versions'),
    },
  },
  exceptions: {
    writable: {
      item: FIELD_IDS.exceptions.item,
      asset_version_id: FIELD_IDS.exceptions.assetVersionLink,
      asset_id: FIELD_IDS.exceptions.assetLink,
      exception_status: FIELD_IDS.exceptions.status,
      exception_type: FIELD_IDS.exceptions.type,
      rationale: FIELD_IDS.exceptions.rationale,
      decision_notes: FIELD_IDS.exceptions.decisionNotes,
      requested_by: FIELD_IDS.exceptions.requestedBy,
      decision_by: FIELD_IDS.exceptions.decisionBy,
      resolved_in_version_id: FIELD_IDS.exceptions.resolvedInVersionLink,
      resolution_notes: FIELD_IDS.exceptions.resolutionNotes,
    },
    readOnly: {
      requested_datetime: FIELD_IDS.exceptions.requestedDatetime,
      decision_datetime: FIELD_IDS.exceptions.decisionDatetime,
      undecided: FIELD_IDS.exceptions.undecided,
      denied: FIELD_IDS.exceptions.denied,
      resolved_datetime: FIELD_IDS.exceptions.resolvedDatetime,
    },
  },
  governanceFindings: {
    writable: GOVERNANCE_FINDING_WRITABLE_FIELDS,
    fieldNames: GOVERNANCE_FINDING_FIELD_NAMES,
  },
  canonicalMappings: CANONICAL_FIELD_MAPPINGS,
  statusOptions: {
    marketplace: MARKETPLACE_STATUS_OPTIONS,
    visibility: VISIBILITY_OPTIONS,
    capabilities: CAPABILITIES_OPTIONS,
    reviewStatus: REVIEW_STATUS_OPTIONS,
    reviewType: REVIEW_TYPE_OPTIONS,
    rejectionReason: REJECTION_REASON_OPTIONS,
    exceptionStatus: EXCEPTION_STATUS_OPTIONS,
    exceptionType: EXCEPTION_TYPE_OPTIONS,
    holdReason: HOLD_REASON_OPTIONS,
    preflightReadiness: PREFLIGHT_READINESS_OPTIONS,
    preflightInstallUrlStatus: PREFLIGHT_INSTALL_URL_STATUS_OPTIONS,
    backendHostingModel: BACKEND_HOSTING_MODEL_OPTIONS,
    backendRuntime: BACKEND_RUNTIME_OPTIONS,
    governanceFindingCategory: GOVERNANCE_FINDING_CATEGORY_OPTIONS,
    governanceFindingStatus: GOVERNANCE_FINDING_STATUS_OPTIONS,
    governanceFindingPriority: GOVERNANCE_FINDING_PRIORITY_OPTIONS,
  },
} as const;
