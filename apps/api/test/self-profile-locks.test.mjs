import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";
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
      ": profile mutation expires after an actual provider wait without changing contact details",
    opts,
    async (t) => {
      const f = await profileFixture(t, provider),
        a = await f.actor(),
        p = await f.profile.read(a),
        entered = barrier(),
        release = barrier();
      let blocker, client;
      if (provider === "json")
        blocker = f.security.run(async () => {
          entered.resolve();
          await release.promise;
        });
      else {
        client = await f.pool.connect();
        await client.query("BEGIN");
        await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [
          a.userId,
        ]);
        entered.resolve();
        blocker = release.promise.then(async () => {
          await client.query("ROLLBACK");
          client.release();
        });
      }
      t.after(() => release.resolve());
      await entered.promise;
      const pending = f.profile.update(
          a,
          { version: p.version, displayName: "Must not publish", mobile: null },
          f.requestId(),
        ),
        rejected = assert.rejects(pending);
      if (provider === "postgresql") {
        let waiting = false;
        for (let i = 0; i < 100; i++) {
          waiting =
            (
              await f.pool.query(
                "SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%FROM users WHERE id=$1 FOR UPDATE%'",
              )
            ).rows.length > 0;
          if (waiting) break;
          await setTimeout(10);
        }
        assert.equal(waiting, true);
      }
      f.clock.value = Date.parse(a.accessExpiresAt) + 1;
      release.resolve();
      await blocker;
      await rejected;
      f.clock.value = Date.now();
      assert.equal(
        (await f.profile.read(await f.actor())).displayName,
        p.displayName,
      );
    },
  );
  test(
    provider +
      ": audit completion failure reports unconfirmed rotation while old proofs remain unusable",
    opts,
    async (t) => {
      const f = await profileFixture(t, provider),
        a = await f.actor(),
        token = await f.login(2),
        service = f.service(hashPassword, async () => {
          throw Error("Synthetic audit failure");
        });
      await assert.rejects(
        service.password(
          a,
          { currentPassword: oldPassword, newPassword },
          f.requestId(),
        ),
        (e) => e.code === "unavailable",
      );
      await assert.rejects(f.auth.authenticateAccess(token.accessToken));
      await f.login(2, newPassword);
    },
  );
}
