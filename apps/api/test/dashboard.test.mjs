import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { dashboardFixture } from "./helpers/dashboard-fixture.mjs";
import { barrier } from "./helpers/auth-fixture.mjs";
import { createDashboard } from "../dist/services/dashboard.js";
import { analytics, dubaiDay } from "../dist/services/dashboard-analytics.js";

test("Admin analytics separates Dubai days, exact amounts and mixed currencies", () => {
  const now = "2026-12-01T20:00:00Z";
  const group = {
    day: dubaiDay(Date.parse(now)),
    companyId: randomUUID(),
    companyName: "Example",
    status: "CONFIRMED",
    count: 1,
    currency: "AED",
    amount: "0.1",
  };
  const rows = [
    group,
    { ...group, amount: "0.2" },
    { ...group, day: "2026-11-25", currency: "USD" },
  ];
  const [week, month] = analytics(rows, now, {}).periods;
  assert.equal(week.daily.at(-1).day, "2026-12-02");
  assert.equal(week.amount, "0.3");
  assert.equal(week.byValue[0].amount, "0.3");
  assert.equal(week.previousCount, 1);
  assert.equal(week.previousAmount, null);
  assert.equal(month.count, 3);
  assert.equal(month.amount, null);
  assert.deepEqual(month.byValue, []);
  assert.equal(month.byCount[0].count, 3);
});
import { createPostgresApplications } from "../dist/infrastructure/postgres-applications.js";
const counts = (r) =>
  Object.fromEntries(r.metrics.map((m) => [m.key, m.value]));
