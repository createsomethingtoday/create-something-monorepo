#!/usr/bin/env node
// Compares the Blood `ground-mcp` with the Rust `ground-mcp`: each session with `--no-cache` (all
// of each answer) and with the cache (all but the cache counts, which each build counts its way).
//   node tools/compare-mcp.mjs <rust ground-mcp> <blood ground-mcp> <source root> [directory count]
// It sends the same JSON-RPC lines to each server, with the source root as the working
// directory, and compares the answers line by line. Ids, times and durations are left out.
// Lists that the Rust server gives in the order of a hash map are compared sorted: the
// categories of `ground_adoption_ratio`, the files of `ground_query_dead`, equal confidences of
// `ground_suggest_pattern`, equal counts of `ground_mine_patterns` and `ground_desire_paths`.
// The desire path logs of the two servers must hold the same records.
// One known difference is not sent: the text of a parse error for a line that is not JSON.
// Exit 1 on a difference.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, rmSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, relative } from 'node:path';

const [rustArg, bloodArg, rootArg, countArg] = process.argv.slice(2);
if (!rustArg || !bloodArg || !rootArg) {
  console.error('usage: compare-mcp.mjs <rust ground-mcp> <blood ground-mcp> <source root> [directory count]');
  process.exit(2);
}
const rust = realpathSync(rustArg);
const blood = realpathSync(bloodArg);
const root = realpathSync(rootArg);
const work = realpathSync(mkdtempSync(join(tmpdir(), 'ground-mcp-compare-')));
const skip = new Set(['node_modules', '.git', 'target', 'dist', 'build', '.svelte-kit', 'vendor', '.blood']);

// The directories of the source root, and some files of each kind below them.
const dirs = readdirSync(root).filter((n) => !skip.has(n) && !n.startsWith('.') && statSync(join(root, n), { throwIfNoEntry: false })?.isDirectory()).sort().slice(0, Number(countArg ?? 4));
const files = { code: [], style: [] };
function walk(dir, depth) {
  if (depth > 6) return;
  for (const name of readdirSync(dir).sort()) {
    if (skip.has(name)) continue;
    const path = join(dir, name);
    const st = statSync(path, { throwIfNoEntry: false });
    if (!st) continue;
    if (st.isDirectory()) walk(path, depth + 1);
    else if (st.size < 200_000 && ['.ts', '.js', '.mjs'].includes(extname(name)) && files.code.length < 400) files.code.push(relative(root, path));
    else if (st.size < 200_000 && ['.svelte', '.css'].includes(extname(name)) && files.style.length < 400) files.style.push(relative(root, path));
  }
}
for (const d of dirs) walk(join(root, d), 0);
const some = (list, n) => list.filter((_, i) => i % Math.max(1, Math.floor(list.length / n)) === 0).slice(0, n);
const code = some(files.code, 12);
const style = some(files.style, 10);

// A fixture for the answers that real sources seldom give: a type-only use, an export with no
// use, an orphan, a function in two files, a pattern registry, Svelte files with shared tokens.
const fx = join(work, 'fixture');
mkdirSync(join(fx, '.ground'), { recursive: true });
mkdirSync(join(fx, 'src/legacy'), { recursive: true });
mkdirSync(join(fx, 'src/ok'), { recursive: true });
mkdirSync(join(fx, 'code'), { recursive: true });
const put = (name, text) => writeFileSync(join(fx, name), text);
put('src/legacy/a.css', '.a { color: #fff; margin: 12px; }\n');
put('src/ok/b.css', '.b { color: var(--color-fg); font-size: 14px; }\n');
put('src/ok/c.svelte', '<div/>\n<style>\n  .c { padding: 20px 4px; color: var(--color-fg); margin: var(--space-md); gap: var(--space-sm); border-radius: 6px; }\n  .d { color: red; font-size: 13px; }\n  .e { font-size: 13px; color: #fff; margin: 21px; padding: 21px; }\n</style>\n');
put('src/ok/d.svelte', '<div/>\n<style>\n  .c { color: var(--color-fg); margin: var(--space-md); gap: var(--space-sm); font-size: var(--text-body); border: var(--border-1); }\n</style>\n');
put('src/ok/e.svelte', '<div/>\n<style>\n  .c { color: var(--color-fg); margin: var(--space-md); gap: var(--space-sm); font-size: var(--text-h1); }\n</style>\n');
put('.ground/project-specific.yml', 'design_patterns:\n  ignore_paths:\n    - "**/legacy/**"\n  known_drift:\n    critical:\n      - file: ok/b.css\n        issue: old sizes\n        priority: high\ncontexts:\n  one:\n    reason: Legacy code.\n    paths: ["src/legacy/**"]\n');
put('code/a.ts', 'export interface Shape { w: number }\nexport function unusedFn() { return 1 }\nexport function shared() { return 2 }\nexport const live = 3\n');
put('code/b.ts', "import type { Shape } from './a'\nimport { live } from './a'\nexport function shared() { return 2 }\nconst s: Shape = { w: live }\nexport default s\n");
put('code/orphan.ts', 'export const lonely = 1\n');

