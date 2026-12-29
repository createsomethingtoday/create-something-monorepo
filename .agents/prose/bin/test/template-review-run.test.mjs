import { spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('../template-review-run.sh', import.meta.url), 'utf8');
test('staging cannot bypass permissions or expose a shell', () => {
  assert.doesNotMatch(source, /--permission-mode bypassPermissions/);
  assert.match(source, /--restricted/);
  assert.match(source, /--permission-prompts none/);
  assert.match(source, /--tools Read,Write,Agent,ToolSearch/);
});

const policy = process.env.TEMPLATE_REVIEW_POLICY_BIN;
const tr = 'mcp__claude_ai_Template_Review_MCP__template_review_';
function fixture(args, overrides = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'staging-fixture-')));
  mkdirSync(join(root, '.agents/prose/bin'), { recursive: true });
  mkdirSync(join(root, '.claude/skills/open-prose'), { recursive: true });
  writeFileSync(join(root, '.claude/skills/open-prose/SKILL.md'), 'Synthetic fixture skill');
  cpSync(
    new URL('../template-review-run.sh', import.meta.url),
    join(root, '.agents/prose/bin/template-review-run.sh')
  );
  const cli = join(root, 'fake-claude');
  writeFileSync(
    cli,
    `#!/usr/bin/env node
const fs=require('node:fs');const a=process.argv.slice(2);
if(a[0]==='--version'){console.log((process.env.FAKE_VERSION||'2.1.353')+' (Claude Code)');process.exit(0)}
if(a[0]==='--help'){console.log('--restricted --permission-prompts --tools --settings');process.exit(0)}
fs.writeFileSync(process.env.CAPTURE,JSON.stringify(a));process.exit(Number(process.env.FAKE_EXIT||0));`,
    { mode: 0o755 }
  );
  const result = spawnSync(
    'bash',
    [join(root, '.agents/prose/bin/template-review-run.sh'), ...args],
    {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        HOME: root,
        ...overrides,
        CLAUDE_BIN: cli,
        TEMPLATE_REVIEW_POLICY_BIN: policy,
        CAPTURE: join(root, 'args.json')
      }
    }
  );
  return {
    root,
    result,
    close() {
      rmSync(root, { recursive: true, force: true });
    },
    hook(tool, input = { version_id: 'recABCDEFGHIJKLMN' }, extra = {}) {
      const run = join(
        root,
        '.agents/prose/state/template-review',
        readdirSync(join(root, '.agents/prose/state/template-review'))[0]
      );
      const settings = JSON.parse(readFileSync(join(run, 'settings.json'), 'utf8'));
      assert.equal(settings.hooks.PreToolUse[0].hooks[0].onFailure, 'block');
      return spawnSync('/bin/sh', ['-c', settings.hooks.PreToolUse[0].hooks[0].command], {
        encoding: 'utf8',
        input: JSON.stringify({ tool_name: tool, tool_input: input, ...extra })
      });
    }
  };
}
test(
  'synthetic CLI: regular, dry, and pickup calls enforce Blood policy',
  { skip: !policy },
  () => {
    for (const args of [[], ['--dry-run'], ['--pickup', '2'], ['--dry-run', '--pickup', '2']]) {
      const f = fixture(args);
      try {
        assert.equal(f.result.status, 0, f.result.stderr);
        assert.equal(f.hook(tr + 'my_queue').status, 0);
        grant(f);
        assert.equal(f.hook(tr + 'save_agent_feedback').status, args.includes('--dry-run') ? 2 : 0);
        assert.equal(
          f.hook(tr + 'save_agent_feedback', { version_id: 'recTEST0000000001' }).status,
          2
        );
        for (const name of [
          tr + 'release_feedback',
          tr + 'approve_version',
          tr + 'future_write',
          'Bash',
          'Skill',
          'WebFetch',
          'mcp__other__send'
        ])
          assert.equal(f.hook(name).status, 2, name);
        assert.equal(f.hook('Read', { file_path: '/etc/passwd' }).status, 2);
        assert.equal(f.hook('Agent', { mode: 'bypassPermissions' }).status, 2);
        const pickup = args.includes('--pickup') && !args.includes('--dry-run');
        grant(f, 'recABCDEFGHIJKLMN', {
          canAssign: true,
          canReview: true,
          isAssignedToCurrentReviewer: false
        });
        assert.equal(f.hook(tr + 'assign_self').status, pickup ? 0 : 2);
        grant(f, 'recABCDEFGHIJKLMN', {
          canAssign: true,
          canReview: true,
          isAssignedToCurrentReviewer: false
        });
        assert.equal(f.hook(tr + 'assign_self').status, 2);
        assert.equal(f.hook(tr + 'assign_self').status, 2);
      } finally {
        f.close();
      }
    }
  }
);
test('restricted host can locate the contracts without directory tools', { skip: !policy }, () => {
  const f = fixture([]);
  try {
    assert.equal(f.result.status, 0, f.result.stderr);
    const args = JSON.parse(readFileSync(join(f.root, 'args.json'), 'utf8'));
    const prompt = args[args.indexOf('-p') + 1];
    assert.ok(prompt.includes(join(f.root, '.claude/skills/open-prose')));
    for (const name of [
      'review-queue-loaded',
      'review-evidence-collected',
      'review-verdict-staged',
      'claim-new-submissions'
    ]) {
      assert.ok(
        prompt.includes(join(f.root, '.agents/prose/src/template-review', name + '.prose.md')),
        name
      );
    }
  } finally {
    f.close();
  }
});
test('invalid requests stop before a synthetic Claude launch', { skip: !policy }, () => {
  for (const args of [
    ['--pickup'],
    ['--pickup', '-1'],
    ['--pickup', '13'],
    ['--pickup', '08'],
    ['--pickup', '+1'],
    ['--pickup', '1;echo bad'],
    ['--pickup', '1', 'recABCDEFGHIJKLMN'],
    ['recTEST0000000001'],
    ['rec"bad'],
    ['--unknown']
  ]) {
    const f = fixture(args);
    try {
      assert.equal(f.result.status, 2, args.join(' '));
      assert.throws(() => readFileSync(join(f.root, 'args.json')));
    } finally {
      f.close();
    }
  }
});

