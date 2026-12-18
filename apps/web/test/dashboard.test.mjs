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
  recent: [{ ...row, total: { amount: "1234.5", currency: "NZD" } }],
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
  assert.match(html, /NZD 1,234\.50/);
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
  assert.match(
    empty,
    /<th scope="col">Order<\/th><th scope="col">Created<\/th><th scope="col">Total<\/th><th scope="col">Status<\/th>/,
  );
  assert.match(
    empty,
    /colSpan="5">No recent non-draft orders in this scope\./i,
  );
  assert.match(empty, /No matching attention records/);
});

test("Admin greeting uses Dubai time at morning, afternoon and evening boundaries", () => {
  for (const [time, period] of [
    ["2026-12-02T00:59:00Z", "evening"],
    ["2026-12-02T01:00:00Z", "morning"],
    ["2026-12-02T07:59:00Z", "morning"],
    ["2026-12-02T08:00:00Z", "afternoon"],
    ["2026-12-02T14:00:00Z", "evening"],
  ]) {
    assert.equal(
      ui.dashboardGreeting(" Noura Hassan ", new Date(time)),
      `Good ${period}, Noura`,
    );
  }
});

test("Admin action centre links to review and order records using live counts, without sample financial metrics", () => {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ui.DashboardSummary, {
        data: {
          ...data,
          scope: "portal",
          companyId: null,
          ordersToday: 2,
          tradeMetrics: data.metrics,
          erpExceptions: [],
          metrics: [
            { key: "activeCompanies", value: 2 },
            { key: "pendingCompanies", value: 3 },
            { key: "orders", value: 7 },
            { key: "erpExceptions", value: 1 },
          ],
        },
        role: "INTERNAL_ADMIN",
      }),
    ),
  );
  assert.match(html, /href="\/customer-applications"/);
  assert.match(html, /3 pending company records/);
  assert.match(html, /3 items/);
  assert.match(html, /href="\/orders\?companyId=/);
  assert.match(html, /Platform overview/);
  assert.match(html, /Orders today/);
  assert.match(html, /Order value unavailable/);
  assert.doesNotMatch(html, /All portal companies · Company and ERP counts/);
  assert.match(html, /Active companies/);
  assert.match(html, /Pending companies/);
  assert.doesNotMatch(html, /Platform operations|Integration monitoring/);
  assert.doesNotMatch(html, /Dashboard destinations|Your workspace/);
  assert.doesNotMatch(html, /Portal orders/);
  assert.doesNotMatch(
    html,
    /AED|\+8 this month|Frequently purchased|Contact Daniel/,
  );
});

test("Admin DTO retains compatible counts and exception feed without rendering removed lower panels", () => {
  const admin = { ...user, companyId: null, role: "INTERNAL_ADMIN" };
  const exception = {
    id,
    companyName: "Synthetic exception company",
    orderNumber: "PO-100",
    status: "FAILED",
    updatedAt: "2026-12-02T01:00:00.000Z",
  };
  const dto = {
    ...data,
    scope: "portal",
    companyId: null,
    metrics: [
      "activeCompanies",
      "pendingCompanies",
      "orders",
      "erpExceptions",
    ].map((key) => ({ key, value: 1 })),
    tradeMetrics: data.metrics,
    erpExceptions: [exception],
    attention: [],
  };
  const parsed = api.dashboardData(dto, admin);
  assert.equal(parsed.ordersToday, null);
  assert.equal(
    api.dashboardData({ ...dto, ordersToday: 4 }, admin).ordersToday,
    4,
  );
  assert.throws(() => api.dashboardData({ ...dto, ordersToday: -1 }, admin));
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ui.DashboardSummary, { data: parsed, role: admin.role }),
    ),
  );
  assert.doesNotMatch(html, /Synthetic exception company/);
  assert.doesNotMatch(html, /PO-100/);
  assert.doesNotMatch(html, /Last updated/);
  for (const patch of [
    { tradeMetrics: undefined },
    { tradeMetrics: data.metrics.map((m) => ({ ...m, value: -1 })) },
    { erpExceptions: undefined },
    { erpExceptions: Array(6).fill(exception) },
    { erpExceptions: [{ ...exception, status: "SUCCESS" }] },
    { erpExceptions: [exception, exception] },
  ])
    assert.throws(() => api.dashboardData({ ...dto, ...patch }, admin));
  assert.equal(
    api.dashboardData({ ...dto, erpExceptions: null }, admin).erpExceptions,
    null,
  );
});

test("Admin card details show meaningful live figures, exact money and explicit unavailable states", () => {
  const details = {
    companiesAddedThisMonth: 8,
    applicationsRequiringReview: 4,
    retryableExceptions: 2,
    todayOrderValue: { currency: "AED", amount: "9007199254740993.125" },
  };
  const adminData = {
    ...data,
    scope: "portal",
    companyId: null,
    ordersToday: 86,
    cardDetails: details,
    tradeMetrics: data.metrics,
    erpExceptions: [],
    metrics: [
      "activeCompanies",
      "pendingCompanies",
      "orders",
      "erpExceptions",
    ].map((key) => ({ key, value: 12 })),
  };
  const admin = { ...user, companyId: null, role: "INTERNAL_ADMIN" };
  const parsed = api.dashboardData(adminData, admin);
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ui.DashboardSummary, { data: parsed, role: admin.role }),
    ),
  );
  for (const text of [
    "+8 this month",
    "4 require review",
    "2 retryable",
    "AED 9,007,199,254,740,993.125",
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(
    html,
    /Company status is|Integration is Failed|dashboard-scope-note/,
  );
  assert.equal(
    ui.adminMetricDetail("orders", { ...parsed, ordersToday: 0 }),
    "No orders yet today",
  );
  assert.equal(
    ui.adminMetricDetail("orders", { ...parsed, cardDetails: null }),
    "Order value unavailable",
  );
  for (const patch of [
    { retryableExceptions: -1 },
    { applicationsRequiringReview: 1.5 },
    { todayOrderValue: { amount: "NaN", currency: "AED" } },
    { todayOrderValue: { amount: "1", currency: "<x>" } },
  ])
    assert.throws(() =>
      api.dashboardData(
        { ...adminData, cardDetails: { ...details, ...patch } },
        admin,
      ),
    );
});
