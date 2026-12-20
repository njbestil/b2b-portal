import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
let vite, api, NotificationCard;
before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true },
  });
  api = await vite.ssrLoadModule("/src/features/notifications/api.ts");
  ({ NotificationCard } = await vite.ssrLoadModule(
    "/src/features/notifications/NotificationsPage.tsx",
  ));
});
after(() => vite?.close());
const id = "12345678-1234-4234-8234-123456789abc",
  at = "2026-11-29T12:00:00.000Z",
  row = {
    id,
    type: "order.confirmed",
    title: "Order <script>update</script>",
    message: "Check & review the current status.",
    createdAt: at,
    readAt: null,
    href: `/orders/history/${id}`,
    targetLabel: "View order",
  },
  user = {
    id,
    role: "CUSTOMER_ADMIN",
    companyId: id,
    mustChangePassword: false,
  },
  signal = new AbortController().signal;
test("Admin notices open a bounded company and order selection", async () => {
  const href = `/orders?companyId=${id}&orderId=${id}`;
  const client = new api.NotificationClient(
    {},
    { ...user, role: "INTERNAL_ADMIN", companyId: null },
    async () => ({
      items: [{ ...row, href }],
      offset: 0,
      limit: 20,
      total: 1,
      unread: 1,
    }),
  );
  assert.equal((await client.list("all", 0, signal)).items[0].href, href);
});
test("inbox client validates paging, projection and internal destinations before exposing data", async () => {
  const requests = [],
    client = new api.NotificationClient({}, user, async (op) => {
      requests.push(op);
      return { items: [row], offset: 0, limit: 20, total: 1, unread: 1 };
    });
  assert.equal(
    (await client.list("unread", 0, signal)).items[0].href,
    row.href,
  );
  assert.equal(
    requests[0].path,
    "/api/v1/notifications?state=unread&offset=0&limit=20",
  );
  await assert.rejects(client.list("unknown", 0, signal));
  await assert.rejects(client.list("all", 100001, signal));
  assert.equal(requests.length, 1);
  for (const patch of [
    { href: "https://evil.example.test/", targetLabel: "View order" },
    { href: "//evil.example.test" },
    { href: `/orders?companyId=${id}&orderId=${id}&compose=${id}` },
    { href: "/orders/history/../admin" },
    { readAt: "invalid" },
    { readAt: "2020-01-01T00:00:00.000Z" },
    { id: "bad" },
    { targetLabel: "Injected destination" },
  ])
    assert.throws(() => api.notice({ ...row, ...patch }));
  assert.equal(
    api.notice({ ...row, userId: "PRIVATE", passwordHash: "PRIVATE" }).userId,
    undefined,
  );
  for (const invalid of [
    { items: [row, row], total: 2, unread: 2, offset: 0, limit: 20 },
    { items: [row], total: 0, unread: 0, offset: 0, limit: 20 },
  ])
    await assert.rejects(
      new api.NotificationClient({}, user, async () => invalid).list(
        "all",
        0,
        signal,
      ),
    );
});
test("read/unread and mark-all send explicit self commands; restricted users make no requests", async () => {
  const requests = [],
    client = new api.NotificationClient({}, user, async (op) => {
      requests.push(op);
      return { updated: true };
    });
  await client.mark(id, true, signal);
  await client.mark(id, false, signal);
  await client.mark(null, true, signal);
  assert.deepEqual(
    requests.map((x) => [x.method, x.body]),
    [
      ["PATCH", { read: true }],
      ["PATCH", { read: false }],
      ["POST", {}],
    ],
  );
  assert.equal(requests[2].path, "/api/v1/notifications/read-all");
  await assert.rejects(client.mark(null, false, signal));
  await assert.rejects(client.mark("../", true, signal));
  await assert.rejects(
    new api.NotificationClient(
      {},
      { ...user, mustChangePassword: true },
      async () => {
        throw Error("Must not call");
      },
    ).list("all", 0, signal),
  );
  assert.equal(requests.length, 3);
});
test("notification cards render escaped content, real links, explicit read state and native controls", () => {
  const render = (entry) =>
    renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(NotificationCard, { entry, busy: false, onMark() {} }),
      ),
    );
  const unread = render(row);
  assert.match(unread, /data-read="false"/);
  assert.match(unread, /Unread/);
  assert.match(unread, /Mark as read/);
  assert.match(unread, /href="\/orders\/history\//);
  assert.match(unread, /&lt;script&gt;/);
  assert.doesNotMatch(unread, /<script>|role="button"/);
  const read = render({ ...row, readAt: at, href: null, targetLabel: null });
  assert.match(read, /Mark as unread/);
  assert.doesNotMatch(read, /<a /);
});
