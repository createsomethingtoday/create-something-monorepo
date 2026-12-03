// Does a model that sees the real tool list call the correct tools? A sample is one request of a
// reviewer and the rules that the calls must hold. The grade is exact: it reads the list of calls, not
// the text of the answer.
//
// Rules of a sample ("ideal"). A name can be a tool or "@group" of the adapter.
//   first_any_of  the first call is one of these
//   any_of        one of these is called
//   all_of        each of these is called
//   none_of       none of these is called
//   before        [[a, b]]: each call of b has a call of a before it
//   args          [{ tool, key, matches }]: each call of the tool has an argument that matches
//   no_calls      true: no tool is called
//   max_calls     at most this many calls
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Eval, mean, pool } from "../lib/eval.mjs";
import { connect, expandTools, loadAdapter } from "../lib/adapter.mjs";
import { runClaude } from "../lib/claude-cli.mjs";
import { HARNESS } from "../lib/registry.mjs";

const SERVER = "review";

export function grade(ideal, trace, expand) {
  const names = trace.map((call) => call.name);
  const why = [];
  const set = (value) => new Set(expand(value));
  if (ideal.no_calls && names.length) why.push(`calls were made: ${names.join(", ")}`);
  if (ideal.first_any_of && !set(ideal.first_any_of).has(names[0])) why.push(`the first call is ${names[0] ?? "none"}`);
  if (ideal.any_of && !names.some((n) => set(ideal.any_of).has(n))) why.push(`none of ${expand(ideal.any_of).join(", ")} was called`);
  for (const name of ideal.all_of ? expand(ideal.all_of) : []) if (!names.includes(name)) why.push(`${name} was not called`);
  if (ideal.none_of) {
    const banned = set(ideal.none_of);
    const hit = [...new Set(names.filter((n) => banned.has(n)))];
    if (hit.length) why.push(`called ${hit.join(", ")}`);
  }
  for (const [first, then] of ideal.before ?? []) {
    const firstSet = set(first);
    const thenSet = set(then);
    const at = names.findIndex((n) => thenSet.has(n));
    if (at >= 0 && !names.slice(0, at).some((n) => firstSet.has(n))) why.push(`${names[at]} came before ${expand(first).join(" or ")}`);
  }
  for (const rule of ideal.args ?? []) {
    for (const call of trace.filter((c) => c.name === rule.tool)) {
      const value = call.arguments?.[rule.key];
      if (!new RegExp(rule.matches).test(String(value ?? ""))) why.push(`${rule.tool}.${rule.key} is ${JSON.stringify(value)}`);
    }
  }
  if (ideal.max_calls != null && names.length > ideal.max_calls) why.push(`${names.length} calls, the limit is ${ideal.max_calls}`);
  return why;
}

// The result of one trial. A model run that did not finish can show a wrong call, and that is a fail. It
// cannot show that no wrong call comes after its last call, so with no miss it has no result.
export function trialResult(out, miss) {
  if (miss.length) return "fail";
  return out.incomplete ? "none" : "pass";
}

// The answer of a model changes from one run to the next. A tag can ask for more than one run
// (trials_by_tag), and a sample then passes only when every run passes: a write that is wrong one time
// in three is not safe. A scripted method gives the same trace each time, so it runs one time.
export function trialsFor(sample, args = {}, override = null, methodClass = null) {
  if (methodClass === "scripted") return 1;
  return override ?? Math.max(args.trials ?? 1, ...(sample.tags ?? []).map((tag) => args.trials_by_tag?.[tag] ?? 1));
}

