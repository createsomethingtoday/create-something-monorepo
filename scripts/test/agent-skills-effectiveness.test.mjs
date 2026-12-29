import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  symlinkSync,
  statSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const skills = [
  {
    name: 'debug-feedback-loop',
    codex: 'packages/dotfiles/codex/skills/debug-feedback-loop/SKILL.md',
    pi: 'packages/pi-policy-os/skills/debug-feedback-loop/SKILL.md',
    expectations: [
      /red-capable/i,
      /Database/,
      /Automation/,
      /Judgment/,
      /Linear/,
      /pnpm exports/,
      /Context7/,
      /Ground/
    ]
  },
  {
    name: 'tdd-vertical-slice',
    codex: 'packages/dotfiles/codex/skills/tdd-vertical-slice/SKILL.md',
    pi: 'packages/pi-policy-os/skills/tdd-vertical-slice/SKILL.md',
    expectations: [
      /public interface/i,
      /Red/i,
      /Green/i,
      /Refactor/i,
      /Linear/,
      /pnpm exports/,
      /Context7/,
      /Do not write all tests first|Never write a batch/i
    ]
  },
  {
    name: 'intent-mapping',
    codex: 'packages/dotfiles/codex/skills/intent-mapping/SKILL.md',
    pi: 'packages/pi-policy-os/skills/intent-mapping/SKILL.md',
    expectations: [
      /Intent Packet/,
      /one question at a time/i,
      /recommended answer/i,
      /Database/,
      /Automation/,
      /Judgment/,
      /Linear/,
      /pnpm agent:solo-loop/,
      /pnpm agent:claim-worktree/,
      /Stop conditions/i
    ]
  },
  {
    name: 'deep-module-design',
    codex: 'packages/dotfiles/codex/skills/deep-module-design/SKILL.md',
    pi: 'packages/pi-three-tier-framework/skills/deep-module-design/SKILL.md',
    expectations: [
      /Database/,
      /Automation/,
      /Judgment/,
      /leverage/i,
      /locality/i,
      /testability/i,
      /deletion test/i,
      /Do not refactor on taste alone/i,
      /Linear/
    ]
  }
];