test('pickup permits are atomic across concurrent child calls', { skip: !policy }, async () => {
  const f = fixture(['--pickup', '2']);
  try {
    assert.equal(f.result.status, 0);
    const dir = join(f.root, '.agents/prose/state/template-review');
    const run = join(dir, readdirSync(dir)[0]);
    const settings = JSON.parse(readFileSync(join(run, 'settings.json'), 'utf8'));
    const command = settings.hooks.PreToolUse[0].hooks[0].command;
    for (let i = 0; i < 16; i++)
      grant(f, 'recABCDEFGHIJKL' + String(i).padStart(2, '0'), {
        canAssign: true,
        canReview: true,
        isAssignedToCurrentReviewer: false
      });
    const statuses = await Promise.all(
      Array.from(
        { length: 16 },
        (_, i) =>
          new Promise((resolve) => {
            const child = spawn('/bin/sh', ['-c', command], {
              stdio: ['pipe', 'ignore', 'ignore']
            });
            child.on('close', resolve);
            child.stdin.end(
              JSON.stringify({
                tool_name: tr + 'assign_self',
                tool_input: { version_id: 'recABCDEFGHIJKL' + String(i).padStart(2, '0') }
              })
            );
          })
      )
    );
    assert.equal(statuses.filter((x) => x === 0).length, 2);
    assert.equal(statuses.filter((x) => x === 2).length, 14);
    assert.equal(f.hook('Agent', { subagent_type: 'general-purpose' }).status, 0);
    assert.equal(f.hook('Agent', { subagent_type: 'plugin:escape' }).status, 2);
    const failed = spawnSync('/bin/sh', ['-c', command.replace(policy, '/missing-policy')], {
      input: '{}'
    });
    assert.equal(failed.status, 2);
  } finally {
    f.close();
  }
});
test('required reads and fresh run-local output remain usable', { skip: !policy }, () => {
  const f = fixture([]);
  try {
    assert.equal(f.result.status, 0);
    const base = join(f.root, '.agents/prose/state/template-review');
    const run = join(base, readdirSync(base)[0]);
    for (const path of [
      join(f.root, '.claude/skills/open-prose/SKILL.md'),
      join(f.root, '.agents/prose/src/template-review/review-queue-loaded.prose.md'),
      join(base, 'verdicts.json')
    ])
      assert.equal(f.hook('Read', { file_path: path }).status, 0, path);
    assert.equal(f.hook('Write', { file_path: join(run, 'output/digest.md') }).status, 0);
    assert.equal(f.hook('Write', { file_path: join(run, 'settings.json') }).status, 2);
    assert.equal(f.hook('Write', { file_path: join(run, 'output/../settings.json') }).status, 2);
    const request = readFileSync(join(run, 'request.json'), 'utf8');
    for (const input of ['', '{}', '{bad', '{"tool_name":"Bash"}']) {
      const result = spawnSync(policy, ['policy', request, f.root, run], {
        encoding: 'utf8',
        input
      });
      assert.ok(result.status === 2 || result.stdout === 'deny');
    }
    assert.equal(spawnSync(policy, ['policy']).status, 2);
  } finally {
    f.close();
  }
});
test(
  'no MCP write in the direct or imported lists is allowed without matching context',
  { skip: !policy },
  () => {
    const registry = readFileSync(
      new URL('../../../../packages/webflow-template-review-mcp/src/tools.ts', import.meta.url),
      'utf8'
    );
    const block = registry.match(
      /export const WRITE_TOOL_NAMES[\s\S]*?new Set\(\[([\s\S]*?)\]\);/
    )[1];
    const modules = {
      COMMUNITY_QUEUE_WRITE_TOOL_NAMES: 'community-queue',
      PLAGIARISM_CASE_WRITE_TOOL_NAMES: 'plagiarism-case-tools',
      PLAGIARISM_NOTICE_WRITE_TOOL_NAMES: 'plagiarism-notices'
    };
    const declarations = [block];
    for (const [, symbol] of block.matchAll(/\.\.\.(\w+)/g)) {
      assert.ok(Object.hasOwn(modules, symbol), 'review new group of protected writes: ' + symbol);
      const source = readFileSync(
        new URL(
          '../../../../packages/webflow-template-review-mcp/src/' + modules[symbol] + '.ts',
          import.meta.url
        ),
        'utf8'
      );
      const list = source.split('export const ' + symbol + ' = [')[1]?.split('] as const;')[0];
      assert.ok(list && list.includes('template_review_'), 'expected write list ' + symbol);
      declarations.push(list);
    }
    const writes = [...declarations.join('\n').matchAll(/['"](template_review_[a-z_]+)['"]/g)].map(
      (m) => m[1]
    );
    assert.ok(writes.includes('template_review_community_send'));
    assert.ok(writes.includes('template_review_file_plagiarism_case'));
    assert.ok(writes.includes('template_review_send_plagiarism_notice'));
    assert.ok(writes.includes('template_review_release_feedback'));
    const f = fixture([]);
    try {
      for (const write of writes)
        assert.equal(f.hook('mcp__claude_ai_Template_Review_MCP__' + write).status, 2, write);
    } finally {
      f.close();
    }
  }
);

test('targeted feedback stays bound to the requested version', { skip: !policy }, () => {
  const f = fixture(['recABCDEFGHIJKLMN']);
  try {
    assert.equal(f.result.status, 0, f.result.stderr);
    grant(f);
    assert.equal(f.hook(tr + 'save_agent_feedback').status, 0);
    assert.equal(f.hook(tr + 'save_agent_feedback', { version_id: 'recOTHER123456789' }).status, 2);
  } finally {
    f.close();
  }
});

test(
  'staging rejects an unsupported host before launching and propagates host errors',
  { skip: !policy },
  () => {
    const rejected = fixture([], { FAKE_VERSION: '2.1.200' });
    try {
      assert.equal(rejected.result.status, 2);
      assert.throws(() => readFileSync(join(rejected.root, 'args.json')));
    } finally {
      rejected.close();
    }
    const failed = fixture([], { FAKE_EXIT: '37' });
    try {
      assert.equal(failed.result.status, 37);
    } finally {
      failed.close();
    }
  }
);
test('internal save requires a successful owned context capability', { skip: !policy }, () => {
  const f = fixture([]);
  try {
    assert.equal(f.hook(tr + 'save_agent_feedback').status, 2);
  } finally {
    f.close();
  }
});

function grant(f, id = 'recABCDEFGHIJKLMN', fields = {}) {
  f.hook(tr + 'get_review_context', { version_id: id });
  return f.hook(
    tr + 'get_review_context',
    { version_id: id },
    {
      hook_event_name: 'PostToolUse',
      tool_response: [
        {
          type: 'text',
          text: JSON.stringify({
            ok: true,
            data: {
              context: {
                versionId: id,
                canReview: true,
                isAssignedToCurrentReviewer: true,
                canAssign: false,
                ...fields
              }
            }
          })
        }
      ]
    }
  );
}
test(
  'context capabilities are version-bound, owned, fresh and single use',
  { skip: !policy },
  () => {
    const f = fixture(['--pickup', '2']);
    try {
      assert.equal(f.hook(tr + 'save_agent_feedback').status, 2);
      assert.equal(grant(f).status, 0);
      assert.equal(
        f.hook(tr + 'save_agent_feedback', { version_id: 'recABCDEFGHIJKLOP' }).status,
        2
      );
      assert.equal(f.hook(tr + 'save_agent_feedback').status, 0);
      assert.equal(f.hook(tr + 'save_agent_feedback').status, 2);
      grant(f);
      f.hook(tr + 'get_review_context'); // new read revokes prior capability even if no result arrives
      assert.equal(f.hook(tr + 'save_agent_feedback').status, 2);
      for (const fields of [
        { canReview: false },
        { isAssignedToCurrentReviewer: false },
        { versionId: 'recABCDEFGHIJKLOP' }
      ]) {
        assert.ok([0, 2].includes(grant(f, 'recABCDEFGHIJKLMN', fields).status));
        assert.equal(f.hook(tr + 'save_agent_feedback').status, 2);
      }
      for (const response of [
        [],
        {},
        [{ type: 'text', text: 'bad' }],
        [{ type: 'text', text: '{"ok":false}' }],
        [{ type: 'text', text: '{}' }]
      ]) {
        f.hook(tr + 'get_review_context');
        assert.equal(
          f.hook(
            tr + 'get_review_context',
            { version_id: 'recABCDEFGHIJKLMN' },
            { hook_event_name: 'PostToolUse', tool_response: response }
          ).status,
          2
        );
        assert.equal(f.hook(tr + 'save_agent_feedback').status, 2);
      }
      for (const name of ['health', 'get_published_page_text'])
        assert.equal(f.hook(tr + name).status, 0);
    } finally {
      f.close();
    }
  }
);
test(
  'unowned context cannot mint a save, and refresh cannot retry a consumed write',
  { skip: !policy },
  () => {
    const f = fixture([]);
    try {
      for (const [i, fields] of [
        { canReview: false },
        { isAssignedToCurrentReviewer: false }
      ].entries()) {
        const id = 'recABCDEFGHIJKL' + String(i).padStart(2, '0');
        assert.equal(grant(f, id, fields).status, 0); // valid neutral read
        assert.equal(f.hook(tr + 'save_agent_feedback', { version_id: id }).status, 2);
        assert.equal(grant(f, id).status, 0);
        assert.equal(f.hook(tr + 'save_agent_feedback', { version_id: id }).status, 0);
        assert.equal(grant(f, id).status, 0);
        assert.equal(f.hook(tr + 'save_agent_feedback', { version_id: id }).status, 2);
      }
      const compact = 'recABCDEFGHIJKL88';
      assert.equal(grant(f, compact, { versionId: '', version_id: compact }).status, 0);
      assert.equal(f.hook(tr + 'save_agent_feedback', { version_id: compact }).status, 0);
      const id = 'recABCDEFGHIJKL99';
      assert.equal(f.hook(tr + 'get_review_context', { version_id: id }).status, 0);
      assert.equal(f.hook(tr + 'get_review_context', { version_id: id }).status, 2);
      assert.equal(f.hook(tr + 'save_agent_feedback', { version_id: id }).status, 2);
    } finally {
      f.close();
    }
  }
);

test(
  'scheduled staging honors the total version cap even with fresh contexts',
  { skip: !policy },
  () => {
    const f = fixture([]);
    try {
      for (let i = 0; i < 13; i++) {
        const id = 'recABCDEFGHIJKL' + String(i).padStart(2, '0');
        assert.equal(grant(f, id).status, 0);
        assert.equal(
          f.hook(tr + 'save_agent_feedback', { version_id: id }).status,
          i < 12 ? 0 : 2,
          id
        );
      }
    } finally {
      f.close();
    }
  }
);

test('contradictory ownership never permits a claim or a save', { skip: !policy }, () => {
  const f = fixture(['--pickup', '1']);
  try {
    grant(f, 'recABCDEFGHIJKLMN', {
      canAssign: true,
      isAssignedToCurrentReviewer: true,
      canReview: true
    });
    assert.equal(f.hook(tr + 'save_agent_feedback').status, 2);
    assert.equal(f.hook(tr + 'assign_self').status, 2);
  } finally {
    f.close();
  }
});
