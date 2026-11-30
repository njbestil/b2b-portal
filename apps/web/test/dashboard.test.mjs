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
  api = await vite.ssrLoadModule("/src/features/dashboard/api.ts");
  ui = await vite.ssrLoadModule("/src/features/dashboard/DashboardPage.tsx");
});
after(() => vite?.close());
const id = "12345678-1234-4234-8234-123456789abc",
  company = "12345678-1234-4234-8234-123456789abd";
const user = {
  id,
  companyId: company,
  role: "CUSTOMER_ADMIN",
  mustChangePassword: false,
};
const row = {
  id,
  companyId: company,
  companyName: "<Synthetic company>",
  orderNumber: null,
  createdAt: "2026-11-01T00:00:00.000Z",
  status: "SUBMITTED",
  integrationStatus: "FAILED",
};
const data = {
  observedAt: "2026-11-30T00:00:00.000Z",
  scope: "company",
  companyId: company,
  metrics: [
    "openOrders",
    "fulfillingOrders",
    "awaitingConfirmation",
    "deliveredOrders",
  ].map((key, i) => ({ key, value: i === 0 ? 32 : 0 })),
  recent: [row],
  attention: [row],
};
test("Dashboard DTO enforces role scope, fixed metrics and bounded public projections", async () => {
  const value = api.dashboardData({ ...data, secret: "PRIVATE" }, user);
  assert.equal(value.secret, undefined);
  assert.equal(value.metrics[0].value, 32);
  for (const patch of [
    { scope: "portal" },
    { companyId: id },
    { metrics: [{ key: "orders", value: 1 }] },
    { recent: [{ ...row, companyId: id }] },
    { metrics: data.metrics.map((m) => ({ ...m, value: -1 })) },
    {
      attention: [
        { ...row, status: "DELIVERED", integrationStatus: "SUCCESS" },
      ],
    },
  ])
    assert.throws(() => api.dashboardData({ ...data, ...patch }, user));
  let calls = 0;
  const transport = async (op) => {
      calls++;
      assert.deepEqual(op, { path: "/api/v1/dashboard", method: "GET" });
      return data;
    },
    signal = new AbortController().signal;
  assert.equal(
    (await new api.DashboardClient({}, user, transport).read(signal)).scope,
    "company",
  );
  for (const patch of [
    { companyId: null },
    { mustChangePassword: true },
    { role: "UNKNOWN" },
    { role: "SALES_STAFF" },
  ])
    await assert.rejects(
      new api.DashboardClient({}, { ...user, ...patch }, transport).read(
        signal,
      ),
    );
  assert.equal(calls, 1);
});
test("Dashboard record links use existing role destinations and companion Admin selector contract", () => {
  assert.equal(
    api.dashboardOrderLink("CUSTOMER_USER", row),
    "/orders/history/" + id,
  );
  assert.equal(
    api.dashboardOrderLink("SALES_STAFF", row),
    `/customers/${company}/orders/${id}`,
  );
  assert.equal(
    api.dashboardOrderLink("INTERNAL_ADMIN", row),
    `/orders?companyId=${company}&orderId=${id}`,
  );
  assert.throws(() =>
    api.dashboardOrderLink("INTERNAL_ADMIN", { ...row, id: "../../private" }),
  );
});
test("Dashboard renders real all-time metrics and accessible bounded tables/links without financial samples or implicit commands", () => {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ui.DashboardSummary, {
        data: api.dashboardData(data, user),
        role: user.role,
      }),
    ),
  );
  assert.match(html, /32/);
  assert.match(html, /all recorded dates/);
  assert.match(html, /&lt;Synthetic company&gt;/);
  assert.match(html, /<caption>Up to six latest non-draft orders/);
  assert.match(html, /scope="col"/);
  assert.match(html, /role="region"/);
  assert.match(html, /href="\/orders\/history\//);
  assert.match(html, /ERP processing exception/);
  assert.doesNotMatch(
    html,
    /AED|8,420|184|Last 12 months|Expected tomorrow|Confirm order|Retry now|Frequently purchased/,
  );
  const empty = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ui.DashboardSummary, {
        data: { ...data, recent: [], attention: [] },
        role: user.role,
      }),
    ),
  );
  assert.match(empty, /No recent non-draft orders/);
  assert.match(empty, /No matching attention records/);
});
