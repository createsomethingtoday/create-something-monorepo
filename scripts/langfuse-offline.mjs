import { assertLinuxIsolation, LINUX_ISOLATION_READS } from './langfuse-linux-isolation.mjs';
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Re-exec under OS network isolation and Node process permissions. Monkeypatches
// in the runner provide clear diagnostics; they are not the security boundary.
export async function runIsolated(args) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  if (process.platform === 'linux') assertLinuxIsolation();
  const evidenceIndex = args.indexOf('--evidence');
  const evidence = evidenceIndex >= 0 ? args[evidenceIndex + 1] : undefined;
  if (evidenceIndex >= 0 && (!evidence || evidence.startsWith('--'))) throw new Error('Evidence path required');
  // Runtime reads only the public source/config files needed by retained source
  // contract checks. A directory grant would also expose ignored credential files.
  const read = ['package.json', 'config/mcp-hub/registry.core.json',
    ...['package.json', 'src/langfuse.ts', 'src/config.ts', 'src/mcp.ts', 'wrangler.toml',
      'wrangler.c3-management.toml', 'wrangler.lightswitch.toml', 'README.md'].map(path => 'packages/halfdozen-blondish-sync-mcp/' + path)
  ].map(path => resolve(root, path));
  const cleanArgs = [...args];
  if (evidenceIndex >= 0) cleanArgs.splice(evidenceIndex, 2);
  const target = resolve(root, cleanArgs.find(arg => !arg.startsWith('--')) ?? 'evals/langfuse/mcp');
  function discover(path) {
    if (statSync(path).isFile()) return path.endsWith('.eval.ts') ? [path] : [];
    return readdirSync(path, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
      ? discover(resolve(path, entry.name)) : entry.name.endsWith('.eval.ts') ? [resolve(path, entry.name)] : []);
  }
  const discovered = discover(target).sort();
  const { build } = await import('esbuild');
  const { MCP_MANIFEST } = await import('./langfuse-mcp-manifest.mjs');
  const output = mkdtempSync(process.platform === 'darwin' ? '/private/tmp/cs-mcp-offline-' : '/tmp/cs-mcp-offline-');
  writeFileSync(resolve(output, 'package.json'), '{"type":"module"}');
  const entries = ['scripts/langfuse-eval-runner.ts', ...MCP_MANIFEST.filter(entry => entry.offline).map(entry => entry.file)];
  await build({ entryPoints: entries.map(path => resolve(root, path)), outbase: root, outdir: output,
    bundle: true, splitting: true, format: 'esm', platform: 'node', external: ['esbuild'],
    banner: { js: "import { createRequire as __csCreateRequire } from 'node:module'; var require = __csCreateRequire(import.meta.url);" },
    // Keep the shared harness in one emitted chunk and retain no source maps.
    sourcemap: false, logLevel: 'silent', plugins: [{ name: 'current-workspace-bindings', setup(api) {
      api.onResolve({ filter: /^@create-something\/mcp-core\/langfuse-binding$/ }, () => ({ path: resolve(root, 'packages/mcp-core/src/langfuse-binding.ts') }));
    } }] });
  const nodeArgs = ['--permission', ...[...read, output, ...(process.platform === 'linux' ? LINUX_ISOLATION_READS : [])].map(path => '--allow-fs-read=' + path),
    ...(evidence ? ['--allow-fs-write=' + resolve(evidence)] : []),
    resolve(output, 'scripts/langfuse-eval-runner.js'), ...args];
  const env = { PATH: process.env.PATH, LANGFUSE_EVAL_MODE: 'offline', LANGFUSE_OFFLINE_SANDBOX: '1', LANGFUSE_OFFLINE_BUILD_DIR: output, LANGFUSE_OFFLINE_DISCOVERED: JSON.stringify(discovered) };
  let command, parameters;
  if (process.platform === 'darwin') {
    command = '/usr/bin/sandbox-exec';
    parameters = ['-p', '(version 1) (allow default) (deny network*) (deny file-read* (regex #"/([.]env[^/]*|[.]dev[.]vars|[.]ssh|[.]aws|[.]config/infisical)(/|$)"))', process.execPath, ...nodeArgs];
  } else if (process.platform === 'linux') {
    // Verified kernel restrictions are inherited by every child; no nested root
    // or user namespace operation is needed or permitted.
    assertLinuxIsolation();
    command = process.execPath; parameters = nodeArgs;
  } else throw new Error('Offline OS isolation unavailable');
  const result = spawnSync(command, parameters, { cwd: root, env, stdio: 'inherit' });
  if (result.error || result.signal) return 1;
  return result.status ?? 1;
}
