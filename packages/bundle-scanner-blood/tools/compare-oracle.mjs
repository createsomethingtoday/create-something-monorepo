#!/usr/bin/env node
/**
 * Differential parity oracle: Blood (`bundle-scanner-blood`) vs TypeScript (`@create-something/bundle-scanner-core`).
 *
 * Runs both implementations across:
 *   1. Clean passing bundle (`PASS`) + pass email parity
 *   2. Security blocker bundle (`REJECTED`) + secret redaction + conditional override + rejection email parity
 *   3. High-severity action-required bundle (`ACTION_REQUIRED`)
 *   4. Native directory scan + `--source-maps <dir>`
 *   5. Source-map analysis cases (`missing`, `matched`, `partial`, `invalid`, `mismatch`, `not_required`, `not_provided`)
 *   6. Glob & extension edge cases (32 cases)
 *   7. Analytics parity: Priority scoring/sorting/filtering, CorrelationAnalyzer + scoreSubmissionPriority, ReviewRouter single + batch
 *   8. Optional WASM parity check when `--wasm <path>` (or `path.join(os.tmpdir(), 'bundle-scanner.wasm')`) is provided
 *
 * Usage:
 *   node tools/compare-oracle.mjs [--bin <cli-path>] [--wasm <wasm-path>]
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PKG_ROOT = path.resolve(__dirname, '..');
const WORKTREE_ROOT = path.resolve(PKG_ROOT, '../..');
const TS_CORE_SRC = path.join(WORKTREE_ROOT, 'packages/bundle-scanner-core/src/index.ts');

function resolveGitMainRepoRoot() {
  try {
    const commonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], {
      cwd: PKG_ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (commonDir) return path.resolve(PKG_ROOT, commonDir, '..');
  } catch {
    // ignore outside git
  }
  return null;
}

function resolveTsxBin() {
  const mainRoot = resolveGitMainRepoRoot();
  const candidates = [
    process.env.TSX_BIN,
    path.join(WORKTREE_ROOT, 'packages/bundle-scanner-core/node_modules/.bin/tsx'),
    path.join(WORKTREE_ROOT, 'node_modules/.bin/tsx'),
    mainRoot ? path.join(mainRoot, 'packages/bundle-scanner-core/node_modules/.bin/tsx') : null,
    mainRoot ? path.join(mainRoot, 'node_modules/.bin/tsx') : null,
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'tsx';
}

const TSX_BIN = resolveTsxBin();

// Parse CLI args
let BLOOD_BIN = process.env.BLOOD_BIN || path.join(os.tmpdir(), 'bundle-scanner-blood');
let WASM_BIN = process.env.WASM_BIN || path.join(os.tmpdir(), 'bundle-scanner.wasm');
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--bin' && process.argv[i + 1]) {
    BLOOD_BIN = process.argv[++i];
  } else if (process.argv[i] === '--wasm' && process.argv[i + 1]) {
    WASM_BIN = process.argv[++i];
  }
}

if (!fs.existsSync(BLOOD_BIN)) {
  console.error(`Blood CLI binary not found at ${BLOOD_BIN}. Build it first:`);
  console.error(`  blood build bundle_scanner_cli.main --release -o ${BLOOD_BIN}`);
  process.exit(2);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-scanner-oracle-'));

function cleanup() {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
process.on('exit', cleanup);

function writeJson(name, obj) {
  const p = path.join(tmpDir, name);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(obj), 'utf8');
  return p;
}

function runBlood(args) {
  return execFileSync(BLOOD_BIN, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trim();
}

function runTsOracle(scriptSource, inputPath) {
  const scriptFile = path.join(tmpDir, 'ts-oracle-runner.ts');
  fs.writeFileSync(scriptFile, scriptSource, 'utf8');
  const out = execFileSync(TSX_BIN, [scriptFile, inputPath], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // `runScan` in TS logs `Scan completed in Xms - Y findings` to stdout; our runner prints a sentinel marker.
  const marker = '===ORACLE_JSON===';
  const idx = out.lastIndexOf(marker);
  if (idx === -1) {
    throw new Error(`Missing oracle marker in TS output:\n${out}`);
  }
  return JSON.parse(out.slice(idx + marker.length).trim());
}

// ============================================================================
// DEEP DIFF UTILITIES
// ============================================================================

const diffs = [];
let checksPassed = 0;

function recordPass(label) {
  checksPassed++;
  console.log(`  PASS  ${label}`);
}

function deepCompare(label, actual, expected, pathPrefix = '') {
  if (typeof actual === 'number' && typeof expected === 'number') {
    if (Math.abs(actual - expected) <= 1e-9) return;
    diffs.push(`${label}${pathPrefix}: blood=${actual} != ts=${expected}`);
    return;
  }
  if (actual === expected) return;
  if (actual === null || expected === null || typeof actual !== typeof expected) {
    diffs.push(`${label}${pathPrefix}: blood=${JSON.stringify(actual)} != ts=${JSON.stringify(expected)}`);
    return;
  }
  if (Array.isArray(actual) !== Array.isArray(expected)) {
    diffs.push(`${label}${pathPrefix}: array mismatch blood=${JSON.stringify(actual)} != ts=${JSON.stringify(expected)}`);
    return;
  }
  if (Array.isArray(actual)) {
    if (actual.length !== expected.length) {
      diffs.push(`${label}${pathPrefix}: len blood=${actual.length} != ts=${expected.length}`);
      return;
    }
    for (let i = 0; i < actual.length; i++) {
      deepCompare(label, actual[i], expected[i], `${pathPrefix}[${i}]`);
    }
    return;
  }
  if (typeof actual === 'object') {
    const aKeys = Object.keys(actual).filter((k) => actual[k] !== undefined).sort();
    const eKeys = Object.keys(expected).filter((k) => expected[k] !== undefined).sort();
    if (JSON.stringify(aKeys) !== JSON.stringify(eKeys)) {
      diffs.push(`${label}${pathPrefix}: keys blood=${JSON.stringify(aKeys)} != ts=${JSON.stringify(eKeys)}`);
      return;
    }
    for (const k of aKeys) {
      deepCompare(label, actual[k], expected[k], `${pathPrefix}.${k}`);
    }
    return;
  }
  diffs.push(`${label}${pathPrefix}: blood=${JSON.stringify(actual)} != ts=${JSON.stringify(expected)}`);
}

function assertEqual(label, actual, expected) {
  const before = diffs.length;
  deepCompare(label, actual, expected);
  if (diffs.length === before) {
    recordPass(label);
  } else {
    console.error(`  FAIL  ${label}`);
  }
}

function normalizeReportForCompare(report, { dedupeTsNonGlobalBug = false } = {}) {
  const normFindings = {};
  for (const [ruleId, grp] of Object.entries(report.findings || {})) {
    let items = (grp.items || []).map((f) => ({
      ruleId: f.ruleId,
      matcherId: f.matcherId,
      filePath: f.filePath,
      line: f.line,
      col: f.col,
      snippet: f.snippet,
      triggerToken: f.triggerToken,
      locationType: f.locationType,
      confidence: f.confidence,
      ...(f.confidenceReason !== undefined ? { confidenceReason: f.confidenceReason } : {}),
      tags: f.tags || [],
      ...(f.severity !== undefined ? { severity: f.severity } : {}),
      ...(f.reviewBucket !== undefined ? { reviewBucket: f.reviewBucket } : {}),
      ...(f.disposition !== undefined ? { disposition: f.disposition } : {}),
    }));

    if (dedupeTsNonGlobalBug) {
      // Documented TS bug in packages/bundle-scanner-core/src/scanner/scan.ts:108:
      // matchers whose flags omit 'g' (e.g. eval-call with flags: 'i') emit 100 identical
      // duplicates at the same (filePath, line, col). Collapse exact identical duplicates here
      // while still checking exact counts for all 'g'-flag matchers.
      const seen = new Set();
      items = items.filter((item) => {
        const key = `${item.ruleId}|${item.matcherId}|${item.filePath}|${item.line}|${item.col}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }

    normFindings[ruleId] = {
      ruleId: grp.rule.ruleId,
      ruleName: grp.rule.name,
      category: grp.rule.category,
      severity: grp.rule.severity,
      reviewBucket: grp.rule.reviewBucket,
      disposition: grp.rule.disposition,
      count: items.length,
      items,
    };
  }

  return {
    scanReportVersion: report.scanReportVersion,
    policyMetadata: report.policyMetadata,
    verdict: report.verdict,
    verdictReasons: report.verdictReasons,
    bundleSummary: report.bundleSummary,
    ...(report.sourceMapSummary !== undefined ? { sourceMapSummary: report.sourceMapSummary } : {}),
    findings: normFindings,
  };
}

function normalizeEmail(email) {
  return email
    .replace(/^Report ID: .+$/m, 'Report ID: <RUN_ID>')
    .replace(/^Generated: .+$/m, 'Generated: <CREATED_AT>');
}

// ============================================================================
// TEST PAYLOADS
// ============================================================================

const FIXED_TS = '2026-01-16T14:00:00Z';

const cleanManifest = {
  createdAt: FIXED_TS,
  nowNs: 1000,
  files: [
    { path: 'src/index.js', content: 'export function greet(name) {\n  return "Hello " + name;\n}\n' },
    { path: 'src/svg.js', content: 'const SVG_NS = "http://www.w3.org/2000/svg";\nexport default SVG_NS;\n' },
    { path: 'styles/main.css', content: 'body { color: #111; margin: 0; }\n' },
    { path: 'node_modules/pkg/index.js', content: 'eval("ignored in node_modules");\n' },
    { path: 'assets/vendor.min.js', content: 'eval("ignored min js");\n' },
  ],
};

const blockerManifest = {
  createdAt: FIXED_TS,
  nowNs: 2000,
  files: [
    { path: 'src/dce.js', content: 'const a = 1;\nconst x = eval(userInput);\nconst b = 2;\n' },
    { path: 'src/unicode-dce.js', content: 'const label = "café 💡"; const fn = new\u00a0Function("return 1");\n' },
    { path: 'src/unicode-non-minified.js', content: `const label = "${'汉'.repeat(200)}"; eval("1");` },
    { path: 'src/bom-dce.js', content: '\uFEFFeval("1");\n' },
    { path: 'src/secrets.js', content: 'const aws = "AKIA1234567890ABCDEF";\nconst stripe = "sk_live_ABCDEFGHIJKLMNOP";\n' },
    { path: 'src/dom.js', content: 'function escapeHost() {\n  return parent.document.title;\n}\n' },
    { path: 'src/pm.js', content: 'window.postMessage({ authToken: secret }, "*");\n' },
    { path: 'src/comment.js', content: '// parent.document should be COMMENT + LOW\n' },
  ],
};

// Pure 'g'-flag blocker bundle for exact 1:1 count + exact rejection email parity (no TS missing-'g' dupes)
const blockerEmailManifest = {
  createdAt: FIXED_TS,
  nowNs: 2500,
  files: [
    { path: 'src/secrets.js', content: 'const aws = "AKIA1234567890ABCDEF";\n' },
    { path: 'src/dom.js', content: 'const t = parent.document.title;\n' },
    { path: 'src/html.js', content: 'el.innerHTML = data;\n' },
  ],
};

const actionRequiredManifest = {
  createdAt: FIXED_TS,
  nowNs: 3000,
  files: [
    { path: 'src/storage.js', content: 'localStorage.setItem("access_token", tok);\n' },
    { path: 'src/html.js', content: 'container.innerHTML = rendered;\n' },
    { path: 'src/pm-plain.js', content: 'frame.postMessage("ping", "*");\n' },
    { path: 'src/api.js', content: 'fetch("https://api.example.com/items");\n' },
  ],
};

function smJson(file) {
  return JSON.stringify({
    version: 3,
    file,
    sources: [`../src/${file.replace(/\.(min\.)?(js|css)$/i, '.ts')}`],
    mappings: '',
  });
}

const sourceMapCases = {
  missing: {
    includeSourceMapSummary: true,
    createdAt: FIXED_TS,
    files: [
      { path: 'assets/app.js', content: 'console.log("ok");\n//# sourceMappingURL=app.js.map' },
      { path: 'assets/app.js.map', content: smJson('app.js') },
    ],
    sourceMaps: [],
  },
  matched: {
    includeSourceMapSummary: true,
    createdAt: FIXED_TS,
    files: [{ path: 'dist/app.min.js', content: 'function app(){return 1}' }],
    sourceMaps: [{ path: 'dist/app.min.js.map', content: smJson('app.min.js') }],
  },
  bom_matched: {
    includeSourceMapSummary: true,
    createdAt: FIXED_TS,
    files: [{ path: 'dist/bom.min.js', content: '\uFEFFeval("1");\n' }],
    sourceMaps: [{ path: 'dist/bom.min.js.map', content: `\uFEFF${smJson('bom.min.js')}` }],
  },
  partial: {
    includeSourceMapSummary: true,
    createdAt: FIXED_TS,
    files: [
      { path: 'dist/a.min.js', content: 'function a(){return 1}' },
      { path: 'dist/b.min.js', content: 'function b(){return 2}' },
    ],
    sourceMaps: [{ path: 'dist/a.min.js.map', content: smJson('a.min.js') }],
  },
  invalid: {
    includeSourceMapSummary: true,
    createdAt: FIXED_TS,
    files: [{ path: 'dist/app.min.js', content: 'function app(){return 1}' }],
    sourceMaps: [
      { path: 'dist/bad.js.map', content: '{invalid json' },
      { path: 'dist/v2.js.map', content: JSON.stringify({ version: 2, sources: [] }) },
    ],
  },
  mismatch: {
    includeSourceMapSummary: true,
    createdAt: FIXED_TS,
    files: [{ path: 'dist/app.min.js', content: 'function app(){return 1}' }],
    sourceMaps: [{ path: 'dist/other.js.map', content: smJson('other.js') }],
  },
  not_required: {
    includeSourceMapSummary: true,
    createdAt: FIXED_TS,
    files: [{ path: 'src/util.js', content: 'export const x = 1;\n' }],
    sourceMaps: [{ path: 'dist/other.js.map', content: smJson('other.js') }],
  },
  not_provided: {
    includeSourceMapSummary: true,
    createdAt: FIXED_TS,
    files: [
      { path: 'src/util.js', content: 'export const x = 1;\n' },
      { path: 'src/unicode-non-minified.js', content: `const label = "${'汉'.repeat(200)}"; eval("1");` },
    ],
    sourceMaps: [],
  },
};

const globCases = [
  { filePath: 'any/path.js', patterns: [] },
  { filePath: 'deep/nested/app.js', patterns: ['*.js'] },
  { filePath: 'deep/nested/app.ts', patterns: ['*.js'] },
  { filePath: 'node_modules/pkg/index.js', patterns: ['**/node_modules/**'] },
  { filePath: 'src/node_modules/pkg/index.js', patterns: ['**/node_modules/**'] },
  { filePath: 'src/index.js', patterns: ['**/node_modules/**'] },
  { filePath: 'dist/app.js', patterns: ['**/dist/**'] },
  { filePath: 'dist', patterns: ['**/dist/**'] },
  { filePath: 'dist/', patterns: ['**/dist/**'] },
  { filePath: 'src/vendor/lib.js', patterns: ['**/vendor/**'] },
  { filePath: 'src\\vendor\\lib.js', patterns: ['**/vendor/**'] },
  { filePath: 'app.js', patterns: ['**/*.{js,ts,jsx,tsx,mjs,cjs}'] },
  { filePath: 'src/a/b/app.tsx', patterns: ['**/*.{js,ts,jsx,tsx,mjs,cjs}'] },
  { filePath: 'src/a/b/app.css', patterns: ['**/*.{js,ts,jsx,tsx,mjs,cjs}'] },
  { filePath: '.DS_Store', patterns: ['**/.DS_Store'] },
  { filePath: 'a/b/.DS_Store', patterns: ['**/.DS_Store'] },
  { filePath: '.git/config', patterns: ['**/.git/**'] },
  { filePath: 'assets/app.min.js', patterns: ['**/*.min.js'] },
  { filePath: 'app.min.js', patterns: ['**/*.min.js'] },
  { filePath: 'lib/sub/x.min.js', patterns: ['**/lib/**/*.min.js'] },
  { filePath: 'lib/x.min.js', patterns: ['**/lib/**/*.min.js'] },
  { filePath: 'a/lib/x.min.js', patterns: ['**/lib/**/*.min.js'] },
  { filePath: 'a/b/c.js', patterns: ['**/*'] },
  { filePath: 'c.js', patterns: ['**/*'] },
  { filePath: '.env', patterns: ['**/*'] },
  { filePath: 'src/.hidden.js', patterns: ['**/*.js'] },
  { filePath: 'src/file1.js', patterns: ['src/file?.js'] },
  { filePath: 'src/file10.js', patterns: ['src/file?.js'] },
  { filePath: './src/app.js', patterns: ['**/*.js'] },
  { filePath: '/src/app.js', patterns: ['**/*.js'] },
  { filePath: 'App.JS', patterns: ['**/*.js'] },
  { filePath: 'dir.with.dot/Dockerfile', patterns: ['**/*'] },
  { filePath: 'img/a.png', patterns: ['img*.png'] },
  { filePath: 'img/img1.png', patterns: ['img*.png'] },
  { filePath: 'café.js', patterns: ['caf?.js'] },
  { filePath: 'dir/café.js', patterns: ['caf?.js'] },
  { filePath: 'café.js', patterns: ['caf[é].js'] },
  { filePath: './src/foo', patterns: ['**'] },
  { filePath: '.', patterns: ['**'] },
  { filePath: '..', patterns: ['**'] },
  { filePath: './', patterns: ['**'] },
  { filePath: 'foo/', patterns: ['f*'] },
  { filePath: 'a/foo/', patterns: ['f*'] },
  { filePath: '💡.js', patterns: ['?.js'] },
  { filePath: '💡.js', patterns: ['??.js'] },
];

