#!/usr/bin/env node
// Evals for the review MCP servers. A run scores one method with one eval of one suite and writes a
// JSONL log under the private home (not in the repository).
//
//   evals list   --suite <suite>
//   evals run    <method> <eval>     --suite <suite> [--sample a,b] [--limit n] [--jobs n] [--trials n] [--enforce]
//   evals set    <method> <eval set> --suite <suite> [same options]
//   evals label  <arm>               --suite <suite>   a person labels judge decisions in the terminal
//   evals judge  <arm>               --suite <suite> [--ids-file name] [--model sonnet] [--jobs n] [--force]
//   evals labels <arm>               --suite <suite> [--n 40] [--seed 7]
//   evals report [--suite <suite>] [--out file.md]
//
// A method is the thing under test: "server", a model ("claude-haiku"), or "arm:<folder>" for drafts on disk.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { HARNESS, home, loadRegistry, resolveEval, resolveMethod, suiteNames } from "./lib/registry.mjs";
import { Recorder, latestRuns, newRunId } from "./lib/record.mjs";
import { gateOf, scorecard } from "./lib/report.mjs";

// Flags can be before or after the command, so a package script can fix the suite.
const rest = process.argv.slice(2).filter((arg) => arg !== "--");
const positional = [];
const flags = {};
const SWITCHES = new Set(["enforce", "force"]);
for (let i = 0; i < rest.length; i++) {
  if (!rest[i].startsWith("--")) { positional.push(rest[i]); continue; }
  const name = rest[i].slice(2);
  flags[name] = !SWITCHES.has(name) && rest[i + 1] && !rest[i + 1].startsWith("--") ? rest[++i] : true;
}
const command = positional.shift();
const RUNS = resolve(flags.runs ?? join(home(), "runs"));
const commit = () => { try { return execFileSync("git", ["-C", HARNESS, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(); } catch { return null; } };
const needSuite = () => { if (!flags.suite) throw new Error(`give --suite (${suiteNames().join(" or ")})`); return loadRegistry(flags.suite); };

async function classOf(name) {
  const [file, exported] = name.split(":");
  const module = await import(`./classes/${file}.mjs`);
  if (!module[exported]) throw new Error(`classes/${file}.mjs has no export "${exported}"`);
  return module[exported];
}

async function runOne(registry, methodName, evalName) {
  const method = resolveMethod(registry, methodName);
  const spec = resolveEval(registry, evalName);
  const runId = newRunId();
  const recorder = new Recorder({
    run_id: runId, created_at: new Date().toISOString(), suite: registry.suite, method: method.name, method_spec: method,
    eval_name: evalName, eval_id: spec.id, base_eval: spec.name, split: spec.split, gate: spec.gates[0] ?? null, gates: spec.gates,
    run_config: { samples: flags.sample ?? "all", limit: flags.limit ?? null, commit: commit(), args: spec.args },
  }, join(RUNS, `${runId}_${registry.suite}_${method.name.replace(/[^\w.-]/g, "-")}_${spec.id}.jsonl`));
  const options = { samples: flags.sample ? String(flags.sample).split(",") : null, limit: flags.limit ? Number(flags.limit) : null, jobs: flags.jobs ? Number(flags.jobs) : undefined, trials: flags.trials ? Number(flags.trials) : null };
  const Class = await classOf(spec.class);
  console.log(`run ${runId}: ${method.name} on ${registry.suite}/${spec.id}`);
  const report = await new Class({ spec, method, recorder, options, registry }).run();
  const errors = recorder.events("error").length;
  report.gates = spec.gates.map((gate) => gateOf(gate, report, errors));
  report.gate = report.gates[0] ?? null;
  recorder.final(report);
  for (const event of recorder.events("skip")) console.log(`  not measured ${event.sample_id}: ${event.data.reason}`);
  for (const event of recorder.events("error")) console.log(`  ERROR ${event.sample_id}: ${event.data.message.split("\n")[0]}`);
  for (const item of report.failed ?? []) console.log(`  failed ${item.sample}: ${item.why}`);
  const numbers = Object.entries(report).filter(([, v]) => typeof v === "number").map(([k, v]) => `${k} ${Number.isInteger(v) ? v : v.toFixed(3)}`);
  console.log(`  ${numbers.join(", ") || "no number"}`);
  for (const gate of report.gates) console.log(`  bar: ${gate.text}`);
  console.log(`  log: ${recorder.file}`);
  return report;
}

async function main() {
  if (command === "list") {
    const registry = needSuite();
    console.log(`Evals of suite "${registry.suite}":`);
    for (const [name, entry] of Object.entries(registry.evals)) if (entry.id) console.log(`  ${name.padEnd(20)} ${entry.id.padEnd(28)} ${entry.description ?? ""}`);
    console.log("Eval sets:");
    for (const [name, entry] of Object.entries(registry.sets)) console.log(`  ${name.padEnd(20)} ${entry.evals.join(", ")}`);
    console.log("Methods:");
    for (const [name, entry] of Object.entries(registry.methods)) console.log(`  ${name.padEnd(20)} ${entry.description ?? ""}`);
    console.log(`  ${"arm:<folder>".padEnd(20)} Drafts that a review pipeline wrote, under the private data folder.`);
    return 0;
  }
  if (command === "run" || command === "set") {
    const registry = needSuite();
    const [methodName, name] = positional;
    if (!methodName || !name) throw new Error(`usage: evals ${command} <method> <${command === "set" ? "eval set" : "eval"}> --suite <suite>`);
    const names = command === "set" ? registry.sets[name]?.evals : [name];
    if (!names) throw new Error(`no eval set "${name}". Known: ${Object.keys(registry.sets).join(", ")}`);
    let blocked = false;
    for (const evalName of names) {
      const report = await runOne(registry, methodName, evalName);
      if (report.gates.some((gate) => !gate.pass && (gate.mode === "enforce" || flags.enforce))) blocked = true;
    }
    return blocked ? 1 : 0;
  }
  if (command === "judge" || command === "labels" || command === "label") {
    const registry = needSuite();
    const judge = await import("./lib/judge.mjs");
    return judge[command](registry, positional[0], flags);
  }
  if (command === "report") {
    const text = scorecard(latestRuns(RUNS), flags.suite ?? null);
    if (flags.out) writeFileSync(resolve(flags.out), text);
    console.log(text);
    return 0;
  }
  console.log("usage: evals list | run <method> <eval> | set <method> <eval set> | judge <arm> | labels <arm> | label <arm> | report   (with --suite)");
  return command ? 1 : 0;
}

main().then((code) => process.exit(code), (error) => { console.error(error.message); process.exit(1); });
