import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { authFixture, oldPassword } from "./helpers/auth-fixture.mjs";
import { createApp } from "../dist/app.js";

async function fixture(t, provider = "json", allowInsecureLoopback = true) {
  const f = await authFixture(t, provider);
  await f.setUser({ mustChangePassword: false });
  const app = createApp({
    login: async () => assert.fail("credential-only fallback"),
    sessionLogin: f.auth.login,
    sessions: f.auth,
    browserSession: { allowInsecureLoopback },
    logger() {},
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  const origin = "http://127.0.0.1:" + server.address().port;
  const post = (path, body = {}, headers = {}) =>
    fetch(origin + "/api/v1/auth/" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Portal-Session": "browser",
        Origin: origin,
        ...headers,
      },
      body: JSON.stringify(body),
    });
  const login = () =>
    post("login", { email: f.data.users[0].email, password: oldPassword });
  return { f, origin, post, login };
}
const cookie = (response) => response.headers.get("set-cookie")?.split(";")[0];

for (const provider of ["json", "postgresql"]) {
  test(
    provider +
      ": browser refresh cookie restores a validated session, rotates and cannot restore after logout",
    {
      skip:
        provider === "postgresql" &&
        !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL,
    },
    async (t) => {
      const { post, login, f } = await fixture(t, provider);
      const first = await login();
      assert.equal(first.status, 200);
      assert.match(first.headers.get("set-cookie") ?? "", /HttpOnly/);
      assert.match(first.headers.get("set-cookie"), /SameSite=Strict/);
      assert.match(first.headers.get("set-cookie"), /Path=\/api\/v1\/auth/);
      assert.doesNotMatch(first.headers.get("set-cookie"), /Domain=/i);
      const initial = (await first.json()).data;
      assert.equal(initial.refreshToken, undefined);
      assert.ok(initial.accessToken);
      const restored = await post("refresh", {}, { Cookie: cookie(first) });
      assert.equal(restored.status, 200);
      const next = (await restored.json()).data;
      assert.equal(next.refreshToken, undefined);
      assert.equal(next.user.id, initial.user.id);
      assert.equal(next.refreshExpiresAt, initial.refreshExpiresAt);
      assert.notEqual(cookie(restored), cookie(first));
      assert.equal(
        (await post("refresh", {}, { Cookie: cookie(first) })).status,
        401,
      );
      const ended = await post(
        "logout",
        {},
        {
          Cookie: cookie(restored),
          Authorization: "Bearer " + next.accessToken,
        },
      );
      assert.equal(ended.status, 200);
      assert.match(ended.headers.get("set-cookie"), /Expires=Thu, 01 Jan 1970/);
      assert.equal(
        (await post("refresh", {}, { Cookie: cookie(restored) })).status,
        401,
      );
      assert.ok((await f.rows()).every((row) => row.revokedAt));
    },
  );
  test(
    provider +
      ": browser restore denies revoked, disabled and expired sessions and retains password restrictions",
    {
      skip:
        provider === "postgresql" &&
        !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL,
    },
    async (t) => {
      const { f, post, login } = await fixture(t, provider);
      const first = await login();
      await f.setUser({ status: "SUSPENDED" });
      assert.equal(
        (await post("refresh", {}, { Cookie: cookie(first) })).status,
        401,
      );
      await f.setUser({ status: "ACTIVE", mustChangePassword: true });
      const restricted = await login();
      assert.equal(restricted.status, 200);
      const restored = await post(
        "refresh",
        {},
        { Cookie: cookie(restricted) },
      );
      assert.equal(restored.status, 200);
      assert.equal((await restored.json()).data.user.mustChangePassword, true);
      f.clock.value += 604800001;
      assert.equal(
        (await post("refresh", {}, { Cookie: cookie(restored) })).status,
        401,
      );
    },
  );
}

test("browser authentication rejects foreign origins, same-site foreign origins and simple requests before issuing cookies", async (t) => {
  const { f, post, origin } = await fixture(t);
  const credentials = { email: f.data.users[0].email, password: oldPassword };
  for (const headers of [
    { Origin: "https://attacker.test" },
    { Origin: "null" },
    { Origin: origin, "Sec-Fetch-Site": "cross-site" },
    { Origin: origin, "Sec-Fetch-Site": "same-site" },
  ]) {
    for (const path of ["login", "refresh", "logout"]) {
      const r = await post(path, path === "login" ? credentials : {}, headers);
      assert.equal(r.status, 403);
      assert.equal(r.headers.get("set-cookie"), null);
    }
  }
  const simple = await post("refresh", {}, { "Content-Type": "text/plain" });
  assert.equal(simple.status, 415);
  await assert.rejects(f.rows(), { code: "ENOENT" });
});

test("secure cookies are default; legacy Bearer clients remain cookie-free", async (t) => {
  const { f, login, origin } = await fixture(t, "json", false);
  const browser = await login();
  assert.match(browser.headers.get("set-cookie") ?? "", /; Secure/);
  const legacy = await fetch(origin + "/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: f.data.users[0].email,
      password: oldPassword,
    }),
  });
  assert.equal(legacy.status, 200);
  assert.equal(legacy.headers.get("set-cookie"), null);
  assert.ok((await legacy.json()).data.refreshToken);
});

test("missing, duplicate and body-supplied browser refresh proofs fail closed", async (t) => {
  const { post } = await fixture(t);
  assert.equal((await post("refresh")).status, 401);
  assert.equal(
    (await post("refresh", { refreshToken: "not-a-cookie" })).status,
    400,
  );
  assert.equal(
    (await post("refresh", {}, { Cookie: "b2b_refresh=a; b2b_refresh=b" }))
      .status,
    401,
  );
});
