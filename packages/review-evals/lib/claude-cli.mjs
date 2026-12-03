// One model call through the Claude CLI of this machine, with nothing of the user's setup in it: no
// settings, no skills, no built-in tools unless named, no MCP server unless given, a new empty folder.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function runClaude({ prompt, model, mcpServers = {}, tools = "", allowedTools = [], jsonSchema, cwd, timeoutMs = 240000, stream = true }) {
  const own = !cwd;
  const dir = cwd ?? mkdtempSync(join(tmpdir(), "review-evals-"));
  const args = ["-p", prompt, "--model", model, "--output-format", stream ? "stream-json" : "json", "--tools", tools, "--strict-mcp-config", "--mcp-config", JSON.stringify({ mcpServers }),
    "--setting-sources", "", "--no-session-persistence", "--disable-slash-commands", "--permission-mode", "dontAsk"];
  if (stream) args.push("--verbose");
  if (jsonSchema) args.push("--json-schema", JSON.stringify(jsonSchema));
  if (allowedTools.length) args.push("--allowedTools", ...allowedTools);
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key === "CLAUDECODE" || key.startsWith("CLAUDE_CODE_") || key === "AI_AGENT") delete env[key];

  return new Promise((done) => {
    const child = spawn("claude", args, { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, timeoutMs);
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("error", (error) => { err += error.message; });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (own) rmSync(dir, { recursive: true, force: true });
      let events = [];
      try {
        // "json" gives one value: the result, or the list of events.
        const whole = JSON.parse(out);
        events = Array.isArray(whole) ? whole : [whole];
      } catch {
        for (const line of out.split("\n")) {
          if (!line.trim()) continue;
          try { events.push(JSON.parse(line)); } catch { /* a line that is not JSON is not an event */ }
        }
      }
      const result = events.findLast((e) => e.type === "result") ?? null;
      const init = events.find((e) => e.type === "system" && e.subtype === "init");
      done({
        ok: code === 0 && !timedOut && Boolean(result) && !result.is_error,
        timedOut, code, result, events,
        servers: init?.mcp_servers ?? [],
        text: result?.result ?? "",
        structured: result?.structured_output ?? null,
        costUsd: result?.total_cost_usd ?? null,
        durationMs: result?.duration_ms ?? null,
        stderr: err.slice(-600),
      });
    });
  });
}