let id = 0;
const call = (name, args) => JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: args === undefined ? { name } : { name, arguments: args } });
const sessions = {};

// The tools that record evidence, and the claims.
{
  const L = [];
  for (let i = 0; i + 1 < code.length; i += 2) L.push(call('ground_compare', { file_a: code[i], file_b: code[i + 1] }), call('ground_compare', { file_a: code[i + 1], file_b: code[i] }));
  L.push(call('ground_compare', { file_a: `${fx}/code/a.ts`, file_b: `${fx}/code/a.ts` }), call('ground_compare', { file_a: 'nope.ts', file_b: code[0] ?? 'x.ts' }), call('ground_compare', { file_a: 'x' }), call('ground_compare', {}), call('ground_compare'), call('ground_compare', { file_a: 1, file_b: 'x' }));
  for (const [symbol, path] of [['Shape', `${fx}/code`], ['unusedFn', `${fx}/code`], ['shared', `${fx}/code`], ['live', `${fx}/code`], ['nothingHere', `${fx}/code`], ['default', dirs[0]], ['Env', 'nope-dir']]) {
    L.push(call('ground_claim_dead_code', { symbol, reason: 'before the count' }), call('ground_count_uses', { symbol, search_path: path }), call('ground_count_uses', { symbol, search_path: path }), call('ground_claim_dead_code', { symbol, reason: 'after the count' }));
  }
  L.push(call('ground_count_uses', {}), call('ground_claim_dead_code', { symbol: 'x' }), call('ground_claim_dead_code', { reason: 'x' }));
  for (const module of [...code.slice(0, 6), `${fx}/code/a.ts`, `${fx}/code/b.ts`, `${fx}/code/orphan.ts`, 'nope.ts', dirs[0]]) {
    L.push(call('ground_claim_orphan', { module_path: module, reason: 'before the check' }), call('ground_check_connections', { module_path: module }), call('ground_claim_orphan', { module_path: module, reason: 'after the check' }));
  }
  L.push(call('ground_check_connections', {}), call('ground_claim_orphan', { module_path: 'x' }), call('ground_claim_orphan', { reason: 'x' }), call('ground_claim_duplicate', { file_a: 'a', file_b: 'b', reason: 'r' }));
  sessions.evidence = L;
}
// The tools with no registry.
{
  const L = [];
  L.push(call('ground_suggest_fix', { file_a: code[0] ?? 'a.ts', file_b: code[1] ?? 'b.ts', similarity: 0.91 }), call('ground_suggest_fix', { file_a: '/a.ts', file_b: '/b.ts' }), call('ground_suggest_fix', { file_a: 'a.ts' }), call('ground_suggest_fix', { file_b: 'a.ts' }));
  for (const module of code.slice(0, 4)) L.push(call('ground_find_dead_exports', { module_path: module, search_scope: module.split('/').slice(0, 2).join('/') }), call('ground_find_dead_exports', { module_path: module }));
  L.push(call('ground_find_dead_exports', { module_path: `${fx}/code/a.ts`, search_scope: `${fx}/code` }), call('ground_find_dead_exports', { module_path: 'nope.ts', search_scope: dirs[0] }), call('ground_find_dead_exports', { module_path: `${fx}/code/a.ts`, search_scope: 'nope-dir' }), call('ground_find_dead_exports', { module_path: `${fx}/code/a.ts`, search_scope: `${fx}/`, force: true }), call('ground_find_dead_exports', {}));
  const fix = (type, details) => call('ground_verify_fix', { fix_type: type, details });
  L.push(fix('duplicate_removed', { function_name: 'shared', file_a: `${fx}/code/a.ts`, file_b: `${fx}/code/b.ts` }), fix('duplicate_removed', { function_name: 'unusedFn', file_a: `${fx}/code/a.ts`, file_b: `${fx}/code/b.ts` }), fix('duplicate_removed', { function_name: 'x' }),
    fix('dead_export_removed', { export_name: 'unusedFn', module_path: `${fx}/code/a.ts` }), fix('dead_export_removed', { export_name: 'gone', module_path: `${fx}/code/a.ts` }), fix('dead_export_removed', { export_name: 'x' }), fix('dead_export_removed', { module_path: 'x' }),
    fix('orphan_connected', { module_path: `${fx}/code/orphan.ts` }), fix('orphan_connected', { module_path: `${fx}/code/a.ts` }), fix('orphan_connected', { module_path: 'nope.ts' }), fix('orphan_connected', {}),
    fix('function_extracted', { function_name: 'shared', target_module: `${fx}/code/b.ts` }), fix('function_extracted', { function_name: 'nope', target_module: `${fx}/code/b.ts` }), fix('function_extracted', { function_name: 'x' }),
    fix('other', {}), call('ground_verify_fix', { fix_type: 'other' }), call('ground_verify_fix', { details: {} }), fix('duplicate_removed', 'text'));
  for (const dir of [...dirs, fx, 'nope-dir']) {
    L.push(call('ground_find_drift', { directory: dir }), call('ground_find_drift', { directory: dir, category: 'colors' }), call('ground_find_drift', { directory: dir, category: 'spacing', below_threshold: 80 }), call('ground_find_drift', { directory: dir, below_threshold: 99.5, extensions: 'css, svelte' }), call('ground_find_drift', { directory: dir, category: 'nosuch', extensions: 'css' }));
    L.push(call('ground_adoption_ratio', { directory: dir }), call('ground_adoption_ratio', { directory: dir, worst_count: 3 }), call('ground_adoption_ratio', { directory: dir, worst_count: 0 }));
    for (const min of [1, 3, 8]) L.push(call('ground_mine_patterns', { directory: dir, min_occurrences: min }));
    L.push(call('ground_mine_patterns', { directory: dir }));
  }
  for (const file of [...style, ...['src/legacy/a.css', 'src/ok/b.css', 'src/ok/c.svelte', 'src/ok/d.svelte', 'src/ok/e.svelte', 'src/nope.css'].map((f) => `${fx}/${f}`), 'nope.svelte']) {
    L.push(call('ground_explain', { file }), call('ground_suggest_pattern', { file }), call('ground_suggest_pattern', { file, codebase_root: root }));
  }
  L.push(call('ground_suggest_pattern', {}), call('ground_explain', {}), call('ground_explain', { file: '/' }), call('ground_explain', { file: 'a.css' }), call('ground_explain', { file: '/a.css' }));
  sessions.pure = L;
}
// The symbol graph, the tools that the `ground` command shares, and the desire paths.
{
  const L = [call('ground_query_dead', {}), call('ground_build_graph', {}), call('ground_build_graph', { directory: 'nope-dir' })];
  for (const dir of [`${fx}/code`, ...dirs]) {
    L.push(call('ground_build_graph', { directory: dir }), call('ground_query_dead', {}), call('ground_query_dead', { raw: true }), call('ground_query_dead', { file: `${dir}/a.ts` }), call('ground_query_dead', { file: 'nope.ts', raw: true }));
    L.push(call('ground_analyze', { directory: dir }), call('ground_find_orphans', { directory: dir }), call('ground_find_duplicate_functions', { directory: dir }));
  }
  for (const entry of code.slice(0, 3)) L.push(call('ground_check_environment', { entry_point: entry }));
  L.push(call('ground_diff', { directory: dirs[0], base: 'HEAD' }), call('ground_analyze', {}), call('ground_nope', { password: 'p', path: 'x'.repeat(150), n: 5, o: { b: 1, a: [true, null] } }), call('refactor_code', {}), call('refactor_code', { a: 'é'.repeat(80) }), call('run_tests', 'text'), call('ground_desire_paths'), call('ground_desire_paths', { x: 1 }));
  for (let i = 0; i < 12; i += 1) L.push(call('rename_symbol', { i: String(i) }));
  L.push(call('lint_all'), call('lint_all'), call('zzz'), call('ground_desire_paths'));
  sessions.graph = L;
}
// The protocol.
sessions.protocol = ['{"jsonrpc":"2.0","id":1,"method":"initialize"}', '', '   ', '{"jsonrpc":"2.0","method":"notifications/initialized"}', '{"jsonrpc":"2.0","id":2,"method":"tools/list"}', '{"jsonrpc":"2.0","id":"s","method":"tools/list","params":[1]}\r',
  '{"jsonrpc":"2.0","id":null,"method":"prompts/list"}', '{"jsonrpc":"2.0","method":"prompts/list"}', '{"jsonrpc":"2.0","id":1e3,"method":"resources/read"}', '{"jsonrpc":"2.0","id":1.50,"method":"resources/list"}',
  '{"jsonrpc":"2.0","id":3,"method":"resources/read","params":{"uri":"ui://ground/duplicate-explorer"}}', '{"jsonrpc":"2.0","id":3,"method":"resources/read","params":{"uri":"ui://ground/nope"}}', '{"jsonrpc":"2.0","id":3,"method":"resources/read","params":{"uri":5}}',
  '{"jsonrpc":"2.0","id":4,"method":"prompts/get"}', '{"jsonrpc":"2.0","id":4,"method":"prompts/get","params":{"name":"refactor_planning"}}', '{"jsonrpc":"2.0","id":4,"method":"prompts/get","params":{"name":"workers_safety_review","arguments":{"path":"src/\\"q\\" é"}}}',
  '{"jsonrpc":"2.0","id":4,"method":"prompts/get","params":{"name":"architecture_health_score","arguments":"text"}}', '{"jsonrpc":"2.0","id":4,"method":"prompts/get","params":{"name":"nope"}}',
  '{"jsonrpc":"2.0","id":5,"method":"tools/call"}', '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":5}}', '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"arguments":{}}}', '{"jsonrpc":"1.0","id":5,"method":"ping"}', '  {"jsonrpc":"2.0","id":5,"method":"x/y"}  ',
  '{"id":3}', '{"jsonrpc":"2.0","id":3}', '{"method":"x","id":3}', '{}', '{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"ground_explain","arguments":{"file":"x.ts"}},"extra":1}', '{"jsonrpc":"2.0","id":7,"method":"zz"}'];

