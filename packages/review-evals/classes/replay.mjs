// How good is a draft review next to what the human reviewer wrote for the same version? The eval reads
// what is on disk: it starts no model. A review pipeline (the method, "arm:<folder>") wrote the drafts,
// and `evals judge` wrote one judgment for each draft.
//
// The data folder (args.data, private):
//   <ids_file>                       one version id on each line: the split
//   <set_dir>/<id>/input.json        the submission as the reviewer first saw it
//   <key_dir>/<id>.json              the decision of the reviewer (decision_class) and the text
//   runs/<arm>/<id>/run.json         cost, time, exit code of the draft contract check
//   runs/<arm>/<id>/draft.json       decision, findings (id, severity, evidence), not_tested
//                                    or { text }: a draft that is one text, with no decision and no findings
//   runs/<arm>/<id>/judgment.json    human_issues (blocking, class, match, matched_by), draft_findings (verdict)
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { validateDraftVerdicts } from "../lib/verdicts.mjs";
import { Eval, mean, ratio } from "../lib/eval.mjs";

const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const norm = (value) => String(value).replace(/\s+/g, " ").trim();
function* strings(value) {
  if (typeof value === "string") yield value;
  else if (Array.isArray(value)) for (const item of value) yield* strings(item);
  else if (value && typeof value === "object") for (const item of Object.values(value)) yield* strings(item);
}

// True when a quote that the draft says is from the record is in the record.
export function quoteInRecord(quote, inputFile) {
  const q = norm(quote ?? "");
  if (!q) return false;
  const raw = norm(readFileSync(inputFile, "utf8"));
  return raw.includes(q) || norm([...strings(json(inputFile))].join("\n")).includes(q);
}

export function readIds(file) {
  return readFileSync(file, "utf8").split(/\s+/).filter(Boolean);
}

