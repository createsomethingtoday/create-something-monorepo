import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const vendor = path.join(root, '.claude/skills/open-prose');
const shared = path.join(root, '.agents/skills/open-prose/SKILL.md');
const text = (file) => readFile(file, 'utf8');

async function filesUnder(directory, prefix = '') {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix + entry.name;
    if (entry.isDirectory())
      result.push(...(await filesUnder(path.join(directory, entry.name), `${relative}/`)));
    else {
      assert.ok(entry.isFile(), `vendor contains only ordinary files: ${relative}`);
      result.push(relative);
    }
  }
  return result.sort();
}

test('shared host entry routes to one pinned skill with explicit repository boundaries', async () => {
  const shim = await text(shared);
  assert.match(shim, /^---\nname: open-prose\n/);
  assert.match(shim, /\.claude\/skills\/open-prose\/SKILL\.md/);
  assert.match(shim, /\.agents\/prose/);
  assert.match(shim, /repository root/);
  assert.match(shim, /does not grant/);
  assert.match(shim, /do not shell out/);
  const target = shim.match(/Canonical skill: `([^`]+)`/)[1];
  assert.equal(
    await realpath(path.join(root, target)),
    await realpath(path.join(vendor, 'SKILL.md'))
  );
});

test('both host routes resolve the same complete skill-v0.18.1 resources', async () => {
  const shim = await text(shared);
  const target = shim.match(/Canonical skill: `([^`]+)`/)[1];
  const hostDirectories = [vendor, path.dirname(path.join(root, target))];
  const canonical = await text(path.join(vendor, 'SKILL.md'));
  assert.match(canonical, /version: 0\.18\.1\nruntime_contract: 2/);
  // File Locations is the upstream host-neutral resource contract, not an invented fixture.
  const table = canonical.split('## File Locations')[1].split('Workspace files:')[0];
  const resources = [...table.matchAll(/^\| `([^`]+)` \|/gm)].map((match) => match[1]);
  assert.ok(resources.length > 20);
  for (const resource of resources) {
    for (const directory of hostDirectories) {
      if (resource.endsWith('/')) assert.ok((await readdir(path.join(directory, resource))).length);
      else assert.ok((await readFile(path.join(directory, resource))).length, resource);
    }
  }
});

async function checkPin(directory, count, expected) {
  // SHA-256 over sorted UTF-8 relative path + NUL + exact bytes + NUL per file.
  const files = await filesUnder(directory);
  assert.equal(files.length, count);
  const digest = createHash('sha256');
  for (const file of files) {
    digest.update(`${file}\0`);
    digest.update(await readFile(path.join(directory, file)));
    digest.update('\0');
  }
  assert.equal(digest.digest('hex'), expected);
  assert.ok((await text(path.join(root, 'docs/openprose/VENDOR.md'))).includes(expected));
}

test('tracked runtime and specifications remain byte-identical to the recorded pin', async () => {
  await checkPin(vendor, 268, '4a880328e945b30337c54ac3444987461bb0979d3a005f7b54a9f2d65fa5a297');
  await checkPin(
    path.join(root, 'docs/openprose/spec'),
    4,
    '081e3896401d04b460eed93a7765ac8c29cf87789647217372cf6c044e4be517'
  );
  const pin = await text(path.join(root, 'docs/openprose/VENDOR.md'));
  assert.match(pin, /aa7f3859cd4ff310b09858dc94079d42e408943d/);
  assert.match(pin, /0ab7237ced4ac29ca002c94878e69c5cbf6b1ea6/);
});

test('repository entry points route recurring work to the maintained contracts', async () => {
  for (const file of ['AGENTS.md', 'CLAUDE.md', '.claude/SKILLS.md', 'docs/SKILL_LIBRARY.md']) {
    const doc = await text(path.join(root, file));
    assert.match(doc, /skills\/open-prose\/SKILL\.md/, file);
  }
  assert.match(
    await text(path.join(root, 'docs/CREATE_SOMETHING_PLAYBOOK_SPEC.md')),
    /\.agents\/prose\/registry\.json/
  );
  const guide = await text(path.join(root, 'docs/openprose/README.md'));
  for (const config of JSON.parse(await text(path.join(root, '.agents/prose/registry.json')))
    .packages) {
    assert.ok(
      guide.includes('/src/' + config.name + '/'),
      'missing package guide for ' + config.name
    );
    assert.ok(guide.includes(config.entry), 'missing entry ' + config.entry);
  }
});

test('projected Template Review tools and sign-off stay aligned with the MCP playbook', async () => {
  const base = path.join(root, '.agents/prose/src/template-review');
  const contract = (name) => text(path.join(base, name + '.prose.md'));
  const tools = await text(path.join(root, 'packages/webflow-template-review-mcp/src/tools.ts'));
  const registered = new Set(
    [...tools.matchAll(/server\.tool\(\s*'(template_review_\w+)'/g)].map((m) => m[1])
  );
  const declared = new Set();
  for (const name of [
    'claim-new-submissions',
    'review-queue-loaded',
    'review-evidence-collected',
    'review-verdict-staged'
  ]) {
    const block = (await contract(name)).split('### Tools\n')[1].split('\n### ')[0];
    const names = [...block.matchAll(/`(template_review_\w+)`/g)].map((m) => m[1]);
    assert.ok(names.length > 0, name);
    for (const tool of names) {
      assert.ok(registered.has(tool), tool);
      declared.add(tool);
    }
    if (
      names.includes('template_review_assign_self') ||
      names.includes('template_review_save_agent_feedback')
    ) {
      assert.ok(
        names.includes('template_review_get_review_context'),
        name + ' needs a fresh capability check'
      );
    }
  }
  assert.ok(declared.has('template_review_health'));
  assert.ok(declared.has('template_review_get_published_page_text'));
  const manual = await contract('apply-reviewer-decisions');
  assert.doesNotMatch(manual, /approving again once/i);
  for (const guard of ['post_write_state', 'confirm_may_go_live', 'expected_text'])
    assert.ok(manual.includes(guard), guard);
});
