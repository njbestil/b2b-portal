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
  api = await vite.ssrLoadModule("/src/features/portal-configuration/api.ts");
  ui = await vite.ssrLoadModule(
    "/src/features/portal-configuration/ConfigurationPage.tsx",
  );
});
after(() => vite?.close());
const data = {
  observedAt: "2026-11-30T09:00:00.000Z",
  cancellation: { mode: "required_free_text", maximumCharacters: 500 },
  applications: { businessCategory: "not_collected" },
  notifications: {
    delivery: "in_app",
    authoring: "built_in",
    definitions: [
      {
        type: "order.confirmed",
        title: "<Confirmed>",
        message: "Safe & escaped",
      },
    ],
  },
  health: {
    storage: { provider: "json", status: "up" },
    database: {
      provider: "postgresql",
      configured: false,
      status: "not_in_use",
    },
    erp: { provider: null, status: "unconfigured" },
  },
};
test("configuration client projects only valid metadata and guards non-Admin/preview identities", async () => {
  assert.equal(
    api.configuration({ ...data, environment: "PRIVATE" }).environment,
    undefined,
  );
  for (const patch of [
    { observedAt: "bad" },
    { cancellation: { mode: "fixed_list", maximumCharacters: 500 } },
    {
      notifications: {
        ...data.notifications,
        definitions: [
          ...data.notifications.definitions,
          ...data.notifications.definitions,
        ],
      },
    },
  ])
    assert.throws(() => api.configuration({ ...data, ...patch }));
  let calls = 0;
  const s = new AbortController().signal,
    id = "12345678-1234-4234-8234-123456789abc",
    user = {
      id,
      companyId: null,
      role: "INTERNAL_ADMIN",
      mustChangePassword: false,
    };
  const c = new api.ConfigurationClient({}, user, async (op) => {
    calls++;
    assert.deepEqual(op, {
      path: "/api/v1/admin/configuration",
      method: "GET",
    });
    return data;
  });
  assert.equal((await c.read(s)).cancellation.maximumCharacters, 500);
  for (const patch of [
    { role: "SALES_STAFF" },
    { companyId: id },
    { mustChangePassword: true },
  ])
    await assert.rejects(
      new api.ConfigurationClient({}, { ...user, ...patch }, async () => {
        calls++;
        return data;
      }).read(s),
    );
  assert.equal(calls, 1);
});
test("reference cards expose native policy details, honest unavailable capabilities and safe links without fake management actions", () => {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ui.ConfigurationCards, { data: api.configuration(data) }),
    ),
  );
  assert.match(html, /<details>/);
  assert.match(html, /<summary>View reason policy/);
  assert.match(html, /500 characters/);
  assert.match(html, /Not collected/);
  assert.match(html, /1 built-in messages/);
  assert.match(html, /ERP not configured/);
  assert.match(html, /&lt;Confirmed&gt;/);
  assert.match(html, /Safe &amp; escaped/);
  assert.doesNotMatch(html, />Manage<|Operating normally|12 active values/);
  assert.match(html, /href="\/operations\/diagnostics"/);
});
test("a failed PostgreSQL probe cannot be summarized as dependencies available", () => {
  const report = structuredClone(data);
  report.health.storage = { provider: "postgresql", status: "up" };
  report.health.database = {
    provider: "postgresql",
    configured: true,
    status: "down",
  };
  report.health.erp = { provider: "mock", status: "up" };
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ui.ConfigurationCards, { data: api.configuration(report) }),
    ),
  );
  assert.match(html, /Attention required/);
  assert.doesNotMatch(html, /Dependencies available/);
});
