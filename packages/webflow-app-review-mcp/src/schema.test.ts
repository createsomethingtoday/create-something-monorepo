import { describe, expect, it } from 'vitest';

import {
  APP_REVIEW_FIELD_MAP,
  FIELD_IDS,
  GOVERNANCE_FINDING_CATEGORY_OPTIONS,
  GOVERNANCE_FINDING_FIELD_NAMES,
  GOVERNANCE_FINDING_PRIORITY_OPTIONS,
  GOVERNANCE_FINDING_STATUS_OPTIONS,
  TABLE_IDS,
  getReadOnlyAssetWriteHint,
  isExceptionStatus,
  isExceptionType,
  isGovernanceFindingCategory,
  isGovernanceFindingPriority,
  isGovernanceFindingStatus,
  isBackendHostingModel,
  isBackendRuntime,
  LEGACY_BACKEND_HOSTING_MODEL_OPTIONS,
  isHoldReason,
  isAppLikeAsset,
  isCapability,
  isMarketplaceStatus,
  isReadOnlyAssetWriteKey,
  isRejectionReason,
  isReviewStatus,
  isReviewType,
  isVisibilityStatus,
  validateAssetMetadataWriteKeys,
} from './schema.js';

describe('schema helpers', () => {
  it('detects app-like assets from capabilities/client-id/visibility only', () => {
    const appFields = {
      [FIELD_IDS.assets.capabilities]: 'Hybrid',
    };
    const visibilityOnlyFields = {
      [FIELD_IDS.assets.visibility]: 'Private: Beta',
    };
    const nonAppFields = {
      [FIELD_IDS.assets.name]: 'Example asset',
    };
    // Template records carry the shared App ID lookup too — it is not app evidence.
    const templateFields = {
      [FIELD_IDS.assets.name]: 'Northflow',
      [FIELD_IDS.assets.appId]: ['648885fdd08ccbc343f5c570'],
    };

    expect(isAppLikeAsset(appFields)).toBe(true);
    expect(isAppLikeAsset(visibilityOnlyFields)).toBe(true);
    expect(isAppLikeAsset(nonAppFields)).toBe(false);
    expect(isAppLikeAsset(templateFields)).toBe(false);
  });

  it('classifies writable/read-only/invalid write keys', () => {
    const result = validateAssetMetadataWriteKeys([
      'app_name',
      'latest_review_status',
      'nonexistent_key',
    ]);

    expect(result.writableKeys).toEqual(['app_name']);
    expect(result.readOnlyKeys).toEqual(['latest_review_status']);
    expect(result.invalidKeys).toEqual(['nonexistent_key']);
  });

  it('returns routing hint for latest_review_status', () => {
    const hint = getReadOnlyAssetWriteHint('latest_review_status');
    expect(hint.routeTo).toContain('app_review_update_version_review');
  });

  it('recognizes known read-only keys', () => {
    expect(isReadOnlyAssetWriteKey('app_id')).toBe(true);
    expect(isReadOnlyAssetWriteKey('app_name')).toBe(false);
  });

  it('validates known enum options', () => {
    expect(isMarketplaceStatus('3️⃣Published🚀')).toBe(true);
    expect(isMarketplaceStatus('6️⃣Suspended⏸️')).toBe(true);
    expect(isCapability('Hybrid')).toBe(true);
    expect(isVisibilityStatus('Public')).toBe(true);
    expect(isReviewStatus('✅Approved')).toBe(true);
    expect(isReviewType('Meta Update')).toBe(true);
    expect(isRejectionReason('Other')).toBe(true);
  });

  it('exposes exception table, fields, and enum options', () => {
    expect(TABLE_IDS.exceptions).toBe('tblnbaaIbIulWl0b7');
    expect(FIELD_IDS.exceptions.item).toBe('fldmJcVJCytD1VY1r');
    expect(FIELD_IDS.exceptions.status).toBe('fld0D5PoJAWhYeHiI');
    expect(FIELD_IDS.versions.exceptionStatus).toBe('fldQo0XS9zJp5PifI');
    expect(FIELD_IDS.versions.undecidedExceptionItems).toBe('fldiVQqWSw5shDkZS');
    expect(isExceptionStatus('🆕Requested')).toBe(true);
    expect(isExceptionStatus('Approved')).toBe(false);
    expect(isExceptionType('Custom Code / Scopes')).toBe(true);
    expect(isHoldReason('Pending Exception Decision')).toBe(true);
    expect(APP_REVIEW_FIELD_MAP.versions.writable.exception_status).toBe(FIELD_IDS.versions.exceptionStatus);
    expect(APP_REVIEW_FIELD_MAP.versions.readOnly.exception_slack_ts).toBe(FIELD_IDS.versions.exceptionSlackTs);
    expect(APP_REVIEW_FIELD_MAP.exceptions.writable.exception_status).toBe(FIELD_IDS.exceptions.status);
    expect(APP_REVIEW_FIELD_MAP.exceptions.readOnly.requested_datetime).toBe(FIELD_IDS.exceptions.requestedDatetime);
    expect(APP_REVIEW_FIELD_MAP.statusOptions.exceptionStatus).toContain('✅Approved');
    expect(APP_REVIEW_FIELD_MAP.statusOptions.holdReason).toContain('Pending Exception Decision');
  });

  it('exposes the resolved-in-resubmission evidence fields', () => {
    // Gap 1 (9/16/2026): rows fixed by a resubmission close as 🔙Withdrawn plus
    // evidence, because the status field cannot grow a new option via API.
    expect(FIELD_IDS.exceptions.resolvedInVersionLink).toBe('fldjk5Nj7NMJM1gz5');
    expect(FIELD_IDS.exceptions.resolutionNotes).toBe('fldGdY0Zyl1m9vMcw');
    expect(FIELD_IDS.exceptions.resolvedDatetime).toBe('fldUJpPcA8A2EQkZD');
    expect(FIELD_IDS.versions.resolvedExceptionItems).toBe('fldNi85OKGFEg8vQg');
    expect(APP_REVIEW_FIELD_MAP.exceptions.writable.resolved_in_version_id).toBe(FIELD_IDS.exceptions.resolvedInVersionLink);
    expect(APP_REVIEW_FIELD_MAP.exceptions.writable.resolution_notes).toBe(FIELD_IDS.exceptions.resolutionNotes);
    expect(APP_REVIEW_FIELD_MAP.exceptions.readOnly.resolved_datetime).toBe(FIELD_IDS.exceptions.resolvedDatetime);
    expect(APP_REVIEW_FIELD_MAP.versions.readOnly.resolved_exception_items).toBe(FIELD_IDS.versions.resolvedExceptionItems);
  });

  it('exposes the documentation URL, the scopes text and the review checklist as read-only fields', () => {
    expect(APP_REVIEW_FIELD_MAP.assets.readOnly.documentation_url).toBe('fldCwzgU513G7wTju');
    expect(APP_REVIEW_FIELD_MAP.assets.readOnly.scopes_text).toBe('fldlFsAqNvG8uAftq');
    expect(APP_REVIEW_FIELD_MAP.versions.readOnly.review_checklist).toBe('fldcMEsQc8wuPtobe');
    expect(APP_REVIEW_FIELD_MAP.assets.writable).not.toHaveProperty('documentation_url');
    expect(APP_REVIEW_FIELD_MAP.assets.writable).not.toHaveProperty('scopes_text');
    expect(APP_REVIEW_FIELD_MAP.versions.writable).not.toHaveProperty('review_checklist');
  });

  it('exposes the eleven Preflight fields as read-only on assets and versions', () => {
    const keys = [
      'preflight_receipt',
      'preflight_bundle_sha',
      'preflight_readiness',
      'preflight_source_map_status',
      'preflight_runtime_status',
      'preflight_verified_at',
      'preflight_trace_error',
      'preflight_install_url_status',
      'preflight_install_url_probe',
      'preflight_install_url_checked_at',
      'preflight_install_url_checked_by',
    ];
    for (const key of keys) {
      expect(APP_REVIEW_FIELD_MAP.assets.readOnly).toHaveProperty(key);
      expect(APP_REVIEW_FIELD_MAP.versions.readOnly).toHaveProperty(key);
      expect(APP_REVIEW_FIELD_MAP.assets.writable).not.toHaveProperty(key);
      expect(APP_REVIEW_FIELD_MAP.versions.writable).not.toHaveProperty(key);
    }
    expect(APP_REVIEW_FIELD_MAP.assets.readOnly.preflight_receipt).toBe('fldyED3GJQ6RY9FD8');
    expect(APP_REVIEW_FIELD_MAP.versions.readOnly.preflight_receipt).toBe('fldsC51z2wJrWCfKj');
    expect(APP_REVIEW_FIELD_MAP.assets.readOnly.preflight_install_url_status).toBe('fldHStfyVCmvzMTTC');
    expect(APP_REVIEW_FIELD_MAP.versions.readOnly.preflight_install_url_checked_by).toBe('fldrHBRM5Zszp0gEm');
    expect(APP_REVIEW_FIELD_MAP.statusOptions.preflightInstallUrlStatus).toEqual(['pass', 'warn', 'block', 'not_checked']);
    expect(APP_REVIEW_FIELD_MAP.statusOptions.preflightReadiness).toEqual(['ready', 'changes_required', 'needs_review']);
  });

  it('exposes the backend declaration as writable on assets and a read-only snapshot on versions', () => {
    // 2026-10-30: self-attested by the submission form after the PHP2Shell / Node2Shell CVEs.
    expect(APP_REVIEW_FIELD_MAP.assets.writable.backend_hosting_model).toBe('fldMlSmm8AlzWGZhw');
    expect(APP_REVIEW_FIELD_MAP.assets.writable.backend_runtime).toBe('fld2q6KbYhc6HMKdz');
    expect(APP_REVIEW_FIELD_MAP.assets.writable.backend_runtime_version).toBe('fldbAGf4BIDGtgrsu');
    expect(APP_REVIEW_FIELD_MAP.assets.writable.backend_hosting_provider).toBe('fldSFlf75x5CJYzgm');
    expect(APP_REVIEW_FIELD_MAP.assets.writable.backend_frameworks).toBe('fldzcqyVIsm47w9aT');
    expect(APP_REVIEW_FIELD_MAP.assets.writable.backend_web_servers).toBe('fldOMvPcWZ8Jkr0BH');
    expect(APP_REVIEW_FIELD_MAP.assets.writable.backend_declared_at).toBe('fldyrLslbwNMTPjJF');

    expect(APP_REVIEW_FIELD_MAP.versions.readOnly.backend_hosting_model).toBe('fld4adFIWmqPpxT7I');
    expect(APP_REVIEW_FIELD_MAP.versions.readOnly.backend_runtime).toBe('fld2FauecT0r0zwKJ');
    expect(APP_REVIEW_FIELD_MAP.versions.readOnly.backend_runtime_version).toBe('fld6qkHQbkK12EUvG');
    expect(APP_REVIEW_FIELD_MAP.versions.readOnly.backend_hosting_provider).toBe('fld5eqefnCFivlpfF');
    expect(APP_REVIEW_FIELD_MAP.versions.readOnly.backend_frameworks).toBe('fldRuYPfAazYFvSji');
    expect(APP_REVIEW_FIELD_MAP.versions.readOnly.backend_web_servers).toBe('fldGd6MSdsHoJSzpE');
    expect(APP_REVIEW_FIELD_MAP.versions.writable).not.toHaveProperty('backend_hosting_model');
    expect(APP_REVIEW_FIELD_MAP.versions.readOnly).not.toHaveProperty('backend_declared_at');

    expect(APP_REVIEW_FIELD_MAP.statusOptions.backendHostingModel).toEqual([
      'None (no server-side code)',
      'Webflow Cloud',
      'Serverless / PaaS',
      'Own server / VPS',
      'Undeclared',
    ]);
    expect(APP_REVIEW_FIELD_MAP.statusOptions.backendRuntime).toEqual([
      'None', 'Node.js', 'PHP', 'Python', 'Ruby', 'Go', '.NET', 'Java / JVM', 'Other', 'Undeclared',
    ]);
    expect(isBackendHostingModel('Own server / VPS')).toBe(true);
    expect(isBackendHostingModel('None (no server-side code)')).toBe(true);
    expect(isBackendHostingModel('Undeclared')).toBe(true);
    // 2026-11-03: the "None" option was renamed when the form started gating on server-side
    // code instead of app type; records may still carry the old name, so reads accept it.
    expect(LEGACY_BACKEND_HOSTING_MODEL_OPTIONS).toEqual(['None (browser-only Designer Extension)']);
    expect(isBackendHostingModel('None (browser-only Designer Extension)')).toBe(true);
    expect(APP_REVIEW_FIELD_MAP.statusOptions.backendHostingModel).not.toContain('None (browser-only Designer Extension)');
    expect(isBackendHostingModel('Heroku')).toBe(false);
    expect(isBackendRuntime('Undeclared')).toBe(true);
    expect(isBackendRuntime('PHP')).toBe(true);
    expect(isBackendRuntime('Perl')).toBe(false);
    expect(validateAssetMetadataWriteKeys(['backend_runtime', 'backend_declared_at'])).toEqual({
      invalidKeys: [],
      readOnlyKeys: [],
      writableKeys: ['backend_runtime', 'backend_declared_at'],
    });
  });

  it('exposes the reviewer-observed backend as writable on versions only', () => {
    // 2026-11-03: 🖥️Backend Observed in Review, reviewer-written; never the declaration itself.
    expect(FIELD_IDS.versions.backendObservedInReview).toBe('fldOVa3eJoScorAwU');
    expect(APP_REVIEW_FIELD_MAP.versions.writable.backend_observed_in_review).toBe('fldOVa3eJoScorAwU');
    expect(APP_REVIEW_FIELD_MAP.versions.readOnly).not.toHaveProperty('backend_observed_in_review');
    expect(APP_REVIEW_FIELD_MAP.assets.writable).not.toHaveProperty('backend_observed_in_review');
    expect(APP_REVIEW_FIELD_MAP.assets.readOnly).not.toHaveProperty('backend_observed_in_review');
  });

  it('exposes governance finding table, field names, and enum options', () => {
    expect(TABLE_IDS.governanceFindings).toBe('App Review Governance Findings');
    expect(GOVERNANCE_FINDING_FIELD_NAMES.title).toBe('Title');
    expect(GOVERNANCE_FINDING_FIELD_NAMES.asset).toBe('Asset ID');
    expect(GOVERNANCE_FINDING_FIELD_NAMES.assetVersion).toBe('Asset Version ID');
    expect(isGovernanceFindingCategory('Runtime Integrity & Custom Code Governance')).toBe(true);
    expect(isGovernanceFindingStatus('Needs Decision')).toBe(true);
    expect(isGovernanceFindingPriority('P1')).toBe(true);
    expect(GOVERNANCE_FINDING_CATEGORY_OPTIONS).toContain('Documentation Overhaul & Tracking Hub');
    expect(GOVERNANCE_FINDING_STATUS_OPTIONS).toContain('Parking Lot');
    expect(GOVERNANCE_FINDING_PRIORITY_OPTIONS).toEqual(['P0', 'P1', 'P2', 'P3']);
  });
});
