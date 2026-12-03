// The bar of an eval and one scorecard from the newest run of each (suite, method, eval).

// A bar in the registry: { metric, min or max, mode }. Mode "report" prints the result and never fails
// a command. Mode "enforce" makes the command exit with 1 when the bar is not met.
// `errors` is the number of samples that gave no score. With an error the run is not complete, so no bar
// is met: the samples that did get a score must not make a green result.
export function gateOf(gate, report, errors = 0) {
  if (!gate) return null;
  const value = report[gate.metric];
  const bar = gate.min != null ? `${gate.metric} ${gate.min} or more` : gate.max === 0 ? `${gate.metric} 0` : `${gate.metric} ${gate.max} or less`;
  const mode = gate.mode ?? "report";
  if (value == null) return { ...gate, mode, value: null, pass: false, measured: false, text: `${bar}: not measured (${mode})` };
  if (errors > 0) return { ...gate, mode, value, pass: false, measured: true, text: `${bar}: NOT met, ${errors} sample${errors === 1 ? "" : "s"} gave an error and the run is not complete (${fmt(value)} on the other samples, ${mode})` };
  const pass = gate.min != null ? value >= gate.min : value <= gate.max;
  return { ...gate, mode, value, pass, measured: true, text: `${bar}: ${pass ? "met" : "NOT met"} at ${fmt(value)} (${mode})` };
}

const fmt = (value) => (value == null ? "not measured" : Number.isInteger(value) ? String(value) : value.toFixed(3));

export function scorecard(latest, suite) {
  const runs = [...latest.values()].filter((run) => !suite || run.spec.suite === suite).sort((a, b) => `${a.spec.suite}${a.spec.eval_id}${a.spec.method}`.localeCompare(`${b.spec.suite}${b.spec.eval_id}${b.spec.method}`));
  const lines = ["# Review evals scorecard", "", `Newest finished run of each suite, eval and method. Made ${new Date().toISOString()}.`, "",
    "| Suite | Eval | Method | Result | Bar | Not measured | Run |", "|---|---|---|---|---|---|---|"];
  for (const run of runs) {
    const report = run.final;
    const metric = run.spec.gate?.metric ?? Object.keys(report).find((key) => typeof report[key] === "number");
    const count = report.checks ?? report.graded ?? report.reviews ?? report.items ?? "";
    const result = report.measured === false ? "not measured" : `${metric} ${fmt(report[metric])}${count === "" ? "" : ` (n ${count})`}`;
    const skipped = (report.skipped?.length ?? 0) + (report.errors?.length ?? (typeof report.errors === "number" ? report.errors : 0));
    lines.push(`| ${run.spec.suite} | ${run.spec.eval_id} | ${run.spec.method} | ${result} | ${(report.gates ?? (report.gate ? [report.gate] : [])).map((gate) => gate.text).join("<br>") || "none"} | ${report.measured === false ? report.reason : skipped || ""} | ${run.spec.run_id} |`);
  }
  if (!runs.length) lines.push("| no finished run | | | | | | |");
  return lines.join("\n") + "\n";
}