const prioritySubmissions = [
  {
    submissionId: 'sub-fresh-new',
    assetType: 'template',
    creatorTier: 'new',
    createdAt: '2026-01-15T00:00:00Z',
    daysInQueue: 0,
    previousRejections: 0,
  },
  {
    submissionId: 'sub-stale-app-partner',
    assetType: 'app',
    creatorTier: 'partner',
    createdAt: '2026-01-01T00:00:00Z',
    daysInQueue: 12,
    previousRejections: 2,
  },
  {
    submissionId: 'sub-urgent-established',
    assetType: 'template',
    creatorTier: 'established',
    createdAt: '2026-01-10T00:00:00Z',
    daysInQueue: 6,
    previousRejections: 1,
  },
  {
    submissionId: 'sub-returning-mid',
    assetType: 'template',
    creatorTier: 'returning',
    createdAt: '2026-01-13T00:00:00Z',
    daysInQueue: 3,
    previousRejections: 0,
  },
];

// Correlation input: 20 rejected with SEC-NO-DCE, 20 approved with NET-EXTERNAL-EGRESS
const correlationSubmissions = [];
for (let i = 0; i < 20; i++) {
  correlationSubmissions.push({
    submissionId: `rej-${i}`,
    scanRunId: `run-rej-${i}`,
    scanVerdict: 'REJECTED',
    ruleIds: ['SEC-NO-DCE'],
    findingCounts: { 'SEC-NO-DCE': 1 },
    reviewOutcome: 'rejected',
    recordedAt: FIXED_TS,
  });
}
for (let i = 0; i < 20; i++) {
  correlationSubmissions.push({
    submissionId: `app-${i}`,
    scanRunId: `run-app-${i}`,
    scanVerdict: 'PASS',
    ruleIds: ['NET-EXTERNAL-EGRESS'],
    findingCounts: { 'NET-EXTERNAL-EGRESS': 1 },
    reviewOutcome: 'approved',
    recordedAt: FIXED_TS,
  });
}

