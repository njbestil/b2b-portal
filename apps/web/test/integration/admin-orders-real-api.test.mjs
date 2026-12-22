import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { adminOrdersFixture } from "../../../api/test/helpers/admin-orders-fixture.mjs";
import { oldPassword } from "../../../api/test/helpers/auth-fixture.mjs";
for (const provider of ["json", "postgresql"])
  test(
    provider +
      ": production Admin client pages persisted orders, reads exact snapshots and loses suspended access",
    {
      skip:
        provider === "postgresql" &&
        !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL,
    },
    async (t) => {
      const f = await adminOrdersFixture(t, provider),
        vite = await createServer({
          root: fileURLToPath(new URL("../../", import.meta.url)),
          server: { middlewareMode: true },
        });
      t.after(() => vite.close());
      const { SessionClient } = await vite.ssrLoadModule(
          "/src/features/authentication/session.ts",
        ),
        { AdminOrdersClient } = await vite.ssrLoadModule(
          "/src/features/admin-orders/api.ts",
        ),
        { emptyFilters } = await vite.ssrLoadModule(
          "/src/features/order-history/api.ts",
        );
      const paths = [],
        session = new SessionClient((p, i) => {
          paths.push({ p, method: i.method });
          return fetch(f.url + p, i);
        }),
        user = await session.login(f.data.users[0].email, oldPassword),
        client = new AdminOrdersClient(session, user),
        company = f.data.companies[0].id,
        s = new AbortController().signal;
      assert.equal(
        (await client.list(company, emptyFilters, 20, s)).items.length,
        4,
      );
      for (const [status, expected] of [
        ["OPEN", 22],
        ["COMPLETED", 1],
      ]) {
        const grouped = await client.list(
          company,
          { ...emptyFilters, status },
          0,
          s,
        );
        assert.equal(grouped.total, expected);
        assert.equal(grouped.items.length, Math.min(20, expected));
        assert.ok(
          grouped.items.every(
            (item) =>
              item.status === (status === "OPEN" ? "SUBMITTED" : "DELIVERED"),
          ),
        );
        assert.equal(grouped.counts.DRAFT, 1);
      }
      const detail = await client.detail(company, f.orders[1].id, s);
      assert.equal(detail.snapshot.total, "24.25");
      assert.equal(detail.snapshot.items[0].unitPrice, "12.125");
      assert.equal(
        (await client.list(company, { ...emptyFilters, status: "DRAFT" }, 0, s))
          .total,
        1,
      );
      await assert.rejects(
        client.detail(company, f.foreign.id, s),
        (e) => e.code === "not-found",
      );
      await f.setUser({ status: "SUSPENDED" });
      await assert.rejects(
        client.detail(company, f.orders[1].id, s),
        (e) => e.code === "session",
      );
      assert.equal(session.snapshot(), null);
      assert.ok(
        paths.every((r) => r.method === "GET" || r.p === "/api/v1/auth/login"),
      );
    },
  );
