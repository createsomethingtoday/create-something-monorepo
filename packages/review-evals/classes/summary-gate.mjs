// An eval chain of a suite has its own runner and scorer and writes one summary file. This class reads
// that file, so the result of the chain is in the same scorecard and under the same bar rules as the
// other evals. It starts nothing.
//
// The summary: numbers at the top level, and promotion_gate { status, reasons } from the scorer.
import { existsSync, readFileSync } from "node:fs";
import { Eval } from "../lib/eval.mjs";

export class SummaryGate extends Eval {
  async run() {
    const file = this.path(this.args.summary);
    if (!file || !existsSync(file)) return this.noData(`the summary file of the chain (${this.args.made_by ?? "see the suite README"})`);
    const summary = JSON.parse(readFileSync(file, "utf8"));
    const numbers = Object.fromEntries(Object.entries(summary).filter(([, value]) => typeof value === "number"));
    const status = summary.promotion_gate?.status ?? null;
    const ready = this.args.ready_status ?? "candidate_for_human_review";
    this.recorder.metrics({ ...numbers, gate_status: status }, "summary");
    return {
      measured: true,
      generated_at: summary.generated_at ?? null,
      ...numbers,
      gate_status: status,
      gate_reasons: summary.promotion_gate?.reasons ?? [],
      // 1 when the scorer of the chain says that a person can look at a promotion. It is never an approval.
      promotion_ready: status == null ? null : Number(status === ready),
    };
  }
}
