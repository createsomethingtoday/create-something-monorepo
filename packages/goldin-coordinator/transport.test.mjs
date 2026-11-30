import { test } from "node:test";
import assert from "node:assert/strict";
import { NotionHttpTransport } from "./notion-http.mjs";
import { NotionAdapter, dispatchProjection } from "./notion.mjs";
import { reviewedIntake } from "./reviewed-intake.mjs";
import { Coordinator } from "./coordinator.mjs";
const fields = {
  source: "src",
  payment: "pay",
  production: "prod",
  delivery: "del",
  receipt: "rec",
};
const mapping = { dataSourceId: "test-ds", fields };
const grant = {
  enabled: true,
  syntheticOnly: true,
  tenant: "a",
  dataSourceId: "test-ds",
  fields,
  approvedBy: "test-reviewer",
  issuedAt: 1000,
  expiresAt: 2000,
};
function setup(overrides = {}) {
  let now = 1500;
  let writes = 0;
  const pages = [];
  const transport = new NotionHttpTransport({
    credential: "fixture-only",
    grant,
    tenant: "a",
    clock: () => now,
    fetcher: async (request) => {
      assert.equal(request.redirect, "manual");
      assert.equal(request.headers.get("authorization"), "Bearer fixture-only");
      const path = new URL(request.url).pathname;
      if (request.method === "GET")
        return Response.json({
          id: "test-ds",
          properties: Object.fromEntries(
            Object.values(fields).map((id) => [id, { id, type: "rich_text" }]),
          ),
        });
      if (path.endsWith("query"))
        return Response.json({ results: pages, has_more: false });
      const body = await request.json();
      writes++;
      const page = {
        id: "p1",
        parent: { data_source_id: "test-ds" },
        properties: Object.fromEntries(
          Object.entries(body.properties).map(([id, p]) => [id, { id, ...p }]),
        ),
      };
      pages.splice(0, pages.length, page);
      return Response.json(page);
    },
    ...overrides,
  });
  return { transport, writes: () => writes, advance: () => (now = 2001) };
}
const item = {
  id: "outbox1",
  source: "source1",
  body: {
    source: "source1",
    payment: { paid: 100 },
    production: {},
    delivery: "blocked",
  },
};
test("scoped HTTP candidate projects and reconciles replay with accurate external receipt", async () => {
  const s = setup();
  const adapter = new NotionAdapter({
    mapping,
    transport: s.transport,
    mode: "synthetic-http",
  });
  const first = await adapter.project(item);
  assert.deepEqual(first.externalEffects, [
    { operation: "create", pageId: "p1" },
  ]);
  assert.equal((await adapter.project(item)).reconciled, true);
  assert.equal(s.writes(), 1);
  s.advance();
  await assert.rejects(() => adapter.project(item), /denied/);
});
test("missing grant, wrong tenant, arbitrary target, redirects and unknown page denied", async () => {
  for (const options of [
    { grant: undefined },
    { tenant: "b" },
    { grant: { ...grant, syntheticOnly: false } },
  ]) {
    const s = setup(options);
    await assert.rejects(
      () =>
        s.transport.fetch(
          new Request("https://api.notion.com/v1/data_sources/test-ds"),
        ),
      /denied/,
    );
  }
  const s = setup();
  for (const [url, method] of [
    ["https://evil.test/v1/data_sources/test-ds", "GET"],
    ["https://api.notion.com/v1/pages/unknown", "PATCH"],
    ["https://api.notion.com/v1/data_sources/other", "GET"],
  ])
    await assert.rejects(
      () => s.transport.fetch(new Request(url, { method })),
      /denied/,
    );
  const redirect = setup({
    fetcher: async () =>
      new Response(null, {
        status: 302,
        headers: { Location: "https://evil.test" },
      }),
  });
  await assert.rejects(
    () =>
      redirect.transport.fetch(
        new Request("https://api.notion.com/v1/data_sources/test-ds"),
      ),
    /denied/,
  );
});
test("supervised observation is tenant-bound, canonical and requires approved price", () => {
  const actor = { tenant: "a", operator: "staff" };
  const booking = {
    priceVersion: "fixture",
    count: 1,
    payer: "p",
    participants: ["p"],
    start: "2026-11-10T10:00:00-06:00",
    end: "2026-11-10T11:00:00-06:00",
    resource: "r",
    holdMs: 60000,
  };
  const envelope = {
    version: 1,
    tenant: "a",
    reviewedBy: "staff",
    provider: "pixieset-supervised",
    accountId: "account",
    bookingId: "booking",
    evidence: "staff-visible-session-record",
    observedAt: "2026-10-23T00:00:00Z",
    booking,
  };
  const normalized = reviewedIntake(actor, envelope);
  assert.deepEqual(
    reviewedIntake(actor, {
      ...envelope,
      booking: Object.fromEntries(Object.entries(booking).reverse()),
    }),
    normalized,
  );
  assert.throws(() => reviewedIntake({ ...actor, tenant: "b" }, envelope));
  assert.throws(() =>
    reviewedIntake(actor, { ...envelope, booking: { ...booking, paid: 100 } }),
  );
  const c = new Coordinator(":memory:", () =>
    Date.parse("2026-10-23T00:00:00Z"),
  );
  assert.throws(() => c.intake(actor, normalized), /approved pricing/);
  c.approvePrice(actor, {
    version: "fixture",
    currency: "USD",
    kind: "solo",
    unit: 100,
    deposit: 50,
    min: 1,
    max: 1,
  });
  const result = c.intake(actor, normalized);
  assert.equal(result.provenance.reviewedBy, "staff");
  assert.equal(result.delivery, "blocked");
  assert.deepEqual(c.intake(actor, normalized), result);
});