for (const provider of ["json", "postgresql"]) {
  const opts = {
    skip:
      provider === "postgresql" &&
      !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL,
  };
  test(
    provider +
      ": complete role-scoped counts exceed bounded recent pages and exclude foreign company records",
    opts,
    async (t) => {
      const f = await dashboardFixture(t, provider),
        admin = await f.actor(),
        sales = await f.actor(1),
        customer = await f.actor(2),
        buyer = await f.actor(3);
      const portal = await f.service(admin),
        assigned = await f.service(sales),
        own = await f.service(customer);
      assert.deepEqual(counts(portal), {
        activeCompanies: 2,
        pendingCompanies: 1,
        orders: 32,
        erpExceptions: 19,
      });
      assert.deepEqual(counts(assigned), {
        companies: 1,
        openOrders: 16,
        awaitingConfirmation: 4,
        erpExceptions: 18,
      });
      assert.deepEqual(counts(own), {
        openOrders: 16,
        fulfillingOrders: 4,
        awaitingConfirmation: 4,
        deliveredOrders: 4,
      });
      assert.deepEqual(counts(await f.service(buyer)), counts(own));
      for (const r of [portal, assigned, own]) {
        assert.equal(r.recent.length, 6);
        assert.equal(r.attention.length, r === portal ? 4 : 5);
        assert.ok(r.recent.every((o) => o.status !== "DRAFT"));
        assert.doesNotMatch(
          JSON.stringify(r),
          /passwordHash|credentialFingerprint|createdByUserId|email|FOREIGN_SECRET/,
        );
      }
      assert.equal(portal.recent[0].orderNumber, "FOREIGN-1");
      assert.equal(own.analytics, undefined);
      assert.equal(assigned.analytics, undefined);
      for (const period of portal.analytics.periods) {
        assert.equal(period.daily.length, period.days);
        assert.equal(
          period.statuses.reduce((sum, s) => sum + s.count, 0),
          period.count,
        );
      }
      for (const r of [own, assigned])
        assert.ok(
          [...r.recent, ...r.attention].every(
            (o) => o.companyId === f.data.companies[0].id,
          ),
        );
      await assert.rejects(f.service({ ...admin }));
      const empty = await f.actor(4);
      assert.equal((await f.service(empty)).recent.length, 2);
      await f.changeAssignment({ active: false });
      assert.deepEqual(counts(await f.service(sales)), {
        companies: 0,
        openOrders: 0,
        awaitingConfirmation: 0,
        erpExceptions: 0,
      });
      assert.equal((await f.service(sales)).recent.length, 0);
      await f.changeAssignment({ active: true, isPrimary: false });
      assert.equal(counts(await f.service(sales)).companies, 0);
      await f.changeAssignment({
        isPrimary: true,
        createdAt: new Date(f.now() + 86400000).toISOString(),
      });
      assert.equal(counts(await f.service(sales)).companies, 0);
      await f.changeAssignment({ createdAt: "2026-10-01T00:00:00.000Z" });
      await f.companyStatus("SUSPENDED");
      assert.equal(counts(await f.service(sales)).companies, 0);
      await assert.rejects(f.service(customer));
    },
  );
  test(
    provider +
      ": no-selector HTTP summary is private, role derived and read-only",
    opts,
    async (t) => {
      const f = await dashboardFixture(t, provider),
        token = (await f.login(2)).accessToken,
        get = (suffix) =>
          fetch(f.url + "/api/v1/dashboard" + suffix, {
            headers: { authorization: "Bearer " + token },
          });
      const r = await get("");
      assert.equal(r.status, 200);
      assert.equal(r.headers.get("cache-control"), "no-store");
      assert.equal((await r.json()).data.scope, "company");
      const query = "/orders?from=2026-12-02&to=2026-12-02&status=DELIVERED";
      assert.equal((await get(query)).status, 400);
      const adminToken = (await f.login(0)).accessToken;
      const filtered = await fetch(f.url + "/api/v1/dashboard" + query, {
        headers: { authorization: "Bearer " + adminToken },
      });
      assert.equal(filtered.status, 200);
      const result = (await filtered.json()).data;
      assert.equal(result.filteredCount, 1);
      for (const limit of [5, 10, 20, 7]) {
        const page = await fetch(
          f.url + "/api/v1/dashboard" + query + "&limit=" + limit,
          {
            headers: { authorization: "Bearer " + adminToken },
          },
        );
        assert.equal(page.status, limit === 7 ? 400 : 200);
      }
      assert.equal(result.recent[0].orderNumber, "FOREIGN-1");
      for (const q of [
        "?companyId=" + f.data.companies[1].id,
        "?role=INTERNAL_ADMIN",
        "?userId=" + f.data.users[0].id,
        "?limit=1000",
      ])
        assert.equal((await get(q)).status, 400);
      assert.equal((await fetch(f.url + "/api/v1/dashboard")).status, 401);
      assert.equal(
        (
          await fetch(f.url + "/api/v1/dashboard", {
            method: "POST",
            headers: { authorization: "Bearer " + token },
          })
        ).status,
        404,
      );
    },
  );
  test(
    provider +
      ": current role, lifecycle, credential, restriction, revocation and expiry are checked inside summary reads",
    opts,
    async (t) => {
      for (const kind of [
        "status",
        "role",
        "credential",
        "restricted",
        "revoke",
        "expiry",
      ]) {
        await t.test(kind, async (t) => {
          const f = await dashboardFixture(t, provider),
            a = await f.actor();
          if (kind === "expiry") f.clock.value = Date.parse(a.accessExpiresAt);
          else if (kind === "revoke") {
            if (provider === "postgresql")
              await f.pool.query(
                "UPDATE user_sessions SET revoked_at=now() WHERE id=$1",
                [a.sessionId],
              );
            else {
              const p = join(f.directory, "user_sessions.json"),
                rows = JSON.parse(await readFile(p, "utf8"));
              await writeFile(
                p,
                JSON.stringify(
                  rows.map((r) =>
                    r.id === a.sessionId
                      ? { ...r, revokedAt: new Date(f.now()).toISOString() }
                      : r,
                  ),
                ),
              );
            }
          } else {
            const key = {
                status: "status",
                role: "role",
                credential: "passwordHash",
                restricted: "mustChangePassword",
              }[kind],
              v =
                kind === "status"
                  ? "SUSPENDED"
                  : kind === "role"
                    ? "SALES_STAFF"
                    : kind === "restricted"
                      ? true
                      : "scrypt-v1$" + "a".repeat(32) + "$" + "b".repeat(64);
            if (provider === "json") await f.setUser({ [key]: v });
            else
              await f.pool.query(
                "UPDATE users SET " +
                  {
                    status: "status",
                    role: "role",
                    credential: "password_hash",
                    restricted: "must_change_password",
                  }[kind] +
                  "=$1 WHERE id=$2",
                [v, a.userId],
              );
          }
          await assert.rejects(f.service(a));
        });
      }
    },
  );
  test(
    provider + ": queued read cannot publish after hard access expiry",
    opts,
    async (t) => {
      const f = await dashboardFixture(t, provider),
        a = await f.actor(),
        entered = barrier(),
        release = barrier();
      t.after(() => release.resolve());
      let block;
      if (provider === "json")
        block = f.security.run(async () => {
          entered.resolve();
          await release.promise;
        });
      else {
        const c = await f.pool.connect();
        await c.query("BEGIN");
        await c.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [
          a.userId,
        ]);
        entered.resolve();
        block = release.promise.then(async () => {
          await c.query("COMMIT");
          c.release();
        });
      }
      await entered.promise;
      const read = f.service(a);
      await new Promise((r) => setTimeout(r, 30));
      f.clock.value = Date.parse(a.accessExpiresAt);
      release.resolve();
      await block;
      await assert.rejects(read, (e) => e.code === "invalid_proof");
    },
  );
  test(
    provider +
      ": malformed repository projections are rejected before public summary disclosure",
    opts,
    async (t) => {
      const f = await dashboardFixture(t, provider),
        a = await f.actor(2),
        raw = await f.repo.read(a);
      for (const patch of [
        { counts: { ...raw.counts, openOrders: -1 } },
        { recent: [{ ...raw.recent[0], companyId: randomUUID() }] },
        { recent: [...raw.recent, raw.recent[0]] },
        {
          attention: [
            {
              ...raw.recent[0],
              status: "DELIVERED",
              integrationStatus: "SUCCESS",
            },
          ],
        },
      ])
        await assert.rejects(
          createDashboard({ read: async () => ({ ...raw, ...patch }) })(a),
        );
    },
  );
}
test("JSON ambiguous primary assignments fail closed without exposing either company", async (t) => {
  const f = await dashboardFixture(t),
    a = await f.actor(1);
  await writeFile(
    join(f.directory, "customer_sales_assignments.json"),
    JSON.stringify([
      f.assignment,
      {
        ...f.assignment,
        id: randomUUID(),
        salesStaffUserId: f.data.users[0].id,
      },
    ]),
  );
  await assert.rejects(f.service(a));
});

