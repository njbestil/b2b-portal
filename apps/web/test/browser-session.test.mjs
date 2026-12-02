import assert from "node:assert/strict";
import test from "node:test";
import { SessionClient } from "../src/features/authentication/session.ts";
const id = "12345678-1234-4234-8234-123456789abc";
const now = Date.now();
const user = {
  id,
  companyId: null,
  displayName: "Synthetic Operator",
  role: "INTERNAL_ADMIN",
  mustChangePassword: false,
};
const result = () => ({
  user,
  accessToken: "synthetic-access",
  tokenType: "Bearer",
  expiresIn: 900,
  refreshExpiresAt: new Date(now + 604800000).toISOString(),
});
const ok = (data) =>
  new Response(JSON.stringify({ success: true, requestId: id, data }), {
    headers: { "content-type": "application/json" },
  });
const unauthorized = () =>
  new Response(
    JSON.stringify({
      success: false,
      requestId: id,
      error: { code: "INVALID_SESSION" },
    }),
    { status: 401, headers: { "content-type": "application/json" } },
  );

test("new page restores through one cookie-backed request and admits only the server-validated user", async () => {
  let resolve;
  const response = new Promise((r) => {
      resolve = r;
    }),
    calls = [];
  const client = new SessionClient(
    async (path, init) => {
      calls.push({ path, init });
      return response;
    },
    () => now,
    true,
  );
  assert.equal(client.restorationSnapshot(), "idle");
  const a = client.restore(),
    b = client.restore();
  assert.equal(client.restorationSnapshot(), "pending");
  assert.equal(client.snapshot(), null);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/api/v1/auth/refresh");
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.equal(calls[0].init.headers["X-Portal-Session"], "browser");
  assert.deepEqual(JSON.parse(calls[0].init.body), {});
  resolve(ok(result()));
  await Promise.all([a, b]);
  assert.equal(client.restorationSnapshot(), "ready");
  assert.deepEqual(client.snapshot(), user);
  assert.equal(
    JSON.stringify(client.snapshot()).includes("synthetic-access"),
    false,
  );
  await client.restore();
  assert.equal(calls.length, 1);
});

test("anonymous/expired cookies finish bootstrap; network failures stay retryable without authenticating", async () => {
  const anonymous = new SessionClient(
    async () => unauthorized(),
    () => now,
    true,
  );
  await anonymous.restore();
  assert.equal(anonymous.restorationSnapshot(), "ready");
  assert.equal(anonymous.snapshot(), null);
  let available = false;
  const client = new SessionClient(
    async () => {
      if (!available) throw Error("offline");
      return ok(result());
    },
    () => now,
    true,
  );
  await client.restore();
  assert.equal(client.restorationSnapshot(), "unavailable");
  assert.equal(client.snapshot(), null);
  available = true;
  await client.restore();
  assert.equal(client.restorationSnapshot(), "ready");
  assert.deepEqual(client.snapshot(), user);
});

test("late bootstrap cannot resurrect a cleared session or replace a newer login", async () => {
  let resolve;
  const pending = new Promise((r) => {
    resolve = r;
  });
  const client = new SessionClient(
    async () => pending,
    () => now,
    true,
  );
  const restoring = client.restore();
  client.clear("logged-out");
  resolve(ok(result()));
  await restoring;
  assert.equal(client.snapshot(), null);
  assert.equal(client.notice, "logged-out");
  assert.equal(client.restorationSnapshot(), "ready");
});

test("browser logout uses the cookie even when access has expired, and does not bootstrap again", async () => {
  const calls = [];
  let time = now;
  const client = new SessionClient(
    async (path, init) => {
      calls.push({ path, init });
      return ok(path.endsWith("logout") ? { loggedOut: true } : result());
    },
    () => time,
    true,
  );
  await client.restore();
  time += 900001;
  await client.logout();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].path, "/api/v1/auth/logout");
  assert.equal(calls[1].init.credentials, "same-origin");
  assert.equal(calls[1].init.headers.Authorization, undefined);
  assert.equal(client.snapshot(), null);
  assert.equal(client.notice, "logged-out");
  await client.restore();
  assert.equal(calls.length, 2);
});

test("browser bootstrap rejects legacy responses exposing a refresh token", async () => {
  const client = new SessionClient(
    async () => ok({ ...result(), refreshToken: "unexpected-script-proof" }),
    () => now,
    true,
  );
  await client.restore();
  assert.equal(client.snapshot(), null);
  assert.equal(client.restorationSnapshot(), "unavailable");
});