test("approved semantic mapping cannot be swapped and update uses only reconciled page", async () => {
  const s = setup();
  const swapped = {
    ...mapping,
    fields: {
      ...fields,
      payment: fields.production,
      production: fields.payment,
    },
  };
  await assert.rejects(
    () =>
      new NotionAdapter({
        mapping: swapped,
        transport: s.transport,
        mode: "synthetic-http",
      }).project(item),
    /denied/,
  );
  const adapter = new NotionAdapter({
    mapping,
    transport: s.transport,
    mode: "synthetic-http",
  });
  await adapter.project(item);
  const update = await adapter.project({
    ...item,
    id: "outbox2",
    body: { ...item.body, delivery: "reviewed_no_send" },
  });
  assert.equal(update.externalEffects[0].operation, "update");
  assert.equal(s.writes(), 2);
});

test("remediated blocked projection resumes only by audited reset and writes once", async () => {
  const actor = { tenant: "a", operator: "staff" };
  const page = (id, payment) => ({
    id,
    parent: { data_source_id: "test-ds" },
    properties: {
      [fields.source]: {
        id: fields.source,
        rich_text: [{ type: "text", text: { content: "source1" } }],
      },
      [fields.payment]: {
        id: fields.payment,
        rich_text: [{ type: "text", text: { content: payment } }],
      },
    },
  });
  // Two canonical sessions match the source: a known no-write condition.
  let results = [page("p1", "stale"), page("p2", "stale")];
  let writes = 0;
  const s = setup({
    fetcher: async (request) => {
      const path = new URL(request.url).pathname;
      if (request.method === "GET")
        return Response.json({
          id: "test-ds",
          properties: Object.fromEntries(
            Object.values(fields).map((id) => [id, { id, type: "rich_text" }]),
          ),
        });
      if (path.endsWith("/query"))
        return Response.json({ results, has_more: false });
      assert.equal(request.method, "PATCH");
      writes++;
      const body = await request.json();
      const written = {
        id: path.split("/").at(-1),
        parent: { data_source_id: "test-ds" },
        properties: Object.fromEntries(
          Object.entries(body.properties).map(([id, p]) => [id, { id, ...p }]),
        ),
      };
      results = [written];
      return Response.json(written);
    },
  });
  const adapter = new NotionAdapter({
    mapping,
    transport: s.transport,
    mode: "synthetic-http",
  });
  let now = Date.parse("2026-10-23T00:00:00Z");
  const c = new Coordinator(":memory:", () => now);
  c.approvePrice(actor, {
    version: "fixture",
    currency: "USD",
    kind: "solo",
    unit: 100,
    deposit: 50,
    min: 1,
    max: 1,
  });
  c.intake(actor, {
    source: "source1",
    priceVersion: "fixture",
    count: 1,
    payer: "p",
    participants: ["p"],
    start: "2026-11-10T10:00:00-06:00",
    end: "2026-11-10T11:00:00-06:00",
    resource: "r",
    holdMs: 60000,
  });
  const [{ id }] = c.outbox(actor);
  let settled = await dispatchProjection(c, actor, c.claim(actor, id), adapter);
  assert.equal(settled.status, "blocked");
  assert.equal(writes, 0);
  // Staff remove the duplicate session; the item still waits for an operator.
  results = [page("p1", "stale")];
  now += 1001;
  assert.throws(() => c.claim(actor, id), /not retryable/);
  c.resetRetry(actor, id, "duplicate-session-removed");
  settled = await dispatchProjection(c, actor, c.claim(actor, id), adapter);
  assert.equal(settled.status, "done");
  assert.deepEqual(settled.receipt.externalEffects, [
    { operation: "update", pageId: "p1" },
  ]);
  assert.equal(writes, 1);
});

