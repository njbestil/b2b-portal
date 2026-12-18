import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { dashboardFixture } from "../../../api/test/helpers/dashboard-fixture.mjs";
import { oldPassword } from "../../../api/test/helpers/auth-fixture.mjs";
import { criticalEntryFixture } from "../../../api/test/helpers/critical-entry-fixture.mjs";
for (const provider of ["json", "postgresql"])
  test(
    provider +
      ": production Dashboard client consumes real role summaries and current access withdrawal",
    {
      skip:
        provider === "postgresql" &&
        !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL,
    },
    async (t) => {
      const f = await dashboardFixture(t, provider),
        vite = await createServer({
          root: fileURLToPath(new URL("../../", import.meta.url)),
          server: { middlewareMode: true },
        });
      t.after(() => vite.close());
      const { SessionClient } = await vite.ssrLoadModule(
          "/src/features/authentication/session.ts",
        ),
        { DashboardClient } = await vite.ssrLoadModule(
          "/src/features/dashboard/api.ts",
        ),
        s = new AbortController().signal,
        requests = [];
      for (const [i, scope] of [
        [0, "portal"],
        [1, "assigned_companies"],
        [2, "company"],
        [3, "company"],
      ]) {
        const session = new SessionClient((p, init) => {
            requests.push({ p, method: init.method });
            return fetch(f.url + p, init);
          }),
          u = await session.login(f.data.users[i].email, oldPassword),
          client = new DashboardClient(session, u),
          r = await client.read(s);
        assert.equal(r.scope, scope);
        assert.equal(r.recent.length, 6);
        assert.equal(r.attention.length, i === 0 ? 4 : 5);
        if (i === 1) {
          await f.changeAssignment({ active: false });
          assert.equal((await client.read(s)).metrics[0].value, 0);
          await f.changeAssignment({ active: true });
        }
        if (i === 3) {
          await f.companyStatus("SUSPENDED");
          await assert.rejects(client.read(s), (e) => e.code === "session");
          assert.equal(session.snapshot(), null);
        }
      }
      assert.ok(
        requests.every(
          (r) => r.method === "GET" || r.p === "/api/v1/auth/login",
        ),
      );
      assert.ok(
        requests
          .filter((r) => r.method === "GET")
          .every((r) => ["/api/v1/dashboard", "/api/v1/auth/me"].includes(r.p)),
      );
    },
  );
for (const provider of ["json", "postgresql"])
  test(
    provider +
      ": Dashboard is wired through the actual selected-storage API entry process",
    {
      skip:
        provider === "postgresql" &&
        !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL,
    },
    async (t) => {
      const f = await criticalEntryFixture(t, provider),
        vite = await createServer({
          root: fileURLToPath(new URL("../../", import.meta.url)),
          server: { middlewareMode: true },
        });
      t.after(() => vite.close());
      const { SessionClient } = await vite.ssrLoadModule(
          "/src/features/authentication/session.ts",
        ),
        { DashboardClient } = await vite.ssrLoadModule(
          "/src/features/dashboard/api.ts",
        );
      for (const i of [0, 1, 2]) {
        const session = new SessionClient((p, init) => fetch(f.url + p, init)),
          u = await session.login(f.data.users[i].email, oldPassword),
          data = await new DashboardClient(session, u).read(
            new AbortController().signal,
          );
        assert.equal(data.metrics.length, 4);
        assert.equal(
          data.scope,
          i === 0 ? "portal" : i === 1 ? "assigned_companies" : "company",
        );
        if (i === 0)
          assert.ok(data.metrics.find((m) => m.key === "orders").value > 0);
      }
    },
  );
