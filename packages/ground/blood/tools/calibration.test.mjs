// The twelve fixtures of `tests/ga_calibration.rs`, run through a `ground-mcp` program in place of
// the Rust library. Use: GROUND_MCP_BINARY=<path of ground-mcp> node --test tools/calibration.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

assert(process.env.GROUND_MCP_BINARY, 'Set GROUND_MCP_BINARY to the path of ground-mcp');
const binary = resolve(process.env.GROUND_MCP_BINARY);

// Makes the files in a new directory, calls one tool, and gives the content of a good answer.
function call(files, tool, args) {
  const root = mkdtempSync(join(tmpdir(), 'ground-calibration-'));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args(root) } };
    const run = spawnSync(binary, ['--db', join(root, 'ground-calibration.db')], { cwd: root, input: `${JSON.stringify(request)}\n`, encoding: 'utf8', timeout: 60000 });
    assert.equal(run.status, 0, run.stderr);
    const result = JSON.parse(run.stdout.trim().split('\n').at(-1)).result;
    assert(result && !result.isError, `${tool} failed: ${JSON.stringify(result)}`);
    return JSON.parse(result.content.find((part) => part.type === 'text').text);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function duplicate(extension, contents, expected) {
  const content = call({ [`primary.${extension}`]: contents, [`secondary.${extension}`]: contents }, 'ground_analyze', (root) => ({ directory: root, checks: ['duplicates'] }));
  assert.equal(content.findings.duplicates.length, 1, JSON.stringify(content));
  assert.equal(content.findings.duplicates[0].function, expected);
}

function orphan(files, expectedEnd) {
  const content = call(files, 'ground_find_orphans', (root) => ({ directory: root }));
  assert.equal(content.orphans.length, 1, JSON.stringify(content));
  assert(content.orphans[0].path.endsWith(expectedEnd), content.orphans[0].path);
}

function moduleOrphan(extension) {
  orphan({ 'package.json': `{"main":"src/index.${extension}"}`, [`src/index.${extension}`]: "export const entry = 'ground';\n", [`src/unused.${extension}`]: "export const unused = 'orphan';\n" }, `src/unused.${extension}`);
}

function deadExports(files, module) {
  return call(files, 'ground_find_dead_exports', (root) => ({ module_path: join(root, module), search_scope: root }));
}

function deadExport(extension, contents, expected) {
  const content = deadExports({ [`src/library.${extension}`]: contents }, `src/library.${extension}`);
  assert.equal(content.dead_exports.length, 1, JSON.stringify(content));
  assert.equal(content.dead_exports[0].name, expected);
}

test('ga_duplicate_typescript_function_is_confirmed', () => duplicate('ts', "export function normalizeLabel(value: string) {\n  const trimmed = value.trim();\n  if (!trimmed) return 'Unknown';\n  return trimmed.toUpperCase();\n}\n", 'normalizeLabel'));
test('ga_duplicate_tsx_function_is_confirmed', () => duplicate('tsx', "export function renderLabel(value: string) {\n  const trimmed = value.trim();\n  if (!trimmed) return 'Unknown';\n  return trimmed.toUpperCase();\n}\n", 'renderLabel'));
test('ga_duplicate_javascript_function_is_confirmed', () => duplicate('js', "export function normalizeSlug(value) {\n  const trimmed = value.trim();\n  if (!trimmed) return 'unknown';\n  return trimmed.toLowerCase();\n}\n", 'normalizeSlug'));
test('ga_duplicate_svelte_component_script_is_confirmed', () => duplicate('svelte', "<script lang=\"ts\">\n  export function normalizeTitle(value: string) {\n    const trimmed = value.trim();\n    if (!trimmed) return 'Untitled';\n    return trimmed.toUpperCase();\n  }\n</script>\n<p>{normalizeTitle('ground')}</p>\n", 'normalizeTitle'));
test('ga_orphan_typescript_module_is_confirmed', () => moduleOrphan('ts'));
test('ga_orphan_javascript_module_is_confirmed', () => moduleOrphan('js'));
test('ga_orphan_svelte_component_is_confirmed', () => orphan({ 'svelte.config.js': 'export default {};\n', 'src/routes/+page.svelte': '<h1>Ground</h1>\n', 'src/lib/Unused.svelte': '<p>Orphan</p>\n' }, 'src/lib/Unused.svelte'));
test('ga_dead_typescript_export_is_confirmed', () => deadExport('ts', 'export function unusedParser(value: string) { return value.trim(); }\n', 'unusedParser'));
test('ga_dead_javascript_export_is_confirmed', () => deadExport('js', 'export function unusedFormatter(value) { return value.trim(); }\n', 'unusedFormatter'));
test('ga_dead_svelte_module_export_is_confirmed', () => deadExport('svelte', "<script context=\"module\" lang=\"ts\">\n  export function unusedLoader(value: string) { return value.trim(); }\n</script>\n<p>Ground</p>\n", 'unusedLoader'));
test('ga_svelte_instance_prop_is_not_a_dead_module_export', () => {
  const content = deadExports({ 'src/Card.svelte': "<script lang=\"ts\">\n  export let title: string;\n</script>\n<h2>{title}</h2>\n" }, 'src/Card.svelte');
  assert.equal(content.total_exports, 0, JSON.stringify(content));
  assert.equal(content.dead_exports.length, 0, JSON.stringify(content));
});
test('ga_used_typescript_export_is_not_dead', () => {
  const content = deadExports({ 'src/library.ts': 'export function normalize(value: string) { return value.trim(); }\n', 'src/consumer.ts': "import { normalize } from './library';\nconsole.log(normalize(' ground '));\n" }, 'src/library.ts');
  assert.equal(content.total_exports, 1, JSON.stringify(content));
  assert.equal(content.dead_exports.length, 0, JSON.stringify(content));
});