test("Admin trade overview retains complete scoped counts and keeps exception monitoring separate", async (t) => {
  const f = await dashboardFixture(t),
    a = await f.actor();
  const result = await f.service(a);
  assert.deepEqual(
    Object.fromEntries(result.tradeMetrics.map((m) => [m.key, m.value])),
    {
      openOrders: 17,
      fulfillingOrders: 4,
      awaitingConfirmation: 4,
      deliveredOrders: 5,
    },
  );
  assert.equal(result.erpExceptions, null);
  const raw = await f.repo.read(a);
  const exception = {
    id: randomUUID(),
    companyName: "Synthetic company",
    orderNumber: null,
    status: "FAILED",
    updatedAt: "2026-12-02T01:00:00.000Z",
  };
  const read = (rows) =>
    createDashboard({ read: async () => ({ ...raw, erpExceptions: rows }) })(a);
  assert.deepEqual((await read([exception])).erpExceptions, [exception]);
  for (const rows of [
    [{ ...exception, status: "SUCCESS" }],
    [exception, exception],
    Array(6).fill(exception),
    [{ ...exception, updatedAt: "invalid" }],
    [{ ...exception, id: "invalid" }],
  ])
    await assert.rejects(read(rows));
  assert.equal((await f.service(await f.actor(2))).erpExceptions, undefined);
});
test(
  "PostgreSQL Admin exceptions use transaction update order, exclude resolved transactions and limit to five",
  { skip: !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL },
  async (t) => {
    const f = await dashboardFixture(t, "postgresql"),
      a = await f.actor();
    const ids = [];
    for (let i = 0; i < 8; i++) {
      const id = randomUUID();
      ids.push(id);
      await f.pool.query(
        "INSERT INTO integration_transactions(id,company_id,order_id,operation,idempotency_key,status,created_at,updated_at) VALUES($1::uuid,$2,$3,'OTHER',$1::text,$4,'2026-01-01T00:00:00Z',$5)",
        [
          id,
          f.orders[0].companyId,
          f.orders[0].id,
          i === 7 ? "SUCCESS" : i % 2 ? "RETRYING" : "FAILED",
          new Date(Date.UTC(2026, 11, i + 1)).toISOString(),
        ],
      );
    }
    const result = await f.service(a);
    assert.deepEqual(
      result.erpExceptions.map((r) => r.id),
      ids.slice(2, 7).reverse(),
    );
    assert.ok(
      result.erpExceptions.every(
        (r) => r.status === "FAILED" || r.status === "RETRYING",
      ),
    );
    assert.equal((await f.service(await f.actor(2))).erpExceptions, undefined);
  },
);

