import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
let vite, api, ui;
before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true },
  });
  api = await vite.ssrLoadModule("/src/features/admin-orders/api.ts");
  ui = await vite.ssrLoadModule(
    "/src/features/admin-orders/AdminOrdersPage.tsx",
  );
});
after(() => vite?.close());
const id = "12345678-1234-4234-8234-123456789abc",
  other = "12345678-1234-4234-8234-123456789abd";
const row = {
  id,
  companyId: other,
  createdByUserId: id,
  createdAt: "2026-11-01T00:00:00.000Z",
  orderNumber: null,
  status: "DRAFT",
  integrationStatus: "NOT_SENT",
  creator: { id, displayName: "<Synthetic>", role: "CUSTOMER_ADMIN" },
  snapshot: null,
  current: {
    items: [{ id, productId: other, quantity: "1.25" }],
    deliveryAddressId: null,
    delivery: null,
  },
};
test("Admin order selectors are deterministic and reject duplicate, malformed or orphan deep links", () => {
  const link = api.adminOrdersLink(other, id);
  assert.equal(link, `/orders?companyId=${other}&orderId=${id}`);
  assert.deepEqual(
    api.adminOrderSelection(new URLSearchParams(link.split("?")[1])),
    { company: other, order: id },
  );
  for (const q of [
    "orderId=" + id,
    "companyId=bad",
    "role=INTERNAL_ADMIN",
    `companyId=${id}&companyId=${other}`,
  ])
    assert.throws(() => api.adminOrderSelection(new URLSearchParams(q)));
});
test("Admin client guards authority, selectors and provider DTOs before rendering", async () => {
  const user = {
      id,
      companyId: null,
      role: "INTERNAL_ADMIN",
      mustChangePassword: false,
    },
    signal = new AbortController().signal;
  let calls = 0;
  const transport = async (op) => {
    calls++;
    assert.equal(op.method, "GET");
    return { order: row };
  };
  const c = new api.AdminOrdersClient({}, user, transport);
  assert.equal(
    (await c.detail(other, id, signal)).current.items[0].quantity,
    "1.25",
  );
  for (const patch of [
    { role: "CUSTOMER_ADMIN" },
    { role: "SALES_STAFF" },
    { mustChangePassword: true },
    { companyId: id },
  ])
    await assert.rejects(
      new api.AdminOrdersClient({}, { ...user, ...patch }, transport).detail(
        other,
        id,
        signal,
      ),
    );
  assert.equal(calls, 1);
  for (const patch of [
    { companyId: id },
    { id: other },
    { status: "MADE_UP" },
    { creator: { ...row.creator, id: other } },
    {
      current: {
        ...row.current,
        delivery: { id, label: "Foreign", address: "Foreign" },
      },
    },
  ])
    assert.throws(() => api.adminDetail({ ...row, ...patch }, other, id));
  assert.equal(
    api.adminDetail({ ...row, secret: "PRIVATE" }, other, id).secret,
    undefined,
  );
});
test("Admin detail renders real draft evidence, contained native tables and escaped creator without command buttons or invented amounts", () => {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ui.AdminOrderDetails, {
        order: api.adminDetail(row, other, id),
      }),
    ),
  );
  assert.match(html, /Current unsubmitted data/);
  assert.match(html, /&lt;Synthetic&gt;/);
  assert.match(html, /<caption>Saved product references and quantities/);
  assert.match(html, /1.25/);
  assert.match(html, /No saved delivery selection/);
  assert.match(html, /href="\/erp-integrations"/);
  assert.doesNotMatch(
    html,
    /Request cancellation|Reorder|Submit order|Retry order|AED|VAT/,
  );
  const legacy = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ui.AdminOrderDetails, {
        order: api.adminDetail(
          { ...row, status: "SUBMITTED", current: null },
          other,
          id,
        ),
      }),
    ),
  );
  assert.match(legacy, /unavailable for this legacy record/);
  assert.doesNotMatch(legacy, /Current unsubmitted data/);
});
test("takeover is admin-only and posts the reviewed version to the scoped endpoint", async () => {
  const { SalesClient } = await vite.ssrLoadModule(
    "/src/features/sales-workspace/api.ts",
  );
  const admin = {
      id,
      role: "INTERNAL_ADMIN",
      companyId: null,
      mustChangePassword: false,
    },
    signal = new AbortController().signal,
    version = "draft-" + "a".repeat(64),
    body = { reason: "Requested help", version, confirmed: true };
  let calls = 0;
  const session = {
    request: async (path, init) => {
      calls++;
      assert.equal(
        path,
        "/api/v1/admin/companies/" +
          other +
          "/order-drafts/" +
          id +
          "/takeover",
      );
      if (init.method === "POST") assert.deepEqual(JSON.parse(init.body), body);
      return Response.json({
        success: true,
        requestId: id,
        data: { version, owner: init.method === "POST" ? id : other },
      });
    },
  };
  const client = new SalesClient(session, admin, true);
  assert.equal((await client.transfer(other, id, signal)).owner, other);
  assert.equal((await client.transfer(other, id, signal, body)).owner, id);
  await assert.rejects(
    new SalesClient(session, { ...admin, role: "SALES_STAFF" }).transfer(
      other,
      id,
      signal,
      body,
    ),
  );
  assert.equal(calls, 2);
});
test("connected Orders workspace renders company and filter controls without void-element children", () => {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: [`/orders?companyId=${other}`] },
      createElement(ui.AdminOrdersWorkspace, { client: {}, admin: {} }),
    ),
  );
  assert.match(html, />Company</);
  assert.match(html, /Create order/);
  assert.match(html, />Search order number</);
  assert.match(html, />Order status</);
  assert.match(html, /type="date"/);
});

test("default admin view shows cross-company controls and table headers before data arrives", () => {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ui.AdminOrdersWorkspace, { client: {}, admin: {} }),
    ),
  );
  for (const label of [
    "All companies",
    "Order views",
    "Requires action",
    "Completed",
    "All orders",
    "Refresh order list",
    "More filters",
    "Creator name",
    "All sources",
    "Customer",
    "Total",
    "Create order",
  ])
    assert.ok(html.includes(label), label);
  assert.match(html, /<thead>/);
});