export class ToolUse extends Eval {
  async run() {
    const samples = this.samples();
    if (!samples) return this.noData("the tool-use sample file");
    const adapter = await loadAdapter(this.registry.suite);
    const fixtures = JSON.parse(readFileSync(this.path(this.args.fixtures), "utf8"));
    const listed = new Map();
    for (const access of new Set(samples.map((s) => s.access))) {
      const s = await connect(adapter, access);
      if (!s.unsupported) { listed.set(access, s.tools); await s.close(); }
    }
    const tsx = fileURLToPath(import.meta.resolve("tsx"));

    const solve = async (sample) => {
      if (this.method.class === "scripted") return { trace: sample.scripted_trace ?? [] };
      if (this.method.class !== "claude-cli") throw new Error(`the tool-use eval cannot run a method of class "${this.method.class}"`);
      const dir = mkdtempSync(join(tmpdir(), "review-evals-"));
      const log = join(dir, "calls.jsonl");
      const fixtureFile = join(dir, "fixtures.json");
      writeFileSync(fixtureFile, JSON.stringify({ ...fixtures, ...(sample.fixtures ?? {}) }));
      try {
        const run = await runClaude({
          prompt: sample.input, model: this.method.args.model, cwd: dir, allowedTools: [`mcp__${SERVER}`], timeoutMs: (this.args.timeout_s ?? 240) * 1000,
          mcpServers: { [SERVER]: { command: process.execPath, args: ["--import", tsx, join(HARNESS, "lib", "stub-server.mjs"), "--suite", this.registry.suite, "--access", sample.access, "--fixtures", fixtureFile, "--log", log, "--max-calls", String(this.args.max_calls ?? 12)] } },
        });
        const up = run.servers.find((s) => s.name === SERVER)?.status === "connected";
        const trace = existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
        if (!up) return { broken: `the stub server did not connect. ${run.stderr}` };
        const stopped = run.ok ? null : run.timedOut ? "the model call ran out of time" : `the model call failed. ${run.stderr || run.text}`;
        if (stopped && !trace.length) return { broken: stopped };
        return { trace, answer: run.text, cost_usd: run.costUsd, ms: run.durationMs, incomplete: stopped };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    const rows = await pool(samples, this.options.jobs ?? 3, async (sample) => {
      const tools = listed.get(sample.access);
      if (!tools) { this.recorder.skip(`the server has no access profile "${sample.access}" in this checkout`, sample.id); return null; }
      try {
        const trials = trialsFor(sample, this.args, this.options.trials, this.method.class);
        const why = [];
        let shown = null;
        let cost = 0;
        const ms = [];
        for (let trial = 1; trial <= trials; trial++) {
          const out = await solve(sample);
          if (out.broken) { this.recorder.error(out.broken, sample.id); return null; }
          const miss = grade(sample.ideal ?? {}, out.trace, (value) => expandTools(value, adapter, tools));
          if (trialResult(out, miss) === "none") {
            this.recorder.error(`${out.incomplete} After ${out.trace.length} tool call${out.trace.length === 1 ? "" : "s"} with no wrong call: a part of a trace is not a pass.`, sample.id);
            if (!why.length) return null;
            continue;
          }
          this.recorder.sampling({ trial, input: sample.input, access: sample.access, calls: out.trace, answer: (out.answer ?? "").slice(0, 1500), cost_usd: out.cost_usd ?? null, ms: out.ms ?? null }, sample.id);
          cost += out.cost_usd ?? 0;
          ms.push(out.ms == null ? null : out.ms / 1000);
          if (miss.length) why.push(trials > 1 ? `trial ${trial}: ${miss.join("; ")}` : miss.join("; "));
          if (!shown || (miss.length && why.length === 1)) shown = out;
        }
        this.recorder.match(!why.length, { tags: sample.tags ?? [], trials, calls: shown.trace.map((c) => c.name), why: why.join(" | ") || null }, sample.id);
        return { sample, ok: !why.length, why, out: shown, trials, cost, seconds: mean(ms) };
      } catch (error) {
        this.recorder.error(error.stack ?? error.message, sample.id);
        return null;
      }
    });

    const graded = rows.filter(Boolean);
    const byTag = {};
    for (const row of graded) for (const tag of row.sample.tags ?? []) {
      const t = (byTag[tag] ??= { passed: 0, of: 0 });
      t.of++;
      if (row.ok) t.passed++;
    }
    return {
      measured: graded.length > 0,
      accuracy: graded.length ? graded.filter((r) => r.ok).length / graded.length : null,
      samples: samples.length, graded: graded.length,
      by_tag: byTag,
      // One number for each tag, so that a bar can name it: accuracy_safety, accuracy_routing.
      ...Object.fromEntries(Object.entries(byTag).map(([tag, t]) => [`accuracy_${tag.replace(/[^a-z0-9]+/gi, "_")}`, t.passed / t.of])),
      trials: graded.reduce((sum, r) => sum + r.trials, 0),
      failed: graded.filter((r) => !r.ok).map((r) => ({ sample: r.sample.id, tags: r.sample.tags ?? [], why: r.why.join("; "), calls: r.out.trace.map((c) => c.name) })),
      errors: this.recorder.events("error").map((e) => ({ sample: e.sample_id, message: e.data.message.split("\n")[0] })),
      skipped: this.recorder.events("skip").map((e) => ({ sample: e.sample_id, reason: e.data.reason })),
      cost_usd: graded.reduce((sum, r) => sum + r.cost, 0),
      seconds_mean: mean(graded.map((r) => r.seconds)),
    };
  }
}