for (const provider of ["json", "postgresql"]) {
  test(
    provider +
      ": Orders today uses the Dubai day, excludes drafts and counts beyond the recent feed",
    {
      skip:
        provider === "postgresql" &&
        !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL,
    },
    async (t) => {
      const f = await dashboardFixture(t, provider);
      f.clock.value = Date.parse("2026-12-02T12:00:00.000Z");
      const actor = await f.actor();
      const moments = [
        "2026-12-01T19:59:59.999Z",
        "2026-12-01T20:00:00.000Z",
        "2026-12-02T19:59:59.999Z",
        "2026-12-02T20:00:00.000Z",
      ];
      const rows = Array.from({ length: 10 }, (_, i) => ({
        ...f.orders[i],
        createdAt: moments[i < 4 ? i : 1],
        status: i === 9 ? "DRAFT" : "SUBMITTED",
      }));
      if (provider === "json") await f.security.store.replace("orders", rows);
      else {
        await f.pool.query("DELETE FROM orders");
        for (const r of rows)
          await f.pool.query(
            "INSERT INTO orders(id,company_id,created_by_user_id,order_number,created_at,order_status,integration_status) VALUES($1,$2,$3,$4,$5,$6,$7)",
            [
              r.id,
              r.companyId,
              r.createdByUserId,
              r.orderNumber,
              r.createdAt,
              r.status,
              r.integrationStatus,
            ],
          );
      }
      const result = await f.service(actor);
      assert.equal(result.ordersToday, 7);
      assert.equal(result.recent.length, 6);
      assert.equal((await f.service(await f.actor(2))).ordersToday, undefined);
    },
  );
}

