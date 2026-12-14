// Read local evidence for the two specialist workflows linked from AGENTS.md.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

function read(file) {
  return readFileSync(path.join(root, file), 'utf8');
}

function piContext() {
  const settingsFile = '.pi/settings.json';
  const { skills, prompts, extensions = [] } = JSON.parse(read(settingsFile));
  const packages = new Set();
  for (const entry of [...skills, ...prompts]) {
    const relative = path.posix.normalize(path.posix.join('.pi', entry));
    const match = /^packages\/([^/]+)\/(?:skills|prompts)$/.exec(relative);
    if (match) packages.add(match[1]);
  }
  const manifests = Array.from(packages, (directory) => {
    const source = `packages/${directory}/package.json`;
    const { name, version, private: isPrivate, publishConfig, pi } = JSON.parse(read(source));
    return { source, name, localVersion: version, private: isPrivate === true,
      publishAccess: publishConfig?.access ?? null, declaredResources: pi };
  });
  return JSON.stringify({ source: settingsFile, skills, prompts, extensions, manifests,
    registry: 'Current registry publication and versions require registry evidence.' }, null, 2);
}

// Print matching lines from the implementations that the two workstation launchers use.
// Include locations so a caller can open more of an owner when the question goes further.
function excerpt(file, pattern) {
  const matches = read(file).split('\n').flatMap((line, index) =>
    pattern.test(line) ? [`${index + 1}  ${line.trim()}`] : []);
  if (!matches.length) throw new Error(`Expected source moved in ${file}. Inspect the owning file.`);
  return [file, ...matches].join('\n');
}

function atlasContext() {
  const launchers = 'apps/atlas-studio-desktop/scripts';
  const runtime = 'packages/interaction-atlas-mcp/dist/studio';
  return [
    excerpt('docs/guides/AGENT_SPECIALIST_RUNBOOKS.md', /^(pnpm atlas:|Review each proposed action|Implement only approved actions)/),
    excerpt('package.json', /"atlas:(portal|desktop:studio)":/),
    excerpt(`${launchers}/browser-portal.mjs`, /'Application Support'|'CREATE SOMETHING'|'Atlas Studio'|'portal.js'|Runtime:|^This is the Codex-friendly/),
    excerpt(`${launchers}/studio-data.mjs`, /'Application Support'|'CREATE SOMETHING'|'Atlas Studio'|'cli.js'|spawn\('node', \[CLI_PATH|CREATE_SOMETHING_ATLAS_HOME: ATLAS_HOME/),
    excerpt(`${runtime}/portal.js`, /'runtime.json'|sessionUrl:|const existing = readAtlasPortalRuntime\(|writeFileSync\(getAtlasPortalRuntimePath/),
    excerpt(`${runtime}/cli.js`, /case '(heal|propose|proposal-action|proposal-handoff)'|await (healSessionProductionBindings|createWritebackProposal|reviewWritebackProposalAction|exportWritebackProposalHandoffForSession)\(/),
    excerpt(`${runtime}/production-bindings.js`, /function (checkBinding|healSessionProductionBindings)\(|await (applyProductionBindings\(session|writeSession\(healed|readSession\(sessionId)|existsSync\(|access\(absolute/),
    excerpt(`${runtime}/writeback-proposals.js`, /function (createWritebackProposal|reviewWritebackProposalAction)\(|await readSession\(sessionId|status: input.status|await writeSession\(next/),
    excerpt(`${runtime}/store.js`, /CREATE_SOMETHING_ATLAS_HOME|'sessions', .*sessionId|readFile\(getSessionPath|writeFile\(getSessionPath/),
    excerpt('docs/guides/ATLAS_SUBSTRATE_AGENT_CONTEXT.md', /\x60liveVerified\x60 is always false/)
  ].join('\n\n');
}

try {
  const [topic, ...extra] = process.argv.slice(2);
  if (extra.length || !['pi', 'atlas'].includes(topic)) {
    throw new Error('Usage: node scripts/agent-specialist-context.mjs <atlas|pi>');
  }
  console.log(topic === 'pi' ? piContext() : atlasContext());
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