test("HTTP status, lost write response and body bounds retain retry/uncertain classification", async () => {
  for (const [status, expected] of [
    [429, "retry"],
    [503, "uncertain"],
  ]) {
    const s = setup();
    const normal = s.transport.fetch.bind(s.transport);
    const wrapped = {
      permits: (m) => s.transport.permits(m),
      fetch: (request) =>
        request.url.endsWith("/pages")
          ? Promise.resolve(new Response(null, { status }))
          : normal(request),
    };
    await assert.rejects(
      () =>
        new NotionAdapter({
          mapping,
          transport: wrapped,
          mode: "synthetic-http",
        }).project(item),
      (error) => error.kind === expected,
    );
  }
  for (const fault of ["lost", "large"]) {
    const s = setup({
      fetcher: async (request) => {
        if (request.method === "GET")
          return Response.json({
            id: "test-ds",
            properties: Object.fromEntries(
              Object.values(fields).map((id) => [
                id,
                { id, type: "rich_text" },
              ]),
            ),
          });
        if (request.url.endsWith("/query"))
          return Response.json({ results: [], has_more: false });
        if (fault === "lost") throw new Error("fixture after-commit timeout");
        return new Response("x".repeat(262145));
      },
    });
    await assert.rejects(
      () =>
        new NotionAdapter({
          mapping,
          transport: s.transport,
          mode: "synthetic-http",
        }).project(item),
      (error) => error.kind === "uncertain",
    );
  }
});

test("accepted manifests project a bounded deterministic summary and replay settles with no write", async () => {
  const actor = { tenant: "a", operator: "staff" };
  for (const count of [10, 300]) {
    const s = setup();
    const adapter = new NotionAdapter({
      mapping,
      transport: s.transport,
      mode: "synthetic-http",
    });
    const c = new Coordinator(":memory:", () =>
      Date.parse("2026-10-23T00:00:00Z"),
    );
    c.approvePrice(actor, {
      version: "fixture",
      currency: "USD",
      kind: "solo",
      unit: 100,
      deposit: 50,
      min: 1,
      max: 1,
    });
    c.intake(actor, {
      source: "source1",
      priceVersion: "fixture",
      count: 1,
      payer: "p",
      participants: ["p"],
      start: "2026-11-10T10:00:00-06:00",
      end: "2026-11-10T11:00:00-06:00",
      resource: "r",
      holdMs: 60000,
    });
    const files = Array.from({ length: count }, (_, i) => ({
      path: `card-1/DCIM/${String(i).padStart(4, "0")}.RAW`,
      bytes: 1000 + i,
      sha256: (i % 16).toString(16).repeat(64),
    }));
    c.event(actor, "source1", {
      id: "manifest",
      type: "raw_manifest",
      expected: files,
      received: [...files].reverse(),
      evidence: "fixture-manifest",
    });
    const item = c.outbox(actor).at(-1);
    assert.ok(JSON.stringify(item.body.production).length > 2000);
    const desired = adapter.properties(item);
    const value =
      desired.properties[fields.production].rich_text[0].text.content;
    assert.ok(value.length <= 2000);
    const summary = JSON.parse(value);
    assert.equal(summary.rawVerified, true);
    assert.deepEqual(summary.manifest.differing, []);
    assert.equal(summary.manifest.expected, count);
    assert.equal(
      summary.manifest.expectedDigest,
      summary.manifest.receivedDigest,
    );
    assert.deepEqual(adapter.properties(item), desired);
    assert.deepEqual(adapter.properties(structuredClone(item)), desired);
    assert.equal((await adapter.project(item)).reconciled, false);
    assert.equal((await adapter.project(item)).reconciled, true);
    assert.equal((await adapter.reconcile(item)).reconciled, true);
    assert.equal(s.writes(), 1);
  }
});

test("mismatched manifests list a fixed number of differing paths within the limit", () => {
  const adapter = new NotionAdapter({ mapping });
  const files = Array.from({ length: 400 }, (_, i) => ({
    path: `${"\u0001".repeat(80)}-${String(i).padStart(4, "0")}`,
    bytes: 10,
    sha256: "a".repeat(64),
  }));
  const production = {
    rawReceived: true,
    rawVerified: false,
    rawManifest: {
      expected: files,
      received: files.slice(0, 100),
      evidence: "x".repeat(5000),
    },
    gallery: { id: "\u0001".repeat(500), recipient: "p", evidence: "x" },
  };
  const value = adapter.properties({
    ...item,
    body: { ...item.body, production },
  }).properties[fields.production].rich_text[0].text.content;
  assert.ok(value.length <= 2000);
  const { manifest } = JSON.parse(value);
  assert.equal(manifest.differing.length + manifest.more, 300);
  assert.ok(manifest.differing.length <= 5);
  assert.notEqual(manifest.expectedDigest, manifest.receivedDigest);
});