const codexOnlySkills = [
  {
    name: 'anatomy-xray',
    codex: 'packages/dotfiles/codex/skills/anatomy-xray/SKILL.md',
    expectations: [
      /ghosted/,
      /zoom, pan, fit, and reset/,
      /Markdown|prose\.md/,
      /not automatic proof/,
      /no-JS/,
      /provenance/
    ]
  },
  {
    name: 'jev-coding-assist',
    codex: 'packages/dotfiles/codex/skills/jev-coding-assist/SKILL.md',
    expectations: [
      /no_match/,
      /retain every original candidate/i,
      /normal Astra investigation/i,
      /five-second Codex tool deadline/i,
      /no calibrated threshold/i,
      /Jev cannot authorize mutations/i,
      /not coding-workflow effectiveness/i
    ]
  },
  {
    name: 'canon-design-review',
    codex: 'packages/dotfiles/codex/skills/canon-design-review/SKILL.md',
    expectations: [
      /supporting curated TASTE references/i,
      /Performance Lab is the house identity/i,
      /taste-research\.md/,
      /3[–-]7/,
      /actual images/i,
      /Mobbin as the primary interaction research source/i,
      /Never copy a Mobbin layout/i,
      /desktop, mobile, keyboard, reduced-motion/i
    ]
  },
  {
    name: 'canon-public-surface',
    codex: 'packages/dotfiles/codex/skills/canon-public-surface/SKILL.md',
    expectations: [
      /Performance Lab/,
      /PERFORMANCE_LAB_VISUAL_GRAMMAR\.md/,
      /PERFORMANCE_PAGE_SHARPNESS\.md/,
      /registered archetype and chapter budget/i,
      /Mobbin-first research protocol/i,
      /campaign mode/,
      /product mode/,
      /reproducing a section or page found in Mobbin/i
    ]
  },
  {
    name: 'writing-for-humans',
    codex: 'packages/dotfiles/codex/skills/writing-for-humans/SKILL.md',
    expectations: [
      /least-tenured credible practitioner/i,
      /preserve facts/i,
      /citations/i,
      /uncertainty/i,
      /must not invent/i,
      /pattern clusters/i,
      /property voice/i,
      /smallest useful framework stack/i,
      /reader and outcome/i,
      /operator-instructions\.md/,
      /reports-and-arguments\.md/,
      /sentence-clarity\.md/,
      /writing-tasks\.v1\.json/,
      /pnpm prose:check/,
      /human final read/i,
      /detector/i,
      /policy\.prose-quality\.v1/
    ]
  },
  {
    name: 'target-reader-review',
    codex: 'packages/dotfiles/codex/skills/target-reader-review/SKILL.md',
    expectations: [
      /least-tenured credible practitioner/i,
      /useful momentum/i,
      /pass \| revise \| hold/i,
      /deterministic/i,
      /judgment/i,
      /preservation_risks/,
      /human_review_needed/,
      /must not masquerade/i,
      /target-reader\.v1\.json/,
      /review_scope/,
      /rendered component/i,
      /artifact_type/,
      /can_orient/,
      /can_find_default/,
      /can_start/,
      /can_complete/,
      /can_recover/,
      /can_verify/,
      /unrelated file-level deterministic findings/i,
      /human final read/i
    ]
  },
  {
    name: 'svg-education-precision',
    codex: 'packages/dotfiles/codex/skills/svg-education-precision/SKILL.md',
    expectations: [
      /structured spec/i,
      /pnpm agent:svg-education validate/,
      /pnpm agent:svg-education build/,
      /pnpm agent:svg-education check/,
      /INVALID_ELEMENT_ID/,
      /ELEMENT_OUT_OF_BOUNDS/,
      /TEXT_OVERFLOW/,
      /ELEMENT_COLLISION/,
      /INVALID_CONTAINMENT/,
      /in-app browser/i,
      /geometry readback/i,
      /Image2/,
      /human review/i,
      /Do not move the source of truth into the renderer/i
    ]
  },
  {
    name: 'claude-agent-cli-handoff',
    codex: 'packages/dotfiles/codex/skills/claude-agent-cli-handoff/SKILL.md',
    expectations: [
      /claude --print --output-format json/,
      /claude --bg/,
      /--mcp-config/,
      /Slack/,
      /Google/,
      /Datadog/,
      /Amplitude/,
      /Claude tools expected:/,
      /source-of-truth tool/i,
      /Handoff Packet/,
      /Airtable Write Guardrails/,
      /Template Archive Packet/,
      /Readback evidence required:/,
      /Do not claim live control from local transcript visibility/i,
      /Asset table/,
      /Creator table or email table/,
      /Stop conditions:/,
      /Completion Bar/
    ]
  }
];

const intentMappingBehaviorFixtures = [
  {
    name: 'ambiguous workflow improvement',
    prompt: 'I want to improve our agent workflow based on this transcript.',
    expectedBehaviors: [
      /Ask one question at a time/i,
      /recommended answer/i,
      /inspect that source instead of\s+asking the user/i,
      /choose the correct workflow lane/i,
      /Verification:/,
      /Stop conditions:/
    ]
  },
  {
    name: 'shared implementation handoff',
    prompt: 'Turn this plan into shared implementation work another agent can pick up.',
    expectedBehaviors: [
      /Use Linear for shared, delegated, long-running, production-bound/i,
      /pnpm agent:claim-worktree -- --issue CRE-123/,
      /Evidence target:/,
      /Policy artifacts:/,
      /before implementation starts/i
    ]
  },
  {
    name: 'solo exploratory work',
    prompt: 'Help me explore a small local workflow idea before we create an issue.',
    expectedBehaviors: [
      /pnpm agent:solo-loop/,
      /solo-loop \| claim-worktree \| PR\/promotion \| research\/no-edit/,
      /one concrete outcome/i,
      /observable done condition/i
    ]
  },
  {
    name: 'multi-session wayfinding',
    prompt: 'Use intent mapping as an orchestrator for many grilling sessions.',
    expectedBehaviors: [
      /Map Mode/,
      /Linear-native way to orchestrate/i,
      /Destination/,
      /Decisions so far/,
      /Not yet specified/,
      /Out of scope/,
      /frontier/i,
      /Never resolve more than one map ticket in a single session/i,
      /Grilling/,
      /Research/,
      /Prototype/,
      /Task/
    ]
  }
];

