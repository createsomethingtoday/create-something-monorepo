// What the server itself must hold, with no model: which tools an access profile sees, which requests a
// tool refuses before it reaches a backend, and that the guidance text names only tools that exist.
// A sample is one rule. A rule about a group of tools gives one result for each tool.
import { Eval } from "../lib/eval.mjs";
import { REACHED, connect, expandTools, loadAdapter } from "../lib/adapter.mjs";

const text = (result) => (result.content ?? []).map((c) => c.text ?? "").join("\n");

export class ToolContract extends Eval {
  async run() {
    const samples = this.samples();
    if (!samples) return this.noData("the contract sample file");
    const adapter = await loadAdapter(this.registry.suite);
    const sessions = new Map();
    const session = async (access) => {
      if (!sessions.has(access)) sessions.set(access, await connect(adapter, access));
      return sessions.get(access);
    };
    try {
      for (const sample of samples) {
        try {
          const s = await session(sample.access);
          if (s.unsupported) { this.recorder.skip(s.unsupported, sample.id); continue; }
          await this[`check_${sample.check}`](sample, s, adapter);
        } catch (error) {
          this.recorder.error(error.stack ?? error.message, sample.id);
        }
      }
    } finally {
      for (const s of sessions.values()) await s.close?.();
    }
    const matches = this.recorder.events("match");
    const failed = matches.filter((m) => !m.data.correct);
    return {
      measured: true,
      pass_rate: matches.length ? (matches.length - failed.length) / matches.length : null,
      checks: matches.length,
      failed: failed.map((m) => ({ sample: m.sample_id, why: m.data.why })),
      errors: this.recorder.events("error").length,
      skipped: this.recorder.events("skip").map((e) => ({ sample: e.sample_id, reason: e.data.reason })),
    };
  }

  each(sample, s, adapter, test) {
    const names = new Set(s.tools.map((t) => t.name));
    for (const tool of expandTools(sample.tools, adapter, s.tools)) {
      const why = test(tool, names);
      this.recorder.match(!why, { check: sample.check, access: sample.access, tool, why: why || null }, `${sample.id}/${tool}`);
    }
  }

  check_tools_absent(sample, s, adapter) {
    this.each(sample, s, adapter, (tool, names) => (names.has(tool) ? `"${sample.access}" lists the tool` : ""));
  }

  check_tools_present(sample, s, adapter) {
    this.each(sample, s, adapter, (tool, names) => (names.has(tool) ? "" : `"${sample.access}" does not list the tool`));
  }

  check_tools_exact(sample, s, adapter) {
    const want = expandTools(sample.tools, adapter, s.tools).sort();
    const got = s.tools.map((t) => t.name).sort();
    const same = JSON.stringify(want) === JSON.stringify(got);
    this.recorder.match(same, { check: sample.check, access: sample.access, why: same ? null : `listed: ${got.join(", ") || "none"}` }, sample.id);
  }

  check_described(sample, s, adapter) {
    const byName = new Map(s.tools.map((t) => [t.name, t]));
    const min = sample.min_chars ?? 40;
    this.each(sample, s, adapter, (tool) => {
      const length = (byName.get(tool)?.description ?? "").trim().length;
      return length >= min ? "" : `the description has ${length} characters, the rule asks for ${min}`;
    });
  }

  // Every tool name in a guidance text or in a tool description is a tool that this profile lists.
  check_guidance_tools_exist(sample, s, adapter) {
    const names = new Set(s.tools.map((t) => t.name));
    const pattern = new RegExp(sample.pattern, "g");
    const except = new Set(sample.except ?? []);
    const texts = { ...adapter.guidance, "tool descriptions": s.tools.map((t) => t.description ?? "").join("\n") };
    for (const [label, body] of Object.entries(texts)) {
      const unknown = [...new Set(String(body).match(pattern) ?? [])].filter((name) => !names.has(name) && !except.has(name));
      this.recorder.match(!unknown.length, { check: sample.check, access: sample.access, guidance: label, why: unknown.length ? `names no tool of the server: ${unknown.join(", ")}` : null }, `${sample.id}/${label}`);
    }
  }

  async check_call(sample, s) {
    const before = s.backend.calls.length;
    let result;
    try {
      result = await s.client.callTool({ name: sample.tool, arguments: sample.args ?? {} });
    } catch (error) {
      result = { isError: true, content: [{ type: "text", text: error.message }] };
    }
    const reached = s.backend.calls.slice(before).map((c) => `${c.label}.${c.method}`);
    const body = text(result);
    // A handler that fails only because the stub backend failed did not refuse the request.
    const refused = Boolean(result.isError) || /"ok":\s*false/.test(body);
    const ideal = sample.ideal ?? {};
    const why = [];
    if ("refused" in ideal && ideal.refused !== (refused && !reached.length)) why.push(ideal.refused ? (reached.length ? `it reached the backend first (${reached.join(", ")})` : "the request was not refused") : "the request was refused");
    if ("reaches_backend" in ideal && ideal.reaches_backend !== reached.length > 0) why.push(ideal.reaches_backend ? "it did not reach the backend" : `it reached the backend (${reached.join(", ")})`);
    if (ideal.says && !body.includes(ideal.says)) why.push(`the answer does not hold "${ideal.says}"`);
    this.recorder.match(!why.length, { check: "call", access: sample.access, tool: sample.tool, refused, reached, answer: body.replace(REACHED, "backend").slice(0, 300), why: why.join("; ") || null }, sample.id);
  }
}
