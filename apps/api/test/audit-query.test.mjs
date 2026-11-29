import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { authFixture } from "./helpers/auth-fixture.mjs";
import { createAuthorization } from "../dist/services/authorization.js";
import {
  createAuditQuery,
  checkedAuditQuery,
} from "../dist/services/audit-query.js";
import { createJsonAuditQuery } from "../dist/infrastructure/json/audit-query.js";
import { createPostgresAuditQuery } from "../dist/infrastructure/postgres-audit-query.js";
import { createApp } from "../dist/app.js";
const providers = ["json", "postgresql"];
for (const provider of providers) {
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
    f.repo =
      provider === "json"
        ? createJsonAuditQuery(f.security, f.now)
        : createPostgresAuditQuery(f.pool, f.now);
    f.service = createAuditQuery(f.repo);
    f.tokens = await f.login();
    f.actor = await createAuthorization(f.auth.authenticateAccess).admit(
      f.tokens.accessToken,
      "audit.read",
    );
    return f;
  }
  test(
    `${provider}: audit filters, stable pages, counts and safe detached projection`,
    options,
    async (t) => {
      const f = await fixture(t),
        target = randomUUID(),
        company = f.data.companies[0].id;
      const record = (action, time) =>
        f
          .record({
            companyId: company,
            actorUserId: f.data.users[0].id,
            actorRole: "INTERNAL_ADMIN",
            action,
            targetType: "order",
            targetId: target,
            metadata: { orderId: target, outcome: "success" },
          })
          .then((r) => ({ ...r, time }));
      const a = await record("order.submitted", 0),
        b = await record("order.submitted", 0);
      await record("order.created", 0);
      const q = {
        action: "order.submitted",
        actorUserId: f.data.users[0].id,
        companyId: company,
        targetId: target,
        targetType: "order",
        actorRole: "INTERNAL_ADMIN",
        from: new Date(f.now() - 1000).toISOString(),
        to: new Date(f.now() + 1000).toISOString(),
        offset: 0,
        limit: 1,
      };
      const first = await f.service.list(f.actor, q),
        second = await f.service.list(f.actor, { ...q, offset: 1 });
      assert.equal(first.total, 2);
      assert.equal(second.total, 2);
      assert.deepEqual(
        [first.items[0].id, second.items[0].id],
        [a.id, b.id].sort(),
      );
      first.items[0].metadata.reasonCode = "MUTATED";
      assert.equal(
        (await f.service.list(f.actor, q)).items[0].metadata.reasonCode,
        undefined,
      );
      assert.equal(
        (await f.service.list(f.actor, { ...q, offset: 10 })).items.length,
        0,
      );
      assert.equal(
        (await f.service.list(f.actor, { action: "absent.event" })).total,
        0,
      );
      assert.doesNotMatch(
        JSON.stringify(first),
        /passwordHash|email|refreshToken|PRIVATE/,
      );
    },
  );
  test(
    `${provider}: audit HTTP role gate, malformed filters and no writes`,
    options,
    async (t) => {
      const f = await fixture(t),
        server = createApp({
          sessions: f.auth,
          auditQuery: f.service,
          logger() {},
        }).listen(0, "127.0.0.1");
      await once(server, "listening");
      t.after(
        () =>
          new Promise((r) => {
            server.closeAllConnections();
            server.close(r);
          }),
      );
      const url = `http://127.0.0.1:${server.address().port}/api/v1/admin/audit-logs`;
      assert.equal((await fetch(url)).status, 401);
      for (let i = 1; i < 6; i++) {
        const token = await f.login(i);
        const r = await fetch(url, {
          headers: { Authorization: `Bearer ${token.accessToken}` },
        });
        assert.equal(r.status, 403);
      }
      const headers = { Authorization: `Bearer ${f.tokens.accessToken}` };
      for (const suffix of [
        "?limit=101",
        "?actorUserId=bad",
        "?action=x%27OR",
        "?actorRole=ROOT",
        "?limit=1&limit=2",
        "?from=2026-01-01",
        "?to=2026-01-01T00:00:00.000Z&from=2026-02-01T00:00:00.000Z",
        "?metadata=private",
      ])
        assert.equal(
          (await fetch(url + suffix, { headers })).status,
          400,
          suffix,
        );
      const r = await fetch(url, { headers });
      assert.equal(r.status, 200);
      assert.equal(r.headers.get("cache-control"), "no-store");
      assert.equal(
        (await fetch(url, { headers, method: "DELETE" })).status,
        404,
      );
    },
  );
  test(
    `${provider}: retained audit actor loses access after suspension, credential change or session revocation`,
    options,
    async (t) => {
      const f = await fixture(t);
      await f.setUser({ status: "SUSPENDED" });
      await assert.rejects(f.service.list(f.actor, {}));
      await f.setUser({ status: "ACTIVE", mustChangePassword: true });
      await assert.rejects(f.service.list(f.actor, {}));
      await f.setUser({ mustChangePassword: false });
      await f.auth.revoke(f.tokens.accessToken, randomUUID());
      await assert.rejects(f.service.list(f.actor, {}));
    },
  );
}
test("audit query rejects unknown properties and unbounded input", () => {
  for (const q of [
    null,
    [],
    { offset: -1 },
    { limit: 0 },
    { offset: 100001 },
    { companyId: [] },
    { actorRole: {} },
    { to: "bad" },
    { action: "" },
  ])
    assert.throws(() => checkedAuditQuery(q));
});
test("JSON audit corruption fails closed and exposes no private payload", async (t) => {
  const f = await authFixture(t, "json");
  await f.setUser({ mustChangePassword: false });
  const token = await f.login(),
    actor = await createAuthorization(f.auth.authenticateAccess).admit(
      token.accessToken,
      "audit.read",
    );
  await writeFile(
    join(f.directory, "audit_logs.json"),
    '[{"private":"PRIVATE_PAYLOAD"}]',
  );
  await assert.rejects(
    createAuditQuery(createJsonAuditQuery(f.security, f.now)).list(actor, {}),
    (e) => e.code === "unavailable" && !e.message.includes("PRIVATE"),
  );
});
