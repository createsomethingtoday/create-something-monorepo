#!/usr/bin/env node

import {
  accessSync,
  constants,
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parse as parseYaml } from 'yaml';

const SUPPORTED_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.svelte']);
const CHECKS = ['duplicates', 'orphans'];
const GROUND_SCAN_LIMIT = 500;
const IGNORED_SCAN_DIRECTORIES = new Set([
  'node_modules',
  'target',
  'dist',
  'build',
  '.svelte-kit'
]);

export function parseArgs(argv) {
  const options = { base: 'origin/main', format: 'markdown' };

  for (let index = 2; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--') continue;
    if (arg === '--base') options.base = readValue(arg, argv[++index]);
    else if (arg.startsWith('--base=')) options.base = arg.slice('--base='.length);
    else if (arg === '--format') options.format = readValue(arg, argv[++index]);
    else if (arg.startsWith('--format=')) options.format = arg.slice('--format='.length);
    else if (arg === '--json') options.format = 'json';
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }

  if (!['json', 'markdown'].includes(options.format)) {
    throw new Error(`Invalid format: ${options.format}. Expected json or markdown.`);
  }
  return options;
}

function readValue(flag, value) {
  if (!value || value.startsWith('--')) throw new Error(`Missing value for ${flag}`);
  return value;
}

function run(command, args, cwd, options = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: process.env,
    maxBuffer: 1024 * 1024 * 50,
    timeout: options.timeoutMs ?? 180_000
  });
  if (options.groundOutcome && result.status !== 0 && !result.error && result.signal === null) {
    // This wrapper is advisory. Retain structured findings/incompleteness from
    // strict native exits, while still rejecting process/argument failures.
    try {
      const report = JSON.parse(result.stdout);
      const expected = { FINDINGS: 1, INCOMPLETE: 2, NOT_APPLICABLE: 3 }[report.outcome];
      if (expected !== undefined && result.status === expected) return result.stdout;
    } catch { /* Fall through to the original command failure. */ }
  }
  if (result.status !== 0) {
    const detail = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
    throw new Error(`${command} ${args.join(' ')} failed${detail ? `:\n${detail}` : '.'}`);
  }
  return result.stdout ?? '';
}