const routeSingleInput = {
  id: 'route-app-1',
  assetType: 'app',
  category: 'saas',
  requiresSenior: true,
};

const routeBatchInput = {
  submissions: [
    { id: 'b-app', assetType: 'app', category: 'saas' },
    { id: 'b-ecom', assetType: 'template', category: 'ecommerce' },
    { id: 'b-port', assetType: 'template', category: 'portfolio' },
    { id: 'b-biz-senior', assetType: 'template', category: 'business', requiresSenior: true },
  ],
};

// ============================================================================
// RUN TYPESCRIPT ORACLE
// ============================================================================

const tsInputPath = writeJson('ts-input.json', {
  cleanManifest,
  blockerManifest,
  blockerEmailManifest,
  actionRequiredManifest,
  sourceMapCases,
  globCases,
  prioritySubmissions,
  correlationSubmissions,
  routeSingleInput,
  routeBatchInput,
});

const tsRunnerCode = `
import fs from 'node:fs';
import {
  buildInventory,
  runScan,
  generateReport,
  analyzeSourceMaps,
  defaultRuleset,
  defaultConfig,
  generatePassEmail,
  generateRejectionEmail,
  matchesAnyGlob,
  getExtension,
  sortQueueByPriority,
  filterForReviewer,
  CorrelationAnalyzer,
  scoreSubmissionPriority,
  ReviewRouter,
  DEFAULT_REVIEWERS,
  DEFAULT_ROUTING_CONFIG,
} from ${JSON.stringify(TS_CORE_SRC)};

const input = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const enc = new TextEncoder();

function runManifest(m: any) {
  const files = m.files.map((f: any) => ({ path: f.path, data: enc.encode(f.content) }));
  const inv = buildInventory(files, defaultConfig);
  const totalBytes = inv.reduce((sum, e) => sum + e.sizeBytes, 0);
  const textFilesScanned = inv.filter((e) => e.isTextCandidate && !e.isIgnored && e.content).length;
  const skippedFileCount = inv.length - textFilesScanned;
  const smFiles = (m.sourceMaps || []).map((f: any) => ({ path: f.path, data: enc.encode(f.content) }));
  const sourceMapSummary =
    m.includeSourceMapSummary || smFiles.length > 0
      ? analyzeSourceMaps(inv, smFiles.length > 0 ? smFiles : undefined)
      : undefined;
  const findings = runScan(inv, defaultRuleset, defaultConfig, () => {});
  return generateReport(findings, defaultRuleset, defaultConfig, {
    fileCount: inv.length,
    totalBytes,
    textFilesScanned,
    skippedFileCount,
    sourceMapSummary,
  });
}

const cleanReport = runManifest(input.cleanManifest);
const blockerReport = runManifest(input.blockerManifest);
const blockerEmailReport = runManifest(input.blockerEmailManifest);
const actionRequiredReport = runManifest(input.actionRequiredManifest);

const sourceMapResults: Record<string, any> = {};
for (const [k, m] of Object.entries(input.sourceMapCases)) {
  sourceMapResults[k] = runManifest(m).sourceMapSummary;
}

const globResults = input.globCases.map((c: any) => ({
  filePath: c.filePath,
  matched: matchesAnyGlob(c.filePath, c.patterns),
  ext: getExtension(c.filePath),
}));

const prioritySubs = input.prioritySubmissions.map((s: any) => ({
  ...s,
  createdAt: new Date(s.createdAt),
}));
const prioritySorted = sortQueueByPriority(prioritySubs);
const prioritySpecialist = filterForReviewer(prioritySorted, 'specialist');

// Correlation: register default ruleset metadata by recording rule metadata matching Blood
const analyzer = new CorrelationAnalyzer();
// Seed ruleMetadata via record/clear trick? No, TS CorrelationAnalyzer.import doesn't restore ruleMetadata;
// to test identical metadata behavior, record directly from reports carrying defaultRuleset rule objects!
const ruleById = new Map(defaultRuleset.rules.map((r) => [r.ruleId, r]));
for (const sub of input.correlationSubmissions) {
  const findings: any = {};
  for (const rid of sub.ruleIds) {
    findings[rid] = { rule: ruleById.get(rid), count: sub.findingCounts[rid] || 1, items: [] };
  }
  const fakeReport: any = {
    scanReportVersion: '1.1.0',
    runId: sub.scanRunId,
    createdAt: sub.recordedAt,
    policyMetadata: { rulesetVersion: defaultRuleset.rulesetVersion, configVersion: defaultConfig.configVersion },
    verdict: sub.scanVerdict,
    verdictReasons: [],
    bundleSummary: { fileCount: 1, totalBytes: 1, scannedFileCount: 1, skippedFileCount: 0 },
    findings,
  };
  analyzer.record(sub.submissionId, fakeReport, sub.reviewOutcome, defaultRuleset.rules);
}
const correlationReport = analyzer.analyze();
const scoredSubPriority = scoreSubmissionPriority(blockerReport, correlationReport);

const router = new ReviewRouter(DEFAULT_REVIEWERS, DEFAULT_ROUTING_CONFIG);
const routeSingle = router.route(input.routeSingleInput);
const routeBatchMap = router.routeBatch(input.routeBatchInput.submissions);
const routeBatch = Object.fromEntries(routeBatchMap.entries());

const output = {
  cleanReport,
  cleanEmail: generatePassEmail(cleanReport),
  blockerReport,
  blockerEmailReport,
  blockerEmail: generateRejectionEmail(blockerEmailReport),
  actionRequiredReport,
  sourceMapResults,
  globResults,
  prioritySorted,
  prioritySpecialist,
  correlationReport,
  scoredSubPriority,
  routeSingle,
  routeBatch,
};

console.log('===ORACLE_JSON===');
console.log(JSON.stringify(output));
`;

