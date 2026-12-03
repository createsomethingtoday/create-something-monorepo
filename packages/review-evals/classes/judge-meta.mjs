// Is the judge of the replay eval correct? A score that a model gave is trusted only when the model
// agrees with labels. Two kinds of label:
//   mechanical  a draft finding says that its quote is from the record, and the quote is not in the
//               record. The judge must answer "unsupported". A program makes these labels.
//   human       judge-labels/<arm>.jsonl, made by a person from the sheet of `evals labels <arm>`.
// The eval reads the judgments on disk. It starts no model.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Eval, ratio } from "../lib/eval.mjs";
import { readJsonl } from "../lib/registry.mjs";
import { quoteInRecord, readIds } from "./replay.mjs";

const json = (file) => JSON.parse(readFileSync(file, "utf8"));
// The low end of the 95% interval (Wilson) of a share. 36 of 40 is 0.90, and the low end is 0.77.
export function wilsonLow(agree, of) {
  if (!of) return null;
  const z = 1.96;
  const p = agree / of;
  return (p + (z * z) / (2 * of) - z * Math.sqrt((p * (1 - p)) / of + (z * z) / (4 * of * of))) / (1 + (z * z) / of);
}

export class JudgeMeta extends Eval {
  async run() {
    const root = this.path(this.args.data);
    if (this.method.class !== "arm") throw new Error('the judge meta-eval reads judgments on disk: give the method as "arm:<folder>"');
    const runsDir = join(root ?? "", "runs");
    if (!root || !existsSync(runsDir)) return this.noData("the replay data folder");
    // "arm:*" reads every arm that has a judgment. The mechanical labels are few in one arm.
    const arms = this.method.args.arm === "*" ? readdirSync(runsDir).filter((name) => statSync(join(runsDir, name)).isDirectory()).sort() : [this.method.args.arm];
    const wanted = this.args.ids_file ? new Set(readIds(join(root, this.args.ids_file))) : null;
    const setDir = join(root, this.args.set_dir ?? "set");
    const mechanical = { agree: 0, of: 0, ambiguous: 0 };
    const human = { agree: 0, of: 0 };
    let judged = 0;

    for (const arm of arms) {
      const armDir = join(runsDir, arm);
      if (!existsSync(armDir)) return this.noData(`the folder of arm "${arm}"`);
      const judgments = new Map();
      for (const id of readdirSync(armDir).sort()) {
        if (wanted && !wanted.has(id)) continue;
        const dir = join(armDir, id);
        if (existsSync(join(dir, "judgment.json")) && existsSync(join(dir, "draft.json"))) judgments.set(id, { judgment: json(join(dir, "judgment.json")), draft: json(join(dir, "draft.json")) });
      }
      judged += judgments.size;

      for (const [id, { judgment, draft }] of judgments) {
        const verdict = new Map(judgment.draft_findings.map((f) => [f.id, f.verdict]));
        for (const finding of draft.findings ?? []) {
          if (finding.evidence?.label !== "record" || quoteInRecord(finding.evidence.quote, join(setDir, id, "input.json"))) continue;
          const got = verdict.get(finding.id) ?? "no verdict";
          // The judge prompt lists "matches_human" first, so a finding with a bad quote that a reviewer
          // also wrote can have that verdict. The label does not decide such a finding.
          if (got === "matches_human") { mechanical.ambiguous++; continue; }
          mechanical.of++;
          if (got === "unsupported") mechanical.agree++;
          this.recorder.match(got === "unsupported", { label_source: "mechanical", expected: "unsupported", judge: got }, `${arm}/${id}/${finding.id}`);
        }
      }

      const labelFile = join(root, "judge-labels", `${arm}.jsonl`);
      if (!existsSync(labelFile)) continue;
      for (const row of readJsonl(labelFile)) {
        const entry = judgments.get(row.version);
        if (!entry || !row.label) continue;
        const got = row.kind === "issue"
          ? (entry.judgment.human_issues.find((i) => i.id === row.id)?.match === "found" ? "found" : "missed")
          : entry.judgment.draft_findings.find((f) => f.id === row.id)?.verdict ?? "no verdict";
        human.of++;
        if (got === row.label) human.agree++;
        this.recorder.match(got === row.label, { label_source: "human", kind: row.kind, expected: row.label, judge: got }, `${arm}/${row.version}/${row.id}`);
      }
    }
    if (!judged) return this.noData(`a judgment of arm "${this.method.args.arm}"`);
    if (!human.of) this.recorder.skip("no labels by a person: run `evals labels <arm>`, then `evals label <arm>`", "human-labels");

    return {
      measured: true,
      arm: this.method.args.arm, arms: arms.length, judgments: judged,
      items: mechanical.of + human.of,
      human_agreement: ratio(human.agree, human.of).value,
      human_agreement_low: wilsonLow(human.agree, human.of),
      human_labels: human.of,
      mechanical_agreement: ratio(mechanical.agree, mechanical.of).value,
      mechanical_labels: mechanical.of,
      mechanical_ambiguous: mechanical.ambiguous,
      skipped: this.recorder.events("skip").map((e) => ({ sample: e.sample_id, reason: e.data.reason })),
    };
  }
}