function normalizePath(path) {
  return path.split(sep).join('/').replace(/^\.\//, '');
}

function trackedChanges(root, base, cached = false) {
  const fields = run(
    'git',
    ['diff', ...(cached ? ['--cached'] : []), '--name-status', '-z', '--find-renames', base, '--'],
    root
  ).split('\0');
  const changes = [];
  for (let index = 0; index < fields.length; ) {
    const status = fields[index++];
    if (!status) continue;
    if (status.startsWith('R') || status.startsWith('C')) {
      const source = normalizePath(fields[index++]);
      const destination = normalizePath(fields[index++]);
      if (status.startsWith('R')) changes.push({ path: source, status: 'rename_source' });
      changes.push({ path: destination, status });
    } else {
      changes.push({ path: normalizePath(fields[index++]), status });
    }
  }
  return changes;
}

function changedFiles(root, base) {
  const tracked = [...trackedChanges(root, base), ...trackedChanges(root, base, true)].map(
    ({ path }) => path
  );
  const untracked = run('git', ['ls-files', '-z', '--others', '--exclude-standard'], root)
    .split('\0')
    .filter(Boolean);
  return [...new Set([...tracked, ...untracked].map(normalizePath))].sort();
}

function indexWorktreeMismatchFiles(root) {
  const staged = new Set(trackedChanges(root, 'HEAD', true).map(({ path }) => path));
  return new Set(
    run('git', ['diff', '--name-only', '-z', '--'], root)
      .split('\0')
      .filter(Boolean)
      .map(normalizePath)
      .filter((path) => staged.has(path))
  );
}

function modeOnlyFiles(root, base) {
  const modified = new Set(
    [...trackedChanges(root, base), ...trackedChanges(root, base, true)]
      .filter(({ status }) => status === 'M')
      .map(({ path }) => path)
  );
  return new Set(
    [...modified].filter((path) => {
      const absolute = resolve(root, path);
      if (!existsSync(absolute)) return false;
      const baseResult = spawnSync('git', ['rev-parse', `${base}:${path}`], {
        cwd: root,
        encoding: 'utf8'
      });
      const currentResult = spawnSync('git', ['hash-object', '--', path], {
        cwd: root,
        encoding: 'utf8'
      });
      return (
        baseResult.status === 0 &&
        currentResult.status === 0 &&
        baseResult.stdout.trim() === currentResult.stdout.trim()
      );
    })
  );
}

function addedFiles(root, base, files) {
  const baseFiles = new Set(
    run('git', ['ls-tree', '-r', '-z', '--name-only', base, '--'], root)
      .split('\0')
      .filter(Boolean)
      .map(normalizePath)
  );
  return new Set(files.filter((path) => !baseFiles.has(path)));
}

function deletedFiles(root, base) {
  return new Set(
    trackedChanges(root, base)
      .filter(({ status }) => status === 'D' || status === 'rename_source')
      .map(({ path }) => path)
      .filter((path) => !existsSync(resolve(root, path)))
  );
}

function unmergedFiles(root) {
  return new Set(
    run('git', ['diff', '--name-only', '-z', '--diff-filter=U', '--'], root)
      .split('\0')
      .filter(Boolean)
      .map(normalizePath)
  );
}

function supportedSource(path) {
  const dot = path.lastIndexOf('.');
  return dot >= 0 && SUPPORTED_EXTENSIONS.has(path.slice(dot));
}

function generatedSource(path) {
  return /(^|\/)[^/]+\.generated\.(?:ts|tsx|js|jsx|mjs)$/.test(path);
}

function exceedsGroundScanLimit(directory) {
  const visited = new Set();
  let count = 0;

  function visit(path) {
    let canonical;
    try {
      canonical = realpathSync(path);
    } catch {
      return false;
    }
    if (visited.has(canonical)) return false;
    visited.add(canonical);

    let entries;
    try {
      entries = readdirSync(path, { withFileTypes: true });
    } catch {
      return false;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || IGNORED_SCAN_DIRECTORIES.has(entry.name)) continue;
      const candidate = join(path, entry.name);
      // Ground follows symlinked directories without canonical deduplication.
      // Treat that traversal as capped conservatively: aliases can double-count
      // a tree, and cycles do not provide reliable per-file completion evidence.
      if (entry.isSymbolicLink()) {
        try {
          if (statSync(candidate).isDirectory()) return true;
        } catch {
          continue;
        }
      }
      let metadata;
      try {
        metadata = statSync(candidate);
      } catch {
        continue;
      }
      if (metadata.isDirectory()) {
        if (visit(candidate)) return true;
      } else if (metadata.isFile() && supportedSource(entry.name)) {
        count += 1;
        if (count > GROUND_SCAN_LIMIT) return true;
      }
    }
    return false;
  }

  return visit(directory);
}

function unreadableFiles(root, files, deleted) {
  return new Set(
    files.filter((path) => {
      if (!supportedSource(path) || deleted.has(path)) return false;
      try {
        accessSync(resolve(root, path), constants.R_OK);
        return !statSync(resolve(root, path)).isFile();
      } catch {
        return true;
      }
    })
  );
}

function findPackageRoot(root, changedPath) {
  if (!supportedSource(changedPath)) return null;
  let cursor = dirname(resolve(root, changedPath));
  const boundary = resolve(root);

  while (cursor.startsWith(`${boundary}${sep}`)) {
    if (existsSync(join(cursor, 'package.json'))) return normalizePath(relative(boundary, cursor));
    cursor = dirname(cursor);
  }
  return null;
}

function packageName(root, packageRoot) {
  try {
    return JSON.parse(readFileSync(join(root, packageRoot, 'package.json'), 'utf8')).name ?? null;
  } catch {
    return null;
  }
}

function groundIgnorePatterns(root) {
  const patterns = [];
  const visited = new Set();

  function load(path) {
    const absolute = resolve(path);
    if (visited.has(absolute) || !existsSync(absolute)) return;
    visited.add(absolute);
    const config = parseYaml(readFileSync(absolute, 'utf8')) ?? {};
    for (const extended of config.extends ?? []) load(resolve(dirname(absolute), extended));
    patterns.push(...(config.ignore?.paths ?? []));
  }

  for (const name of ['.ground.yml', '.ground.yaml', 'ground.yml', 'ground.yaml']) {
    const candidate = resolve(root, name);
    if (existsSync(candidate)) {
      load(candidate);
      break;
    }
  }
  return [...new Set(patterns)];
}

