// The base of every eval class. An eval reads its samples, scores each one, records events and returns
// the numbers of the final report.
import { existsSync } from "node:fs";
import { dataPath, readJsonl } from "./registry.mjs";

export class Eval {
  constructor({ spec, method, recorder, options, registry }) {
    this.spec = spec;
    this.args = spec.args;
    this.method = method;
    this.recorder = recorder;
    this.options = options;
    this.registry = registry;
  }

  path(value) { return dataPath(this.registry, value); }

  // The samples of the run, or null when the data is not on this machine.
  samples(key = "samples_jsonl") {
    const file = this.path(this.args[key]);
    if (!file || !existsSync(file)) return null;
    let list = readJsonl(file);
    if (this.options.samples) list = list.filter((s) => this.options.samples.includes(s.id));
    if (this.options.limit) list = list.slice(0, this.options.limit);
    return list;
  }

  noData(what) {
    this.recorder.skip(`${what} is not on this machine`, "data");
    return { measured: false, reason: `${what} is not on this machine` };
  }

  async run() { throw new Error("run is not written"); }
}

// Run `work` on each item, at most `jobs` at one time. Results keep the order of the items.
export async function pool(items, jobs, work) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, items.length)) }, worker));
  return results;
}

export const ratio = (num, den) => ({ num, den, value: den ? num / den : null });
export const mean = (list) => {
  const kept = list.filter((x) => x != null);
  return kept.length ? kept.reduce((a, b) => a + b, 0) / kept.length : null;
};