test(
  "PostgreSQL dashboard card details use Dubai month, complete exact totals and actionable retry flags",
  { skip: !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL },
  async (t) => {
    const f = await dashboardFixture(t, "postgresql");
    f.clock.value = Date.parse("2026-12-02T12:00:00.000Z");
    const actor = await f.actor();
    await f.pool.query(
      "UPDATE companies SET created_at='2026-11-30T19:59:59.999Z'",
    );
    await f.pool.query(
      "UPDATE companies SET created_at='2026-11-30T20:00:00Z' WHERE id=$1",
      [f.data.companies[0].id],
    );
    await f.pool.query("UPDATE orders SET created_at='2026-11-01T00:00:00Z'");
    const ids = [f.orders[2].id, f.orders[3].id];
    for (let i = 0; i < 2; i++)
      await f.pool.query(
        "UPDATE orders SET created_at='2026-12-01T20:00:00Z',currency='AED',total_amount=$2,order_status='SUBMITTED',integration_status='FAILED' WHERE id=$1",
        [ids[i], i ? "0.2" : "0.1"],
      );
    for (const [i, patch] of [
      {
        status: "FAILED",
        retryable: true,
        code: "ERP_TIMEOUT",
        outcome: "rejected",
      },
      {
        status: "FAILED",
        retryable: true,
        code: "ERP_TIMEOUT",
        outcome: "unknown",
      },
      {
        status: "RETRYING",
        retryable: true,
        code: "ERP_TIMEOUT",
        outcome: "rejected",
      },
      {
        status: "FAILED",
        retryable: true,
        code: "BUSINESS_REJECTED",
        outcome: "rejected",
      },
      {
        status: "FAILED",
        retryable: false,
        code: "ERP_TIMEOUT",
        outcome: "rejected",
      },
    ].entries()) {
      const id = randomUUID();
      const orderId = f.orders[i + 2].id;
      await f.pool.query(
        "UPDATE orders SET order_status='SUBMITTED',integration_status='FAILED' WHERE id=$1",
        [orderId],
      );
      await f.pool.query(
        "INSERT INTO integration_transactions(id,company_id,order_id,operation,idempotency_key,status,retryable,error_code,response_payload) VALUES($1,$2,$3,'ORDER_SUBMISSION',$4,$5,$6,$7,$8)",
        [
          id,
          f.data.companies[0].id,
          orderId,
          id,
          patch.status,
          patch.retryable,
          patch.code,
          { outcome: patch.outcome, code: patch.code },
        ],
      );
    }
    let result = await f.service(actor);
    assert.deepEqual(
      result.recent
        .filter((order) => order.total !== null)
        .map((order) => order.total.amount)
        .sort(),
      ["0.1", "0.2"],
    );
    assert.deepEqual(result.cardDetails, {
      companiesAddedThisMonth: 1,
      applicationsRequiringReview: 0,
      retryableExceptions: 1,
      todayOrderValue: { amount: "0.3", currency: "AED" },
    });
    await createPostgresApplications(f.pool).submit({
      companyId: randomUUID(),
      administratorUserId: randomUUID(),
      deliveryAddressId: randomUUID(),
      companyName: "Synthetic applicant",
      tradeLicenseReference: randomUUID(),
      businessEmail: "business@example.test",
      phone: "555",
      billingAddress: "Billing",
      deliveryAddress: "Delivery",
      administratorName: "Applicant",
      administratorEmail: randomUUID() + "@example.test",
      administratorMobile: "556",
      passwordHash: f.passwordHash,
      createdAt: new Date(f.now()).toISOString(),
    });
    assert.equal(
      (await f.service(actor)).cardDetails.applicationsRequiringReview,
      1,
    );
    await f.pool.query("UPDATE orders SET currency='USD' WHERE id=$1", [
      ids[1],
    ]);
    assert.equal((await f.service(actor)).cardDetails.todayOrderValue, null);
    await f.pool.query(
      "UPDATE orders SET currency='AED',total_amount=NULL WHERE id=$1",
      [ids[1]],
    );
    assert.equal((await f.service(actor)).cardDetails.todayOrderValue, null);
    assert.equal((await f.service(await f.actor(2))).cardDetails, undefined);
    const raw = await f.repo.read(actor);
    await assert.rejects(
      createDashboard({
        read: async () => ({
          ...raw,
          cardDetails: { ...raw.cardDetails, retryableExceptions: -1 },
        }),
      })(actor),
    );
  },
);
