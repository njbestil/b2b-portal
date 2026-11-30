import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import {
  authFixture,
  oldPassword,
  newPassword,
} from "../../../api/test/helpers/auth-fixture.mjs";
import { createApp } from "../../../api/dist/app.js";
import { createCustomerUsers } from "../../../api/dist/services/customer-users.js";
import { createJsonCustomerUsers } from "../../../api/dist/infrastructure/json/customer-users.js";
import { createPostgresCustomerUsers } from "../../../api/dist/infrastructure/postgres-customer-users.js";
import { hashPassword } from "../../../api/dist/infrastructure/passwords.js";
import { createAuthorization } from "../../../api/dist/services/authorization.js";
for (const provider of ["json", "postgresql"]) {
  const opts = {
    skip:
      provider === "postgresql" && !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL
        ? "Set B2B_TEST_MIGRATIONS_DATABASE_URL"
        : false,
  };
  test(
    `${provider}: Company Users real client lists, creates, requires first login, deactivates and reconciles uncertain outcomes`,
    opts,
    async (t) => {
      const f = await authFixture(t, provider);
      for (let i = 0; i < f.data.users.length; i++)
        await f.setUser({ mustChangePassword: false }, i);
      const repo =
        provider === "json"
          ? createJsonCustomerUsers(f.security, f.now)
          : createPostgresCustomerUsers(f.pool, f.now);
      const management = createCustomerUsers(
        repo,
        hashPassword,
        f.record,
        randomUUID,
      );
      const server = createApp({
        sessions: f.auth,
        sessionLogin: f.auth.login,
        login: async () => {
          throw Error("Unused legacy login");
        },
        customerUsers: management,
        logger: () => {},
      }).listen(0, "127.0.0.1");
      await once(server, "listening");
      t.after(
        () =>
          new Promise((r) => {
            server.closeAllConnections();
            server.close(r);
          }),
      );
      const url = "http://127.0.0.1:" + server.address().port;
      const vite = await createServer({
        root: fileURLToPath(new URL("../../", import.meta.url)),
        server: { middlewareMode: true },
      });
      t.after(() => vite.close());
      const { SessionClient } = await vite.ssrLoadModule(
        "/src/features/authentication/session.ts",
      );
      const { CompanyUsersClient } = await vite.ssrLoadModule(
        "/src/features/company-users/api.ts",
      );
      const { RemoteModel } = await vite.ssrLoadModule("/src/shared/remote.ts");
      let lose = false,
        writes = 0;
      const session = new SessionClient(async (path, init) => {
        if (init.method === "POST" && path === "/api/v1/customer-users")
          writes++;
        const response = await fetch(url + path, init);
        if (
          lose &&
          path === "/api/v1/customer-users" &&
          init.method === "POST"
        ) {
          lose = false;
          throw Error("Synthetic response loss");
        }
        return response;
      });
      const user = await session.login(f.data.users[2].email, oldPassword),
        c = new CompanyUsersClient(session, user),
        s = new AbortController().signal;
      const initial = await c.list(0, s);
      assert.equal(initial.total, 2);
      assert.ok(initial.items.every((u) => u.companyId === user.companyId));
      assert.deepEqual(Object.keys(initial.items[0]).sort(), [
        "companyId",
        "displayName",
        "email",
        "id",
        "mustChangePassword",
        "role",
        "status",
      ]);
      assert.equal((await c.list(20, s)).items.length, 0);
      for (const query of [
        "companyId=" + f.data.companies[1].id,
        "limit=0",
        "offset=01",
        "offset=0&offset=1",
      ]) {
        const r = await session.request("/api/v1/customer-users?" + query, {
          method: "GET",
          signal: s,
        });
        assert.equal(r.status, 400);
        assert.equal(r.headers.get("cache-control"), "no-store");
      }
      const added = await c.create(
        {
          displayName: " <New & user> ",
          email: " MANAGED@example.test ",
          temporaryPassword: oldPassword,
        },
        s,
      );
      assert.equal(added.displayName, "<New & user>");
      assert.equal(added.mustChangePassword, true);
      const login = await f.auth.login(
        { email: added.email, password: oldPassword },
        randomUUID(),
      );
      const restricted = await createAuthorization(f.auth.authenticateAccess)
        .admit(login.accessToken, "profile.read")
        .catch((e) => e);
      assert.ok(restricted instanceof Error);
      await f.change()(
        login.accessToken,
        { currentPassword: oldPassword, newPassword },
        randomUUID(),
      );
      const active = await f.auth.login(
        { email: added.email, password: newPassword },
        randomUUID(),
      );
      const row = (await c.list(0, s)).items.find((u) => u.id === added.id);
      assert.equal(row.mustChangePassword, false);
      assert.equal((await c.deactivate(row, s)).status, "DEACTIVATED");
      await assert.rejects(f.auth.authenticateAccess(active.accessToken));
      await assert.rejects(c.deactivate(row, s), (e) => e.code === "conflict");
      await assert.rejects(
        c.deactivate(
          initial.items.find((u) => u.id === user.id),
          s,
        ),
      );
      const m = new RemoteModel();
      await m.load((signal) => c.list(0, signal));
      lose = true;
      assert.equal(
        await m.write(async (_d, signal) => {
          await c.create(
            {
              displayName: "Uncertain once",
              email: "uncertain@example.test",
              temporaryPassword: oldPassword,
            },
            signal,
          );
          return c.list(0, signal);
        }),
        false,
      );
      assert.equal(m.snapshot().needsReload, true);
      assert.equal(
        await m.write(() => {
          throw Error("Must not replay");
        }),
        false,
      );
      await m.load((signal) => c.list(0, signal));
      assert.equal(
        m
          .snapshot()
          .data.items.filter((u) => u.email === "uncertain@example.test")
          .length,
        1,
      );
      assert.equal(writes, 2);
      for (const index of [0, 1, 3]) {
        const denied = new SessionClient((path, init) =>
          fetch(url + path, init),
        );
        await denied.login(f.data.users[index].email, oldPassword);
        assert.equal(
          (
            await denied.request("/api/v1/customer-users", {
              method: "GET",
              signal: s,
            })
          ).status,
          403,
        );
      }
      await f.setUser({ status: "SUSPENDED" }, 2);
      await assert.rejects(c.list(0, s));
    },
  );
}