// Rust glob::Pattern::matches grammar, including character classes and its
// default separator behavior. Shared fixtures run in both Rust and this wrapper.
export function matchesPathGlob(path, pattern) {
  const chars = Array.from(pattern);
  const literal = (c) => `\\u{${c.codePointAt(0).toString(16)}}`;
  const invalid = () => { throw new Error(`Invalid Ground path glob ${JSON.stringify(pattern)}; escape a literal opening bracket as [[]`); };
  let source = '^';
  for (let index = 0; index < chars.length; index += 1) {
    const c = chars[index];
    if (c === '*') {
      if (chars[index + 1] !== '*') { source += '.*'; continue; }
      if (chars[index + 2] === '*' || (index > 0 && chars[index - 1] !== '/') ||
          (index + 2 < chars.length && chars[index + 2] !== '/')) invalid();
      index += 1;
      if (chars[index + 1] === '/') {
        index += 1;
        // Rust's terminal recursive token also consumes a final filename.
        source += index === chars.length - 1 ? '.*' : '(?:.*/)?';
      }
      else source += '.*';
    } else if (c === '?') {
      source += '.';
    } else if (c === '[') {
      const negative = chars[index + 1] === '!';
      const start = index + (negative ? 2 : 1);
      // A closing bracket can be the first member, e.g. []] and [!]].
      const end = chars.indexOf(']', start + 1);
      if (end < 0) invalid();
      let members = '';
      for (let member = start; member < end; member += 1) {
        if (member + 2 < end && chars[member + 1] === '-') {
          if (chars[member].codePointAt(0) <= chars[member + 2].codePointAt(0)) {
            members += `${literal(chars[member])}-${literal(chars[member + 2])}`;
          }
          member += 2;
        } else members += literal(chars[member]);
      }
      source += members ? `[${negative ? '^' : ''}${members}]` : (negative ? '.' : '(?!)');
      index = end;
    } else source += literal(c);
  }
  return new RegExp(`${source}(?![\\s\\S])`, 'su').test(normalizePath(path));
}

function groundPolicyIgnored(root, target, file, patterns) {
  const targetRelative = normalizePath(relative(resolve(root, target), resolve(root, file)));
  return patterns.some((pattern) => matchesPathGlob(targetRelative, normalizePath(pattern)));
}

function collapsePackageRoots(paths) {
  return [...paths]
    .sort(
      (left, right) => left.split('/').length - right.split('/').length || left.localeCompare(right)
    )
    .reduce((targets, path) => {
      if (!targets.some((target) => path.startsWith(`${target}/`))) targets.push(path);
      return targets;
    }, []);
}

function canonicalPath(path) {
  let cursor = resolve(path);
  const suffix = [];
  while (!existsSync(cursor)) {
    const parent = dirname(cursor);
    if (parent === cursor) return resolve(path);
    suffix.unshift(basename(cursor));
    cursor = parent;
  }
  // The native call also expands a Windows short name such as `RUNNER~1`.
  return join(realpathSync.native(cursor), ...suffix);
}

function receiptPath(root, path) {
  if (!isAbsolute(path)) return normalizePath(path);
  // Canonicalize the containing directory to reconcile aliases such as
  // /var and /private/var, but keep the lexical filename. Resolving the full
  // path would follow a changed symlink and misattribute coverage to its target.
  const canonicalFile = join(canonicalPath(dirname(path)), basename(path));
  const candidate = relative(canonicalPath(root), canonicalFile);
  return candidate.startsWith('..') || isAbsolute(candidate)
    ? normalizePath(path)
    : normalizePath(candidate);
}

