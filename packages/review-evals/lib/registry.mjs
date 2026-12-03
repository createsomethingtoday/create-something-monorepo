// The registry. Every eval, eval set and method is a YAML entry. A suite (one MCP server) has its own
// registry folder; the registry of this package holds what every suite shares.
// An eval has an alias ("tool-use") that points at one versioned id ("tool-use.dev.v1"). Change what an
// eval measures: write a new version, so that old run logs stay comparable with each other.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

export const HARNESS = dirname(dirname(fileURLToPath(import.meta.url)));
const SUITES = JSON.parse(readFileSync(join(HARNESS, "suites.json"), "utf8"));

// Data of real reviews and every run log stay out of the repository, which is public.
export const home = () => resolve(process.env.REVIEW_EVALS_HOME ?? join(homedir(), ".config", "webflow-automation", "review-evals"));

export function suiteDir(suite) {
  if (!SUITES[suite]) throw new Error(`no suite "${suite}". Known: ${Object.keys(SUITES).join(", ")}`);
  return resolve(HARNESS, SUITES[suite]);
}
export const suiteNames = () => Object.keys(SUITES);

function loadDir(root, name, into) {
  const dir = join(root, "registry", name);
  if (!existsSync(dir)) return;
  for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort()) {
    const doc = YAML.parse(readFileSync(join(dir, file), "utf8")) ?? {};
    for (const [key, value] of Object.entries(doc)) {
      if (key in into) throw new Error(`registry/${name}: "${key}" is defined twice (again in ${join(dir, file)})`);
      into[key] = { ...value, _file: join(dir, file) };
    }
  }
}

export function loadRegistry(suite) {
  const dir = suiteDir(suite);
  const reg = { suite, dir, evals: {}, sets: {}, methods: {} };
  for (const root of [HARNESS, dir]) {
    loadDir(root, "evals", reg.evals);
    loadDir(root, "eval_sets", reg.sets);
    loadDir(root, "methods", reg.methods);
  }
  return reg;
}

// "tool-use" or "tool-use.dev.v1" -> { name, id, split, version, class, args, description, metrics, gates }
// An eval has one bar ("gate") or a list of bars ("gates").
export function resolveEval(reg, name) {
  const entry = reg.evals[name];
  if (!entry) throw new Error(`no eval "${name}" in suite "${reg.suite}". Known: ${Object.keys(reg.evals).filter((k) => reg.evals[k].id).join(", ")}`);
  const alias = entry.id ? entry : Object.values(reg.evals).find((e) => e.id === name) ?? {};
  const id = entry.id ?? name;
  const spec = reg.evals[id];
  if (!spec?.class) throw new Error(`eval "${id}" has no class (${entry._file})`);
  const [base, split = "", version = ""] = id.split(".");
  return { name: base, id, split, version, class: spec.class, args: spec.args ?? {}, description: alias.description ?? spec.description ?? "", metrics: alias.metrics ?? [], gates: alias.gates ?? (alias.gate ? [alias.gate] : []) };
}

// A method is the thing under test: the server code, a model that uses the tools, or a folder of drafts
// that a review pipeline wrote ("arm:<folder>" names one with no registry entry).
export function resolveMethod(reg, name) {
  if (name.startsWith("arm:")) return { name, class: "arm", description: "Drafts on disk.", args: { arm: name.slice(4) } };
  const entry = reg.methods[name];
  if (!entry) throw new Error(`no method "${name}". Known: ${Object.keys(reg.methods).join(", ")}, arm:<folder>`);
  return { name, class: entry.class, description: entry.description ?? "", args: entry.args ?? {} };
}

export function readJsonl(file) {
  return readFileSync(file, "utf8").split("\n").map((line, i) => [line, i]).filter(([line]) => line.trim() && !line.startsWith("//")).map(([line, i]) => {
    try { return JSON.parse(line); } catch (error) { throw new Error(`${file} line ${i + 1}: ${error.message}`); }
  });
}

// A data path in a registry entry. "private:x" is under the private home; the rest is under the suite's
// registry/data. A private path that is not on this machine gives null: the eval then records a skip.
export function dataPath(reg, value) {
  if (value == null) return null;
  const text = String(value);
  if (text.startsWith("private:")) return join(home(), "data", reg.suite, text.slice(8));
  return isAbsolute(text) ? text : join(reg.dir, "registry", "data", text);
}
