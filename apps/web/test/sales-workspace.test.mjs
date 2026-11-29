import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
let vite, api, ConfirmationStatus;
before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    configFile: false,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  });
  api = await vite.ssrLoadModule("/src/features/sales-workspace/api.ts");
  ({ ConfirmationStatus } = await vite.ssrLoadModule(
    "/src/features/sales-workspace/OrderPage.tsx",
  ));
});
after(() => vite?.close());
const company = "12345678-1234-4234-8234-123456789abc",
  user = "22345678-1234-4234-8234-123456789abc",
  id = "32345678-1234-4234-8234-123456789abc",
  time = "2026-11-29T10:00:00.000Z";
const identity = {
    id: user,
    companyId: null,
    role: "SALES_STAFF",
    mustChangePassword: false,
  },
  version = "draft-" + "a".repeat(64),
  draft = {
    id,
    companyId: company,
    createdByUserId: user,
    status: "DRAFT",
    integrationStatus: "NOT_SENT",
    createdAt: time,
    updatedAt: time,
    version,
    deliveryAddressId: id,
  };
const envelope = (data) =>
  Response.json({ success: true, data, requestId: id });
test("Sales draft parser binds company, creator, version and exact item identities", () => {
  const value = { draft, items: [{ id, productId: id, quantity: "1" }] };
  assert.equal(
    api.salesBasket(value, company, user, id).draft.version,
    version,
  );
  for (const patch of [
    { companyId: id },
    { createdByUserId: id },
    { status: "SUBMITTED" },
    { version: "stale" },
    { id: user },
  ])
    assert.throws(() =>
      api.salesBasket(
        { ...value, draft: { ...draft, ...patch } },
        company,
        user,
        id,
      ),
    );
  assert.throws(() =>
    api.salesBasket(
      { ...value, items: [value.items[0], value.items[0]] },
      company,
      user,
      id,
    ),
  );
});
test("Sales draft resume normalizes uppercase IDs for editable and frozen orders", async () => {
  const signal = new AbortController().signal;
  const open = new api.SalesClient(
    { request: async () => envelope({ draft, items: [] }) },
    identity,
  );
  assert.equal(
    (await open.draftState(company.toUpperCase(), id.toUpperCase(), signal))
      .basket.draft.id,
    id,
  );
  const frozen = new api.SalesClient(
    {
      request: async (path) =>
        path.endsWith("/items")
          ? new Response(null, { status: 404 })
          : envelope({
              order: {
                id,
                companyId: company,
                orderNumber: null,
                createdAt: time,
                status: "PENDING_CUSTOMER_CONFIRMATION",
                integrationStatus: "NOT_SENT",
              },
            }),
    },
    identity,
  );
  const result = await frozen.draftState(
    company.toUpperCase(),
    id.toUpperCase(),
    signal,
  );
  assert.equal(result.basket, null);
  assert.equal(result.closed.id, id);
});
test("Sales confirmation parser rejects wrong order, unknown decisions and missing rejection reason", () => {
  const row = {
    id,
    orderId: id,
    customerUserId: user,
    status: "PENDING",
    createdAt: time,
  };
  for (const patch of [
    { orderId: user },
    { status: "APPROVED" },
    { status: "REJECTED", decidedAt: time, reason: "" },
  ])
    assert.throws(() => api.salesConfirmation({ ...row, ...patch }, id));
});
test("Sales client uses explicit idempotency option and never adds a submit operation", async () => {
  const requests = [],
    client = new api.SalesClient(
      {
        request: async (path, init) => {
          requests.push({ path, ...init });
          return envelope({
            confirmation: {
              id,
              orderId: id,
              customerUserId: user,
              status: "PENDING",
              createdAt: time,
            },
          });
        },
      },
      identity,
    );
  await client.requestConfirmation(
    company,
    draft,
    user,
    new AbortController().signal,
    "stable-key",
  );
  assert.equal(requests[0].idempotencyKey, "stable-key");
  assert.equal(JSON.parse(requests[0].body).version, version);
  assert.match(
    requests[0].path,
    /\/sales\/companies\/.*\/orders\/.*\/confirmation$/,
  );
  assert.equal("submit" in client, false);
});
test("Sales client denies preview/other roles and malformed IDs before transport", async () => {
  let calls = 0;
  const session = {
      request: async () => {
        calls++;
        return envelope({ items: [], total: 0, offset: 0, limit: 20 });
      },
    },
    s = new AbortController().signal;
  for (const patch of [
    { role: "CUSTOMER_ADMIN" },
    { companyId: company },
    { mustChangePassword: true },
  ])
    await assert.rejects(
      new api.SalesClient(session, { ...identity, ...patch }).companies(0, s),
    );
  await assert.rejects(
    new api.SalesClient(session, identity).company("../", s),
  );
  assert.equal(calls, 0);
});
test("Sales client rejects non-JSON, cross-company projections and malformed pages", async () => {
  const s = new AbortController().signal;
  for (const response of [
    new Response("private"),
    envelope({ items: [], total: -1, offset: 0, limit: 20 }),
    envelope({
      items: [{ ...draft, companyId: user }],
      total: 1,
      offset: 0,
      limit: 20,
    }),
  ]) {
    const client = new api.SalesClient(
      { request: async () => response },
      identity,
    );
    await assert.rejects(client.orders(company, 0, s));
  }
});
test("customer decision markup retains escaped reason and distinguishes confirmation from submission", () => {
  const confirmed = renderToStaticMarkup(
    createElement(ConfirmationStatus, {
      confirmation: {
        id,
        orderId: id,
        customerUserId: user,
        status: "CONFIRMED",
        createdAt: time,
        decidedAt: time,
        reason: null,
      },
    }),
  );
  assert.match(
    confirmed,
    /confirming customer must review current prices and delivery/,
  );
  assert.doesNotMatch(confirmed, /<button/);
  const rejected = renderToStaticMarkup(
    createElement(ConfirmationStatus, {
      confirmation: {
        id,
        orderId: id,
        customerUserId: user,
        status: "REJECTED",
        createdAt: time,
        decidedAt: time,
        reason: "<script>private</script>",
      },
    }),
  );
  assert.match(rejected, /&lt;script&gt;/);
  assert.doesNotMatch(rejected, /<script>/);
});
