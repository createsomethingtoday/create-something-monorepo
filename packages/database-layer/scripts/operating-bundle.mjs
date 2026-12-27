#!/usr/bin/env node
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  evaluateOperatingBundle,
  planOperatingBundleChange,
  resolveOperatingBundleZoom,
  projectOperatingBundleToAtlasCanvas,
  projectOperatingBundleToDrawDocument
} from './lib/operating-bundle-runtime.mjs';

const defaultBundle = fileURLToPath(
  new URL('../contracts/operating-bundle/v1/examples/release-promotion.operating-bundle.json', import.meta.url)
);
const readJson = (filePath) => JSON.parse(fs.readFileSync(filePath, 'utf8'));
const usage =
  'Usage: node scripts/operating-bundle.mjs check [bundle.json] | simulate [bundle.json] | plan <baseline.json> <proposed.json> [protected-node-id ...] | zoom [bundle.json] [step ...] | project [bundle.json] --format atlas|draw [--zoom step1,step2]';

try {
  const [command = 'check', ...args] = process.argv.slice(2);
  let output;

  if (command === 'check') {
    const file = args[0] ?? defaultBundle;
    const { evaluation } = evaluateOperatingBundle(readJson(file));
    output = evaluation;
    if (!evaluation.simulation.allPassed || evaluation.simulation.failedCount > 0) process.exitCode = 1;
  } else if (command === 'simulate') {
    const file = args[0] ?? defaultBundle;
    const { evaluation } = evaluateOperatingBundle(readJson(file));
    output = {
      bundleId: evaluation.bundleId,
      authority: evaluation.authority,
      verification: evaluation.verification,
      simulation: evaluation.simulation
    };
    if (!evaluation.simulation.allPassed || evaluation.simulation.failedCount > 0) process.exitCode = 1;
  } else if (command === 'plan') {
    if (args.length < 2) throw new Error(usage);
    output = planOperatingBundleChange(readJson(args[0]), readJson(args[1]), {
      protectedNodeIds: args.slice(2)
    });
    if (!output.protectedContractsSatisfied) process.exitCode = 1;
  } else if (command === 'zoom') {
    const hasFile = args[0] && fs.existsSync(args[0]);
    const file = hasFile ? args[0] : defaultBundle;
    const zoomPath = hasFile ? args.slice(1) : args;
    const { bundle, evaluation } = evaluateOperatingBundle(readJson(file));
    output = resolveOperatingBundleZoom(bundle, zoomPath, evaluation);
  } else if (command === 'project') {
    let file = defaultBundle;
    let format = 'draw';
    let zoomPath = [];
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i];
      if (arg === '--format') {
        format = args[++i] ?? '';
      } else if (arg === '--zoom') {
        zoomPath = (args[++i] ?? '').split(',').filter(Boolean);
      } else if (!arg.startsWith('--')) {
        file = arg;
      } else {
        throw new Error(usage);
      }
    }
    if (format !== 'atlas' && format !== 'draw') throw new Error(usage);
    const { bundle, evaluation } = evaluateOperatingBundle(readJson(file));
    output =
      format === 'atlas'
        ? projectOperatingBundleToAtlasCanvas(bundle, { zoomPath, evaluation })
        : projectOperatingBundleToDrawDocument(bundle, { zoomPath, evaluation });
  } else {
    throw new Error(usage);
  }

  console.log(JSON.stringify(output, null, 2));
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
}
