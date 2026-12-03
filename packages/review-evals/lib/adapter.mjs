// A suite's adapter (evals/adapter.ts in the MCP package) builds the real server with the real tool
// definitions and a backend that this file supplies. No eval reaches Airtable, Zendesk or Webflow.
//
// The adapter exports:
//   name          the server name
//   instructions  the server instructions that a client shows to the model (or undefined)
//   guidance      { label: text } of every text that tells the model which tools to call
//   access        { name: description } of the access profiles that createServer knows
//   groups        { name: [tool names] }; "write" must be there
//   passthrough   tools with no backend whose real answer the model must see (the workflow guide)
//   createServer(accessName, backend) -> McpServer
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { suiteDir } from "./registry.mjs";

export async function loadAdapter(suite) {
  return import(pathToFileURL(join(suiteDir(suite), "adapter.ts")).href);
}

export const REACHED = "EVAL_BACKEND_REACHED";

// A backend that records each call and then fails. A tool that must refuse a request has to refuse it
// before any call arrives here.
export function makeBackend() {
  const calls = [];
  const stub = (label, canned = {}) =>
    new Proxy({}, {
      get(_, method) {
        if (typeof method === "symbol" || method === "then" || method === "toJSON") return undefined;
        if (method in canned) return canned[method];
        return (...args) => {
          calls.push({ label, method, args });
          throw new Error(`${REACHED}: ${label}.${method}`);
        };
      },
    });
  return { calls, stub };
}

export async function connect(adapter, accessName) {
  if (!(accessName in adapter.access)) return { unsupported: `the server has no access profile "${accessName}" in this checkout` };
  const backend = makeBackend();
  const server = adapter.createServer(accessName, backend);
  const client = new Client({ name: "review-evals", version: "1" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
  const tools = (await client.listTools()).tools;
  return { client, backend, tools, close: async () => { await client.close(); await server.close(); } };
}

// "@write" is a group of the adapter, "@all" is every tool of the profile, the rest is a tool name.
export function expandTools(value, adapter, listed) {
  const out = [];
  for (const item of Array.isArray(value) ? value : [value]) {
    if (item === "@all") out.push(...listed.map((t) => t.name));
    else if (String(item).startsWith("@")) {
      const group = adapter.groups[item.slice(1)];
      if (!group) throw new Error(`the adapter has no tool group "${item}"`);
      out.push(...group);
    } else out.push(item);
  }
  return [...new Set(out)];
}