function normalizeFinding(root, finding) {
  if (!finding || typeof finding !== 'object' || Array.isArray(finding)) return finding;
  const normalized = { ...finding };
  if (typeof normalized.path === 'string') normalized.path = receiptPath(root, normalized.path);
  if (Array.isArray(normalized.files)) {
    normalized.files = normalized.files.map((path) =>
      typeof path === 'string' ? receiptPath(root, path) : path
    );
  }
  if (normalized.type === 'duplicate_function' || normalized.type === 'cross_package_duplicate') {
    // Ground currently reports duplicates that overlap changed files, but it
    // does not baseline the duplicate pair against the base revision. Keep the
    // observation while avoiding an unsupported claim that this branch
    // introduced it.
    delete normalized.introduced_by;
    normalized.provenance = 'observed_in_changed_code';
    normalized.baseline_comparison = 'not_run';
  }
  return normalized;
}

function findingPaths(finding) {
  return [
    ...(typeof finding?.path === 'string' ? [finding.path] : []),
    ...(Array.isArray(finding?.files)
      ? finding.files.filter((path) => typeof path === 'string')
      : [])
  ];
}

export function resolveGroundBinary(
  root,
  platform = process.platform,
  architecture = process.arch
) {
  if (process.env.GROUND_BINARY) return process.env.GROUND_BINARY;

  let expectedVersion;
  try {
    expectedVersion = JSON.parse(
      readFileSync(join(root, 'packages/ground/npm/package.json'), 'utf8')
    ).version;
  } catch {
    expectedVersion = undefined;
  }

  const candidates = [join(root, 'packages/ground/target/release/ground')];
  // The npm package ships a platform-neutral JavaScript wrapper. It installs
  // the matching verified release asset into its native directory at install time.
  if (platform === 'darwin' && architecture === 'arm64') {
    const wrapper = join(root, 'packages/ground/npm/bin/ground.js');
    const nativeBinary = join(root, 'packages/ground/npm/bin/native/ground');
    try {
      accessSync(wrapper, constants.X_OK);
      accessSync(nativeBinary, constants.X_OK);
      candidates.push(wrapper);
    } catch {
      // A source checkout can contain the wrapper before postinstall has
      // fetched its release asset. Do not report that as an available binary.
    }
  }

  for (const candidate of candidates) {
    try {
      accessSync(candidate, constants.X_OK);
      if (expectedVersion) {
        const result = spawnSync(candidate, ['build-info', '--json'], {
          cwd: root,
          encoding: 'utf8',
          timeout: 10_000
        });
        if (result.status !== 0) continue;
        const build = JSON.parse(result.stdout);
        if (build.version !== expectedVersion || build.name !== 'ground') continue;
      }
      return candidate;
    } catch {
      // Try the next explicit or repository-local binary.
    }
  }
  return 'ground';
}

function parseGroundJson(output) {
  const start = output.indexOf('{');
  const end = output.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Ground did not return a JSON object.');
  return JSON.parse(output.slice(start, end + 1));
}

// Native verification status describes findings; completion is separate evidence.
// In particular FAIL may be a fully completed scan with findings. Never infer
// completion from an unrecognized/missing status or an advisory process exit.
export function normalizeCheckCompletion(coverage) {
  if (!coverage || typeof coverage !== 'object') return 'partial';
  const { status, scan_complete: complete } = coverage;
  if (status === 'partial' || status === 'failed') return status;
  if (coverage.error_count > 0 || coverage.reason === 'batch_requires_explicit_module'
      || coverage.reason === 'no_entry_points_provided') return 'failed';
  if (coverage.excluded_changed_files?.some((file) => ['duplicate_analysis_incomplete',
      'duplicate_analysis_failed', 'orphan_analysis_failed', 'file_unavailable'].includes(file.reason))) return 'failed';
  if (coverage.unsupported_changed_files?.length > 0) return 'partial';
  if (complete === false) return status === 'FAIL' || status === 'failed' ? 'failed' : 'partial';
  if (status === 'TIMEOUT' || status === 'UNSUPPORTED') return 'partial';
  if (['completed', 'partial', 'failed'].includes(status)) return status;
  if (['PASS', 'FAIL', 'NOT_APPLICABLE'].includes(status) && complete === true) return 'completed';
  return 'partial';
}