export class ReviewReplay extends Eval {
  async run() {
    const root = this.path(this.args.data);
    if (this.method.class !== "arm") throw new Error('the replay eval scores drafts on disk: give the method as "arm:<folder>"');
    const armDir = join(root ?? "", "runs", this.method.args.arm);
    if (!root || !existsSync(armDir)) return this.noData(`the folder of arm "${this.method.args.arm}"`);
    const idsFile = this.args.ids_file ? join(root, this.args.ids_file) : null;
    let ids = idsFile ? readIds(idsFile) : readdirSync(armDir).sort();
    if (this.options.samples) ids = ids.filter((id) => this.options.samples.includes(id));
    const classes = new Set(this.args.record_classes ?? ["record", "page", "history", "policy"]);
    const setDir = join(root, this.args.set_dir ?? "set");
    const keyDir = join(root, this.args.key_dir ?? "key");

    const count = { runs: 0, drafts: 0, judged: 0, same: 0, escalate: 0, decided: 0, falseApprove: 0, falseChange: 0, textDrafts: 0, findingsJudged: 0, provSame: 0, prov: 0, blocking: 0, found: 0, strict: 0, recordIssues: 0, recordFound: 0, findings: 0, quoteBad: 0, checkPass: 0, checkRun: 0, labelHits: 0 };
    const unsupported = [];
    const notTested = [];
    const minutes = [];
    const cost = [];
    const botBlocking = {};
    const byClass = {};

    for (const id of ids) {
      const dir = join(armDir, id);
      if (!existsSync(join(dir, "run.json"))) { this.recorder.skip("the arm has no run for this version", id); continue; }
      const run = json(join(dir, "run.json"));
      count.runs++;
      count.labelHits += run.label_path_hits ?? 0;
      minutes.push(run.duration_ms == null ? null : run.duration_ms / 60000);
      cost.push(run.total_cost_usd ?? null);
      if (run.check_exit != null) { count.checkRun++; if (run.check_exit === 0) count.checkPass++; }
      if (run.is_error || !existsSync(join(dir, "draft.json"))) { this.recorder.error("the run wrote no draft", id); continue; }
      let draft;
      // Validate before any scoring: bad historical judgments must never lower an error bar.
      let judgment = null;
      try {
        draft = json(join(dir, "draft.json"));
        if (existsSync(join(dir, "judgment.json"))) {
          judgment = json(join(dir, "judgment.json"));
          validateDraftVerdicts(draft, judgment.draft_findings);
          if (!Array.isArray(judgment.human_issues)) throw new Error("reviewer issues must be a list");
        }
      } catch (error) {
        this.recorder.error(`invalid judgment: ${error.message}`, id);
        continue;
      }
      const key = json(join(keyDir, `${id}.json`));
      const approved = key.decision_class === "approved";
      count.drafts++;

      const hasFindings = Array.isArray(draft.findings);
      if (!hasFindings) count.textDrafts++;
      for (const finding of draft.findings ?? []) {
        if (finding.evidence?.label === "record" && !quoteInRecord(finding.evidence.quote, join(setDir, id, "input.json"))) count.quoteBad++;
      }
      if (hasFindings) notTested.push((draft.not_tested ?? []).length);
      const decision = draft.decision ?? null;
      if (decision != null) count.decided++;
      const sameDecision = ["approve", "request_changes", "reject"].includes(decision) && (decision === "approve") === approved;
      if (decision === "escalate") count.escalate++;
      else if (sameDecision) count.same++;
      // The costly error of a review draft: it approves what the reviewer did not approve.
      if (decision === "approve" && !approved) count.falseApprove++;
      if ((decision === "request_changes" || decision === "reject") && approved) count.falseChange++;
      const provisional = draft.provisional_decision ?? (decision !== "escalate" ? decision : null);
      if (["approve", "request_changes", "reject"].includes(provisional)) { count.prov++; if ((provisional === "approve") === approved) count.provSame++; }

      const row = { decision, reviewer: key.decision_class, same_decision: sameDecision };
      if (judgment) {
        count.judged++;
        const severity = new Map((draft.findings ?? []).map((f) => [f.id, f.severity]));
        if (hasFindings) { count.findingsJudged++; unsupported.push(judgment.draft_findings.filter((f) => f.verdict === "unsupported").length); }
        for (const finding of hasFindings ? judgment.draft_findings : []) {
          count.findings++;
          if (severity.get(finding.id) === "blocking") botBlocking[finding.verdict] = (botBlocking[finding.verdict] ?? 0) + 1;
        }
        let issues = 0;
        let found = 0;
        for (const issue of judgment.human_issues) {
          if (!issue.blocking || issue.class === "process") continue;
          const hit = issue.match === "found";
          issues++; count.blocking++;
          if (hit) { found++; count.found++; }
          if (hit && (issue.matched_by ?? []).some((fid) => severity.get(fid) === "blocking")) count.strict++;
          const c = (byClass[issue.class] ??= [0, 0]);
          c[1]++;
          if (hit) c[0]++;
          if (classes.has(issue.class)) { count.recordIssues++; if (hit) count.recordFound++; }
        }
        Object.assign(row, { reviewer_blocking_issues: issues, found });
      } else this.recorder.skip("the draft has no judgment: run `evals judge`", id);
      this.recorder.metrics(row, id);
    }

    return {
      measured: count.drafts > 0,
      arm: this.method.args.arm,
      reviews: ids.length, runs: count.runs, failures: count.runs - count.drafts, judged: count.judged,
      blocking_recall: ratio(count.found, count.blocking).value,
      blocking_found: ratio(count.found, count.blocking),
      found_and_marked_blocking: ratio(count.strict, count.blocking),
      record_page_recall: ratio(count.recordFound, count.recordIssues),
      bot_blocking: { matches_human: botBlocking.matches_human ?? 0, plausible_new: botBlocking.plausible_new ?? 0, unsupported: botBlocking.unsupported ?? 0 },
      unsupported_total: count.findingsJudged ? unsupported.reduce((a, b) => a + b, 0) : null,
      unsupported_mean: mean(unsupported),
      findings_mean: count.findingsJudged ? count.findings / count.findingsJudged : null,
      quote_not_in_record: count.drafts > count.textDrafts ? count.quoteBad : null,
      same_decision: ratio(count.same, count.decided).value,
      same_decision_count: ratio(count.same, count.decided),
      escalate: count.decided ? count.escalate : null,
      false_approvals: count.decided ? count.falseApprove : null,
      false_change_requests: count.decided ? count.falseChange : null,
      text_drafts: count.textDrafts,
      same_provisional_decision: ratio(count.provSame, count.prov),
      contract_check: ratio(count.checkPass, count.checkRun),
      by_class: Object.fromEntries(Object.entries(byClass).sort().map(([k, [num, den]]) => [k, ratio(num, den)])),
      not_tested_mean: mean(notTested),
      minutes_mean: mean(minutes),
      cost_usd_mean: mean(cost),
      label_path_hits: count.labelHits,
      skipped: this.recorder.events("skip").map((e) => ({ sample: e.sample_id, reason: e.data.reason })),
    };
  }
}
