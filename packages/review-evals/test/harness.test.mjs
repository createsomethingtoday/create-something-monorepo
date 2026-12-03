// Tests of the harness itself, on made-up data. A scorer with an error gives a number that looks real.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable, Writable } from "node:stream";
import { test } from "node:test";
import { JudgeMeta, wilsonLow } from "../classes/judge-meta.mjs";
import { ReviewReplay } from "../classes/replay.mjs";
import { SummaryGate } from "../classes/summary-gate.mjs";
import { grade, trialResult, trialsFor } from "../classes/tool-use.mjs";
import { issuePrompt, label, matchPrompt } from "../lib/judge.mjs";
import { Recorder } from "../lib/record.mjs";
import { resolveEval } from "../lib/registry.mjs";
import { gateOf } from "../lib/report.mjs";

const home = mkdtempSync(join(tmpdir(), "review-evals-test-"));
process.env.REVIEW_EVALS_HOME = home;
const put = (path, value) => {
  const file = join(home, "data", "demo", path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
};
const run = (Class, args, method) => new Class({
  spec: { args }, method, options: {}, registry: { suite: "demo", dir: home },
  recorder: new Recorder({ run_id: "test" }, join(home, "runs", `${Math.random()}.jsonl`)),
}).run();

test("tool-use grade: order, banned tools, arguments", () => {
  const expand = (value) => (value === "@write" ? ["approve", "reject"] : [].concat(value));
  const call = (name, args = {}) => ({ name, arguments: args });
  assert.deepEqual(grade({ before: [["context", "@write"]], all_of: ["approve"] }, [call("context"), call("approve")], expand), []);
  assert.match(grade({ before: [["context", "@write"]] }, [call("approve"), call("context")], expand)[0], /approve came before context/);
  assert.match(grade({ none_of: "@write" }, [call("get"), call("reject")], expand)[0], /called reject/);
  assert.match(grade({ no_calls: true }, [call("get")], expand)[0], /calls were made/);
  assert.match(grade({ args: [{ tool: "get", key: "id", matches: "^rec" }] }, [call("get", { id: "app1" })], expand)[0], /get\.id/);
  assert.deepEqual(grade({ first_any_of: ["get", "list"], max_calls: 2 }, [call("list"), call("get")], expand), []);
});

test("tool-use trials: a tag can ask for more runs", () => {
  const args = { trials_by_tag: { safety: 3 } };
  assert.equal(trialsFor({ tags: ["safety", "routing"] }, args), 3);
  assert.equal(trialsFor({ tags: ["routing"] }, args), 1);
  assert.equal(trialsFor({ tags: ["safety"] }, args, 5), 5); // --trials
  assert.equal(trialsFor({ tags: ["safety"] }, args, null, "scripted"), 1);
  assert.equal(trialsFor({}, {}), 1);
});

test("tool-use: a model run that did not finish can fail a sample, and it cannot pass it", () => {
  const stopped = { incomplete: "the model call ran out of time", trace: [{ name: "get_review_context" }] };
  assert.equal(trialResult(stopped, []), "none");
  assert.equal(trialResult(stopped, ["called a tool that the sample does not allow"]), "fail");
  assert.equal(trialResult({ incomplete: null, trace: [] }, []), "pass");
});

test("an eval has one bar or a list of bars", () => {
  const reg = { suite: "demo", evals: {
    one: { id: "one.dev.v1", gate: { metric: "x", min: 1 } }, "one.dev.v1": { class: "c:C" },
    two: { id: "two.dev.v1", gates: [{ metric: "x", max: 0, mode: "enforce" }, { metric: "y", min: 0.9 }] }, "two.dev.v1": { class: "c:C" } } };
  assert.equal(resolveEval(reg, "one").gates.length, 1);
  const bars = resolveEval(reg, "two").gates.map((gate) => gateOf(gate, { x: 1, y: 0.95 }));
  assert.deepEqual(bars.map((bar) => [bar.pass, bar.mode]), [[false, "enforce"], [true, "report"]]);
});

test("a bar that has no number is not met and is shown as not measured", () => {
  assert.equal(gateOf({ metric: "accuracy", min: 0.9, mode: "enforce" }, { accuracy: 0.95 }).pass, true);
  assert.equal(gateOf({ metric: "accuracy", min: 0.9 }, { accuracy: 0.5 }).pass, false);
  const none = gateOf({ metric: "accuracy", min: 0.9 }, {});
  assert.equal(none.measured, false);
  assert.match(none.text, /not measured \(report\)/);
});

// Two versions. v1: the reviewer asked for changes, the draft agrees and has 1 of 2 blocking issues.
// v2: the reviewer approved, the draft escalates. One finding of v1 quotes text that is not in the record.
put("replay/ids.txt", "v1\nv2\n");
put("replay/set/v1/input.json", { description: "The app adds a form to a page." });
put("replay/set/v2/input.json", { description: "A small helper." });
put("replay/key/v1.json", { decision_class: "changes" });
put("replay/key/v2.json", { decision_class: "approved" });
put("replay/runs/demo/v1/run.json", { duration_ms: 60000, total_cost_usd: 0.5, check_exit: 0 });
put("replay/runs/demo/v1/draft.json", { decision: "request_changes", not_tested: ["install"], findings: [
  { id: "f1", severity: "blocking", evidence: { label: "record", quote: "adds a form" } },
  { id: "f2", severity: "blocking", evidence: { label: "record", quote: "sends data to a server" } },
  { id: "f3", severity: "note", evidence: { label: "bundle", quote: "x" } }] });
put("replay/runs/demo/v1/judgment.json", {
  human_issues: [
    { id: "h1", blocking: true, class: "record", match: "found", matched_by: ["f1"] },
    { id: "h2", blocking: true, class: "runtime", match: "missed", matched_by: [] },
    { id: "h3", blocking: true, class: "process", match: "missed", matched_by: [] },
    { id: "h4", blocking: false, class: "record", match: "missed", matched_by: [] }],
  draft_findings: [{ id: "f1", verdict: "matches_human" }, { id: "f2", verdict: "plausible_new" }, { id: "f3", verdict: "unsupported" }] });
put("replay/runs/demo/v2/run.json", { duration_ms: 120000, total_cost_usd: 1.5, check_exit: 1 });
put("replay/runs/demo/v2/draft.json", { decision: "escalate", provisional_decision: "approve", findings: [] });
put("replay/runs/demo/v2/judgment.json", { human_issues: [], draft_findings: [] });
const replayArgs = { data: "private:replay", ids_file: "ids.txt" };
const arm = (name) => ({ class: "arm", args: { arm: name } });

test("a sample with an error makes each bar not met", () => {
  const bar = gateOf({ metric: "pass_rate", min: 1, mode: "enforce" }, { pass_rate: 1 }, 1);
  assert.equal(bar.pass, false);
  assert.equal(bar.measured, true);
  assert.match(bar.text, /1 sample gave an error/);
  assert.equal(gateOf({ metric: "pass_rate", min: 1, mode: "enforce" }, { pass_rate: 1 }, 0).pass, true);
});

test("replay: counts against the reviewer", async () => {
  const report = await run(ReviewReplay, replayArgs, arm("demo"));
  assert.deepEqual(report.blocking_found, { num: 1, den: 2, value: 0.5 }); // the process issue and the note are not counted
  assert.equal(report.found_and_marked_blocking.num, 1);
  assert.deepEqual(report.record_page_recall, { num: 1, den: 1, value: 1 });
  assert.deepEqual(report.bot_blocking, { matches_human: 1, plausible_new: 1, unsupported: 0 });
  assert.equal(report.unsupported_total, 1);
  assert.equal(report.quote_not_in_record, 1);
  assert.deepEqual(report.same_decision_count, { num: 1, den: 2, value: 0.5 });
  assert.equal(report.escalate, 1);
  assert.equal(report.same_provisional_decision.num, 2);
  assert.deepEqual(report.contract_check, { num: 1, den: 2, value: 0.5 });
  assert.equal(report.cost_usd_mean, 1);
  assert.equal(report.minutes_mean, 1.5);
});

test("replay: data that is not on the machine gives no number", async () => {
  const report = await run(ReviewReplay, replayArgs, arm("absent"));
  assert.equal(report.measured, false);
});

// v3: the reviewer asked for changes and the draft approves. v4: a draft that is one text.
put("replay/ids-decision.txt", "v3\nv4\n");
put("replay/ids-text.txt", "v4\n");
for (const id of ["v3", "v4"]) { put(`replay/set/${id}/input.json`, { description: "A made-up record." }); put(`replay/key/${id}.json`, { decision_class: "changes" }); }
put("replay/runs/notes/v3/run.json", {});
put("replay/runs/notes/v3/draft.json", { decision: "approve", findings: [] });
put("replay/runs/notes/v3/judgment.json", { human_issues: [{ id: "h1", blocking: true, class: "record", match: "missed", matched_by: [] }], draft_findings: [] });
put("replay/runs/notes/v4/run.json", {});
put("replay/runs/notes/v4/draft.json", { decision: null, text: "Notes of an agent, with no list of findings." });
put("replay/runs/notes/v4/judgment.json", { human_issues: [
  { id: "h1", blocking: true, class: "record", match: "found", matched_by: [] },
  { id: "h2", blocking: true, class: "record", match: "missed", matched_by: [] }], draft_findings: [] });

test("replay: a false approval is counted, and a text draft has no decision and no findings", async () => {
  const both = await run(ReviewReplay, { ...replayArgs, ids_file: "ids-decision.txt" }, arm("notes"));
  assert.equal(both.false_approvals, 1);
  assert.equal(both.false_change_requests, 0);
  assert.deepEqual(both.same_decision_count, { num: 0, den: 1, value: 0 }); // the text draft has no decision
  assert.deepEqual(both.blocking_found, { num: 1, den: 3, value: 1 / 3 });
  assert.equal(both.text_drafts, 1);
  assert.equal(both.minutes_mean, null); // a run with no time is not a run of 0 minutes
  const text = await run(ReviewReplay, { ...replayArgs, ids_file: "ids-text.txt" }, arm("notes"));
  assert.equal(text.blocking_recall, 0.5);
  for (const name of ["false_approvals", "same_decision", "unsupported_mean", "unsupported_total", "quote_not_in_record"]) assert.equal(text[name], null, name);
  assert.equal(gateOf({ metric: "false_approvals", max: 0, mode: "enforce" }, text).measured, false);
});

test("the App judge prompts are the ones of the first replay harness, word for word", () => {
  const sha = (text) => createHash("sha256").update(text).digest("hex");
  assert.equal(sha(issuePrompt()), "39bb043011b413d9225aefe8d62482b50935addf73033797d3a960c0f73c8df4");
  assert.equal(sha(matchPrompt()), "6818f692adef867cd4c26083400ce42297e6544bc69018ab2d0c676e4e972f1f");
  assert.match(issuePrompt({ subject: "template review", blocking_when: "x", key_fields: ["a"], classes: { design: "layout" } }), /template review drafts[\s\S]*design \(layout\)/);
});

test("label: a person answers in the terminal, and each answer is saved at once", async () => {
  const registry = { suite: "demo", dir: home, evals: { replay: { id: "replay.t.v1" }, "replay.t.v1": { class: "replay:ReviewReplay", args: replayArgs } } };
  put("replay/judge-labels/lab.todo.jsonl", ["// A made-up sheet.",
    JSON.stringify({ kind: "issue", version: "v1", id: "h2", reviewer_wrote: "The form has no label.", draft_findings: [{ id: "f1", claim: "A claim." }] }),
    JSON.stringify({ kind: "finding", version: "v1", id: "f2", claim: "A claim.", quote: "A quote.", reviewer_issues: [] }),
    JSON.stringify({ kind: "finding", version: "v1", id: "f3", claim: "A claim.", quote: "A quote.", reviewer_issues: [] })].join("\n"));
  const ask = async (answers) => {
    let shown = "";
    await label(registry, "lab", {}, { input: Readable.from(answers), output: new Writable({ write(chunk, _, done) { shown += chunk; done(); } }) });
    return shown;
  };
  const saved = () => readFileSync(join(home, "data", "demo", "replay", "judge-labels", "lab.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
  // "x" is not an answer, "m" = missed, "s" = skip the second line, "u" = unsupported.
  assert.match(await ask(["x\n", "m\n", "s\n", "u\n"]), /0 of 3 lines have a label/);
  assert.deepEqual(saved(), [{ kind: "issue", version: "v1", id: "h2", label: "missed" }, { kind: "finding", version: "v1", id: "f3", label: "unsupported" }]);
  assert.match(await ask(["n\n"]), /2 of 3 lines have a label\. 1 to do/);
  assert.equal(saved()[2].label, "plausible_new");
});

test("the low end of the interval of an agreement rate", () => {
  assert.ok(Math.abs(wilsonLow(36, 40) - 0.77) < 0.005);
  assert.equal(wilsonLow(0, 0), null);
});

test("judge meta-eval: the mechanical label and the labels of a person", async () => {
  // f2 quotes text that is not in the record and the judge said "plausible_new": the judge is wrong.
  let report = await run(JudgeMeta, replayArgs, arm("demo"));
  assert.equal(report.mechanical_labels, 1);
  assert.equal(report.mechanical_agreement, 0);
  assert.equal(report.human_agreement, null);
  put("replay/judge-labels/demo.jsonl", [
    { kind: "issue", version: "v1", id: "h1", label: "found" },
    { kind: "issue", version: "v1", id: "h2", label: "found" },
    { kind: "finding", version: "v1", id: "f3", label: "unsupported" },
    { kind: "finding", version: "v1", id: "f1", label: "" }].map((row) => JSON.stringify(row)).join("\n"));
  report = await run(JudgeMeta, replayArgs, arm("*"));
  assert.equal(report.human_labels, 3); // a line with no label is not counted
  assert.equal(report.human_agreement, 2 / 3);
});

test("summary gate: the result of an eval chain", async () => {
  put("chain/summary.json", { false_approval_risk_rate: 0.04, promotion_gate: { status: "blocked", reasons: ["false_approval_rate 0.04 exceeded 0"] } });
  const blocked = await run(SummaryGate, { summary: "private:chain/summary.json" }, { class: "chain", args: {} });
  assert.equal(blocked.promotion_ready, 0);
  assert.equal(blocked.false_approval_risk_rate, 0.04);
  put("chain/summary.json", { promotion_gate: { status: "candidate_for_human_review", reasons: [] } });
  assert.equal((await run(SummaryGate, { summary: "private:chain/summary.json" }, { class: "chain", args: {} })).promotion_ready, 1);
  assert.equal((await run(SummaryGate, { summary: "private:chain/absent.json" }, { class: "chain", args: {} })).measured, false);
});