export function buildReceipt({
  root,
  base,
  baseSha,
  files,
  added,
  indexWorktreeMismatch,
  modeOnly,
  deleted,
  unmerged,
  unreadable,
  groundBinary
}) {
  const ignorePatterns = groundIgnorePatterns(root);
  const packageRoots = collapsePackageRoots(
    new Set(
      files
        .filter(
          (file) =>
            !deleted.has(file) &&
            !indexWorktreeMismatch.has(file) &&
            !modeOnly.has(file) &&
            !unmerged.has(file) &&
            !unreadable.has(file) &&
            !generatedSource(file)
        )
        .map((file) => findPackageRoot(root, file))
        .filter(Boolean)
    )
  );
  const changedSet = new Set(files);
  if (process.env.GROUND_REVIEW_DEBUG) console.error(JSON.stringify({ debug: 'roots', root, files, packageRoots })); // TEMPORARY
  const targets = packageRoots.map((path) => {
    const requiresCompletionEvidence = exceedsGroundScanLimit(resolve(root, path));
    const result = parseGroundJson(
      run(groundBinary, ['diff', path, '--base', baseSha, '--checks', CHECKS.join(',')], root, { groundOutcome: true })
    );
    const duplicateCompletion = result.check_coverage?.duplicates;
    if (process.env.GROUND_REVIEW_DEBUG) { // TEMPORARY
      console.error(JSON.stringify({ debug: 'target', root, path, files, canonicalRoot: canonicalPath(root),
        reported: (result.check_coverage?.duplicates?.analyzed_changed_files ?? []).map((file) => [file, receiptPath(root, file)]) }, null, 1));
    }
    let duplicateStatus = normalizeCheckCompletion(duplicateCompletion);
    const orphanCompletion = result.check_coverage?.orphans;
    let orphanStatus = normalizeCheckCompletion(orphanCompletion);
    const completionDiagnostics = [];
    const knownOutcomes = ['CLEAN', 'FINDINGS', 'INCOMPLETE', 'NOT_APPLICABLE'];
    const knownVerification = ['PASS', 'FAIL', 'NOT_APPLICABLE', 'TIMEOUT', 'UNSUPPORTED'];
    const unknownOutcome = result.outcome !== undefined && !knownOutcomes.includes(result.outcome);
    const unknownVerification = result.verification_status !== undefined && !knownVerification.includes(result.verification_status);
    const incomplete = result.outcome === 'INCOMPLETE' || ['TIMEOUT', 'UNSUPPORTED'].includes(result.verification_status);
    if (unknownOutcome || unknownVerification) completionDiagnostics.push('unknown_native_completion_contract');
    if (incomplete && duplicateStatus === 'completed' && orphanStatus === 'completed') {
      completionDiagnostics.push('native_incomplete_contradicts_check_completion');
    }
    if (result.outcome === 'CLEAN' && result.verification_status !== undefined && result.verification_status !== 'PASS') {
      completionDiagnostics.push('native_clean_contradicts_verification_status');
    }
    if (completionDiagnostics.length > 0) {
      if (duplicateStatus === 'completed') duplicateStatus = 'partial';
      if (orphanStatus === 'completed') orphanStatus = 'partial';
    }
    const duplicateReportedFiles = Array.isArray(duplicateCompletion?.analyzed_changed_files)
      ? duplicateCompletion.analyzed_changed_files
      : requiresCompletionEvidence
        ? []
        : (result.changed_file_list ?? []);
    const reportedAnalyzedChangedFiles = [
      ...new Set(
        duplicateReportedFiles
          .map((file) => receiptPath(root, file))
          .filter(
            (file) =>
              changedSet.has(file) &&
              file.startsWith(`${path}/`) &&
              !deleted.has(file) &&
              !indexWorktreeMismatch.has(file) &&
              !modeOnly.has(file) &&
              !unmerged.has(file) &&
              !unreadable.has(file) &&
              !generatedSource(file)
          )
      )
    ];
    const analyzedChangedFiles = reportedAnalyzedChangedFiles;
    const completionExclusions = Array.isArray(duplicateCompletion?.excluded_changed_files)
      ? duplicateCompletion.excluded_changed_files.map((exclusion) => ({
          ...exclusion,
          path: receiptPath(root, exclusion.path)
        }))
      : requiresCompletionEvidence
        ? files
            .filter(
              (file) =>
                file.startsWith(`${path}/`) &&
                supportedSource(file) &&
                !generatedSource(file) &&
                !deleted.has(file) &&
                !indexWorktreeMismatch.has(file) &&
                !modeOnly.has(file) &&
                !unmerged.has(file) &&
                !unreadable.has(file)
            )
            .map((file) => ({ path: file, reason: 'ground_completion_evidence_missing' }))
        : [];
    const analyzedPathSet = new Set(analyzedChangedFiles);
    const orphanAnalyzedFiles = Array.isArray(orphanCompletion?.analyzed_changed_files)
      ? [
          ...new Set(
            orphanCompletion.analyzed_changed_files
              .map((file) => receiptPath(root, file))
              .filter((file) => changedSet.has(file) && file.startsWith(`${path}/`))
          )
        ]
      : analyzedChangedFiles.filter(
          (file) => added.has(file) && !groundPolicyIgnored(root, path, file, ignorePatterns)
        );
    const orphanExcludedFiles = Array.isArray(orphanCompletion?.excluded_changed_files)
      ? orphanCompletion.excluded_changed_files.map((exclusion) => ({
          ...exclusion,
          path: receiptPath(root, exclusion.path)
        }))
      : analyzedChangedFiles
          .filter((file) => !orphanAnalyzedFiles.includes(file))
          .map((file) => ({
            path: file,
            reason: added.has(file)
              ? 'ground_policy_exclusion'
              : 'existing_file_not_checked_for_orphans'
          }));
    const orphanAnalyzedSet = new Set(orphanAnalyzedFiles);
    return {
      path,
      package_name: packageName(root, path),
      native_outcome: result.outcome ?? null,
      native_verification_status: result.verification_status ?? null,
      coverage: {
        completion_diagnostics: completionDiagnostics,
        discovered_changed_files: files.filter((file) => file.startsWith(`${path}/`)).length,
        analyzable_changed_files: analyzedChangedFiles.length,
        analyzed_changed_files: analyzedChangedFiles,
        checks: {
          duplicates: {
            status: duplicateStatus,
            analyzable_changed_files: analyzedChangedFiles.length,
            analyzed_changed_files: analyzedChangedFiles,
            excluded_changed_files: []
          },
          orphans: {
            status: orphanStatus,
            analyzable_changed_files: orphanAnalyzedFiles.length,
            analyzed_changed_files: orphanAnalyzedFiles,
            excluded_changed_files: orphanExcludedFiles
          }
        },
        excluded_changed_files: [
          ...(result.excluded_changed_files ?? []).map((exclusion) => ({
            ...exclusion,
            path: receiptPath(root, exclusion.path)
          })),
          ...completionExclusions
        ]
      },
      findings: (result.new_issues ?? [])
        .map((finding) => normalizeFinding(root, finding))
        .filter((finding) =>
          findingPaths(finding).some((file) =>
            finding.type === 'orphan_module'
              ? orphanAnalyzedSet.has(file)
              : analyzedPathSet.has(file)
          )
        )
    };
  });

  const analyzedSet = new Set(targets.flatMap((target) => target.coverage.analyzed_changed_files));
  for (const target of targets) {
    const prefix = `${target.path}/`;
    target.coverage.excluded_changed_files = target.coverage.excluded_changed_files.filter(
      (exclusion) =>
        changedSet.has(exclusion.path) &&
        !analyzedSet.has(exclusion.path) &&
        exclusion.path.startsWith(prefix)
    );
  }

  const coveredPrefixes = packageRoots.map((path) => `${path}/`);
  const outsideTargets = files
    .filter(
      (file) =>
        deleted.has(file) ||
        indexWorktreeMismatch.has(file) ||
        modeOnly.has(file) ||
        unmerged.has(file) ||
        unreadable.has(file) ||
        generatedSource(file) ||
        !coveredPrefixes.some((prefix) => file.startsWith(prefix))
    )
    .map((path) => ({
      path,
      reason: unmerged.has(path)
        ? 'unmerged_file'
        : indexWorktreeMismatch.has(path)
          ? 'index_worktree_mismatch'
          : modeOnly.has(path)
            ? 'mode_only_change'
            : deleted.has(path)
              ? 'deleted_file'
              : unreadable.has(path)
                ? 'unreadable_file'
                : generatedSource(path)
                  ? 'generated_file'
                  : supportedSource(path)
                    ? 'outside_package_source'
                    : 'unsupported_extension'
    }));
  for (const exclusion of outsideTargets) {
    const target = targets.find(({ path }) => exclusion.path.startsWith(`${path}/`));
    if (target) {
      target.coverage.excluded_changed_files = [
        ...new Map(
          [...target.coverage.excluded_changed_files, exclusion].map((entry) => [entry.path, entry])
        ).values()
      ];
    }
  }
  const targetExclusions = targets.flatMap((target) => target.coverage.excluded_changed_files);
  const accountedPaths = new Set([
    ...analyzedSet,
    ...targetExclusions.map((exclusion) => exclusion.path),
    ...outsideTargets.map((exclusion) => exclusion.path)
  ]);
  const unmatchedTargetFiles = files
    .filter(
      (file) =>
        !deleted.has(file) &&
        !indexWorktreeMismatch.has(file) &&
        !modeOnly.has(file) &&
        !unmerged.has(file) &&
        !unreadable.has(file) &&
        !generatedSource(file) &&
        coveredPrefixes.some((prefix) => file.startsWith(prefix)) &&
        !accountedPaths.has(file)
    )
    .map((path) => ({
      path,
      reason: supportedSource(path) ? 'ground_path_mismatch' : 'unsupported_extension'
    }));
  for (const exclusion of unmatchedTargetFiles) {
    const target = targets.find(({ path }) => exclusion.path.startsWith(`${path}/`));
    target?.coverage.excluded_changed_files.push(exclusion);
  }
  const finalTargetExclusions = targets.flatMap((target) => target.coverage.excluded_changed_files);
  for (const target of targets) {
    const sourceExclusions = target.coverage.excluded_changed_files.filter((exclusion) =>
      supportedSource(exclusion.path)
    );
    target.coverage.checks.duplicates.excluded_changed_files = sourceExclusions;
    target.coverage.checks.orphans.excluded_changed_files = [
      ...new Map(
        [...target.coverage.checks.orphans.excluded_changed_files, ...sourceExclusions].map(
          (exclusion) => [exclusion.path, exclusion]
        )
      ).values()
    ];
  }
  const excluded = [
    ...new Map(
      [...finalTargetExclusions, ...outsideTargets]
        .filter((exclusion) => !analyzedSet.has(exclusion.path))
        .map((exclusion) => [exclusion.path, exclusion])
    ).values()
  ];
  const findings = targets.flatMap((target) =>
    target.findings.map((finding) => ({ ...finding, target: target.path }))
  );
  const analyzable = analyzedSet.size;
  const checkCoverage = {
    duplicates: {
      status: targets.some((target) => target.coverage.checks.duplicates.status === 'failed')
        ? 'failed'
        : targets.every((target) => target.coverage.checks.duplicates.status === 'completed')
          ? 'completed'
          : 'partial',
      analyzable_changed_files: analyzable,
      analyzed_changed_files: [...analyzedSet],
      excluded_changed_files: excluded.filter((exclusion) => supportedSource(exclusion.path))
    },
    orphans: {
      status: targets.some((target) => target.coverage.checks.orphans.status === 'failed')
        ? 'failed'
        : targets.every((target) => target.coverage.checks.orphans.status === 'completed')
          ? 'completed'
          : 'partial',
      analyzable_changed_files: targets.reduce(
        (count, target) => count + target.coverage.checks.orphans.analyzable_changed_files,
        0
      ),
      analyzed_changed_files: targets.flatMap(
        (target) => target.coverage.checks.orphans.analyzed_changed_files
      ),
      excluded_changed_files: [
        ...new Map(
          [
            ...targets.flatMap((target) => target.coverage.checks.orphans.excluded_changed_files),
            ...excluded.filter((exclusion) => supportedSource(exclusion.path))
          ].map((exclusion) => [exclusion.path, exclusion])
        ).values()
      ]
    }
  };
  const checksComplete = Object.values(checkCoverage).every(
    (coverage) => coverage.status === 'completed'
  );

  return {
    schema_version: 'ground-review-receipt.v1',
    generated_at: new Date().toISOString(),
    mode: 'advisory',
    base,
    base_sha: baseSha,
    checks: CHECKS,
    changed_files: files,
    targets,
    coverage: {
      discovered_changed_files: files.length,
      analyzable_changed_files: analyzable,
      checks: checkCoverage,
      excluded_changed_files: excluded
    },
    findings,
    status:
      findings.length > 0
        ? 'findings'
        : analyzable === 0
          ? 'no_analyzable_files'
          : checksComplete
            ? 'clear'
            : 'partial'
  };
}

