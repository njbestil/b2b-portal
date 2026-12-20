import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { configurationFixture } from "./helpers/configuration-fixture.mjs";
import { barrier } from "./helpers/auth-fixture.mjs";
import { portalConfiguration } from "../dist/services/portal-configuration.js";
import { businessNotificationDefinitions } from "../dist/services/business-notifications.js";
import {
  cancellationReason,
  cancellationReasonMaximum,
} from "../dist/services/cancellation.js";
import { applicationFields } from "../dist/services/applications.js";
const path = "/api/v1/admin/configuration";
const get = (f, token, suffix = "") =>
  fetch(f.url + path + suffix, {
    headers: token ? { authorization: "Bearer " + token } : {},
  });
test("configuration derives current policy bounds/curated definitions and strips all foreign report fields", () => {
  const report = {
    storage: { provider: "json", status: "up", passwordHash: "PRIVATE" },
    database: {
      provider: "postgresql",
      configured: false,
      status: "not_in_use",
      url: "PRIVATE",
    },
    erp: { provider: null, status: "unconfigured" },
    environment: "PRIVATE",
  };
  const data = portalConfiguration(report);
  assert.equal(data.cancellation.maximumCharacters, cancellationReasonMaximum);
  assert.equal(
    cancellationReason("x".repeat(cancellationReasonMaximum)).length,
    cancellationReasonMaximum,
  );
  assert.throws(() =>
    cancellationReason("x".repeat(cancellationReasonMaximum + 1)),
  );
  assert.deepEqual(
    data.notifications.definitions,
    businessNotificationDefinitions(),
  );
  assert.equal(data.applications.businessCategory, "not_collected");
  assert.doesNotMatch(JSON.stringify(data), /PRIVATE|passwordHash|environment/);
  data.notifications.definitions[0].title = "Changed copy";
  assert.notEqual(businessNotificationDefinitions()[0].title, "Changed copy");
  const fields = applicationFields({
    companyName: "Synthetic",
    tradeLicenseReference: "SYNTHETIC",
    businessEmail: "business@example.test",
    phone: "+971500000000",
    billingAddress: "Synthetic",
    deliveryAddress: "Synthetic",
    administratorName: "Synthetic",
    administratorEmail: "admin@example.test",
    administratorMobile: "+971500000000",
    businessCategory: "NOT_COLLECTED",
  });
  assert.equal(fields.businessCategory, undefined);
  for (const invalid of [
    { ...report, storage: { provider: "unknown", status: "up" } },
    { ...report, erp: { provider: null, status: "up" } },
    {
      ...report,
      database: { provider: "postgresql", configured: false, status: "up" },
    },
  ])
    assert.throws(() => portalConfiguration(invalid));
});
for (const provider of ["json", "postgresql"]) {
  const opts = {
    skip:
      provider === "postgresql" &&
      !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL,
  };
  test(
    provider + ": overlapping configuration reads share only the current probe",
    opts,
    async (t) => {
      const f = await configurationFixture(t, provider);
      const token = (await f.login()).accessToken;
      const entered = barrier();
      const release = barrier();
      let probes = 0;
      f.beforeProbe = async () => {
        probes++;
        entered.resolve();
        await release.promise;
      };
      t.after(() => release.resolve());
      const first = get(f, token);
      await entered.promise;
      const check = f.diagnostics.checkAccess;
      f.diagnostics.checkAccess = (actor) => {
        check(actor);
        release.resolve();
      };
      const second = get(f, token);
      const responses = await Promise.all([first, second]);
      assert.deepEqual(
        responses.map((r) => r.status),
        [200, 200],
      );
      assert.equal(probes, 1);
      f.healthy = false;
      const fresh = await get(f, token);
      assert.equal((await fresh.json()).data.health.storage.status, "down");
      assert.equal(probes, 2);
    },
  );
  test(
    provider +
      ": normal Admin sees actual policy/health; selectors and other roles cannot read or mutate configuration",
    opts,
    async (t) => {
      const f = await configurationFixture(t, provider),
        token = (await f.login()).accessToken;
      let r = await get(f, token);
      assert.equal(r.status, 200);
      assert.equal(r.headers.get("cache-control"), "no-store");
      let data = (await r.json()).data;
      assert.equal(data.health.storage.provider, provider);
      assert.equal(data.health.storage.status, "up");
      assert.equal(data.health.erp.status, "unconfigured");
      assert.deepEqual(
        data.notifications.definitions,
        businessNotificationDefinitions(),
      );
      assert.deepEqual(Object.keys(data).sort(), [
        "applications",
        "cancellation",
        "health",
        "notifications",
        "observedAt",
      ]);
      f.healthy = false;
      r = await get(f, token);
      data = (await r.json()).data;
      assert.equal(data.health.storage.status, "down");
      for (const selector of [
        "?role=INTERNAL_ADMIN",
        "?companyId=" + f.data.companies[0].id,
        "?userId=" + f.data.users[0].id,
        "?write=true",
      ])
        assert.equal((await get(f, token, selector)).status, 400);
      assert.equal((await get(f)).status, 401);
      for (const i of [1, 2, 3])
        assert.equal(
          (await get(f, (await f.login(i)).accessToken)).status,
          403,
        );
      const write = await fetch(f.url + path, {
        method: "POST",
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/json",
        },
        body: JSON.stringify({ status: "ACTIVE" }),
      });
      assert.equal(write.status, 404);
    },
  );
  test(
    provider +
      ": current authority is re-admitted after slow probes before policy disclosure",
    opts,
    async (t) => {
      for (const kind of [
        "status",
        "role",
        "credential",
        "revoke",
        "restricted",
        "expiry",
      ]) {
        await t.test(kind, async (t) => {
          const f = await configurationFixture(t, provider),
            token = (await f.login()).accessToken,
            actor = await f.auth.authenticateAccess(token),
            entered = barrier(),
            release = barrier();
          f.beforeProbe = async () => {
            entered.resolve();
            await release.promise;
          };
          t.after(() => release.resolve());
          const request = get(f, token);
          await entered.promise;
          if (kind === "expiry")
            f.clock.value = Date.parse(actor.accessExpiresAt);
          else if (kind === "revoke") await f.auth.revoke(token, randomUUID());
          else {
            const key =
                kind === "status"
                  ? "status"
                  : kind === "role"
                    ? "role"
                    : kind === "restricted"
                      ? "mustChangePassword"
                      : "passwordHash",
              value =
                kind === "status"
                  ? "SUSPENDED"
                  : kind === "role"
                    ? "SALES_STAFF"
                    : kind === "restricted"
                      ? true
                      : "scrypt-v1$" + "a".repeat(32) + "$" + "b".repeat(64);
            if (provider === "json") await f.setUser({ [key]: value });
            else {
              const column = {
                status: "status",
                role: "role",
                mustChangePassword: "must_change_password",
                passwordHash: "password_hash",
              }[key];
              await f.pool.query(
                "UPDATE users SET " + column + "=$1 WHERE id=$2",
                [value, f.data.users[0].id],
              );
            }
          }
          release.resolve();
          const response = await request;
          assert.ok([401, 403].includes(response.status));
          const result = await response.json();
          assert.equal(result.data, undefined);
          assert.equal(result.success, false);
        });
      }
    },
  );
  test(
    provider +
      ": configuration shares bounded probe capacity with diagnostics and reports no raw source errors",
    opts,
    async (t) => {
      const f = await configurationFixture(t, provider),
        token = (await f.login()).accessToken,
        entered = barrier(),
        release = barrier();
      f.beforeProbe = async () => {
        entered.resolve();
        await release.promise;
        throw Error("PRIVATE_CONNECTION_STRING");
      };
      t.after(() => release.resolve());
      const first = get(f, token);
      await entered.promise;
      const busy = await fetch(f.url + "/api/v1/admin/diagnostics", {
        headers: { authorization: "Bearer " + token },
      });
      assert.equal(busy.status, 503);
      release.resolve();
      const response = await first;
      assert.equal(response.status, 200);
      const text = await response.text();
      assert.doesNotMatch(text, /PRIVATE_CONNECTION_STRING/);
      assert.equal(JSON.parse(text).data.health.storage.status, "down");
    },
  );
}
