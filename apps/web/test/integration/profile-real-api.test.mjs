import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { profileFixture } from "../../../api/test/helpers/profile-fixture.mjs";
import {
  oldPassword,
  newPassword,
} from "../../../api/test/helpers/auth-fixture.mjs";
for (const provider of ["json", "postgresql"]) {
  test(
    provider +
      ": real profile client saves/conflicts/reloads, rotates credentials and signs in again",
    {
      skip:
        provider === "postgresql" &&
        !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL,
    },
    async (t) => {
      const f = await profileFixture(t, provider),
        vite = await createServer({
          root: fileURLToPath(new URL("../../", import.meta.url)),
          server: { middlewareMode: true },
        });
      t.after(() => vite.close());
      const { SessionClient } = await vite.ssrLoadModule(
          "/src/features/authentication/session.ts",
        ),
        { ProfileClient } = await vite.ssrLoadModule(
          "/src/features/profile/api.ts",
        ),
        { RemoteModel } = await vite.ssrLoadModule("/src/shared/remote.ts");
      let writes = 0,
        lose = false;
      const session = new SessionClient(async (path, init) => {
        if (init.method === "PATCH") writes++;
        const response = await fetch(f.url + path, init);
        if (lose && init.method === "PATCH") {
          lose = false;
          throw Error("Synthetic response loss");
        }
        return response;
      });
      const user = await session.login(f.data.users[2].email, oldPassword),
        c = new ProfileClient(session, user),
        s = new AbortController().signal;
      const p = await c.read(s),
        saved = await c.update(p, " <Contact> ", " +971500000000 ", s);
      assert.equal(saved.displayName, "<Contact>");
      assert.equal(session.snapshot().displayName, "<Contact>");
      await assert.rejects(
        c.update(p, "Stale", "", s),
        (e) => e.code === "conflict",
      );
      const model = new RemoteModel();
      await model.load((signal) => c.read(signal));
      lose = true;
      await model.write((p, signal) => c.update(p, "Saved once", "", signal));
      assert.equal(model.snapshot().needsReload, true);
      assert.equal(
        await model.write(() => {
          throw Error("No replay");
        }),
        false,
      );
      await model.load((signal) => c.read(signal));
      assert.equal(model.snapshot().data.displayName, "Saved once");
      assert.equal(model.snapshot().data.mobile, null);
      assert.equal(writes, 3);
      await assert.rejects(
        c.password("WrongSynthetic123!", newPassword, newPassword, s),
        (e) => e.code === "invalid",
      );
      assert.ok(session.snapshot());
      await c.password(oldPassword, newPassword, newPassword, s);
      assert.equal(session.snapshot(), null);
      assert.equal(session.notice, "password-changed");
      await assert.rejects(session.login(user.email ?? p.email, oldPassword));
      const fresh = await session.login(p.email, newPassword);
      assert.equal(fresh.displayName, "Saved once");
    },
  );
}
