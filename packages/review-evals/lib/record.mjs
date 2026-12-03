// A run log is one JSONL file: the spec first, then one event for each thing measured, then the final
// report. Read it with any text tool. Nothing is kept in memory only.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";

const pad = (n) => String(n).padStart(2, "0");
export function newRunId(now = new Date()) {
  const stamp = `${String(now.getUTCFullYear()).slice(2)}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
  return stamp + randomBytes(4).toString("hex").toUpperCase();
}

export class Recorder {
  constructor(spec, file) {
    this.spec = spec;
    this.file = file;
    this.list = [];
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ spec }) + "\n");
  }
  event(type, data, sampleId) {
    if (!sampleId) throw new Error(`event "${type}" has no sample id`);
    const event = { run_id: this.spec.run_id, event_id: this.list.length, sample_id: sampleId, type, data, created_at: new Date().toISOString() };
    this.list.push(event);
    appendFileSync(this.file, JSON.stringify(event) + "\n");
    return event;
  }
  // One thing that either holds or does not, with the facts behind it.
  match(correct, data, sampleId) { return this.event("match", { correct: Boolean(correct), ...data }, sampleId); }
  metrics(data, sampleId) { return this.event("metrics", data, sampleId); }
  sampling(data, sampleId) { return this.event("sampling", data, sampleId); }
  // A number that was not measured must be visible as not measured.
  skip(reason, sampleId) { return this.event("skip", { reason }, sampleId); }
  error(message, sampleId) { return this.event("error", { message: String(message) }, sampleId); }
  events(type) { return type ? this.list.filter((e) => e.type === type) : this.list; }
  final(report) {
    this.report = report;
    appendFileSync(this.file, JSON.stringify({ final_report: report }) + "\n");
  }
}

export function readRun(file) {
  const run = { file, spec: null, events: [], final: null };
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    if (row.spec) run.spec = row.spec;
    else if (row.final_report) run.final = row.final_report;
    else run.events.push(row);
  }
  return run;
}

// The newest finished run for each (suite, method, eval id).
export function latestRuns(dir) {
  const latest = new Map();
  if (!existsSync(dir)) return latest;
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort()) {
    const run = readRun(join(dir, name));
    if (!run.spec || !run.final) continue;
    const key = `${run.spec.suite}|${run.spec.method}|${run.spec.eval_id}`;
    const before = latest.get(key);
    if (!before || before.spec.created_at < run.spec.created_at) latest.set(key, run);
  }
  return latest;
}