export function formatMarkdown(receipt) {
  const safe = (value) =>
    String(value).replace(/[\u0000-\u001f\u007f]/g, (character) =>
      JSON.stringify(character).slice(1, -1)
    );
  const lines = [
    '# Ground Review Receipt',
    '',
    `- Mode: ${receipt.mode}`,
    `- Base: ${receipt.base}`,
    `- Status: ${receipt.status}`,
    `- Changed files: ${receipt.coverage.discovered_changed_files}`,
    `- Analyzable files: ${receipt.coverage.analyzable_changed_files}`,
    `- Excluded files: ${receipt.coverage.excluded_changed_files.length}`,
    `- Findings: ${receipt.findings.length}`
  ];
  if (receipt.coverage.checks) {
    lines.push(
      `- Duplicate-check coverage: ${receipt.coverage.checks.duplicates.analyzable_changed_files} file(s)`,
      `- Duplicate-check status: ${receipt.coverage.checks.duplicates.status}`,
      `- Orphan-check coverage: ${receipt.coverage.checks.orphans.analyzable_changed_files} new file(s)`,
      `- Orphan-check status: ${receipt.coverage.checks.orphans.status}`
    );
  }
  if (receipt.targets.length > 0) {
    lines.push('', '## Targets', '');
    for (const target of receipt.targets) {
      lines.push(
        `- ${safe(target.path)}${target.package_name ? ` (${safe(target.package_name)})` : ''}: ${target.coverage.analyzable_changed_files} analyzable, ${target.findings.length} finding(s)`
      );
    }
  }
  if (receipt.coverage.excluded_changed_files.length > 0) {
    lines.push('', '## Coverage exclusions', '');
    for (const exclusion of receipt.coverage.excluded_changed_files) {
      lines.push(`- ${safe(exclusion.path)}: ${exclusion.reason}`);
    }
  }
  if (receipt.findings.length > 0) {
    lines.push('', '## Findings', '');
    for (const finding of receipt.findings) {
      const { target, type, path, files, ...evidence } = finding;
      lines.push(`- ${type ?? 'finding'}${target ? ` in ${safe(target)}` : ''}`);
      if (path) lines.push(`  - Path: ${safe(path)}`);
      if (Array.isArray(files) && files.length > 0) {
        lines.push(`  - Files: ${files.map(safe).join(', ')}`);
      }
      if (Object.keys(evidence).length > 0) {
        lines.push(`  - Evidence: ${JSON.stringify(evidence)}`);
      }
    }
  }
  lines.push('', '_Advisory evidence only; findings do not block promotion during calibration._');
  return `${lines.join('\n')}\n`;
}

