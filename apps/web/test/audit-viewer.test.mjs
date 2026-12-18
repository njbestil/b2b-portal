import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
let vite, api, AuditDetails;
before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true },
  });
  api = await vite.ssrLoadModule("/src/features/audit-viewer/api.ts");
  ({ AuditDetails } = await vite.ssrLoadModule(
    "/src/features/audit-viewer/AuditPage.tsx",
  ));
});
after(() => vite?.close());
const id = "12345678-1234-4234-8234-123456789abc";
const row = {
  id,
  companyId: null,
  actorUserId: id,
  actorRole: "INTERNAL_ADMIN",
  action: "order.submitted",
  targetType: "order",
  targetId: id,
  createdAt: "2026-11-29T12:00:00.000Z",
  metadata: { requestId: id, outcome: "success" },
};
test("audit client bounds filters and validates projection without forwarding private fields", async () => {
  const filters = {
      ...api.emptyAuditFilters,
      action: "order.submitted",
      from: "2026-11-29",
      to: "2026-11-29",
    },
    q = new URLSearchParams(api.auditQuery(filters, 20));
  assert.equal(q.get("from"), "2026-11-29T00:00:00.000Z");
  assert.equal(q.get("to"), "2026-11-29T23:59:59.999Z");
  for (const f of [
    { action: "bad'" },
    { actorUserId: "../" },
    { actorRole: "ROOT" },
    { from: "bad" },
  ])
    assert.throws(() => api.auditQuery({ ...filters, ...f }, 0));
  assert.equal(
    api.auditEntry({ ...row, passwordHash: "PRIVATE" }).passwordHash,
    undefined,
  );
  assert.throws(() => api.auditEntry({ ...row, metadata: { raw: "PRIVATE" } }));
  let calls = 0;
  const transport = async () => {
    calls++;
    return { items: [row], total: 1, offset: 0, limit: 20 };
  };
  const client = new api.AuditClient(
    {},
    { id, role: "INTERNAL_ADMIN", companyId: null, mustChangePassword: false },
    transport,
  );
  assert.equal(
    (await client.list(api.emptyAuditFilters, 0, new AbortController().signal))
      .items.length,
    1,
  );
  const denied = new api.AuditClient(
    {},
    { id, role: "SALES_STAFF", companyId: null, mustChangePassword: false },
    transport,
  );
  await assert.rejects(
    denied.list(api.emptyAuditFilters, 0, new AbortController().signal),
  );
  assert.equal(calls, 1);
});
test("audit drawer content renders escaped, curated IDs", () => {
  const html = renderToStaticMarkup(
    createElement(AuditDetails, { entry: row }),
  );
  assert.match(html, /<dl class="audit-details"/);
  assert.doesNotMatch(html, /<details>|<summary>/);
  assert.match(html, /requestId/);
  assert.match(html, /Company ID/);
  assert.doesNotMatch(html, /role="button"|PRIVATE/);
});
