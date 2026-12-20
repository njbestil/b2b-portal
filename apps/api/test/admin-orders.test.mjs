import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { adminOrdersFixture } from "./helpers/admin-orders-fixture.mjs";
import { barrier } from "./helpers/auth-fixture.mjs";
import {
  allAdminCompanies,
  adminOrderFilters,
  adminOrderDetail,
} from "../dist/services/admin-orders.js";
for (const provider of ["json", "postgresql"]) {
  const opts = {
    skip:
      provider === "postgresql" &&
      !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL,
  };
  test(
    provider +
      ": Admin can page/filter actual orders and inspect immutable, draft and legacy evidence without foreign parents",
    opts,
    async (t) => {
      const f = await adminOrdersFixture(t, provider),
        a = await f.actor(),
        company = f.data.companies[0].id;
      const all = await f.service.list(a, allAdminCompanies, {
        offset: 0,
        limit: 20,
      });
      assert.ok(all.total > 24);
      assert.equal(
        Object.values(all.counts).reduce((x, y) => x + y, 0),
        all.total,
      );
      const filtered = await f.service.list(a, company, undefined, {
        creator: f.data.users[2].displayName,
        search: f.orders[1].orderNumber,
      });
      assert.ok(
        filtered.items.some(
          (i) =>
            i.amount === "24.25" &&
            i.customer === f.data.companies[0].legalName,
        ),
      );
      assert.equal(
        (await f.service.list(a, company, undefined, { source: "PHONE" }))
          .total,
        0,
      );
      let result = await f.service.list(a, company, { offset: 0, limit: 20 });
      assert.equal(result.total, 24);
      assert.equal(result.items.length, 20);
      assert.equal(result.items[0].orderNumber, "SYNTHETIC-23");
      result = await f.service.list(a, company, { offset: 20, limit: 20 });
      assert.equal(result.items.length, 4);
      assert.equal(result.total, 24);
      assert.equal(
        (await f.service.list(a, company, { offset: 100, limit: 20 })).total,
        24,
      );
      assert.equal(
        (await f.service.list(a, company, undefined, { status: "DRAFT" }))
          .items[0].id,
        f.orders[0].id,
      );
      assert.equal(
        (
          await f.service.list(a, company, undefined, {
            search: "synthetic-02",
            from: "2026-11-03",
            to: "2026-11-03",
          })
        ).total,
        1,
      );
      const immutable = await f.service.detail(a, company, f.orders[1].id);
      assert.equal(immutable.snapshot.total, "24.25");
      assert.equal(immutable.snapshot.delivery.line1, "Synthetic line");
      assert.equal(immutable.current, null);
      assert.equal(immutable.creator.displayName, f.data.users[2].displayName);
      const draft = await f.service.detail(a, company, f.orders[0].id);
      assert.equal(draft.snapshot, null);
      assert.equal(draft.current.items[0].quantity, "1.25");
      assert.equal(draft.current.delivery.address, "Synthetic line");
      // Mutable master-data changes must not rewrite the immutable record.
      if (provider === "postgresql")
        await f.pool.query(
          "UPDATE delivery_addresses SET address=$1::jsonb WHERE id=$2",
          [JSON.stringify({ line1: "Changed current address" }), f.addressId],
        );
      else {
        const fs = await import("node:fs/promises");
        await fs.writeFile(
          f.directory + "/delivery_addresses.json",
          JSON.stringify([
            {
              id: f.addressId,
              companyId: company,
              label: "Saved delivery",
              address: { line1: "Changed current address" },
            },
          ]),
        );
      }
      assert.equal(
        (await f.service.detail(a, company, f.orders[1].id)).snapshot.delivery
          .line1,
        "Synthetic line",
      );
      assert.equal(
        (await f.service.detail(a, company, f.orders[0].id)).current.delivery
          .address,
        "Changed current address",
      );
      const legacy = await f.service.detail(a, company, f.orders[2].id);
      assert.equal(legacy.snapshot, null);
      assert.equal(legacy.current, null);
      await assert.rejects(
        f.service.detail(a, company, f.foreign.id),
        (e) => e.code === "not_found",
      );
      await assert.rejects(
        f.service.list(a, randomUUID()),
        (e) => e.code === "not_found",
      );
      assert.doesNotMatch(
        JSON.stringify(immutable),
        /password|fingerprint|email|commercialBaseline|confirmedByUserId/,
      );
      for (const raw of [
        { status: "fake" },
        { limit: 1000 },
        { from: "2026-02-30" },
        { from: "2026-11-03", to: "2026-11-01" },
        { search: ["bad"] },
      ])
        assert.throws(() => adminOrderFilters(raw));
      assert.throws(() =>
        adminOrderDetail(
          {
            ...f.orders[1],
            snapshot: { ...f.snapshot, companyId: f.foreign.companyId },
            creator: null,
            current: null,
          },
          company,
          f.orders[1].id,
        ),
      );
    },
  );
  test(
    provider +
      ": HTTP capability refuses global reads to other roles and rejects injected selectors/writes",
    opts,
    async (t) => {
      const f = await adminOrdersFixture(t, provider),
        company = f.data.companies[0].id,
        path = f.url + `/api/v1/admin/companies/${company}/orders`,
        token = (await f.login()).accessToken;
      const get = (url, proof = token) =>
        fetch(url, { headers: { authorization: "Bearer " + proof } });
      const globalPath = f.url + "/api/v1/admin/orders";
      const first = await get(globalPath + "?limit=20");
      assert.equal(first.status, 200);
      assert.equal(first.headers.get("cache-control"), "no-store");
      const { data } = await first.json();
      assert.equal(data.total, 25);
      assert.equal(data.items.length, 20);
      const second = (await (await get(globalPath + "?offset=20")).json()).data;
      const rows = [...data.items, ...second.items];
      assert.equal(new Set(rows.map((r) => r.id)).size, 25);
      assert.ok(
        rows.some(
          (r) => r.id === f.foreign.id && r.companyId === f.foreign.companyId,
        ),
      );
      assert.deepEqual(
        rows.map((r) => r.id),
        [...rows]
          .sort(
            (a, b) =>
              b.createdAt.localeCompare(a.createdAt) ||
              a.id.localeCompare(b.id),
          )
          .map((r) => r.id),
      );
      assert.deepEqual(Object.keys(rows[0]).sort(), [
        "amount",
        "companyId",
        "createdAt",
        "createdByUserId",
        "creatorName",
        "currency",
        "customer",
        "id",
        "integrationStatus",
        "orderNumber",
        "source",
        "status",
      ]);
      const drafts = await get(globalPath + "?status=DRAFT");
      assert.deepEqual(
        (await drafts.json()).data.items.map((r) => r.id),
        [f.orders[0].id],
      );
      for (const bad of [
        "?companyId=" + company,
        "?limit=101",
        "?from=invalid",
        "?status=DRAFT&status=CONFIRMED",
      ])
        assert.equal((await get(globalPath + bad)).status, 400);
      await assert.rejects(f.service.list(await f.actor(), null));
      const ok = await get(path);
      assert.equal(ok.status, 200);
      assert.equal(ok.headers.get("cache-control"), "no-store");
      for (const i of [1, 2, 3]) {
        const proof = (await f.login(i)).accessToken;
        for (const url of [path, globalPath])
          assert.equal((await get(url, proof)).status, 403);
      }
      for (const suffix of [
        "?role=INTERNAL_ADMIN",
        "?companyId=" + company,
        "?limit=101",
        "?offset=-1",
        "?status=DRAFT&status=SUBMITTED",
      ])
        assert.equal((await get(path + suffix)).status, 400);
      assert.equal((await get(path + "/" + f.foreign.id)).status, 404);
      assert.equal(
        (
          await fetch(path, {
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
      ": stale normal Admin authority, credential and hard expiry are rechecked inside provider operations",
    opts,
    async (t) => {
      for (const change of [
        "status",
        "role",
        "credential",
        "restricted",
        "revoke",
        "expiry",
      ]) {
        await t.test(change, async (t) => {
          const f = await adminOrdersFixture(t, provider),
            a = await f.actor(),
            company = f.data.companies[0].id;
          if (change === "expiry")
            f.clock.value = Date.parse(a.accessExpiresAt);
          else if (change === "revoke")
            await f.auth.revoke((await f.login()).accessToken, randomUUID());
          else if (provider === "json")
            await f.setUser({
              [change === "status"
                ? "status"
                : change === "role"
                  ? "role"
                  : change === "credential"
                    ? "passwordHash"
                    : "mustChangePassword"]:
                change === "status"
                  ? "SUSPENDED"
                  : change === "role"
                    ? "SALES_STAFF"
                    : change === "credential"
                      ? "scrypt-v1$" + "a".repeat(32) + "$" + "b".repeat(64)
                      : true,
            });
          else
            await f.pool.query(
              "UPDATE users SET " +
                {
                  status: "status",
                  role: "role",
                  credential: "password_hash",
                  restricted: "must_change_password",
                }[change] +
                "=$1 WHERE id=$2",
              [
                change === "status"
                  ? "SUSPENDED"
                  : change === "role"
                    ? "SALES_STAFF"
                    : change === "credential"
                      ? "scrypt-v1$" + "a".repeat(32) + "$" + "b".repeat(64)
                      : true,
                a.userId,
              ],
            );
          // Revoke the exact retained actor session as well as testing real endpoint admission.
          if (change === "revoke") {
            if (provider === "postgresql")
              await f.pool.query(
                "UPDATE user_sessions SET revoked_at=now() WHERE id=$1",
                [a.sessionId],
              );
            else {
              const fs = await import("node:fs/promises"),
                path = f.directory + "/user_sessions.json",
                rows = JSON.parse(await fs.readFile(path, "utf8"));
              await fs.writeFile(
                path,
                JSON.stringify(
                  rows.map((r) =>
                    r.id === a.sessionId
                      ? { ...r, revokedAt: new Date(f.now()).toISOString() }
                      : r,
                  ),
                ),
              );
            }
          }
          await assert.rejects(f.service.list(a, company));
          await assert.rejects(f.service.detail(a, company, f.orders[1].id));
        });
      }
    },
  );
  test(
    provider + ": queued provider work honors hard expiry after waiting",
    opts,
    async (t) => {
      const f = await adminOrdersFixture(t, provider),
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
      const read = f.service.detail(a, f.data.companies[0].id, f.orders[1].id);
      await new Promise((r) => setTimeout(r, 30));
      f.clock.value = Date.parse(a.accessExpiresAt);
      release.resolve();
      await block;
      await assert.rejects(read, (e) => e.code === "invalid_proof");
    },
  );
}
