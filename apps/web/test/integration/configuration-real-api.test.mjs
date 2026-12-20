import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { configurationFixture } from "../../../api/test/helpers/configuration-fixture.mjs";
import { oldPassword } from "../../../api/test/helpers/auth-fixture.mjs";
for (const provider of ["json", "postgresql"]) {
  test(
    provider +
      ": production configuration client reads provider-backed Admin policy/health and refuses suspended authority",
    {
      skip:
        provider === "postgresql" &&
        !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL,
    },
    async (t) => {
      const f = await configurationFixture(t, provider),
        vite = await createServer({
          root: fileURLToPath(new URL("../../", import.meta.url)),
          server: { middlewareMode: true },
        });
      t.after(() => vite.close());
      const { SessionClient } = await vite.ssrLoadModule(
          "/src/features/authentication/session.ts",
        ),
        { ConfigurationClient } = await vite.ssrLoadModule(
          "/src/features/portal-configuration/api.ts",
        );
      const requests = [],
        session = new SessionClient((path, init) => {
          requests.push({ path, method: init.method });
          return fetch(f.url + path, init);
        }),
        user = await session.login(f.data.users[0].email, oldPassword),
        client = new ConfigurationClient(session, user),
        s = new AbortController().signal;
      let result = await client.read(s);
      assert.equal(result.health.storage.provider, provider);
      const types = result.notifications.definitions.map((d) => d.type);
      for (const type of [
        "order.submitted",
        "order.fulfilling",
        "order.delivered",
      ])
        assert.ok(types.includes(type), type);
      assert.equal(result.applications.businessCategory, "not_collected");
      f.healthy = false;
      result = await client.read(s);
      assert.equal(result.health.storage.status, "down");
      assert.ok(
        requests.every(
          (r) => r.method === "GET" || r.path === "/api/v1/auth/login",
        ),
      );
      await f.setUser({ status: "SUSPENDED" });
      await assert.rejects(client.read(s), (e) => e.code === "session");
      assert.equal(session.snapshot(), null);
    },
  );
}
