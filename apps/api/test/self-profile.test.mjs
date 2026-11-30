import test from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { profileFixture } from "./helpers/profile-fixture.mjs";
import { oldPassword, newPassword, barrier } from "./helpers/auth-fixture.mjs";
import { hashPassword } from "../dist/infrastructure/passwords.js";
for (const provider of ["json", "postgresql"]) {
  const opts = {
    skip:
      provider === "postgresql" &&
      !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL,
  };
  test(
    provider +
      ": each normal role reads/updates only itself, conflicts and removed mobile survive another writer",
    opts,
    async (t) => {
      const f = await profileFixture(t, provider);
      for (const i of [0, 1, 2, 3]) {
        const a = await f.actor(i),
          p = await f.profile.read(a);
        assert.equal(p.id, f.data.users[i].id);
        assert.equal(p.email, f.data.users[i].email);
        assert.equal(p.mobile ?? null, p.mobile);
        assert.deepEqual(Object.keys(p).sort(), [
          "companyId",
          "displayName",
          "email",
          "id",
          "mobile",
          "mustChangePassword",
          "role",
          "status",
          "version",
        ]);
        const next = await f.profile.update(
          a,
          {
            version: p.version,
            displayName: "Contact " + i,
            mobile: "+971 50 000 0000",
          },
          f.requestId(),
        );
        assert.equal(next.mobile, "+971 50 000 0000");
        assert.notEqual(next.version, p.version);
        await assert.rejects(
          f.profile.update(
            a,
            { version: p.version, displayName: "Stale", mobile: null },
            f.requestId(),
          ),
          (e) => e.code === "conflict",
        );
        const removed = await f.profile.update(
          a,
          {
            version: next.version,
            displayName: next.displayName,
            mobile: null,
          },
          f.requestId(),
        );
        assert.equal(removed.mobile, null);
        await f.setUser({ mustChangePassword: false }, i);
        assert.equal((await f.profile.read(a)).mobile, null);
        for (const patch of [
          { userId: f.data.users[5].id },
          { email: "other@example.test" },
          { role: "INTERNAL_ADMIN" },
          { companyId: f.data.companies[1].id },
        ])
          await assert.rejects(
            f.profile.update(
              a,
              {
                version: removed.version,
                displayName: "X",
                mobile: null,
                ...patch,
              },
              f.requestId(),
            ),
            (e) => e.code === "invalid_input",
          );
        await assert.rejects(
          f.profile.read({ ...a, userId: f.data.users[5].id }),
        );
      }
    },
  );
  test(
    provider +
      ": current-password proof, concurrent rotation winner, all tokens invalidated and contact fields retained",
    opts,
    async (t) => {
      const f = await profileFixture(t, provider),
        a = await f.actor(),
        old = await f.login(2),
        p = await f.profile.read(a);
      await f.profile.update(
        a,
        {
          version: p.version,
          displayName: "Retained contact",
          mobile: "+971500000000",
        },
        f.requestId(),
      );
      await assert.rejects(
        f.profile.password(
          a,
          { currentPassword: "WrongSynthetic123!", newPassword },
          f.requestId(),
        ),
        (e) => e.code === "invalid_credentials",
      );
      for (const v of [
        { currentPassword: oldPassword, newPassword: "weak" },
        { currentPassword: oldPassword, newPassword: oldPassword },
        { currentPassword: oldPassword, newPassword, userId: a.userId },
      ])
        await assert.rejects(
          f.profile.password(a, v, f.requestId()),
          (e) => e.code === "invalid_input",
        );
      const results = await Promise.allSettled([
        f.profile.password(
          a,
          { currentPassword: oldPassword, newPassword },
          f.requestId(),
        ),
        f.profile.password(
          a,
          { currentPassword: oldPassword, newPassword },
          f.requestId(),
        ),
      ]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      await assert.rejects(f.auth.authenticateAccess(old.accessToken));
      await assert.rejects(
        f.auth.refresh({ refreshToken: old.refreshToken }, f.requestId()),
      );
      await assert.rejects(f.login(2, oldPassword));
      await f.login(2, newPassword);
      const u = await f.profile.read(await f.actor(2, newPassword));
      assert.equal(u.displayName, "Retained contact");
      const mobile =
        provider === "json"
          ? u.mobile
          : (
              await f.pool.query("SELECT mobile FROM users WHERE id=$1", [
                a.userId,
              ])
            ).rows[0].mobile;
      assert.equal(mobile, "+971500000000");
    },
  );
  test(
    provider +
      ": password work rechecks current account and expiry without publishing stale credentials",
    opts,
    async (t) => {
      for (const state of ["expired", "suspended", "restricted"]) {
        await t.test(state, async (t) => {
          const f = await profileFixture(t, provider),
            a = await f.actor(),
            started = barrier(),
            release = barrier(),
            before = (await f.user(2)).passwordHash;
          const service = f.service(async (value) => {
            started.resolve();
            await release.promise;
            return hashPassword(value);
          });
          const pending = service.password(
            a,
            { currentPassword: oldPassword, newPassword },
            f.requestId(),
          );
          const reject = assert.rejects(pending);
          await started.promise;
          if (state === "expired")
            f.clock.value = Date.parse(a.accessExpiresAt) + 1;
          else
            await f.setUser(
              state === "suspended"
                ? { status: "SUSPENDED" }
                : { mustChangePassword: true },
              2,
            );
          release.resolve();
          await reject;
          assert.equal((await f.user(2)).passwordHash, before);
        });
      }
    },
  );
  test(
    provider +
      ": profile HTTP rejects selectors, malformed JSON, unproven and restricted access without reflecting passwords",
    opts,
    async (t) => {
      const f = await profileFixture(t, provider),
        login = await f.login(2),
        headers = {
          authorization: "Bearer " + login.accessToken,
          "content-type": "application/json",
        };
      let response = await fetch(f.url + "/api/v1/profile", { headers });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      for (const path of [
        "/api/v1/profile?userId=" + f.data.users[5].id,
        "/api/v1/profile?companyId=" + f.data.companies[1].id,
      ])
        assert.equal((await fetch(f.url + path, { headers })).status, 400);
      assert.equal((await fetch(f.url + "/api/v1/profile")).status, 401);
      assert.equal(
        (
          await fetch(f.url + "/api/v1/profile", {
            method: "PATCH",
            headers,
            body: "{",
          })
        ).status,
        400,
      );
      response = await fetch(f.url + "/api/v1/profile/password", {
        method: "POST",
        headers,
        body: JSON.stringify({
          currentPassword: "PRIVATE_SYNTHETIC",
          newPassword,
        }),
      });
      assert.equal(response.status, 400);
      assert.doesNotMatch(
        await response.text(),
        /PRIVATE_SYNTHETIC|passwordHash|scrypt-v1/,
      );
      await f.setUser({ mustChangePassword: true }, 2);
      assert.notEqual(
        (await fetch(f.url + "/api/v1/profile", { headers })).status,
        200,
      );
    },
  );
}
test("JSON credential publication with interrupted completion invalidates old proofs after reopen", async (t) => {
  const f = await profileFixture(t),
    a = await f.actor(),
    login = await f.login(2),
    replace = f.security.store.replace.bind(f.security.store);
  f.security.store.replace = async (name, rows) => {
    await replace(name, rows);
    if (name === "users") throw Error("Synthetic post-publication failure");
  };
  await assert.rejects(
    f.profile.password(
      a,
      { currentPassword: oldPassword, newPassword },
      f.requestId(),
    ),
    (e) => e.code === "unavailable",
  );
  f.security.store.replace = replace;
  await assert.rejects(f.auth.authenticateAccess(login.accessToken));
  await f.login(2, newPassword);
});
test("JSON refuses unresolved application publication before profile mutation", async (t) => {
  const f = await profileFixture(t),
    a = await f.actor(),
    p = await f.profile.read(a);
  await writeFile(join(f.directory, "application_intent.json"), "{}");
  await assert.rejects(
    f.profile.update(
      a,
      { version: p.version, displayName: "Blocked", mobile: null },
      f.requestId(),
    ),
    (e) => e.code === "unavailable",
  );
  assert.notEqual((await f.user(2)).displayName, "Blocked");
});