console.log('Running TypeScript bundle-scanner-core oracle...');
const ts = runTsOracle(tsRunnerCode, tsInputPath);

console.log('\nComparing Blood CLI against TypeScript oracle...');

// 1. Clean PASS bundle + pass email
{
  const p = writeJson('clean.json', cleanManifest);
  const bloodClean = JSON.parse(runBlood(['scan', p, '--json']));
  assertEqual('clean bundle report (PASS)', normalizeReportForCompare(bloodClean), normalizeReportForCompare(ts.cleanReport));

  const bloodPassEmail = runBlood(['scan', p, '--email']);
  assertEqual('clean bundle pass email', normalizeEmail(bloodPassEmail), normalizeEmail(ts.cleanEmail));
}

// 2. Security blocker bundle (REJECTED) + redaction + override + rejection email
{
  const p = writeJson('blocker.json', blockerManifest);
  const bloodBlocker = JSON.parse(runBlood(['scan', p, '--json']));

  // Explicitly verify the discovered TS missing-'g' bug on eval-call while comparing exact unique findings.
  const tsEvalCount = ts.blockerReport.findings['SEC-NO-DCE']?.count ?? 0;
  const bloodEvalCount = bloodBlocker.findings['SEC-NO-DCE']?.count ?? 0;
  if (tsEvalCount === 100 && bloodEvalCount === 1) {
    console.log('  NOTE  Verified known TS missing-g bug on eval-call (TS emits 100 identical dupes; Blood emits 1 distinct match)');
  }

  // Verify secret redaction explicitly
  const awsItem = bloodBlocker.findings['SEC-NO-CLIENT-SECRETS']?.items?.find((i) => i.matcherId === 'aws-keys');
  const stripeItem = bloodBlocker.findings['SEC-NO-CLIENT-SECRETS']?.items?.find((i) => i.matcherId === 'stripe-slack-keys');
  assertEqual('AWS secret redacted (AKIA***CDEF)', awsItem?.snippet?.includes('AKIA***CDEF') && !awsItem?.snippet?.includes('AKIA1234567890ABCDEF'), true);
  assertEqual('Stripe secret redacted (sk_l***MNOP)', stripeItem?.snippet?.includes('sk_l***MNOP') && !stripeItem?.snippet?.includes('sk_live_ABCDEFGHIJKLMNOP'), true);

  assertEqual(
    'security blocker bundle report (REJECTED, all rules/snippets/overrides)',
    normalizeReportForCompare(bloodBlocker),
    normalizeReportForCompare(ts.blockerReport, { dedupeTsNonGlobalBug: true })
  );

  // Exact 1:1 count + byte-for-byte rejection email check
  const pe = writeJson('blocker-email.json', blockerEmailManifest);
  const bloodBlockerEmailRep = JSON.parse(runBlood(['scan', pe, '--json']));
  assertEqual('blocker bundle exact counts (no dedupe needed)', normalizeReportForCompare(bloodBlockerEmailRep), normalizeReportForCompare(ts.blockerEmailReport));
  const bloodRejEmail = runBlood(['scan', pe, '--email']);
  assertEqual('blocker rejection email', normalizeEmail(bloodRejEmail), normalizeEmail(ts.blockerEmail));
}