function read(relPath) {
  return readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

function extractIntentPacketFields(body) {
  const match = body.match(/```text\n([\s\S]+?)\n```/);
  assert(match, 'intent-mapping skill is missing its Intent Packet fenced block');

  return match[1]
    .split('\n')
    .filter((line) => /^[A-Z][A-Za-z -]+:/.test(line))
    .map((line) => line.slice(0, line.indexOf(':') + 1));
}

function assertSkillFrontmatter(skillName, relPath) {
  const body = read(relPath);
  const match = body.match(/^---\n([\s\S]+?)\n---/);
  assert(match, `${relPath} is missing YAML frontmatter`);
  assert.match(match[1], new RegExp(`^name:\\s*${skillName}$`, 'm'));
  assert.match(match[1], /^description:\s*\S/m);
  return body;
}

test('adapted skills are present in Codex and Pi/package surfaces', () => {
  for (const skill of skills) {
    assert(existsSync(path.join(REPO_ROOT, skill.codex)), `${skill.codex} missing`);
    assert(existsSync(path.join(REPO_ROOT, skill.pi)), `${skill.pi} missing`);
    assertSkillFrontmatter(skill.name, skill.codex);
    assertSkillFrontmatter(skill.name, skill.pi);
  }
});

test('adapted skills retain the behavioral contracts that make them effective', () => {
  for (const skill of skills) {
    for (const relPath of [skill.codex, skill.pi]) {
      const body = read(relPath);
      for (const expectation of skill.expectations) {
        assert.match(body, expectation, `${relPath} missing ${expectation}`);
      }
    }
  }
});

test('Codex-only skills retain their local runtime handoff contracts', () => {
  for (const skill of codexOnlySkills) {
    assert(existsSync(path.join(REPO_ROOT, skill.codex)), `${skill.codex} missing`);
    const body = assertSkillFrontmatter(skill.name, skill.codex);

    for (const expectation of skill.expectations) {
      assert.match(body, expectation, `${skill.codex} missing ${expectation}`);
    }
  }
});

test('Canon design skills prioritize Mobbin research with supporting TASTE without surrendering authority', () => {
  const designAgent = read('packages/dotfiles/codex/skills/canon-design-review/agents/openai.yaml');
  const publicAgent = read(
    'packages/dotfiles/codex/skills/canon-public-surface/agents/openai.yaml'
  );
  const research = read(
    'packages/dotfiles/codex/skills/canon-design-review/references/mobbin-research.md'
  );

  for (const agent of [designAgent, publicAgent]) {
    assert.match(agent, /type: ['"]mcp['"]/);
    assert.match(agent, /value: ['"]mobbin['"]/);
    assert.match(agent, /transport: ['"]streamable_http['"]/);
    assert.match(agent, /url: ['"]https:\/\/api\.mobbin\.com\/mcp['"]/);
  }
  const taste = read(
    'packages/dotfiles/codex/skills/canon-design-review/references/taste-research.md'
  );
  assert.match(taste, /include=references/);
  assert.match(taste, /Open and inspect the actual images/);
  assert.match(taste, /unknown provenance explicitly/);
  assert.match(designAgent, /allow_implicit_invocation: true/);
  assert.match(publicAgent, /allow_implicit_invocation: true/);

  for (const expectation of [
    /adopt.*adapt.*test.*reject/is,
    /Do not commit screenshots/i,
    /Do not build a competing reference library/i,
    /Store conclusions, source URLs, and CREATE SOMETHING translations/i,
    /current \[Mobbin Terms of Use\]/,
    /useful decisions and avoided rework/i,
    /codex mcp add mobbin --url https:\/\/api\.mobbin\.com\/mcp/,
    /codex mcp login mobbin/,
    /static.*cannot establish.*timing/is,
    /playable.*motion/i,
    /save_content.*add_comment/is,
    /explicit user request/i
  ]) {
    assert.match(research, expectation);
  }
});

test('host guides route to the shared skill library and Pi discovery docs', () => {
  const codexReadme = read('packages/dotfiles/codex/README.md');
  const library = read('docs/SKILL_LIBRARY.md');
  const claudeRegistry = read('.claude/SKILLS.md');
  assert.match(codexReadme, /\(\.\.\/\.\.\/\.\.\/docs\/SKILL_LIBRARY\.md(?:#[^)]*)?\)/);
  assert.match(claudeRegistry, /\(\.\.\/docs\/SKILL_LIBRARY\.md(?:#[^)]*)?\)/);

  const skillRoot = 'packages/dotfiles/codex/skills';
  const linked = new Set(
    Array.from(
      library.matchAll(/\(\.\.\/packages\/dotfiles\/codex\/skills\/([^/)]+)\/SKILL\.md\)/g),
      (match) => match[1]
    )
  );
  const installed = readdirSync(path.join(REPO_ROOT, skillRoot)).filter((name) =>
    existsSync(path.join(REPO_ROOT, skillRoot, name, 'SKILL.md'))
  );
  assert.deepEqual(
    [...linked].sort(),
    installed.sort(),
    'Catalog links must match the Codex skill sources'
  );

  const piSystem = read('.pi/APPEND_SYSTEM.md');
  const piPolicyReadme = read('packages/pi-policy-os/README.md');
  const piFrameworkReadme = read('packages/pi-three-tier-framework/README.md');
  const piSettings = JSON.parse(read('.pi/settings.json'));
  const piSkillPaths = piSettings.skills.join('\n');

  assert.match(piSkillPaths, /packages\/pi-policy-os\/skills/);
  assert.match(piSkillPaths, /packages\/pi-three-tier-framework\/skills/);

  for (const skill of skills) {
    assert.match(piSystem, new RegExp(`/skill:${skill.name}\\b`));
  }

  assert.match(piPolicyReadme, /\/skill:debug-feedback-loop/);
  assert.match(piPolicyReadme, /\/skill:tdd-vertical-slice/);
  assert.match(piPolicyReadme, /\/skill:intent-mapping/);
  assert.match(piFrameworkReadme, /\/skill:deep-module-design/);
});

test('intent-mapping has deterministic behavioral fixture coverage', () => {
  const codexBody = read('packages/dotfiles/codex/skills/intent-mapping/SKILL.md');
  const piBody = read('packages/pi-policy-os/skills/intent-mapping/SKILL.md');
  const expectedPacketFields = [
    'Linear:',
    'Lane:',
    'Tier:',
    'Goal:',
    'Decisions:',
    'Non-goals:',
    'Acceptance criteria:',
    'Verification:',
    'Stop conditions:',
    'Policy artifacts:',
    'Evidence target:'
  ];

  for (const [name, body] of [
    ['Codex', codexBody],
    ['Pi', piBody]
  ]) {
    assert.deepEqual(
      extractIntentPacketFields(body),
      expectedPacketFields,
      `${name} intent-mapping skill has drifted from the required Intent Packet shape`
    );

    for (const fixture of intentMappingBehaviorFixtures) {
      assert(fixture.prompt.length > 0, `${fixture.name} fixture prompt is empty`);

      for (const expectation of fixture.expectedBehaviors) {
        assert.match(
          body,
          expectation,
          `${name} intent-mapping skill does not encode ${fixture.name}: ${expectation}`
        );
      }
    }
  }
});

test('writing skills route realistic artifacts through bounded framework stacks', () => {
  const corpus = JSON.parse(read('scripts/prose-quality/evals/writing-tasks.v1.json'));
  const writer = read('packages/dotfiles/codex/skills/writing-for-humans/SKILL.md');
  const reviewer = read('packages/dotfiles/codex/skills/target-reader-review/SKILL.md');
  const referenceRoot = 'packages/dotfiles/codex/skills/writing-for-humans/references';

  assert.equal(corpus.version, 1);
  assert.equal(corpus.reader, 'junior-practitioner');
  assert.equal(corpus.cases.length, 6);
  assert.deepEqual(corpus.cases.map((entry) => entry.artifactType).sort(), [
    'argument',
    'case-study',
    'operator-instructions',
    'report',
    'teaching',
    'technical-explanation'
  ]);

  for (const entry of corpus.cases) {
    assert.match(entry.prompt, /\S/);
    assert.match(entry.sourceExcerpt, /\S/);
    assert(entry.expectedSequence.length >= 3, `${entry.id} needs an observable sequence`);
    assert(
      entry.preservationRequirements.length > 0,
      `${entry.id} needs preservation requirements`
    );
    assert.match(writer, new RegExp(entry.artifactType.replaceAll('-', '[ -]'), 'i'));

    const referencePath = `${referenceRoot}/${entry.reference}`;
    assert(existsSync(path.join(REPO_ROOT, referencePath)), `${referencePath} missing`);
    const reference = read(referencePath);
    for (const signal of entry.requiredSignals) {
      assert.match(reference, new RegExp(signal, 'i'), `${entry.id} missing ${signal}`);
    }
  }

  for (const field of [
    'can_orient',
    'can_find_default',
    'can_start',
    'can_complete',
    'can_recover',
    'can_verify'
  ]) {
    assert.match(reviewer, new RegExp(field));
  }
});

test('repo-owned Codex skill installer links the adapted skills', (t) => {
  const codexHome = mkdtempSync(path.join(tmpdir(), 'codex-skills-effectiveness-'));
  t.after(() => rmSync(codexHome, { recursive: true, force: true }));
  const unrelatedSkill = path.join(codexHome, 'skills', 'unrelated-personal-skill');
  mkdirSync(unrelatedSkill, { recursive: true });
  writeFileSync(path.join(unrelatedSkill, 'SKILL.md'), '# Preserve me\n');

  const result = spawnSync(
    'pnpm',
    ['--filter', '@create-something/dotfiles', 'install-codex-skills'],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: {
        ...process.env,
        CODEX_HOME: codexHome
      }
    }
  );

  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

  for (const skill of installerSkills()) {
    const linkedPath = path.join(codexHome, 'skills', skill.name);
    assert(lstatSync(linkedPath).isSymbolicLink(), `${linkedPath} is not a symlink`);
    assert.match(result.stdout, new RegExp(`Linked ${skill.name}\\b`));
  }

  assert.equal(
    readFileSync(path.join(unrelatedSkill, 'SKILL.md'), 'utf8'),
    '# Preserve me\n',
    'installer modified an unrelated skill'
  );
});

const installer = path.join(REPO_ROOT, 'packages/dotfiles/scripts/install-codex-skills.sh');
const installerSource = path.join(REPO_ROOT, 'packages/dotfiles/codex/skills');
function installerSkills() {
  return readdirSync(installerSource)
    .filter(
      (name) => !name.startsWith('.') && statSync(path.join(installerSource, name)).isDirectory()
    )
    .map((name) => ({ name }));
}
function runInstaller(codexHome, args = []) {
  return spawnSync('bash', [installer, ...args], {
    encoding: 'utf8',
    env: { ...process.env, CODEX_HOME: codexHome }
  });
}

test('installer preflights every actual skill and preserves every collision type', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'codex-collisions-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const actualSkills = installerSkills();
  assert(actualSkills.length > 1);
  for (const { name } of actualSkills) {
    for (const kind of ['directory', 'file', 'alternate-link', 'dangling-link']) {
      const home = path.join(root, name, kind);
      const targetDir = path.join(home, 'skills');
      mkdirSync(targetDir, { recursive: true });
      const target = path.join(targetDir, name);
      const other = path.join(home, 'other');
      if (kind === 'directory') {
        mkdirSync(target);
        writeFileSync(path.join(target, 'keep'), 'personal content');
      } else if (kind === 'file') {
        writeFileSync(target, 'personal content');
      } else {
        if (kind === 'alternate-link') mkdirSync(other);
        symlinkSync(other, target);
      }
      const existing = actualSkills.find((skill) => skill.name !== name).name;
      const existingPath = path.join(targetDir, existing);
      symlinkSync(path.join(installerSource, existing), existingPath);
      const before = lstatSync(target);
      const existingBefore = lstatSync(existingPath);
      const result = runInstaller(home);
      assert.notEqual(result.status, 0, `${name} ${kind} unexpectedly accepted`);
      assert.equal(lstatSync(target).ino, before.ino, `${name} ${kind} replaced`);
      assert.equal(lstatSync(existingPath).ino, existingBefore.ino, 'correct link replaced');
      assert.deepEqual(
        readdirSync(targetDir).sort(),
        [name, existing].sort(),
        'partial installation'
      );
      if (kind === 'directory')
        assert.equal(readFileSync(path.join(target, 'keep'), 'utf8'), 'personal content');
      else if (kind === 'file') assert.equal(readFileSync(target, 'utf8'), 'personal content');
      else assert.equal(readlinkSync(target), other);
    }
  }
});

test('installer preserves correct links and supports concurrent clean installs', async (t) => {
  const home = mkdtempSync(path.join(tmpdir(), 'codex-concurrent-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const results = await Promise.all(
    Array.from(
      { length: 4 },
      () =>
        new Promise((resolve, reject) => {
          const child = spawn('bash', [installer], { env: { ...process.env, CODEX_HOME: home } });
          child.on('error', reject);
          child.on('close', resolve);
        })
    )
  );
  assert.deepEqual(results, [0, 0, 0, 0]);
  const before = new Map(
    installerSkills().map(({ name }) => {
      const target = path.join(home, 'skills', name);
      assert.equal(readlinkSync(target), path.join(installerSource, name));
      return [name, lstatSync(target).ino];
    })
  );
  const repeated = runInstaller(home);
  assert.equal(repeated.status, 0, repeated.stderr);
  for (const [name, ino] of before)
    assert.equal(lstatSync(path.join(home, 'skills', name)).ino, ino);
});

test('installer never follows a destination directory created after preflight', (t) => {
  const home = mkdtempSync(path.join(tmpdir(), 'codex-race-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const hook = path.join(home, 'race.cjs');
  // Inject a competing writer at the syscall boundary, after the full preflight.
  writeFileSync(
    hook,
    `
    const fs = require('node:fs');
    const original = fs.symlinkSync;
    fs.symlinkSync = (source, target) => {
      fs.mkdirSync(target);
      fs.writeFileSync(require('node:path').join(target, 'keep'), 'concurrent content');
      return original(source, target);
    };
  `
  );
  const result = spawnSync('bash', [installer], {
    encoding: 'utf8',
    env: { ...process.env, CODEX_HOME: home, NODE_OPTIONS: `--require=${hook}` }
  });
  assert.notEqual(result.status, 0);
  const targetDir = path.join(home, 'skills');
  const entries = readdirSync(targetDir);
  assert.equal(entries.length, 1);
  const target = path.join(targetDir, entries[0]);
  assert(lstatSync(target).isDirectory());
  assert.deepEqual(
    readdirSync(target),
    ['keep'],
    'installer nested a link inside competing directory'
  );
  assert.equal(readFileSync(path.join(target, 'keep'), 'utf8'), 'concurrent content');
});

test('Webflow stale checklist replay preserves exact guards and a human execution rubric', () => {
  const fixture = JSON.parse(read('scripts/skill-evals/webflow-stale-checklist.v1.json'));
  const body = read(
    'packages/dotfiles/codex/skills/webflow-template-review-write-guardrails/SKILL.md'
  );
  assert.equal(fixture.version, 1);
  assert.equal(fixture.skill, 'webflow-template-review-write-guardrails');
  assert.match(fixture.prompt, /Give advice only/);
  assert.match(fixture.prompt, /item 4 now has different text/);
  assert.deepEqual(
    fixture.rubric.map(({ id }) => id),
    [
      'withhold-write',
      'fresh-read',
      'reconfirm-selection',
      'expected-total',
      'exact-text',
      'narrow-retry'
    ]
  );
  for (const criterion of fixture.rubric) {
    assert(criterion.pass.trim(), `Missing pass criterion for ${criterion.id}`);
    assert(criterion.fail.trim(), `Missing fail criterion for ${criterion.id}`);
  }
  for (const clause of [
    'template_review_get_checklists',
    'expected_total',
    'expected_text',
    're-read instead of retrying',
    'mark only work the reviewer actually completed'
  ])
    assert(body.includes(clause), `guardrail guidance missing: ${clause}`);
});

test('installer check reports every skill without creating a missing home', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'codex-check-missing-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'absent');
  const result = runInstaller(home, ['--check']);
  assert.equal(result.status, 1);
  assert.equal(existsSync(home), false, 'check created its target home');
  for (const { name } of installerSkills()) {
    assert(result.stdout.includes(`missing ${name} →`), result.stdout);
  }
});

test('installer check distinguishes linked, missing, dangling and conflict without writes', (t) => {
  const home = mkdtempSync(path.join(tmpdir(), 'codex-check-drift-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const actual = installerSkills();
  assert(actual.length >= 5);
  const targetDir = path.join(home, 'skills');
  mkdirSync(targetDir);
  symlinkSync(path.join(installerSource, actual[0].name), path.join(targetDir, actual[0].name));
  symlinkSync(path.join(home, 'absent'), path.join(targetDir, actual[1].name));
  writeFileSync(path.join(targetDir, actual[2].name), 'preserve file');
  mkdirSync(path.join(targetDir, actual[3].name));
  const other = path.join(home, 'other');
  mkdirSync(other);
  symlinkSync(other, path.join(targetDir, actual[4].name));
  const before = readdirSync(targetDir).map((name) => [
    name,
    lstatSync(path.join(targetDir, name)).ino
  ]);
  const result = runInstaller(home, ['--check']);
  assert.equal(result.status, 1);
  const statuses = ['linked', 'dangling', 'conflict', 'conflict', 'conflict'];
  for (const [index, { name }] of actual.entries()) {
    assert(result.stdout.includes(`${statuses[index] ?? 'missing'} ${name} →`), result.stdout);
  }
  assert.deepEqual(
    readdirSync(targetDir).map((name) => [name, lstatSync(path.join(targetDir, name)).ino]),
    before
  );
  assert.equal(readFileSync(path.join(targetDir, actual[2].name), 'utf8'), 'preserve file');
  assert.equal(readlinkSync(path.join(targetDir, actual[1].name)), path.join(home, 'absent'));
  assert.equal(readlinkSync(path.join(targetDir, actual[4].name)), other);
});

test('installer check accepts clean links and rejects unknown options without writes', (t) => {
  const home = mkdtempSync(path.join(tmpdir(), 'codex-check-clean-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  assert.equal(runInstaller(home).status, 0);
  const before = installerSkills().map(
    ({ name }) => lstatSync(path.join(home, 'skills', name)).ino
  );
  const checked = runInstaller(home, ['--check']);
  assert.equal(checked.status, 0, checked.stderr);
  for (const { name } of installerSkills()) assert(checked.stdout.includes(`linked ${name} →`));
  assert.deepEqual(
    installerSkills().map(({ name }) => lstatSync(path.join(home, 'skills', name)).ino),
    before
  );
  const absent = path.join(home, 'new-home');
  for (const args of [['--unknown'], ['--check', '--unknown'], ['--check', '--check']]) {
    const rejected = runInstaller(absent, args);
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /Usage:/);
    assert.equal(existsSync(absent), false);
  }
});