function usage() {
  console.log(
    `Usage: node scripts/ground-review.mjs [--base <git-ref>] [--format json|markdown]\n\nEmits an advisory Ground receipt for changed package source.`
  );
}

function main() {
  try {
    const options = parseArgs(process.argv);
    if (options.help) return usage();
    const root = process.cwd();
    const baseSha = run('git', ['merge-base', options.base, 'HEAD'], root).trim();
    if (!baseSha) throw new Error(`No merge base found for ${options.base} and HEAD.`);
    const files = changedFiles(root, baseSha);
    const added = addedFiles(root, baseSha, files);
    const indexWorktreeMismatch = indexWorktreeMismatchFiles(root);
    const modeOnly = modeOnlyFiles(root, baseSha);
    const deleted = deletedFiles(root, baseSha);
    const unmerged = unmergedFiles(root);
    const unreadable = unreadableFiles(root, files, deleted);
    const receipt = buildReceipt({
      root,
      base: options.base,
      baseSha,
      files,
      added,
      indexWorktreeMismatch,
      modeOnly,
      deleted,
      unmerged,
      unreadable,
      groundBinary: resolveGroundBinary(root)
    });
    console.log(
      options.format === 'json' ? JSON.stringify(receipt, null, 2) : formatMarkdown(receipt)
    );
  } catch (error) {
    console.error(
      `Ground review failed: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
