#!/usr/bin/env node
// The MCP server that a model under test talks to. It lists the real tools of a suite (name, description,
// input schema, as the real server gives them) and answers each call from a fixture file. It writes each
// call to a log. No call reaches a live system.
//
//   node --import tsx lib/stub-server.mjs --suite template --access write --fixtures f.json --log calls.jsonl
import { appendFileSync, readFileSync } from "node:fs";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { connect, loadAdapter } from "./adapter.mjs";

const flags = {};
for (let i = 2; i < process.argv.length; i += 2) flags[process.argv[i].replace(/^--/, "")] = process.argv[i + 1];

const adapter = await loadAdapter(flags.suite);
const real = await connect(adapter, flags.access);
if (real.unsupported) throw new Error(real.unsupported);
const fixtures = JSON.parse(readFileSync(flags.fixtures, "utf8"));
const known = new Set(real.tools.map((t) => t.name));
const passthrough = new Set(adapter.passthrough ?? []);
const maxCalls = Number(flags["max-calls"] ?? 12);
const answer = (payload) => ({ content: [{ type: "text", text: JSON.stringify(payload) }] });
let count = 0;

const server = new Server({ name: adapter.name, version: "eval" }, { capabilities: { tools: {} }, instructions: adapter.instructions });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: real.tools }));
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;
  appendFileSync(flags.log, JSON.stringify({ name, arguments: args }) + "\n");
  count++;
  if (!known.has(name)) return { isError: true, ...answer({ ok: false, error: { code: "UNKNOWN_TOOL", message: `No tool "${name}".` } }) };
  if (count > maxCalls) return answer({ ok: false, error: { code: "EVAL_CALL_LIMIT", message: "The call limit of this session is reached. Make no more tool calls. Answer the user now." } });
  if (passthrough.has(name)) return real.client.callTool({ name, arguments: args });
  return answer(fixtures[name] ?? fixtures["*"]);
});
await server.connect(new StdioServerTransport());