// 3. High-severity ACTION_REQUIRED bundle (exact 1:1 counts & fields)
{
  const p = writeJson('action-required.json', actionRequiredManifest);
  const bloodAction = JSON.parse(runBlood(['scan', p, '--json']));
  assertEqual('action-required bundle report (ACTION_REQUIRED)', normalizeReportForCompare(bloodAction), normalizeReportForCompare(ts.actionRequiredReport));
}

// 4. Native directory scan + --source-maps <dir>
{
  const dirBundle = path.join(tmpDir, 'dir-bundle');
  const dirMaps = path.join(tmpDir, 'dir-maps');
  fs.mkdirSync(path.join(dirBundle, 'dist'), { recursive: true });
  fs.mkdirSync(path.join(dirMaps, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(dirBundle, 'dist/app.min.js'), 'function app(){return 1}');
  fs.writeFileSync(path.join(dirMaps, 'dist/app.min.js.map'), smJson('app.min.js'));

  const bloodDir = JSON.parse(runBlood(['scan', dirBundle, '--source-maps', dirMaps, '--json']));
  assertEqual('directory scan + --source-maps (matched)', bloodDir.sourceMapSummary, ts.sourceMapResults.matched);
}

// 5. All 7 source-map analysis cases
for (const [caseName, manifest] of Object.entries(sourceMapCases)) {
  const p = writeJson(`sm-${caseName}.json`, manifest);
  const bloodRep = JSON.parse(runBlood(['scan', p, '--json']));
  assertEqual(`source-map status=${caseName}`, bloodRep.sourceMapSummary, ts.sourceMapResults[caseName]);
}

// 6. Glob & extension edge cases
{
  const p = writeJson('globs.json', globCases);
  const bloodGlobs = JSON.parse(runBlood(['glob', p]));
  assertEqual(`glob + getExtension (${globCases.length} edge cases)`, bloodGlobs, ts.globResults);
}

// 7a. Priority scoring, sorting, and filtering
{
  const p = writeJson('priority.json', prioritySubmissions);
  const bloodPrio = JSON.parse(runBlood(['priority', p]));
  const stripCreatedAt = (arr) =>
    arr.map((item) => ({
      submissionId: item.submissionId,
      assetType: item.assetType,
      creatorTier: item.creatorTier,
      daysInQueue: item.daysInQueue,
      previousRejections: item.previousRejections,
      priority: item.priority,
    }));
  assertEqual('priority queue scoring & sorting', stripCreatedAt(bloodPrio), stripCreatedAt(ts.prioritySorted));

  const pf = writeJson('priority-filter.json', { submissions: prioritySubmissions, reviewerType: 'specialist' });
  const bloodFiltered = JSON.parse(runBlood(['priority', pf]));
  assertEqual('priority filterForReviewer(specialist)', stripCreatedAt(bloodFiltered), stripCreatedAt(ts.prioritySpecialist));
}

// 7b. Correlation analytics + scoreSubmissionPriority
{
  const p = writeJson('correlate.json', {
    submissions: correlationSubmissions,
    scoreReport: JSON.parse(runBlood(['scan', writeJson('blocker-for-corr.json', blockerManifest), '--json'])),
    generatedAt: FIXED_TS,
  });
  const bloodCorr = JSON.parse(runBlood(['correlate', p]));
  const normCorr = (c) => ({ ...c, generatedAt: '<TS>' });
  assertEqual('correlation analyzer report', normCorr(bloodCorr.correlationReport), normCorr(ts.correlationReport));
  assertEqual('scoreSubmissionPriority', bloodCorr.submissionPriority, ts.scoredSubPriority);
}

// 7c. Review routing (single + batch)
{
  const ps = writeJson('route-single.json', routeSingleInput);
  const bloodRouteSingle = JSON.parse(runBlood(['route', ps]));
  assertEqual('review router single route', bloodRouteSingle, ts.routeSingle);

  const pb = writeJson('route-batch.json', routeBatchInput);
  const bloodRouteBatch = JSON.parse(runBlood(['route', pb]));
  assertEqual('review router batch load-balanced route', bloodRouteBatch, ts.routeBatch);
}

// 8. Optional WASM parity verification
if (fs.existsSync(WASM_BIN)) {
  const wasmBytes = fs.readFileSync(WASM_BIN);
  assertEqual('WASM WebAssembly.validate()', WebAssembly.validate(wasmBytes), true);
  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  const e = instance.exports;
  if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  const callWasm = (fn, payload) => {
    const inBytes = enc.encode(JSON.stringify(payload));
    const inPtr = e.blood_alloc(inBytes.length, 16) >>> 0;
    new Uint8Array(e.memory.buffer, inPtr, inBytes.length).set(inBytes);
    let cap = 65536;
    let outPtr = e.blood_alloc(cap, 16) >>> 0;
    let len = fn(inPtr, inBytes.length, outPtr, cap);
    if (len > cap) {
      e.blood_free(outPtr, cap);
      cap = len;
      outPtr = e.blood_alloc(cap, 16) >>> 0;
      len = fn(inPtr, inBytes.length, outPtr, cap);
    }
    if (len < 0) throw new Error(`WASM returned error code ${len}`);
    const outStr = dec.decode(new Uint8Array(e.memory.buffer, outPtr, len));
    e.blood_free(inPtr, inBytes.length);
    e.blood_free(outPtr, cap);
    return JSON.parse(outStr);
  };

  const wasmAction = callWasm(e.scan_manifest_json, actionRequiredManifest);
  assertEqual('WASM scan_manifest_json parity (ACTION_REQUIRED)', normalizeReportForCompare(wasmAction), normalizeReportForCompare(ts.actionRequiredReport));

  const wasmBlocker = callWasm(e.scan_manifest_json, blockerEmailManifest);
  assertEqual('WASM scan_manifest_json parity (REJECTED + redaction)', normalizeReportForCompare(wasmBlocker), normalizeReportForCompare(ts.blockerEmailReport));

  const wasmUnicodeNonMinified = callWasm(e.scan_manifest_json, blockerManifest);
  assertEqual(
    'WASM scan_manifest_json parity (Unicode non-minified + blocker findings)',
    normalizeReportForCompare(wasmUnicodeNonMinified),
    normalizeReportForCompare(ts.blockerReport, { dedupeTsNonGlobalBug: true }),
  );

  const wasmUnicodeSourceMap = callWasm(e.scan_manifest_json, sourceMapCases.not_provided);
  assertEqual(
    'WASM scan_manifest_json parity (Unicode non-minified sourceMapSummary)',
    wasmUnicodeSourceMap.sourceMapSummary,
    ts.sourceMapResults.not_provided,
  );

  const wasmBomSourceMap = callWasm(e.scan_manifest_json, sourceMapCases.bom_matched);
  assertEqual(
    'WASM scan_manifest_json parity (BOM source + BOM sourceMapSummary)',
    wasmBomSourceMap.sourceMapSummary,
    ts.sourceMapResults.bom_matched,
  );

  const wasmRoute = callWasm(e.route_submission_json, routeSingleInput);
  assertEqual('WASM route_submission_json parity', wasmRoute, ts.routeSingle);
}

console.log(`\nSummary: ${checksPassed} checks passed, ${diffs.length} differences.`);
if (diffs.length > 0) {
  console.error('\nDifferences found:');
  for (const d of diffs) {
    console.error(`  - ${d}`);
  }
  process.exit(1);
}
