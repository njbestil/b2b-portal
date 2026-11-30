import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { dashboardFixture } from "./helpers/dashboard-fixture.mjs";
import { barrier } from "./helpers/auth-fixture.mjs";
import { createDashboard } from "../dist/services/dashboard.js";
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
        assert.equal(r.attention.length, 5);
        assert.ok(r.recent.every((o) => o.status !== "DRAFT"));
        assert.doesNotMatch(
          JSON.stringify(r),
          /passwordHash|credentialFingerprint|createdByUserId|email|FOREIGN_SECRET/,
        );
      }
      assert.equal(portal.recent[0].orderNumber, "FOREIGN-1");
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