function serve(bin, tag, name, input, cache) {
  const dir = join(work, `${name}-${cache ? 'on' : 'off'}-${tag}`);
  mkdirSync(dir, { recursive: true });
  const r = spawnSync(bin, ['--db', join(dir, 'registry.db'), ...(cache ? [] : ['--no-cache'])], { cwd: root, input, encoding: 'utf8', maxBuffer: 1 << 28 });
  const log = existsSync(join(dir, 'desire_paths.jsonl')) ? readFileSync(join(dir, 'desire_paths.jsonl'), 'utf8') : '';
  return { out: r.stdout ?? '', code: r.status, log, dir };
}
const scrub = (text, dir) => text.split(dir).join('<DIR>')
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
  .replace(/(build_time_ms|query_time_ms|elapsed_ms)(\\?":) ?\d+/g, '$1$2 0')
  .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|\+00:00)/g, '<time>');

let bad = 0;
let answers = 0;
for (const cache of [false, true]) for (const [session, lines] of Object.entries(sessions)) {
  const name = `${session}${cache ? ' (cache)' : ''}`;
  const counts = (text) => (cache ? text.replace(/"ground_cache":\{"enabled":(true|false)[^}]*\}/g, '"ground_cache":{"enabled":$1}') : text);
  // The last line of the protocol session has no line end.
  const input = lines.join('\n') + (session === 'protocol' ? '' : '\n');
  const bloodOnlyTools = new Set(['ground_skill_check']);
  let mined = [];
  const norm = (line) => {
    try {
      const o = JSON.parse(line);
      if (o?.result && Array.isArray(o.result.tools)) {
        const filtered = o.result.tools.filter((tool) => !bloodOnlyTools.has(tool?.name));
        if (filtered.length !== o.result.tools.length) {
          o.result.tools = filtered;
          return JSON.stringify(o);
        }
        return line;
      }
      const t = JSON.parse(o.result.content[0].text);
      let hit = false;
      const tie = (list, n) => list.sort((x, y) => (y[n] - x[n]) || (x.name < y.name ? -1 : 1));
      if (Array.isArray(t.category_breakdown)) { t.category_breakdown.sort((x, y) => (x.category < y.category ? -1 : 1)); hit = true; }
      if (Array.isArray(t.by_file)) { t.by_file.sort((x, y) => (x.file < y.file ? -1 : 1)); hit = true; }
      if (Array.isArray(t.token_mappings)) { t.token_mappings.sort((x, y) => (parseFloat(y.confidence) - parseFloat(x.confidence)) || (x.from_value < y.from_value ? -1 : 1)); hit = true; }
      if (Array.isArray(t.unknown_tools)) { tie(t.unknown_tools, 'count'); tie(t.suggestions, 'confidence'); t.summary = t.summary.replace(/Top suggestion: .*/, ''); hit = true; }
      if (Array.isArray(t.discovered_patterns)) {
        // The lists are cut after a sort with ties: keep the counts in order and the patterns by key.
        mined.push(Object.fromEntries(t.discovered_patterns.map((x) => [`${x.category}|${x.property}|${x.value}`, JSON.stringify(x)])));
        t.discovered_patterns = t.discovered_patterns.map((x) => x.occurrences);
        t.value_clusters = t.value_clusters.map((x) => x.total_occurrences);
        t.suggested_tokens = t.suggested_tokens.length;
        hit = true;
      }
      if (!hit) return line;
      o.result.content[0].text = t;
      return JSON.stringify(o);
    } catch { return line; }
  };
  const r = serve(rust, 'rust', session, input, cache);
  const k = serve(blood, 'blood', session, input, cache);
  const ro = counts(scrub(r.out, r.dir)).split('\n').map(norm);
  const minedRust = mined;
  mined = [];
  const ko = counts(scrub(k.out, k.dir)).split('\n').map(norm);
  minedRust.forEach((m, i) => {
    for (const key of Object.keys(m)) if (mined[i] && key in mined[i] && m[key] !== mined[i][key]) { bad += 1; console.log(`DIFFERENT ${name} pattern\n  rust:  ${m[key]}\n  blood: ${mined[i][key]}`); }
  });
  let shown = 0;
  for (let i = 0; i < Math.max(ro.length, ko.length); i += 1) {
    if (ro[i] !== undefined && ro[i] !== '') answers += 1;
    if (ro[i] === ko[i]) continue;
    bad += 1;
    shown += 1;
    if (shown > 3) continue;
    const a = ro[i] ?? '<none>';
    const b = ko[i] ?? '<none>';
    let at = 0;
    while (at < a.length && a[at] === b[at]) at += 1;
    console.log(`DIFFERENT ${name} answer ${i + 1}\n  rust:  ${a.slice(Math.max(0, at - 80), at + 240)}\n  blood: ${b.slice(Math.max(0, at - 80), at + 240)}`);
  }
  const records = (log) => scrub(log, '\u0000').split('\n').filter(Boolean).map((l) => { const o = JSON.parse(l); o.arguments = Object.fromEntries(Object.entries(o.arguments).sort()); return JSON.stringify(o); }).join('\n');
  if (records(r.log) !== records(k.log)) { bad += 1; console.log(`DIFFERENT ${name} desire path log\n  rust:  ${r.log.slice(0, 800)}\n  blood: ${k.log.slice(0, 800)}`); }
  if (r.code !== k.code) { bad += 1; console.log(`DIFFERENT ${name} exit code ${r.code} ${k.code}`); }
}
rmSync(work, { recursive: true, force: true });
console.log(`${answers} answers in ${2 * Object.keys(sessions).length} sessions, ${bad} different`);
if (answers === 0) console.log('no answers: a server did not start');
process.exit(bad === 0 && answers > 0 ? 0 : 1);
