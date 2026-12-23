#!/usr/bin/env node
// Compares the Blood build with the Rust Ground on real file pairs.
//   node tools/compare-oracle.mjs <rust ground> <blood ground> <source root> [pair count]
// For each pair: `compare` with each engine, then the evidence record and the printed text must
// be equal (ids and times left out). Then each engine makes the claim from the evidence of the
// other engine. A claim that the Rust engine also refuses as stale from its own evidence, on files
// that did not change, is counted apart: that is a defect of the Rust engine (it reads its own
// numbers back one step off), not a difference of the port. Then `count uses` for symbols from
// the files, on a directory or on one file: the printed text and the record must be equal, and
// each engine must give the same dead-code decision from the record of the other engine. Then
// `check connections` for modules from the files, with the same checks and the orphan claim.
// Then `check environment-safety`, `suggest`, `find dead-code` and `find dead-exports`: the same
// printed text and exit code.
// Then `find duplicates` on the source root with three sets of options, and
// `find duplicate-functions` with four.
// Then `analyze`, `find orphans`, the style and pattern checks and `doctor` on the directories of
// the source root. The MCP server has its own tool: tools/compare-mcp.mjs.
// Exit 1 on a difference.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, statSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, dirname } from 'node:path';

const [rust, blood, root, countArg] = process.argv.slice(2);
if (!rust || !blood || !root) {
  console.error('usage: compare-oracle.mjs <rust ground> <blood ground> <source root> [pair count]');
  process.exit(2);
}
const count = Number(countArg ?? 200);
const wanted = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.rs', '.py', '.md', '.css', '.json', '.svelte']);
const skip = new Set(['node_modules', '.git', 'target', 'dist', 'build', '.svelte-kit', 'vendor', '.blood']);

function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const path = join(dir, name);
    const st = statSync(path, { throwIfNoEntry: false });
    if (!st) continue;
    if (st.isDirectory()) walk(path, out);
    else if (wanted.has(extname(name)) && st.size < 200_000) out.push(path);
  }
}
const files = [];
walk(root, files);
files.sort();

const work = mkdtempSync(join(tmpdir(), 'ground-compare-'));
const pairs = [];
// A file and the next file with the same extension.
const byExt = new Map();
for (const f of files) {
  const e = extname(f);
  if (!byExt.has(e)) byExt.set(e, []);
  byExt.get(e).push(f);
}
for (const list of byExt.values()) {
  const step = Math.max(1, Math.floor(list.length / Math.ceil(count / byExt.size)));
  for (let i = 0; i + 1 < list.length; i += step) pairs.push([list[i], list[i + 1]]);
}
// A file and an edited copy of it: these are near the claim threshold.
let n = 0;
for (const f of files) {
  if (n >= count / 4) break;
  if (!['.ts', '.js', '.rs', '.py'].includes(extname(f))) continue;
  const text = readFileSync(f, 'utf8');
  const lines = text.split('\n');
  if (lines.length < 8) continue;
  const edited = lines.map((l, i) => (i % 7 === 3 ? l.replace(/[a-z]{4,}/, 'renamed') : l));
  if (n % 3 === 0) edited.splice(2, 2);
  const copy = join(work, `copy${n}${extname(f)}`);
  writeFileSync(copy, n % 5 === 0 ? edited.join('\r\n') : edited.join('\n'));
  pairs.push([f, copy]);
  n += 1;
}
// Edge cases.
const empty = join(work, 'empty.ts');
writeFileSync(empty, '');
const blank = join(work, 'blank.ts');
writeFileSync(blank, '\n\n  \n');
const noext = join(work, 'noext');
writeFileSync(noext, 'alpha beta\ngamma\u00a0delta\n');
pairs.push([empty, empty], [empty, blank], [noext, noext], [noext, empty], [files[0], files[0]]);

