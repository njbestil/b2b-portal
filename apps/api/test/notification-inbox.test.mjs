import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { authFixture } from "./helpers/auth-fixture.mjs";
import { createAuthorization } from "../dist/services/authorization.js";
import {
  createNotificationInbox,
  inboxQuery,
} from "../dist/services/notification-inbox.js";
import { createJsonNotificationInbox } from "../dist/infrastructure/json/notification-inbox.js";
import { createPostgresNotificationInbox } from "../dist/infrastructure/postgres-notification-inbox.js";
import { createJsonNotifications } from "../dist/infrastructure/json/notifications.js";
import { createPostgresNotifications } from "../dist/infrastructure/postgres-notifications.js";
import { createApp } from "../dist/app.js";
for (const provider of ["json", "postgresql"]) {
  const options = {
    skip:
      provider === "postgresql" && !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL
        ? "Set B2B_TEST_MIGRATIONS_DATABASE_URL"
        : false,
  };
  async function fixture(t) {
    const f = await authFixture(t, provider);
    for (let i = 0; i < 6; i++)
      await f.setUser({ mustChangePassword: false }, i);
    f.writer =
      provider === "json"
        ? createJsonNotifications(f.directory)
        : createPostgresNotifications(f.pool);
    f.repo =
      provider === "json"
        ? createJsonNotificationInbox(f.security, f.writer, f.now)
        : createPostgresNotificationInbox(f.pool, f.now);
    f.inbox = createNotificationInbox(f.repo);
    f.actor = async (index = 2) => {
      const token = await f.login(index);
      return createAuthorization(f.auth.authenticateAccess).admit(
        token.accessToken,
        "notifications.manage",
      );
    };
    f.add = async (index = 2, patch = {}) => {
      const r = {
        id: randomUUID(),
        userId: f.data.users[index].id,
        type: "order.confirmed",
        title: "Order update",
        message: "Check the current order status.",
        targetType: "order",
        targetId: f.data.orders[1].id,
        createdAt: new Date(f.now()).toISOString(),
        readAt: null,
        ...patch,
      };
      await f.writer.append(r);
      return r;
    };
    if (provider === "postgresql")
      for (const o of f.data.orders)
        await f.pool.query(
          "INSERT INTO orders(id,company_id,created_by_user_id,order_number,order_status,integration_status,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)",
          [
            o.id,
            o.companyId,
            o.createdByUserId,
            o.orderNumber,
            o.status,
            o.integrationStatus,
            o.createdAt,
          ],
        );
    return f;
  }
  test(
    `${provider}: self inbox pages/read-unread persist without changing delivery identity or another recipient`,
    options,
    async (t) => {
      const f = await fixture(t),
        actor = await f.actor(),
        other = await f.actor(3),
        a = await f.add(),
        b = await f.add();
      await f.add(3);
      await f.add(4);
      const first = await f.inbox.list(actor, { limit: 1 }),
        second = await f.inbox.list(actor, { limit: 1, offset: 1 });
      assert.deepEqual(
        [first.items[0].id, second.items[0].id],
        [a.id, b.id].sort(),
      );
      assert.equal(first.total, 2);
      assert.equal(first.unread, 2);
      assert.equal(first.items[0].href, `/orders/history/${a.targetId}`);
      assert.doesNotMatch(
        JSON.stringify(first),
        /userId|passwordHash|companyId|sessionId/,
      );
      f.clock.value += 1000;
      await f.inbox.mark(actor, a.id.toUpperCase(), { read: true });
      const read = (await f.inbox.list(actor, { state: "read" })).items[0];
      assert.equal(read.id, a.id);
      const at = read.readAt;
      f.clock.value += 1000;
      await f.inbox.mark(actor, a.id, { read: true });
      await f.writer.appendOnce(a);
      assert.equal(
        (await f.inbox.list(actor, { state: "read" })).items[0].readAt,
        at,
      );
      assert.equal((await f.inbox.list(other, {})).unread, 1);
      await assert.rejects(
        f.inbox.mark(other, a.id, { read: true }),
        (e) => e.code === "not_found",
      );
      await assert.rejects(
        f.inbox.mark(other, randomUUID(), { read: true }),
        (e) => e.code === "not_found",
      );
      await f.inbox.mark(actor, a.id, { read: false });
      assert.equal((await f.inbox.list(actor, { state: "unread" })).total, 2);
      await f.inbox.markAll(actor, {});
      assert.equal((await f.inbox.list(actor, {})).unread, 0);
      assert.equal((await f.inbox.list(other, {})).unread, 1);
      assert.equal((await f.inbox.list(actor, { offset: 50 })).total, 2);
      const reopened =
        provider === "json"
          ? createJsonNotificationInbox(
              f.security,
              createJsonNotifications(f.directory),
              f.now,
            )
          : createPostgresNotificationInbox(f.pool, f.now);
      assert.equal(
        (await reopened.list(actor, { offset: 0, limit: 20, state: "read" }))
          .total,
        2,
      );
    },
  );
  test(
    `${provider}: concurrent deliveries and inbox marking preserve every record and read state`,
    options,
    async (t) => {
      const f = await fixture(t),
        actor = await f.actor(),
        a = await f.add();
      await Promise.all([
        f.inbox.mark(actor, a.id, { read: true }),
        ...Array.from({ length: 12 }, () => f.add()),
      ]);
      const p = await f.inbox.list(actor, {});
      assert.equal(p.total, 13);
      assert.equal(p.unread, 12);
      assert.ok(p.items.find((r) => r.id === a.id).readAt);
      await Promise.all([f.writer.appendOnce(a), f.inbox.markAll(actor, {})]);
      assert.equal((await f.inbox.list(actor, {})).unread, 0);
    },
  );
  test(
    `${provider}: current account/session/expiry reject saved inbox authority without modifying notices`,
    options,
    async (t) => {
      const f = await fixture(t),
        actor = await f.actor(),
        a = await f.add();
      await assert.rejects(
        f.inbox.list({ ...actor }, {}),
        (e) => e.name === "AuthorizationError",
      );
      await f.setUser({ status: "SUSPENDED" }, 2);
      await assert.rejects(f.inbox.list(actor, {}));
      await assert.rejects(f.inbox.mark(actor, a.id, { read: true }));
      await f.setUser({ status: "ACTIVE" }, 2);
      assert.equal((await f.inbox.list(actor, {})).unread, 1);
      await f.setUser({ mustChangePassword: true }, 2);
      await assert.rejects(f.inbox.markAll(actor, {}));
      await f.setUser({ mustChangePassword: false }, 2);
      f.clock.value = Date.parse(actor.accessExpiresAt);
      await assert.rejects(f.inbox.list(actor, {}));
    },
  );
  test(
    `${provider}: navigation follows current tenant and Sales assignment while historical messages remain self-scoped`,
    options,
    async (t) => {
      const f = await fixture(t),
        actor = await f.actor(),
        sales = await f.actor(1),
        own = await f.add(),
        foreign = await f.add(2, { targetId: f.data.orders[2].id }),
        staff = await f.add(1);
      const admin = await f.actor(0),
        notice = await f.add(0, { type: "order.delivered" });
      assert.equal(
        (await f.inbox.list(admin, {})).items.find((r) => r.id === notice.id)
          .href,
        `/orders?companyId=${f.data.orders[1].companyId}&orderId=${notice.targetId}`,
      );
      let p = await f.inbox.list(actor, {});
      assert.equal(p.items.find((r) => r.id === foreign.id).href, null);
      assert.ok(p.items.find((r) => r.id === own.id).href);
      assert.equal((await f.inbox.list(sales, {})).items[0].href, null);
      const a = {
        id: randomUUID(),
        companyId: f.data.companies[0].id,
        salesStaffUserId: f.data.users[1].id,
        assignedByUserId: f.data.users[0].id,
        isPrimary: true,
        active: true,
        createdAt: new Date(f.now()).toISOString(),
        endedAt: null,
      };
      if (provider === "json")
        await writeFile(
          join(f.directory, "customer_sales_assignments.json"),
          JSON.stringify([a]),
        );
      else
        await f.pool.query(
          "INSERT INTO customer_sales_assignments(id,company_id,sales_staff_user_id,assigned_by_user_id,is_primary,active,created_at) VALUES($1,$2,$3,$4,true,true,$5)",
          [
            a.id,
            a.companyId,
            a.salesStaffUserId,
            a.assignedByUserId,
            a.createdAt,
          ],
        );
      assert.equal(
        (await f.inbox.list(sales, {})).items[0].href,
        `/customers/${a.companyId}/orders/${staff.targetId}`,
      );
      if (provider === "json")
        await writeFile(
          join(f.directory, "customer_sales_assignments.json"),
          JSON.stringify([{ ...a, active: false, endedAt: a.createdAt }]),
        );
      else
        await f.pool.query(
          "UPDATE customer_sales_assignments SET active=false,ended_at=created_at WHERE id=$1",
          [a.id],
        );
      assert.equal((await f.inbox.list(sales, {})).items[0].href, null);
      await f.add(2, { type: "order.confirmation_requested" });
      assert.ok(
        (await f.inbox.list(actor, {})).items.some(
          (r) => r.href === `/orders/confirmations/${own.targetId}`,
        ),
      );
    },
  );
  test(
    `${provider}: actual HTTP inbox rejects selectors, repeated filters and invalid bodies; all normal roles access only their own notices`,
    options,
    async (t) => {
      const f = await fixture(t),
        a = await f.add(),
        server = createApp({
          sessions: f.auth,
          notificationInbox: f.inbox,
          logger() {},
        }).listen(0, "127.0.0.1");
      await once(server, "listening");
      t.after(
        () =>
          new Promise((resolve, reject) =>
            server.close((e) => (e ? reject(e) : resolve())),
          ),
      );
      const base = `http://127.0.0.1:${server.address().port}/api/v1/notifications`,
        tokens = await f.login(2),
        headers = {
          Authorization: `Bearer ${tokens.accessToken}`,
          "Content-Type": "application/json",
        };
      const get = await fetch(base, { headers });
      assert.equal(get.status, 200);
      assert.equal(get.headers.get("cache-control"), "no-store");
      assert.equal((await get.json()).data.items[0].id, a.id);
      for (const q of [
        "userId=" + a.userId,
        "companyId=" + f.data.companies[0].id,
        "state=unread&state=read",
        "limit=101",
        "offset=-1",
        "state=bogus",
      ]) {
        assert.equal((await fetch(base + "?" + q, { headers })).status, 400, q);
      }
      for (const body of [
        { read: true, userId: a.userId },
        { read: "true" },
        {},
        [],
        null,
      ])
        assert.equal(
          (
            await fetch(base + "/" + a.id, {
              method: "PATCH",
              headers,
              body: JSON.stringify(body),
            })
          ).status,
          400,
        );
      assert.equal(
        (
          await fetch(base + "/" + a.id, {
            method: "PATCH",
            headers,
            body: JSON.stringify({ read: true }),
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await fetch(base + "/read-all", {
            method: "POST",
            headers,
            body: "{}",
          })
        ).status,
        200,
      );
      assert.equal((await fetch(base, { headers: {} })).status, 401);
      for (const index of [0, 1, 3, 4]) {
        const token = await f.login(index),
          r = await fetch(base, {
            headers: { Authorization: `Bearer ${token.accessToken}` },
          });
        assert.equal(r.status, 200);
        assert.equal((await r.json()).data.total, 0);
      }
    },
  );
  test(
    `${provider}: compressed, oversized and unsupported inbox bodies are rejected before read state changes`,
    options,
    async (t) => {
      const f = await fixture(t),
        a = await f.add(),
        tokens = await f.login(2),
        actor = await f.actor(),
        server = createApp({
          sessions: f.auth,
          notificationInbox: f.inbox,
          logger() {},
        }).listen(0, "127.0.0.1");
      await once(server, "listening");
      t.after(
        () =>
          new Promise((resolve, reject) =>
            server.close((e) => (e ? reject(e) : resolve())),
          ),
      );
      const base = `http://127.0.0.1:${server.address().port}/api/v1/notifications`,
        headers = {
          Authorization: `Bearer ${tokens.accessToken}`,
          "Content-Type": "application/json",
        };
      for (const [path, method, body] of [
        [`/${a.id}`, "PATCH", { read: true }],
        ["/read-all", "POST", {}],
      ]) {
        const response = await fetch(base + path, {
          method,
          headers: { ...headers, "Content-Encoding": "gzip" },
          body: gzipSync(JSON.stringify(body)),
        });
        assert.equal(response.status, 415);
      }
      assert.equal(
        (
          await fetch(base + `/${a.id}`, {
            method: "PATCH",
            headers,
            body: JSON.stringify({ read: true, extra: "x".repeat(2000) }),
          })
        ).status,
        413,
      );
      assert.equal(
        (
          await fetch(base + `/${a.id}`, {
            method: "PATCH",
            headers: { ...headers, "Content-Type": "text/plain" },
            body: '{"read":true}',
          })
        ).status,
        415,
      );
      assert.equal((await f.inbox.list(actor, {})).unread, 1);
    },
  );
  if (provider === "json")
    test("JSON corrupt/duplicate notification data refuses inbox reads and writes without replacement", async (t) => {
      const f = await fixture(t),
        actor = await f.actor(),
        a = await f.add(),
        path = join(f.directory, "notifications.json"),
        text = JSON.stringify([a, a]);
      await writeFile(path, text);
      await assert.rejects(
        f.inbox.list(actor, {}),
        (e) => e.code === "unavailable",
      );
      await assert.rejects(f.inbox.markAll(actor, {}));
      assert.equal(await readFile(path, "utf8"), text);
    });
}
test("inbox query bounds and invalid shapes are rejected before provider I/O", () => {
  for (const v of [
    null,
    [],
    { state: ["read", "unread"] },
    { limit: 0 },
    { limit: 101 },
    { offset: "01" },
    { offset: 100001 },
    { userId: randomUUID() },
  ])
    assert.throws(() => inboxQuery(v));
  assert.deepEqual(inboxQuery({}), { offset: 0, limit: 20, state: "all" });
});
