import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerConnectionTools } from "../src/tools/connections.js";
import { registerNotionTools } from "../src/tools/notion.js";
import { NotionClient } from "../src/services/notion.js";
import type { ConnectionManager } from "../src/services/connections.js";

test("tools/list distinguishes external connection initiation from replacement writes", async () => {
  const server = new McpServer({ name: "connection-annotations", version: "1.0.0" });
  // Discovery must neither access storage nor initiate an external connection.
  const connections = new Proxy({} as ConnectionManager, {
    get() { throw new Error("Discovery must not access connection storage"); },
  });
  registerConnectionTools(server, connections, {
    composioApiKey: "",
    qboClientSecret: "",
    workerBaseUrl: "https://example.invalid",
    qboEnvironment: "sandbox",
  });
  registerNotionTools(server, async () => {
    throw new Error("Discovery must not fetch QuickBooks records");
  }, new NotionClient({ apiKey: "" }));
  const client = new Client({ name: "annotation-contract-test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.find((tool) => tool.name === "qbo_connect")?.annotations, {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    });
    for (const name of ["qbo_complete_connection", "notion_upsert_page", "notion_sync_qbo"]) {
      const hints = tools.find((tool) => tool.name === name)?.annotations;
      assert.equal(hints?.readOnlyHint, false, name);
      assert.equal(hints?.destructiveHint, true, name);
      assert.equal(hints?.openWorldHint, true, name);
    }
    assert.equal(tools.find((tool) => tool.name === "qbo_complete_connection")?.annotations?.idempotentHint, false);
    assert.equal(tools.find((tool) => tool.name === "notion_create_database")?.annotations?.destructiveHint, false);
  } finally {
    await client.close();
    await server.close();
  }
});