function run(bin, db, args) {
  const r = spawnSync(bin, ['--db', db, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
function record(db, a, b) {
  const row = execFileSync('sqlite3', [db, `select evidence_json, computed_at from similarity_evidence where file_a = '${a.replaceAll("'", "''")}' and file_b = '${b.replaceAll("'", "''")}' order by computed_at desc limit 1`], { encoding: 'utf8' }).trim();
  if (!row) return null;
  const cut = row.lastIndexOf('|');
  const json = JSON.parse(row.slice(0, cut));
  return { raw: row.slice(0, cut), json, column: row.slice(cut + 1) };
}
const scrub = (s) => s.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>');
const shape = (raw) => raw.replace(/"id":"[^"]*"/, '"id":"<id>"').replace(/"computed_at":"[^"]*"/, '"computed_at":"<t>"');

let bad = 0;
let done = 0;
let claims = 0;
let rustStale = 0;
const rustDb = join(work, 'rust.db');
const bloodDb = join(work, 'blood.db');
for (const [a, b] of pairs) {
  const r = run(rust, rustDb, ['compare', a, b]);
  const k = run(blood, bloodDb, ['compare', a, b]);
  done += 1;
  const fail = (what, x, y) => {
    bad += 1;
    console.log(`DIFFERENT ${what}\n  ${a}\n  ${b}\n  rust:  ${JSON.stringify(x)}\n  blood: ${JSON.stringify(y)}`);
  };
  if (r.code !== k.code) { fail('exit code', r.code, k.code); continue; }
  if (scrub(r.out) !== scrub(k.out)) { fail('printed text', scrub(r.out), scrub(k.out)); continue; }
  if (r.code !== 0) {
    if (r.err !== k.err) fail('error text', r.err, k.err);
    continue;
  }
  const rr = record(rustDb, a, b);
  const kr = record(bloodDb, a, b);
  if (!rr || !kr) { fail('record missing', !!rr, !!kr); continue; }
  if (shape(rr.raw) !== shape(kr.raw)) { fail('evidence record', shape(rr.raw), shape(kr.raw)); continue; }
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(kr.json.computed_at) || !kr.column.endsWith('+00:00')) {
    fail('time format', rr.column, kr.column);
    continue;
  }
  // Each engine decides the claim from the evidence that the other engine wrote.
  const c1 = run(rust, bloodDb, ['claim', 'duplicate', a, b, 'compare tool']);
  const c2 = run(blood, rustDb, ['claim', 'duplicate', a, b, 'compare tool']);
  claims += 1;
  if (c1.code !== c2.code || scrub(c1.out) !== scrub(c2.out)) {
    const own = run(rust, rustDb, ['claim', 'duplicate', a, b, 'compare tool']);
    if (own.out.includes('Evidence is stale') && c1.out.includes('Evidence is stale')) rustStale += 1;
    else fail('claim across engines', [c1.code, scrub(c1.out)], [c2.code, scrub(c2.out)]);
  }
  // The Blood engine must accept its own evidence when the files did not change.
  const self = run(blood, bloodDb, ['claim', 'duplicate', a, b, 'compare tool']);
  const want = kr.json.similarity >= 0.8 ? 0 : 1;
  if (self.code !== want || self.out.includes('Evidence is stale')) fail('blood claim from its own evidence', want, [self.code, scrub(self.out)]);
}
// Use counts: a symbol from a file, searched in the directory of the file or in the file.
function usageRecord(db, symbol) {
  const raw = execFileSync('sqlite3', [db, `select evidence_json from usage_evidence where symbol = '${symbol.replaceAll("'", "''")}' order by computed_at desc limit 1`], { encoding: 'utf8', maxBuffer: 1 << 28 }).trim();
  return raw || null;
}
const common = ['type', 'string', 'Error', 'self', 'import', 'T', 'zz_no_such_symbol'];
const searches = [];
const stride = Math.max(1, Math.floor(files.length / count));
for (let i = 0; i < files.length && searches.length < count; i += stride) {
  const f = files[i];
  const words = readFileSync(f, 'utf8').match(/[A-Za-z_$][A-Za-z0-9_$]{2,}/g) ?? [];
  const k = searches.length;
  const symbol = k % 6 === 5 || words.length === 0 ? common[k % common.length] : words[(k * 37) % words.length];
  searches.push([symbol, k % 4 === 0 ? f : dirname(f)]);
}
let counted = 0;
let deadClaims = 0;
for (const [symbol, path] of searches) {
  const r = run(rust, rustDb, ['count', 'uses', symbol, path]);
  const k = run(blood, bloodDb, ['count', 'uses', symbol, path]);
  counted += 1;
  const fail = (what, x, y) => {
    bad += 1;
    console.log(`DIFFERENT ${what}\n  count uses ${symbol} ${path}\n  rust:  ${JSON.stringify(x).slice(0, 2000)}\n  blood: ${JSON.stringify(y).slice(0, 2000)}`);
  };
  if (r.code !== k.code) { fail('exit code', [r.code, r.err], [k.code, k.err]); continue; }
  if (scrub(r.out) !== scrub(k.out)) { fail('printed text', scrub(r.out), scrub(k.out)); continue; }
  if (r.code !== 0) {
    if (r.err !== k.err) fail('error text', r.err, k.err);
    continue;
  }
  const rr = usageRecord(rustDb, symbol);
  const kr = usageRecord(bloodDb, symbol);
  if (!rr || !kr) { fail('record missing', !!rr, !!kr); continue; }
  if (shape(rr) !== shape(kr)) { fail('usage record', shape(rr), shape(kr)); continue; }
  const c1 = run(rust, bloodDb, ['claim', 'dead-code', symbol, 'compare tool']);
  const c2 = run(blood, rustDb, ['claim', 'dead-code', symbol, 'compare tool']);
  deadClaims += 1;
  if (c1.code !== c2.code || scrub(c1.out) !== scrub(c2.out)) fail('dead-code claim across engines', [c1.code, scrub(c1.out)], [c2.code, scrub(c2.out)]);
}
// Connections: a module, then the orphan claim with the path as given and with the resolved path
// (the registry holds the resolved path, so the two forms can give different answers).
const moduleExts = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.svelte', '.rs', '.py']);
const moduleFiles = files.filter((f) => moduleExts.has(extname(f)));
const modules = [];
const moduleStride = Math.max(1, Math.floor(moduleFiles.length / count));
for (let i = 0; i < moduleFiles.length && modules.length < count; i += moduleStride) modules.push(moduleFiles[i]);
modules.push(join(root, 'no-such-module.ts'), root);
function connectivityRecord(db) {
  const raw = execFileSync('sqlite3', [db, 'select module_path, is_connected, incoming_connections, outgoing_connections, evidence_json from connectivity_evidence order by computed_at desc limit 1'], { encoding: 'utf8', maxBuffer: 1 << 28 }).trim();
  return raw || null;
}
let checked = 0;
let orphanClaims = 0;
for (const module of modules) {
  const r = run(rust, rustDb, ['check', 'connections', module]);
  const k = run(blood, bloodDb, ['check', 'connections', module]);
  checked += 1;
  const fail = (what, x, y) => {
    bad += 1;
    console.log(`DIFFERENT ${what}\n  check connections ${module}\n  rust:  ${JSON.stringify(x).slice(0, 2000)}\n  blood: ${JSON.stringify(y).slice(0, 2000)}`);
  };
  if (r.code !== k.code) { fail('exit code', [r.code, r.err], [k.code, k.err]); continue; }
  if (scrub(r.out) !== scrub(k.out)) { fail('printed text', scrub(r.out), scrub(k.out)); continue; }
  if (r.code !== 0) {
    if (r.err !== k.err) fail('error text', r.err, k.err);
    continue;
  }
  const rr = connectivityRecord(rustDb);
  const kr = connectivityRecord(bloodDb);
  if (!rr || !kr) { fail('record missing', !!rr, !!kr); continue; }
  if (shape(rr) !== shape(kr)) { fail('connectivity record', shape(rr), shape(kr)); continue; }
  for (const path of new Set([module, realpathSync(module)])) {
    const c1 = run(rust, bloodDb, ['claim', 'orphan', path, 'compare tool']);
    const c2 = run(blood, rustDb, ['claim', 'orphan', path, 'compare tool']);
    orphanClaims += 1;
    if (c1.code !== c2.code || scrub(c1.out) !== scrub(c2.out)) fail('orphan claim across engines', [c1.code, scrub(c1.out)], [c2.code, scrub(c2.out)]);
  }
}
// Commands that print and keep no claim: the exit code and the two output streams must be equal.
let plain = 0;
const same = (args) => {
  const r = run(rust, rustDb, args);
  const k = run(blood, bloodDb, args);
  plain += 1;
  if (r.code !== k.code || scrub(r.out) !== scrub(k.out) || r.err !== k.err) {
    bad += 1;
    console.log(`DIFFERENT ${args.join(' ')}\n  rust:  ${JSON.stringify([r.code, scrub(r.out), r.err]).slice(0, 2000)}\n  blood: ${JSON.stringify([k.code, scrub(k.out), k.err]).slice(0, 2000)}`);
  }
};
for (const module of modules) {
  if (['.ts', '.tsx', '.js', '.jsx', '.mjs'].includes(extname(module))) same(['check', 'environment-safety', module]);
}
for (const [a, b] of pairs.slice(0, Math.ceil(count / 4))) {
  same(['suggest', a, b]);
  same(['find', 'dead-code', 'handleRequest', a]);
}
same(['find', 'dead-code', 'noSuchSymbolInTheTree', dirname(modules[0] ?? root)]);
// `find dead-exports` for each eighth module: once with its directory as the scope, once with the source root.
for (let i = 0; i < modules.length; i += 8) {
  same(['find', 'dead-exports', modules[i], '--scope', dirname(modules[i])]);
  same(['find', 'dead-exports', modules[i], '--scope', root]);
}
// `find duplicates`: the Rust engine lists equal similarities in a random order, so the findings
// are compared as a sorted list. The similarity records of the two registries must be equal.
const findings = (text) => {
  const lines = text.split('\n');
  const head = [];
  const items = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^\d+\. ([\d.]+)% similar$/.exec(lines[i]);
    if (m) { items.push(`${m[1]} ${lines[i + 1]}`); i += 2; } else head.push(lines[i]);
  }
  const order = items.map((x) => Number(x.split(' ')[0]));
  return JSON.stringify([head, items.sort(), order.every((v, i) => i === 0 || order[i - 1] >= v)]);
};
// No registry file is made when there is no pair to compare.
const pairRows = (db) => (statSync(db, { throwIfNoEntry: false }) ? execFileSync('sqlite3', [db, "select file_a || '|' || file_b || '|' || similarity from similarity_evidence order by 1"], { encoding: 'utf8', maxBuffer: 1 << 28 }) : '');
let duplicateRuns = 0;
for (const options of [[], ['--smart', '--threshold', '0.6'], ['--extensions', 'ts,md', '--max-files', '60']]) {
  const rdb = join(work, `dr${duplicateRuns}.db`);
  const kdb = join(work, `dk${duplicateRuns}.db`);
  const r = run(rust, rdb, ['find', 'duplicates', root, ...options]);
  const k = run(blood, kdb, ['find', 'duplicates', root, ...options]);
  duplicateRuns += 1;
  if (r.code !== k.code || findings(r.out) !== findings(k.out) || r.err !== k.err || pairRows(rdb) !== pairRows(kdb)) {
    bad += 1;
    console.log(`DIFFERENT find duplicates ${options.join(' ')}\n  rust:  ${r.code} ${findings(r.out).slice(0, 1500)}\n  blood: ${k.code} ${findings(k.out).slice(0, 1500)}`);
  }
}
// `find duplicate-functions`: the Rust engine lists the functions and their files in a random
// order, so each function is compared as one line with its files sorted.
const functionFindings = (text) => {
  const head = [];
  const items = [];
  for (const part of text.split('\n\n')) {
    if (/^\d+\. Function /.test(part)) {
      const lines = part.split('\n');
      items.push(`${lines[0].replace(/^\d+\. /, '')}|${lines.slice(1).sort().join('|')}`);
    } else head.push(part);
  }
  return JSON.stringify([head, items.sort()]);
};
let functionRuns = 0;
for (const options of [[], ['--threshold', '0.6', '--min-lines', '4'], ['--exclude-tests', '--max-files', '60'], ['--threshold', '2']]) {
  const r = run(rust, join(work, 'fr.db'), ['find', 'duplicate-functions', root, ...options]);
  const k = run(blood, join(work, 'fk.db'), ['find', 'duplicate-functions', root, ...options]);
  functionRuns += 1;
  if (r.code !== k.code || functionFindings(r.out) !== functionFindings(k.out) || r.err.split('\n')[0] !== k.err.split('\n')[0]) {
    bad += 1;
    console.log(`DIFFERENT find duplicate-functions ${options.join(' ')}\n  rust:  ${r.code} ${functionFindings(r.out).slice(0, 1500)} ${r.err}\n  blood: ${k.code} ${functionFindings(k.out).slice(0, 1500)} ${k.err}`);
  }
}
// The commands of the later slices, on the directories of the source root: the exit code and
// the standard output must be equal. Times and the build identity are left out. `find patterns`
// lists equal counts in the order of a hash map in the Rust engine: the patterns are compared
// as a sorted list, and the counts in the order given.
const later = readdirSync(root).filter((n) => !skip.has(n) && statSync(join(root, n), { throwIfNoEntry: false })?.isDirectory()).sort().slice(0, Math.max(2, Math.ceil(count / 20))).map((n) => join(root, n));
const noTime = (text) => text.replace(/"(elapsed_ms|build_time_ms|query_time_ms)": \d+/g, '"$1": 0');
const noBuild = (text) => text.split('\n').filter((l) => !l.includes('"engine"')).join('\n').replace(/"source_sha": "[^"]*"/, '"source_sha": X');
const mined = (text) => {
  try {
    const o = JSON.parse(text.slice(text.indexOf('\n{')));
    return JSON.stringify([text.split('\n')[0], o.files_analyzed, o.discovered_patterns.map((x) => x.occurrences), o.discovered_patterns.map((x) => JSON.stringify(x)).sort(), o.value_clusters.map((x) => x.total_occurrences)]);
  } catch { return text; }
};
let laterRuns = 0;
const sameOut = (args, norm) => {
  const r = run(rust, join(work, 'lr.db'), args);
  const k = run(blood, join(work, 'lk.db'), args);
  laterRuns += 1;
  if (r.code !== k.code || norm(r.out) !== norm(k.out)) {
    bad += 1;
    console.log(`DIFFERENT ${args.join(' ')}\n  rust:  ${r.code} ${norm(r.out).slice(0, 1500)}\n  blood: ${k.code} ${norm(k.out).slice(0, 1500)}`);
  }
};
for (const dir of later) {
  sameOut(['analyze', dir], noTime);
  sameOut(['find', 'orphans', dir], noTime);
  for (const check of ['specificity', 'animations', 'drift', 'adoption-ratio']) sameOut(['find', check, dir, '--format', 'json'], noTime);
  sameOut(['find', 'patterns', dir, '--format', 'json'], mined);
  sameOut(['doctor', dir, '--json'], noBuild);
}
rmSync(work, { recursive: true, force: true });
console.log(`${laterRuns} runs of the later commands, ${functionRuns} function searches, ${duplicateRuns} duplicate searches, ${plain} other commands, ${done} pairs compared, ${claims} claims across engines, ${counted} use counts, ${deadClaims} dead-code claims across engines, ${checked} connection checks, ${orphanClaims} orphan claims across engines, ${bad} different, ${rustStale} refused as stale by the Rust engine alone`);
process.exit(bad === 0 ? 0 : 1);
